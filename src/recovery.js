/**
 * Booster recovery: boostback, entry burn, and a powered landing onto the pad, the drone ship, or the
 * catch tower. Also places the drone ship where the booster will come down, the way recovery ships
 * are stationed on the predicted track.
 */
import { getPart } from './parts.js';
import { atmosphere } from './physics.js';
import { sampleHeight } from './terrain.js';
import { worldPlatforms, step, setPreset, clearance, runCommands } from './sim.js';
import { wrapPi, clamp } from './format.js';

function geom(v) {
  let m = 0; let cy = 0; let minY = Infinity;
  for (const p of v.parts) {
    if (p.gone) continue;
    const d = getPart(p.defId);
    const pm = d.dry + (p.fuel || 0);
    m += pm; cy += p.oy * pm;
    minY = Math.min(minY, p.oy - d.h / 2);
  }
  return { m, cy: cy / Math.max(m, 1), minY };
}

function engines(v) {
  return v.parts.filter((p) => !p.gone && getPart(p.defId).engine && (p.stage <= v.activated || p.lit));
}

function maxThrust(v, atmFrac) {
  let t = 0;
  for (const p of engines(v)) {
    const d = getPart(p.defId);
    const scale = (p.activeBells || d.bells || 1) / (d.bells || 1);
    t += (d.thrustSL + (d.thrustVac - d.thrustSL) * (1 - atmFrac)) * scale;
  }
  return t;
}

function fuelOf(v) { return v.parts.reduce((a, p) => a + (p.gone ? 0 : (p.fuel || 0)), 0); }

/** Where should this craft land? Tower for catch-fin boosters, else the nearest pad or ship. */
export function recoveryTarget(sim, v) {
  if (!v || v.exploded || v.landed || v.caught) return null;
  if (!engines(v).length || fuelOf(v) <= 0) return null;
  const body = sim.system[v.soi];
  let pads = [];
  try { pads = worldPlatforms(sim).filter((p) => p.body === body.id); } catch { pads = []; }
  if (!pads.length) return null;
  const catchFins = v.parts.some((p) => !p.gone && getPart(p.defId).catchFin);
  const ang = Math.atan2(v.y, v.x);
  let best = null;
  const barge = pads.find((p) => p.kind === 'barge');
  if (barge && sim._bargePlaced && !catchFins) pads = [barge];
  for (const p of pads) {
    if (catchFins !== !!p.catch && pads.some((q) => !!q.catch === catchFins)) continue;
    const d = Math.abs(wrapPi(ang - p.angle));
    if (!best || d < best.d) best = { d, p };
  }
  if (!best) return null;
  const p = best.p;
  return { kind: p.catch ? 'tower' : p.kind, angle: p.angle, deck: p.catch ? null : p.deck, catchAlt: p.catchAlt || null, body: body.id };
}

/** Guidance for one frame. Writes sim.input for the active vessel. */
/** Point-mass impact prediction with drag, engines off. Returns the along-track miss in metres. */
export function predictImpact(sim, v, tgtAngle, surface, entryBurn = true) {
  const body = sim.system[v.soi];
  const R = body.radius;
  const G = geom(v);
  let cdA = 0;
  for (const p of v.parts) {
    if (p.gone) continue;
    const d = getPart(p.defId);
    cdA += d.cdAxial * d.w * 0.85;
  }
  cdA = Math.max(0.15, cdA);
  let fuel = fuelOf(v) - 0.18 * (v._fuel0 ?? fuelOf(v));
  let m = G.m;
  let x = v.x; let y = v.y; let vx = v.vx; let vy = v.vy;
  const dt = 0.5;
  for (let i = 0; i < 1600; i++) {
    const r = Math.hypot(x, y);
    const alt = r - R;
    if (alt <= surface) break;
    const g = body.mu / (r * r);
    const atm = atmosphere(body, Math.max(0, alt));
    const spd = Math.hypot(vx, vy);
    const dragA = spd > 0 ? (0.5 * atm.rho * spd * spd * cdA) / m : 0;
    let burnA = 0;
    const vr = (vx * x + vy * y) / r;
    if (entryBurn && fuel > 0 && vr < 0 && alt < 45000 && alt > 14000 && spd > 520 && atm.frac > 0.002) {
      const T = maxThrust(v, atm.frac);
      burnA = T / m;
      fuel -= (T / 3100) * dt;
      m -= (T / 3100) * dt;
    }
    const ax = -(x / r) * g - (spd > 0 ? (vx / spd) * (dragA + burnA) : 0);
    const ay = -(y / r) * g - (spd > 0 ? (vy / spd) * (dragA + burnA) : 0);
    vx += ax * dt; vy += ay * dt;
    x += vx * dt; y += vy * dt;
  }
  return wrapPi(Math.atan2(y, x) - tgtAngle) * R;
}

