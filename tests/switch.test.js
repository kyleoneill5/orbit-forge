import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, launch, step, switchVessel } from '../src/sim.js';
import { makeBlueprint } from '../src/rockets.js';
import { guideAuto, guideRecovery, armRecovery, updateRecoveries } from '../src/recovery.js';

const speed = (v) => Math.hypot(v.vx, v.vy);
const thrust = (v) => v.parts.reduce((a, p) => a + (p.gone ? 0 : p.thrNow || 0), 0);

/** Ascend on autopilot to staging, then hand the controls to the player (manual upper stage). */
function toStaging() {
  const sim = createSim({ siteId: 'meridian', cinematics: true });
  launch(sim, makeBlueprint('aether'), 'meridian');
  for (let i = 0; i < 60 * 400 && sim.vessels.length < 2; i++) {
    guideAuto(sim);
    updateRecoveries(sim);
    const n0 = sim.vessels.length;
    step(sim, 1 / 60);
    if (sim.vessels.length > n0) armRecovery(sim, sim.vessels.slice(n0));
  }
  assert.equal(sim.vessels.length, 2, 'staged');
  return sim;
}
function run(sim, seconds, recoverActive = false) {
  for (let i = 0; i < seconds * 60; i++) {
    const v = sim.vessels[sim.active];
    if (recoverActive && v.recTgt) guideRecovery(sim, v.recTgt);
    updateRecoveries(sim);
    step(sim, 1 / 60);
  }
}

test('switching to the booster never cuts the upper stage engines (manual throttle, no autopilot)', () => {
  const sim = toStaging();
  const upper = sim.vessels[sim.active];
  sim.input.sas = 'prograde';
  sim.input.throttle = 0.8; // player is flying the upper stage by hand
  run(sim, 3);
  assert.ok(thrust(upper) > 0.5, 'upper burning before the switch');
  switchVessel(sim, 1);
  assert.notEqual(sim.vessels[sim.active], upper, 'now on the booster');
  const s0 = speed(upper);
  run(sim, 6, true);
  assert.ok(upper.autoInput.throttle > 0.5, 'upper throttle kept at ' + upper.autoInput.throttle);
  assert.ok(thrust(upper) > 0.5, 'upper engines still lit in the background');
  assert.ok(speed(upper) > s0 + 5, 'upper speed keeps rising: ' + s0.toFixed(0) + ' -> ' + speed(upper).toFixed(0));
  // Switch back: still lit, same throttle, plume on.
  switchVessel(sim, 1);
  assert.equal(sim.vessels[sim.active], upper);
  assert.ok(sim.input.throttle > 0.5, 'throttle carried back: ' + sim.input.throttle);
  run(sim, 1);
  assert.ok(thrust(upper) > 0.5, 'engines lit after switching back');
});

test('switching back to the booster mid-burn keeps the booster burn going', () => {
  const sim = toStaging();
  sim.input.throttle = 1;
  switchVessel(sim, 1);
  const booster = sim.vessels[sim.active];
  // Let its flight computer start a burn (boost-back or entry burn), then leave and come back mid-burn.
  let lit = false;
  for (let i = 0; i < 60 * 240 && !lit; i++) { guideRecovery(sim, booster.recTgt); updateRecoveries(sim); step(sim, 1 / 60); lit = thrust(booster) > 0.2 && sim.input.throttle > 0.2; }
  assert.ok(lit, 'booster burn started');
  switchVessel(sim, 1); // to the upper stage
  run(sim, 0.5);
  assert.ok(thrust(booster) > 0.1, 'booster keeps burning in the background');
  switchVessel(sim, 1); // back to the booster
  assert.equal(sim.vessels[sim.active], booster);
  assert.ok(sim.input.throttle > 0.1, 'booster throttle carried over: ' + sim.input.throttle);
  run(sim, 0.5, true);
  assert.ok(thrust(booster) > 0.1, 'booster burn not killed by the switch');
});
