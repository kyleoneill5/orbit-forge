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
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 240;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.sfx);
  }

  async resume() {
    this.ensure();
    if (this.ctx && this.ctx.state === 'suspended') await this.ctx.resume();
    this.started = true;
    if (!this.engine && this.ctx) {
      this.engine = this.ctx.createBufferSource();
      this.engine.buffer = this.noiseBuf;
      this.engine.loop = true;
      this.engine.connect(this.engineFilter);
      this.engine.start();
    }
  }

  applySettings() {
    if (!this.sfx) return;
    this.sfx.gain.value = this.settings.sfx;
    this.music.gain.value = this.settings.music * 0.5;
  }

  engineSet(throttle, plume = 'kerolox') {
    if (!this.engineGain || !this.started) return;
    const t = this.ctx.currentTime;
    const gain = Math.min(0.45, throttle * 0.38);
    this.engineGain.gain.setTargetAtTime(gain, t, 0.05);
    const base = plume === 'methalox' ? 520 : plume === 'nuclear' ? 180 : plume === 'fusion' ? 900 : plume === 'ion' ? 1400 : 280;
    this.engineFilter.frequency.setTargetAtTime(base + throttle * 900, t, 0.08);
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