export function guideRecovery(sim, tgt, v = sim.vessels[sim.active], input = sim.input) {
  if (!v || v.exploded || v.landed || v.caught) return;
  if (v._fuel0 == null) v._fuel0 = fuelOf(v);
  const body = sim.system[v.soi];
  const R = body.radius;
  const r = Math.hypot(v.x, v.y);
  const rho = Math.atan2(v.y, v.x);
  const ux = v.x / r; const uy = v.y / r;
  const tx = -uy; const ty = ux;
  const vr = v.vx * ux + v.vy * uy;
  const vt = v.vx * tx + v.vy * ty;
  const g = body.mu / (r * r);
  const err = wrapPi(rho - tgt.angle) * R;
  const alt = r - R;
  const atm = atmosphere(body, Math.max(0, alt));
  const G = geom(v);
  const gearOff = v.gear ? 2.4 : 0.4;
  const bottom = Math.max(G.cy - G.minY + gearOff, clearance(v));
  let surface;
  if (tgt.kind === 'tower') surface = (tgt.catchAlt || 72);
  else if (tgt.deck != null) surface = Math.max(tgt.deck, Math.max(0, sampleHeight(body.terrain, tgt.angle)));
  else surface = Math.max(0, sampleHeight(body.terrain, rho));
  const h = alt - surface - (tgt.kind === 'tower' ? 0 : bottom);
  // Booster returns run a bit faster than the clock until the landing burn.
  const BK = RETURN_PACE.boostK;
  v.retK = v._lb || h < 3000 ? 1 : h < 6000 ? 1 + (BK - 1) * (h - 3000) / 3000 : BK;
  const T = Math.max(1, maxThrust(v, atm.frac));
  const aT = T / G.m;
  const aMax = aT - g;
  input.sas = 'off';
  input.stickX = 0;
  input.rcs = true; // cold-gas thrusters for the flip
  input.translate = false;
  const point = (ang, thr) => { input.point = ang; input.throttle = clamp(thr, 0, 1); };
  // Retrograde is meaningless when slow or still climbing low down: hold engines-down (nose up) instead,
  // so a booster dropped early never noses over and has to swing back before it can brake.
  const spdR = Math.hypot(v.vx, v.vy);
  const retro = (spdR < 90 || (vr > -40 && alt < 8000)) ? rho : Math.atan2(-v.vy, -v.vx);
  // Ballistic impact estimate, no drag.
  const tFall = (vr + Math.sqrt(Math.max(0, vr * vr + 2 * g * Math.max(0, h)))) / g;
  let pred = err + vt * tFall * (atm.frac > 0.2 ? 0.75 : 0.92);
  if (alt > 2500) {
    if (!(sim.t - (v._predT ?? -9) < (v._bbDone ? 0.5 : 0.15))) { v._predT = sim.t; v._pred = predictImpact(sim, v, tgt.angle, surface + 300); }
    pred = v._pred;
  }

  if (v.parts.some((p) => !p.gone && getPart(p.defId).leg) && !v.gear && h < 2500) v.gear = true;

  const spd0 = Math.hypot(v.vx, v.vy);
  const clusterAll = v.parts.find((p) => !p.gone && getPart(p.defId).presets);
  const fullAcc = clusterAll ? (() => { const keep = clusterAll.activeBells; setPreset(v, clusterAll.bells); const a = maxThrust(v, atm.frac) / G.m; setPreset(v, keep); return a; })() : aT;
  const stopD = (spd0 * spd0) / (2 * Math.max(1, fullAcc - g));
  if (h > Math.max(2500, stopD * 1.7 + 800)) {
    if (clusterAll) setPreset(v, clusterAll.bells);
    if (v._bbDone == null) { v._bbDone = false; v._bbSign = Math.sign(pred); }
    if (!v._bbDone && (Math.sign(pred) !== v._bbSign || Math.abs(pred) <= 600)) v._bbDone = true;
    if (!v._bbDone && Math.abs(pred) > 600 && alt > 12000 && fuelOf(v) > 0.3 * v._fuel0) {
      // Boostback: thrust along the track against the error, slightly lofted.
      const dir = pred > 0 ? -1 : 1;
      const ang = rho + Math.atan2(dir * 1, 0.18);
      const facing = Math.abs(wrapPi(v.angle - ang));
      // Engines stay lit at low thrust through the flip, the way real boosters swing round on gimbal.
      v._phase = 'boostback';
      point(ang, facing < 0.3 ? clamp(Math.abs(pred) / 10000, 0.25, 1) : 0.15);
      return;
    }
    if (Math.abs(pred) <= 600 || alt <= 12000) v._bbDone = true;
    // Coast engines-first; entry burn to keep the heat down.
    const spd = Math.hypot(v.vx, v.vy);
    const entry = vr < 0 && alt < 45000 && alt > 14000 && spd > 520 && atm.frac > 0.002 && fuelOf(v) > 0.18 * v._fuel0;
    // Aim the entry burn (and the fins) slightly off retrograde to walk the impact onto the target.
    const trim = atm.frac > 0.0005 ? clamp(pred / 2500, -0.32, 0.32) : 0;
    v._phase = entry ? 'entry' : 'coast';
    const aimE = retro - (entry ? trim : trim * 0.5);
    const offE = Math.abs(wrapPi(v.angle - aimE));
    // Never light the entry burn until the booster is actually pointing engines-first.
    point(aimE, entry ? (offE < 0.3 ? 1 : 0.12) : (offE > 0.6 && alt > 20000 ? 0.1 : 0));
    return;
  }
  // Fine engine selection for the landing burn.
  const cluster = v.parts.find((p) => !p.gone && getPart(p.defId).presets);
  if (cluster) {
    // Fewest engines that can still stop us with margin (inner engines for the final metres).
    const need = (vr * vr) / (2 * Math.max(1, h)) + g;
    const presets = [...getPart(cluster.defId).presets].sort((a, b) => a - b);
    for (const n of presets) {
      setPreset(v, n);
      const acc = maxThrust(v, atm.frac) / G.m;
      if (acc > need * 1.7 && acc > g * 1.8) break;
    }
  }
  const aT2 = Math.max(0.1, maxThrust(v, atm.frac) / G.m);
  const aNet = Math.max(0.5, aT2 - g);
  let vdes = -Math.max(1.5, Math.min(Math.sqrt(2 * 0.45 * aNet * Math.max(0, h)), 2 + 0.3 * Math.max(0, h - 2)));
  if (tgt.kind !== 'tower' && v._lb && h < 1.5 && Math.abs(vr) < 2.5) {
    // Last metre: just under hover thrust so it settles onto the legs softly and the engines can shut down.
    v._phase = 'landing';
    point(rho, h < 0.25 ? 0 : 0.85 * g / aT2);
    return;
  }
  if (tgt.kind !== 'tower' && Math.abs(err) > 8) {
    // Still off to the side: don't arrive at the deck before the sideways closure can finish (hover-slide in).
    const tLat = Math.abs(err) / Math.max(8, Math.abs(vt));
    vdes = Math.max(vdes, -Math.max(1.5, h / Math.max(1, tLat)));
  }
  // Tower: hold a little above the arms until lined up, then settle in.
  const hT = tgt.kind === 'tower' ? h - 35 * clamp((Math.abs(err) - 4) / 20, 0, 1) : h;
  if (tgt.kind === 'tower' && hT < 10) vdes = clamp(-hT * 0.35, -2.5, 2.5);
  // Braking curve: never carry more sideways speed than the tilt-limited engines can take off before the target.
  const aLat = tgt.kind === 'tower' ? 3 : 2;
  const vtDes = -Math.sign(err) * Math.min(150, Math.sqrt(2 * aLat * Math.abs(err)), Math.abs(err) * (h < 2500 ? 0.25 : 0.12));
  let ay = g + clamp((vdes - vr) * 2.2, -g, aNet);
  let ax = clamp((vtDes - vt) * 1.2, -0.6 * aT2, 0.6 * aT2);
  if (h < 60 && (tgt.kind === 'tower' ? Math.abs(err) < 40 : Math.abs(err) < 12 && Math.abs(vt) < 4)) {
    // Final metres: gentle, well-damped translation so the tilt never outruns the vehicle's slow rotation.
    ax = clamp(-vt * 0.9 - err * 0.12, -0.18 * aT2, 0.18 * aT2);
  }
  const need = Math.hypot(ax, ay);
  if (!v._lb && ay < g * 0.35 && h > 150) {
    // Not time to light yet: hold retrograde, trim the track with the fins.
    v._phase = 'glide';
    point(retro - clamp(pred / 2500, -0.25, 0.25), 0);
    void need;
    return;
  }
  v._phase = 'landing';
  v._lb = true;
  const tiltMax = h < 60 ? (tgt.kind !== 'tower' && Math.abs(vt) > 4 ? 0.22 : 0.12) : 0.45;
  const tilt = clamp(Math.atan2(ax, Math.max(ay, 0.5)), -tiltMax, tiltMax);
  // Vertical first: the throttle is set by what the vertical channel needs at this tilt.
  const thr = Math.min(1, Math.max(ay, 0) / (aT2 * Math.cos(tilt)));
  point(rho + tilt, thr < 0.02 ? 0.02 : thr);
  void aMax;
}

