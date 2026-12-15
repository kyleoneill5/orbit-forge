/** Campaign. Ids match part unlock tags. */

export const MISSIONS = [
  {
    id: 'm-hop',
    name: 'First Hop',
    detail: 'Climb past 1 km and land upright, slower than 6 m/s.',
    check: (sim) => sim.log.maxAlt >= 1000 && sim.log.landings.some((l) => l.speed < 6 && l.upright < 0.6),
  },
  {
    id: 'm-space',
    name: 'Above the Air',
    detail: 'Leave the atmosphere. Space begins at 90 km.',
    requires: 'm-hop',
    check: (sim) => sim.log.maxAlt >= 90000,
  },
  {
    id: 'm-orbit',
    name: 'First Circle',
    detail: 'Hold a stable orbit. Periapsis above 100 km.',
    requires: 'm-space',
    check: (sim) => sim.log.orbit,
  },
  {
    id: 'm-pad',
    name: 'Home Again',
    detail: 'Reach orbit, then bring the booster back to the landing zone.',
    requires: 'm-orbit',
    check: (sim) => sim.log.orbit && sim.log.landings.some((l) => l.kind === 'pad'),
  },
  {
    id: 'm-barge',
    name: 'Of Course I Still Love You',
    detail: 'Land the booster on the downrange barge, within 15 m of the center.',
    requires: 'm-pad',
    check: (sim) => sim.log.landings.some((l) => l.kind === 'barge' && l.dist < 15),
  },
  {
    id: 'm-high',
    name: 'High Perch',
    detail: 'Raise periapsis past 200 km and still recover the booster.',
    requires: 'm-barge',
    check: (sim) => sim.log.peri >= 200000 && sim.log.landings.some((l) => l.kind === 'pad' || l.kind === 'barge'),
  },
  {
    id: 'm-dock',
    name: 'Soft Dock',
    detail: 'Meet the depot and dock under 0.5 m/s.',
    requires: 'm-high',
    check: (sim) => sim.log.docked && (sim.log.dockSpeed == null || sim.log.dockSpeed < 0.5),
  },
  {
    id: 'm-heavy',
    name: 'Three Torches',
    detail: 'Fly the triple-core lifter to orbit and land both side boosters.',
    requires: 'm-dock',
    check: (sim) => sim.log.profile === 'heavy' && sim.log.orbit && sim.log.landings.length >= 2,
  },
  {
    id: 'm-catch',
    name: 'Talon Catch',
    detail: 'Catch the heavy booster in the tower arms. Under 2 m/s is perfect.',
    requires: 'm-heavy',
    check: (sim) => sim.log.catches.length > 0,
  },
  {
    id: 'm-transfer',
    name: 'Depot Run',
    detail: 'Dock and move at least 20 tonnes of propellant.',
    requires: 'm-catch',
    check: (sim) => sim.log.transferred >= 20000,
  },
  {
    id: 'm-moon',
    name: 'Grey Guest',
    detail: 'Land on the Moon. Upright, and slower than 6 m/s.',
    requires: 'm-transfer',
    check: (sim) => sim.log.landings.some((l) => l.body === 'moon' && l.speed < 6),
  },
  {
    id: 'm-mars',
    name: 'Red Arrival',
    detail: 'Aerobrake at Mars and land under 6 m/s.',
    requires: 'm-moon',
    check: (sim) => sim.log.landings.some((l) => l.body === 'mars' && l.speed < 6),
  },
  {
    id: 'm-heat',
    name: 'Fire Wall',
    detail: 'Survive a hot re-entry and land on Earth.',
    requires: 'm-mars',
    check: (sim) => sim.log.maxQ > 20000 && sim.log.landings.some((l) => l.body === 'earth'),
  },
  {
    id: 'm-venus',
    name: 'Amber Veil',
    detail: 'Enter the sphere of Venus.',
    requires: 'm-heat',
    check: (sim) => sim.log.visited.includes('venus'),
  },
  {
    id: 'm-mercury',
    name: 'Cinder Pass',
    detail: 'Enter the sphere of Mercury.',
    requires: 'm-venus',
    check: (sim) => sim.log.visited.includes('mercury'),
  },
  {
    id: 'm-jupiter',
    name: 'Banded Giant',
    detail: 'Enter the sphere of Jupiter.',
    requires: 'm-mercury',
    check: (sim) => sim.log.visited.includes('jupiter'),
  },
  {
    id: 'm-titan',
    name: 'Orange Moon',
    detail: 'Reach Titan.',
    requires: 'm-jupiter',
    check: (sim) => sim.log.visited.includes('titan'),
  },
  {
    id: 'm-return',
    name: 'Long Way Home',
    detail: 'After Titan, land on Earth again.',
    requires: 'm-titan',
    check: (sim) => sim.log.visited.includes('titan') && sim.log.landings.some((l) => l.body === 'earth' && l.speed < 8),
  },
];

export const CONTRACTS = [
  { id: 'c-orbit', name: 'Orbital beacon', detail: 'Reach orbit.', pay: 25000, check: (s) => s.log.orbit },
  { id: 'c-pad', name: 'Pad recovery', detail: 'Land a stage on the zone.', pay: 30000, check: (s) => s.log.landings.some((l) => l.kind === 'pad') },
  { id: 'c-moon', name: 'Moon sample', detail: 'Land on the Moon.', pay: 80000, check: (s) => s.log.landings.some((l) => l.body === 'moon') },
  { id: 'c-dock', name: 'Resupply', detail: 'Dock with another ship.', pay: 40000, check: (s) => s.log.docked },
  { id: 'c-venus', name: 'Cloud survey', detail: 'Enter Venus.', pay: 90000, check: (s) => s.log.visited.includes('venus') },
  { id: 'c-mars', name: 'Red sample', detail: 'Land on Mars.', pay: 120000, check: (s) => s.log.landings.some((l) => l.body === 'mars') },
  { id: 'c-catch', name: 'Tower trial', detail: 'Catch a booster.', pay: 50000, check: (s) => (s.log.catches || []).length > 0 },
  { id: 'c-escape', name: 'Leave home', detail: 'Escape Earth.', pay: 60000, check: (s) => s.log.escaped },
];

export function missionAvailable(m, save) {
  if (save.completed?.[m.id]) return true;
  if (!m.requires) return true;
  return !!save.completed?.[m.requires];
}

export function nextMission(save) {
  return MISSIONS.find((m) => !save.completed?.[m.id] && missionAvailable(m, save)) || null;
}

export function evaluateFlight(sim, save) {
  const done = [];
  for (const m of MISSIONS) {
    if (save.completed?.[m.id]) continue;
    if (m.requires && !save.completed?.[m.requires]) continue;
    try {
      if (m.check(sim)) done.push(m);
    } catch {
      /* ignore a bad check */
    }
  }
  const paid = [];
  for (const c of CONTRACTS) {
    try {
      if (c.check(sim)) paid.push(c);
    } catch {
      /* ignore */
    }
  }
  return { done, paid };
}
