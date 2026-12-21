import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio', () => ({
  audio: new Proxy({}, { get: () => () => undefined })
}));

import { SPECIES_MAP, ZONE_MAP, getZoneSpecies } from '../data/catalog';
import { DEFAULT_DIVE_MODIFIERS } from '../data/fishing';
import { getWeekFestival } from '../data/ocean';
import { DiveScene, type DiveStartOptions } from '../render/diveRenderer';
import {
  TIDE_CYCLE_MS,
  TIDE_STAGE_META,
  TIDE_STAGE_MS,
  TIDE_STAGES,
  TIDE_ZONE_ORDER,
  TIDE_ZONE_PROFILES,
  createDefaultTideStore,
  formatTideDuration,
  freezeTideAtLaunch,
  getNextFavourableWindow,
  getTideDiveEffects,
  getTideSpeciesWeight,
  getTideStageSummary,
  getTideState,
  getTideZoneSummary,
  loadTideStore,
  observeTideClock,
  resetTideStore,
  sanitizeTideStore,
  saveTideStore
} from '../tides';
import type { DiveModifiers, DiveResult, ZoneId } from '../types';
import { freshSave, memoryStorage } from './helpers';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

interface SceneInternals {
  tideStage: string | null;
  tideEffects: { speciesWeights: Record<string, number>; feature: string | null } | null;
  tideFeatures: Array<{ id: number; kind: 'side_pool' | 'cache'; x: number; y: number; radius: number; label: string }>;
  poolsTriggered: number;
  pearlsCollected: number;
  fish: unknown[];
  consumeTideFeature(feature: { id: number; kind: 'side_pool' | 'cache'; x: number; y: number; radius: number; label: string }): void;
  pickSpeciesForDepth(frac: number, extraShift?: number): typeof SPECIES_MAP.tangerine_clown | null;
}

function internals(scene: DiveScene): SceneInternals {
  return scene as unknown as SceneInternals;
}

