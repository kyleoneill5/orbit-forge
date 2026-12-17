/**
 * Orbit Forge renderer (Canvas 2D). Photographic-leaning look: lit metal, real engine bells,
 * layered additive exhaust with shock diamonds, volumetric steam/smoke, sky scattering,
 * textured planets, pads, the drone ship and the catch tower.
 */
import { getPart, PARTS } from './parts.js';
import { layout } from './build.js';
import { atmosphere } from './physics.js';
import { sampleHeight } from './terrain.js';
import { worldPlatforms, localToWorld } from './sim.js';
import { bodyLocalState } from './solar.js';
import { drawPart, drawEngine, drawPlume, drawGlow, partLayer, rgb, cylGrad } from './draw-parts.js';
import { fmtDist } from './format.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123; return x - Math.floor(x); }
function hash2(x, y) { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); }
function vnoise(x, y) {
  const xi = Math.floor(x); const yi = Math.floor(y);
  const xf = x - xi; const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf); const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi); const b = hash2(xi + 1, yi); const c = hash2(xi, yi + 1); const d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm2(x, y, o = 5) { let s = 0; let a = 0.5; let f = 1; let n = 0; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); n += a; a *= 0.5; f *= 2.03; } return s / n; }

function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// —— Planet textures ——
const discCache = new Map();
function planetDisc(body, size = 640) {
  const key = body.id + size;
  if (discCache.has(key)) return discCache.get(key);
  const c = mk(size, size);
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const A = (body.colorA || [0.5, 0.5, 0.5]).map((x) => x * 255);
  const B = (body.colorB || [0.3, 0.3, 0.3]).map((x) => x * 255);
  const kind = body.kind;
  const half = size / 2;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px - half) / half;
      const y = (py - half) / half;
      const rr = x * x + y * y;
      const i = (py * size + px) * 4;
      if (rr > 1) { img.data[i + 3] = 0; continue; }
      const z = Math.sqrt(1 - rr);
      const lon = Math.atan2(x, z);
      const lat = Math.asin(clamp(y, -1, 1));
      const u = lon * 1.6;
      const v = lat * 1.6;
      let col;
      if (kind === 'earth') {
        const n = fbm2(u * 1.8 + 3, v * 1.8 + 7, 6);
        const land = n > 0.53;
        const ice = Math.abs(lat) > 1.2 + (fbm2(u * 4, v * 4, 3) - 0.5) * 0.25;
        if (ice) col = [232, 238, 244];
        else if (land) {
          const dry = fbm2(u * 3 + 11, v * 3, 4);
          const m = clamp((n - 0.53) * 9, 0, 1);
          col = dry > 0.55 ? mix([150, 128, 88], [186, 160, 110], m) : mix([54, 84, 44], [92, 104, 60], m);
          col = mix(col, [120, 110, 90], clamp((n - 0.66) * 6, 0, 1));
        } else {
          const deep = clamp((0.53 - n) * 5, 0, 1);
          col = mix([34, 92, 140], [10, 38, 82], deep);
        }
        const cl = fbm2(u * 2.6 + 50, v * 3.4 + 20, 6);
        const cloud = clamp((cl - 0.5) * 3.2, 0, 1) * 0.92;
        col = mix(col, [246, 248, 252], cloud);
      } else if (kind === 'moon' || kind === 'mercury' || kind === 'rock' || kind === 'tiny') {
        const n = fbm2(u * 3 + 1, v * 3 + 2, 6);
        const crater = Math.pow(Math.max(0, Math.sin(fbm2(u * 9, v * 9, 3) * 30)), 18);
        const mare = clamp((fbm2(u * 1.3 + 9, v * 1.3, 4) - 0.55) * 4, 0, 1);
        col = mix(mix(A, B, n), mix(A, B, 1) .map((q) => q * 0.7), mare * 0.8);
        col = col.map((q) => q * (1 - crater * 0.25));
      } else if (kind === 'mars') {
        const n = fbm2(u * 2.4 + 4, v * 2.4, 6);
        col = mix([196, 108, 60], [120, 60, 36], clamp((n - 0.4) * 2.2, 0, 1));
        if (Math.abs(lat) > 1.3) col = mix(col, [236, 230, 224], 0.85);
      } else if (kind === 'gas' || kind === 'ice') {
        const band = Math.sin(lat * 14 + fbm2(u * 2, v * 6, 4) * 5);
        col = mix(A, B, 0.5 + band * 0.35);
      } else if (kind === 'venus') {
        const n = fbm2(u * 1.5, v * 4 + 3, 5);
        col = mix(A, B, n);
      } else {
        const n = fbm2(u * 2.5, v * 2.5, 5);
        col = mix(A, B, n);
      }
      const limb = 0.55 + 0.45 * Math.pow(z, 0.5);
      img.data[i] = col[0] * limb; img.data[i + 1] = col[1] * limb; img.data[i + 2] = col[2] * limb; img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  discCache.set(key, c);
  return c;
}

