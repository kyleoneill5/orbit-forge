/** Part catalog. Visible names are original. Stats for the fleet engines follow the reference sheet. */

const D = {
  up: [0, 1],
  down: [0, -1],
  left: [-1, 0],
  right: [1, 0],
};

function node(id, x, y, dir, kind) {
  return { id, x, y, dir, kind, nx: D[dir][0], ny: D[dir][1] };
}

function stack(w, h, radial = true) {
  const n = [node('top', 0, h / 2, 'up', 'stack'), node('bottom', 0, -h / 2, 'down', 'stack')];
  if (radial) {
    n.push(node('left', -w / 2, h * 0.15, 'left', 'radial'));
    n.push(node('right', w / 2, h * 0.15, 'right', 'radial'));
    n.push(node('left2', -w / 2, -h * 0.25, 'left', 'radial'));
    n.push(node('right2', w / 2, -h * 0.25, 'right', 'radial'));
  }
  return n;
}

function engineNode(w, h) {
  return [node('top', 0, h / 2, 'up', 'stack')];
}

function sideNode(w, h) {
  return [node('inner', -w / 2, 0, 'left', 'radial')];
}

let LIST = [];

function add(p) {
  LIST.push({
    fuel: 0,
    fuelType: null,
    unlock: 'start',
    secret: null,
    command: 0,
    torque: 0,
    battery: 0,
    solar: 0,
    rcs: 0,
    chute: 0,
    leg: 0,
    fin: 0,
    grid: 0,
    wing: 0,
    flap: 0,
    shield: 0,
    dock: 0,
    decoupler: 0,
    hot: 0,
    fairing: 0,
    catchFin: 0,
    belly: 0,
    solid: 0,
    area: (p.w || 1) * (p.h || 1) * 0.25,
    cdAxial: 0.25,
    cdSide: 0.8,
    shape: 'tank',
    bells: 1,
    presets: null,
    plume: 'kerolox',
    ...p,
  });
}

function tank(p) {
  add({
    shape: 'tank',
    nodes: stack(p.w, p.h, true),
    cdAxial: 0.18,
    cdSide: 0.95,
    category: 'Tanks',
    ...p,
  });
}

function eng(p) {
  add({
    shape: 'engine',
    category: 'Engines',
    nodes: engineNode(p.w, p.h),
    cdAxial: 0.35,
    cdSide: 0.7,
    funMin: 0,
    realMin: 0.35,
    gimbal: 6,
    ...p,
    engine: true,
  });
}

// —— Command ——
add({
  id: 'probe-beacon', name: 'Beacon Probe', category: 'Command', shape: 'probe',
  blurb: 'A small brain. Snappy, fragile, and happy in vacuum.',
  w: 0.8, h: 0.7, dry: 90, command: 2, torque: 6000, battery: 40,
  nodes: [node('bottom', 0, -0.35, 'down', 'stack')],
  unlock: 'start', cdAxial: 0.4, cdSide: 0.5,
});
add({
  id: 'probe-drone', name: 'Drift Core', category: 'Command', shape: 'probe',
  blurb: 'Heavier probe with a real reaction wheel.',
  w: 1.2, h: 0.8, dry: 180, command: 2, torque: 18000, battery: 80,
  nodes: stack(1.2, 0.8, false), unlock: 'm-hop',
});
add({
  id: 'pod-pioneer', name: 'Pioneer Pod', category: 'Command', shape: 'pod',
  blurb: 'One seat, a heat-soaked belly, and a parachute lug.',
  w: 1.6, h: 2.0, dry: 1200, command: 3, torque: 22000, battery: 120, shield: 0.4,
  nodes: [node('bottom', 0, -1, 'down', 'stack'), node('top', 0, 1, 'up', 'stack')],
  unlock: 'start',
});
add({
  id: 'pod-ranger', name: 'Ranger Capsule', category: 'Command', shape: 'pod',
  blurb: 'Three seats and a blunt shield. The honest way home.',
  w: 2.4, h: 2.6, dry: 3200, command: 3, torque: 40000, battery: 180, shield: 0.7,
  nodes: [node('bottom', 0, -1.3, 'down', 'stack')],
  unlock: 'm-hop',
});
add({
  id: 'pod-drake', name: 'Crew Dragon', category: 'Command', shape: 'capsule',
  blurb: 'Four seats, a PICA-X heat shield, 16 Draco thrusters and 8 SuperDraco abort engines.',
  w: 3.7, h: 4.2, dry: 9500, command: 4, torque: 70000, battery: 260, shield: 0.85, rcs: 16,
  liftLD: 0.28, superDraco: { thrust: 8 * 71000, time: 6 }, draco: 16 * 400,
  nodes: [node('bottom', 0, -2.1, 'down', 'stack'), node('top', 0, 2.1, 'up', 'stack'),
    node('left', -1.2, 1.2, 'left', 'radial'), node('right', 1.2, 1.2, 'right', 'radial')],
  unlock: 'm-pad',
});
add({
  id: 'trunk', name: 'Dragon Trunk', category: 'Command', shape: 'tank',
  blurb: 'Unpressurized trunk. Solar cheeks and a docking collar.',
  w: 3.7, h: 3.4, dry: 900, battery: 40,
  nodes: stack(3.7, 3.4, false), unlock: 'm-pad',
});
add({
  id: 'pod-lander', name: 'Ash Lander', category: 'Command', shape: 'lander',
  blurb: 'A squat lander cab with a wide stance and a glass nose.',
  w: 2.8, h: 2.2, dry: 1800, command: 3, torque: 30000, battery: 160,
  nodes: stack(2.8, 2.2, true), unlock: 'm-moon',
});
add({
  id: 'cockpit', name: 'Lance Cockpit', category: 'Command', shape: 'cockpit',
  blurb: 'A spaceplane office. Best when it has wings.',
  w: 2.2, h: 3.4, dry: 1600, command: 3, torque: 26000, battery: 140,
  nodes: stack(2.2, 3.4, true), unlock: 'm-mars',
});
add({
  id: 'guidance-ring', name: 'Guidance Ring', category: 'Command', shape: 'ring',
  blurb: 'Avionics collar for a booster that flies home alone.',
  w: 3.7, h: 1.1, dry: 350, command: 1, torque: 90000, battery: 90,
  nodes: stack(3.7, 1.1, true), unlock: 'm-hop',
});
add({
  id: 'station-hub', name: 'Harbor Hub', category: 'Command', shape: 'station',
  blurb: 'A docking crossroads. Four ports, no ambition of its own.',
  w: 3.2, h: 4.4, dry: 2800, command: 1, torque: 12000, battery: 400, dock: 2,
  nodes: stack(3.2, 4.4, true), unlock: 'm-dock',
});
add({
  id: 'station-mod', name: 'Harbor Module', category: 'Command', shape: 'station',
  blurb: 'A quiet cylinder for fuel, sleep, or both.',
  w: 3.2, h: 8, dry: 3400, battery: 200,
  nodes: stack(3.2, 8, false), unlock: 'm-dock',
});

