// Side-effect import: wires the tank->dive bonus provider into fishing.ts.
// (Must be a separate import; ecosystem.ts stays function-body-only with storage.)
import './data/ecosystem';
import { sanitizeCompetitions } from './competitions';
import { sanitizeHarbour } from './data/harbour';
import { sanitizeAmbienceOn, sanitizeMusicTrack } from './soundscape';
import { createVisitorState, isMorph, VISITORS } from './data/hatchery';
import { ACHIEVEMENT_MAP, TITLE_MAP } from './data/achievements';
import {
  DECOR_ITEMS,
  DECOR_MAP,
  MAX_BAIT_STOCK,
  MAX_FOOD_STOCK,
  MAX_PLAYER_LEVEL,
  SPECIES_MAP,
  THEME_MAP,
  UPGRADES,
  ZONE_MAP,
  getCollectionPearlMultiplier,
  getDecorPearlMultiplier,
  getMaxStamina,
  getPlayerLevelPearlBonus,
  getXpForNextLevel
} from './data/catalog';
import {
  getCompanionHungerDrainMult,
  getCompanionPearlMultiplier,
  isCompanionId,
  isFishTrait,
  rollFishTrait
} from './data/companions';
import {
  TANKS,
  TANK_MAP,
  calculateSingleWingBasePearlRate,
  clampDecorX,
  getAllTankFish,
  isTankId
} from './data/tanks';
import {
  BOBBER_MAP,
  DAILY_QUEST_MAP,
  DERBY_CASTS,
  JUNK_MAP,
  LURE_MAP,
  RARE_MAP,
  clampSkill,
  createDailyState,
  createDerbyState,
  emptyLureInventory,
  ensureDerbyWeek,
  getDateKey,
  getDerbyTierDef,
  SKILL_RANKS,
  getRankForSkill,
  getWeekKey
} from './data/fishing';
import { CRAFT_MAP } from './data/crafting';
import { MUTATORS } from './data/mutators';
import { MUSEUM_MILESTONES, getMuseumTankBonusPct, isFestivalSpeciesId, isWeatherId } from './data/ocean';
import { isAccessoryId, isDyeId } from './data/customization';
import { LEVIATHAN_BY_TROPHY, LEVIATHAN_MAP } from './data/leviathans';
import { ORDER_SLOTS, ensureOrders, isOrderKind } from './data/orders';
import { EXPEDITION_ROUTE_MAP, MAX_EXPEDITIONS, isExpeditionRouteId } from './data/expeditions';
import { REEF_GOAL_MAP } from './data/milestones';
import type { AccessoryId, DyeId } from './data/customization';
import type { WeatherId } from './data/ocean';
import type {
  BobberId,
  CompanionId,
  DailyState,
  DecorPlacement,
  DerbyState,
  DiscoveryEntry,
  ExpeditionSlot,
  FishInstance,
  LureId,
  OrderSlot,
  PendingCastSpend,
  SaveState,
  SaveStats,
  TankId,
  TankWingState,
  UpgradeId,
  ZoneId
} from './types';

export const SAVE_KEY = 'tideglass_save_v3';
export const SAVE_VERSION = 4;
export const BACKUP_KEY_PREFIX = 'tideglass_save_v3_backup_';
export const MAX_NICKNAME_LENGTH = 16;

/** Offline hunger drain per capped minute away (max 240 min -> -48). */
export const OFFLINE_HUNGER_DRAIN_PER_MIN = 0.2;

