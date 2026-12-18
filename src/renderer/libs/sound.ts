// Procedural Web Audio API sound synthesizer for squishy boing, pop, drag & reply SFX

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

class SlimeSoundEngine {
  ctx: AudioContext | null = null;
  enabled = true;
  /* 0-1: every sound goes through one master gain, so the volume setting needs no change in each sound. */
  volume = 1;
  master: GainNode | null = null;

  setVolume(percent: unknown): void {
    const n = typeof percent === 'number' && Number.isFinite(percent) ? percent : 100;
    this.volume = Math.min(1, Math.max(0, n / 100));
    if (this.master) this.master.gain.value = this.volume;
  }

  _out(ctx: AudioContext): AudioNode {
    if (!this.master) {
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(ctx.destination);
    }
    return this.master;
  }

  setEnabled(enabled: unknown): void {
    this.enabled = Boolean(enabled);
  }

  _ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as WebkitWindow).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  // Squishy boing-pop when clicking the slime
  playClick() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(250, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.17);
    osc.frequency.exponentialRampToValueAtTime(510, now + 0.25);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    osc.connect(gain);
    gain.connect(this._out(ctx));
    osc.start(now);
    osc.stop(now + 0.29);
  }

  // Cute upward bloop when picking up / dragging the slime
  playDragStart() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(540, now + 0.11);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(gain);
    gain.connect(this._out(ctx));
    osc.start(now);
    osc.stop(now + 0.15);
  }

  // Jelly plop-wobble when releasing the slime
  playDragEnd() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(310, now + 0.19);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    gain.connect(this._out(ctx));
    osc.start(now);
    osc.stop(now + 0.24);
  }

  // Thinking shimmer (scales energy with effort level)
  playThinking(effort = 'medium') {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const notes =
      effort === 'high'
        ? [523.25, 659.25, 783.99, 1046.5]
        : effort === 'medium'
          ? [440, 554.37, 659.25]
          : [392, 493.88];

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = effort === 'high' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(effort === 'high' ? 0.12 : 0.08, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
      osc.connect(gain);
      gain.connect(this._out(ctx));
      osc.start(start);
      osc.stop(start + 0.2);
    });
  }

  // Expressive pop/chime when AI responds
  playReply(emotion = 'happy') {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (emotion === 'excited') {
      const seq = [523.25, 659.25, 783.99, 1046.5];
      seq.forEach((freq, i) => {
        const t = now + i * 0.065;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.06, t + 0.12);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.16, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(gain);
        gain.connect(this._out(ctx));
        osc.start(t);
        osc.stop(t + 0.24);
      });
    } else if (emotion === 'confused') {
      const seq = [440, 392, 466.16];
      seq.forEach((freq, i) => {
        const t = now + i * 0.08;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        if (i === 2) osc.frequency.exponentialRampToValueAtTime(530, t + 0.16);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.14, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        osc.connect(gain);
        gain.connect(this._out(ctx));
        osc.start(t);
        osc.stop(t + 0.22);
      });
    } else {
      // happy / idle cute double-pop
      const seq = [493.88, 659.25];
      seq.forEach((freq, i) => {
        const t = now + i * 0.075;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * 0.92, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.08, t + 0.07);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.16, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
        osc.connect(gain);
        gain.connect(this._out(ctx));
        osc.start(t);
        osc.stop(t + 0.21);
      });
    }
  }
  // Soft micro-pop while slime is gradually typing/speaking
  playTypePop() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const base = 520 + Math.random() * 140;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.18, now + 0.03);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.04, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(this._out(ctx));
    osc.start(now);
    osc.stop(now + 0.05);
  }

  // Ascending chime on Level-Up / Evolution (Voice of the World)
  playLevelUp() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, i) => {
      const t = now + i * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.13, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(this._out(ctx));
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  // Noise-based sounds for the newer skills. Returns false for the older ones.
  _playNewSkill(ctx: AudioContext, now: number, skill: string): boolean {
    const noise = (start: number, dur: number, type: BiquadFilterType, f0: number, f1: number, vol: number, q = 1) => {
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const flt = ctx.createBiquadFilter();
      flt.type = type;
      flt.Q.value = q;
      flt.frequency.setValueAtTime(f0, start);
      flt.frequency.exponentialRampToValueAtTime(f1, start + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(vol, start + Math.min(0.03, dur * 0.2));
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(this._out(ctx));
      src.start(start);
      src.stop(start + dur + 0.02);
    };
    const tone = (start: number, dur: number, type: OscillatorType, f0: number, f1: number, vol: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, start);
      o.frequency.exponentialRampToValueAtTime(f1, start + dur);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(vol, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      o.connect(g);
      g.connect(this._out(ctx));
      o.start(start);
      o.stop(start + dur + 0.02);
    };
    if (skill === 'fireball') {
      noise(now, 0.5, 'bandpass', 900, 260, 0.08, 0.9); // whoosh
      tone(now + 0.56, 0.35, 'sine', 120, 38, 0.12); // boom on arrival
      noise(now + 0.56, 0.3, 'lowpass', 1800, 200, 0.09);
    } else if (skill === 'slime_bullet') {
      tone(now, 0.12, 'sine', 260, 820, 0.07); // bloop
      tone(now + 0.5, 0.14, 'sine', 520, 140, 0.07); // splat
      noise(now + 0.5, 0.12, 'bandpass', 1400, 500, 0.04);
    } else if (skill === 'black_hole') {
      tone(now, 1.9, 'sawtooth', 95, 42, 0.05);
      tone(now + 0.05, 1.9, 'sine', 55, 30, 0.09);
      noise(now + 0.2, 1.5, 'bandpass', 300, 1600, 0.035, 3);
      tone(now + 1.75, 0.3, 'sine', 90, 25, 0.13);
    } else if (skill === 'lightning') {
      noise(now + 0.02, 0.1, 'highpass', 3000, 1200, 0.06); // crackle precursor
      noise(now + 0.12, 0.35, 'highpass', 2200, 400, 0.12); // crack
      tone(now + 0.13, 0.4, 'sine', 90, 30, 0.1); // thunder
    } else if (skill === 'ice_shards') {
      for (let i = 0; i < 5; i++) tone(now + 0.35 + i * 0.075, 0.18, 'triangle', 2400 + i * 180, 3200 + i * 150, 0.035);
      noise(now, 0.3, 'bandpass', 3000, 1500, 0.03, 2);
    } else {
      return false;
    }
    return true;
  }

  // Subtle whoosh/zing when casting a Tensura combat skill
  playSkillCast(skill = 'water_blade') {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (this._playNewSkill(ctx, now, skill)) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = skill === 'megiddo' ? 'triangle' : 'sine';
    const startF = skill === 'megiddo' ? 1100 : skill === 'black_flame' ? 220 : 680;
    const endF = skill === 'megiddo' ? 420 : skill === 'black_flame' ? 120 : 320;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(endF, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this._out(ctx));
    osc.start(now);
    osc.stop(now + 0.18);
  }

  // Gentle chime when eating a Hipokute herb
  playHerbEat() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [587.33, 880].forEach((freq, i) => {
      const t = now + i * 0.06;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.06, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(gain);
      gain.connect(this._out(ctx));
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  // Soft 3-note chime when a Pomodoro focus or break session finishes
  playFocusChime() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const t = now + i * 0.09;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.08, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(this._out(ctx));
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }
}

export const soundEngine = new SlimeSoundEngine();