// —— Tanks ——
tank({ id: 'tank-tin', name: 'Tin Tank', blurb: 'A sip of fuel.', w: 1.2, h: 1.4, dry: 80, fuel: 280, fuelType: 'kerolox', unlock: 'start' });
tank({ id: 'tank-small', name: 'Cask Tank', blurb: 'The first serious tank.', w: 1.6, h: 2.6, dry: 180, fuel: 900, fuelType: 'kerolox', unlock: 'start' });
tank({ id: 'tank-med', name: 'Barrel Tank', blurb: 'A dependable mid-size kerolox barrel.', w: 1.8, h: 5.5, dry: 420, fuel: 2800, fuelType: 'kerolox', unlock: 'start' });
tank({ id: 'tank-long', name: 'Long Barrel', blurb: 'Skinny and tall.', w: 1.8, h: 10, dry: 760, fuel: 5400, fuelType: 'kerolox', unlock: 'm-hop' });
tank({ id: 'tank-wide', name: 'Wide Barrel', blurb: 'Shorter, fatter, lazier to turn.', w: 3.2, h: 6, dry: 900, fuel: 7200, fuelType: 'kerolox', unlock: 'm-heavy' });
tank({ id: 'tank-jumbo', name: 'Jumbo Barrel', blurb: 'For when the mission is mostly propellant.', w: 3.6, h: 14, dry: 2200, fuel: 22000, fuelType: 'kerolox', unlock: 'm-mars' });
tank({ id: 'tank-side', name: 'Side Pod Tank', blurb: 'Straps to a radial decoupler.', w: 1.5, h: 6, dry: 260, fuel: 1600, fuelType: 'kerolox', unlock: 'm-heavy' });
tank({ id: 'tank-pancake', name: 'Pancake Tank', blurb: 'A short ring of fuel for landers.', w: 2.4, h: 1.2, dry: 140, fuel: 700, fuelType: 'kerolox', unlock: 'm-moon' });
tank({
  id: 'tank-booster', name: 'Falcon 9 First Stage Tank', shape: 'tank-aether',
  blurb: 'The long white body of the nine-engine booster. 395.7 t of kerolox.',
  w: 3.7, h: 36, dry: 19000, fuel: 395700, fuelType: 'kerolox', unlock: 'm-hop',
});
tank({
  id: 'tank-upper', name: 'Falcon 9 Second Stage Tank', shape: 'tank-aether',
  blurb: 'The slim second stage. 92.7 t of kerolox.',
  w: 3.7, h: 10, dry: 3400, fuel: 92700, fuelType: 'kerolox', unlock: 'm-hop',
});
tank({ id: 'tank-silver-s', name: 'Silver Cask', blurb: 'A short methalox tank.', w: 3.6, h: 6, dry: 1400, fuel: 42000, fuelType: 'methalox', unlock: 'm-high', shape: 'tank-silver' });
tank({ id: 'tank-silver', name: 'Silver Column', blurb: 'Methalox for the big ships.', w: 9, h: 14, dry: 18000, fuel: 360000, fuelType: 'methalox', unlock: 'm-high', shape: 'tank-silver' });
tank({ id: 'tank-silver-l', name: 'Silver Long', blurb: 'A long methalox section.', w: 9, h: 22, dry: 28000, fuel: 640000, fuelType: 'methalox', unlock: 'm-high', shape: 'tank-silver' });
tank({
  id: 'tank-colossus', name: 'Super Heavy Section', shape: 'tank-silver',
  blurb: 'One slice of the heavy booster. Four of these make the full load.',
  w: 9, h: 16, dry: 54000, fuel: 912500, fuelType: 'methalox', unlock: 'm-heavy',
});
tank({
  id: 'tank-ship', name: 'Starship Hull', shape: 'tank-ship',
  blurb: 'The steel upper ship. Header volume included. 1,600 t methalox.',
  w: 9, h: 38, dry: 76000, fuel: 1600000, fuelType: 'methalox', unlock: 'm-heavy', belly: 1, maxG: 8, // thin steel: buckles under a long high-g pulse
});
tank({ id: 'tank-header', name: 'Header Tank', blurb: 'A small reserved sip for the landing flip.', w: 2.2, h: 1.6, dry: 180, fuel: 4000, fuelType: 'methalox', unlock: 'm-dock', shape: 'tank-silver' });
tank({ id: 'tank-hydro-s', name: 'Dew Bottle', blurb: 'A cold hydrogen sphere.', w: 2.2, h: 2.2, dry: 220, fuel: 600, fuelType: 'hydrolox', unlock: 'm-moon', shape: 'sphere' });
tank({ id: 'tank-hydro', name: 'Dew Tank', blurb: 'Liquid hydrogen. Loves a nuclear torch.', w: 3.2, h: 8, dry: 900, fuel: 4200, fuelType: 'hydrolox', unlock: 'm-moon', shape: 'sphere' });
tank({ id: 'tank-hydro-l', name: 'Dew Long', blurb: 'A lot of hydrogen in a light skin.', w: 3.6, h: 16, dry: 1600, fuel: 9000, fuelType: 'hydrolox', unlock: 'm-mars', shape: 'sphere' });

