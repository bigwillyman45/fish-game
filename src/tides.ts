// Drop 9: the living tide. Pure six-hour cycle helpers, zone tide profiles,
// frozen-at-launch dive effects and validated optional persistence.

import type { ZoneId } from './types';
import type { StorageLike } from './casting';

export type TideStage = 'low' | 'rising' | 'high' | 'falling';

export const TIDE_STAGES: readonly TideStage[] = ['low', 'rising', 'high', 'falling'];
export const TIDE_STAGE_MS = 90 * 60 * 1000;
export const TIDE_CYCLE_MS = TIDE_STAGE_MS * TIDE_STAGES.length; // 6 hours
export const TIDE_CYCLE_HOURS = 6;
/** Fixed reference so the cycle is deterministic across reloads and devices. */
export const TIDE_EPOCH_MS = 0;

export interface TideStageMeta {
  id: TideStage;
  name: string;
  short: string;
  icon: string;
  color: string;
  blurb: string;
}

export const TIDE_STAGE_META: Record<TideStage, TideStageMeta> = {
  low: {
    id: 'low',
    name: 'Low tide',
    short: 'Low',
    icon: '▽',
    color: '#ffd37a',
    blurb: 'Exposed caches glint on the reef floor while the shallows calm.'
  },
  rising: {
    id: 'rising',
    name: 'Rising tide',
    short: 'Rising',
    icon: '↗',
    color: '#6fe6c2',
    blurb: 'Fresh water pushes in and a new shoal follows the current.'
  },
  high: {
    id: 'high',
    name: 'High tide',
    short: 'High',
    icon: '▲',
    color: '#6fd6ff',
    blurb: 'Temporary side pools open along the reef edges.'
  },
  falling: {
    id: 'falling',
    name: 'Falling tide',
    short: 'Falling',
    icon: '↘',
    color: '#b9a6ff',
    blurb: 'The ebb draws deeper specialists up into the lanes.'
  }
};

export interface TideState {
  stage: TideStage;
  stageIndex: number;
  nextStage: TideStage;
  nextStageIndex: number;
  /** Position within the whole six-hour cycle (0..TIDE_CYCLE_MS-1). */
  cyclePositionMs: number;
  /** Absolute cycle number (can be negative before the epoch). */
  cycleIndex: number;
  cycleStartedAtMs: number;
  stageStartedAtMs: number;
  stageElapsedMs: number;
  stageRemainingMs: number;
  msToNextStage: number;
  nextStageAtMs: number;
  /** Time until the next six-hour cycle begins (same as low tide start). */
  msToNextCycle: number;
}

function mod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function safeTime(nowMs: number): number {
  return Number.isFinite(nowMs) ? nowMs : 0;
}

/** Derive the current tide stage from the absolute clock. Safe across rollbacks and reloads. */
export function getTideState(nowMs: number = Date.now()): TideState {
  const now = safeTime(nowMs);
  const elapsed = now - TIDE_EPOCH_MS;
  const cyclePositionMs = mod(elapsed, TIDE_CYCLE_MS);
  const cycleIndex = Math.floor(elapsed / TIDE_CYCLE_MS);
  const stageIndex = Math.floor(cyclePositionMs / TIDE_STAGE_MS);
  const stageElapsedMs = cyclePositionMs - stageIndex * TIDE_STAGE_MS;
  const stage = TIDE_STAGES[stageIndex];
  const nextStageIndex = (stageIndex + 1) % TIDE_STAGES.length;
  const stageRemainingMs = TIDE_STAGE_MS - stageElapsedMs;
  const msToNextStage = stageRemainingMs;
  const nextStage = TIDE_STAGES[nextStageIndex];
  return {
    stage,
    stageIndex,
    nextStage,
    nextStageIndex,
    cyclePositionMs,
    cycleIndex,
    cycleStartedAtMs: TIDE_EPOCH_MS + cycleIndex * TIDE_CYCLE_MS,
    stageStartedAtMs: now - stageElapsedMs,
    stageElapsedMs,
    stageRemainingMs,
    msToNextStage,
    nextStageAtMs: now + msToNextStage,
    msToNextCycle: TIDE_CYCLE_MS - cyclePositionMs
  };
}

/** Snapshot a stage at cast launch; DiveScene uses only this frozen value for the whole dive. */
export function freezeTideAtLaunch(nowMs: number = Date.now()): TideState {
  return getTideState(nowMs);
}

