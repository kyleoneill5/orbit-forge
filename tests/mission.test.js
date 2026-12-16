import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, launch, step, orbitInfo } from '../src/sim.js';
import { makeBlueprint } from '../src/rockets.js';
import { guideAuto, armRecovery, updateRecoveries } from '../src/recovery.js';

/** Fly a whole mission the way the game does: autopilot on the upper stage, boosters fly themselves home. */
function fly(id) {
  const bp = makeBlueprint(id);
  const site = bp.site || 'meridian';
  const sim = createSim({ siteId: site, cinematics: true });
  launch(sim, bp, site);
  let done = false;
  let tDone = 0;
  const armed = [];
  for (let i = 0; i < 60 * 1200; i++) {
    if (!done && guideAuto(sim).done) { done = true; tDone = sim.t; }
    updateRecoveries(sim);
    const n0 = sim.vessels.length;
    step(sim, 1 / 60);
    if (sim.vessels.length > n0) armed.push(...armRecovery(sim, sim.vessels.slice(n0)));
    if (done && sim.t > tDone + 2 && armed.every((v) => v.landed || v.exploded || v.caught)) break;
    if (sim.vessels[sim.active].exploded) break;
  }
  return { sim, done, armed, orbit: orbitInfo(sim, sim.vessels[sim.active]) };
}

test('Falcon 9 reaches orbit and its booster lands on the drone ship', () => {
  const { sim, done, armed, orbit } = fly('aether');
  assert.ok(done, sim.notes.map((n) => n.text).join(' / '));
  assert.ok(orbit.periAlt > 100000, 'periapsis ' + orbit.periAlt);
  assert.equal(armed.length, 1);
  assert.equal(armed[0].recTgt.kind, 'barge');
  assert.ok(armed[0].landed && !armed[0].exploded, 'booster ' + JSON.stringify(sim.log.landings));
});

test('Falcon Heavy: side boosters land at the zone, core on the drone ship', () => {
  const { done, armed, orbit } = fly('heavy');
  assert.ok(done);
  assert.ok(orbit.periAlt > 100000);
  assert.equal(armed.length, 3);
  assert.deepEqual(armed.map((v) => v.recTgt.kind).sort(), ['barge', 'pad', 'pad']);
  for (const b of armed) assert.ok(b.landed && !b.exploded, b.recTgt.kind + ' booster lost');
});

test('Starship hot-stages, reaches orbit, and the booster is caught by the tower', () => {
  const { sim, done, armed, orbit } = fly('colossus');
  assert.ok(done);
  assert.ok(orbit.periAlt > 100000);
  assert.ok(sim.notes.some((n) => n.text === 'Hot staging'));
  assert.equal(armed.length, 1);
  assert.ok(armed[0].caught, 'not caught');
});