// —— Engines ——
eng({
  id: 'engine-ember', name: 'Ember', blurb: 'A tiny hypergolic. Precise, not proud.',
  w: 0.6, h: 0.9, dry: 70, thrustSL: 45000, thrustVac: 52000, ispSL: 286, ispVac: 312,
  fuelType: 'kerolox', funMin: 0, realMin: 0.2, gimbal: 8, plume: 'hypergol', unlock: 'start',
});
eng({
  id: 'engine-gust', name: 'Gust', blurb: 'A small kerolox engine for hoppers and landers.',
  w: 0.9, h: 1.4, dry: 160, thrustSL: 180000, thrustVac: 210000, ispSL: 270, ispVac: 305,
  fuelType: 'kerolox', funMin: 0, realMin: 0.25, plume: 'kerolox', unlock: 'start',
});
eng({
  id: 'engine-needle', name: 'Needle', blurb: 'A vacuum trim engine. Weak in air, elegant above it.',
  w: 0.7, h: 1.5, dry: 90, thrustSL: 18000, thrustVac: 68000, ispSL: 200, ispVac: 348,
  fuelType: 'kerolox', funMin: 0, realMin: 0.15, plume: 'kerolox', unlock: 'm-moon',
});
eng({
  id: 'engine-gale', name: 'Merlin 1D', blurb: 'Sea-level kerolox. 845 kN. One of nine on the booster.',
  w: 1.3, h: 2.6, dry: 470, thrustSL: 845000, thrustVac: 914000, ispSL: 283, ispVac: 312,
  fuelType: 'kerolox', funMin: 0, realMin: 0.4, gimbal: 7, plume: 'kerolox', unlock: 'm-hop',
});
eng({
  id: 'engine-gale-vac', name: 'Merlin Vacuum', blurb: 'The upper-stage bell. 981 kN in vacuum, Isp 348 s.',
  w: 2.4, h: 3.2, dry: 490, thrustSL: 420000, thrustVac: 981000, ispSL: 240, ispVac: 348,
  fuelType: 'kerolox', funMin: 0, realMin: 0.4, gimbal: 5, plume: 'kerolox', unlock: 'm-hop',
  nodes: [node('top', 0, 1.6, 'up', 'stack'), node('bottom', 0, -1.6, 'down', 'stack')],
});
eng({
  id: 'engine-nonet', name: 'Merlin 1D Octaweb', blurb: 'Nine Merlins on one octaweb. 7,607 kN at sea level.',
  w: 3.7, h: 3.4, dry: 4300, thrustSL: 7607000, thrustVac: 8227000, ispSL: 283, ispVac: 312,
  fuelType: 'kerolox', funMin: 0, realMin: 0.4, gimbal: 6, bells: 9, presets: [9, 3, 1],
  plume: 'kerolox', shape: 'nonet', unlock: 'm-hop',
});
eng({
  id: 'engine-wyvern', name: 'Raptor', blurb: 'Full-flow methalox. 2,452 kN at sea level.',
  w: 1.6, h: 3.0, dry: 1525, thrustSL: 2452000, thrustVac: 2697000, ispSL: 327, ispVac: 350,
  fuelType: 'methalox', funMin: 0, realMin: 0.5, gimbal: 8, plume: 'methalox', unlock: 'm-high',
});
eng({
  id: 'engine-wyvern-vac', name: 'Raptor Vacuum', blurb: 'The big vacuum bell. About 2,697 kN and Isp near 380 s.',
  w: 2.4, h: 4.2, dry: 1700, thrustSL: 1200000, thrustVac: 2697000, ispSL: 290, ispVac: 380,
  fuelType: 'methalox', funMin: 0, realMin: 0.5, gimbal: 6, plume: 'methalox', unlock: 'm-high',
});
eng({
  id: 'engine-triad', name: 'Raptor Triad', blurb: 'Three sea-level Raptors. The landing set.',
  w: 4.2, h: 3.2, dry: 4700, thrustSL: 7356000, thrustVac: 8091000, ispSL: 327, ispVac: 350,
  fuelType: 'methalox', funMin: 0, realMin: 0.5, gimbal: 8, bells: 3, presets: [3, 1],
  plume: 'methalox', shape: 'triad', unlock: 'm-high',
});
eng({
  id: 'engine-ship', name: 'Starship Raptor Six',
  blurb: 'Three sea-level Raptors and three vacuum bells under the upper ship.',
  w: 9, h: 4.6, dry: 9600,
  thrustSL: 3 * 2452000 + 3 * 1200000,
  thrustVac: 6 * 2697000,
  ispSL: 320, ispVac: 365,
  fuelType: 'methalox', funMin: 0, realMin: 0.5, gimbal: 10,
  bells: 6, presets: [6, 3, 1], plume: 'methalox', shape: 'shipeng', unlock: 'm-heavy',
  nodes: [node('top', 0, 2.3, 'up', 'stack'), node('bottom', 0, -2.3, 'down', 'stack')],
});
eng({
  id: 'engine-crown', name: 'Super Heavy Raptor Cluster', blurb: 'Thirty-three Raptors. 80.8 MN. The heavy booster.',
  w: 9, h: 4.2, dry: 50325, thrustSL: 80916000, thrustVac: 89001000, ispSL: 327, ispVac: 350,
  fuelType: 'methalox', funMin: 0, realMin: 0.5, gimbal: 6, bells: 33, presets: [33, 13, 3, 1],
  plume: 'methalox', shape: 'crown', unlock: 'm-heavy',
});
eng({
  id: 'engine-solid', name: 'Kick Solid', blurb: 'Once lit, it stays lit.',
  w: 1.2, h: 6, dry: 700, fuel: 3800, fuelType: 'solid',
  thrustSL: 320000, thrustVac: 340000, ispSL: 220, ispVac: 230,
  funMin: 1, realMin: 1, gimbal: 2, solid: 1, plume: 'solid', unlock: 'm-heavy', shape: 'solid',
});
eng({
  id: 'engine-solid-h', name: 'Ram Solid', blurb: 'A loud strap-on. No throttle, no regrets.',
  w: 1.8, h: 14, dry: 3200, fuel: 18000, fuelType: 'solid',
  thrustSL: 1400000, thrustVac: 1500000, ispSL: 225, ispVac: 235,
  funMin: 1, realMin: 1, gimbal: 1, solid: 1, plume: 'solid', unlock: 'm-heavy', shape: 'solid',
});
eng({
  id: 'engine-ion', name: 'Whisper Ion', blurb: 'A blue breath. Needs power and patience.',
  w: 0.8, h: 1.1, dry: 50, thrustSL: 0, thrustVac: 1800, ispSL: 800, ispVac: 4200,
  fuelType: 'xenon', funMin: 0, realMin: 0.05, gimbal: 2, plume: 'ion', unlock: 'm-moon',
  needsPower: 8,
});
add({
  id: 'tank-xenon', name: 'Xenon Cell', category: 'Tanks', shape: 'sphere',
  blurb: 'A dense little bottle for the ion engine.',
  w: 0.8, h: 0.8, dry: 30, fuel: 80, fuelType: 'xenon',
  nodes: stack(0.8, 0.8, false), unlock: 'm-moon',
});