// —— Puff sprites (volumetric-looking smoke/steam) ——
function makePuff(light, dark, seed, soft = 1) {
  const S = 128;
  const c = mk(S, S);
  const g = c.getContext('2d');
  const blobs = 9;
  for (let k = 0; k < blobs; k++) {
    const a = hash(seed * 31 + k) * TAU;
    const r = (k === 0 ? 0 : 0.18 + hash(seed * 7 + k) * 0.16) * S;
    const x = S / 2 + Math.cos(a) * r;
    const y = S / 2 + Math.sin(a) * r * 0.8;
    const br = S * (0.16 + hash(seed * 3 + k * 5) * 0.12);
    const gr = g.createRadialGradient(x - br * 0.35, y - br * 0.4, br * 0.1, x, y, br);
    gr.addColorStop(0, rgb(light, 0.95));
    gr.addColorStop(0.55, rgb(mix(light, dark, 0.5), 0.75 * soft));
    gr.addColorStop(1, rgb(dark, 0));
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, br, 0, TAU); g.fill();
  }
  // Soft overall falloff so sprite edges never show.
  g.globalCompositeOperation = 'destination-in';
  const m = g.createRadialGradient(S / 2, S / 2, S * 0.18, S / 2, S / 2, S * 0.5);
  m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = m; g.fillRect(0, 0, S, S);
  return c;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  let dpr = 1;
  let W = 1;
  let H = 1;
  const V = { cx: 0, cy: 0, up: Math.PI / 2, s: 1 };
  const hits = { moon: null };
  const icons = new Map();
  const particles = [];
  const debris = [];
  const MAXP = 620;
  let quality = 'high';
  const sprites = {
    steam: [0, 1, 2, 3].map((k) => makePuff([250, 250, 252], [150, 156, 166], k + 1)),
    smoke: [0, 1, 2].map((k) => makePuff([196, 192, 186], [96, 92, 88], k + 11)),
    dust: [0, 1, 2].map((k) => makePuff([214, 202, 184], [128, 118, 104], k + 21)),
    fire: [0, 1].map((k) => makePuff([255, 230, 170], [255, 110, 30], k + 31, 0.9)),
    soot: [0, 1].map((k) => makePuff([80, 76, 72], [30, 28, 26], k + 41)),
  };
  const stars = Array.from({ length: 420 }, (_, i) => ({ x: hash(i * 3.1), y: hash(i * 7.7 + 1), m: Math.pow(hash(i * 1.3 + 2), 6), t: hash(i + 9) }));
  const fairingSeen = new Set();
  let lastSepT = -10;
  let hotT = -10;

  function resize(cssW, cssH, q) {
    quality = q || quality;
    const cap = quality === 'low' ? 1 : quality === 'medium' ? 1.5 : 2;
    dpr = Math.min(window.devicePixelRatio || 1, cap);
    W = cssW; H = cssH;
    canvas.width = Math.max(2, Math.floor(cssW * dpr));
    canvas.height = Math.max(2, Math.floor(cssH * dpr));
  }

  function w2s(x, y) {
    const dx = x - V.cx; const dy = y - V.cy;
    const a = Math.PI / 2 - V.up;
    const c = Math.cos(a); const s = Math.sin(a);
    return [W / 2 + (c * dx - s * dy) * V.s, H / 2 - (s * dx + c * dy) * V.s];
  }
  function s2w(sx, sy) {
    const rx = (sx - W / 2) / V.s; const ry = -(sy - H / 2) / V.s;
    const a = -(Math.PI / 2 - V.up);
    const c = Math.cos(a); const s = Math.sin(a);
    return { x: V.cx + c * rx - s * ry, y: V.cy + s * rx + c * ry };
  }
  /** Put the context in a local frame at world (x, y) whose +y points along world angle ang. */
  function frame(x, y, ang, scale = 1) {
    const [sx, sy] = w2s(x, y);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.translate(sx, sy);
    ctx.rotate(-(ang - V.up));
    ctx.scale(V.s * scale, -V.s * scale);
  }
  function wrapAng(a) { return ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; }
  function screenSpace() { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }

  // —— Particles ——
  function spawn(kind, x, y, vx, vy, life, size, grow, alpha = 1) {
    if (particles.length >= MAXP) particles.splice(0, particles.length - MAXP + 1);
    const set = sprites[kind] || sprites.smoke;
    particles.push({ kind, x, y, vx, vy, life, max: life, size, grow, alpha, img: set[(Math.random() * set.length) | 0], rot: Math.random() * TAU, spin: (Math.random() - 0.5) * 0.4 });
  }
  function updateParticles(dt, body) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      const drag = p.kind === 'fire' ? 2.2 : 1.1;
      p.vx *= Math.exp(-drag * dt);
      p.vy *= Math.exp(-drag * dt);
      if (body && (p.kind === 'steam' || p.kind === 'smoke' || p.kind === 'dust')) {
        const r = Math.hypot(p.x, p.y) || 1;
        const buoy = p.kind === 'dust' ? 0.4 : 1.6;
        p.vx += (p.x / r) * buoy * dt;
        p.vy += (p.y / r) * buoy * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.size += p.grow * dt;
      p.rot += p.spin * dt;
    }
  }
  function drawParticles(filter) {
    for (const p of particles) {
      if (filter && !filter(p)) continue;
      const [sx, sy] = w2s(p.x, p.y);
      const r = p.size * V.s;
      if (r < 0.4 || sx < -r || sy < -r || sx > W + r || sy > H + r) continue;
      const f = p.life / p.max;
      const a = p.kind === 'fire' ? f * f * p.alpha : Math.min(1, (1 - f) * 6) * Math.pow(f, 0.7) * p.alpha;
      if (a <= 0.01) continue;
      ctx.globalAlpha = a;
      ctx.globalCompositeOperation = p.kind === 'fire' ? 'lighter' : 'source-over';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(sx, sy);
      ctx.rotate(p.rot);
      ctx.drawImage(p.img, -r, -r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    screenSpace();
  }

  // —— Sky, stars, sun ——
  function drawSky(alt, starsOn) {
    screenSpace();
    const f = clamp(alt / 55000, 0, 1);
    const fe = Math.sqrt(f);
    const top = mix([38, 96, 170], [0, 0, 2], fe);
    const midc = mix([92, 150, 210], [4, 8, 20], Math.pow(f, 0.6));
    const hor = mix([196, 220, 238], [14, 30, 70], Math.pow(f, 0.75));
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgb(top));
    g.addColorStop(0.55, rgb(midc));
    g.addColorStop(1, rgb(hor));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const sa = starsOn != null ? starsOn : clamp((alt - 14000) / 30000, 0, 1);
    if (sa > 0.01) {
      for (const s of stars) {
        const tw = 0.75 + 0.25 * Math.sin(perfT * 2 + s.t * 40);
        ctx.fillStyle = 'rgba(255,255,255,' + (sa * (0.25 + s.m * 0.75) * tw) + ')';
        const z = 0.6 + s.m * 1.6;
        ctx.fillRect(s.x * W, s.y * H, z, z);
      }
    }
    // Sun glare, upper left.
    const sx = W * 0.14; const sy = H * 0.12;
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, Math.max(W, H) * 0.7);
    const sAlpha = 0.18 + 0.3 * f;
    sg.addColorStop(0, 'rgba(255,248,232,' + (0.55 + 0.4 * f) + ')');
    sg.addColorStop(0.03, 'rgba(255,244,220,' + sAlpha + ')');
    sg.addColorStop(0.25, 'rgba(255,230,200,' + sAlpha * 0.25 + ')');
    sg.addColorStop(1, 'rgba(255,230,200,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }

  // —— Planet surface ——
  function drawPlanet(body, camAlt, opts = {}) {
    const R = body.radius;
    const span = W / V.s;
    // Switch from the near landscape to the textured globe only once the globe is small enough on screen for
    // its texture to stay crisp (it used to swap in at 15-65 km wide, magnifying the texture into blocky
    // continents that did not line up with the near coastline).
    const discPx = 2 * R * V.s * dpr;
    const farA = opts.far != null ? opts.far : clamp((2400 - discPx) / 700, 0, 1);
    void span;
    const [ox, oy] = w2s(0, 0);
    const rs = R * V.s;
    // Far: textured disc, terminator, atmosphere rim.
    if (farA > 0.01) {
      screenSpace();
      const atmH = (body.atmHeight || 0) * 0.85;
      if (atmH) {
        const ag = ctx.createRadialGradient(ox, oy, rs * 0.985, ox, oy, (R + atmH) * V.s);
        ag.addColorStop(0, 'rgba(130,190,255,' + 0.85 * farA + ')');
        ag.addColorStop(0.18, 'rgba(90,150,240,' + 0.4 * farA + ')');
        ag.addColorStop(1, 'rgba(40,80,200,0)');
        ctx.fillStyle = ag;
        ctx.beginPath(); ctx.arc(ox, oy, (R + atmH) * V.s, 0, TAU); ctx.fill();
      }
      const tex = planetDisc(body, body.id === 'earth' ? 1536 : 512);
      ctx.save();
      ctx.globalAlpha = farA;
      ctx.translate(ox, oy);
      ctx.rotate(-(Math.PI / 2 - V.up) + (opts.rot || 0));
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(tex, -rs, -rs, rs * 2, rs * 2);
      ctx.restore();
      // Terminator: light from upper left of the screen.
      const lx = -0.62; const ly = -0.78;
      const tg = ctx.createLinearGradient(ox + lx * rs, oy + ly * rs, ox - lx * rs, oy - ly * rs);
      tg.addColorStop(0, 'rgba(255,250,240,0.08)');
      tg.addColorStop(0.45, 'rgba(0,0,8,0.05)');
      tg.addColorStop(0.62, 'rgba(0,0,10,0.55)');
      tg.addColorStop(0.8, 'rgba(0,0,12,0.88)');
      tg.addColorStop(1, 'rgba(0,0,12,0.95)');
      ctx.globalAlpha = farA;
      ctx.fillStyle = tg;
      ctx.beginPath(); ctx.arc(ox, oy, rs, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      if (farA > 0.98 && !opts.near) return;
    }
    // Near: landscape profile with ocean, coast and haze.
    const camAng = Math.atan2(V.cy, V.cx);
    const halfDiag = Math.hypot(W, H) / 2 / V.s;
    const range = Math.min(Math.PI, halfDiag * 1.4 / R + 0.0005);
    const N = 220;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const a = camAng - range + (2 * range * i) / N;
      const h = sampleHeight(body.terrain, a);
      pts.push({ a, h });
    }
    const deep = R - Math.max(halfDiag * 3, 5000);
    const nearA = 1 - farA;
    screenSpace();
    ctx.globalAlpha = nearA;
    const [hx, hy] = w2s(Math.cos(camAng) * R, Math.sin(camAng) * R);
    const haze = clamp(camAlt / 30000, 0, 1);
    const gy0 = hy;
    const gy1 = Math.max(hy + 40, H);
    // Wide views: land and sea fade into one common under-surface tone so a coastline is not a hard wall.
    const wide = clamp((halfDiag - 6000) / 20000, 0, 1);
    const under = [22, 34, 42];
    // Ocean everywhere at sea level.
    if (body.ocean) {
      const og = ctx.createLinearGradient(0, gy0, 0, gy1);
      og.addColorStop(0, rgb(mix([150, 180, 200], [120, 150, 190], haze)));
      og.addColorStop(0.08, rgb(mix(mix([52, 96, 128], [70, 100, 140], haze), under, wide * 0.6)));
      og.addColorStop(0.3, rgb(mix(mix([52, 96, 128], [10, 34, 58], 0.4), under, wide)));
      og.addColorStop(1, rgb(mix([10, 34, 58], under, wide)));
      ctx.fillStyle = og;
      ctx.beginPath();
      pts.forEach((p, i) => { const [x, y] = w2s(Math.cos(p.a) * R, Math.sin(p.a) * R); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      for (let i = N; i >= 0; i -= 20) { const p = pts[i]; const [x, y] = w2s(Math.cos(p.a) * deep, Math.sin(p.a) * deep); ctx.lineTo(x, y); }
      ctx.closePath();
      ctx.fill();
      // Sun glitter on the water.
      ctx.globalCompositeOperation = 'lighter';
      const gl = ctx.createRadialGradient(W * 0.25, hy + 6, 0, W * 0.25, hy + 6, W * 0.4);
      gl.addColorStop(0, 'rgba(255,240,210,' + (0.22 * (1 - wide)) + ')'); gl.addColorStop(1, 'rgba(255,240,210,0)');
      ctx.fillStyle = gl;
      ctx.fillRect(0, hy, W, H - hy);
      ctx.globalCompositeOperation = 'source-over';
    }
    // Land runs.
    const lg = ctx.createLinearGradient(0, gy0, 0, gy1);
    const landTop = body.kind === 'earth' ? [156, 166, 150] : mix((body.colorA || [0.6, 0.6, 0.6]).map((x) => x * 255), [200, 200, 210], 0.3);
    const landMid = body.kind === 'earth' ? [86, 102, 62] : (body.colorA || [0.5, 0.5, 0.5]).map((x) => x * 220);
    const landLow = body.kind === 'earth' ? [44, 58, 34] : (body.colorB || [0.3, 0.3, 0.3]).map((x) => x * 200);
    lg.addColorStop(0, rgb(mix(landTop, [150, 170, 200], haze)));
    lg.addColorStop(0.1, rgb(mix(mix(landMid, [120, 140, 170], haze * 0.8), under, wide * 0.6)));
    lg.addColorStop(0.3, rgb(mix(mix(landMid, landLow, 0.4), under, wide)));
    lg.addColorStop(1, rgb(mix(landLow, under, wide)));
    ctx.fillStyle = lg;
    let i = 0;
    while (i <= N) {
      if (body.ocean && pts[i].h <= 0) { i++; continue; }
      const start = i;
      while (i <= N && !(body.ocean && pts[i].h <= 0)) i++;
      const end = Math.min(N, i);
      ctx.beginPath();
      for (let k = start; k <= end; k++) {
        const p = pts[k];
        const r = R + Math.max(0, p.h);
        const [x, y] = w2s(Math.cos(p.a) * r, Math.sin(p.a) * r);
        if (k === start) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let k = end; k >= start; k -= Math.max(1, ((end - start) / 6) | 0)) {
        const p = pts[k];
        const [x, y] = w2s(Math.cos(p.a) * deep, Math.sin(p.a) * deep);
        ctx.lineTo(x, y);
      }
      const p0 = pts[start];
      const [x0, y0] = w2s(Math.cos(p0.a) * deep, Math.sin(p0.a) * deep);
      ctx.lineTo(x0, y0);
      ctx.closePath();
      ctx.fill();
      // Beach / ridge highlight.
      ctx.strokeStyle = 'rgba(210,200,170,0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let k = start; k <= end; k++) {
        const p = pts[k];
        const r = R + Math.max(0, p.h);
        const [x, y] = w2s(Math.cos(p.a) * r, Math.sin(p.a) * r);
        if (k === start) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // Aerial perspective band at the horizon.
    if (body.atmHeight) {
      const hz = ctx.createLinearGradient(0, hy - 30, 0, hy + 60);
      hz.addColorStop(0, 'rgba(220,232,245,0)');
      hz.addColorStop(0.35, 'rgba(220,232,245,' + (0.35 * (1 - haze * 0.5)) + ')');
      hz.addColorStop(1, 'rgba(220,232,245,0)');
      ctx.fillStyle = hz;
      ctx.fillRect(0, hy - 30, W, 90);
    }
    ctx.globalAlpha = 1;
  }

  // —— Clouds ——
  function drawClouds(sim, body, camAlt) {
    // Cloud sprites belong to the near view: fade them out as the view widens and the globe (with its own
    // cloud layer) takes over, instead of leaving a scattered ring of specks floating over the horizon.
    const cloudA = clamp((V.s - 0.006) / 0.03, 0, 1) * (1 - clamp((2400 - 2 * body.radius * V.s * dpr) / 700, 0, 1));
    if (body.id !== 'earth' || cloudA <= 0.01) return;
    const site = sim.launchAngle || 0.35;
    const camAng = Math.atan2(V.cy, V.cx);
    for (let k = -120; k <= 220; k++) {
      if (hash(k * 1.7) < 0.42) continue;
      const a = site + k * 0.0032;
      if (Math.abs(a - camAng) * body.radius > W / V.s + 3000) continue;
      const alt = 2400 + hash(k * 3.3) * 3600;
      const size = 260 + hash(k * 9.1) * 520;
      for (let j = 0; j < 5; j++) {
        const off = (j - 2) * size * 0.45;
        const aa = a + off / body.radius;
        const al = alt + (hash(k * 5 + j) - 0.5) * size * 0.3;
        const r = body.radius + al;
        const [sx, sy] = w2s(Math.cos(aa) * r, Math.sin(aa) * r);
        const px = size * (0.7 + hash(k + j * 2) * 0.6) * V.s;
        if (sx < -px || sx > W + px || sy < -px || sy > H + px) continue;
        ctx.globalAlpha = 0.8 * cloudA;
        ctx.drawImage(sprites.steam[(k + j) & 3], sx - px, sy - px * 0.55, px * 2, px * 1.1);
      }
    }
    ctx.globalAlpha = 1;
  }

  // —— Pads, drone ship, tower ——
  function drawSites(sim, body, t) {
    let pads = [];
    try { pads = worldPlatforms(sim); } catch { pads = []; }
    for (const pad of pads) {
      if (pad.body !== body.id) continue;
      const h = Math.max(0, sampleHeight(body.terrain, pad.angle));
      const r = body.radius + (pad.kind === 'barge' ? 0 : h);
      const x = Math.cos(pad.angle) * r; const y = Math.sin(pad.angle) * r;
      const [sx, sy] = w2s(x, y);
      if (sx < -400 * V.s - 50 || sx > W + 400 * V.s + 50 || sy < -300 * V.s - 50 || sy > H + 300 * V.s + 50) continue;
      frame(x, y, pad.angle);
      if (pad.kind === 'barge') drawBarge(pad, t);
      else drawPad(pad, sim);
    }
    screenSpace();
  }
  function drawPad(pad, sim) {
    // Concrete apron, flame trench, water tower, lightning masts.
    let g = ctx.createLinearGradient(0, -6, 0, 1);
    g.addColorStop(0, '#5d5f60'); g.addColorStop(1, '#a3a5a4');
    ctx.fillStyle = g;
    ctx.fillRect(-160, -8, 320, 8.3);
    ctx.fillStyle = '#b9bab8';
    ctx.fillRect(-60, 0, 120, 1.2);
    ctx.fillStyle = '#1a1714';
    ctx.fillRect(-9, -0.2, 18, 1.5);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let k = -150; k < 150; k += 12) ctx.fillRect(k, 0.3, 0.2, 0.9);
    if (pad.catch || pad.kind === 'tower') {
      drawTower(pad, sim);
      return;
    }
    // Launch tower (fixed service structure) beside the vehicle.
    const tx = -16;
    ctx.fillStyle = '#2f3134';
    ctx.fillRect(tx - 4, 1, 8, 82);
    lattice(tx - 4, 1, 8, 82, 4);
    ctx.fillStyle = '#3a3c40';
    ctx.fillRect(tx - 5, 82, 10, 3);
    ctx.fillStyle = '#d33';
    ctx.fillRect(tx - 0.3, 85, 0.6, 6);
    // Crew access arm.
    ctx.fillStyle = '#4a4c50';
    ctx.fillRect(tx + 4, 58, 9.5, 1.6);
    // Water tower and masts in the distance.
    ctx.fillStyle = '#6f7378';
    ctx.fillRect(70, 1, 1.4, 50); ctx.fillRect(-90, 1, 1.4, 60);
    ctx.fillStyle = '#9ea3a8';
    ctx.beginPath(); ctx.ellipse(110, 40, 8, 6, 0, 0, TAU); ctx.fill();
    ctx.fillRect(108.5, 1, 3, 36);
  }
  function lattice(x, y, w, h, step) {
    ctx.strokeStyle = 'rgba(120,124,130,0.7)';
    ctx.lineWidth = 0.25;
    ctx.beginPath();
    for (let k = 0; k < h; k += step) {
      ctx.moveTo(x, y + k); ctx.lineTo(x + w, y + k + step);
      ctx.moveTo(x + w, y + k); ctx.lineTo(x, y + k + step);
      ctx.moveTo(x, y + k); ctx.lineTo(x + w, y + k);
    }
    ctx.stroke();
  }
  function drawTower(pad, sim) {
    // Mechazilla: steel lattice, two catch arms at catch height, the launch mount.
    const tx = 21;
    ctx.fillStyle = cylGrad(ctx, 10, [70, 72, 76], 0.15, true);
    ctx.save(); ctx.translate(tx, 0);
    ctx.fillRect(-5, 1, 10, 146);
    ctx.restore();
    lattice(tx - 5, 1, 10, 146, 5);
    ctx.fillStyle = '#2a2b2e';
    ctx.fillRect(tx - 6, 146, 12, 4);
    ctx.fillStyle = '#e33';
    ctx.fillRect(tx - 0.3, 150, 0.6, 5);
    // Catch arms.
    const ay = pad.catchAlt || 72;
    let caught = false;
    for (const v of sim.vessels) if (v.caught) caught = true;
    const open = caught ? 0.0 : 0.22;
    for (const side of [1, -1]) {
      ctx.save();
      ctx.translate(tx - 5, ay + side * 1.6);
      ctx.rotate(side * open);
      ctx.fillStyle = '#3a3c40';
      ctx.fillRect(-26, -1.1, 26, 2.2);
      lattice(-26, -1.1, 26, 2.2, 2.2);
      ctx.fillStyle = '#d8d8d4';
      ctx.fillRect(-26, -0.6, 3, 1.2);
      ctx.restore();
    }
    ctx.fillStyle = '#5a5c60';
    ctx.fillRect(tx - 7, ay - 4, 3, 8);
    // Orbital launch mount.
    ctx.fillStyle = cylGrad(ctx, 18, [96, 98, 102], 0.12, true);
    ctx.fillRect(-9, 1, 18, 3.2);
    ctx.fillStyle = '#3a3c40';
    for (const lx of [-8, -3, 3, 8]) ctx.fillRect(lx - 0.6, 1, 1.2, 3.2);
  }
  function drawBarge(pad, t) {
    // Of Course I Still Love You: grey hull, black deck, landing target, thruster pods, gentle swell.
    const deck = pad.deck || 8;
    const roll = Math.sin(t * 0.7) * 0.012;
    ctx.save();
    ctx.translate(0, Math.sin(t * 0.9) * 0.25);
    ctx.rotate(roll);
    const hull = ctx.createLinearGradient(0, -3, 0, deck);
    hull.addColorStop(0, '#2e3236'); hull.addColorStop(1, '#6a6f74');
    ctx.fillStyle = hull;
    ctx.beginPath(); ctx.moveTo(-36, deck); ctx.lineTo(36, deck); ctx.lineTo(33, -3); ctx.lineTo(-33, -3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#1b1c1e';
    ctx.fillRect(-34, deck - 0.6, 68, 0.8);
    ctx.fillStyle = 'rgba(240,200,60,0.85)';
    ctx.fillRect(-6, deck + 0.2, 12, 0.18);
    ctx.fillStyle = '#d9d9d6';
    ctx.fillRect(-1.2, deck + 0.2, 2.4, 0.18);
    // Blast walls and thruster pods.
    ctx.fillStyle = '#3a3e42';
    ctx.fillRect(-36, deck, 4, 3.4); ctx.fillRect(32, deck, 4, 3.4);
    ctx.fillStyle = '#52575c';
    ctx.fillRect(-30, -4, 5, 2); ctx.fillRect(25, -4, 5, 2);
    ctx.restore();
    // Wake.
    ctx.fillStyle = 'rgba(230,240,250,0.35)';
    ctx.fillRect(-40, -0.4, 80, 0.5);
  }

  // —— Vessels ——
  function vesselGeom(v) {
    let m = 0; let cx = 0; let cy = 0;
    let minY = Infinity; let maxY = -Infinity;
    for (const p of v.parts) {
      if (p.gone) continue;
      const d = getPart(p.defId);
      const pm = d.dry + (p.fuel || 0);
      m += pm; cx += p.ox * pm; cy += p.oy * pm;
    }
    if (m <= 0) return null;
    cx /= m; cy /= m;
    for (const p of v.parts) {
      if (p.gone) continue;
      const d = getPart(p.defId);
      minY = Math.min(minY, p.oy - d.h / 2);
      maxY = Math.max(maxY, p.oy + d.h / 2);
    }
    return { cx, cy, minY, maxY, h: maxY - minY };
  }

  function partFrameTransform(p) {
    let rot = p.rot || 0;
    let flip = p.flip || 1;
    if (Math.abs(Math.abs(rot) - Math.PI) < 0.02) { rot = 0; flip = -flip; }
    return { rot, flip };
  }

  // —— Upper-stage engine covers ——
  // Every upper-stage engine sits inside an interstage / fairing shell until the stage below it separates.
  // The shell then breaks into panels that are pushed sideways, tumble and fall away, and fade out once clear.
  const covers = new Map(); // vessel id:engine uid -> covered last frame
  function engineCover(v, p, d, byUid) {
    if (!d.engine) return null;
    let best = null;
    for (const q of v.parts) {
      if (q.gone || q === p) continue;
      const qd = getPart(q.defId);
      if (!qd.decoupler || qd.radial) continue;
      if (q.oy >= p.oy - 0.01) continue;
      if (Math.abs(q.ox - p.ox) > (qd.w + d.w) / 2) continue;
      if (!best || q.oy > best.q.oy) best = { q, qd };
    }
    if (!best) return null;
    // Hot staging: the shell lets go the moment the upper engines light, so the plume reads through the vents.
    if (v.pending && best.qd.hot) return null;
    // Shell diameter follows the stage it belongs to (the tank above the engines), not a wider separator below.
    let above = null;
    for (const q of v.parts) {
      if (q.gone || q === p) continue;
      const qd = getPart(q.defId);
      if (qd.engine || qd.radial || q.oy <= p.oy || Math.abs(q.ox - p.ox) > 0.5) continue;
      if (!above || q.oy < above.q.oy) above = { q, qd };
    }
    const w = (above ? Math.max(above.qd.w, d.w * 0.9) : Math.max(best.qd.w, d.w)) * 1.005;
    const y0 = p.oy - d.h / 2 - 0.05;
    const y1 = p.oy + d.h / 2 + 0.1;
    const id = best.q.defId;
    const style = id === 'hot-ring' ? 'steel' : id === 'interstage' ? 'carbon' : 'white';
    return { w, y0, y1, style, key: v.id + ':' + p.uid };
  }
  function drawShell(ctx, c, x0, x1) {
    // x0..x1 in units of half-width (-1..1): full shell or one panel.
    const w = c.w, h = c.y1 - c.y0, yc = (c.y0 + c.y1) / 2;
    ctx.save();
    ctx.beginPath(); ctx.rect(x0 * w / 2, c.y0, (x1 - x0) * w / 2, h); ctx.clip();
    const base = c.style === 'carbon' ? [34, 35, 38] : c.style === 'steel' ? [150, 152, 156] : [228, 228, 224];
    ctx.fillStyle = cylGrad(ctx, w, base, c.style === 'carbon' ? 0.1 : 0.16, c.style !== 'white');
    ctx.fillRect(-w / 2, c.y0, w, h);
    if (c.style === 'steel') {
      // Stainless: faint vertical panel seams and the ring of hot-staging vents at the bottom.
      ctx.fillStyle = 'rgba(60,62,66,0.35)';
      for (let k = 1; k < 8; k++) ctx.fillRect(-w / 2 + (w * k) / 8 - 0.02, c.y0, 0.04, h);
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(-w * 0.2, c.y0, w * 0.06, h);
    } else if (c.style === 'white') {
      ctx.strokeStyle = 'rgba(0,0,0,0.16)'; ctx.lineWidth = 0.05;
      for (let k = 1; k < 6; k++) { const x = -w / 2 + (w * k) / 6; ctx.beginPath(); ctx.moveTo(x, c.y0); ctx.lineTo(x, c.y1); ctx.stroke(); }
      ctx.fillStyle = 'rgba(20,20,24,0.85)';
      ctx.fillRect(-w / 2, yc - h * 0.06, w, h * 0.12); // separation band
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      for (let y = c.y0; y < c.y1; y += 0.3) ctx.fillRect(-w / 2, y, w, 0.04);
    }
    // End rings.
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(-w / 2, c.y0, w, Math.min(0.16, h * 0.06));
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(-w / 2, c.y1 - Math.min(0.1, h * 0.04), w, Math.min(0.1, h * 0.04));
    // Cylindrical shading at the edges.
    const sh = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    sh.addColorStop(0, 'rgba(0,0,0,0.45)'); sh.addColorStop(0.15, 'rgba(0,0,0,0)');
    sh.addColorStop(0.85, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = sh; ctx.fillRect(-w / 2, c.y0, w, h);
    ctx.restore();
  }
  function releaseShell(v, c, geo, sim) {
    const w = localToWorld(0 - geo.cx, (c.y0 + c.y1) / 2 - geo.cy, v.angle);
    // position of the shell centre relative to the vessel origin (centre of mass)
    const cx = (c.ox || 0) - geo.cx;
    const off = localToWorld(cx, (c.y0 + c.y1) / 2 - geo.cy, v.angle);
    for (const side of [-1, 1]) {
      const sdx = localToWorld(side, 0, v.angle);
      const back = localToWorld(0, -1, v.angle);
      const ox = c.wx != null ? c.wx : v.x + off.x; const oy = c.wy != null ? c.wy : v.y + off.y;
      debris.push({
        shell: c, x: ox + sdx.x * c.w * 0.25, y: oy + sdx.y * c.w * 0.25,
        vx: v.vx + sdx.x * 3.2 + back.x * 1.2, vy: v.vy + sdx.y * 3.2 + back.y * 1.2,
        ang: v.angle, av: side * -0.7, side, life: 16, maxLife: 16, soi: v.soi,
      });
    }
    void w; void sim;
  }

  function drawVessel(v, body, sim, t, opts = {}) {
    const geo = vesselGeom(v);
    if (!geo) return;
    const alt = Math.hypot(v.x, v.y) - body.radius;
    const atm = atmosphere(body, Math.max(0, alt));
    const pxH = geo.h * V.s;
    // True scale at every zoom: the craft is never inflated against the pad, tower, ground or other stages
    // (that made distances look wrong when zoomed out). A clean marker takes over once it is a few pixels tall.
    const boost = 1;
    void pxH;
    const [vsx, vsy] = w2s(v.x, v.y);
    const reach = (geo.h * 4 + 200) * V.s * boost;
    if (vsx < -reach || vsx > W + reach || vsy < -reach || vsy > H + reach) return;
    frame(v.x, v.y, v.angle, boost);
    const base = ctx.getTransform();
    const scorch = Math.max(v.scorch || 0, Math.min(1, (v.heat || 0) / 900000));
    v.scorch = Math.max(v.scorch || 0, scorch * 0.6);
    const byUid = new Map(v.parts.map((p) => [p.uid, p]));
    const ordered = v.parts.filter((p) => !p.gone).map((p) => ({ p, d: getPart(p.defId) }))
      .sort((a, b) => partLayer(a.d, a.p) - partLayer(b.d, b.p) || Math.abs(b.p.ox) - Math.abs(a.p.ox));
    const hasFairing = ordered.some((o) => o.d.fairing);
    const engines = [];
    const hot = v.pending ? 1 : clamp(1 - (sim.t - hotT) / 0.8, 0, 1);
    for (const { p, d } of ordered) {
      if (p.inside && hasFairing) continue;
      let { rot, flip } = partFrameTransform(p);
      let hang = 0; let hangX = 0;
      if (d.engine && rot) {
        // Engines on a thrust ring fire straight down (that is how the physics treats them): hang them
        // under the rim, nozzles down, instead of drawing them sideways.
        const par = byUid.get(p.parent);
        const pd = par && getPart(par.defId);
        if (pd && (pd.shape === 'leviring' || /ring/.test(par.defId))) { rot = 0; flip = 1; hang = -d.h * 0.3; hangX = -Math.sign(p.ox - par.ox) * (d.w * 0.5 + 0.8); }
      }
      ctx.setTransform(base);
      ctx.translate(p.ox - geo.cx + hangX, p.oy - geo.cy + hang);
      ctx.rotate(rot);
      ctx.scale(flip, 1);
      const info = { t, gear: v.gear, scorch: v.scorch, chute: v.chute, sail: v.sail, bottom: geo.minY - p.oy, hot: d.shape === 'hotring' ? hot : 0, open: !!p.open };
      if (d.chute) {
        const kind = d.chuteKind || (p.defId === 'drogue' ? 'drogue' : 'main');
        const anyDrogue = v.parts.some((q) => !q.gone && getPart(q.defId).chuteKind === 'drogue');
        const up = !v.chute ? 0 : !d.chuteKind ? v.chute : kind === 'drogue' ? (v.chute === 1 || !anyDrogue ? 1 : 0) : (v.chute >= 2 ? 2 : 0);
        info.chute = v.chuteCut ? 0 : up; info.chuteCount = d.chuteCount || 1; info.ripped = !!p.ripped;
        info.collapsed = false;
        info.infl = Math.min(1, Math.max(0.15, (v.chuteT ?? 99) / 4)); info.chuteKind = kind;
        // Canopies stream up the airflow, not along the capsule.
        // World direction behind the capsule (opposite its air-relative motion), expressed in this part's frame.
        const behind = Math.hypot(v.vx, v.vy) > 0.5 ? Math.atan2(-v.vy, -v.vx) : v.angle;
        info.chuteLean = -flip * (wrapAng(behind - v.angle) - rot);
      }
      if (d.shape === 'interstage') {
        const parent = byUid.get(p.parent);
        if (parent && getPart(parent.defId).engine) info.extendUp = getPart(parent.defId).h + 0.15;
      }
      if (d.engine) {
        const bells = drawEngine(ctx, d, p, info);
        engines.push({ m: ctx.getTransform(), bells, d, p });
      } else {
        drawPart(ctx, p, d, info);
      }
    }
    // Upper-stage engine shells (drawn over the engines, under nothing that matters: flaps sit beside the hull).
    {
      const seen = new Set();
      for (const { p, d } of ordered) {
        if (!d.engine) continue;
        const c = engineCover(v, p, d, byUid);
        const key = v.id + ':' + p.uid;
        seen.add(key);
        const was = covers.get(key);
        if (c) {
          c.ox = p.ox;
          // Remember where the shell is in the world this frame; the release uses it, so a split or a
          // centre-of-mass jump on the staging frame cannot spawn the panels somewhere else on the stack.
          { const o = localToWorld(p.ox - geo.cx, (c.y0 + c.y1) / 2 - geo.cy, v.angle); c.wx = v.x + o.x; c.wy = v.y + o.y; c.wang = v.angle; }
          ctx.setTransform(base);
          ctx.translate(p.ox - geo.cx, -geo.cy);
          drawShell(ctx, c, -1, 1);
          covers.set(key, c);
        } else {
          if (was) releaseShell(v, was, geo, sim);
          covers.delete(key);
        }
      }
      void seen;
    }
    // Exhaust pass. Near the ground the flame is cut off at the deck/terrain (it splashes into the dust instead of shining through the ground).
    let clipped = false;
    if (engines.length && alt < 900) {
      const rad = Math.atan2(v.y, v.x);
      let gr = body.radius + Math.max(0, sampleHeight(body.terrain, rad));
      try {
        for (const pl of worldPlatforms(sim)) {
          if (pl.body !== body.id) continue;
          let da = rad - pl.angle; da = Math.atan2(Math.sin(da), Math.cos(da));
          if (Math.abs(da) * body.radius < 90 && pl.deck != null) gr = Math.max(gr, body.radius + pl.deck);
        }
      } catch { /* no platforms */ }
      const ux = Math.cos(rad); const uy = Math.sin(rad);
      const tx = -uy; const ty = ux;
      const gx = ux * gr; const gy = uy * gr;
      const far = 5000;
      const pts = [[gx - tx * far, gy - ty * far], [gx + tx * far, gy + ty * far], [gx + tx * far + ux * far, gy + ty * far + uy * far], [gx - tx * far + ux * far, gy - ty * far + uy * far]].map(([x, y]) => w2s(x, y));
      ctx.save();
      clipped = true;
      screenSpace();
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.clip();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const e of engines) {
      const thr = e.p.thrNow || 0;
      if (thr < 0.01) continue;
      if (opts.boost && atm.frac > 0.08) {
        // Remember where the hot exhaust is on screen for the heat-shimmer pass.
        const L = e.d.w * (10 + 8 * thr);
        for (const [px, py] of [[-e.d.w * 1.3, -e.d.h / 2 - L * 0.4], [e.d.w * 1.3, -e.d.h / 2 - L * 0.4], [-e.d.w * 2, -e.d.h / 2 - L], [e.d.w * 2, -e.d.h / 2 - L]]) {
          const q = e.m.transformPoint(new DOMPoint(px, py));
          const sh = shimmer || (shimmer = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, k: 0 });
          sh.x0 = Math.min(sh.x0, q.x); sh.x1 = Math.max(sh.x1, q.x);
          sh.y0 = Math.min(sh.y0, q.y); sh.y1 = Math.max(sh.y1, q.y);
          sh.k = Math.max(sh.k, thr * Math.min(1, atm.frac * 1.5));
        }
      }
      const lit = e.bells.filter((b) => b.lit);
      const many = lit.length > 9;
      const gim = e.p.gimNow || 0;
      const type = e.d.plume;
      if (many) {
        // Merged column for the big cluster, then individual cores on the visible ring.
        const xs = lit.map((b) => b.x);
        const span = Math.max(...xs) - Math.min(...xs) + 1.3;
        ctx.setTransform(e.m);
        ctx.translate(0, -e.d.h / 2 - 0.2);
        ctx.rotate(gim);
        drawPlume(ctx, span * 0.95, type, thr, atm.frac, t, e.p.uid, { scale: 0.75, alpha: 0.8, diamonds: false });
      }
      if (!many && lit.length >= 3) {
        // Neighbouring plumes merge into one column a short way below the cluster.
        const xs = lit.map((b) => b.x);
        const span = Math.max(...xs) - Math.min(...xs) + lit[0].ew;
        ctx.setTransform(e.m);
        ctx.translate(0, lit[0].y);
        ctx.rotate(gim);
        const f1 = e.d.shape === 'f1five';
        drawPlume(ctx, span * (f1 ? 1.05 : 0.92), type, thr, atm.frac, t, e.p.uid + 0.5, { scale: f1 ? 1.15 : 0.7, alpha: f1 ? 0.85 : 0.55, diamonds: false });
        if (f1 && atm.frac > 0.2) {
          // F-1 signature: the fuel-rich turbine exhaust wraps the flame in a dark, sooty sheath right
          // below the nozzles before it ignites a few metres down.
          ctx.globalCompositeOperation = 'source-over';
          const sh = lit[0].ew * 1.5;
          const sg = ctx.createLinearGradient(0, 0, 0, -sh);
          sg.addColorStop(0, 'rgba(34,26,20,' + (0.75 * thr * atm.frac) + ')');
          sg.addColorStop(0.55, 'rgba(60,40,26,' + (0.45 * thr * atm.frac) + ')');
          sg.addColorStop(1, 'rgba(90,60,30,0)');
          ctx.fillStyle = sg;
          for (const b of lit) {
            if (b.fixed) continue;
            ctx.beginPath();
            ctx.ellipse(b.x, -sh * 0.45, b.ew * 0.62, sh * 0.55, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalCompositeOperation = 'lighter';
        }
      }
      const front = many ? lit.filter((b) => b.z > -0.35) : lit;
      for (const b of front) {
        ctx.setTransform(e.m);
        ctx.translate(b.x, b.y);
        ctx.rotate(b.fixed ? 0 : gim);
        drawPlume(ctx, b.ew, type, thr, atm.frac, t, e.p.uid * 7 + b.x, { scale: many ? 0.55 : 1, alpha: many ? 0.7 : 1, env: many ? 0.3 : lit.length >= 3 ? 0.38 : 1 });
      }
      ctx.setTransform(e.m);
      const glowR = (e.d.w * 3.5 + 6) * (1 + (1 - atm.frac) * 1.5);
      drawGlow(ctx, 0, -e.d.h / 2 - e.d.w * 0.6, glowR, type === 'methalox' && atm.frac < 0.5 ? [190, 170, 255] : [255, 170, 80], 0.22 * thr);
    }
    if (clipped) { ctx.restore(); ctx.globalCompositeOperation = 'lighter'; }
    // Hot-staging vent flames.
    if (hot > 0.02) {
      for (const { p, d } of ordered) {
        if (d.shape !== 'hotring') continue;
        for (const side of [1, -1]) {
          ctx.setTransform(base);
          ctx.translate(p.ox - geo.cx + side * d.w / 2, p.oy - geo.cy);
          ctx.rotate(side * Math.PI / 2 + side * 0.25);
          drawPlume(ctx, 1.6, 'methalox', hot, 1, t, side, { scale: 1.2, diamonds: false });
        }
      }
    }
    // Released main canopies lie deflated on the ground or water beside the capsule.
    if (v.chuteCut && v.landed) {
      const mains = v.parts.filter((q) => !q.gone && !q.ripped && getPart(q.defId).chuteKind === 'main');
      const n = mains.reduce((t, q) => t + (getPart(q.defId).chuteCount || 1), 0);
      if (n) {
        ctx.setTransform(base);
        const gy = geo.minY - geo.cy;
        let gw2 = 0; for (const q of v.parts) if (!q.gone) gw2 = Math.max(gw2, Math.abs(q.ox - geo.cx) + getPart(q.defId).w / 2);
        for (let i = 0; i < n; i++) {
          const cw = Math.max(2.5, gw2 * 1.3); const cx = gw2 + 1.5 + cw * 0.55 + i * cw * 0.9;
          ctx.fillStyle = i % 2 ? 'rgba(232,117,46,0.92)' : 'rgba(242,240,234,0.95)';
          ctx.beginPath(); ctx.moveTo(cx - cw / 2, gy); ctx.quadraticCurveTo(cx - cw * 0.1, gy + cw * 0.28, cx + cw / 2, gy); ctx.closePath(); ctx.fill();
        }
      }
    }
    // SuperDraco abort plumes and Draco puffs from the capsule's side pods.
    if (v.superDracoOn || (v.dracoThrottle || 0) > 0) {
      const cap = v.parts.find((q) => !q.gone && getPart(q.defId).superDraco);
      if (cap) {
        const cd = getPart(cap.defId);
        for (const side of [-1, 1]) {
          ctx.setTransform(base);
          ctx.translate(cap.ox - geo.cx + side * cd.w * 0.42, cap.oy - geo.cy - cd.h * 0.1);
          ctx.globalCompositeOperation = 'lighter';
          // SuperDraco pairs are canted outward about 20 degrees from the capsule axis.
          ctx.rotate(side * 0.35);
          if (v.superDracoOn) drawPlume(ctx, 0.5, 'hypergolic', 1, 1, t, side, { scale: 1.0, diamonds: false });
          else drawPlume(ctx, 0.12, 'hypergolic', 1, 0.6, t, side, { scale: 0.4, diamonds: false });
          ctx.globalCompositeOperation = 'source-over';
        }
      }
    }
    // Re-entry plasma: a shock layer on the windward face, orange when it first lights and white-hot
    // at peak heating, trailing an ionised wake far behind the vehicle.
    const pk = v.plasma || 0;
    if (pk > 0.02 && atm.frac > 0) {
      // Colour follows the heating; brightness rises quickly so a large ship's sheath reads as clearly
      // as a capsule's from the first faint glow at the top of the atmosphere.
      const k = clamp(Math.sqrt(clamp(pk, 0, 1)) * 1.1, 0, 1);
      const va = Math.atan2(v.vy, v.vx);
      screenSpace();
      frame(v.x, v.y, va, boost);
      let gw = 0;
      for (const q of v.parts) if (!q.gone) { const qd = getPart(q.defId); gw = Math.max(gw, Math.abs(q.ox - geo.cx) * 2 + qd.w); }
      gw = Math.min(gw || geo.h * 0.4, geo.h * 1.5 + 4);
      // The vehicle's silhouette as the flow sees it: across the flow and along it.
      const rel = v.angle - va;
      const across = 0.5 * (geo.h * Math.abs(Math.sin(rel)) + gw * Math.abs(Math.cos(rel)));
      const along = 0.5 * (geo.h * Math.abs(Math.cos(rel)) + gw * Math.abs(Math.sin(rel)));
      const R = Math.max(1, across);
      const T = Math.min(R, gw * 0.75 + 1);
      const lead = along + T * 0.06;
      const flick = 0.85 + 0.15 * Math.sin(t * 37 + v.x * 0.01);
      const col = k < 0.5 ? [255, 120 + k * 160, 50 + k * 80] : [255, 200 + (k - 0.5) * 100, 130 + (k - 0.5) * 240];
      ctx.globalCompositeOperation = 'lighter';
      const sr = Math.sin(rel), cr = Math.cos(rel);
      const belly = geo.h > gw * 2.5 && Math.abs(sr) > 0.5;
      // Ionised wake.
      if (!belly) {
      // Ionised wake behind the vehicle: soft overlapping glows that fade out along the trail and across it,
      // instead of one filled outline whose straight base and sides showed as a hard-edged translucent rectangle
      // when a long body was drawn large (mobile, close zoom).
      const len = Math.max(R * 1.5, Math.min(R, gw * 2) * (3 + 7 * k));
      const wa = T < R * 0.6 ? 0.6 : 1; // a long body's broad wake is fainter per unit area
      const NW = 12;
      for (let i = 0; i < NW; i++) {
        const f = (i + 0.5) / NW;
        const wy = lead * 0.6 - f * (len + lead * 0.6);
        const wob = Math.sin(t * 2.7 + i * 1.9) * R * 0.12 * f;
        const rr = R * (1.0 + 0.5 * f) + T * 0.3;
        const fade = Math.pow(1 - f, 1.3) * Math.min(1, f * NW * 0.5 + 0.35);
        const wc = f < 0.3 ? col.map(Math.round) : f < 0.65 ? [255, 110, 150] : [200, 80, 255];
        drawGlow(ctx, wob, wy, rr, wc, 0.42 * k * flick * wa * fade);
      }
      }
      const cs = col.map(Math.round);
      if (belly) {
        // A long body flying belly-first: a soft, volumetric bow shock. The compressed layer is brightest
        // right at the tiled belly and fades outward through a curved envelope that stands off further
        // toward the ends and wraps round the nose and tail flaps. Behind it a turbulent wake trails aft.
        const ax = -sr, ay = cr;                        // nose direction in the flow frame (+y = into the flow)
        const sg = sr >= 0 ? 1 : -1; const nx = cr * sg, ny = sr * sg; // windward normal
        let bw = 0; // hull width, flaps and fins aside
        for (const q of v.parts) if (!q.gone && Math.abs(q.ox - geo.cx) < 0.3) bw = Math.max(bw, getPart(q.defId).w);
        const Wd = (bw || gw * 0.6) / 2;
        const u0 = geo.minY - geo.cy, u1 = geo.maxY - geo.cy;
        const P = (u, sOff) => [ax * u + nx * sOff, ay * u + ny * sOff];
        const nz = (i, ph) => 0.5 + 0.5 * Math.sin(t * (5.3 + ph) + i * 1.7 + ph * 3.1) * Math.sin(t * 2.1 - i * 0.9 + ph);
        const fl = (i, ph) => 0.82 + 0.18 * nz(i, ph);
        const depth = Wd * (2.2 + 1.6 * k);               // how far the envelope reaches out from the belly
        const N = 14;
        const bellyS = Wd * 0.95;
        const env = (f) => bellyS + depth * (0.55 + 0.75 * Math.pow(Math.abs(2 * f - 1), 1.6)); // curved: further out at the ends
        const layers = [
          { s: 1.0, col: '255,100,50', a: 0.16 },
          { s: 0.62, col: '255,125,60', a: 0.24 },
          { s: 0.32, col: '255,150,75', a: 0.34 },
          { s: 0.1, col: '255,185,115', a: 0.5 },
        ];
        ctx.save();
        ctx.filter = 'blur(' + Math.max(1, Wd * 0.3 * V.s * boost).toFixed(1) + 'px)';
        for (const L of layers) {
          for (let i = 0; i < N; i++) {
            const f0 = i / N, f1 = (i + 1) / N;
            const o0 = bellyS + (env(f0) - bellyS) * L.s, o1 = bellyS + (env(f1) - bellyS) * L.s;
            const ua = u0 + (u1 - u0) * f0, ub = u0 + (u1 - u0) * f1;
            const mid = Math.sin(Math.PI * (f0 + f1) / 2);        // brightest across the middle of the belly
            const endFade = Math.min(1, Math.min(f0 + f1, 2 - (f0 + f1)) / 0.22);
            const al = L.a * k * fl(i, L.s) * (0.6 + 0.4 * mid) * (0.25 + 0.75 * endFade);
            const A0 = P(ua, -Wd * 0.2), A1 = P(ub, -Wd * 0.2), B1 = P(ub, o1), B0 = P(ua, o0);
            ctx.fillStyle = 'rgba(' + L.col + ',' + al.toFixed(3) + ')';
            ctx.beginPath(); ctx.moveTo(A0[0], A0[1]); ctx.lineTo(A1[0], A1[1]); ctx.lineTo(B1[0], B1[1]); ctx.lineTo(B0[0], B0[1]); ctx.closePath(); ctx.fill();
          }
        }
        // Wrap-around: the shock curves round the nose and the tail, glowing softly past both ends.
        for (const [ue, dir] of [[u1, 1], [u0, -1]]) {
          const c = P(ue + dir * Wd * 0.2, bellyS * 0.55);
          drawGlow(ctx, c[0], c[1], Wd * (2.2 + 1.2 * k), [255, 140, 75], 0.32 * k * flick);
          drawGlow(ctx, c[0], c[1], Wd * 1.1, [255, 190, 130], 0.28 * k * flick);
        }
        // Flaps catch the flow: small soft glows at the flap tips on the windward side.
        for (const q of v.parts) {
          if (q.gone || !/flap/.test(q.defId)) continue;
          const qd = getPart(q.defId);
          const tipU = q.oy - geo.cy; const tipS = Math.abs(q.ox - geo.cx) + qd.w * 0.5;
          const c = P(tipU, Math.min(tipS, bellyS + depth * 0.5));
          drawGlow(ctx, c[0], c[1], Wd * 1.3, [255, 150, 85], 0.22 * k * fl(q.ox, 2));
        }
        ctx.restore();
        // Turbulent wake trailing aft (downstream, -y in the flow frame): soft blobs that drift and flicker.
        const wlen = Wd * (10 + 18 * k);
        const tailC = P(u0 + (u1 - u0) * 0.25, bellyS * 0.4);
        const M = 16;
        for (let i = 0; i < M; i++) {
          const f = (i + 0.5) / M;
          const drift = (t * 0.35 + i * 0.37) % 1;
          const wob = Math.sin(t * 3.1 + i * 2.3) * Wd * (0.3 + 1.4 * f) + Math.sin(t * 1.7 - i * 1.1) * Wd * 0.6 * f;
          const spread = Wd * (0.6 + 1.6 * f);
          const x = tailC[0] + wob * 0.8 + (drift - 0.5) * spread * 0.4;
          const y = tailC[1] - f * wlen - drift * Wd;
          const rr = Wd * (1.4 + 3.2 * f);
          const aa = 0.3 * k * (1 - f) * (1 - f) * fl(i, 4);
          drawGlow(ctx, x, y, rr, f < 0.35 ? [255, 150, 90] : f < 0.7 ? [255, 115, 110] : [230, 100, 170], aa);
        }
        // The tiles themselves glow faintly orange from the heat: brightest along the belly, fading toward the sides.
        ctx.save();
        frame(v.x, v.y, v.angle, boost);
        ctx.globalCompositeOperation = 'lighter';
        // Windward normal in the body frame: rotate the flow-frame normal (nx, ny) by -rel.
        const bs = (nx * cr - ny * sr) >= 0 ? 1 : -1; // +1 if the belly faces body +x
        const tg = ctx.createLinearGradient(bs * Wd * 1.0, 0, -bs * Wd * 0.6, 0);
        tg.addColorStop(0, 'rgba(255,125,55,' + (0.55 * k * flick).toFixed(3) + ')');
        tg.addColorStop(0.45, 'rgba(255,105,45,' + (0.28 * k * flick).toFixed(3) + ')');
        tg.addColorStop(1, 'rgba(255,90,40,0)');
        ctx.fillStyle = tg;
        // Fill each hull part within its own outline (the nose follows its ogive, not its bounding box,
        // so no glowing rectangle shows in the corners beside the tapered nose).
        for (const q of v.parts) {
          if (q.gone || !/^(nose-ship|tank-ship)$/.test(q.defId)) continue; // engine section is mostly open bells: its box showed as a glowing rectangle behind them
          const qd = getPart(q.defId);
          const px = q.ox - geo.cx, py = q.oy - geo.cy, w = qd.w, h = qd.h;
          ctx.save();
          ctx.beginPath();
          if (q.defId === 'nose-ship') {
            const y0 = py - h / 2, y1 = py + h / 2, hh = h, bk = 0.16;
            ctx.moveTo(px - w / 2, y0);
            ctx.bezierCurveTo(px - w / 2, y0 + hh * 0.55, px - w * 0.28, y1 - hh * bk * 0.3, px - w * bk * 0.5, y1 - hh * 0.012);
            ctx.quadraticCurveTo(px, y1 + hh * 0.004, px + w * bk * 0.5, y1 - hh * 0.012);
            ctx.bezierCurveTo(px + w * 0.28, y1 - hh * bk * 0.3, px + w / 2, y0 + hh * 0.55, px + w / 2, y0);
            ctx.closePath();
          } else {
            ctx.rect(px - w / 2, py - h / 2, w, h);
          }
          ctx.clip();
          ctx.fillRect(-geo.h, u0, geo.h * 2, u1 - u0);
          ctx.restore();
        }
        ctx.restore();
        frame(v.x, v.y, va, boost);
      } else {

        // Bow shock cap on the windward side: a soft envelope hugging the leading surface (no filled
        // ellipse, which read as a hard detached white blade on a long body flying nose- or engines-first).
        {
          const nC = Math.max(3, Math.min(9, Math.round(R / Math.max(T * 0.6, 0.5)) + 2));
          for (let i = 0; i < nC; i++) {
            const u = nC === 1 ? 0 : -1 + 2 * (i + 0.5) / nC;
            const edge = 1 - u * u;
            const cy = lead * (0.78 + 0.1 * edge);
            drawGlow(ctx, u * R * 0.95, cy, T * (0.9 + 0.5 * k) + R * 0.12, [255, 150, 80], 0.28 * k * flick * (0.4 + 0.6 * edge));
            drawGlow(ctx, u * R * 0.9, lead * 0.8, T * (0.55 + 0.3 * k) + R * 0.06, [255, 225, 190], 0.3 * k * flick * (0.3 + 0.7 * edge));
          }
        }
        const nG = Math.max(1, Math.min(5, Math.round(R / Math.max(T, 0.5))));
        for (let i = 0; i < nG; i++) {
          const gx = nG === 1 ? 0 : (-1 + 2 * (i + 0.5) / nG) * R * 0.9;
          drawGlow(ctx, gx, lead, T * (1.2 + k), cs, 0.7 * k);
          if (k > 0.45) drawGlow(ctx, gx, lead, T * 0.6, [255, 250, 240], (k - 0.45) * 1.6);
        }
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    // Belly-side flaps sit inside the plasma: redraw them over the glow so they read as solid flaps, not faint outlines.
    if ((v.plasma || 0) > 0.02 && atm.frac > 0) {
      const rel2 = v.angle - Math.atan2(v.vy, v.vx);
      if (geo.h > 20 && Math.abs(Math.sin(rel2)) > 0.5) {
        for (const q of v.parts) {
          if (q.gone || !/flap/.test(q.defId)) continue;
          // both sides
          const { rot, flip } = partFrameTransform(q);
          ctx.setTransform(base);
          ctx.translate(q.ox - geo.cx, q.oy - geo.cy);
          ctx.rotate(rot);
          ctx.scale(flip, 1);
          drawPart(ctx, q, getPart(q.defId), { t, scorch: v.scorch });
        }
      }
    }
    // Hook cable.
    if (v.hook && !v.hook.released) {
      screenSpace();
      const L = v.hook.length;
      const ex = v.x + Math.cos(v.hook.angle) * L; const ey = v.y + Math.sin(v.hook.angle) * L;
      const [ax, ay] = w2s(v.x, v.y); const [bx, by] = w2s(ex, ey);
      ctx.strokeStyle = 'rgba(200,205,215,0.8)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      ctx.fillStyle = '#c8ccd2';
      ctx.beginPath(); ctx.arc(bx, by, 4, 0, TAU); ctx.fill();
    }
    screenSpace();
    // Ground effects and trail spawns for firing engines.
    if (opts.fx !== false) spawnEngineFx(v, body, geo, engines, atm, alt, sim);
  }

  function spawnEngineFx(v, body, geo, engines, atm, alt, sim) {
    const dtF = lastDt;
    for (const e of engines) {
      const thr = e.p.thrNow || 0;
      if (thr < 0.05) continue;
      const lx = e.p.ox - geo.cx; const ly = e.p.oy - geo.cy - e.d.h / 2;
      const w = localToWorld(lx, ly, v.angle);
      const nx = v.x + w.x; const ny = v.y + w.y;
      const dirA = v.angle + (e.p.gimNow || 0) + Math.PI;
      const dx = Math.cos(dirA); const dy = Math.sin(dirA);
      const r = Math.hypot(nx, ny);
      const rad = Math.atan2(ny, nx);
      const ground = body.radius + (body.ocean ? Math.max(0, sampleHeight(body.terrain, rad)) : sampleHeight(body.terrain, rad));
      const agl = r - ground;
      const ux = nx / r; const uy = ny / r;
      const down = -(dx * ux + dy * uy);
      const plumeLen = e.d.w * (8 + 10 * thr) * (1 + (1 - atm.frac) * 2);
      const power = clamp(thr * e.d.w / 3, 0.2, 3);
      const rate = quality === 'low' ? 0.5 : 1;
      if (atm.frac > 0.05 && agl < plumeLen * 4 + 60 && down > 0.5) {
        // Exhaust hits the ground or pad: steam and dust roll out sideways.
        const dist = agl / Math.max(0.5, down);
        const gx = nx + dx * dist; const gy = ny + dy * dist;
        const tx = -uy; const ty = ux;
        // Scale by how many bells are lit: a three-engine landing burn kicks up far less than a nine-engine liftoff.
        const litFrac = e.p.bells ? Math.sqrt(Math.max(1, e.p.activeBells || e.p.bells) / e.p.bells) : 1;
        const strength = clamp(1 - agl / (plumeLen * 4 + 60), 0.15, 1) * power * litFrac * (v.flew ? 0.6 : 1);
        // A returning craft coming down on its landing burn (Starship, boosters) kicks up a thinner cloud than a
        // liftoff, and that cloud clears within about a second of the engines cutting off, so the landed ship stays visible.
        const vr = v.vx * ux + v.vy * uy;
        const landing = !!v.flew && vr < -1;
        const n = Math.ceil(strength * (landing ? 2.2 : 5) * rate * (dtF * 60));
        for (let k = 0; k < n; k++) {
          const side = Math.random() < 0.5 ? -1 : 1;
          const sp = (14 + Math.random() * 26) * (0.6 + strength * 0.5);
          const kind = Math.random() < 0.88 ? 'steam' : 'dust';
          if (landing) spawn(kind, gx + tx * side * Math.random() * 6, gy + ty * side * Math.random() * 6,
            tx * side * sp * 1.2 + ux * Math.random() * 3, ty * side * sp * 1.2 + uy * Math.random() * 3,
            0.8 + Math.random() * 0.7, 2.5 + Math.random() * 3 * strength, 2 + Math.random() * 2, 0.34);
          else spawn(kind, gx + tx * side * Math.random() * 6, gy + ty * side * Math.random() * 6,
            tx * side * sp + ux * Math.random() * 6, ty * side * sp + uy * Math.random() * 6,
            3 + Math.random() * 4, 4 + Math.random() * 5 * strength, 3 + Math.random() * 4, 0.85);
        }
        if (Math.random() < strength * 0.6) spawn('fire', gx, gy, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, 0.5, e.d.w * 1.4, 5, 0.7);
      } else if (atm.frac > 0.03 && alt < 40000) {
        // Exhaust trail left hanging in the air.
        const spd = Math.hypot(v.vx, v.vy);
        const n = Math.min(6, Math.ceil((spd * dtF) / Math.max(4, e.d.w * 2)) + 1);
        const kind = e.d.plume === 'solid' ? 'smoke' : e.d.plume === 'kerolox' && alt < 6000 ? 'smoke' : 'steam';
        for (let k = 0; k < n; k++) {
          const back = Math.random() * spd * dtF;
          const off = plumeLen * (0.6 + Math.random() * 0.4);
          spawn(kind, nx + dx * off - (v.vx / (spd || 1)) * back, ny + dy * off - (v.vy / (spd || 1)) * back,
            dx * 6 + (Math.random() - 0.5) * 4, dy * 6 + (Math.random() - 0.5) * 4,
            4 + Math.random() * 5, e.d.w * (0.8 + atm.frac), e.d.w * (0.8 + (1 - atm.frac) * 2.5), 0.45 * Math.min(1, atm.frac * 3) * thr);
        }
      }
    }
  }

  function consumeFx(sim) {
    if (!sim?.fx) return;
    for (const fx of sim.fx) {
      if (fx._seen || fx.x == null) continue;
      fx._seen = true;
      if (fx.type === 'explosion') {
        for (let k = 0; k < (fx.big ? 60 : 30); k++) {
          const a = Math.random() * TAU; const sp = (fx.big ? 30 : 16) * Math.random();
          spawn('fire', fx.x, fx.y, Math.cos(a) * sp, Math.sin(a) * sp, 0.8 + Math.random(), fx.big ? 10 : 5, 14, 1);
        }
        for (let k = 0; k < 24; k++) {
          const a = Math.random() * TAU; const sp = 10 * Math.random();
          spawn('soot', fx.x, fx.y, Math.cos(a) * sp, Math.sin(a) * sp, 4 + Math.random() * 3, fx.big ? 10 : 6, 6, 0.9);
        }
      } else if (fx.type === 'stage' || fx.type === 'sep') {
        if (sim.t - lastSepT > 0.2) {
          lastSepT = sim.t;
          for (let k = 0; k < 26; k++) {
            const a = Math.random() * TAU; const sp = 4 + Math.random() * 10;
            spawn('steam', fx.x, fx.y, Math.cos(a) * sp, Math.sin(a) * sp, 1.2 + Math.random(), 1.2, 4, 0.55);
          }
        }
      } else if (fx.type === 'hot') {
        hotT = sim.t;
      } else if (fx.type === 'land') {
        // Dust kicked off the deck or ground at touchdown, not at the vehicle's middle.
        const r0 = Math.hypot(fx.x, fx.y) || 1;
        const rg = fx.r || r0;
        const gx = (fx.x / r0) * rg; const gy = (fx.y / r0) * rg;
        const tx = -fx.y / r0; const ty = fx.x / r0;
        // A capsule settling under canopies at a few m/s only puffs a little dust (or spray at sea).
        const sea = fx.kind === 'ocean';
        const nP = fx.soft ? 7 : 30; const spMax = fx.soft ? 3 : 16;
        for (let k = 0; k < nP; k++) {
          const side = Math.random() < 0.5 ? -1 : 1; const sp = (fx.soft ? 1.5 : 6) + Math.random() * spMax;
          // At sea the spray spreads out low and to the sides and clears quickly, instead of hanging as a cloud over the capsule.
          if (sea) spawn('steam', gx + tx * side * (1 + Math.random() * 3), gy, tx * side * sp * 1.3, ty * side * sp * 1.3 + (fx.y / r0) * Math.random() * 1.5, 0.9 + Math.random() * 0.7, 1.6, 1.6, 0.32);
          else spawn(fx.kind === 'barge' ? 'steam' : 'dust', gx, gy, tx * side * sp * 1.3 + (fx.x / r0) * Math.random() * 3, ty * side * sp * 1.3 + (fx.y / r0) * Math.random() * 2, 0.8 + Math.random() * 0.7, 2, 2.5, 0.34);
        }
      }
    }
  }

  // Fairing halves peel away when the fairing is released.
  function trackFairings(sim) {
    for (const v of sim.vessels) {
      const geo = vesselGeom({ parts: v.parts.map((p) => ({ ...p, gone: false })) });
      for (const p of v.parts) {
        const d = getPart(p.defId);
        if (!d.fairing) continue;
        const key = sim.log?.siteId + ':' + v.id + ':' + p.uid + ':' + (sim._runId || 0);
        if (!p.gone) { fairingSeen.add(key + ':on'); continue; }
        if (fairingSeen.has(key + ':off') || !fairingSeen.has(key + ':on') || !geo) continue;
        fairingSeen.add(key + ':off');
        const w = localToWorld(p.ox - geo.cx, p.oy - geo.cy, v.angle);
        for (const side of [-1, 1]) {
          const sdx = localToWorld(side, 0, v.angle);
          debris.push({ x: v.x + w.x + sdx.x * d.w * 0.25, y: v.y + w.y + sdx.y * d.w * 0.25, vx: v.vx + sdx.x * 4, vy: v.vy + sdx.y * 4, ang: v.angle, av: side * -0.5, side, d, life: 14, soi: v.soi });
        }
      }
    }
  }
  function updateDebris(dt, body) {
    for (let i = debris.length - 1; i >= 0; i--) {
      const b = debris[i];
      b.life -= dt;
      if (b.life <= 0) { debris.splice(i, 1); continue; }
      const r = Math.hypot(b.x, b.y);
      const g = body.mu / (r * r);
      b.vx -= (b.x / r) * g * dt; b.vy -= (b.y / r) * g * dt;
      const atm = atmosphere(body, r - body.radius);
      b.vx *= Math.exp(-atm.frac * 0.4 * dt); b.vy *= Math.exp(-atm.frac * 0.4 * dt);
      b.x += b.vx * dt; b.y += b.vy * dt; b.ang += b.av * dt;
    }
  }
  function drawDebris() {
    for (const b of debris) {
      frame(b.x, b.y, b.ang);
      if (b.shell) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, b.life / 3);
        const c = { ...b.shell, y0: b.shell.y0 - (b.shell.y0 + b.shell.y1) / 2, y1: b.shell.y1 - (b.shell.y0 + b.shell.y1) / 2 };
        if (b.side < 0) drawShell(ctx, c, -1, 0); else drawShell(ctx, c, 0, 1);
        ctx.restore();
        continue;
      }
      ctx.save();
      ctx.beginPath();
      if (b.side < 0) ctx.rect(-b.d.w / 2 - 1, -b.d.h, b.d.w / 2 + 1, b.d.h * 2);
      else ctx.rect(0, -b.d.h, b.d.w / 2 + 1, b.d.h * 2);
      ctx.clip();
      ctx.translate(-b.side * b.d.w * 0.25, 0);
      drawPart(ctx, { defId: b.d.id }, b.d, {});
      ctx.restore();
    }
    screenSpace();
  }

  // —— Screens ——
  let perfT = 0;
  let lastDt = 1 / 60;

  function flightCamera(state, v, body, geo) {
    // Frame the whole vehicle plus room for its plume; portrait screens need more height.
    const portrait = H > W * 1.2;
    const span = Math.max(geo.h * (portrait ? 2.3 : 1.9), 26) * (state.zoom || 1);
    V.s = H / span;
    V.up = Math.atan2(v.y, v.x);
    const pan = state.pan || { x: 0, y: 0 };
    const upx = Math.cos(V.up); const upy = Math.sin(V.up);
    const rx = upy; const ry = -upx;
    const lift = (portrait ? -span * 0.02 : -span * 0.06) + pan.y;
    V.cx = v.x + upx * lift + rx * pan.x;
    V.cy = v.y + upy * lift + ry * pan.x;
    // Shake at liftoff and staging.
    const alt = Math.hypot(v.x, v.y) - body.radius;
    const thr = state.sim.input.throttle || 0;
    let shake = 0;
    if (alt < 1500 && thr > 0.3 && !v.landed) shake = (1 - alt / 1500) * 0.0035 * span * thr;
    if (state.save?.settings?.shake !== false && shake > 0) {
      V.cx += (Math.random() - 0.5) * shake; V.cy += (Math.random() - 0.5) * shake;
    }
    return alt;
  }

  let shimmer = null;
  /** Heat shimmer: re-draw thin strips of the frame around the exhaust with a small, moving sideways offset. */
  function drawShimmer(t) {
    const sh = shimmer;
    shimmer = null;
    if (!sh || sh.k < 0.05) return;
    const x0 = Math.max(0, Math.floor(sh.x0 - 6 * dpr));
    const x1 = Math.min(canvas.width, Math.ceil(sh.x1 + 6 * dpr));
    const y0 = Math.max(0, Math.floor(sh.y0));
    const y1 = Math.min(canvas.height, Math.ceil(sh.y1));
    const w = x1 - x0;
    if (w < 4 || y1 - y0 < 4 || w * (y1 - y0) > canvas.width * canvas.height * 0.5) return;
    const strip = Math.max(2, Math.round(3 * dpr));
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.55 * sh.k;
    for (let y = y0; y < y1; y += strip) {
      const off = Math.sin(y * 0.09 / dpr + t * 9) * 1.1 * dpr + Math.sin(y * 0.031 / dpr - t * 5.3) * 0.7 * dpr;
      ctx.drawImage(canvas, x0, y, w, strip, x0 + off, y, w, strip);
    }
    ctx.restore();
  }

  /** Wide zoom: a crisp marker on each craft that has shrunk to a few pixels (true scale is kept). */
  function drawMarkers(sim, v, body) {
    screenSpace();
    for (const o of sim.vessels) {
      if (o.exploded || o.soi !== v.soi) continue;
      const g = vesselGeom(o); if (!g) continue;
      const px = g.h * V.s;
      const a = clamp((18 - px) / 10, 0, 1);
      if (a <= 0.02) continue;
      const [x, y] = w2s(o.x, o.y);
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
      const act = o === v;
      const r = act ? 7 : 4.5;
      ctx.globalAlpha = a * (act ? 1 : 0.8);
      ctx.lineWidth = act ? 2 : 1.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.arc(x, y, r + 1.5, 0, TAU); ctx.stroke();
      ctx.strokeStyle = act ? '#ffffff' : 'rgba(200,215,235,0.9)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
      if (act) { // heading tick
        const ang = -(o.angle - V.up) - Math.PI / 2;
        const dx = Math.cos(ang), dy = Math.sin(ang);
        ctx.beginPath(); ctx.moveTo(x + dx * (r + 1), y + dy * (r + 1)); ctx.lineTo(x + dx * (r + 7), y + dy * (r + 7)); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  function renderFlight(state, dt) {
    const sim = state.sim;
    const v = sim.vessels[sim.active];
    if (!v) { drawSky(80000, 1); return; }
    const body = sim.system[v.soi];
    const geo = vesselGeom(v) || { h: 20, minY: -10, maxY: 10, cx: 0, cy: 0 };
    const alt = flightCamera(state, v, body, geo);
    consumeFx(sim);
    trackFairings(sim);
    updateParticles(dt * (sim.warp > 1 ? Math.min(sim.warp, 4) : 1) * (state.paused ? 0 : 1), body);
    updateDebris(state.paused ? 0 : dt * Math.min(sim.warp, 4), body);
    drawSky(alt);
    drawPlanet(body, alt);
    drawClouds(sim, body, alt);
    drawSites(sim, body, perfT);
    drawParticles((p) => p.kind === 'smoke' || p.kind === 'soot');
    drawDebris();
    for (const o of sim.vessels) {
      if (o === v || o.exploded || o.soi !== v.soi) continue;
      drawVessel(o, body, sim, perfT, { boost: false });
    }
    if (!v.exploded) drawVessel(v, body, sim, perfT, { boost: true });
    drawMarkers(sim, v, body);
    drawParticles((p) => p.kind !== 'smoke' && p.kind !== 'soot');
    if (shimmer) {
      // Never ripple another craft (a just-separated stage sitting in the exhaust would look like it is melting).
      for (const o of sim.vessels) {
        if (o === v || o.exploded || o.soi !== v.soi) continue;
        const [ox, oy] = w2s(o.x, o.y);
        const rr = 60;
        if (ox * dpr > shimmer.x0 - rr * dpr && ox * dpr < shimmer.x1 + rr * dpr && oy * dpr > shimmer.y0 - rr * dpr && oy * dpr < shimmer.y1 + rr * dpr) { shimmer = null; break; }
      }
    }
    drawShimmer(perfT);
    // Ground lighting from the flame at liftoff.
    const thr = (sim.input.throttle || 0);
    if (alt < 200 && thr > 0.05 && !v.exploded) {
      screenSpace();
      const [sx, sy] = w2s(v.x, v.y);
      const gy = sy + (geo.cy - geo.minY + alt) * V.s;
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(sx, gy, 0, sx, gy, 90 * V.s);
      g.addColorStop(0, 'rgba(255,170,80,' + 0.35 * thr * (1 - alt / 200) + ')');
      g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = g;
      ctx.fillRect(sx - 90 * V.s, gy - 90 * V.s, 180 * V.s, 180 * V.s);
      ctx.globalCompositeOperation = 'source-over';
    }
    // Lens vignette.
    screenSpace();
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.8);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }

  function renderMap(state) {
    const sim = state.sim;
    const v = sim.vessels[sim.active];
    const body = sim.system[v?.soi || 'earth'];
    const pts = (state._orbitPts || []).filter((p) => p.soi === body.id);
    let maxR = body.radius * 1.25;
    for (const p of pts) maxR = Math.max(maxR, Math.min(Math.hypot(p.x, p.y), body.radius * 12));
    V.up = Math.PI / 2;
    V.s = (Math.min(W, H) * 0.44) / maxR * (state.mapZoom || 1);
    const pan = state.mapPan || { x: 0, y: 0 };
    V.cx = pan.x; V.cy = pan.y;
    drawSky(120000, 1);
    // Child bodies.
    for (const cid of body.children || []) {
      const child = sim.system[cid];
      const cs = bodyLocalState(sim.system, cid, sim.t);
      const [sx, sy] = w2s(cs.x, cs.y);
      const r = Math.max(3, child.radius * V.s);
      if (sx < -r || sx > W + r || sy < -r || sy > H + r) continue;
      ctx.drawImage(planetDisc(child, 256), sx - r, sy - r, r * 2, r * 2);
      ctx.fillStyle = 'rgba(220,226,235,0.8)';
      ctx.font = '11px "Helvetica Neue", Arial';
      ctx.fillText(child.name, sx + r + 6, sy + 4);
    }
    drawPlanet(body, 1e9, { far: 1 });
    // Atmosphere edge.
    if (body.atmHeight) {
      const [ox, oy] = w2s(0, 0);
      ctx.strokeStyle = 'rgba(120,180,255,0.35)';
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(ox, oy, (body.radius + body.atmHeight) * V.s, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    }
    // Orbit path.
    if (pts.length > 1) {
      const vs = w2s(v.x, v.y);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = 'rgba(110,210,255,0.95)';
      ctx.shadowColor = 'rgba(110,210,255,0.6)';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.moveTo(vs[0], vs[1]);
      let hitGround = false;
      for (const p of pts) {
        if (Math.hypot(p.x, p.y) < body.radius) { hitGround = true; break; }
        const [x, y] = w2s(p.x, p.y);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
      // Apoapsis / periapsis markers.
      let ap = null; let pe = null;
      for (const p of pts) {
        const r = Math.hypot(p.x, p.y);
        if (r < body.radius) break;
        if (!ap || r > ap.r) ap = { ...p, r };
        if (!pe || r < pe.r) pe = { ...p, r };
      }
      const mark = (p, label, col) => {
        const [x, y] = w2s(p.x, p.y);
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.moveTo(x, y - 7); ctx.lineTo(x + 6, y + 4); ctx.lineTo(x - 6, y + 4); ctx.closePath(); ctx.fill();
        ctx.font = '600 12px "Helvetica Neue", Arial';
        ctx.fillStyle = 'rgba(240,244,250,0.95)';
        ctx.fillText(label + ' ' + fmtDist(p.r - body.radius), x + 10, y + 4);
      };
      if (ap && ap.r - body.radius > 0) mark(ap, 'Ap', '#ffb35c');
      if (pe && !hitGround && pe.r - body.radius > 0) mark(pe, 'Pe', '#7fd3ff');
      if (hitGround) {
        const last = pts.find((p) => Math.hypot(p.x, p.y) < body.radius);
        if (last) {
          const [x, y] = w2s(last.x, last.y);
          ctx.strokeStyle = '#ff5c5c'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke();
          ctx.font = '600 12px "Helvetica Neue", Arial'; ctx.fillStyle = '#ffb0b0';
          ctx.fillText('Impact', x + 10, y + 4);
        }
      }
    }
    // Other vessels.
    for (const o of sim.vessels) {
      if (o === v || o.exploded || o.soi !== body.id) continue;
      const [x, y] = w2s(o.x, o.y);
      ctx.fillStyle = 'rgba(200,200,210,0.8)';
      ctx.fillRect(x - 2, y - 2, 4, 4);
    }
    // Vessel marker.
    if (v) {
      const [x, y] = w2s(v.x, v.y);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-(v.angle - Math.PI / 2));
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  function renderTitle(state) {
    const R = 400000;
    V.up = Math.PI / 2;
    V.s = (H * 1.25) / R;
    V.cx = 0; V.cy = R * 1.02 + (H * 0.12) / V.s;
    drawSky(200000, 1);
    // Moon (seven taps unlock a secret).
    const mx = W * 0.72; const my = H * 0.22; const mr = Math.max(18, Math.min(W, H) * 0.045);
    const moon = { id: 'moon', kind: 'moon', colorA: [0.62, 0.62, 0.64], colorB: [0.38, 0.38, 0.42], radius: 1 };
    ctx.drawImage(planetDisc(moon, 256), mx - mr, my - mr, mr * 2, mr * 2);
    const sh = ctx.createLinearGradient(mx - mr, my - mr, mx + mr, my + mr);
    sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(0.6, 'rgba(0,0,0,0.35)'); sh.addColorStop(1, 'rgba(0,0,0,0.85)');
    ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.fill();
    hits.moon = { sx: mx, sy: my, r: mr };
    const earth = state._titleEarth || { id: 'earth', kind: 'earth', radius: R, atmHeight: 90000, ocean: true, colorA: [0.18, 0.45, 0.82], colorB: [0.22, 0.48, 0.24] };
    drawPlanet(earth, 1e9, { far: 1, rot: Math.PI / 2 + 0.3 });
    // A rocket climbing on a thin trail toward the limb.
    const t = perfT;
    const px = W * 0.32 + Math.sin(t * 0.05) * 4; const py = H * 0.62 - ((t * 6) % (H * 0.3));
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, px, py, 14, [255, 200, 120], 0.8);
    ctx.globalCompositeOperation = 'source-over';
  }

  function renderBuilder(state) {
    const build = state.build;
    screenSpace();
    // Hangar: deep blue-grey walls, floor reflection, light shafts.
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b0f15'); g.addColorStop(0.62, '#1c232c'); g.addColorStop(0.62, '#262c33'); g.addColorStop(1, '#0d1014');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    for (const fx of [0.3, 0.5, 0.7]) {
      const lg = ctx.createLinearGradient(W * fx, 0, W * fx, H * 0.7);
      lg.addColorStop(0, 'rgba(180,200,230,0.10)'); lg.addColorStop(1, 'rgba(180,200,230,0)');
      ctx.fillStyle = lg;
      ctx.beginPath(); ctx.moveTo(W * fx - 20, 0); ctx.lineTo(W * fx + 20, 0); ctx.lineTo(W * fx + 120, H * 0.7); ctx.lineTo(W * fx - 120, H * 0.7); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H * 0.62); ctx.stroke(); }
    if (!build || !build.parts.length) { V.s = 10; V.cx = 0; V.cy = 0; V.up = Math.PI / 2; return; }
    layout(build);
    let minY = Infinity; let maxY = -Infinity; let minX = Infinity; let maxX = -Infinity;
    for (const p of build.parts) {
      const d = getPart(p.defId);
      const ext = Math.max(d.w, d.h) / 2;
      minY = Math.min(minY, p.wy - ext); maxY = Math.max(maxY, p.wy + ext);
      minX = Math.min(minX, p.wx - ext); maxX = Math.max(maxX, p.wx + ext);
    }
    const top = state.builderInsets?.top ?? H * 0.12;
    const bottom = state.builderInsets?.bottom ?? H * 0.34;
    const usable = Math.max(120, H - top - bottom);
    const fit = Math.min(usable / Math.max(8, maxY - minY), (W * 0.8) / Math.max(8, maxX - minX));
    V.s = fit * (state.buildZoom || 1);
    V.up = Math.PI / 2;
    V.cx = (minX + maxX) / 2;
    V.cy = (minY + maxY) / 2 + ((bottom - top) / 2) / V.s;
    // Floor shadow.
    const [fx, fy] = w2s(V.cx, minY);
    const sg = ctx.createRadialGradient(fx, fy, 0, fx, fy, (maxX - minX) * V.s);
    sg.addColorStop(0, 'rgba(0,0,0,0.5)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg; ctx.fillRect(fx - W, fy - 30, W * 2, 60);
    const ordered = build.parts.map((p) => ({ p, d: getPart(p.defId) }))
      .sort((a, b) => partLayer(a.d, a.p) - partLayer(b.d, b.p) || Math.abs(b.p.wx) - Math.abs(a.p.wx));
    const byUid = new Map(build.parts.map((p) => [p.uid, p]));
    for (const { p, d } of ordered) {
      frame(p.wx, p.wy, Math.PI / 2);
      const { rot, flip } = partFrameTransform({ rot: p.wrot, flip: p.flip });
      ctx.rotate(rot);
      ctx.scale(flip, 1);
      const info = { t: perfT, gear: false, bottom: minY - p.wy };
      if (d.shape === 'interstage') {
        const parent = byUid.get(p.parent);
        if (parent && getPart(parent.defId).engine) info.extendUp = getPart(parent.defId).h + 0.15;
      }
      if (d.fairing && state.showInside) ctx.globalAlpha = 0.35;
      if (d.engine) drawEngine(ctx, d, { ...p, thrNow: 0 }, info);
      else drawPart(ctx, p, d, info);

      if (d.engine) {
        const vv = { id: 'b', parts: build.parts.map((q) => ({ ...q, ox: q.wx, oy: q.wy })) };
        const pp = vv.parts.find((q) => q.uid === p.uid);
        const c = engineCover(vv, pp, d, null);
        if (c) { const cc = { ...c, y0: c.y0 - p.wy, y1: c.y1 - p.wy }; ctx.translate((c.oxs || 0), 0); drawShell(ctx, cc, -1, 1); }
      }
      ctx.globalAlpha = 1;
      if (state.selected === p.uid) {
        ctx.strokeStyle = 'rgba(255,190,90,0.95)';
        ctx.lineWidth = 2 / V.s;
        ctx.strokeRect(-d.w / 2, -d.h / 2, d.w, d.h);
      }
    }
    screenSpace();
    // Snap nodes and the ghost part while dragging.
    const drag = state.drag;
    if (drag) {
      for (const n of drag.nodes || []) {
        const [x, y] = w2s(n.x, n.y);
        const on = drag.snap && drag.snap === n;
        ctx.strokeStyle = on ? 'rgba(255,190,90,1)' : 'rgba(140,200,255,0.75)';
        ctx.lineWidth = on ? 3 : 1.5;
        ctx.beginPath(); ctx.arc(x, y, on ? 10 : 6, 0, TAU); ctx.stroke();
      }
      const d = getPart(drag.defId);
      const wp = drag.snap ? drag.ghost : s2w(drag.sx, drag.sy);
      frame(wp.x, wp.y, Math.PI / 2 + (drag.ghostRot || 0));
      ctx.globalAlpha = drag.snap ? 0.85 : 0.5;
      if (d.engine) drawEngine(ctx, d, { defId: d.id, thrNow: 0 }, { t: 0 });
      else drawPart(ctx, { defId: d.id }, d, { t: 0 });
      ctx.globalAlpha = 1;
      screenSpace();
    }
  }

  function render(state, dt) {
    const cssW = canvas.clientWidth || window.innerWidth;
    const cssH = canvas.clientHeight || window.innerHeight;
    const q = state.save?.settings?.quality || 'high';
    if (cssW !== W || cssH !== H || q !== quality) resize(cssW, cssH, q);
    perfT += dt;
    lastDt = dt;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (state.screen === 'flight' && state.sim) renderFlight(state, dt);
    else if (state.screen === 'map' && state.sim) renderMap(state);
    else if (state.screen === 'builder') renderBuilder(state);
    else renderTitle(state);
  }

  // Part icons for the builder tray, drawn with the same painter as the flight view.
  for (const part of PARTS) {
    try {
      const c = mk(144, 176);
      const g = c.getContext('2d');
      const ext = Math.max(part.w, part.h);
      const sc = Math.min(120 / part.w, 150 / part.h, 400);
      g.translate(72, 88);
      g.scale(sc, -sc);
      void ext;
      if (part.engine) drawEngine(g, part, { defId: part.id, thrNow: 0 }, { t: 0 });
      else drawPart(g, { defId: part.id }, part, { t: 0, gear: true, bottom: -part.h, chute: 0, sail: 1 });
      icons.set(part.id, c.toDataURL());
    } catch { icons.set(part.id, ''); }
  }

  return {
    resize,
    render,
    hits,
    icons,
    unproject: (sx, sy) => s2w(sx, sy),
    projectCss: (x, y) => { const [sx, sy] = w2s(x, y); return { x: sx, y: sy }; },
    view: V,
    reset() { particles.length = 0; debris.length = 0; },
    stats: () => ({ particles: particles.length, debris: debris.length }),
  };
}
