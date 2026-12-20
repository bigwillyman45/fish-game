/**
 * Pure helpers for the procedural soundscape (Drop 7): scales, Music Shell melodies, the
 * lookahead scheduler window, ambience flavours and loopable noise generation. Nothing here
 * touches Web Audio, so it is fully unit-testable in node. `src/audio.ts` consumes it.
 */

export type AmbienceMode = 'aquarium' | 'dive';

/** Major pentatonic semitone offsets from the root. */
export const PENTATONIC: readonly number[] = [0, 2, 4, 7, 9];

/** Scale degree (0 = root, 5 = root an octave up, negatives go below) to semitones above root. */
export function degreeToSemitones(degree: number): number {
  const n = Math.floor(degree);
  const octave = Math.floor(n / 5);
  const idx = ((n % 5) + 5) % 5;
  return octave * 12 + PENTATONIC[idx];
}

export function degreeToFreq(rootHz: number, degree: number): number {
  return rootHz * Math.pow(2, degreeToSemitones(degree) / 12);
}

// ---------------------------------------------------------------------------
// Music Shell melodies
// ---------------------------------------------------------------------------

export interface Melody {
  id: string;
  name: string;
  rootHz: number;
  bpm: number;
  /** Steps per beat (2 = eighth notes). */
  stepsPerBeat: number;
  /** Scale degree per step, or null for a rest. Loops forever. */
  steps: readonly (number | null)[];
  wave: 'sine' | 'triangle';
  /** Per-note peak gain before the music bus level. */
  gain: number;
}

export const MELODIES: readonly Melody[] = [
  {
    id: 'tidepool_lullaby', name: 'Tidepool Lullaby', rootHz: 261.63, bpm: 56, stepsPerBeat: 2, wave: 'sine', gain: 0.07,
    steps: [4, null, 2, null, 3, null, 1, null, 2, null, 0, null, 1, null, null, null]
  },
  {
    id: 'moonlit_drift', name: 'Moonlit Drift', rootHz: 220, bpm: 48, stepsPerBeat: 2, wave: 'triangle', gain: 0.06,
    steps: [0, null, null, 2, 4, null, null, 3, 2, null, null, 1, 0, null, null, null]
  },
  {
    id: 'coral_waltz', name: 'Coral Waltz', rootHz: 293.66, bpm: 64, stepsPerBeat: 2, wave: 'sine', gain: 0.065,
    steps: [5, null, 3, 2, null, 3, 1, null, 2, 0, null, null]
  },
  {
    id: 'kelp_rain', name: 'Kelp Rain', rootHz: 196, bpm: 70, stepsPerBeat: 2, wave: 'triangle', gain: 0.06,
    steps: [7, null, null, 5, null, 6, null, null, 4, null, null, null, 5, null, 3, null, null, null, 2, null, null, null, null, null]
  }
];

/** Track 0 is "off"; 1..MUSIC_TRACK_COUNT index MELODIES. */
export const MUSIC_TRACK_COUNT = MELODIES.length;

export function sanitizeMusicTrack(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  const n = Math.floor(value);
  return n >= 0 && n <= MUSIC_TRACK_COUNT ? n : 0;
}

/** Cycle off -> 1 -> ... -> N -> off. */
export function nextMusicTrack(current: number): number {
  return (sanitizeMusicTrack(current) + 1) % (MUSIC_TRACK_COUNT + 1);
}

export function getMelody(track: number): Melody | null {
  const t = sanitizeMusicTrack(track);
  return t === 0 ? null : MELODIES[t - 1];
}

export function musicTrackName(track: number): string {
  return getMelody(track)?.name ?? 'Off';
}

export function melodyStepSeconds(m: Melody): number {
  return 60 / m.bpm / m.stepsPerBeat;
}

/** Note frequency for an absolute (ever-increasing) step counter, or null on a rest. */
export function melodyNoteAt(m: Melody, absoluteStep: number): number | null {
  const len = m.steps.length;
  const idx = ((absoluteStep % len) + len) % len;
  const d = m.steps[idx];
  return d === null ? null : degreeToFreq(m.rootHz, d);
}

// ---------------------------------------------------------------------------
// Lookahead scheduler window
// ---------------------------------------------------------------------------

