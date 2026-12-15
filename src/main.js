import { makeBlueprint, BLUEPRINTS, blueprintUnlocked } from './rockets.js';
import { analyze, openStackNodes, attachWithSymmetry, cloneBuild, removePart, autoStage } from './build.js';
import { PARTS, partUnlocked, CATEGORIES } from './parts.js';
import { createSim, launch, step, vehicleReadout, predictPath } from './sim.js';
import { guideAscent } from './guidance.js';
import { fmtMass, fmtDv, fmtDist, fmtSpeed } from './format.js';
import { loadSave, writeSave, applyOwner, SECRET_IDS, secretOpen } from './save.js';
import { MISSIONS, missionAvailable, evaluateFlight } from './missions.js';
import { PLANETS } from './solar.js';
import { createRenderer } from './renderer.js';

const canvas = document.getElementById('view');
const ui = document.getElementById('ui');
const renderer = createRenderer(canvas);

const state = {
  screen: 'title',
  build: null,
  sim: null,
  cam: { x: 0, y: 0, zoom: 3 },
  t: 0,
  auto: false,
  moonTaps: 0,
  w: 1,
  h: 1,
  save: loadSave(),
  category: 'Command',
};

function resize() {
  state.w = window.innerWidth;
  state.h = window.innerHeight;
  renderer.resize(state.w, state.h, state.save.settings.quality);
}
resize();
window.addEventListener('resize', resize);

const paramsBoot = new URLSearchParams(location.search);
if (paramsBoot.get('owner') === 'NEILL5') {
  applyOwner(state.save);
  writeSave(state.save);
  history.replaceState({}, '', location.pathname);
}

function render(dt) {
  if (state.screen === 'map' && state.sim) {
    const pred = predictPath(state.sim, state.sim.vessels[state.sim.active], 8000, 140);
    state._orbitPts = pred.pts;
  }
  renderer.render(state, dt || 0.016);
}

function el(tag, attrs = {}, kids = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v != null) n.setAttribute(k, v);
  }
  for (const c of kids) n.append(c);
  return n;
}

function showTitle() {
  state.screen = 'title';
  ui.innerHTML = '';
  const wrap = el('div', { class: 'title-wrap' }, [
    el('p', { class: 'sub', html: 'A flight workshop' }),
    el('h1', { class: 'logo', html: 'ORBIT FORGE' }),
    el('p', { class: 'sub', html: 'Build. Launch. Return.' }),
  ]);
  const actions = el('div', { class: 'title-actions' });
  const add = (label, primary, fn) => {
    const b = el('button', { class: primary ? 'primary' : '', 'data-action': label.toLowerCase(), html: label });
    b.addEventListener('click', fn);
    actions.append(b);
  };
  add('Sandbox', true, () => openBuilder(true));
  add('Career', false, () => showCareer());
  add('Hangar', false, () => showHangar());
  const settings = el('button', { html: 'Settings', style: 'grid-column:1 / -1' });
  settings.addEventListener('click', () => showSettings());
  actions.append(settings);
  ui.append(wrap, actions);
  canvas.onclick = (ev) => {
    if (state.screen !== 'title' || !renderer.hits.moon) return;
    const m = renderer.hits.moon;
    const pt = renderer.projectCss(m.x, m.y);
    const dx = ev.clientX - pt.x;
    const dy = ev.clientY - pt.y;
    if (dx * dx + dy * dy < (m.cssR + 16) ** 2) {
      state.save.moonTaps = (state.save.moonTaps || 0) + 1;
      if (state.save.moonTaps >= 7) state.save.secrets.hook = state.save.secrets.hook || 'unlocked';
      writeSave(state.save);
    }
  };
}

