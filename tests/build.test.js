import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS } from '../src/parts.js';
import { analyze } from '../src/build.js';
import { makeBlueprint, BLUEPRINTS } from '../src/rockets.js';
import { createSystem, PLANETS } from '../src/solar.js';

test('part catalog is deeper than a toy builder', () => {
  assert.ok(PARTS.length >= 75, `only ${PARTS.length} parts`);
  const cats = new Set(PARTS.map((p) => p.category));
  for (const c of ['Command', 'Tanks', 'Engines', 'Structure', 'Aero', 'Ground', 'Power', 'Control']) {
    assert.ok(cats.has(c), c);
  }
});

test('solar system has the major worlds', () => {
  const sys = createSystem();
  for (const id of ['sun', 'mercury', 'venus', 'earth', 'moon', 'mars', 'phobos', 'deimos', 'jupiter', 'io', 'europa', 'ganymede', 'callisto', 'saturn', 'titan', 'enceladus', 'uranus', 'neptune', 'triton']) {
    assert.ok(sys[id], id);
  }
  assert.equal(PLANETS.length, 8);
  const moon = sys.moon;
  assert.ok(moon.soi < moon.sma);
  assert.ok(sys.earth.soi > moon.sma);
});

test('Falcon 9 matches the reference masses and a real delta-v', () => {
  const build = makeBlueprint('aether');
  const fuel = {};
  let dry = 0;
  for (const p of build.parts) {
    dry += p.fuel ? 0 : 0;
  }
  const stats = analyze(build);
  const boosterFuel = build.parts
    .filter((p) => p.defId === 'tank-booster')
    .reduce((a, p) => a + p.fuel, 0);
  const upperFuel = build.parts
    .filter((p) => p.defId === 'tank-upper')
    .reduce((a, p) => a + p.fuel, 0);
  assert.equal(boosterFuel, 395700);
  assert.equal(upperFuel, 92700);
  assert.ok(stats.totalVac > 8000, `dv ${stats.totalVac}`);
  assert.ok(stats.height > 55 && stats.height < 95, `height ${stats.height}`);
  assert.ok(stats.rows.length >= 2, JSON.stringify(stats.rows));
  assert.ok(stats.rows[0].twr > 1.1 && stats.rows[0].twr < 2.2, `twr ${stats.rows[0].twr}`);
  void dry;
});

test('Starship propellant and thrust sit on the reference sheet', () => {
  const build = makeBlueprint('colossus');
  const boosterFuel = build.parts.filter((p) => p.defId === 'tank-colossus').reduce((a, p) => a + p.fuel, 0);
  const shipFuel = build.parts.filter((p) => p.defId === 'tank-ship').reduce((a, p) => a + p.fuel, 0);
  assert.equal(boosterFuel, 3650000);
  assert.equal(shipFuel, 1600000);
  const stats = analyze(build);
  assert.ok(stats.rows[0].thrust > 80e6 && stats.rows[0].thrust < 82e6, `thrust ${stats.rows[0].thrust}`);
  assert.ok(stats.height > 100 && stats.height < 160, `height ${stats.height}`);
});

test('every blueprint assembles', () => {
  for (const bp of BLUEPRINTS) {
    const b = makeBlueprint(bp.id);
    assert.ok(b.parts.length >= 2, bp.id);
    const stats = analyze(b);
    assert.ok(stats.wet >= stats.dry, bp.id);
  }
});
