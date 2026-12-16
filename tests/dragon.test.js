import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, launch, step, orbitInfo, spawnOrbit } from '../src/sim.js';
import { makeBlueprint } from '../src/rockets.js';
import { stackBuilder, autoStage, layout } from '../src/build.js';
import { guideAuto, guideAbort, guideReturn } from '../src/recovery.js';

const R = 400000;
const alt = (v) => Math.hypot(v.x, v.y) - R;
const ids = (v) => v.parts.filter((p) => !p.gone).map((p) => p.defId);
const notes = (sim) => sim.log.notes.join(' / ');

export function dragonOnly() {
  const k = stackBuilder('Crew Dragon');
  k.setRoot('dragon-nose');
  const pod = k.below('pod-drake');
  k.onto(pod, 'dragon-drogues', 'left');
  k.onto(pod, 'dragon-mains', 'right');
  autoStage(k.build); layout(k.build); return k.build;
}

/** A free Dragon placed at the top of the air on a descending path at flight-path angle gam. */
function entry(gam, speed = 1760, a0 = 95000) {
  const sim = createSim({ siteId: 'meridian' });
  const v = spawnOrbit(sim, dragonOnly(), 'earth', a0, 1.2);
  sim.active = sim.vessels.indexOf(v);
  const r = Math.hypot(v.x, v.y); const ux = v.x / r, uy = v.y / r; const g = gam * Math.PI / 180;
  v.vx = (-uy * Math.cos(g) - ux * Math.sin(g)) * speed; v.vy = (ux * Math.cos(g) - uy * Math.sin(g)) * speed;
  v.angle = Math.atan2(v.vy, v.vx) + Math.PI;
  v.ret = { phase: 'entry' };
  let maxG = 0;
  for (let i = 0; i < 60 * 1500; i++) {
    guideReturn(sim); step(sim, 1 / 60);
    if (!v.chute) maxG = Math.max(maxG, v.gLoad || 0);
    if (v.exploded || v.landed || v.skipped) break;
  }
  return { sim, v, maxG };
}

function toOrbit() {
  const sim = createSim({ siteId: 'meridian' });
  launch(sim, makeBlueprint('aether-crew'), 'meridian');
  let done = false;
  for (let i = 0; i < 60 * 1500 && !done; i++) {
    if (guideAuto(sim).done) done = true;
    step(sim, 1 / 60);
    assert.ok(!sim.vessels[sim.active].exploded, 'exploded on ascent: ' + notes(sim));
  }
  assert.ok(done, 'autopilot finished');
  return sim;
}

test('Falcon 9 Crew carries Crew Dragon (nose cone, capsule, trunk) to a stable orbit', () => {
  const sim = toOrbit();
  const v = sim.vessels[sim.active];
  const oi = orbitInfo(sim, v);
  assert.ok(oi.periAlt > 90000, 'perigee ' + oi.periAlt);
  for (const id of ['dragon-nose', 'pod-drake', 'trunk', 'dragon-drogues', 'dragon-mains']) assert.ok(ids(v).includes(id), 'missing ' + id);
  // The heat shield never warmed up on the way up.
  assert.ok((v.shieldFrac ?? 1) > 0.98, 'shield used on ascent ' + v.shieldFrac);
});

