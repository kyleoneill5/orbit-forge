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
};
// Engine sound profile per rocket: which real recording, pitch and weight.
const PROFILES = {
  f9: { roar: 'f9-roar', lift: 'f9-liftoff', rate: 1, gain: 0.8 },
  heavy: { roar: 'fh-roar', lift: 'fh-liftoff', rate: 0.94, gain: 0.95 },
  starship: { roar: 'starship-roar', lift: 'starship-liftoff', rate: 0.9, gain: 1 },
  saturn: { roar: 'saturn-roar', lift: 'saturn-liftoff', rate: 0.88, gain: 1 },
  hydrolox: { roar: 'saturn-roar', lift: 'saturn-liftoff', rate: 1.1, gain: 0.7 },
  small: { roar: 'f9-roar', lift: 'f9-liftoff', rate: 1.25, gain: 0.55 },
  ion: { roar: 'f9-roar', lift: null, rate: 2.2, gain: 0.08 },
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
      this.master = ctx.createGain();
      this.master.gain.value = this.on ? (this.settings.sfx ?? 0.85) : 0;
      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14; this.comp.ratio.value = 4;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.master.connect(this.comp); this.comp.connect(this.analyser); this.analyser.connect(ctx.destination);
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
        .then((buf) => { this.buffers[k] = buf; this.loaded++; })
        .catch((e) => { this.errors.push(f + ': ' + (e && e.message || e)); });
    }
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
    this.master.gain.setTargetAtTime(this.on ? (this.settings.sfx ?? 0.85) : 0, t, 0.05);
  }

  ready() { return !!(this.ctx && this.ctx.state === 'running' && this.started); }

  /** Live output level (RMS 0..1) from the analyser, for tests and the HUD. */
  level() {
    if (!this.analyser) return 0;
    const a = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(a);
    let s = 0; for (const x of a) s += x * x;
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
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = 800;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(0, Math.random() * Math.max(0, buf.duration - 0.5));
    const L = { key: bufKey, src, f, g };
    this.layers[name] = L;
    if (old) { try { old.g.gain.setTargetAtTime(0, ctx.currentTime, 0.15); old.src.stop(ctx.currentTime + 1); } catch {} }
    return L;
  }

  shot(key, gain = 1, opts = {}) {
    if (!this.ready() || !this.on) return;
    const ctx = this.ctx; const t = ctx.currentTime + (opts.delay || 0);
    let src;
    if (key === 'noise') { src = ctx.createBufferSource(); src.buffer = this.white; }
    else { const b = this.buffers[key]; if (!b) return; src = ctx.createBufferSource(); src.buffer = b; }
    src.playbackRate.value = opts.rate || 1;
    const f = ctx.createBiquadFilter(); f.type = opts.type || 'lowpass'; f.frequency.value = opts.freq || 18000; f.Q.value = opts.q || 0.7;
    const g = ctx.createGain();
    const dur = opts.dur || (src.buffer.duration / (opts.rate || 1));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + (opts.attack || 0.01));
    g.gain.setTargetAtTime(0.0001, t + Math.max(0.02, dur - (opts.release || 0.3)), (opts.release || 0.3) / 3);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, opts.offset || 0); src.stop(t + dur + 0.5);
    this.stats.events.push(opts.label || key);
    if (this.stats.events.length > 40) this.stats.events.shift();
  }

  // Short synthesized transients for mechanical events (no clean public-domain recordings of these exist).
  clunk(gain = 0.6) { this.shot('noise', gain, { freq: 220, dur: 0.35, release: 0.25, label: 'clunk' }); this.shot('noise', gain * 0.5, { type: 'bandpass', freq: 1800, q: 1.2, dur: 0.08, release: 0.05, label: 'clunk-hi' }); }
  puff(gain = 0.12) { this.shot('noise', gain, { type: 'bandpass', freq: 3200, q: 0.8, dur: 0.09, release: 0.06, label: 'rcs' }); }
  pop(gain = 0.5) { this.shot('noise', gain, { type: 'bandpass', freq: 600, q: 0.9, dur: 0.5, attack: 0.005, release: 0.4, label: 'chute' }); }
  splash(gain = 0.7) { this.shot('noise', gain, { freq: 900, dur: 1.8, attack: 0.02, release: 1.4, label: 'splash' }); }
  thump(gain = 0.7) { this.shot('noise', gain, { freq: 140, dur: 0.6, attack: 0.005, release: 0.45, label: 'touchdown' }); }

  /** Called every frame with the game state. */
  tick(state, dt) {
    if (!this.ready()) return;
    const sim = state.sim;
    const flying = sim && (state.screen === 'flight' || state.screen === 'map') && !state.paused;
    const v = flying ? sim.vessels[sim.active] : null;
    const t = this.ctx.currentTime;
    if (!v || !this.on) {
      for (const L of Object.values(this.layers)) L.g.gain.setTargetAtTime(0, t, 0.12);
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
    const roar = this.layer('roar', prof.roar);
    const air = this.layer('air', prof.roar, 'lowpass');
    if (roar) {
      // Air: full-band crackle at the pad; vacuum: muffled hull rumble, never silent.
      const g = loud * (0.22 + 0.78 * Math.sqrt(dens));
      roar.g.gain.setTargetAtTime(g, t, 0.08);
      roar.f.frequency.setTargetAtTime(dens > 0.001 ? 500 + 11000 * Math.sqrt(dens) : 260, t, 0.15);
      roar.src.playbackRate.setTargetAtTime(prof.rate * (0.92 + 0.1 * lvl), t, 0.2);
    }
    if (air) { // re-entry plasma / wind: dynamic pressure, pitched-down real roar through a sweeping band
      const spd = Math.hypot(v.vx, v.vy);
      const q = 0.5 * atm.rho * spd * spd;
      const heat = v.heatFrac || 0;
      const k = Math.min(1, q / 35000 + heat * 0.6) * (firing ? 0.4 : 1);
      air.g.gain.setTargetAtTime(k * 0.7, t, 0.2);
      air.f.frequency.setTargetAtTime(300 + 2500 * Math.min(1, q / 60000), t, 0.25);
      air.src.playbackRate.setTargetAtTime(0.55, t, 0.3);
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
    if (fl) { fl.g.gain.setTargetAtTime(far * 0.45, t, 0.15); fl.f.frequency.setTargetAtTime(1400, t, 0.2); fl.src.playbackRate.setTargetAtTime(0.9, t, 0.3); }
    this.stats.far = far;
    // Events.
    const now = this.snapshot(sim, v);
    const p = this.prev;
    if (p && p.id === now.id) {
      if (!p.firing && firing && alt < 300 && prof.lift) this.shot(prof.lift, 0.9 * prof.gain, { rate: prof.rate, release: 2, label: 'liftoff' });
      else if (!p.firing && firing && p.vessels < now.vessels) this.shot(prof.lift || prof.roar, 0.45, { rate: prof.rate * 1.05, dur: 2.5, freq: dens > 0.01 ? 6000 : 900, release: 1.5, label: 'ignition-surge' });
      if (now.gear !== p.gear) this.clunk(0.35);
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
    if (sim.input.rcs && stick > 0.1 && (!firing || dens < 0.02) && this.rcsT <= 0) { this.puff(0.14); this.rcsT = 0.14 + Math.random() * 0.08; }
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
