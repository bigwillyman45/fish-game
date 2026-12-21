import { audio } from '../audio';
import { drawGarden } from './garden';
import {
  DECOR_MAP,
  FEED_BOND_XP,
  HUNGER_DRAIN_PER_SEC,
  HUNGRY_THRESHOLD,
  SPECIES_MAP,
  THEME_MAP,
  feedXpFor,
  getBondPearlMultiplier,
  getCollectionPearlMultiplier,
  getDecorPearlMultiplier,
  getPlayerLevelPearlBonus
} from '../data/catalog';
import type {
  CompanionId,
  DecorDef,
  DecorTapResult,
  FishInstance,
  FishSpecies,
  FishTrait,
  SaveState,
  TankRoleId
} from '../types';
import {
  getAutoCollectIntervalSec,
  getCompanionHungerDrainMult,
  getCompanionPearlMultiplier,
  getFishTrait
} from '../data/companions';
import { clampDecorX, getDecorPlacement } from '../data/tanks';
import { fishPearlBonus, type MorphId } from '../data/hatchery';
import { getMuseumTankBonusPct, getOceanWeather, type WeatherId } from '../data/ocean';
import { getDyedSpecies } from '../data/customization';
import type { AccessoryId, DyeId } from '../data/customization';
import {
  COMPANION_BOND_XP,
  evaluateTankSynergies,
  getEcosystemHungerDrainMult,
  getEcosystemPearlMultiplier,
  isOceanBreezeActive
} from '../data/ecosystem';
import { getSpeciesTankRole } from '../data/fishRoles';
import { drawFish } from './fishRenderer';

interface SwimFish {
  uid: string;
  speciesId: string;
  sizeFactor: number;
  morph?: MorphId;
  dyeId?: DyeId;
  accessoryId?: AccessoryId;
  trait: FishTrait;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  phase: number;
  happyTimer: number;
  pearlCooldown: number;
  hungerTimer: number;
  hunger: number;
  wanderTimer: number;
  targetX: number;
  targetY: number;
  /** Per-fish active Tank Role timer (staggered by uid, paused while hungry). */
  roleCooldown: number;
  /** Orb reserved by a Pearl Diver fish while swooping in. */
  harvesterTargetId: number | null;
  /** Subtle Reef Sentinel protective shimmer timer. */
  guardianShimmer: number;
  /** Per-fish tap flare throttle (min 3s per guardian). */
  guardianTapCooldown: number;
}

interface FoodFlake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  wobble: number;
  size: number;
  life: number;
}

interface PearlOrb {
  id: number;
  x: number;
  y: number;
  vy: number;
  bobPhase: number;
  value: number;
  radius: number;
  life: number;
  age: number;
  golden: boolean;
  reservedByUid?: string;
  reserveUntil?: number;
}

interface ForageBubble {
  id: number;
  kind: 'bait' | 'food';
  x: number;
  y: number;
  vy: number;
  radius: number;
  wobble: number;
  life: number;
}

export type ForageBubbleKind = ForageBubble['kind'];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  kind: 'bubble' | 'sparkle' | 'heart' | 'ripple' | 'text';
  text?: string;
}

interface AmbientBubble {
  x: number;
  y: number;
  r: number;
  speed: number;
  wobble: number;
  alpha: number;
}

interface Plankton {
  x: number;
  y: number;
  r: number;
  speed: number;
  phase: number;
  alpha: number;
}

export interface AquariumCallbacks {
  onCollectPearl: (amount: number) => void;
  onSelectFish: (fish: FishInstance | null) => void;
  onPendingChanged: (pending: number) => void;
  onTryConsumeFood: () => boolean;
  /** bondXpGain is granted for every eaten flake; playerXpGain only for a meaningful meal. */
  onFishFed: (fishUid: string, bondXpGain: number, playerXpGain: number) => void;
  /** Called when the player taps a decorative item placed in the tank. */
  onDecorTapped: (decorId: string) => DecorTapResult;
  onCompanionCollectPearl?: (amount: number) => void;
  onSelectDecor?: (decorId: string | null) => void;
  onMoveDecor?: (decorId: string, x: number) => void;
  onCompanionTapped?: (companionId: CompanionId) => void;
  /** Called when a fish is petted; rewarded grants bond XP and maybe a gift. */
  onFishPetted?: (fishUid: string) => { rewarded: boolean; bondGain: number; giftText?: string };
  /** Called when rapid manual pearl pickups reach a combo; bonusPearls is credited once. */
  onPearlCombo?: (comboCount: number, bonusPearls: number) => void;
  /** Purifier role pulse: restore this much Water Clarity. */
  onRoleWaterClean?: (amount: number) => void;
  /** Tide Muse role pulse: add this much Tide Blessing charge. */
  onRoleTideCharge?: (amount: number) => void;
  /** Reef Scavenger Forage Bubble popped: grant reward and return its floating label. */
  onForageBubblePopped?: (kind: ForageBubbleKind) => { label: string };
  /** Shoal Mentor role pulse: bond every tankmate; returns how many tankmates bonded. */
  onRoleMentorPulse?: (sourceUid: string) => number;
}

const SHELTER_KINDS = new Set(['driftwood', 'kelp', 'coral_fan', 'anemone', 'ruins', 'lantern_post']);

// --- Specialist Reef Tank Role tuning -------------------------------------
const ROLE_INTERVAL_SEC: Record<TankRoleId, number> = {
  cleaner: 14,
  harvester: 5,
  beacon: 15,
  forager: 45,
  mentor: 18,
  guardian: 3
};
const ROLE_FEEDBACK_GAP_SEC = 1.5;
const GUARDIAN_TAP_THROTTLE_SEC = 3;
const HARVESTER_RESERVE_SEC = 5;
const HARVESTER_BONUS_RATE = 0.15;
const ROLE_WATER_CLEAN_AMOUNT = 2.5;
const ROLE_TIDE_CHARGE_AMOUNT = 3;
// Settled pearl orbs: old enough AND resting slowly enough (midwater or on sand).
const ORB_SETTLE_AGE_SEC = 1.5;
const ORB_SETTLE_MAX_VY = 18;
const FORAGE_MAX_BUBBLES = 2;
const FORAGE_BUBBLE_RADIUS = 18;
const FORAGE_BUBBLE_LIFE = 18;