// Secret engines (not in the normal career palette until the ship is unlocked)
eng({
  id: 'engine-spike', name: 'Linear Spike', blurb: 'An aerospike ramp. Efficient from pad to vacuum.',
  w: 3.4, h: 1.6, dry: 1800, thrustSL: 1400000, thrustVac: 1620000, ispSL: 345, ispVac: 390,
  fuelType: 'hydrolox', funMin: 0, realMin: 0.25, gimbal: 4, plume: 'spike', secret: 'nova', unlock: 'secret',
  shape: 'spike',
});
eng({
  id: 'engine-nuclear', name: 'Hearth Nuclear', blurb: 'A nuclear thermal torch. Quiet, hot, and very efficient.',
  w: 2.2, h: 3.6, dry: 2800, thrustSL: 60000, thrustVac: 440000, ispSL: 400, ispVac: 860,
  fuelType: 'hydrolox', funMin: 0, realMin: 0.2, gimbal: 3, plume: 'nuclear', secret: 'nova', unlock: 'secret',
  shape: 'nuclear',
});
eng({
  id: 'engine-fusion', name: 'White Torch', blurb: 'Fusion. The exhaust is a wall of light.',
  w: 3.2, h: 6, dry: 9000, thrustSL: 2800000, thrustVac: 3500000, ispSL: 80000, ispVac: 200000,
  fuelType: 'fusion', funMin: 0, realMin: 0.35, gimbal: 3, plume: 'fusion', secret: 'phantom', unlock: 'secret',
  shape: 'fusion',
});
eng({
  id: 'engine-ring', name: 'Ring Merlin', blurb: 'One of the forty-two. Meant to fly in a circle.',
  w: 1.2, h: 2.4, dry: 380, thrustSL: 780000, thrustVac: 860000, ispSL: 290, ispVac: 320,
  fuelType: 'kerolox', funMin: 0, realMin: 0.3, gimbal: 4, plume: 'kerolox', secret: 'leviathan', unlock: 'secret',
});

