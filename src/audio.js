/**
 * ORBIT FORGE sound: real launch recordings (NASA / USSF public domain, CC0, CC BY; see public/audio/CREDITS.md)
 * mixed live with Web Audio. Engine loops follow throttle, engine count and air density; one-shots fire on
 * flight events. Never throws: if audio is blocked or unsupported the game simply runs silent.
 */
import { getPart } from './parts.js';
import { atmosphere } from './physics.js';

const FILES = {
  'f9-roar': 'f9-roar.mp3', 'f9-liftoff': 'f9-liftoff.mp3',
  'fh-roar': 'fh-roar.mp3', 'fh-liftoff': 'fh-liftoff.mp3',
  'starship-roar': 'starship-roar.mp3', 'starship-liftoff': 'starship-liftoff.mp3',
  'saturn-roar': 'saturn-roar.mp3', 'saturn-liftoff': 'saturn-liftoff.mp3',
  'sonic-boom': 'sonic-boom.mp3', explosion: 'explosion.mp3',
  rumble: 'rumble.mp3', 'rcs-puff': 'rcs-puff.mp3', 'stage-sep': 'stage-sep.mp3',
  chute: 'chute.mp3', touchdown: 'touchdown.mp3', splash: 'splash.mp3',
};
const LOOPS = new Set(['f9-roar', 'fh-roar', 'starship-roar', 'saturn-roar', 'rumble']);
// Loudness: master gain, post-compressor drive, and the brick-wall output ceiling (-0.5 dBFS).
export const MASTER = 1.0;
export const DRIVE = 1.0;
export const CEIL = 0.94;
/** Brick-wall soft-clip curve for a WaveShaper fed at half level: linear to 0.8, smooth knee, never above ceil. */
export function brickwall(ceil = CEIL, n = 4096) {
  const c = new Float32Array(n); const knee = 0.8; const room = ceil - knee;
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 2; const a = Math.abs(x);
    const y = a <= knee ? a : knee + room * Math.tanh((a - knee) / room);
    c[i] = Math.sign(x) * Math.min(ceil, y);
  }
  return c;
}
const clampRate = (r) => Math.max(0.92, Math.min(1.08, r));
// Engine sound profile per rocket: which real recording, pitch and weight.
const PROFILES = {
  f9: { roar: 'f9-roar', lift: 'f9-liftoff', rate: 1, gain: 0.8, rumble: 0.55 },
  heavy: { roar: 'fh-roar', lift: 'fh-liftoff', rate: 0.98, gain: 0.9, rumble: 0.8 },
  starship: { roar: 'starship-roar', lift: 'starship-liftoff', rate: 0.97, gain: 0.95, rumble: 1 },
  saturn: { roar: 'saturn-roar', lift: 'saturn-liftoff', rate: 0.96, gain: 1, rumble: 0.9 },
  hydrolox: { roar: 'saturn-roar', lift: 'saturn-liftoff', rate: 1.04, gain: 0.7, rumble: 0.5 },
  small: { roar: 'f9-roar', lift: 'f9-liftoff', rate: 1.06, gain: 0.55, rumble: 0.3 },
  ion: { roar: 'f9-roar', lift: null, rate: 1.08, gain: 0.05, rumble: 0.05 },
};

export function profileFor(blueprintId, plume, engines) {
  if (blueprintId === 'heavy') return 'heavy';
  if (blueprintId === 'colossus' || plume === 'methalox') return 'starship';
  if (blueprintId === 'saturn') return 'saturn';
  if (plume === 'ion') return 'ion';
  if (plume === 'hydrolox') return 'hydrolox';
  if (blueprintId === 'aether' || blueprintId === 'aether-crew') return 'f9';
  if (blueprintId === 'leviathan' || engines >= 20) return 'starship';
  return engines >= 5 ? 'f9' : 'small';
}

export class AudioBus {
  constructor(settings, base = './audio/') {
    this.settings = settings;
    this.base = base;
    this.ctx = null;
    this.buffers = {};
    this.loaded = 0;
    this.errors = [];
    this.started = false;
    this.layers = {};
    this.prev = null;
    this.rcsT = 0;
    this.booms = new WeakSet();
    this.stats = { events: [] };
  }

