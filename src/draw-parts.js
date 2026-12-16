/**
 * Canvas 2D drawing for every part, engine bell cluster and exhaust plume.
 * All functions draw in a part-local frame: metres, origin at the part centre, +y towards the nose.
 */
import { getPart } from './parts.js';

const TAU = Math.PI * 2;

export function rgb(c, a = 1) {
  return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a + ')';
}
function mul(c, k, add = 0) {
  return [Math.min(255, c[0] * k + add), Math.min(255, c[1] * k + add), Math.min(255, c[2] * k + add)];
}
function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/** Horizontal cylinder shading: light from the upper left, soft specular, dark limbs. */
export function cylGrad(ctx, w, base, spec = 0.12, metal = false) {
  const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  g.addColorStop(0, rgb(mul(base, 0.3)));
  g.addColorStop(0.08, rgb(mul(base, 0.6)));
  g.addColorStop(0.24, rgb(mul(base, 0.95, 255 * spec * 0.5)));
  g.addColorStop(0.33, rgb(mul(base, 1.05, 255 * spec)));
  g.addColorStop(0.42, rgb(mul(base, 0.98, 255 * spec * 0.4)));
  if (metal) {
    g.addColorStop(0.58, rgb(mul(base, 0.74)));
    g.addColorStop(0.68, rgb(mul(base, 0.88, 10)));
    g.addColorStop(0.8, rgb(mul(base, 0.62)));
  } else {
    g.addColorStop(0.65, rgb(mul(base, 0.8)));
    g.addColorStop(0.82, rgb(mul(base, 0.6)));
  }
  g.addColorStop(0.94, rgb(mul(base, 0.4)));
  g.addColorStop(1, rgb(mul(base, 0.24)));
  return g;
}

function shade(ctx, w, alpha = 1) {
  // Overlay limb darkening for already filled shapes.
  const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  g.addColorStop(0, 'rgba(0,0,0,' + 0.55 * alpha + ')');
  g.addColorStop(0.2, 'rgba(0,0,0,0)');
  g.addColorStop(0.32, 'rgba(255,255,255,' + 0.12 * alpha + ')');
  g.addColorStop(0.45, 'rgba(0,0,0,0)');
  g.addColorStop(0.8, 'rgba(0,0,0,' + 0.3 * alpha + ')');
  g.addColorStop(1, 'rgba(0,0,0,' + 0.65 * alpha + ')');
  return g;
}

function rect(ctx, x, y, w, h, fill) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
}

function lines(ctx, w, y0, y1, step, alpha, color = '0,0,0') {
  ctx.fillStyle = 'rgba(' + color + ',' + alpha + ')';
  const lw = Math.max(0.03, step * 0.012);
  for (let y = y0 + step; y < y1 - step * 0.3; y += step) ctx.fillRect(-w / 2, y, w, lw);
}

function ogivePath(ctx, w, y0, y1, bluntK = 0.12) {
  // Tangent ogive from the base (y0) to the tip (y1).
  const h = y1 - y0;
  ctx.beginPath();
  ctx.moveTo(-w / 2, y0);
  ctx.bezierCurveTo(-w / 2, y0 + h * 0.55, -w * 0.28, y1 - h * bluntK * 0.3, -w * bluntK * 0.5, y1 - h * 0.012);
  ctx.quadraticCurveTo(0, y1 + h * 0.004, w * bluntK * 0.5, y1 - h * 0.012);
  ctx.bezierCurveTo(w * 0.28, y1 - h * bluntK * 0.3, w / 2, y0 + h * 0.55, w / 2, y0);
  ctx.closePath();
}

let tileCache = null;
function tilePattern(ctx) {
  if (tileCache) return ctx.createPattern(tileCache, 'repeat');
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#0b0c0e';
  g.fillRect(0, 0, 64, 64);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const off = row % 2 ? 4 : 0;
      const v = 18 + hash(row * 17 + col * 3) * 14;
      g.fillStyle = 'rgb(' + v + ',' + (v + 1) + ',' + (v + 3) + ')';
      g.beginPath();
      const x = col * 8 + off;
      const y = row * 8;
      g.moveTo(x + 4, y + 0.6); g.lineTo(x + 7.4, y + 2.3); g.lineTo(x + 7.4, y + 6); g.lineTo(x + 4, y + 7.6);
      g.lineTo(x + 0.6, y + 6); g.lineTo(x + 0.6, y + 2.3); g.closePath(); g.fill();
    }
  }
  tileCache = c;
  return ctx.createPattern(c, 'repeat');
}

const tileSheets = new Map();
/**
 * Heat-shield tile sheet for the windward half of a cylinder of width w and height h:
 * staggered hexagonal tiles about 0.5 m across, laid out at equal steps of arc so the
 * columns foreshorten towards the limb the way real tiles do on a round hull.
 */
function tileSheet(w, h) {
  const key = w.toFixed(2) + 'x' + h.toFixed(2);
  if (tileSheets.has(key)) return tileSheets.get(key);
  const ppm = Math.max(10, Math.min(28, 2048 / Math.max(h, w)));
  const c = document.createElement('canvas');
  const W = Math.ceil((w / 2) * ppm) + 2;
  const H = Math.ceil(h * ppm) + 2;
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#08090b';
  g.fillRect(0, 0, W, H);
  const R = w / 2;
  const tile = 0.5;
  const cols = Math.max(4, Math.round((Math.PI / 2) * R / tile));
  const rows = Math.ceil(h / (tile * 0.86));
  const xAt = (th) => (R + R * Math.sin(th)) * ppm; // th from -pi/2 (limb) to 0 (centre line)
  for (let r = 0; r < rows; r++) {
    const y0 = H - (r + 1) * tile * 0.86 * ppm;
    const y1 = y0 + tile * 0.86 * ppm;
    const off = r % 2 ? 0.5 : 0;
    for (let k = -1; k < cols + 1; k++) {
      const ta = -Math.PI / 2 + ((k + off) / cols) * (Math.PI / 2);
      const tb = -Math.PI / 2 + ((k + off + 1) / cols) * (Math.PI / 2);
      if (ta >= 0) continue;
      const xa = xAt(Math.max(-Math.PI / 2, ta));
      const xb = xAt(Math.min(0, tb));
      if (xb - xa < 0.4) continue;
      const v = 20 + hash(r * 131 + k * 17) * 16 + (hash(r * 7 + k * 59) > 0.97 ? 22 : 0); // a few replaced, lighter tiles
      g.fillStyle = 'rgb(' + v + ',' + (v + 1) + ',' + (v + 4) + ')';
      const gap = Math.max(0.6, ppm * 0.025);
      const mx = (xa + xb) / 2;
      const hw = (xb - xa) / 2 - gap / 2;
      const hy = (y1 - y0) / 2 - gap / 2;
      const cy = (y0 + y1) / 2;
      // Hexagon with flat sides left/right, pointy top/bottom (interlocks with the staggered row).
      g.beginPath();
      g.moveTo(mx, cy - hy * 1.18);
      g.lineTo(mx + hw, cy - hy * 0.55);
      g.lineTo(mx + hw, cy + hy * 0.55);
      g.lineTo(mx, cy + hy * 1.18);
      g.lineTo(mx - hw, cy + hy * 0.55);
      g.lineTo(mx - hw, cy - hy * 0.55);
      g.closePath();
      g.fill();
    }
  }
  // Soft sheen down the middle of each tile column band.
  const sh = g.createLinearGradient(0, 0, W, 0);
  sh.addColorStop(0, 'rgba(0,0,0,0.35)');
  sh.addColorStop(0.55, 'rgba(255,255,255,0.05)');
  sh.addColorStop(1, 'rgba(0,0,0,0.1)');
  g.fillStyle = sh; g.fillRect(0, 0, W, H);
  const out = { c, ppm };
  tileSheets.set(key, out);
  return out;
}

function tiles(ctx, w, clipFn, x0, x1, y0, y1) {
  ctx.save();
  clipFn();
  ctx.clip();
  const h = y1 - y0;
  const sheet = tileSheet(w, h);
  // The tiled half ends on a sharp, slightly toothed line just past the centre.
  ctx.beginPath();
  ctx.rect(x0, y0, x1 - x0, h);
  ctx.clip();
  ctx.save();
  ctx.translate(-w / 2, y1);
  ctx.scale(1 / sheet.ppm, -1 / sheet.ppm);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(sheet.c, 0, 0);
  ctx.restore();
  ctx.fillStyle = shade(ctx, w, 0.55);
  ctx.fillRect(x0, y0, x1 - x0, h);
  ctx.restore();
}

// —— Engine bells ——

