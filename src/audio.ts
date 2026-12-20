import type { Rarity } from './types';
import {
  ambienceTargets,
  generateBrownNoise,
  getMelody,
  makeLoopableNoise,
  melodyNoteAt,
  melodyStepSeconds,
  nextChimeDelay,
  pickAmbientEvent,
  planSteps,
  quantizeDepth,
  sanitizeMusicTrack,
  type AmbienceMode,
  type AmbienceTargets,
  type Melody
} from './soundscape';

/** Scheduler cadence and how far ahead (AudioContext seconds) notes are queued. */
const TICK_MS = 250;
const LOOKAHEAD_SEC = 1.2;
/** Master level of the ambience bus before flavour scaling. */
const AMBIENCE_BASE_LEVEL = 0.5;
const MUSIC_LEVEL = 0.8;

interface AmbienceGraph {
  out: GainNode;
  noise: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  lfos: OscillatorNode[];
}

export class CozyAudio {
  private ctx: AudioContext | null = null;
  private muted = false;

  // --- Soundscape state (all of it is inert until a context exists and is running) ---
  private ambienceOn = true;
  private hidden = false;
  private mode: AmbienceMode = 'aquarium';
  private depth = 0;
  private track = 0;
  private amb: AmbienceGraph | null = null;
  private ambWanted = false;
  private ambTeardown: ReturnType<typeof setTimeout> | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private chimeAt = 0;
  private musicBus: GainNode | null = null;
  private musicTrackPlaying = 0;
  private musicNextTime = 0;
  private musicStep = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        this.hidden = document.hidden;
        this.sync();
      });
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.sync();
  }

  /** Independent of SFX: toggles only the ocean bed (and its chimes). */
  setAmbienceEnabled(on: boolean): void {
    this.ambienceOn = on;
    this.sync();
  }

  isAmbienceEnabled(): boolean {
    return this.ambienceOn;
  }

  /** Light flavour hint: aquarium vs dive, plus a 0..1 depth (deeper = darker). Cheap to call often. */
  setAmbienceContext(mode: AmbienceMode, depth01 = 0): void {
    const d = quantizeDepth(depth01);
    if (mode === this.mode && d === this.depth) return;
    this.mode = mode;
    this.depth = d;
    this.applyFlavour(2.5);
  }

  /** Music Shell melody: 0 = off, 1..N = MELODIES. Safe to call every UI tick. */
  setMusicTrack(track: number): void {
    const t = sanitizeMusicTrack(track);
    if (t === this.track) return;
    this.track = t;
    this.sync();
  }

  getMusicTrack(): number {
    return this.track;
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().then(() => this.sync()).catch(() => {});
    }
    if (this.ctx && !this.ctx.onstatechange) this.ctx.onstatechange = () => this.sync();
    this.sync();
  }

  // -------------------------------------------------------------------------
  // Soundscape (ambient bed + Music Shell)
  // -------------------------------------------------------------------------

  private flavour(): AmbienceTargets {
    return ambienceTargets(this.mode, this.depth);
  }

  /** Reconcile desired state (mute, toggles, tab visibility, ctx state) with the audio graph. */
  private sync(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const audible = ctx.state === 'running' && !this.muted && !this.hidden;
    const wantAmb = audible && this.ambienceOn;
    const wantMusic = audible && this.track > 0;
    this.setAmbience(ctx, wantAmb);
    this.setMusic(ctx, wantMusic);
    const needTimer = wantAmb || wantMusic;
    if (needTimer && this.timer === null) {
      this.timer = setInterval(() => this.tick(), TICK_MS);
    } else if (!needTimer && this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private noise(ctx: AudioContext): AudioBuffer {
    if (!this.noiseBuffer) {
      const fade = Math.floor(ctx.sampleRate * 0.25);
      const data = makeLoopableNoise(generateBrownNoise(Math.floor(ctx.sampleRate * 4) + fade), fade);
      const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
      buf.getChannelData(0).set(data);
      this.noiseBuffer = buf;
    }
    return this.noiseBuffer;
  }

  private buildAmbience(ctx: AudioContext): AmbienceGraph {
    const f = this.flavour();
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(ctx.destination);

    const swell = ctx.createGain();
    swell.gain.value = 0.7;
    swell.connect(out);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = f.cutoffHz;
    filter.Q.value = 0.6;
    filter.connect(swell);

    const noise = ctx.createBufferSource();
    noise.buffer = this.noise(ctx);
    noise.loop = true;
    noise.connect(filter);
    noise.start();

    // Slow LFOs: one sweeps the filter (the "current"), one swells the volume.
    const lfoFilter = ctx.createOscillator();
    lfoFilter.frequency.value = 0.07;
    const lfoFilterDepth = ctx.createGain();
    lfoFilterDepth.gain.value = 130;
    lfoFilter.connect(lfoFilterDepth);
    lfoFilterDepth.connect(filter.frequency);
    lfoFilter.start();

    const lfoSwell = ctx.createOscillator();
    lfoSwell.frequency.value = 0.043;
    const lfoSwellDepth = ctx.createGain();
    lfoSwellDepth.gain.value = 0.28;
    lfoSwell.connect(lfoSwellDepth);
    lfoSwellDepth.connect(swell.gain);
    lfoSwell.start();

    return { out, noise, filter, lfos: [lfoFilter, lfoSwell] };
  }

  private setAmbience(ctx: AudioContext, want: boolean): void {
    const now = ctx.currentTime;
    if (want) {
      if (this.ambTeardown !== null) {
        clearTimeout(this.ambTeardown);
        this.ambTeardown = null;
      }
      if (!this.amb) {
        this.amb = this.buildAmbience(ctx);
        this.chimeAt = 0;
      }
      if (!this.ambWanted) {
        this.ambWanted = true;
        const g = this.amb.out.gain;
        g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
        g.setTargetAtTime(AMBIENCE_BASE_LEVEL * this.flavour().level, now, 1.2);
      }
      return;
    }
    if (!this.ambWanted && !this.amb) return;
    this.ambWanted = false;
    const amb = this.amb;
    if (!amb) return;
    if (ctx.state === 'running') {
      const g = amb.out.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.setTargetAtTime(0, now, 0.45);
      if (this.ambTeardown === null) {
        this.ambTeardown = setTimeout(() => {
          this.ambTeardown = null;
          if (!this.ambWanted) this.teardownAmbience();
        }, 2600);
      }
    } else {
      this.teardownAmbience();
    }
  }

  private teardownAmbience(): void {
    const amb = this.amb;
    this.amb = null;
    if (!amb) return;
    try {
      amb.noise.stop();
      amb.lfos.forEach((o) => o.stop());
    } catch {
      // Already stopped.
    }
    amb.out.disconnect();
  }

  private applyFlavour(tau: number): void {
    const ctx = this.ctx;
    const amb = this.amb;
    if (!ctx || !amb || ctx.state !== 'running') return;
    const f = this.flavour();
    const now = ctx.currentTime;
    amb.filter.frequency.setTargetAtTime(f.cutoffHz, now, tau);
    if (this.ambWanted) amb.out.gain.setTargetAtTime(AMBIENCE_BASE_LEVEL * f.level, now, tau);
  }

  private dropMusicBus(ctx: AudioContext | null): void {
    const bus = this.musicBus;
    this.musicBus = null;
    this.musicTrackPlaying = 0;
    if (!bus) return;
    if (ctx && ctx.state === 'running') {
      bus.gain.cancelScheduledValues(ctx.currentTime);
      bus.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
      setTimeout(() => bus.disconnect(), 800);
    } else {
      bus.disconnect();
    }
  }

  private setMusic(ctx: AudioContext, want: boolean): void {
    if (!want) {
      if (this.musicBus) this.dropMusicBus(ctx);
      return;
    }
    if (this.musicBus && this.musicTrackPlaying === this.track) return;
    // New track (or first start): fresh bus so queued notes of the old melody are cut off.
    this.dropMusicBus(ctx);
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(ctx.destination);
    bus.gain.setTargetAtTime(MUSIC_LEVEL, ctx.currentTime, 0.4);
    this.musicBus = bus;
    this.musicTrackPlaying = this.track;
    this.musicStep = 0;
    this.musicNextTime = ctx.currentTime + 0.25;
  }

  /** Lookahead scheduler: runs every TICK_MS and queues events on the AudioContext clock. */
  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (this.amb && this.ambWanted) {
      const f = this.flavour();
      if (this.chimeAt === 0 || this.chimeAt < now - 1) this.chimeAt = now + nextChimeDelay(f);
      while (this.chimeAt < now + LOOKAHEAD_SEC) {
        this.playAmbientEvent(ctx, this.amb.out, this.chimeAt, f);
        this.chimeAt += nextChimeDelay(f);
      }
    }
    const melody = this.musicBus ? getMelody(this.musicTrackPlaying) : null;
    if (melody && this.musicBus) {
      const plan = planSteps(now, this.musicNextTime, this.musicStep, melodyStepSeconds(melody), LOOKAHEAD_SEC);
      for (const ev of plan.events) this.playMelodyStep(ctx, this.musicBus, melody, ev.step, ev.time);
      this.musicNextTime = plan.nextTime;
      this.musicStep = plan.nextStep;
    }
  }

  private playAmbientEvent(ctx: AudioContext, dest: AudioNode, t0: number, f: AmbienceTargets): void {
    const ev = pickAmbientEvent(f);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    if (ev.kind === 'bubble') {
      osc.frequency.setValueAtTime(ev.freq, t0);
      osc.frequency.exponentialRampToValueAtTime(ev.freq * 1.8, t0 + 0.12);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.05, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.16);
      return;
    }
    // Distant chime: soft attack, long quiet decay, a faint octave partial.
    osc.frequency.setValueAtTime(ev.freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.045, t0 + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.6);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t0);
    osc.stop(t0 + 2.7);
    const partial = ctx.createOscillator();
    const pGain = ctx.createGain();
    partial.type = 'triangle';
    partial.frequency.setValueAtTime(ev.freq * 2, t0);
    pGain.gain.setValueAtTime(0.0001, t0);
    pGain.gain.linearRampToValueAtTime(0.012, t0 + 0.03);
    pGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.2);
    partial.connect(pGain);
    pGain.connect(dest);
    partial.start(t0);
    partial.stop(t0 + 1.3);
  }

  private playMelodyStep(ctx: AudioContext, dest: AudioNode, m: Melody, step: number, t0: number): void {
    const freq = melodyNoteAt(m, step);
    if (freq === null) return;
    const ring = melodyStepSeconds(m) * 3.2;
    const voice = (f: number, peak: number, wave: OscillatorType): void => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + ring);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t0);
      osc.stop(t0 + ring + 0.03);
    };
    voice(freq, m.gain, m.wave);
    // Soft low root under the first beat of each bar for warmth.
    if (step % m.steps.length === 0) voice(m.rootHz / 2, m.gain * 0.8, 'sine');
  }

  private ready(): AudioContext | null {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private tone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.08,
    delay = 0
  ): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  playTap(): void {
    this.tone(520, 660, 0.08, 'sine', 0.05);
  }

  playBubble(pitchOffset = 0): void {
    const base = 280 + pitchOffset * 55 + Math.random() * 70;
    this.tone(base, base * 1.9, 0.11, 'sine', 0.055);
  }

  playFeed(): void {
    this.tone(620, 410, 0.09, 'sine', 0.06);
    this.tone(790, 920, 0.07, 'triangle', 0.03, 0.04);
  }

  playEat(): void {
    this.tone(480, 740, 0.11, 'sine', 0.065);
    this.tone(720, 960, 0.12, 'triangle', 0.045, 0.055);
  }

  playPearl(combo = 0): void {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    const freq = scale[Math.min(scale.length - 1, combo % scale.length)];
    this.tone(freq, freq * 1.02, 0.22, 'sine', 0.075);
    this.tone(freq * 1.5, freq * 1.5, 0.14, 'triangle', 0.03, 0.02);
  }

  playCatch(rarity: Rarity, isNew = false): void {
    const chords: Record<Rarity, number[]> = {
      common: [523.25, 659.25],
      uncommon: [523.25, 659.25, 783.99],
      rare: [587.33, 739.99, 880, 1174.66],
      mythic: [523.25, 659.25, 783.99, 987.77, 1318.5]
    };
    const notes = chords[rarity];
    notes.forEach((n, i) => {
      this.tone(n, n, rarity === 'mythic' ? 0.42 : 0.28, i % 2 === 0 ? 'sine' : 'triangle', 0.065, i * 0.055);
    });
    if (isNew) {
      this.tone(1567.98, 1760, 0.35, 'sine', 0.05, notes.length * 0.055 + 0.04);
    }
  }

  playOxygenBubble(): void {
    this.tone(360, 740, 0.16, 'sine', 0.07);
    this.tone(540, 980, 0.14, 'sine', 0.05, 0.06);
  }

  playBump(): void {
    this.tone(160, 68, 0.22, 'triangle', 0.11);
    this.tone(110, 55, 0.18, 'sine', 0.08, 0.02);
  }

  playPurchase(): void {
    this.tone(440, 440, 0.14, 'triangle', 0.06);
    this.tone(554.37, 554.37, 0.16, 'sine', 0.065, 0.07);
    this.tone(659.25, 659.25, 0.26, 'sine', 0.07, 0.14);
  }

  playSurface(): void {
    [392, 493.88, 587.33, 783.99].forEach((n, i) => {
      this.tone(n, n * 1.01, 0.3, 'sine', 0.055, i * 0.07);
    });
  }

  playDiveStart(): void {
    // Rod cast swoosh + plop
    this.tone(240, 620, 0.14, 'triangle', 0.055);
    this.tone(420, 150, 0.22, 'sine', 0.075, 0.16);
    this.tone(240, 90, 0.16, 'sine', 0.045, 0.21);
  }

  playReelFlip(): void {
    this.tone(280, 740, 0.13, 'sawtooth', 0.045);
    this.tone(420, 880, 0.18, 'triangle', 0.05, 0.05);
  }

  playHookFull(): void {
    this.tone(280, 210, 0.08, 'triangle', 0.05);
  }

  playLineSnap(): void {
    // Sharp twang + plunging thud
    this.tone(920, 140, 0.24, 'sawtooth', 0.09);
    this.tone(360, 72, 0.34, 'triangle', 0.1, 0.05);
    this.tone(180, 52, 0.42, 'sine', 0.08, 0.1);
  }

  playLevelUp(): void {
    // Heroic Classic-RPG ding chord!
    [523.25, 659.25, 783.99, 1046.5].forEach((n, i) => {
      this.tone(n, n, 0.42, i % 2 === 0 ? 'triangle' : 'sine', 0.085, i * 0.075);
    });
    this.tone(1318.5, 1318.5, 0.55, 'sine', 0.07, 0.32);
  }

  playShieldBlock(): void {
    this.tone(420, 880, 0.14, 'triangle', 0.09);
    this.tone(1120, 660, 0.18, 'sine', 0.06, 0.04);
  }

  playAbility(): void {
    this.tone(320, 780, 0.16, 'sine', 0.075);
    this.tone(640, 960, 0.14, 'triangle', 0.045, 0.04);
  }

  playEmpty(): void {
    this.tone(210, 150, 0.12, 'triangle', 0.055);
  }

  playClean(): void {
    // Bright turquoise sparkle sweep + rising bubbles
    [659.25, 783.99, 987.77, 1318.5].forEach((n, i) => {
      this.tone(n, n * 1.015, 0.2, i % 2 === 0 ? 'sine' : 'triangle', 0.055, i * 0.055);
    });
    this.tone(320, 620, 0.24, 'sine', 0.05, 0.02);
  }

  playBlessedCast(): void {
    // Radiant golden-aqua chord + shimmering cast whoosh
    this.tone(523.25, 1046.5, 0.28, 'sine', 0.07);
    [659.25, 783.99, 987.77, 1318.5].forEach((n, i) => {
      this.tone(n, n, 0.36, i % 2 === 0 ? 'sine' : 'triangle', 0.06, 0.08 + i * 0.055);
    });
  }

  playNearMiss(): void {
    // Quick swish + bright ping
    this.tone(300, 880, 0.09, 'triangle', 0.055);
    this.tone(1244.51, 1318.5, 0.16, 'sine', 0.06, 0.06);
  }

  playCombo(streak: number): void {
    const safe = Math.max(2, Math.min(8, Math.floor(streak)));
    const base = 587.33 * Math.pow(2, Math.min(4, safe - 2) / 12);
    for (let i = 0; i < 3; i++) {
      const freq = base * Math.pow(2, i / 6);
      this.tone(freq, freq * 1.02, 0.2, i % 2 === 0 ? 'triangle' : 'sine', 0.06, i * 0.06);
    }
  }
}

export const audio = new CozyAudio();