  get on() { return this.settings.sound !== false; }

  ensure() {
    if (this.ctx) return this.ctx;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      const ctx = new Ctx();
      this.ctx = ctx;
      // Master: gain -> glue compressor -> drive -> fast limiter -> oversampled brick-wall soft clip
      // (ceiling 0.94 = -0.5 dBFS) -> out. Clips are mastered hot (-9 LUFS), so this runs loud but clean.
      this.master = ctx.createGain();
      this.master.gain.value = this.on ? MASTER * (this.settings.sfx ?? 0.85) : 0;
      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -16; this.comp.knee.value = 10; this.comp.ratio.value = 2.5;
      this.comp.attack.value = 0.01; this.comp.release.value = 0.25;
      this.drive = ctx.createGain(); this.drive.gain.value = DRIVE;
      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -2; this.limiter.knee.value = 1; this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.001; this.limiter.release.value = 0.1;
      this.pre = ctx.createGain(); this.pre.gain.value = 0.5; // shaper input domain covers +6 dB of overs
      this.ceiling = ctx.createWaveShaper(); this.ceiling.curve = brickwall(CEIL); this.ceiling.oversample = '4x';
      this.trim = this.ceiling;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.master.connect(this.comp); this.comp.connect(this.drive); this.drive.connect(this.limiter); this.limiter.connect(this.pre); this.pre.connect(this.ceiling);
      this.trim.connect(this.analyser); this.analyser.connect(ctx.destination);
      const white = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const wd = white.getChannelData(0);
      for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1;
      this.white = white;
      this.load();
    } catch (e) { this.errors.push(String(e)); this.ctx = null; }
    return this.ctx;
  }

  load() {
    for (const [k, f] of Object.entries(FILES)) {
      fetch(this.base + f).then((r) => { if (!r.ok) throw new Error(f + ' HTTP ' + r.status); return r.arrayBuffer(); })
        .then((ab) => new Promise((res, rej) => { const p = this.ctx.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); }))
        .then((buf) => { this.buffers[k] = LOOPS.has(k) ? this.prepLoop(buf) : buf; this.loaded++; })
        .catch((e) => { this.errors.push(f + ': ' + (e && e.message || e)); });
    }
  }

  /** Loops: drop any decoder padding and blend the last 40 ms into the start so the wrap is seamless. */
  prepLoop(buf) {
    const ch = buf.numberOfChannels; const n = buf.length;
    let a = 0, b = n - 1;
    const loud = (i) => { for (let c = 0; c < ch; c++) if (Math.abs(buf.getChannelData(c)[i]) > 1e-3) return true; return false; };
    while (a < n / 4 && !loud(a)) a++;
    while (b > n * 0.75 && !loud(b)) b--;
    const len = b - a + 1; const xf = Math.min(Math.floor(buf.sampleRate * 0.04), len >> 3);
    const out = this.ctx.createBuffer(ch, len - xf, buf.sampleRate);
    for (let c = 0; c < ch; c++) {
      const src = buf.getChannelData(c).subarray(a, b + 1); const dst = out.getChannelData(c);
      dst.set(src.subarray(0, len - xf));
      for (let i = 0; i < xf; i++) { const t = (i / xf) * Math.PI / 2; dst[i] = src[i] * Math.sin(t) + src[len - xf + i] * Math.cos(t); }
    }
    return out;
  }

  /** Call from any user gesture: creates or resumes the context (iOS needs a gesture). */
  unlock() {
    const ctx = this.ensure();
    if (!ctx) return;
    try {
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      if (!this.started) { // iOS: play a silent buffer inside the gesture
        const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(0);
        this.started = true;
      }
    } catch { /* stay silent */ }
  }

  applySettings() {
    if (!this.master) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(this.on ? MASTER * (this.settings.sfx ?? 0.85) : 0, t, 0.06);
  }

  ready() { return !!(this.ctx && this.ctx.state === 'running' && this.started); }

  /** Live output level (RMS 0..1) from the analyser, for tests and the HUD. */
  level() {
    if (!this.analyser) return 0;
    const a = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(a);
    let s = 0, pk = 0, jump = 0;
    for (let i = 0; i < a.length; i++) { const x = a[i]; if (!Number.isFinite(x)) { this.stats.nan = (this.stats.nan || 0) + 1; continue; } s += x * x; pk = Math.max(pk, Math.abs(x)); if (i) jump = Math.max(jump, Math.abs(x - a[i - 1])); }
    this.stats.peak = Math.max(this.stats.peak || 0, pk);
    this.stats.jump = Math.max(this.stats.jump || 0, jump);
    return Math.sqrt(s / a.length);
  }

  // A looping layer: buffer (or noise) -> lowpass -> gain -> master.
  layer(name, bufKey, type = 'lowpass') {
    if (this.layers[name] && this.layers[name].key === bufKey) return this.layers[name];
    const buf = bufKey === 'noise' ? this.white : this.buffers[bufKey];
    if (!buf) return null;
    const ctx = this.ctx;
    const old = this.layers[name];
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = 800; f.Q.value = 0.5;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(0, Math.random() * Math.max(0, buf.duration - 0.5));
    const L = { key: bufKey, src, f, g };
    this.layers[name] = L;
    if (old) { try { old.g.gain.setTargetAtTime(0, ctx.currentTime, 0.25); old.src.stop(ctx.currentTime + 1.5); } catch {} }
    return L;
  }

  shot(key, gain = 1, opts = {}) {
    if (!this.ready() || !this.on) return;
    const ctx = this.ctx; const t = ctx.currentTime + (opts.delay || 0);
    let src;
    if (key === 'noise') { src = ctx.createBufferSource(); src.buffer = this.white; }
    else { const b = this.buffers[key]; if (!b) return; src = ctx.createBufferSource(); src.buffer = b; }
    src.playbackRate.value = clampRate(opts.rate || 1);
    const f = ctx.createBiquadFilter(); f.type = opts.type || 'lowpass'; f.frequency.value = opts.freq || 18000; f.Q.value = opts.q || 0.7;
    const g = ctx.createGain();
    const dur = opts.dur || (src.buffer.duration / (opts.rate || 1));
    g.gain.setValueAtTime(0, t);
    g.gain.setTargetAtTime(gain, t, (opts.attack || 0.004) / 3);
    g.gain.setTargetAtTime(0, t + Math.max(0.02, dur - (opts.release || 0.3)), (opts.release || 0.3) / 4);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, opts.offset || 0); src.stop(t + dur + 0.5);
    this.stats.events.push(opts.label || key);
    if (this.stats.events.length > 40) this.stats.events.shift();
  }

  // Mechanical one-shots: short clips shaped from the real recordings (public/audio), no synthesized noise.
  clunk(gain = 0.6) { this.shot('stage-sep', gain, { label: 'stage-sep', release: 0.4 }); }
  puff(gain = 0.25) { this.shot('rcs-puff', gain, { rate: 0.96 + Math.random() * 0.08, label: 'rcs', release: 0.1 }); }
  pop(gain = 0.6) { this.shot('chute', gain, { label: 'chute', release: 0.5 }); }
  splash(gain = 0.8) { this.shot('splash', gain, { label: 'splash', release: 0.8 }); }
  thump(gain = 0.8) { this.shot('touchdown', gain, { label: 'touchdown', release: 0.4 }); }
  gearClunk(gain = 0.35) { this.shot('stage-sep', gain, { freq: 900, rate: 1.06, label: 'gear', release: 0.3 }); }

  /** Called every frame with the game state. */
  tick(state, dt) {
    if (!this.ready()) return;
    const sim = state.sim;
    const flying = sim && (state.screen === 'flight' || state.screen === 'map') && !state.paused;
    const v = flying ? sim.vessels[sim.active] : null;
    const t = this.ctx.currentTime;
    if (!v || !this.on) {
      for (const L of Object.values(this.layers)) L.g.gain.setTargetAtTime(0, t, 0.15);
      this.prev = v ? this.snapshot(sim, v) : null;
      return;
    }
    const body = sim.system[v.soi];
    const alt = Math.hypot(v.x, v.y) - body.radius;
    const atm = atmosphere(body, alt);
    const dens = Math.min(1, atm.rho / 1.225);
    // Engines: count, throttle and plume type on the active craft.
    let n = 0, lvl = 0, plume = 'kerolox', thrust = 0;
    for (const p of v.parts) {
      if (p.gone) continue;
      const d = getPart(p.defId);
      if (!d.thrustVac) continue;
      const on = p.thrNow || 0;
      if (on > 0.01) { const b = p.activeBells || d.bells || 1; n += b; lvl = Math.max(lvl, on); plume = d.plume || plume; thrust += d.thrustVac * on; }
    }
    const bp = (state.build && state.build.blueprintId) || state.buildSource;
    const prof = PROFILES[profileFor(bp, plume, n)];
    const firing = n > 0 && lvl > 0.01;
    const loud = firing ? prof.gain * (0.35 + 0.65 * lvl) * Math.min(1.3, 0.55 + Math.log10(1 + n) * 0.45) : 0;
    // Three engine layers, crossfaded by air density (no heavy pitch shifting):
    //  crackle = this rocket's own recording, bright at the pad, closing down with altitude;
    //  rumble  = deep heavy-lift pad rumble under every engine;  hull = the same rumble, muffled, in vacuum.
    const sd = Math.sqrt(dens);
    const rate = clampRate(prof.rate * (0.98 + 0.04 * lvl));
    const roar = this.layer('roar', prof.roar);
    if (roar) {
      roar.g.gain.setTargetAtTime(loud * (0.08 + 0.92 * sd), t, 0.12);
      roar.f.frequency.setTargetAtTime(900 + 15000 * sd, t, 0.3);
      roar.src.playbackRate.setTargetAtTime(rate, t, 0.4);
    }
    const rum = this.layer('rumble', 'rumble');
    if (rum) {
      rum.g.gain.setTargetAtTime(loud * prof.rumble * (0.35 + 0.5 * sd), t, 0.15);
      rum.f.frequency.setTargetAtTime(160 + 160 * sd, t, 0.3);
      rum.src.playbackRate.setTargetAtTime(rate, t, 0.4);
    }
    const hull = this.layer('hull', prof.roar);
    if (hull) { // vacuum: structure-borne hull rumble, never silent while engines fire
      hull.g.gain.setTargetAtTime(loud * 0.55 * (1 - sd), t, 0.2);
      hull.f.frequency.setTargetAtTime(220, t, 0.3);
      hull.src.playbackRate.setTargetAtTime(clampRate(rate * 0.96), t, 0.4);
    }
    const air = this.layer('air', 'saturn-roar', 'bandpass');
    if (air) { // re-entry plasma / wind roar from dynamic pressure and heating
      const spd = Math.hypot(v.vx, v.vy);
      const q = 0.5 * atm.rho * spd * spd;
      const heat = v.heatFrac || 0;
      const k = Math.min(1, q / 35000 + heat * 0.6) * (firing ? 0.35 : 1);
      air.g.gain.setTargetAtTime(k * 0.8, t, 0.3);
      air.f.frequency.setTargetAtTime(350 + 1800 * Math.min(1, q / 60000), t, 0.4);
      air.src.playbackRate.setTargetAtTime(0.94, t, 0.5);
    }
    this.level_ = loud;
    // Recovering boosters: their entry and landing burns heard as a distant roar.
    let far = 0;
    for (const o of sim.vessels) {
      if (o === v || !o.recTgt || o.landed || o.caught || o.exploded) continue;
      const oa = Math.hypot(o.x, o.y) - sim.system[o.soi].radius;
      if (oa > 70000) continue;
      let ob = 0;
      for (const q of o.parts) if (!q.gone && (q.thrNow || 0) > 0.01 && getPart(q.defId).thrustVac) ob += q.activeBells || 1;
      if (ob) far = Math.max(far, Math.min(1, 0.4 + ob * 0.15) * (oa < 20000 ? 1 : 0.5));
    }
    const fl = this.layer('far', 'f9-roar');
    if (fl) { fl.g.gain.setTargetAtTime(far * 0.45, t, 0.25); fl.f.frequency.setTargetAtTime(1600, t, 0.3); fl.src.playbackRate.setTargetAtTime(0.98, t, 0.4); }
    this.stats.far = far;
    // Events.
    const now = this.snapshot(sim, v);
    const p = this.prev;
    if (p && p.id === now.id) {
      if (!p.firing && firing && alt < 300 && prof.lift) this.shot(prof.lift, 0.85 * prof.gain, { rate: prof.rate, release: 3, label: 'liftoff' });
      else if (!p.firing && firing && p.vessels < now.vessels) this.shot(prof.lift || prof.roar, 0.45, { rate: prof.rate, dur: 2.5, freq: dens > 0.01 ? 8000 : 1200, release: 1.5, label: 'ignition-surge' });
      if (now.gear !== p.gear) this.gearClunk(0.35);
      if (now.chute && !p.chute) this.pop(0.55);
      if (now.exploded && !p.exploded) this.shot('explosion', 1, { label: 'explosion' });
      if ((now.landed || now.caught) && !(p.landed || p.caught) && !now.exploded) { if (v.splashed) this.splash(); else this.thump(); }
      if (now.notes > p.notes) {
        for (const n2 of sim.notes.slice(-(now.notes - p.notes))) if (/drogue|main|chute|canop/i.test(n2.text || '') && !now.chute) this.pop(0.45);
      }
    }
    if (p && now.vessels > p.vessels) { this.clunk(0.8); this.stats.events.push('staging'); }
    else if (p && p.id !== now.id && now.vessels >= p.vessels && p.vessels !== now.vessels) this.clunk(0.6);
    // RCS puffs while steering with RCS on and main engines quiet or in vacuum.
    this.rcsT -= dt;
    const stick = Math.abs(sim.input.stickX || 0) + Math.abs(sim.input.stickY || 0) + (state.steerTouch ? 1 : 0);
    if (sim.input.rcs && stick > 0.1 && (!firing || dens < 0.02) && this.rcsT <= 0) { this.puff(0.25); this.rcsT = 0.14 + Math.random() * 0.08; }
    // Sonic booms: any recovering booster or the active craft dropping through Mach 1 low in the air.
    for (const o of sim.vessels) {
      if (this.booms.has(o) || o.exploded) continue;
      const ob = sim.system[o.soi]; const oa = Math.hypot(o.x, o.y) - ob.radius;
      const vr = (o.vx * o.x + o.vy * o.y) / Math.hypot(o.x, o.y);
      if (vr < 0 && oa < 70000 && o !== v) this.stats.maxDesc = Math.max(this.stats.maxDesc || 0, Math.round(Math.hypot(o.vx, o.vy)));
      if (vr < 0 && Math.hypot(o.vx, o.vy) > 345 && oa < 70000) o._superDown = true;
      if (o._superDown && vr < 0 && oa < 25000 && oa > 800 && (Math.hypot(o.vx, o.vy) < 330 || oa < 8000) && (o.recTgt || o === v)) {
        this.booms.add(o);
        if (o.recTgt || o === v) this.shot('sonic-boom', o === v ? 0.8 : 0.9, { delay: 0.3, label: 'sonic-boom' });
        this.stats.booms = (this.stats.booms || 0) + 1;
      }
    }
    this.prev = now;
  }

  snapshot(sim, v) {
    let firing = false;
    for (const p of v.parts) if (!p.gone && (p.thrNow || 0) > 0.01 && getPart(p.defId).thrustVac) { firing = true; break; }
    return { id: v.id, firing, gear: v.gear, chute: !!v.chute, exploded: !!v.exploded, landed: !!v.landed, caught: !!v.caught, vessels: sim.vessels.length, notes: sim.notes.length };
  }
}
