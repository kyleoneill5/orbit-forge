import { stackBuilder, autoStage, analyze, layout } from './build.js';
import { getPart } from './parts.js';

function finish(k, profile, site = 'meridian') {
  autoStage(k.build);
  k.build.profile = profile;
  k.build.site = site;
  layout(k.build);
  return k.build;
}

/** Seat a payload on top of its upper stage, inside the fairing, instead of hanging off the side. */
function tuck(part, parent) {
  const pd = getPart(parent.defId);
  const d = getPart(part.defId);
  part.lx = 0;
  part.ly = pd.h / 2 + d.h / 2 + 0.6;
  part.lrot = 0;
  part.inside = true;
  return part;
}

export function buildHopper() {
  const k = stackBuilder('Hopper');
  const pod = k.setRoot('pod-pioneer');
  k.onto(pod, 'chute', 'top');
  const tank = k.below('tank-med');
  k.below('engine-gust');
  k.sides(tank, 'fin');
  k.sides(tank, 'leg');
  return finish(k, 'hopper', 'meridian');
}

export function buildAether(crew = false) {
  const k = stackBuilder(crew ? 'Falcon 9 Crew' : 'Falcon 9');
  if (crew) {
    k.setRoot('dragon-nose');
    const pod = k.below('pod-drake');
    k.onto(pod, 'dragon-drogues', 'left');
    k.onto(pod, 'dragon-mains', 'right');
    k.below('trunk-sep');
    k.below('trunk');
    k.below('dragon-sep');
  } else {
    k.setRoot('fairing');
    const satParent = k.below('tank-upper');
    tuck(k.onto(satParent, 'payload-sat', 'right', 2, 0), satParent);
  }
  if (crew) k.below('tank-upper');
  k.below('engine-gale-vac');
  k.below('interstage');
  k.below('guidance-ring');
  const tank = k.below('tank-booster');
  k.below('engine-nonet');
  k.sides(tank, 'gridfin');
  k.pair(tank, 'leg-h', 0, 'right2', 'left2');
  k.pair(tank, 'rcs-h', 0, 'right', 'left');
  const build = finish(k, 'aether', 'meridian');
  build.badge = 'Nine-engine reusable booster';
  return build;
}

export function buildAetherHeavy() {
  const k = stackBuilder('Falcon Heavy');
  k.setRoot('fairing');
  const upper = k.below('tank-upper');
  tuck(k.onto(upper, 'payload-sat', 'right', 3, 0), upper);
  k.below('engine-gale-vac');
  k.below('interstage');
  k.below('guidance-ring');
  const core = k.below('tank-booster');
  k.below('engine-nonet');
  k.sides(core, 'gridfin');
  k.pair(core, 'rcs-h');
  k.pair(core, 'leg-h', 0, 'right2', 'left2');

  for (const side of ['right', 'left']) {
    const rad = k.onto(core, 'radial', side, 1, 0);
    const tank = k.outward(rad, 'tank-booster', 0);
    tank.fuel = 330000;
    k.below('engine-nonet', 0, tank);
    k.onto(tank, 'nose-sharp', 'top');
    // Grid fins and legs on the outboard side only; the inboard side faces the core.
    k.onto(tank, 'gridfin', side);
    k.onto(tank, 'leg-h', side + '2');
  }
  const build = finish(k, 'heavy', 'meridian');
  build.badge = 'Three cores, twenty-seven engines';
  return build;
}

