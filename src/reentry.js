/**
 * Re-entry physics for every vessel: convective heating that scales with v^3 * sqrt(rho), per-part
 * heat-shield (ablator) budgets, radiative cooling, burn-up, plasma glow, g-load, crew crush limits,
 * atmospheric skip-out, and parachutes that rip if they open too fast.
 */
import { getPart } from './parts.js';

const SIGMA = 5.67e-8;
export const G0 = 9.80665;

/** Tuning for the game's scaled planet (orbital speed near 1.7 km/s). Heating ~ K * sqrt(rho) * v^3. */
export const RE = {
  K: 3e-3, // W/m^2 per (sqrt(kg/m^3) * (m/s)^3)
  wake: 0.06, // fraction of the windward flux reaching leeward parts
  ablatorPerM2: 2.2e8, // J of ablation per m^2 of a full-strength shield
  bellyPerM2: 2e9, // reusable tiles re-radiate instead of ablating: a budget no normal entry exhausts
  tileMaxFlux: 3.0e6, // W/m^2 the tiles can reject; a steep, fast entry overwhelms them
  crewG: 7.5, // a crewed capsule is crushed above this sustained g-load
  structG: 45, // anything breaks up above this
  crushHold: 1.0, // seconds above the limit before it breaks
  plasmaFlux: 2.2e5,
  skin: 12,
  shieldMaxFlux: 2.0e6, // W/m^2 an ablator can carry away // kg of skin per m^2 that heats up // flux that makes a fully white sheath
};

/** Thermal properties of one part. */
export function thermal(d) {
  const steel = /silver|ship/.test(d.shape) || d.belly;
  const maxTemp = d.maxTemp || (d.shield ? 2200 : d.engine ? 1900 : steel ? 1650 : d.fairing || d.nose ? 1500 : d.chute ? 900 : 1250);
  const cp = d.cp || (steel ? 500 : 900);
  return { maxTemp, cp };
}

function partArea(d) { return Math.PI * d.w * Math.max(0.5, Math.min(d.h, 40)); }

export function initThermal(p) {
  const d = getPart(p.defId);
  if (p.temp == null) p.temp = 290;
  if (p.abl == null) {
    const disk = Math.PI * (d.w / 2) ** 2;
    p.abl = (d.shield || 0) * disk * RE.ablatorPerM2 + (d.belly || 0) * d.w * Math.min(d.h, 40) * RE.bellyPerM2;
    p.abl0 = p.abl;
  }
}

/**
 * Heat every part of the vessel for one step.
 * vxRel, vyRel: air-relative velocity. Returns the list of parts that burned up this step.
 */