/** Station the drone ship where the booster will come down. */
export function placeRecoveryShip(sim, booster) {
  const site = sim.siteId;
  if (!booster || sim._bargePlaced) return;
  let pads = [];
  try { pads = worldPlatforms(sim); } catch { return; }
  if (!pads.some((p) => p.kind === 'barge')) return;
  const body = sim.system[booster.soi];
  const clone = {
    ...sim,
    vessels: [JSON.parse(JSON.stringify(booster))],
    active: 0,
    commands: [],
    fx: [],
    notes: [],
    log: JSON.parse(JSON.stringify(sim.log)),
    input: { stickX: 0, stickY: 0, throttle: 0, translate: false, sas: 'retrograde', rcs: true, point: null },
    warp: 1,
    cinematics: false,
  };
  const v = clone.vessels[0];
  for (let i = 0; i < 8000; i++) {
    const r = Math.hypot(v.x, v.y);
    if (r - body.radius < 2500 || v.exploded || v.landed) break;
    // Same entry profile as the real guidance, no boostback.
    const alt = r - body.radius;
    const spd = Math.hypot(v.vx, v.vy);
    clone.input.point = Math.atan2(-v.vy, -v.vx);
    clone.input.sas = 'off';
    const vrc = (v.vx * v.x + v.vy * v.y) / r;
    clone.input.throttle = vrc < 0 && alt < 45000 && alt > 14000 && spd > 520 ? 1 : 0;
    step(clone, 0.05);
  }
  let ang = Math.atan2(v.y, v.x);
  // Keep the ship on water: nearest ocean along the track.
  if (body.ocean && sampleHeight(body.terrain, ang) > 0) {
    for (let k = 1; k < 120; k++) {
      const step2 = (k * 1000) / body.radius;
      if (sampleHeight(body.terrain, ang + step2) < 0) { ang += step2 + 2000 / body.radius; break; }
      if (sampleHeight(body.terrain, ang - step2) < 0) { ang -= step2 + 2000 / body.radius; break; }
    }
  }
  const tang = (ang - (sim.launchAngle || 0)) * body.radius;
  sim.downrange = Math.max(20000, tang + v.vx * 0 + 600);
  sim._bargePlaced = true;
  void site;
}

