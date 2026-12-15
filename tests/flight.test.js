import test from 'node:test';
import assert from 'node:assert/strict';
import { orbitFromState, propagateOrbit, mapThrottle, hoverThrottle } from '../src/physics.js';
import { createSim, launch, step, orbitInfo, setPreset, warpTo } from '../src/sim.js';
import { makeBlueprint } from '../src/rockets.js';
import { guideAscent, guideLand, bargeAngle, towerAngle, hohmann } from '../src/guidance.js';
import { createSystem } from '../src/solar.js';

function run(sim, n, guide) {
  for (let i = 0; i < n; i++) {
    if (guide) guide(sim);
    step(sim, 1 / 60);
    const v = sim.vessels[sim.active];
    if (v?.exploded) return;
  }
}

test('kepler state round-trips and a period returns home', () => {
  const R = 400000;
  const mu = 9.81 * R * R;
  const r = 520000;
  const v = Math.sqrt(mu / r);
  const orb = orbitFromState(mu, r, 0, 0, v);
  assert.ok(orb.e < 0.01, `e ${orb.e}`);
  assert.ok(Math.abs(orb.a - r) / r < 0.02);
  const period = 2 * Math.PI * Math.sqrt((r ** 3) / mu);
  const back = propagateOrbit(orb, period);
  assert.ok(Math.abs(Math.hypot(back.x, back.y) - r) < 50, Math.hypot(back.x, back.y));
  const ell = orbitFromState(mu, r, 0, 0, v * 1.08);
  assert.ok(ell.e > 0.05 && ell.e < 1);
  const half = propagateOrbit(ell, 30);
  const again = orbitFromState(mu, half.x, half.y, half.vx, half.vy);
  assert.ok(Math.abs(again.a - ell.a) / ell.a < 0.01);
});

test('fun throttle can hover the booster and realistic throttle cannot', () => {
  const weight = 25600 * 9.81;
  const one = 845000;
  const fun = hoverThrottle(weight, one, 0);
  assert.ok(fun > 0.15 && fun < 0.5, fun);
  assert.ok(mapThrottle(fun, 0) * one <= weight * 1.02);
  const floor = 0.4;
  assert.ok(mapThrottle(0.02, floor) * one > weight);
  assert.equal(mapThrottle(0, floor), 0);
  const heavy = 275000 * 9.81;
  const three = 2452000 * 3;
  const hov = hoverThrottle(heavy, three, 0);
  assert.ok(hov > 0.2 && hov < 0.6, hov);
  assert.ok(mapThrottle(0.02, 0.5) * three > heavy);
});

test('hopper lifts off and lands upright', () => {
  const sim = createSim({ cinematics: false });
  launch(sim, makeBlueprint('hopper'), 'meridian');
  sim.input.sas = 'radial';
  sim.input.throttle = 1;
  run(sim, 60 * 4);
  const up = orbitInfo(sim);
  assert.ok(up.alt > 180, `alt ${up?.alt}`);
  assert.equal(sim.vessels[0].exploded, false);
  sim.commands.push('gear');
  for (let i = 0; i < 60 * 40 && !sim.vessels[0].landed && !sim.vessels[0].exploded; i++) {
    guideLand(sim, sim.launchAngle, 4);
    step(sim, 1 / 60);
  }
  const v = sim.vessels[0];
  assert.equal(v.exploded, false, sim.notes.map((n) => n.text).join(','));
  assert.ok(v.landed, `alt ${orbitInfo(sim)?.alt}`);
});

test('Aether 9 reaches a stable orbit', () => {
  const sim = createSim();
  launch(sim, makeBlueprint('aether'), 'meridian');
  let coasted = false;
  for (let i = 0; i < 60 * 300 && !sim.log.orbit; i++) {
    guideAscent(sim);
    const infoNow = orbitInfo(sim);
    if (!coasted && sim.input.throttle < 0.05 && infoNow && infoNow.alt > 80000 && infoNow.apoAlt > 130000) {
      warpTo(sim, 'apo');
      coasted = true;
    }
    step(sim, 1 / 60);
    if (sim.vessels[sim.active].exploded) break;
  }
  const info = orbitInfo(sim);
  assert.equal(sim.vessels[sim.active].exploded, false, sim.notes.map((n) => n.text).join(' | '));
  assert.ok(sim.log.orbit, `apo ${info?.apoAlt} peri ${info?.periAlt} alt ${info?.alt}`);
  assert.ok(info.periAlt > 100000 && info.apoAlt > 100000);
});

