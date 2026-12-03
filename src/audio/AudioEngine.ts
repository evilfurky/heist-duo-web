/**
 * Thin Web Audio wrapper with separate music and SFX buses (§3). Placeholder sounds are short
 * generated tones (§8.4); swap in CC0 samples by id later. Resumes inside a user gesture (iOS).
 */
type Recipe = { type: OscillatorType | 'noise'; freq: number; to?: number; dur: number; gain: number; q?: number };

const RECIPES: Record<string, Recipe[]> = {
  'sfx.gunshot.pistol': [{ type: 'noise', freq: 1800, dur: 0.09, gain: 0.5 }, { type: 'square', freq: 180, to: 60, dur: 0.07, gain: 0.25 }],
  'sfx.gunshot.smg': [{ type: 'noise', freq: 2400, dur: 0.06, gain: 0.35 }, { type: 'square', freq: 220, to: 90, dur: 0.05, gain: 0.18 }],
  'sfx.gunshot.shotgun': [{ type: 'noise', freq: 900, dur: 0.22, gain: 0.7 }, { type: 'sawtooth', freq: 120, to: 40, dur: 0.16, gain: 0.3 }],
  'sfx.gunshot.rifle': [{ type: 'noise', freq: 1400, dur: 0.12, gain: 0.55 }, { type: 'square', freq: 160, to: 50, dur: 0.1, gain: 0.25 }],
  'sfx.hit': [{ type: 'triangle', freq: 1200, to: 900, dur: 0.05, gain: 0.25 }],
  'sfx.kill': [{ type: 'triangle', freq: 660, dur: 0.08, gain: 0.3 }, { type: 'triangle', freq: 990, dur: 0.16, gain: 0.3 }],
  'sfx.cash': [{ type: 'sine', freq: 1318, dur: 0.08, gain: 0.25 }, { type: 'sine', freq: 1760, dur: 0.18, gain: 0.25 }],
  'sfx.ui.click': [{ type: 'triangle', freq: 700, dur: 0.04, gain: 0.15 }],
  'sfx.rob.tick': [{ type: 'square', freq: 880, dur: 0.03, gain: 0.08 }],
  'sfx.rob.done': [{ type: 'sine', freq: 784, dur: 0.1, gain: 0.3 }, { type: 'sine', freq: 1046, dur: 0.1, gain: 0.3 }, { type: 'sine', freq: 1568, dur: 0.25, gain: 0.3 }],
  'sfx.alarm': [{ type: 'square', freq: 700, to: 1100, dur: 0.35, gain: 0.15 }, { type: 'square', freq: 1100, to: 700, dur: 0.35, gain: 0.15 }],
  'sfx.jump': [{ type: 'sine', freq: 300, to: 520, dur: 0.1, gain: 0.12 }],
  'sfx.car.door': [{ type: 'noise', freq: 400, dur: 0.08, gain: 0.25 }],
  'sfx.reload': [{ type: 'square', freq: 500, dur: 0.03, gain: 0.12 }, { type: 'square', freq: 360, dur: 0.05, gain: 0.12 }],
  'sfx.empty': [{ type: 'square', freq: 1200, dur: 0.02, gain: 0.08 }],
  'sfx.upgrade': [{ type: 'sine', freq: 523, dur: 0.1, gain: 0.25 }, { type: 'sine', freq: 659, dur: 0.1, gain: 0.25 }, { type: 'sine', freq: 784, dur: 0.1, gain: 0.25 }, { type: 'sine', freq: 1046, dur: 0.3, gain: 0.25 }],
  'sfx.quest': [{ type: 'triangle', freq: 880, dur: 0.1, gain: 0.25 }, { type: 'triangle', freq: 1318, dur: 0.22, gain: 0.25 }],
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private music: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private muted = false;
  sfxVolume = 0.8;
  musicVolume = 0.5;
  private engine: { osc: OscillatorNode; gain: GainNode } | null = null;

  /** Call from a user gesture (click / touch / key). */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.sfx = this.ctx.createGain();
      this.music = this.ctx.createGain();
      this.sfx.connect(this.master);
      this.music.connect(this.master);
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.applyVolumes();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean): void { this.muted = m; this.applyVolumes(); }
  setVolumes(sfx: number, music: number): void { this.sfxVolume = sfx; this.musicVolume = music; this.applyVolumes(); }

  private applyVolumes(): void {
    if (!this.master || !this.sfx || !this.music) return;
    this.master.gain.value = this.muted ? 0 : 1;
    this.sfx.gain.value = this.sfxVolume;
    this.music.gain.value = this.musicVolume;
  }

  play(id: string, volume = 1, pitch = 1): void {
    const ctx = this.ctx, out = this.sfx;
    if (!ctx || !out || this.muted || ctx.state !== 'running') return;
    const recipe = RECIPES[id];
    if (!recipe) return;
    let t = ctx.currentTime;
    for (const r of recipe) {
      const g = ctx.createGain();
      g.gain.setValueAtTime(r.gain * volume, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + r.dur);
      g.connect(out);
      if (r.type === 'noise') {
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = r.freq * pitch;
        f.Q.value = r.q ?? 0.8;
        src.connect(f); f.connect(g);
        src.start(t); src.stop(t + r.dur);
      } else {
        const o = ctx.createOscillator();
        o.type = r.type;
        o.frequency.setValueAtTime(r.freq * pitch, t);
        if (r.to) o.frequency.exponentialRampToValueAtTime(r.to * pitch, t + r.dur);
        o.connect(g);
        o.start(t); o.stop(t + r.dur);
      }
      if (recipe.length > 2 || id === 'sfx.alarm') t += r.dur * 0.8;
    }
  }

  /** Continuous engine hum while driving. */
  setEngine(active: boolean, speed: number): void {
    const ctx = this.ctx, out = this.sfx;
    if (!ctx || !out) return;
    if (active && !this.engine) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 500;
      osc.connect(f); f.connect(gain); gain.connect(out);
      osc.start();
      this.engine = { osc, gain };
    }
    if (this.engine) {
      this.engine.osc.frequency.setTargetAtTime(45 + Math.abs(speed) * 4, ctx.currentTime, 0.1);
      this.engine.gain.gain.setTargetAtTime(active && !this.muted ? 0.05 : 0, ctx.currentTime, 0.1);
    }
  }
}
