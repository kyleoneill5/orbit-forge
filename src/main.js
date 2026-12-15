import { makeBlueprint, BLUEPRINTS, blueprintUnlocked } from './rockets.js';
import { analyze, layout } from './build.js';
import { getPart, PARTS, partUnlocked, CATEGORIES } from './parts.js';
import { createSim, launch, step, vehicleReadout, localToWorld } from './sim.js';
import { guideAscent } from './guidance.js';
import { fmtMass, fmtDv, fmtDist, fmtSpeed } from './format.js';
import { fbm } from './noise.js';
import { loadSave, writeSave, applyOwner, SECRET_IDS, secretOpen } from './save.js';
import { MISSIONS, missionAvailable } from './missions.js';
import { sampleHeight } from './terrain.js';

const canvas = document.getElementById('view');
const ui = document.getElementById('ui');
const ctx = canvas.getContext('2d');
const stars = Array.from({ length: 180 }, () => ({
  x: Math.random(), y: Math.random(), z: 0.3 + Math.random() * 0.7, r: Math.random() < 0.08 ? 1.6 : 0.7,
}));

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
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  state.w = window.innerWidth;
  state.h = window.innerHeight;
  canvas.width = Math.floor(state.w * dpr);
  canvas.height = Math.floor(state.h * dpr);
  canvas.style.width = `${state.w}px`;
  canvas.style.height = `${state.h}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
resize();
window.addEventListener('resize', resize);

function worldToScreen(x, y) {
  return {
    x: (x - state.cam.x) * state.cam.zoom + state.w / 2,
    y: state.h / 2 - (y - state.cam.y) * state.cam.zoom,
  };
}

function fillStars() {
  ctx.fillStyle = '#070910';
  ctx.fillRect(0, 0, state.w, state.h);
  for (const s of stars) {
    const px = (s.x * state.w + state.t * s.z * 4) % state.w;
    const py = s.y * state.h;
    ctx.globalAlpha = 0.35 + s.z * 0.65;
    ctx.fillStyle = s.r > 1 ? '#fff6e8' : '#c9d7ee';
    ctx.fillRect(px, py, s.r, s.r);
  }
  ctx.globalAlpha = 1;
}

function drawPlanet(body, rot = 0) {
  const c = worldToScreen(0, 0);
  const R = body.radius * state.cam.zoom;
  if (R < 2) return;
  const atm = R * 1.045;
  const sky = ctx.createRadialGradient(c.x, c.y, R * 0.92, c.x, c.y, atm);
  sky.addColorStop(0, 'rgba(120,190,255,0)');
  sky.addColorStop(0.7, 'rgba(90,170,255,0.18)');
  sky.addColorStop(1, 'rgba(90,170,255,0)');
  ctx.fillStyle = sky;
  ctx.beginPath();
  ctx.arc(c.x, c.y, atm, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(c.x, c.y, R, 0, Math.PI * 2);
  ctx.clip();
  const g = ctx.createRadialGradient(c.x - R * 0.35, c.y - R * 0.35, R * 0.1, c.x, c.y, R);
  g.addColorStop(0, '#2f6dbe');
  g.addColorStop(0.55, '#1a4e86');
  g.addColorStop(1, '#0c2038');
  ctx.fillStyle = g;
  ctx.fillRect(c.x - R, c.y - R, R * 2, R * 2);
  // Continents along the visible disc, cheap and stable.
  ctx.globalAlpha = 0.9;
  for (let i = 0; i < 18; i++) {
    const a = rot + i * 0.7;
    const n = fbm(a * 1.7 + 2, 3);
    if (n < 0.48) continue;
    ctx.fillStyle = n > 0.62 ? '#2f8f4e' : '#246b3c';
    ctx.beginPath();
    ctx.ellipse(
      c.x + Math.cos(a) * R * 0.55,
      c.y + Math.sin(a * 0.8) * R * 0.35,
      R * (0.08 + n * 0.12),
      R * (0.05 + n * 0.08),
      a,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = '#e8f4ff';
  for (let i = 0; i < 7; i++) {
    ctx.beginPath();
    ctx.ellipse(c.x - R * 0.2 + i * 30, c.y - R * 0.15 + Math.sin(state.t + i) * 10, R * 0.18, R * 0.05, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(180,220,255,0.35)';
  ctx.lineWidth = Math.max(2, R * 0.01);
  ctx.beginPath();
  ctx.arc(c.x, c.y, R + 1, 0, Math.PI * 2);
  ctx.stroke();
}

function partColor(def) {
  if (def.shape?.includes('silver') || def.shape === 'tank-ship' || def.id?.includes('colossus')) return ['#d5dbe3', '#8b95a3'];
  if (def.plume === 'methalox') return ['#dfe6ee', '#9aa6b4'];
  if (def.category === 'Engines') return ['#d7dee6', '#5c6774'];
  if (def.shape === 'fairing' || def.shape === 'cone' || def.shape === 'shipnose') return ['#f4f7fb', '#b7c0cc'];
  if (def.shape === 'capsule' || def.shape === 'pod') return ['#d7fff4', '#1e7c86'];
  if (def.shape === 'grid' || def.shape === 'grid-h') return ['#e8eef6', '#9aa4b2'];
  if (def.shape === 'fin' || def.shape === 'leg') return ['#f0a07a', '#c45432'];
  if (def.id === 'tank-booster' || def.id === 'tank-upper' || def.shape === 'tank-aether') return ['#f7f8fb', '#c5ced8'];
  return ['#e4e9f0', '#9aa3b0'];
}

function drawBuildRocket(build, cx, cy, scale) {
  layout(build);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of build.parts) {
    const d = getPart(p.defId);
    minY = Math.min(minY, p.wy - d.h / 2);
    maxY = Math.max(maxY, p.wy + d.h / 2);
  }
  const midY = (minY + maxY) / 2;
  for (const p of [...build.parts].sort((a, b) => Math.abs(a.depth || 0) - Math.abs(b.depth || 0))) {
    const d = getPart(p.defId);
    const [hi, lo] = partColor(d);
    const x = cx + (p.wx + (p.depth || 0) * 0.15) * scale;
    const y = cy - (p.wy - midY) * scale;
    const w = Math.max(4, d.w * scale);
    const h = Math.max(4, d.h * scale);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-(p.wrot || 0));
    const grd = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    grd.addColorStop(0, lo);
    grd.addColorStop(0.42, '#ffffff');
    grd.addColorStop(1, lo);
    ctx.fillStyle = grd;
    ctx.strokeStyle = 'rgba(20,24,32,0.35)';
    ctx.lineWidth = 1;
    roundRect(-w / 2, -h / 2, w, h, Math.min(6, w * 0.2));
    ctx.fill();
    ctx.stroke();
    if (d.id === 'tank-booster' || d.id === 'tank-upper') {
      ctx.fillStyle = '#1c2430';
      ctx.fillRect(-w / 2, -h * 0.08, w, Math.max(2, h * 0.05));
    }
    if (d.engine) {
      const n = d.bells > 6 ? 9 : d.bells || 1;
      ctx.fillStyle = '#2c333c';
      for (let i = 0; i < Math.min(n, 9); i++) {
        const col = (i % 3) - 1;
        const row = Math.floor(i / 3);
        ctx.beginPath();
        ctx.moveTo(col * w * 0.22 - 2, h / 2 - 2);
        ctx.lineTo(col * w * 0.22 + 2, h / 2 - 2);
        ctx.lineTo(col * w * 0.22 + 4, h / 2 + 6 + row);
        ctx.lineTo(col * w * 0.22 - 4, h / 2 + 6 + row);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  const rr = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawVessel(v) {
  let m = 0; let cx = 0; let cy = 0;
  for (const p of v.parts) {
    if (p.gone) continue;
    const d = getPart(p.defId);
    const pm = d.dry + (p.fuel || 0);
    m += pm; cx += p.ox * pm; cy += p.oy * pm;
  }
  if (m <= 0) return;
  cx /= m; cy /= m;
  const throttle = state.sim.input.throttle || 0;
  if (throttle > 0.05) {
    for (const p of v.parts) {
      const d = getPart(p.defId);
      if (!d.engine || p.gone || p.stage > v.activated) continue;
      const w = localToWorld(p.ox - cx, p.oy - cy - d.h / 2, v.angle);
      const tip = worldToScreen(v.x + w.x, v.y + w.y);
      const len = 18 + throttle * 70;
      const grad = ctx.createLinearGradient(tip.x, tip.y, tip.x, tip.y + len);
      grad.addColorStop(0, 'rgba(255,250,240,0.95)');
      grad.addColorStop(0.35, 'rgba(255,150,50,0.8)');
      grad.addColorStop(1, 'rgba(255,80,20,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(tip.x - 6, tip.y);
      ctx.lineTo(tip.x + 6, tip.y);
      ctx.lineTo(tip.x + 16, tip.y + len);
      ctx.lineTo(tip.x - 16, tip.y + len);
      ctx.fill();
    }
  }
  for (const p of v.parts) {
    if (p.gone) continue;
    const d = getPart(p.defId);
    const wpos = localToWorld(p.ox - cx, p.oy - cy, v.angle);
    const s = worldToScreen(v.x + wpos.x, v.y + wpos.y);
    const pw = Math.max(3, d.w * state.cam.zoom);
    const ph = Math.max(3, d.h * state.cam.zoom);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(-(v.angle - Math.PI / 2));
    const [hi, lo] = partColor(d);
    const grd = ctx.createLinearGradient(-pw / 2, 0, pw / 2, 0);
    grd.addColorStop(0, lo);
    grd.addColorStop(0.45, hi);
    grd.addColorStop(1, lo);
    ctx.fillStyle = grd;
    roundRect(-pw / 2, -ph / 2, pw, ph, Math.min(4, pw * 0.2));
    ctx.fill();
    ctx.restore();
  }
}

function drawTitleScene() {
  fillStars();
  state.cam.x = 280000;
  state.cam.y = 180000;
  state.cam.zoom = state.h / 900000;
  const earth = { radius: 400000 };
  drawPlanet(earth, state.t * 0.05);
  // A small stack on the limb.
  const pad = worldToScreen(Math.cos(0.35) * 400000, Math.sin(0.35) * 400000);
  ctx.save();
  ctx.translate(pad.x, pad.y);
  ctx.rotate(-0.35);
  ctx.fillStyle = '#f4f7fb';
  ctx.fillRect(-3, -46, 6, 40);
  ctx.fillStyle = '#ffb15a';
  ctx.beginPath();
  ctx.moveTo(-4, -6); ctx.lineTo(4, -6); ctx.lineTo(8, 10); ctx.lineTo(-8, 10); ctx.fill();
  ctx.restore();
}

function drawBuilderScene() {
  fillStars();
  ctx.fillStyle = 'rgba(7,9,16,0.35)';
  ctx.fillRect(0, 0, state.w, state.h);
  if (!state.build) return;
  const stats = analyze(state.build);
  const scale = Math.min(8, (state.h * 0.62) / Math.max(30, stats.height));
  drawBuildRocket(state.build, state.w / 2, state.h * 0.46, scale);
  ctx.fillStyle = 'rgba(255,180,80,0.9)';
  ctx.font = '600 13px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(state.build.name, state.w / 2, state.h * 0.16);
}

function drawFlightScene() {
  const sim = state.sim;
  const v = sim.vessels[sim.active];
  const body = sim.system[v.soi];
  const alt = Math.hypot(v.x, v.y) - body.radius;
  state.cam.x = v.x;
  state.cam.y = v.y;
  const view = 260 + Math.max(0, alt) * 0.28;
  state.cam.zoom = state.w / view;
  fillStars();
  const horizonPx = body.radius * state.cam.zoom;
  if (horizonPx < state.w * 6) drawPlanet(body, state.t * 0.02);
  else drawCloseGround(body, v);
  drawVessel(v);
}

function drawCloseGround(body, v) {
  const radial = Math.atan2(v.y, v.x);
  const steps = 28;
  const span = (state.w / state.cam.zoom) / body.radius;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const a = radial - span + (2 * span * i) / steps;
    const h = sampleHeight(body.terrain, a);
    const ground = body.radius + (body.ocean && h < 0 ? 0 : Math.max(0, h));
    const p = worldToScreen(Math.cos(a) * ground, Math.sin(a) * ground);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.lineTo(state.w + 40, state.h + 40);
  ctx.lineTo(-40, state.h + 40);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, state.h * 0.45, 0, state.h);
  g.addColorStop(0, '#1d4e86');
  g.addColorStop(0.25, '#1a6b45');
  g.addColorStop(1, '#0d2a22');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(190, 230, 255, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function render() {
  if (state.screen === 'title') drawTitleScene();
  else if (state.screen === 'builder') drawBuilderScene();
  else if (state.screen === 'flight') drawFlightScene();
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
  const moon = el('button', { class: 'sky-moon', 'data-action': 'moon', 'aria-label': 'Moon' });
  moon.addEventListener('click', () => { state.moonTaps += 1; moon.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 280 }); });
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
  ui.append(moon, wrap, actions);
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
  for (const part of PARTS.filter((p) => partUnlocked(p, gate)).slice(0, 18)) {
    chips.append(el('button', { class: 'part-chip', html: `${part.name}<small>${part.category}</small>` }));
  }
  void CATEGORIES;
  void BLUEPRINTS;
  void blueprintUnlocked;
  bottom.append(chips, row);
  ui.append(top, bottom);
}

function startFlight() {
  state.screen = 'flight';
  state.sim = createSim({ cinematics: false });
  launch(state.sim, state.build || makeBlueprint('aether'), 'meridian');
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
  const back = el('button', { class: 'ghost', html: 'Hold', style: 'position:absolute;left:16px;top:64px' });
  back.addEventListener('click', () => { state.auto = !state.auto; });
  ui.append(top, bottom);
}

function updateReadout() {
  const node = document.getElementById('readout');
  if (!node || !state.sim) return;
  const r = vehicleReadout(state.sim);
  if (!r) return;
  node.innerHTML = `<div><b>${fmtDist(r.alt)}</b><span>Alt</span></div>
    <div><b>${fmtSpeed(r.speed)}</b><span>Speed</span></div>
    <div><b>${Number.isFinite(r.apo) && r.apo > 0 && r.apo < 5e7 ? fmtDist(r.apo) : 'Ballistic'}</b><span>Apo</span></div>
    <div><b>${Math.round((state.sim.input.throttle || 0) * 100)}%</b><span>Throttle</span></div>`;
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
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot === 'builder') openBuilder(true);
else if (shot === 'launch' || shot === 'ascent') {
  openBuilder(true);
  startFlight();
  const target = shot === 'ascent' ? 38 : 6;
  const sim = state.sim;
  for (let i = 0; i < target * 60; i++) {
    guideAscent(sim);
    step(sim, 1 / 60);
  }
  state.auto = shot === 'ascent';
  updateReadout();
} else showTitle();

window.__OF = { state, showTitle, openBuilder, startFlight };
