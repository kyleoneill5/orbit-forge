import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/sim.js';
import { guideReturn } from '../src/recovery.js';
import { flyUntil, placeEntry, flyEntry, ids } from './fleet-entry.mjs';

// Re-entry physics applies to every vehicle and stage. Each case starts from a real flight (launched and
// flown by the autopilot), then puts the vehicle at the top of the air at orbital speed:
//   normal  = 8 degrees at 1760 m/s (orbital speed on this planet)
//   shallow = 2 degrees at 2000 m/s from the edge of the air (too shallow and fast: skips out)
//   steep   = 70 degrees at 1760 m/s (heating and g far beyond any design)
const CASES = { normal: [8, 1760, 95000], shallow: [2, 2000, 90800], steep: [70, 1760, 95000] };
const say = (o) => 'plasma ' + o.maxPlasma.toFixed(2) + ', ' + o.maxG.toFixed(1) + ' g: ' + o.notes.slice(-5).join(' / ');

function cases(name, base, pick, expect) {
  for (const [c, [g, s, a]] of Object.entries(CASES)) {
    test(name + ': ' + c + ' entry ' + expect[c][0], () => {
      const sim = structuredClone(base());
      const v = pick(sim);
      assert.ok(v, 'vehicle found');
      placeEntry(sim, v, g, s, a);
      const o = flyEntry(sim);
      expect[c][1](o);
    });
  }
}
const once = (f) => { let x; return () => (x ??= f()); };
const skips = ['skips back out of the atmosphere', (o) => { assert.ok(o.skipped && !o.exploded, say(o)); assert.ok(o.notes.includes('Skipped out of the atmosphere'), say(o)); }];
const burns = ['burns up (no heat shield)', (o) => { assert.ok(o.exploded && o.burned, say(o)); assert.ok(o.maxPlasma > 0.9, say(o)); }];
const dies = ['is destroyed (burned up, crushed or broken up)', (o) => { assert.ok(o.exploded && (o.burned || o.crushed), say(o)); }];
const survives = (what) => ['survives with plasma and ' + what, (o) => {
  assert.ok(o.landed && !o.exploded, say(o));
  assert.ok(o.maxPlasma > 0.9, 'plasma sheath ' + say(o));
}];

const f9 = once(() => flyUntil('aether', (s) => s.vessels.length > 1, 600));
cases('Falcon 9 first stage from orbit', f9, (s) => s.vessels.find((v) => ids(v).includes('tank-booster')), { normal: burns, shallow: skips, steep: burns });

const sh = once(() => flyUntil('colossus', (s) => s.vessels.length > 1, 600));
cases('Super Heavy from orbit', sh, (s) => s.vessels.find((v) => ids(v).includes('tank-colossus')), { normal: burns, shallow: skips, steep: dies });

const ship = once(() => flyUntil('colossus', (s, d) => d, 1500));
cases('Starship', ship, (s) => s.vessels[s.active], { normal: survives('a flip and landing burn'), shallow: skips, steep: dies });

const nova = once(() => flyUntil('nova', (s, d) => d, 1500));
cases('Nova Lance (secret spaceplane)', nova, (s) => s.vessels[s.active], { normal: survives('a powered landing'), shallow: skips, steep: dies });

const sat = once(() => flyUntil('saturn', (s, d) => d, 1500));
cases('Saturn V S-IVB', () => {
  const s = structuredClone(sat());
  for (let i = 0; i < 5 && ids(s.vessels[s.active]).includes('tank-sivb'); i++) { s.commands.push('stage'); step(s, 1 / 60); }
  return s;
}, (s) => s.vessels.find((v) => ids(v).includes('tank-sivb')), { normal: burns, shallow: skips, steep: burns });

test('Starship: flies belly-first through peak heating (tiles to windward)', () => {
  const sim = structuredClone(ship());
  const v = placeEntry(sim, sim.vessels[sim.active], 8, 1760);
  let belly = 0; let n = 0;
  for (let i = 0; i < 60 * 600 && !v.exploded && !v.landed; i++) {
    guideReturn(sim); step(sim, 1 / 60);
    if ((v.plasma || 0) > 0.8) { n++; if (Math.abs(v.flowLocal.x) > 0.6) belly++; }
  }
  assert.ok(n > 0 && belly / n > 0.8, 'belly-first share ' + (belly / Math.max(1, n)).toFixed(2));
});

test('Apollo: CSM returns from orbit, SM jettisoned and burns up, CM comes home under three mains', () => {
  const sim = structuredClone(sat());
  let v = sim.vessels[sim.active];
  for (let i = 0; i < 5 && ids(v).includes('tank-sivb'); i++) { sim.commands.push('stage'); step(sim, 1 / 60); v = sim.vessels[sim.active]; }
  assert.ok(ids(v).includes('apollo-cm') && ids(v).includes('apollo-sm') && !ids(v).includes('tank-sivb'), ids(v).join(','));
  let maxP = 0; let maxG = 0; let smAlt = null;
  for (let i = 0; i < 60 * 4000; i++) {
    guideReturn(sim); step(sim, 1 / 60); v = sim.vessels[sim.active];
    maxP = Math.max(maxP, v.plasma || 0); if (!v.chute) maxG = Math.max(maxG, v.gLoad || 0);
    if (smAlt == null && !ids(v).includes('apollo-sm')) smAlt = Math.hypot(v.x, v.y) - 400000;
    if (v.exploded || v.landed) break;
  }
  const n = sim.log.notes;
  assert.ok(v.landed && !v.exploded, n.slice(-6).join(' / '));
  assert.ok(n.includes('Deorbit burn complete') && n.includes('Service module jettisoned'), n.slice(-8).join(' / '));
  assert.ok(smAlt > 90000, 'SM dropped above the air at ' + smAlt);
  assert.ok(n.some((x) => /Apollo Service Module burned up|Service module impact/.test(x)), n.slice(-8).join(' / '));
  assert.ok(maxP > 0.9 && maxG < 7.5 && v.shieldFrac > 0.1, 'plasma ' + maxP + ' g ' + maxG + ' shield ' + v.shieldFrac);
  assert.ok(n.indexOf('Mains deployed') > n.indexOf('Drogues deployed') && n.includes('Drogues deployed'), n.slice(-6).join(' / '));
});

test('heat bleeds away in vacuum: Heat reads about 0 a minute after the climb', () => {
  const sim = structuredClone(ship());
  const v = sim.vessels[sim.active];
  for (let i = 0; i < 60 * 90; i++) step(sim, 1 / 60);
  assert.ok((v.heatFrac || 0) < 0.03, 'heat ' + v.heatFrac);
});