// ---------------------------------------------------------------------------
// Zone profiles
// ---------------------------------------------------------------------------

export const TIDE_ZONE_ORDER: readonly ZoneId[] = [
  'shallow',
  'kelp',
  'shipwreck',
  'trench',
  'cathedral',
  'caldera',
  'astral'
];

export interface TideZoneProfile {
  zoneId: ZoneId;
  /** Stages where the zone's current is favourable (shown in the Field Guide). */
  favourableStages: readonly TideStage[];
  /** Multipliers >= 1 for selected species. Unlisted species keep their normal weight. */
  stageWeights: Record<TideStage, Record<string, number>>;
  poolLabel: string;
  cacheLabel: string;
}

export const TIDE_ZONE_PROFILES: Record<ZoneId, TideZoneProfile> = {
  shallow: {
    zoneId: 'shallow',
    favourableStages: ['rising', 'high'],
    stageWeights: {
      low: { cloud_puffer: 2, sunspot_koi: 1.8 },
      rising: { peach_butterfly: 1.8, moonbell_jelly: 2.2 },
      high: { moonbell_jelly: 2.2, prism_betta: 1.4, lagoon_tang: 1.6 },
      falling: { lagoon_tang: 1.8, sunspot_koi: 1.9 }
    },
    poolLabel: 'Tidal Nursery Pool',
    cacheLabel: 'Low-tide Pearl Cache'
  },
  kelp: {
    zoneId: 'kelp',
    favourableStages: ['low', 'falling'],
    stageWeights: {
      low: { moss_minnow: 2, jade_seahorse: 1.8 },
      rising: { amber_damsel: 1.8, leafy_ray: 1.8 },
      high: { ribbon_eel: 2, sage_dragon: 1.4 },
      falling: { crown_lionfish: 1.8, jade_seahorse: 1.9 }
    },
    poolLabel: 'Kelp Canopy Pool',
    cacheLabel: 'Root-tangle Cache'
  },
  shipwreck: {
    zoneId: 'shipwreck',
    favourableStages: ['falling', 'high'],
    stageWeights: {
      low: { pearl_nautilus: 2, imperial_koi: 1.5 },
      rising: { royal_blue: 1.8, velvet_koi: 1.9 },
      high: { brass_goby: 1.7, pearl_siren: 1.5 },
      falling: { gilded_ray: 1.9, imperial_koi: 1.8 }
    },
    poolLabel: 'Hold Bilge Pool',
    cacheLabel: 'Tideworn Strongbox'
  },
  trench: {
    zoneId: 'trench',
    favourableStages: ['low'],
    stageWeights: {
      low: { abyssal_jelly: 2, phantom_lionfish: 1.5 },
      rising: { spark_tetra: 1.8, comet_angel: 1.8 },
      high: { plum_angler: 1.8, aurora_dragon: 1.45 },
      falling: { opal_seahorse: 1.9, abyssal_jelly: 1.9 }
    },
    poolLabel: 'Abyssal Edge Pool',
    cacheLabel: 'Fissure Cache'
  },
  cathedral: {
    zoneId: 'cathedral',
    favourableStages: ['rising'],
    stageWeights: {
      low: { rosette_seahorse: 1.9, bell_ray: 1.8 },
      rising: { chorus_tang: 1.8, organ_angel: 1.8 },
      high: { hymn_damsel: 1.8, seraph_betta: 1.45 },
      falling: { bell_ray: 1.9, rosette_seahorse: 1.9 }
    },
    poolLabel: 'Choir Alcove Pool',
    cacheLabel: 'Coral Reliquary Cache'
  },
  caldera: {
    zoneId: 'caldera',
    favourableStages: ['high'],
    stageWeights: {
      low: { basalt_turtle: 2, cinder_minnow: 1.9 },
      rising: { ember_puffer: 1.8, vent_octopus: 1.9 },
      high: { vent_octopus: 1.9, solaris_dragon: 1.45, obsidian_ray: 1.6 },
      falling: { obsidian_ray: 1.9, ember_puffer: 1.8 }
    },
    poolLabel: 'Steamvent Side Pool',
    cacheLabel: 'Basalt Cache'
  },
  astral: {
    zoneId: 'astral',
    favourableStages: ['falling'],
    stageWeights: {
      low: { eclipse_ray: 1.9, nebula_koi: 1.7 },
      rising: { moonbell: 1.8, halo_jelly: 1.8 },
      high: { comet_dart: 1.8, starfall_whale: 1.45 },
      falling: { halo_jelly: 1.9, nebula_koi: 1.9, starfall_whale: 1.5 }
    },
    poolLabel: 'Starwash Side Pool',
    cacheLabel: 'Comet-glass Cache'
  }
};

