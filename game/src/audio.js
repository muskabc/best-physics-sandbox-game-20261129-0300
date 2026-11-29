// audio.js — every sound is synthesised with WebAudio: no audio files, no
// network. Thuds scale with impact speed, booms are a noise burst through a
// falling low-pass, clicks and pops are short oscillator blips. The context
// is created lazily on the first user gesture, as browsers require.

export class Sfx {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.lastThud = 0;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return true;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  noiseBuffer(dur) {
    const n = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  thud(speed) {
    if (this.muted || !this.ensure()) return;
    const now = performance.now();
    if (now - this.lastThud < 45) return; // throttle machine-gun impacts
    this.lastThud = now;
    const t = this.ctx.currentTime;
    const vol = Math.min(0.7, speed / 900);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(0.12);
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 240 + Math.min(600, speed);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    src.connect(filt).connect(gain).connect(this.master);
    src.start(t);
    // a low sine knock under the noise gives it weight
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(vol * 0.8, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(og).connect(this.master);
    osc.start(t); osc.stop(t + 0.15);
  }

  boom() {
    if (this.muted || !this.ensure()) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(0.9);
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(900, t);
    filt.frequency.exponentialRampToValueAtTime(60, t + 0.8);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.95, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    src.connect(filt).connect(gain).connect(this.master);
    src.start(t);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(70, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.7);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.9, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.75);
    osc.connect(og).connect(this.master);
    osc.start(t); osc.stop(t + 0.8);
  }

  blip(freq, dur = 0.07, type = 'square', vol = 0.18) {
    if (this.muted || !this.ensure()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  click() { this.blip(660, 0.05, 'square', 0.12); }
  place() { this.blip(320, 0.08, 'triangle', 0.22); }
  pop() { this.blip(880, 0.06, 'sine', 0.3); this.blip(1400, 0.05, 'sine', 0.18); }
  snap() { this.blip(180, 0.1, 'sawtooth', 0.22); }
  win() {
    if (this.muted || !this.ensure()) return;
    [523, 659, 784, 1046].forEach((f, i) => {
      setTimeout(() => this.blip(f, 0.16, 'triangle', 0.25), i * 110);
    });
  }
}