export function heatStep(v, atm, vxRel, vyRel, dt) {
  if (v.chuteT != null) v.chuteT += dt;
  const spd = Math.hypot(vxRel, vyRel);
  const rho = atm.rho || 0;
  const flux = rho > 0 ? RE.K * Math.sqrt(rho) * spd ** 3 : 0;
  v.flux = flux;
  v.heatLoad = (v.heatLoad || 0) + flux * dt;
  // Only hypersonic flow ionises: no glow at subsonic or low supersonic speeds even in thick air.
  const vAir = Math.hypot(vxRel, vyRel);
  // On this small planet orbital speed is ~1.75 km/s, so the glow starts near 1.3 km/s (Mach ~25 scaled).
  v.plasma = Math.min(1, flux / RE.plasmaFlux) * Math.min(1, Math.max(0, (vAir - 1400) / 250));
  const nose = { x: Math.cos(v.angle), y: Math.sin(v.angle) };
  const right = { x: Math.sin(v.angle), y: -Math.cos(v.angle) };
  // Flow comes from the direction of travel. In the vessel frame (x right, y nose):
  const fx = spd > 1 ? (vxRel * right.x + vyRel * right.y) / spd : 0;
  const fy = spd > 1 ? (vxRel * nose.x + vyRel * nose.y) / spd : 0;
  v.flowLocal = { x: fx, y: fy };
  const live = v.parts.filter((p) => !p.gone);
  let smax = -Infinity;
  for (const p of live) {
    const d = getPart(p.defId);
    // The leading edge of the part along the flow.
    const s = p.ox * fx + p.oy * fy + (Math.abs(fx) * d.w + Math.abs(fy) * d.h) / 2;
    p._lead = s;
    if (s > smax) smax = s;
  }
  const burned = [];
  let hot = 0;
  // A tiled vehicle flying belly-first shelters its flaps, engines and wings in the lee of its tiles.
  const tiled = Math.abs(fx) > 0.5 && live.some((p) => getPart(p.defId).belly);
  for (const p of live) {
    initThermal(p);
    const d = getPart(p.defId);
    const th = thermal(d);
    // Only the outer skin soaks up the heat pulse, not the whole part.
    const m = Math.max(40, Math.min(d.dry + (p.fuel || 0) * 0.05, RE.skin * partArea(d)));
    // Windward parts take the full flux on their exposed face; the rest sit in the wake.
    const windward = p._lead >= smax - 1.2 || (Math.abs(fx) > 0.6 && p._lead >= smax - Math.max(2, d.w));
    const face = d.w * (Math.abs(fy) * d.w * 0.78 + Math.abs(fx) * Math.min(d.h, 40) * 0.5);
    let q = flux * face * (windward && !(tiled && !d.belly) ? 1 : RE.wake) * dt;
    // Which way does this part's shield face? Capsule shields face aft (-y), belly tiles face sideways.
    let cover = 0;
    if (d.shield) cover = Math.max(0, -fy);
    if (d.belly) cover = Math.max(cover, Math.abs(fx) * 0.9 + Math.max(0, -fy) * 0.3);
    if (cover > 0 && p.abl > 0 && q > 0) {
      // An ablator can only carry away so much flux; a steep, fast pulse overwhelms it.
      const cap = (d.shield ? RE.shieldMaxFlux : RE.tileMaxFlux) * face * dt;
      const take = Math.min(p.abl, q * 0.95 * Math.min(1, cover * 1.25), cap);
      p.abl -= take;
      q -= take;
    }
    p.temp += q / (m * th.cp);
    // Radiate to space.
    const rad = SIGMA * 0.8 * (p.temp ** 4 - 250 ** 4) * partArea(d) * dt / (m * th.cp);
    p.temp = Math.max(250, p.temp - rad);
    // Heat soaks inward and the skin cools between pulses: without new heating it settles back to
    // ambient within a minute or so (in vacuum and in slow, thick air alike).
    if (q < 1e-9 * dt + 1e-6) p.temp += (290 - p.temp) * Math.min(1, dt / 20);
    // A shield's high temperature rating only holds while ablator is left.
    const maxT = d.shield && !(p.abl > 0) ? Math.min(th.maxTemp, 1250) : th.maxTemp;
    p.heatFrac = Math.max(0, (p.temp - 290) / (maxT - 290));
    if (p.heatFrac > hot) hot = p.heatFrac;
    if (p.temp > maxT && spd > 150) burned.push(p);
  }
  v.heatFrac = hot;
  const sh = live.filter((p) => p.abl0 > 0);
  v.shieldFrac = sh.length ? sh.reduce((a, p) => a + Math.max(0, p.abl), 0) / sh.reduce((a, p) => a + p.abl0, 0) : null;
  return burned;
}

/** Track g-load from aero + thrust forces; returns a reason string if the vessel is crushed. */
export function gLoadStep(v, ax, ay, dt, crewed, structLimit = RE.structG) {
  const g = Math.hypot(ax, ay) / G0;
  v.gLoad = v.gLoad == null ? g : v.gLoad + (g - v.gLoad) * Math.min(1, dt * 8);
  if (!(v.maxG > v.gLoad)) v.maxG = v.gLoad;
  const lim = crewed ? Math.min(RE.crewG, structLimit) : structLimit;
  if (v.gLoad > lim) v.gOver = (v.gOver || 0) + dt; else v.gOver = 0;
  if (v.gOver > RE.crushHold) return crewed ? 'Crushed at ' + v.gLoad.toFixed(0) + ' g' : 'Broke up at ' + v.gLoad.toFixed(0) + ' g';
  return null;
}