/** Fuel left in the parts that will drop at the next staging event. */
export function lowerStageFuel(v) {
  const stages = [...new Set(v.parts.filter((p) => !p.gone).map((p) => p.stage))].sort((a, b) => a - b);
  const next = stages.find((s) => s > v.activated);
  if (next == null) return null;
  const by = new Map(v.parts.map((p) => [p.uid, p]));
  let fuel = 0; let max = 0;
  for (const p of v.parts) {
    if (p.gone || !(p.fuelMax > 0)) continue;
    let cur = p; let drops = false; let guard = 0;
    while (cur && guard++ < 50) {
      const d = getPart(cur.defId);
      if (d.decoupler && cur.stage === next) { drops = true; break; }
      cur = by.get(cur.parent);
    }
    if (drops) { fuel += p.fuel; max += p.fuelMax; }
  }
  return max > 0 ? { fuel, max, frac: fuel / max } : null;
}


/** Ascent autopilot: vertical rise, gravity turn, coast to apoapsis, circularise. Stages itself. */
export function guideAuto(sim, opt = {}) {
  const v = sim.vessels[sim.active];
  if (!v || v.exploded) return { done: false };
  const body = sim.system[v.soi];
  const targetAlt = opt.targetAlt || 150000;
  const r = Math.hypot(v.x, v.y);
  const rho = Math.atan2(v.y, v.x);
  const ux = v.x / r; const uy = v.y / r;
  const vr = v.vx * ux + v.vy * uy;
  const vt = v.vx * -uy + v.vy * ux;
  const alt = r - body.radius;
  const input = sim.input;
  input.sas = 'off';
  input.stickX = 0;
  input.rcs = true; // cold-gas thrusters for the flip
  input.translate = false;
  const atm = atmosphere(body, Math.max(0, alt));
  const vCirc = Math.sqrt(body.mu / r);
  const eps = (v.vx * v.vx + v.vy * v.vy) / 2 - body.mu / r;
  const a = eps < 0 ? -body.mu / (2 * eps) : Infinity;
  const hm = r * vt;
  const e = Math.sqrt(Math.max(0, 1 + (2 * eps * hm * hm) / (body.mu * body.mu)));
  const apoAlt = eps < 0 ? a * (1 + e) - body.radius : Infinity;
  const periAlt = eps < 0 ? a * (1 - e) - body.radius : -Infinity;
  const info = { apoAlt, periAlt };
  // Staging.
  const lf = lowerStageFuel(v);
  const legs = (p) => { const d = getPart(p.defId); return d.leg || d.catchFin; };
  const recoverable = lf && v.parts.some((p) => !p.gone && legs(p) && p.stage <= v.activated);
  const firing = v.parts.some((p) => (p.thrNow || 0) > 0.01);
  const busy = v.pending || v.ignDelay > 0;
  if (lf && !busy) {
    const reserve = recoverable ? 0.12 : 0;
    const fastEnough = recoverable && alt > 22000 && Math.hypot(v.vx, v.vy) > vCirc * 0.5;
    const dry = lf.frac <= reserve + 0.002 || ((input.throttle || 0) > 0.1 && !firing);
    if (dry || fastEnough) { sim.commands.push('stage'); return { staged: true, info }; }
  }
  if (!lf && !busy && (input.throttle || 0) > 0.1 && !firing && v.parts.some((p) => !p.gone && p.stage > v.activated)) sim.commands.push('stage');
  // Fairing off once out of the thick air.
  if (alt > 70000 && v.parts.some((p) => !p.gone && getPart(p.defId).fairing && p.stage === v.activated + 1) && !busy) sim.commands.push('stage');
  if (periAlt > 110000) {
    input.point = Math.atan2(v.vy, v.vx);
    input.throttle = 0;
    return { done: true, info };
  }
  const G = geom(v);
  const g = body.mu / (r * r);
  const aT = maxThrust(v, atm.frac) / Math.max(1, G.m);
  const prograde = Math.atan2(v.vy, v.vx);
  // Phase A: climb and turn until the apoapsis reaches the target.
  // Saturn V: the S-IC never throttles. Once the trajectory is lofted enough it is dropped and the S-II
  // lights straight away and flies the rest of the climb.
  if (v.profile === 'saturn' && !v._apCoast && apoAlt >= targetAlt * 0.5 && lf && !busy && v.parts.some((p) => !p.gone && p.defId === 'tank-sic')) {
    sim.commands.push('stage');
    return { staged: true, info };
  }
  if (!(apoAlt >= targetAlt) && !v._apCoast) {
    let pitch;
    if (alt < 300) pitch = Math.PI / 2;
    else if (alt < 16000) pitch = Math.PI / 2 - Math.pow((alt - 300) / 15700, 0.7) * 0.85;
    else pitch = Math.max(0.12, (Math.PI / 2 - 0.85) - ((alt - 16000) / 30000) * 0.55);
    // Never let the climb stall: pitch up if vertical speed sinks too low below the target.
    if (alt > 16000 && vr < 120 && alt < targetAlt * 0.8) pitch = Math.max(pitch, 0.35);
    input.point = rho + (Math.PI / 2 - pitch);
    input.throttle = atm.frac > 0.3 && Math.hypot(v.vx, v.vy) > 350 ? 0.8 : 1;
    return { done: false, info, phase: 'ascent' };
  }
  v._apCoast = true;
  // Phase B: coast to apoapsis.
  const dvNeed = Math.max(0, Math.sqrt(body.mu / (body.radius + apoAlt)) - vt * r / (body.radius + apoAlt));
  const burnT = dvNeed / Math.max(0.2, aT);
  const gEff = Math.max(0.3, g - (vt * vt) / r);
  const tApo = Math.max(0, vr) / gEff;
  if (tApo > burnT * 0.55 + 2 && alt < apoAlt - 200) {
    input.point = prograde;
    input.throttle = 0;
    return { done: false, info, phase: 'coast' };
  }
  // Phase C: circularise along the horizon, pitching to hold vertical speed near zero.
  // Past apoapsis and falling: lean up hard so the burn stops the descent instead of pumping the apoapsis.
  input.point = rho + Math.PI / 2 - clamp(-vr * 0.012, -0.35, vt > vCirc ? 1.1 : 0.35);
  input.throttle = clamp(Math.max((vCirc * 1.02 - vt) / 40, -vr / 60), 0.1, 1);
  return { done: false, info, phase: 'circularize' };
}