// —— Structure ——
add({
  id: 'decoupler', name: 'Stack Separator', category: 'Structure', shape: 'decoupler',
  blurb: 'A clean break between stages.',
  w: 1.8, h: 0.35, dry: 60, decoupler: 1,
  nodes: stack(1.8, 0.35, false), unlock: 'start',
});
add({
  id: 'decoupler-w', name: 'Wide Separator', category: 'Structure', shape: 'decoupler',
  blurb: 'A separator for 3.7 m stacks.',
  w: 3.7, h: 0.4, dry: 140, decoupler: 1,
  nodes: stack(3.7, 0.4, false), unlock: 'm-hop',
});
add({
  id: 'separator-9', name: 'Hull Separator', category: 'Structure', shape: 'decoupler',
  blurb: 'A 9 m stage break.',
  w: 9, h: 0.6, dry: 800, decoupler: 1,
  nodes: stack(9, 0.6, false), unlock: 'm-high',
});
add({
  id: 'hot-ring', name: 'Hot Ring', category: 'Structure', shape: 'hotring',
  blurb: 'Vents the upper engines, then lets go. Hot staging.',
  w: 9, h: 2.4, dry: 6000, decoupler: 1, hot: 1,
  nodes: stack(9, 2.4, false), unlock: 'm-high',
});
add({
  id: 'interstage', name: 'Interstage', category: 'Structure', shape: 'interstage',
  blurb: 'A hollow skirt between stages.',
  w: 3.7, h: 4.2, dry: 1100, decoupler: 1,
  nodes: stack(3.7, 4.2, false), unlock: 'm-hop',
});
add({
  id: 'radial', name: 'Radial Decoupler', category: 'Structure', shape: 'radial',
  blurb: 'Holds a side booster, then shoves it away.',
  w: 0.6, h: 1.2, dry: 80, decoupler: 1, radial: 1,
  nodes: [node('inner', -0.3, 0, 'left', 'radial'), node('outer', 0.3, 0, 'right', 'radial')],
  unlock: 'm-heavy',
});
add({
  id: 'adapter', name: 'Step Adapter', category: 'Structure', shape: 'cone',
  blurb: 'Joins a narrow stack to a wide one.',
  w: 3.2, h: 1.4, dry: 180,
  nodes: [node('top', 0, 0.7, 'up', 'stack'), node('bottom', 0, -0.7, 'down', 'stack')],
  unlock: 'm-hop',
});
add({
  id: 'adapter-9', name: 'Broad Adapter', category: 'Structure', shape: 'cone',
  blurb: 'From 5 m thinking to a 9 m hull.',
  w: 9, h: 3, dry: 1400,
  nodes: [node('top', 0, 1.5, 'up', 'stack'), node('bottom', 0, -1.5, 'down', 'stack')],
  unlock: 'm-high',
});
add({
  id: 'dock-s', name: 'Pin Port', category: 'Structure', shape: 'dock',
  blurb: 'A small docking port.',
  w: 0.8, h: 0.4, dry: 40, dock: 1,
  nodes: [node('bottom', 0, -0.2, 'down', 'stack'), node('top', 0, 0.2, 'up', 'stack')],
  unlock: 'm-pad',
});
add({
  id: 'dock-l', name: 'Harbor Port', category: 'Structure', shape: 'dock',
  blurb: 'A wide port for depots and stations.',
  w: 1.8, h: 0.5, dry: 120, dock: 2,
  nodes: [node('bottom', 0, -0.25, 'down', 'stack'), node('top', 0, 0.25, 'up', 'stack')],
  unlock: 'm-dock',
});
add({
  id: 'shield', name: 'Heat Shield', category: 'Structure', shape: 'shield',
  blurb: 'A blunt disc that turns fire into drag.',
  w: 2.6, h: 0.5, dry: 300, shield: 1.4,
  nodes: [node('top', 0, 0.25, 'up', 'stack')],
  unlock: 'm-high',
});
add({
  id: 'shield-h', name: 'Aegis Shield', category: 'Structure', shape: 'shield',
  blurb: 'A heavier shield for coming home fast.',
  w: 3.7, h: 0.6, dry: 700, shield: 2.2,
  nodes: [node('top', 0, 0.3, 'up', 'stack')],
  unlock: 'm-moon',
});
add({
  id: 'nose', name: 'Nose Cone', category: 'Aero', shape: 'cone',
  blurb: 'A simple point.',
  w: 1.6, h: 1.8, dry: 60,
  nodes: [node('bottom', 0, -0.9, 'down', 'stack')],
  unlock: 'start', cdAxial: 0.08,
});
add({
  id: 'nose-sharp', name: 'Needle Nose', category: 'Aero', shape: 'cone',
  blurb: 'Longer, slicker.',
  w: 1.4, h: 3.2, dry: 80,
  nodes: [node('bottom', 0, -1.6, 'down', 'stack')],
  unlock: 'm-hop', cdAxial: 0.06,
});
add({
  id: 'nose-ship', name: 'Starship Nose', category: 'Aero', shape: 'shipnose',
  blurb: 'The steel nose of the upper ship, with a header inside.',
  w: 9, h: 10, dry: 8000, fuel: 0, fuelType: null, belly: 0.2,
  nodes: [node('bottom', 0, -5, 'down', 'stack')],
  unlock: 'm-heavy', cdAxial: 0.12,
});
add({
  id: 'fairing', name: 'Clamshell Fairing', category: 'Aero', shape: 'fairing',
  blurb: 'Protects the payload, then splits away.',
  w: 5.2, h: 10, dry: 1700, fairing: 1,
  nodes: [node('bottom', 0, -5, 'down', 'stack')],
  unlock: 'm-hop',
});
add({
  id: 'fairing-l', name: 'Long Fairing', category: 'Aero', shape: 'fairing',
  blurb: 'A taller clamshell for awkward payloads.',
  w: 5.2, h: 16, dry: 2400, fairing: 1,
  nodes: [node('bottom', 0, -8, 'down', 'stack')],
  unlock: 'm-barge',
});
add({
  id: 'fin', name: 'Fin', category: 'Aero', shape: 'fin',
  blurb: 'Weathercocks the rocket while the air is thick.',
  w: 1.4, h: 1.8, dry: 40, fin: 1.0,
  nodes: sideNode(1.4, 1.8), unlock: 'start',
});
add({
  id: 'fin-l', name: 'Broad Fin', category: 'Aero', shape: 'fin',
  blurb: 'More authority, more drag.',
  w: 2.0, h: 2.6, dry: 70, fin: 1.8,
  nodes: sideNode(2.0, 2.6), unlock: 'm-hop',
});
add({
  id: 'gridfin', name: 'Grid Fin', category: 'Aero', shape: 'grid',
  blurb: 'A lattice paddle. Steers a falling booster.',
  w: 1.6, h: 1.3, dry: 80, fin: 0.4, grid: 2.4,
  nodes: sideNode(1.6, 1.3), unlock: 'm-hop',
});
add({
  id: 'gridfin-h', name: 'Catch Fin', category: 'Aero', shape: 'grid-h',
  blurb: 'A huge lattice. Also the handle the tower grabs.',
  w: 3.4, h: 2.6, dry: 900, fin: 0.5, grid: 4, catchFin: 1,
  nodes: sideNode(3.4, 2.6), unlock: 'm-heavy',
});
add({
  id: 'wing', name: 'Glide Wing', category: 'Aero', shape: 'wing',
  blurb: 'Lift for spaceplanes and long entries.',
  w: 7, h: 1.4, dry: 280, wing: 2.2, fin: 0.3,
  nodes: sideNode(7, 1.4), unlock: 'm-mars',
});
add({
  id: 'canard', name: 'Canard', category: 'Aero', shape: 'fin',
  blurb: 'A nose fin. It wants to swap ends. Use lightly.',
  w: 1.2, h: 0.7, dry: 30, fin: -0.6, wing: 0.4,
  nodes: sideNode(1.2, 0.7), unlock: 'm-mars',
});
add({
  id: 'flap', name: 'Steel Flap', category: 'Aero', shape: 'flap',
  blurb: 'Holds a belly-down fall, then lets you flip.',
  w: 3.6, h: 2.2, dry: 1400, flap: 1, wing: 0.3, belly: 0.5,
  nodes: sideNode(3.6, 2.2), unlock: 'm-high',
});
add({
  id: 'airbrake', name: 'Airbrake', category: 'Aero', shape: 'fin',
  blurb: 'A slab of drag you can open in the HUD.',
  w: 1.3, h: 1.5, dry: 50, fin: 0.2, grid: 0.8,
  nodes: sideNode(1.3, 1.5), unlock: 'm-mars',
});
add({
  id: 'chute', name: 'Canopy', category: 'Aero', shape: 'chute',
  blurb: 'A parachute. Open it after the fire, not during.',
  w: 1.2, h: 0.6, dry: 80, chute: 1,
  nodes: [node('bottom', 0, -0.3, 'down', 'stack')],
  unlock: 'start',
});
add({
  id: 'drogue', name: 'Drogue', category: 'Aero', shape: 'chute',
  blurb: 'A small chute that steadies a hot fall.',
  w: 0.8, h: 0.4, dry: 30, chute: 0.35,
  nodes: [node('bottom', 0, -0.2, 'down', 'stack')],
  unlock: 'start',
});
add({
  id: 'chute-h', name: 'Main Array', category: 'Aero', shape: 'chute',
  blurb: 'Three canopies for a heavy capsule.',
  w: 2.2, h: 0.7, dry: 180, chute: 2.4,
  nodes: [node('bottom', 0, -0.35, 'down', 'stack')],
  unlock: 'm-pad',
});

// —— Ground ——
add({
  id: 'leg', name: 'Landing Leg', category: 'Ground', shape: 'leg',
  blurb: 'A leg. Deploy before you need it.',
  w: 1.5, h: 1.6, dry: 60, leg: 1,
  nodes: sideNode(1.5, 1.6), unlock: 'start',
});
add({
  id: 'leg-h', name: 'Heavy Leg', category: 'Ground', shape: 'leg',
  blurb: 'For boosters that come home hot.',
  w: 2.4, h: 2.8, dry: 180, leg: 1.6,
  nodes: sideNode(2.4, 2.8), unlock: 'm-pad',
});
add({
  id: 'leg-tiny', name: 'Lander Foot', category: 'Ground', shape: 'leg',
  blurb: 'A light foot for low gravity.',
  w: 1.3, h: 1.1, dry: 25, leg: 0.7,
  nodes: sideNode(1.3, 1.1), unlock: 'm-moon',
});
add({
  id: 'wheel', name: 'Gear Wheel', category: 'Ground', shape: 'wheel',
  blurb: 'Rolls on the ground. Not a substitute for legs in a rocket fall.',
  w: 0.8, h: 0.8, dry: 40, wheel: 1,
  nodes: sideNode(0.8, 0.8), unlock: 'm-mars',
});

