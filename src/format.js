export function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function wrapPi(a) {
  let x = (a + Math.PI) % (Math.PI * 2);
  if (x < 0) x += Math.PI * 2;
  return x - Math.PI;
}

export function fmtDist(m, units = 'metric') {
  const sign = m < 0 ? '-' : '';
  const a = Math.abs(m);
  if (units === 'imperial') {
    const ft = a * 3.28084;
    if (ft >= 5280) return `${sign}${(ft / 5280).toFixed(ft >= 52800 ? 1 : 2)} mi`;
    return `${sign}${ft.toFixed(0)} ft`;
  }
  if (a >= 1e8) return `${sign}${(a / 1e6).toFixed(0)} km`;
  if (a >= 10000) return `${sign}${(a / 1000).toFixed(a >= 1e6 ? 0 : 1)} km`;
  if (a >= 1000) return `${sign}${(a / 1000).toFixed(2)} km`;
  return `${sign}${a.toFixed(0)} m`;
}

export function fmtSpeed(ms, units = 'metric') {
  const a = Math.abs(ms);
  const sign = ms < 0 ? '-' : '';
  if (units === 'imperial') return `${sign}${(a * 2.23694).toFixed(0)} mph`;
  if (a >= 1000) return `${sign}${(a / 1000).toFixed(2)} km/s`;
  return `${sign}${a.toFixed(0)} m/s`;
}

export function fmtMass(kg) {
  if (kg >= 1e6) return `${(kg / 1e6).toFixed(2)} kt`;
  if (kg >= 1000) return `${(kg / 1000).toFixed(kg >= 10000 ? 1 : 2)} t`;
  return `${kg.toFixed(0)} kg`;
}

export function fmtDv(v) {
  if (!Number.isFinite(v)) return '—';
  if (v >= 10000) return `${(v / 1000).toFixed(2)} km/s`;
  return `${v.toFixed(0)} m/s`;
}

export function fmtTime(s) {
  if (!Number.isFinite(s) || s < 0) return '—';
  s = Math.round(s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec.toString().padStart(2, '0')}s`;
  return `${sec}s`;
}
