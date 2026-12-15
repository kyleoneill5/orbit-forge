import { wrapPi } from './format.js';

const G0 = 9.80665;

export function orbitFromState(mu, x, y, vx, vy) {
  const r = Math.hypot(x, y);
  if (r < 1 || !Number.isFinite(mu) || mu <= 0) return null;
  const v2 = vx * vx + vy * vy;
  const rv = x * vx + y * vy;
  const h = x * vy - y * vx;
  const ex = (v2 - mu / r) * x - rv * vx;
  const ey = (v2 - mu / r) * y - rv * vy;
  const eVecX = ex / mu;
  const eVecY = ey / mu;
  const e = Math.hypot(eVecX, eVecY);
  const energy = v2 / 2 - mu / r;
  const hyperbolic = e >= 1 - 1e-8 || energy >= 0;
  const a = Math.abs(energy) < 1e-8 ? Infinity : -mu / (2 * energy);
  const p = (h * h) / mu;
  let argp = Math.atan2(eVecY, eVecX);
  const theta = Math.atan2(y, x);
  let nu = wrapPi(theta - argp);
  if (e < 1e-5) {
    argp = 0;
    nu = theta;
  }
  let M = 0;
  if (!hyperbolic && Number.isFinite(a)) {
    const E = trueToE(nu, Math.min(e, 0.999999));
    M = wrapPi(E - e * Math.sin(E));
  } else if (hyperbolic && e > 1) {
    const H = trueToH(nu, e);
    M = e * Math.sinh(H) - H;
  }
  const peri = e < 1 ? Math.abs(a) * (1 - e) : p / (1 + e);
  const apo = hyperbolic || e >= 1 ? Infinity : Math.abs(a) * (1 + e);
  return {
    mu, a, e, argp, nu, M, h, energy, p,
    apo, peri, hyperbolic,
  };
}

export function trueToE(nu, e) {
  const cosE = (e + Math.cos(nu)) / (1 + e * Math.cos(nu));
  const sinE = (Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(nu)) / (1 + e * Math.cos(nu));
  return Math.atan2(sinE, cosE);
}

export function trueToH(nu, e) {
  const c = Math.cos(nu);
  const s = Math.sin(nu);
  const ch = (e + c) / (1 + e * c);
  const sh = (Math.sqrt(e * e - 1) * s) / (1 + e * c);
  return Math.asinh(sh);
}

export function solveKeplerE(M, e) {
  let m = wrapPi(M);
  let E = e < 0.8 ? m : Math.PI * Math.sign(m || 1);
  for (let i = 0; i < 12; i++) {
    const f = E - e * Math.sin(E) - m;
    const fp = 1 - e * Math.cos(E);
    E -= f / fp;
  }
  return E;
}

export function solveKeplerH(M, e) {
  let H = Math.asinh(M / Math.max(e, 1.000001));
  for (let i = 0; i < 16; i++) {
    const sh = Math.sinh(H);
    const ch = Math.cosh(H);
    const f = e * sh - H - M;
    const fp = e * ch - 1;
    const step = f / fp;
    H -= step;
    if (Math.abs(step) < 1e-10) break;
  }
  return H;
}

export function stateAtNu(mu, orb, nu) {
  const e = orb.e;
  const p = orb.p > 0 ? orb.p : Math.abs(orb.a) * (1 - e * e);
  const denom = 1 + e * Math.cos(nu);
  const r = Math.abs(denom) < 1e-8 ? 1e12 : p / denom;
  const ang = orb.argp + nu;
  const factor = Math.sqrt(mu / Math.max(p, 1));
  const vr = factor * e * Math.sin(nu);
  const vt = factor * (1 + e * Math.cos(nu));
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return {
    x: r * c,
    y: r * s,
    vx: vr * c - vt * s,
    vy: vr * s + vt * c,
    r,
    nu,
  };
}

export function propagateOrbit(orb, dt) {
  if (!orb) return null;
  const mu = orb.mu;
  if (orb.hyperbolic || orb.e >= 1) {
    if (!(orb.e > 1) || !Number.isFinite(orb.a)) {
      // Parabolic-ish: ballistic coast with no gravity fallback is unused.
      const nH = Math.sqrt(mu / Math.pow(Math.max(Math.abs(orb.a) || orb.p, 1), 3));
      const M = (orb.M || 0) + nH * dt;
      return { ...orb, M };
    }
    const n = Math.sqrt(mu / Math.pow(Math.abs(orb.a), 3));
    const M = orb.M + n * dt;
    const H = solveKeplerH(M, orb.e);
    const ch = Math.cosh(H);
    const sh = Math.sinh(H);
    const cosNu = (orb.e - ch) / (orb.e * ch - 1);
    const sinNu = (Math.sqrt(orb.e * orb.e - 1) * sh) / (orb.e * ch - 1);
    const nu = Math.atan2(sinNu, cosNu);
    const st = stateAtNu(mu, orb, nu);
    return { ...orb, M, nu, ...st };
  }
  const n = Math.sqrt(mu / Math.pow(orb.a, 3));
  const M = wrapPi(orb.M + n * dt);
  const E = solveKeplerE(M, Math.min(orb.e, 0.999999));
  const cosNu = (Math.cos(E) - orb.e) / (1 - orb.e * Math.cos(E));
  const sinNu = (Math.sqrt(1 - orb.e * orb.e) * Math.sin(E)) / (1 - orb.e * Math.cos(E));
  const nu = Math.atan2(sinNu, cosNu);
  const st = stateAtNu(mu, orb, nu);
  return { ...orb, M, nu, ...st };
}

export function timeUntilNu(orb, targetNu) {
  if (!orb || orb.hyperbolic || !(orb.e < 1) || !Number.isFinite(orb.a)) return Infinity;
  const e = Math.min(orb.e, 0.999999);
  const E = trueToE(targetNu, e);
  const M = wrapPi(E - e * Math.sin(E));
  let dM = wrapPi(M - orb.M);
  if (dM < 0) dM += Math.PI * 2;
  const n = Math.sqrt(orb.mu / Math.pow(orb.a, 3));
  return dM / n;
}

export function atmosphere(body, alt) {
  if (!body || !body.atmHeight || alt >= body.atmHeight) return { rho: 0, frac: 0, p: 0 };
  const a = Math.max(-2000, alt);
  const rho = body.rho0 * Math.exp(-Math.max(0, a) / body.scaleH);
  const frac = Math.min(1, rho / Math.max(body.rho0, 1e-6));
  return { rho, frac, p: frac };
}

export function rocketDv(isp, m0, m1) {
  if (!(m0 > m1) || m1 <= 0 || !(isp > 0)) return 0;
  return isp * G0 * Math.log(m0 / m1);
}

/**
 * Slider 0 cuts engines. Any demand above 0 maps into [min, 1].
 * Fun mode min is 0 so a single lit engine can sit below weight.
 * Realistic mode min is the published floor (about 40%), which is above
 * empty-booster weight, so the only landing is a timed hoverslam.
 */
export function mapThrottle(command, minFloor) {
  const c = Math.max(0, Math.min(1, command || 0));
  if (c <= 0.001) return 0;
  const min = Math.max(0, Math.min(0.95, minFloor || 0));
  return min + (1 - min) * c;
}

export function hoverThrottle(weightN, maxThrustN, minFloor) {
  if (!(maxThrustN > 0)) return null;
  const needed = weightN / maxThrustN;
  if (needed > 1) return null;
  const min = minFloor || 0;
  if (needed < min - 1e-6) return 0;
  if (needed <= min) return 0.001;
  return (needed - min) / (1 - min);
}

export const G0_STD = G0;
