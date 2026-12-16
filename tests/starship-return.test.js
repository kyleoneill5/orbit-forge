import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/sim.js';
import { guideReturn, armRecovery, updateRecoveries } from '../src/recovery.js';
import { flyUntil } from './fleet-entry.mjs';

// Starship return from orbit, flown the way the browser does it: the ascent autopilot takes the stack to
// orbit, then the return guidance ("Return home") flies the deorbit burn, belly-first entry, flip and
// landing burn. Frame dt and time warp vary, as they do between desktop, mobile and a loaded machine.
function starshipReturn(dt, warp) {
  const sim = flyUntil('colossus', (s, done) => done, 1500);
  sim.warp = warp;
  let v = sim.vessels[sim.active];
  for (let i = 0; i < 20000 / dt && !v.landed && !v.exploded; i++) {
    guideReturn(sim);
    updateRecoveries(sim);
    sim.holdRails = false; // main.js sets this only for the ascent autopilot and booster recovery
    const n0 = sim.vessels.length;
    step(sim, dt);
    if (sim.vessels.length > n0) armRecovery(sim, sim.vessels.slice(n0));
    v = sim.vessels[sim.active];
  }
  return { sim, v, notes: sim.log.notes.slice() };
}

for (const [dt, warp] of [[1 / 60, 1], [1 / 30, 4], [0.05, 4], [0.05, 1]]) {
  test('Starship return from orbit: belly-flop, flip and landing burn, down intact (dt ' + dt.toFixed(3) + ', warp ' + warp + ')', () => {
    const o = starshipReturn(dt, warp);
    const say = o.notes.join(' / ');
    assert.ok(o.notes.includes('Deorbit burn complete'), say);
    assert.ok(o.notes.includes('Flip and landing burn'), say);
    assert.ok(o.v.landed && !o.v.exploded, say);
    assert.ok(o.notes.includes('Landed on Earth'), say);
  });
}