const BELL_STYLES = {
  merlin: { base: [64, 62, 60], lip: [40, 38, 36], heat: [255, 120, 40] },
  merlinVac: { base: [46, 44, 46], lip: [30, 28, 28], heat: [255, 110, 30], glowBell: true },
  raptor: { base: [168, 158, 146], lip: [70, 64, 58], heat: [255, 150, 90] },
  raptorVac: { base: [120, 112, 104], lip: [56, 52, 48], heat: [255, 120, 60], glowBell: true },
  small: { base: [120, 108, 92], lip: [60, 52, 44], heat: [255, 140, 60] },
  f1: { base: [44, 42, 40], lip: [26, 25, 24], heat: [255, 140, 60] },
  j2: { base: [70, 68, 66], lip: [40, 38, 36], heat: [200, 170, 255] },
  solid: { base: [70, 70, 74], lip: [40, 40, 44], heat: [255, 160, 80] },
  ion: { base: [150, 154, 160], lip: [80, 84, 90], heat: [120, 170, 255] },
  nuclear: { base: [90, 92, 96], lip: [50, 50, 54], heat: [255, 170, 120], glowBell: true },
  fusion: { base: [40, 40, 52], lip: [180, 180, 255], heat: [200, 190, 255] },
};

/** Layout of the bells for an engine part in its local frame (bell exits at the bottom). */
export function bellLayout(d, p) {
  const h = d.h;
  const out = [];
  const n = p?.bells || d.bells || 1;
  const active = p?.activeBells ?? n;
  const push = (x, z, ew, len, style, rank) => out.push({ x, z, ew, len, style, rank, y: -h / 2 });
  if (d.shape === 'nonet') {
    push(0, 0, 0.92, h * 0.6, 'merlin', 0);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + 0.39;
      push(Math.cos(a) * 1.32, Math.sin(a), 0.92, h * 0.6, 'merlin', k % 3 === 0 ? 1 : 2);
    }
  } else if (d.shape === 'f1five' || d.shape === 'j2five') {
    // Four outboard engines on a cross (two seen edge-on at the sides, two front and back) and a fixed centre engine.
    const f1 = d.shape === 'f1five';
    const ew = f1 ? 3.7 : 2.0; const len = h * (f1 ? 0.78 : 0.8); const r = f1 ? 3.0 : 2.9;
    const st = f1 ? 'f1' : 'j2';
    push(-r, 0, ew, len, st, 0); push(r, 0, ew, len, st, 0);
    push(-r * 0.12, -1, ew, len, st, 0); push(r * 0.12, 1, ew, len, st, 0);
    push(0, 0.2, ew, len, st, 1);
    out[4].fixed = true;
  } else if (d.shape === 'crown') {
    for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU + 0.3; push(Math.cos(a) * 0.85, Math.sin(a), 1.3, h * 0.62, 'raptor', 0); }
    for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU + 0.1; push(Math.cos(a) * 2.35, Math.sin(a), 1.3, h * 0.62, 'raptor', 1); }
    for (let k = 0; k < 20; k++) { const a = (k / 20) * TAU; push(Math.cos(a) * 3.75, Math.sin(a), 1.3, h * 0.55, 'raptor', 2); }
  } else if (d.shape === 'triad') {
    for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU + 0.5; push(Math.cos(a) * 1.0, Math.sin(a), 1.3, h * 0.66, 'raptor', 0); }
  } else if (d.shape === 'shipeng') {
    for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU + 0.5; push(Math.cos(a) * 0.95, Math.sin(a), 1.3, h * 0.42, 'raptor', 0); }
    for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU + 1.55; push(Math.cos(a) * 3.0, Math.sin(a), 2.3, h * 0.78, 'raptorVac', 1); }
  } else if (p && n > 1) {
    // Ring Merlin cluster of seven.
    push(0, 0, d.w * 0.4, h * 0.6, 'merlin', 0);
    for (let k = 0; k < n - 1; k++) { const a = (k / (n - 1)) * TAU; push(Math.cos(a) * d.w * 0.34, Math.sin(a), d.w * 0.36, h * 0.58, 'merlin', 1); }
  } else {
    let style = 'small';
    if (d.plume === 'methalox') style = d.id.includes('vac') ? 'raptorVac' : 'raptor';
    else if (d.plume === 'kerolox') style = d.id.includes('vac') || d.id === 'engine-needle' ? 'merlinVac' : (d.w > 1.1 ? 'merlin' : 'small');
    else if (d.plume === 'solid') style = 'solid';
    else if (d.plume === 'ion') style = 'ion';
    else if (d.plume === 'nuclear') style = 'nuclear';
    else if (d.plume === 'fusion') style = 'fusion';
    const vac = style.endsWith('Vac') || style === 'nuclear';
    const ew = d.shape === 'solid' ? d.w * 0.72 : d.w * (vac ? 0.96 : 0.82);
    const len = d.shape === 'solid' ? Math.min(2.2, d.h * 0.18) : h * (vac ? 0.8 : 0.66);
    push(0, 0, ew, len, style, 0);
  }
  // Light the inner engines first when a cluster runs a reduced preset.
  const order = out.map((b, i) => i).sort((a, b) => out[a].rank - out[b].rank);
  order.forEach((idx, k) => { out[idx].lit = k < active; });
  return out;
}