export function isTideStage(value: unknown): value is TideStage {
  return typeof value === 'string' && (TIDE_STAGES as readonly string[]).includes(value);
}

export function getTideZoneProfile(zoneId: ZoneId): TideZoneProfile {
  return TIDE_ZONE_PROFILES[zoneId] ?? TIDE_ZONE_PROFILES.shallow;
}

export function getTideSpeciesWeight(zoneId: ZoneId, stage: TideStage, speciesId: string): number {
  const profile = getTideZoneProfile(zoneId);
  const mult = profile.stageWeights[stage]?.[speciesId] ?? 1;
  return Number.isFinite(mult) && mult >= 1 ? mult : 1;
}

export interface TideDiveEffects {
  zoneId: ZoneId;
  stage: TideStage;
  speciesWeights: Record<string, number>;
  boostedSpecies: string[];
  /** Temporary high-water side pool or exposed low-water cache, none on rising/falling. */
  feature: 'side_pool' | 'cache' | null;
  featureLabel: string | null;
  poolLabel: string;
  cacheLabel: string;
  favourable: boolean;
  summary: string;
}

export function isTideFavourable(zoneId: ZoneId, stage: TideStage): boolean {
  return getTideZoneProfile(zoneId).favourableStages.includes(stage);
}

/** Dive-time tide effect for one zone at a frozen stage. Never removes baseline species weights. */
export function getTideDiveEffects(zoneId: ZoneId, stage: TideStage): TideDiveEffects {
  const profile = getTideZoneProfile(zoneId);
  const weights = { ...(profile.stageWeights[stage] ?? {}) };
  const boostedSpecies = Object.keys(weights);
  const feature: TideDiveEffects['feature'] = stage === 'high' ? 'side_pool' : stage === 'low' ? 'cache' : null;
  const featureLabel = feature === 'side_pool' ? profile.poolLabel : feature === 'cache' ? profile.cacheLabel : null;
  const boostedNames = boostedSpecies.map((id) => `${id.replaceAll('_', ' ')} ×${weights[id]}`);
  const summary = boostedSpecies.length > 0
    ? `${boostedNames.join(' · ')}${feature === 'side_pool' ? ' · side pool open' : feature === 'cache' ? ' · cache exposed' : ''}`
    : 'Normal shoal';
  return {
    zoneId,
    stage,
    speciesWeights: weights,
    boostedSpecies,
    feature,
    featureLabel,
    poolLabel: profile.poolLabel,
    cacheLabel: profile.cacheLabel,
    favourable: profile.favourableStages.includes(stage),
    summary
  };
}

export interface TideFavourableWindow {
  zoneId: ZoneId;
  active: boolean;
  stage: TideStage;
  stageIndex: number;
  startsAtMs: number;
  msUntilStart: number;
  msUntilEnd: number;
  favourableStages: readonly TideStage[];
}

/** Current favourable window when active, otherwise the next upcoming one inside the cycle. */
export function getNextFavourableWindow(zoneId: ZoneId, nowMs: number = Date.now()): TideFavourableWindow {
  const now = safeTime(nowMs);
  const state = getTideState(now);
  const profile = getTideZoneProfile(zoneId);
  if (profile.favourableStages.includes(state.stage)) {
    return {
      zoneId: profile.zoneId,
      active: true,
      stage: state.stage,
      stageIndex: state.stageIndex,
      startsAtMs: state.stageStartedAtMs,
      msUntilStart: 0,
      msUntilEnd: state.msToNextStage,
      favourableStages: profile.favourableStages
    };
  }
  for (let step = 1; step <= TIDE_STAGES.length; step++) {
    const idx = (state.stageIndex + step) % TIDE_STAGES.length;
    const stage = TIDE_STAGES[idx];
    if (!profile.favourableStages.includes(stage)) continue;
    const delta = state.msToNextStage + (step - 1) * TIDE_STAGE_MS;
    return {
      zoneId: profile.zoneId,
      active: false,
      stage,
      stageIndex: idx,
      startsAtMs: now + delta,
      msUntilStart: delta,
      msUntilEnd: delta + TIDE_STAGE_MS,
      favourableStages: profile.favourableStages
    };
  }
  // Every profile has at least one favourable stage, but stay defensive.
  return {
    zoneId: profile.zoneId,
    active: false,
    stage: 'low',
    stageIndex: 0,
    startsAtMs: now + state.msToNextCycle,
    msUntilStart: state.msToNextCycle,
    msUntilEnd: state.msToNextCycle + TIDE_STAGE_MS,
    favourableStages: profile.favourableStages
  };
}