export function buildColossus() {
  const k = stackBuilder('Starship / Super Heavy');
  k.setRoot('nose-ship');
  const hull = k.below('tank-ship');
  k.below('engine-ship');
  k.below('hot-ring');
  const a = k.below('tank-colossus');
  const b = k.below('tank-colossus');
  const c = k.below('tank-colossus');
  const d = k.below('tank-colossus');
  k.below('engine-crown');
  // Three catch fins. The fourth slot stays empty so the silhouette reads as three.
  k.onto(a, 'gridfin-h', 'right');
  k.onto(a, 'gridfin-h', 'left');
  k.onto(a, 'gridfin-h', 'right', 0, 1);
  // Forward flaps sit high on the nose section, aft flaps at the base of the ship.
  const hullDef = getPart(hull.defId);
  for (const f of k.pair(hull, 'flap', 0, 'right', 'left')) { f.ly = hullDef.h / 2 + 3.2; f.small = true; }
  for (const f of k.pair(hull, 'flap', 0, 'right2', 'left2')) f.ly = -hullDef.h / 2 + 3.4;
  k.pair(d, 'rcs-h');
  k.pair(hull, 'rcs-h');
  const build = finish(k, 'colossus', 'spire');
  build.badge = 'Heavy booster and a flap ship';
  // Silence unused.
  void b;
  void c;
  return build;
}

export function buildDepot() {
  const k = stackBuilder('Harbor Depot');
  const hub = k.setRoot('station-hub');
  k.below('station-mod');
  k.below('tank-silver');
  k.below('dock-l');
  k.onto(hub, 'solar-lg', 'right');
  k.onto(hub, 'solar-lg', 'left');
  const build = finish(k, 'depot', 'meridian');
  return build;
}

export function buildNova() {
  const k = stackBuilder('Nova Lance');
  const body = k.setRoot('nova-body');
  k.below('engine-spike');
  k.onto(body, 'engine-nuclear', 'right');
  k.sides(body, 'nova-wing');
  k.onto(body, 'cockpit', 'top');
  k.pair(body, 'rcs');
  const build = finish(k, 'nova', 'meridian');
  build.badge = 'Spaceplane. Spike, then nuclear.';
  return build;
}

export function buildSaturnV() {
  const k = stackBuilder('Saturn V');
  k.setRoot('les');
  const cm = k.below('apollo-cm');
  k.onto(cm, 'apollo-drogues', 'left');
  k.onto(cm, 'apollo-mains', 'right');
  k.below('sep-cmsm');
  const sm = k.below('apollo-sm');
  k.below('engine-sps');
  k.below('sep-csm');
  k.below('sla');
  k.below('iu');
  k.below('tank-sivb');
  const j2 = k.below('engine-j2');
  const s2s = k.below('sep-sii');
  k.below('tank-sii');
  const j25 = k.below('engine-j2-5');
  const ist = k.below('interstage-sii');
  const sep1 = k.below('sep-sic');
  const sic = k.below('tank-sic');
  k.below('engine-f1-5');
  k.pair(sic, 'fin-l', 0, 'right2', 'left2');
  const build = finish(k, 'saturn', 'meridian');
  // Real sequence: S-IC separation and S-II ignition together; the aft interstage and the escape tower
  // go with that stage (each on its own timer); then S-II separation with S-IVB ignition; then the CSM.
  const st = (id) => build.parts.find((p) => p.defId === id);
  const s1 = st('sep-sic').stage;
  st('interstage-sii').stage = s1;
  st('engine-j2-5').stage = s1;
  st('les').stage = s1;
  const s2 = s1 + 1;
  st('sep-sii').stage = s2;
  st('engine-j2').stage = s2;
  st('sep-csm').stage = s2 + 1;
  st('engine-sps').stage = s2 + 1;
  st('sep-cmsm').stage = s2 + 2; // fired by the return autopilot (or the button) just before entry
  build.badge = 'Three stages, eleven engines, 111 m';
  return build;
}

export function buildLeviathan() {
  const k = stackBuilder('Leviathan');
  const spine = k.setRoot('leviathan-core');
  const ring = k.below('leviathan-ring');
  // 42 engines live on the ring as six visible clusters of seven.
  for (let i = 0; i < 6; i++) {
    const node = i % 2 === 0 ? 'right' : 'left';
    const e = k.onto(ring, 'engine-ring', node, 0, i < 2 ? 0 : (i % 2 === 0 ? 1 : -1));
    e.bellsOverride = 7;
  }
  k.below('tank-jumbo', 0, ring);
  k.pair(spine, 'rcs-h');
  k.onto(spine, 'dock-l', 'top');
  const build = finish(k, 'leviathan', 'meridian');
  build.badge = 'Forty-two engines around a hollow core';
  return build;
}