function showCareer() {
  state.screen = 'title';
  ui.innerHTML = '';
  const panel = el('div', { class: 'builder-top panel scroll', style: 'max-height:78vh;display:block;touch-action:pan-y' });
  panel.append(el('p', { class: 'sub', html: 'Campaign' }));
  for (const m of MISSIONS) {
    const open = missionAvailable(m, state.save);
    const done = !!state.save.completed[m.id];
    const b = el('button', {
      html: `<b>${m.name}</b><small style="display:block;color:#93a0b8">${done ? 'Complete' : open ? m.detail : 'Locked'}</small>`,
      style: 'width:100%;text-align:left;margin-top:8px',
    });
    if (open && !done) b.addEventListener('click', () => openBuilder(false));
    panel.append(b);
  }
  const back = el('button', { html: 'Back', style: 'margin-top:10px' });
  back.addEventListener('click', showTitle);
  ui.append(panel, el('div', { class: 'builder-bottom' }, [back]));
}

const SECRET_COPY = {
  nova: ['Nova Lance', 'Land on the barge running on fumes.'],
  leviathan: ['Leviathan', 'Catch the heavy booster three times in a row.'],
  helios: ['Helios', 'Visit every planet.'],
  phantom: ['Phantom', 'Finish the campaign.'],
  hook: ['Gravity Hook', 'A quiet secret on the title screen.'],
};

function showHangar() {
  state.screen = 'title';
  ui.innerHTML = '';
  const panel = el('div', { class: 'builder-top panel', style: 'max-height:80vh;overflow:auto;touch-action:pan-y' });
  panel.append(el('p', { class: 'sub', html: 'Secret Hangar' }));
  for (const id of SECRET_IDS) {
    const open = secretOpen(state.save, id);
    const [name, hint] = SECRET_COPY[id];
    const card = el('div', { class: 'panel', style: `margin-top:8px;${open ? '' : 'filter:brightness(0.35)'}` });
    card.innerHTML = `<b>${open ? name : 'Unknown hull'}</b><div style="color:#93a0b8;font-size:13px;margin-top:4px">${open ? 'Unlocked. The reveal plays the first time you fly it.' : hint}</div>`;
    if (open) {
      const fly = el('button', { class: 'primary', html: 'Fly', style: 'margin-top:8px' });
      fly.addEventListener('click', () => {
        state.build = makeBlueprint(id);
        startFlight();
      });
      card.append(fly);
    }
    panel.append(card);
  }
  const back = el('button', { html: 'Back' });
  back.addEventListener('click', showTitle);
  ui.append(panel, el('div', { class: 'builder-bottom' }, [back]));
}

function showSettings() {
  state.screen = 'title';
  ui.innerHTML = '';
  const panel = el('div', { class: 'builder-top panel stack' });
  panel.append(el('p', { class: 'sub', html: 'Settings' }));
  const realistic = el('button', { html: `Realistic landings: ${state.save.settings.realistic ? 'On' : 'Off'}` });
  realistic.addEventListener('click', () => {
    state.save.settings.realistic = !state.save.settings.realistic;
    writeSave(state.save);
    realistic.textContent = `Realistic landings: ${state.save.settings.realistic ? 'On' : 'Off'}`;
  });
  const code = document.createElement('input');
  code.placeholder = 'Program code';
  code.setAttribute('aria-label', 'Program code');
  code.style.cssText = 'min-height:48px;border-radius:12px;border:1px solid rgba(232,238,248,0.14);background:#10141c;color:#e8eef8;padding:0 12px;font:inherit';
  const unlock = el('button', { html: 'Enter code' });
  unlock.addEventListener('click', () => {
    if (code.value.trim() === 'NEILL5') {
      applyOwner(state.save);
      writeSave(state.save);
      unlock.textContent = 'Hangar opened';
    } else unlock.textContent = 'No match';
  });
  panel.append(realistic, code, unlock);
  const back = el('button', { html: 'Back' });
  back.addEventListener('click', showTitle);
  ui.append(panel, el('div', { class: 'builder-bottom' }, [back]));
}

