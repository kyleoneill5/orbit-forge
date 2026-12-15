/** Deterministic 1D value noise. Terrain visuals sample a baked texture, not this shader-side. */

export function hash1(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

export function noise1(x) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash1(i) + (hash1(i + 1) - hash1(i)) * u;
}

export function fbm(x, octaves = 4) {
  let v = 0;
  let a = 0.5;
  let f = 1;
  let s = 0;
  for (let i = 0; i < octaves; i++) {
    v += a * noise1(x * f);
    s += a;
    a *= 0.5;
    f *= 2.03;
  }
  return v / s;
}