export function buildHelios() {
  const k = stackBuilder('Helios');
  const bus = k.setRoot('helios-bus');
  k.sides(bus, 'helios-sail');
  k.pair(bus, 'rcs');
  k.onto(bus, 'dock-s', 'top');
  const build = finish(k, 'helios', 'meridian');
  build.badge = 'A sail and nothing to burn';
  return build;
}

export function buildPhantom() {
  const k = stackBuilder('Phantom');
  const hull = k.setRoot('phantom-hull');
  k.below('engine-fusion');
  k.pair(hull, 'rcs-h');
  const build = finish(k, 'phantom', 'meridian');
  build.badge = 'Fusion torch';
  return build;
}

export function buildHook() {
  const k = stackBuilder('Gravity Hook');
  const hub = k.setRoot('hook-hub');
  k.below('hook-mass');
  k.onto(hub, 'payload-sat', 'top');
  const build = finish(k, 'hook', 'meridian');
  build.badge = 'Spin the cable. Release.';
  return build;
}

export function buildLander() {
  const k = stackBuilder('Ash Lander');
  const pod = k.setRoot('pod-lander');
  const tank = k.below('tank-pancake');
  k.below('tank-small');
  k.below('engine-needle');
  k.sides(tank, 'leg-tiny');
  k.pair(pod, 'rcs');
  k.onto(pod, 'solar', 'right');
  k.onto(pod, 'dock-s', 'top');
  return finish(k, 'lander', 'meridian');
}

export const BLUEPRINTS = [
  { id: 'hopper', name: 'Hopper', category: 'Starter', build: buildHopper, unlock: 'start' },
  { id: 'aether', name: 'Falcon 9', category: 'Fleet', build: buildAether, unlock: 'm-hop' },
  { id: 'aether-crew', name: 'Falcon 9 Crew', category: 'Fleet', build: () => buildAether(true), unlock: 'm-pad' },
  { id: 'heavy', name: 'Falcon Heavy', category: 'Fleet', build: buildAetherHeavy, unlock: 'm-heavy' },
  { id: 'colossus', name: 'Starship & Super Heavy', category: 'Fleet', build: buildColossus, unlock: 'm-heavy' },
  { id: 'saturn', name: 'Saturn V', category: 'Fleet', build: buildSaturnV, unlock: 'm-heavy' },
  { id: 'depot', name: 'Harbor Depot', category: 'Fleet', build: buildDepot, unlock: 'm-dock' },
  { id: 'lander', name: 'Ash Lander', category: 'Fleet', build: buildLander, unlock: 'm-moon' },
  { id: 'nova', name: 'Nova Lance', category: 'Secret', build: buildNova, secret: 'nova' },
  { id: 'leviathan', name: 'Leviathan', category: 'Secret', build: buildLeviathan, secret: 'leviathan' },
  { id: 'helios', name: 'Helios', category: 'Secret', build: buildHelios, secret: 'helios' },
  { id: 'phantom', name: 'Phantom', category: 'Secret', build: buildPhantom, secret: 'phantom' },
  { id: 'hook', name: 'Gravity Hook', category: 'Secret', build: buildHook, secret: 'hook' },
];

export function makeBlueprint(id) {
  const b = BLUEPRINTS.find((x) => x.id === id);
  if (!b) throw new Error(`No blueprint ${id}`);
  const build = b.build();
  build.blueprintId = id;
  return build;
}

export function blueprintStats(id) {
  return analyze(makeBlueprint(id));
}

export function blueprintUnlocked(bp, save) {
  if (bp.secret) {
    const st = save?.secrets?.[bp.secret];
    return st === 'unlocked' || st === 'seen';
  }
  if (save?.sandbox) return true;
  if (!bp.unlock || bp.unlock === 'start') return true;
  return !!save?.completed?.[bp.unlock];
}

export function defOf(part) {
  return getPart(part.defId);
}