function openBuilder(sandbox) {
  state.screen = 'builder';
  state.sandbox = sandbox;
  state.build = makeBlueprint('aether');
  const stats = analyze(state.build);
  ui.innerHTML = '';
  const top = el('div', { class: 'builder-top panel' });
  top.innerHTML = `<div class="stats">
    <div><b>${fmtMass(stats.wet)}</b><span>Mass</span></div>
    <div><b>${stats.rows[0] ? stats.rows[0].twr.toFixed(2) : '—'}</b><span>TWR</span></div>
    <div><b>${fmtDv(stats.totalVac)}</b><span>Vacuum</span></div>
    <div><b>${Math.round(stats.height)} m</b><span>Height</span></div>
  </div>`;
  const bottom = el('div', { class: 'builder-bottom' });
  const row = el('div', { class: 'row' });
  const launch = el('button', { class: 'primary', 'data-action': 'launch', html: 'Launch' });
  launch.addEventListener('click', () => startFlight());
  const back = el('button', { html: 'Back' });
  back.addEventListener('click', showTitle);
  row.append(back, launch);
  const chips = el('div', { class: 'scroll panel', style: 'margin-bottom:8px' });
  const gate = { ...state.save, sandbox: !!sandbox };
  const cats = el('div', { class: 'scroll', style: 'margin-bottom:8px' });
  for (const cat of CATEGORIES) {
    const b = el('button', { class: state.category === cat ? 'primary' : '', html: cat });
    b.addEventListener('click', () => { state.category = cat; openBuilder(sandbox); });
    cats.append(b);
  }
  for (const part of PARTS.filter((p) => partUnlocked(p, gate) && p.category === state.category)) {
    const chip = el('button', { class: 'part-chip' });
    const img = document.createElement('img');
    img.src = renderer.icons.get(part.id);
    img.alt = '';
    chip.append(img, document.createTextNode(part.name));
    chip.addEventListener('pointerdown', (ev) => startPartDrag(ev, part.id));
    chips.append(chip);
  }
  bottom.append(cats);
  bottom.append(chips, row);
  ui.append(top, bottom);
}

function startFlight() {
  state.screen = 'flight';
  state.sim = createSim({ cinematics: false, realistic: !!state.save.settings.realistic });
  state.sim.realistic = !!state.save.settings.realistic;
  launch(state.sim, state.build || makeBlueprint('aether'), state.siteId || 'meridian');
  state.sim.input.throttle = 1;
  state.sim.input.sas = 'radial';
  state.auto = true;
  ui.innerHTML = '';
  const top = el('div', { class: 'hud-top panel flight-readout', id: 'readout' });
  const bottom = el('div', { class: 'hud-bottom controls' });
  bottom.innerHTML = `<div class="stick" data-control="stick"><div class="knob"></div></div>
    <button class="stage primary" data-action="stage">STAGE</button>
    <div class="throttle" data-control="throttle"><i></i></div>`;
  bottom.querySelector('[data-action="stage"]').addEventListener('click', () => state.sim?.commands.push('stage'));
  const knob = bottom.querySelector('.knob');
  const stick = bottom.querySelector('.stick');
  stick.addEventListener('pointerdown', (e) => dragControl(e, stick, (x, y) => {
    state.auto = false;
    state.sim.input.stickX = x;
    state.sim.input.point = null;
    knob.style.transform = `translate(${x * 28}px, ${y * 28}px)`;
  }, () => { state.sim.input.stickX = 0; knob.style.transform = ''; }));
  const handle = bottom.querySelector('.throttle i');
  const throttle = bottom.querySelector('.throttle');
  throttle.addEventListener('pointerdown', (e) => dragControl(e, throttle, (_x, y) => {
    state.auto = false;
    const t = Math.max(0, Math.min(1, 1 - (y + 1) / 2));
    state.sim.input.throttle = t;
    handle.style.bottom = `${10 + t * 130}px`;
  }));
  const tools = el('div', { class: 'row', style: 'position:absolute;left:16px;top:72px;gap:14px' });
  const mapB = el('button', { html: 'Map' });
  mapB.addEventListener('click', () => { state.screen = state.screen === 'map' ? 'flight' : 'map'; });
  const warpB = el('button', { html: 'Warp' });
  warpB.addEventListener('click', () => state.sim?.commands.push('warp+'));
  const gearB = el('button', { html: 'Gear' });
  gearB.addEventListener('click', () => state.sim?.commands.push('gear'));
  const sasB = el('button', { html: 'SAS' });
  sasB.addEventListener('click', () => state.sim?.commands.push('sas'));
  const saveB = el('button', { html: 'Save' });
  saveB.addEventListener('click', () => {
    try { state.quick = JSON.stringify({ vessels: state.sim.vessels, active: state.sim.active, t: state.sim.t, log: state.sim.log }); } catch { /* ignore */ }
  });
  const loadB = el('button', { html: 'Load' });
  loadB.addEventListener('click', () => {
    if (!state.quick || !state.sim) return;
    try {
      const data = JSON.parse(state.quick);
      state.sim.vessels = data.vessels;
      state.sim.active = data.active;
      state.sim.t = data.t;
      state.sim.log = data.log;
    } catch { /* ignore */ }
  });
  tools.append(mapB, warpB, gearB, sasB, saveB, loadB);
  ui.append(top, bottom, tools);
}

