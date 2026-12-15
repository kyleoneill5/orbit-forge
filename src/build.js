import { getPart } from './parts.js';
import { rocketDv } from './physics.js';
import { wrapPi } from './format.js';

let seq = 1;

function rotate(x, y, rot) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return { x: x * c - y * s, y: x * s + y * c };
}

export function emptyBuild(name = 'Untitled') {
  return { parts: [], root: null, symmetry: 2, name };
}

export function cloneBuild(build) {
  return JSON.parse(JSON.stringify(build));
}

export function layout(build) {
  const by = Object.fromEntries(build.parts.map((p) => [p.uid, p]));
  const kids = {};
  for (const p of build.parts) {
    if (p.parent) (kids[p.parent] ||= []).push(p);
  }
  const walk = (p, px, py, prot) => {
    const rot = prot + (p.lrot || 0);
    const c = Math.cos(prot);
    const s = Math.sin(prot);
    const x = px + c * (p.lx || 0) - s * (p.ly || 0);
    const y = py + s * (p.lx || 0) + c * (p.ly || 0);
    p.wx = x;
    p.wy = y;
    p.wrot = rot;
    for (const ch of kids[p.uid] || []) walk(ch, x, y, rot);
  };
  const root = by[build.root];
  if (root) walk(root, root.ax || 0, root.ay || 0, root.arot || 0);
  return build;
}

function worldNode(part, n) {
  const p = rotate(n.x, n.y, part.wrot || 0);
  const d = rotate(n.nx, n.ny, part.wrot || 0);
  return { x: part.wx + p.x, y: part.wy + p.y, nx: d.x, ny: d.y };
}

export function attach(build, defId, parentUid, parentNodeId, childNodeId, extras = {}) {
  const def = getPart(defId);
  const childNode = def.nodes.find((n) => n.id === childNodeId) || def.nodes[0];
  const part = {
    uid: seq++,
    defId,
    parent: parentUid || null,
    parentNode: parentNodeId || null,
    childNode: childNode.id,
    lx: 0,
    ly: 0,
    lrot: 0,
    stage: extras.stage ?? 0,
    fuel: def.fuel || 0,
    group: extras.group ?? null,
    depth: extras.depth || 0,
    flip: extras.flip || 1,
    ax: 0,
    ay: 0,
    arot: 0,
  };
  build.parts.push(part);
  if (!parentUid) {
    build.root = part.uid;
    part.ax = extras.x || 0;
    part.ay = extras.y || 0;
    part.arot = extras.rot || 0;
    layout(build);
    return part;
  }
  layout(build);
  const parent = build.parts.find((p) => p.uid === parentUid);
  const pn = getPart(parent.defId).nodes.find((n) => n.id === parentNodeId);
  if (!pn) throw new Error(`Missing node ${parentNodeId} on ${parent.defId}`);
  const pw = worldNode(parent, pn);
  const want = Math.atan2(-pw.ny, -pw.nx);
  const localDir = Math.atan2(childNode.ny, childNode.nx);
  const crot = want - localDir;
  const cl = rotate(childNode.x, childNode.y, crot);
  const cx = pw.x - cl.x;
  const cy = pw.y - cl.y;
  const dx = cx - parent.wx;
  const dy = cy - parent.wy;
  const c = Math.cos(parent.wrot);
  const s = Math.sin(parent.wrot);
  part.lx = c * dx + s * dy;
  part.ly = -s * dx + c * dy;
  part.lrot = wrapPi(crot - parent.wrot);
  if (extras.depth) part.depth = extras.depth;
  layout(build);
  return part;
}

