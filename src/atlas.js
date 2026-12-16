import { PARTS } from './parts.js';

/** Procedural part art baked once into a texture the flight view and the builder share. */

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function shadeBody(ctx, x, y, w, h, a, b) {
  const g = ctx.createLinearGradient(x, y, x + w, y);
  g.addColorStop(0, a);
  g.addColorStop(0.35, '#f4f7fb');
  g.addColorStop(0.5, b);
  g.addColorStop(1, a);
  ctx.fillStyle = g;
  roundRect(ctx, x, y, w, h, Math.min(10, w * 0.2));
  ctx.fill();
}

function bells(ctx, x, y, w, h, n, color) {
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const bw = w / cols;
  const bh = h / rows;
  ctx.fillStyle = color;
  let k = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (k++ >= n) return;
      const cx = x + c * bw + bw * 0.5;
      const cy = y + r * bh + bh * 0.55;
      ctx.beginPath();
      ctx.moveTo(cx - bw * 0.18, cy - bh * 0.35);
      ctx.lineTo(cx + bw * 0.18, cy - bh * 0.35);
      ctx.lineTo(cx + bw * 0.42, cy + bh * 0.35);
      ctx.lineTo(cx - bw * 0.42, cy + bh * 0.35);
      ctx.fill();
    }
  }
}

