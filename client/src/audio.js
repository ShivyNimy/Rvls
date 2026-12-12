// ============================================================
// FRAGLINE — procedural audio engine (WebAudio, no assets)
// Gunshots, footsteps, hits, UI, ambient music — all synthesized
// and synchronized with gameplay/animation events.
// ============================================================

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null; this.sfx = null; this.music = null; this.ui = null;
    this.vol = { master: 0.8, sfx: 0.9, music: 0.4, ui: 0.7 };
    this.musicTimer = null;
    this.step = 0;
  }
  init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain(); this.master.gain.value = this.vol.master;
    this.master.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain(); this.sfx.gain.value = this.vol.sfx; this.sfx.connect(this.master);
    this.music = this.ctx.createGain(); this.music.gain.value = this.vol.music; this.music.connect(this.master);
    this.ui = this.ctx.createGain(); this.ui.gain.value = this.vol.ui; this.ui.connect(this.master);
  }
  suspend() {
    try { this.ctx?.suspend?.(); } catch { /* already closed */ }
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
  }
  resume() {
    try { this.ctx?.resume?.(); } catch { /* ignore */ }
  }
  setVolumes(v) {
    Object.assign(this.vol, v);
    if (!this.ctx) return;
    this.master.gain.value = v.master ?? this.vol.master;
    this.sfx.gain.value = v.sfx ?? this.vol.sfx;
    this.music.gain.value = v.music ?? this.vol.music;
    if (this.ui) this.ui.gain.value = v.ui ?? this.vol.ui;
  }
  noiseBuffer(dur) {
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  playNoise({ dur = 0.15, freq = 1000, q = 0.8, gain = 0.5, type = 'lowpass', when = 0 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuffer(dur);
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.sfx);
    src.start(t); src.stop(t + dur);
  }
  playTone({ freq = 440, dur = 0.1, gain = 0.2, type = 'sine', when = 0, slide = 0, bus = 'sfx' }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(bus === 'ui' && this.ui ? this.ui : bus === 'music' && this.music ? this.music : this.sfx);
    o.start(t); o.stop(t + dur);
  }
  // ---- weapon sounds (per-category character) ----
  shoot(weaponId) {
    switch (weaponId) {
      case 'mule12': // shotgun: big boom
        this.playNoise({ dur: 0.35, freq: 900, gain: 0.9 });
        this.playTone({ freq: 120, dur: 0.25, gain: 0.5, type: 'triangle', slide: -60 });
        break;
      case 'longbow': // sniper: crack + tail
        this.playNoise({ dur: 0.5, freq: 2400, gain: 0.85, type: 'bandpass', q: 1.2 });
        this.playNoise({ dur: 0.18, freq: 5000, gain: 0.5, type: 'highpass', when: 0 });
        this.playTone({ freq: 90, dur: 0.4, gain: 0.55, type: 'triangle', slide: -40 });
        break;
      case 'wasp9': case 'hornet': // smg: fast snap
        this.playNoise({ dur: 0.09, freq: 1800, gain: 0.5 });
        this.playTone({ freq: 200, dur: 0.06, gain: 0.25, type: 'square', slide: -80 });
        break;
      case 'p9':
        this.playNoise({ dur: 0.12, freq: 1500, gain: 0.55 });
        this.playTone({ freq: 160, dur: 0.08, gain: 0.3, type: 'square', slide: -60 });
        break;
      case 'knife':
        this.playNoise({ dur: 0.14, freq: 3000, gain: 0.25, type: 'bandpass', q: 3 });
        break;
      default: // vk7 rifle
        this.playNoise({ dur: 0.14, freq: 1400, gain: 0.6 });
        this.playTone({ freq: 140, dur: 0.1, gain: 0.35, type: 'triangle', slide: -50 });
    }
  }
  dryFire() { this.playTone({ freq: 900, dur: 0.05, gain: 0.2, type: 'square' }); }
  reloadStart() { this.playTone({ freq: 500, dur: 0.06, gain: 0.2, type: 'square' }); this.playNoise({ dur: 0.08, freq: 2000, gain: 0.15, when: 0.08 }); }
  reloadEnd() { this.playTone({ freq: 700, dur: 0.06, gain: 0.25, type: 'square' }); this.playNoise({ dur: 0.06, freq: 2600, gain: 0.2, when: 0.05 }); }
  footstep(run = true) { this.playNoise({ dur: 0.07, freq: run ? 500 : 350, gain: run ? 0.14 : 0.09 }); }
  jump() { this.playNoise({ dur: 0.1, freq: 700, gain: 0.1 }); }
  land() { this.playNoise({ dur: 0.12, freq: 300, gain: 0.3 }); this.playTone({ freq: 80, dur: 0.1, gain: 0.2, type: 'triangle' }); }
  slide() { this.playNoise({ dur: 0.35, freq: 800, gain: 0.2 }); }
  hit(headshot) { this.playTone({ freq: headshot ? 1400 : 1000, dur: 0.07, gain: 0.3, type: 'square' }); }
  hurt() { this.playTone({ freq: 220, dur: 0.12, gain: 0.35, type: 'sawtooth', slide: -80 }); }
  kill() { this.playTone({ freq: 880, dur: 0.09, gain: 0.3 }); this.playTone({ freq: 1320, dur: 0.14, gain: 0.3, when: 0.08 }); }
  uiClick() { this.playTone({ freq: 1200, dur: 0.04, gain: 0.12, type: 'square', bus: 'ui' }); }
  uiHover() { this.playTone({ freq: 800, dur: 0.03, gain: 0.05 }); }
  equip() { this.playNoise({ dur: 0.1, freq: 1800, gain: 0.2, type: 'bandpass', q: 2 }); }
  inspect() { this.playNoise({ dur: 0.3, freq: 1200, gain: 0.12, type: 'bandpass', q: 2 }); }
  victory() { [523, 659, 784, 1047].forEach((f, i) => this.playTone({ freq: f, dur: 0.25, gain: 0.25, when: i * 0.12 })); }
  defeat() { [392, 330, 262].forEach((f, i) => this.playTone({ freq: f, dur: 0.3, gain: 0.22, type: 'triangle', when: i * 0.16 })); }
  // ---- ambient menu music: slow synth pad arpeggio ----
  startMusic() {
    if (!this.ctx || this.musicTimer) return;
    const scale = [110, 130.8, 164.8, 196, 261.6, 329.6];
    const tick = () => {
      const f = scale[this.step % scale.length];
      this.playTone({ freq: f, dur: 1.6, gain: 0.06, type: 'triangle' });
      if (this.step % 4 === 0) this.playTone({ freq: f / 2, dur: 3.2, gain: 0.05, type: 'sine' });
      this.step++;
    };
    tick();
    this.musicTimer = setInterval(tick, 900);
  }
  stopMusic() { clearInterval(this.musicTimer); this.musicTimer = null; }
}
