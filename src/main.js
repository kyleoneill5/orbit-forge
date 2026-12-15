import { makeBlueprint } from './rockets.js';
import { analyze, layout } from './build.js';
import { getPart } from './parts.js';
import { createSim, launch, step, vehicleReadout, localToWorld } from './sim.js';
import { guideAscent } from './guidance.js';
import { fmtMass, fmtDv, fmtDist, fmtSpeed } from './format.js';
import { fbm } from './noise.js';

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
  const view = 220 + Math.max(0, alt) * 0.22;
  state.cam.zoom = state.w / view;
  fillStars();
  drawPlanet(body, state.t * 0.02);
  // Pad slab near the launch angle.
  const ang = sim.launchAngle || 0.35;
  const pr = body.radius + 20;
  const a = worldToScreen(Math.cos(ang - 0.01) * pr, Math.sin(ang - 0.01) * pr);
  const b = worldToScreen(Math.cos(ang + 0.01) * pr, Math.sin(ang + 0.01) * pr);
  ctx.strokeStyle = '#c9d2de';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  drawVessel(v);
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
  add('Career', false, () => openBuilder(false));
  add('Hangar', false, () => openBuilder(true));
  ui.append(moon, wrap, actions);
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
  for (const name of ['Gale Nonet', 'Booster tank', 'Grid fin', 'Vacuum bell', 'Fairing']) {
    chips.append(el('button', { class: 'part-chip', html: `${name}<small>Fleet</small>` }));
  }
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
