import type { Rarity } from './types';

class CozyAudio {
  private ctx: AudioContext | null = null;
  private muted = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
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
      this.ctx.resume().catch(() => {});
    }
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
