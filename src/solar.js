import { buildTerrain, reliefFor } from './terrain.js';

/**
 * Distances are compressed the way a phone space game has to be:
 * surface gravity, engine thrust, and vehicle proportions stay honest,
 * while the worlds themselves are small enough that a launch, a moon
 * transfer, and a landing fit in a single sitting.
 * Earth radius 400 km, circular-orbit speed ~2.0 km/s.
 */

const EARTH_R = 400_000;

function body(spec) {
  const g = spec.g;
  const radius = spec.radius;
  const mu = g * radius * radius;
  return {
    ocean: false,
    atmHeight: 0,
    scaleH: 8000,
    rho0: 0,
    surface: 'solid',
    lights: 0,
    clouds: 0,
    rings: 0,
    kind: 'rock',
    desc: '',
    ...spec,
    mu,
    pads: spec.pads || [],
  };
}

export function createSystem() {
  const map = {};
  const add = (b) => {
    b.terrain = buildTerrain(reliefFor(b.kind, b.pads));
    b.children = [];
    map[b.id] = b;
  };

  add(body({
    id: 'sun', name: 'Sun', parent: null, radius: 2_400_000, g: 80, surface: 'star',
    kind: 'gas', colorA: [1.0, 0.78, 0.35], colorB: [0.95, 0.35, 0.08],
    desc: 'A loud star. Flying into it ends the flight immediately.',
  }));

  add(body({
    id: 'mercury', name: 'Mercury', parent: 'sun', radius: 90_000, g: 3.7,
    sma: 15_600_000, phase: 0.4, soi: 800_000, kind: 'mercury',
    colorA: [0.55, 0.52, 0.48], colorB: [0.32, 0.28, 0.26],
    desc: 'Airless, cratered, and close to the star.',
  }));

  add(body({
    id: 'venus', name: 'Venus', parent: 'sun', radius: 220_000, g: 8.87,
    sma: 28_800_000, phase: 2.1, soi: 2_200_000,
    atmHeight: 80_000, scaleH: 12_000, rho0: 4.2, kind: 'venus', clouds: 0.95,
    colorA: [0.93, 0.78, 0.42], colorB: [0.72, 0.48, 0.18],
    desc: 'A crushing yellow sky. Heat shields earn their keep.',
  }));

  add(body({
    id: 'earth', name: 'Earth', parent: 'sun', radius: EARTH_R, g: 9.81,
    sma: 40_000_000, phase: 0.15, soi: 3_200_000,
    atmHeight: 90_000, scaleH: 8_500, rho0: 1.225, ocean: true,
    kind: 'earth', clouds: 0.55, lights: 1,
    colorA: [0.18, 0.45, 0.82], colorB: [0.22, 0.48, 0.24],
    pads: [0.35, 1.15],
    desc: 'Home. Thick air, deep water, two launch coasts.',
  }));

  add(body({
    id: 'moon', name: 'Moon', parent: 'earth', radius: 110_000, g: 1.62,
    sma: 1_700_000, phase: 0.9, soi: 480_000, kind: 'moon',
    colorA: [0.62, 0.62, 0.64], colorB: [0.38, 0.38, 0.42],
    desc: 'Grey, close, and the first world that is not this one.',
  }));

  add(body({
    id: 'mars', name: 'Mars', parent: 'sun', radius: 180_000, g: 3.71,
    sma: 60_800_000, phase: 4.2, soi: 2_400_000,
    atmHeight: 45_000, scaleH: 9_000, rho0: 0.02, kind: 'mars',
    colorA: [0.72, 0.32, 0.18], colorB: [0.45, 0.18, 0.1],
    desc: 'Thin cold air and a rust desert. Aerobrake, then burn.',
  }));

  add(body({
    id: 'phobos', name: 'Phobos', parent: 'mars', radius: 14_000, g: 0.06,
    sma: 320_000, phase: 1.2, soi: 40_000, kind: 'tiny',
    colorA: [0.42, 0.36, 0.32], colorB: [0.22, 0.18, 0.16],
    desc: 'A potato rattling around Mars.',
  }));

  add(body({
    id: 'deimos', name: 'Deimos', parent: 'mars', radius: 9_000, g: 0.03,
    sma: 520_000, phase: 3.4, soi: 28_000, kind: 'tiny',
    colorA: [0.48, 0.42, 0.38], colorB: [0.28, 0.24, 0.22],
    desc: 'Smaller than Phobos, farther out, easier to miss.',
  }));

  add(body({
    id: 'jupiter', name: 'Jupiter', parent: 'sun', radius: 1_600_000, g: 12.5,
    sma: 112_000_000, phase: 1.7, soi: 18_000_000,
    atmHeight: 180_000, scaleH: 20_000, rho0: 0.16, surface: 'gas', kind: 'gas',
    colorA: [0.86, 0.72, 0.52], colorB: [0.62, 0.38, 0.22],
    desc: 'No ground. The cloud deck will crush a ship that lingers.',
  }));

  add(body({
    id: 'io', name: 'Io', parent: 'jupiter', radius: 70_000, g: 1.8,
    sma: 3_400_000, phase: 0.2, soi: 220_000, kind: 'sulfur',
    colorA: [0.92, 0.78, 0.22], colorB: [0.55, 0.28, 0.1],
    desc: 'Sulfur plains and a sky full of Jupiter.',
  }));

  add(body({
    id: 'europa', name: 'Europa', parent: 'jupiter', radius: 62_000, g: 1.3,
    sma: 4_600_000, phase: 1.4, soi: 200_000, kind: 'ice',
    colorA: [0.82, 0.88, 0.92], colorB: [0.55, 0.62, 0.7],
    desc: 'Ice shell, dark cracks, almost no air.',
  }));

  add(body({
    id: 'ganymede', name: 'Ganymede', parent: 'jupiter', radius: 100_000, g: 1.43,
    sma: 6_400_000, phase: 2.6, soi: 360_000, kind: 'ice',
    colorA: [0.62, 0.6, 0.58], colorB: [0.4, 0.38, 0.42],
    desc: 'The largest moon in the system. A world in its own right.',
  }));

  add(body({
    id: 'callisto', name: 'Callisto', parent: 'jupiter', radius: 92_000, g: 1.24,
    sma: 9_200_000, phase: 4.8, soi: 340_000, kind: 'rock',
    colorA: [0.38, 0.36, 0.34], colorB: [0.22, 0.2, 0.2],
    desc: 'Dark, old, and carpeted in craters.',
  }));

  add(body({
    id: 'saturn', name: 'Saturn', parent: 'sun', radius: 1_350_000, g: 10.4,
    sma: 168_000_000, phase: 3.3, soi: 16_000_000,
    atmHeight: 160_000, scaleH: 22_000, rho0: 0.12, surface: 'gas', kind: 'gas', rings: 1,
    colorA: [0.93, 0.84, 0.62], colorB: [0.78, 0.62, 0.36],
    desc: 'Pale gold and a bright ring. The clouds are not a landing site.',
  }));

  add(body({
    id: 'titan', name: 'Titan', parent: 'saturn', radius: 95_000, g: 1.35,
    sma: 4_800_000, phase: 0.7, soi: 320_000,
    atmHeight: 70_000, scaleH: 14_000, rho0: 1.4, kind: 'venus', clouds: 0.8,
    colorA: [0.86, 0.58, 0.22], colorB: [0.55, 0.32, 0.12],
    desc: 'Orange air thick enough to fly in. Bring a heat shield.',
  }));

  add(body({
    id: 'enceladus', name: 'Enceladus', parent: 'saturn', radius: 28_000, g: 0.11,
    sma: 2_600_000, phase: 2.2, soi: 70_000, kind: 'ice',
    colorA: [0.92, 0.95, 0.98], colorB: [0.7, 0.78, 0.86],
    desc: 'A bright ice moon. Gravity is a suggestion.',
  }));

  add(body({
    id: 'rhea', name: 'Rhea', parent: 'saturn', radius: 40_000, g: 0.26,
    sma: 6_800_000, phase: 5.1, soi: 110_000, kind: 'rock',
    colorA: [0.7, 0.7, 0.68], colorB: [0.42, 0.42, 0.4],
    desc: 'Icy rock, quiet orbit.',
  }));

  add(body({
    id: 'uranus', name: 'Uranus', parent: 'sun', radius: 900_000, g: 8.7,
    sma: 230_000_000, phase: 5.4, soi: 12_000_000,
    atmHeight: 120_000, scaleH: 18_000, rho0: 0.1, surface: 'gas', kind: 'gas', rings: 0.35,
    colorA: [0.55, 0.82, 0.86], colorB: [0.3, 0.55, 0.62],
    desc: 'A cold cyan giant with a faint ring.',
  }));

  add(body({
    id: 'titania', name: 'Titania', parent: 'uranus', radius: 36_000, g: 0.37,
    sma: 2_400_000, phase: 1.1, soi: 90_000, kind: 'ice',
    colorA: [0.68, 0.74, 0.72], colorB: [0.4, 0.46, 0.48],
    desc: 'The largest moon of the cyan giant.',
  }));

  add(body({
    id: 'oberon', name: 'Oberon', parent: 'uranus', radius: 34_000, g: 0.35,
    sma: 3_500_000, phase: 3.8, soi: 80_000, kind: 'rock',
    colorA: [0.5, 0.48, 0.46], colorB: [0.3, 0.28, 0.28],
    desc: 'Darker and farther than Titania.',
  }));

  add(body({
    id: 'neptune', name: 'Neptune', parent: 'sun', radius: 880_000, g: 11.1,
    sma: 290_000_000, phase: 2.4, soi: 12_000_000,
    atmHeight: 120_000, scaleH: 18_000, rho0: 0.12, surface: 'gas', kind: 'gas',
    colorA: [0.18, 0.32, 0.85], colorB: [0.08, 0.16, 0.45],
    desc: 'Deep blue and windy. Another cloud deck, not a surface.',
  }));

  add(body({
    id: 'triton', name: 'Triton', parent: 'neptune', radius: 52_000, g: 0.78,
    sma: 2_200_000, phase: 4.4, soi: 140_000, kind: 'ice',
    colorA: [0.75, 0.7, 0.78], colorB: [0.45, 0.4, 0.5],
    desc: 'A pink-grey ice moon on a backward path. Landable.',
  }));

  for (const b of Object.values(map)) {
    if (b.parent && map[b.parent]) map[b.parent].children.push(b.id);
  }
  return map;
}