let uidCounter = 1;
export function createUid(prefix = 'fish'): string {
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function createFishInstance(speciesId: string, sizeFactor?: number): FishInstance {
  const sf = sizeFactor ?? 0.86 + Math.random() * 0.36;
  return {
    uid: createUid('f'),
    speciesId,
    trait: rollFishTrait(speciesId),
    sizeFactor: Math.round(sf * 100) / 100,
    caughtAt: Date.now(),
    hunger: 72,
    xp: 0
  };
}

export function createDefaultSave(): SaveState {
  const now = Date.now();
  // Classic WoW Level 1 Gutter Start: 1 tiny common fish, scarce worms/food/stamina, barely any pearls!
  const starter1 = createFishInstance('tangerine_clown', 0.92);
  starter1.hunger = 90;
  const starterDecor = DECOR_ITEMS.filter((d) => d.cost === 0).map((d) => d.id);

  const save: SaveState = {
    version: SAVE_VERSION,
    pearls: 10,
    totalPearlsEarned: 10,
    level: 1,
    xp: 0,
    bait: 4,
    food: 4,
    stamina: 3,
    lastStaminaRegenAt: now,
    lastForageAt: 0,
    morphsDiscovered: { tangerine_clown: ['normal'] },
    visitor: createVisitorState(getDateKey()),
    postcards: {},
    breeding: null,
    tankFish: [starter1],
    storedFish: [],
    ownedDecor: [...starterDecor],
    activeDecor: [...starterDecor],
    ownedThemes: ['lagoon'],
    activeTheme: 'lagoon',
    unlockedZones: ['shallow'],
    discoveries: {
      tangerine_clown: { count: 1, bestSize: starter1.sizeFactor, firstCaughtAt: now }
    },
    upgrades: {
      line: 0,
      hook: 0,
      weight: 0,
      capacity: 0,
      stamina: 0
    },
    divesCompleted: 0,
    divesLost: 0,
    muted: false,
    ambienceOn: true,
    musicShellTrack: 0,
    lastSavedAt: now,
    anglerSkill: 1,
    skillRank: 0,
    lures: emptyLureInventory(),
    selectedLure: null,
    ownedBobbers: ['plain'],
    equippedBobber: 'plain',
    namedRares: {},
    junkCaught: {},
    achievements: {},
    equippedTitle: null,
    stats: {
      eggsHatched: 0, visitorTips: 0, fishDonated: 0,
      fishLanded: 0,
      junkLanded: 0,
      divePearls: 0,
      mythicsLanded: 0,
      snapsWithMythic: 0,
      festivalCatches: 0,
      fullMoonDives: 0,
      ordersCompleted: 0,
      poolsTriggered: 0,
      photosTaken: 0,
      decorArranged: 0,
      companionPearls: 0,
      expeditionsCompleted: 0,
      festivalPurchases: 0
    },
    daily: createDailyState(),
    derby: createDerbyState(),
    ownedDyes: ['natural'],
    ownedAccessories: ['none'],
    trophies: {},
    leviathansDefeated: {},
    crafted: [],
    endlessBest: 0,
    endlessMutatorBests: {},
    museumFame: 0,
    museumDonated: {},
    museumClaimed: [],
    harbour: sanitizeHarbour(null),
    competitions: sanitizeCompetitions(null),
    festivalCatches: {},
    orders: [],
    orderSeq: 0,
    ownedCompanions: [],
    activeCompanions: [],
    activeTankId: 'main',
    unlockedTanks: ['main'],
    tankWings: {},
    decorLayout: {},
    festivalTokens: 0,
    expeditions: [],
    weatherSeen: [],
    waterQuality: 100,
    tankCharge: 0,
    oceanBreezeUntil: 0,
    claimedGoals: []
  };
  ensureOrders(save);
  return save;
}

export function grantPlayerXp(
  save: SaveState,
  amount: number
): { leveledUpFrom: number | null; leveledUpTo: number | null } {
  if (amount <= 0 || save.level >= MAX_PLAYER_LEVEL) {
    return { leveledUpFrom: null, leveledUpTo: null };
  }
  const startLvl = save.level;
  save.xp += Math.round(amount);
  while (save.level < MAX_PLAYER_LEVEL) {
    const needed = getXpForNextLevel(save.level);
    if (save.xp >= needed) {
      save.xp -= needed;
      save.level += 1;
      // Reward full stamina refresh on ding — classic WoW feel!
      save.stamina = getMaxStamina(save.upgrades.stamina);
    } else {
      break;
    }
  }
  if (save.level > startLvl) {
    return { leveledUpFrom: startLvl, leveledUpTo: save.level };
  }
  return { leveledUpFrom: null, leveledUpTo: null };
}

export function calculateTankPearlRate(save: SaveState): number {
  // Active wing (base rate x active wing decor) + every inactive unlocked wing.
  let base =
    calculateSingleWingBasePearlRate(save.tankFish, save) * getDecorPearlMultiplier(save.activeDecor);
  const unlocked = save.unlockedTanks ?? [];
  const wings = save.tankWings;
  if (wings) {
    for (const def of TANKS) {
      const tid = def.id;
      if (tid === save.activeTankId || !unlocked.includes(tid)) continue;
      const wing = wings[tid];
      if (!wing) continue;
      base +=
        calculateSingleWingBasePearlRate(wing.fish ?? [], save) *
        getDecorPearlMultiplier(wing.activeDecor ?? []);
    }
  }
  const lvlMult = getPlayerLevelPearlBonus(save.level);
  const collectionMult = getCollectionPearlMultiplier(save.discoveries);
  const museumMult = 1 + getMuseumTankBonusPct(save.museumClaimed) / 100;
  const companionMult = getCompanionPearlMultiplier(save.activeCompanions);
  return Math.round(base * lvlMult * collectionMult * museumMult * companionMult * 10) / 10;
}

// ---------------------------------------------------------------------------
// Migration / validation
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(v: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(min, Math.min(max, n));
}

function int(v: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  return Math.round(num(v, fallback, min, max));
}

function idList(v: unknown, valid: (id: string) => boolean): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const id of v) {
    if (typeof id === 'string' && valid(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

function sanitizeFish(list: unknown, now: number, seen: Set<string>): FishInstance[] {
  if (!Array.isArray(list)) return [];
  const out: FishInstance[] = [];
  for (const raw of list) {
    if (!isObj(raw)) continue;
    const speciesId = raw.speciesId;
    if (typeof speciesId !== 'string' || !SPECIES_MAP[speciesId]) continue;
    let uid = typeof raw.uid === 'string' && raw.uid ? raw.uid : createUid('f');
    if (seen.has(uid)) uid = createUid('f');
    seen.add(uid);
    const fish: FishInstance = {
      uid,
      speciesId,
      sizeFactor: num(raw.sizeFactor, 1, 0.5, 1.6),
      caughtAt: num(raw.caughtAt, now, 0),
      hunger: num(raw.hunger, 60, 0, 100),
      xp: Math.max(0, Math.round(num(raw.xp, 0, 0)))
    };
    if (typeof raw.nickname === 'string') {
      const nick = raw.nickname.trim().slice(0, MAX_NICKNAME_LENGTH);
      if (nick) fish.nickname = nick;
    }
    if (isMorph(raw.morph)) fish.morph = raw.morph;
    if (Array.isArray(raw.parents) && raw.parents.length === 2 &&
        raw.parents.every(v => typeof v === 'string' && v.length <= 100)) {
      fish.parents = [raw.parents[0], raw.parents[1]];
    }
    if (typeof raw.lastBredAt === 'number') fish.lastBredAt = num(raw.lastBredAt, 0, 0, now);
    if (isDyeId(raw.dyeId) && raw.dyeId !== 'natural') fish.dyeId = raw.dyeId;
    if (isAccessoryId(raw.accessoryId) && raw.accessoryId !== 'none') fish.accessoryId = raw.accessoryId;
    if (isFishTrait(raw.trait)) fish.trait = raw.trait;
    out.push(fish);
  }
  return out;
}

function sanitizeDecorLayout(v: unknown, ownedDecor: string[]): Record<string, DecorPlacement> {
  const out: Record<string, DecorPlacement> = {};
  if (!isObj(v)) return out;
  for (const [decorId, raw] of Object.entries(v)) {
    if (!Object.hasOwn(DECOR_MAP, decorId) || !ownedDecor.includes(decorId)) continue;
    if (!isObj(raw)) continue;
    if (typeof raw.x !== 'number' || !Number.isFinite(raw.x)) continue;
    const placement: DecorPlacement = { x: clampDecorX(raw.x) };
    if (raw.flipped === true) placement.flipped = true;
    out[decorId] = placement;
  }
  return out;
}

function sanitizeDiscoveries(v: unknown, now: number): Record<string, DiscoveryEntry> {
  const out: Record<string, DiscoveryEntry> = {};
  if (!isObj(v)) return out;
  for (const [id, raw] of Object.entries(v)) {
    if (!SPECIES_MAP[id] || !isObj(raw)) continue;
    out[id] = {
      count: int(raw.count, 1, 1),
      bestSize: num(raw.bestSize, 1, 0.5, 1.6),
      firstCaughtAt: num(raw.firstCaughtAt, now, 0)
    };
  }
  return out;
}

function sanitizeCountMap(v: unknown, valid: (id: string) => boolean): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObj(v)) return out;
  for (const [id, n] of Object.entries(v)) {
    if (!valid(id)) continue;
    const c = int(n, 0, 0);
    if (c > 0) out[id] = c;
  }
  return out;
}

function sanitizeDaily(v: unknown, now: number): DailyState {
  if (
    isObj(v) &&
    typeof v.dateKey === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(v.dateKey) &&
    typeof v.questId === 'string' &&
    DAILY_QUEST_MAP[v.questId as keyof typeof DAILY_QUEST_MAP]
  ) {
    return {
      dateKey: v.dateKey,
      questId: v.questId as DailyState['questId'],
      progress: int(v.progress, 0, 0),
      claimed: v.claimed === true
    };
  }
  return createDailyState(getDateKey(new Date(now)));
}

function sanitizeDerby(
  v: unknown,
  now: number
): { derby: DerbyState; expiredReward: ReturnType<typeof getDerbyTierDef> } {
  const weekKey = getWeekKey(new Date(now));
  if (!isObj(v) || typeof v.weekKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v.weekKey)) {
    return { derby: createDerbyState(weekKey, isObj(v) ? int(v.bestScore, 0, 0) : 0), expiredReward: null };
  }
  const sane: DerbyState = {
    weekKey: v.weekKey,
    active: v.active === true,
    castsUsed: int(v.castsUsed, 0, 0),
    score: int(v.score, 0, 0),
    bestScore: int(v.bestScore, 0, 0),
    rewardTier: int(v.rewardTier, 0, 0, 3),
    rewarded: v.rewarded === true
  };
  // A finished but unclaimed reward from an earlier week is auto-granted on load.
  const expiredReward =
    sane.weekKey !== weekKey && !sane.active && sane.castsUsed >= DERBY_CASTS && sane.rewardTier > 0 && !sane.rewarded
      ? getDerbyTierDef(sane.rewardTier)
      : null;
  return { derby: ensureDerbyWeek(sane, weekKey), expiredReward };
}

