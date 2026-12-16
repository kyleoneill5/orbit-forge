import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/sim.js';
import { getPart } from '../src/parts.js';
import { guideReturn, armRecovery, updateRecoveries, landingReserve } from '../src/recovery.js';
import { flyUntil } from './fleet-entry.mjs';

// Return home must never burn or vent into the landing reserve. Each case starts from a real ascent
// (real starting propellant, autopilot to orbit), optionally with less propellant left as a player who
// flew a sloppy ascent would have, then flies "Return home" to touchdown and logs the fuel it had.
const fuelOf = (v) => v.parts.reduce((t, p) => t + (p.gone ? 0 : p.fuel || 0), 0);
const maxOf = (v) => v.parts.reduce((t, p) => t + (p.gone ? 0 : p.fuelMax || 0), 0);
const dryOf = (v) => v.parts.reduce((t, p) => t + (p.gone ? 0 : getPart(p.defId).dry || 0), 0);
const orbit = {};
const fromOrbit = (id) => structuredClone(orbit[id] ??= flyUntil(id, (s, d) => d, 1500));

function fly(id, left = 1) {
  const sim = fromOrbit(id);
  let v = sim.vessels[sim.active];
  for (const p of v.parts) if (p.fuel) p.fuel *= left;
  const max = maxOf(v); const dry = dryOf(v); const start = fuelOf(v); const reserve = landingReserve(v);
  const t0 = sim.t; let burnAt = null; let minPre = Infinity;
  for (let i = 0; i < 60 * 1200 && !v.landed && !v.exploded && !v.skipped; i++) {
    guideReturn(sim); updateRecoveries(sim); sim.holdRails = false;
    const n0 = sim.vessels.length; step(sim, 1 / 60);
    if (sim.vessels.length > n0) armRecovery(sim, sim.vessels.slice(n0));
    v = sim.vessels[sim.active];
    const f = fuelOf(v);
    if (v.ret && v.ret.burn) { if (burnAt == null) burnAt = f; } else minPre = Math.min(minPre, f);
  }
  const pct = (x) => (x == null ? '-' : (100 * x / max).toFixed(2) + '%');
  const o = { start, minPre, burnAt, touch: fuelOf(v), dry, max, reserve, dur: sim.t - t0, v, notes: sim.log.notes.slice(-6) };
  console.log('[fuel] ' + id + ' start ' + pct(start) + ' | min before landing burn ' + pct(minPre) + ' | landing burn start ' + pct(burnAt) + ' | touchdown ' + pct(o.touch) + ' | reserve ' + pct(reserve) + ' | ' + o.dur.toFixed(0) + ' s game | ' + o.notes.join(' / '));
  return o;
}

for (const [id, left] of [['colossus', 1], ['colossus', 0.2], ['colossus', 0.12], ['nova', 1]]) {
  test('Return home keeps the landing reserve: ' + id + ' from orbit with ' + Math.round(left * 100) + '% of its orbit propellant', () => {
    const o = fly(id, left);
    const say = o.notes.join(' / ');
    assert.ok(o.v.landed && !o.v.exploded, 'down intact: ' + say);
    assert.ok(o.burnAt != null, 'landing burn flown: ' + say);
    // Never below the reserve before the landing burn (small tolerance for RCS and the flip).
    const minReserve = left >= 0.2 ? o.reserve * 0.97 : Math.min(o.reserve, o.start) * 0.9;
    assert.ok(o.minPre >= minReserve, 'fuel before landing burn ' + (100 * o.minPre / o.max).toFixed(2) + '% < reserve ' + (100 * o.reserve / o.max).toFixed(2) + '%');
    // A comfortable margin left at touchdown for a hand-flown landing (Kyle ran dry at 1%).
    assert.ok(o.touch >= 0.04 * o.max, 'left at touchdown ' + (100 * o.touch / o.max).toFixed(2) + '% (want >= 4%)');
    if (left >= 0.2 && id === 'colossus') assert.ok(o.dur >= 100 && o.dur <= 200, 'return took ' + o.dur.toFixed(0) + ' s of game time');
  });
}
