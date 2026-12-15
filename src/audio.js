/** Procedural Web Audio. No external files, so the game stays offline. */

const NOTES = [220, 247, 262, 294, 330, 392, 440];

export class AudioBus {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.master = null;
    this.sfx = null;
    this.music = null;
    this.engine = null;
    this.engineFilter = null;
    this.started = false;
    this.step = 0;
    this.timer = 0;
    this.mood = 'pad';
  }

  ensure() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 1;
    this.master.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain();
    this.sfx.gain.value = this.settings.sfx;
    this.sfx.connect(this.master);
    this.music = this.ctx.createGain();
    this.music.gain.value = this.settings.music * 0.5;
    this.music.connect(this.master);
    const noise = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const data = noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1;
      b = b * 0.96 + w * 0.04;
      data[i] = b * 2.2;
    }
    this.noiseBuf = noise;
    const white = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
    const wd = white.getChannelData(0);
    for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1;
    this.whiteBuf = white;
    const layer = (type, freq, q = 0.7) => {
      const filter = this.ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      filter.connect(gain);
      gain.connect(this.sfx);
      return { filter, gain };
    };
    this.rumble = layer('lowpass', 110, 0.6);
    this.body = layer('bandpass', 280, 0.8);
    this.crackle = layer('highpass', 1800, 0.4);
    this.sub = this.ctx.createOscillator();
    this.sub.type = 'sine';
    this.sub.frequency.value = 48;
    this.subGain = this.ctx.createGain();
    this.subGain.gain.value = 0;
    this.sub.connect(this.subGain);
    this.subGain.connect(this.sfx);
    this.engineFilter = this.rumble.filter;
    this.engineGain = this.rumble.gain;
  }

  async resume() {
    this.ensure();
    if (this.ctx && this.ctx.state === 'suspended') await this.ctx.resume();
    this.started = true;
    if (!this.engine && this.ctx) {
      const start = (node) => {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        src.loop = true;
        src.connect(node.filter);
        src.start();
        return src;
      };
      this.engine = start(this.rumble);
      this.engineBody = start(this.body);
      const crack = this.ctx.createBufferSource();
      crack.buffer = this.whiteBuf;
      crack.loop = true;
      crack.connect(this.crackle.filter);
      crack.start();
      this.engineCrack = crack;
      this.sub.start();
    }
  }

  applySettings() {
    if (!this.sfx) return;
    this.sfx.gain.value = this.settings.sfx;
    this.music.gain.value = this.settings.music * 0.5;
  }

  engineSet(throttle, plume = 'kerolox') {
    if (!this.rumble || !this.started) return;
    const t = this.ctx.currentTime;
    const k = Math.max(0, Math.min(1, throttle));
    const meth = plume === 'methalox';
    const ion = plume === 'ion';
    this.rumble.gain.gain.setTargetAtTime(k * (ion ? 0.05 : 0.42), t, 0.06);
    this.rumble.filter.frequency.setTargetAtTime(70 + k * (meth ? 90 : 55), t, 0.08);
    this.body.gain.gain.setTargetAtTime(k * (ion ? 0.04 : 0.22), t, 0.05);
    this.body.filter.frequency.setTargetAtTime((meth ? 420 : ion ? 1600 : 240) + k * 380, t, 0.07);
    this.crackle.gain.gain.setTargetAtTime(k * (ion ? 0.02 : 0.07), t, 0.04);
    this.crackle.filter.frequency.setTargetAtTime(1400 + k * 2200, t, 0.05);
    this.sub.frequency.setTargetAtTime(ion ? 90 : 36 + k * 28, t, 0.08);
    this.subGain.gain.setTargetAtTime(k * (ion ? 0.02 : 0.16), t, 0.06);
  }

  tick(dt, mood) {
    if (!this.ctx || !this.started || this.settings.music <= 0.01) return;
    this.mood = mood || this.mood;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = this.mood === 'flight' ? 0.55 : this.mood === 'reveal' ? 0.28 : 1.35;
    const freq = NOTES[this.step % NOTES.length] * (this.mood === 'reveal' ? 2 : 1);
    this.step++;
    this.tone(freq, this.mood === 'title' ? 1.4 : 0.7, 0.045, 'sine');
    if (this.step % 4 === 0) this.tone(freq / 2, 1.6, 0.03, 'triangle');
  }

  tone(freq, dur, gain, type = 'sine') {
    if (!this.ctx || !this.started) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(gain * this.settings.sfx, this.ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + dur);
    o.connect(g);
    g.connect(this.mood === 'title' || this.mood === 'flight' || this.mood === 'reveal' ? this.music : this.sfx);
    o.start();
    o.stop(this.ctx.currentTime + dur + 0.02);
  }

  blip() { this.tone(660, 0.09, 0.05, 'square'); }
  stage() { this.tone(140, 0.25, 0.12, 'sawtooth'); this.tone(420, 0.12, 0.06, 'square'); }
  boom() { this.tone(55, 0.6, 0.2, 'sawtooth'); this.tone(90, 0.4, 0.1, 'triangle'); }
  win() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.35, 0.07, 'triangle'), i * 110));
  }
  catch() { this.tone(180, 0.2, 0.08, 'square'); this.tone(540, 0.4, 0.07, 'triangle'); }
}