/**
 * Hand freshly separated boosters to their own flight computers. Side boosters fly home to the landing
 * zone (one each side of it), a single core booster goes to the drone ship, catch-fin boosters to the tower.
 */
export function armRecovery(sim, fresh) {
  const out = [];
  const can = fresh.filter((v) => !v.exploded && engines(v).length && fuelOf(v) > 0
    && v.parts.some((p) => !p.gone && (getPart(p.defId).leg || getPart(p.defId).catchFin)));
  if (!can.length) return out;
  const pads = (() => { try { return worldPlatforms(sim); } catch { return []; } })();
  const pad = pads.find((p) => p.kind === 'pad');
  if (can.length >= 2 && pad) {
    // Pair of side boosters: return to launch site, split across the zone.
    can.forEach((v, i) => {
      const off = (i % 2 === 0 ? -1 : 1) * 20 / sim.system[v.soi].radius;
      v.recTgt = { kind: 'pad', angle: pad.angle + off, deck: pad.deck, catchAlt: null, body: pad.body };
      v.autoInput = { stickX: 0, stickY: 0, throttle: 0, translate: false, sas: 'off', rcs: true, point: null };
      out.push(v);
    });
    return out;
  }
  for (const v of can) {
    const fins = v.parts.some((p) => !p.gone && getPart(p.defId).catchFin);
    if (!fins && pad && pad.body === v.soi) {
      // Staged early and close to home (slow and near the site): fly straight back to the zone, no ship needed.
      const body = sim.system[v.soi];
      const r = Math.hypot(v.x, v.y);
      const vt = (v.vx * -v.y + v.vy * v.x) / r;
      let dAng = Math.atan2(v.y, v.x) - pad.angle;
      dAng = Math.atan2(Math.sin(dAng), Math.cos(dAng));
      if (Math.abs(dAng) * body.radius < 15000 && Math.abs(vt) < 450) {
        v.recTgt = { kind: 'pad', angle: pad.angle, deck: pad.deck, catchAlt: null, body: pad.body };
        v.autoInput = { stickX: 0, stickY: 0, throttle: 0, translate: false, sas: 'off', rcs: true, point: null };
        out.push(v);
        continue;
      }
    }
    if (!fins) placeRecoveryShip(sim, v);
    const tgt = recoveryTarget(sim, v);
    if (!tgt) continue;
    v.recTgt = tgt;
    v.autoInput = { stickX: 0, stickY: 0, throttle: 0, translate: false, sas: 'off', rcs: true, point: null };
    out.push(v);
  }
  return out;
}

