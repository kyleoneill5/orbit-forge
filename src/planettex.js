/** Equirectangular atlas. Eight rows, top to bottom: Earth, clouds, Moon, Mars, Venus, gas giant, ice, rock. */

const W = 1024;
const ROWS = 8;
const H = 128;

function hash2(ix, iy) {
  const s = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function noise2(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x, y) {
  let v = 0;
  let a = 0.5;
  let f = 1;
  for (let i = 0; i < 5; i++) {
    v += a * noise2(x * f, y * f);
    a *= 0.5;
    f *= 2.05;
  }
  return v;
}

function wrapdx(a, b) {
  let d = Math.abs(a - b);
  if (d > 0.5) d = 1 - d;
  return d;
}

function blob(u, v, cx, cy, rx, ry) {
  const dx = wrapdx(u, cx);
  const dy = v - cy;
  return Math.exp(-(dx * dx) / (rx * rx) - (dy * dy) / (ry * ry));
}

function earthLand(u, v) {
  let L = 0;
  L += blob(u, v, 0.55, 0.42, 0.05, 0.22);
  L += blob(u, v, 0.58, 0.68, 0.16, 0.07);
  L += blob(u, v, 0.76, 0.55, 0.07, 0.1);
  L += blob(u, v, 0.22, 0.62, 0.055, 0.16);
  L += blob(u, v, 0.28, 0.32, 0.04, 0.14);
  L += blob(u, v, 0.84, 0.34, 0.04, 0.04);
  L += blob(u, v, 0.48, 0.1, 0.2, 0.06);
  const coast = fbm(u * 7, v * 5) - 0.55;
  return L + coast * 0.35;
}

function clamp255(n) {
  return n < 0 ? 0 : n > 255 ? 255 : n | 0;
}

function rgb(r, g, b) {
  return [clamp255(r), clamp255(g), clamp255(b)];
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function sample(row, u, v) {
  const ice = v < 0.07 || v > 0.93 ? Math.min(1, (v < 0.07 ? (0.07 - v) : (v - 0.93)) / 0.05) : 0;
  if (row === 0) {
    const land = earthLand(u, v);
    const n = fbm(u * 18, v * 14);
    const deep = [8, 40, 92];
    const shoal = [18, 92, 150];
    const green = [46, 92, 38];
    const dry = [150, 124, 72];
    const rock = [120, 108, 90];
    const snow = [236, 240, 244];
    let col = mix(deep, shoal, n);
    if (land > 0.55) {
      const desert = Math.abs(v - 0.48) < 0.08 ? 0.45 : 0.12;
      let ground = mix(green, dry, desert);
      ground = mix(ground, rock, Math.max(0, n - 0.55));
      if (v > 0.78 || v < 0.16) ground = mix(ground, snow, 0.55);
      col = mix(col, ground, Math.min(1, (land - 0.55) * 4));
    }
    if (ice > 0) col = mix(col, snow, ice);
    return rgb(col[0], col[1], col[2]);
  }
  if (row === 1) {
    const c = fbm(u * 6 + 2, v * 8);
    const w = fbm(u * 14, v * 10 + 4);
    const m = Math.max(0, c - 0.52) * 2.2 + Math.max(0, w - 0.62);
    const g = Math.min(255, m * 180);
    return [g, g * 0.4, g * 0.3];
  }
  if (row === 2) {
    const n = fbm(u * 10, v * 8);
    const crater = Math.max(0, fbm(u * 28, v * 22) - 0.72);
    let g = 150 + n * 70 - crater * 90;
    if (ice > 0) g = g * (1 - ice) + 220 * ice;
    return rgb(g, g, g + 4);
  }
  if (row === 3) {
    const n = fbm(u * 8, v * 6);
    const dark = blob(u, v, 0.42, 0.55, 0.08, 0.06);
    let col = mix([140, 62, 32], [196, 110, 62], n);
    col = mix(col, [90, 42, 28], Math.min(1, dark));
    if (v > 0.9) col = mix(col, [230, 226, 220], (v - 0.9) / 0.1);
    return rgb(col[0], col[1], col[2]);
  }
  if (row === 4) {
    const n = fbm(u * 5, v * 7);
    const col = mix([214, 176, 92], [168, 122, 58], n);
    return rgb(col[0], col[1], col[2]);
  }
  if (row === 5) {
    const band = 0.5 + 0.5 * Math.sin(v * 36 + fbm(u * 3, v * 2) * 3);
    const col = mix([92, 58, 36], [214, 176, 122], band);
    const spot = blob(u, v, 0.62, 0.58, 0.06, 0.04);
    const storm = mix(col, [160, 70, 48], Math.min(1, spot));
    return rgb(storm[0], storm[1], storm[2]);
  }
  if (row === 6) {
    const n = fbm(u * 7, v * 5);
    const col = mix([186, 206, 214], [120, 150, 168], n);
    return rgb(col[0], col[1], col[2]);
  }
  const n = fbm(u * 9, v * 7);
  const g = 70 + n * 90;
  return rgb(g * 0.95, g * 0.9, g * 0.85);
}

export function makePlanetAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H * ROWS;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.createImageData(W, H * ROWS);
  const data = img.data;
  for (let row = 0; row < ROWS; row++) {
    for (let y = 0; y < H; y++) {
      const v = y / (H - 1);
      const py = row * H + y;
      for (let x = 0; x < W; x++) {
        const u = x / W;
        const [r, g, b] = sample(row, u, v);
        const i = (py * W + x) * 4;
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
