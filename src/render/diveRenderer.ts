import { audio } from '../audio';
import {
  FESTIVAL_MAP,
  FESTIVAL_SPECIES_CHANCE,
  FESTIVAL_SPECIES_MAP,
  getOceanWeather,
  getWeekFestival,
  type WeatherId
} from '../data/ocean';
import {
  ABILITIES,
  RARITY_META,
  ZONE_MAP,
  getHookCapacity,
  getIronLeaderCharges,
  ENDLESS_LINE_METERS,
  getCastReach,
  getMaxLineDepth,
  getPlayerLevelPearlBonus,
  getSteerMult,
  getZoneSpecies
} from '../data/catalog';
import {
  DEFAULT_DIVE_MODIFIERS,
  JUNK_MAP,
  RARE_BY_ZONE,
  applyLuckShift,
  getJunkChance,
  getNamedRareChance,
  getZoneMastery,
  rollJunk
} from '../data/fishing';
import type {
  DiveCatchItem,
  DiveModifiers,
  DivePhase,
  DiveResult,
  FishSpecies,
  MutatorEffects,
  MutatorId,
  Rarity,
  SaveState,
  ZoneId
} from '../types';
import {
  BOSS_ROUNDS,
  isStarPulse,
  BOSS_TELEGRAPH_SEC,
  awakenBoss,
  createBossState,
  failedRoundKnocksFish,
  getLandedBossId,
  getLeviathanForZone,
  isBossActive,
  isBossTelegraph,
  parryBoss,
  rollBoss,
  shouldBossAwaken,
  tickBoss,
  type BossState,
  type BossStep,
  type LeviathanDef
} from '../data/leviathans';
import { MUTATOR_MAP } from '../data/mutators';
import { drawFish } from './fishRenderer';
import {
  CAST_ENTRY_SEC,
  CAST_FULL_AUTO_LAUNCH_SEC,
  applyKeyboardAim,
  getCastAimFromDrag,
  getCastChargeRatio,
  getCastEntryDepthPx,
  getCastEntryX,
  getCastEntryY,
  getCastLandingX,
  getCastPreview,
  triggerCastHaptic,
  type CastGestureKind,
  type CastLane,
  type CastPreview,
  type CastStage
} from '../casting';
import { TIDE_STAGE_META, getTideDiveEffects, type TideDiveEffects, type TideStage } from '../tides';

const PX_PER_METER = 32;
const SURFACE_SCREEN_Y = 178; // Sky above surface at start/end
/** Stable left/right side for each zone's temporary high-tide pool or low-tide cache. */
const TIDE_ZONE_SIDE: Record<ZoneId, -1 | 1> = {
  shallow: -1,
  kelp: 1,
  shipwreck: -1,
  trench: 1,
  cathedral: -1,
  caldera: 1,
  astral: -1
};

/** No hazard (generated or spawned mid-dive) may sit above this depth: roughly the first 2s of descent. */
export const HAZARD_GRACE_METERS = 12;
const MIN_HAZARD_Y = (HAZARD_GRACE_METERS + 1) * PX_PER_METER;
const CURSED_HAZARD_SPREAD = 60;
const CURSED_SIDE_GAP = 95;
const CURSED_WALL_MARGIN = 34;
/** At most this many moving hazards (eels/barracudas) may share any vertical window of MOVING_HAZARD_WINDOW_METERS. */
export const MAX_MOVING_HAZARDS_PER_WINDOW = 1;
export const MOVING_HAZARD_WINDOW_METERS = 9;
/** Patrol speed ramps from SPEED_RAMP_MIN at the surface to SPEED_RAMP_MAX at SPEED_RAMP_FULL_METERS and below. */
const HAZARD_SPEED_RAMP_MIN = 0.72;
const HAZARD_SPEED_RAMP_MAX = 1.0;
const HAZARD_SPEED_RAMP_FULL_METERS = 300;

/** Patrol speed multiplier for a moving hazard at the given depth (m). Exported for tests. */
export function getHazardPatrolSpeedMult(depthMeters: number): number {
  const t = Math.max(0, Math.min(1, depthMeters / HAZARD_SPEED_RAMP_FULL_METERS));
  return HAZARD_SPEED_RAMP_MIN + (HAZARD_SPEED_RAMP_MAX - HAZARD_SPEED_RAMP_MIN) * t;
}

interface DiveFish {
  id: number;
  species: FishSpecies;
  sizeFactor: number;
  x: number;
  y: number; // world Y in px below surface (0 = surface)
  vx: number;
  facing: 1 | -1;
  phase: number;
  isNew: boolean;
  shimmerPhase: number;
  bounceCooldown: number;
}

interface AttachedFish {
  species: FishSpecies;
  sizeFactor: number;
  isNew: boolean;
  offsetX: number;
  offsetY: number;
  angle: number;
  phase: number;
}

interface DivePearl {
  id: number;
  kind: 'pearl' | 'gold_pearl';
  x: number;
  y: number;
  value: number;
  phase: number;
  radius: number;
}

