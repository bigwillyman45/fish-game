import { afterEach, describe, expect, it, vi } from 'vitest';
import { CozyAudio } from '../audio';
import { createDefaultSave, migrateSave } from '../storage';
import {
  MELODIES,
  MUSIC_TRACK_COUNT,
  PENTATONIC,
  ambienceTargets,
  degreeToFreq,
  degreeToSemitones,
  generateBrownNoise,
  getMelody,
  makeLoopableNoise,
  melodyNoteAt,
  melodyStepSeconds,
  musicTrackName,
  nextChimeDelay,
  nextMusicTrack,
  pickAmbientEvent,
  planSteps,
  quantizeDepth,
  sanitizeAmbienceOn,
  sanitizeMusicTrack
} from '../soundscape';

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function inPentatonic(freq: number, root: number): boolean {
  const semis = Math.round(12 * Math.log2(freq / root)) % 12;
  return PENTATONIC.includes(((semis % 12) + 12) % 12);
}

describe('pentatonic helpers', () => {
  it('maps degrees to semitones across octaves', () => {
    expect(degreeToSemitones(0)).toBe(0);
    expect(degreeToSemitones(4)).toBe(9);
    expect(degreeToSemitones(5)).toBe(12);
    expect(degreeToSemitones(-1)).toBe(-3);
    expect(degreeToFreq(220, 5)).toBeCloseTo(440, 5);
  });
});

describe('Music Shell melodies', () => {
  it('has 4 melodies with unique ids and names', () => {
    expect(MUSIC_TRACK_COUNT).toBe(4);
    expect(new Set(MELODIES.map((m) => m.id)).size).toBe(4);
    expect(new Set(MELODIES.map((m) => m.name)).size).toBe(4);
    expect(MELODIES[0].name).toBe('Tidepool Lullaby');
  });

  it('keeps every note in the pentatonic scale and every melody gentle', () => {
    for (const m of MELODIES) {
      expect(m.bpm).toBeLessThanOrEqual(80);
      expect(m.steps.some((s) => s !== null)).toBe(true);
      for (let i = 0; i < m.steps.length; i++) {
        const f = melodyNoteAt(m, i);
        if (m.steps[i] === null) expect(f).toBeNull();
        else expect(inPentatonic(f as number, m.rootHz)).toBe(true);
      }
    }
  });

  it('loops by wrapping the absolute step counter', () => {
    const m = MELODIES[0];
    expect(melodyNoteAt(m, 0)).toBe(melodyNoteAt(m, m.steps.length));
    expect(melodyNoteAt(m, 3)).toBe(melodyNoteAt(m, 3 + m.steps.length * 5));
  });

  it('cycles off -> 1..N -> off and sanitizes bad values', () => {
    const seen: number[] = [];
    let t = 0;
    for (let i = 0; i < MUSIC_TRACK_COUNT + 1; i++) {
      t = nextMusicTrack(t);
      seen.push(t);
    }
    expect(seen).toEqual([1, 2, 3, 4, 0]);
    expect(nextMusicTrack(99)).toBe(1);
    expect(nextMusicTrack(NaN)).toBe(1);
    for (const bad of [-1, 5, 2.7 + 10, NaN, Infinity, '2', null, undefined, {}]) {
      expect(sanitizeMusicTrack(bad)).toBe(0);
    }
    expect(sanitizeMusicTrack(2.9)).toBe(2);
    expect(getMelody(0)).toBeNull();
    expect(musicTrackName(0)).toBe('Off');
    expect(musicTrackName(1)).toBe('Tidepool Lullaby');
    expect(melodyStepSeconds(MELODIES[0])).toBeCloseTo(60 / 56 / 2, 6);
  });
});