/** Fly every booster that is under its own flight computer (not the craft the player is flying). */
export function updateRecoveries(sim) {
  for (let i = 0; i < sim.vessels.length; i++) {
    const v = sim.vessels[i];
    if (!v.autoInput || i === sim.active) continue;
    if (v.exploded || v.landed || v.caught) { v.autoInput.throttle = 0; continue; }
    if (v.autoAscent) {
      // An upper stage left on autopilot keeps flying itself to orbit, staging included.
      const sa = sim.active; const si = sim.input; const sc = sim.commands;
      sim.active = i; sim.input = v.autoInput; sim.commands = [];
      const r = guideAuto(sim);
      runCommands(sim);
      sim.active = sa; sim.input = si; sim.commands = sc;
      if (r.done) { v.autoAscent = false; v.autoInput.throttle = 0; v.autoInput.point = null; v.autoInput.sas = 'prograde'; }
      continue;
    }
    if (v.recTgt) guideRecovery(sim, v.recTgt, v, v.autoInput);
  }
}


// ——————————————————— Capsule abort and return from orbit ———————————————————

function capsuleState(sim, v) {
  const body = sim.system[v.soi];
  const r = Math.hypot(v.x, v.y);
  const alt = r - body.radius;
  const vr = (v.vx * v.x + v.vy * v.y) / r;
  const spd = Math.hypot(v.vx, v.vy);
  return { body, r, alt, vr, spd, rho: Math.atan2(v.y, v.x), retro: Math.atan2(v.vy, v.vx) + Math.PI };
}

function chuteSchedule(sim, v, s) {
  const has = (k) => v.parts.some((p) => !p.gone && getPart(p.defId).chute && (getPart(p.defId).chuteKind || (p.defId === 'drogue' ? 'drogue' : 'main')) === k);
  const drogues = has('drogue');
  if (!drogues && !has('main')) return;
  if (!v.chute && s.vr < 0 && s.alt < 6500 && s.spd < 235 && (drogues || s.spd < 100)) sim.commands.push('chute');
  else if (v.chute === 1 && drogues && s.vr < 0 && s.alt < 2200 && s.spd < 100) sim.commands.push('chute');
}

/** After a launch abort: burn, coast, drop the trunk, turn shield-first, drogues, mains, touchdown. */
export function guideAbort(sim) {
  const v = sim.vessels[sim.active];
  if (!v || !v.abort || v.exploded) return { done: true };
  const s = capsuleState(sim, v);
  const input = sim.input;
  input.throttle = 0;
  input.sas = 'off';
  input.rcs = true;
  if (v.abort.t < v.abort.burn) {
    // Climb away, canted a little downrange so the capsule clears the pad and the vehicle.
    if (v.abort.aim == null) v.abort.aim = s.alt < 2000 ? s.rho - 0.12 : Math.atan2(v.vy, v.vx);
    input.point = v.abort.aim;
    v.abort.phase = 'burn';
    return { done: false, phase: 'burn' };
  }
  if (v.abort.phase === 'burn') v.abort.phase = 'coast';
  if (v.abort.phase === 'coast') {
    input.point = Math.atan2(v.vy, v.vx);
    if (s.vr < 0) { v.abort.phase = 'descent'; sim.commands.push('trunk'); }
    return { done: false, phase: 'coast' };
  }
  input.point = s.retro;
  chuteSchedule(sim, v, s);
  if (v.landed) { v.abort.phase = 'down'; return { done: true, phase: 'down' }; }
  return { done: false, phase: 'descent' };
}

/**
 * Return from orbit: retro burn (main engine if any, else the Draco thrusters) down to the entry
 * perigee, close the nose, drop the trunk above the air, fly shield-first and bring out the chutes.
 */