function paint(ctx, p, x, y, w, h) {
  ctx.save();
  ctx.clearRect(x, y, w, h);
  const pad = 4;
  const X = x + pad;
  const Y = y + pad;
  const W = w - pad * 2;
  const H = h - pad * 2;
  const shape = p.shape;
  if (shape === 'tank' || shape === 'tank-aether') {
    shadeBody(ctx, X, Y, W, H, '#d5dbe3', '#8d98a8');
    ctx.fillStyle = 'rgba(20,24,32,0.85)';
    ctx.fillRect(X, Y + H * 0.42, W, Math.max(3, H * 0.06));
    ctx.fillStyle = '#f08a3c';
    ctx.fillRect(X, Y + H * 0.7, W, Math.max(2, H * 0.035));
  } else if (shape === 'tank-silver' || shape === 'tank-ship') {
    shadeBody(ctx, X, Y, W, H, '#9aa3ad', '#eceff3');
    ctx.strokeStyle = 'rgba(255,120,60,0.8)';
    ctx.lineWidth = 2;
    ctx.strokeRect(X + 2, Y + 2, W - 4, H - 4);
    ctx.fillStyle = 'rgba(80,40,20,0.35)';
    for (let i = 0; i < 4; i++) ctx.fillRect(X + 4, Y + H * (0.2 + i * 0.18), W - 8, 1);
  } else if (shape === 'engine' || shape === 'nonet' || shape === 'triad' || shape === 'crown' || shape === 'shipeng' || shape === 'f1five' || shape === 'j2five') {
    ctx.fillStyle = '#2a3038';
    roundRect(ctx, X, Y, W, H * 0.45, 4);
    ctx.fill();
    const count = shape === 'crown' ? 33 : shape === 'nonet' ? 9 : shape === 'shipeng' ? 6 : (shape === 'f1five' || shape === 'j2five') ? 5 : shape === 'triad' ? 3 : 1;
    bells(ctx, X, Y + H * 0.28, W, H * 0.7, count, p.plume === 'methalox' ? '#c5d0dc' : '#e8eef5');
  } else if (shape === 'solid') {
    shadeBody(ctx, X, Y, W, H, '#c4553a', '#7a2e22');
    ctx.fillStyle = '#f2d2a2';
    ctx.beginPath();
    ctx.moveTo(X + W * 0.3, Y + H * 0.75);
    ctx.lineTo(X + W * 0.7, Y + H * 0.75);
    ctx.lineTo(X + W * 0.55, Y + H);
    ctx.lineTo(X + W * 0.45, Y + H);
    ctx.fill();
  } else if (shape === 'pod' || shape === 'capsule') {
    const g = ctx.createLinearGradient(X, Y, X + W, Y);
    g.addColorStop(0, '#8fd0c6');
    g.addColorStop(0.5, '#f7fffd');
    g.addColorStop(1, '#1f6f78');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(X + W * 0.5, Y);
    ctx.quadraticCurveTo(X + W, Y + H * 0.35, X + W * 0.82, Y + H);
    ctx.lineTo(X + W * 0.18, Y + H);
    ctx.quadraticCurveTo(X, Y + H * 0.35, X + W * 0.5, Y);
    ctx.fill();
    ctx.fillStyle = '#16343a';
    ctx.fillRect(X + W * 0.28, Y + H * 0.28, W * 0.44, H * 0.16);
  } else if (shape === 'cone' || shape === 'fairing' || shape === 'shipnose') {
    const g = ctx.createLinearGradient(X, Y, X + W, Y);
    g.addColorStop(0, '#dfe5ee');
    g.addColorStop(0.5, '#ffffff');
    g.addColorStop(1, '#8b95a3');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(X + W / 2, Y);
    ctx.lineTo(X + W, Y + H);
    ctx.lineTo(X, Y + H);
    ctx.fill();
  } else if (shape === 'fin' || shape === 'wing' || shape === 'flap') {
    ctx.fillStyle = shape === 'flap' ? '#b9c2cc' : '#d4553c';
    ctx.beginPath();
    ctx.moveTo(X, Y + H * 0.2);
    ctx.lineTo(X + W, Y);
    ctx.lineTo(X + W, Y + H);
    ctx.lineTo(X, Y + H * 0.8);
    ctx.fill();
  } else if (shape === 'grid' || shape === 'grid-h') {
    ctx.strokeStyle = '#d7dee8';
    ctx.lineWidth = 2;
    ctx.strokeRect(X + 2, Y + 2, W - 4, H - 4);
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(X + (W * i) / 4, Y + 2);
      ctx.lineTo(X + (W * i) / 4, Y + H - 2);
      ctx.moveTo(X + 2, Y + (H * i) / 4);
      ctx.lineTo(X + W - 2, Y + (H * i) / 4);
      ctx.stroke();
    }
  } else if (shape === 'leg') {
    ctx.strokeStyle = '#d7dee8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(X + W * 0.2, Y);
    ctx.lineTo(X + W * 0.75, Y + H);
    ctx.stroke();
    ctx.fillStyle = '#f08a3c';
    ctx.fillRect(X + W * 0.55, Y + H - 6, W * 0.4, 5);
  } else if (shape === 'chute') {
    ctx.fillStyle = '#ef5d4a';
    ctx.beginPath();
    ctx.arc(X + W / 2, Y + H * 0.4, Math.min(W, H) * 0.4, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = '#efd2b0';
    ctx.beginPath();
    ctx.moveTo(X + W * 0.2, Y + H * 0.45);
    ctx.lineTo(X + W / 2, Y + H);
    ctx.lineTo(X + W * 0.8, Y + H * 0.45);
    ctx.stroke();
  } else if (shape === 'solar') {
    ctx.fillStyle = '#1d3c78';
    ctx.fillRect(X, Y + H * 0.35, W, H * 0.3);
    ctx.strokeStyle = '#8fd0ff';
    ctx.strokeRect(X, Y + H * 0.35, W, H * 0.3);
  } else if (shape === 'decoupler' || shape === 'hotring' || shape === 'interstage') {
    ctx.fillStyle = shape === 'hotring' ? '#6a4a3a' : '#222831';
    ctx.fillRect(X, Y + H * 0.3, W, H * 0.4);
    ctx.fillStyle = '#f08a3c';
    ctx.fillRect(X, Y + H * 0.46, W, 3);
  } else if (shape === 'probe' || shape === 'dock' || shape === 'rcs' || shape === 'battery' || shape === 'ring') {
    ctx.fillStyle = shape === 'rcs' ? '#e07040' : '#9aa6b8';
    roundRect(ctx, X + W * 0.15, Y + H * 0.15, W * 0.7, H * 0.7, 6);
    ctx.fill();
  } else if (shape === 'plane' || shape === 'phantom' || shape === 'helios' || shape === 'hook' || shape === 'leviring') {
    ctx.fillStyle = shape === 'phantom' ? '#1b1c24' : shape === 'helios' ? '#d7c27a' : '#c9d2dc';
    roundRect(ctx, X, Y, W, H, 8);
    ctx.fill();
    if (shape === 'helios') {
      ctx.strokeStyle = 'rgba(255,240,180,0.9)';
      ctx.strokeRect(X + 3, Y + 3, W - 6, H - 6);
    }
  } else if (shape === 'spike' || shape === 'nuclear' || shape === 'fusion') {
    ctx.fillStyle = shape === 'nuclear' ? '#7dffa8' : shape === 'fusion' ? '#f4f7ff' : '#9ad7ff';
    ctx.fillRect(X + W * 0.2, Y, W * 0.6, H);
    ctx.fillStyle = '#222';
    ctx.fillRect(X, Y + H * 0.7, W, H * 0.15);
  } else if (shape === 'sphere') {
    const g = ctx.createRadialGradient(X + W * 0.35, Y + H * 0.35, 2, X + W / 2, Y + H / 2, W / 2);
    g.addColorStop(0, '#fff');
    g.addColorStop(1, '#8ec6ff');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(X + W / 2, Y + H / 2, Math.min(W, H) / 2 - 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (shape === 'lander' || shape === 'cockpit' || shape === 'station') {
    shadeBody(ctx, X, Y, W, H, '#b7c4c2', '#5e8f96');
    ctx.fillStyle = '#102226';
    ctx.fillRect(X + W * 0.2, Y + H * 0.25, W * 0.6, H * 0.2);
  } else {
    shadeBody(ctx, X, Y, W, H, '#c5ccd6', '#8892a0');
  }
  ctx.restore();
}

export function buildAtlas() {
  const cell = 160;
  const cols = 8;
  const rows = Math.ceil(PARTS.length / cols);
  const canvas = document.createElement('canvas');
  canvas.width = cols * cell;
  canvas.height = rows * cell;
  const ctx = canvas.getContext('2d');
  const map = {};
  PARTS.forEach((p, i) => {
    const cx = (i % cols) * cell;
    const cy = Math.floor(i / cols) * cell;
    paint(ctx, p, cx, cy, cell, cell);
    map[p.id] = { u: cx / canvas.width, v: cy / canvas.height, w: cell / canvas.width, h: cell / canvas.height };
  });
  const plume = document.createElement('canvas');
  plume.width = 256;
  plume.height = 64;
  const pctx = plume.getContext('2d');
  const g = pctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.15, 'rgba(255,220,140,0.2)');
  g.addColorStop(0.45, 'rgba(255,140,40,0.85)');
  g.addColorStop(1, 'rgba(255,255,240,1)');
  pctx.fillStyle = g;
  pctx.beginPath();
  pctx.moveTo(256, 8);
  pctx.lineTo(0, 32);
  pctx.lineTo(256, 56);
  pctx.fill();
  return { canvas, map, cell, plume };
}