function updateReadout() {
  const node = document.getElementById('readout');
  if (!node || !state.sim) return;
  const r = vehicleReadout(state.sim);
  if (!r) return;
  node.innerHTML = `<div><b>${fmtDist(r.alt)}</b><span>Alt</span></div>
    <div><b>${fmtSpeed(r.speed)}</b><span>${r.alt > 80000 ? 'Speed · scaled' : 'Speed'}</span></div>
    <div><b>${Number.isFinite(r.apo) && r.apo > 0 && r.apo < 5e7 ? fmtDist(r.apo) : 'Ballistic'}</b><span>Apo</span></div>
    <div><b>${Math.round((state.sim.input.throttle || 0) * 100)}%</b><span>Throttle</span></div>`;
}

function startPartDrag(ev, defId) {
  const def = PARTS.find((p) => p.id === defId);
  const up = (e) => {
    window.removeEventListener('pointerup', up);
    if (!state.build) return;
    const world = renderer.unproject(e.clientX, e.clientY);
    let best = null;
    let bestD = 22;
    for (const n of openStackNodes(state.build)) {
      const d = Math.hypot(n.x - world.x, n.y - world.y);
      if (d < bestD) { best = n; bestD = d; }
    }
    if (!best) return;
    const dir = Math.abs(nxy(best)) > 0.5 ? nxy(best) : 'down';
    const opposite = { up: 'down', down: 'up', left: 'right', right: 'left' };
    const child = def.nodes.find((nd) => nd.dir === opposite[dir]) || def.nodes[0];
    state.undo = state.undo || [];
    state.undo.push(cloneBuild(state.build));
    try {
      attachWithSymmetry(state.build, defId, best.partUid, best.nodeId, child.id, 0);
      autoStage(state.build);
    } catch { /* snap missed a legal node */ }
    openBuilder(state.sandbox);
  };
  window.addEventListener('pointerup', up);
  ev.preventDefault();
}
function nxy(node) {
  if (Math.abs(node.ny) >= Math.abs(node.nx)) return node.ny >= 0 ? 'up' : 'down';
  return node.nx >= 0 ? 'right' : 'left';
}

function reviewProgress() {
  if (!state.sim) return;
  const { done } = evaluateFlight(state.sim, state.save);
  let changed = false;
  for (const m of done) {
    if (!state.save.completed[m.id]) {
      state.save.completed[m.id] = true;
      state.save.budget = (state.save.budget || 0) + 40000;
      changed = true;
    }
  }
  for (const land of state.sim.log.landings) {
    if (land.kind === 'barge' && land.fuelFrac < 0.02 && !state.save.secrets.nova) {
      state.save.secrets.nova = 'unlocked';
      changed = true;
    }
  }
  if (state.sim.log.catches.length && !state.sim.log.catchCounted) {
    state.sim.log.catchCounted = true;
    state.save.catchStreak = (state.save.catchStreak || 0) + 1;
    if (state.save.catchStreak >= 3 && !state.save.secrets.leviathan) state.save.secrets.leviathan = 'unlocked';
    changed = true;
  }
  for (const id of state.sim.log.visited) {
    if (!state.save.visited.includes(id)) {
      state.save.visited.push(id);
      changed = true;
    }
  }
  if (PLANETS.every((id) => state.save.visited.includes(id)) && !state.save.secrets.helios) {
    state.save.secrets.helios = 'unlocked';
    changed = true;
  }
  if (MISSIONS.every((m) => state.save.completed[m.id]) && !state.save.secrets.phantom) {
    state.save.secrets.phantom = 'unlocked';
    changed = true;
  }
  if (changed) writeSave(state.save);
}

