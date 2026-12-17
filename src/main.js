import { makeBlueprint, BLUEPRINTS, blueprintUnlocked } from './rockets.js';
import { analyze, openStackNodes, attachWithSymmetry, cloneBuild, removePart, rotatePart, flipPart, autoStage, layout } from './build.js';
import { PARTS, partUnlocked, CATEGORIES, getPart } from './parts.js';
import { createSim, launch, step, vehicleReadout, predictPath, orbitInfo, switchVessel, clearance } from './sim.js';
import { sampleHeight } from './terrain.js';
import { guideRecovery, recoveryTarget, guideAuto, armRecovery, updateRecoveries, guideAbort, guideReturn } from './recovery.js';
import { fmtMass, fmtDv, fmtDist, fmtSpeed } from './format.js';
import { loadSave, writeSave, applyOwner, SECRET_IDS, secretOpen } from './save.js';
import { MISSIONS, missionAvailable, evaluateFlight } from './missions.js';
import { PLANETS } from './solar.js';
import { createRenderer } from './render2d.js';
import { AudioBus } from './audio.js';

const canvas = document.getElementById('view');
const ui = document.getElementById('ui');
const renderer = createRenderer(canvas);

const state = {
  screen: 'title',
  build: null,
  buildSource: 'aether',
  sim: null,
  t: 0,
  auto: false,
  recover: false,
  paused: false,
  zoom: 1,
  pan: { x: 0, y: 0 },
  mapZoom: 1,
  save: loadSave(),
  category: 'Command',
  selected: null,
  drag: null,
  undo: [],
  keys: new Set(),
  steerTouch: 0,
  sandbox: true,
  lastNote: 0,
};

const paramsBoot = new URLSearchParams(location.search);
if ((paramsBoot.get('owner') || '').toUpperCase() === 'NEILL5') {
  applyOwner(state.save);
  writeSave(state.save);
  const keep = new URLSearchParams(location.search);
  keep.delete('owner');
  history.replaceState({}, '', location.pathname + (keep.toString() ? '?' + keep : ''));
}