function sanitizeOrders(v: unknown, _now: number): OrderSlot[] {
  if (!Array.isArray(v)) return [];
  const out: OrderSlot[] = [];
  const seenIds = new Set<string>();
  for (const raw of v) {
    if (out.length >= ORDER_SLOTS) break;
    if (!isObj(raw)) continue;
    if (typeof raw.id !== 'string' || !raw.id || seenIds.has(raw.id)) continue;
    if (!isOrderKind(raw.kind)) continue;
    const kind = raw.kind;
    let targetId: string | undefined;
    if (kind === 'catch_species') {
      if (typeof raw.targetId !== 'string' || !Object.hasOwn(SPECIES_MAP, raw.targetId)) continue;
      targetId = raw.targetId;
    } else if (kind === 'catch_rarity') {
      if (raw.targetId !== 'uncommon' && raw.targetId !== 'rare') continue;
      targetId = raw.targetId;
    } else if (kind === 'zone_haul' || kind === 'reach_depth') {
      if (typeof raw.targetId !== 'string' || !Object.hasOwn(ZONE_MAP, raw.targetId)) continue;
      targetId = raw.targetId;
    }
    const target = int(raw.target, 1, 1);
    const progress = int(raw.progress, 0, 0, target);
    const rewardPearls = int(raw.rewardPearls, 25, 1);
    const rewardXp = int(raw.rewardXp, 20, 0);
    const rewardBait = int(raw.rewardBait, 0, 0);
    const rewardFood = int(raw.rewardFood, 0, 0);
    const rewardLure =
      typeof raw.rewardLure === 'string' && Object.hasOwn(LURE_MAP, raw.rewardLure)
        ? (raw.rewardLure as LureId)
        : undefined;
    seenIds.add(raw.id);
    out.push({
      id: raw.id,
      kind,
      title: typeof raw.title === 'string' ? raw.title : kind,
      description: typeof raw.description === 'string' ? raw.description : '',
      ...(targetId !== undefined ? { targetId } : {}),
      target,
      progress,
      rewardPearls,
      rewardXp,
      ...(rewardBait > 0 ? { rewardBait } : {}),
      ...(rewardFood > 0 ? { rewardFood } : {}),
      ...(rewardLure !== undefined ? { rewardLure } : {})
    });
  }
  return out;
}