/** Pure helper: which stage a thermal plume is in for a given phase. */
export function getPlumeStage(phase: number): 'dormant' | 'telegraph' | 'erupting' {
  const t = (((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
  if (t < 0.45) return 'dormant';
  if (t < 0.65) return 'telegraph';
  return 'erupting';
}

interface DiveHazard {
  id: number;
  kind: 'jelly' | 'urchin' | 'barracuda' | 'eel' | 'plume';
  x: number;
  baseX: number;
  y: number;
  vx: number;
  facing: 1 | -1;
  phase: number;
  radius: number;
  speed: number;
  /** True once this hazard has granted its one-time near-miss dodge bonus. */
  nearMissed?: boolean;
  /** True while the hook is cleanly inside this hazard's near-miss band. */
  nearPassActive?: boolean;
  /** Previous frame's clean distance inside the band (to confirm a pass). */
  nearMissPrevDist?: number;
}

export type PoolKind =
  | 'bait_ball'
  | 'glowing_shoal'
  | 'sunken_cache'
  | 'cursed_pool'
  | 'thermal_updraft'
  | 'pearl_geyser'
  | 'sunken_reliquary';

export const DIVE_POOL_KINDS: readonly PoolKind[] = [
  'bait_ball',
  'glowing_shoal',
  'sunken_cache',
  'cursed_pool',
  'thermal_updraft',
  'pearl_geyser',
  'sunken_reliquary'
];

interface DivePool {
  id: number;
  kind: PoolKind;
  x: number;
  y: number;
  radius: number;
  phase: number;
}

export const POOL_META: Record<PoolKind, { label: string; color: string; weight: number }> = {
  bait_ball: { label: 'Bait Ball', color: '#9fe8ff', weight: 3 },
  glowing_shoal: { label: 'Glowing Shoal', color: '#ffe97a', weight: 2 },
  sunken_cache: { label: 'Sunken Cache', color: '#ffc46b', weight: 2 },
  cursed_pool: { label: 'Cursed Pool', color: '#c779ff', weight: 1 },
  thermal_updraft: { label: 'Updraft Current', color: '#ff9457', weight: 2 },
  pearl_geyser: { label: 'Pearl Geyser', color: '#6cf0d8', weight: 2 },
  sunken_reliquary: { label: 'Sunken Reliquary', color: '#f7c8ff', weight: 1 }
};

const RARITY_ORDER: Record<Rarity, number> = { common: 0, uncommon: 1, rare: 2, mythic: 3 };

interface DiveParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  kind: 'bubble' | 'sparkle' | 'text' | 'ring' | 'drop';
  text?: string;
}

interface WallBump {
  side: 'left' | 'right';
  y: number;
  w: number;
  h: number;
  hue: number;
}

interface DiveTideFeature {
  id: number;
  kind: 'side_pool' | 'cache';
  x: number;
  y: number;
  radius: number;
  phase: number;
  label: string;
}

export interface DiveLiveStats {
  zoneId: ZoneId;
  phase: DivePhase;
  castStage: CastStage;
  castGesture: CastGestureKind;
  castCharge: number;
  castAim: number;
  castLane: CastLane;
  castLandingX: number;
  castEntryDepthMeters: number;
  castFull: boolean;
  tideStage: TideStage | null;
  depth: number;
  maxLineDepth: number;
  pearls: number;
  catches: number;
  hookCapacity: number;
  shieldCharges: number;
  shieldMax: number;
  tugCooldown: number;
  tugMaxCooldown: number;
  tugUnlocked: boolean;
  steadyCooldown: number;
  steadyMaxCooldown: number;
  steadyActiveSec: number;
  steadyUnlocked: boolean;
  bossName: string | null;
  bossStrikes: number;
  bossRounds: number;
  /** Seconds left on the current leviathan telegraph (0 when none). */
  bossTelegraphSec: number;
  /** True when this dive was cast with a charged Tide Blessing. */
  blessedDive: boolean;
}

export interface DiveStartOptions {
  /** Force the zone's leviathan to lurk this dive (debug). */
  forceBoss?: boolean;
  weatherId?: WeatherId;
  /** Tide stage frozen at cast launch. Ignored in Endless so weekly rules stay independent. */
  tide?: TideStage | null;
  /** Wait for the player's aim/charge gesture instead of the legacy auto quick cast. */
  manualCast?: boolean;
  /** Optional accessibility auto-cast: charges a centred cast and launches it. */
  autoCast?: boolean;
  /** Optional vibration feedback for full charge and landed catches. */
  haptics?: boolean;
}

const BOSS_HOLD_Y = 3.5 * PX_PER_METER; // The leviathan keeps the hook below this until the fight resolves.
const BOSS_REEL_SLOW = 0.42;

const TUG_ABILITY = ABILITIES.find((a) => a.id === 'tug') ?? { unlockLevel: 5, cooldownSec: 6 };
const STEADY_ABILITY = ABILITIES.find((a) => a.id === 'steady') ?? { unlockLevel: 12, cooldownSec: 11 };
const STEADY_DURATION_SEC = 2.6;
const STEADY_TIME_SCALE = 0.38;
const INVULN_AFTER_BLOCK_SEC = 1.1;

export class DiveScene {
  private width = 390;
  private height = 844;
  private zoneId: ZoneId = 'shallow';
  private phase: DivePhase = 'casting';
  private time = 0;
  private phaseTimer = 0;
  private hitstopTimer = 0;
  private shakeTimer = 0;
  private shakeAmp = 0;
  private flashAlpha = 0;
  private shieldFlashAlpha = 0;

  private pearlBonusMult = 1;
  private maxLineDepth = 22;
  private maxLinePx = 22 * PX_PER_METER;
  private hookCapacity = 2;
  private steerMult = 1;

  // Level-gated abilities & passive shield
  private tugUnlocked = false;
  private tugMaxCooldown = TUG_ABILITY.cooldownSec;
  private tugCooldown = 0;
  private tugDashTimer = 0;
  private tugDashDir: -1 | 1 = 1;
  private steadyUnlocked = false;
  private steadyMaxCooldown = STEADY_ABILITY.cooldownSec;
  private steadyDurationSec = STEADY_DURATION_SEC;
  private poolsTriggered = 0;
  private steadyCooldown = 0;
  private steadyActiveSec = 0;
  private shieldMax = 0;
  private shieldCharges = 0;
  private shieldBlocksUsed = 0;
  private invulnTimer = 0;
  private lastMoveDir: -1 | 0 | 1 = 0;
  private weatherId: WeatherId = 'sunburst';
  private updraftTimer = 0;
  private bonusTokens = 0;

  private hookX = 195;
  private hookY = 0; // world px below surface (0 = surface)
  private hookVx = 0;
  private targetX = 195;
  private cameraY = -SURFACE_SCREEN_Y;
  private hookCamOffset = 0.34;
  private maxDepthReached = 0;
  private reachedBottom = false;
  private snapReason = '';
  private snapLineTipY = 0;
  private brokenHookVy = 0;
  private brokenHookRot = 0;

  private pointerActive = false;
  /** Pointer that owns steering/dragging in play; extra fingers are ignored. */
  private steeringPointerId: number | null = null;
  private keys = new Set<string>();
  // Drop 8 casting: aim/charge is separated from the entry arc that plays after launch.
  private castStage: CastStage = 'aim';
  private castGestureKind: CastGestureKind = 'none';
  private castGesturePointerId: number | null = null;
  private castPointerAnchorX = 0;
  /** Seconds the cast has been charged this cast. */
  private castHoldSec = 0;
  /** 0..1 charge level used for the entry depth and launch arc. */
  private castChargeRatio = 0;
  /** Continuous lane aim in -1..1 (left..right), clamped to the water on preview. */
  private castAim = 0;
  private castElapsed = 0;
  private castLandingX = 195;
  private castFlightFromX = 195;
  private castFlightCharge = 0;
  private castSplashed = false;
  private castFullAnnounced = false;
  private manualCast = false;
  private autoCastEnabled = false;
  private hapticsEnabled = false;
  // Drop 9 tide: frozen at cast launch, only for non-Endless dives.
  private tideStage: TideStage | null = null;
  private tideEffects: TideDiveEffects | null = null;
  private tideFeatures: DiveTideFeature[] = [];

  private fish: DiveFish[] = [];
  private attached: AttachedFish[] = [];
  private pearls: DivePearl[] = [];
  private hazards: DiveHazard[] = [];
  private particles: DiveParticle[] = [];
  private walls: WallBump[] = [];
  private nextId = 1;
  private pools: DivePool[] = [];

  // Leviathan encounter + endless mode
  private endless = false;
  /** Active weekly mutator effects (Endless only; null for normal casts). */
  private mutatorFx: MutatorEffects | null = null;
  private mutatorId: MutatorId | undefined;
  private fishSpeedMult = 1;
  /** Lantern Dark: lit radius around the hook in px (0 = full visibility). */
  private visionRadiusPx = 0;
  private columnPx = 48 * PX_PER_METER;
  private boss: BossState | null = null;
  private bossDef: LeviathanDef | null = null;
  private bossX = 195;
  private bossOffset = 260;
  private bossPhase = 0;
  private bossFade = 1;
  private bossBanner = 0;

  // Angler progression modifiers for this cast
  private modifiers: DiveModifiers = DEFAULT_DIVE_MODIFIERS;
  private mastery = 0;
  private junkCatches: string[] = [];

  private catches: DiveCatchItem[] = [];
  private catchStreak = 0;
  private nearMissCount = 0;
  private pearlsCollected = 0;
  private discoveredSet = new Set<string>();
  private finished = false;
  private onFinish: (result: DiveResult) => void;

  constructor(onFinish: (result: DiveResult) => void) {
    this.onFinish = onFinish;
  }

  resize(width: number, height: number): void {
    this.width = Math.max(240, width);
    this.height = Math.max(360, height);
    this.hookX = Math.min(this.width - 34, Math.max(34, this.hookX));
    this.targetX = Math.min(this.width - 34, Math.max(34, this.targetX));
  }

  start(
    zoneId: ZoneId,
    save: SaveState,
    modifiers: DiveModifiers = DEFAULT_DIVE_MODIFIERS,
    options: DiveStartOptions = {}
  ): void {
    this.zoneId = zoneId;
    this.phase = 'casting';
    this.time = 0;
    this.phaseTimer = 0;
    this.hitstopTimer = 0;
    this.shakeTimer = 0;
    this.shakeAmp = 0;
    this.flashAlpha = 0;
    this.shieldFlashAlpha = 0;
    this.finished = false;
    this.pointerActive = false;
    this.steeringPointerId = null;
    this.keys.clear();
    this.castStage = 'aim';
    this.castGestureKind = 'none';
    this.castGesturePointerId = null;
    this.castPointerAnchorX = 0;
    this.castHoldSec = 0;
    this.castChargeRatio = 0;
    this.castAim = 0;
    this.castElapsed = 0;
    this.castLandingX = this.width * 0.5;
    this.castFlightFromX = this.width * 0.5;
    this.castFlightCharge = 0;
    this.castSplashed = false;
    this.castFullAnnounced = false;
    this.manualCast = options.manualCast === true;
    this.autoCastEnabled = options.autoCast === true;
    this.hapticsEnabled = options.haptics === true;

    const zone = ZONE_MAP[zoneId];
    this.modifiers = modifiers;
    this.mastery = getZoneMastery(modifiers.effectiveSkill, zone.requiredSkill);
    this.junkCatches = [];
    this.pools = [];
    this.pearlBonusMult = getPlayerLevelPearlBonus(save.level);
    this.endless = modifiers.endless === true;
    // Tide effects apply to regular dives only; Endless keeps its own weekly ruleset.
    this.tideStage = !this.endless && options.tide ? options.tide : null;
    this.tideEffects = this.tideStage ? getTideDiveEffects(zoneId, this.tideStage) : null;
    const mutator = this.endless && modifiers.mutator ? MUTATOR_MAP[modifiers.mutator] : undefined;
    this.mutatorFx = mutator?.effects ?? null;
    this.mutatorId = mutator?.id;
    this.fishSpeedMult = this.mutatorFx?.fishSpeedMult ?? 1;
    this.visionRadiusPx = this.mutatorFx?.visibilityRadius ?? 0;
    if (this.mutatorFx && this.mutatorFx.pearlMult !== 1) {
      this.modifiers = { ...modifiers, pearlMult: modifiers.pearlMult * this.mutatorFx.pearlMult };
    }
    const capacity = getMaxLineDepth(save.upgrades.line) + modifiers.depthBonusMeters;
    this.maxLineDepth = getCastReach(zoneId, capacity, this.endless);
    this.columnPx = Math.max(zone.maxDepthMeters, this.endless ? ENDLESS_LINE_METERS : 0) * PX_PER_METER;
    this.maxLinePx = this.maxLineDepth * PX_PER_METER;
    this.hookCapacity = getHookCapacity(save.upgrades.hook);
    this.steerMult = getSteerMult(save.upgrades.weight);

    // Classic WoW level-gated kit
    this.tugUnlocked = save.level >= TUG_ABILITY.unlockLevel;
    this.tugMaxCooldown = TUG_ABILITY.cooldownSec * (modifiers.tugCooldownMult ?? 1);
    this.tugCooldown = 0;
    this.tugDashTimer = 0;
    this.tugDashDir = 1;
    this.steadyUnlocked = save.level >= STEADY_ABILITY.unlockLevel;
    this.steadyMaxCooldown = STEADY_ABILITY.cooldownSec * (modifiers.steadyCooldownMult ?? 1);
    this.steadyDurationSec = STEADY_DURATION_SEC + (modifiers.steadyDurationBonus ?? 0);
    this.poolsTriggered = 0;
    this.steadyCooldown = 0;
    this.steadyActiveSec = 0;
    this.shieldMax = this.mutatorFx?.shieldsDisabled ? 0 : getIronLeaderCharges(save.level) + modifiers.shieldBonus;
    this.shieldCharges = this.shieldMax;
    this.shieldBlocksUsed = 0;
    this.invulnTimer = 0;
    this.lastMoveDir = 0;
    this.weatherId = options.weatherId ?? getOceanWeather().id;
    this.updraftTimer = 0;
    this.bonusTokens = 0;

    this.hookX = this.width * 0.5;
    this.hookY = -60;
    this.hookVx = 0;
    this.targetX = this.hookX;
    this.cameraY = -SURFACE_SCREEN_Y;
    this.hookCamOffset = 0.34;
    this.maxDepthReached = 0;
    this.reachedBottom = false;
    this.snapReason = '';
    this.brokenHookVy = 0;
    this.brokenHookRot = 0;

    this.fish = [];
    this.attached = [];
    this.pearls = [];
    this.hazards = [];
    this.particles = [];
    this.walls = [];
    this.tideFeatures = [];
    this.catches = [];
    this.catchStreak = 0;
    this.nearMissCount = 0;
    this.pearlsCollected = 0;
    this.discoveredSet = new Set([...Object.keys(save.discoveries), ...Object.keys(save.festivalCatches ?? {})]);

    // Leviathan: 18% chance (or forced), never in the Endless Deep Dive.
    this.bossDef = null;
    this.boss = null;
    this.bossFade = 1;
    this.bossBanner = 0;
    this.bossOffset = 260;
    this.bossX = this.width * 0.5;
    if (rollBoss(options.forceBoss === true, this.endless, Math.random, modifiers.bossChanceBonus ?? 0)) {
      this.bossDef = getLeviathanForZone(zoneId);
      if (this.bossDef) this.boss = createBossState();
    }

    this.generateWaterColumn();
    audio.playDiveStart();
  }

  /** Pure-ish snapshot of the casting gesture for HUD/tests. */
  getCastPreview(): CastPreview {
    return getCastPreview(this.width, this.castChargeRatio, this.castAim);
  }

  getLiveStats(): DiveLiveStats {
    const cast = this.getCastPreview();
    return {
      zoneId: this.zoneId,
      phase: this.phase,
      castStage: this.castStage,
      castGesture: this.castGestureKind,
      castCharge: cast.chargeRatio,
      castAim: cast.aim,
      castLane: cast.lane,
      castLandingX: cast.landingX,
      castEntryDepthMeters: cast.entryDepthMeters,
      castFull: cast.full,
      tideStage: this.tideStage,
      depth: this.phase === 'casting' && this.castStage === 'aim' ? 0 : Math.max(0, Math.round(this.hookY / PX_PER_METER)),
      maxLineDepth: this.maxLineDepth,
      pearls: this.pearlsCollected,
      catches: this.catches.length,
      hookCapacity: this.hookCapacity,
      shieldCharges: this.shieldCharges,
      shieldMax: this.shieldMax,
      tugCooldown: Math.max(0, this.tugCooldown),
      tugMaxCooldown: this.tugMaxCooldown,
      tugUnlocked: this.tugUnlocked,
      steadyCooldown: Math.max(0, this.steadyCooldown),
      steadyMaxCooldown: this.steadyMaxCooldown,
      steadyActiveSec: Math.max(0, this.steadyActiveSec),
      steadyUnlocked: this.steadyUnlocked,
      bossName: this.boss && this.bossDef && this.boss.phase !== 'lurking' && this.boss.phase !== 'escaped'
        ? this.bossDef.name
        : null,
      bossStrikes: this.boss?.strikes ?? 0,
      bossRounds: this.boss?.round ?? 0,
      bossTelegraphSec: this.boss && isBossTelegraph(this.boss) ? Math.max(0, this.boss.timer) : 0,
      blessedDive: !!this.modifiers.blessedCast
    };
  }

  /** Queue a render-only screen shake (amplitude capped at 4px). */
  private addShake(duration: number, amp: number): void {
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeAmp = Math.min(4, Math.max(this.shakeAmp, amp));
  }

  triggerTug(): void {
    // A live leviathan telegraph is always parried by Tug: no unlock, cooldown or cost applies.
    if (this.boss && isBossTelegraph(this.boss) && this.phase === 'reeling') {
      this.applyBossStep(parryBoss(this.boss));
      return;
    }
    if (!this.tugUnlocked || this.tugCooldown > 0) return;
    if (this.phase !== 'descending' && this.phase !== 'reeling') return;

    let dir: -1 | 1 = 1;
    const dxToTarget = this.targetX - this.hookX;
    if (Math.abs(dxToTarget) > 8) {
      dir = dxToTarget >= 0 ? 1 : -1;
    } else if (this.lastMoveDir !== 0) {
      dir = this.lastMoveDir;
    } else {
      // No target or facing — snap away from the nearest hazard!
      let nearestHz: DiveHazard | null = null;
      let nearestDist = Infinity;
      for (const hz of this.hazards) {
        const d = Math.hypot(hz.x - this.hookX, hz.y - this.hookY);
        if (hz.kind === 'plume' && getPlumeStage(hz.phase) !== 'erupting') continue;
        if (d < nearestDist) {
          nearestDist = d;
          nearestHz = hz;
        }
      }
      if (nearestHz) {
        dir = nearestHz.x <= this.hookX ? 1 : -1;
      } else {
        dir = this.hookX <= this.width * 0.5 ? 1 : -1;
      }
    }

    this.tugCooldown = this.tugMaxCooldown;
    this.tugDashTimer = 0.22;
    this.tugDashDir = dir;
    this.lastMoveDir = dir;
    const dashTarget = Math.min(this.width - 28, Math.max(28, this.hookX + dir * 108));
    this.targetX = dashTarget;
    this.hookVx = dir * 640;
    this.addShake(0.09, 1.6);

    audio.playAbility();
    this.particles.push({
      x: this.hookX,
      y: this.hookY,
      vx: 0,
      vy: 0,
      size: 10,
      color: '#b8f7ff',
      alpha: 0.9,
      life: 0.34,
      maxLife: 0.34,
      kind: 'ring'
    });
    for (let i = 0; i < 8; i++) {
      this.particles.push({
        x: this.hookX - dir * (4 + Math.random() * 14),
        y: this.hookY + (Math.random() - 0.5) * 18,
        vx: -dir * (70 + Math.random() * 110),
        vy: -20 + (Math.random() - 0.5) * 50,
        size: 2.4 + Math.random() * 3.2,
        color: '#dffeff',
        alpha: 0.85,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        kind: 'bubble'
      });
    }
    this.spawnText(this.hookX, this.hookY - 20, 'QUICK TUG!', '#a6f8ff');
  }

  triggerSteady(): void {
    if (!this.steadyUnlocked || this.steadyCooldown > 0) return;
    if (this.phase !== 'descending' && this.phase !== 'reeling') return;

    this.steadyActiveSec = this.steadyDurationSec;
    this.steadyCooldown = this.steadyMaxCooldown;
    audio.playAbility();
    this.particles.push({
      x: this.hookX,
      y: this.hookY,
      vx: 0,
      vy: 0,
      size: 16,
      color: '#7ef3ff',
      alpha: 0.9,
      life: 0.5,
      maxLife: 0.5,
      kind: 'ring'
    });
    this.spawnBurst(this.hookX, this.hookY, '#99f7ff', 10);
    this.spawnText(this.hookX, this.hookY - 22, 'STEADY LINE!', '#85f3ff');
  }

  reelNow(): void {
    if (this.phase === 'descending') {
      this.beginReeling(false);
    }
  }

  private clampPointerX(x: number): number {
    return Math.min(this.width - 30, Math.max(30, x));
  }

  handlePointerDown(x: number, pointerId: number = 0): void {
    // Aiming/charging owns the primary pointer; extra fingers are ignored.
    // Legacy callers that did not opt into manualCast keep the old steering-only cast.
    if (this.phase === 'casting' && this.castStage === 'aim' && this.manualCast) {
      if (this.castGestureKind === 'pointer') return;
      this.cancelCastGesture(); // switching from keyboard/auto to a touch gesture
      this.castGestureKind = 'pointer';
      this.castGesturePointerId = pointerId;
      this.castPointerAnchorX = x;
      this.pointerActive = true;
      this.steeringPointerId = pointerId;
      this.targetX = this.clampPointerX(x);
      return;
    }
    if (this.pointerActive) return;
    this.pointerActive = true;
    this.steeringPointerId = pointerId;
    this.targetX = this.clampPointerX(x);
  }

  handlePointerMove(x: number, pointerId: number = 0): void {
    if (this.phase === 'casting' && this.castStage === 'aim' && this.castGestureKind === 'pointer') {
      if (pointerId !== this.castGesturePointerId) return;
      this.castAim = getCastAimFromDrag(x - this.castPointerAnchorX, this.width);
      return;
    }
    if (!this.pointerActive) return;
    if (this.steeringPointerId !== null && pointerId !== this.steeringPointerId) return;
    this.targetX = this.clampPointerX(x);
  }

  handlePointerUp(pointerId: number = 0): void {
    if (this.phase === 'casting' && this.castStage === 'aim' && this.castGestureKind === 'pointer') {
      if (pointerId !== this.castGesturePointerId) return;
      this.launchCast('pointer', false);
      return;
    }
    if (!this.pointerActive) return;
    if (this.steeringPointerId !== null && pointerId !== this.steeringPointerId) return;
    this.pointerActive = false;
    this.steeringPointerId = null;
  }

  /** Pointer loss / blur: cancel the unlaunched gesture cleanly without spending or launching. */
  handlePointerCancel(pointerId: number = 0): void {
    if (this.phase === 'casting' && this.castStage === 'aim' && this.castGestureKind === 'pointer') {
      if (this.castGesturePointerId !== pointerId) return; // extra finger lift never cancels the cast
      this.cancelCastGesture();
      return;
    }
    if (this.pointerActive && (this.steeringPointerId === null || this.steeringPointerId === pointerId)) {
      this.pointerActive = false;
      this.steeringPointerId = null;
    }
  }

  /** Window blur / tab hide: drop held keys and pointers, cancelling an unlaunched cast gesture. */
  cancelInput(): void {
    this.keys.clear();
    this.pointerActive = false;
    this.steeringPointerId = null;
    this.cancelCastGesture();
  }

  /** Cancel any in-progress aim/charge gesture (pointer, keyboard or auto) without launching. */
  cancelCastGesture(): void {
    if (this.phase !== 'casting' || this.castStage !== 'aim') return;
    this.castGestureKind = 'none';
    this.castGesturePointerId = null;
    this.castHoldSec = 0;
    this.castChargeRatio = 0;
    this.castAim = 0;
    this.castFullAnnounced = false;
    this.pointerActive = false;
    this.steeringPointerId = null;
    this.hookX = this.width * 0.5;
    this.hookY = -60;
  }

  private launchCast(source: CastGestureKind, keepPointerHeld: boolean): void {
    if (this.phase !== 'casting' || this.castStage !== 'aim') return;
    const charge = this.castChargeRatio;
    const landingX = getCastLandingX(this.width, this.castAim);
    const heldPointerId = keepPointerHeld
      ? source === 'pointer'
        ? this.castGesturePointerId
        : this.steeringPointerId
      : null;
    this.castFlightCharge = charge;
    this.castLandingX = landingX;
    this.castFlightFromX = Math.min(this.width - 16, Math.max(16, this.width * 0.5));
    this.castStage = 'flight';
    this.phaseTimer = CAST_ENTRY_SEC;
    this.castSplashed = false;
    this.castGestureKind = 'none';
    this.castGesturePointerId = null;
    this.pointerActive = keepPointerHeld;
    this.steeringPointerId = heldPointerId;
    // Keep steering centred on the chosen landing lane after launch.
    this.targetX = landingX;
    this.hookVx = 0;
    this.hookX = this.castFlightFromX;
    this.hookY = getCastEntryY(0, charge);
    this.cameraY = -SURFACE_SCREEN_Y;
  }

  handleKeyDown(key: string): void {
    const lower = key.toLowerCase();
    const isFresh = !this.keys.has(lower);
    this.keys.add(lower);
    const aiming = this.phase === 'casting' && this.castStage === 'aim' && this.manualCast;
    // Each arrow press/repeat nudges the landing marker by one lane half-step.
    if ((lower === 'arrowleft' || lower === 'arrowright') && aiming && this.castGestureKind !== 'pointer') {
      this.castAim = applyKeyboardAim(this.castAim, lower === 'arrowleft' ? -1 : 1, 0.5);
    }
    if (!isFresh) return;
    if (key === ' ') {
      if (aiming) {
        if (this.castGestureKind === 'pointer') return; // active touch gesture owns the cast
        if (this.castGestureKind !== 'keyboard') {
          // Start charging without discarding the lane chosen with the arrow keys.
          this.castHoldSec = 0;
          this.castChargeRatio = 0;
          this.castFullAnnounced = false;
          this.pointerActive = false;
          this.steeringPointerId = null;
        }
        this.castGestureKind = 'keyboard';
        this.castGesturePointerId = null;
      } else {
        this.triggerTug();
      }
    } else if (lower === 'e' || lower === 'q') {
      this.triggerSteady();
    }
  }

  handleKeyUp(key: string): void {
    const lower = key.toLowerCase();
    this.keys.delete(lower);
    if (
      key === ' ' &&
      this.manualCast &&
      this.phase === 'casting' &&
      this.castStage === 'aim' &&
      this.castGestureKind === 'keyboard'
    ) {
      this.launchCast('keyboard', false);
    }
  }

  private pickSpeciesForDepth(
    zoneDepthFrac: number,
    extraShift = 0,
    onlyRarities?: Rarity[]
  ): FishSpecies | null {
    let list = getZoneSpecies(this.zoneId).filter((s) => zoneDepthFrac >= s.diveDepthMin);
    if (onlyRarities) {
      const filtered = list.filter((s) => onlyRarities.includes(s.rarity));
      if (filtered.length > 0) list = filtered;
    }
    if (list.length === 0) return null;

    const weights = applyLuckShift(
      {
        common: Math.max(26, RARITY_META.common.weight - zoneDepthFrac * 26),
        uncommon: RARITY_META.uncommon.weight + zoneDepthFrac * 10,
        rare: RARITY_META.rare.weight + zoneDepthFrac * 12,
        mythic: RARITY_META.mythic.weight + zoneDepthFrac * 6
      },
      this.mastery + this.modifiers.luckLevels + extraShift
    );

    let total = 0;
    const pool = list.map((s) => {
      // Tide boosts only increase selected species' shares; baseline species stay in the pool.
      const tideMult = this.tideEffects?.speciesWeights[s.id] ?? 1;
      const w = weights[s.rarity] * tideMult;
      total += w;
      return { s, w };
    });
    let r = Math.random() * total;
    for (const item of pool) {
      r -= item.w;
      if (r <= 0) return item.s;
    }
    return list[0];
  }

  private generateWaterColumn(): void {
    const zone = ZONE_MAP[this.zoneId];
    const maxGeneratePx = this.columnPx;
    const zonePx = zone.maxDepthMeters * PX_PER_METER;
    const safeTopPx = 4.2 * PX_PER_METER; // Grace stretch near surface (hazards use HAZARD_GRACE_METERS)
    const step = 126;

    for (let y = safeTopPx; y < maxGeneratePx + 180; y += step) {
      const bandFrac = Math.min(1, y / zonePx);
      const ramp = Math.min(1, y / maxGeneratePx);

      // Decorative canyon walls
      this.walls.push({
        side: 'left',
        y: y + Math.random() * 28,
        w: 20 + Math.random() * 34,
        h: 76 + Math.random() * 68,
        hue: Math.random()
      });
      this.walls.push({
        side: 'right',
        y: y + Math.random() * 28,
        w: 20 + Math.random() * 34,
        h: 76 + Math.random() * 68,
        hue: Math.random()
      });

      // Scarce, meaningful fish spawns (usually 0–1 per band, never a crowded soup!)
      const fishChance = 0.72;
      if (Math.random() < fishChance && y <= maxGeneratePx) this.spawnBandFish(y, bandFrac);
      // Shoal Season: an extra roll per band (only consumed when the mutator is active).
      const extraFish = this.mutatorFx ? fishChance * (this.mutatorFx.fishChanceMult - 1) : 0;
      if (extraFish > 0 && Math.random() < extraFish && y <= maxGeneratePx) this.spawnBandFish(y, bandFrac);

      // Scattered pearls along the column
      if (Math.random() < 0.42 && y <= maxGeneratePx) {
        const golden = Math.random() < 0.14 + bandFrac * 0.22;
        const val = Math.max(2, Math.round((golden ? 8 : 3) * zone.pearlMultiplier));
        this.pearls.push({
          id: this.nextId++,
          kind: golden ? 'gold_pearl' : 'pearl',
          x: 52 + Math.random() * Math.max(80, this.width - 104),
          y: y + (Math.random() - 0.5) * 52,
          value: val,
          phase: Math.random() * Math.PI * 2,
          radius: golden ? 10 : 8
        });
      }

      // Fair, high-contrast line-snapping hazards!
      const endlessRamp = this.endless ? 1 + ramp * 0.5 : 1;
      const hazChance = Math.min(
        0.9,
        zone.hazardDensity * (0.65 + bandFrac * 0.45) * endlessRamp * (this.mutatorFx?.hazardChanceMult ?? 1)
      );
      if (y > HAZARD_GRACE_METERS * PX_PER_METER && Math.random() < hazChance && y <= maxGeneratePx) {
        const hx = 62 + Math.random() * Math.max(80, this.width - 124);
        this.spawnHazard(hx, y + (Math.random() - 0.5) * 44);
        // Endless: hazards thicken with depth (a second hazard in the same band).
        if (this.endless && ramp > 0.3 && Math.random() < (ramp - 0.3) * 0.7) {
          const hx2 = 62 + Math.random() * Math.max(80, this.width - 124);
          this.spawnHazard(hx2, y + 40 + (Math.random() - 0.5) * 44);
        }
      }
    }

    this.generatePools();
    this.generateTideFeatures();

    // Guarantee enticing deeper silhouettes just below MAX LINE when line hasn't mastered this zone!
    if (this.maxLineDepth < zone.maxDepthMeters) {
      const deeperPool = getZoneSpecies(this.zoneId)
        .slice()
        .sort((a, b) => b.diveDepthMin - a.diveDepthMin);
      const teaseOffsets = [56, 124, 194];
      for (let i = 0; i < teaseOffsets.length; i++) {
        const ty = this.maxLinePx + teaseOffsets[i];
        if (ty >= maxGeneratePx) break;
        const sp = deeperPool[Math.min(deeperPool.length - 1, i)];
        if (!sp) continue;
        const facing: 1 | -1 = i % 2 === 0 ? 1 : -1;
        this.fish.push({
          id: this.nextId++,
          species: sp,
          sizeFactor: Math.round((0.96 + (2 - i) * 0.08) * 100) / 100,
          x: 64 + Math.random() * Math.max(80, this.width - 128),
          y: ty,
          vx: facing * (34 + Math.random() * 24) * sp.speed * this.fishSpeedMult,
          facing,
          phase: Math.random() * Math.PI * 2,
          isNew: !this.discoveredSet.has(sp.id),
          shimmerPhase: Math.random() * Math.PI * 2,
          bounceCooldown: 0
        });
      }
    }
  }

  private spawnBandFish(y: number, bandFrac: number): void {
    const sp = this.pickSpeciesForDepth(bandFrac);
    if (!sp) return;
    const facing: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const sizeFactor = this.rollSizeFactor();
    const x = 48 + Math.random() * Math.max(80, this.width - 96);
    const isNew = !this.discoveredSet.has(sp.id);
    this.fish.push({
      id: this.nextId++,
      species: sp,
      sizeFactor,
      x,
      y: y + (Math.random() - 0.5) * 48,
      vx: facing * (46 + Math.random() * 38) * sp.speed * this.fishSpeedMult,
      facing,
      phase: Math.random() * Math.PI * 2,
      isNew,
      shimmerPhase: Math.random() * Math.PI * 2,
      bounceCooldown: 0
    });
  }

  private spawnHazard(x: number, rawY: number, fromPool = false): void {
    const zone = ZONE_MAP[this.zoneId];
    const y = Math.max(rawY, MIN_HAZARD_Y);
    let kind: DiveHazard['kind'] = 'jelly';
    if (zone.hazardType === 'eel') {
      const roll = Math.random();
      kind = roll < 0.46 ? 'eel' : roll < 0.64 ? 'barracuda' : roll < 0.82 ? 'urchin' : 'jelly';
    } else if (zone.hazardType === 'urchin') {
      kind = Math.random() < 0.72 ? 'urchin' : 'jelly';
    } else if (zone.hazardType === 'jelly_shark') {
      kind = Math.random() < 0.46 ? 'barracuda' : Math.random() < 0.55 ? 'urchin' : 'jelly';
    } else if (zone.hazardType === 'deep_mix') {
      const roll = Math.random();
      kind = roll < 0.38 ? 'barracuda' : roll < 0.66 ? 'urchin' : roll < 0.88 ? 'jelly' : 'eel';
    }
    if (zone.hazardType === 'plume') {
      const roll = Math.random();
      kind = roll < 0.46 ? 'plume' : roll < 0.72 ? 'eel' : roll < 0.88 ? 'barracuda' : 'urchin';
    }
    // Endless: electric eels join the mix deep below the trench floor.
    if (this.endless && y > 280 * PX_PER_METER && Math.random() < 0.3) kind = 'eel';
    // Endless: thermal plumes vent from the deep abyss floor.
    if (this.endless && y > 350 * PX_PER_METER && Math.random() < 0.25) kind = 'plume';
    // Cap simultaneous patrollers: an over-crowded lane is skipped (cursed pools keep their danger as an urchin).
    if (kind === 'eel' || kind === 'barracuda') {
      const windowPx = MOVING_HAZARD_WINDOW_METERS * PX_PER_METER;
      let nearby = 0;
      for (const h of this.hazards) {
        if ((h.kind === 'eel' || h.kind === 'barracuda') && Math.abs(h.y - y) <= windowPx) nearby++;
      }
      if (nearby >= MAX_MOVING_HAZARDS_PER_WINDOW) {
        if (!fromPool) return;
        kind = 'urchin';
      }
    }
    const speedMult = getHazardPatrolSpeedMult(y / PX_PER_METER) * (this.mutatorFx?.hazardSpeedMult ?? 1);
    const facing: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    this.hazards.push({
      id: this.nextId++,
      kind,
      x,
      baseX: x,
      y,
      vx:
        kind === 'eel'
          ? facing * (140 + Math.random() * 50) * speedMult
          : kind === 'barracuda'
            ? facing * (95 + Math.random() * 45) * speedMult
            : 0,
      facing,
      phase: Math.random() * Math.PI * 2,
      radius:
        kind === 'plume' ? 22 : kind === 'eel' ? 13 : kind === 'barracuda' ? 16 : kind === 'urchin' ? 18 : 17,
      speed:
        kind === 'plume'
          ? 0.72
          : kind === 'eel'
            ? 1.7
            : kind === 'barracuda'
              ? 1.3
              : kind === 'jelly'
                ? 1.0
                : 0.6
    });
  }

  private rollSizeFactor(): number {
    const bonus = this.modifiers.sizeBonus ?? 0;
    return Math.round(Math.min(1.35, 0.88 + Math.random() * 0.34 + bonus) * 100) / 100;
  }

  private spawnFishAt(sp: FishSpecies, x: number, y: number): void {
    const facing: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    this.fish.push({
      id: this.nextId++,
      species: sp,
      sizeFactor: this.rollSizeFactor(),
      x: Math.min(this.width - 48, Math.max(48, x)),
      y: Math.min(this.maxLinePx - 12, Math.max(4.5 * PX_PER_METER, y)),
      vx: facing * (46 + Math.random() * 38) * sp.speed * this.fishSpeedMult,
      facing,
      phase: Math.random() * Math.PI * 2,
      isNew: !this.discoveredSet.has(sp.id),
      shimmerPhase: Math.random() * Math.PI * 2,
      bounceCooldown: 0
    });
  }

  /** 1-2 interactive pools per dive, placed at reachable depths without overlapping. */
  private generatePools(): void {
    const count =
      ((Math.random() < 0.5 ? 1 : 2) + Math.max(0, Math.floor(this.modifiers.poolBonus ?? 0))) *
      Math.max(1, Math.round(this.mutatorFx?.poolCountMult ?? 1));
    const radius = 36;
    const minY = this.maxLinePx * 0.15;
    const maxY = this.maxLinePx * 0.95;
    if (maxY - minY < 60) return;
    // Reserve the full hazard spread before rolling so short lines still get other pools.
    const cursedMin = Math.max(minY, MIN_HAZARD_Y + CURSED_HAZARD_SPREAD);
    const cursedMax = Math.min(maxY, this.maxLinePx - CURSED_HAZARD_SPREAD);
    const fitsCurse = cursedMin < cursedMax && this.width >= 2 * (CURSED_SIDE_GAP + CURSED_WALL_MARGIN);
    const kinds = DIVE_POOL_KINDS.filter(k => k !== 'cursed_pool' || fitsCurse);
    for (let n = 0; n < count; n++) {
      let total = 0;
      for (const k of kinds) total += POOL_META[k].weight;
      let r = Math.random() * total;
      let kind: PoolKind = kinds[0];
      for (const k of kinds) {
        r -= POOL_META[k].weight;
        if (r <= 0) {
          kind = k;
          break;
        }
      }
      const top = kind === 'cursed_pool' ? cursedMin : minY;
      const bottom = kind === 'cursed_pool' ? cursedMax : maxY;
      for (let attempt = 0; attempt < 24; attempt++) {
        const x = 72 + Math.random() * Math.max(40, this.width - 144);
        const y = top + Math.random() * (bottom - top);
        const clearOfPools = this.pools.every((p) => Math.hypot(p.x - x, p.y - y) > 170);
        const clearOfHazards = this.hazards.every((h) => Math.hypot(h.x - x, h.y - y) > h.radius + radius + 24);
        if (!clearOfPools || !clearOfHazards) continue;
        this.pools.push({ id: this.nextId++, kind, x, y, radius, phase: Math.random() * Math.PI * 2 });
        break;
      }
    }
  }

  /** Drop 9: one temporary side pool (high water) or exposed cache (low water) per tidal dive. */
  private generateTideFeatures(): void {
    const fx = this.tideEffects;
    if (!fx || !fx.feature || this.endless) return;
    const zone = ZONE_MAP[this.zoneId];
    const radius = 30;
    const maxY = Math.min(zone.maxDepthMeters * PX_PER_METER - 36, this.maxLinePx - 42);
    const minY = Math.max(4.6 * PX_PER_METER, Math.min(maxY, this.maxLinePx * 0.45));
    if (!(maxY > minY)) return;
    const baseY = minY + (maxY - minY) * 0.55;
    const onLeft = TIDE_ZONE_SIDE[this.zoneId] === -1;
    const sideX = onLeft
      ? Math.max(radius + 14, Math.min(this.width * 0.24, this.width - radius - 14))
      : Math.min(this.width - radius - 14, Math.max(this.width * 0.76, radius + 14));
    let chosenY = baseY;
    for (const offset of [0, -36, 36, -70, 70]) {
      const y = Math.min(maxY, Math.max(minY, baseY + offset));
      const blocked = this.hazards.some((h) => Math.hypot(h.x - sideX, h.y - y) < h.radius + radius + 30);
      const nearPool = this.pools.some((p) => Math.hypot(p.x - sideX, p.y - y) < p.radius + radius + 26);
      if (!blocked && !nearPool) {
        chosenY = y;
        break;
      }
    }
    this.tideFeatures.push({
      id: this.nextId++,
      kind: fx.feature,
      x: sideX,
      y: chosenY,
      radius,
      phase: Math.random() * Math.PI * 2,
      label: fx.featureLabel ?? (fx.feature === 'side_pool' ? 'High-tide side pool' : 'Low-tide cache')
    });
  }

  private consumeTideFeature(feature: DiveTideFeature): void {
    const fx = this.tideEffects;
    if (!fx) return;
    const zone = ZONE_MAP[this.zoneId];
    const frac = Math.min(1, feature.y / (zone.maxDepthMeters * PX_PER_METER));
    if (feature.kind === 'side_pool') {
      const count = 2;
      let speciesName = '';
      for (let i = 0; i < count; i++) {
        const sp = this.pickSpeciesForDepth(frac, 1);
        if (!sp) continue;
        if (i === 0) speciesName = sp.name;
        const side = i === 0 ? -1 : 1;
        const sx = Math.min(this.width - 46, Math.max(46, feature.x + side * (34 + Math.random() * 22)));
        const sy = Math.min(this.maxLinePx - 12, Math.max(3.4 * PX_PER_METER, feature.y + (Math.random() - 0.35) * 70));
        this.spawnFishAt(sp, sx, sy);
      }
      audio.playBubble(1.5);
      this.spawnBurst(feature.x, feature.y, '#6fd6ff', 16);
      this.spawnRipple(feature.x, feature.y, '#d8f6ff', 12, 0.45);
      this.spawnText(
        feature.x,
        feature.y - 22,
        `${feature.label}!${speciesName ? ` ${speciesName} shoal` : ' Shoal stirs'}`,
        '#8fe6ff'
      );
    } else {
      const base = 8 + Math.floor(Math.random() * 5);
      const gained = Math.max(
        4,
        Math.round(base * zone.pearlMultiplier * this.pearlBonusMult * this.modifiers.pearlMult)
      );
      this.pearlsCollected += gained;
      audio.playPearl(4);
      this.spawnBurst(feature.x, feature.y, '#ffd37a', 14);
      this.spawnRipple(feature.x, feature.y, '#fff1c2', 12, 0.45);
      this.spawnText(feature.x, feature.y - 22, `Low-tide cache! +${gained}`, '#ffd37a');
    }
  }

  private consumePool(pool: DivePool): void {
    const zone = ZONE_MAP[this.zoneId];
    const frac = Math.min(1, pool.y / (zone.maxDepthMeters * PX_PER_METER));
    const meta = POOL_META[pool.kind];
    this.spawnBurst(pool.x, pool.y, meta.color, 14);
    this.particles.push({
      x: pool.x,
      y: pool.y,
      vx: 0,
      vy: 0,
      size: 16,
      color: meta.color,
      alpha: 0.9,
      life: 0.5,
      maxLife: 0.5,
      kind: 'ring'
    });
    // Crisp radial ripple on pool trigger.
    this.spawnRipple(pool.x, pool.y, '#ffffff', 10, 0.4);
    this.poolsTriggered += 1;
    audio.playBubble(1.3);
    const side = (): number => (Math.random() < 0.5 ? -1 : 1);

    if (pool.kind === 'bait_ball') {
      const n = 2 + (Math.random() < 0.5 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const sp = this.pickSpeciesForDepth(frac, 0, ['common', 'uncommon']);
        if (sp) this.spawnFishAt(sp, pool.x + side() * (70 + Math.random() * 70), pool.y + (Math.random() - 0.3) * 90);
      }
      this.spawnText(pool.x, pool.y - 22, 'Bait ball! Fish scatter in', meta.color);
    } else if (pool.kind === 'glowing_shoal') {
      const n = 1 + (Math.random() < 0.5 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const sp = this.pickSpeciesForDepth(frac, 2);
        if (sp) this.spawnFishAt(sp, pool.x + side() * (70 + Math.random() * 70), pool.y + 20 + Math.random() * 70);
      }
      // Lift a couple of nearby deeper fish toward better rarities
      const deeper = this.fish
        .filter((f) => f.y > pool.y + 40 && f.y < pool.y + 420)
        .sort((a, b) => a.y - b.y)
        .slice(0, 2);
      for (const f of deeper) {
        const sp = this.pickSpeciesForDepth(Math.min(1, f.y / (zone.maxDepthMeters * PX_PER_METER)), 2);
        if (sp && RARITY_ORDER[sp.rarity] > RARITY_ORDER[f.species.rarity]) {
          f.species = sp;
          f.isNew = !this.discoveredSet.has(sp.id);
        }
      }
      this.spawnText(pool.x, pool.y - 22, 'Glowing shoal! Better fish below', meta.color);
    } else if (pool.kind === 'sunken_cache') {
      const base = 4 + Math.floor(Math.random() * 5);
      const gained = Math.max(
        1,
        Math.round(base * zone.pearlMultiplier * this.pearlBonusMult * this.modifiers.pearlMult)
      );
      this.pearlsCollected += gained;
      audio.playPearl(4);
      this.spawnBurst(pool.x, pool.y, '#ffe37a', 10);
      this.spawnText(pool.x, pool.y - 22, `Sunken cache! +${gained}`, '#ffe37a');
    } else if (pool.kind === 'cursed_pool') {
      const sp = this.pickSpeciesForDepth(1, 5, ['mythic']) ?? this.pickSpeciesForDepth(1, 5, ['rare']);
      if (sp) this.spawnFishAt(sp, pool.x + side() * (80 + Math.random() * 40), pool.y + 30 + Math.random() * 40);
      // Never clamp a side spawn back onto the hook near a wall.
      const directions = [-1, 1].filter(dir => {
        const x = pool.x + dir * CURSED_SIDE_GAP;
        return x >= CURSED_WALL_MARGIN && x <= this.width - CURSED_WALL_MARGIN;
      });
      if (Math.random() < 0.5) directions.reverse();
      const count = Math.min(directions.length, Math.random() < 0.5 ? 2 : 1);
      for (const dir of directions.slice(0, count)) {
        const target = pool.x + dir * (CURSED_SIDE_GAP + Math.random() * 60);
        const hx = Math.min(this.width - CURSED_WALL_MARGIN, Math.max(CURSED_WALL_MARGIN, target));
        this.spawnHazard(hx, pool.y + (Math.random() * 2 - 1) * CURSED_HAZARD_SPREAD, true);
      }
      this.spawnText(pool.x, pool.y - 22, 'Cursed pool! Danger and a rare fish', meta.color);
    } else if (pool.kind === 'thermal_updraft') {
      this.updraftTimer = 2.6;
      this.invulnTimer = Math.max(this.invulnTimer, 0.65);
      let depthGained = 0;
      // Endless lines already start at their cap, so the depth bonus is skipped there (speed-only).
      if (this.phase === 'descending' && !this.endless) {
        const capDepth = zone.maxDepthMeters;
        const prevDepth = this.maxLineDepth;
        this.maxLineDepth = Math.min(capDepth, this.maxLineDepth + 6);
        depthGained = this.maxLineDepth - prevDepth;
        this.maxLinePx = Math.min(this.columnPx, this.maxLineDepth * PX_PER_METER);
      }
      for (let i = 0; i < 12; i++) {
        this.particles.push({
          x: pool.x + (Math.random() - 0.5) * 44,
          y: pool.y + (Math.random() - 0.5) * 28,
          vx: (Math.random() - 0.5) * 24,
          vy: -75 - Math.random() * 75,
          size: 2.5 + Math.random() * 3.5,
          color: i % 2 === 0 ? '#ffb570' : '#9ff5ff',
          alpha: 0.85,
          life: 0.75 + Math.random() * 0.45,
          maxLife: 1.2,
          kind: 'bubble'
        });
      }
      this.spawnText(
        pool.x,
        pool.y - 22,
        depthGained > 0 ? 'Updraft surge! Speed & +depth' : 'Updraft surge! Speed boost',
        meta.color
      );
    } else if (pool.kind === 'pearl_geyser') {
      const minPearlY = 3 * PX_PER_METER;
      const maxPearlY = Math.max(minPearlY, this.maxLinePx - 16);
      const fanOffsets = [
        { dx: -72, dy: -56, golden: false },
        { dx: -36, dy: -82, golden: false },
        { dx: 0, dy: -94, golden: true },
        { dx: 36, dy: -82, golden: false },
        { dx: 72, dy: -56, golden: false }
      ];
      for (const off of fanOffsets) {
        const px = Math.min(this.width - 44, Math.max(44, pool.x + off.dx + (Math.random() - 0.5) * 14));
        const py = Math.min(maxPearlY, Math.max(minPearlY, pool.y + off.dy + (Math.random() - 0.5) * 14));
        const val = Math.max(2, Math.round((off.golden ? 8 : 3) * zone.pearlMultiplier));
        this.pearls.push({
          id: this.nextId++,
          kind: off.golden ? 'gold_pearl' : 'pearl',
          x: px,
          y: py,
          value: val,
          phase: Math.random() * Math.PI * 2,
          radius: off.golden ? 10 : 8
        });
      }
      const instant = Math.max(2, Math.round(2 * zone.pearlMultiplier * this.pearlBonusMult * this.modifiers.pearlMult));
      this.pearlsCollected += instant;
      audio.playPearl(3);
      this.spawnBurst(pool.x, pool.y, '#6cf0d8', 14);
      this.spawnText(pool.x, pool.y - 22, 'Pearl geyser! Grab the pearls', meta.color);
    } else if (pool.kind === 'sunken_reliquary') {
      const junk = rollJunk();
      this.junkCatches.push(junk.id);
      this.bonusTokens += 1;
      let upgraded = false;
      const deeper = this.fish
        .filter((f) => f.y > pool.y + 30 && f.y < pool.y + 420)
        .sort((a, b) => a.y - b.y);
      for (const f of deeper) {
        const sp = this.pickSpeciesForDepth(Math.min(1, f.y / (zone.maxDepthMeters * PX_PER_METER)), 3);
        if (sp && RARITY_ORDER[sp.rarity] > RARITY_ORDER[f.species.rarity]) {
          f.species = sp;
          f.isNew = !this.discoveredSet.has(sp.id);
          upgraded = true;
          break;
        }
      }
      if (!upgraded) {
        this.pearlsCollected += Math.max(
          3,
          Math.round(3 * zone.pearlMultiplier * this.pearlBonusMult * this.modifiers.pearlMult)
        );
      }
      audio.playPearl(4);
      this.spawnBurst(pool.x, pool.y, '#f7c8ff', 16);
      this.spawnText(pool.x, pool.y - 22, 'Reliquary! +Relic & +1 Token', meta.color);
    }
  }

  private beginReeling(reachedBottom: boolean): void {
    if (this.phase !== 'descending') return;
    this.phase = 'reeling';
    this.reachedBottom = this.reachedBottom || reachedBottom;
    this.addShake(0.14, 2);
    audio.playReelFlip();
    if (reachedBottom) {
      this.spawnText(this.hookX, this.hookY - 18, 'MAX LINE!', '#ffe37a');
    } else {
      this.spawnText(this.hookX, this.hookY - 18, 'REELING!', '#8ff7ff');
    }
  }

  private triggerLineSnap(reason: string): void {
    if (this.phase === 'snapped' || this.phase === 'surfaced') return;
    this.phase = 'snapped';
    this.phaseTimer = 0.9;
    this.snapReason = reason;
    this.snapLineTipY = this.hookY - 10;
    this.brokenHookVy = -70;
    this.addShake(0.42, 4);
    this.flashAlpha = 0.6;
    audio.playLineSnap();
    // The fight is over: stop the telegraph banner and boss bar.
    if (this.boss && isBossActive(this.boss)) this.boss.phase = 'escaped';

    this.spawnBurst(this.hookX, this.hookY, '#ff8599', 16);
    this.spawnText(this.hookX, this.hookY - 22, 'LINE SNAPPED!', '#ff96a8');
  }

  private attachFish(source: DiveFish): void {
    const f = { ...source };
    let namedRare = false;
    const rare = RARE_BY_ZONE[this.zoneId];
    if (rare && Math.random() < Math.min(0.05, getNamedRareChance(this.mastery) + (this.modifiers.namedRareBonus ?? 0))) {
      namedRare = true;
      f.species = rare;
      f.sizeFactor = Math.round(Math.min(1.35, 1 + Math.random() * 0.15 + (this.modifiers.sizeBonus ?? 0)) * 100) / 100;
      f.isNew = !this.discoveredSet.has(rare.id);
    }
    let festival = false;
    if (!namedRare && Math.random() < FESTIVAL_SPECIES_CHANCE) {
      const fsp = FESTIVAL_SPECIES_MAP[FESTIVAL_MAP[getWeekFestival().id]?.speciesId ?? ''];
      if (fsp) {
        festival = true;
        f.species = fsp;
        f.sizeFactor = Math.round(Math.min(1.35, 0.9 + Math.random() * 0.25 + (this.modifiers.sizeBonus ?? 0)) * 100) / 100;
        f.isNew = !this.discoveredSet.has(fsp.id);
      }
    }
    const idx = this.attached.length;
    const angle = (idx % 2 === 0 ? -1 : 1) * (0.28 + idx * 0.08);
    this.attached.push({
      species: f.species,
      sizeFactor: f.sizeFactor,
      isNew: f.isNew,
      offsetX: (idx % 2 === 0 ? -1 : 1) * (6 + (idx % 3) * 5),
      offsetY: 16 + idx * 9,
      angle,
      phase: Math.random() * Math.PI * 2
    });
    this.discoveredSet.add(f.species.id);
    const xpEarned = Math.round(f.species.xpValue * (f.isNew ? 1.6 : 1));
    this.catches.push({
      speciesId: f.species.id,
      sizeFactor: f.sizeFactor,
      isNew: f.isNew,
      xpEarned,
      addedToTank: false,
      stored: false
    });
    this.hitstopTimer = 0.048;
    audio.playCatch(f.species.rarity, f.isNew);
    // Landed-catch haptic (optional) with the ripple/burst/label as its visual equivalent.
    triggerCastHaptic('landed_catch', this.hapticsEnabled);
    this.catchStreak += 1;
    if (this.catchStreak >= 2) {
      audio.playCombo(this.catchStreak);
      this.spawnText(this.hookX, this.hookY - 34, `×${this.catchStreak} Streak!`, '#ffe37a');
    }
    // Crisp radial ripple on fish catch.
    this.spawnRipple(f.x, f.y, '#ffffff', 9, 0.42);
    this.spawnBurst(
      f.x,
      f.y,
      f.isNew ? '#ffe985' : RARITY_META[f.species.rarity].color,
      f.species.rarity === 'mythic' ? 16 : 9
    );
    if (namedRare) {
      this.spawnBurst(f.x, f.y, '#ffb6ff', 22);
      this.spawnText(f.x, f.y - 34, `NAMED RARE! ${f.species.name}`, '#ff9cf5');
    }
    if (festival) {
      this.spawnBurst(f.x, f.y, '#9fe8ff', 18);
      this.spawnText(f.x, f.y - 34, `FESTIVAL! ${f.species.name}`, '#9fe8ff');
    }
    this.spawnText(
      f.x,
      f.y - 16,
      f.isNew ? `NEW! ${f.species.name} (+${xpEarned}xp)` : `${f.species.name} (+${xpEarned}xp)`,
      f.isNew ? '#ffe87a' : '#ffffff'
    );
  }

  /** Roll junk for a fish that is about to be hooked. Returns true when junk replaced the fish. */
  private tryHookJunk(f: DiveFish): boolean {
    if (Math.random() >= getJunkChance(this.mastery) * (this.modifiers.junkChanceMult ?? 1)) return false;
    const junk = rollJunk();
    this.junkCatches.push(junk.id);
    this.spawnBurst(f.x, f.y, '#cfe3ea', 7);
    this.spawnText(this.hookX, this.hookY - 18, `${JUNK_MAP[junk.id]?.name ?? 'Junk'}!`, '#d6e4e8');
    audio.playBubble(0.4);
    return true;
  }

  update(dt: number): void {
    if (this.finished) return;
    this.time += dt;
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.4);
    this.shieldFlashAlpha = Math.max(0, this.shieldFlashAlpha - dt * 1.8);
    this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.shakeTimer <= 0) this.shakeAmp = 0;
    this.tugCooldown = Math.max(0, this.tugCooldown - dt);
    this.steadyCooldown = Math.max(0, this.steadyCooldown - dt);
    this.steadyActiveSec = Math.max(0, this.steadyActiveSec - dt);
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.updraftTimer = Math.max(0, this.updraftTimer - dt);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return;
    }

    // Update ambient swimming fish & hazards (slowed by Steady Line!)
    const worldDt = this.steadyActiveSec > 0 ? dt * STEADY_TIME_SCALE : dt;
    this.updateEntities(worldDt);
    this.updateParticles(dt);

    // Blessed Cast: sparkling golden-aqua trail particles around the hook.
    if (this.modifiers.blessedCast && this.phase !== 'snapped' && this.phase !== 'surfaced' && Math.random() < 0.6) {
      this.particles.push({
        x: this.hookX + (Math.random() - 0.5) * 20,
        y: this.hookY + 4 + Math.random() * 12,
        vx: (Math.random() - 0.5) * 22,
        vy: -10 - Math.random() * 24,
        size: 1.8 + Math.random() * 2.4,
        color: Math.random() < 0.5 ? '#ffe37a' : '#8ff7ff',
        alpha: 0.82,
        life: 0.5 + Math.random() * 0.35,
        maxLife: 0.85,
        kind: 'sparkle'
      });
    }

    // Phase state machine
    if (this.phase === 'casting') {
      if (this.castStage === 'aim') {
        this.castElapsed += dt;
        // Legacy/default mode (or the optional auto-cast) with no gesture yet:
        // legacy launches a quick centred tap; auto-cast fills a centred charge.
        if (this.castGestureKind === 'none') {
          if (this.autoCastEnabled) {
            this.castGestureKind = 'auto';
            this.castHoldSec = 0;
            this.castChargeRatio = 0;
            this.castAim = 0;
          } else if (!this.manualCast && this.castElapsed <= dt * 1.5) {
            this.castAim = 0;
            // Keep an already-held steering pointer alive across the legacy quick cast.
            this.launchCast('idle', this.pointerActive);
            return;
          }
        }

        const charging =
          this.castGestureKind === 'pointer' || this.castGestureKind === 'keyboard' || this.castGestureKind === 'auto';
        if (charging) {
          this.castHoldSec += dt;
          this.castChargeRatio = getCastChargeRatio(this.castHoldSec);
          if (!this.castFullAnnounced && this.castChargeRatio >= 1) {
            this.castFullAnnounced = true;
            const fullPreview = getCastPreview(this.width, this.castChargeRatio, this.castAim);
            // Visual equivalent of the full-charge haptic: pulse ring + label + glowing meter.
            this.particles.push({
              x: fullPreview.landingX,
              y: 0,
              vx: 0,
              vy: 0,
              size: 12,
              color: '#ffe37a',
              alpha: 0.95,
              life: 0.46,
              maxLife: 0.46,
              kind: 'ring'
            });
            this.spawnText(fullPreview.landingX, -30, 'FULL CHARGE!', '#ffe37a');
            triggerCastHaptic('full_charge', this.hapticsEnabled);
          }
          // Manual play waits for release (aim stays adjustable at full charge).
          // Auto-cast and legacy held gestures launch once the full-charge grace ends.
          const autoLaunch = this.castGestureKind === 'auto' || !this.manualCast;
          if (autoLaunch && this.castHoldSec >= CAST_FULL_AUTO_LAUNCH_SEC) {
            const keepHeld = this.castGestureKind === 'pointer' && this.pointerActive;
            this.launchCast(this.castGestureKind, keepHeld);
            return;
          }
        }

        const preview = getCastPreview(this.width, this.castChargeRatio, this.castAim);
        this.castLandingX = preview.landingX;
        this.hookX = this.width * 0.5;
        this.hookY = -60 + Math.sin(this.time * 3.4) * 3;
        this.cameraY = -SURFACE_SCREEN_Y;
        return;
      }

      if (this.castStage === 'flight') {
        this.phaseTimer -= dt;
        const p = Math.min(1, Math.max(0, 1 - this.phaseTimer / CAST_ENTRY_SEC));
        this.hookX = getCastEntryX(p, this.castFlightFromX, this.castLandingX);
        this.hookY = getCastEntryY(p, this.castFlightCharge);
        if (!this.castSplashed && this.hookY >= 0) {
          this.castSplashed = true;
          this.spawnSplash(this.hookX, 0, 12);
        }
        this.cameraY = -SURFACE_SCREEN_Y;
        if (this.phaseTimer <= 0) {
          this.hookX = this.castLandingX;
          this.hookY = getCastEntryDepthPx(this.castFlightCharge);
          this.maxDepthReached = Math.max(this.maxDepthReached, this.hookY / PX_PER_METER);
          this.phase = 'descending';
          this.castStage = 'done';
          this.phaseTimer = 0;
          if (!this.castSplashed) {
            this.castSplashed = true;
            this.spawnSplash(this.hookX, 0, 12);
          }
          if (this.castFlightCharge > 0.9) {
            this.spawnText(this.hookX, this.hookY - 24, 'DEEP CAST!', '#ffe37a');
          } else if (this.castFlightCharge > 0.15) {
            this.spawnText(this.hookX, this.hookY - 24, 'CAST!', '#9ff4ff');
          }
          // Control is handed back to steering and Tug from the next frame on.
          this.castGestureKind = 'none';
          this.castGesturePointerId = null;
          this.castHoldSec = 0;
          this.castChargeRatio = 0;
          this.castAim = 0;
        }
        return;
      }
      return;
    }

    if (this.phase === 'snapped') {
      this.phaseTimer -= dt;
      this.snapLineTipY -= 380 * dt; // Recoiling snapped line whips upward!
      this.brokenHookVy += 260 * dt;
      this.hookY += this.brokenHookVy * dt;
      this.brokenHookRot += 4.5 * dt;
      for (const af of this.attached) {
        af.offsetY += 65 * dt;
        af.offsetX += (af.offsetX >= 0 ? 1 : -1) * 45 * dt;
        af.phase += dt * 10;
      }
      if (this.phaseTimer <= 0) {
        this.finished = true;
        const pityXp = Math.max(4, Math.round(this.maxDepthReached * 0.2));
        this.onFinish({
          zoneId: this.zoneId,
          maxDepth: Math.round(this.maxDepthReached),
          maxLineDepth: this.maxLineDepth,
          pearlsCollected: 0,
          bonusPearls: 0,
          xpGained: pityXp,
          catches: [],
          snapped: true,
          snapReason: this.snapReason,
          reachedBottom: this.reachedBottom,
          shieldBlocksUsed: this.shieldBlocksUsed,
          junkCatches: [...this.junkCatches],
          snappedWithMythic: this.attached.some((a) => a.species.rarity === 'mythic'),
          endless: this.endless || undefined,
          mutatorId: this.mutatorId,
          poolsTriggered: this.poolsTriggered,
          bonusTokens: this.bonusTokens || undefined,
          weatherId: this.weatherId,
          blessedCast: !!this.modifiers.blessedCast,
          comboBonusPearls: 0,
          nearMissCount: this.nearMissCount
        });
      }
      return;
    }

    this.updateBoss(dt, worldDt);

    // Horizontal steering (drag / mouse / A-D / arrows) — heavy at Lv 1, razor sharp at max!
    let kx = 0;
    if (this.keys.has('arrowleft') || this.keys.has('a')) kx -= 1;
    if (this.keys.has('arrowright') || this.keys.has('d')) kx += 1;
    if (kx !== 0) {
      this.lastMoveDir = kx > 0 ? 1 : -1;
      this.targetX = Math.min(this.width - 28, Math.max(28, this.hookX + kx * 260 * this.steerMult * dt));
    }

    if (this.tugDashTimer > 0) {
      this.tugDashTimer = Math.max(0, this.tugDashTimer - dt);
      const dashSpeed = 480;
      this.hookVx = this.tugDashDir * dashSpeed;
      this.hookX += this.hookVx * dt;
      if (Math.random() < 0.85) {
        this.particles.push({
          x: this.hookX - this.tugDashDir * 6,
          y: this.hookY + (Math.random() - 0.5) * 14,
          vx: -this.tugDashDir * 40,
          vy: -25 - Math.random() * 20,
          size: 2.2 + Math.random() * 2.4,
          color: '#c4faff',
          alpha: 0.72,
          life: 0.36,
          maxLife: 0.36,
          kind: 'bubble'
        });
      }
    } else {
      const dx = this.targetX - this.hookX;
      if (Math.abs(dx) > 10 && kx === 0) {
        this.lastMoveDir = dx > 0 ? 1 : -1;
      }
      const response = (this.phase === 'descending' ? 10.5 : 9.2) * this.steerMult;
      const targetVx = dx * response;
      const inertia = Math.min(1, dt * (5.5 + Math.max(0, this.steerMult - 0.68) * 14));
      this.hookVx += (targetVx - this.hookVx) * inertia;
      this.hookX += this.hookVx * dt;
    }
    this.hookX = Math.min(this.width - 28, Math.max(28, this.hookX));

    // Vertical movement by phase
    if (this.phase === 'descending') {
      const sinkSpeed =
        (192 + Math.min(82, (this.hookY / PX_PER_METER) * 1.15)) * (this.updraftTimer > 0 ? 1.55 : 1);
      this.hookY += sinkSpeed * dt;
      this.maxDepthReached = Math.max(this.maxDepthReached, this.hookY / PX_PER_METER);

      // Trail bubbles behind sinking hook
      if (Math.random() < (this.updraftTimer > 0 ? 0.85 : 0.45)) {
        const warmAqua = this.updraftTimer > 0 && Math.random() < 0.65;
        this.particles.push({
          x: this.hookX + (Math.random() - 0.5) * (warmAqua ? 14 : 8),
          y: this.hookY - 6,
          vx: (Math.random() - 0.5) * 18,
          vy: (warmAqua ? -58 : -36) - Math.random() * 26,
          size: (warmAqua ? 2.6 : 2) + Math.random() * 2.5,
          color: warmAqua ? (Math.random() < 0.5 ? '#ffb570' : '#7ef9ff') : '#e6ffff',
          alpha: warmAqua ? 0.78 : 0.55,
          life: 0.65,
          maxLife: 0.65,
          kind: 'bubble'
        });
      }

      if (this.hookY >= this.maxLinePx) {
        this.hookY = this.maxLinePx;
        this.beginReeling(true);
      }

      // Smoothly track hook in upper-third so player reads hazards below
      this.hookCamOffset += (0.34 - this.hookCamOffset) * Math.min(1, 5 * dt);
    } else if (this.phase === 'reeling') {
      const bossFight = !!this.boss && isBossActive(this.boss);
      const updraftMult = this.updraftTimer > 0 ? (bossFight ? 1.2 : 1.45) : 1;
      const reelSpeed = (235 + Math.min(70, (this.steerMult - 1) * 80)) * (bossFight ? BOSS_REEL_SLOW : 1) * updraftMult;
      this.hookY -= reelSpeed * dt;
      // The leviathan keeps the line from surfacing until the fight is resolved.
      if (bossFight && this.hookY < BOSS_HOLD_Y) this.hookY = BOSS_HOLD_Y;

      if (Math.random() < (this.updraftTimer > 0 ? 0.85 : 0.5)) {
        const warmAqua = this.updraftTimer > 0 && Math.random() < 0.65;
        this.particles.push({
          x: this.hookX + (Math.random() - 0.5) * (warmAqua ? 16 : 12),
          y: this.hookY + 8,
          vx: (Math.random() - 0.5) * 20,
          vy: (warmAqua ? 52 : 30) + Math.random() * 24,
          size: (warmAqua ? 2.6 : 2) + Math.random() * 2.8,
          color: warmAqua ? (Math.random() < 0.5 ? '#ffb570' : '#7ef9ff') : '#d8fbff',
          alpha: warmAqua ? 0.78 : 0.52,
          life: 0.55,
          maxLife: 0.55,
          kind: 'bubble'
        });
      }

      // Shift camera so hook sits lower-third — player sees everything ABOVE!
      this.hookCamOffset += (0.68 - this.hookCamOffset) * Math.min(1, 4.5 * dt);

      if (this.hookY <= 0) {
        this.hookY = 0;
        this.phase = 'surfaced';
        this.finished = true;
        this.spawnSplash(this.hookX, 0, 14);
        const zone = ZONE_MAP[this.zoneId];
        let bonusPearls = this.catches.length > 0
          ? Math.round(
              (this.reachedBottom ? 8 : 3) * zone.pearlMultiplier * this.pearlBonusMult * this.modifiers.pearlMult
            )
          : 0;
        // Catch streak bonus: computed once at surfacing and folded into bonusPearls.
        let comboBonusPearls = 0;
        if (this.catchStreak >= 2 && this.pearlsCollected > 0) {
          const streakBonusPct = Math.min(0.25, (this.catchStreak - 1) * 0.05);
          comboBonusPearls = Math.max(1, Math.round(this.pearlsCollected * streakBonusPct));
          bonusPearls += comboBonusPearls;
        }
        const catchXp = this.catches.reduce((sum, c) => sum + c.xpEarned, 0);
        const depthBonusXp = Math.round(this.maxDepthReached * 0.6);
        const totalXp = Math.round((catchXp + depthBonusXp) * (this.modifiers.xpMult ?? 1));
        audio.playSurface();
        this.onFinish({
          zoneId: this.zoneId,
          maxDepth: Math.round(this.maxDepthReached),
          maxLineDepth: this.maxLineDepth,
          pearlsCollected: this.pearlsCollected,
          bonusPearls,
          xpGained: totalXp,
          catches: this.catches,
          snapped: false,
          reachedBottom: this.reachedBottom,
          shieldBlocksUsed: this.shieldBlocksUsed,
          junkCatches: [...this.junkCatches],
          snappedWithMythic: false,
          bossId: getLandedBossId(this.boss, this.bossDef?.id ?? null, false),
          endless: this.endless || undefined,
          mutatorId: this.mutatorId,
          poolsTriggered: this.poolsTriggered,
          bonusTokens: this.bonusTokens || undefined,
          weatherId: this.weatherId,
          blessedCast: !!this.modifiers.blessedCast,
          comboBonusPearls,
          nearMissCount: this.nearMissCount
        });
        return;
      }
    }

    // Smooth camera tracking clamped at surface
    const desiredCamY = Math.max(-SURFACE_SCREEN_Y, this.hookY - this.height * this.hookCamOffset);
    this.cameraY += (desiredCamY - this.cameraY) * Math.min(1, 10 * dt);

    // Animate dangling fish attached to hook
    for (const af of this.attached) {
      af.phase += dt * 11;
    }

    // Check tight skill-based collisions!
    this.checkCollisions();
  }

  private updateBoss(dt: number, worldDt: number): void {
    const boss = this.boss;
    const def = this.bossDef;
    if (!boss || !def) return;
    this.bossPhase += dt;
    this.bossBanner = Math.max(0, this.bossBanner - dt);

    if (boss.phase === 'lurking') {
      if (this.phase === 'descending' && shouldBossAwaken(this.hookY, this.maxLinePx) && awakenBoss(boss)) {
        this.bossBanner = 2.2;
        this.bossX = this.hookX < this.width * 0.5 ? this.width * 0.7 : this.width * 0.3;
        this.addShake(0.3, 2.8);
        audio.playReelFlip();
        this.spawnText(this.width * 0.5, this.hookY + 120, `${def.name} stirs...`, '#ff9fb2');
      }
      return;
    }

    this.applyBossStep(tickBoss(boss, worldDt, this.phase === 'reeling'));

    // Visual position: chases the hook from below and lunges closer during a telegraph.
    let targetOffset = this.phase === 'descending' ? 250 : 160;
    if (boss.phase === 'telegraph') {
      const progress = 1 - Math.max(0, boss.timer) / BOSS_TELEGRAPH_SEC;
      targetOffset = isStarPulse(this.zoneId, boss.round) ? 175 : 150 - progress * 95;
    } else if (boss.phase === 'subdued') {
      targetOffset = 82;
    } else if (boss.phase === 'escaped') {
      targetOffset = 620;
      this.bossFade = Math.max(0, this.bossFade - dt * 0.7);
    }
    this.bossOffset += (targetOffset - this.bossOffset) * Math.min(1, dt * (boss.phase === 'telegraph' ? 6 : 3));
    this.bossX += (this.hookX - this.bossX) * Math.min(1, dt * 1.4);
  }

  /** Apply the visual/gameplay side effects of one leviathan state machine step. */
  private applyBossStep(step: BossStep | null): void {
    const boss = this.boss;
    const def = this.bossDef;
    if (!step || !boss || !def) return;
    if (step.type === 'telegraph') {
      this.addShake(0.22, 2.4);
      this.flashAlpha = Math.max(this.flashAlpha, 0.18);
      audio.playReelFlip();
      const pulse = isStarPulse(this.zoneId, boss.round);
      this.spawnText(this.hookX, this.hookY - 26, pulse ? 'STAR PULSE - TUG!' : 'LEVIATHAN LUNGES - TUG!',
        pulse ? '#b5ecff' : '#ff8fa6');
      return;
    }
    const round = Math.min(BOSS_ROUNDS, boss.round);
    if (step.hit) {
      // Leviathan parry lands a crisp render-only micro shake.
      this.addShake(0.2, 3.2);
      audio.playAbility();
      this.particles.push({
        x: this.hookX,
        y: this.hookY,
        vx: 0,
        vy: 0,
        size: 14,
        color: '#ffe37a',
        alpha: 0.95,
        life: 0.45,
        maxLife: 0.45,
        kind: 'ring'
      });
      this.spawnBurst(this.hookX, this.hookY, '#ffe37a', 12);
      this.spawnText(this.hookX, this.hookY - 24, `STRIKE! (${boss.strikes}/${round})`, '#ffe37a');
    } else {
      audio.playHookFull();
      this.spawnText(this.hookX, this.hookY - 24, 'MISSED!', '#ff9aa8');
      if (failedRoundKnocksFish(this.attached.length)) {
        const lost = this.attached.pop();
        const lostCatch = this.catches.pop();
        if (lost && lostCatch?.isNew) this.discoveredSet.delete(lostCatch.speciesId);
        if (lost) {
          // A knocked-off fish never inflates the landed catch streak.
          this.catchStreak = Math.max(0, this.catchStreak - 1);
          this.spawnSplash(this.hookX, this.hookY + 16, 8);
          this.spawnText(this.hookX, this.hookY + 30, `${lost.species.name} slipped off!`, '#ffd9a0');
        }
      }
    }
    if (step.final === 'subdued') {
      this.bossBanner = 2;
      this.spawnBurst(this.hookX, this.hookY + 60, '#ffe37a', 22);
      this.spawnText(this.hookX, this.hookY - 46, `${def.name} subdued!`, '#8ff7ff');
    } else if (step.final === 'escaped') {
      this.spawnText(this.hookX, this.hookY - 46, `${def.name} slips away... "Not today, little angler."`, '#ff9fb2');
    }
  }

  private updateEntities(dt: number): void {
    const canFlee =
      this.steadyActiveSec <= 0 && (this.phase === 'descending' || this.phase === 'reeling');

    for (const f of this.fish) {
      f.phase += dt * (5.6 + Math.abs(f.vx) * 0.06);
      f.shimmerPhase += dt * 3.8;
      f.bounceCooldown = Math.max(0, f.bounceCooldown - dt);

      // Evasive rare/mythic fish subtly dart away horizontally when hook approaches!
      const baseSpeed = 62 * f.species.speed * this.fishSpeedMult;
      if (canFlee && f.species.fleeStrength > 0.2) {
        const d = Math.hypot(f.x - this.hookX, f.y - this.hookY);
        if (d < 115) {
          const awayDir = f.x >= this.hookX ? 1 : -1;
          f.vx += awayDir * f.species.fleeStrength * 110 * dt;
          const maxSpd = (140 + f.species.fleeStrength * 130) * f.species.speed;
          f.vx = Math.max(-maxSpd, Math.min(maxSpd, f.vx));
          if (Math.random() < 0.09) {
            this.particles.push({
              x: f.x - awayDir * 8,
              y: f.y + (Math.random() - 0.5) * 6,
              vx: -awayDir * 14,
              vy: -26,
              size: 1.8 + Math.random() * 1.8,
              color: '#dff8ff',
              alpha: 0.45,
              life: 0.38,
              maxLife: 0.38,
              kind: 'bubble'
            });
          }
        } else if (Math.abs(f.vx) > baseSpeed * 1.25) {
          const dir = f.vx >= 0 ? 1 : -1;
          f.vx += (dir * baseSpeed - f.vx) * Math.min(1, dt * 1.8);
        }
      } else if (Math.abs(f.vx) > baseSpeed * 1.25) {
        const dir = f.vx >= 0 ? 1 : -1;
        f.vx += (dir * baseSpeed - f.vx) * Math.min(1, dt * 1.8);
      }

      f.x += f.vx * dt;
      const margin = f.species.shape === 'whale'
        ? Math.min(this.width / 2, f.species.baseSize * f.sizeFactor * 1.7) : 34;
      if (f.x < margin) {
        f.x = margin;
        f.vx = Math.abs(f.vx);
      } else if (f.x > this.width - margin) {
        f.x = this.width - margin;
        f.vx = -Math.abs(f.vx);
      }
      f.facing = f.vx >= 0 ? 1 : -1;
    }

    for (const p of this.pearls) {
      p.phase += dt * 3.2;
    }

    for (const hz of this.hazards) {
      hz.phase += dt * 2.4 * hz.speed;
      if (hz.kind === 'jelly') {
        hz.x = hz.baseX + Math.sin(hz.phase * 0.7) * 42;
      } else if (hz.kind === 'barracuda' || hz.kind === 'eel') {
        // Eels surge in sudden electric lunges between slower patrols.
        const surge = hz.kind === 'eel' ? 1 + 0.7 * Math.pow(Math.max(0, Math.sin(hz.phase * 0.55)), 6) : 1;
        hz.x += hz.vx * surge * dt;
        if (hz.x < 34) {
          hz.x = 34;
          hz.vx = Math.abs(hz.vx);
        } else if (hz.x > this.width - 34) {
          hz.x = this.width - 34;
          hz.vx = -Math.abs(hz.vx);
        }
        hz.facing = hz.vx >= 0 ? 1 : -1;
      }
    }
  }

  private checkCollisions(): void {
    const hookR = 13;

    // 1. Hazards — SNAP the line! (Or Iron Leader absorbs a hit!)
    if (this.invulnTimer <= 0) {
      for (let i = this.hazards.length - 1; i >= 0; i--) {
        const hz = this.hazards[i];
        const d = Math.hypot(hz.x - this.hookX, hz.y - this.hookY);
        if (hz.kind === 'plume' && getPlumeStage(hz.phase) !== 'erupting') continue;
        if (d < hz.radius * this.modifiers.hazardRadiusMult + hookR - 2) {
          if (this.shieldCharges > 0) {
            this.shieldCharges -= 1;
            this.shieldBlocksUsed += 1;
            this.invulnTimer = INVULN_AFTER_BLOCK_SEC;
            this.hitstopTimer = 0.055;
            this.addShake(0.24, 3);
            this.shieldFlashAlpha = 0.34;
            audio.playShieldBlock();
            this.particles.push({
              x: this.hookX,
              y: this.hookY,
              vx: 0,
              vy: 0,
              size: 14,
              color: '#80dcff',
              alpha: 0.95,
              life: 0.42,
              maxLife: 0.42,
              kind: 'ring'
            });
            this.spawnBurst(hz.x, hz.y, '#8fd8ff', 14);
            this.spawnText(this.hookX, this.hookY - 22, 'BLOCKED!', '#7ce0ff');
            this.hazards.splice(i, 1);
            return;
          }

          const label =
            hz.kind === 'plume'
              ? 'Scorched by a Thermal Plume!'
              : hz.kind === 'eel'
              ? 'Shocked by an Electric Eel!'
              : hz.kind === 'barracuda'
              ? 'Snapped by a Barracuda!'
              : hz.kind === 'urchin'
                ? 'Cut on a Spiky Urchin!'
                : 'Zapped by an Electric Jelly!';
          this.triggerLineSnap(label);
          return;
        }
      }
    }

    // 1b. Near-miss dodges: resolved AFTER collision checks, so a hazard that was
    // shield-blocked, destroyed or snapped the line can never award a bonus.
    // Skipped while invulnerable and for inactive (dormant/telegraphing) plumes.
    if (this.invulnTimer <= 0 && this.phase !== 'snapped' && this.phase !== 'surfaced') {
      for (const hz of this.hazards) {
        if (hz.nearMissed) continue;
        const active = hz.kind !== 'plume' || getPlumeStage(hz.phase) === 'erupting';
        if (!active) {
          hz.nearPassActive = false;
          hz.nearMissPrevDist = undefined;
          continue;
        }
        const hitDist = hz.radius * this.modifiers.hazardRadiusMult + hookR - 2;
        const bandMax = hitDist + 22;
        const d = Math.hypot(hz.x - this.hookX, hz.y - this.hookY);
        if (d < hitDist) {
          // Too close for a clean pass (should only be reached via edge cases).
          hz.nearPassActive = false;
          hz.nearMissPrevDist = undefined;
        } else if (d <= bandMax) {
          const prev = hz.nearMissPrevDist;
          if (hz.nearPassActive && prev !== undefined && d > prev + 0.01) {
            // Closest approach was clean and the hook is now moving away: confirmed!
            hz.nearPassActive = false;
            hz.nearMissPrevDist = undefined;
            this.awardNearMiss(hz);
          } else {
            hz.nearPassActive = true;
            hz.nearMissPrevDist = d;
          }
        } else {
          // Cleanly exited the near-miss band outward without colliding.
          const wasClean = hz.nearPassActive;
          hz.nearPassActive = false;
          hz.nearMissPrevDist = undefined;
          if (wasClean) this.awardNearMiss(hz);
        }
      }
    } else {
      for (const hz of this.hazards) {
        hz.nearPassActive = false;
        hz.nearMissPrevDist = undefined;
      }
    }

    // 2. Pearls (tight crisp pickup)
    for (let i = this.pearls.length - 1; i >= 0; i--) {
      const p = this.pearls[i];
      if (Math.hypot(p.x - this.hookX, p.y - this.hookY) < (p.radius + hookR + 6) * this.modifiers.pearlRadiusMult) {
        const gained = Math.max(1, Math.round(p.value * this.pearlBonusMult * this.modifiers.pearlMult));
        this.pearlsCollected += gained;
        audio.playPearl(p.kind === 'gold_pearl' ? 4 : 1);
        this.spawnBurst(p.x, p.y, p.kind === 'gold_pearl' ? '#ffe37a' : '#e0faff', 6);
        this.spawnText(p.x, p.y - 10, `+${gained}`, p.kind === 'gold_pearl' ? '#ffe37a' : '#ffffff');
        this.pearls.splice(i, 1);
      }
    }

    // 2b. Pools: consumed when the hook passes through them
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const pool = this.pools[i];
      if (Math.hypot(pool.x - this.hookX, pool.y - this.hookY) < pool.radius + hookR) {
        this.pools.splice(i, 1);
        this.consumePool(pool);
      }
    }

    // 2c. Tide side pools / low-tide caches (kept separate from normal pools/orders)
    for (let i = this.tideFeatures.length - 1; i >= 0; i--) {
      const feature = this.tideFeatures[i];
      if (Math.hypot(feature.x - this.hookX, feature.y - this.hookY) < feature.radius + hookR) {
        this.tideFeatures.splice(i, 1);
        this.consumeTideFeature(feature);
      }
    }

    // 3. Fish collisions (tight hitbox — no huge magnet!)
    for (let i = this.fish.length - 1; i >= 0; i--) {
      const f = this.fish[i];
      const hitR = f.species.baseSize * f.sizeFactor * 0.7 + hookR;
      const d = Math.hypot(f.x - this.hookX, f.y - this.hookY);
      if (d >= hitR) continue;

      if (this.phase === 'descending') {
        // Snagging a fish on the way down hooks it and starts reeling up!
        if (this.hookY > 3.2 * PX_PER_METER) {
          if (this.tryHookJunk(f)) {
            this.fish.splice(i, 1);
            continue;
          }
          this.attachFish(f);
          this.fish.splice(i, 1);
          this.beginReeling(false);
          return;
        }
      } else if (this.phase === 'reeling') {
        if (this.catches.length < this.hookCapacity) {
          if (this.tryHookJunk(f)) {
            this.fish.splice(i, 1);
            continue;
          }
          this.attachFish(f);
          this.fish.splice(i, 1);
        } else if (f.bounceCooldown <= 0) {
          f.bounceCooldown = 0.65;
          f.vx = -f.vx;
          audio.playHookFull();
          this.spawnText(this.hookX, this.hookY - 18, 'HOOK FULL', '#ffd470');
        }
      }
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (pt.kind === 'drop') {
        pt.vy += 260 * dt;
      } else if (pt.kind === 'ring') {
        pt.size += dt * 95;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.alpha = Math.min(1, (pt.life / pt.maxLife) * 1.35);
    }
  }

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 95;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 2.5 + Math.random() * 3,
        color,
        alpha: 1,
        life: 0.45 + Math.random() * 0.3,
        maxLife: 0.75,
        kind: 'sparkle'
      });
    }
  }

  private spawnSplash(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 16,
        y,
        vx: (Math.random() - 0.5) * 130,
        vy: -70 - Math.random() * 95,
        size: 3 + Math.random() * 3.5,
        color: '#e8ffff',
        alpha: 0.9,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
        kind: 'drop'
      });
    }
  }

  private spawnText(x: number, y: number, text: string, color: string): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: -38,
      size: 14,
      color,
      alpha: 1,
      life: 0.95,
      maxLife: 0.95,
      kind: 'text',
      text
    });
  }

  /** Crisp radial ripple ring particle. */
  private spawnRipple(x: number, y: number, color: string, size = 8, life = 0.42): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size,
      color,
      alpha: 0.9,
      life,
      maxLife: life,
      kind: 'ring'
    });
  }

  /** Award the one-time near-miss dodge bonus for a hazard passed cleanly. */
  private awardNearMiss(hz: DiveHazard): void {
    if (hz.nearMissed) return;
    hz.nearMissed = true;
    this.nearMissCount += 1;
    this.pearlsCollected += 2;
    const mx = (hz.x + this.hookX) * 0.5;
    const my = (hz.y + this.hookY) * 0.5;
    audio.playNearMiss();
    this.spawnBurst(mx, my, '#bff8ff', 10);
    this.spawnBurst(hz.x, hz.y, '#ffffff', 4);
    this.spawnRipple(this.hookX, this.hookY, '#bff8ff', 10, 0.36);
    this.spawnText(this.hookX, this.hookY - 24, 'Close! +2', '#bff8ff');
  }

  render(ctx: CanvasRenderingContext2D): void {
    const w = this.width;
    const h = this.height;
    const zone = ZONE_MAP[this.zoneId];
    const surfaceSY = -this.cameraY;
    const depthFrac = Math.max(0, Math.min(1, this.cameraY / (zone.maxDepthMeters * PX_PER_METER)));

    ctx.save();
    // Render-only micro screen shake: never mutates simulation coordinates.
    if (this.shakeTimer > 0 && this.shakeAmp > 0) {
      const mag = Math.min(4, (this.shakeAmp * Math.min(1, this.shakeTimer / 0.16)));
      ctx.translate((Math.random() - 0.5) * 2 * mag, (Math.random() - 0.5) * 2 * mag);
    }

    // 1. Water column background
    const wg = ctx.createLinearGradient(0, 0, 0, h);
    wg.addColorStop(0, depthFrac < 0.45 ? zone.topColor : zone.midColor);
    wg.addColorStop(0.55, zone.midColor);
    wg.addColorStop(1, zone.deepColor);
    ctx.fillStyle = wg;
    ctx.fillRect(0, 0, w, h);

    // 2. Sky + cozy pier & fishing rod above the waterline
    if (surfaceSY > -40) {
      const skyG = ctx.createLinearGradient(0, 0, 0, Math.max(10, surfaceSY));
      skyG.addColorStop(0, '#6ed0eb');
      skyG.addColorStop(0.7, '#b5ecf5');
      skyG.addColorStop(1, '#ffefd1');
      ctx.fillStyle = skyG;
      ctx.fillRect(0, 0, w, Math.max(0, surfaceSY + 6));

      // Warm sun glow
      const sunX = w * 0.78;
      const sunY = surfaceSY - 96;
      const sunG = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 72);
      sunG.addColorStop(0, 'rgba(255, 250, 214, 0.95)');
      sunG.addColorStop(1, 'rgba(255, 240, 180, 0)');
      ctx.fillStyle = sunG;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 72, 0, Math.PI * 2);
      ctx.fill();

      // Cozy wooden fishing boat bow & rod
      this.drawBoatAndRod(ctx, surfaceSY);

      // Animated shimmering wave crest
      ctx.save();
      ctx.fillStyle = zone.topColor;
      ctx.beginPath();
      ctx.moveTo(0, surfaceSY + 18);
      for (let x = 0; x <= w; x += 18) {
        const wy = surfaceSY + Math.sin(x * 0.04 + this.time * 2.8) * 4;
        ctx.lineTo(x, wy);
      }
      ctx.lineTo(w, surfaceSY + 18);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }

    // 3. Soft sunbeam shafts below surface
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const bx = w * (0.2 + i * 0.3) + Math.sin(this.time * 0.5 + i) * 18;
      const g = ctx.createLinearGradient(bx, Math.max(0, surfaceSY), bx, h * 0.85);
      g.addColorStop(0, zone.lightColor);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.globalAlpha = Math.max(0.2, 1 - depthFrac * 0.65);
      ctx.beginPath();
      ctx.moveTo(bx - 18, Math.max(0, surfaceSY));
      ctx.lineTo(bx + 18, Math.max(0, surfaceSY));
      ctx.lineTo(bx + 76, h * 0.88);
      ctx.lineTo(bx - 52, h * 0.88);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 3b. Dynamic sky & surface weather effects
    this.drawDiveWeather(ctx, surfaceSY, depthFrac);

    // 4. Max-line-depth horizontal guide rope marker!
    const maxLineSY = this.maxLinePx - this.cameraY;
    if (maxLineSY > -20 && maxLineSY < h + 20) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 224, 128, 0.6)';
      ctx.setLineDash([8, 8]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, maxLineSY);
      ctx.lineTo(w, maxLineSY);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 232, 148, 0.9)';
      ctx.font = '700 11px Fredoka, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`MAX LINE ${this.maxLineDepth}m`, w - 12, maxLineSY - 7);
      ctx.restore();
    }

    // 5. Parallax side canyon walls
    ctx.save();
    for (const wall of this.walls) {
      const wy = wall.y - this.cameraY;
      if (wy > h + 80 || wy + wall.h < -80) continue;
      ctx.fillStyle = wall.hue > 0.5 ? zone.wallColor : zone.wallHighlight;
      ctx.globalAlpha = wall.hue > 0.5 ? 0.88 : 0.35;
      ctx.beginPath();
      if (wall.side === 'left') {
        ctx.moveTo(0, wy);
        ctx.quadraticCurveTo(wall.w * 1.15, wy + wall.h * 0.5, 0, wy + wall.h);
      } else {
        ctx.moveTo(w, wy);
        ctx.quadraticCurveTo(w - wall.w * 1.15, wy + wall.h * 0.5, w, wy + wall.h);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 6. Pearls
    for (const p of this.pearls) {
      const sy = p.y - this.cameraY;
      if (sy < -30 || sy > h + 30) continue;
      const pulse = 1 + Math.sin(p.phase) * 0.1;
      const isGold = p.kind === 'gold_pearl';
      ctx.save();
      const g = ctx.createRadialGradient(p.x, sy, 1, p.x, sy, p.radius * 2 * pulse);
      g.addColorStop(0, isGold ? 'rgba(255, 224, 102, 0.7)' : 'rgba(220, 255, 255, 0.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, sy, p.radius * 2 * pulse, 0, Math.PI * 2);
      ctx.fill();

      const pg = ctx.createRadialGradient(p.x - 2, sy - 2, 1, p.x, sy, p.radius);
      pg.addColorStop(0, isGold ? '#fffce0' : '#ffffff');
      pg.addColorStop(0.55, isGold ? '#ffd452' : '#d9f5ff');
      pg.addColorStop(1, isGold ? '#c97c1e' : '#79bfd4');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(p.x, sy, p.radius * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 6b. Pools (glowing rings + short labels)
    for (const pool of this.pools) {
      const sy = pool.y - this.cameraY;
      if (sy < -80 || sy > h + 80) continue;
      this.drawPool(ctx, pool, sy);
    }

    // 6b-ii. Tide side pools / low-tide caches
    for (const feature of this.tideFeatures) {
      const sy = feature.y - this.cameraY;
      if (sy < -80 || sy > h + 80) continue;
      this.drawTideFeature(ctx, feature, sy);
    }

    // 6c. The leviathan, a huge shadow below the hook
    this.drawBoss(ctx);

    // 7. Swimming fish (fish below MAX LINE tease as mysterious glowing shadows!)
    for (const f of this.fish) {
      const sy = f.y - this.cameraY;
      if (sy < -70 || sy > h + 70) continue;
      const isOutOfReach = this.maxLineDepth < zone.maxDepthMeters && f.y > this.maxLinePx;

      if (isOutOfReach) {
        ctx.save();
        const sg = ctx.createRadialGradient(f.x, sy, 4, f.x, sy, f.species.baseSize * f.sizeFactor * 1.9);
        sg.addColorStop(0, 'rgba(6, 18, 34, 0.55)');
        sg.addColorStop(0.55, 'rgba(130, 224, 255, 0.22)');
        sg.addColorStop(1, 'rgba(130, 224, 255, 0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(f.x, sy, f.species.baseSize * f.sizeFactor * 1.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.44 + Math.sin(f.shimmerPhase) * 0.08;
        drawFish(ctx, f.species, {
          x: f.x,
          y: sy,
          scale: f.sizeFactor,
          facing: f.facing,
          phase: f.phase,
          glowBoost: 0.45
        });
        ctx.globalAlpha = 0.78;
        const ty = sy - f.species.baseSize * f.sizeFactor - 12 + Math.sin(f.shimmerPhase) * 2;
        ctx.font = '700 10px Fredoka, sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(6, 16, 30, 0.8)';
        ctx.lineWidth = 2.8;
        ctx.strokeText('↓ DEEPER', f.x, ty);
        ctx.fillStyle = '#ffd985';
        ctx.fillText('↓ DEEPER', f.x, ty);
        ctx.restore();
        continue;
      }

      drawFish(ctx, f.species, {
        x: f.x,
        y: sy,
        scale: f.sizeFactor,
        facing: f.facing,
        phase: f.phase,
        glowBoost: f.isNew ? 0.5 + Math.sin(f.shimmerPhase) * 0.2 : f.species.rarity === 'mythic' ? 0.55 : 0
      });
      if (f.isNew) {
        ctx.save();
        const ty = sy - f.species.baseSize * f.sizeFactor - 13 + Math.sin(f.shimmerPhase) * 2;
        ctx.font = '700 10px Fredoka, sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(8, 22, 36, 0.85)';
        ctx.lineWidth = 3;
        ctx.strokeText('★ NEW', f.x, ty);
        ctx.fillStyle = '#ffe97a';
        ctx.fillText('★ NEW', f.x, ty);
        ctx.restore();
      }
    }

    // 8. High-contrast danger hazards
    for (const hz of this.hazards) {
      const sy = hz.y - this.cameraY;
      if (sy < -60 || sy > h + 60) continue;
      this.drawHazardLane(ctx, hz, sy);
      this.drawHazard(ctx, hz, sy);
    }

    // 9. Fishing line tethered from rod tip down to hook!
    const rodTipX = w * 0.5 + Math.sin(this.time * 2) * 2;
    const rodTipY = surfaceSY - 72;
    const hookSY = this.hookY - this.cameraY;
    const lineEndY = this.phase === 'snapped' ? this.snapLineTipY - this.cameraY : hookSY - 12;

    ctx.save();
    ctx.strokeStyle = this.phase === 'snapped' ? '#ff96a8' : 'rgba(240, 252, 255, 0.88)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rodTipX, Math.min(rodTipY, -8));
    if (surfaceSY > 0) {
      ctx.moveTo(rodTipX, rodTipY);
    }
    const ctrlX = (this.hookX + rodTipX) * 0.5 - this.hookVx * 0.08;
    const ctrlY = (Math.max(-20, rodTipY) + lineEndY) * 0.5;
    ctx.quadraticCurveTo(ctrlX, ctrlY, this.hookX, lineEndY);
    ctx.stroke();
    ctx.restore();

    // 10. Caught fish dangling from the hook!
    for (const af of this.attached) {
      drawFish(ctx, af.species, {
        x: this.hookX + af.offsetX,
        y: hookSY + af.offsetY,
        scale: af.sizeFactor * 0.86,
        facing: af.offsetX >= 0 ? 1 : -1,
        tilt: af.angle + Math.sin(af.phase) * 0.25,
        phase: af.phase
      });
    }

    // 11. Metallic Weighted J-Hook
    this.drawHook(ctx, this.hookX, hookSY);

    // 12. Particles & floating labels
    for (const pt of this.particles) {
      const py = pt.y - this.cameraY;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.alpha));
      if (pt.kind === 'bubble') {
        ctx.strokeStyle = pt.color;
        ctx.fillStyle = 'rgba(225,252,255,0.22)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(pt.x, py, pt.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (pt.kind === 'sparkle' || pt.kind === 'drop') {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, py, pt.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.kind === 'ring') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(pt.x, py, pt.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (pt.kind === 'text' && pt.text) {
        ctx.font = '700 14px Fredoka, Nunito, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3.6;
        ctx.strokeStyle = 'rgba(6, 20, 36, 0.85)';
        ctx.strokeText(pt.text, pt.x, py);
        ctx.fillStyle = pt.color;
        ctx.fillText(pt.text, pt.x, py);
      }
      ctx.restore();
    }

    // Lantern Dark mutator: only the water around the hook is lit (soft edge, never fully black).
    if (this.visionRadiusPx > 0) {
      const hx = this.hookX;
      const hy = this.hookY - this.cameraY;
      const r = this.visionRadiusPx;
      const lg = ctx.createRadialGradient(hx, hy, r * 0.55, hx, hy, r * 1.35);
      lg.addColorStop(0, 'rgba(2, 6, 20, 0)');
      lg.addColorStop(1, 'rgba(2, 6, 20, 0.84)');
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, w, h);
    }

    // Leviathan telegraph / status banner
    this.drawBossBanner(ctx);

    // Dreamy cyan time-slow vignette tint while Steady Line is active!
    if (this.steadyActiveSec > 0) {
      const fade = Math.min(1, this.steadyActiveSec / 0.45);
      const vg = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.22, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      vg.addColorStop(0, `rgba(92, 232, 255, ${0.06 * fade})`);
      vg.addColorStop(1, `rgba(18, 175, 220, ${0.28 * fade})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);
    }

    // Subtle metallic blue shield-block flash
    if (this.shieldFlashAlpha > 0.01) {
      ctx.fillStyle = `rgba(110, 214, 255, ${this.shieldFlashAlpha})`;
      ctx.fillRect(0, 0, w, h);
    }

    // Subtle red snap flash
    if (this.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 76, 108, ${this.flashAlpha})`;
      ctx.fillRect(0, 0, w, h);
    }

    // Drop 8: projected cast arc, landing marker and visible charge meter while aiming.
    if (this.phase === 'casting' && this.castStage === 'aim') {
      this.drawCastAimOverlay(ctx, surfaceSY);
    }

    ctx.restore();
  }

  /** Projected arc + clamped landing marker + power meter during the aim/charge gesture. */
  private drawCastAimOverlay(ctx: CanvasRenderingContext2D, surfaceSY: number): void {
    const w = this.width;
    const h = this.height;
    const preview = getCastPreview(w, this.castChargeRatio, this.castAim);
    const rodTipX = w * 0.5;
    const rodTipY = surfaceSY - 72;
    const landingY = surfaceSY;
    const charge = preview.chargeRatio;
    const full = preview.full;
    const charging = this.castGestureKind !== 'none';
    const accent = full ? '#ffe37a' : charge > 0.5 ? '#8ff7ff' : '#b9f4ff';
    const meta = TIDE_STAGE_META[this.tideStage ?? 'rising'];

    ctx.save();
    // Projected arc from rod tip to the predicted splash point.
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.82;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(rodTipX, rodTipY);
    const arcLift = 78 + charge * 28;
    const midX = (rodTipX + preview.landingX) * 0.5;
    const midY = Math.min(rodTipY, landingY) - arcLift;
    ctx.quadraticCurveTo(midX, midY, preview.landingX, landingY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Moving landing-point marker clamped inside the water.
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 7);
    const markerR = 12 + pulse * 4 + charge * 6;
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(preview.landingX, landingY, markerR, markerR * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.ellipse(preview.landingX, landingY, markerR * 0.72, markerR * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
    // Vertical drop guide from preview marker toward the head-start depth.
    ctx.globalAlpha = 0.28;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(preview.landingX, landingY + 8);
    ctx.lineTo(preview.landingX, landingY + 44 + charge * 30);
    ctx.stroke();
    ctx.setLineDash([]);

    // Text near the landing marker: lane + projected start depth.
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.font = '700 11px Fredoka, Nunito, sans-serif';
    const laneText = preview.lane === 'left' ? 'LEFT LANE' : preview.lane === 'right' ? 'RIGHT LANE' : 'CENTER';
    const markerLabel = `${laneText} · ${preview.entryDepthMeters.toFixed(1)}m start`;
    const labelY = Math.max(54, landingY - 16);
    const margin = ctx.measureText(markerLabel).width / 2 + 8;
    const labelX = Math.max(margin, Math.min(this.width - margin, preview.landingX));
    ctx.lineWidth = 3.4;
    ctx.strokeStyle = 'rgba(6, 20, 36, 0.86)';
    ctx.strokeText(markerLabel, labelX, labelY);
    ctx.fillStyle = accent;
    ctx.fillText(markerLabel, labelX, labelY);

    // Visible power meter (moves with charge; glows at full charge).
    const meterW = Math.min(236, w - 64);
    const meterH = 16;
    const meterX = (w - meterW) / 2;
    const meterY = h - 190;
    ctx.fillStyle = 'rgba(6, 22, 38, 0.82)';
    ctx.strokeStyle = full ? '#ffe37a' : 'rgba(196, 245, 255, 0.45)';
    ctx.lineWidth = full ? 2.4 : 1.6;
    ctx.beginPath();
    ctx.roundRect(meterX - 10, meterY - 12, meterW + 20, 58, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.roundRect(meterX, meterY, meterW, meterH, 8);
    ctx.fill();
    if (charge > 0.005) {
      const fillW = Math.max(6, meterW * charge);
      const grad = ctx.createLinearGradient(meterX, 0, meterX + meterW, 0);
      grad.addColorStop(0, '#55e6e0');
      grad.addColorStop(0.62, '#6fd6ff');
      grad.addColorStop(1, full ? '#ffe37a' : '#b9f4ff');
      ctx.fillStyle = grad;
      ctx.globalAlpha = full ? 0.92 + 0.08 * pulse : 0.95;
      ctx.beginPath();
      ctx.roundRect(meterX, meterY, fillW, meterH, 8);
      ctx.fill();
      ctx.globalAlpha = 1;
      // Moving charge marker.
      const markerX = meterX + fillW;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(markerX, meterY - 3);
      ctx.lineTo(markerX, meterY + meterH + 3);
      ctx.stroke();
    }

    ctx.font = '700 11px Fredoka, Nunito, sans-serif';
    ctx.textAlign = 'center';
    const meterText = full
      ? 'FULL CHARGE! RELEASE TO CAST'
      : charging
        ? `${Math.round(charge * 100)}%  ·  ${preview.lane.toUpperCase()}  ·  ${this.castGestureKind === 'auto' ? 'AUTO CAST' : 'RELEASE TO CAST'}`
        : this.autoCastEnabled
          ? 'AUTO CAST · CENTRED'
          : 'HOLD TO CHARGE · DRAG TO AIM · TAP TO CAST';
    ctx.fillStyle = full ? '#ffe37a' : '#dff8ff';
    ctx.fillText(meterText, w * 0.5, meterY - 20);
    ctx.font = '600 10px Nunito, sans-serif';
    ctx.fillStyle = meta.color;
    ctx.fillText(`Tide: ${meta.name} · ←/→ aim · Hold Space`, w * 0.5, meterY + 36);
    ctx.restore();
  }

  private drawBoss(ctx: CanvasRenderingContext2D): void {
    const boss = this.boss;
    const def = this.bossDef;
    if (!boss || !def || boss.phase === 'lurking' || this.bossFade <= 0.01) return;
    const sy = this.hookY + this.bossOffset - this.cameraY;
    if (sy < -260 || sy > this.height + 260) return;
    const sp = def.species;
    const telegraph = boss.phase === 'telegraph';
    const progress = telegraph ? 1 - Math.max(0, boss.timer) / BOSS_TELEGRAPH_SEC : 0;
    const bossR = Math.min(sp.baseSize * 0.9, this.width * 0.3);
    const scale = (bossR / sp.baseSize) * (1 + progress * 0.28);
    const facing: 1 | -1 = this.bossX >= this.width * 0.5 ? -1 : 1;
    const bob = Math.sin(this.bossPhase * 1.6) * 6;
    const drawR = bossR * (1 + progress * 0.28);

    ctx.save();
    ctx.globalAlpha = this.bossFade * (boss.phase === 'subdued' ? 0.82 : 0.9);
    // Dark ominous halo
    const hg = ctx.createRadialGradient(this.bossX, sy + bob, drawR * 0.2, this.bossX, sy + bob, drawR * 2.2);
    hg.addColorStop(0, telegraph ? 'rgba(255, 70, 100, 0.34)' : 'rgba(4, 6, 18, 0.55)');
    hg.addColorStop(1, 'rgba(4, 6, 18, 0)');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(this.bossX, sy + bob, drawR * 2.2, 0, Math.PI * 2);
    ctx.fill();
    drawFish(ctx, sp, {
      x: this.bossX,
      y: sy + bob,
      scale,
      facing,
      phase: this.bossPhase * 3.2,
      glowBoost: 0.5 + progress * 0.5
    });
    // Glowing eyes
    const eyeX = this.bossX + facing * drawR * 0.55;
    const eyeY = sy + bob - drawR * 0.14;
    for (const dx of [-1, 1]) {
      const ex = eyeX + dx * drawR * 0.09 * facing;
      const eg = ctx.createRadialGradient(ex, eyeY, 1, ex, eyeY, drawR * 0.2);
      eg.addColorStop(0, telegraph ? 'rgba(255, 90, 110, 1)' : 'rgba(255, 220, 140, 0.95)');
      eg.addColorStop(1, 'rgba(255, 90, 110, 0)');
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.arc(ex, eyeY, drawR * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Subdued: a taut tether from the hook to the leviathan
    if (boss.phase === 'subdued') {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 227, 122, 0.8)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(this.hookX, this.hookY - this.cameraY);
      ctx.lineTo(this.bossX, sy + bob - drawR * 0.4);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawBossBanner(ctx: CanvasRenderingContext2D): void {
    const boss = this.boss;
    const def = this.bossDef;
    if (!boss || !def) return;
    const w = this.width;
    const telegraph = boss.phase === 'telegraph';
    if (!telegraph && this.bossBanner <= 0) return;

    ctx.save();
    ctx.textAlign = 'center';
    if (telegraph) {
      const left = Math.max(0, boss.timer) / BOSS_TELEGRAPH_SEC;
      const pulse = 1 + Math.sin(this.time * 18) * 0.05;
      const isPulse = isStarPulse(this.zoneId, boss.round);
      const warning = isPulse ? 'STAR PULSE - TUG!' : 'LEVIATHAN LUNGES - TUG!';
      if (isPulse) {
        ctx.strokeStyle = '#b5ecff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(this.hookX, this.hookY - this.cameraY, 18 + left * w * 0.55, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Red edge vignette
      const vg = ctx.createRadialGradient(w * 0.5, this.height * 0.5, Math.min(w, this.height) * 0.3, w * 0.5, this.height * 0.5, Math.max(w, this.height) * 0.7);
      vg.addColorStop(0, 'rgba(255, 60, 90, 0)');
      vg.addColorStop(1, `rgba(255, 60, 90, ${0.18 + 0.12 * Math.sin(this.time * 14)})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, this.height);
      ctx.translate(w * 0.5, this.height * 0.27);
      ctx.scale(pulse, pulse);
      ctx.font = `800 ${Math.max(18, Math.min(30, w * 0.07))}px Fredoka, Nunito, sans-serif`;
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(40, 6, 20, 0.9)';
      ctx.strokeText(warning, 0, 0);
      ctx.fillStyle = '#ffb3c1';
      ctx.fillText(warning, 0, 0);
      // Time bar
      const bw = Math.min(240, w * 0.6);
      ctx.fillStyle = 'rgba(20, 6, 14, 0.7)';
      ctx.fillRect(-bw / 2, 14, bw, 9);
      ctx.fillStyle = left > 0.35 ? '#ffd36a' : '#ff6a86';
      ctx.fillRect(-bw / 2, 14, bw * left, 9);
      ctx.font = '700 12px Fredoka, Nunito, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.strokeText('Press Tug or Space!', 0, 42);
      ctx.fillText('Press Tug or Space!', 0, 42);
    } else {
      ctx.globalAlpha = Math.min(1, this.bossBanner);
      ctx.font = `800 ${Math.max(16, Math.min(24, w * 0.06))}px Fredoka, Nunito, sans-serif`;
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(6, 12, 30, 0.9)';
      const text = boss.phase === 'subdued' ? `${def.name} subdued! Reel it home!` : `${def.name} stirs below...`;
      ctx.strokeText(text, w * 0.5, this.height * 0.27);
      ctx.fillStyle = boss.phase === 'subdued' ? '#8ff7ff' : '#ff9fb2';
      ctx.fillText(text, w * 0.5, this.height * 0.27);
    }
    ctx.restore();
  }

  private drawDiveWeather(ctx: CanvasRenderingContext2D, surfaceSY: number, depthFrac: number): void {
    const w = this.width;
    const h = this.height;
    const t = this.time;
    const surfaceFade = Math.max(0.15, 1 - depthFrac * 0.75);
    ctx.save();

    if (this.weatherId === 'sunburst') {
      const topY = Math.max(0, surfaceSY - 120);
      const glowH = Math.min(h * 0.55, 280);
      const g = ctx.createLinearGradient(0, topY, 0, topY + glowH);
      g.addColorStop(0, `rgba(255, 236, 158, ${(0.14 * surfaceFade).toFixed(3)})`);
      g.addColorStop(0.6, `rgba(255, 224, 130, ${(0.06 * surfaceFade).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255, 224, 130, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, topY, w, glowH);

      for (let i = 0; i < 10; i++) {
        const seed = i * 1.9;
        const x = ((i * 0.11 + t * 0.014) % 1) * w;
        const y = Math.max(12, surfaceSY + 16) + ((i * 29) % 140) + Math.sin(t * 1.5 + seed) * 5;
        if (y > h) continue;
        const alpha = (0.18 + 0.25 * (0.5 + 0.5 * Math.sin(t * 2.5 + seed))) * surfaceFade;
        ctx.fillStyle = `rgba(255, 242, 178, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, 1.5 + (i % 2) * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (this.weatherId === 'reef_drizzle') {
      if (surfaceSY > -40) {
        // Rain streaks falling into the waterline
        ctx.strokeStyle = 'rgba(218, 246, 255, 0.34)';
        ctx.lineWidth = 1.2;
        ctx.lineCap = 'round';
        const rainBottom = Math.max(24, surfaceSY + 34);
        for (let i = 0; i < 22; i++) {
          const cycle = (t * (1.85 + (i % 4) * 0.25) + i * 0.31) % 1;
          const sx = ((i * 0.053 + 0.04) % 1) * w;
          const sy = cycle * rainBottom;
          const len = 11 + (i % 3) * 4;
          ctx.globalAlpha = 0.2 + (1 - cycle) * 0.28;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - len * 0.26, sy + len);
          ctx.stroke();
        }
        // Surface ripples along the waterline
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1.3;
        for (let i = 0; i < 6; i++) {
          const phase = (t * 0.72 + i * 0.41) % 1;
          const rx = w * (0.1 + ((i * 0.16) % 0.8));
          const ry = surfaceSY + 4 + (i % 2) * 4;
          ctx.strokeStyle = `rgba(230, 250, 255, ${((1 - phase) * 0.42).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(rx, ry, 7 + phase * 22, 2 + phase * 5, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    } else if (this.weatherId === 'biolum_fog') {
      // Drifting translucent teal/lavender mist veil across upper/mid water
      const startY = Math.max(0, surfaceSY - 24);
      const mistBands = [
        { yOff: 46, color: 'rgba(110, 238, 224, 0.1)', speed: 0.2, h: 52 },
        { yOff: 140, color: 'rgba(182, 148, 255, 0.09)', speed: -0.16, h: 60 },
        { yOff: 240, color: 'rgba(104, 228, 236, 0.08)', speed: 0.14, h: 48 }
      ];
      for (let i = 0; i < mistBands.length; i++) {
        const b = mistBands[i];
        const by = startY + b.yOff + Math.sin(t * 0.5 + i * 1.8) * 10;
        if (by - b.h > h || by + b.h < 0) continue;
        const g = ctx.createLinearGradient(0, by - b.h * 0.5, 0, by + b.h * 0.5);
        g.addColorStop(0, 'rgba(120, 235, 230, 0)');
        g.addColorStop(0.5, b.color);
        g.addColorStop(1, 'rgba(175, 148, 255, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, by - b.h * 0.5, w, b.h);
      }
      for (let i = 0; i < 12; i++) {
        const seed = i * 2.1;
        const x = ((i * 0.089 + Math.sin(t * 0.24 + seed) * 0.03 + 1) % 1) * w;
        const y = ((i * 67 + t * 8) % h);
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + seed);
        const col = i % 2 === 0 ? '130, 252, 232' : '202, 168, 255';
        ctx.fillStyle = `rgba(${col}, ${(0.14 + pulse * 0.24).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, 1.6 + pulse * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (this.weatherId === 'spring_tide') {
      // Drifting translucent current ribbons across mid-water
      const waterTop = Math.max(0, surfaceSY + 24);
      for (let i = 0; i < 3; i++) {
        const baseY = waterTop + (h - waterTop) * (0.2 + i * 0.28);
        const ribbonW = w * 0.7;
        const offset = ((t * (54 + i * 15) + i * w * 0.44) % (w + ribbonW)) - ribbonW * 0.5;
        const grad = ctx.createLinearGradient(offset - ribbonW * 0.5, baseY, offset + ribbonW * 0.5, baseY);
        grad.addColorStop(0, 'rgba(170, 244, 255, 0)');
        grad.addColorStop(0.4, 'rgba(170, 244, 255, 0.14)');
        grad.addColorStop(0.6, 'rgba(218, 252, 255, 0.18)');
        grad.addColorStop(1, 'rgba(170, 244, 255, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 4 - i * 0.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        const startX = offset - ribbonW * 0.5;
        const endX = offset + ribbonW * 0.5;
        for (let x = startX; x <= endX; x += 20) {
          const wy = baseY + Math.sin(x * 0.022 - t * 2.6 + i * 1.6) * (6 + i * 2);
          if (x === startX) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      }
    } else if (this.weatherId === 'starfall') {
      // Twinkling sky stars when sky is visible
      if (surfaceSY > 10) {
        for (let i = 0; i < 14; i++) {
          const seed = i * 1.83;
          const sx = w * (0.06 + ((i * 0.073) % 0.88));
          const sy = 10 + ((i * 23) % Math.max(20, Math.floor(surfaceSY - 18)));
          const twinkle = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 3 + seed * 2), 2);
          const sz = 2.4 + (i % 3) * 1.2;
          ctx.save();
          ctx.translate(sx, sy);
          ctx.fillStyle = i % 2 === 0
            ? `rgba(255, 245, 190, ${(0.28 + twinkle * 0.58).toFixed(3)})`
            : `rgba(176, 248, 255, ${(0.28 + twinkle * 0.54).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(0, -sz);
          ctx.lineTo(sz * 0.24, -sz * 0.24);
          ctx.lineTo(sz, 0);
          ctx.lineTo(sz * 0.24, sz * 0.24);
          ctx.lineTo(0, sz);
          ctx.lineTo(-sz * 0.24, sz * 0.24);
          ctx.lineTo(-sz, 0);
          ctx.lineTo(-sz * 0.24, -sz * 0.24);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
      // Falling golden-cyan stardust streaks
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const cycle = (t * (0.38 + (i % 3) * 0.1) + i * 0.27) % 1;
        const sx = w * (0.14 + ((i * 0.18) % 0.78)) - cycle * 44;
        const sy = Math.max(0, surfaceSY - 120) + cycle * Math.min(h * 0.65, 320);
        const alpha = Math.sin(cycle * Math.PI) * 0.45 * surfaceFade;
        if (alpha <= 0.01) continue;
        const grad = ctx.createLinearGradient(sx + 20, sy - 26, sx, sy);
        grad.addColorStop(0, 'rgba(148, 242, 255, 0)');
        grad.addColorStop(0.6, `rgba(172, 246, 255, ${(alpha * 0.65).toFixed(3)})`);
        grad.addColorStop(1, `rgba(255, 242, 176, ${alpha.toFixed(3)})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sx + 20, sy - 26);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawBoatAndRod(ctx: CanvasRenderingContext2D, surfaceSY: number): void {
    const bx = this.width * 0.28;
    const by = surfaceSY - 6 + Math.sin(this.time * 2.1) * 3;
    ctx.save();

    // Cute wooden skiff hull
    ctx.fillStyle = '#9c5c39';
    ctx.beginPath();
    ctx.moveTo(bx - 56, by - 14);
    ctx.lineTo(bx + 54, by - 12);
    ctx.lineTo(bx + 36, by + 10);
    ctx.lineTo(bx - 42, by + 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c47d51';
    ctx.fillRect(bx - 52, by - 16, 104, 6);

    // Cozy angler silhouette
    ctx.fillStyle = '#1b3b52';
    ctx.beginPath();
    ctx.roundRect(bx - 8, by - 44, 18, 30, 8);
    ctx.fill();
    ctx.fillStyle = '#ffd5b8';
    ctx.beginPath();
    ctx.arc(bx + 2, by - 52, 9, 0, Math.PI * 2);
    ctx.fill();
    // Sun hat
    ctx.fillStyle = '#f2c76e';
    ctx.beginPath();
    ctx.ellipse(bx + 2, by - 58, 16, 4.5, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(bx + 2, by - 60, 8, Math.PI, 0);
    ctx.fill();

    // Flexing curved fishing rod reaching over center water (bends with aim/charge, whips on launch)
    const castFlex =
      this.phase === 'casting'
        ? this.castStage === 'aim'
          ? this.castAim * 18 + Math.sin(this.time * 4) * 3
          : Math.sin(this.phaseTimer * 9) * 26
        : 0;
    const tension = this.phase === 'reeling' ? 14 : 6;
    const tipX = this.width * 0.5 + castFlex * 0.4;
    const tipY = surfaceSY - 72 + tension;

    ctx.strokeStyle = '#d9a05b';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx + 8, by - 32);
    ctx.quadraticCurveTo(bx + 54, surfaceSY - 110 - castFlex * 0.3, tipX, tipY);
    ctx.stroke();

    ctx.restore();
  }

  private drawTideFeature(ctx: CanvasRenderingContext2D, feature: DiveTideFeature, sy: number): void {
    const isPool = feature.kind === 'side_pool';
    const color = isPool ? '#6fd6ff' : '#ffd37a';
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 3.2 + feature.phase);
    ctx.save();
    const g = ctx.createRadialGradient(feature.x, sy, 4, feature.x, sy, feature.radius * 1.6);
    g.addColorStop(0, isPool ? 'rgba(180, 245, 255, 0.34)' : 'rgba(255, 236, 180, 0.36)');
    g.addColorStop(0.55, isPool ? 'rgba(111, 214, 255, 0.24)' : 'rgba(255, 211, 122, 0.22)');
    g.addColorStop(1, 'rgba(111, 214, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(feature.x, sy, feature.radius * 1.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.globalAlpha = 0.7 + pulse * 0.28;
    ctx.setLineDash(isPool ? [] : [5, 5]);
    ctx.beginPath();
    ctx.arc(feature.x, sy, feature.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (isPool) {
      // Gentle side-pool wave rings.
      for (let i = 0; i < 2; i++) {
        const prog = (this.time * 0.7 + i * 0.5) % 1;
        ctx.globalAlpha = (1 - prog) * 0.6;
        ctx.beginPath();
        ctx.ellipse(feature.x, sy, 9 + prog * 18, 4 + prog * 8, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#d8f8ff';
      ctx.beginPath();
      ctx.arc(feature.x, sy - 2, 4.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Exposed cache: small open chest/lid diamond.
      const r = 12 + pulse * 2;
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = 'rgba(255, 220, 140, 0.42)';
      ctx.strokeStyle = '#ffe8aa';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(feature.x, sy - r);
      ctx.lineTo(feature.x + r * 1.1, sy);
      ctx.lineTo(feature.x, sy + r);
      ctx.lineTo(feature.x - r * 1.1, sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(feature.x, sy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.font = '700 11px Fredoka, Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(6, 24, 40, 0.88)';
    ctx.strokeText(feature.label, feature.x, sy + feature.radius + 17);
    ctx.fillStyle = color;
    ctx.fillText(feature.label, feature.x, sy + feature.radius + 17);
    ctx.restore();
  }

  private drawPool(ctx: CanvasRenderingContext2D, pool: DivePool, sy: number): void {
    const meta = POOL_META[pool.kind];
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 3 + pool.phase);
    ctx.save();
    const g = ctx.createRadialGradient(pool.x, sy, 4, pool.x, sy, pool.radius * 1.5);
    g.addColorStop(0, 'rgba(255,255,255,0.28)');
    g.addColorStop(0.6, meta.color + '55');
    g.addColorStop(1, meta.color + '00');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pool.x, sy, pool.radius * 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.65 + pulse * 0.3;
    ctx.beginPath();
    ctx.arc(pool.x, sy, pool.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.35 * (1 - pulse);
    ctx.beginPath();
    ctx.arc(pool.x, sy, pool.radius + 6 + pulse * 10, 0, Math.PI * 2);
    ctx.stroke();

    // Distinctive animated interior motifs for special pools
    if (pool.kind === 'thermal_updraft') {
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < 3; i++) {
        const prog = (this.time * 1.45 + pool.phase * 0.25 + i / 3) % 1;
        const cy = sy + pool.radius * 0.52 - prog * pool.radius * 1.04;
        const alpha = Math.sin(prog * Math.PI);
        ctx.globalAlpha = 0.25 + alpha * 0.72;
        ctx.beginPath();
        ctx.moveTo(pool.x - 10, cy + 5);
        ctx.lineTo(pool.x, cy - 4);
        ctx.lineTo(pool.x + 10, cy + 5);
        ctx.stroke();
      }
    } else if (pool.kind === 'pearl_geyser') {
      // Inner secondary ring
      ctx.strokeStyle = '#c8fff5';
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.45 + pulse * 0.3;
      ctx.beginPath();
      ctx.arc(pool.x, sy, pool.radius * 0.7, 0, Math.PI * 2);
      ctx.stroke();

      // 3 animated rising bubble/pearl dots
      const offsets = [-9, 0, 9];
      for (let i = 0; i < 3; i++) {
        const prog = (this.time * 1.15 + pool.phase * 0.3 + i * 0.33) % 1;
        const px = pool.x + offsets[i] + Math.sin(this.time * 4 + i * 2) * 2.2;
        const py = sy + pool.radius * 0.48 - prog * pool.radius * 0.96;
        const r = i === 1 ? 4.4 : 3.4;
        ctx.globalAlpha = 0.35 + Math.sin(prog * Math.PI) * 0.65;
        ctx.fillStyle = i === 1 ? '#fff4b8' : '#e0fffb';
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (pool.kind === 'sunken_reliquary') {
      // Rotating glowing diamond rune inside the ring
      ctx.save();
      ctx.translate(pool.x, sy);
      ctx.rotate(this.time * 0.85 + pool.phase);
      const r = 13 + pulse * 2.5;
      ctx.fillStyle = 'rgba(247, 200, 255, 0.22)';
      ctx.strokeStyle = '#fff0ff';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.72 + pulse * 0.28;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.72, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.72, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.globalAlpha = 1;
    ctx.font = '700 11px Fredoka, Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(6, 24, 40, 0.85)';
    ctx.strokeText(meta.label, pool.x, sy + pool.radius + 16);
    ctx.fillStyle = meta.color;
    ctx.fillText(meta.label, pool.x, sy + pool.radius + 16);
    ctx.restore();
  }

  private drawHook(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.translate(x, y);
    if (this.phase === 'snapped') {
      ctx.rotate(this.brokenHookRot);
      ctx.globalAlpha = 0.85;
    } else {
      ctx.rotate(Math.max(-0.32, Math.min(0.32, -this.hookVx * 0.0012)));
      if (this.invulnTimer > 0) {
        ctx.globalAlpha = 0.62 + 0.38 * Math.sin(this.time * 36);
      }
    }

    // Blessed Cast: radiant golden-aqua halo ring + orbiting sparkles around the hook
    if (this.modifiers.blessedCast && this.phase !== 'snapped') {
      const bp = 1 + Math.sin(this.time * 5.2) * 0.08;
      const halo = ctx.createRadialGradient(0, 2, 8, 0, 2, 36 * bp);
      halo.addColorStop(0, 'rgba(255, 248, 208, 0.06)');
      halo.addColorStop(0.55, 'rgba(255, 227, 122, 0.28)');
      halo.addColorStop(0.82, 'rgba(140, 247, 255, 0.2)');
      halo.addColorStop(1, 'rgba(140, 247, 255, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 2, 36 * bp, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 236, 150, 0.86)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 2, 29 * bp, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(150, 248, 255, 0.76)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([9, 7]);
      ctx.lineDashOffset = -this.time * 18;
      ctx.beginPath();
      ctx.arc(0, 2, 33.5 * bp, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      for (let i = 0; i < 5; i++) {
        const a = this.time * 2.6 + i * ((Math.PI * 2) / 5);
        const r = 30 + Math.sin(this.time * 4 + i) * 2.4;
        ctx.fillStyle = i % 2 === 0 ? '#fff3b0' : '#b8fbff';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r, 2 + Math.sin(a) * r, 1.8 + (i % 2) * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Iron Leader protective metallic/blue shield ring when charges remain!
    if (this.shieldCharges > 0 && this.phase !== 'snapped') {
      const pulse = 1 + Math.sin(this.time * 4.5) * 0.06;
      const sg = ctx.createRadialGradient(0, 2, 12, 0, 2, 29 * pulse);
      sg.addColorStop(0, 'rgba(92, 198, 255, 0.04)');
      sg.addColorStop(0.75, 'rgba(108, 212, 255, 0.24)');
      sg.addColorStop(1, 'rgba(108, 212, 255, 0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 2, 29 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(165, 232, 255, 0.86)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 2, 22 * pulse, 0, Math.PI * 2);
      ctx.stroke();

      if (this.shieldCharges >= 2) {
        ctx.strokeStyle = 'rgba(214, 246, 255, 0.7)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([7, 6]);
        ctx.beginPath();
        ctx.arc(0, 2, 26.5 * pulse, this.time * 1.4, this.time * 1.4 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Subtle crisp glint halo so hook pops cleanly against deep water
    const hg = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
    hg.addColorStop(0, this.phase === 'reeling' ? 'rgba(130, 252, 255, 0.5)' : 'rgba(255, 255, 255, 0.38)');
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();

    // Red-white bobber sinker bead
    ctx.fillStyle = '#ff6f61';
    ctx.beginPath();
    ctx.arc(0, -10, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff9f0';
    ctx.beginPath();
    ctx.arc(0, -10, 6.5, 0, Math.PI);
    ctx.fill();

    // Curved steel J-hook
    ctx.strokeStyle = '#eef8fc';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(0, 7);
    ctx.arc(6.5, 7, 6.5, Math.PI, 0, true);
    ctx.lineTo(13, 2);
    ctx.stroke();

    // Barb tip
    ctx.fillStyle = '#fff5b8';
    ctx.beginPath();
    ctx.moveTo(13, -1);
    ctx.lineTo(16.5, 5);
    ctx.lineTo(9.5, 5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  private drawPlume(ctx: CanvasRenderingContext2D, hz: DiveHazard, sy: number): void {
    const stage = getPlumeStage(hz.phase);
    const R = hz.radius;
    const t = this.time;
    ctx.save();
    ctx.translate(hz.x, sy);

    // Dark volcanic vent mound (always present)
    const drawMound = (crack: number): void => {
      ctx.fillStyle = '#2b2230';
      ctx.beginPath();
      ctx.moveTo(-R * 1.15, R * 0.7);
      ctx.quadraticCurveTo(-R * 0.8, -R * 0.1, -R * 0.38, -R * 0.4);
      ctx.lineTo(R * 0.38, -R * 0.4);
      ctx.quadraticCurveTo(R * 0.8, -R * 0.1, R * 1.15, R * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.moveTo(-R * 0.9, R * 0.5);
      ctx.quadraticCurveTo(-R * 0.62, -R * 0.1, -R * 0.34, -R * 0.36);
      ctx.lineTo(-R * 0.2, -R * 0.36);
      ctx.quadraticCurveTo(-R * 0.5, 0, -R * 0.6, R * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 140, 70, ${crack})`;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-R * 0.1, -R * 0.36);
      ctx.lineTo(-R * 0.2, -R * 0.05);
      ctx.lineTo(R * 0.05, R * 0.25);
      ctx.moveTo(R * 0.4, R * 0.1);
      ctx.lineTo(R * 0.55, R * 0.4);
      ctx.stroke();
      ctx.fillStyle = '#17111c';
      ctx.beginPath();
      ctx.ellipse(0, -R * 0.4, R * 0.38, R * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
    };

    if (stage === 'dormant') {
      drawMound(0.3 + Math.sin(t * 2 + hz.id) * 0.08);
    } else if (stage === 'telegraph') {
      const u = (((hz.phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
      const prog = Math.min(1, Math.max(0, (u - 0.45) / 0.2));
      const rumble = Math.sin(t * 60) * (1 + prog * 1.5);
      ctx.translate(rumble * 0.5, 0);
      // Pulsing amber core glow
      const pulse = 0.6 + Math.sin(t * 14) * 0.25;
      const cg = ctx.createRadialGradient(0, -R * 0.4, 2, 0, -R * 0.4, R * 1.4);
      cg.addColorStop(0, `rgba(255, 190, 70, ${0.55 * pulse + 0.2 * prog})`);
      cg.addColorStop(1, 'rgba(255, 140, 50, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, -R * 0.4, R * 1.4, 0, Math.PI * 2);
      ctx.fill();
      drawMound(0.7 + prog * 0.3);
      // Expanding dashed warning ring aligned to the lethal collision radius
      ctx.save();
      ctx.strokeStyle = `rgba(255, 190, 80, ${0.55 + prog * 0.4})`;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 5]);
      ctx.lineDashOffset = -t * 20;
      ctx.beginPath();
      ctx.arc(0, 0, R * (0.7 + prog * 0.42), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = `rgba(255, 210, 100, ${0.6 + 0.3 * pulse})`;
      ctx.beginPath();
      ctx.ellipse(0, -R * 0.4, R * 0.28, R * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Erupting: fiery burst centered on (0, 0) matching the collision circle
      const eg = ctx.createRadialGradient(0, 0, 2, 0, 0, R * 1.45);
      eg.addColorStop(0, 'rgba(255, 240, 190, 0.95)');
      eg.addColorStop(0.45, 'rgba(255, 120, 50, 0.62)');
      eg.addColorStop(1, 'rgba(255, 50, 40, 0)');
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.45, 0, Math.PI * 2);
      ctx.fill();
      drawMound(1);
      const tongues = 6;
      for (let i = 0; i < tongues; i++) {
        const f = i / (tongues - 1) - 0.5;
        const h = R * (1.0 + Math.sin(t * 11 + i * 1.7) * 0.18) * (1 - Math.abs(f) * 0.55);
        const bx = f * R * 1.05;
        const sway = Math.sin(t * 9 + i) * R * 0.12;
        ctx.fillStyle = i % 2 ? '#ff4b2e' : '#ff8a3a';
        ctx.beginPath();
        ctx.moveTo(bx - R * 0.2, -R * 0.12);
        ctx.quadraticCurveTo(bx - R * 0.16 + sway, -h * 0.58 - R * 0.1, bx + sway * 1.2, -h - R * 0.16);
        ctx.quadraticCurveTo(bx + R * 0.16 + sway, -h * 0.58 - R * 0.1, bx + R * 0.2, -R * 0.12);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#fff2b8';
      ctx.beginPath();
      ctx.ellipse(0, -R * 0.1, R * 0.48, R * 0.52 + Math.sin(t * 12) * 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 90, 60, 0.9)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.08, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Faint lane + trail for patrolling hazards so their path is readable before they cross. */
  private drawHazardLane(ctx: CanvasRenderingContext2D, hz: DiveHazard, sy: number): void {
    if (hz.kind !== 'eel' && hz.kind !== 'barracuda') return;
    const ahead = this.phase === 'reeling' ? this.hookY - hz.y : hz.y - this.hookY;
    if (ahead < -40 || ahead > 520) return;
    const near = Math.max(0, Math.min(1, 1 - Math.max(0, ahead) / 520));
    ctx.save();
    ctx.lineCap = 'round';
    ctx.setLineDash([6, 10]);
    ctx.lineDashOffset = -this.time * 18 * (hz.vx >= 0 ? 1 : -1);
    ctx.strokeStyle = `rgba(255, 110, 140, ${(0.07 + near * 0.13).toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(30, sy);
    ctx.lineTo(this.width - 30, sy);
    ctx.stroke();
    ctx.setLineDash([]);
    // Streak trailing behind the swimmer, pointing back along its lane.
    const dir = hz.vx >= 0 ? 1 : -1;
    const tail = 70 + near * 40;
    const g = ctx.createLinearGradient(hz.x, 0, hz.x - dir * tail, 0);
    g.addColorStop(0, `rgba(255, 110, 140, ${(0.22 + near * 0.18).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255, 110, 140, 0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = hz.radius * 0.9;
    ctx.beginPath();
    ctx.moveTo(hz.x, sy);
    ctx.lineTo(hz.x - dir * tail, sy);
    ctx.stroke();
    ctx.restore();
  }

  private drawHazard(ctx: CanvasRenderingContext2D, hz: DiveHazard, sy: number): void {
    if (hz.kind === 'plume') {
      this.drawPlume(ctx, hz, sy);
      return;
    }
    ctx.save();
    ctx.translate(hz.x, sy);

    // Subtle danger outline glow so losing a dive always feels fair!
    const dg = ctx.createRadialGradient(0, 0, 4, 0, 0, hz.radius * 1.9);
    dg.addColorStop(0, 'rgba(255, 74, 114, 0.36)');
    dg.addColorStop(1, 'rgba(255, 74, 114, 0)');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(0, 0, hz.radius * 1.9, 0, Math.PI * 2);
    ctx.fill();

    if (hz.kind === 'jelly') {
      const pulse = 1 + Math.sin(hz.phase) * 0.1;
      ctx.strokeStyle = '#ff6b9d';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      for (let t = -2; t <= 2; t++) {
        ctx.beginPath();
        ctx.moveTo(t * 5, 4);
        ctx.quadraticCurveTo(
          t * 6 + Math.sin(hz.phase + t) * 7,
          16,
          t * 5 - Math.sin(hz.phase * 1.3 + t) * 6,
          28
        );
        ctx.stroke();
      }
      ctx.fillStyle = '#ff4d88';
      ctx.beginPath();
      ctx.ellipse(0, 0, hz.radius * pulse, (hz.radius * 0.72) / pulse, 0, Math.PI, 0);
      ctx.quadraticCurveTo(hz.radius * 0.4, 7, 0, 4);
      ctx.quadraticCurveTo(-hz.radius * 0.4, 7, -hz.radius * pulse, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffd1e0';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (hz.kind === 'urchin') {
      ctx.rotate(this.time * 0.4 + hz.id);
      ctx.strokeStyle = '#2d1a3d';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      for (let s = 0; s < 10; s++) {
        const a = (s / 10) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * (hz.radius + 7), Math.sin(a) * (hz.radius + 7));
        ctx.stroke();
        ctx.fillStyle = '#ff6e8e';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * (hz.radius + 7), Math.sin(a) * (hz.radius + 7), 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#4e2c6b';
      ctx.beginPath();
      ctx.arc(0, 0, hz.radius * 0.74, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff9bb3';
      ctx.beginPath();
      ctx.arc(-4, -4, 3.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (hz.kind === 'eel') {
      // Electric Eel: long narrow ribbon with a cyan/yellow electric glow
      ctx.scale(hz.facing, 1);
      const zap = 0.5 + 0.5 * Math.sin(this.time * 14 + hz.id);
      const eg = ctx.createRadialGradient(0, 0, 4, 0, 0, 40);
      eg.addColorStop(0, `rgba(120, 250, 255, ${0.35 + zap * 0.3})`);
      eg.addColorStop(1, 'rgba(120, 250, 255, 0)');
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.arc(0, 0, 40, 0, Math.PI * 2);
      ctx.fill();
      // Wavy body made of tapering segments
      for (let i = 0; i < 9; i++) {
        const t = i / 8;
        const bx = 20 - t * 46;
        const by = Math.sin(hz.phase * 2.6 - t * 5) * (3 + t * 6);
        const rad = 6.4 - t * 3.8;
        ctx.fillStyle = i % 2 === 0 ? '#1f3a6e' : '#27508a';
        ctx.beginPath();
        ctx.arc(bx, by, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe66b';
        ctx.beginPath();
        ctx.arc(bx, by + rad * 0.45, rad * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }
      // Head, eye, crackling bolts
      ctx.fillStyle = '#2d5f9a';
      ctx.beginPath();
      ctx.ellipse(21, 0, 8, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff17a';
      ctx.beginPath();
      ctx.arc(24, -2, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = zap > 0.5 ? '#8ff9ff' : '#ffee66';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-6, -12);
      ctx.lineTo(-1, -7);
      ctx.lineTo(-5, -4);
      ctx.lineTo(1, 0);
      ctx.moveTo(8, 12);
      ctx.lineTo(4, 8);
      ctx.lineTo(9, 5);
      ctx.stroke();
    } else {
      // Snapping Barracuda / Reef Shark
      ctx.scale(hz.facing, 1);
      // Tail
      const wag = Math.sin(hz.phase * 2.2) * 5;
      ctx.fillStyle = '#334d63';
      ctx.beginPath();
      ctx.moveTo(-20, 0);
      ctx.lineTo(-34, -10 + wag);
      ctx.lineTo(-34, 10 + wag);
      ctx.closePath();
      ctx.fill();
      // Dorsal fin
      ctx.beginPath();
      ctx.moveTo(-4, -7);
      ctx.lineTo(-10, -21);
      ctx.lineTo(8, -7);
      ctx.closePath();
      ctx.fill();
      // Sleek body
      ctx.fillStyle = '#3d5e75';
      ctx.beginPath();
      ctx.ellipse(0, 0, 24, 9.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c8d9e6';
      ctx.beginPath();
      ctx.ellipse(2, 4.5, 19, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
      // Menacing amber eye & little grin teeth
      ctx.fillStyle = '#ffdd66';
      ctx.beginPath();
      ctx.arc(15, -2.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#18101c';
      ctx.beginPath();
      ctx.arc(16, -2.5, 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ff708c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(14, 4);
      ctx.lineTo(24, 3);
      ctx.stroke();
    }

    ctx.restore();
  }
}
