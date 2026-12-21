import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio', () => ({
  audio: new Proxy({}, { get: () => () => undefined })
}));

import { DEFAULT_DIVE_MODIFIERS, getWeekKey } from '../data/fishing';
import {
  MUTATORS,
  MUTATOR_MAP,
  describeMutatorRotation,
  getWeekMutator,
  isMutatorId
} from '../data/mutators';
import { applyEndlessResult, getEndlessBreakdown, getEndlessScore } from '../gameLogic';
import { DiveScene } from '../render/diveRenderer';
import { createDefaultSave, migrateSave } from '../storage';
import type { DiveModifiers, DiveResult, MutatorId } from '../types';
import { freshSave, makeResult } from './helpers';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Internals {
  hazards: Array<{ kind: string; vx: number }>;
  fish: Array<{ vx: number }>;
  pools: unknown[];
  modifiers: DiveModifiers;
  visionRadiusPx: number;
  shieldCharges: number;
  shieldMax: number;
}

interface Probe {
  scene: DiveScene;
  s: Internals;
  result: DiveResult | null;
}

function startDive(
  zone: 'trench' | 'shallow',
  mods: Partial<DiveModifiers>,
  seed = 7
): Probe {
  vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed));
  const save = freshSave();
  save.level = 40;
  const probe = { result: null } as Probe;
  const scene = new DiveScene((r) => {
    probe.result = r;
  });
  scene.resize(390, 844);
  scene.start(zone, save, { ...DEFAULT_DIVE_MODIFIERS, effectiveSkill: 400, shieldBonus: 2, ...mods });
  probe.scene = scene;
  probe.s = scene as unknown as Internals;
  return probe;
}

const endlessMods = (mutator?: MutatorId): Partial<DiveModifiers> => ({ endless: true, mutator });
const sumAbs = (xs: number[]): number => xs.reduce((a, b) => a + Math.abs(b), 0);
const movers = (p: Probe) => p.s.hazards.filter((h) => h.kind === 'eel' || h.kind === 'barracuda');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('weekly mutator rotation', () => {
  it('is deterministic within a week and changes on the Derby week boundary', () => {
    const mon = new Date(2026, 11, 14, 0, 5);
    const sun = new Date(2026, 11, 20, 23, 55);
    const nextMon = new Date(2026, 11, 21, 0, 5);
    expect(getWeekKey(mon)).toBe(getWeekKey(sun));
    expect(getWeekMutator(mon).id).toBe(getWeekMutator(sun).id);
    expect(getWeekKey(nextMon)).not.toBe(getWeekKey(sun));
    expect(getWeekMutator(nextMon).id).not.toBe(getWeekMutator(sun).id);
  });

  it('visits every mutator across a full cycle with no immediate repeats', () => {
    const seen = new Set<string>();
    let prev = '';
    for (let w = 0; w < MUTATORS.length * 2; w++) {
      const id = getWeekMutator(new Date(2026, 0, 5 + w * 7, 12)).id;
      expect(id).not.toBe(prev);
      prev = id;
      if (w < MUTATORS.length) seen.add(id);
    }
    expect(seen.size).toBe(MUTATORS.length);
  });

  it('has 5-6 well-formed mutators and a coarse rotation string', () => {
    expect(MUTATORS.length).toBeGreaterThanOrEqual(5);
    expect(MUTATORS.length).toBeLessThanOrEqual(6);
    for (const m of MUTATORS) {
      expect(m.name && m.icon && m.description).toBeTruthy();
      expect(MUTATOR_MAP[m.id]).toBe(m);
      expect(isMutatorId(m.id)).toBe(true);
    }
    // Wednesday noon: 4.5 days to Monday midnight -> 5d; Sunday evening: hours.
    expect(describeMutatorRotation(new Date(2026, 11, 16, 12))).toBe('Changes in 5d');
    expect(describeMutatorRotation(new Date(2026, 11, 20, 20))).toBe('Changes in 4h');
  });
});