function sanitizeExpeditions(v: unknown, storedFish: FishInstance[]): ExpeditionSlot[] {
  if (!Array.isArray(v)) return [];
  const storedUids = new Set(storedFish.map((f) => f.uid));
  const out: ExpeditionSlot[] = [];
  const seenIds = new Set<string>();
  const seenFish = new Set<string>();
  for (const raw of v) {
    if (out.length >= MAX_EXPEDITIONS) break;
    if (!isObj(raw)) continue;
    if (typeof raw.id !== 'string' || !raw.id || seenIds.has(raw.id)) continue;
    if (!isExpeditionRouteId(raw.routeId)) continue;
    if (typeof raw.fishUid !== 'string' || !raw.fishUid) continue;
    if (!storedUids.has(raw.fishUid) || seenFish.has(raw.fishUid)) continue;
    if (typeof raw.startedAt !== 'number' || !Number.isFinite(raw.startedAt) || raw.startedAt < 0) continue;
    if (typeof raw.endsAt !== 'number' || !Number.isFinite(raw.endsAt) || raw.endsAt < 0) continue;
    if (raw.endsAt !== 0 && raw.endsAt < raw.startedAt) continue;
    const maxEndsAt = raw.startedAt + EXPEDITION_ROUTE_MAP[raw.routeId].durationMs;
    const clampedEndsAt = raw.endsAt === 0 ? 0 : Math.min(raw.endsAt, maxEndsAt);
    seenIds.add(raw.id);
    seenFish.add(raw.fishUid);
    out.push({
      id: raw.id,
      routeId: raw.routeId,
      fishUid: raw.fishUid,
      startedAt: raw.startedAt,
      endsAt: clampedEndsAt
    });
  }
  return out;
}

/**
 * Defensive migration for the in-progress cast marker. A single cast only ever spends 1 bait,
 * 1 stamina, at most one known lure and at most one Tide Blessing charge, so anything outside
 * that is clamped/dropped; old saves without the field sanitize to null.
 */
function sanitizePendingCast(v: unknown, now: number): PendingCastSpend | null {
  if (!isObj(v)) return null;
  if (typeof v.zoneId !== 'string' || !Object.hasOwn(ZONE_MAP, v.zoneId)) return null;
  const spend: PendingCastSpend = {
    zoneId: v.zoneId as ZoneId,
    startedAt: int(v.startedAt, now, 0),
    bait: int(v.bait, 0, 0, 1),
    stamina: int(v.stamina, 0, 0, 1),
    tideBlessing: v.tideBlessing === true
  };
  if (typeof v.lureId === 'string' && Object.hasOwn(LURE_MAP, v.lureId)) spend.lureId = v.lureId as LureId;
  if (spend.bait <= 0 && spend.stamina <= 0 && !spend.lureId && !spend.tideBlessing) return null;
  return spend;
}

/** Skill seeded from the highest unlocked zone (used when a save predates Angler Skill). */
export function seedSkillFromZones(zones: ZoneId[]): number {
  if (zones.includes('astral')) return 450;
  if (zones.includes('caldera')) return 375;
  if (zones.includes('cathedral')) return 300;
  if (zones.includes('trench')) return 226;
  if (zones.includes('shipwreck')) return 151;
  if (zones.includes('kelp')) return 76;
  return 1;
}