function el(tag, attrs = {}, kids = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v != null && v !== false) n.setAttribute(k, v);
  }
  for (const c of kids) if (c) n.append(c);
  return n;
}
function btn(label, action, fn, cls = '') {
  const b = el('button', { class: 'btn ' + cls, 'data-action': action, type: 'button', html: label });
  b.addEventListener('click', (e) => { e.stopPropagation(); fn(e); });
  return b;
}
// Icon set for the flight HUD (24x24 stroke glyphs). Buttons carry aria-label + title, never visible words.
const IC = {
  sas: 'M12 4v3M12 17v3M4 12h3M17 12h3M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z',
  auto: 'M4 20C7 12 12 7 20 4M14 4h6v6',
  gear: 'M12 3v8M12 11l-6 8M12 11l6 8M3 19h5M16 19h5',
  engines: 'M5 4h5l1 7H4zM14 4h5l1 7h-7zM7.5 14v3M16.5 14v3',
  switch: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  land: 'M12 3v11M7 9.5l5 5 5-5M4 20h16',
  sail: 'M6 19L12 4l6 15zM12 4v15',
  release: 'M12 3v7a4 4 0 1 0 4 4',
  chute: 'M3 11a9 7 0 0 1 18 0zM3 11l9 9 9-9M12 11v9',
  abort: 'M12 3l10 17H2zM12 9v5M12 17h.01',
  nose: 'M12 3l6 8H6zM6 11v9M18 11v9',
  trunk: 'M6 3h12v8H6zM12 13v7M8.5 16.5L12 20l3.5-3.5',
  return: 'M3 11l9-8 9 8M5.5 9v11h13V9M10 20v-5h4v5',
  rcs: 'M12 8v8M8 12h8M3 12h2M19 12h2M12 3v2M12 19v2',
  map: 'M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10zM2 12c0-2.5 4.5-4 10-4s10 1.5 10 4-4.5 4-10 4-10-1.5-10-4z',
  'warp-down': 'M18 6l-6 6 6 6M11 6l-6 6 6 6',
  'warp-up': 'M6 6l6 6-6 6M13 6l6 6-6 6',
  'zoom-out': 'M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM15 15l5 5M7 10h6',
  'zoom-in': 'M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM15 15l5 5M7 10h6M10 7v6',
  pause: 'M8 5v14M16 5v14',
  dock: 'M4 7h16M4 12h16M4 17h16',
  max: 'M6 13l6-6 6 6M6 19l6-6 6 6',
  cut: 'M6 6l12 12M18 6L6 18',
  stage: 'M8 3h8v6H8zM8 15h8v6H8zM3 12h4M17 12h4M10 12h4',
  alt: 'M12 20V5M7 10l5-5 5 5M5 20h14',
  spd: 'M4 17a8 8 0 1 1 16 0M12 17l4-5',
  vert: 'M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4',
  ap: 'M3 13c0-3 4-6 9-6s9 3 9 6-4 6-9 6-9-3-9-6zM12 4.5h.01',
  pe: 'M3 11c0-3 4-6 9-6s9 3 9 6-4 6-9 6-9-3-9-6zM12 20.5h.01',
  thr: 'M12 3c3 4 5 6 5 10a5 5 0 0 1-10 0c0-3 2-4 2-7 2 2 3 3 3 5',
  fuel: 'M12 3l5 8a5 5 0 1 1-10 0z',
  g: 'M7 9h10l2 11H5zM9.5 9a2.5 2.5 0 1 1 5 0',
  shield: 'M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z',
  heat: 'M10 4a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0zM12 9v6',
};
function ico(k) { return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="' + (IC[k] || IC.dock) + '"/></svg>'; }
function ibtn(icon, action, title, fn, cls = '') {
  const b = el('button', { class: 'btn ic ' + cls, 'data-action': action, type: 'button', 'aria-label': title, title, html: ico(icon) });
  b.addEventListener('click', (e) => { e.stopPropagation(); fn(e); });
  return b;
}
function haptic() { try { navigator.vibrate?.(8); } catch { /* none */ } }

// ——————————————————— Title ———————————————————
function showTitle() {
  state.screen = 'title';
  state.sim = null;
  ui.innerHTML = '';
  const wrap = el('div', { class: 'title-wrap' }, [
    el('p', { class: 'eyebrow', text: 'Build · Launch · Return' }),
    el('h1', { class: 'logo', text: 'ORBIT FORGE' }),
  ]);
  const menu = el('div', { class: 'title-menu' }, [
    btn('Launch', 'sandbox', () => openBuilder(true), 'primary big'),
    btn('Career', 'career', showCareer, 'big'),
    btn('Secret Hangar', 'hangar', showHangar, 'big'),
    btn('Settings', 'settings', () => showSettings(showTitle), 'big'),
  ]);
  ui.append(wrap, menu);
}
canvas.addEventListener('click', (ev) => {
  if (state.screen !== 'title' || !renderer.hits.moon) return;
  const m = renderer.hits.moon;
  if (Math.hypot(ev.clientX - m.sx, ev.clientY - m.sy) < m.r + 16) {
    state.save.moonTaps = (state.save.moonTaps || 0) + 1;
    if (state.save.moonTaps >= 7 && !secretOpen(state.save, 'hook')) {
      state.save.secrets.hook = 'unlocked';
      toast('Something answered from the Moon. Check the Secret Hangar.');
    }
    writeSave(state.save);
  }
});

function sheet(title, onBack) {
  ui.innerHTML = '';
  const s = el('div', { class: 'sheet' });
  const head = el('div', { class: 'sheet-head' }, [btn('‹ Back', 'back', onBack, 'ghost'), el('h2', { text: title })]);
  const body = el('div', { class: 'sheet-body' });
  s.append(head, body);
  ui.append(s);
  return body;
}

function showCareer() {
  state.screen = 'title';
  const body = sheet('Career', showTitle);
  for (const m of MISSIONS) {
    const open = missionAvailable(m, state.save);
    const done = !!state.save.completed[m.id];
    const row = el('button', { class: 'card' + (open ? '' : ' locked'), type: 'button', 'data-mission': m.id }, [
      el('b', { text: m.name }),
      el('span', { text: done ? 'Complete' : open ? m.detail : 'Locked' }),
    ]);
    if (open) row.addEventListener('click', () => openBuilder(false));
    body.append(row);
  }
}

const SECRET_COPY = {
  nova: ['Nova Lance', 'Land on the barge running on fumes.', 'A spaceplane: linear aerospike off the pad, nuclear torch above the air.'],
  leviathan: ['Leviathan', 'Catch the heavy booster three times in a row.', 'Forty-two engines around a hollow ring.'],
  helios: ['Helios', 'Visit every planet.', 'A light sail. Open it in orbit and ride sunlight outward.'],
  phantom: ['Phantom', 'Finish the campaign.', 'A fusion torch. The exhaust is a wall of light.'],
  hook: ['Gravity Hook', 'A quiet secret on the title screen.', 'Spin the cable, then let go at the right moment.'],
};

function showHangar() {
  state.screen = 'title';
  const body = sheet('Secret Hangar', showTitle);
  for (const id of SECRET_IDS) {
    const open = secretOpen(state.save, id);
    const [name, hint, blurb] = SECRET_COPY[id];
    const card = el('div', { class: 'card' + (open ? '' : ' locked'), 'data-secret': id }, [
      el('b', { text: open ? name : 'Unknown hull' }),
      el('span', { text: open ? blurb : hint }),
    ]);
    if (open) {
      card.append(el('div', { class: 'row' }, [
        btn('Fly', 'fly-' + id, () => { state.build = makeBlueprint(id); state.buildSource = id; startFlight(); }, 'primary'),
        btn('Open in builder', 'build-' + id, () => { openBuilder(true, id); }),
      ]));
    }
    body.append(card);
  }
}

function showSettings(back) {
  const prev = state.screen;
  const body = sheet('Settings', () => { if (back) back(); });
  const s = state.save.settings;
  const toggle = (label, key, action) => {
    const b = btn(label + ': ' + (s[key] ? 'On' : 'Off'), action, () => {
      s[key] = !s[key];
      writeSave(state.save);
      b.innerHTML = label + ': ' + (s[key] ? 'On' : 'Off');
      if (key === 'realistic' && state.sim) state.sim.realistic = s.realistic;
      if (key === 'sound') { audio.unlock(); audio.applySettings(); }
    }, 'wide');
    return b;
  };
  body.append(el('p', { class: 'note', text: 'Hover is on by default. Realistic landings use the real minimum throttle, so the booster cannot hover and you must time a hoverslam.' }));
  body.append(toggle('Realistic landings', 'realistic', 'toggle-realistic'));
  body.append(toggle('Sound', 'sound', 'toggle-sound'));
  body.append(toggle('Camera shake', 'shake', 'toggle-shake'));
  const qual = btn('Graphics: ' + s.quality, 'quality', () => {
    const order = ['high', 'medium', 'low'];
    s.quality = order[(order.indexOf(s.quality) + 1) % order.length];
    writeSave(state.save);
    qual.innerHTML = 'Graphics: ' + s.quality;
  }, 'wide');
  body.append(qual);
  const code = el('input', { placeholder: 'Program code', 'aria-label': 'Program code', 'data-field': 'code', autocapitalize: 'characters', autocomplete: 'off' });
  const unlock = btn('Enter code', 'enter-code', () => {
    if (code.value.trim().toUpperCase() === 'NEILL5') {
      applyOwner(state.save);
      writeSave(state.save);
      unlock.innerHTML = 'Secret Hangar unlocked';
    } else unlock.innerHTML = 'No match';
  }, 'wide');
  body.append(el('div', { class: 'code-row' }, [code, unlock]));
  void prev;
}

// ——————————————————— Builder ———————————————————
function stagesOf(build) {
  try { return analyze(build); } catch { return null; }
}

function openBuilder(sandbox, blueprintId) {
  state.screen = 'builder';
  state.sim = null;
  state.sandbox = sandbox !== false;
  if (blueprintId) { state.build = makeBlueprint(blueprintId); state.buildSource = blueprintId; state.undo = []; }
  if (!state.build || !state.build.parts?.length) { state.build = makeBlueprint(state.buildSource || 'aether'); }
  state.selected = null;
  renderBuilderUI();
}

function renderBuilderUI() {
  ui.innerHTML = '';
  const stats = stagesOf(state.build);
  const top = el('div', { class: 'b-top' });
  top.append(
    el('div', { class: 'row' }, [
      btn('‹', 'back', showTitle, 'ghost icon'),
      el('div', { class: 'b-name' }, [el('b', { text: state.build.name || 'Untitled' }), el('span', { text: state.sandbox ? 'Sandbox' : 'Career' })]),
      el('div', { class: 'grow' }),
      btn('Rockets', 'rockets', showPicker, ''),
      btn('Save', 'save-design', saveDesign, ''),
      btn('Launch', 'launch', () => startFlight(), 'primary'),
    ]),
    el('div', { class: 'stats' }, stats ? [
      stat(fmtMass(stats.wet), 'Mass'),
      stat(stats.rows[0] ? stats.rows[0].twr.toFixed(2) : '—', 'Liftoff TWR'),
      stat(fmtDv(stats.totalVac), 'Δv vac'),
      stat(Math.round(stats.height) + ' m', 'Height'),
      stat(String(stats.rows.length), 'Stages'),
    ] : []),
  );
  const tools = el('div', { class: 'b-tools' });
  if (state.selected) {
    tools.append(
      btn('Rotate', 'rotate', () => { pushUndo(); rotatePart(state.build, state.selected, Math.PI / 2); renderBuilderUI(); }),
      btn('Flip', 'flip', () => { pushUndo(); flipPart(state.build, state.selected); renderBuilderUI(); }),
      btn('Delete', 'delete', () => { pushUndo(); removePart(state.build, state.selected); state.selected = null; autoStage(state.build); renderBuilderUI(); }, 'danger'),
      btn('Done', 'deselect', () => { state.selected = null; renderBuilderUI(); }),
    );
  }
  tools.append(btn('Undo', 'undo', () => { const b = state.undo.pop(); if (b) { state.build = b; state.selected = null; renderBuilderUI(); } }));
  const bottom = el('div', { class: 'b-bottom' });
  const cats = el('div', { class: 'cats' });
  for (const cat of CATEGORIES) {
    cats.append(btn(cat, 'cat-' + cat.toLowerCase(), () => { state.category = cat; renderBuilderUI(); }, state.category === cat ? 'tab on' : 'tab'));
  }
  const tray = el('div', { class: 'tray' });
  const gate = { ...state.save, sandbox: state.sandbox };
  for (const part of PARTS.filter((p) => partUnlocked(p, gate) && p.category === state.category)) {
    const chip = el('div', { class: 'chip', 'data-part': part.id, role: 'button', tabindex: '0' });
    const img = el('img', { src: renderer.icons.get(part.id) || '', alt: '', draggable: 'false' });
    chip.append(img, el('span', { text: part.name }));
    chip.addEventListener('pointerdown', (ev) => startPartDrag(ev, part.id));
    tray.append(chip);
  }
  bottom.append(cats, tray);
  ui.append(top, tools, bottom);
  requestAnimationFrame(() => {
    const tb = top.getBoundingClientRect();
    const bb = bottom.getBoundingClientRect();
    state.builderInsets = { top: tb.bottom + 50, bottom: window.innerHeight - bb.top + 16 };
  });
}
function stat(v, k) { return el('div', {}, [el('b', { text: v }), el('span', { text: k })]); }
function pushUndo() { state.undo.push(cloneBuild(state.build)); if (state.undo.length > 40) state.undo.shift(); }

function saveDesign() {
  const name = (state.build.name || 'Design').replace(/ \(saved.*\)$/, '');
  const copy = cloneBuild(state.build);
  copy.name = name;
  const designs = state.save.designs.filter((d) => d.name !== name);
  designs.unshift(copy);
  state.save.designs = designs.slice(0, 20);
  writeSave(state.save);
  toast('Saved "' + name + '"');
}

function showPicker() {
  const body = sheet('Choose a rocket', renderBuilderUI);
  const gate = { ...state.save, sandbox: state.sandbox };
  const groups = {};
  for (const bp of BLUEPRINTS) {
    if (bp.secret && !secretOpen(state.save, bp.secret)) continue;
    (groups[bp.category] ||= []).push(bp);
  }
  for (const [cat, list] of Object.entries(groups)) {
    body.append(el('p', { class: 'eyebrow', text: cat }));
    for (const bp of list) {
      const open = blueprintUnlocked(bp, gate);
      let info = '';
      try { const st = analyze(makeBlueprint(bp.id)); info = Math.round(st.height) + ' m · ' + fmtMass(st.wet) + ' · Δv ' + fmtDv(st.totalVac); } catch { info = ''; }
      const card = el('button', { class: 'card' + (open ? '' : ' locked'), type: 'button', 'data-blueprint': bp.id }, [
        el('b', { text: bp.name }), el('span', { text: open ? info : 'Locked in career' }),
      ]);
      if (open) card.addEventListener('click', () => { state.build = makeBlueprint(bp.id); state.buildSource = bp.id; state.undo = []; renderBuilderUI(); });
      body.append(card);
    }
  }
  if (state.save.designs.length) {
    body.append(el('p', { class: 'eyebrow', text: 'Saved designs' }));
    state.save.designs.forEach((d, i) => {
      const card = el('button', { class: 'card', type: 'button', 'data-design': String(i) }, [el('b', { text: d.name }), el('span', { text: d.parts.length + ' parts' })]);
      card.addEventListener('click', () => { state.build = cloneBuild(d); state.undo = []; renderBuilderUI(); });
      body.append(card);
    });
  }
  body.append(el('p', { class: 'eyebrow', text: 'Blank' }));
  const blank = el('button', { class: 'card', type: 'button', 'data-blueprint': 'blank' }, [el('b', { text: 'Start from a capsule' }), el('span', { text: 'One pod. Drag parts onto it.' })]);
  blank.addEventListener('click', () => {
    const b = { parts: [], root: null, symmetry: 2, name: 'New rocket' };
    attachWithSymmetry(b, 'pod-pioneer', null, null, null, 0);
    state.build = b; state.undo = []; renderBuilderUI();
  });
  body.append(blank);
}

function nodeDir(n) {
  if (Math.abs(n.ny) >= Math.abs(n.nx)) return n.ny >= 0 ? 'up' : 'down';
  return n.nx >= 0 ? 'right' : 'left';
}
const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
function childNodeFor(def, n) {
  const want = OPP[nodeDir(n)];
  return def.nodes.find((nd) => nd.dir === want) || (n.kind === 'radial' ? def.nodes.find((nd) => nd.kind === 'radial') : null) || def.nodes[0];
}
function legalNodes(defId) {
  const def = getPart(defId);
  const radialOnly = ['fin', 'grid', 'grid-h', 'leg', 'rcs', 'solar', 'flap', 'wing', 'radial'].includes(def.shape);
  return openStackNodes(state.build).filter((n) => (radialOnly ? n.kind === 'radial' : true));
}
function tryAttach(build, defId, n) {
  const def = getPart(defId);
  const child = childNodeFor(def, n);
  return attachWithSymmetry(build, defId, n.partUid, n.nodeId, child.id, 0);
}

function startPartDrag(ev, defId) {
  ev.preventDefault();
  const startX = ev.clientX; const startY = ev.clientY;
  let moved = false;
  const nodes = legalNodes(defId);
  state.drag = { defId, sx: startX, sy: startY, nodes, snap: null, ghost: null };
  const move = (e) => {
    if (Math.hypot(e.clientX - startX, e.clientY - startY) > 8) moved = true;
    state.drag.sx = e.clientX; state.drag.sy = e.clientY;
    const w = renderer.unproject(e.clientX, e.clientY);
    let best = null; let bestD = 70 / renderer.view.s;
    for (const n of nodes) {
      const d = Math.hypot(n.x - w.x, n.y - w.y);
      if (d < bestD) { best = n; bestD = d; }
    }
    if (best !== state.drag.snap) {
      state.drag.snap = best;
      state.drag.ghost = null;
      if (best) {
        try {
          const clone = cloneBuild(state.build);
          const added = tryAttach(clone, defId, best);
          layout(clone);
          const np = clone.parts.find((p) => p.uid === added[0].uid) || clone.parts[clone.parts.length - 1];
          state.drag.ghost = { x: np.wx, y: np.wy };
          state.drag.ghostRot = np.wrot || 0;
          if (Math.abs(Math.abs(state.drag.ghostRot) - Math.PI) < 0.02) state.drag.ghostRot = 0;
        } catch { state.drag.snap = null; }
      }
    }
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    const drag = state.drag;
    state.drag = null;
    let target = drag?.snap;
    if (!moved) {
      // Tap: attach to the most sensible open node (bottom of the stack, or the sides for radial parts).
      const sorted = [...nodes].sort((a, b) => a.y - b.y);
      target = getPart(defId).engine ? sorted.find((n) => nodeDir(n) === 'down') : sorted.find((n) => nodeDir(n) === 'down') || sorted.find((n) => n.kind === 'radial');
      if (getPart(defId).category === 'Aero' || getPart(defId).category === 'Ground') target = sorted.find((n) => n.kind === 'radial') || target;
    }
    if (!target) { if (moved) toast('Drop it on a glowing node'); renderBuilderUI(); return; }
    pushUndo();
    try {
      tryAttach(state.build, defId, target);
      autoStage(state.build);
      haptic();
    } catch { state.undo.pop(); toast('That part does not fit there'); }
    renderBuilderUI();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

// Tap a placed part to select it.
canvas.addEventListener('pointerup', (ev) => {
  if (state.screen !== 'builder' || state.drag || canvasGesture.moved) return;
  const w = renderer.unproject(ev.clientX, ev.clientY);
  layout(state.build);
  let best = null; let bestA = Infinity;
  for (const p of state.build.parts) {
    const d = getPart(p.defId);
    if (Math.abs(w.x - p.wx) < d.w / 2 + 0.3 && Math.abs(w.y - p.wy) < d.h / 2 + 0.3) {
      const area = d.w * d.h;
      if (area < bestA) { best = p; bestA = area; }
    }
  }
  state.selected = best ? best.uid : null;
  renderBuilderUI();
});

// ——————————————————— Flight ———————————————————
function startFlight() {
  if (!state.build) state.build = makeBlueprint('aether');
  state.screen = 'flight';
  state.paused = false;
  state.auto = false;
  state.recover = false;
  state.zoom = 1; state.zoomT = null;
  state.flownOnce = false;
  state.pan = { x: 0, y: 0 };
  state.mapZoom = 1;
  state.lastNote = 0;
  renderer.reset?.();
  const site = state.build.site || 'meridian';
  state.sim = createSim({ cinematics: true, realistic: !!state.save.settings.realistic, siteId: site });
  state.sim._runId = Math.random();
  launch(state.sim, state.build, site);
  const sim = state.sim;
  sim.input.throttle = 0;
  sim.input.sas = 'hold';
  sim.input.rcs = false;
  const v = sim.vessels[0];
  v.holdAngle = v.angle;
  const profile = state.build.profile;
  if (profile === 'helios') {
    // A sail cannot lift itself off the ground: Helios starts on a parking orbit.
    const body = sim.system.earth;
    const rr = body.radius + 180000;
    const sp = Math.sqrt(body.mu / rr);
    const ang = sim.launchAngle;
    v.x = Math.cos(ang) * rr; v.y = Math.sin(ang) * rr;
    v.vx = -Math.sin(ang) * sp; v.vy = Math.cos(ang) * sp;
    sim.input.sas = 'prograde';
  }
  buildHud();
  const id = state.buildSource;
  if (SECRET_IDS.includes(id) && state.save.secrets[id] === 'unlocked') reveal(id);
}

function reveal(id) {
  state.paused = true;
  const [name, , blurb] = SECRET_COPY[id];
  const ov = el('div', { class: 'reveal', 'data-reveal': id }, [
    el('p', { class: 'eyebrow', text: 'Secret Hangar' }),
    el('h1', { text: name }),
    el('p', { text: blurb }),
    btn('Fly it', 'reveal-go', () => { ov.remove(); state.paused = false; }, 'primary big'),
  ]);
  ui.append(ov);
  state.save.secrets[id] = 'seen';
  writeSave(state.save);
}

function hold(button, onDown, onUp) {
  const down = (e) => { e.preventDefault(); e.stopPropagation(); button.setPointerCapture?.(e.pointerId); button.classList.add('held'); onDown(); haptic(); };
  const upf = (e) => { e.stopPropagation(); if (!button.classList.contains('held')) return; button.classList.remove('held'); onUp(); };
  button.addEventListener('pointerdown', down);
  button.addEventListener('pointerup', upf);
  button.addEventListener('pointercancel', upf);
  button.addEventListener('lostpointercapture', upf);
}

function switchCraft(sim) {
  const was = sim.vessels[sim.active];
  // Leaving a craft that is flying itself: it keeps its flight computer.
  if (was && state.auto && !was.exploded) {
    was.autoAscent = true;
    was.autoInput = { ...sim.input, point: sim.input.point };
  }
  state.auto = false;
  state.recover = false;
  switchVessel(sim, 1);
  const nv = sim.vessels[sim.active];
  nv.holdAngle = nv.angle;
  state.pan = { x: 0, y: 0 };
  if (nv.autoAscent) { nv.autoAscent = false; state.auto = true; }
  else if (nv.autoInput && nv.recTgt && !nv.landed && !nv.caught) { state.recover = true; sim.input.throttle = nv.autoInput.throttle; }
  if (sim.input.sas === 'off' && !state.auto && !state.recover) sim.input.sas = 'hold';
  toast('Flying: ' + (nv.name || 'craft'));
}

function setThrottle(t, manual = true) {
  if (!state.sim) return;
  state.sim.input.throttle = Math.max(0, Math.min(1, t));
  if (manual && state.auto) setAuto(false);
  if (manual && state.recover) { state.recover = false; const v = state.sim.vessels[state.sim.active]; if (v) v.autoInput = null; }
}
function setAuto(on) {
  state.auto = on;
  if (on) state.recover = false;
  if (!on && state.sim) {
    state.sim.input.point = null;
    if (state.sim.input.sas === 'off') state.sim.input.sas = 'hold';
    const v = state.sim.vessels[state.sim.active];
    if (v) v.holdAngle = v.angle;
  }
}

function buildHud() {
  ui.innerHTML = '';
  const top = el('div', { class: 'hud-top', id: 'telemetry' });
  const right = el('div', { class: 'hud-tr' }, [
    ibtn('map', 'map', 'Map', toggleMap),
    el('div', { class: 'warp' }, [ibtn('warp-down', 'warp-down', 'Slower time warp', () => cmd('warp-')), el('b', { id: 'warp', text: '1×' }), ibtn('warp-up', 'warp-up', 'Faster time warp', () => cmd('warp+'))]),
    el('div', { class: 'warp' }, [ibtn('zoom-out', 'zoom-out', 'Zoom out', () => zoomBy(1.35)), ibtn('zoom-in', 'zoom-in', 'Zoom in', () => zoomBy(1 / 1.35))]),
    ibtn('pause', 'pause', 'Pause', showPause),
  ]);
  const left = el('div', { class: 'hud-left' });
  const steerL = el('button', { class: 'steer', type: 'button', 'data-action': 'steer-left', 'aria-label': 'Rotate left', html: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
  const steerR = el('button', { class: 'steer', type: 'button', 'data-action': 'steer-right', 'aria-label': 'Rotate right', html: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
  hold(steerL, () => { state.steerTouch = 1; state.steerLatch = 1; if (state.auto) setAuto(false); }, () => { state.steerTouch = 0; });
  hold(steerR, () => { state.steerTouch = -1; state.steerLatch = -1; if (state.auto) setAuto(false); }, () => { state.steerTouch = 0; });
  // Left dock: labelled sections (Flight, Staging, Return / land) above the thumb steering arrows.
  // Section bodies are filled by updateHud; empty sections hide themselves.
  const sec = (id, label) => el('section', { class: 'dock-sec', 'data-sec': id, 'aria-label': label }, [el('div', { class: 'dock-body', id: 'sec-' + id })]);
  // The dock is compact and collapsible (one tap on the Controls pill); the choice is remembered.
  const dock = el('div', { class: 'dock' }, [sec('flight', 'Flight'), sec('staging', 'Staging'), sec('return', 'Return / land')]);
  const dockWrap = el('div', { class: 'dock-wrap' + (state.save.settings.dockClosed ? ' closed' : '') });
  const dockBtn = el('button', { class: 'dock-toggle', type: 'button', 'data-action': 'dock-toggle', 'aria-expanded': String(!state.save.settings.dockClosed), 'aria-label': 'Show or hide controls', title: 'Controls', html: ico('dock') });
  dockBtn.addEventListener('click', () => {
    const closed = !dockWrap.classList.contains('closed');
    dockWrap.classList.toggle('closed', closed);
    dockBtn.setAttribute('aria-expanded', String(!closed));
    state.save.settings.dockClosed = closed; writeSave(state.save);
  });
  dockWrap.append(dock, dockBtn);
  left.append(dockWrap, el('div', { class: 'row steer-row' }, [steerL, steerR]));
  const slider = el('div', { class: 'throttle', 'data-control': 'throttle', role: 'slider', 'aria-label': 'Throttle' }, [el('div', { class: 'fill' }), el('div', { class: 'knob' }), el('span', { class: 'pct', text: '0%' })]);
  slider.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    slider.setPointerCapture?.(e.pointerId);
    const apply = (ev) => {
      const r = slider.getBoundingClientRect();
      setThrottle(1 - (ev.clientY - r.top) / r.height);
    };
    apply(e);
    const mv = (ev) => apply(ev);
    const end = () => { slider.removeEventListener('pointermove', mv); };
    slider.addEventListener('pointermove', mv);
    slider.addEventListener('pointerup', end, { once: true });
    slider.addEventListener('pointercancel', end, { once: true });
  });
  const rightCol = el('div', { class: 'hud-right' }, [
    el('div', { class: 'col' }, [ibtn('max', 'throttle-max', 'Full throttle', () => setThrottle(1)), ibtn('cut', 'throttle-cut', 'Cut throttle', () => setThrottle(0))]),
    slider,
  ]);
  const stage = ibtn('stage', 'stage', 'Stage', () => { cmd('stage'); haptic(); }, 'stage');
  const toastEl = el('div', { class: 'toast', id: 'toast' });
  const hint = el('div', { class: 'hint', id: 'hint', html: matchMedia('(pointer: coarse)').matches ? 'Slide the throttle up to lift off' : 'Throttle: <b>Shift</b>/<b>Ctrl</b> or <b>W</b>/<b>S</b> · Max <b>Z</b> · Steer <b>A</b>/<b>D</b> · Stage <b>Space</b> · Map <b>M</b>' });
  ui.append(top, right, left, rightCol, stage, toastEl, hint);
  updateHud(true);
}

function cmd(c) { state.sim?.commands.push(c); }
function zoomBy(k) {
  if (state.screen === 'map') state.mapZoom = Math.max(0.05, Math.min(400, state.mapZoom / k));
  else if (state.screen === 'builder') state.buildZoom = Math.max(0.3, Math.min(6, (state.buildZoom || 1) / k));
  else state.zoomT = Math.max(0.12, Math.min(30000, (state.zoomT || state.zoom) * k)); // eased in frame()
}
function toggleMap() {
  if (!state.sim) return;
  state.screen = state.screen === 'map' ? 'flight' : 'map';
  updateHud(true);
}

function showPause() {
  state.paused = true;
  const ov = el('div', { class: 'pause', 'data-overlay': 'pause' });
  const close = () => { ov.remove(); state.paused = false; };
  ov.append(el('div', { class: 'pause-card' }, [
    el('h2', { text: 'Paused' }),
    btn('Resume', 'resume', close, 'primary wide'),
    btn('Restart flight', 'restart', () => { ov.remove(); startFlight(); }, 'wide'),
    btn('Back to builder', 'to-builder', () => { ov.remove(); openBuilder(state.sandbox); }, 'wide'),
    btn('Settings', 'pause-settings', () => { ov.remove(); showSettings(() => { buildHud(); state.paused = false; state.screen = 'flight'; }); }, 'wide'),
    btn('Exit to title', 'exit', () => { ov.remove(); showTitle(); }, 'wide'),
  ]));
  ui.append(ov);
}

let toastTimer = 0;
function toast(text) {
  let t = document.getElementById('toast');
  if (!t) { t = el('div', { class: 'toast', id: 'toast' }); ui.append(t); }
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}

function cell(v, k, cls = '') { const name = k.replace(/<[^>]+>/g, ''); return '<div class="' + cls + '" title="' + name + '">' + ico(TELE_IC[cls.split(' ')[0]] || 'alt') + '<b>' + v + '</b></div>'; }
const TELE_IC = { alt: 'alt', spd: 'spd', vert: 'vert', ap: 'ap', pe: 'pe', thr: 'thr', fuel: 'fuel', g: 'g', shield: 'shield', heat: 'heat' };

function updateHud(force) {
  const sim = state.sim;
  const tele = document.getElementById('telemetry');
  if (!sim || !tele) return;
  const th = tele.offsetHeight;
  if (th && th !== state.hudH) { state.hudH = th; document.documentElement.style.setProperty('--hud-h', th + 'px'); }
  const r = vehicleReadout(sim);
  if (!r) return;
  const info = orbitInfo(sim);
  const ap = info && !info.hyperbolic && Number.isFinite(r.apo) && r.apo > -r.alt && r.apo < 5e7 ? fmtDist(r.apo) : '—';
  const pe = info && !info.hyperbolic && r.peri > -sim.system[r.soi].radius * 0.9 ? (r.peri < 0 ? 'Suborbital' : fmtDist(r.peri)) : '—';
  const fuelPct = r.fuelMax > 0 ? Math.round((r.fuel / r.fuelMax) * 100) : 0;
  // Altitude like a launch webcast: from the ground under the vehicle's base while low, sea level above.
  const av = sim.vessels[sim.active];
  let shownAlt = r.alt;
  if (av) {
    const bd = sim.system[av.soi];
    const gh = bd.terrain ? Math.max(0, sampleHeight(bd.terrain, Math.atan2(av.y, av.x))) : 0;
    shownAlt = r.alt - clearance(av) - (r.alt < 30000 ? gh : 0);
  }
  const mph = (ms) => Math.round(Math.abs(ms) * 2.23694).toLocaleString('en-US');
  const scaled = r.alt > 70000;
  const warnCls = (c, w) => (w ? c + ' warn' : c);
  const g = av ? av.gLoad || 0 : 0;
  tele.innerHTML = '<div class="tl-grp tl-main">'
    + cell(fmtDist(Math.max(0, shownAlt)), 'Altitude', 'alt')
    + cell(mph(r.speed) + '<i>mph</i>', scaled ? 'Speed <em title="Orbital speeds are scaled to this smaller planet">scaled</em>' : 'Speed', 'spd')
    + cell((r.vrad >= 0 ? '+' : '−') + mph(r.vrad) + '<i>mph</i>', 'Vertical speed', 'vert')
    + '</div><div class="tl-grp tl-orbit">' + cell(ap, 'Apoapsis', 'ap') + cell(pe, 'Periapsis', 'pe') + '</div>'
    + '<div class="tl-grp tl-veh">' + cell(Math.round((sim.input.throttle || 0) * 100) + '%', 'Throttle', 'thr')
    + cell(fuelPct + '%', 'Fuel', warnCls('fuel', fuelPct <= 5 && r.fuelMax > 0))
    + (av ? cell(g.toFixed(1) + ' g', 'G-load', warnCls('g', g > 6)) : '')
    + (av && av.shieldFrac != null && (av.heatLoad || 0) > 0 ? cell(Math.round(av.shieldFrac * 100) + '%', 'Shield', warnCls('shield', av.shieldFrac < 0.2)) : '')
    + (av && (av.heatFrac || 0) > 0.05 ? cell(Math.round(av.heatFrac * 100) + '%', 'Heat', warnCls('heat', av.heatFrac > 0.75)) : '')
    + '</div>';
  const pct = Math.round((sim.input.throttle || 0) * 100);
  const sl = document.querySelector('.throttle');
  if (sl) {
    sl.querySelector('.fill').style.height = pct + '%';
    sl.querySelector('.knob').style.bottom = 'calc(' + pct + '% - 14px)';
    sl.querySelector('.pct').textContent = pct + '%';
  }
  const warp = document.getElementById('warp');
  if (warp) warp.textContent = sim.warp + '×';
  const sas = document.querySelector('[data-action="sas"]');
  if (sas) { sas.title = 'SAS: ' + (state.auto ? 'auto' : sim.input.sas); sas.classList.toggle('on', sim.input.sas !== 'off'); }
  const auto = document.querySelector('[data-action="auto"]');
  if (auto) auto.classList.toggle('on', state.auto);
  const mapB = document.querySelector('[data-action="map"]');
  if (mapB) mapB.classList.toggle('on', state.screen === 'map');
  // Context buttons.
  const v = sim.vessels[sim.active];
  const wants = [];
  if (v && v.parts.some((p) => !p.gone && getPart(p.defId).leg)) wants.push(['gear', v.gear ? 'Legs up' : 'Legs down', () => cmd('gear')]);
  if (r.presets && r.presets.length > 1) wants.push(['engines', 'Engines: ' + r.bells, () => cmd('engines')]);
  const others = sim.vessels.filter((o) => o !== v && !o.exploded);
  if (others.length) wants.push(['switch', 'Switch craft', () => switchCraft(sim)]);
  if (v && (v.sepT != null || r.vrad < -5) && !v.landed && recoveryTarget(sim, v)) wants.push(['land', state.recover ? 'Landing…' : 'Auto land', () => { state.recover = !state.recover; state.auto = false; }]);
  if (v && v.profile === 'helios') wants.push(['sail', v.sail ? 'Furl sail' : 'Open sail', () => cmd('sail')]);
  if (v && v.hook && !v.hook.released) {
    wants.push(['release', 'Release', () => cmd('release')]);
  }
  // Chutes only when a canopy can actually come out: unripped chutes, not already fully open or cut away,
  // airborne, and no separator still holding the capsule to a booster stack (entry separators excepted).
  const chuteReady = v && !v.landed && (r.alt < 40000 || v.abort) && !v.chuteCut && (v.chute || 0) < 2
    && v.parts.some((p) => !p.gone && !p.ripped && getPart(p.defId).chute)
    && !v.parts.some((p) => !p.gone && !p.fired && getPart(p.defId).decoupler && !getPart(p.defId).entrySep);
  if (chuteReady) wants.push(['chute', 'Chutes', () => cmd('chute')]);
  if (v && !v.abort && v.parts.some((p) => !p.gone && getPart(p.defId).superDraco) && v.parts.some((p) => !p.gone && !p.fired && p.defId === 'dragon-sep')) {
    wants.push(['abort', 'Abort', () => { state.auto = false; state.returning = false; cmd('abort'); }]);
  }
  const noseP = v && v.parts.find((p) => !p.gone && getPart(p.defId).nose);
  if (noseP) wants.push(['nose', noseP.open ? 'Close nose' : 'Open nose', () => cmd('nose')]);
  const freeCap = v && v.parts.some((p) => !p.gone && getPart(p.defId).shield && getPart(p.defId).command) && !v.parts.some((p) => !p.gone && !p.fired && (p.defId === 'dragon-sep' || p.defId === 'sep-csm'));
  const entrySep = v && v.parts.find((p) => !p.gone && !p.fired && getPart(p.defId).entrySep);
  if (freeCap && entrySep) wants.push(['trunk', 'Drop ' + getPart(entrySep.defId).entrySep.toLowerCase(), () => cmd('trunk')]);
  // Reusable tiled ships (Starship, the spaceplane) fly home on their own once they are alone.
  const tiledShip = v && v.parts.some((p) => !p.gone && getPart(p.defId).belly) && !v.parts.some((p) => !p.gone && !p.fired && getPart(p.defId).decoupler);
  if ((freeCap || tiledShip) && !v.landed && !v.abort && (r.alt > 60000 || state.returning)) wants.push(['return', state.returning ? 'Returning…' : 'Return home', () => { state.returning = !state.returning; state.auto = false; state.recover = false; if (v.ret && !state.returning) v.ret = null; }]);
  wants.push(['rcs', 'RCS ' + (sim.input.rcs ? 'on' : 'off'), () => cmd('rcs')]);
  const sig = wants.map((w) => w[0] + w[1]).join('|') + (state.recover ? 'R' : '') + (state.returning ? 'T' : '');
  const secF = document.getElementById('sec-flight');
  if (secF && (force || secF.dataset.sig !== sig)) {
    secF.dataset.sig = sig;
    const GROUP = { gear: 'return', engines: 'flight', rcs: 'flight', switch: 'staging', abort: 'staging', trunk: 'staging', nose: 'staging', chute: 'return', land: 'return', return: 'return', sail: 'flight', release: 'staging' };
    const bodies = { flight: secF, staging: document.getElementById('sec-staging'), return: document.getElementById('sec-return') };
    for (const b of Object.values(bodies)) b.innerHTML = '';
    // Fixed flight controls first: SAS and the ascent autopilot.
    secF.append(ibtn('sas', 'sas', 'SAS', () => cmd('sas')), ibtn('auto', 'auto', 'Auto ascent', () => setAuto(!state.auto)));
    for (const [id, label, fn] of wants) {
      const b = ibtn(id, id, label, () => { fn(); updateHud(true); }, ((id === 'land' && state.recover) || (id === 'return' && state.returning) || (id === 'rcs' && sim.input.rcs) || (id === 'gear' && v.gear) ? 'on' : '') + (id === 'abort' ? ' danger' : ''));
      if (id === 'engines' && r.bells != null) b.append(el('i', { class: 'badge', text: String(r.bells) }));
      bodies[GROUP[id] || 'flight'].append(b);
    }
    for (const b of Object.values(bodies)) b.parentElement.classList.toggle('empty', !b.children.length);
    const sasB = secF.querySelector('[data-action="sas"]');
    if (sasB) { sasB.title = 'SAS: ' + (state.auto ? 'auto' : sim.input.sas); sasB.classList.toggle('on', sim.input.sas !== 'off'); }
    secF.querySelector('[data-action="auto"]')?.classList.toggle('on', state.auto);
  }
  // Notes and hints.
  const n = sim.notes[sim.notes.length - 1];
  if (n && n.t !== state.lastNote) { state.lastNote = n.t; toast(n.text); }
  const hint = document.getElementById('hint');
  if ((sim.input.throttle || 0) > 0.05 || state.auto) state.flownOnce = true;
  // The key hint is for the pad before the first liftoff only, never over a landing.
  if (hint) hint.classList.toggle('gone', r.alt > 300 || !!state.flownOnce || sim.vessels.length > 1 || state.auto);
  if (v?.exploded && !document.querySelector('.ended')) {
    ui.append(el('div', { class: 'ended pause' }, [el('div', { class: 'pause-card' }, [
      el('h2', { text: 'Vehicle lost' }), el('p', { text: sim.ended || '' }),
      btn('Restart flight', 'restart', () => startFlight(), 'primary wide'),
      ...(sim.vessels.some((o) => o !== v && !o.exploded) ? [btn('Fly the other craft', 'switch-after', () => { document.querySelector('.ended')?.remove(); switchCraft(sim); updateHud(true); }, 'wide')] : []),
      btn('Back to builder', 'to-builder', () => openBuilder(state.sandbox), 'wide'),
    ])]));
  }
}

// ——————————————————— Input: keyboard, wheel, pinch, pan ———————————————————
const KEYMAP = { ShiftLeft: 'up', ShiftRight: 'up', KeyW: 'up', ControlLeft: 'down', ControlRight: 'down', KeyS: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (state.screen !== 'flight' && state.screen !== 'map') return;
  const k = e.code;
  if (KEYMAP[k]) { keyPress(KEYMAP[k]); if (KEYMAP[k] === 'left' || KEYMAP[k] === 'right') { if (state.auto) setAuto(false); } e.preventDefault(); return; }
  if (e.repeat) return;
  switch (k) {
    case 'Space': e.preventDefault(); cmd('stage'); break;
    case 'KeyZ': setThrottle(1); break;
    case 'KeyX': setThrottle(0); break;
    case 'KeyM': toggleMap(); break;
    case 'KeyT': cmd('sas'); break;
    case 'KeyF': setAuto(!state.auto); break;
    case 'KeyG': cmd('gear'); break;
    case 'KeyR': cmd('rcs'); break;
    case 'KeyV': document.querySelector('[data-action="switch"]')?.click(); break;
    case 'KeyL': document.querySelector('[data-action="land"]')?.click(); break;
    case 'Period': cmd('warp+'); break;
    case 'Comma': cmd('warp-'); break;
    case 'Equal': case 'NumpadAdd': zoomBy(1 / 1.35); break;
    case 'Minus': case 'NumpadSubtract': zoomBy(1.35); break;
    case 'KeyC': state.pan = { x: 0, y: 0 }; state.zoom = 1; state.zoomT = null; break;
    case 'KeyP': case 'Escape': if (state.paused) { document.querySelector('[data-overlay="pause"]')?.remove(); state.paused = false; } else showPause(); break;
    default: break;
  }
});
window.addEventListener('keyup', (e) => { if (KEYMAP[e.code]) keyRelease(KEYMAP[e.code]); });
window.addEventListener('blur', () => { for (const a of [...state.keys]) keyRelease(a); });

// Held keys are timed in real time, not counted in frames: a tap between two slow frames still
// counts, and holding for half a second moves the throttle the same amount at 10 fps or 120 fps.
const keyTiming = { down: new Map(), pending: new Map(), last: performance.now() };
function keyPress(a) {
  if (state.keys.has(a)) return;
  state.keys.add(a);
  keyTiming.down.set(a, performance.now());
}
function keyRelease(a) {
  if (!state.keys.has(a)) return;
  state.keys.delete(a);
  const now = performance.now();
  const from = Math.max(keyTiming.down.get(a) || now, keyTiming.last);
  keyTiming.pending.set(a, (keyTiming.pending.get(a) || 0) + Math.max(16, now - from));
  keyTiming.down.delete(a);
}
/** Seconds each action was held since the last frame (taps included). */
function takeKeyTime() {
  const now = performance.now();
  const out = {};
  for (const a of ['up', 'down', 'left', 'right']) {
    let ms = keyTiming.pending.get(a) || 0;
    if (state.keys.has(a)) ms += now - Math.max(keyTiming.down.get(a) || now, keyTiming.last);
    out[a] = Math.min(ms, 400) / 1000;
  }
  keyTiming.pending.clear();
  keyTiming.last = now;
  return out;
}
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(e.deltaY > 0 ? 1.15 : 1 / 1.15); }, { passive: false });

const canvasGesture = { pts: new Map(), moved: false, lastTap: 0, startDist: 0, startZoom: 1 };
canvas.addEventListener('pointerdown', (e) => {
  canvasGesture.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvasGesture.moved = false;
  if (canvasGesture.pts.size === 2) {
    const [a, b] = [...canvasGesture.pts.values()];
    canvasGesture.startDist = Math.hypot(a.x - b.x, a.y - b.y);
    canvasGesture.startZoom = state.screen === 'map' ? state.mapZoom : state.screen === 'builder' ? (state.buildZoom || 1) : state.zoom;
  }
  const now = performance.now();
  if (now - canvasGesture.lastTap < 300 && (state.screen === 'flight' || state.screen === 'map')) { state.pan = { x: 0, y: 0 }; state.mapPan = { x: 0, y: 0 }; state.zoom = 1; state.zoomT = null; state.mapZoom = 1; }
  canvasGesture.lastTap = now;
});
canvas.addEventListener('pointermove', (e) => {
  const prev = canvasGesture.pts.get(e.pointerId);
  if (!prev) return;
  const cur = { x: e.clientX, y: e.clientY };
  canvasGesture.pts.set(e.pointerId, cur);
  if (Math.hypot(cur.x - prev.x, cur.y - prev.y) > 0.5) canvasGesture.moved = true;
  if (canvasGesture.pts.size === 2) {
    const [a, b] = [...canvasGesture.pts.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const k = canvasGesture.startDist / Math.max(1, d);
    if (state.screen === 'map') state.mapZoom = Math.max(0.05, Math.min(400, canvasGesture.startZoom / k));
    else if (state.screen === 'builder') state.buildZoom = Math.max(0.3, Math.min(6, canvasGesture.startZoom / k));
    else { state.zoomT = null; state.zoom = Math.max(0.12, Math.min(30000, canvasGesture.startZoom * k)); }
  } else if (canvasGesture.pts.size === 1 && (state.screen === 'flight' || state.screen === 'map')) {
    const s = renderer.view.s;
    if (state.screen === 'map') {
      state.mapPan = state.mapPan || { x: 0, y: 0 };
      state.mapPan.x -= (cur.x - prev.x) / s; state.mapPan.y += (cur.y - prev.y) / s;
    } else {
      state.pan.x -= (cur.x - prev.x) / s; state.pan.y += (cur.y - prev.y) / s;
    }
  }
});
const endPtr = (e) => { canvasGesture.pts.delete(e.pointerId); };
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', endPtr);

function applyKeys(dt) {
  const sim = state.sim;
  if (!sim) return;
  const kt = takeKeyTime();
  void dt;
  if (kt.up) setThrottle((sim.input.throttle || 0) + kt.up * 0.9);
  if (kt.down) setThrottle((sim.input.throttle || 0) - kt.down * 0.9);
  const keySteer = (kt.left > 0 ? 1 : 0) - (kt.right > 0 ? 1 : 0);
  // A button tap shorter than one frame still steers for that frame.
  const steer = keySteer || state.steerTouch || state.steerLatch || 0;
  state.steerLatch = 0;
  if (!state.auto && !state.recover) sim.input.stickX = steer;
  if (steer) {
    sim.input.point = null;
    if (state.recover) { state.recover = false; const v = sim.vessels[sim.active]; if (v) v.autoInput = null; }
  }
}

// ——————————————————— Progress ———————————————————
function reviewProgress() {
  if (!state.sim) return;
  const { done } = evaluateFlight(state.sim, state.save);
  let changed = false;
  for (const m of done) {
    if (!state.save.completed[m.id]) {
      state.save.completed[m.id] = true;
      state.save.budget = (state.save.budget || 0) + 40000;
      changed = true;
      toast('Mission complete: ' + m.name);
    }
  }
  for (const land of state.sim.log.landings) {
    if (land.kind === 'barge' && land.fuelFrac < 0.02 && !secretOpen(state.save, 'nova')) { state.save.secrets.nova = 'unlocked'; changed = true; }
  }
  if (state.sim.log.catches.length && !state.sim.log.catchCounted) {
    state.sim.log.catchCounted = true;
    state.save.catchStreak = (state.save.catchStreak || 0) + 1;
    if (state.save.catchStreak >= 3 && !secretOpen(state.save, 'leviathan')) state.save.secrets.leviathan = 'unlocked';
    changed = true;
  }
  for (const id of state.sim.log.visited) {
    if (!state.save.visited.includes(id)) { state.save.visited.push(id); changed = true; }
  }
  if (PLANETS.every((id) => state.save.visited.includes(id)) && !secretOpen(state.save, 'helios')) { state.save.secrets.helios = 'unlocked'; changed = true; }
  if (MISSIONS.every((m) => state.save.completed[m.id]) && !secretOpen(state.save, 'phantom')) { state.save.secrets.phantom = 'unlocked'; changed = true; }
  if (changed) writeSave(state.save);
}

// ——————————————————— Loop ———————————————————
let hudTick = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - (frame.last || now)) / 1000);
  frame.last = now;
  state.t += dt;
  if (state.zoomT) { // smooth zoom steps (log-space ease)
    const lz = Math.log(state.zoom), lt = Math.log(state.zoomT);
    state.zoom = Math.exp(lz + (lt - lz) * Math.min(1, dt * 12));
    if (Math.abs(lt - lz) < 0.004) { state.zoom = state.zoomT; state.zoomT = null; }
  }
  const sim = state.sim;
  if ((state.screen === 'flight' || state.screen === 'map') && sim) {
    if (!state.paused) {
      applyKeys(dt);
      const v = sim.vessels[sim.active];
      const n0 = sim.vessels.length;
      if (v && v.abort && v.abort.phase !== 'down' && !v.exploded) {
        // Launch escape flies itself: burn, coast, trunk, shield first, drogues, mains.
        state.auto = false; state.recover = false; state.returning = false;
        guideAbort(sim);
      } else if (state.returning && v) {
        const res = guideReturn(sim);
        if (res.done) { state.returning = false; sim.input.point = null; }
      } else if (state.auto) {
        const res = guideAuto(sim);
        if (res.done) { setAuto(false); sim.input.sas = 'prograde'; toast('Orbit reached. Autopilot off.'); }
      } else if (state.recover && v) {
        const tgt = v.recTgt || recoveryTarget(sim, v);
        if (tgt) guideRecovery(sim, tgt); else state.recover = false;
        if (v.landed || v.caught || v.exploded) { state.recover = false; sim.input.throttle = 0; }
      }
      updateRecoveries(sim);
      // Returns, aborts and booster recoveries steer the craft: keep them on real physics at high warp,
      // otherwise on-rails warp skips the attitude control and the ship can reach entry not belly-first.
      const recovering = sim.vessels.some((x, i) => i !== sim.active && x.recTgt && !x.landed && !x.caught && !x.exploded);
      sim.holdRails = !!(state.auto || state.recover || state.returning || recovering || (v && v.abort && v.abort.phase !== 'down'));
      if (v && (state.returning || (v.abort && v.abort.phase !== 'down')) && sim.warp > 4) {
        const b = sim.system[v.soi];
        if (Math.hypot(v.x, v.y) - b.radius < 110000) sim.warp = 4; // guidance gets real-time-ish steps to hold attitude
      }
      step(sim, dt);
      if (sim.vessels.length > n0) {
        const back = armRecovery(sim, sim.vessels.slice(n0));
        if (back.length) {
          const k = back[0].recTgt.kind;
          toast(back.length > 1 ? 'Side boosters flying home to the landing zone' : k === 'tower' ? 'Booster flying back to Mechazilla' : k === 'barge' ? 'Booster heading for drone ship Of Course I Still Love You' : 'Booster flying home');
        }
      }
      if (state.screen === 'map') {
        const pv = sim.vessels[sim.active];
        if (pv) state._orbitPts = predictPath(sim, pv, 9000, 200).pts;
      }
    }
    hudTick += dt;
    if (hudTick > 0.08) { hudTick = 0; updateHud(); reviewProgress(); }
  }
  try { audio.tick(state, dt); } catch (e) { if (!frame.audioErr) { frame.audioErr = true; console.warn('audio', e); } }
  renderer.render(state, state.paused ? 0 : dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.addEventListener('resize', () => { if (state.screen === 'builder') renderBuilderUI(); });

const params = new URLSearchParams(location.search);
const rocket = params.get('rocket');
if (rocket && BLUEPRINTS.some((b) => b.id === rocket)) { openBuilder(true, rocket); }
else showTitle();

// Sound: real launch recordings mixed with Web Audio. iOS only starts audio inside a user gesture.
const audio = new AudioBus({ get sound() { return state.save.settings.sound; }, get sfx() { return state.save.settings.sfx; } }, import.meta.env.BASE_URL + 'audio/');
for (const ev of ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown']) window.addEventListener(ev, () => audio.unlock(), { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden && audio.ctx && audio.started) audio.ctx.resume().catch(() => {}); });
window.__OF = { audio, state, showTitle, openBuilder, startFlight, renderer, switchCraft };

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Network-first worker; a new build replaces the old cache on activate.
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {});
}
