import { fbm, noise1 } from './noise.js';
import { wrapPi } from './format.js';

const N = 512;

export function buildTerrain(relief) {
  const h = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    h[i] = relief(a);
  }
  return h;
}

export function sampleHeight(terrain, angle) {
  if (!terrain) return 0;
  let u = (angle / (Math.PI * 2)) % 1;
  if (u < 0) u += 1;
  const x = u * terrain.length;
  const i = Math.floor(x) % terrain.length;
  const j = (i + 1) % terrain.length;
  const f = x - Math.floor(x);
  return terrain[i] * (1 - f) + terrain[j] * f;
}

export function surfacePoint(body, angle) {
  const h = sampleHeight(body.terrain, angle);
  const solid = body.ocean && h < 0 ? 0 : h;
  const r = body.radius + solid;
  return {
    x: Math.cos(angle) * r,
    y: Math.sin(angle) * r,
    height: h,
    solid,
    ocean: !!(body.ocean && h < 0),
  };
}

export function surfaceNormal(body, angle) {
  const eps = 3 / body.radius;
  const p0 = surfacePoint(body, angle - eps);
  const p1 = surfacePoint(body, angle + eps);
  let tx = p1.x - p0.x;
  let ty = p1.y - p0.y;
  const l = Math.hypot(tx, ty) || 1;
  tx /= l;
  ty /= l;
  let nx = -ty;
  let ny = tx;
  const rx = Math.cos(angle);
  const ry = Math.sin(angle);
  if (nx * rx + ny * ry < 0) {
    nx = -nx;
    ny = -ny;
  }
  return { x: nx, y: ny, tx, ty };
}

function nearPad(angle, pads, width = 0.045) {
  if (!pads) return false;
  for (const p of pads) {
    if (Math.abs(wrapPi(angle - p)) < width) return true;
  }
  return false;
}

export function reliefFor(kind, pads = []) {
  if (kind === 'earth') {
    return (a) => {
      if (nearPad(a, pads, 0.05)) return 18;
      // Both launch sites face open water downrange (east), where the drone ship works.
      for (const p of pads) {
        const d = wrapPi(a - p);
        if (d > 0.05 && d < 0.75) return d < 0.056 ? 18 - (d - 0.05) * 11000 : -50;
      }
      const n = fbm(a * 2.15 + 1.7, 5);
      const n2 = noise1(a * 9.0 + 0.4);
      if (n < 0.5) return -50;
      return (n - 0.5) * 2200 + (n2 - 0.5) * 180;
    };
  }
  if (kind === 'moon') {
    return (a) => {
      if (nearPad(a, pads, 0.08)) return 4;
      let h = (fbm(a * 7 + 2.2, 4) - 0.5) * 900;
      h -= Math.pow(Math.max(0, Math.sin(a * 13 + 1)), 10) * 420;
      h -= Math.pow(Math.max(0, Math.sin(a * 5 + 4)), 12) * 700;
      return h;
    };
  }
  if (kind === 'mars') {
    return (a) => {
      if (nearPad(a, pads, 0.06)) return 8;
      const n = fbm(a * 3.4 + 0.6, 5);
      return (n - 0.45) * 2800;
    };
  }
  if (kind === 'venus') {
    return (a) => (fbm(a * 4 + 2, 4) - 0.4) * 1400;
  }
  if (kind === 'mercury') {
    return (a) => (fbm(a * 10 + 1, 4) - 0.5) * 1600 - Math.pow(Math.max(0, Math.sin(a * 8)), 14) * 800;
  }
  if (kind === 'ice') {
    return (a) => (fbm(a * 6 + 3, 3) - 0.5) * 400 + Math.sin(a * 3) * 80;
  }
  if (kind === 'sulfur') {
    return (a) => (fbm(a * 8 + 5, 4) - 0.5) * 700;
  }
  if (kind === 'rock') {
    return (a) => (fbm(a * 6 + 1.2, 4) - 0.5) * 800;
  }
  if (kind === 'tiny') {
    return (a) => (fbm(a * 5 + 2, 3) - 0.5) * 200;
  }
  if (kind === 'gas') return () => 0;
  return () => 0;
}
