import { getPart } from './parts.js';
import { layout, pathCrossesDecoupler } from './build.js';
import { createSystem, SITES, bodyLocalState, bodyAbsolute, PLANETS } from './solar.js';
import { sampleHeight, surfaceNormal } from './terrain.js';
import {
  atmosphere, mapThrottle, orbitFromState, propagateOrbit, timeUntilNu, G0_STD,
} from './physics.js';
import { wrapPi, clamp } from './format.js';
import { heatStep, gLoadStep, skipStep, deployChutes, chuteDrag } from './reentry.js';

export const SPACE_ALT = 90000;
export const ORBIT_ALT = 100000;

function noseDir(angle) {
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

function rightDir(angle) {
  return { x: Math.sin(angle), y: -Math.cos(angle) };
}

/** Local +y (nose) maps onto noseDir(angle). */
export function localToWorld(lx, ly, angle) {
  const t = angle - Math.PI / 2;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return { x: lx * c - ly * s, y: lx * s + ly * c };
}

function freshLog(siteId) {
  return {
    maxAlt: 0,
    maxSpeed: 0,
    maxQ: 0,
    orbit: false,
    apo: 0,
    peri: -1,
    landings: [],
    crashes: 0,
    catches: [],
    docked: false,
    transferred: 0,
    visited: ['earth'],
    downrange: 0,
    siteId,
    escaped: false,
    notes: [],
  };
}

export function createSim(opts = {}) {
  return {
    system: createSystem(),
    t: 0,
    warp: 1,
    timeScale: 1,
    cinematics: opts.cinematics ?? false,
    realistic: !!opts.realistic,
    vessels: [],
    active: 0,
    input: { stickX: 0, stickY: 0, throttle: 0, translate: false, sas: 'off', rcs: true },
    commands: [],
    fx: [],
    notes: [],
    log: freshLog(opts.siteId || 'meridian'),
    siteId: opts.siteId || 'meridian',
    downrange: opts.downrange ?? 190000,
    node: null,
    launchAngle: 0,
    nextId: 1,
    ended: null,
  };
}

function note(sim, text) {
  sim.notes.push({ t: sim.t, text });
  if (sim.notes.length > 8) sim.notes.shift();
  sim.log.notes.push(text);
}

export function activeVessel(sim) {
  return sim.vessels[sim.active] || null;
}

function massProps(v) {
  let m = 0;
  let cx = 0;
  let cy = 0;
  for (const p of v.parts) {
    if (p.gone) continue;
    const d = getPart(p.defId);
    const pm = d.dry + (p.fuel || 0);
    m += pm;
    cx += p.ox * pm;
    cy += p.oy * pm;
  }
  if (m <= 0) return { m: 1, cx: 0, cy: 0, I: 1 };
  cx /= m;
  cy /= m;
  let I = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  let maxR = 0;
  for (const p of v.parts) {
    if (p.gone) continue;
    const d = getPart(p.defId);
    const pm = d.dry + (p.fuel || 0);
    const dx = p.ox - cx;
    const dy = p.oy - cy;
    I += pm * (dx * dx + dy * dy + (d.w * d.w) * 0.08);
    minY = Math.min(minY, p.oy - d.h / 2);
    maxY = Math.max(maxY, p.oy + d.h / 2);
    maxR = Math.max(maxR, Math.hypot(dx, dy) + Math.max(d.w, d.h) * 0.5);
  }
  return { m, cx, cy, I: Math.max(I, m * 8), minY, maxY, maxR };
}

function compile(build) {
  layout(build);
  const parts = build.parts.map((p) => {
    const d = getPart(p.defId);
    const bells = p.bellsOverride || d.bells || 1;
    return {
      uid: p.uid,
      parent: p.parent,
      defId: p.defId,
      ox: p.wx,
      oy: p.wy,
      stage: p.stage || 0,
      fuel: p.fuel || 0,
      fuelMax: d.fuel || 0,
      depth: p.depth || 0,
      flip: p.flip || 1,
      rot: p.wrot || 0,
      inside: !!p.inside,
      bells,
      activeBells: bells,
      gone: false,
      fired: false,
      lit: false,
    };
  });
  const minStage = parts.filter((p) => getPart(p.defId).engine).reduce((a, p) => Math.min(a, p.stage), 0);
  let powerMax = 0;
  let solar = 0;
  for (const p of parts) {
    const d = getPart(p.defId);
    powerMax += d.battery || 0;
    solar += d.solar || 0;
  }
  return {
    id: 0,
    name: build.name || 'Ship',
    profile: build.profile || 'custom',
    blueprintId: build.blueprintId || null,
    parts,
    activated: Number.isFinite(minStage) ? minStage : 0,
    pending: null,
    throttle: 0,
    gear: false,
    chute: 0,
    sail: build.profile === 'helios' ? 0 : 0,
    exploded: false,
    landed: false,
    caught: false,
    perfectCatch: false,
    dockedTo: null,
    holdAngle: null,
    presetIndex: 0,
    heat: 280,
    power: powerMax,
    powerMax: Math.max(40, powerMax),
    solar,
    soi: 'earth',
    x: 0, y: 0, vx: 0, vy: 0,
    angle: 0,
    angVel: 0,
    flagSpace: false,
    hook: build.profile === 'hook'
      ? { angle: 0.4, spin: 0.05, length: 18000, released: false, snapped: false }
      : null,
  };
}

export function clearance(v) {
  const props = massProps(v);
  return props.cy - props.minY + (v.gear ? 2.4 : 0.4);
}

export function launch(sim, build, siteId = 'meridian') {
  const site = SITES.find((s) => s.id === siteId) || SITES[0];
  sim.siteId = site.id;
  sim.log.siteId = site.id;
  const body = sim.system[site.body];
  const v = compile(build);
  v.id = sim.nextId++;
  v.soi = body.id;
  const ang = site.angle;
  sim.launchAngle = ang;
  const h = sampleHeight(body.terrain, ang);
  const ground = body.radius + Math.max(0, h);
  const r = ground + clearance(v) + 0.3;
  v.x = Math.cos(ang) * r;
  v.y = Math.sin(ang) * r;
  v.angle = ang;
  v.vx = 0;
  v.vy = 0;
  if (v.profile === 'hook') {
    const rr = body.radius + 160000;
    const speed = Math.sqrt(body.mu / rr);
    v.x = Math.cos(ang) * rr;
    v.y = Math.sin(ang) * rr;
    v.vx = -Math.sin(ang) * speed;
    v.vy = Math.cos(ang) * speed;
    v.angle = ang;
  }
  sim.vessels = [v];
  sim.active = 0;
  sim.t = 0;
  sim.ended = null;
  return v;
}

export function spawnOrbit(sim, build, bodyId, alt, angle, lead = 0) {
  const body = sim.system[bodyId];
  const v = compile(build);
  v.id = sim.nextId++;
  v.soi = bodyId;
  const r = body.radius + alt;
  const speed = Math.sqrt(body.mu / r);
  const a = angle;
  v.x = Math.cos(a) * r;
  v.y = Math.sin(a) * r;
  v.vx = -Math.sin(a) * speed;
  v.vy = Math.cos(a) * speed;
  v.angle = a + lead;
  sim.vessels.push(v);
  v.flew = true; // it is already flying
  return v;
}

function platforms(sim) {
  const site = SITES.find((s) => s.id === sim.siteId) || SITES[0];
  const body = sim.system[site.body];
  const list = [];
  if (site.pad) list.push({ kind: 'pad', body: site.body, angle: site.angle, half: 46, deck: Math.max(1, sampleHeight(body.terrain, site.angle) + 0.5), name: 'Landing zone' });
  if (site.barge) {
    const angle = site.angle + sim.downrange / body.radius;
    const h = sampleHeight(body.terrain, angle);
    list.push({
      kind: 'barge', body: site.body, angle,
      half: 32, deck: h < 0 ? 8 : Math.max(8, h + 14), name: 'Of Course I Still Love You',
    });
  }
  if (site.tower) {
    list.push({
      kind: 'tower', body: site.body, angle: site.angle, half: 18,
      deck: 0, catch: true, catchAlt: 72, name: 'Mechazilla',
    });
  }
  return list;
}

export function worldPlatforms(sim) {
  return platforms(sim);
}

function engineList(v) {
  const list = [];
  for (const p of v.parts) {
    if (p.gone) continue;
    const d = getPart(p.defId);
    if (!d.engine) continue;
    if (p.stage > v.activated && !p.lit) continue;
    list.push({ p, d });
  }
  if (v.profile === 'nova') return list;
  return list;
}

function fuelAvailable(v, enginePart, type) {
  let total = 0;
  for (const t of v.parts) {
    if (t.gone || t.fuel <= 0) continue;
    if (getPart(t.defId).fuelType !== type) continue;
    if (t.uid !== enginePart.uid && pathCrossesDecoupler(v.parts, enginePart.uid, t.uid)) continue;
    total += t.fuel;
  }
  return total;
}

function drainFuel(v, enginePart, type, amount) {
  let left = amount;
  const tanks = v.parts.filter((t) => {
    if (t.gone || t.fuel <= 0) return false;
    if (getPart(t.defId).fuelType !== type) return false;
    if (t.uid !== enginePart.uid && pathCrossesDecoupler(v.parts, enginePart.uid, t.uid)) return false;
    return true;
  });
  tanks.sort((a, b) => {
    const da = (a.ox - enginePart.ox) ** 2 + (a.oy - enginePart.oy) ** 2;
    const db = (b.ox - enginePart.ox) ** 2 + (b.oy - enginePart.oy) ** 2;
    return da - db;
  });
  for (const t of tanks) {
    if (left <= 0) break;
    const take = Math.min(t.fuel, left);
    t.fuel -= take;
    left -= take;
  }
  return amount - left;
}

function hasNextStage(v) {
  return v.parts.some((p) => !p.gone && p.stage > v.activated && (getPart(p.defId).engine || getPart(p.defId).decoupler || getPart(p.defId).fairing));
}

function separateStage(sim, v, stageNum) {
  for (const p of v.parts) {
    const d = getPart(p.defId);
    if (p.stage !== stageNum) continue;
    if (d.delayFire) { p.fireAt = sim.t + d.delayFire; continue; }
    if (d.fairing) {
      p.gone = true;
      for (const c of v.parts) if (c.parent === p.uid) c.parent = null;
    }
    if (d.decoupler) p.fired = true;
  }
  splitVessel(sim, v);
  sim.fx.push({ type: 'stage', x: v.x, y: v.y, soi: v.soi });
  // Separation retro-rockets and ullage motors puff at the stage plane.
  for (const p of v.parts) {
    if (p.gone) continue;
    const d = getPart(p.defId);
    if (p.stage === stageNum && (d.ullage || d.retro)) sim.fx.push({ type: 'ullage', x: v.x, y: v.y, soi: v.soi, angle: v.angle, ox: p.ox, oy: p.oy, w: d.w, vessel: v.id });
  }
}

/** Timed events after staging: the S-II aft interstage drop and the escape tower jettison. */
function delayedSeparations(sim, v) {
  let fired = false;
  for (const p of v.parts) {
    if (p.gone || p.fired || p.fireAt == null || sim.t < p.fireAt) continue;
    const d = getPart(p.defId);
    p.fireAt = null;
    if (d.fairing) {
      p.gone = true;
      for (const c of v.parts) if (c.parent === p.uid) c.parent = null;
      note(sim, d.id === 'les' ? 'Escape tower jettisoned' : 'Fairing away');
      sim.fx.push({ type: 'ullage', x: v.x, y: v.y, soi: v.soi, angle: v.angle, ox: p.ox, oy: p.oy, w: d.w, vessel: v.id, les: true });
    } else if (d.decoupler) {
      p.fired = true; fired = true;
      note(sim, 'Interstage away');
    }
  }
  if (fired) splitVessel(sim, v);
}

function isDetached(p, parts) {
  const by = Object.fromEntries(parts.map((x) => [x.uid, x]));
  // A fired decoupler (interstage, hot ring, radial) leaves with the lower piece.
  let cur = p;
  let guard = 0;
  while (cur && guard++ < 40) {
    if (cur.fired && getPart(cur.defId).decoupler) return true;
    cur = by[cur.parent];
  }
  return false;
}

function components(parts) {
  const seen = new Set();
  const groups = [];
  for (const p of parts) {
    if (seen.has(p.uid)) continue;
    const g = [];
    const stack = [p];
    seen.add(p.uid);
    while (stack.length) {
      const c = stack.pop();
      g.push(c);
      for (const o of parts) {
        if (seen.has(o.uid)) continue;
        if (o.parent === c.uid || c.parent === o.uid) {
          seen.add(o.uid);
          stack.push(o);
        }
      }
    }
    groups.push(g);
  }
  return groups;
}

function splitVessel(sim, v) {
  const detached = v.parts.filter((p) => isDetached(p, v.parts));
  if (!detached.length) return;
  const stay = v.parts.filter((p) => !detached.includes(p));
  if (!stay.length) return;
  const groups = components(detached);
  const before = massProps(v);
  const x0 = v.x;
  const y0 = v.y;
  const nose0 = noseDir(v.angle);
  v.parts = stay;
  // Keep every piece exactly where it was in the world: each vessel's origin is its own centre of mass.
  const after = massProps(v);
  const sh = localToWorld(after.cx - before.cx, after.cy - before.cy, v.angle);
  v.x = x0 + sh.x;
  v.y = y0 + sh.y;
  v._ccx = after.cx;
  v._ccy = after.cy;
  v.vx += nose0.x * 0.8;
  v.vy += nose0.y * 0.8;
  for (const g of groups) {
    const ids = new Set(g.map((p) => p.uid));
    for (const p of g) if (!ids.has(p.parent)) p.parent = null;
    const nv = {
      ...v,
      id: sim.nextId++,
      parts: g,
      pending: null,
      throttle: 0,
      name: `${v.name} stage`,
      landed: false,
      caught: false,
      exploded: false,
      hook: null,
      dockedTo: null,
      heat: v.heat * 0.4,
    };
    const gp = massProps(nv);
    const gs = localToWorld(gp.cx - before.cx, gp.cy - before.cy, v.angle);
    nv.x = x0 + gs.x;
    nv.y = y0 + gs.y;
    nv._ccx = gp.cx;
    nv._ccy = gp.cy;
    const side = { x: -nose0.y, y: nose0.x };
    const lateral = Math.sign(gp.cx - before.cx) * (Math.abs(gp.cx - before.cx) > 1 ? 1.6 : 0);
    nv.vx = v.vx - nose0.x * 2.2 + side.x * lateral;
    nv.vy = v.vy - nose0.y * 2.2 + side.y * lateral;
    nv.angVel = (v.angVel || 0) + lateral * 0.025;
    nv.sepT = sim.t;
    nv.flew = true;
    nv.parts.forEach((q) => { q.thrNow = 0; });
    sim.vessels.push(nv);
  }
  sim.fx.push({ type: 'sep', x: v.x, y: v.y, soi: v.soi });
}

function doStage(sim) {
  const v = activeVessel(sim);
  if (!v || v.exploded) return;
  const stages = [...new Set(v.parts.filter((p) => !p.gone).map((p) => p.stage))].sort((a, b) => a - b);
  const next = stages.find((s) => s > v.activated);
  if (next == null) {
    note(sim, 'No stages left');
    return;
  }
  const hot = v.parts.some((p) => !p.gone && p.stage === next && getPart(p.defId).hot);
  v.activated = next;
  if (hot) {
    v.pending = { t: 0.34, stage: next };
    note(sim, 'Hot staging');
    sim.fx.push({ type: 'hot', x: v.x, y: v.y, soi: v.soi });
  } else {
    separateStage(sim, v, next);
    // Cold separation: let the spent stage fall clear before the next engine lights.
    if (v.parts.some((p) => !p.gone && getPart(p.defId).engine && p.stage === next)) v.ignDelay = 1.1;
    note(sim, 'Stage');
  }
}

/** Launch escape: fire the capsule's abort motors and cut it free of the launch vehicle. */
function startAbort(sim, v) {
  const cap = v.parts.find((p) => !p.gone && getPart(p.defId).superDraco);
  if (!cap) { note(sim, 'No abort system on this craft'); return; }
  if (v.abort) return;
  const n0 = sim.vessels.length;
  const sep = v.parts.find((p) => !p.gone && !p.fired && p.defId === 'dragon-sep');
  if (sep) { sep.fired = true; splitVessel(sim, v); }
  for (const nv of sim.vessels.slice(n0)) {
    nv.throttle = 0; nv.autoInput = { throttle: 0, stickX: 0, sas: 'off' }; nv.autoAscent = false; nv.abortDebris = true;
    // The abandoned rocket is not a landing (it never left the pad, or it is falling as debris).
    nv.landLogged = true; nv.flew = false; nv.debrisName = 'Abandoned launch vehicle';
    for (const q of nv.parts) q.thrNow = 0;
  }
  v.landed = false;
  v.abort = { t: 0, burn: getPart(cap.defId).superDraco.time, thrust: getPart(cap.defId).superDraco.thrust, phase: 'burn' };
  sim.input.throttle = 0;
  v.throttle = 0;
  note(sim, 'Abort: SuperDracos firing');
  sim.fx.push({ type: 'stage', x: v.x, y: v.y, soi: v.soi });
}

function toggleNose(sim, v) {
  const n = v.parts.find((p) => !p.gone && getPart(p.defId).nose);
  if (!n) return;
  n.open = !n.open;
  note(sim, n.open ? 'Nose cone open' : 'Nose cone closed');
}

function jettisonTrunk(sim, v) {
  const ts = v.parts.find((p) => !p.gone && !p.fired && getPart(p.defId).entrySep);
  if (!ts) return;
  // Anything still below the trunk (the second stage) goes with it.
  ts.fired = true;
  const n0 = sim.vessels.length;
  splitVessel(sim, v);
  for (const nv of sim.vessels.slice(n0)) { nv.debrisName = nv.parts.some((p) => p.defId === 'tank-upper') ? 'Second stage' : getPart(ts.defId).entrySep; nv.landLogged = true; nv.flew = false; }
  note(sim, getPart(ts.defId).entrySep + ' jettisoned');
}

function cycleEngines(v) {
  const clusters = v.parts.filter((p) => !p.gone && getPart(p.defId).presets);
  if (!clusters.length) return;
  const presets = getPart(clusters[0].defId).presets;
  v.presetIndex = (v.presetIndex + 1) % presets.length;
  const n = presets[v.presetIndex];
  for (const p of clusters) p.activeBells = Math.min(p.bells, n);
}

export function runCommands(sim) { consume(sim); }

function consume(sim) {
  const v = activeVessel(sim);
  for (const c of sim.commands) {
    if (c === 'stage') doStage(sim);
    else if (c === 'chute' && v) { for (const n of deployChutes(v, Math.hypot(v.vx, v.vy))) note(sim, n); }
    else if (c === 'gear' && v) v.gear = !v.gear;
    else if (c === 'abort' && v) startAbort(sim, v);
    else if (c === 'nose' && v) toggleNose(sim, v);
    else if (c === 'trunk' && v) jettisonTrunk(sim, v);
    else if (c === 'engines' && v) cycleEngines(v);
    else if (c === 'translate') sim.input.translate = !sim.input.translate;
    else if (c === 'rcs') sim.input.rcs = !sim.input.rcs;
    else if (c === 'sas') {
      const order = ['off', 'hold', 'prograde', 'retrograde', 'radial', 'antiradial'];
      const i = order.indexOf(sim.input.sas);
      sim.input.sas = order[(i + 1) % order.length];
      if (sim.input.sas === 'hold' && v) v.holdAngle = v.angle;
    }
    else if (c === 'warp+') {
      // Above 4x the craft goes on rails, which is only possible out of the air and off the engines.
      const want = nextWarp(sim.warp, 1);
      const was = sim.warp;
      sim.warp = want;
      if (want > 4 && !canRails(sim)) sim.warp = Math.max(was, 4);
    }
    else if (c === 'warp-') sim.warp = nextWarp(sim.warp, -1);
    else if (c === 'sail' && v && v.profile === 'helios') v.sail = v.sail ? 0 : 1;
    else if (c === 'release' && v?.hook && !v.hook.released) releaseHook(sim, v);
    else if (c === 'dock') tryDock(sim);
    else if (c === 'switch') switchVessel(sim, 1);
    else if (c === 'undock') undock(sim);
  }
  sim.commands.length = 0;
}

const WARPS = [1, 2, 4, 10, 50, 100, 1000, 10000];
function nextWarp(w, dir) {
  let i = 0;
  for (let k = 0; k < WARPS.length; k++) if (WARPS[k] <= w) i = k;
  return WARPS[clamp(i + dir, 0, WARPS.length - 1)];
}

export function switchVessel(sim, dir) {
  if (sim.vessels.length < 2) return;
  const was = sim.vessels[sim.active];
  // Leaving a craft never cuts its engines: it keeps the throttle, heading and SAS you left it with
  // (and its flight computer, if it has one, keeps flying it from there).
  if (was && !was.exploded) {
    const keep = { ...sim.input, stickX: 0, stickY: 0 };
    if (keep.point == null && (keep.sas === 'hold' || keep.sas === 'off' || !keep.sas)) { keep.point = was.angle; keep.sas = 'off'; }
    was.autoInput = was.autoInput ? { ...was.autoInput, throttle: keep.throttle, point: was.autoInput.point ?? keep.point } : keep;
    if (was.autoAscent) was.autoInput = { ...keep, ...was.autoInput, throttle: keep.throttle };
  }
  for (let k = 0; k < sim.vessels.length; k++) {
    sim.active = (sim.active + dir + sim.vessels.length) % sim.vessels.length;
    const v = sim.vessels[sim.active];
    if (!v.exploded) {
      // Pick up exactly where the craft is: same throttle (a burn in progress stays lit), same SAS.
      const ai = v.autoInput;
      sim.input.throttle = ai ? (ai.throttle || 0) : (v.throttle || 0);
      sim.input.sas = ai && ai.sas && ai.sas !== 'off' ? ai.sas : sim.input.sas;
      sim.input.rcs = ai ? !!ai.rcs : sim.input.rcs;
      sim.input.point = null;
      sim.input.stickX = 0;
      return;
    }
  }
}

function releaseHook(sim, hub) {
  const ang = hub.hook.angle;
  const L = hub.hook.length;
  const tx = -Math.sin(ang);
  const ty = Math.cos(ang);
  const payload = spawnOrbit(sim, {
    name: 'Hook Payload',
    profile: 'payload',
    parts: [],
  }, hub.soi, 1000, 0);
  // spawnOrbit used a build; replace with a tiny probe vessel cloned from a single part.
  payload.parts = [{
    uid: 1, parent: null, defId: 'payload-sat', ox: 0, oy: 0, stage: 0,
    fuel: 0, fuelMax: 0, depth: 0, flip: 1, bells: 1, activeBells: 1, gone: false, fired: false, lit: false,
  }];
  payload.name = 'Fling';
  payload.profile = 'payload';
  payload.x = hub.x + Math.cos(ang) * L;
  payload.y = hub.y + Math.sin(ang) * L;
  payload.vx = hub.vx + tx * hub.hook.spin * L;
  payload.vy = hub.vy + ty * hub.hook.spin * L;
  payload.angle = Math.atan2(payload.vy, payload.vx);
  payload.soi = hub.soi;
  hub.hook.released = true;
  sim.active = sim.vessels.indexOf(payload);
  sim.fx.push({ type: 'release', x: payload.x, y: payload.y, soi: payload.soi });
  note(sim, 'Released');
}

function tryDock(sim) {
  const a = activeVessel(sim);
  if (!a) return;
  for (const b of sim.vessels) {
    if (b === a || b.exploded || b.soi !== a.soi) continue;
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dist = Math.hypot(dx, dy);
    const dv = Math.hypot(a.vx - b.vx, a.vy - b.vy);
    const ports = a.parts.some((p) => getPart(p.defId).dock) && b.parts.some((p) => getPart(p.defId).dock);
    if (ports && dist < 18 && dv < 0.8) {
      a.dockedTo = b.id;
      a.landed = false;
      b.dockedTo = a.id;
      sim.log.docked = true;
      sim.log.dockSpeed = dv;
      note(sim, 'Docked');
      sim.fx.push({ type: 'dock', x: a.x, y: a.y, soi: a.soi });
      return;
    }
  }
  note(sim, 'No port in range');
}

function undock(sim) {
  const a = activeVessel(sim);
  if (!a?.dockedTo) return;
  const b = sim.vessels.find((v) => v.id === a.dockedTo);
  a.dockedTo = null;
  if (b) b.dockedTo = null;
  const n = noseDir(a.angle);
  a.vx += n.x * 0.4;
  a.vy += n.y * 0.4;
  note(sim, 'Undocked');
}

export function transferFuel(sim, kg) {
  const a = activeVessel(sim);
  if (!a?.dockedTo) return 0;
  const b = sim.vessels.find((v) => v.id === a.dockedTo);
  if (!b) return 0;
  let moved = 0;
  const types = ['methalox', 'kerolox', 'hydrolox'];
  for (const type of types) {
    let left = kg - moved;
    if (left <= 0) break;
    const sources = a.parts.filter((p) => !p.gone && p.fuel > 0 && getPart(p.defId).fuelType === type);
    const sinks = b.parts.filter((p) => !p.gone && getPart(p.defId).fuelType === type && p.fuel < p.fuelMax);
    for (const s of sources) {
      for (const k of sinks) {
        if (left <= 0 || s.fuel <= 0) break;
        const room = k.fuelMax - k.fuel;
        const take = Math.min(room, s.fuel, left);
        s.fuel -= take;
        k.fuel += take;
        left -= take;
        moved += take;
      }
    }
  }
  sim.log.transferred += moved;
  return moved;
}

function explode(sim, v, reason) {
  if (v.exploded) return;
  v.exploded = true;
  v.landed = false;
  sim.log.crashes += 1;
  sim.fx.push({ type: 'explosion', x: v.x, y: v.y, soi: v.soi, big: massProps(v).m > 20000 });
  note(sim, reason || 'Vehicle lost');
  if (v === activeVessel(sim)) sim.ended = reason || 'lost';
}

function canRails(sim) {
  if (sim.warp < 5) return false;
  // A flight computer at work (ascent autopilot or a booster landing) needs real physics.
  if (sim.holdRails) return false;
  for (const v of sim.vessels) {
    if (v.autoAscent && !v.exploded) return false;
    if (v.exploded || v.landed || v.dockedTo) continue;
    if ((v.throttle || 0) > 0.02 && v === activeVessel(sim) && sim.input.throttle > 0.02) return false;
    // A background craft that is still burning needs real physics too.
    if (v !== activeVessel(sim) && v.autoInput && (v.autoInput.throttle || 0) > 0.02) return false;
    if (v.pending) return false;
    if (v.hook && !v.hook.released) return false;
    const body = sim.system[v.soi];
    const alt = Math.hypot(v.x, v.y) - body.radius;
    if (body.atmHeight && alt < body.atmHeight + 5000) return false;
    if (alt < 1500) return false;
  }
  return sim.vessels.some((v) => !v.exploded && !v.landed);
}

function applyNode(sim) {
  if (!sim.node || sim.node.done || sim.t < sim.node.t) return;
  const v = sim.vessels.find((x) => x.id === sim.node.vesselId) || activeVessel(sim);
  if (!v || v.exploded) { sim.node.done = true; return; }
  const sp = Math.hypot(v.vx, v.vy) || 1;
  const px = v.vx / sp;
  const py = v.vy / sp;
  const rx = v.x / (Math.hypot(v.x, v.y) || 1);
  const ry = v.y / (Math.hypot(v.x, v.y) || 1);
  v.vx += px * (sim.node.prograde || 0) + rx * (sim.node.radial || 0);
  v.vy += py * (sim.node.prograde || 0) + ry * (sim.node.radial || 0);
  sim.node.done = true;
  sim.fx.push({ type: 'burn', x: v.x, y: v.y, soi: v.soi });
  note(sim, 'Node burn');
}

function rails(sim, dt) {
  const chunks = Math.min(40, Math.max(1, Math.ceil(dt / 3)));
  const h = dt / chunks;
  for (let i = 0; i < chunks; i++) {
    sim.t += h;
    applyNode(sim);
    for (const v of sim.vessels) {
      if (v.exploded || v.landed || v.dockedTo) continue;
      const body = sim.system[v.soi];
      if (v.profile === 'helios' && v.sail) sailPush(sim, v, h);
      const orb = orbitFromState(body.mu, v.x, v.y, v.vx, v.vy);
      if (!orb) continue;
      const next = propagateOrbit(orb, h);
      if (!next || !Number.isFinite(next.x)) continue;
      v.x = next.x;
      v.y = next.y;
      v.vx = next.vx;
      v.vy = next.vy;
      checkSOI(sim, v);
    }
  }
}

function sailPush(sim, v, dt) {
  const abs = absoluteOf(sim, v);
  const r = Math.hypot(abs.x, abs.y) || 1;
  const accel = 0.42 * (40_000_000 / Math.max(r, 6_000_000)) ** 2;
  // Orbit pumping: the sail is turned edge-on while flying toward the Sun and tilted to catch light
  // along the direction of travel while flying away, so each orbit climbs a little.
  const sp = Math.hypot(v.vx, v.vy) || 1;
  const ux = v.vx / sp; const uy = v.vy / sp;
  const away = ux * (abs.x / r) + uy * (abs.y / r);
  const k = v.soi === 'sun' ? 1 : Math.max(0, away) * 0.9;
  if (v.soi === 'sun') { v.vx += (abs.x / r) * accel * dt; v.vy += (abs.y / r) * accel * dt; return; }
  v.vx += ux * accel * k * dt;
  v.vy += uy * accel * k * dt;
}

export function absoluteOf(sim, v) {
  const b = bodyAbsolute(sim.system, v.soi, sim.t);
  return { x: b.x + v.x, y: b.y + v.y, vx: b.vx + v.vx, vy: b.vy + v.vy };
}

function checkSOI(sim, v) {
  const body = sim.system[v.soi];
  const r = Math.hypot(v.x, v.y);
  for (const cid of body.children) {
    const child = sim.system[cid];
    const cs = bodyLocalState(sim.system, cid, sim.t);
    const dx = v.x - cs.x;
    const dy = v.y - cs.y;
    if (Math.hypot(dx, dy) < child.soi) {
      v.x = dx;
      v.y = dy;
      v.vx -= cs.vx;
      v.vy -= cs.vy;
      v.soi = cid;
      if (PLANETS.includes(cid) && !sim.log.visited.includes(cid)) {
        sim.log.visited.push(cid);
        note(sim, `Entered ${child.name}`);
      }
      if (!PLANETS.includes(cid)) note(sim, `Entered ${child.name}`);
      sim.fx.push({ type: 'soi', id: cid, x: v.x, y: v.y, soi: cid });
      return;
    }
  }
  if (body.parent && r > body.soi) {
    const cs = bodyLocalState(sim.system, body.id, sim.t);
    v.x += cs.x;
    v.y += cs.y;
    v.vx += cs.vx;
    v.vy += cs.vy;
    v.soi = body.parent;
    if (PLANETS.includes(body.parent) && !sim.log.visited.includes(body.parent)) sim.log.visited.push(body.parent);
    note(sim, `Left ${body.name}`);
  }
}

function desiredAngle(sim, v, inp = sim.input) {
  if (Number.isFinite(inp.point)) return inp.point;
  const radial = Math.atan2(v.y, v.x);
  const vel = Math.atan2(v.vy, v.vx);
  switch (inp.sas) {
    case 'hold': return v.holdAngle ?? v.angle;
    case 'prograde': return vel;
    case 'retrograde': return vel + Math.PI;
    case 'radial': return radial;
    case 'antiradial': return radial + Math.PI;
    default: return null;
  }
}

function integrateVessel(sim, v, dt, isActive) {
  if (v.exploded) return;
  if (v.caught) { v.vx = 0; v.vy = 0; v.angVel = 0; for (const q of v.parts) q.thrNow = 0; return; } // held by the tower arms
  if (v.dockedTo && !isActive) return;
  const body = sim.system[v.soi];
  if (v.pending) {
    v.pending.t -= dt;
    if (v.pending.t <= 0) {
      const stage = v.pending.stage;
      v.pending = null;
      separateStage(sim, v, stage);
    }
  }
  if (v.hook && !v.hook.released) {
    const spinIn = isActive ? sim.input.throttle : 0;
    const extend = isActive ? sim.input.stickY : 0;
    v.hook.spin += spinIn * 0.004 * dt;
    v.hook.spin *= Math.exp(-0.02 * dt);
    v.hook.length = clamp(v.hook.length + extend * 12000 * dt, 3000, 90000);
    v.hook.angle += v.hook.spin * dt;
    const tip = Math.abs(v.hook.spin) * v.hook.length;
    if (tip > 4600 && !v.hook.snapped) {
      v.hook.snapped = true;
      note(sim, 'Cable snapped');
      sim.fx.push({ type: 'explosion', x: v.x, y: v.y, soi: v.soi, big: true });
    }
  }

  const props = massProps(v);
  if (v._ccx != null && (props.cx !== v._ccx || props.cy !== v._ccy) && !v.landed && !v.caught) {
    const sh = localToWorld(props.cx - v._ccx, props.cy - v._ccy, v.angle);
    v.x += sh.x;
    v.y += sh.y;
  }
  v._ccx = props.cx;
  v._ccy = props.cy;
  {
    const altNow = Math.hypot(v.x, v.y) - body.radius;
    if (!(v.maxAlt >= altNow)) v.maxAlt = altNow;
    if (v.alt0 == null) v.alt0 = altNow;
    if (altNow - v.alt0 > 80) v.flew = true;
    if (v.landLogged && altNow - (v.landAlt || 0) > 300) v.landLogged = false; // took off again
  }
  const r = Math.hypot(v.x, v.y) || 1;
  const alt = r - body.radius;
  const atm = atmosphere(body, alt);
  const radial = Math.atan2(v.y, v.x);
  let stick = 0;
  let throttleCmd = v.throttle || 0;
  // The flown craft listens to the player; a recovering booster listens to its own flight computer.
  const inp = isActive ? sim.input : v.autoInput;
  if (inp && !v.landed) {
    stick = inp.stickX || 0;
    throttleCmd = inp.throttle || 0;
    if (Math.abs(stick) > 0.14 && inp.sas === 'hold') v.holdAngle = null;
    else if (inp.sas === 'hold' && v.holdAngle == null) v.holdAngle = v.angle;
    const aim = desiredAngle(sim, v, inp);
    if (aim != null && Math.abs(stick) < 0.12) {
      const err = wrapPi(aim - v.angle);
      stick = clamp(err * 2.4 - v.angVel * 0.85, -1, 1);
    }
    v.throttle = throttleCmd;
  } else if (v.landed && isActive) {
    throttleCmd = sim.input.throttle || 0;
    stick = sim.input.stickX || 0;
    if (throttleCmd > 0.05) v.landed = false;
  }

  // Gravity.
  const gmag = body.mu / (r * r);
  let fx = -(v.x / r) * gmag * props.m;
  let fy = -(v.y / r) * gmag * props.m;
  const gx0 = fx; const gy0 = fy;
  let torque = 0;

  // Engines.
  const wantNovaVac = v.profile === 'nova' && atm.frac < 0.012;
  for (const q of v.parts) q.thrNow = 0;
  v.stickNow = stick;
  if (v.ignDelay > 0) v.ignDelay -= dt;
  for (const { p, d } of (v.ignDelay > 0 ? [] : engineList(v))) {
    if (v.profile === 'nova') {
      if (p.defId === 'engine-spike' && wantNovaVac) continue;
      if (p.defId === 'engine-nuclear' && !wantNovaVac) continue;
    }
    if (v.profile === 'helios') continue;
    if (d.ceco && (p.activeBells || d.bells) >= d.bells) {
      // Centre engine cutoff near the end of the stage burn (pogo and g-load relief).
      const left = fuelAvailable(v, p, d.fuelType);
      if (p.fuel0 == null) p.fuel0 = left;
      if (p.fuel0 > 0 && left / p.fuel0 < d.ceco) { p.activeBells = d.bells - 1; note(sim, 'Centre engine cutoff'); }
    }
    const scale = (p.activeBells || d.bells || 1) / (d.bells || 1);
    const floor = sim.realistic ? d.realMin : d.funMin;
    let throttle = mapThrottle(throttleCmd, floor);
    if (d.solid) {
      if (p.stage <= v.activated && (p.fuel > 0 || d.fuel === 0)) p.lit = true;
      throttle = p.lit && p.fuel > 0 ? 1 : 0;
    }
    if (d.needsPower && v.power <= 0) throttle = 0;
    if (throttle <= 0) continue;
    const thrustMax = (d.thrustSL + (d.thrustVac - d.thrustSL) * (1 - atm.frac)) * scale;
    const isp = d.ispSL + (d.ispVac - d.ispSL) * (1 - atm.frac);
    const mdot = thrustMax / Math.max(isp * G0_STD, 1);
    const got = drainFuel(v, p, d.fuelType, mdot * throttle * dt);
    const frac = mdot * throttle * dt > 0 ? got / (mdot * throttle * dt) : 0;
    const thrust = thrustMax * throttle * (d.fuelType ? frac : 1);
    if (thrust <= 0) continue;
    if (d.needsPower) v.power = Math.max(0, v.power - d.needsPower * dt);
    const gimbalMax = (d.gimbal || 0) * Math.PI / 180;
    // Side-mounted torches on the spaceplane are canted so their thrust runs through the centre of mass.
    const throughCom = v.profile === 'nova' && d.shape === 'nuclear';
    const lx = throughCom ? 0 : p.ox - props.cx;
    const ly = p.oy - props.cy;
    const w = localToWorld(lx, ly, v.angle);
    // Which way this nozzle must swing to turn the craft the way the stick asks (engines above the
    // centre of mass swing the opposite way to engines below it).
    const n0 = noseDir(v.angle - 0.01); const n1 = noseDir(v.angle + 0.01);
    const dT = (w.x * n1.y - w.y * n1.x) - (w.x * n0.y - w.y * n0.x);
    const gs = Math.abs(dT) < 1e-6 ? -1 : Math.sign(dT);
    const gimbal = clamp(gs * (stick * gimbalMax - v.angVel * 0.35), -gimbalMax, gimbalMax);
    p.thrNow = throttle * (d.fuelType ? frac : 1);
    p.gimNow = gimbal;
    const dirA = v.angle + gimbal;
    const dir = noseDir(dirA);
    fx += dir.x * thrust;
    fy += dir.y * thrust;
    torque += w.x * dir.y * thrust - w.y * dir.x * thrust;
    if (isActive || v === activeVessel(sim)) {
      sim.fx.push({
        type: 'plume', x: v.x + w.x, y: v.y + w.y, soi: v.soi,
        angle: dirA + Math.PI, plume: d.plume, scale: Math.min(3.2, 0.4 + thrust / 2.2e6),
        bells: p.activeBells || 1,
      });
    }
  }

  // SuperDraco abort burn and Draco translation/deorbit thrust.
  {
    const cap = v.parts.find((p) => !p.gone && (getPart(p.defId).superDraco || getPart(p.defId).draco));
    if (cap) {
      const cd = getPart(cap.defId);
      const nd = noseDir(v.angle);
      if (v.abort && v.abort.t < v.abort.burn) {
        v.abort.t += dt;
        fx += nd.x * v.abort.thrust; fy += nd.y * v.abort.thrust;
        v.landed = false;
        v.superDracoOn = true;
      } else v.superDracoOn = false;
      if (cd.draco && (v.dracoThrottle || 0) > 0) {
        fx += nd.x * cd.draco * v.dracoThrottle; fy += nd.y * cd.draco * v.dracoThrottle;
      }
    }
  }

  // Aero.
  const vx = v.vx;
  const vy = v.vy;
  const spd = Math.hypot(vx, vy);
  const vang = Math.atan2(vy, vx);
  const aoa = wrapPi(v.angle - vang);
  let axial = 0;
  let side = 0;
  let finK = 0;
  let wing = 0;
  let flap = 0;
  let chute = 0;
  let shield = 0;
  let belly = 0;
  let rcs = 0;
  let auth = 0;
  for (const p of v.parts) {
    if (p.gone) continue;
    const d = getPart(p.defId);
    axial += d.cdAxial * d.w * 0.85 + (d.shield ? 1.25 * Math.PI * (d.w / 2) ** 2 * d.shield : 0); // blunt capsules are draggy
    side += d.cdSide * d.w * Math.min(d.h, 18) * 0.12;
    finK += (d.fin || 0) + (d.grid || 0);
    wing += (d.wing || 0) * d.w;
    flap += d.flap || 0;
    shield += d.shield || 0;
    belly += d.belly || 0;
    rcs += d.rcs || 0;
    auth += d.torque || 0;
  }
  chute = chuteDrag(v);
  if (belly > 0) side += 28 * belly;
  const q = 0.5 * atm.rho * spd * spd;
  const cd = axial * Math.cos(aoa) ** 2 + side * Math.sin(aoa) ** 2 + chute;
  if (spd > 1 && atm.rho > 0) {
    const drag = q * Math.max(0.15, cd);
    fx += -(vx / spd) * drag;
    fy += -(vy / spd) * drag;
    // Blunt capsules fly with an offset centre of mass: a little lift (L/D about 0.3), held lift-up.
    const ld = v.parts.reduce((a, p) => Math.max(a, p.gone ? 0 : getPart(p.defId).liftLD || 0), 0);
    if (ld > 0 && !v.chute) {
      const nd = noseDir(v.angle);
      const fwd = (vx * nd.x + vy * nd.y) / spd;
      if (fwd < -0.6) {
        let px = -vy / spd; let py = vx / spd;
        const sgn = (px * v.x + py * v.y) * (v.liftDown ? -1 : 1) >= 0 ? 1 : -1;
        const lift = drag * ld * sgn;
        fx += px * lift; fy += py * lift;
      }
    }
    if (wing > 0) {
      const lift = q * wing * 0.35 * Math.sin(2 * aoa);
      fx += -(vy / spd) * lift;
      fy += (vx / spd) * lift;
    }
    torque += -finK * q * 1.8 * Math.sin(aoa);
    if (flap > 0 && spd > 40) {
      const target = (aoa >= 0 ? 1 : -1) * 1.15;
      torque += wrapPi(target - aoa) * q * flap * 0.55;
    }
  }

  // Under open canopies the capsule swings to hang beneath them (nose toward the chutes).
  if (chute > 0 && Math.hypot(v.vx, v.vy) > 2) {
    const want = Math.atan2(-v.vy, -v.vx);
    let da = want - v.angle; da = Math.atan2(Math.sin(da), Math.cos(da));
    v.angVel += (da * 1.6 - v.angVel * 1.8) * Math.min(1, chute / 200) * dt;
  }
  // RCS and wheels.
  if ((inp ? inp.rcs : false) || !isActive) {
    const use = inp ? stick : 0;
    torque += use * (auth + rcs * 14);
    if (isActive && sim.input.translate && Math.abs(sim.input.stickX) > 0.05) {
      const rd = rightDir(v.angle);
      const push = rcs * 2.2 * sim.input.stickX;
      fx += rd.x * push;
      fy += rd.y * push;
      torque += clamp(-v.angVel * 2.2, -1, 1) * auth;
    }
  } else {
    torque += stick * auth * 0.45;
  }

  // Sail continuous thrust even at warp 1.
  if (v.profile === 'helios' && v.sail && !v.landed) sailPush(sim, v, dt);

  if (v.landed && throttleCmd <= 0.02) {
    v.vx *= Math.max(0, 1 - 4 * dt);
    v.vy *= Math.max(0, 1 - 4 * dt);
    v.angVel *= Math.max(0, 1 - 3 * dt);
    return;
  }

  v.vx += (fx / props.m) * dt;
  v.vy += (fy / props.m) * dt;
  v.angVel += (torque / props.I) * dt;
  v.angVel *= Math.max(0, 1 - 0.15 * dt);
  v.x += v.vx * dt;
  v.y += v.vy * dt;
  v.angle = wrapPi(v.angle + v.angVel * dt);

  // Heat, g-load and skip-out (see reentry.js).
  {
    const burned = heatStep(v, atm, vx, vy, dt);
    for (const p of burned) {
      const d = getPart(p.defId);
      if (d.command || v.parts.filter((q) => !q.gone).length <= 1) { explode(sim, v, 'Burned up: ' + d.name); break; }
      p.gone = true;
      for (const c of v.parts) if (c.parent === p.uid) c.parent = null;
      if (v === activeVessel(sim)) note(sim, d.name + ' burned up');
      sim.fx.push({ type: 'explosion', x: v.x, y: v.y, soi: v.soi, big: false });
    }
    if (!v.exploded && !v.landed) {
      const crewed = v.parts.some((p) => !p.gone && (getPart(p.defId).command || 0) >= 3);
      const structLim = v.parts.reduce((m, p) => (p.gone ? m : Math.min(m, getPart(p.defId).maxG || 45)), 45);
      const why = gLoadStep(v, (fx - gx0) / props.m, (fy - gy0) / props.m, dt, crewed, structLim);
      if (why && atm.rho > 0) explode(sim, v, why);
    } else if (v.landed) v.gLoad = 1;
    const vr2 = (v.vx * v.x + v.vy * v.y) / r;
    const sk = skipStep(v, alt, vr2, body.atmHeight);
    if (sk) note(sim, sk);
  }

  // Power.
  const sunlit = true;
  v.power = clamp(v.power + (sunlit ? v.solar : 0) * dt - 0.4 * dt, 0, v.powerMax || 1);

  collide(sim, v, body, props);
  checkCatch(sim, v, body);
  checkSOI(sim, v);
}

function collide(sim, v, body, props) {
  if (v.exploded || v.caught) return;
  const r = Math.hypot(v.x, v.y) || 1;
  const ang = Math.atan2(v.y, v.x);
  const h = sampleHeight(body.terrain, ang);
  let groundR = body.radius + (body.ocean && h < 0 ? 0 : Math.max(0, h));
  let kind = body.ocean && h < 0 ? 'ocean' : 'ground';
  let pad = null;
  for (const p of platforms(sim)) {
    if (p.body !== body.id || p.catch) continue;
    const arc = p.half / body.radius;
    if (Math.abs(wrapPi(ang - p.angle)) < arc) {
      const deckR = body.radius + p.deck;
      if (deckR >= groundR - 2) {
        groundR = deckR;
        kind = p.kind;
        pad = p;
      }
    }
  }
  if (body.surface === 'gas' && r < body.radius - 400) {
    explode(sim, v, 'Crushed');
    return;
  }
  if (body.surface === 'star' && r < body.radius * 1.15) {
    explode(sim, v, 'Lost to the star');
    return;
  }
  const clear = clearance(v);
  const alt = r - groundR;
  const nrm = surfaceNormal(body, ang);
  const vn0 = v.vx * nrm.x + v.vy * nrm.y;
  if (alt > clear) {
    if (v.landed && alt > clear + 2) v.landed = false;
    return;
  }
  if (vn0 >= 0 && ((sim.input.throttle || 0) > 0.15 || v.superDracoOn) && alt > clear - 0.8) return;
  const vn = vn0;
  const upright = Math.abs(wrapPi(v.angle - ang));
  const legs = v.gear || v.parts.some((p) => !p.gone && getPart(p.defId).leg);
  let limit = 5;
  if (legs && v.gear) limit = 9;
  if (v.chute) limit = 11;
  if (kind === 'ocean' && !pad) limit = v.chute && v.parts.some((p) => !p.gone && getPart(p.defId).shield) ? 12 : 3;
  if (vn < -limit) {
    explode(sim, v, v.debrisName ? v.debrisName + ' impact' : kind === 'ocean' ? 'Lost at sea' : 'Hard landing');
    return;
  }
  const target = groundR + clear;
  if (vn < 0) {
    v.x = Math.cos(ang) * target;
    v.y = Math.sin(ang) * target;
    v.vx -= vn * nrm.x;
    v.vy -= vn * nrm.y;
  }
  const thrusting = (v === activeVessel(sim) ? sim.input.throttle : v.throttle) > 0.2 || !!v.superDracoOn;
  if (!thrusting) {
    v.vx *= 0.55;
    v.vy *= 0.55;
    v.angVel *= 0.5;
  }
  const speed = Math.hypot(v.vx, v.vy);
  if (!thrusting && speed < 4.5 && upright < 0.5 && vn > -limit) {
    const was = v.landed;
    v.landed = true;
    if (!was) {
      const tang = pad ? wrapPi(ang - pad.angle) * body.radius : 0;
      const fuelCap = v.parts.reduce((a, p) => a + (p.fuelMax || 0), 0);
      const fuel = v.parts.reduce((a, p) => a + (p.fuel || 0), 0);
      const firstTouch = v.flew && !v.landLogged;
      if (firstTouch) sim.log.landings.push({
        body: body.id,
        speed: Math.abs(vn),
        upright,
        kind,
        dist: Math.abs(tang),
        fuelFrac: fuelCap > 0 ? fuel / fuelCap : 1,
        t: sim.t,
        profile: v.profile,
        name: v.name,
      });
      if (v.chute && !v.chuteCut && v.parts.some((p) => !p.gone && getPart(p.defId).chute)) { v.chuteCut = true; note(sim, kind === 'ocean' ? 'Mains cut away' : 'Canopies released'); }
      if (firstTouch) {
        v.landLogged = true;
        v.landAlt = Math.hypot(v.x, v.y) - body.radius;
        sim.fx.push({ type: 'land', x: v.x, y: v.y, soi: v.soi, kind, r: groundR, soft: !!v.chute });
        if (kind === 'ocean') { v.splashed = true; note(sim, 'Splashdown'); } else note(sim, kind === 'barge' ? 'Landed on drone ship Of Course I Still Love You' : kind === 'pad' ? 'Landed at the zone' : `Landed on ${body.name}`);
      }
    }
  }
}

function checkCatch(sim, v, body) {
  if (v.exploded || v.landed || v.caught) return;
  // Only a booster that has actually flown and is coming back down can be caught.
  if (!(v.maxAlt > 3000)) return;
  const fins = v.parts.some((p) => !p.gone && getPart(p.defId).catchFin);
  if (!fins) return;
  for (const tower of platforms(sim)) {
    if (!tower.catch || tower.body !== body.id) continue;
    const ang = Math.atan2(v.y, v.x);
    const r = Math.hypot(v.x, v.y);
    const tang = wrapPi(ang - tower.angle) * body.radius;
    const alt = r - body.radius;
    const upright = Math.abs(wrapPi(v.angle - ang));
    const speed = Math.hypot(v.vx, v.vy);
    const target = tower.catchAlt;
    // The catch arms swing to meet a booster that holds close enough (they reach about 20 m either side).
    if (!sim.realistic && Math.abs(tang) < 20 && Math.abs(alt - target) < 14 && speed < 8) {
      v.vx += (Math.cos(tower.angle) * (body.radius + target) - v.x) * 0.8 * 0.016;
      v.vy += (Math.sin(tower.angle) * (body.radius + target) - v.y) * 0.8 * 0.016;
    }
    if (Math.abs(tang) < 8 && Math.abs(alt - target) < 8 && speed < 4.5 && upright < 0.28) {
      const perfect = Math.abs(tang) < 1.5 && speed < 2 && upright < 0.18;
      v.caught = true;
      v.landed = true;
      v.perfectCatch = perfect;
      v.vx = 0;
      v.vy = 0;
      v.angVel = 0;
      const rr = body.radius + target;
      v.x = Math.cos(tower.angle) * rr;
      v.y = Math.sin(tower.angle) * rr;
      v.angle = tower.angle;
      sim.log.catches.push({ perfect, tang, speed, t: sim.t, profile: v.profile });
      sim.fx.push({ type: 'catch', x: v.x, y: v.y, soi: v.soi, perfect });
      note(sim, perfect ? 'Perfect catch' : 'Caught');
    }
  }
}

function updateLog(sim) {
  const v = activeVessel(sim);
  if (!v || v.exploded) return;
  const body = sim.system[v.soi];
  const r = Math.hypot(v.x, v.y);
  const alt = r - body.radius;
  sim.log.maxAlt = Math.max(sim.log.maxAlt, alt);
  const spd = Math.hypot(v.vx, v.vy);
  sim.log.maxSpeed = Math.max(sim.log.maxSpeed, spd);
  const atm = atmosphere(body, alt);
  sim.log.maxQ = Math.max(sim.log.maxQ, 0.5 * atm.rho * spd * spd);
  if (alt > SPACE_ALT && !v.flagSpace) {
    v.flagSpace = true;
    note(sim, 'Space');
    sim.fx.push({ type: 'space' });
  }
  const orb = orbitFromState(body.mu, v.x, v.y, v.vx, v.vy);
  if (orb) {
    sim.log.apo = orb.apo - body.radius;
    sim.log.peri = orb.peri - body.radius;
    if (!orb.hyperbolic && orb.peri > body.radius + ORBIT_ALT && orb.apo > body.radius + ORBIT_ALT && alt > SPACE_ALT) {
      if (!sim.log.orbit) note(sim, 'Orbit');
      sim.log.orbit = true;
    }
    if (orb.hyperbolic && v.soi === 'earth' && alt > SPACE_ALT) sim.log.escaped = true;
  }
  const down = wrapPi(Math.atan2(v.y, v.x) - sim.launchAngle) * body.radius;
  sim.log.downrange = Math.max(sim.log.downrange, down);
  if (body.surface !== 'gas' && PLANETS.includes(body.id) && alt < 40000 && !sim.log.visited.includes(body.id)) {
    sim.log.visited.push(body.id);
  }
}

/** Trajectory-speed factor for a craft on its way home (1 = normal). */
function returnCompress(v) {
  if (!v || v.exploded || v.landed || v.caught) return 1;
  const k = v.retK || 1;
  return k > 1 ? k : 1;
}

export function step(sim, dt) {
  if (!(dt > 0)) return;
  dt = Math.min(dt, 0.05);
  consume(sim);
  const v = activeVessel(sim);
  if (sim.cinematics && v && !v.landed && !v.exploded) {
    const body = sim.system[v.soi];
    const alt = Math.hypot(v.x, v.y) - body.radius;
    const vr = (v.vx * v.x + v.vy * v.y) / Math.max(1, Math.hypot(v.x, v.y));
    if (v.gear && alt < 420 && alt > 2 && vr < -3 && (sim.input.throttle || 0) > 0.02) sim.timeScale = 0.42;
    else if (v.caught) sim.timeScale = 0.55;
    else sim.timeScale = 1;
  } else sim.timeScale = 1;

  const railsOk = canRails(sim);
  const warp = railsOk ? sim.warp : Math.min(sim.warp, 4);
  const total = dt * warp * sim.timeScale;
  if (railsOk) {
    rails(sim, total);
  } else {
    const h = 1 / 120;
    let left = total;
    let n = 0;
    while (left > 1e-6 && n < 60) {
      const d = Math.min(h, left);
      // Return time compression: a returning craft flies its trajectory COMP times faster than the
      // game clock, so a return fits in a few minutes of game time. Its own substeps stay <= 1/120 s.
      const kOf = new Map(sim.vessels.map((x) => [x, returnCompress(x)]));
      const ks = [...kOf.values()];
      const kmax = Math.max(1, ...ks);
      const sub = Math.max(1, Math.ceil(kmax - 1e-9));
      for (let q = 0; q < sub; q++) {
        sim.t += d / sub;
        applyNode(sim);
        for (let i = 0; i < sim.vessels.length; i++) {
          const vessel = sim.vessels[i];
          integrateVessel(sim, vessel, (d / sub) * (kOf.get(vessel) ?? 1), i === sim.active);
        }
      }
      left -= d;
      n++;
    }
  }
  for (const vessel of [...sim.vessels]) delayedSeparations(sim, vessel);
  updateLog(sim);
  // Keep plume fx from flooding memory. The renderer drains what it needs.
  if (sim.fx.length > 80) sim.fx.splice(0, sim.fx.length - 40);
}

export function orbitInfo(sim, v = activeVessel(sim)) {
  if (!v) return null;
  const body = sim.system[v.soi];
  const orb = orbitFromState(body.mu, v.x, v.y, v.vx, v.vy);
  if (!orb) return null;
  return {
    ...orb,
    body,
    alt: Math.hypot(v.x, v.y) - body.radius,
    apoAlt: Number.isFinite(orb.apo) ? orb.apo - body.radius : Infinity,
    periAlt: orb.peri - body.radius,
    speed: Math.hypot(v.vx, v.vy),
  };
}

export function predictPath(sim, v = activeVessel(sim), seconds = 6000, steps = 160) {
  if (!v) return { pts: [], encounters: [] };
  const pts = [];
  const encounters = [];
  let x = v.x;
  let y = v.y;
  let vx = v.vx;
  let vy = v.vy;
  let soi = v.soi;
  let t = sim.t;
  const h = seconds / steps;
  for (let i = 0; i < steps; i++) {
    const body = sim.system[soi];
    let orb = orbitFromState(body.mu, x, y, vx, vy);
    if (sim.node && !sim.node.done && t < sim.node.t && t + h >= sim.node.t && v.id === (sim.node.vesselId || v.id)) {
      const next = propagateOrbit(orb, sim.node.t - t);
      if (next) {
        const sp = Math.hypot(next.vx, next.vy) || 1;
        next.vx += (next.vx / sp) * (sim.node.prograde || 0);
        next.vy += (next.vy / sp) * (sim.node.prograde || 0);
        const rr = Math.hypot(next.x, next.y) || 1;
        next.vx += (next.x / rr) * (sim.node.radial || 0);
        next.vy += (next.y / rr) * (sim.node.radial || 0);
        orb = orbitFromState(body.mu, next.x, next.y, next.vx, next.vy);
        x = next.x; y = next.y; vx = next.vx; vy = next.vy;
      }
    }
    if (!orb) break;
    const next = propagateOrbit(orb, h);
    if (!next || !Number.isFinite(next.x)) break;
    x = next.x; y = next.y; vx = next.vx; vy = next.vy;
    t += h;
    for (const cid of body.children) {
      const child = sim.system[cid];
      const cs = bodyLocalState(sim.system, cid, t);
      if (Math.hypot(x - cs.x, y - cs.y) < child.soi) {
        encounters.push({ id: cid, t, x: cs.x, y: cs.y });
        x -= cs.x; y -= cs.y; vx -= cs.vx; vy -= cs.vy;
        soi = cid;
        break;
      }
    }
    if (soi !== body.id) {
      // switched; keep going in the new frame next loop
    } else if (body.parent && Math.hypot(x, y) > body.soi) {
      const cs = bodyLocalState(sim.system, body.id, t);
      x += cs.x; y += cs.y; vx += cs.vx; vy += cs.vy;
      soi = body.parent;
    }
    pts.push({ x, y, soi, t });
  }
  return { pts, encounters };
}

export function addNode(sim, opts) {
  const v = activeVessel(sim);
  if (!v) return;
  const info = orbitInfo(sim, v);
  let t = sim.t + (opts.inTime || 30);
  if (opts.at === 'apo' && info && !info.hyperbolic) t = sim.t + timeUntilNu(info, Math.PI);
  if (opts.at === 'peri' && info && !info.hyperbolic) t = sim.t + timeUntilNu(info, 0);
  sim.node = {
    t,
    prograde: opts.prograde || 0,
    radial: opts.radial || 0,
    vesselId: v.id,
    done: false,
  };
}

export function warpTo(sim, kind) {
  const v = activeVessel(sim);
  const info = orbitInfo(sim, v);
  if (!info) return;
  let dt = 0;
  if (kind === 'apo') dt = timeUntilNu(info, Math.PI);
  else if (kind === 'peri') dt = timeUntilNu(info, 0);
  else if (kind === 'node' && sim.node && !sim.node.done) dt = Math.max(0, sim.node.t - sim.t - 2);
  else if (kind === 'encounter') {
    const pred = predictPath(sim, v, 20000, 200);
    if (pred.encounters[0]) dt = Math.max(0, pred.encounters[0].t - sim.t - 8);
  }
  if (!(dt > 1)) return;
  const body = sim.system[v.soi];
  const alt = Math.hypot(v.x, v.y) - body.radius;
  if (body.atmHeight && alt < body.atmHeight * 0.55) {
    note(sim, 'Too low to warp');
    return;
  }
  const prev = sim.warp;
  sim.warp = 10000;
  rails(sim, dt);
  sim.warp = prev;
}

export function vehicleReadout(sim) {
  const v = activeVessel(sim);
  if (!v) return null;
  const props = massProps(v);
  const body = sim.system[v.soi];
  const info = orbitInfo(sim, v);
  const r = Math.hypot(v.x, v.y);
  const alt = r - body.radius;
  const atm = atmosphere(body, alt);
  let thrust = 0;
  for (const { p, d } of engineList(v)) {
    if (v.profile === 'nova') {
      const vac = atm.frac < 0.05;
      if (p.defId === 'engine-spike' && vac) continue;
      if (p.defId === 'engine-nuclear' && !vac) continue;
    }
    const scale = (p.activeBells || 1) / (d.bells || 1);
    const floor = sim.realistic ? d.realMin : d.funMin;
    const throttle = mapThrottle(v === activeVessel(sim) ? sim.input.throttle : v.throttle, floor);
    thrust += (d.thrustSL + (d.thrustVac - d.thrustSL) * (1 - atm.frac)) * scale * (throttle || 0);
  }
  const fuel = v.parts.reduce((a, p) => a + (p.fuel || 0), 0);
  const fuelMax = v.parts.reduce((a, p) => a + (p.fuelMax || 0), 0);
  const bells = v.parts.filter((p) => !p.gone && getPart(p.defId).presets);
  return {
    name: v.name,
    profile: v.profile,
    alt,
    speed: Math.hypot(v.vx, v.vy),
    vrad: (v.vx * v.x + v.vy * v.y) / r,
    mass: props.m,
    thrust,
    twr: thrust / (props.m * (body.mu / (r * r))),
    fuel,
    fuelMax,
    heat: v.heat,
    apo: info ? info.apoAlt : 0,
    peri: info ? info.periAlt : 0,
    ecc: info ? info.e : 0,
    body: body.name,
    bodyId: body.id,
    gear: v.gear,
    sas: sim.input.sas,
    translate: sim.input.translate,
    rcs: sim.input.rcs,
    warp: sim.warp,
    timeScale: sim.timeScale,
    landed: v.landed,
    caught: v.caught,
    exploded: v.exploded,
    chute: v.chute,
    sail: v.sail,
    hook: v.hook,
    bells: bells[0] ? bells[0].activeBells : null,
    presets: bells[0] ? getPart(bells[0].defId).presets : null,
    stage: v.activated,
    vessels: sim.vessels.length,
    angle: v.angle,
    angVel: v.angVel,
    throttle: sim.input.throttle,
    soi: v.soi,
    x: v.x,
    y: v.y,
    g: body.mu / (r * r),
  };
}

export function placeVessel(sim, v, x, y, vx, vy, angle) {
  v.x = x;
  v.y = y;
  v.vx = vx;
  v.vy = vy;
  if (angle != null) v.angle = angle;
  v.landed = false;
  v.exploded = false;
}

export function setPreset(v, bells) {
  for (const p of v.parts) {
    const d = getPart(p.defId);
    if (d.presets) p.activeBells = Math.min(p.bells, bells);
  }
}