describe('lookahead scheduler', () => {
  it('queues exactly the steps inside the window and advances state', () => {
    const plan = planSteps(10, 10.1, 0, 0.5, 1.2);
    expect(plan.events.map((e) => e.step)).toEqual([0, 1, 2]);
    expect(plan.events.map((e) => e.time)).toEqual([10.1, 10.6, 11.1]);
    expect(plan.nextStep).toBe(3);
    expect(plan.nextTime).toBeCloseTo(11.6, 6);
    // Calling again immediately schedules nothing new until time moves on.
    const again = planSteps(10, plan.nextTime, plan.nextStep, 0.5, 1.2);
    expect(again.events).toEqual([]);
    const later = planSteps(10.5, plan.nextTime, plan.nextStep, 0.5, 1.2);
    expect(later.events.map((e) => e.step)).toEqual([3]);
  });

  it('skips ahead instead of bursting stale notes after a stall', () => {
    const plan = planSteps(100, 5, 40, 0.5, 1.2);
    expect(plan.events[0].time).toBeGreaterThanOrEqual(100);
    expect(plan.events.every((e) => e.time >= 100)).toBe(true);
  });

  it('caps events and survives a degenerate step length', () => {
    const plan = planSteps(0, 0, 0, 0, 1000, 10);
    expect(plan.events.length).toBe(10);
  });
});

describe('ambience flavour', () => {
  it('makes the dive darker than the aquarium and deeper darker still', () => {
    const aq = ambienceTargets('aquarium');
    const shallow = ambienceTargets('dive', 0);
    const deep = ambienceTargets('dive', 1);
    expect(shallow.cutoffHz).toBeLessThan(aq.cutoffHz);
    expect(deep.cutoffHz).toBeLessThan(shallow.cutoffHz);
    expect(deep.cutoffHz).toBeGreaterThan(100);
    expect(deep.level).toBeLessThanOrEqual(shallow.level);
    expect(deep.chimeMinSec).toBeGreaterThan(shallow.chimeMinSec);
  });

  it('quantizes and clamps depth hints', () => {
    expect(quantizeDepth(0.123)).toBe(0.1);
    expect(quantizeDepth(5)).toBe(1);
    expect(quantizeDepth(-2)).toBe(0);
    expect(quantizeDepth(NaN)).toBe(0);
  });

  it('draws chime delays inside the configured gap and in-scale chimes', () => {
    const f = ambienceTargets('aquarium');
    const rng = seeded(7);
    for (let i = 0; i < 200; i++) {
      const d = nextChimeDelay(f, rng);
      expect(d).toBeGreaterThanOrEqual(f.chimeMinSec);
      expect(d).toBeLessThanOrEqual(f.chimeMaxSec);
      const ev = pickAmbientEvent(f, rng);
      if (ev.kind === 'chime') expect(inPentatonic(ev.freq, 523.25)).toBe(true);
      else expect(ev.freq).toBeLessThan(400);
    }
  });
});

describe('loopable noise', () => {
  it('is bounded and loops without a jump at the seam', () => {
    const raw = generateBrownNoise(20000, seeded(3));
    const loop = makeLoopableNoise(raw, 2000);
    expect(loop.length).toBe(18000);
    let maxStep = 0;
    for (let i = 1; i < raw.length; i++) maxStep = Math.max(maxStep, Math.abs(raw[i] - raw[i - 1]));
    const seam = Math.abs(loop[0] - loop[loop.length - 1]);
    expect(seam).toBeLessThanOrEqual(maxStep + 1e-9);
    for (const v of loop) expect(Math.abs(v)).toBeLessThan(2);
  });
});

describe('save migration for soundscape fields', () => {
  it('defaults: ambience on, music shell off', () => {
    const s = createDefaultSave();
    expect(s.ambienceOn).toBe(true);
    expect(s.musicShellTrack).toBe(0);
  });

  it('old saves without the fields load with defaults', () => {
    const old = JSON.parse(JSON.stringify(createDefaultSave())) as Record<string, unknown>;
    delete old.ambienceOn;
    delete old.musicShellTrack;
    const s = migrateSave(old);
    expect(s.ambienceOn).toBe(true);
    expect(s.musicShellTrack).toBe(0);
  });

  it('keeps valid values and sanitizes garbage', () => {
    const base = JSON.parse(JSON.stringify(createDefaultSave())) as Record<string, unknown>;
    const good = migrateSave({ ...base, ambienceOn: false, musicShellTrack: 3 });
    expect(good.ambienceOn).toBe(false);
    expect(good.musicShellTrack).toBe(3);
    const bad = migrateSave({ ...base, ambienceOn: 'nope', musicShellTrack: 77 });
    expect(bad.ambienceOn).toBe(true);
    expect(bad.musicShellTrack).toBe(0);
    expect(migrateSave({ ...base, musicShellTrack: { a: 1 } }).musicShellTrack).toBe(0);
    expect(sanitizeAmbienceOn(undefined)).toBe(true);
    expect(sanitizeAmbienceOn(0)).toBe(true);
    expect(sanitizeAmbienceOn(false)).toBe(false);
  });
});

