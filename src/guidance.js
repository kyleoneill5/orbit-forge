import { getPart } from './parts.js';
import { pathCrossesDecoupler } from './build.js';
import { atmosphere } from './physics.js';
import { sampleHeight } from './terrain.js';
import { wrapPi, clamp } from './format.js';
import { activeVessel, orbitInfo, setPreset, vehicleReadout, worldPlatforms, ORBIT_ALT } from './sim.js';

function fuelLeft(v, enginePart, type) {
  let total = 0;
  for (const t of v.parts) {
    if (t.gone || !(t.fuel > 0)) continue;
    if (getPart(t.defId).fuelType !== type) continue;
    if (t.uid !== enginePart.uid && pathCrossesDecoupler(v.parts, enginePart.uid, t.uid)) continue;
    total += t.fuel;
  }
  return total;
}

export function stageStarved(v) {
  const engines = v.parts.filter((p) => !p.gone && getPart(p.defId).engine && p.stage <= v.activated);
  if (!engines.length) return true;
  for (const e of engines) {
    const d = getPart(e.defId);
    if (!d.fuelType) return false;
    if (fuelLeft(v, e, d.fuelType) > 1) return false;
  }
  return true;
}

function hasNext(v) {
  return v.parts.some((p) => !p.gone && p.stage > v.activated);
}

function ensureCanHover(v, body, r) {
  const cluster = v.parts.find((p) => !p.gone && getPart(p.defId).presets);
  if (!cluster) return;
  const presets = [...getPart(cluster.defId).presets].sort((a, b) => a - b);
  const alt = r - body.radius;
  const atm = atmosphere(body, Math.max(0, alt));
  const m = v.parts.reduce((a, p) => p.gone ? a : a + getPart(p.defId).dry + (p.fuel || 0), 0);
  const g = body.mu / (r * r);
  for (const n of presets) {
    setPreset(v, n);
    if (maxThrust(v, atm.frac) > m * g * 1.2) return;
  }
}

function maxThrust(v, atmFrac) {
  let t = 0;
  for (const p of v.parts) {
    if (p.gone) continue;
    const d = getPart(p.defId);
    if (!d.engine || p.stage > v.activated) continue;
    if (v.profile === 'nova') {
      const vac = atmFrac < 0.05;
      if (p.defId === 'engine-spike' && vac) continue;
      if (p.defId === 'engine-nuclear' && !vac) continue;
    }
    const scale = (p.activeBells || d.bells || 1) / (d.bells || 1);
    t += (d.thrustSL + (d.thrustVac - d.thrustSL) * (1 - atmFrac)) * scale;
  }
  return t;
}

function point(sim, angle, throttle) {
  sim.input.point = angle;
  sim.input.stickX = 0;
  sim.input.throttle = clamp(throttle, 0, 1);
  sim.input.sas = 'off';
}

export function guideAscent(sim) {
  const v = activeVessel(sim);
  if (!v || v.exploded) return;
  const body = sim.system[v.soi];
  const r = Math.hypot(v.x, v.y) || 1;
  const alt = r - body.radius;
  const radial = Math.atan2(v.y, v.x);
  const tx = -Math.sin(radial);
  const ty = Math.cos(radial);
  const vt = v.vx * tx + v.vy * ty;
  const vr = (v.vx * v.x + v.vy * v.y) / r;
  const info = orbitInfo(sim, v);
  const pro = Math.atan2(v.vy, v.vx);
  if (stageStarved(v) && hasNext(v)) {
    sim.commands.push('stage');
  }
  if (info && !info.hyperbolic && info.periAlt > ORBIT_ALT && info.apoAlt > ORBIT_ALT && alt > SPACE_MARGIN) {
    point(sim, pro, 0);
    return;
  }
  // Apoapsis is high enough. Coast, then burn level at the top to lift periapsis.
  if (info && !info.hyperbolic && info.apoAlt > 155000 && alt > 20000) {
    const near = info.apoAlt - alt < 20000 && vr < 90;
    point(sim, near ? pro : radial + Math.min(1.45, Math.max(0.4, pitchFromAlt(alt))), near && info.periAlt < ORBIT_ALT ? 1 : 0);
    return;
  }
  point(sim, radial + pitchFromAlt(alt), 1);
}

function groundAlt(body, angle) {
  const h = sampleHeight(body.terrain, angle);
  if (body.ocean && h < 0) return 0;
  return Math.max(0, h);
}

function pitchFromAlt(alt) {
  if (alt < 250) return 0;
  if (alt < 16000) return clamp((alt - 250) / 14000, 0, 1) * 1.05;
  if (alt < 30000) return 1.25;
  return 1.42;
}

const SPACE_MARGIN = 80000;

export function guideLand(sim, targetAngle, targetAlt = 2) {
  const v = activeVessel(sim);
  if (!v || v.exploded || v.landed || v.caught) return;
  const body = sim.system[v.soi];
  const r = Math.hypot(v.x, v.y) || 1;
  const radial = Math.atan2(v.y, v.x);
  const absolute = r - body.radius;
  const agl = absolute - groundAlt(body, radial);
  const alt = targetAlt > 40 ? absolute : agl;
  const vr = (v.vx * v.x + v.vy * v.y) / r;
  const tx = -Math.sin(radial);
  const ty = Math.cos(radial);
  const vt = v.vx * tx + v.vy * ty;
  const tang = wrapPi(radial - targetAngle) * body.radius;
  if (!v.gear && alt < 15000 && v.parts.some((p) => getPart(p.defId).leg)) sim.commands.push('gear');
  ensureCanHover(v, body, r);
  const atm = atmosphere(body, Math.max(0, alt));
  const T = Math.max(1, maxThrust(v, atm.frac));
  const m = vehicleReadout(sim).mass;
  const g = body.mu / (r * r);
  const hover = clamp((m * g) / T, 0, 1);
  const down = Math.max(0, -vr);
  const net = Math.max(1.2, T / m - g);
  const stop = (down * down) / (2 * net);
  const err = alt - targetAlt;
  if (err > stop + 28) {
    point(sim, radial, 0);
    return;
  }
  if (down > 3) {
    const tilt = clamp(vt / 500, -0.12, 0.12);
    point(sim, radial - tilt, 1);
    return;
  }
  const tilt = clamp(tang / 260, -0.18, 0.18) + clamp(vt / 220, -0.1, 0.1);
  const sink = Math.max(0, down - 1.2);
  const thr = err > 14 ? hover - 0.1 + sink * 0.12 : hover - 0.2 + sink * 0.18;
  point(sim, radial - tilt, thr);
}

export function bargeAngle(sim) {
  const pads = worldPlatforms(sim);
  return (pads.find((p) => p.kind === 'barge') || pads[0]).angle;
}

export function towerAngle(sim) {
  const pads = worldPlatforms(sim);
  return (pads.find((p) => p.catch) || pads[0]).angle;
}

/** Hohmann from the active vessel's orbit to a target radius in the same SOI. */
export function hohmann(sim, targetRadius) {
  const v = activeVessel(sim);
  const body = sim.system[v.soi];
  const r1 = Math.hypot(v.x, v.y);
  const a = (r1 + targetRadius) / 2;
  const vc = Math.sqrt(body.mu / r1);
  const vp = Math.sqrt(body.mu * (2 / r1 - 1 / a));
  return { dv: vp - vc, tof: Math.PI * Math.sqrt((a ** 3) / body.mu) };
}
