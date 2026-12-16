/** Shared helpers for re-entry tests across the fleet (not a test file itself). */
import { createSim, launch, step } from '../src/sim.js';
import { makeBlueprint } from '../src/rockets.js';
import { guideAuto, guideReturn, armRecovery, updateRecoveries } from '../src/recovery.js';

export const ids = (v) => v.parts.filter((p) => !p.gone).map((p) => p.defId);

/** Fly a preset on autopilot until stop(sim) is true. Returns the sim. */
export function flyUntil(id, stop, maxS = 1500) {
  const bp = makeBlueprint(id);
  const site = bp.site || 'meridian';
  const sim = createSim({ siteId: site });
  launch(sim, bp, site);
  let done = false;
  for (let i = 0; i < 60 * maxS; i++) {
    if (!done && guideAuto(sim).done) done = true;
    updateRecoveries(sim);
    const n0 = sim.vessels.length;
    step(sim, 1 / 60);
    if (sim.vessels.length > n0) armRecovery(sim, sim.vessels.slice(n0));
    if (stop(sim, done)) break;
  }
  sim._done = done;
  return sim;
}

/** Put vessel v alone at the top of the air (a0 m) on a descending path at gam degrees, speed m/s. */
export function placeEntry(sim, v, gam, speed, a0 = 95000) {
  const body = sim.system[v.soi];
  const ang = Math.atan2(v.y, v.x);
  v.x = Math.cos(ang) * (body.radius + a0); v.y = Math.sin(ang) * (body.radius + a0);
  const ux = Math.cos(ang), uy = Math.sin(ang); const g = gam * Math.PI / 180;
  v.vx = (-uy * Math.cos(g) - ux * Math.sin(g)) * speed; v.vy = (ux * Math.cos(g) - uy * Math.sin(g)) * speed;
  v.angle = Math.atan2(v.vy, v.vx) + Math.PI; v.angVel = 0;
  v.landed = false; v.recTgt = null; v.autoInput = null; v.abort = null; v.flew = true; v.landLogged = false;
  v.ret = { phase: 'entry' };
  sim.vessels = [v]; sim.active = 0; sim.input.throttle = 0;
  return v;
}

/** Let the return autopilot fly v until it lands, is lost or skips. */
export function flyEntry(sim, maxS = 1500) {
  const v = sim.vessels[sim.active];
  const out = { maxPlasma: 0, maxFlux: 0, maxG: 0, minAlt: Infinity };
  for (let i = 0; i < 60 * maxS; i++) {
    guideReturn(sim);
    step(sim, 1 / 60);
    out.maxPlasma = Math.max(out.maxPlasma, v.plasma || 0);
    out.maxFlux = Math.max(out.maxFlux, v.flux || 0);
    if (!v.chute) out.maxG = Math.max(out.maxG, v.gLoad || 0);
    if (v.exploded || v.landed || v.skipped) break;
  }
  out.v = v; out.notes = sim.log.notes.slice(); out.exploded = !!v.exploded; out.landed = !!v.landed; out.skipped = !!v.skipped;
  out.burned = out.notes.some((n) => /Burned up|burned up/.test(n)); out.crushed = out.notes.some((n) => /Crushed|Broke up/.test(n));
  return out;
}