// —— Power ——
add({
  id: 'battery-s', name: 'Cell', category: 'Power', shape: 'battery',
  blurb: 'A small battery.',
  w: 0.6, h: 0.5, dry: 20, battery: 80,
  nodes: stack(0.6, 0.5, false), unlock: 'start',
});
add({
  id: 'battery-l', name: 'Rack Battery', category: 'Power', shape: 'battery',
  blurb: 'A rack of cells for long coasts.',
  w: 1.2, h: 1.2, dry: 80, battery: 500,
  nodes: stack(1.2, 1.2, false), unlock: 'm-hop',
});
add({
  id: 'battery-xl', name: 'Depot Cell', category: 'Power', shape: 'battery',
  blurb: 'Enough power to run an ion stage for a while.',
  w: 1.6, h: 1.6, dry: 160, battery: 2000,
  nodes: stack(1.6, 1.6, false), unlock: 'm-mars',
});
add({
  id: 'solar', name: 'Solar Cheek', category: 'Power', shape: 'solar',
  blurb: 'A panel. Useless in shadow, lovely in sunlight.',
  w: 2.4, h: 0.6, dry: 20, solar: 6,
  nodes: sideNode(2.4, 0.6), unlock: 'm-hop',
});
add({
  id: 'solar-lg', name: 'Solar Wing', category: 'Power', shape: 'solar',
  blurb: 'A long array.',
  w: 6, h: 1.2, dry: 50, solar: 22,
  nodes: sideNode(6, 1.2), unlock: 'm-barge',
});
add({
  id: 'rtg', name: 'Ember Cell', category: 'Power', shape: 'battery',
  blurb: 'A warm brick that makes a little power forever.',
  w: 0.7, h: 0.8, dry: 60, solar: 3, battery: 20,
  nodes: stack(0.7, 0.8, false), unlock: 'm-moon',
});

// —— Control ——
add({
  id: 'rcs', name: 'RCS Block', category: 'Control', shape: 'rcs',
  blurb: 'Cold jets for translation and fine turns.',
  w: 0.4, h: 0.4, dry: 15, rcs: 2500, fuel: 12, fuelType: 'monoprop', torque: 2000,
  nodes: sideNode(0.4, 0.4), unlock: 'start',
});
add({
  id: 'rcs-h', name: 'Heavy RCS', category: 'Control', shape: 'rcs',
  blurb: 'Enough push to slide a booster onto a deck.',
  w: 0.7, h: 0.6, dry: 40, rcs: 18000, fuel: 80, fuelType: 'monoprop', torque: 8000,
  nodes: sideNode(0.7, 0.6), unlock: 'm-pad',
});
add({
  id: 'wheel-rw', name: 'Reaction Wheel', category: 'Control', shape: 'ring',
  blurb: 'Spins the ship without spending fuel.',
  w: 1.2, h: 0.5, dry: 60, torque: 45000, battery: 10,
  nodes: stack(1.2, 0.5, false), unlock: 'm-hop',
});
add({
  id: 'antenna', name: 'Dish', category: 'Control', shape: 'probe',
  blurb: 'A dish. It does not fly better. It looks like a mission.',
  w: 1.4, h: 1.6, dry: 30,
  nodes: [node('bottom', 0, -0.8, 'down', 'stack')],
  unlock: 'm-barge',
});
add({
  id: 'cargo', name: 'Cargo Bay', category: 'Structure', shape: 'tank',
  blurb: 'An empty bay. Mass you chose on purpose.',
  w: 2.4, h: 4, dry: 400,
  nodes: stack(2.4, 4, false), unlock: 'm-barge',
});
add({
  id: 'payload-sat', name: 'Relay Sat', category: 'Command', shape: 'probe',
  blurb: 'A payload with a probe brain. Deploy it and leave.',
  w: 1.4, h: 1.6, dry: 200, command: 2, torque: 4000, battery: 60,
  nodes: [node('bottom', 0, -0.8, 'down', 'stack')],
  unlock: 'm-hop',
});

// Secret airframes
add({
  id: 'nova-body', name: 'Nova Fuselage', category: 'Tanks', shape: 'plane',
  blurb: 'A lifting body full of hydrogen.',
  w: 3.6, h: 22, dry: 14000, fuel: 62000, fuelType: 'hydrolox', wing: 1.4, belly: 0.3,
  nodes: stack(3.6, 22, true), secret: 'nova', unlock: 'secret',
});
add({
  id: 'nova-wing', name: 'Nova Wing', category: 'Aero', shape: 'wing',
  blurb: 'A long wing for the spaceplane.',
  w: 11, h: 1.6, dry: 900, wing: 4.5, fin: 0.4,
  nodes: sideNode(11, 1.6), secret: 'nova', unlock: 'secret',
});
add({
  id: 'leviathan-ring', name: 'Leviathan Ring', category: 'Structure', shape: 'leviring',
  blurb: 'A hollow ring. The sky shows through the middle.',
  w: 28, h: 10, dry: 180000, fuel: 1700000, fuelType: 'kerolox',
  nodes: stack(28, 10, true), secret: 'leviathan', unlock: 'secret',
});
add({
  id: 'leviathan-core', name: 'Station Spine', category: 'Command', shape: 'station',
  blurb: 'The section the ring carries upstairs.',
  w: 4.5, h: 18, dry: 42000, command: 2, torque: 20000, battery: 800, dock: 2,
  nodes: stack(4.5, 18, true), secret: 'leviathan', unlock: 'secret',
});
add({
  id: 'helios-bus', name: 'Helios Bus', category: 'Command', shape: 'helios',
  blurb: 'The mothership. The sail does the rest.',
  w: 4, h: 8, dry: 9000, command: 3, torque: 8000, battery: 2000, solar: 40,
  nodes: stack(4, 8, true), secret: 'helios', unlock: 'secret',
});
add({
  id: 'helios-sail', name: 'Light Sail', category: 'Aero', shape: 'sail',
  blurb: 'A mirrored sheet. Thrust is sunlight.',
  w: 40, h: 8, dry: 400, sail: 1,
  nodes: sideNode(8, 8), secret: 'helios', unlock: 'secret',
});
add({
  id: 'phantom-hull', name: 'Phantom Hull', category: 'Tanks', shape: 'phantom',
  blurb: 'A dark wedge with a fusion magazine.',
  w: 4.4, h: 16, dry: 28000, fuel: 2500, fuelType: 'fusion', command: 3, torque: 60000, battery: 600,
  nodes: stack(4.4, 16, true), secret: 'phantom', unlock: 'secret',
});
add({
  id: 'hook-hub', name: 'Hook Hub', category: 'Command', shape: 'hook',
  blurb: 'The spinner. A cable, a motor, a sense of timing.',
  w: 3, h: 3, dry: 8000, command: 2, battery: 5000, torque: 4000,
  nodes: stack(3, 3, false), secret: 'hook', unlock: 'secret',
});
add({
  id: 'hook-mass', name: 'Counterweight', category: 'Structure', shape: 'probe',
  blurb: 'Mass at the other end of the cable.',
  w: 1.6, h: 1.6, dry: 6000,
  nodes: [node('top', 0, 0.8, 'up', 'stack')], secret: 'hook', unlock: 'secret',
});
add({
  id: 'fusion-tank', name: 'Torch Magazine', category: 'Tanks', shape: 'phantom',
  blurb: 'A little fusion fuel goes a long way.',
  w: 2, h: 2, dry: 400, fuel: 800, fuelType: 'fusion',
  nodes: stack(2, 2, false), secret: 'phantom', unlock: 'secret',
});