describe('CozyAudio without an AudioContext', () => {
  it('every soundscape and SFX method is a safe no-op', () => {
    const a = new CozyAudio();
    expect(() => {
      a.unlock();
      a.setMuted(true);
      a.setMuted(false);
      a.setAmbienceEnabled(false);
      a.setAmbienceEnabled(true);
      a.setAmbienceContext('dive', 0.8);
      a.setAmbienceContext('aquarium', 0);
      a.setMusicTrack(2);
      a.setMusicTrack(999);
      a.playTap();
      a.playPearl(2);
      a.playCatch('mythic', true);
    }).not.toThrow();
    expect(a.isMuted()).toBe(false);
    expect(a.isAmbienceEnabled()).toBe(true);
    expect(a.getMusicTrack()).toBe(0);
  });
});

describe('CozyAudio with a fake AudioContext', () => {
  function param() {
    return {
      value: 0,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
      cancelScheduledValues: vi.fn()
    };
  }
  function node(extra: Record<string, unknown> = {}) {
    return { connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), ...extra };
  }
  function makeCtx() {
    const created = { sources: [] as ReturnType<typeof node>[], gains: [] as ReturnType<typeof node>[] };
    const ctx = {
      state: 'running',
      currentTime: 0,
      sampleRate: 8000,
      destination: {},
      onstatechange: null as null | (() => void),
      resume: () => Promise.resolve(),
      createBuffer: (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
      createGain: () => {
        const n = node({ gain: param() });
        created.gains.push(n);
        return n;
      },
      createBiquadFilter: () => node({ frequency: param(), Q: param(), type: 'lowpass' }),
      createBufferSource: () => {
        const n = node({ buffer: null, loop: false });
        created.sources.push(n);
        return n;
      },
      createOscillator: () => {
        const n = node({ frequency: param(), type: 'sine' });
        created.sources.push(n);
        return n;
      }
    };
    return { ctx, created };
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts only after unlock, respects mute and stops every source on fade-out', () => {
    vi.useFakeTimers();
    const { ctx, created } = makeCtx();
    vi.stubGlobal('window', { AudioContext: function () { return ctx; } });
    const a = new CozyAudio();
    a.setAmbienceEnabled(true);
    expect(created.sources.length).toBe(0); // nothing before unlock()
    a.unlock();
    expect(created.sources.length).toBe(3); // noise + 2 LFOs
    vi.advanceTimersByTime(1000);
    a.setMuted(true);
    vi.advanceTimersByTime(3000);
    for (const src of created.sources.slice(0, 3)) expect(src.stop).toHaveBeenCalled();
    // Muted and unmuted again rebuilds the bed; toggling the bed off tears it down too.
    a.setMuted(false);
    expect(created.sources.length).toBeGreaterThanOrEqual(6);
    a.setAmbienceEnabled(false);
    vi.advanceTimersByTime(3000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('plays the Music Shell only while a track is set and cuts it when cleared', () => {
    vi.useFakeTimers();
    const { ctx, created } = makeCtx();
    vi.stubGlobal('window', { AudioContext: function () { return ctx; } });
    const a = new CozyAudio();
    a.setAmbienceEnabled(false);
    a.unlock();
    expect(vi.getTimerCount()).toBe(0);
    a.setMusicTrack(1);
    expect(vi.getTimerCount()).toBe(1);
    ctx.currentTime = 0;
    vi.advanceTimersByTime(300);
    expect(created.sources.length).toBeGreaterThan(0);
    a.setMusicTrack(0);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(1); // only the bus-disconnect timeout may remain
    vi.advanceTimersByTime(1000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