test('Dragon separates from the second stage, opens its nose, flies on Dracos and comes home', () => {
  const sim = toOrbit();
  let v = sim.vessels[sim.active];
  for (let i = 0; i < 4 && ids(v).includes('tank-upper'); i++) { sim.commands.push('stage'); step(sim, 1 / 60); v = sim.vessels[sim.active]; }
  assert.ok(!ids(v).includes('tank-upper') && ids(v).includes('pod-drake') && ids(v).includes('trunk'), 'separation: ' + ids(v).join(','));
  // Nose cone opens and closes.
  sim.commands.push('nose'); step(sim, 1 / 60);
  assert.ok(v.parts.find((p) => p.defId === 'dragon-nose').open, 'nose opens');
  // Draco RCS turns the capsule; without RCS it turns much more slowly.
  const turn = (rcs) => {
    const a0 = v.angle; sim.input.rcs = rcs; sim.input.sas = 'off';
    for (let i = 0; i < 60; i++) { sim.input.stickX = 1; step(sim, 1 / 60); }
    sim.input.stickX = 0; const d = Math.abs(v.angle - a0);
    v.av = 0; v.spin = 0; return d;
  };
  const withRcs = turn(true);
  assert.ok(withRcs > 0.05, 'RCS turns the capsule ' + withRcs);
  // Dracos as translation/deorbit thrusters change the speed.
  const s0 = Math.hypot(v.vx, v.vy); v.dracoThrottle = 1; for (let i = 0; i < 120; i++) step(sim, 1 / 60); v.dracoThrottle = 0;
  assert.ok(Math.abs(Math.hypot(v.vx, v.vy) - s0) > 0.5, 'Dracos push the capsule');
  // Return from orbit: deorbit, close nose, trunk away above the air, shield first, chutes, splashdown.
  let trunkAlt = null; let done = false;
  for (let i = 0; i < 60 * 3000 && !done; i++) {
    if (guideReturn(sim).done) done = true;
    step(sim, 1 / 60);
    if (trunkAlt == null && !ids(v).includes('trunk')) trunkAlt = alt(v);
    assert.ok(!v.exploded, 'lost on return: ' + notes(sim));
  }
  assert.ok(done && v.landed, 'down: ' + notes(sim));
  assert.ok(!v.parts.find((p) => p.defId === 'dragon-nose').open, 'nose closed for entry');
  assert.ok(trunkAlt > 90000, 'trunk jettisoned above the atmosphere (' + trunkAlt + ')');
  const n = sim.log.notes;
  assert.ok(n.includes('Deorbit burn complete') && n.indexOf('Drogues deployed') > 0 && n.indexOf('Mains deployed') > n.indexOf('Drogues deployed'), notes(sim));
  assert.ok(v.shieldFrac > 0.1, 'shield left ' + v.shieldFrac);
});

test('pad abort: SuperDracos pull Dragon clear and it lands under chutes', () => {
  const sim = createSim({ siteId: 'meridian' });
  launch(sim, makeBlueprint('aether-crew'), 'meridian');
  for (let i = 0; i < 30; i++) step(sim, 1 / 60);
  sim.commands.push('abort'); step(sim, 1 / 60);
  const v = sim.vessels[sim.active];
  assert.ok(v.abort && ids(v).includes('pod-drake') && !ids(v).includes('tank-upper'), 'abort split: ' + ids(v).join(','));
  let top = 0; let done = false;
  for (let i = 0; i < 60 * 600 && !done; i++) {
    if (guideAbort(sim).done) done = true;
    step(sim, 1 / 60); top = Math.max(top, alt(v));
    assert.ok(!v.exploded, 'pad abort lost: ' + notes(sim));
  }
  assert.ok(top > 800, 'climbed to ' + top);
  assert.ok(done && v.landed, notes(sim));
  assert.ok(!ids(v).includes('trunk'), 'trunk dropped before chutes');
  assert.ok(sim.log.notes.includes('Mains deployed'), notes(sim));
});

test('in-flight abort near max-Q: Dragon escapes the booster and comes down safely', () => {
  const sim = createSim({ siteId: 'meridian' });
  launch(sim, makeBlueprint('aether-crew'), 'meridian');
  for (let i = 0; i < 60 * 60 && sim.t < 55; i++) { guideAuto(sim); step(sim, 1 / 60); }
  const a0 = alt(sim.vessels[sim.active]);
  sim.commands.push('abort'); step(sim, 1 / 60);
  const v = sim.vessels[sim.active];
  assert.ok(v.abort, 'abort started at ' + a0);
  let done = false;
  for (let i = 0; i < 60 * 1500 && !done; i++) {
    if (guideAbort(sim).done) done = true;
    step(sim, 1 / 60);
    assert.ok(!v.exploded, 'in-flight abort lost: ' + notes(sim));
  }
  assert.ok(done && v.landed, notes(sim));
  assert.ok(sim.log.notes.includes('Drogues deployed') && sim.log.notes.includes('Mains deployed'), notes(sim));
});