export interface StepPlan {
  events: { step: number; time: number }[];
  nextStep: number;
  nextTime: number;
}

/**
 * Collect every step whose start time falls inside [now, now + lookahead). If the scheduler has
 * fallen far behind (throttled timer), skip ahead instead of firing a burst of stale notes.
 */
export function planSteps(
  now: number,
  nextTime: number,
  nextStep: number,
  stepSec: number,
  lookahead: number,
  maxEvents = 32
): StepPlan {
  const events: { step: number; time: number }[] = [];
  let t = nextTime;
  let s = nextStep;
  if (t < now - 0.25) t = now + 0.05;
  const safeStep = stepSec > 0.01 ? stepSec : 0.01;
  while (t < now + lookahead && events.length < maxEvents) {
    events.push({ step: s, time: t });
    s += 1;
    t += safeStep;
  }
  return { events, nextStep: s, nextTime: t };
}

// ---------------------------------------------------------------------------
// Ambience flavour
// ---------------------------------------------------------------------------

export interface AmbienceTargets {
  /** Low-pass cutoff of the filtered noise "current" (Hz). */
  cutoffHz: number;
  /** Relative level of the whole ambience bus (0..1, before the user's volume). */
  level: number;
  chimeMinSec: number;
  chimeMaxSec: number;
  /** Probability that an event is a soft bubble blip rather than a chime. */
  bubbleChance: number;
}

export function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

/** Quantize a depth hint to 0.1 steps so tiny changes never touch the audio graph. */
export function quantizeDepth(depth01: number): number {
  return Math.round(clamp01(depth01) * 10) / 10;
}

/** Aquarium is a touch brighter; the dive is darker and gets darker/sparser with depth. */
export function ambienceTargets(mode: AmbienceMode, depth01 = 0): AmbienceTargets {
  const d = quantizeDepth(depth01);
  if (mode === 'aquarium') {
    return { cutoffHz: 560, level: 0.9, chimeMinSec: 7, chimeMaxSec: 18, bubbleChance: 0.45 };
  }
  return {
    cutoffHz: 380 - d * 190,
    level: 0.8 - d * 0.15,
    chimeMinSec: 10 + d * 6,
    chimeMaxSec: 24 + d * 12,
    bubbleChance: 0.6
  };
}

/** Seconds until the next distant chime/bubble. rng returns [0,1). */
export function nextChimeDelay(t: AmbienceTargets, rng: () => number = Math.random): number {
  return t.chimeMinSec + rng() * (t.chimeMaxSec - t.chimeMinSec);
}

export interface AmbientEvent {
  kind: 'chime' | 'bubble';
  freq: number;
}

/** A chime lands on the pentatonic scale (C5 root); a bubble is a low-ish blip. */
export function pickAmbientEvent(t: AmbienceTargets, rng: () => number = Math.random): AmbientEvent {
  if (rng() < t.bubbleChance) return { kind: 'bubble', freq: 260 + rng() * 120 };
  return { kind: 'chime', freq: degreeToFreq(523.25, Math.floor(rng() * 8)) };
}

// ---------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------

/** Leaky-integrated (brown-ish) noise: soft, low-rumble "current". */
export function generateBrownNoise(length: number, rng: () => number = Math.random): Float32Array {
  const out = new Float32Array(length);
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = rng() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    out[i] = last * 3.5;
  }
  return out;
}

/**
 * Cross-fade the tail of `raw` into its head so the buffer loops with no click. Output length is
 * raw.length - fade; at the loop point out[last] and out[0] come from consecutive raw samples.
 */
export function makeLoopableNoise(raw: Float32Array, fade: number): Float32Array {
  const f = Math.max(1, Math.min(Math.floor(fade), Math.floor(raw.length / 2)));
  const m = raw.length - f;
  const out = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    out[i] = i < f ? raw[i] * (i / f) + raw[m + i] * (1 - i / f) : raw[i];
  }
  return out;
}

// ---------------------------------------------------------------------------
// Settings sanitizers (shared by storage.migrateSave)
// ---------------------------------------------------------------------------

export function sanitizeAmbienceOn(value: unknown): boolean {
  return value === false ? false : true;
}