// Return pacing: returns are flown faster than the game clock (and belly-landing ships from a
// steeper deorbit) so that deorbit burn to touchdown takes about 2-3 minutes of game time.
export const RETURN_PACE = { shipPeri: -200000, shipK: 3, capK: 8.5, boostK: 1.9 };
function tuneReturnPace(v, s) {
  const live = v.parts.filter((p) => !p.gone);
  const shielded = live.some((p) => getPart(p.defId).shield);
  const belly = !shielded && live.some((p) => getPart(p.defId).belly);
  v.retBelly = belly;
  if (v.landed) { v.retK = 1; return; }
  const gh = s.body.terrain ? sampleHeight(s.body.terrain, s.rho) : 0;
  const h = s.alt - Math.max(0, gh);
  if (belly) {
    // Real time again from the flip / landing burn down.
    v.retK = v.ret && v.ret.flip ? 1 : RETURN_PACE.shipK;
  } else {
    // Capsules: ease back to real time for the last stretch under the mains.
    const K = RETURN_PACE.capK;
    v.retK = h < 250 ? 1 : h < 900 ? 1 + (K - 1) * (h - 250) / 650 : K;
  }
}

export function guideReturn(sim, opt = {}) {
  const v = sim.vessels[sim.active];
  if (!v || v.exploded) return { done: true };
  const s = capsuleState(sim, v);
  tuneReturnPace(v, s);
  const body = s.body;
  const input = sim.input;
  input.sas = 'off';
  input.rcs = true;
  const targetPeri = opt.peri ?? (v.retBelly ? RETURN_PACE.shipPeri : 30000);
  const eps = (v.vx * v.vx + v.vy * v.vy) / 2 - body.mu / s.r;
  const hm = v.x * v.vy - v.y * v.vx;
  const e = Math.sqrt(Math.max(0, 1 + (2 * eps * hm * hm) / (body.mu * body.mu)));
  const a = eps < 0 ? -body.mu / (2 * eps) : Infinity;
  const peri = eps < 0 ? a * (1 - e) - body.radius : -Infinity;
  if (!v.ret) v.ret = { phase: 'deorbit' };
  const engines = v.parts.some((p) => !p.gone && getPart(p.defId).engine && (p.fuel > 0 || v.parts.some((q) => !q.gone && q.fuel > 0)));
  const nose = v.parts.find((p) => !p.gone && getPart(p.defId).nose);
  if (v.ret.phase === 'deorbit') {
    input.point = s.retro;
    const aligned = Math.abs(((v.angle - s.retro + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.08;
    if (s.alt < (body.atmHeight || 0)) { v.ret.phase = 'entry'; }
    else if (peri > targetPeri && !(peri <= 30000 && deorbitFloorHit(v))) {
      if (aligned) { if (engines) input.throttle = 1; else v.dracoThrottle = 1; }
      return { done: false, phase: 'deorbit', peri };
    } else { input.throttle = 0; v.dracoThrottle = 0; v.ret.phase = 'coast'; if (peri > targetPeri + 1000) { sim.notes.push({ t: sim.t, text: 'Deorbit burn cut short: keeping landing reserve' }); sim.log.notes.push('Deorbit burn cut short: keeping landing reserve'); } sim.notes.push({ t: sim.t, text: 'Deorbit burn complete' }); sim.log.notes.push('Deorbit burn complete'); ventExcess(sim, v); }
  }
  input.throttle = 0;
  v.dracoThrottle = 0;
  if (nose && nose.open) sim.commands.push('nose');
  if (v.ret.phase === 'coast' && s.alt < (body.atmHeight || 0) + 15000) {
    if (v.parts.some((p) => !p.gone && !p.fired && getPart(p.defId).entrySep)) sim.commands.push('trunk');
    v.ret.phase = 'entry';
  }
  const live = v.parts.filter((p) => !p.gone);
  const shielded = live.some((p) => getPart(p.defId).shield);
  const belly = !shielded && live.some((p) => getPart(p.defId).belly);
  const chutes = live.some((p) => getPart(p.defId).chute && !p.ripped);
  const fuel = live.reduce((t, p) => t + (p.fuel || 0), 0);
  const va = Math.atan2(v.vy, v.vx);
  if (v.ret.phase === 'entry' && !chutes && engines && fuel > 0) {
    // Powered vehicles (Starship, boosters): fall belly-first or engines-first, then flip and burn to a stop.
    if (!v.ret.vented) ventExcess(sim, v);
    const gh = body.terrain ? sampleHeight(body.terrain, s.rho) : 0;
    const h = Math.max(0, s.alt - Math.max(body.ocean ? 0 : -1e9, gh) - clearance(v));
    const spd = s.spd;
    const { thrust, mass } = thrustMass(v);
    const g = body.mu / (s.r * s.r);
    const aMax = thrust / Math.max(1, mass);
    // Flip with enough height left to turn upright and stop: suicide-burn distance plus margin.
    const stop = (spd * spd) / (2 * Math.max(2, aMax * 0.8 - g));
    if (!v.ret.flip && h < 15000 && h < stop * 2 + 1500 + spd * 5 && spd < 1200) { v.ret.flip = true; sim.notes.push({ t: sim.t, text: 'Flip and landing burn' }); sim.log.notes.push('Flip and landing burn'); }
    if (v.ret.flip) {
      input.point = s.retro;
      const aligned = Math.abs(Math.atan2(Math.sin(v.angle - s.retro), Math.cos(v.angle - s.retro))) < 0.5;
      // Deceleration needed to arrive at the water at 2 m/s, plus gravity, as a share of full thrust.
      const vt = -2;
      const need = s.vr < vt ? (s.vr * s.vr - vt * vt) / (2 * Math.max(1, h - 1)) : 0;
      if (!v.ret.burn && (need + g) > aMax * 0.45) v.ret.burn = true;
      let thr = v.ret.burn ? (need + g) / Math.max(0.1, aMax) : 0;
      if (v.ret.burn && s.vr > -1) thr = Math.min(thr, g / Math.max(0.1, aMax) * 0.9);
      input.throttle = aligned || v.ret.burn ? Math.max(0, Math.min(1, thr)) : 0;
      if (h < 0.5 || v.landed) input.throttle = 0;
    } else {
      input.point = belly ? bellyAttitude(v, s, va) : s.retro;
    }
  } else {
    input.point = belly ? bellyAttitude(v, s, va) : s.retro;
  }
  if (v.ret.phase === 'entry') chuteSchedule(sim, v, s);
  if (v.landed) { input.throttle = 0; return { done: true, phase: 'down' }; }
  return { done: false, phase: v.ret.phase, peri };
}

/** Thrust available now (sea-level rating) and current mass. */
function thrustMass(v) {
  let thrust = 0; let mass = 0;
  for (const p of v.parts) {
    if (p.gone) continue;
    const d = getPart(p.defId);
    mass += (d.dry || 0) + (p.fuel || 0);
    if (!d.engine) continue;
    // Same rules as the engine model: sea-level thrust low down, the active share of a cluster's bells.
    if (v.profile === 'nova' && p.defId === 'engine-nuclear') continue;
    thrust += (d.thrustSL || 0) * ((p.activeBells || d.bells || 1) / (d.bells || 1));
  }
  return { thrust, mass };
}

/**
 * Propellant kept for a propulsive landing: flip, landing burn and a generous hover margin for a human
 * flying it by hand (about 8% of Starship's tanks, 1.3x dry mass), capped at 10% of tank capacity for
 * small craft. 0.15x dry mass (0.9% on Starship) left no margin at all.
 */
export function landingReserve(v) {
  const live = v.parts.filter((p) => !p.gone);
  const dry = live.reduce((t, p) => t + (getPart(p.defId).dry || 0), 0);
  const cap = live.reduce((t, p) => t + (p.fuelMax || 0), 0);
  return Math.min(dry * 1.3, cap * 0.1);
}

/** Propulsive landers: stop the deorbit burn before it eats the landing reserve. */
function deorbitFloorHit(v) {
  const live = v.parts.filter((p) => !p.gone);
  if (live.some((p) => getPart(p.defId).shield)) return false;
  if (!live.some((p) => getPart(p.defId).belly)) return false;
  return live.reduce((t, p) => t + (p.fuel || 0), 0) <= landingReserve(v);
}

/** Before entry, a reusable vehicle dumps the propellant it will not need, keeping a landing reserve. */
function ventExcess(sim, v) {
  v.ret.vented = true;
  if (v.parts.some((p) => !p.gone && getPart(p.defId).shield)) return;
  const dry = v.parts.reduce((t, p) => t + (p.gone ? 0 : getPart(p.defId).dry || 0), 0);
  const fuel = v.parts.reduce((t, p) => t + (p.gone ? 0 : p.fuel || 0), 0);
  const bellyShip = v.parts.some((q) => !q.gone && getPart(q.defId).belly);
  const keep = bellyShip ? landingReserve(v) : dry * 0.15;
  if (fuel <= keep * 1.05) return;
  const k = keep / fuel;
  for (const p of v.parts) if (!p.gone && p.fuel) p.fuel *= k;
  sim.notes.push({ t: sim.t, text: 'Venting excess propellant' });
  sim.log.notes.push('Venting excess propellant');
}

/** Belly-first entry: nose about 70 degrees above the flight path, the tiled side into the wind. */
function bellyAttitude(v, s, va) {
  const up = s.rho;
  const c1 = va + 1.22; const c2 = va - 1.22;
  const upness = (a) => Math.cos(a - up);
  return upness(c1) > upness(c2) ? c1 : c2;
}

/** Distance from the vessel's centre to its lowest point (good enough for a landing burn). */
function groundClear(v) {
  let lo = 0;
  for (const p of v.parts) if (!p.gone) lo = Math.min(lo, (p.oy || 0) - getPart(p.defId).h / 2);
  const cy = v.parts.filter((p) => !p.gone).reduce((t, p) => t + (p.oy || 0), 0) / Math.max(1, v.parts.filter((p) => !p.gone).length);
  return Math.abs(cy - lo);
}