function makeScene(
  zone: ZoneId,
  options: DiveStartOptions = {},
  mods: Partial<DiveModifiers> = {},
  onFinish?: (r: DiveResult) => void
): DiveScene {
  const scene = new DiveScene((r) => onFinish?.(r));
  scene.resize(390, 844);
  scene.start(zone, freshSave(), { ...DEFAULT_DIVE_MODIFIERS, effectiveSkill: 1, ...mods }, options);
  return scene;
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('Drop 9 tide cycle boundaries', () => {
  it('derives low, rising, high and falling across exact six-hour boundaries', () => {
    expect(TIDE_STAGES).toEqual(['low', 'rising', 'high', 'falling']);
    expect(TIDE_STAGE_MS * 4).toBe(TIDE_CYCLE_MS);
    expect(TIDE_CYCLE_MS).toBe(6 * 60 * 60 * 1000);

    expect(getTideState(0)).toMatchObject({
      stage: 'low',
      stageIndex: 0,
      nextStage: 'rising',
      msToNextStage: TIDE_STAGE_MS,
      cycleIndex: 0
    });
    expect(getTideState(TIDE_STAGE_MS - 1)).toMatchObject({ stage: 'low', nextStage: 'rising', msToNextStage: 1 });
    expect(getTideState(TIDE_STAGE_MS)).toMatchObject({
      stage: 'rising',
      nextStage: 'high',
      msToNextStage: TIDE_STAGE_MS,
      stageElapsedMs: 0
    });
    expect(getTideState(2 * TIDE_STAGE_MS)).toMatchObject({ stage: 'high', nextStage: 'falling' });
    expect(getTideState(3 * TIDE_STAGE_MS)).toMatchObject({ stage: 'falling', nextStage: 'low' });
    expect(getTideState(TIDE_CYCLE_MS)).toMatchObject({ stage: 'low', cycleIndex: 1, cyclePositionMs: 0 });
    expect(getTideState(TIDE_CYCLE_MS + 1000)).toMatchObject({ stage: 'low', stageElapsedMs: 1000 });

    // Clock rollback before the epoch stays deterministic and never yields negative timers.
    const beforeEpoch = getTideState(-1);
    expect(beforeEpoch.stage).toBe('falling');
    expect(beforeEpoch.msToNextStage).toBe(1);
    expect(beforeEpoch.cycleIndex).toBe(-1);
    const arbitrary = new Date(2026, 11, 21, 13, 47, 12).getTime();
    const state = getTideState(arbitrary);
    expect(TIDE_STAGES).toContain(state.stage);
    expect(state.msToNextStage).toBeGreaterThan(0);
    expect(state.msToNextStage).toBeLessThanOrEqual(TIDE_STAGE_MS);
    expect(state.nextStageAtMs).toBe(arbitrary + state.msToNextStage);
    expect(TIDE_STAGE_META[state.stage].name).toMatch(/tide/i);
    expect(formatTideDuration(0)).toBe('now');
    expect(formatTideDuration(45 * 60000)).toBe('45m');
    expect(formatTideDuration(75 * 60000)).toBe('1h 15m');
    expect(getTideStageSummary(arbitrary)).toContain(TIDE_STAGE_META[state.stage].name);
  });

  it('freezes the stage at launch and overlaps weekly festivals independently', () => {
    const launch = getTideState(TIDE_STAGE_MS * 2 + 5000); // high tide
    expect(freezeTideAtLaunch(TIDE_STAGE_MS * 2 + 5000)).toEqual(launch);
    const date = new Date(2025, 0, 8, 12);
    vi.useFakeTimers();
    vi.setSystemTime(date);
    const festBefore = getWeekFestival(date).id;
    const scene = makeScene('shallow', { tide: 'high' });
    expect(scene.getLiveStats().tideStage).toBe('high');
    // Passing a full tide cycle while the dive is open cannot change the frozen stage or festival.
    vi.setSystemTime(date.getTime() + TIDE_CYCLE_MS + 123456);
    expect(scene.getLiveStats().tideStage).toBe('high');
    expect(getWeekFestival(date).id).toBe(festBefore);
    expect(getWeekFestival(date).id).toBe(getWeekFestival(new Date(date.getTime() + TIDE_STAGE_MS)).id);
    expect(getTideState(date.getTime()).stage).toBe(getTideState(date.getTime() + TIDE_STAGE_MS * 4).stage);
    vi.useRealTimers();
  });
});

describe('Drop 9 zone profiles and tide effects', () => {
  it('defines all regular zones with a non-empty favourable window and valid boosted species', () => {
    expect(TIDE_ZONE_ORDER).toHaveLength(Object.keys(ZONE_MAP).length);
    expect(new Set(TIDE_ZONE_ORDER).size).toBe(TIDE_ZONE_ORDER.length);
    for (const zoneId of TIDE_ZONE_ORDER) {
      const profile = TIDE_ZONE_PROFILES[zoneId];
      expect(profile).toBeDefined();
      expect(profile.favourableStages.length).toBeGreaterThan(0);
      const zoneSpecies = new Set(getZoneSpecies(zoneId).map((s) => s.id));
      for (const stage of TIDE_STAGES) {
        const effects = getTideDiveEffects(zoneId, stage);
        expect(effects.feature).toBe(stage === 'high' ? 'side_pool' : stage === 'low' ? 'cache' : null);
        expect(effects.favourable).toBe(profile.favourableStages.includes(stage));
        for (const spId of Object.keys(effects.speciesWeights)) {
          expect(zoneSpecies.has(spId)).toBe(true);
          expect(effects.speciesWeights[spId]).toBeGreaterThan(1);
          expect(getTideSpeciesWeight(zoneId, stage, spId)).toBe(effects.speciesWeights[spId]);
        }
        // Every zone species remains at its normal baseline (1×) outside its bonus stages.
        for (const sp of getZoneSpecies(zoneId)) {
          const weight = getTideSpeciesWeight(zoneId, stage, sp.id);
          expect(weight).toBeGreaterThanOrEqual(1);
        }
      }
      // Each species is unboosted in at least one stage of the cycle (normal population never removed).
      for (const sp of getZoneSpecies(zoneId)) {
        expect(TIDE_STAGES.some((stage) => getTideSpeciesWeight(zoneId, stage, sp.id) === 1)).toBe(true);
      }
    }
  });

  it('shows time to the next stage and next favourable window for every zone across the cycle', () => {
    for (const zoneId of TIDE_ZONE_ORDER) {
      const profile = TIDE_ZONE_PROFILES[zoneId];
      for (let stageIndex = 0; stageIndex < 4; stageIndex++) {
        const now = stageIndex * TIDE_STAGE_MS + 10 * 60 * 1000;
        const state = getTideState(now);
        const win = getNextFavourableWindow(zoneId, now);
        const shouldBeActive = profile.favourableStages.includes(state.stage);
        expect(win.active).toBe(shouldBeActive);
        expect(profile.favourableStages).toContain(win.stage);
        if (win.active) {
          expect(win.stage).toBe(state.stage);
          expect(win.msUntilStart).toBe(0);
          expect(win.msUntilEnd).toBe(state.msToNextStage);
        } else {
          expect(win.msUntilStart).toBeGreaterThan(0);
          expect(win.msUntilStart).toBeLessThan(TIDE_CYCLE_MS);
          expect(getTideState(win.startsAtMs).stage).toBe(win.stage);
        }
        const summary = getTideZoneSummary(zoneId, now);
        expect(summary).toMatch(/Favourable now|Next favourable/);
        expect(summary).toContain(TIDE_STAGE_META[win.stage].name);
      }
    }
  });

  it('applies only selected species boosts in the dive and opens side pools/caches only at high/low water', () => {
    for (const zoneId of TIDE_ZONE_ORDER) {
      const high = makeScene(zoneId, { tide: 'high' });
      const highIt = internals(high);
      expect(highIt.tideFeatures).toHaveLength(1);
      expect(highIt.tideFeatures[0].kind).toBe('side_pool');
      expect(highIt.tideFeatures[0].label).toBe(TIDE_ZONE_PROFILES[zoneId].poolLabel);
      expect(highIt.tideFeatures[0].x).toBeGreaterThanOrEqual(44);
      expect(highIt.tideFeatures[0].x).toBeLessThanOrEqual(390 - 44);
      expect(highIt.tideFeatures[0].y).toBeGreaterThan(0);
      expect(highIt.tideFeatures[0].y).toBeLessThan(ZONE_MAP[zoneId].maxDepthMeters * 32);

      const low = makeScene(zoneId, { tide: 'low' });
      expect(internals(low).tideFeatures).toHaveLength(1);
      expect(internals(low).tideFeatures[0].kind).toBe('cache');
      expect(internals(low).tideFeatures[0].label).toBe(TIDE_ZONE_PROFILES[zoneId].cacheLabel);

      expect(internals(makeScene(zoneId, { tide: 'rising' })).tideFeatures).toHaveLength(0);
      expect(internals(makeScene(zoneId, { tide: 'falling' })).tideFeatures).toHaveLength(0);
    }
  });

  it('boosts selected shallow shoal weights at high tide without removing other species', () => {
    const sample = (tide: 'high' | 'low'): Record<string, number> => {
      vi.spyOn(Math, 'random').mockImplementation(rng(123456));
      const scene = makeScene('shallow', { tide });
      const it = internals(scene);
      const counts: Record<string, number> = {};
      for (let i = 0; i < 1200; i++) {
        const sp = it.pickSpeciesForDepth(0.95, 0);
        if (sp) counts[sp.id] = (counts[sp.id] ?? 0) + 1;
      }
      vi.restoreAllMocks();
      return counts;
    };
    const high = sample('high');
    const low = sample('low');
    // High tide boosts Moonbell Jelly (×2.2) and Prism Betta (×1.4); low tide boosts Cloud Puffer/Sunspot Koi.
    expect(high.moonbell_jelly ?? 0).toBeGreaterThan((low.moonbell_jelly ?? 0) * 1.4);
    expect(high.cloud_puffer ?? 0).toBeLessThan(low.cloud_puffer ?? 0);
    expect(high.tangerine_clown ?? 0).toBeGreaterThan(0);
    expect(low.tangerine_clown ?? 0).toBeGreaterThan(0);
  });

  it('triggers tide side pools for fish and low-tide caches for pearls without touching normal pool counters', () => {
    const poolScene = makeScene('shallow', { tide: 'high' });
    const poolIt = internals(poolScene);
    const feature = poolIt.tideFeatures[0];
    const fishBefore = poolIt.fish.length;
    poolIt.consumeTideFeature(feature);
    expect(poolIt.fish.length).toBeGreaterThan(fishBefore);
    expect(poolIt.poolsTriggered).toBe(0);

    const cacheScene = makeScene('shallow', { tide: 'low' });
    const cacheIt = internals(cacheScene);
    const cache = cacheIt.tideFeatures[0];
    const pearlsBefore = cacheIt.pearlsCollected;
    cacheIt.consumeTideFeature(cache);
    expect(cacheIt.pearlsCollected).toBeGreaterThan(pearlsBefore);
    expect(cacheIt.poolsTriggered).toBe(0);
  });

  it('keeps Endless independent of tide rules even when a stage is supplied', () => {
    const endless = makeScene('trench', { tide: 'high' }, { endless: true });
    expect(endless.getLiveStats().tideStage).toBeNull();
    expect(internals(endless).tideStage).toBeNull();
    expect(internals(endless).tideEffects).toBeNull();
    expect(internals(endless).tideFeatures).toHaveLength(0);
  });
});

describe('Drop 9 tide persistence and rollback', () => {
  it('round-trips validated local tide state and tolerates malformed payloads', () => {
    const storage = memoryStorage();
    expect(loadTideStore(storage, 5000).lastSeenAt).toBe(5000);
    const store = createDefaultTideStore(10000);
    store.lastSeenAt = 123456;
    expect(saveTideStore(store, storage)).toBe(true);
    expect(loadTideStore(storage, 20000)).toEqual({ version: 1, lastSeenAt: 123456 });

    expect(loadTideStore(memoryStorage({ tideglass_tides_v1: 'not json' })).version).toBe(1);
    expect(sanitizeTideStore({ lastSeenAt: 'later' }, 777).lastSeenAt).toBe(777);
    expect(sanitizeTideStore({ lastSeenAt: -5 }, 777).lastSeenAt).toBe(777);
    expect(sanitizeTideStore({ lastSeenAt: Number.NaN }, 777).lastSeenAt).toBe(777);
    expect(sanitizeTideStore(null, 777).lastSeenAt).toBe(777);

    resetTideStore(storage);
    expect(storage.getItem('tideglass_tides_v1')).toBeNull();
  });

  it('accepts a clock rollback without negative timers or stale saved progress', () => {
    const store = createDefaultTideStore(10 * TIDE_STAGE_MS);
    const forward = observeTideClock(store, 10 * TIDE_STAGE_MS + 500);
    expect(forward.rolledBack).toBe(false);
    expect(forward.state.stage).toBe(getTideState(10 * TIDE_STAGE_MS + 500).stage);

    const rollbackAt = 3 * TIDE_STAGE_MS + 100;
    const rollback = observeTideClock(store, rollbackAt);
    expect(rollback.rolledBack).toBe(true);
    expect(store.lastSeenAt).toBe(rollbackAt);
    expect(rollback.state.stage).toBe(getTideState(rollbackAt).stage);
    expect(rollback.state.msToNextStage).toBeGreaterThan(0);

    // Reloading at the rolled-back clock derives the exact same stage.
    const storage = memoryStorage();
    saveTideStore(store, storage);
    const reloaded = loadTideStore(storage, rollbackAt);
    expect(reloaded.lastSeenAt).toBe(rollbackAt);
    expect(observeTideClock(reloaded, rollbackAt).state).toEqual(getTideState(rollbackAt));
  });
});