/** Pure: turn any parsed payload into a valid, current-version SaveState. Throws on non-objects. */
export function migrateSave(parsed: unknown, now: number = Date.now()): SaveState {
  if (!isObj(parsed)) throw new Error('Save payload is not an object');
  const defaults = createDefaultSave();
  const p = parsed;

  const seen = new Set<string>();
  let tankFish = sanitizeFish(p.tankFish, now, seen);
  const storedFish = sanitizeFish(p.storedFish, now, seen);

  const upgradesIn = isObj(p.upgrades) ? p.upgrades : {};
  const upgrades = { ...defaults.upgrades };
  for (const def of UPGRADES) {
    upgrades[def.id as UpgradeId] = int(upgradesIn[def.id], 0, 0, def.maxLevel);
  }

  const unlockedZones = idList(p.unlockedZones, (id) => !!ZONE_MAP[id as ZoneId]) as ZoneId[];
  if (!unlockedZones.includes('shallow')) unlockedZones.unshift('shallow');

  const ownedDecor = Array.isArray(p.ownedDecor) ? idList(p.ownedDecor, (id) => !!DECOR_MAP[id]) : defaults.ownedDecor;
  const activeDecor = (Array.isArray(p.activeDecor)
    ? idList(p.activeDecor, (id) => !!DECOR_MAP[id])
    : defaults.activeDecor
  ).filter((id) => ownedDecor.includes(id));

  const ownedThemes = idList(p.ownedThemes, (id) => !!THEME_MAP[id]);
  if (!ownedThemes.includes('lagoon')) ownedThemes.unshift('lagoon');
  const activeTheme =
    typeof p.activeTheme === 'string' && ownedThemes.includes(p.activeTheme) ? p.activeTheme : 'lagoon';

  // Living Aquarium & Reef Companions (Drop 5)
  const ownedCompanions = idList(p.ownedCompanions, isCompanionId) as CompanionId[];
  const activeCompanions = (idList(p.activeCompanions, isCompanionId) as CompanionId[]).filter((id) =>
    ownedCompanions.includes(id)
  );
  const unlockedTanks = idList(p.unlockedTanks, isTankId) as TankId[];
  if (!unlockedTanks.includes('main')) unlockedTanks.unshift('main');
  const activeTankId: TankId =
    isTankId(p.activeTankId) && unlockedTanks.includes(p.activeTankId) ? p.activeTankId : 'main';
  const tankWings: Partial<Record<TankId, TankWingState>> = {};
  const rawWingsIn = p.tankWings;
  for (const tid of unlockedTanks) {
    if (tid === activeTankId) continue;
    let rawWing: Obj = {};
    if (isObj(rawWingsIn)) {
      const candidate = rawWingsIn[tid];
      if (isObj(candidate)) rawWing = candidate;
    }
    const def = TANK_MAP[tid];
    const wingTheme =
      typeof rawWing.activeTheme === 'string' && ownedThemes.includes(rawWing.activeTheme)
        ? rawWing.activeTheme
        : ownedThemes.includes(def.defaultTheme)
          ? def.defaultTheme
          : 'lagoon';
    const wingDecor = idList(rawWing.activeDecor, (id) => !!DECOR_MAP[id]).filter((id) =>
      ownedDecor.includes(id)
    );
    tankWings[tid] = {
      fish: sanitizeFish(rawWing.fish, now, seen),
      activeTheme: wingTheme,
      activeDecor: wingDecor,
      decorLayout: sanitizeDecorLayout(rawWing.decorLayout, ownedDecor)
    };
  }
  // Restore the starter fish only when the player owns no fish anywhere.
  const inactiveWingFishCount = Object.values(tankWings).reduce(
    (n, wing) => n + (wing?.fish.length ?? 0),
    0
  );
  if (tankFish.length === 0 && storedFish.length === 0 && inactiveWingFishCount === 0) {
    tankFish = defaults.tankFish;
  }
  const decorLayout = sanitizeDecorLayout(p.decorLayout, ownedDecor);

  // Angler skill: seed from unlocked zones when absent/invalid.
  const hasSkill = typeof p.anglerSkill === 'number' && Number.isFinite(p.anglerSkill) && p.anglerSkill >= 1;
  const anglerSkill = hasSkill ? clampSkill(p.anglerSkill as number) : seedSkillFromZones(unlockedZones);
  const storedRank = typeof p.skillRank === 'number' && Number.isFinite(p.skillRank) ? Math.floor(p.skillRank) : 0;
  const skillRank = Math.max(Math.max(0, Math.min(SKILL_RANKS.length - 1, storedRank)), getRankForSkill(anglerSkill));

  // Lures
  const lureCounts = sanitizeCountMap(p.lures, (id) => !!LURE_MAP[id as LureId]);
  const lures = emptyLureInventory();
  for (const id of Object.keys(lures) as LureId[]) lures[id] = lureCounts[id] ?? 0;
  const selectedLure =
    typeof p.selectedLure === 'string' && LURE_MAP[p.selectedLure as LureId] && lures[p.selectedLure as LureId] > 0
      ? (p.selectedLure as LureId)
      : null;

  // Bobbers
  const ownedBobbers = idList(p.ownedBobbers, (id) => !!BOBBER_MAP[id as BobberId]) as BobberId[];
  if (!ownedBobbers.includes('plain')) ownedBobbers.unshift('plain');
  const equippedBobber =
    typeof p.equippedBobber === 'string' && ownedBobbers.includes(p.equippedBobber as BobberId)
      ? (p.equippedBobber as BobberId)
      : 'plain';

  // Named rares, junk, achievements
  const namedRares: SaveState['namedRares'] = {};
  if (isObj(p.namedRares)) {
    for (const [id, raw] of Object.entries(p.namedRares)) {
      if (!RARE_MAP[id] || !isObj(raw)) continue;
      namedRares[id] = { count: int(raw.count, 1, 1), firstAt: num(raw.firstAt, now, 0) };
    }
  }
  const junkCaught = sanitizeCountMap(p.junkCaught, (id) => !!JUNK_MAP[id]);
  const achievements: Record<string, number> = {};
  if (isObj(p.achievements)) {
    for (const [id, ts] of Object.entries(p.achievements)) {
      if (ACHIEVEMENT_MAP[id]) achievements[id] = num(ts, now, 0);
    }
  }
  const equippedTitle =
    typeof p.equippedTitle === 'string' && TITLE_MAP[p.equippedTitle] && achievements[p.equippedTitle]
      ? p.equippedTitle
      : null;

  const statsIn = isObj(p.stats) ? p.stats : {};
  const stats: SaveStats = {
    eggsHatched: int(statsIn.eggsHatched, 0, 0),
    visitorTips: int(statsIn.visitorTips, 0, 0),
    fishDonated: int(statsIn.fishDonated, 0, 0),
    fishLanded: int(statsIn.fishLanded, 0, 0),
    junkLanded: int(statsIn.junkLanded, 0, 0),
    divePearls: int(statsIn.divePearls, 0, 0),
    mythicsLanded: int(statsIn.mythicsLanded, 0, 0),
    snapsWithMythic: int(statsIn.snapsWithMythic, 0, 0),
    festivalCatches: int(statsIn.festivalCatches, 0, 0),
    fullMoonDives: int(statsIn.fullMoonDives, 0, 0),
    ordersCompleted: int(statsIn.ordersCompleted, 0, 0),
    poolsTriggered: int(statsIn.poolsTriggered, 0, 0),
    photosTaken: int(statsIn.photosTaken, 0, 0),
    decorArranged: int(statsIn.decorArranged, 0, 0),
    companionPearls: int(statsIn.companionPearls, 0, 0),
    expeditionsCompleted: int(statsIn.expeditionsCompleted, 0, 0),
    festivalPurchases: int(statsIn.festivalPurchases, 0, 0)
  };

  // Customization ownership (natural / none always owned)
  const ownedDyes = idList(p.ownedDyes, isDyeId) as DyeId[];
  if (!ownedDyes.includes('natural')) ownedDyes.unshift('natural');
  const ownedAccessories = idList(p.ownedAccessories, isAccessoryId) as AccessoryId[];
  if (!ownedAccessories.includes('none')) ownedAccessories.unshift('none');

  // Deeper Waters (Drop 1)
  const trophies = sanitizeCountMap(p.trophies, (id) => !!LEVIATHAN_BY_TROPHY[id]);
  const leviathansDefeated = sanitizeCountMap(p.leviathansDefeated, (id) => !!LEVIATHAN_MAP[id]);
  const crafted = idList(p.crafted, (id) => !!CRAFT_MAP[id]);
  const endlessBest = int(p.endlessBest, 0, 0);
  const endlessMutatorBests: SaveState['endlessMutatorBests'] = {};
  if (isObj(p.endlessMutatorBests)) {
    for (const m of MUTATORS) {
      const raw = (p.endlessMutatorBests as Obj)[m.id];
      if (typeof raw === 'number' && Number.isFinite(raw)) endlessMutatorBests[m.id] = Math.max(0, Math.round(raw));
    }
  }

  // Living Ocean (Drop 3)
  const museumFame = int(p.museumFame, 0, 0);
  const museumDonated = sanitizeCountMap(p.museumDonated, (id) => Object.hasOwn(SPECIES_MAP, id));
  const museumClaimed: number[] = [];
  if (Array.isArray(p.museumClaimed)) {
    for (const i of p.museumClaimed) {
      if (typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < MUSEUM_MILESTONES.length && !museumClaimed.includes(i)) {
        museumClaimed.push(i);
      }
    }
    museumClaimed.sort((a, b) => a - b);
  }
  const festivalCatches = sanitizeCountMap(p.festivalCatches, isFestivalSpeciesId);

  // Thermal Caldera & Harbor Orders (Drop 4)
  const orders = sanitizeOrders(p.orders, now);
  const orderSeq = int(p.orderSeq, 0, 0);

  // Dynamic Weather, Tides & Expeditions (Drop 6)
  const festivalTokens = int(p.festivalTokens, 0, 0);
  const expeditions = sanitizeExpeditions(p.expeditions, storedFish);
  const weatherSeen = idList(p.weatherSeen, isWeatherId) as WeatherId[];

  // Tank Ecosystem (clamped defensively for legacy saves)
  const waterQuality = num(p.waterQuality, 100, 40, 100);
  const tankCharge = num(p.tankCharge, 0, 0, 100);
  // The buff lasts 5 minutes (OCEAN_BREEZE_DURATION_MS): a far-future stamp (edited save, or a clock
  // that was moved forward then back) must not grant the +25% pearls / +50% bond buff indefinitely.
  const oceanBreezeUntil = num(p.oceanBreezeUntil, 0, 0, now + 5 * 60 * 1000);
  const claimedGoals = idList(p.claimedGoals, (id) => Object.hasOwn(REEF_GOAL_MAP, id));
  const pendingCast = sanitizePendingCast(p.pendingCast, now);

  const discoveries = sanitizeDiscoveries(p.discoveries, now);
  const morphsDiscovered: SaveState['morphsDiscovered'] = {};
  for (const id of Object.keys(SPECIES_MAP)) {
    const raw = isObj(p.morphsDiscovered) ? p.morphsDiscovered[id] : null;
    const found = new Set(Array.isArray(raw) ? raw.filter(isMorph) : []);
    if (discoveries[id]) found.add('normal');
    if (found.size) morphsDiscovered[id] = [...found];
  }
  const wingFishLists = Object.values(tankWings).flatMap((wing) => wing?.fish ?? []);
  for (const f of [...tankFish, ...storedFish, ...wingFishLists]) {
    const ids = morphsDiscovered[f.speciesId] ??= [];
    if (!ids.includes(f.morph ?? 'normal')) ids.push(f.morph ?? 'normal');
  }
  const visitor = createVisitorState(getDateKey(new Date(now)));
  if (isObj(p.visitor) && p.visitor.dateKey === visitor.dateKey &&
      p.visitor.visitorId === visitor.visitorId && p.visitor.claimed === true) visitor.claimed = true;
  const postcards: SaveState['postcards'] = {};
  if (isObj(p.postcards)) {
    for (const { id } of VISITORS) {
      const count = int(p.postcards[id], 0, 0);
      if (count) postcards[id] = count;
    }
  }
  const e = p.breeding;
  let breeding: SaveState['breeding'] = null;
  if (isObj(e) && typeof e.parentA === 'string' && e.parentA &&
      typeof e.parentB === 'string' && e.parentB && e.parentA !== e.parentB &&
      typeof e.babySpeciesId === 'string' && Object.hasOwn(SPECIES_MAP, e.babySpeciesId) &&
      isMorph(e.babyMorph) && typeof e.babySize === 'number' && Number.isFinite(e.babySize) &&
      typeof e.startedAt === 'number' && Number.isFinite(e.startedAt) && e.startedAt >= 0 &&
      typeof e.readyAt === 'number' && Number.isFinite(e.readyAt) && (e.readyAt === 0 || e.readyAt >= e.startedAt)) {
    breeding = { parentNames: Array.isArray(e.parentNames) && e.parentNames.length === 2 &&
      e.parentNames.every(v => typeof v === 'string' && v.length <= 100)
        ? [e.parentNames[0], e.parentNames[1]] : undefined,
      parentA: e.parentA, parentB: e.parentB, babySpeciesId: e.babySpeciesId,
      babyMorph: e.babyMorph, babySize: num(e.babySize, 1, .75, 1.3), startedAt: e.startedAt, readyAt: e.readyAt };
  }
  let pearls = Math.floor(num(p.pearls, defaults.pearls, 0));
  let totalEarned = Math.max(pearls, Math.floor(num(p.totalPearlsEarned, pearls, 0)));
  let bait = int(p.bait, defaults.bait, 0, MAX_BAIT_STOCK);
  const food = int(p.food, defaults.food, 0, MAX_FOOD_STOCK);

  // Never lose a finished Pearl Derby reward to the weekly rollover.
  const derbyResult = sanitizeDerby(p.derby, now);
  if (derbyResult.expiredReward) {
    const t = derbyResult.expiredReward;
    pearls += t.pearls;
    totalEarned += t.pearls;
    if (t.bait) bait = Math.min(MAX_BAIT_STOCK, bait + t.bait);
    if (t.lure) lures[t.lure] = (lures[t.lure] ?? 0) + (t.lureCount ?? 1);
    // The Gold tier also promises the Champion Bobber + title, which come from the
    // derby_champion achievement. Legacy saves may have finished Gold before that
    // achievement existed (or before it was recorded), so grant it alongside the reward.
    if (t.tier >= 3 && !achievements.derby_champion) {
      achievements.derby_champion = now;
      if (!ownedBobbers.includes('champion')) ownedBobbers.push('champion');
    }
  }

  const result: SaveState = {
    version: SAVE_VERSION,
    pearls,
    totalPearlsEarned: totalEarned,
    level: int(p.level, 1, 1, MAX_PLAYER_LEVEL),
    xp: Math.max(0, Math.round(num(p.xp, 0, 0))),
    bait,
    food,
    stamina: int(p.stamina, defaults.stamina, 0, getMaxStamina(upgrades.stamina)),
    lastStaminaRegenAt: num(p.lastStaminaRegenAt, now, 0),
    lastForageAt: num(p.lastForageAt, 0, 0),
    tankFish,
    storedFish,
    ownedDecor,
    activeDecor,
    ownedThemes,
    activeTheme,
    unlockedZones,
    discoveries, morphsDiscovered, visitor, postcards, breeding,
    upgrades,
    divesCompleted: int(p.divesCompleted, 0, 0),
    divesLost: int(p.divesLost, 0, 0),
    muted: p.muted === true,
    ambienceOn: sanitizeAmbienceOn(p.ambienceOn),
    musicShellTrack: sanitizeMusicTrack(p.musicShellTrack),
    lastSavedAt: num(p.lastSavedAt, now, 0),
    anglerSkill,
    skillRank,
    lures,
    selectedLure,
    ownedBobbers,
    equippedBobber,
    namedRares,
    junkCaught,
    achievements,
    equippedTitle,
    stats,
    daily: sanitizeDaily(p.daily, now),
    derby: derbyResult.derby,
    ownedDyes,
    ownedAccessories,
    trophies,
    leviathansDefeated,
    crafted,
    endlessBest,
    endlessMutatorBests,
    museumFame,
    museumDonated,
    museumClaimed,
    harbour: sanitizeHarbour(p.harbour, now),
    competitions: sanitizeCompetitions(p.competitions),
    festivalCatches,
    orders,
    orderSeq,
    ownedCompanions,
    activeCompanions,
    activeTankId,
    unlockedTanks,
    tankWings,
    decorLayout,
    festivalTokens,
    expeditions,
    weatherSeen,
    waterQuality,
    tankCharge,
    oceanBreezeUntil,
    claimedGoals,
    ...(pendingCast ? { pendingCast } : {})
  };
  if (result.orders.length < ORDER_SLOTS) {
    if (result.orderSeq < result.orders.length) result.orderSeq = result.orders.length;
    ensureOrders(result);
  }
  return result;
}