function drawBell(ctx, b, gim, firing, t) {
  const st = BELL_STYLES[b.style] || BELL_STYLES.small;
  const depth = 0.62 + 0.38 * ((b.z + 1) / 2);
  const ew = b.ew;
  const len = b.len;
  const tw = ew * 0.34;
  ctx.save();
  ctx.translate(b.x, b.y + len);
  ctx.rotate(gim);
  // Powerhead and plumbing above the throat.
  const ph = len * 0.34;
  ctx.fillStyle = cylGrad(ctx, tw * 1.5, mul([62, 60, 58], depth), 0.08, true);
  ctx.fillRect(-tw * 0.75, 0, tw * 1.5, ph);
  ctx.fillStyle = rgb(mul([150, 120, 70], depth * 0.8));
  ctx.fillRect(-tw * 0.9, ph * 0.35, tw * 0.3, ph * 0.5);
  ctx.fillRect(tw * 0.55, ph * 0.2, tw * 0.28, ph * 0.6);
  // Bell.
  ctx.beginPath();
  ctx.moveTo(-tw / 2, 0);
  ctx.bezierCurveTo(-tw / 2, -len * 0.3, -ew / 2, -len * 0.55, -ew / 2, -len);
  ctx.lineTo(ew / 2, -len);
  ctx.bezierCurveTo(ew / 2, -len * 0.55, tw / 2, -len * 0.3, tw / 2, 0);
  ctx.closePath();
  ctx.fillStyle = cylGrad(ctx, ew, mul(st.base, depth), b.style.startsWith('raptor') ? 0.2 : 0.07, true);
  ctx.fill();
  // Regen tubes / bands.
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = len * 0.012;
  for (let k = 1; k < 4; k++) {
    const y = -len * (k / 4);
    const wk = tw + (ew - tw) * Math.pow(k / 4, 0.8);
    ctx.beginPath(); ctx.moveTo(-wk / 2, y); ctx.lineTo(wk / 2, y); ctx.stroke();
  }
  if (firing > 0.01) {
    // Heat glow on the nozzle extension.
    const hg = ctx.createLinearGradient(0, -len * 0.25, 0, -len);
    const heat = st.glowBell ? 0.85 : 0.35;
    hg.addColorStop(0, 'rgba(255,90,20,0)');
    hg.addColorStop(0.6, rgb(st.heat, 0.25 * heat * firing));
    hg.addColorStop(1, rgb([255, 200, 120], 0.6 * heat * firing));
    ctx.fillStyle = hg;
    ctx.fill();
  }
  // Lip and exit plane.
  ctx.fillStyle = rgb(mul(st.lip, depth));
  ctx.fillRect(-ew / 2 - ew * 0.02, -len - ew * 0.03, ew * 1.04, ew * 0.05);
  if (firing > 0.01) {
    const eg = ctx.createRadialGradient(0, -len, 0, 0, -len, ew * 0.55);
    eg.addColorStop(0, 'rgba(255,255,245,' + Math.min(1, 0.95 * firing + 0.1) + ')');
    eg.addColorStop(0.55, 'rgba(255,230,170,' + 0.7 * firing + ')');
    eg.addColorStop(1, 'rgba(255,140,40,0)');
    ctx.fillStyle = eg;
    ctx.beginPath();
    ctx.ellipse(0, -len, ew * 0.5, ew * 0.12, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/** Draw the engine part body and its bells. Returns bell list with world-ish gimbal for the plume pass. */
export function drawEngine(ctx, d, p, info) {
  const bells = bellLayout(d, p);
  const gim = p.gimNow || 0;
  const firing = p.thrNow || 0;
  const h = d.h;
  const cluster = bells.length > 1;
  if (d.shape === 'solid') {
    // Strap-on solid motor: long casing, nose, nozzle.
    ctx.fillStyle = cylGrad(ctx, d.w, [228, 228, 224], 0.1);
    ctx.fillRect(-d.w / 2, -h / 2 + 2, d.w, h - 2 - d.w * 0.8);
    ogivePath(ctx, d.w, h / 2 - d.w * 0.8, h / 2, 0.2);
    ctx.fill();
    lines(ctx, d.w, -h / 2 + 2, h / 2 - d.w, h / 6, 0.22);
    ctx.fillStyle = 'rgba(20,20,22,0.85)';
    ctx.fillRect(-d.w / 2, -h / 2 + 2, d.w, 0.25);
  } else if (d.shape === 'spike') {
    // Linear aerospike: a ramp with a flat base.
    const g = ctx.createLinearGradient(-d.w / 2, 0, d.w / 2, 0);
    g.addColorStop(0, '#2a2b2e'); g.addColorStop(0.35, '#8c8a86'); g.addColorStop(0.5, '#b5b0a8'); g.addColorStop(1, '#2a2a2c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-d.w / 2, h / 2); ctx.lineTo(d.w / 2, h / 2);
    ctx.quadraticCurveTo(d.w * 0.3, 0, d.w * 0.2, -h / 2);
    ctx.lineTo(-d.w * 0.2, -h / 2);
    ctx.quadraticCurveTo(-d.w * 0.3, 0, -d.w / 2, h / 2);
    ctx.fill();
    if (firing > 0.01) {
      ctx.fillStyle = 'rgba(255,220,200,' + 0.6 * firing + ')';
      ctx.fillRect(-d.w * 0.48, h * 0.2, d.w * 0.06, h * 0.25);
      ctx.fillRect(d.w * 0.42, h * 0.2, d.w * 0.06, h * 0.25);
    }
    return [{ x: 0, y: -h / 2, ew: d.w * 0.5, len: 0, lit: true, z: 1, style: 'spike' }];
  } else {
    // Thrust structure / skirt.
    const skirtH = cluster ? h * 0.36 : h * 0.3;
    const top = h / 2;
    if (cluster) {
      ctx.fillStyle = cylGrad(ctx, d.w, d.shape === 'nonet' ? [52, 52, 54] : [150, 150, 152], 0.1, d.shape !== 'nonet');
      ctx.fillRect(-d.w / 2, top - skirtH, d.w, skirtH);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(-d.w / 2, top - skirtH, d.w, skirtH * 0.12);
      if (d.shape === 'f1five') {
        // White thrust structure, black lower band, and the four conical engine fairings.
        ctx.fillStyle = cylGrad(ctx, d.w, [232, 232, 228], 0.12);
        ctx.fillRect(-d.w / 2, top - skirtH, d.w, skirtH);
        rect(ctx, -d.w / 2, top - skirtH, d.w, skirtH * 0.35, 'rgba(18,18,20,0.92)');
        for (const sx of [-1, 1]) {
          ctx.beginPath();
          const x0 = sx * (d.w / 2 - 0.2);
          ctx.moveTo(x0 - sx * 0.0, top); ctx.lineTo(x0 + sx * 0.9, top - skirtH * 0.2);
          ctx.lineTo(x0 + sx * 0.9, -h / 2 + h * 0.18); ctx.lineTo(x0 - sx * 1.4, -h / 2 + h * 0.18); ctx.closePath();
          ctx.fillStyle = cylGrad(ctx, 2.3, [236, 236, 232], 0.2);
          ctx.fill();
          rect(ctx, Math.min(x0 + sx * 0.9, x0 - sx * 1.4), -h / 2 + h * 0.18, 2.3, 0.25, 'rgba(20,20,22,0.9)');
        }
      }
      if (d.shape === 'j2five') {
        ctx.fillStyle = cylGrad(ctx, d.w, [90, 92, 96], 0.1, true);
        ctx.fillRect(-d.w * 0.42, top - skirtH, d.w * 0.84, skirtH);
      }
      if (d.shape === 'nonet') {
        // Octaweb heat shield with the engine cut-outs.
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        for (let k = 0; k < 5; k++) ctx.fillRect(-d.w / 2 + (k + 0.5) * d.w / 5 - 0.05, top - skirtH, 0.1, skirtH * 0.7);
      }
    } else if (d.shape === 'engine' || d.shape === 'nuclear' || d.shape === 'fusion') {
      ctx.fillStyle = cylGrad(ctx, d.w * 0.55, [70, 70, 72], 0.06, true);
      ctx.fillRect(-d.w * 0.275, top - skirtH, d.w * 0.55, skirtH);
    }
  }
  // Back bells first.
  const sorted = [...bells].sort((a, b) => a.z - b.z);
  for (const b of sorted) {
    if (d.shape === 'solid') {
      ctx.save();
      ctx.translate(0, -h / 2 + 2);
      ctx.rotate(gim);
      ctx.fillStyle = cylGrad(ctx, b.ew, [70, 70, 74], 0.1, true);
      ctx.beginPath();
      ctx.moveTo(-b.ew * 0.3, 0); ctx.lineTo(-b.ew / 2, -2); ctx.lineTo(b.ew / 2, -2); ctx.lineTo(b.ew * 0.3, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
      b.y = -h / 2;
      b.len = 2;
      continue;
    }
    drawBell(ctx, b, b.fixed ? 0 : gim, b.lit ? firing : 0, info.t);
  }
  return bells;
}

// —— Plumes ——

const PLUME = {
  kerolox: { core: [255, 250, 232], mid: [255, 196, 96], outer: [255, 118, 34], vac: [255, 170, 90], diam: [255, 250, 210] },
  methalox: { core: [240, 238, 255], mid: [255, 200, 140], outer: [255, 130, 70], vac: [150, 140, 255], diam: [255, 230, 255] },
  hydrolox: { core: [235, 245, 255], mid: [190, 210, 255], outer: [140, 160, 255], vac: [160, 180, 255], diam: [255, 200, 240] },
  hypergolic: { core: [255, 236, 214], mid: [255, 168, 110], outer: [235, 110, 80], vac: [255, 190, 150], diam: [255, 230, 200] },
  solid: { core: [255, 252, 240], mid: [255, 220, 150], outer: [255, 150, 60], vac: [255, 200, 120], diam: [255, 255, 230] },
  hypergol: { core: [255, 230, 210], mid: [255, 160, 110], outer: [240, 100, 80], vac: [255, 150, 120], diam: [255, 220, 200] },
  ion: { core: [210, 235, 255], mid: [90, 150, 255], outer: [40, 80, 255], vac: [80, 140, 255], diam: [180, 220, 255] },
  nuclear: { core: [255, 235, 245], mid: [255, 160, 200], outer: [200, 120, 255], vac: [220, 160, 255], diam: [255, 200, 240] },
  fusion: { core: [255, 255, 255], mid: [220, 210, 255], outer: [160, 120, 255], vac: [190, 160, 255], diam: [255, 255, 255] },
  spike: { core: [235, 245, 255], mid: [200, 215, 255], outer: [160, 170, 255], vac: [170, 190, 255], diam: [255, 210, 240] },
};

/**
 * Exhaust plume for one nozzle. Origin at the nozzle exit, plume grows along -y.
 * atm: 1 at sea level, 0 in vacuum. Uses additive blending ('lighter') set by the caller.
 */
export function drawPlume(ctx, ew, type, thr, atm, t, seed, opts = {}) {
  if (thr <= 0.005) return;
  const c = PLUME[type] || PLUME.kerolox;
  const vac = 1 - atm;
  const flick = 0.92 + 0.08 * Math.sin(t * 61 + seed * 13) + 0.05 * Math.sin(t * 23.7 + seed * 5);
  const k = opts.scale || 1;
  const thrK = 0.45 + 0.55 * thr;
  let L = ew * (8 + 9 * thr) * (1 + vac * 2.2) * flick * k;
  let wEnd = ew * (1.25 + Math.pow(vac, 1.6) * 6.5 + atm * 0.45);
  if (type === 'ion') { L = ew * 9 * k; wEnd = ew * 0.9; }
  if (type === 'fusion') { L = ew * 40 * k; wEnd = ew * 1.3; }
  if (type === 'solid') { L *= 1.25; wEnd *= 1.1; }
  const alphaK = opts.alpha ?? 1;
  // Envelope opacity: clustered bells share one merged column, so their own envelopes stay thin
  // (additive blending of nine full envelopes would burn the whole plume to flat white).
  const envK = alphaK * (opts.env ?? 1);
  const warm = type === 'methalox' ? Math.min(1, atm * 1.6) : 1;
  const blend = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  const mid = type === 'methalox' ? blend(c.vac, c.mid, warm) : blend(c.vac, c.mid, Math.min(1, atm + 0.35));
  const outer = blend(c.vac, c.outer, Math.min(1, atm + 0.2));

  const shape = (wa, wb, len, bulge) => {
    ctx.beginPath();
    ctx.moveTo(-wa / 2, 0);
    ctx.bezierCurveTo(-wa / 2 - (wb - wa) * bulge, -len * 0.25, -wb / 2, -len * 0.7, -wb * 0.18, -len);
    ctx.quadraticCurveTo(0, -len * 1.03, wb * 0.18, -len);
    ctx.bezierCurveTo(wb / 2, -len * 0.7, wa / 2 + (wb - wa) * bulge, -len * 0.25, wa / 2, 0);
    ctx.closePath();
  };

  // Vacuum balloon: a broad, faint, glowing envelope.
  if (vac > 0.25 && type !== 'ion' && type !== 'fusion') {
    const bw = ew * (2 + vac * 9);
    const bl = L * 1.05;
    const g = ctx.createRadialGradient(0, -ew * 0.3, ew * 0.2, 0, -bl * 0.35, bl * 0.75);
    g.addColorStop(0, rgb(mid, 0.22 * vac * thrK * envK));
    g.addColorStop(0.5, rgb(outer, 0.07 * vac * thrK * envK));
    g.addColorStop(1, rgb(outer, 0));
    ctx.fillStyle = g;
    shape(ew * 1.05, bw, bl, 0.9);
    ctx.fill();
  }

  // Outer flame envelope. In thick air it is painted (not added) so it reads as orange flame against
  // a blue sky instead of washing out to pink-white; in vacuum it is a faint additive glow.
  const prevOp = ctx.globalCompositeOperation;
  const painted = atm > 0.25 && type !== 'ion' && type !== 'fusion';
  if (painted) ctx.globalCompositeOperation = 'source-over';
  const envA = painted ? 0.62 : 0.75 - vac * 0.4;
  let g = ctx.createLinearGradient(0, 0, 0, -L);
  g.addColorStop(0, rgb(mid, envA * envK * thrK));
  g.addColorStop(0.18, rgb(outer, envA * 0.7 * envK * thrK));
  g.addColorStop(0.55, rgb(outer, envA * 0.28 * envK * thrK));
  g.addColorStop(1, rgb(outer, 0));
  ctx.fillStyle = g;
  shape(ew * 0.98, wEnd, L, 0.35);
  ctx.fill();
  ctx.globalCompositeOperation = prevOp;

  // Inner flame.
  const L2 = L * (0.62 - vac * 0.3);
  const inK = 1 - vac * 0.55; // vacuum exhaust is thin and translucent, not a solid white cone
  g = ctx.createLinearGradient(0, 0, 0, -L2);
  g.addColorStop(0, rgb(c.core, 0.95 * Math.min(1, envK * 1.6) * (1 - vac * 0.35)));
  g.addColorStop(0.25, rgb(mid, 0.7 * envK * thrK * inK));
  g.addColorStop(0.7, rgb(outer, 0.25 * envK * thrK * inK));
  g.addColorStop(1, rgb(outer, 0));
  ctx.fillStyle = g;
  shape(ew * 0.8, ew * (0.55 + vac * 2.2), L2, 0.2);
  ctx.fill();

  // White-hot core cone.
  const L3 = ew * (1.5 + thr * 0.9) * (1 + vac * 0.15);
  g = ctx.createLinearGradient(0, 0, 0, -L3);
  g.addColorStop(0, rgb([255, 255, 255], 1 * alphaK));
  g.addColorStop(0.4, rgb(c.core, 0.85 * alphaK));
  g.addColorStop(1, rgb(c.core, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-ew * 0.42, 0);
  ctx.quadraticCurveTo(-ew * 0.3, -L3 * 0.6, 0, -L3);
  ctx.quadraticCurveTo(ew * 0.3, -L3 * 0.6, ew * 0.42, 0);
  ctx.closePath();
  ctx.fill();

  // Shock diamonds in thick air.
  if (atm > 0.12 && type !== 'ion' && type !== 'fusion' && opts.diamonds !== false) {
    const n = 5;
    const spacing = ew * (1.05 + vac * 1.6);
    for (let i = 1; i <= n; i++) {
      const y = -ew * 0.55 - i * spacing;
      const s = ew * 0.36 * (1 - i * 0.11);
      const a = Math.min(1, atm * 1.3) * (1 - i / (n + 1.5)) * thrK * alphaK;
      const dg = ctx.createRadialGradient(0, y, 0, 0, y, s * 1.6);
      dg.addColorStop(0, rgb([255, 255, 250], 0.95 * a));
      dg.addColorStop(0.35, rgb(c.diam, 0.6 * a));
      dg.addColorStop(1, rgb(c.diam, 0));
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.moveTo(0, y + s * 1.25);
      ctx.lineTo(s * 0.7, y);
      ctx.lineTo(0, y - s * 1.25);
      ctx.lineTo(-s * 0.7, y);
      ctx.closePath();
      ctx.fill();
    }
  }
  return L;
}

/** Soft glow that the flame throws on everything around the nozzle. */
export function drawGlow(ctx, x, y, r, col, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgb(col, a));
  g.addColorStop(0.4, rgb(col, a * 0.35));
  g.addColorStop(1, rgb(col, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

// —— Bodies ——

const WHITE = [236, 238, 240];
const STEEL = [196, 201, 206];
const CARBON = [30, 31, 34];

function tankBody(ctx, d, info, base, metal) {
  const w = d.w;
  const h = d.h;
  ctx.fillStyle = cylGrad(ctx, w, base, metal ? 0.22 : 0.14, metal);
  ctx.fillRect(-w / 2, -h / 2, w, h);
}

export function drawPart(ctx, p, d, info) {
  const w = d.w;
  const h = d.h;
  const s = d.shape;
  const scorch = info.scorch || 0;
  switch (s) {
    case 'tank-aether': {
      tankBody(ctx, d, info, WHITE, false);
      lines(ctx, w, -h / 2, h / 2, 2.6, 0.06);
      if (h > 20) {
        // Raceway, booster soot, a grey thrust-section band.
        rect(ctx, w * 0.18, -h / 2 + 1, w * 0.07, h - 2, 'rgba(120,124,130,0.55)');
        const sg = ctx.createLinearGradient(0, -h / 2, 0, -h / 2 + h * 0.5);
        sg.addColorStop(0, 'rgba(20,18,16,' + (0.25 + scorch * 0.6) + ')');
        sg.addColorStop(1, 'rgba(20,18,16,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(-w / 2, -h / 2, w, h * 0.5);
        ctx.save();
        ctx.scale(1, 1);
        ctx.translate(-w * 0.08, h * 0.05);
        ctx.rotate(Math.PI / 2);
        ctx.scale(1, -1);
        ctx.fillStyle = 'rgba(40,44,52,0.55)';
        ctx.font = '600 ' + (w * 0.42).toFixed(2) + 'px "Helvetica Neue", Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('F A L C O N  9', 0, 0);
        ctx.restore();
      } else {
        rect(ctx, -w / 2, h / 2 - 0.25, w, 0.25, 'rgba(0,0,0,0.25)');
      }
      ctx.fillStyle = shade(ctx, w, 0.5);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      break;
    }
    case 'tank-silver':
    case 'tank-ship': {
      tankBody(ctx, d, info, STEEL, true);
      // Ring welds every 1.8 m and faint vertical streaks.
      lines(ctx, w, -h / 2, h / 2, 1.8, 0.18);
      lines(ctx, w, -h / 2 + 0.05, h / 2, 1.8, 0.08, '255,255,255');
      for (let k = 0; k < 7; k++) {
        const x = -w / 2 + hash(k + h) * w;
        rect(ctx, x, -h / 2, w * 0.01, h, 'rgba(255,255,255,0.05)');
      }
      if (s === 'tank-ship') {
        tiles(ctx, w, () => { ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); }, -w / 2, -w * 0.04, -h / 2, h / 2);
        // Tile heat soak from re-entry.
        if (scorch > 0.05) rect(ctx, -w / 2, -h / 2, w * 0.46, h, 'rgba(90,40,20,' + scorch * 0.2 + ')');
      }
      if (scorch > 0.05) {
        const sg = ctx.createLinearGradient(0, -h / 2, 0, 0);
        sg.addColorStop(0, 'rgba(60,40,25,' + scorch * 0.5 + ')');
        sg.addColorStop(1, 'rgba(60,40,25,0)');
        ctx.fillStyle = sg; ctx.fillRect(-w / 2, -h / 2, w, h / 2);
      }
      break;
    }
    case 'shipnose': {
      const base = -h / 2;
      ogivePath(ctx, w, base, h / 2, 0.16);
      ctx.fillStyle = cylGrad(ctx, w, STEEL, 0.22, true);
      ctx.fill();
      ctx.save();
      ogivePath(ctx, w, base, h / 2, 0.16);
      ctx.clip();
      lines(ctx, w, base, h / 2, 1.8, 0.14);
      ctx.restore();
      tiles(ctx, w, () => ogivePath(ctx, w, base, h / 2, 0.16), -w / 2, -w * 0.06, base, h / 2);
      break;
    }
    case 'tank': {
      const base = p.defId === 'trunk' ? WHITE : p.defId === 'cargo' ? [210, 210, 206] : [214, 216, 214];
      tankBody(ctx, d, info, base, false);
      if (p.defId === 'trunk') {
        // Body-mounted solar cells on half the trunk.
        ctx.fillStyle = 'rgba(16,26,48,0.95)';
        ctx.fillRect(-w / 2, -h / 2 + 0.3, w * 0.5, h - 0.6);
        ctx.strokeStyle = 'rgba(120,150,200,0.25)';
        ctx.lineWidth = 0.03;
        for (let y = -h / 2 + 0.6; y < h / 2 - 0.3; y += 0.4) { ctx.beginPath(); ctx.moveTo(-w / 2, y); ctx.lineTo(0, y); ctx.stroke(); }
        ctx.fillStyle = shade(ctx, w, 0.6);
        ctx.fillRect(-w / 2, -h / 2, w, h);
      } else {
        rect(ctx, -w / 2, h / 2 - h * 0.06, w, h * 0.06, 'rgba(40,40,44,0.55)');
        rect(ctx, -w / 2, -h / 2, w, h * 0.06, 'rgba(40,40,44,0.55)');
        lines(ctx, w, -h / 2, h / 2, Math.max(1, h / 4), 0.1);
      }
      break;
    }
    case 'tank-saturn': {
      // Saturn V livery: white, the black roll-pattern panels, black/white skirts, vertical lettering.
      tankBody(ctx, d, info, WHITE, false);
      const lv = d.livery;
      const blk = 'rgba(16,16,18,0.96)';
      if (lv === 'sic') {
        // Forward skirt and intertank: alternating black and white quarters.
        rect(ctx, -w / 2, h / 2 - 2.6, w / 2, 2.6, blk);
        rect(ctx, 0, h / 2 - 2.6 - 3.2, w / 2, 3.2, blk);
        rect(ctx, -w / 2, h * 0.08 - 2.2, w / 2, 2.2, blk);
        // Lower roll-pattern stripe and the aft black band.
        rect(ctx, -w / 2, -h / 2, w * 0.25, h * 0.42, blk);
        rect(ctx, w * 0.25, -h / 2, w * 0.25, h * 0.42, blk);
        ctx.save();
        ctx.translate(-w * 0.04, -h * 0.02);
        ctx.rotate(Math.PI / 2);
        ctx.scale(1, -1);
        ctx.fillStyle = 'rgba(18,18,20,0.92)';
        ctx.font = '700 ' + (w * 0.1).toFixed(2) + 'px "Helvetica Neue", Arial, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('U N I T E D   S T A T E S', 0, 0);
        ctx.restore();
      } else if (lv === 'sii') {
        rect(ctx, -w / 2, h / 2 - 1.2, w, 1.2, 'rgba(210,210,206,1)');
        lines(ctx, w, -h / 2, h / 2, 3.5, 0.06);
        ctx.save();
        ctx.translate(-w * 0.18, h * 0.05);
        ctx.rotate(Math.PI / 2);
        ctx.scale(1, -1);
        ctx.fillStyle = 'rgba(18,18,20,0.92)';
        ctx.font = '700 ' + (w * 0.12).toFixed(2) + 'px "Helvetica Neue", Arial, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('U S A', 0, 0);
        ctx.restore();
      } else {
        // S-IVB: white tank, black aft skirt panel on one side and the APS fairings at the base.
        rect(ctx, -w / 2, -h / 2, w * 0.5, h * 0.32, blk);
        rect(ctx, -w / 2 - 0.35, -h / 2 + 0.2, 0.35, 1.4, '#2a2a2d');
        rect(ctx, w / 2, -h / 2 + 0.2, 0.35, 1.4, '#2a2a2d');
        lines(ctx, w, -h / 2, h / 2, 3.2, 0.06);
      }
      ctx.fillStyle = shade(ctx, w, 0.5);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      break;
    }
    case 'interstage-saturn': {
      ctx.fillStyle = cylGrad(ctx, w, WHITE, 0.12);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      lines(ctx, w, -h / 2, h / 2, 0.7, 0.05);
      rect(ctx, -w / 2, -h / 2, w, 0.18, 'rgba(40,40,44,0.6)');
      // Ullage motor fairings.
      rect(ctx, -w / 2 - 0.3, -h * 0.2, 0.3, h * 0.5, '#d8d8d4');
      rect(ctx, w / 2, -h * 0.2, 0.3, h * 0.5, '#d8d8d4');
      break;
    }
    case 'cone-saturn': {
      const wt = p.defId === 'sla' ? 3.9 : 6.6;
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(-wt / 2, h / 2); ctx.lineTo(wt / 2, h / 2); ctx.lineTo(w / 2, -h / 2); ctx.closePath();
      ctx.fillStyle = cylGrad(ctx, w, p.defId === 'sla' ? [226, 226, 222] : WHITE, 0.15);
      ctx.fill();
      if (p.defId === 'sep-sii') {
        // The S-II forward skirt band with its black quadrants.
        ctx.save(); ctx.clip();
        rect(ctx, -w / 2, -h / 2, w / 2, h * 0.45, 'rgba(16,16,18,0.95)');
        ctx.restore();
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 0.05;
        for (let k = 1; k < 4; k++) { const y = -h / 2 + (h * k) / 4; const ww = w + (wt - w) * (k / 4); ctx.beginPath(); ctx.moveTo(-ww / 2, y); ctx.lineTo(ww / 2, y); ctx.stroke(); }
      }
      break;
    }
    case 'apollo-sm': {
      tankBody(ctx, d, info, [196, 198, 200], false);
      // Radiator panels and the RCS quads.
      rect(ctx, -w / 2, -h * 0.25, w * 0.18, h * 0.6, 'rgba(235,236,238,0.9)');
      rect(ctx, w * 0.32, -h * 0.25, w * 0.18, h * 0.6, 'rgba(235,236,238,0.9)');
      rect(ctx, -w / 2 - 0.35, h * 0.2, 0.35, 0.9, '#5a5a5e');
      rect(ctx, w / 2, h * 0.2, 0.35, 0.9, '#5a5a5e');
      rect(ctx, -w / 2, h / 2 - 0.4, w, 0.4, 'rgba(60,60,64,0.7)');
      break;
    }
    case 'apollo-cm': {
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2 + 0.25); ctx.lineTo(-w * 0.13, h / 2 - 0.1); ctx.quadraticCurveTo(0, h / 2 + 0.05, w * 0.13, h / 2 - 0.1); ctx.lineTo(w / 2, -h / 2 + 0.25); ctx.closePath();
      ctx.fillStyle = cylGrad(ctx, w, [214, 216, 220], 0.28);
      ctx.fill();
      ctx.fillStyle = cylGrad(ctx, w, [92, 66, 44], 0.08);
      ctx.beginPath(); ctx.ellipse(0, -h / 2 + 0.25, w / 2, 0.3, 0, 0, Math.PI); ctx.fill();
      ctx.fillStyle = 'rgba(10,14,22,0.95)';
      ctx.beginPath(); ctx.ellipse(-w * 0.16, h * 0.02, 0.18, 0.22, 0.4, 0, TAU); ctx.fill();
      break;
    }
    case 'les': {
      // Boost protective cover, the lattice truss, the escape motor, canard section and the Q-ball nose.
      const mH = h * 0.45; const tH = h * 0.32;
      ctx.strokeStyle = '#3c3c40'; ctx.lineWidth = 0.09;
      const yb = -h / 2; const yt = yb + tH;
      ctx.beginPath();
      ctx.moveTo(-w * 0.9, yb); ctx.lineTo(-w * 0.35, yt); ctx.moveTo(w * 0.9, yb); ctx.lineTo(w * 0.35, yt);
      ctx.moveTo(-w * 0.9, yb); ctx.lineTo(w * 0.35, yt); ctx.moveTo(w * 0.9, yb); ctx.lineTo(-w * 0.35, yt);
      ctx.moveTo(-w * 0.62, yb + tH * 0.5); ctx.lineTo(w * 0.62, yb + tH * 0.5);
      ctx.stroke();
      ctx.fillStyle = cylGrad(ctx, w * 0.7, [236, 236, 232], 0.18);
      ctx.fillRect(-w * 0.35, yt, w * 0.7, mH);
      rect(ctx, -w * 0.35, yt, w * 0.7, 0.25, 'rgba(30,30,32,0.8)');
      ogivePath(ctx, w * 0.7, yt + mH, h / 2, 0.25);
      ctx.fillStyle = cylGrad(ctx, w * 0.7, [236, 236, 232], 0.18);
      ctx.fill();
      rect(ctx, -w * 0.06, h / 2 - 0.5, w * 0.12, 0.5, '#2c2c30');
      break;
    }
    case 'cone': {
      if (p.defId.startsWith('adapter')) {
        ctx.beginPath();
        const wb = w; const wt = p.defId === 'adapter-9' ? 3.7 : 1.8;
        ctx.moveTo(-wb / 2, -h / 2); ctx.lineTo(-wt / 2, h / 2); ctx.lineTo(wt / 2, h / 2); ctx.lineTo(wb / 2, -h / 2); ctx.closePath();
        ctx.fillStyle = cylGrad(ctx, wb, p.defId === 'adapter-9' ? STEEL : [200, 200, 198], 0.15, p.defId === 'adapter-9');
        ctx.fill();
      } else {
        ogivePath(ctx, w, -h / 2, h / 2, 0.14);
        ctx.fillStyle = cylGrad(ctx, w, WHITE, 0.15);
        ctx.fill();
        rect(ctx, -w / 2, -h / 2, w, 0.12, 'rgba(0,0,0,0.3)');
      }
      break;
    }
    case 'fairing': {
      // Clamshell payload fairing: barrel, ogive, rounded tip, a vertical seam.
      const barrel = h * 0.42;
      ctx.beginPath();
      ctx.moveTo(-w * 0.36, -h / 2);
      ctx.lineTo(-w / 2, -h / 2 + h * 0.06);
      ctx.lineTo(-w / 2, -h / 2 + barrel);
      ctx.bezierCurveTo(-w / 2, -h / 2 + barrel + h * 0.32, -w * 0.2, h / 2 - h * 0.03, -w * 0.06, h / 2 - h * 0.004);
      ctx.quadraticCurveTo(0, h / 2 + h * 0.006, w * 0.06, h / 2 - h * 0.004);
      ctx.bezierCurveTo(w * 0.2, h / 2 - h * 0.03, w / 2, -h / 2 + barrel + h * 0.32, w / 2, -h / 2 + barrel);
      ctx.lineTo(w / 2, -h / 2 + h * 0.06);
      ctx.lineTo(w * 0.36, -h / 2);
      ctx.closePath();
      ctx.fillStyle = cylGrad(ctx, w, WHITE, 0.16);
      ctx.fill();
      ctx.save();
      ctx.clip();
      rect(ctx, -0.03, -h / 2, 0.06, h, 'rgba(30,30,34,0.45)');
      lines(ctx, w, -h / 2, -h / 2 + barrel, barrel / 3, 0.07);
      rect(ctx, -w / 2, -h / 2, w, h * 0.06, 'rgba(25,25,28,0.8)');
      ctx.restore();
      break;
    }
    case 'interstage': {
      const up = info.extendUp || 0;
      ctx.fillStyle = cylGrad(ctx, w, CARBON, 0.1, true);
      ctx.fillRect(-w / 2, -h / 2, w, h + up);
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      for (let y = -h / 2; y < h / 2 + up; y += 0.3) ctx.fillRect(-w / 2, y, w, 0.04);
      rect(ctx, -w / 2, h / 2 + up - 0.12, w, 0.12, 'rgba(90,90,94,0.8)');
      break;
    }
    case 'ring': {
      ctx.fillStyle = cylGrad(ctx, w, p.defId === 'guidance-ring' ? [36, 37, 40] : [80, 82, 86], 0.08, true);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      rect(ctx, -w / 2, -h / 2, w, 0.08, 'rgba(160,160,165,0.5)');
      break;
    }
    case 'decoupler': {
      ctx.fillStyle = cylGrad(ctx, w, [58, 60, 64], 0.12, true);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      rect(ctx, -w / 2, -0.03, w, 0.06, 'rgba(230,180,90,0.6)');
      break;
    }
    case 'hotring': {
      ctx.fillStyle = cylGrad(ctx, w, [110, 112, 116], 0.18, true);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      const glow = info.hot || 0;
      for (let k = 0; k < 9; k++) {
        const x = -w / 2 + (k + 0.5) * (w / 9) - 0.25;
        ctx.fillStyle = glow > 0 ? 'rgba(255,' + (140 + glow * 100) + ',60,' + (0.5 + glow * 0.5) + ')' : 'rgba(12,12,14,0.9)';
        ctx.fillRect(x, -h * 0.3, 0.5, h * 0.6);
      }
      ctx.fillStyle = shade(ctx, w, 0.4);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      break;
    }
    case 'radial': {
      rect(ctx, -w / 2, -h / 2, w, h, '#4a4c50');
      rect(ctx, -w / 2, -0.06, w, 0.12, '#c49a4a');
      break;
    }
    case 'grid':
    case 'grid-h': {
      // Titanium grid fin face-on.
      ctx.fillStyle = 'rgba(70,72,76,0.95)';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = 'rgba(20,20,22,0.95)';
      ctx.lineWidth = Math.min(w, h) * 0.05;
      const n = s === 'grid-h' ? 7 : 6;
      ctx.beginPath();
      for (let k = 1; k < n; k++) {
        const x = -w / 2 + (k / n) * w;
        ctx.moveTo(x - h / 2, -h / 2); ctx.lineTo(x + h / 2, h / 2);
        ctx.moveTo(x + h / 2, -h / 2); ctx.lineTo(x - h / 2, h / 2);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(-w / 2, -h / 2, w, h);
      ctx.clip();
      ctx.beginPath();
      for (let k = -n; k < 2 * n; k++) {
        const x = -w / 2 + (k / n) * w;
        ctx.moveTo(x - h / 2, -h / 2); ctx.lineTo(x + h / 2, h / 2);
        ctx.moveTo(x + h / 2, -h / 2); ctx.lineTo(x - h / 2, h / 2);
      }
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = 'rgba(150,152,158,0.9)';
      ctx.lineWidth = Math.min(w, h) * 0.06;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      rect(ctx, -w / 2 - 0.1, -0.15, 0.25, 0.3, '#2a2a2c');
      break;
    }
    case 'leg': {
      const inner = -w / 2;
      if (info.gear) {
        const footY = (info.bottom ?? -h) - 0.2;
        const topY = h / 2;
        const footX = inner + w * 2.1;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#141416';
        ctx.lineWidth = w * 0.26;
        ctx.beginPath(); ctx.moveTo(inner + w * 0.1, topY); ctx.lineTo(footX, footY + 0.4); ctx.stroke();
        ctx.strokeStyle = '#6a6c70';
        ctx.lineWidth = w * 0.09;
        ctx.beginPath(); ctx.moveTo(inner + w * 0.1, footY + (topY - footY) * 0.35); ctx.lineTo(footX - w * 0.3, footY + 0.9); ctx.stroke();
        ctx.fillStyle = '#2e2f33';
        ctx.beginPath(); ctx.ellipse(footX, footY + 0.2, w * 0.38, w * 0.12, 0, 0, TAU); ctx.fill();
      } else {
        // Stowed against the tank: long carbon strip.
        const len = h * 2.4;
        ctx.fillStyle = '#16171a';
        ctx.fillRect(inner - w * 0.02, h / 2 - len, w * 0.2, len);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(inner + w * 0.03, h / 2 - len, w * 0.03, len);
        ctx.fillStyle = '#3a3b3e';
        ctx.fillRect(inner - w * 0.02, h / 2 - len - 0.25, w * 0.24, 0.25);
      }
      break;
    }
    case 'rcs': {
      rect(ctx, -w / 2, -h / 2, w, h, '#3c3e42');
      rect(ctx, w * 0.1, -h * 0.25, w * 0.35, h * 0.5, '#151517');
      break;
    }
    case 'flap': {
      // Aerodynamic flap, tiled, attached at its inner edge.
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2);
      ctx.lineTo(w / 2, -h * 0.28);
      ctx.lineTo(w / 2, h * 0.22);
      ctx.lineTo(-w / 2, h / 2);
      ctx.closePath();
      ctx.fillStyle = '#16171a';
      ctx.fill();
      ctx.strokeStyle = 'rgba(160,165,170,0.35)';
      ctx.lineWidth = 0.06;
      ctx.stroke();
      rect(ctx, -w / 2, -h * 0.05, w * 0.95, 0.06, 'rgba(255,255,255,0.08)');
      break;
    }
    case 'pod':
    case 'capsule':
    case 'lander':
    case 'cockpit': {
      const isDrake = s === 'capsule';
      ctx.beginPath();
      if (s === 'cockpit') {
        ogivePath(ctx, w, -h / 2, h / 2, 0.3);
      } else {
        ctx.moveTo(-w / 2, -h / 2 + h * 0.12);
        ctx.lineTo(-w * (isDrake ? 0.32 : 0.24), h / 2 - h * 0.12);
        ctx.quadraticCurveTo(0, h / 2 + h * 0.04, w * (isDrake ? 0.32 : 0.24), h / 2 - h * 0.12);
        ctx.lineTo(w / 2, -h / 2 + h * 0.12);
        ctx.closePath();
      }
      ctx.fillStyle = cylGrad(ctx, w, s === 'lander' ? [200, 170, 90] : WHITE, 0.16);
      ctx.fill();
      // Heat shield base.
      ctx.fillStyle = cylGrad(ctx, w, [36, 32, 30], 0.06);
      ctx.fillRect(-w / 2, -h / 2, w, h * 0.13);
      // Windows.
      ctx.fillStyle = 'rgba(10,14,22,0.95)';
      ctx.beginPath(); ctx.ellipse(-w * 0.12, h * 0.05, w * 0.06, h * 0.07, 0.25, 0, TAU); ctx.fill();
      if (isDrake) {
        ctx.beginPath(); ctx.ellipse(w * 0.16, -h * 0.05, w * 0.05, h * 0.06, -0.25, 0, TAU); ctx.fill();
        rect(ctx, -w * 0.2, h / 2 - h * 0.17, w * 0.4, h * 0.06, 'rgba(25,25,28,0.85)');
        // Draco thruster pods.
        rect(ctx, -w * 0.44, -h * 0.05, w * 0.07, h * 0.12, '#2b2c30');
        rect(ctx, w * 0.37, -h * 0.05, w * 0.07, h * 0.12, '#2b2c30');
      }
      break;
    }
    case 'probe': {
      if (p.defId === 'antenna') {
        rect(ctx, -0.05, -h / 2, 0.1, h * 0.7, '#9a9ca0');
        ctx.fillStyle = cylGrad(ctx, w, [220, 220, 216], 0.2);
        ctx.beginPath(); ctx.ellipse(0, h * 0.25, w / 2, h * 0.12, 0, 0, TAU); ctx.fill();
        break;
      }
      // Gold-foil spacecraft bus with stowed solar panels.
      const gold = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      gold.addColorStop(0, '#6b4e1c'); gold.addColorStop(0.3, '#e6c26a'); gold.addColorStop(0.5, '#b88b33'); gold.addColorStop(0.7, '#f1d68a'); gold.addColorStop(1, '#5e4318');
      ctx.fillStyle = gold;
      ctx.fillRect(-w / 2, -h / 2, w, h * 0.8);
      ctx.strokeStyle = 'rgba(80,50,10,0.5)';
      ctx.lineWidth = 0.02;
      for (let k = 0; k < 6; k++) { ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2 + hash(k) * h * 0.8); ctx.lineTo(w / 2, -h / 2 + hash(k + 9) * h * 0.8); ctx.stroke(); }
      rect(ctx, -w * 0.62, -h * 0.45, w * 0.12, h * 0.7, '#1a2440');
      rect(ctx, w * 0.5, -h * 0.45, w * 0.12, h * 0.7, '#1a2440');
      rect(ctx, -0.04, h * 0.3, 0.08, h * 0.12, '#bbb');
      ctx.fillStyle = '#e8e8e4';
      ctx.beginPath(); ctx.ellipse(0, h * 0.44, w * 0.32, h * 0.06, 0, 0, TAU); ctx.fill();
      break;
    }
    case 'station': {
      tankBody(ctx, d, info, [226, 226, 222], false);
      lines(ctx, w, -h / 2, h / 2, 1.1, 0.12);
      rect(ctx, -w / 2 - 0.1, -h * 0.2, 0.1, h * 0.4, '#888');
      rect(ctx, w / 2, -h * 0.2, 0.1, h * 0.4, '#888');
      break;
    }
    case 'sphere': {
      const g = ctx.createRadialGradient(-w * 0.18, h * 0.18, w * 0.05, 0, 0, Math.max(w, h) * 0.6);
      g.addColorStop(0, '#f4f4f2'); g.addColorStop(0.6, '#b9bcc0'); g.addColorStop(1, '#55585e');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, TAU); ctx.fill();
      break;
    }
    case 'solar': {
      rect(ctx, -w / 2, -h / 2, w, h, '#101a33');
      ctx.strokeStyle = 'rgba(140,170,220,0.35)';
      ctx.lineWidth = 0.03;
      for (let x = -w / 2; x < w / 2; x += w / 8) { ctx.beginPath(); ctx.moveTo(x, -h / 2); ctx.lineTo(x, h / 2); ctx.stroke(); }
      rect(ctx, -w / 2, -0.02, w, 0.04, 'rgba(200,210,230,0.5)');
      break;
    }
    case 'battery': {
      ctx.fillStyle = cylGrad(ctx, w, [70, 72, 76], 0.1, true);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      break;
    }
    case 'chute': {
      if (info.chute) {
        const n = info.chuteCount || 1;
        const main = info.chute >= 2;
        const infl = info.infl ?? 1;
        const lean = info.chuteLean || 0;
        ctx.save();
        ctx.translate(0, h / 2);
        ctx.rotate(-lean);
        if (info.ripped) {
          // Shredded canopy streaming on its risers.
          ctx.strokeStyle = 'rgba(230,220,210,0.7)'; ctx.lineWidth = 0.06;
          for (let i = 0; i < n * 2; i++) {
            const a = (i / (n * 2) - 0.5) * 0.5;
            ctx.beginPath(); ctx.moveTo(0, 0);
            ctx.quadraticCurveTo(Math.sin(a) * w * 3 + Math.sin((info.t || 0) * 9 + i) * w * 0.6, w * 4, Math.sin(a) * w * 2, w * (7 + (i % 3)));
            ctx.stroke();
          }
          ctx.restore();
        } else {
          const one = w * (main ? 9 : 3.2) * (0.25 + 0.75 * infl);
          const spread = n > 1 ? one * 0.85 : 0;
          const lines = w * (main ? 11 : 6);
          for (let i = 0; i < n; i++) {
            const off = n > 1 ? (i - (n - 1) / 2) * spread : 0;
            const top = lines + one * 0.2;
            ctx.strokeStyle = 'rgba(230,230,230,0.55)'; ctx.lineWidth = 0.05;
            ctx.beginPath();
            for (const f of [-0.5, -0.2, 0.2, 0.5]) { ctx.moveTo(0, 0); ctx.lineTo(off + f * one, top - one * 0.25); }
            ctx.stroke();
            const g = ctx.createLinearGradient(off - one / 2, 0, off + one / 2, 0);
            if (info.chuteKind === 'drogue' || info.chuteKind === 'main') {
              // Dragon canopies: white with orange gores.
              g.addColorStop(0, '#d9d6cf'); g.addColorStop(0.25, '#f7f5ef'); g.addColorStop(0.45, '#e8752e'); g.addColorStop(0.55, '#f7f5ef'); g.addColorStop(0.8, '#e8752e'); g.addColorStop(1, '#b9b4aa');
            } else { g.addColorStop(0, '#9c3b22'); g.addColorStop(0.35, '#f0f0ea'); g.addColorStop(0.65, '#e07a3a'); g.addColorStop(1, '#7a2c18'); }
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.moveTo(off - one / 2, top - one * 0.25);
            ctx.quadraticCurveTo(off, top + one * (0.25 + 0.15 * infl), off + one / 2, top - one * 0.25);
            ctx.quadraticCurveTo(off, top - one * 0.08, off - one / 2, top - one * 0.25);
            ctx.fill();
          }
          ctx.restore();
        }
      }
      if (info.collapsed) {
        // Released canopies lie deflated beside the capsule, risers trailing back to it.
        const gy = info.bottom ?? -h;
        const n = info.chuteCount || 1;
        for (let i = 0; i < n; i++) {
          const cx = w * (2.2 + i * 2.6); const cw = w * 2.4;
          ctx.fillStyle = i % 2 ? 'rgba(232,117,46,0.9)' : 'rgba(240,238,232,0.92)';
          ctx.beginPath(); ctx.moveTo(cx - cw / 2, gy); ctx.quadraticCurveTo(cx, gy + w * 0.9, cx + cw / 2, gy); ctx.closePath(); ctx.fill();
        }
        ctx.strokeStyle = 'rgba(230,230,230,0.5)'; ctx.lineWidth = 0.05;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w * 1.2, gy + 0.1); ctx.stroke();
      }
      ctx.fillStyle = cylGrad(ctx, w, [200, 200, 196], 0.12);
      ctx.beginPath(); ctx.ellipse(0, -h / 2, w / 2, h, 0, 0, Math.PI); ctx.fill();
      break;
    }
    case 'dragon-nose': {
      // Hinged nose cone: closed it caps the docking port; open it swings forward on its hinge.
      ctx.save();
      // Closed, the cone sits flush on the capsule's shoulder: drop it slightly so no sky shows under its rim.
      if (!info.open) ctx.translate(0, -h * 0.22);
      if (info.open) { ctx.translate(w * 0.45, -h / 2); ctx.rotate(-1.9); ctx.translate(-w * 0.45, h / 2); }
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2);
      ctx.quadraticCurveTo(-w * 0.45, h * 0.35, 0, h / 2);
      ctx.quadraticCurveTo(w * 0.45, h * 0.35, w / 2, -h / 2);
      ctx.closePath();
      ctx.fillStyle = cylGrad(ctx, w, WHITE, 0.16);
      ctx.fill();
      rect(ctx, -w / 2, -h / 2, w, h * 0.08, 'rgba(40,40,44,0.7)');
      ctx.restore();
      if (info.open) {
        // Docking adapter ring exposed.
        rect(ctx, -w * 0.3, -h / 2, w * 0.6, h * 0.25, '#8a8d93');
        rect(ctx, -w * 0.22, -h / 2 + h * 0.25, w * 0.44, h * 0.06, '#c8ccd2');
      }
      break;
    }
    case 'dock': {
      ctx.fillStyle = cylGrad(ctx, w, [150, 152, 156], 0.2, true);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      break;
    }
    case 'shield': {
      ctx.fillStyle = cylGrad(ctx, w, [40, 34, 30], 0.06);
      ctx.beginPath(); ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, TAU); ctx.fill();
      break;
    }
    case 'wheel': {
      ctx.fillStyle = '#1a1a1c';
      ctx.beginPath(); ctx.arc(0, 0, w / 2, 0, TAU); ctx.fill();
      ctx.fillStyle = '#777';
      ctx.beginPath(); ctx.arc(0, 0, w / 4, 0, TAU); ctx.fill();
      break;
    }
    case 'fin': {
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(w / 2, -h / 2); ctx.lineTo(w * 0.1, h * 0.1); ctx.lineTo(-w / 2, h / 2); ctx.closePath();
      ctx.fillStyle = p.defId === 'airbrake' ? '#46484c' : '#dcdcd8';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 0.05;
      ctx.stroke();
      break;
    }
    case 'wing': {
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(w / 2, -h * 0.2); ctx.lineTo(w / 2, h * 0.05); ctx.lineTo(-w / 2, h / 2); ctx.closePath();
      const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      g.addColorStop(0, '#111214'); g.addColorStop(0.45, '#1c1d20'); g.addColorStop(0.55, '#e6e7e9'); g.addColorStop(1, '#bfc1c4');
      ctx.fillStyle = g;
      ctx.fill();
      break;
    }
    case 'plane': {
      // Spaceplane fuselage: ogive nose, tiled belly on one side.
      ogivePath(ctx, w, -h / 2, h / 2, 0.08);
      ctx.fillStyle = cylGrad(ctx, w, WHITE, 0.16);
      ctx.fill();
      tiles(ctx, w, () => ogivePath(ctx, w, -h / 2, h / 2, 0.08), -w / 2, -w * 0.1, -h / 2, h / 2);
      rect(ctx, w * 0.1, h * 0.28, w * 0.25, h * 0.05, 'rgba(10,14,22,0.9)');
      break;
    }
    case 'leviring': {
      const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      g.addColorStop(0, '#2a2c30'); g.addColorStop(0.3, '#8d9196'); g.addColorStop(0.5, '#c9cdd2'); g.addColorStop(0.75, '#5a5d62'); g.addColorStop(1, '#202226');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, TAU);
      ctx.ellipse(0, 0, w / 2 - 3, h / 2 - 2.2, 0, 0, TAU, true);
      ctx.fill('evenodd');
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let k = 0; k < 18; k++) { const a = (k / 18) * TAU; ctx.fillRect(Math.cos(a) * (w / 2 - 1.5) - 0.2, Math.sin(a) * (h / 2 - 1.1) - 0.2, 0.4, 0.4); }
      break;
    }
    case 'helios': {
      const gold = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      gold.addColorStop(0, '#5a3f12'); gold.addColorStop(0.35, '#f0cf78'); gold.addColorStop(0.6, '#a87a2a'); gold.addColorStop(1, '#4a3410');
      ctx.fillStyle = gold;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      rect(ctx, -w * 0.3, h / 2 - 0.5, w * 0.6, 0.5, '#d8d8d4');
      break;
    }
    case 'sail': {
      const open = info.sail ? 1 : 0.18;
      const sw = w * open;
      const g = ctx.createLinearGradient(-sw / 2, -h / 2, sw / 2, h / 2);
      g.addColorStop(0, 'rgba(120,130,150,0.85)'); g.addColorStop(0.3, 'rgba(240,244,255,0.95)'); g.addColorStop(0.45, 'rgba(255,220,240,0.9)');
      g.addColorStop(0.6, 'rgba(200,230,255,0.9)'); g.addColorStop(1, 'rgba(90,100,120,0.85)');
      ctx.fillStyle = g;
      ctx.fillRect(-sw / 2, -h * 0.06, sw, h * 0.12);
      ctx.strokeStyle = 'rgba(200,200,205,0.8)';
      ctx.lineWidth = 0.12;
      ctx.beginPath(); ctx.moveTo(-sw / 2, 0); ctx.lineTo(sw / 2, 0); ctx.stroke();
      break;
    }
    case 'phantom': {
      if (p.defId === 'fusion-tank') {
        ctx.fillStyle = cylGrad(ctx, w, [30, 30, 40], 0.2, true);
        ctx.fillRect(-w / 2, -h / 2, w, h);
        break;
      }
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(-w / 2, h * 0.1); ctx.lineTo(-w * 0.18, h / 2); ctx.lineTo(w * 0.18, h / 2); ctx.lineTo(w / 2, h * 0.1); ctx.lineTo(w / 2, -h / 2); ctx.closePath();
      ctx.fillStyle = cylGrad(ctx, w, [34, 34, 44], 0.25, true);
      ctx.fill();
      ctx.strokeStyle = 'rgba(140,170,255,0.75)';
      ctx.lineWidth = 0.06;
      ctx.beginPath(); ctx.moveTo(-w * 0.3, -h / 2 + 1); ctx.lineTo(-w * 0.3, h * 0.12); ctx.lineTo(0, h * 0.42); ctx.lineTo(w * 0.3, h * 0.12); ctx.lineTo(w * 0.3, -h / 2 + 1); ctx.stroke();
      break;
    }
    case 'hook': {
      ctx.fillStyle = cylGrad(ctx, w, [120, 124, 130], 0.2, true);
      ctx.beginPath(); ctx.arc(0, 0, w / 2, 0, TAU); ctx.fill();
      rect(ctx, -w * 0.15, -h / 2, w * 0.3, h, '#2a2b2e');
      break;
    }
    default: {
      tankBody(ctx, d, info, [200, 200, 200], false);
    }
  }
}

/** Draw order: things hidden inside first, covers last. */
export function partLayer(d, p) {
  if (p.inside) return 0;
  if (d.engine) return 1;
  if (d.shape === 'interstage') return 5;
  if (d.fairing) return 6;
  if (['leg', 'grid', 'grid-h', 'rcs', 'flap', 'fin', 'radial'].includes(d.shape)) return 4;
  return 2;
}

export { getPart };
