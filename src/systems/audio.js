// src/systems/audio.js —— WebAudio 合成音效（无外部资源）。首次用户交互后解锁。

export class Audio {
  constructor(settings) {
    this.ctx = null;
    this.sfxVol = settings?.sfxVol ?? 0.6;
    this.musicVol = settings?.musicVol ?? 0.4;
    this.enabled = true;
    this._lastPlay = {};
  }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    } catch { this.ctx = null; }
  }
  setVolumes(sfx, music) {
    if (sfx != null) this.sfxVol = sfx;
    if (music != null) this.musicVol = music;
  }

  _tone(freq, dur, type, gain, slideTo) {
    if (!this.ctx || !this.enabled || this.sfxVol <= 0) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(gain * this.sfxVol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(t); o.stop(t + dur);
  }
  _noise(dur, gain, filterFreq) {
    if (!this.ctx || !this.enabled || this.sfxVol <= 0) return;
    const t = this.ctx.currentTime;
    const n = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const g = this.ctx.createGain(); g.gain.value = gain * this.sfxVol;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filterFreq || 1800;
    src.connect(f); f.connect(g); g.connect(this.ctx.destination);
    src.start(t);
  }

  play(name) {
    if (!this.ctx) return;
    // 简单节流防止同帧爆音
    const now = this.ctx.currentTime;
    if (this._lastPlay[name] && now - this._lastPlay[name] < 0.02) return;
    this._lastPlay[name] = now;
    switch (name) {
      case 'shoot': this._noise(0.08, 0.5, 2200); this._tone(220, 0.06, 'square', 0.12, 90); break;
      case 'eshoot': this._noise(0.07, 0.3, 1400); break;
      case 'reload': this._tone(420, 0.05, 'square', 0.1); setTimeout(() => this._tone(300, 0.06, 'square', 0.1), 120); break;
      case 'switch': this._tone(520, 0.04, 'square', 0.08); break;
      case 'hurt': this._noise(0.12, 0.5, 900); this._tone(140, 0.12, 'sawtooth', 0.18, 70); break;
      case 'dodge': this._tone(620, 0.12, 'sine', 0.12, 320); break;
      case 'throw': this._tone(360, 0.1, 'sine', 0.1, 220); break;
      case 'explode': this._noise(0.35, 0.7, 600); this._tone(90, 0.35, 'sawtooth', 0.2, 40); break;
      case 'kill': this._tone(720, 0.06, 'square', 0.12, 480); break;
      case 'pickup': this._tone(680, 0.07, 'sine', 0.12, 980); break;
      case 'ui': this._tone(560, 0.04, 'sine', 0.1); break;
      case 'alarm': this._tone(440, 0.2, 'sawtooth', 0.14, 660); break;
      case 'extract': this._tone(520, 0.5, 'sine', 0.16, 880); break;
      case 'win': [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this._tone(f, 0.2, 'square', 0.16), i * 120)); break;
      case 'lose': [400, 320, 240, 160].forEach((f, i) => setTimeout(() => this._tone(f, 0.25, 'sawtooth', 0.16), i * 160)); break;
      case 'wave': this._tone(330, 0.15, 'square', 0.14, 520); break;
      default: break;
    }
  }
}