export const SITES = [
  {
    id: 'meridian',
    name: 'Cape Meridian',
    body: 'earth',
    angle: 0.35,
    blurb: 'Coastal pad and a concrete landing zone beside the water.',
    pad: true,
    barge: true,
    tower: false,
  },
  {
    id: 'spire',
    name: 'Gulf Spire',
    body: 'earth',
    angle: 1.15,
    blurb: 'A steel tower with a pair of catch arms over the gulf.',
    pad: true,
    barge: false,
    tower: true,
  },
];

export const PLANETS = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];

export function bodyLocalState(system, id, t) {
  const b = system[id];
  if (!b.parent) return { x: 0, y: 0, vx: 0, vy: 0 };
  const parent = system[b.parent];
  const n = Math.sqrt(parent.mu / Math.pow(b.sma, 3));
  const ang = b.phase + n * t;
  const r = b.sma;
  const v = Math.sqrt(parent.mu / r);
  return {
    x: r * Math.cos(ang),
    y: r * Math.sin(ang),
    vx: -v * Math.sin(ang),
    vy: v * Math.cos(ang),
  };
}

export function bodyAbsolute(system, id, t, guard = 0) {
  const b = system[id];
  if (!b.parent || guard > 8) return { x: 0, y: 0, vx: 0, vy: 0 };
  const p = bodyAbsolute(system, b.parent, t, guard + 1);
  const l = bodyLocalState(system, id, t);
  return { x: p.x + l.x, y: p.y + l.y, vx: p.vx + l.vx, vy: p.vy + l.vy };
}