// —— Crew Dragon ——
add({
  id: 'dragon-nose', name: 'Dragon Nose Cone', category: 'Aero', shape: 'dragon-nose',
  blurb: 'Hinged cover over the docking port and the forward Dracos. Opens in orbit, closes for entry.',
  w: 2.4, h: 1.1, dry: 150, nose: 1, nodes: [node('bottom', 0, -0.55, 'down', 'stack')], unlock: 'm-pad',
});
add({
  id: 'dragon-drogues', name: 'Dragon Drogues', category: 'Aero', shape: 'chute',
  blurb: 'Two drogue chutes. Rated to about 250 m/s; open them faster and they tear.',
  w: 0.7, h: 0.4, dry: 60, chute: 0.35, chuteKind: 'drogue', chuteCount: 2, ripSpeed: 250,
  nodes: [node('inner', 0, -0.2, 'down', 'radial')], unlock: 'm-pad',
});
add({
  id: 'dragon-mains', name: 'Dragon Mains', category: 'Aero', shape: 'chute',
  blurb: 'Four main chutes. Rated to about 110 m/s; they rip above that.',
  w: 0.9, h: 0.5, dry: 260, chute: 8.5, chuteKind: 'main', chuteCount: 4, ripSpeed: 110,
  nodes: [node('inner', 0, -0.25, 'down', 'radial')], unlock: 'm-pad',
});
add({
  id: 'trunk-sep', name: 'Trunk Separation', category: 'Structure', shape: 'decoupler',
  blurb: 'Lets the capsule leave its trunk before entry.', w: 3.7, h: 0.25, dry: 80, decoupler: 1, entrySep: 'Trunk',
  nodes: stack(3.7, 0.25, false), unlock: 'm-pad',
});
add({
  id: 'dragon-sep', name: 'Dragon Separation', category: 'Structure', shape: 'decoupler',
  blurb: 'Releases Dragon from the second stage.', w: 3.7, h: 0.35, dry: 120, decoupler: 1,
  nodes: stack(3.7, 0.35, false), unlock: 'm-pad',
});