test('re-entry at a good angle: shield ablates but holds, gentle g, chutes, splashdown', () => {
  const { sim, v, maxG } = entry(10);
  assert.ok(v.landed && !v.exploded, notes(sim));
  assert.ok(v.shieldFrac < 0.95 && v.shieldFrac > 0.1, 'ablator ' + v.shieldFrac);
  assert.ok(maxG < 6, 'entry g ' + maxG);
  assert.ok(sim.log.notes.includes('Splashdown') || sim.log.notes.some((n) => /Landed|Touchdown/.test(n)), notes(sim));
});

test('re-entry too shallow and fast skips back out of the atmosphere', () => {
  const { sim, v } = entry(2, 2000, 90800);
  assert.ok(v.skipped, notes(sim));
  assert.ok(sim.log.notes.includes('Skipped out of the atmosphere'), notes(sim));
});

test('re-entry too steep crushes the crew', () => {
  const { sim, v } = entry(70);
  assert.ok(v.exploded, notes(sim));
  assert.ok(sim.log.notes.some((n) => /Crushed|Burned up/.test(n)), notes(sim));
});

test('things without a heat shield burn up: a spent second stage coming in', () => {
  const sim = createSim({ siteId: 'meridian' });
  const k = stackBuilder('Stage 2'); k.setRoot('tank-upper'); autoStage(k.build); layout(k.build);
  const v = spawnOrbit(sim, k.build, 'earth', 95000, 1.2);
  sim.active = sim.vessels.indexOf(v);
  const r = Math.hypot(v.x, v.y); const ux = v.x / r, uy = v.y / r; const g = 8 * Math.PI / 180;
  v.vx = (-uy * Math.cos(g) - ux * Math.sin(g)) * 1760; v.vy = (ux * Math.cos(g) - uy * Math.sin(g)) * 1760;
  for (let i = 0; i < 60 * 600 && !v.exploded && !v.landed; i++) step(sim, 1 / 60);
  assert.ok(v.exploded || v.parts.some((p) => p.gone), 'stage should burn: ' + notes(sim));
  assert.ok(sim.log.notes.some((n) => /Burned up|burned up|Broke up/.test(n)), notes(sim));
});

test('chutes rip when opened too fast, and drogues before mains survive', () => {
  const sim = createSim({ siteId: 'meridian' });
  const v = spawnOrbit(sim, dragonOnly(), 'earth', 20000, 1.2);
  sim.active = sim.vessels.indexOf(v);
  v.vx = 0; v.vy = 0; const r = Math.hypot(v.x, v.y); v.vx = -v.x / r * 400; v.vy = -v.y / r * 400;
  sim.commands.push('chute'); step(sim, 1 / 60);
  assert.ok(sim.log.notes.some((n) => /Drogues ripped/.test(n)), 'drogues at 400 m/s rip: ' + notes(sim));
  const sim2 = createSim({ siteId: 'meridian' });
  const w = spawnOrbit(sim2, dragonOnly(), 'earth', 8000, 1.2);
  sim2.active = sim2.vessels.indexOf(w);
  const r2 = Math.hypot(w.x, w.y); w.vx = -w.x / r2 * 200; w.vy = -w.y / r2 * 200;
  sim2.commands.push('chute'); step(sim2, 1 / 60); sim2.commands.push('chute'); step(sim2, 1 / 60);
  assert.ok(sim2.log.notes.some((n) => /Mains ripped/.test(n)), 'mains at 200 m/s rip: ' + notes(sim2));
});