/** Stable 32-bit FNV-1a hash mapped to 0..1 for deterministic per-fish stagger. */
function hashUnit(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

export class AquariumScene {
  private width = 390;
  private height = 844;
  private time = 0;
  private swimmers: SwimFish[] = [];
  private flakes: FoodFlake[] = [];
  private pearls: PearlOrb[] = [];
  private particles: Particle[] = [];
  private ambientBubbles: AmbientBubble[] = [];
  private plankton: Plankton[] = [];
  private selectedUid: string | null = null;
  private pointerDown = false;
  private pointerMoved = false;
  private activePointerId: number | null = null;
  private pickedUpPearlThisGesture = false;
  private pearlCombo = 0;
  private pearlComboTimer = 0;
  private cleanSweepTimer = 0;
  private bondShimmerTimer = 0;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private dragOffsetX = 0;
  private passiveTimer = 0;
  private bubbleSpawnTimer = 0;
  private initialized = false;
  private callbacks: AquariumCallbacks;
  private lastSave: SaveState | null = null;
  private arrangeMode = false;
  private selectedDecorId: string | null = null;
  private draggingDecorId: string | null = null;
  private dragDecorPreviewX: number | null = null;
  private dragMoved = false;
  private lastTapX = 0;
  private lastTapY = 0;
  private interestTimer = 0;
  private crabX = 0.28;
  private crabFacing: 1 | -1 = 1;
  private crabWalkPhase = 0;
  private crabCollectTimer = 4.5;
  private crabHopTimer = 0;
  private shrimpX = 0.62;
  private shrimpFacing: 1 | -1 = -1;
  private shrimpPhase = 0;
  private shrimpHopTimer = 0;
  private shrimpSparkleTimer = 1.6;
  private starfishX = 0.78;
  private starfishHappyTimer = 0;
  private whale = { active: false, x: -120, y: 0.28, dir: 1 as 1 | -1, cooldown: 3.5, phase: 0, happyTimer: 0 };
  private whaleBubbleTimer = 0;
  private weatherOverride: WeatherId | null = null;

  // --- Specialist Reef roles, Forage Bubbles & atomic orb claims ----------
  private nextOrbId = 1;
  private nextForageBubbleId = 1;
  private forageBubbles: ForageBubble[] = [];
  private forageSpawnCount = 0;
  private harvesterBonusCarry = 0;
  /** Tank-wide feedback gate so role texts/ripples never spam the canvas. */
  private nextRoleFeedbackAt = 0;
  /** Forage Bubble armed on pointerdown (popped on a clean tap). */
  private armedBubbleId: number | null = null;
  /** Latches a popped bubble so lifting never drops food on the same gesture. */
  private consumedBubbleThisGesture = false;

  constructor(callbacks: AquariumCallbacks) {
    this.callbacks = callbacks;
  }

  resize(width: number, height: number): void {
    const prevW = this.width || width;
    const prevH = this.height || height;
    this.width = Math.max(240, width);
    this.height = Math.max(360, height);

    if (!this.initialized) {
      this.seedAmbient();
      this.initialized = true;
    } else {
      const sx = this.width / prevW;
      const sy = this.height / prevH;
      for (const f of this.swimmers) {
        f.x = Math.min(this.width - 36, Math.max(36, f.x * sx));
        f.y = Math.min(this.sandY() - 36, Math.max(96, f.y * sy));
        f.targetX = Math.min(this.width - 40, Math.max(40, f.targetX * sx));
        f.targetY = Math.min(this.sandY() - 40, Math.max(96, f.targetY * sy));
      }
      for (const b of this.ambientBubbles) {
        b.x *= sx;
        b.y *= sy;
      }
      for (const p of this.plankton) {
        p.x *= sx;
        p.y *= sy;
      }
    }
  }

  private sandY(): number {
    return this.height * 0.81;
  }

  private topSafeY(): number {
    return Math.max(88, this.height * 0.12);
  }

  private seedAmbient(): void {
    this.ambientBubbles = [];
    for (let i = 0; i < 20; i++) {
      this.ambientBubbles.push({
        x: Math.random() * this.width,
        y: Math.random() * this.sandY(),
        r: 2 + Math.random() * 5,
        speed: 18 + Math.random() * 28,
        wobble: Math.random() * Math.PI * 2,
        alpha: 0.16 + Math.random() * 0.3
      });
    }
    this.plankton = [];
    for (let i = 0; i < 28; i++) {
      this.plankton.push({
        x: Math.random() * this.width,
        y: this.topSafeY() * 0.6 + Math.random() * (this.sandY() - this.topSafeY() * 0.4),
        r: 1 + Math.random() * 2.1,
        speed: 4 + Math.random() * 9,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.15 + Math.random() * 0.38
      });
    }
  }

  setArrangeMode(enabled: boolean): void {
    if (enabled === this.arrangeMode) return;
    this.arrangeMode = enabled;
    this.handlePointerCancel();
    if (enabled) {
      if (this.selectedUid) {
        this.selectedUid = null;
        this.callbacks.onSelectFish(null);
      }
    } else {
      this.selectedDecorId = null;
      this.draggingDecorId = null;
      this.dragDecorPreviewX = null;
    }
  }

  setSelectedDecor(decorId: string | null): void {
    this.selectedDecorId = decorId;
  }

  setWeatherOverride(id: WeatherId | null): void {
    this.weatherOverride = id;
  }

  resetTransientVisuals(): void {
    this.handlePointerCancel();
    this.flakes = [];
    this.particles = [];
    this.forageBubbles = [];
    this.selectedUid = null;
    this.selectedDecorId = null;
    this.draggingDecorId = null;
    this.dragDecorPreviewX = null;
    this.interestTimer = 0;
    this.pearlCombo = 0;
    this.pearlComboTimer = 0;
    this.cleanSweepTimer = 0;
    // Clear orb reservations & harvester swoops; per-UID role cooldowns are retained.
    for (const orb of this.pearls) {
      delete orb.reservedByUid;
      delete orb.reserveUntil;
    }
    for (const s of this.swimmers) {
      s.harvesterTargetId = null;
    }
    this.harvesterBonusCarry = 0;
    this.nextRoleFeedbackAt = 0;
    this.armedBubbleId = null;
    this.consumedBubbleThisGesture = false;
  }

  /** Turquoise sparkle + rising bubble sweep across the glass, plus a happy hop for swimmers. */
  cleanTankVisuals(): void {
    this.cleanSweepTimer = 1.5;
    for (const s of this.swimmers) {
      s.happyTimer = Math.max(s.happyTimer, 1.8);
      s.vy -= 26;
    }
    const count = 38;
    for (let i = 0; i < count; i++) {
      const x = ((i + 0.5) / count) * this.width + (Math.random() - 0.5) * 14;
      const y = this.sandY() * (0.88 - ((i * 0.37) % 0.8));
      const turquoise = i % 3 === 0 ? '#9ff7ef' : i % 3 === 1 ? '#c8fff8' : '#7ce8dc';
      if (i % 4 === 0) {
        this.particles.push({
          x,
          y,
          vx: (Math.random() - 0.5) * 10,
          vy: -34 - Math.random() * 40,
          size: 2.2 + Math.random() * 3.4,
          color: '#e8ffff',
          alpha: 0.75,
          life: 1.2 + Math.random() * 0.7,
          maxLife: 1.9,
          kind: 'bubble'
        });
      } else {
        this.particles.push({
          x,
          y,
          vx: (Math.random() - 0.5) * 16,
          vy: -22 - Math.random() * 38,
          size: 2 + Math.random() * 3,
          color: turquoise,
          alpha: 1,
          life: 0.9 + Math.random() * 0.7,
          maxLife: 1.6,
          kind: 'sparkle'
        });
      }
    }
  }

  /** Resolved decor x in pixels (live drag preview aware). */
  private decorPx(d: DecorDef, save: SaveState | null): number {
    if (this.draggingDecorId === d.id && this.dragDecorPreviewX !== null) {
      return this.dragDecorPreviewX * this.width;
    }
    return getDecorPlacement(d.id, save?.decorLayout).x * this.width;
  }

  private decorFlipped(d: DecorDef, save: SaveState | null): boolean {
    return getDecorPlacement(d.id, save?.decorLayout).flipped;
  }

  private decorHitCenterX(d: DecorDef, save: SaveState | null): number {
    const fx = this.decorPx(d, save);
    if (d.kind === 'lantern_post') {
      return fx + (this.decorFlipped(d, save) ? -14 : 14) * d.scale;
    }
    return fx;
  }

  syncFish(save: SaveState): void {
    this.lastSave = save;
    const existing = new Map(this.swimmers.map((s) => [s.uid, s]));
    const next: SwimFish[] = [];
    const usableH = Math.max(120, this.sandY() - this.topSafeY() - 40);

    for (const inst of save.tankFish) {
      const sp = SPECIES_MAP[inst.speciesId];
      if (!sp) continue;
      const found = existing.get(inst.uid);
      if (found) {
        found.sizeFactor = inst.sizeFactor;
        found.morph = inst.morph;
        found.dyeId = inst.dyeId;
        found.accessoryId = inst.accessoryId;
        found.trait = getFishTrait(inst);
        found.hunger = Math.max(0, Math.min(100, inst.hunger));
        // Retain per-UID role cooldowns across syncs; only seed if missing.
        if (typeof found.roleCooldown !== 'number' || !Number.isFinite(found.roleCooldown)) {
          found.roleCooldown = this.seedRoleCooldown(inst.uid, getSpeciesTankRole(sp).id);
        }
        if (found.harvesterTargetId === undefined) found.harvesterTargetId = null;
        if (typeof found.guardianShimmer !== 'number') found.guardianShimmer = 0;
        if (typeof found.guardianTapCooldown !== 'number') found.guardianTapCooldown = 0;
        next.push(found);
      } else {
        const minY = this.topSafeY() + sp.depthPref[0] * usableH;
        const maxY = this.topSafeY() + sp.depthPref[1] * usableH;
        const x = 44 + Math.random() * Math.max(60, this.width - 88);
        const y = minY + Math.random() * Math.max(20, maxY - minY);
        const facing: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
        next.push({
          uid: inst.uid,
          speciesId: inst.speciesId,
          sizeFactor: inst.sizeFactor,
          morph: inst.morph,
          dyeId: inst.dyeId,
          accessoryId: inst.accessoryId,
          trait: getFishTrait(inst),
          x,
          y,
          vx: facing * (20 + Math.random() * 20),
          vy: (Math.random() - 0.5) * 10,
          facing,
          phase: Math.random() * Math.PI * 2,
          happyTimer: 1.4,
          pearlCooldown: 6 + Math.random() * 8,
          hungerTimer: 0,
          hunger: Math.max(0, Math.min(100, inst.hunger)),
          wanderTimer: 1.2 + Math.random() * 2.4,
          targetX: 48 + Math.random() * Math.max(60, this.width - 96),
          targetY: minY + Math.random() * Math.max(20, maxY - minY),
          roleCooldown: this.seedRoleCooldown(inst.uid, getSpeciesTankRole(sp).id),
          harvesterTargetId: null,
          guardianShimmer: 0,
          guardianTapCooldown: 0
        });
        this.spawnSparkles(x, y, sp.glowColor ?? '#9cf7ff', 6);
      }
    }
    this.swimmers = next;
    if (this.selectedUid && !save.tankFish.some((f) => f.uid === this.selectedUid)) {
      this.selectedUid = null;
      this.callbacks.onSelectFish(null);
    }
  }

  /** Deterministic staggered first-activation timer so a shoal never fires in sync. */
  private seedRoleCooldown(uid: string, roleId: TankRoleId): number {
    const base = ROLE_INTERVAL_SEC[roleId] ?? ROLE_INTERVAL_SEC.mentor;
    return base * (0.3 + 0.7 * hashUnit(`${roleId}:${uid}`));
  }

  private orbAge(orb: PearlOrb): number {
    const age = typeof orb.age === 'number' && Number.isFinite(orb.age) ? orb.age : 0;
    const life = typeof orb.life === 'number' && Number.isFinite(orb.life) ? orb.life : 0;
    // `life` mirrors `age` for spawned orbs; the max also keeps legacy orbs compatible.
    return Math.max(age, life);
  }

  /** An orb is settled when it has rested a beat AND slowed down (midwater or on sand). */
  private isOrbSettled(orb: PearlOrb): boolean {
    const vy = typeof orb.vy === 'number' && Number.isFinite(orb.vy) ? orb.vy : 0;
    return this.orbAge(orb) >= ORB_SETTLE_AGE_SEC && Math.abs(vy) <= ORB_SETTLE_MAX_VY;
  }

  private isOrbReservedByOther(orb: PearlOrb, uid: string): boolean {
    return !!orb.reservedByUid && orb.reservedByUid !== uid && (orb.reserveUntil ?? 0) > this.time;
  }

  /**
   * Single atomic remove-before-credit helper for every orb path
   * (manual pickup, Hermit Crab, Pearl Diver harvester, Collect All).
   * Returns the removed orb, or null if it was already claimed.
   */
  private takeOrb(orb: PearlOrb): PearlOrb | null {
    const idx = this.pearls.indexOf(orb);
    if (idx < 0) return null;
    this.pearls.splice(idx, 1);
    return orb;
  }

  /** Emits one cozy tank-wide role pulse (floating text + ripple), rate-limited. */
  private emitRoleFeedback(
    x: number,
    y: number,
    text: string,
    color: string,
    ripple = true
  ): boolean {
    if (this.time < this.nextRoleFeedbackAt) return false;
    this.nextRoleFeedbackAt = this.time + ROLE_FEEDBACK_GAP_SEC;
    this.spawnText(x, Math.max(this.topSafeY() + 14, y), text, color);
    if (ripple) {
      this.particles.push({
        x,
        y,
        vx: 0,
        vy: 0,
        size: 14,
        color,
        alpha: 0.7,
        life: 0.6,
        maxLife: 0.6,
        kind: 'ripple'
      });
    }
    return true;
  }

  getPendingPearls(): number {
    let sum = 0;
    for (const p of this.pearls) sum += p.value;
    return sum;
  }

  collectAllPearls(): number {
    if (this.pearls.length === 0) return 0;
    let total = 0;
    // Snapshot then atomically remove-before-credit every orb exactly once.
    for (const p of [...this.pearls]) {
      const taken = this.takeOrb(p);
      if (!taken) continue;
      total += taken.value;
      this.spawnSparkles(taken.x, taken.y, taken.golden ? '#ffe37a' : '#d6faff', 5);
      this.spawnText(taken.x, taken.y - 8, `+${taken.value}`, taken.golden ? '#ffe37a' : '#ffffff');
    }
    this.callbacks.onPendingChanged(this.getPendingPearls());
    this.callbacks.onCollectPearl(total);
    audio.playPearl(Math.min(5, Math.floor(total / 8)));
    return total;
  }

  /** Hide the hunger drop icons (Photo Studio). */
  showHungerCues = true;

  /**
   * Feed one specific swimmer: drops a small flake cluster just above it so it (or a close
   * neighbour) eats them through the normal flake path. Returns false, without spending food,
   * when that fish is not swimming here.
   */
  feedFishNear(uid: string): boolean {
    const s = this.swimmers.find((f) => f.uid === uid);
    if (!s) return false;
    const sp = SPECIES_MAP[s.speciesId];
    const lift = sp ? sp.baseSize * s.sizeFactor * 0.9 + 18 : 36;
    return this.dropFoodAt(s.x, s.y - lift);
  }

  dropFoodAt(x: number, y?: number): boolean {
    if (!this.callbacks.onTryConsumeFood()) return false;
    const dropX = Math.min(this.width - 28, Math.max(28, x));
    const dropY = Math.min(this.sandY() - 80, Math.max(this.topSafeY() - 10, y ?? this.topSafeY()));
    const count = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i++) {
      this.flakes.push({
        x: dropX + (Math.random() - 0.5) * 32,
        y: dropY + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 14,
        vy: 28 + Math.random() * 18,
        wobble: Math.random() * Math.PI * 2,
        size: 3.5 + Math.random() * 2.2,
        life: 14
      });
    }
    this.particles.push({
      x: dropX,
      y: dropY,
      vx: 0,
      vy: 0,
      size: 6,
      color: '#ffffff',
      alpha: 0.65,
      life: 0.45,
      maxLife: 0.45,
      kind: 'ripple'
    });
    audio.playFeed();
    return true;
  }

  celebrateNewFish(count: number): void {
    const cx = this.width * 0.5;
    const cy = this.height * 0.42;
    this.spawnSparkles(cx, cy, '#ffe780', Math.min(24, 8 + count * 4));
    for (let i = 0; i < Math.min(10, count * 3); i++) {
      this.particles.push({
        x: cx + (Math.random() - 0.5) * 120,
        y: cy + (Math.random() - 0.5) * 80,
        vx: (Math.random() - 0.5) * 20,
        vy: -30 - Math.random() * 35,
        size: 3 + Math.random() * 4,
        color: '#ffffff',
        alpha: 0.7,
        life: 1.4,
        maxLife: 1.4,
        kind: 'bubble'
      });
    }
  }

  handlePointerDown(x: number, y: number, pointerId?: number): void {
    if (pointerId !== undefined) {
      if (this.activePointerId !== null && this.activePointerId !== pointerId) return;
      this.activePointerId = pointerId;
    } else if (this.arrangeMode && this.pointerDown) {
      // Arrange mode grants exclusive pointer ownership to the first active pointer.
      return;
    }
    this.pointerDown = true;
    this.pointerMoved = false;
    this.pickedUpPearlThisGesture = false;
    this.consumedBubbleThisGesture = false;
    this.armedBubbleId = null;
    this.dragMoved = false;
    this.pointerDownX = x;
    this.pointerDownY = y;

    if (this.arrangeMode) {
      const save = this.lastSave;
      if (!save) return;
      const hit = this.findDecorAt(x, y, save, true);
      if (hit) {
        this.selectedDecorId = hit.id;
        this.draggingDecorId = hit.id;
        const curPx = this.decorPx(hit, save);
        this.dragOffsetX = curPx - x;
        this.dragDecorPreviewX = getDecorPlacement(hit.id, save.decorLayout).x;
        this.callbacks.onSelectDecor?.(hit.id);
      }
      return;
    }

    // Forage Bubbles take priority over the 36px pearl sweep on pointerdown:
    // arm the bubble and wait for a clean tap (movement > 10px switches to swiping).
    const bubble = this.findForageBubbleAt(x, y, FORAGE_BUBBLE_RADIUS + 12);
    if (bubble) {
      this.armedBubbleId = bubble.id;
      return;
    }

    // Immediately collect any pearl under finger; latch so lifting never drops food.
    if (this.tryCollectPearlNear(x, y, 36)) this.pickedUpPearlThisGesture = true;
  }

  handlePointerMove(x: number, y: number, pointerId?: number): void {
    if (!this.pointerDown) return;
    if (pointerId !== undefined && this.activePointerId !== null && pointerId !== this.activePointerId) return;
    const totalDist = Math.hypot(x - this.pointerDownX, y - this.pointerDownY);
    if (totalDist > 10) {
      this.pointerMoved = true;
      // Moving past the deadzone cancels a bubble arm and switches to swiping.
      if (this.armedBubbleId !== null) this.armedBubbleId = null;
    }
    if (this.arrangeMode) {
      if (this.draggingDecorId) {
        if (this.dragMoved || totalDist > 6) {
          this.dragMoved = true;
          this.dragDecorPreviewX = clampDecorX((x + this.dragOffsetX) / this.width);
        }
      }
      return;
    }
    if (!this.pointerMoved) return;
    // Swiping pops drifting Forage Bubbles cleanly and collects pearls.
    if (this.tryPopForageBubbleNear(x, y, 32)) {
      this.consumedBubbleThisGesture = true;
    }
    if (this.tryCollectPearlNear(x, y, 42)) this.pickedUpPearlThisGesture = true;
  }

  handlePointerCancel(pointerId?: number): void {
    if (pointerId !== undefined && this.activePointerId !== null && pointerId !== this.activePointerId) return;
    this.pointerDown = false;
    this.pointerMoved = false;
    this.activePointerId = null;
    this.pickedUpPearlThisGesture = false;
    this.armedBubbleId = null;
    this.consumedBubbleThisGesture = false;
    this.draggingDecorId = null;
    this.dragDecorPreviewX = null;
    this.dragMoved = false;
    this.dragOffsetX = 0;
  }

  // -------------------------------------------------------------------------
  // Forage Bubbles (Reef Scavenger role)
  // -------------------------------------------------------------------------

  private findForageBubbleAt(x: number, y: number, radius: number): ForageBubble | null {
    let best: ForageBubble | null = null;
    let bestD = Infinity;
    for (const b of this.forageBubbles) {
      const d = Math.hypot(x - b.x, y - b.y);
      if (d <= radius + b.radius && d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  private removeForageBubble(id: number): ForageBubble | null {
    const idx = this.forageBubbles.findIndex((b) => b.id === id);
    if (idx < 0) return null;
    const [b] = this.forageBubbles.splice(idx, 1);
    return b;
  }

  private popForageBubble(bubble: ForageBubble): void {
    const removed = this.removeForageBubble(bubble.id);
    if (!removed) return;
    const fallbackLabel = removed.kind === 'bait' ? '+1 🪱 Bait' : '+1 🥣 Food';
    const result = this.callbacks.onForageBubblePopped?.(removed.kind);
    const label = result?.label ?? fallbackLabel;
    const color = removed.kind === 'bait' ? '#ffd9a8' : '#c8f7ff';
    this.spawnSparkles(removed.x, removed.y, removed.kind === 'bait' ? '#ffcf8f' : '#d6fbff', 8);
    this.particles.push({
      x: removed.x,
      y: removed.y,
      vx: 0,
      vy: 0,
      size: removed.radius * 0.8,
      color: '#f4ffff',
      alpha: 0.8,
      life: 0.45,
      maxLife: 0.45,
      kind: 'ripple'
    });
    this.spawnText(removed.x, removed.y - removed.radius - 6, label, color);
    this.consumedBubbleThisGesture = true;
  }

  private tryPopForageBubbleNear(x: number, y: number, radius: number): boolean {
    const bubble = this.findForageBubbleAt(x, y, radius);
    if (!bubble) return false;
    this.popForageBubble(bubble);
    return true;
  }

  private tryPopArmedBubble(): boolean {
    if (this.armedBubbleId === null) return false;
    const id = this.armedBubbleId;
    this.armedBubbleId = null;
    const bubble = this.forageBubbles.find((b) => b.id === id);
    if (!bubble) return false;
    this.popForageBubble(bubble);
    return true;
  }

  handlePointerUp(x: number, y: number, save: SaveState, pointerId?: number): void {
    if (pointerId !== undefined && this.activePointerId !== null && pointerId !== this.activePointerId) return;
    this.lastSave = save;
    const wasTap = this.pointerDown && !this.pointerMoved;
    const wasDown = this.pointerDown;
    const pickedUpThisGesture = this.pickedUpPearlThisGesture;
    this.pointerDown = false;
    this.activePointerId = null;
    this.pickedUpPearlThisGesture = false;

    if (this.arrangeMode) {
      if (!wasDown) return;
      if (this.draggingDecorId) {
        const id = this.draggingDecorId;
        const nextX = clampDecorX((x + this.dragOffsetX) / this.width);
        const moved = this.dragMoved;
        this.draggingDecorId = null;
        this.dragDecorPreviewX = null;
        this.dragMoved = false;
        this.dragOffsetX = 0;
        if (moved) this.callbacks.onMoveDecor?.(id, nextX);
      } else if (wasTap) {
        this.selectedDecorId = null;
        this.callbacks.onSelectDecor?.(null);
      }
      return;
    }

    if (!wasTap) return;

    if (y > this.topSafeY() - 24 && y < this.sandY()) {
      this.lastTapX = x;
      this.lastTapY = y;
      this.interestTimer = 3.2;
    }

    // Strict tap priority:
    // Forage Bubble -> Pearl -> Fish -> Sand Companion -> Decor -> Whale
    // -> Selection dismissal -> Empty-water food.
    // 0. If this gesture already popped a bubble (or pops one now), latch the
    // gesture so lifting never drops food.
    if (this.consumedBubbleThisGesture) return;
    if (this.tryPopArmedBubble()) return;
    if (this.tryPopForageBubbleNear(x, y, 30)) return;

    // 1. Pearl pickup: if this gesture already picked up a pearl (or picks one
    // up now), consume the tap without dropping food.
    if (pickedUpThisGesture) return;
    if (this.tryCollectPearlNear(x, y, 38)) return;

    // 2. Shape-aware fish tap (elongated fish use wide ellipses; tall shapes use
    // bell/tentacle or crown/tail bounds instead of a hardcoded 42px circle).
    let hit: SwimFish | null = null;
    let bestScore = Infinity;
    for (const f of this.swimmers) {
      const sp = SPECIES_MAP[f.speciesId];
      if (!sp) continue;
      if (!this.isPointOnFish(x, y, f, sp)) continue;
      const r = Math.max(14, sp.baseSize * f.sizeFactor);
      const score = Math.hypot(x - f.x, y - f.y) / r;
      if (score < bestScore) {
        bestScore = score;
        hit = f;
      }
    }

    if (hit) {
      hit.happyTimer = 2.0;
      hit.vy -= 36;
      hit.vx += (Math.random() < 0.5 ? -1 : 1) * 28;
      this.selectedUid = hit.uid;

      // Reef Sentinel: throttled spine-flare ripple + protective shimmer on tap.
      const tappedRole = getSpeciesTankRole(SPECIES_MAP[hit.speciesId] ?? hit.speciesId);
      if (
        tappedRole.id === 'guardian' &&
        hit.guardianTapCooldown <= 0 &&
        hit.hunger >= HUNGRY_THRESHOLD
      ) {
        hit.guardianTapCooldown = GUARDIAN_TAP_THROTTLE_SEC;
        hit.guardianShimmer = 2.4;
        hit.happyTimer = Math.max(hit.happyTimer, 2.4);
        this.emitRoleFeedback(hit.x, hit.y - 42, '🛡️', '#c7d6ff', true);
      }
      const glow = SPECIES_MAP[hit.speciesId]?.glowColor ?? '#ffffff';
      switch (hit.trait) {
        case 'curious':
          this.spawnSparkles(hit.x, hit.y, glow, 12);
          this.spawnText(hit.x, hit.y - 26, '✦', '#fff3b0');
          audio.playBubble(1.3);
          break;
        case 'playful':
          hit.vy -= 30;
          hit.vx += (hit.facing as number) * 40;
          for (let i = 0; i < 4; i++) {
            this.particles.push({
              x: hit.x + (Math.random() - 0.5) * 24,
              y: hit.y + (Math.random() - 0.5) * 12,
              vx: (Math.random() - 0.5) * 20,
              vy: -40 - Math.random() * 30,
              size: 2.5 + Math.random() * 3.5,
              color: '#e8ffff',
              alpha: 0.6,
              life: 1.3,
              maxLife: 1.3,
              kind: 'bubble'
            });
          }
          this.spawnHeart(hit.x, hit.y - 22);
          this.spawnSparkles(hit.x, hit.y, glow, 4);
          audio.playBubble(1.5);
          break;
        case 'shy':
          hit.vx += (hit.x > this.width / 2 ? 1 : -1) * 70;
          hit.vy *= 0.4;
          this.spawnHeart(hit.x, hit.y - 22);
          this.particles.push({
            x: hit.x,
            y: hit.y - 14,
            vx: 0,
            vy: -22,
            size: 10,
            color: '#ffb3c6',
            alpha: 1,
            life: 1.1,
            maxLife: 1.1,
            kind: 'heart'
          });
          audio.playBubble(0.9);
          break;
        default:
          hit.vy *= 0.3;
          hit.vx *= 0.5;
          this.spawnText(hit.x, hit.y - 26, '♪', '#d6f7ff');
          this.spawnHeart(hit.x, hit.y - 22);
          this.spawnSparkles(hit.x, hit.y, glow, 3);
          audio.playBubble(0.8);
          break;
      }
      const pet = this.callbacks.onFishPetted?.(hit.uid);
      if (pet?.rewarded) {
        this.spawnText(hit.x, hit.y - 44, `+${pet.bondGain} \u2665`, '#ffb3c6');
        if (pet.giftText) {
          this.spawnText(hit.x, hit.y - 62, pet.giftText, '#ffe37a');
        }
        this.spawnHeart(hit.x - 9, hit.y - 30);
        this.spawnHeart(hit.x + 10, hit.y - 24);
        this.spawnSparkles(hit.x, hit.y, '#ffd6e4', 7);
      }
      const inst = save.tankFish.find((i) => i.uid === hit!.uid) ?? null;
      this.callbacks.onSelectFish(inst);
      return;
    }

    // Sandbed companion critters (foreground)
    if (this.tryTapSandCompanion(x, y, save)) return;

    // Interactive decor (after pearls, fish, and sand critters)
    if (this.tryTapDecor(x, y, save)) return;

    // Deep backdrop companion (whale calf swims behind decor & fish)
    if (this.tryTapDeepCompanion(x, y, save)) return;

    // 6. If a fish was selected, this tap only clears the selection (no food drop).
    if (this.selectedUid) {
      this.selectedUid = null;
      this.callbacks.onSelectFish(null);
      return;
    }

    // 7. Empty water with no selection: drop cozy food flakes!
    if (y > this.topSafeY() - 24 && y < this.sandY()) {
      this.dropFoodAt(x, y);
    }
  }

  /** Shape-aware tap hit test so long/tall fish never clip against a 42px circle. */
  private isPointOnFish(x: number, y: number, f: SwimFish, sp: FishSpecies): boolean {
    const r = Math.max(sp.baseSize * f.sizeFactor, 16);
    const dx = x - f.x;
    const dy = y - f.y;
    const inEllipse = (cx: number, cy: number, rx: number, ry: number): boolean => {
      const ux = (dx - cx) / rx;
      const uy = (dy - cy) / ry;
      return ux * ux + uy * uy <= 1;
    };
    switch (sp.shape) {
      case 'whale':
        return inEllipse(0, 0, 1.2 * r, 0.7 * r) || inEllipse(-1.32 * r * f.facing, 0, 0.46 * r, 0.66 * r);
      case 'eel':
      case 'dragon':
        // Elongated horizontal ribbon / leafy dragon.
        return inEllipse(0, 0, r * 1.22, r * 0.66) || Math.hypot(dx, dy) <= Math.max(28, r * 0.55);
      case 'jellyfish':
        // Bell dome + trailing tentacle column.
        if (inEllipse(0, -r * 0.28, r * 0.84, r * 0.54)) return true;
        if (Math.abs(dx) <= r * 0.74 && dy >= -r * 0.04 && dy <= r * 1.25) return true;
        return Math.hypot(dx, dy) <= Math.max(28, r * 0.7);
      case 'seahorse':
        // Tall head + curled tail column.
        return inEllipse(0.1 * r, -0.05 * r, r * 0.56, r * 1.08) || Math.hypot(dx, dy) <= Math.max(28, r * 0.6);
      case 'nautilus':
        // Spiral shell + peeking hood/tentacles.
        return inEllipse(-0.08 * r, -0.08 * r, r * 0.92, r * 0.8) || inEllipse(0.52 * r, 0.26 * r, r * 0.6, r * 0.42);
      case 'lionfish':
        // Plump body + flared feather-spine crown.
        if (inEllipse(0.14 * r, 0.04 * r, r * 0.98, r * 0.68)) return true;
        return dx >= -r * 1.05 && dx <= r * 0.55 && dy >= -r * 1.25 && dy <= r * 0.12;
      case 'koi':
        // Plump carp + trailing forked tail.
        return inEllipse(0.04 * r, 0.02 * r, r * 1.14, r * 0.74) || inEllipse(-0.86 * r, 0.03 * r, r * 0.56, r * 0.54);
      case 'ray':
        return inEllipse(0.1 * r, 0, r * 1.15, r * 0.88);
      case 'octopus':
        return inEllipse(-0.06 * r, 0.06 * r, r * 0.86, r * 1.0);
      case 'turtle':
        return inEllipse(0.12 * r, -0.02 * r, r * 1.08, r * 0.7);
      case 'sleek':
        return inEllipse(0, 0, r * 1.28, r * 0.62);
      default:
        return inEllipse(0, 0, r * 1.08, r * 0.84);
    }
  }

  /** Horizontal swim margin from tank edges, shaped to the fish silhouette. */
  private swimHalfWidth(sp: FishSpecies, r: number): number {
    switch (sp.shape) {
      case 'whale':
        return Math.min(this.width / 2, r * 1.7);
      case 'eel':
        return Math.max(42, r * 1.2);
      case 'dragon':
        return Math.max(40, r * 1.22);
      case 'lionfish':
        return Math.max(34, r * 0.98);
      case 'koi':
        return Math.max(34, r * 1.02);
      case 'jellyfish':
        return Math.max(30, r * 0.84);
      case 'nautilus':
        return Math.max(30, r * 0.88);
      case 'sleek':
        return Math.max(34, r * 1.1);
      case 'octopus':
        return Math.max(30, r * 0.86);
      case 'turtle':
        return Math.max(32, r * 0.9);
      default:
        return Math.max(30, r);
    }
  }

  /** Minimum distance above the sandbed so trailing tails/tentacles never sink into sand. */
  private swimBottomPad(sp: FishSpecies, r: number): number {
    switch (sp.shape) {
      case 'whale':
        return r * 0.85;
      case 'jellyfish':
        return Math.max(30, r * 1.16);
      case 'eel':
        return Math.max(28, r * 0.58);
      case 'nautilus':
        return Math.max(28, r * 0.78);
      case 'koi':
        return Math.max(28, r * 0.82);
      case 'lionfish':
        return Math.max(28, r * 0.94);
      case 'seahorse':
        return Math.max(28, r * 0.92);
      case 'octopus':
        return Math.max(28, r * 0.72);
      default:
        return 26;
    }
  }

  /** Extra headroom below the HUD surface for tall shapes. */
  private swimTopPad(sp: FishSpecies, r: number): number {
    switch (sp.shape) {
      case 'whale':
        return r * 0.8;
      case 'jellyfish':
        return r * 0.72;
      case 'lionfish':
        return r * 0.95;
      case 'seahorse':
        return r * 0.75;
      default:
        return 0;
    }
  }

  private companionY(id: CompanionId): number {
    const sandTop = this.sandY();
    if (id === 'hermit_crab') {
      const hop = this.crabHopTimer > 0 ? Math.sin(Math.PI * (1 - this.crabHopTimer / 0.6)) * 26 : 0;
      return sandTop + 22 - hop;
    }
    if (id === 'cleaner_shrimp') {
      const hop = this.shrimpHopTimer > 0 ? Math.sin(Math.PI * (1 - this.shrimpHopTimer / 0.6)) * 30 : 0;
      return sandTop + 12 + Math.sin(this.shrimpPhase * 1.3) * 2.5 - hop;
    }
    if (id === 'sun_starfish') return sandTop + 34;
    return this.whale.y * this.height;
  }

  private tryTapSandCompanion(x: number, y: number, save: SaveState): boolean {
    const active = save.activeCompanions ?? [];
    const cands: Array<{ id: CompanionId; px: number; py: number; r: number }> = [];
    if (active.includes('hermit_crab')) cands.push({ id: 'hermit_crab', px: this.crabX * this.width, py: this.companionY('hermit_crab'), r: 30 });
    if (active.includes('cleaner_shrimp')) cands.push({ id: 'cleaner_shrimp', px: this.shrimpX * this.width, py: this.companionY('cleaner_shrimp'), r: 28 });
    if (active.includes('sun_starfish')) cands.push({ id: 'sun_starfish', px: this.starfishX * this.width, py: this.companionY('sun_starfish'), r: 32 });
    let best: (typeof cands)[number] | null = null;
    let bestD = Infinity;
    for (const c of cands) {
      const d = Math.hypot(x - c.px, y - c.py);
      if (d <= c.r && d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (!best) return false;
    switch (best.id) {
      case 'hermit_crab':
        this.crabHopTimer = 0.6;
        this.spawnSparkles(best.px, best.py - 8, '#ffb88c', 6);
        this.spawnHeart(best.px, best.py - 20);
        audio.playBubble(1.3);
        break;
      case 'cleaner_shrimp':
        this.shrimpHopTimer = 0.6;
        this.spawnSparkles(best.px, best.py - 8, '#9cffd8', 8);
        this.spawnHeart(best.px, best.py - 20);
        audio.playBubble(1.4);
        break;
      case 'sun_starfish':
        this.starfishHappyTimer = 1.6;
        this.spawnSparkles(best.px, best.py - 6, '#fff1a8', 9);
        this.spawnHeart(best.px, best.py - 22);
        audio.playBubble(1.1);
        break;
      default:
        break;
    }
    this.callbacks.onCompanionTapped?.(best.id);
    return true;
  }

  private tryTapDeepCompanion(x: number, y: number, save: SaveState): boolean {
    const active = save.activeCompanions ?? [];
    if (!active.includes('whale_calf') || !this.whale.active) return false;
    const wx = this.whale.x;
    const wy = this.companionY('whale_calf');
    const norm = ((x - wx) / 68) ** 2 + ((y - wy) / 30) ** 2;
    if (norm > 1) return false;
    this.whale.happyTimer = 2.2;
    this.spawnSparkles(wx, wy, '#bff3ff', 10);
    this.spawnHeart(wx, wy - 30);
    for (let i = 0; i < 6; i++) {
      this.particles.push({
        x: wx + (Math.random() - 0.5) * 60,
        y: wy - 10,
        vx: (Math.random() - 0.5) * 10,
        vy: -45 - Math.random() * 30,
        size: 3 + Math.random() * 4,
        color: '#e8ffff',
        alpha: 0.6,
        life: 1.8,
        maxLife: 1.8,
        kind: 'bubble'
      });
    }
    audio.playBubble(0.7);
    this.callbacks.onCompanionTapped?.('whale_calf');
    return true;
  }

  private findDecorAt(x: number, y: number, save: SaveState, byLayer: boolean): DecorDef | null {
    const sandTop = this.sandY();
    const rank: Record<string, number> = { front: 0, mid: 1, back: 2 };
    let best: DecorDef | null = null;
    let bestKey = Infinity;
    for (const id of save.activeDecor) {
      const d = DECOR_MAP[id];
      if (!d) continue;
      const anchorX = this.decorPx(d, save);
      const cx = this.decorHitCenterX(d, save);
      const halfW = Math.max(34, 42 * d.scale);
      const top = sandTop - 105 * d.scale;
      const hitBody = Math.abs(x - cx) <= halfW && y >= top && y <= sandTop + 26;
      const hitPill = byLayer && Math.abs(x - anchorX) <= Math.max(halfW, 32) && y >= sandTop + 24 && y <= sandTop + 54;
      if (hitBody || hitPill) {
        const dist = Math.min(Math.abs(x - cx), Math.abs(x - anchorX));
        const key = byLayer ? (rank[d.layer] ?? 3) * 10000 + dist : dist;
        if (key < bestKey) {
          bestKey = key;
          best = d;
        }
      }
    }
    return best;
  }

  private tryTapDecor(x: number, y: number, save: SaveState): boolean {
    const sandTop = this.sandY();
    let best: DecorDef | null = null;
    let bestDist = Infinity;
    for (const id of save.activeDecor) {
      const d = DECOR_MAP[id];
      if (!d) continue;
      const cx = this.decorHitCenterX(d, save);
      const halfW = Math.max(30, 36 * d.scale);
      const top = sandTop - 105 * d.scale;
      if (Math.abs(x - cx) <= halfW && y >= top && y <= sandTop + 10) {
        const dist = Math.abs(x - cx);
        if (dist < bestDist) {
          bestDist = dist;
          best = d;
        }
      }
    }
    if (!best) return false;
    const res = this.callbacks.onDecorTapped(best.id);
    if (res && res.triggered) this.playDecorEffect(best, res, save);
    return true;
  }

  private playDecorEffect(d: DecorDef, res: DecorTapResult, save: SaveState): void {
    const sandTop = this.sandY();
    const fx = this.decorPx(d, save);
    const midY = sandTop - 50 * d.scale;
    const glow = d.glowColor ?? d.primaryColor;
    const bubbles = (count: number, spread: number): void => {
      for (let i = 0; i < count; i++) {
        this.particles.push({
          x: fx + (Math.random() - 0.5) * spread,
          y: sandTop - 20 * d.scale - Math.random() * 30,
          vx: (Math.random() - 0.5) * 16,
          vy: -50 - Math.random() * 40,
          size: 2.5 + Math.random() * 4.5,
          color: '#e8ffff',
          alpha: 0.6,
          life: 1.6 + Math.random() * 1.0,
          maxLife: 2.6,
          kind: 'bubble'
        });
      }
    };
    if (res.effect === 'pearl') {
      const value = Math.max(1, Math.round(res.pearlValue ?? 4));
      this.spawnPearl(fx + 26, midY, value, value >= 20);
      this.spawnSparkles(fx, midY, '#fff3b0', 10);
      this.particles.push({
        x: fx,
        y: midY,
        vx: 0,
        vy: 0,
        size: 8,
        color: '#fff3b0',
        alpha: 0.7,
        life: 0.5,
        maxLife: 0.5,
        kind: 'ripple'
      });
      audio.playBubble(1.4);
    } else if (res.effect === 'bloom') {
      for (let i = 0; i < 4; i++) this.spawnHeart(fx + (Math.random() - 0.5) * 50, midY - Math.random() * 20);
      this.spawnSparkles(fx, midY, glow, 12);
      bubbles(6, 40);
      audio.playBubble(1.2);
    } else if (res.effect === 'tune') {
      bubbles(9, 36);
      for (let i = -1; i <= 1; i++) this.spawnText(fx + i * 20, midY - 20 + i * 9, '♪', '#fff4af');
    } else if (res.effect === 'bubbles') {
      bubbles(14, 30);
      this.spawnSparkles(fx, midY, '#e8ffff', 6);
      audio.playBubble(0.9);
    } else {
      this.spawnSparkles(fx, midY, glow, 8);
      bubbles(4, 30);
      audio.playBubble(1.1);
    }
    if (res.message) this.spawnText(fx, midY - 36 * d.scale, res.message, '#ffffff');
  }

  clearSelection(): void {
    this.selectedUid = null;
  }

  private tryCollectPearlNear(x: number, y: number, radius: number, automatic = false): boolean {
    let collected = 0;
    let lastX = x;
    let lastY = y;
    let anyGold = false;
    // Snapshot, then atomically remove-before-credit each matched orb. Manual
    // pickups deliberately preempt any active Harvester reservation.
    for (const p of [...this.pearls]) {
      if (Math.hypot(x - p.x, y - p.y) > radius + p.radius) continue;
      const taken = this.takeOrb(p);
      if (!taken) continue;
      for (const s of this.swimmers) {
        if (s.harvesterTargetId === taken.id) s.harvesterTargetId = null;
      }
      collected += taken.value;
      lastX = taken.x;
      lastY = taken.y;
      if (taken.golden) anyGold = true;
      this.spawnSparkles(taken.x, taken.y, taken.golden ? '#ffe37a' : '#e0faff', 6);
      this.spawnText(taken.x, taken.y - 10, `+${taken.value}`, taken.golden ? '#ffe37a' : '#ffffff');
    }
    if (collected > 0) {
      this.callbacks.onPendingChanged(this.getPendingPearls());
      this.callbacks.onCollectPearl(collected);
      if (!automatic) {
        this.pickedUpPearlThisGesture = true;
        if (this.pearlComboTimer <= 0) this.pearlCombo = 0;
        this.pearlCombo += 1;
        this.pearlComboTimer = 1.6;
        if (this.pearlCombo >= 3) {
          const combo = this.pearlCombo;
          const bonus = Math.max(1, Math.round(collected * Math.min(0.25, 0.1 + (combo - 3) * 0.05)));
          this.callbacks.onPearlCombo?.(combo, bonus);
          audio.playPearl(combo);
          this.spawnText(lastX, lastY - 28, `×${combo} Combo!`, '#ffe37a');
        } else {
          audio.playPearl(anyGold ? 4 : Math.floor(Math.random() * 4));
        }
      } else {
        audio.playPearl(anyGold ? 4 : Math.floor(Math.random() * 4));
      }
      this.particles.push({
        x: lastX,
        y: lastY,
        vx: 0,
        vy: 0,
        size: 8,
        color: anyGold ? '#ffe37a' : '#e8ffff',
        alpha: 0.75,
        life: 0.4,
        maxLife: 0.4,
        kind: 'ripple'
      });
      return true;
    }
    return false;
  }

  update(dt: number, save: SaveState): void {
    this.lastSave = save;
    this.time += dt;
    this.interestTimer = Math.max(0, this.interestTimer - dt);
    if (this.pearlComboTimer > 0) {
      this.pearlComboTimer -= dt;
      if (this.pearlComboTimer <= 0) this.pearlCombo = 0;
    }
    this.cleanSweepTimer = Math.max(0, this.cleanSweepTimer - dt);
    const hungerDrainMult =
      getCompanionHungerDrainMult(save.activeCompanions) * getEcosystemHungerDrainMult(save);
    const schooling = evaluateTankSynergies(save).activeIds.includes('schooling');
    const sandTop = this.sandY();
    const topY = this.topSafeY();
    const usableH = Math.max(120, sandTop - topY - 40);
    const decorMult = getDecorPearlMultiplier(save.activeDecor);
    const levelMult = getPlayerLevelPearlBonus(save.level);
    // Live drops use the same multiplier stack as calculateEffectiveTankPearlRate
    // (decor, level, collection, museum, companions, then ecosystem once).
    const collectionMult = getCollectionPearlMultiplier(save.discoveries);
    const museumMult = 1 + getMuseumTankBonusPct(save.museumClaimed) / 100;
    const pearlMult =
      decorMult *
      levelMult *
      collectionMult *
      museumMult *
      getCompanionPearlMultiplier(save.activeCompanions) *
      getEcosystemPearlMultiplier(save);
    const fishMap = new Map<string, FishInstance>();
    for (const inst of save.tankFish) {
      fishMap.set(inst.uid, inst);
    }

    // Ambient bubbles
    for (const b of this.ambientBubbles) {
      b.y -= b.speed * dt;
      b.wobble += dt * 1.8;
      b.x += Math.sin(b.wobble) * 10 * dt;
      if (b.y < 12) {
        b.y = sandTop - 6;
        b.x = Math.random() * this.width;
      }
    }

    // Bubble vent decor emits extra cozy stream
    this.bubbleSpawnTimer -= dt;
    if (this.bubbleSpawnTimer <= 0) {
      this.bubbleSpawnTimer = 0.22;
      for (const id of save.activeDecor) {
        const d = DECOR_MAP[id];
        if (d && d.kind === 'thermal_vent') {
          this.particles.push({
            x: this.decorPx(d, save) + (this.decorFlipped(d, save) ? -3 : 3) * d.scale + (Math.random() - 0.5) * 10,
            y: sandTop - 4 - 68 * d.scale,
            vx: (Math.random() - 0.5) * 10,
            vy: -30 - Math.random() * 24,
            size: 2 + Math.random() * 3.5,
            color: Math.random() < 0.5 ? '#ffb88c' : '#ffe6a8',
            alpha: 0.7,
            life: 2.2,
            maxLife: 2.2,
            kind: 'bubble'
          });
        }
        if (d && d.kind === 'volcano') {
          this.particles.push({
            x: this.decorPx(d, save) + (Math.random() - 0.5) * 14,
            y: sandTop - 44 * d.scale,
            vx: (Math.random() - 0.5) * 12,
            vy: -45 - Math.random() * 28,
            size: 2.5 + Math.random() * 4.5,
            color: '#e8ffff',
            alpha: 0.55,
            life: 2.4,
            maxLife: 2.4,
            kind: 'bubble'
          });
        }
      }
    }

    // Drifting plankton
    for (const p of this.plankton) {
      p.phase += dt * 0.9;
      p.x += Math.sin(p.phase) * p.speed * dt;
      p.y += Math.cos(p.phase * 0.7) * p.speed * 0.4 * dt;
      if (p.x < 0) p.x = this.width;
      if (p.x > this.width) p.x = 0;
    }

    // Food flakes fall slowly
    for (let i = this.flakes.length - 1; i >= 0; i--) {
      const f = this.flakes[i];
      f.life -= dt;
      f.wobble += dt * 2.8;
      f.x += (f.vx + Math.sin(f.wobble) * 14) * dt;
      f.y += f.vy * dt;
      f.vx *= 0.98;
      if (f.y > sandTop - 4 || f.life <= 0) {
        this.flakes.splice(i, 1);
      }
    }

    // Drifting Forage Bubbles (max 2, popped by tap/swipe, expire gently)
    for (let i = this.forageBubbles.length - 1; i >= 0; i--) {
      const b = this.forageBubbles[i];
      b.life -= dt;
      b.wobble += dt * 2.2;
      b.x += Math.sin(b.wobble) * 11 * dt;
      b.y += b.vy * dt;
      b.x = Math.min(this.width - b.radius - 6, Math.max(b.radius + 6, b.x));
      if (b.life <= 0 || b.y < topY + b.radius + 22) {
        this.forageBubbles.splice(i, 1);
      }
    }

    // Passive pearl drop check
    this.passiveTimer += dt;
    if (this.passiveTimer >= 1) {
      this.passiveTimer = 0;
      // Keep pearl clutter cozy (max 14 orbs)
      if (this.pearls.length < 14 && this.swimmers.length > 0) {
        // Check each swimmer's cooldown
        for (const s of this.swimmers) {
          const inst = fishMap.get(s.uid);
          const hunger = inst ? inst.hunger : s.hunger;
          const isHungry = hunger < HUNGRY_THRESHOLD;
          // Hungry fish generate pearls at only 25% rate (0.5x cooldown speed * 0.5x value)
          s.pearlCooldown -= isHungry ? 0.5 : 1;
          if (s.pearlCooldown <= 0 && this.pearls.length < 14) {
            const sp = SPECIES_MAP[s.speciesId];
            if (sp) {
              const hungerValMult = isHungry ? 0.5 : 1;
              const bondMult = inst ? getBondPearlMultiplier(inst) * fishPearlBonus(save, inst) : 1;
              const val = Math.max(
                isHungry ? 1 : 2,
                Math.round(sp.pearlRate * 0.55 * pearlMult * hungerValMult * bondMult)
              );
              this.spawnPearl(s.x, s.y + 8, val, sp.rarity === 'rare' || sp.rarity === 'mythic');
              s.pearlCooldown = 26 + Math.random() * 14;
            }
          }
        }
      }
    }

    // Swimmer AI
    for (const s of this.swimmers) {
      const sp = SPECIES_MAP[s.speciesId];
      if (!sp) continue;

      const inst = fishMap.get(s.uid);
      if (inst) {
        inst.hunger = Math.max(0, inst.hunger - HUNGER_DRAIN_PER_SEC * dt * hungerDrainMult);
        s.hunger = inst.hunger;
      } else {
        s.hunger = Math.max(0, s.hunger - HUNGER_DRAIN_PER_SEC * dt * hungerDrainMult);
      }
      const isHungry = s.hunger < HUNGRY_THRESHOLD;

      s.happyTimer = Math.max(0, s.happyTimer - dt);
      s.hungerTimer = Math.max(0, s.hungerTimer - dt);

      const r = sp.baseSize * s.sizeFactor;
      const roleId = getSpeciesTankRole(sp).id;

      // Active Tank Role pulses: staggered per fish, paused while hungry.
      this.updateFishRole(dt, save, s, r, roleId, isHungry);

      // Pearl Diver swoop override: glide straight toward its reserved orb.
      let harvestOrb: PearlOrb | null = null;
      if (s.harvesterTargetId !== null) {
        const candidate = this.pearls.find((o) => o.id === s.harvesterTargetId) ?? null;
        if (
          candidate &&
          candidate.reservedByUid === s.uid &&
          (candidate.reserveUntil ?? 0) > this.time &&
          !isHungry
        ) {
          harvestOrb = candidate;
        } else {
          if (candidate && candidate.reservedByUid === s.uid) {
            delete candidate.reservedByUid;
            delete candidate.reserveUntil;
          }
          s.harvesterTargetId = null;
        }
      }
      const seekingHarvest = harvestOrb !== null;

      // Seek nearest food flake if any (Pearl Diver swoop takes priority)
      let targetX = s.targetX;
      let targetY = s.targetY;
      let seekingFood = false;
      let foodIdx = -1;
      if (harvestOrb) {
        targetX = harvestOrb.x;
        targetY = harvestOrb.y;
      } else if (this.flakes.length > 0) {
        let best = (isHungry ? 280 : 240) + (s.trait === 'curious' ? 70 : 0);
        for (let i = 0; i < this.flakes.length; i++) {
          const fl = this.flakes[i];
          const d = Math.hypot(fl.x - s.x, fl.y - s.y);
          if (d < best) {
            best = d;
            foodIdx = i;
            targetX = fl.x;
            targetY = fl.y;
            seekingFood = true;
          }
        }
      }

      const padX = this.swimHalfWidth(sp, r);
      const bottomPad = this.swimBottomPad(sp, r);
      const topPad = this.swimTopPad(sp, r);

      if (!seekingFood && !seekingHarvest) {
        s.wanderTimer -= dt;
        const distToTarget = Math.hypot(s.targetX - s.x, s.targetY - s.y);
        if (s.wanderTimer <= 0 || distToTarget < 28) {
          const minY = Math.min(sandTop - bottomPad - 8, topY + topPad + sp.depthPref[0] * usableH);
          const maxY = Math.max(
            minY + 16,
            Math.min(sandTop - bottomPad, topY + topPad + sp.depthPref[1] * usableH)
          );
          s.targetX = padX + 10 + Math.random() * Math.max(20, this.width - (padX + 10) * 2);
          s.targetY = minY + Math.random() * Math.max(10, maxY - minY);
          // Eels weave horizontally near mid/lower water.
          if (sp.shape === 'eel') {
            const eelMinY = Math.min(sandTop - bottomPad, topY + topPad + usableH * 0.44);
            s.targetY = eelMinY + Math.random() * Math.max(8, sandTop - bottomPad - eelMinY);
          }
          // Foragers weave down near the sandbed to dig up Forage Bubbles.
          if (roleId === 'forager') {
            const digMinY = Math.min(sandTop - bottomPad, topY + topPad + usableH * 0.6);
            s.targetY = digMinY + Math.random() * Math.max(8, sandTop - bottomPad - digMinY);
          }
          if (s.trait === 'shy' && Math.random() < 0.6) {
            const shelters = save.activeDecor
              .map((id) => DECOR_MAP[id])
              .filter((d): d is DecorDef => !!d && SHELTER_KINDS.has(d.kind));
            if (shelters.length > 0) {
              const sh = shelters[Math.floor(Math.random() * shelters.length)];
              const sx = this.decorPx(sh, save);
              s.targetX = Math.min(this.width - padX, Math.max(padX, sx + (Math.random() - 0.5) * 56));
              s.targetY = Math.min(sandTop - bottomPad, Math.max(minY, sandTop - 40 - Math.random() * 52));
            }
          }
          if (save.harbour?.gardens[save.activeTankId] && !isHungry && Math.random() < 0.35) {
            // Shy fish shelter among the leaves. Schoolmates follow a single leader.
            const leader = this.swimmers.find(other => other.speciesId === s.speciesId);
            if (s.trait === 'shy' || leader === s) {
              s.targetX = this.width * 0.36;
              s.targetY = Math.max(minY, sandTop - bottomPad - 38);
            } else if (leader) {
              s.targetX = leader.x - leader.facing * (r + 23);
              s.targetY = leader.y + Math.sin(s.phase) * 26;
            }
            s.targetX = Math.max(padX, Math.min(this.width - padX, s.targetX));
            s.targetY = Math.max(minY, Math.min(maxY, s.targetY));
          }
          s.wanderTimer = (2.6 + Math.random() * 3.8) * (s.trait === 'chill' ? 1.45 : 1);
        }
      }

      // Curious fish drift toward the most recent tap
      if (!seekingFood && !seekingHarvest && s.trait === 'curious' && this.interestTimer > 0) {
        targetX = Math.min(
          this.width - padX,
          Math.max(padX, s.targetX * 0.45 + this.lastTapX * 0.55)
        );
        targetY = Math.min(
          sandTop - bottomPad,
          Math.max(topY + topPad, s.targetY * 0.45 + this.lastTapY * 0.55)
        );
      }

      // Gentle steering (hungry fish move slightly slower)
      const dx = targetX - s.x;
      const dy = targetY - s.y;
      const dist = Math.hypot(dx, dy) || 1;
      const speedMult = isHungry ? 0.72 : 1;
      const traitSpeed =
        s.trait === 'playful' ? 1.08 : s.trait === 'shy' ? 0.92 : s.trait === 'chill' ? 0.84 : 1;
      const shapeSpeed =
        sp.shape === 'lionfish'
          ? 0.68
          : sp.shape === 'jellyfish'
            ? 0.56
            : sp.shape === 'nautilus'
              ? 0.8
              : sp.shape === 'koi'
                ? 1.04
                : 1;
      const maxSpeed = seekingHarvest
        ? 128 * sp.speed * speedMult
        : seekingFood
          ? 88 * sp.speed * speedMult * (s.trait === 'curious' ? 1.12 : 1)
          : 42 * sp.speed * speedMult * traitSpeed * shapeSpeed;
      const desiredVx = (dx / dist) * maxSpeed;
      const desiredVy =
        (dy / dist) * maxSpeed * (seekingFood || seekingHarvest ? 1 : s.trait === 'chill' ? 0.45 : 0.65);

      const steer = seekingHarvest ? 6.5 : seekingFood ? 5.2 : sp.shape === 'lionfish' ? 1.4 : 1.9;
      s.vx += (desiredVx - s.vx) * Math.min(1, steer * dt);
      s.vy += (desiredVy - s.vy) * Math.min(1, steer * dt);

      // Soft separation between fish so they don't pile up
      for (const o of this.swimmers) {
        if (o.uid === s.uid) continue;
        const ox = s.x - o.x;
        const oy = s.y - o.y;
        const od = Math.hypot(ox, oy);
        if (od > 0 && od < 46) {
          const push = ((46 - od) / 46) * 28;
          s.vx += (ox / od) * push * dt;
          s.vy += (oy / od) * push * dt;
        } else if (s.trait === 'playful' && od > 50 && od < 165) {
          const k = o.speciesId === s.speciesId || o.trait === 'playful' ? 2 : 1;
          const pull = 7 * k;
          s.vx -= (ox / od) * pull * dt;
          s.vy -= (oy / od) * pull * dt;
        }
        // Schooling Harmony: same-species fish gently drift together.
        if (schooling && o.speciesId === s.speciesId && od > 46 && od < 220) {
          const closeness = 1 - (od - 46) / (220 - 46);
          s.vx -= (ox / od) * 9 * closeness * dt;
          s.vy -= (oy / od) * 6 * closeness * dt;
        }
      }

      // Shape-aware motion personality layered over gentle steering.
      if (!seekingHarvest) {
        if (sp.shape === 'jellyfish') {
          // Pulsing upward thrust + soft float drift.
          const pulseWave = 0.5 + 0.5 * Math.sin(this.time * 2.1 + s.phase * 1.3);
          s.vy -= pulseWave * pulseWave * 38 * dt;
          s.vy += 10 * dt;
          s.vy = Math.max(-44, Math.min(24, s.vy));
          s.vx += (desiredVx * 0.52 - s.vx) * Math.min(1, 1.5 * dt);
        } else if (sp.shape === 'eel') {
          // Sinuous horizontal ribbon weave near mid/lower water.
          const weave = Math.sin(this.time * 2.8 + s.phase) * 30;
          s.vy += (weave - s.vy) * Math.min(1, 2.4 * dt);
          const eelFloor = Math.min(sandTop - bottomPad, topY + topPad + usableH * 0.44);
          if (s.y < eelFloor && s.vy < 12) s.vy += 34 * dt;
          s.vx += (desiredVx - s.vx) * Math.min(1, 1.6 * dt);
        } else if (sp.shape === 'nautilus') {
          // Buoyant bobbing drift.
          const bob = Math.sin(this.time * 1.6 + s.phase) * 20;
          s.vy += (desiredVy * 0.5 + bob - s.vy) * Math.min(1, 1.8 * dt);
          s.vx += (desiredVx * 0.85 - s.vx) * Math.min(1, 1.4 * dt);
        } else if (sp.shape === 'lionfish') {
          // Regal slow patrol with a gentle hover.
          s.vy += (desiredVy * 0.55 - s.vy) * Math.min(1, 1.5 * dt);
        } else if (sp.shape === 'koi') {
          // Graceful S-curves.
          const curve = Math.sin(this.time * 2.0 + s.phase * 0.8) * 24;
          s.vy += (desiredVy + curve - s.vy) * Math.min(1, 1.8 * dt);
        }
      }

      s.x += s.vx * dt;
      s.y += s.vy * dt;

      // Shape-aware soft tank bounds
      if (s.x < padX) {
        s.x = padX;
        s.vx = Math.abs(s.vx);
      } else if (s.x > this.width - padX) {
        s.x = this.width - padX;
        s.vx = -Math.abs(s.vx);
      }
      const minFishY = topY + topPad;
      const clampBottomPad = seekingHarvest ? Math.min(14, r * 0.3) : bottomPad;
      const maxFishY = Math.max(minFishY + 8, sandTop - clampBottomPad);
      if (s.y < minFishY) {
        s.y = minFishY;
        s.vy = Math.abs(s.vy);
      } else if (s.y > maxFishY) {
        s.y = maxFishY;
        s.vy = -Math.abs(s.vy);
      }

      if (Math.abs(s.vx) > 6) {
        s.facing = s.vx >= 0 ? 1 : -1;
      }

      const speedNow = Math.hypot(s.vx, s.vy);
      s.phase += dt * (4.2 + speedNow * 0.09);

      // Pearl Diver harvester claim: atomic remove-before-credit with +15% bonus carry.
      if (harvestOrb) {
        const reach = r * 0.95 + 16;
        if (Math.hypot(harvestOrb.x - s.x, harvestOrb.y - s.y) <= reach) {
          this.claimHarvestedOrb(s, harvestOrb);
          harvestOrb = null;
        }
      }

      // Eat flake
      if (seekingFood && foodIdx >= 0) {
        const fl = this.flakes[foodIdx];
        if (fl && Math.hypot(fl.x - s.x, fl.y - s.y) < sp.baseSize * s.sizeFactor * 0.95 + 8) {
          const wasHunger = inst ? inst.hunger : s.hunger;
          const playerXp = feedXpFor(wasHunger);
          const meaningfulMeal = playerXp > 0;
          this.flakes.splice(foodIdx, 1);
          const nextHunger = Math.min(100, wasHunger + 38);
          s.hunger = nextHunger;
          if (inst) {
            inst.hunger = nextHunger;
          }
          s.happyTimer = 2.0;
          this.spawnHeart(s.x, s.y - 20);
          this.spawnSparkles(s.x, s.y, '#ffe69e', 4);
          this.callbacks.onFishFed(s.uid, FEED_BOND_XP, playerXp);
          audio.playEat();
          if (meaningfulMeal && s.hungerTimer <= 0 && this.pearls.length < 16) {
            const bondMult = inst ? getBondPearlMultiplier(inst) * fishPearlBonus(save, inst) : 1;
            const reward = Math.max(2, Math.round(sp.pearlRate * 0.45 * pearlMult * bondMult));
            this.spawnPearl(s.x, s.y + 4, reward, sp.rarity === 'mythic');
            s.hungerTimer = 12;
          }
        }
      }
    }

    // Pearls bob gently above sand
    for (let i = this.pearls.length - 1; i >= 0; i--) {
      const p = this.pearls[i];
      const prevLife = typeof p.life === 'number' && Number.isFinite(p.life) ? p.life : 0;
      p.life = prevLife + dt;
      p.age =
        (typeof p.age === 'number' && Number.isFinite(p.age) ? p.age : prevLife) + dt;
      p.bobPhase += dt * 2.4;
      p.y += p.vy * dt;
      p.vy *= 0.95;
      if (p.y > sandTop - 16) {
        p.y = sandTop - 16;
        p.vy = -6;
      }
      if (p.y < topY + 24) {
        p.y = topY + 24;
        p.vy = 10;
      }
      if (p.reservedByUid && (p.reserveUntil ?? 0) <= this.time) {
        delete p.reservedByUid;
        delete p.reserveUntil;
      }
    }

    // Companion+ bonded fish emit occasional soft golden shimmer motes.
    this.bondShimmerTimer -= dt;
    if (this.bondShimmerTimer <= 0) {
      this.bondShimmerTimer = 0.3 + Math.random() * 0.25;
      for (const s of this.swimmers) {
        const inst = fishMap.get(s.uid);
        if (!inst || inst.xp < COMPANION_BOND_XP) continue;
        if (Math.random() > 0.65) continue;
        const sp = SPECIES_MAP[s.speciesId];
        const base = sp ? sp.baseSize * s.sizeFactor : 26;
        const a = Math.random() * Math.PI * 2;
        this.particles.push({
          x: s.x + Math.cos(a) * base * 0.85,
          y: s.y + Math.sin(a) * base * 0.55 - 4,
          vx: (Math.random() - 0.5) * 8,
          vy: -12 - Math.random() * 16,
          size: 1.8 + Math.random() * 2.2,
          color: Math.random() < 0.5 ? '#ffe9a0' : '#fff3c8',
          alpha: 0.8,
          life: 0.8 + Math.random() * 0.5,
          maxLife: 1.3,
          kind: 'sparkle'
        });
      }
    }

    this.updateCompanions(dt, save);

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (pt.kind === 'ripple') {
        pt.size += dt * 62;
        pt.alpha = (pt.life / pt.maxLife) * 0.6;
      } else if (pt.kind === 'bubble') {
        pt.x += Math.sin(this.time * 4 + i) * 14 * dt + pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.alpha = Math.min(0.65, pt.life / pt.maxLife);
      } else if (pt.kind === 'heart' || pt.kind === 'text') {
        pt.y += pt.vy * dt;
        pt.alpha = Math.min(1, (pt.life / pt.maxLife) * 1.4);
      } else {
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vx *= 0.94;
        pt.vy *= 0.94;
        pt.alpha = pt.life / pt.maxLife;
      }
    }
  }

  /**
   * Atomic Pearl Diver claim: remove the orb FIRST, then credit value + bonus.
   * The 15% bonus carries fractional remainders across scoops deterministically.
   */
  private claimHarvestedOrb(fish: SwimFish, orb: PearlOrb): void {
    const taken = this.takeOrb(orb);
    if (fish.harvesterTargetId === orb.id) fish.harvesterTargetId = null;
    if (!taken) return;
    const exactBonus = taken.value * HARVESTER_BONUS_RATE + this.harvesterBonusCarry;
    const bonus = Math.floor(exactBonus);
    this.harvesterBonusCarry = exactBonus - bonus;
    const total = taken.value + bonus;
    this.callbacks.onPendingChanged(this.getPendingPearls());
    this.callbacks.onCollectPearl(total);
    const color = taken.golden ? '#ffe37a' : '#ffe9a8';
    this.spawnSparkles(taken.x, taken.y, color, 7);
    this.emitRoleFeedback(taken.x, taken.y - 12, `💎 +${total}`, color, true);
    audio.playPearl(2);
    fish.happyTimer = Math.max(fish.happyTimer, 1.6);
  }

  /** Staggered, hunger-paused active Tank Role AI for one swimmer. */
  private updateFishRole(
    dt: number,
    save: SaveState,
    fish: SwimFish,
    r: number,
    roleId: TankRoleId,
    isHungry: boolean
  ): void {
    fish.guardianShimmer = Math.max(0, fish.guardianShimmer - dt);
    fish.guardianTapCooldown = Math.max(0, fish.guardianTapCooldown - dt);

    // Release stale harvester reservations before anything else.
    if (fish.harvesterTargetId !== null) {
      const orb = this.pearls.find((o) => o.id === fish.harvesterTargetId) ?? null;
      if (!orb || orb.reservedByUid !== fish.uid || (orb.reserveUntil ?? 0) <= this.time) {
        if (orb && orb.reservedByUid === fish.uid) {
          delete orb.reservedByUid;
          delete orb.reserveUntil;
        }
        fish.harvesterTargetId = null;
      }
    }

    // Guardians are tap-driven (throttled per fish); no periodic pulse needed.
    if (roleId === 'guardian') return;

    // Hungry fish pause their active role timers entirely so feeding matters.
    if (isHungry) return;

    fish.roleCooldown -= dt;
    if (fish.roleCooldown > 0) return;

    switch (roleId) {
      case 'cleaner': {
        const quality =
          typeof save.waterQuality === 'number' && Number.isFinite(save.waterQuality)
            ? save.waterQuality
            : 100;
        if (quality < 99.5) {
          for (let i = 0; i < 4; i++) {
            this.particles.push({
              x: fish.x + (Math.random() - 0.5) * r * 1.3,
              y: fish.y + (Math.random() - 0.5) * r * 0.8,
              vx: (Math.random() - 0.5) * 10,
              vy: -26 - Math.random() * 22,
              size: 2.4 + Math.random() * 2.8,
              color: i % 2 === 0 ? '#9ff7ef' : '#c8fff8',
              alpha: 0.7,
              life: 1.1 + Math.random() * 0.6,
              maxLife: 1.7,
              kind: 'bubble'
            });
          }
          this.callbacks.onRoleWaterClean?.(ROLE_WATER_CLEAN_AMOUNT);
          this.emitRoleFeedback(fish.x, fish.y - r - 10, '🫧 +Clarity', '#a8f4ff', true);
          fish.roleCooldown = ROLE_INTERVAL_SEC.cleaner;
        } else {
          fish.roleCooldown = 3; // water already sparkling; check again soon
        }
        break;
      }
      case 'harvester': {
        if (fish.harvesterTargetId !== null) {
          fish.roleCooldown = 1;
          break;
        }
        let best: PearlOrb | null = null;
        let bestDist = Infinity;
        for (const orb of this.pearls) {
          if (!this.isOrbSettled(orb)) continue;
          if (this.isOrbReservedByOther(orb, fish.uid)) continue;
          const d = Math.hypot(orb.x - fish.x, orb.y - fish.y);
          if (d < bestDist) {
            bestDist = d;
            best = orb;
          }
        }
        if (!best) {
          fish.roleCooldown = 1.5; // retry shortly
          break;
        }
        best.reservedByUid = fish.uid;
        best.reserveUntil = this.time + HARVESTER_RESERVE_SEC;
        fish.harvesterTargetId = best.id;
        fish.happyTimer = Math.max(fish.happyTimer, 0.7);
        fish.roleCooldown = ROLE_INTERVAL_SEC.harvester;
        break;
      }
      case 'beacon': {
        const charge =
          typeof save.tankCharge === 'number' && Number.isFinite(save.tankCharge) ? save.tankCharge : 0;
        if (charge < 100) {
          fish.happyTimer = Math.max(fish.happyTimer, 1.2);
          this.callbacks.onRoleTideCharge?.(ROLE_TIDE_CHARGE_AMOUNT);
          this.emitRoleFeedback(fish.x, fish.y - r - 10, '✨ +Tide', '#a8f7ff', true);
          fish.roleCooldown = ROLE_INTERVAL_SEC.beacon;
        } else {
          fish.roleCooldown = 4;
        }
        break;
      }
      case 'forager': {
        if (this.forageBubbles.length >= FORAGE_MAX_BUBBLES) {
          fish.roleCooldown = 4; // wait for space on screen (max 2 bubbles)
          break;
        }
        const kind: ForageBubbleKind = this.forageSpawnCount % 2 === 0 ? 'bait' : 'food';
        this.forageSpawnCount += 1;
        const sandTop = this.sandY();
        const bx = Math.min(
          this.width - FORAGE_BUBBLE_RADIUS - 8,
          Math.max(FORAGE_BUBBLE_RADIUS + 8, fish.x + (Math.random() - 0.5) * 26)
        );
        const by = Math.max(this.topSafeY() + 60, sandTop - 42);
        this.forageBubbles.push({
          id: this.nextForageBubbleId++,
          kind,
          x: bx,
          y: by,
          vy: -(15 + Math.random() * 7),
          radius: FORAGE_BUBBLE_RADIUS,
          wobble: Math.random() * Math.PI * 2,
          life: FORAGE_BUBBLE_LIFE
        });
        fish.happyTimer = Math.max(fish.happyTimer, 1.2);
        this.emitRoleFeedback(
          bx,
          by - FORAGE_BUBBLE_RADIUS - 8,
          kind === 'bait' ? '🪱 Forage!' : '🥣 Forage!',
          '#ffe2b8',
          true
        );
        fish.roleCooldown = ROLE_INTERVAL_SEC.forager;
        break;
      }
      case 'mentor': {
        if (save.tankFish.length >= 2) {
          fish.happyTimer = Math.max(fish.happyTimer, 1.4);
          this.callbacks.onRoleMentorPulse?.(fish.uid);
          this.emitRoleFeedback(fish.x, fish.y - r - 10, '🎵 +Bond', '#ffe98a', true);
          fish.roleCooldown = ROLE_INTERVAL_SEC.mentor;
        } else {
          fish.roleCooldown = 4; // needs at least one tankmate
        }
        break;
      }
      default:
        break;
    }
  }

  private updateCompanions(dt: number, save: SaveState): void {
    const active = save.activeCompanions ?? [];
    const w = this.width;
    const sandTop = this.sandY();

    this.crabHopTimer = Math.max(0, this.crabHopTimer - dt);
    this.shrimpHopTimer = Math.max(0, this.shrimpHopTimer - dt);
    this.starfishHappyTimer = Math.max(0, this.starfishHappyTimer - dt);
    this.whale.happyTimer = Math.max(0, this.whale.happyTimer - dt);

    if (active.includes('hermit_crab')) {
      const interval = getAutoCollectIntervalSec(active) ?? 4.5;
      let oldest: PearlOrb | null = null;
      for (const p of this.pearls) {
        // Skip actively reserved orbs (Harvester in flight) and unsettled orbs.
        if (p.reservedByUid && (p.reserveUntil ?? 0) > this.time) continue;
        if (!this.isOrbSettled(p)) continue;
        if (!oldest || this.orbAge(p) > this.orbAge(oldest)) oldest = p;
      }
      const cx = this.crabX * w;
      if (oldest) {
        const dx = oldest.x - cx;
        if (Math.abs(dx) > 6) {
          this.crabFacing = dx >= 0 ? 1 : -1;
          this.crabX += (this.crabFacing * 34 * dt) / w;
          this.crabWalkPhase += dt * 9;
        }
      } else {
        this.crabX += (this.crabFacing * 16 * dt) / w;
        this.crabWalkPhase += dt * 6;
      }
      if (this.crabX < 0.12) {
        this.crabX = 0.12;
        this.crabFacing = 1;
      } else if (this.crabX > 0.88) {
        this.crabX = 0.88;
        this.crabFacing = -1;
      }
      this.crabCollectTimer -= dt;
      if (this.crabCollectTimer <= 0 && oldest) {
        const near = Math.abs(oldest.x - this.crabX * w) <= 95;
        if (near || this.crabCollectTimer <= -1.5) {
          const p = this.takeOrb(oldest);
          this.crabCollectTimer = interval;
          if (p) {
            this.spawnSparkles(p.x, p.y, p.golden ? '#ffe37a' : '#d6faff', 6);
            this.particles.push({
              x: p.x, y: p.y, vx: 0, vy: 0, size: 8, color: '#ffb88c', alpha: 0.7,
              life: 0.45, maxLife: 0.45, kind: 'ripple'
            });
            this.spawnText(p.x, p.y - 10, `+${p.value} \u{1F980}`, '#ffd9b8');
            this.callbacks.onPendingChanged(this.getPendingPearls());
            (this.callbacks.onCompanionCollectPearl ?? this.callbacks.onCollectPearl)(p.value);
            audio.playPearl(1);
            this.crabHopTimer = 0.45;
          }
        }
      } else if (!oldest && this.crabCollectTimer < 0) {
        this.crabCollectTimer = 0;
      }
    }

    if (active.includes('cleaner_shrimp')) {
      this.shrimpPhase += dt * 5;
      this.shrimpX += (this.shrimpFacing * 20 * dt) / w;
      if (this.shrimpX < 0.14) {
        this.shrimpX = 0.14;
        this.shrimpFacing = 1;
      } else if (this.shrimpX > 0.86) {
        this.shrimpX = 0.86;
        this.shrimpFacing = -1;
      }
      this.shrimpSparkleTimer -= dt;
      if (this.shrimpSparkleTimer <= 0) {
        this.shrimpSparkleTimer = 1.8 + Math.random() * 1.6;
        this.spawnSparkles(this.shrimpX * w, sandTop + 4, '#9cffd8', 2);
      }
    }

    if (active.includes('whale_calf')) {
      const wh = this.whale;
      if (!wh.active) {
        wh.cooldown -= dt;
        if (wh.cooldown <= 0) {
          wh.active = true;
          wh.dir = Math.random() < 0.5 ? 1 : -1;
          wh.x = wh.dir === 1 ? -120 : w + 120;
          wh.y = 0.22 + Math.random() * 0.14;
          wh.phase = 0;
        }
      } else {
        wh.x += wh.dir * 26 * dt;
        wh.phase += dt * 2.2;
        this.whaleBubbleTimer -= dt;
        if (this.whaleBubbleTimer <= 0) {
          this.whaleBubbleTimer = 1.4 + Math.random() * 1.6;
          this.particles.push({
            x: wh.x + wh.dir * 36, y: wh.y * this.height - 14, vx: 0, vy: -26,
            size: 3 + Math.random() * 3, color: '#e8ffff', alpha: 0.6,
            life: 2.2, maxLife: 2.2, kind: 'bubble'
          });
        }
        if ((wh.dir === 1 && wh.x > w + 140) || (wh.dir === -1 && wh.x < -140)) {
          wh.active = false;
          wh.cooldown = 22 + Math.random() * 16;
        }
      }
    } else if (this.whale.active || this.whale.cooldown !== 3.5) {
      this.whale.active = false;
      this.whale.cooldown = 3.5;
    }
  }

  private spawnPearl(x: number, y: number, value: number, golden = false): void {
    this.pearls.push({
      id: this.nextOrbId++,
      x: Math.min(this.width - 32, Math.max(32, x)),
      y: Math.min(this.sandY() - 18, Math.max(this.topSafeY() + 20, y)),
      vy: 16 + Math.random() * 14,
      bobPhase: Math.random() * Math.PI * 2,
      value,
      radius: golden ? 13 : 11,
      life: 0,
      age: 0,
      golden
    });
    this.callbacks.onPendingChanged(this.getPendingPearls());
  }

  private spawnSparkles(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 24 + Math.random() * 68;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 2.5 + Math.random() * 3.5,
        color,
        alpha: 1,
        life: 0.55 + Math.random() * 0.35,
        maxLife: 0.9,
        kind: 'sparkle'
      });
    }
  }

  private spawnHeart(x: number, y: number): void {
    this.particles.push({
      x: x + (Math.random() - 0.5) * 10,
      y,
      vx: 0,
      vy: -28,
      size: 11,
      color: '#ff8da8',
      alpha: 1,
      life: 1.05,
      maxLife: 1.05,
      kind: 'heart'
    });
  }

  private spawnText(x: number, y: number, text: string, color: string): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: -36,
      size: 14,
      color,
      alpha: 1,
      life: 0.95,
      maxLife: 0.95,
      kind: 'text',
      text
    });
  }

  render(ctx: CanvasRenderingContext2D, save: SaveState): void {
    this.lastSave = save;
    const w = this.width;
    const h = this.height;
    const sandTop = this.sandY();
    const theme = THEME_MAP[save.activeTheme] ?? THEME_MAP.lagoon;

    // 1. Water gradient backdrop
    const wg = ctx.createLinearGradient(0, 0, 0, h);
    wg.addColorStop(0, theme.waterTop);
    wg.addColorStop(0.54, theme.waterMid);
    wg.addColorStop(1, theme.waterBottom);
    ctx.fillStyle = wg;
    ctx.fillRect(0, 0, w, h);

    const waterQuality =
      typeof save.waterQuality === 'number' && Number.isFinite(save.waterQuality) ? save.waterQuality : 100;
    const sparklingWater = waterQuality >= 80;

    // 1b. Water clarity visuals: algae specks & glass haze when cloudier (< 88)
    this.drawWaterClarity(ctx, waterQuality, sandTop);

    // 2. Animated soft sunbeam shafts from water surface
    ctx.save();
    for (let i = 0; i < 4; i++) {
      const sway = Math.sin(this.time * 0.35 + i * 1.6) * 28;
      const topX = w * (0.14 + i * 0.25) + sway;
      const beamW = 52 + (i % 2) * 26 + (sparklingWater ? 8 : 0);
      const g = ctx.createLinearGradient(topX, 0, topX + 35, sandTop);
      g.addColorStop(0, theme.rayColor);
      g.addColorStop(0.8, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(topX - beamW * 0.35, 0);
      ctx.lineTo(topX + beamW * 0.35, 0);
      ctx.lineTo(topX + beamW * 1.25 + 24, sandTop);
      ctx.lineTo(topX - beamW * 0.45 + 24, sandTop);
      ctx.closePath();
      ctx.fill();
      if (sparklingWater) {
        // Richer crystal sunbeam core glint
        const cg = ctx.createLinearGradient(topX, 0, topX + 24, sandTop);
        cg.addColorStop(0, 'rgba(228, 253, 255, 0.26)');
        cg.addColorStop(0.7, 'rgba(228, 253, 255, 0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.moveTo(topX - beamW * 0.12, 0);
        ctx.lineTo(topX + beamW * 0.12, 0);
        ctx.lineTo(topX + beamW * 0.62 + 24, sandTop);
        ctx.lineTo(topX - 12 + 24, sandTop);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();

    // 3. Soft shimmering water surface band
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let x = 0; x <= w; x += 24) {
      const wy = 18 + Math.sin(x * 0.032 + this.time * 1.8) * 4 + Math.cos(x * 0.017 - this.time * 1.1) * 2.5;
      ctx.lineTo(x, wy);
    }
    ctx.lineTo(w, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 3b. Dynamic ocean weather overlay (subtle backdrop/surface layer)
    const weatherId: WeatherId = this.weatherOverride ?? getOceanWeather().id;
    this.drawWeatherOverlay(ctx, weatherId, sandTop);

    // 3c. Ocean Breeze buff: gentle shimmering golden-aqua current ribbons & motes
    if (isOceanBreezeActive(save)) {
      this.drawOceanBreeze(ctx, sandTop);
    }

    // 4. Distant soft reef silhouettes
    ctx.save();
    ctx.fillStyle = 'rgba(6, 36, 56, 0.22)';
    ctx.beginPath();
    ctx.moveTo(0, sandTop);
    ctx.quadraticCurveTo(w * 0.18, sandTop - 108, w * 0.36, sandTop - 44);
    ctx.quadraticCurveTo(w * 0.62, sandTop - 134, w * 0.84, sandTop - 52);
    ctx.quadraticCurveTo(w * 0.94, sandTop - 92, w, sandTop - 36);
    ctx.lineTo(w, sandTop + 10);
    ctx.lineTo(0, sandTop + 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 4b. Whale calf drifting in the deep backdrop
    if ((save.activeCompanions ?? []).includes('whale_calf') && this.whale.active) {
      this.drawWhaleCalf(ctx);
    }

    // 5. Drifting plankton motes
    ctx.save();
    for (const p of this.plankton) {
      ctx.fillStyle = `rgba(230, 255, 252, ${p.alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Active decor sorted by layer
    const activeDefs = save.activeDecor
      .map((id) => DECOR_MAP[id])
      .filter((d): d is DecorDef => !!d);

    // 6. Back decor
    for (const d of activeDefs) {
      if (d.layer === 'back') this.drawDecor(ctx, d, sandTop, save);
    }

    // 7. Ambient rising bubbles
    this.drawAmbientBubbles(ctx);

    // 8. Sandy curved bed
    const sg = ctx.createLinearGradient(0, sandTop - 12, 0, h);
    sg.addColorStop(0, theme.sandTop);
    sg.addColorStop(1, theme.sandBottom);
    ctx.save();
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(0, sandTop + 8);
    ctx.bezierCurveTo(w * 0.28, sandTop - 18, w * 0.72, sandTop + 18, w, sandTop - 4);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Subtle light caustics dappled onto sand
    ctx.fillStyle = 'rgba(255, 255, 240, 0.16)';
    for (let i = 0; i < 6; i++) {
      const cx = (w * (0.1 + i * 0.17) + Math.sin(this.time * 0.8 + i * 2) * 14) % w;
      ctx.beginPath();
      ctx.ellipse(cx, sandTop + 16 + (i % 2) * 16, 26, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft pebbles
    ctx.fillStyle = 'rgba(70, 52, 34, 0.18)';
    for (let i = 0; i < 9; i++) {
      const px = w * (0.06 + (i * 0.113) % 0.9);
      const py = sandTop + 26 + ((i * 29) % 44);
      ctx.beginPath();
      ctx.ellipse(px, py, 6 + (i % 4) * 2.4, 3 + (i % 3) * 1.1, 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    drawGarden(ctx, save, this.width, sandTop, this.time);
    // 9. Mid decor
    for (const d of activeDefs) {
      if (d.layer === 'mid') this.drawDecor(ctx, d, sandTop, save);
    }

    // 9b. Sandbed critters
    {
      const act = save.activeCompanions ?? [];
      if (act.includes('sun_starfish')) this.drawStarfish(ctx);
      if (act.includes('cleaner_shrimp')) this.drawShrimp(ctx);
      if (act.includes('hermit_crab')) this.drawHermitCrab(ctx);
    }

    // 10. Food flakes
    for (const fl of this.flakes) {
      ctx.save();
      ctx.translate(fl.x, fl.y);
      ctx.rotate(Math.sin(fl.wobble) * 0.5);
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.ellipse(0, 0, fl.size * 1.2, fl.size * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff9f68';
      ctx.beginPath();
      ctx.ellipse(1, 0.5, fl.size * 0.6, fl.size * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 11. Fish swimmers (depth-sorted subtly by y)
    const bondedUids = new Set<string>();
    for (const inst of save.tankFish) {
      if (inst.xp >= COMPANION_BOND_XP) bondedUids.add(inst.uid);
    }
    const sortedFish = [...this.swimmers].sort((a, b) => a.y - b.y);
    for (const s of sortedFish) {
      const sp = SPECIES_MAP[s.speciesId];
      if (!sp) continue;
      const tilt = Math.max(-0.35, Math.min(0.35, (s.vy / 110) * 0.45));
      const isSelected = s.uid === this.selectedUid;
      if (bondedUids.has(s.uid)) {
        const br = sp.baseSize * s.sizeFactor * 1.55;
        const bp = 0.5 + 0.5 * Math.sin(this.time * 2.4 + s.phase);
        const bg = ctx.createRadialGradient(s.x, s.y, 2, s.x, s.y, br);
        bg.addColorStop(0, 'rgba(255,236,158,0)');
        bg.addColorStop(0.72, `rgba(255,232,150,${(0.1 + bp * 0.12).toFixed(3)})`);
        bg.addColorStop(1, 'rgba(255,232,150,0)');
        ctx.save();
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(s.x, s.y, br, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (s.morph && s.morph !== 'normal') {
        const r = sp.baseSize * s.sizeFactor * 1.6;
        const phase = this.time * 2 + s.phase;
        const halo = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
        halo.addColorStop(0, 'white');
        halo.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.save();
        ctx.globalAlpha = .32 + .12 * Math.sin(phase);
        ctx.fillStyle = halo;
        ctx.fillRect(s.x - r, s.y - r, r * 2, r * 2);
        if (s.morph === 'prismatic') {
          ctx.globalAlpha = .85;
          ctx.fillStyle = '#fff5be';
          for (let i = 0; i < 5; i++) {
            const angle = phase + i * Math.PI * .4;
            const x = s.x + Math.cos(angle) * r * .8;
            const y = s.y + Math.sin(angle) * r * .55;
            ctx.fillRect(x - 2, y, 5, 1);
            ctx.fillRect(x, y - 2, 1, 5);
          }
        }
        ctx.restore();
      }
      // Subtle Reef Sentinel protective shimmer (stronger after a tap flare).
      const roleIdForRender = getSpeciesTankRole(sp).id;
      if (roleIdForRender === 'guardian') {
        const fr = sp.baseSize * s.sizeFactor;
        const flare = Math.max(0, Math.min(1, s.guardianShimmer / 2.4));
        const shimmerAlpha =
          s.guardianShimmer > 0
            ? 0.26 + flare * 0.34
            : s.hunger >= HUNGRY_THRESHOLD
              ? 0.1 + 0.04 * Math.sin(this.time * 2.2 + s.phase)
              : 0;
        if (shimmerAlpha > 0.02) {
          ctx.save();
          ctx.strokeStyle = `rgba(157, 184, 255, ${shimmerAlpha.toFixed(3)})`;
          ctx.lineWidth = s.guardianShimmer > 0 ? 2.2 : 1.3;
          ctx.beginPath();
          ctx.ellipse(s.x, s.y, fr * 1.48, fr * 1.12, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
      drawFish(ctx, getDyedSpecies(sp, s.dyeId, s.morph), {
        x: s.x,
        y: s.y,
        scale: s.sizeFactor,
        accessoryId: s.accessoryId,
        facing: s.facing,
        tilt,
        phase: s.phase,
        happy: Math.min(1, s.happyTimer * 0.8),
        glowBoost: isSelected ? 0.65 : 0,
        shadow: s.y > sandTop - 95
      });
      if (isSelected) {
        const sr = sp.baseSize * s.sizeFactor;
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (sp.shape === 'eel' || sp.shape === 'dragon') {
          ctx.ellipse(s.x, s.y, sr * 1.5, sr * 0.85, 0, 0, Math.PI * 2);
        } else if (sp.shape === 'jellyfish' || sp.shape === 'seahorse') {
          ctx.ellipse(s.x, s.y, sr * 1.05, sr * 1.55, 0, 0, Math.PI * 2);
        } else {
          ctx.arc(s.x, s.y, sr * 1.48, 0, Math.PI * 2);
        }
        ctx.stroke();
        ctx.restore();
      }
      if (this.showHungerCues && s.hunger < HUNGRY_THRESHOLD) {
        // Gentle cue: fades in as hunger falls below the threshold, urgent only when very low.
        const urgency = s.hunger < 15 ? 1 : 0.6;
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 4.5 + s.phase);
        const ix = s.x;
        const iy =
          s.y - sp.baseSize * s.sizeFactor * 1.18 - 10 + Math.sin(this.time * 3 + s.phase) * 2.2;
        ctx.save();
        ctx.globalAlpha = urgency;
        ctx.fillStyle = `rgba(255, 179, 71, ${0.18 + pulse * 0.2})`;
        ctx.beginPath();
        ctx.arc(ix, iy, 8.5 + pulse * 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(30, 22, 16, 0.72)';
        ctx.strokeStyle = `rgba(255, 198, 92, ${0.72 + pulse * 0.28})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(ix, iy, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.ellipse(ix, iy, 3, 1.9, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff9f68';
        ctx.beginPath();
        ctx.arc(ix + 1, iy + 0.5, 1.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 12. Collectible pearl orbs
    for (const p of this.pearls) {
      const by = p.y + Math.sin(p.bobPhase) * 4;
      ctx.save();
      const pulse = 1 + Math.sin(p.bobPhase * 1.6) * 0.08;
      // Soft halo
      const hg = ctx.createRadialGradient(p.x, by, 2, p.x, by, p.radius * 2.2 * pulse);
      hg.addColorStop(0, p.golden ? 'rgba(255, 224, 115, 0.7)' : 'rgba(218, 252, 255, 0.65)');
      hg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(p.x, by, p.radius * 2.2 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Pearl sphere
      const pg = ctx.createRadialGradient(
        p.x - p.radius * 0.3,
        by - p.radius * 0.32,
        1,
        p.x,
        by,
        p.radius
      );
      if (p.golden) {
        pg.addColorStop(0, '#fffce0');
        pg.addColorStop(0.55, '#ffd466');
        pg.addColorStop(1, '#d98a2b');
      } else {
        pg.addColorStop(0, '#ffffff');
        pg.addColorStop(0.6, '#d9f5ff');
        pg.addColorStop(1, '#79bfd4');
      }
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(p.x, by, p.radius * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Glint
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x - p.radius * 0.32, by - p.radius * 0.32, p.radius * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 12b. Drifting Forage Bubbles (tappable by Reef Scavengers)
    this.drawForageBubbles(ctx);

    // 13. Front decor
    for (const d of activeDefs) {
      if (d.layer === 'front') this.drawDecor(ctx, d, sandTop, save);
    }

    // 13b. Arrange mode outlines
    if (this.arrangeMode) {
      for (const d of activeDefs) this.drawArrangeOutline(ctx, d, sandTop, save);
    }

    // 14. Effects & particles
    if (this.cleanSweepTimer > 0) this.drawCleanSweep(ctx, sandTop);
    this.drawParticles(ctx);

    // 15. Subtle glass vignette for cozy depth
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.35, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(4, 22, 36, 0.26)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }

  private drawWaterClarity(ctx: CanvasRenderingContext2D, waterQuality: number, sandTop: number): void {
    if (waterQuality >= 88) return;
    const cloudiness = Math.max(0, Math.min(1, (88 - waterQuality) / 48));
    const w = this.width;
    const h = this.height;
    ctx.save();
    // Subtle greenish glass haze stronger at the top and near the sand.
    const haze = ctx.createLinearGradient(0, 0, 0, h);
    haze.addColorStop(0, `rgba(112, 138, 78, ${(0.05 + cloudiness * 0.12).toFixed(3)})`);
    haze.addColorStop(0.55, `rgba(96, 126, 68, ${(0.03 + cloudiness * 0.08).toFixed(3)})`);
    haze.addColorStop(1, `rgba(74, 104, 52, ${(0.08 + cloudiness * 0.18).toFixed(3)})`);
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, w, h);

    // Subtle algae specks clinging to the glass (deterministic placement).
    const specks = Math.round(14 + cloudiness * 34);
    for (let i = 0; i < specks; i++) {
      const a = Math.sin(i * 12.9898) * 43758.5453;
      const b = Math.sin((i + 7) * 78.233) * 12543.123;
      const fx = a - Math.floor(a);
      const fy = b - Math.floor(b);
      const edge = i % 3 === 0 ? (i % 2 === 0 ? 0.05 + fx * 0.07 : 0.88 + fx * 0.07) : 0.04 + fx * 0.92;
      const x = edge * w;
      const y = i % 3 === 0 ? fy * sandTop : sandTop * (0.72 + fy * 0.26);
      const r = 1 + ((i * 7) % 5) * 0.55;
      ctx.fillStyle = `rgba(${70 + (i % 4) * 8}, ${104 + (i % 3) * 10}, 52, ${(0.12 + cloudiness * 0.26).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.5, r, (i % 5) * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawOceanBreeze(ctx: CanvasRenderingContext2D, sandTop: number): void {
    const w = this.width;
    const t = this.time;
    ctx.save();
    // Three gentle shimmering golden-aqua current ribbons drifting across the tank.
    for (let i = 0; i < 3; i++) {
      const baseY = sandTop * (0.24 + i * 0.19);
      const ribbonW = w * 0.78;
      const offset = ((t * (40 + i * 12) + i * w * 0.5) % (w + ribbonW)) - ribbonW * 0.5;
      const grad = ctx.createLinearGradient(offset - ribbonW * 0.5, baseY, offset + ribbonW * 0.5, baseY);
      grad.addColorStop(0, 'rgba(150, 244, 255, 0)');
      grad.addColorStop(0.4, 'rgba(160, 246, 255, 0.16)');
      grad.addColorStop(0.62, 'rgba(255, 238, 164, 0.2)');
      grad.addColorStop(1, 'rgba(255, 232, 150, 0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 3.6 - i * 0.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const startX = offset - ribbonW * 0.5;
      const endX = offset + ribbonW * 0.5;
      for (let x = startX; x <= endX; x += 20) {
        const wy = baseY + Math.sin(x * 0.02 - t * 2.1 + i * 1.7) * (6 + i * 2);
        if (x === startX) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }
    // Drifting golden-aqua motes.
    for (let i = 0; i < 16; i++) {
      const seed = i * 2.37;
      const x = ((i * 0.063 + t * (0.014 + (i % 3) * 0.004) + Math.sin(t * 0.4 + seed) * 0.02 + 1) % 1) * w;
      const y = sandTop * (0.16 + ((i * 0.173) % 0.62)) + Math.sin(t * 1.2 + seed) * 8;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + seed);
      const col = i % 2 === 0 ? '255, 236, 160' : '168, 248, 255';
      ctx.fillStyle = `rgba(${col}, ${(0.18 + pulse * 0.32).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, 1.4 + pulse * 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawCleanSweep(ctx: CanvasRenderingContext2D, sandTop: number): void {
    const w = this.width;
    const total = 1.5;
    const progress = 1 - Math.max(0, Math.min(1, this.cleanSweepTimer / total));
    const sweepX = progress * (w + 140) - 70;
    ctx.save();
    const g = ctx.createLinearGradient(sweepX - 80, 0, sweepX + 80, 0);
    g.addColorStop(0, 'rgba(120, 240, 230, 0)');
    g.addColorStop(0.5, 'rgba(150, 250, 240, 0.22)');
    g.addColorStop(1, 'rgba(120, 240, 230, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(sweepX - 80, 0, 160, sandTop + 20);
    ctx.strokeStyle = 'rgba(200, 255, 250, 0.5)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 9; i++) {
      const sy = sandTop * (0.08 + ((i * 0.113) % 0.86));
      const sx = sweepX + Math.sin(i * 2.1 + this.time * 9) * 26;
      ctx.beginPath();
      ctx.moveTo(sx - 5, sy);
      ctx.lineTo(sx + 5, sy);
      ctx.moveTo(sx, sy - 5);
      ctx.lineTo(sx, sy + 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawWeatherOverlay(ctx: CanvasRenderingContext2D, weatherId: WeatherId, sandTop: number): void {
    const w = this.width;
    const t = this.time;
    ctx.save();

    if (weatherId === 'sunburst') {
      // Warm golden sunbeam accent glow near top surface
      const topGlow = ctx.createLinearGradient(0, 0, 0, Math.min(sandTop * 0.55, 220));
      topGlow.addColorStop(0, 'rgba(255, 232, 150, 0.08)');
      topGlow.addColorStop(0.55, 'rgba(255, 224, 130, 0.04)');
      topGlow.addColorStop(1, 'rgba(255, 224, 130, 0)');
      ctx.fillStyle = topGlow;
      ctx.fillRect(0, 0, w, Math.min(sandTop * 0.55, 220));

      // Drifting golden shimmer motes near the surface
      for (let i = 0; i < 14; i++) {
        const seed = i * 1.73;
        const x = ((i * 0.077 + t * (0.012 + (i % 3) * 0.004)) % 1) * w;
        const y = 24 + ((i * 19) % 110) + Math.sin(t * 1.4 + seed) * 6;
        const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.6 + seed * 2));
        const r = 1.4 + (i % 3) * 0.7;
        ctx.fillStyle = `rgba(255, 240, 172, ${(0.22 + pulse * 0.32).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (weatherId === 'reef_drizzle') {
      // Fine slanted translucent rain streaks near top surface (y: 0..64)
      ctx.strokeStyle = 'rgba(215, 244, 255, 0.28)';
      ctx.lineWidth = 1.1;
      ctx.lineCap = 'round';
      for (let i = 0; i < 18; i++) {
        const cycle = (t * (1.7 + (i % 4) * 0.28) + i * 0.37) % 1;
        const sx = ((i * 0.061 + 0.03) % 1) * w;
        const sy = cycle * 54;
        const len = 10 + (i % 3) * 4;
        ctx.globalAlpha = 0.16 + (1 - cycle) * 0.24;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - len * 0.28, Math.min(64, sy + len));
        ctx.stroke();
      }

      // Soft expanding concentric surface ripples along waterline (y ≈ 16..28)
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 6; i++) {
        const phase = (t * 0.65 + i * 0.43) % 1;
        const rx = w * (0.1 + ((i * 0.165) % 0.82));
        const ry = 17 + (i % 3) * 4.5;
        const radX = 6 + phase * 22;
        const radY = 1.8 + phase * 5.2;
        ctx.strokeStyle = `rgba(225, 248, 255, ${((1 - phase) * 0.34).toFixed(3)})`;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.ellipse(rx, ry, radX, radY, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (weatherId === 'biolum_fog') {
      // 3 gently drifting translucent teal/lavender mist bands across upper-mid water
      const bands = [
        { yFrac: 0.22, color: 'rgba(110, 238, 224, 0.09)', speed: 0.22, amp: 14, h: 48 },
        { yFrac: 0.38, color: 'rgba(178, 146, 255, 0.085)', speed: -0.18, amp: 18, h: 56 },
        { yFrac: 0.54, color: 'rgba(104, 226, 232, 0.075)', speed: 0.15, amp: 12, h: 44 }
      ];
      for (let b = 0; b < bands.length; b++) {
        const band = bands[b];
        const baseY = sandTop * band.yFrac + Math.sin(t * 0.55 + b * 2.1) * 8;
        const drift = Math.sin(t * band.speed + b * 1.4) * 28;
        const g = ctx.createLinearGradient(0, baseY - band.h * 0.6, 0, baseY + band.h * 0.6);
        g.addColorStop(0, 'rgba(120, 235, 230, 0)');
        g.addColorStop(0.5, band.color);
        g.addColorStop(1, 'rgba(165, 145, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, baseY - band.h * 0.5);
        for (let x = 0; x <= w; x += 28) {
          const wy = baseY - band.h * 0.35 + Math.sin((x + drift) * 0.014 + t * 0.7 + b) * band.amp;
          ctx.lineTo(x, wy);
        }
        ctx.lineTo(w, baseY + band.h * 0.6);
        ctx.lineTo(0, baseY + band.h * 0.6);
        ctx.closePath();
        ctx.fill();
      }

      // Softly pulsing bioluminescent spore motes
      for (let i = 0; i < 16; i++) {
        const seed = i * 2.13;
        const x = ((i * 0.067 + Math.sin(t * 0.25 + seed) * 0.04 + 1) % 1) * w;
        const y = sandTop * (0.14 + ((i * 0.19) % 0.62)) + Math.cos(t * 0.65 + seed) * 10;
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + seed);
        const col = i % 2 === 0 ? '130, 252, 232' : '202, 168, 255';
        const r = 1.6 + pulse * 1.6;
        ctx.fillStyle = `rgba(${col}, ${(0.18 + pulse * 0.34).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (weatherId === 'spring_tide') {
      // 3 translucent sweeping current ribbons drifting smoothly left-to-right across mid-water
      for (let i = 0; i < 3; i++) {
        const baseY = sandTop * (0.28 + i * 0.2);
        const ribbonW = w * 0.72;
        const offset = ((t * (48 + i * 14) + i * w * 0.42) % (w + ribbonW)) - ribbonW * 0.5;
        const grad = ctx.createLinearGradient(offset - ribbonW * 0.5, baseY, offset + ribbonW * 0.5, baseY);
        grad.addColorStop(0, 'rgba(170, 244, 255, 0)');
        grad.addColorStop(0.35, 'rgba(170, 244, 255, 0.14)');
        grad.addColorStop(0.65, 'rgba(214, 252, 255, 0.18)');
        grad.addColorStop(1, 'rgba(170, 244, 255, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 4.5 - i * 0.7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        const startX = offset - ribbonW * 0.5;
        const endX = offset + ribbonW * 0.5;
        for (let x = startX; x <= endX; x += 18) {
          const wy = baseY + Math.sin(x * 0.022 - t * 2.4 + i * 1.8) * (7 + i * 2);
          if (x === startX) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      }
    } else if (weatherId === 'starfall') {
      // Slow slanted golden-cyan stardust streaks fading softly downward
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const cycle = (t * (0.34 + (i % 3) * 0.09) + i * 0.29) % 1;
        const sx = w * (0.14 + ((i * 0.19) % 0.78)) - cycle * 38;
        const sy = 10 + cycle * Math.min(sandTop * 0.46, 175);
        const alpha = Math.sin(cycle * Math.PI) * 0.44;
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

      // Twinkling 4-point star sparkles near upper water surface
      for (let i = 0; i < 12; i++) {
        const seed = i * 1.91;
        const sx = w * (0.07 + ((i * 0.083) % 0.88)) + Math.sin(t * 0.4 + seed) * 5;
        const sy = 20 + ((i * 23) % 108);
        const twinkle = 0.2 + 0.8 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.8 + seed * 2.1), 2);
        const sz = 2.6 + (i % 3) * 1.3;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.fillStyle = i % 2 === 0
          ? `rgba(255, 244, 186, ${(0.22 + twinkle * 0.52).toFixed(3)})`
          : `rgba(174, 246, 255, ${(0.22 + twinkle * 0.48).toFixed(3)})`;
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

    ctx.restore();
  }

  private drawArrangeOutline(ctx: CanvasRenderingContext2D, d: DecorDef, sandTop: number, save: SaveState): void {
    const x = this.decorPx(d, save);
    const selected = this.selectedDecorId === d.id;
    const halfW = Math.max(34, 42 * d.scale);
    const hgt = 105 * d.scale;
    const top = sandTop - hgt;
    ctx.save();
    ctx.lineWidth = selected ? 2.4 : 1.4;
    ctx.setLineDash(selected ? [7, 4] : [4, 5]);
    ctx.strokeStyle = selected ? '#ffd466' : 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.roundRect(x - halfW, top, halfW * 2, hgt + 22, 12);
    ctx.stroke();
    ctx.setLineDash([]);
    // drag handle pill (never mirrored)
    const pw = 54;
    const ph = 18;
    const py = sandTop + 30;
    ctx.fillStyle = selected ? 'rgba(255,212,102,0.95)' : 'rgba(10,40,60,0.7)';
    ctx.beginPath();
    ctx.roundRect(x - pw / 2, py, pw, ph, ph / 2);
    ctx.fill();
    ctx.strokeStyle = selected ? '#fff3c4' : 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = selected ? '#4a3200' : '#ffffff';
    ctx.font = '700 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('< \u22ef >', x, py + ph / 2 + 0.5);
    ctx.restore();
  }

  private drawWhaleCalf(ctx: CanvasRenderingContext2D): void {
    const wh = this.whale;
    const y = wh.y * this.height + Math.sin(wh.phase) * 8;
    const happy = Math.min(1, wh.happyTimer);
    ctx.save();
    ctx.translate(wh.x, y);
    ctx.scale(wh.dir, 1);
    ctx.globalAlpha = 0.5 + happy * 0.2;
    const glow = ctx.createRadialGradient(0, 0, 10, 0, 0, 120);
    glow.addColorStop(0, 'rgba(160,240,255,0.3)');
    glow.addColorStop(1, 'rgba(160,240,255,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 120, 0, Math.PI * 2);
    ctx.fill();
    const wave = Math.sin(wh.phase * 1.6);
    const body = ctx.createLinearGradient(0, -34, 0, 34);
    body.addColorStop(0, 'rgba(120,200,255,0.85)');
    body.addColorStop(1, 'rgba(90,230,235,0.7)');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(62, 2);
    ctx.bezierCurveTo(60, -30, 20, -38, -20, -26);
    ctx.bezierCurveTo(-46, -18, -62, -6 + wave * 6, -80, -14 + wave * 18);
    ctx.lineTo(-94, -34 + wave * 20);
    ctx.quadraticCurveTo(-88, -10 + wave * 14, -84, 0 + wave * 10);
    ctx.quadraticCurveTo(-88, 12 + wave * 14, -94, 30 + wave * 20);
    ctx.lineTo(-80, 8 + wave * 12);
    ctx.bezierCurveTo(-60, 14, -40, 28, -10, 32);
    ctx.bezierCurveTo(30, 36, 60, 28, 62, 2);
    ctx.closePath();
    ctx.fill();
    // belly
    ctx.fillStyle = 'rgba(230,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(10, 18, 44, 11, 0.05, 0, Math.PI * 2);
    ctx.fill();
    // pectoral fin
    ctx.fillStyle = 'rgba(110,190,240,0.8)';
    ctx.beginPath();
    ctx.moveTo(14, 12);
    ctx.quadraticCurveTo(0, 40 + wave * 4, -22, 44 + wave * 6);
    ctx.quadraticCurveTo(-8, 26, 4, 10);
    ctx.closePath();
    ctx.fill();
    // rim highlight
    ctx.strokeStyle = 'rgba(230,255,255,0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-18, -26);
    ctx.bezierCurveTo(20, -38, 58, -30, 62, 0);
    ctx.stroke();
    // eye
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#0a2a44';
    ctx.beginPath();
    ctx.arc(40, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(41, -1, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawStarfish(ctx: CanvasRenderingContext2D): void {
    const x = this.starfishX * this.width;
    const y = this.companionY('sun_starfish');
    const breathe = 1 + Math.sin(this.time * 1.8) * 0.04 + this.starfishHappyTimer * 0.06;
    ctx.save();
    ctx.translate(x, y);
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 38);
    glow.addColorStop(0, `rgba(255,230,140,${0.45 + Math.sin(this.time * 1.8) * 0.12})`);
    glow.addColorStop(1, 'rgba(255,230,140,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.scale(breathe, breathe * 0.62);
    ctx.rotate(-0.15);
    ctx.fillStyle = '#ffb347';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 === 0 ? 20 : 8;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffe08a';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.fillStyle = '#ff8f3a';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 11, Math.sin(a) * 11, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // occasional glint
    const gl = Math.max(0, Math.sin(this.time * 0.9));
    if (gl > 0.92 || this.starfishHappyTimer > 0) {
      ctx.save();
      ctx.strokeStyle = '#fff1a8';
      ctx.lineWidth = 1.6;
      const gx = x + 10;
      const gy = y - 10;
      ctx.beginPath();
      ctx.moveTo(gx - 5, gy);
      ctx.lineTo(gx + 5, gy);
      ctx.moveTo(gx, gy - 5);
      ctx.lineTo(gx, gy + 5);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawShrimp(ctx: CanvasRenderingContext2D): void {
    const x = this.shrimpX * this.width;
    const y = this.companionY('cleaner_shrimp');
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(this.shrimpFacing, 1);
    const legSwing = Math.sin(this.shrimpPhase * 2) * 2;
    // body
    ctx.fillStyle = '#ff7a6b';
    ctx.beginPath();
    ctx.moveTo(12, -2);
    ctx.bezierCurveTo(10, -14, -6, -16, -12, -8);
    ctx.quadraticCurveTo(-16, -2, -13, 4);
    ctx.quadraticCurveTo(-6, 0, 2, 2);
    ctx.quadraticCurveTo(10, 4, 12, -2);
    ctx.fill();
    // white stripe
    ctx.strokeStyle = '#fff4ee';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-8, -9);
    ctx.quadraticCurveTo(0, -12, 8, -7);
    ctx.stroke();
    // tail fan
    ctx.fillStyle = '#ff9a8a';
    ctx.beginPath();
    ctx.moveTo(-12, 0);
    ctx.lineTo(-20, -5);
    ctx.lineTo(-19, 4);
    ctx.closePath();
    ctx.fill();
    // antennae
    ctx.strokeStyle = '#ffd0c4';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(11, -3);
    ctx.quadraticCurveTo(22, -14, 30, -8 + legSwing * 0.5);
    ctx.moveTo(11, -2);
    ctx.quadraticCurveTo(24, -6, 31, -1);
    ctx.stroke();
    // legs
    ctx.strokeStyle = '#ff9a8a';
    for (let i = 0; i < 4; i++) {
      const lx = -6 + i * 4;
      ctx.beginPath();
      ctx.moveTo(lx, 2);
      ctx.lineTo(lx + (i % 2 ? legSwing : -legSwing), 8);
      ctx.stroke();
    }
    // eye
    ctx.fillStyle = '#1e1e2e';
    ctx.beginPath();
    ctx.arc(8, -6, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawHermitCrab(ctx: CanvasRenderingContext2D): void {
    const x = this.crabX * this.width;
    const y = this.companionY('hermit_crab');
    const step = Math.sin(this.crabWalkPhase) * 2;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(this.crabFacing, 1);
    // legs
    ctx.strokeStyle = '#e0714a';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const lx = 2 + i * 5;
      ctx.beginPath();
      ctx.moveTo(lx, -2);
      ctx.lineTo(lx + 4, 5 + (i % 2 ? step : -step) * 0.5);
      ctx.stroke();
    }
    // shell
    const sg = ctx.createRadialGradient(-6, -16, 2, -4, -10, 16);
    sg.addColorStop(0, '#fff0d6');
    sg.addColorStop(1, '#d9a679');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(-14, 2);
    ctx.bezierCurveTo(-18, -14, -4, -26, 6, -14);
    ctx.bezierCurveTo(10, -8, 8, -2, 6, 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#b57a52';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-6, -4);
    ctx.quadraticCurveTo(-10, -12, -2, -16);
    ctx.quadraticCurveTo(0, -10, -3, -8);
    ctx.stroke();
    // body + claw
    ctx.fillStyle = '#f08a5d';
    ctx.beginPath();
    ctx.ellipse(10, -1, 8, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(20, -3 + step * 0.3, 5, 3.4, -0.3, 0, Math.PI * 2);
    ctx.fill();
    // eye stalks
    ctx.strokeStyle = '#f08a5d';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(12, -5);
    ctx.lineTo(13, -10);
    ctx.moveTo(16, -5);
    ctx.lineTo(18, -10);
    ctx.stroke();
    ctx.fillStyle = '#1e1e2e';
    ctx.beginPath();
    ctx.arc(13, -11, 1.5, 0, Math.PI * 2);
    ctx.arc(18, -11, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawDecor(ctx: CanvasRenderingContext2D, d: DecorDef, sandTop: number, save: SaveState): void {
    const x = this.decorPx(d, save);
    const flipped = this.decorFlipped(d, save);
    const y = sandTop + (d.layer === 'front' ? 14 : d.layer === 'mid' ? 4 : -4);
    const s = d.scale;
    const sway = Math.sin(this.time * 1.45 + d.defaultX * 8) * 10;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(flipped ? -s : s, s);

    if (d.glowColor) {
      const gg = ctx.createRadialGradient(0, -34, 4, 0, -34, 72);
      gg.addColorStop(0, d.glowColor);
      gg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save();
      ctx.globalAlpha = 0.24 + Math.sin(this.time * 1.8) * 0.06;
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(0, -34, 72, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    switch (d.kind) {
      case 'shell': {
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.moveTo(-14, -43);
        ctx.lineTo(43, -3);
        ctx.lineTo(-6, 0);
        ctx.ellipse(-6, -22, 23, 22, 0, Math.PI / 2, Math.PI * 1.5);
        ctx.fill();
        ctx.strokeStyle = d.secondaryColor;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let t = 0; t <= 13; t += .12) {
          ctx.lineTo(-6 + Math.cos(t) * t * 1.65, -22 + Math.sin(t) * t * 1.55);
        }
        ctx.stroke();
        break;
      }
      case 'carousel': {
        ctx.fillStyle = d.secondaryColor;
        ctx.fillRect(-3, -76, 6, 76);
        ctx.fillRect(-37, -6, 74, 7);
        for (let i = 0; i < 8; i++) {
          ctx.fillStyle = i % 2 ? d.primaryColor : d.secondaryColor;
          ctx.beginPath();
          ctx.moveTo(0, -90);
          ctx.lineTo(i * 11 - 44, -64);
          ctx.lineTo(i * 11 - 33, -64);
          ctx.fill();
        }
        for (const side of [-1, 1]) {
          ctx.save();
          ctx.translate(side * 28 * Math.cos(this.time), -34 + side * Math.sin(this.time * 3) * 6);
          ctx.scale(side, 1);
          ctx.strokeStyle = side > 0 ? '#70f4df' : '#ffc192';
          ctx.lineCap = 'round';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(10, -9);
          ctx.bezierCurveTo(-3, -22, -13, -8, -3, 1);
          ctx.bezierCurveTo(10, 11, -7, 20, -6, 10);
          ctx.stroke();
          ctx.fillStyle = '#213754';
          ctx.fillRect(0, -14, 3, 3);
          ctx.restore();
        }
        break;
      }
      case 'kelp': {
        for (let i = -1; i <= 1; i++) {
          const bx = i * 16;
          const h = i === 0 ? 155 : i < 0 ? 120 : 132;
          ctx.strokeStyle = i === 0 ? d.secondaryColor : d.primaryColor;
          ctx.lineWidth = 7;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(bx, 0);
          ctx.bezierCurveTo(bx + sway * 0.6, -h * 0.35, bx - sway * 0.8, -h * 0.7, bx + sway, -h);
          ctx.stroke();

          ctx.fillStyle = i === 0 ? d.secondaryColor : d.primaryColor;
          for (let j = 1; j <= 4; j++) {
            const t = j / 4.5;
            const lx = bx + Math.sin(t * 3 + this.time * 1.4) * 6;
            const ly = -h * t;
            ctx.beginPath();
            ctx.ellipse(lx + (j % 2 === 0 ? 9 : -9), ly, 10, 4.5, j % 2 === 0 ? -0.45 : 0.45, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        break;
      }
      case 'coral_fan': {
        ctx.strokeStyle = d.primaryColor;
        ctx.lineCap = 'round';
        for (let i = -2; i <= 2; i++) {
          ctx.lineWidth = 8 - Math.abs(i) * 1.1;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(i * 12 + sway * 0.25, -42, i * 21 + sway * 0.4, -76 + Math.abs(i) * 10);
          ctx.stroke();
        }
        ctx.fillStyle = d.secondaryColor;
        for (let i = -2; i <= 2; i++) {
          ctx.beginPath();
          ctx.arc(i * 21 + sway * 0.4, -76 + Math.abs(i) * 10, 5.5, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'brain_coral': {
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.ellipse(0, -14, 34, 24, 0, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = d.secondaryColor;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-20, -14);
        ctx.quadraticCurveTo(-12, -28, 0, -24);
        ctx.quadraticCurveTo(14, -20, 22, -12);
        ctx.moveTo(-12, -8);
        ctx.quadraticCurveTo(0, -18, 12, -8);
        ctx.stroke();
        break;
      }
      case 'driftwood': {
        ctx.strokeStyle = d.primaryColor;
        ctx.lineWidth = 22;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-58, 6);
        ctx.bezierCurveTo(-40, -68, 38, -74, 58, 6);
        ctx.stroke();
        ctx.strokeStyle = d.secondaryColor;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(-42, -10);
        ctx.bezierCurveTo(-24, -60, 26, -64, 42, -10);
        ctx.stroke();
        break;
      }
      case 'pearl_clam': {
        const open = 0.25 + Math.sin(this.time * 0.9) * 0.14;
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.ellipse(0, -8, 32, 14, 0, 0, Math.PI);
        ctx.fill();
        ctx.save();
        ctx.translate(0, -10);
        ctx.rotate(-open);
        ctx.fillStyle = '#b49ce8';
        ctx.beginPath();
        ctx.ellipse(0, -8, 32, 18, 0, Math.PI, 0);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = d.secondaryColor;
        ctx.beginPath();
        ctx.arc(0, -14, 9.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-3, -17, 3, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'anemone': {
        ctx.fillStyle = '#963c68';
        ctx.beginPath();
        ctx.ellipse(0, -4, 24, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        for (let i = -3; i <= 3; i++) {
          const tx = i * 7 + sway * 0.45;
          const ty = -42 - (3 - Math.abs(i)) * 6;
          ctx.strokeStyle = d.primaryColor;
          ctx.lineWidth = 6.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(i * 4.5, -6);
          ctx.quadraticCurveTo(i * 7 - sway * 0.2, -26, tx, ty);
          ctx.stroke();
          ctx.fillStyle = d.secondaryColor;
          ctx.beginPath();
          ctx.arc(tx, ty, 4.2, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'anchor': {
        ctx.save();
        ctx.rotate(-0.22);
        ctx.strokeStyle = d.primaryColor;
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.lineTo(0, -70);
        ctx.moveTo(-20, -56);
        ctx.lineTo(20, -56);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -24, 26, 0.25, Math.PI - 0.25);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -76, 8, 0, Math.PI * 2);
        ctx.stroke();
        // Cozy moss tuft
        ctx.fillStyle = d.secondaryColor;
        ctx.beginPath();
        ctx.ellipse(-16, -12, 10, 6, 0.2, 0, Math.PI * 2);
        ctx.ellipse(18, -56, 8, 5, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        break;
      }
      case 'volcano': {
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.moveTo(-36, 4);
        ctx.lineTo(-14, -46);
        ctx.lineTo(14, -46);
        ctx.lineTo(36, 4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = d.secondaryColor;
        ctx.beginPath();
        ctx.ellipse(0, -45, 13, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'lantern_post': {
        const lsw = Math.sin(this.time * 1.6 + d.defaultX * 5) * 0.09;
        // Wrought-brass curved post
        ctx.strokeStyle = d.primaryColor;
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, 2);
        ctx.bezierCurveTo(0, -50, -2, -92, 20, -104);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(20, -104);
        ctx.quadraticCurveTo(32, -108, 34, -96);
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.ellipse(0, 2, 14, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        // Hanging glass lantern
        ctx.save();
        ctx.translate(34, -96);
        ctx.rotate(lsw);
        ctx.strokeStyle = d.primaryColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 8);
        ctx.stroke();
        const lflick = 0.85 + Math.sin(this.time * 5 + d.defaultX * 9) * 0.1;
        const halo = ctx.createRadialGradient(0, 24, 2, 0, 24, 46);
        halo.addColorStop(0, 'rgba(255, 224, 140, 0.85)');
        halo.addColorStop(1, 'rgba(255, 200, 100, 0)');
        ctx.save();
        ctx.globalAlpha = lflick;
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 24, 46, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.moveTo(-8, 10);
        ctx.lineTo(0, 5);
        ctx.lineTo(8, 10);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 244, 200, 0.45)';
        ctx.beginPath();
        ctx.roundRect(-7, 10, 14, 22, 3);
        ctx.fill();
        ctx.strokeStyle = d.primaryColor;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = d.secondaryColor;
        ctx.beginPath();
        ctx.ellipse(0, 22, 4, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fffbe0';
        ctx.beginPath();
        ctx.arc(0, 22, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = d.primaryColor;
        ctx.fillRect(-8, 32, 16, 3);
        ctx.restore();
        break;
      }
      case 'thermal_vent': {
        const pulse = 0.5 + Math.sin(this.time * 2.4 + d.defaultX * 6) * 0.5;
        // Stacked obsidian chimney rocks
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.moveTo(-40, 4);
        ctx.lineTo(-30, -22);
        ctx.lineTo(-14, -30);
        ctx.lineTo(-12, -58);
        ctx.lineTo(-4, -70);
        ctx.lineTo(10, -66);
        ctx.lineTo(16, -40);
        ctx.lineTo(30, -24);
        ctx.lineTo(42, 4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.beginPath();
        ctx.moveTo(-30, -20);
        ctx.lineTo(-14, -30);
        ctx.lineTo(-12, -56);
        ctx.lineTo(-18, -34);
        ctx.closePath();
        ctx.fill();
        // Smaller side rock
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.moveTo(24, 4);
        ctx.lineTo(30, -20);
        ctx.lineTo(44, -26);
        ctx.lineTo(52, 4);
        ctx.closePath();
        ctx.fill();
        // Glowing magma fissures
        ctx.save();
        ctx.globalAlpha = 0.6 + pulse * 0.4;
        ctx.strokeStyle = d.secondaryColor;
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-6, -64);
        ctx.lineTo(-2, -48);
        ctx.lineTo(-8, -34);
        ctx.lineTo(0, -18);
        ctx.moveTo(-26, -14);
        ctx.lineTo(-18, -8);
        ctx.lineTo(-22, 0);
        ctx.moveTo(34, -10);
        ctx.lineTo(40, -2);
        ctx.stroke();
        ctx.restore();
        // Pulsing vent rim
        const rimG = ctx.createRadialGradient(3, -68, 1, 3, -68, 18 + pulse * 6);
        rimG.addColorStop(0, 'rgba(255, 220, 150, 0.9)');
        rimG.addColorStop(1, 'rgba(255, 110, 60, 0)');
        ctx.fillStyle = rimG;
        ctx.beginPath();
        ctx.arc(3, -68, 18 + pulse * 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pulse > 0.5 ? '#ff8a4c' : '#ff6f61';
        ctx.beginPath();
        ctx.ellipse(3, -68, 9, 3.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe6a8';
        ctx.beginPath();
        ctx.ellipse(3, -68.5, 4.5, 1.5, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'ruins': {
        ctx.fillStyle = d.primaryColor;
        ctx.fillRect(-34, -84, 18, 86);
        ctx.fillRect(16, -64, 18, 66);
        ctx.fillRect(-40, -92, 30, 10);
        ctx.fillStyle = d.secondaryColor;
        ctx.beginPath();
        ctx.ellipse(-25, -88, 12, 6, 0, 0, Math.PI * 2);
        ctx.ellipse(25, -62, 11, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'crystal': {
        const shards = [
          { x: -16, h: 52, w: 12, a: -0.22, c: d.secondaryColor },
          { x: 0, h: 78, w: 16, a: 0.04, c: d.primaryColor },
          { x: 18, h: 48, w: 11, a: 0.25, c: d.secondaryColor }
        ];
        for (const sh of shards) {
          ctx.save();
          ctx.translate(sh.x, 0);
          ctx.rotate(sh.a);
          ctx.fillStyle = sh.c;
          ctx.globalAlpha = 0.9;
          ctx.beginPath();
          ctx.moveTo(-sh.w, 0);
          ctx.lineTo(-sh.w * 0.5, -sh.h * 0.72);
          ctx.lineTo(0, -sh.h);
          ctx.lineTo(sh.w * 0.5, -sh.h * 0.72);
          ctx.lineTo(sh.w, 0);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.45)';
          ctx.beginPath();
          ctx.moveTo(-sh.w * 0.2, -6);
          ctx.lineTo(-sh.w * 0.2, -sh.h * 0.68);
          ctx.lineTo(0, -sh.h);
          ctx.lineTo(sh.w * 0.12, -sh.h * 0.65);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        break;
      }
      default:
        break;
    }

    ctx.restore();
  }

  private drawForageBubbles(ctx: CanvasRenderingContext2D): void {
    for (const b of this.forageBubbles) {
      const bx = b.x + Math.sin(b.wobble) * 3;
      const by = b.y + Math.cos(b.wobble * 0.8) * 2;
      const fade = b.life < 2 ? Math.max(0.2, b.life / 2) : 1;
      const pulse = 1 + Math.sin(this.time * 3 + b.id) * 0.05;
      const rr = b.radius * pulse;
      const bait = b.kind === 'bait';
      ctx.save();
      ctx.globalAlpha = fade;

      // Translucent pearlescent halo
      const halo = ctx.createRadialGradient(bx, by, rr * 0.2, bx, by, rr * 2.1);
      halo.addColorStop(0, bait ? 'rgba(255, 224, 172, 0.55)' : 'rgba(196, 244, 255, 0.55)');
      halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(bx, by, rr * 2.1, 0, Math.PI * 2);
      ctx.fill();

      // Glossy bubble sphere
      const sphere = ctx.createRadialGradient(
        bx - rr * 0.32,
        by - rr * 0.36,
        rr * 0.08,
        bx,
        by,
        rr
      );
      sphere.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
      sphere.addColorStop(0.45, bait ? 'rgba(255, 234, 204, 0.62)' : 'rgba(214, 247, 255, 0.62)');
      sphere.addColorStop(0.82, bait ? 'rgba(255, 198, 142, 0.48)' : 'rgba(150, 224, 246, 0.48)');
      sphere.addColorStop(1, 'rgba(255, 255, 255, 0.28)');
      ctx.fillStyle = sphere;
      ctx.beginPath();
      ctx.arc(bx, by, rr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Crisp specular highlight
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(bx, by, rr * 0.72, Math.PI * 1.12, Math.PI * 1.48);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(bx - rr * 0.36, by - rr * 0.38, rr * 0.14, 0, Math.PI * 2);
      ctx.fill();

      // Crisp center icon
      ctx.font = `700 ${Math.round(rr * 1.02)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#1b2e3c';
      ctx.fillText(bait ? '🪱' : '🥣', bx, by + rr * 0.06);
      ctx.restore();
    }
  }

  private drawAmbientBubbles(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const b of this.ambientBubbles) {
      ctx.strokeStyle = `rgba(255,255,255,${b.alpha})`;
      ctx.fillStyle = `rgba(225,252,255,${b.alpha * 0.35})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = `rgba(255,255,255,${b.alpha * 0.9})`;
      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.32, b.y - b.r * 0.32, b.r * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const pt of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.alpha));
      if (pt.kind === 'bubble') {
        ctx.strokeStyle = pt.color;
        ctx.fillStyle = 'rgba(225,252,255,0.22)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (pt.kind === 'sparkle') {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.kind === 'ripple') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (pt.kind === 'heart') {
        ctx.fillStyle = pt.color;
        const s = pt.size * 0.55;
        ctx.translate(pt.x, pt.y);
        ctx.beginPath();
        ctx.moveTo(0, s * 0.7);
        ctx.bezierCurveTo(-s * 1.4, -s * 0.4, -s * 0.6, -s * 1.4, 0, -s * 0.4);
        ctx.bezierCurveTo(s * 0.6, -s * 1.4, s * 1.4, -s * 0.4, 0, s * 0.7);
        ctx.fill();
      } else if (pt.kind === 'text' && pt.text) {
        ctx.font = '700 15px Fredoka, Nunito, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(6, 30, 48, 0.7)';
        ctx.strokeText(pt.text, pt.x, pt.y);
        ctx.fillStyle = pt.color;
        ctx.fillText(pt.text, pt.x, pt.y);
      }
      ctx.restore();
    }
  }
}
