import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, launch, step, orbitInfo } from '../src/sim.js';
import { makeBlueprint } from '../src/rockets.js';
import { guideAuto } from '../src/recovery.js';

test('Saturn V flies the real sequence and reaches a stable orbit on autopilot', () => {
  const sim = createSim({ siteId: 'meridian' });
  launch(sim, makeBlueprint('saturn'), 'meridian');
  let done = false;
  for (let i = 0; i < 60 * 1500 && !done; i++) {
    if (guideAuto(sim).done) done = true;
    step(sim, 1 / 60);
    assert.ok(!sim.vessels[sim.active].exploded, 'exploded: ' + sim.log.notes.join('/'));
  }
  const n = sim.log.notes;
  const at = (s) => n.indexOf(s);
  assert.ok(done, 'autopilot finished');
  assert.ok(at('Centre engine cutoff') >= 0 && at('Centre engine cutoff') < at('Stage'), 'S-IC centre engine cuts off before staging');
  assert.ok(at('Escape tower jettisoned') > at('Stage'), 'escape tower goes after S-II ignition');
  assert.ok(at('Interstage away') > at('Stage'), 'aft interstage drops after S-II ignition');
  const v = sim.vessels[sim.active];
  const oi = orbitInfo(sim, v);
  assert.ok(oi.periAlt > 90000 && oi.apoAlt < 400000, 'orbit ' + oi.apoAlt + ' x ' + oi.periAlt);
  const ids = v.parts.filter((p) => !p.gone).map((p) => p.defId);
  assert.ok(ids.includes('apollo-cm') && ids.includes('tank-sivb') && !ids.includes('les') && !ids.includes('tank-sic'));
});