describe('mutator effects in the Endless dive', () => {
  it('Swift Currents speeds up patrol hazards and fish by the payload multiplier', () => {
    const base = startDive('trench', endlessMods());
    const swift = startDive('trench', endlessMods('swift_currents'));
    const m = MUTATOR_MAP.swift_currents.effects;
    expect(movers(base).length).toBeGreaterThan(0);
    expect(movers(swift).length).toBe(movers(base).length);
    expect(sumAbs(movers(swift).map((h) => h.vx)) / sumAbs(movers(base).map((h) => h.vx))).toBeCloseTo(m.hazardSpeedMult, 3);
    expect(sumAbs(swift.s.fish.map((f) => f.vx)) / sumAbs(base.s.fish.map((f) => f.vx))).toBeCloseTo(m.fishSpeedMult, 3);
  });

  it('Double Pools doubles the number of pools', () => {
    const base = startDive('trench', endlessMods());
    const dbl = startDive('trench', endlessMods('double_pools'));
    expect(base.s.pools.length).toBeGreaterThan(0);
    expect(dbl.s.pools.length).toBeGreaterThan(base.s.pools.length);
  });

  it('No Shields removes shield charges and doubles kept pearls', () => {
    const base = startDive('trench', endlessMods());
    const bare = startDive('trench', endlessMods('no_shields'));
    expect(base.s.shieldMax).toBeGreaterThan(0);
    expect(bare.s.shieldMax).toBe(0);
    expect(bare.s.shieldCharges).toBe(0);
    expect(bare.scene.getLiveStats().shieldMax).toBe(0);
    expect(bare.s.modifiers.pearlMult).toBeCloseTo(base.s.modifiers.pearlMult * 2, 6);
  });

  it('Lantern Dark limits visibility; other mutators and normal dives do not', () => {
    expect(startDive('trench', endlessMods('lantern_dark')).s.visionRadiusPx).toBe(MUTATOR_MAP.lantern_dark.effects.visibilityRadius);
    expect(startDive('trench', endlessMods('calm_waters')).s.visionRadiusPx).toBe(0);
    expect(startDive('trench', endlessMods()).s.visionRadiusPx).toBe(0);
  });

  it('Lantern Dark draws a darkness overlay around the hook', () => {
    const lit = startDive('trench', endlessMods());
    const dark = startDive('trench', endlessMods('lantern_dark'));
    const count = (p: Probe): number => {
      const radial: number[][] = [];
      const grad = { addColorStop: () => undefined };
      const ctx = new Proxy(
        {},
        {
          get: (_t, prop) => {
            if (prop === 'createRadialGradient') {
              return (...a: number[]) => {
                radial.push(a);
                return grad;
              };
            }
            if (prop === 'createLinearGradient' || prop === 'createPattern') return () => grad;
            if (prop === 'measureText') return () => ({ width: 10 });
            return () => undefined;
          },
          set: () => true
        }
      ) as unknown as CanvasRenderingContext2D;
      p.scene.render(ctx);
      // Count gradients matching the lantern formula (inner r*0.55, outer r*1.35).
      const r = MUTATOR_MAP.lantern_dark.effects.visibilityRadius;
      return radial.filter((c) => Math.abs(c[2] - r * 0.55) < 1e-6 && Math.abs(c[5] - r * 1.35) < 1e-6).length;
    };
    expect(count(lit)).toBe(0);
    expect(count(dark)).toBe(1);
  });

  it('Shoal Season adds fish, Calm Waters removes hazards', () => {
    const base = startDive('trench', endlessMods());
    const shoal = startDive('trench', endlessMods('shoal_season'));
    const calm = startDive('trench', endlessMods('calm_waters'));
    expect(shoal.s.fish.length).toBeGreaterThan(base.s.fish.length);
    expect(calm.s.hazards.length).toBeLessThan(base.s.hazards.length);
  });

  it('normal zone casts ignore a stray mutator id', () => {
    const plain = startDive('shallow', {});
    const withId = startDive('shallow', { mutator: 'no_shields' });
    expect(withId.s.shieldMax).toBe(plain.s.shieldMax);
    expect(withId.s.shieldMax).toBeGreaterThan(0);
    expect(withId.s.modifiers.pearlMult).toBe(plain.s.modifiers.pearlMult);
    expect(withId.s.visionRadiusPx).toBe(0);
    expect(withId.s.pools.length).toBe(plain.s.pools.length);
    expect(withId.s.hazards.length).toBe(plain.s.hazards.length);
    expect(withId.s.fish.length).toBe(plain.s.fish.length);
  });

  it('the finished result records the active mutator for Endless only', () => {
    const run = (zone: 'trench' | 'shallow', mods: Partial<DiveModifiers>): DiveResult => {
      const p = startDive(zone, mods);
      p.scene.handlePointerDown(195);
      for (let i = 0; i < 60 * 300 && !p.result; i++) p.scene.update(1 / 60);
      expect(p.result).not.toBeNull();
      vi.restoreAllMocks();
      return p.result!;
    };
    expect(run('trench', endlessMods('swift_currents')).mutatorId).toBe('swift_currents');
    expect(run('shallow', { mutator: 'swift_currents' }).mutatorId).toBeUndefined();
  });
});