test('booster hovers and sets down on the barge', () => {
  const sim = createSim();
  const v = launch(sim, makeBlueprint('aether'), 'meridian');
  // Keep the booster half: drop the upper stack by staging setup — place the whole stack,
  // then delete parts above the interstage so this vessel is the booster.
  const keep = new Set();
  const dropNames = new Set(['fairing', 'tank-upper', 'engine-gale-vac', 'payload-sat', 'pod-drake', 'trunk', 'chute-h', 'dock-s']);
  v.parts = v.parts.filter((p) => !dropNames.has(p.defId));
  for (const p of v.parts) if (!v.parts.some((q) => q.uid === p.parent)) p.parent = p.parent && v.parts.some((q) => q.uid === p.parent) ? p.parent : null;
  setPreset(v, 1);
  for (const p of v.parts) if (p.defId === 'tank-booster') p.fuel = 18000;
  const body = sim.system.earth;
  const ang = bargeAngle(sim);
  const rr = body.radius + 700;
  v.x = Math.cos(ang) * rr;
  v.y = Math.sin(ang) * rr;
  v.vx = -Math.cos(ang) * 18;
  v.vy = -Math.sin(ang) * 18;
  v.angle = ang;
  v.gear = false;
  v.activated = 0;
  for (let i = 0; i < 60 * 90 && !v.landed && !v.exploded; i++) {
    guideLand(sim, ang, 6);
    step(sim, 1 / 30);
  }
  assert.equal(v.exploded, false, sim.notes.map((n) => n.text).join(' | '));
  assert.ok(v.landed, `alt ${orbitInfo(sim)?.alt} speed ${orbitInfo(sim)?.speed}`);
  const land = sim.log.landings.at(-1);
  assert.ok(land && land.dist < 30, JSON.stringify(land));
  void keep;
});

test('heavy booster can be caught on the tower', () => {
  const sim = createSim();
  const v = launch(sim, makeBlueprint('colossus'), 'spire');
  v.parts = v.parts.filter((p) => !['nose-ship', 'tank-ship', 'engine-ship', 'flap'].includes(p.defId));
  for (const p of v.parts) if (!v.parts.some((q) => q.uid === p.parent)) p.parent = null;
  setPreset(v, 3);
  // Burn the tanks down so the landing set can actually hover.
  for (const p of v.parts) if (p.defId === 'tank-colossus') p.fuel *= 0.012;
  const body = sim.system.earth;
  const ang = towerAngle(sim);
  const rr = body.radius + 500;
  v.x = Math.cos(ang) * rr;
  v.y = Math.sin(ang) * rr;
  v.vx = -Math.cos(ang) * 15;
  v.vy = -Math.sin(ang) * 15;
  v.angle = ang;
  v.activated = 0;
  for (let i = 0; i < 60 * 90 && !v.caught && !v.exploded; i++) {
    guideLand(sim, ang, 72);
    step(sim, 1 / 30);
  }
  assert.equal(v.exploded, false, sim.notes.map((n) => n.text).join(' | '));
  assert.ok(v.caught, `alt ${orbitInfo(sim)?.alt} caught ${v.caught}`);
});

test('a transfer from Earth orbit reaches the Moon and can land', () => {
  const sim = createSim();
  const v = launch(sim, makeBlueprint('lander'), 'meridian');
  const earth = sim.system.earth;
  const moon = sim.system.moon;
  const alt = 160000;
  const r = earth.radius + alt;
  const speed = Math.sqrt(earth.mu / r);
  const ang = 0.2;
  v.x = Math.cos(ang) * r;
  v.y = Math.sin(ang) * r;
  v.vx = -Math.sin(ang) * speed;
  v.vy = Math.cos(ang) * speed;
  v.angle = ang;
  const plan = hohmann(sim, moon.sma * 0.98);
  assert.ok(plan.dv > 50 && plan.dv < 2500, plan.dv);
  // Point the burn along velocity.
  const sp = Math.hypot(v.vx, v.vy);
  v.vx += (v.vx / sp) * plan.dv;
  v.vy += (v.vy / sp) * plan.dv;
  sim.warp = 10000;
  for (let i = 0; i < 400 && v.soi === 'earth' && !v.exploded; i++) step(sim, 1 / 30);
  assert.equal(v.soi, 'moon', `soi ${v.soi} alt ${orbitInfo(sim)?.alt}`);
  // Drop into a low pass and land.
  const info = orbitInfo(sim);
  const vr = Math.hypot(v.vx, v.vy);
  v.vx *= 0.72;
  v.vy *= 0.72;
  for (let i = 0; i < 60 * 120 && !v.landed && !v.exploded; i++) {
    const altNow = orbitInfo(sim).alt;
    if (altNow < 20000) guideLand(sim, Math.atan2(v.y, v.x), 4);
    else {
      sim.input.throttle = 0;
      sim.input.point = Math.atan2(v.y, v.x);
    }
    step(sim, 1 / 30);
  }
  assert.equal(v.exploded, false, sim.notes.map((n) => n.text).join(' | '));
  assert.ok(v.landed, `moon alt ${orbitInfo(sim)?.alt}`);
  assert.equal(sim.log.landings.at(-1).body, 'moon');
  void info;
  void vr;
});

test('visited set and system moons exist for a grand tour', () => {
  const sys = createSystem();
  assert.ok(sys.titan.atmHeight > 0);
  assert.equal(sys.jupiter.surface, 'gas');
  assert.ok(sys.europa.g < sys.earth.g);
});