function radialRow(def, node, symmetry) {
  const radials = def.nodes.filter((n) => n.kind === 'radial');
  const row = radials.filter((n) => Math.abs(n.y - node.y) < Math.max(0.25, def.h * 0.05));
  const bases = row.length ? row : [node];
  if (symmetry <= 1) return [{ node, depth: 0 }];
  const picked = [];
  const want = Math.min(symmetry, Math.max(bases.length, symmetry));
  for (let i = 0; i < want; i++) {
    const n = bases[i % bases.length];
    const cycle = Math.floor(i / bases.length);
    picked.push({ node: n, depth: cycle === 0 ? 0 : (i % 2 === 0 ? 1 : -1) });
  }
  // De-dupe exact same node+depth
  const seen = new Set();
  return picked.filter((p) => {
    const k = `${p.node.id}:${p.depth}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function attachWithSymmetry(build, defId, parentUid, parentNodeId, childNodeId, stage) {
  if (!parentUid) return [attach(build, defId, null, null, childNodeId, { stage })];
  const parent = build.parts.find((p) => p.uid === parentUid);
  const pdef = getPart(parent.defId);
  const pn = pdef.nodes.find((n) => n.id === parentNodeId);
  const group = seq + 100000;
  if (!pn || pn.kind !== 'radial' || build.symmetry <= 1) {
    return [attach(build, defId, parentUid, parentNodeId, childNodeId, { stage, group })];
  }
  const slots = radialRow(pdef, pn, build.symmetry);
  return slots.map((s) =>
    attach(build, defId, parentUid, s.node.id, childNodeId, { stage, group, depth: s.depth }),
  );
}

export function removePart(build, uid) {
  const drop = new Set();
  const pile = [uid];
  while (pile.length) {
    const id = pile.pop();
    drop.add(id);
    for (const p of build.parts) if (p.parent === id) pile.push(p.uid);
  }
  const group = build.parts.find((p) => p.uid === uid)?.group;
  if (group) {
    for (const p of build.parts) if (p.group === group) {
      const pile2 = [p.uid];
      while (pile2.length) {
        const id = pile2.pop();
        drop.add(id);
        for (const q of build.parts) if (q.parent === id) pile2.push(q.uid);
      }
    }
  }
  build.parts = build.parts.filter((p) => !drop.has(p.uid));
  if (drop.has(build.root)) build.root = build.parts[0]?.uid || null;
  layout(build);
}

export function rotatePart(build, uid, delta = Math.PI / 2) {
  const p = build.parts.find((x) => x.uid === uid);
  if (!p) return;
  if (!p.parent) p.arot = wrapPi((p.arot || 0) + delta);
  else p.lrot = wrapPi((p.lrot || 0) + delta);
  layout(build);
}

export function flipPart(build, uid) {
  const p = build.parts.find((x) => x.uid === uid);
  if (!p) return;
  const targets = p.group ? build.parts.filter((q) => q.group === p.group) : [p];
  for (const t of targets) t.flip = -(t.flip || 1);
  layout(build);
}

export function autoStage(build) {
  layout(build);
  const items = build.parts
    .filter((p) => {
      const d = getPart(p.defId);
      return d.engine || d.decoupler || d.fairing;
    })
    .sort((a, b) => a.wy - b.wy || a.wx - b.wx);
  let stage = 0;
  let lastDecY = null;
  for (const p of items) {
    const d = getPart(p.defId);
    if ((d.decoupler || d.fairing) && items.some((q) => q !== p && getPart(q.defId).engine && q.wy <= p.wy + 0.01)) {
      // Mirrored decouplers at the same height fire together (side boosters drop as a pair).
      if (lastDecY == null || Math.abs(p.wy - lastDecY) > 0.05) stage += 1;
      lastDecY = p.wy;
      p.stage = stage;
    } else {
      p.stage = stage;
    }
  }
  return build;
}

export function pathCrossesDecoupler(parts, fromUid, toUid) {
  const by = Object.fromEntries(parts.map((p) => [p.uid, p]));
  const chain = (uid) => {
    const c = [];
    let p = by[uid];
    let guard = 0;
    while (p && guard++ < 64) {
      c.push(p.uid);
      p = by[p.parent];
    }
    return c;
  };
  const A = chain(fromUid);
  const B = chain(toUid);
  const setB = new Set(B);
  let lca = null;
  for (const id of A) if (setB.has(id)) { lca = id; break; }
  const path = [];
  for (const id of A) {
    path.push(id);
    if (id === lca) break;
  }
  if (lca) {
    for (const id of B) {
      if (id === lca) break;
      path.push(id);
    }
  }
  for (const id of path) {
    if (id === fromUid || id === toUid) continue;
    const part = by[id];
    if (part && getPart(part.defId).decoupler) return true;
  }
  return false;
}

export function analyze(build) {
  layout(build);
  const parts = build.parts.map((p) => ({
    uid: p.uid,
    parent: p.parent,
    defId: p.defId,
    stage: p.stage,
    fuel: p.fuel || 0,
    def: getPart(p.defId),
    wy: p.wy,
    wx: p.wx,
    h: getPart(p.defId).h,
  }));
  const by = Object.fromEntries(parts.map((p) => [p.uid, p]));
  const stageNums = [...new Set(parts.flatMap((p) => (p.def.engine || p.def.decoupler || p.def.fairing ? [p.stage] : [])))].sort((a, b) => a - b);
  const fired = new Set();
  const gone = (p) => {
    let cur = by[p.parent];
    let guard = 0;
    while (cur && guard++ < 64) {
      if (cur.def.decoupler && fired.has(cur.stage)) return true;
      cur = by[cur.parent];
    }
    return false;
  };
  const rows = [];
  let totalVac = 0;
  let totalSl = 0;
  for (const s of stageNums) {
    const live = parts.filter((p) => !gone(p));
    const engines = live.filter((p) => p.def.engine && p.stage === s);
    for (const p of parts) if (p.def.decoupler && p.stage === s) fired.add(s);
    if (!engines.length) continue;
    const liveNow = parts.filter((p) => !gone(p));
    const m0 = liveNow.reduce((a, p) => a + p.def.dry + p.fuel, 0);
    let burned = 0;
    const types = [...new Set(engines.map((e) => e.def.fuelType))];
    for (const t of types) {
      const ens = engines.filter((e) => e.def.fuelType === t);
      for (const tank of liveNow) {
        if (tank.def.fuelType !== t || tank.fuel <= 0) continue;
        const feeds = ens.some((e) => e.uid === tank.uid || !pathCrossesDecoupler(parts, e.uid, tank.uid));
        if (!feeds) continue;
        burned += tank.fuel;
        tank.fuel = 0;
      }
    }
    const m1 = Math.max(1, m0 - burned);
    const tVac = engines.reduce((a, e) => a + e.def.thrustVac * (e.def.bells || 1) / (e.def.bells || 1), 0);
    const tSl = engines.reduce((a, e) => a + e.def.thrustSL, 0);
    const ispVac = tVac > 0 ? engines.reduce((a, e) => a + e.def.ispVac * e.def.thrustVac, 0) / tVac : 0;
    const ispSL = tSl > 0 ? engines.reduce((a, e) => a + e.def.ispSL * e.def.thrustSL, 0) / tSl : ispVac;
    const dvV = rocketDv(ispVac, m0, m1);
    const dvS = rocketDv(ispSL, m0, m1);
    totalVac += dvV;
    totalSl += dvS;
    rows.push({
      stage: s,
      dvVac: dvV,
      dvSl: dvS,
      mass: m0,
      twr: tSl / (m0 * 9.80665),
      thrust: tSl,
      burned,
      ispVac,
    });
  }
  let minY = Infinity;
  let maxY = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  for (const p of build.parts) {
    const d = getPart(p.defId);
    minY = Math.min(minY, p.wy - d.h / 2);
    maxY = Math.max(maxY, p.wy + d.h / 2);
    minX = Math.min(minX, p.wx - d.w / 2);
    maxX = Math.max(maxX, p.wx + d.w / 2);
  }
  const wet = build.parts.reduce((a, p) => a + getPart(p.defId).dry + (p.fuel || 0), 0);
  const dry = build.parts.reduce((a, p) => a + getPart(p.defId).dry, 0);
  return {
    rows,
    totalVac,
    totalSl,
    wet,
    dry,
    height: build.parts.length ? maxY - minY : 0,
    width: build.parts.length ? maxX - minX : 0,
    parts: build.parts.length,
  };
}

export function openStackNodes(build) {
  layout(build);
  const used = new Set();
  for (const p of build.parts) {
    if (!p.parent) continue;
    used.add(`${p.parent}:${p.parentNode}`);
  }
  const out = [];
  for (const p of build.parts) {
    const def = getPart(p.defId);
    for (const n of def.nodes) {
      const key = `${p.uid}:${n.id}`;
      const occupancy = build.parts.filter((q) => q.parent === p.uid && q.parentNode === n.id).length;
      const cap = n.kind === 'radial' ? 3 : 1;
      if (occupancy >= cap) continue;
      const w = worldNode(p, n);
      out.push({ partUid: p.uid, nodeId: n.id, kind: n.kind, x: w.x, y: w.y, nx: w.nx, ny: w.ny });
    }
  }
  return out;
}

function childNodeFor(def) {
  return def.nodes.find((n) => n.id === 'top') || def.nodes.find((n) => n.dir === 'up') || def.nodes[0];
}

function bottomNode(def) {
  return def.nodes.find((n) => n.id === 'bottom') || def.nodes.find((n) => n.dir === 'down') || null;
}

/** Blueprint helper. Root is the top of the vehicle so the crew stays with the active half. */
export function stackBuilder(name) {
  const build = emptyBuild(name);
  let top = null;
  function setRoot(defId, stage = 0) {
    top = attach(build, defId, null, null, null, { stage });
    return top;
  }
  function below(defId, stage = 0, parent = top) {
    const def = getPart(defId);
    const cn = childNodeFor(def);
    const pn = bottomNode(getPart(parent.defId));
    if (!pn) throw new Error(`No bottom node on ${parent.defId}`);
    const part = attach(build, defId, parent.uid, pn.id, cn.id, { stage });
    top = part;
    return part;
  }
  function onto(parent, defId, nodeId, stage = 0, depth = 0) {
    const def = getPart(defId);
    const cn = def.nodes.find((n) => n.kind === 'radial') || def.nodes[0];
    return attach(build, defId, parent.uid, nodeId, cn.id, { stage, depth });
  }
  function sides(parent, defId, stage = 0) {
    return [onto(parent, defId, 'right', stage, 0), onto(parent, defId, 'left', stage, 0)];
  }
  function pair(parent, defId, stage = 0, nodeA = 'right', nodeB = 'left') {
    return [onto(parent, defId, nodeA, stage, 0), onto(parent, defId, nodeB, stage, 0)];
  }
  function outward(parent, defId, stage = 0) {
    const def = getPart(defId);
    const pn = getPart(parent.defId).nodes.find((n) => n.id === 'outer')
      || getPart(parent.defId).nodes.find((n) => n.dir === 'right');
    layout(build);
    // Keep the outboard part upright: meet a left-facing node with the part's right side.
    const facesLeft = worldNode(parent, pn).nx < 0;
    const cn = def.nodes.find((n) => n.id === (facesLeft ? 'right' : 'left'))
      || def.nodes.find((n) => n.kind === 'radial')
      || def.nodes.find((n) => n.id === 'top')
      || def.nodes[0];
    const part = attach(build, defId, parent.uid, pn.id, cn.id, { stage });
    top = part;
    return part;
  }
  return { build, setRoot, below, onto, sides, pair, outward, get top() { return top; } };
}

export function summarize(build) {
  const a = analyze(build);
  return a;
}