function dragControl(e, node, move, end) {
  const rect = node.getBoundingClientRect();
  const id = e.pointerId;
  node.setPointerCapture?.(id);
  const apply = (ev) => {
    const x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    const y = ((ev.clientY - rect.top) / rect.height) * 2 - 1;
    move(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)));
  };
  apply(e);
  const mm = (ev) => { if (ev.pointerId === id) apply(ev); };
  node.addEventListener('pointermove', mm);
  node.addEventListener('pointerup', () => {
    node.removeEventListener('pointermove', mm);
    end?.();
  }, { once: true });
}

function frame(now) {
  const dt = Math.min(0.05, (now - (frame.last || now)) / 1000);
  frame.last = now;
  state.t += dt;
  if (state.screen === 'flight' && state.sim) {
    if (state.auto) guideAscent(state.sim);
    step(state.sim, dt);
    updateReadout();
  }
  render(dt);
  if (state.screen === 'flight') reviewProgress();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function placeOrbit(alt) {
  const sim = state.sim;
  const v = sim.vessels[0];
  const body = sim.system.earth;
  const ang = sim.launchAngle || 0.4;
  const r = body.radius + alt;
  const speed = Math.sqrt(body.mu / r);
  v.x = Math.cos(ang) * r;
  v.y = Math.sin(ang) * r;
  v.vx = -Math.sin(ang) * speed;
  v.vy = Math.cos(ang) * speed;
  v.angle = ang + Math.PI / 2;
  sim.input.throttle = 0;
  return v;
}

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot === 'builder') openBuilder(true);
else if (shot === 'launch' || shot === 'ascent' || shot === 'liftoff') {
  openBuilder(true);
  startFlight();
  const target = shot === 'ascent' ? 8 : shot === 'liftoff' ? 1.6 : 5;
  const sim = state.sim;
  for (let i = 0; i < target * 60; i++) {
    guideAscent(sim);
    step(sim, 1 / 60);
  }
  state.auto = false;
  state.tight = shot === 'ascent';
  sim.input.throttle = 1;
  updateReadout();
} else if (shot === 'map' || shot === 'orbit') {
  openBuilder(true);
  startFlight();
  placeOrbit(160000);
  state.screen = 'map';
  state.auto = false;
  updateReadout();
} else if (shot === 'planet') {
  openBuilder(true);
  startFlight();
  const ship = placeOrbit(220000);
  ship.angle += 0.7;
  state.auto = false;
  state.sim.input.throttle = 0;
  updateReadout();
} else if (shot === 'landing') {
  openBuilder(true);
  startFlight();
  const sim = state.sim;
  const v = sim.vessels[0];
  const body = sim.system.earth;
  const ang = sim.launchAngle || 0.4;
  const r = body.radius + 22;
  v.x = Math.cos(ang) * r;
  v.y = Math.sin(ang) * r;
  v.vx = -Math.cos(ang) * 3;
  v.vy = -Math.sin(ang) * 3;
  v.angle = ang;
  sim.input.throttle = 0.62;
  sim.commands.push('gear');
  for (let i = 0; i < 50; i++) step(sim, 1 / 60);
  state.auto = false;
  updateReadout();
} else showTitle();

window.__OF = { state, showTitle, openBuilder, startFlight };

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
}