/** Notice a skip: the vessel dipped into the air from above and came back out still climbing. */
export function skipStep(v, alt, vr, atmTop) {
  const was = v._prevAlt;
  v._prevAlt = alt;
  if (was == null || !atmTop) return null;
  if (was >= atmTop && alt < atmTop && vr < 0) { v.inAtm = true; v.entryFlux = 0; return null; }
  if (v.inAtm) v.entryFlux = Math.max(v.entryFlux || 0, v.flux || 0);
  if (v.inAtm && was < atmTop && alt >= atmTop && vr > 0) { v.inAtm = false; v.skipped = (v.skipped || 0) + 1; return 'Skipped out of the atmosphere'; }
  if (v.landed) v.inAtm = false;
  return null;
}

export function chuteKind(d) {
  if (!d.chute) return null;
  return d.chuteKind || (d.id === 'drogue' ? 'drogue' : 'main');
}

/**
 * Open the next parachute set. Drogues first (if fitted), then mains (drogues are cut away).
 * Any canopy opened above its rated speed is torn off.
 */
export function deployChutes(v, airSpeed) {
  const parts = v.parts.filter((p) => !p.gone && getPart(p.defId).chute);
  if (!parts.length) { v.chute = Math.min(2, (v.chute || 0) + 1); return []; }
  const hasDrogue = parts.some((p) => chuteKind(getPart(p.defId)) === 'drogue');
  v.chute = Math.min(2, (v.chute || 0) + 1);
  const opening = hasDrogue ? (v.chute === 1 ? 'drogue' : 'main') : 'main';
  v.chuteT = 0; // canopies take a few seconds to inflate (reefing)
  const notes = [];
  let ripped = 0;
  for (const p of parts) {
    const d = getPart(p.defId);
    if (chuteKind(d) !== opening || p.ripped) continue;
    // A reefed first stage of a main-only set tolerates more speed.
    const lim = (d.ripSpeed || (opening === 'drogue' ? 260 : 110)) * (!hasDrogue && v.chute === 1 ? 1.6 : 1);
    if (airSpeed > lim) { p.ripped = true; ripped++; }
  }
  if (ripped) notes.push((opening === 'drogue' ? 'Drogues' : 'Mains') + ' ripped at ' + airSpeed.toFixed(0) + ' m/s');
  else notes.push((opening === 'drogue' ? 'Drogues' : 'Mains') + ' deployed');
  return notes;
}

/** Drag area from parachutes in their current state. */
export function chuteDrag(v) {
  if (!v.chute || v.chuteCut) return 0;
  const parts = v.parts.filter((p) => !p.gone && !p.ripped && getPart(p.defId).chute);
  const hasDrogue = v.parts.some((p) => !p.gone && getPart(p.defId).chute && chuteKind(getPart(p.defId)) === 'drogue');
  let a = 0;
  // Reefed inflation over about four seconds keeps the opening shock to a few g.
  const infl = Math.min(1, ((v.chuteT ?? 99) / 4) ** 2);
  for (const p of parts) {
    const d = getPart(p.defId);
    const k = chuteKind(d);
    const n = d.chuteCount || 1;
    if (hasDrogue) {
      if (k === 'drogue' && v.chute === 1) a += d.chute * 90 * n * Math.max(0.05, infl);
      if (k === 'main' && v.chute >= 2) a += d.chute * 90 * n * Math.max(0.02, infl);
    } else a += d.chute * (v.chute >= 2 ? 90 : 28) * n * Math.max(0.1, infl);
  }
  return a;
}