export function formatTideDuration(ms: number): string {
  const safe = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const totalMinutes = Math.ceil(safe / 60000);
  if (totalMinutes <= 0) return 'now';
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

export function getTideStageSummary(nowMs: number = Date.now()): string {
  const state = getTideState(nowMs);
  return `${TIDE_STAGE_META[state.stage].name} · ${TIDE_STAGE_META[state.nextStage].name} in ${formatTideDuration(state.msToNextStage)}`;
}

export function getTideZoneSummary(zoneId: ZoneId, nowMs: number = Date.now()): string {
  const state = getTideState(nowMs);
  const effects = getTideDiveEffects(zoneId, state.stage);
  const win = getNextFavourableWindow(zoneId, nowMs);
  const windowText = win.active
    ? `Favourable now (${TIDE_STAGE_META[win.stage].name}) · ends in ${formatTideDuration(win.msUntilEnd)}`
    : `Next favourable: ${TIDE_STAGE_META[win.stage].name} in ${formatTideDuration(win.msUntilStart)}`;
  return `${windowText} · ${effects.summary}`;
}

// ---------------------------------------------------------------------------
// Optional persistence: observe the clock and recover cleanly from rollback
// ---------------------------------------------------------------------------

export const TIDE_STORE_KEY = 'tideglass_tides_v1';

export interface TideStore {
  version: 1;
  /** Highest wall-clock time this profile has observed (for rollback detection only). */
  lastSeenAt: number;
}

export interface TideObservation {
  state: TideState;
  rolledBack: boolean;
}

export function createDefaultTideStore(now: number = Date.now()): TideStore {
  const at = Number.isFinite(now) && now > 0 ? Math.floor(now) : Date.now();
  return { version: 1, lastSeenAt: at };
}

export function sanitizeTideStore(raw: unknown, now: number = Date.now()): TideStore {
  const base = createDefaultTideStore(now);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  if (typeof r.lastSeenAt === 'number' && Number.isFinite(r.lastSeenAt) && r.lastSeenAt >= 0) {
    base.lastSeenAt = Math.min(9_000_000_000_000, Math.floor(r.lastSeenAt));
  }
  return base;
}

export function loadTideStore(storage?: StorageLike | null, now: number = Date.now()): TideStore {
  let target: StorageLike | null;
  if (storage !== undefined) target = storage;
  else {
    try {
      target = globalThis.localStorage ?? null;
    } catch {
      target = null;
    }
  }
  if (!target) return createDefaultTideStore(now);
  try {
    const raw = target.getItem(TIDE_STORE_KEY);
    if (!raw) return createDefaultTideStore(now);
    return sanitizeTideStore(JSON.parse(raw) as unknown, now);
  } catch {
    return createDefaultTideStore(now);
  }
}

export function saveTideStore(store: TideStore, storage?: StorageLike | null): boolean {
  let target: StorageLike | null;
  if (storage !== undefined) target = storage;
  else {
    try {
      target = globalThis.localStorage ?? null;
    } catch {
      target = null;
    }
  }
  if (!target) return false;
  try {
    target.setItem(TIDE_STORE_KEY, JSON.stringify(sanitizeTideStore(store)));
    return true;
  } catch {
    return false;
  }
}

export function resetTideStore(storage?: StorageLike | null): void {
  let target: StorageLike | null;
  if (storage !== undefined) target = storage;
  else {
    try {
      target = globalThis.localStorage ?? null;
    } catch {
      target = null;
    }
  }
  if (!target) return;
  try {
    target.removeItem(TIDE_STORE_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}

/**
 * Advance the observed clock. A backward clock jump is accepted (tide is derived from the
 * absolute clock, never from saved progress) and simply resets the observed ceiling.
 */
export function observeTideClock(store: TideStore, nowMs: number = Date.now()): TideObservation {
  const now = safeTime(nowMs);
  const rolledBack = now < store.lastSeenAt - 1000;
  store.lastSeenAt = Math.max(0, Math.floor(now));
  return { state: getTideState(now), rolledBack };
}