// —— Saturn V (Apollo) ——
tank({
  id: 'tank-sic', name: 'S-IC First Stage', shape: 'tank-saturn', livery: 'sic',
  blurb: 'Boeing-built first stage. 10.1 m wide, about 2,160 t of RP-1 and liquid oxygen.',
  w: 10.1, h: 36, dry: 120000, fuel: 2160000, fuelType: 'kerolox', unlock: 'm-heavy',
});
eng({
  id: 'engine-f1-5', name: 'F-1 Cluster (5)', blurb: 'Five F-1s: 33.9 MN at liftoff. Four outboard gimbal, the centre is fixed and shuts down early.',
  w: 10.1, h: 6, dry: 42000, thrustSL: 5 * 6770000, thrustVac: 5 * 7770000, ispSL: 263, ispVac: 304,
  fuelType: 'kerolox', funMin: 0, realMin: 1, gimbal: 6, bells: 5, presets: [5, 4], ceco: 0.3,
  plume: 'kerolox', shape: 'f1five', unlock: 'm-heavy',
  nodes: [node('top', 0, 3, 'up', 'stack')],
});
add({
  id: 'sep-sic', name: 'S-IC/S-II Separation Plane', category: 'Structure', shape: 'decoupler',
  blurb: 'First-plane separation. Retro-rockets push the spent S-IC back.',
  w: 10.1, h: 0.5, dry: 900, decoupler: 1, retro: 8, nodes: stack(10.1, 0.5, false), unlock: 'm-heavy',
});
add({
  id: 'interstage-sii', name: 'S-II Aft Interstage', category: 'Structure', shape: 'interstage-saturn',
  blurb: 'The skirt around the J-2s. Drops 30 s after S-II ignition (second-plane separation).',
  w: 10.1, h: 5.6, dry: 4800, decoupler: 1, delayFire: 30, nodes: stack(10.1, 5.6, false), unlock: 'm-heavy',
});
eng({
  id: 'engine-j2-5', name: 'J-2 Cluster (5)', blurb: 'Five J-2s on the S-II. 5.2 MN in vacuum, Isp 421 s. Centre engine cuts off early.',
  w: 10.1, h: 4.2, dry: 8000, thrustSL: 5 * 486000, thrustVac: 5 * 1033000, ispSL: 200, ispVac: 421,
  fuelType: 'hydrolox', funMin: 0, realMin: 1, gimbal: 6, bells: 5, presets: [5, 4], ceco: 0.3, ullage: 1,
  plume: 'hydrolox', shape: 'j2five', unlock: 'm-heavy',
  nodes: [node('top', 0, 2.1, 'up', 'stack'), node('bottom', 0, -2.1, 'down', 'stack')],
});
tank({
  id: 'tank-sii', name: 'S-II Second Stage', shape: 'tank-saturn', livery: 'sii',
  blurb: 'North American second stage. About 444 t of liquid hydrogen and oxygen.',
  w: 10.1, h: 21, dry: 32000, fuel: 444000, fuelType: 'hydrolox', unlock: 'm-heavy',
});
add({
  id: 'sep-sii', name: 'S-II/S-IVB Separation', category: 'Structure', shape: 'cone-saturn',
  blurb: 'Tapers 10.1 m to 6.6 m. Stays on the S-II when the S-IVB leaves.',
  w: 10.1, h: 3.4, dry: 3600, decoupler: 1, retro: 4,
  nodes: [node('top', 0, 1.7, 'up', 'stack'), node('bottom', 0, -1.7, 'down', 'stack')], unlock: 'm-heavy',
});
eng({
  id: 'engine-j2', name: 'J-2', blurb: 'One restartable J-2. Burn to orbit, then relight for the second burn. 1,033 kN, Isp 421 s.',
  w: 2.0, h: 3.4, dry: 1600, thrustSL: 486000, thrustVac: 1033000, ispSL: 200, ispVac: 421,
  fuelType: 'hydrolox', funMin: 0, realMin: 0.6, gimbal: 7, ullage: 1, plume: 'hydrolox', unlock: 'm-heavy',
  nodes: [node('top', 0, 1.7, 'up', 'stack'), node('bottom', 0, -1.7, 'down', 'stack')],
});
tank({
  id: 'tank-sivb', name: 'S-IVB Third Stage', shape: 'tank-saturn', livery: 'sivb',
  blurb: 'Douglas third stage. About 109 t of hydrogen and oxygen for orbit and the second burn.',
  w: 6.6, h: 15, dry: 11000, fuel: 109000, fuelType: 'hydrolox', unlock: 'm-heavy',
});
add({
  id: 'iu', name: 'Instrument Unit', category: 'Command', shape: 'ring',
  blurb: 'The ring of guidance computers that flies the Saturn V.',
  w: 6.6, h: 0.9, dry: 2000, command: 1, torque: 400000, battery: 200, nodes: stack(6.6, 0.9, false), unlock: 'm-heavy',
});
add({
  id: 'sla', name: 'Spacecraft-LM Adapter', category: 'Structure', shape: 'cone-saturn',
  blurb: 'Tapers 6.6 m to 3.9 m. The lunar module rides inside.',
  w: 6.6, h: 8.5, dry: 17000, nodes: [node('top', 0, 4.25, 'up', 'stack'), node('bottom', 0, -4.25, 'down', 'stack')], unlock: 'm-heavy',
});
add({
  id: 'sep-csm', name: 'CSM Separation Ring', category: 'Structure', shape: 'decoupler',
  blurb: 'Lets the Apollo CSM fly free.', w: 3.9, h: 0.3, dry: 100, decoupler: 1,
  nodes: stack(3.9, 0.3, false), unlock: 'm-heavy',
});
eng({
  id: 'engine-sps', name: 'SPS Engine', blurb: 'The service module engine. 91 kN, Isp 314 s. Used for the deorbit burn.',
  w: 2.4, h: 3.6, dry: 300, thrustSL: 40000, thrustVac: 91000, ispSL: 200, ispVac: 314,
  fuelType: 'kerolox', funMin: 0, realMin: 1, gimbal: 6, plume: 'hypergol', unlock: 'm-heavy',
  nodes: [node('top', 0, 1.8, 'up', 'stack'), node('bottom', 0, -1.8, 'down', 'stack')],
});
tank({
  id: 'apollo-sm', name: 'Apollo Service Module', shape: 'apollo-sm',
  blurb: 'Propellant, fuel cells and radiators for the CSM.',
  w: 3.9, h: 7.5, dry: 6100, fuel: 18400, fuelType: 'kerolox', unlock: 'm-heavy',
});
add({
  id: 'apollo-cm', name: 'Apollo Command Module', category: 'Command', shape: 'apollo-cm',
  blurb: 'Three seats behind an ablative heat shield. Comes home under three main chutes.',
  w: 3.9, h: 3.2, dry: 5560, command: 3, torque: 30000, battery: 400, shield: 1, chuteSet: 'apollo', rcs: 12, liftLD: 0.3,
  nodes: [node('bottom', 0, -1.6, 'down', 'stack'), node('top', 0, 1.6, 'up', 'stack'),
    node('left', -1.1, 0.9, 'left', 'radial'), node('right', 1.1, 0.9, 'right', 'radial')], unlock: 'm-heavy',
});
add({
  id: 'sep-cmsm', name: 'CM/SM Separation', category: 'Structure', shape: 'decoupler',
  blurb: 'Drops the service module just before entry.', w: 3.9, h: 0.2, dry: 60, decoupler: 1, entrySep: 'Service module',
  nodes: stack(3.9, 0.2, false), unlock: 'm-heavy',
});
add({
  id: 'apollo-drogues', name: 'Apollo Drogues', category: 'Aero', shape: 'chute',
  blurb: 'Two 5 m drogues. Rated to about 230 m/s.',
  w: 0.6, h: 0.35, dry: 40, chute: 0.3, chuteKind: 'drogue', chuteCount: 2, ripSpeed: 230,
  nodes: [node('inner', 0, -0.18, 'down', 'radial')], unlock: 'm-heavy',
});
add({
  id: 'apollo-mains', name: 'Apollo Mains', category: 'Aero', shape: 'chute',
  blurb: 'Three 25 m ringsail mains. Rated to about 100 m/s.',
  w: 0.8, h: 0.45, dry: 220, chute: 4.6, chuteKind: 'main', chuteCount: 3, ripSpeed: 100,
  nodes: [node('inner', 0, -0.22, 'down', 'radial')], unlock: 'm-heavy',
});
add({
  id: 'les', name: 'Launch Escape System', category: 'Aero', shape: 'les',
  blurb: 'Escape tower and boost cover. Jettisoned after S-II ignition.',
  w: 1.4, h: 10, dry: 4200, fairing: 1, delayFire: 6,
  nodes: [node('bottom', 0, -5, 'down', 'stack')], unlock: 'm-heavy',
});

export const PARTS = LIST;
export const PART_BY_ID = Object.fromEntries(PARTS.map((p) => [p.id, p]));

export function getPart(id) {
  const p = PART_BY_ID[id];
  if (!p) throw new Error(`Unknown part ${id}`);
  return p;
}

export const CATEGORIES = [...new Set(PARTS.map((p) => p.category))];

export function partUnlocked(part, save) {
  if (part.secret) {
    const st = save?.secrets?.[part.secret];
    return st === 'unlocked' || st === 'seen';
  }
  if (save?.sandbox) return true;
  if (part.unlock === 'start') return true;
  return !!save?.completed?.[part.unlock];
}