describe('mutator scoring and personal bests', () => {
  const result = (mutatorId?: MutatorId, depth = 200): DiveResult =>
    makeResult({ zoneId: 'trench', endless: true, maxDepth: depth, mutatorId });

  it('loses only loot points on a snap', () => {
    const dive = { ...result('swift_currents'), pearlsCollected: 12, bonusPearls: 3 };
    expect(getEndlessBreakdown(dive)).toEqual({ depth: 200, loot: 15, mult: 1.25, score: 269 });
    expect(getEndlessBreakdown({ ...dive, snapped: true })).toEqual({ depth: 200, loot: 0, mult: 1.25, score: 250 });
  });

  it('keeps a mutator-only record on the haul and distinguishes ties', () => {
    const save = freshSave();
    save.endlessBest = 500;
    const dive = result('calm_waters');
    applyEndlessResult(save, dive);
    expect(dive).toMatchObject({ endlessNewMutatorRecord: true, endlessNewRecord: false });
    const tie = result('calm_waters');
    applyEndlessResult(save, tie);
    expect(tie.endlessNewMutatorRecord).toBe(false);
  });

  it('applies the score multiplier from the payload', () => {
    expect(getEndlessScore(result())).toBe(200);
    expect(getEndlessScore(result('swift_currents'))).toBe(250);
    expect(getEndlessScore(result('calm_waters'))).toBe(170);
  });

  it('records bests per mutator while keeping the overall best unchanged in behaviour', () => {
    const save = freshSave();
    const a = applyEndlessResult(save, result('swift_currents', 200));
    expect(a).toMatchObject({ score: 250, newRecord: true, newMutatorRecord: true, mutatorId: 'swift_currents' });
    expect(save.endlessBest).toBe(250);
    expect(save.endlessMutatorBests).toEqual({ swift_currents: 250 });

    // Lower run under a different mutator: no overall record, but a first-time mutator best.
    const b = applyEndlessResult(save, result('calm_waters', 100));
    expect(b).toMatchObject({ score: 85, newRecord: false, newMutatorRecord: true });
    expect(save.endlessBest).toBe(250);
    expect(save.endlessMutatorBests).toEqual({ swift_currents: 250, calm_waters: 85 });

    // Not beaten: nothing changes.
    const c = applyEndlessResult(save, result('calm_waters', 90));
    expect(c.newMutatorRecord).toBe(false);
    expect(save.endlessMutatorBests.calm_waters).toBe(85);

    // Runs without a mutator touch only the overall best.
    const d = applyEndlessResult(save, result(undefined, 400));
    expect(d.newRecord).toBe(true);
    expect(d.newMutatorRecord).toBeUndefined();
    expect(Object.keys(save.endlessMutatorBests).sort()).toEqual(['calm_waters', 'swift_currents']);
  });
});

describe('endlessMutatorBests save migration', () => {
  const NOW = Date.UTC(2026, 11, 20, 12);

  it('defaults to an empty object for new and old saves', () => {
    expect(createDefaultSave().endlessMutatorBests).toEqual({});
    const old = { ...createDefaultSave() } as Record<string, unknown>;
    delete old.endlessMutatorBests;
    expect(migrateSave(old, NOW).endlessMutatorBests).toEqual({});
  });

  it('keeps valid entries, drops unknown ids and clamps garbage values', () => {
    const raw = {
      ...createDefaultSave(),
      endlessMutatorBests: {
        swift_currents: 321.7,
        calm_waters: -40,
        lantern_dark: 'lots',
        shoal_season: Number.NaN,
        double_pools: null,
        made_up: 999,
        __proto__: 5
      }
    };
    const out = migrateSave(raw, NOW).endlessMutatorBests;
    expect(out).toEqual({ swift_currents: 322, calm_waters: 0 });
  });

  it('survives non-object values', () => {
    for (const bad of [null, 5, 'x', [1, 2], true]) {
      expect(migrateSave({ ...createDefaultSave(), endlessMutatorBests: bad }, NOW).endlessMutatorBests).toEqual({});
    }
  });
});