export interface LoadResult {
  state: SaveState;
  offlinePearls: number;
  offlineMinutes: number;
  /** Set when the stored save could not be read and was copied to a backup key. */
  backupKey?: string;
  /** True only when no save existed in localStorage and a brand-new default profile was created. */
  freshProfile?: boolean;
}

function backupRaw(raw: string): string | undefined {
  const key = `${BACKUP_KEY_PREFIX}${Date.now()}`;
  try {
    localStorage.setItem(key, raw);
    return key;
  } catch {
    return undefined;
  }
}

export function loadSave(): LoadResult {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(SAVE_KEY);
  } catch {
    return { state: createDefaultSave(), offlinePearls: 0, offlineMinutes: 0 };
  }
  if (!raw) {
    return { state: createDefaultSave(), offlinePearls: 0, offlineMinutes: 0, freshProfile: true };
  }

  let merged: SaveState;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObj(parsed)) throw new Error('Save payload is not an object');
    merged = migrateSave(parsed, Date.now());
  } catch {
    const backupKey = backupRaw(raw);
    return { state: createDefaultSave(), offlinePearls: 0, offlineMinutes: 0, backupKey };
  }

  const now = Date.now();
  const elapsedMs = Math.max(0, now - (merged.lastSavedAt || now));
  const cappedMinutes = Math.min(240, elapsedMs / 60000);
  let offlinePearls = 0;
  if (cappedMinutes >= 3) {
    const rate = calculateTankPearlRate(merged);
    offlinePearls = Math.floor(rate * cappedMinutes * 0.45);
    // Gentle hunger drain while away (max -48), eased by active companions
    const drain = Math.min(
      48,
      cappedMinutes * OFFLINE_HUNGER_DRAIN_PER_MIN * getCompanionHungerDrainMult(merged.activeCompanions)
    );
    for (const f of getAllTankFish(merged)) {
      f.hunger = Math.round(Math.max(Math.min(f.hunger, 12), f.hunger - drain) * 10) / 10;
    }
  }

  merged.lastSavedAt = now;
  return { state: merged, offlinePearls, offlineMinutes: Math.floor(cappedMinutes) };
}

export function persistSave(state: SaveState): void {
  try {
    state.lastSavedAt = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch {
    // Ignore
  }
}

/**
 * Loads the save and, only on a brand-new profile (no stored save existed), writes the initial
 * save immediately so the first-run state is durable before the player's first action or unload.
 * Existing saves, corrupt-save backups and offline-progress anchors are untouched.
 */
export function loadAndPersistIfNew(): LoadResult {
  const loaded = loadSave();
  if (loaded.freshProfile) {
    persistSave(loaded.state);
    loaded.freshProfile = false;
  }
  return loaded;
}

export function clearSave(): SaveState {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // Ignore
  }
  const fresh = createDefaultSave();
  persistSave(fresh);
  return fresh;
}
