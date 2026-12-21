import type { Egg, MorphId, Visitor } from './data/hatchery';
import type { AccessoryId, DyeId } from './data/customization';
import type { FestivalId, MoonPhaseId, WeatherId } from './data/ocean';

export type ZoneId = 'shallow' | 'kelp' | 'shipwreck' | 'trench' | 'cathedral' | 'caldera' | 'astral';

export type Rarity = 'common' | 'uncommon' | 'rare' | 'mythic';

export type GearTier = 'scrap' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export type FishShape =
  | 'round'
  | 'sleek'
  | 'angel'
  | 'puffer'
  | 'betta'
  | 'ray'
  | 'seahorse'
  | 'lantern'
  | 'dragon'
  | 'octopus'
  | 'turtle'
  | 'jellyfish'
  | 'nautilus'
  | 'eel'
  | 'lionfish'
  | 'koi'
  | 'whale';

export type TankRoleId = 'cleaner' | 'harvester' | 'beacon' | 'forager' | 'mentor' | 'guardian';

export type FishPattern =
  | 'stripes'
  | 'spots'
  | 'chevron'
  | 'ombre'
  | 'scales'
  | 'biolum'
  | 'gold_rim';

export interface FishSpecies {
  id: string;
  name: string;
  zone: ZoneId;
  rarity: Rarity;
  shape: FishShape;
  pattern: FishPattern;
  bodyColor: string;
  bellyColor: string;
  finColor: string;
  patternColor: string;
  eyeColor: string;
  glowColor?: string;
  baseSize: number;
  speed: number;
  depthPref: [number, number];
  diveDepthMin: number; // Fraction (0..1) of zone max depth
  pearlRate: number; // Pearls/min when WELL-FED
  sellValue: number;
  xpValue: number; // Angler XP granted when landed!
  fleeStrength: number; // 0..1 evasive darting when hook approaches
  /** Optional specialist tank role; when omitted, resolved from shape. */
  tankRole?: TankRoleId;
  note: string;
  /** True for ultra-rare named catches (not part of the 20-species field guide list). */
  namedRare?: boolean;
  /** True for weekly Tide Festival species (not in the Field Guide, tracked in festivalCatches). */
  festival?: boolean;
}

export interface ZoneDef {
  id: ZoneId;
  name: string;
  subtitle: string;
  depthLabel: string;
  minLineDepth: number;
  /** Minimum base Angler Skill required to cast here. */
  requiredSkill: number;
  startDepthMeters: number;
  maxDepthMeters: number;
  unlockCost: number;
  requiredSpecies: number;
  topColor: string;
  midColor: string;
  deepColor: string;
  wallColor: string;
  wallHighlight: string;
  lightColor: string;
  hazardType: 'jelly' | 'urchin' | 'jelly_shark' | 'deep_mix' | 'eel' | 'plume';
  hazardDensity: number;
  pearlMultiplier: number;
  badgeColor: string;
}

export type DecorLayer = 'back' | 'mid' | 'front';

export type DecorKind =
  | 'carousel'
  | 'shell'
  | 'kelp'
  | 'coral_fan'
  | 'brain_coral'
  | 'anemone'
  | 'driftwood'
  | 'pearl_clam'
  | 'anchor'
  | 'ruins'
  | 'volcano'
  | 'crystal'
  | 'lantern_post'
  | 'thermal_vent';

export interface DecorDef {
  id: string;
  name: string;
  kind: DecorKind;
  layer: DecorLayer;
  cost: number;
  defaultX: number;
  scale: number;
  primaryColor: string;
  secondaryColor: string;
  glowColor?: string;
  pearlBonusPct: number;
  requiredLevel: number;
  description: string;
}

export interface ThemeDef {
  id: string;
  name: string;
  cost: number;
  waterTop: string;
  waterMid: string;
  waterBottom: string;
  sandTop: string;
  sandBottom: string;
  rayColor: string;
  requiredLevel: number;
  description: string;
}

export type UpgradeId = 'line' | 'hook' | 'weight' | 'capacity' | 'stamina';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  description: string;
  maxLevel: number;
  baseCost: number;
  costGrowth: number;
  tierNames: string[];
  requiredPlayerLevel: (nextLevel: number) => number;
  valueLabel: (level: number) => string;
}

export type SupplyId = 'worms_small' | 'worms_pack' | 'food_small' | 'food_pack' | 'stamina_tonic';

export interface SupplyDef {
  id: SupplyId;
  name: string;
  description: string;
  cost: number;
  icon: string;
  baitGain?: number;
  foodGain?: number;
  staminaGain?: number;
  requiredLevel: number;
}

export type AbilityId = 'tug' | 'steady';

export interface AbilityUnlock {
  id: AbilityId;
  name: string;
  description: string;
  unlockLevel: number;
  cooldownSec: number;
}

export interface FishInstance {
  uid: string;
  speciesId: string;
  nickname?: string;
  morph?: MorphId;
  lastBredAt?: number;
  parents?: [string, string];
  dyeId?: DyeId;
  accessoryId?: AccessoryId;
  trait?: FishTrait;
  sizeFactor: number;
  caughtAt: number;
  hunger: number; // 0..100 (drains over time; below 35 = hungry, slows pearls!)
  xp: number;
}

export interface DiscoveryEntry {
  count: number;
  bestSize: number;
  firstCaughtAt: number;
}

export interface SaveState {
  harbour?: import('./data/harbour').HarbourState;
  competitions?: import('./competitions').CompetitionState;
  version: number;
  pearls: number;
  totalPearlsEarned: number;
  // Classic WoW-style Angler Level 1 -> 60
  level: number;
  xp: number;
  // Scarce consumables!
  bait: number;
  food: number;
  stamina: number;
  lastStaminaRegenAt: number;
  lastForageAt: number; // Free emergency worm/food forage cooldown
  // Inventory & progress
  tankFish: FishInstance[];
  storedFish: FishInstance[];
  ownedDecor: string[];
  activeDecor: string[];
  ownedThemes: string[];
  activeTheme: string;
  unlockedZones: ZoneId[];
  discoveries: Record<string, DiscoveryEntry>;
  upgrades: Record<UpgradeId, number>;
  divesCompleted: number;
  divesLost: number;
  muted: boolean;
  lastSavedAt: number;

  // --- Angler progression (save version 4+) ---
  anglerSkill: number; // 1..525
  skillRank: number; // 0 Apprentice .. 6 Celestial
  lures: Record<LureId, number>;
  selectedLure: LureId | null;
  ownedBobbers: BobberId[];
  equippedBobber: BobberId;
  namedRares: Record<string, { count: number; firstAt: number }>;
  junkCaught: Record<string, number>;
  achievements: Record<string, number>; // achievement id -> unlocked timestamp
  equippedTitle: string | null; // title id (achievement id that grants the title)
  morphsDiscovered: Record<string, MorphId[]>;
  breeding: Egg | null;
  visitor: Visitor | null;
  postcards: Record<string, number>;
  stats: SaveStats;
  daily: DailyState;
  derby: DerbyState;

  // --- Fish care & customization (Drop 0) ---
  ownedDyes: DyeId[];
  ownedAccessories: AccessoryId[];

  // --- Deeper Waters (Drop 1) ---
  trophies: Record<string, number>;
  leviathansDefeated: Record<string, number>;
  crafted: string[];
  endlessBest: number;
  /** Personal best Endless score recorded under each weekly mutator (Drop 7). */
  endlessMutatorBests: Partial<Record<MutatorId, number>>;

  // --- Living Ocean (Drop 3) ---
  museumFame: number;
  museumDonated: Record<string, number>;
  museumClaimed: number[];
  festivalCatches: Record<string, number>;

  // --- Thermal Caldera & Harbor Orders (Drop 4) ---
  orders: OrderSlot[];
  orderSeq: number;

  // --- Living Aquarium & Reef Companions (Drop 5) ---
  ownedCompanions: CompanionId[];
  activeCompanions: CompanionId[];
  activeTankId: TankId;
  unlockedTanks: TankId[];
  /** Archived state for INACTIVE unlocked wings only. Never contains activeTankId. */
  tankWings: Partial<Record<TankId, TankWingState>>;
  /** Custom horizontal position & flip overrides for placed decor in the active wing. */
  decorLayout: Record<string, DecorPlacement>;

  // --- Dynamic Weather, Tides & Expeditions (Drop 6) ---
  festivalTokens: number;
  expeditions: ExpeditionSlot[];
  weatherSeen: WeatherId[];

  // --- Tank Ecosystem & Synergy ---
  waterQuality: number;
  tankCharge: number;
  oceanBreezeUntil: number;

  // --- Specialist Reefs & Reef Goals ---
  claimedGoals: string[];
  /**
   * Supplies spent by the cast currently in progress. Set when a dive starts, cleared when the
   * dive ends legitimately, and refunded once on load when a reload/crash interrupted the dive.
   */
  pendingCast?: PendingCastSpend | null;

  // --- Soundscape (Drop 7; old saves omit these) ---
  /** Ocean ambience bed on/off, independent of the global mute. Defaults to true. */
  ambienceOn?: boolean;
  /** Music Shell melody: 0 = off, 1..4 = melodies (see soundscape.MELODIES). */
  musicShellTrack?: number;
}

/** Exactly what one cast spent, captured BEFORE the dive runs (see beginPendingCast). */
export interface PendingCastSpend {
  zoneId: ZoneId;
  startedAt: number;
  bait: number;
  stamina: number;
  /** Consumable lure taken for the cast, when one was equipped. */
  lureId?: LureId;
  /** True when a full Tide Blessing charge was consumed by this cast. */
  tideBlessing: boolean;
}

export interface DiveCatchItem {
  speciesId: string;
  sizeFactor: number;
  isNew: boolean;
  xpEarned: number;
  addedToTank: boolean;
  stored: boolean;
}

export type DivePhase = 'casting' | 'descending' | 'reeling' | 'snapped' | 'surfaced';

export interface DiveResult {
  zoneId: ZoneId;
  maxDepth: number;
  maxLineDepth: number;
  pearlsCollected: number;
  bonusPearls: number;
  xpGained: number;
  leveledUpFrom?: number;
  leveledUpTo?: number;
  catches: DiveCatchItem[];
  snapped: boolean;
  snapReason?: string;
  reachedBottom: boolean;
  shieldBlocksUsed: number;
  /** Junk item ids salvaged during this dive (kept even if the line snapped). */
  junkCatches?: string[];
  /** True when the line snapped while a mythic fish was attached. */
  snappedWithMythic?: boolean;
  /** Id of the leviathan landed this dive (only set when the dive finished un-snapped). */
  bossId?: string;
  endless?: boolean;
  endlessScore?: number;
  /** Set by the game when this endless score beat the previous best. */
  endlessNewRecord?: boolean;
  endlessNewMutatorRecord?: boolean;
  /** Weekly mutator that was active for this Endless run. */
  mutatorId?: MutatorId;
  /** Number of interactive dive pools triggered during this dive. */
  poolsTriggered?: number;
  /** Bonus Festival Tokens salvaged from Sunken Reliquary pools (kept even on snap). */
  bonusTokens?: number;
  /** Hourly ocean weather active during this dive. */
  weatherId?: WeatherId;
  /** True when a Tide Blessing charge was spent on this dive. */
  blessedCast?: boolean;
  /** Extra pearls earned from combo / near-miss play. */
  comboBonusPearls?: number;
  /** Near-miss count tracked during the dive. */
  nearMissCount?: number;
  /** Bonus fish food earned from the dive. */
  bonusFoodEarned?: number;
}

export type GameMode = 'aquarium' | 'dive';

export type ActiveSheet = null | 'dive_select' | 'haul' | 'guide' | 'shop' | 'roster' | 'customize';

export type ShopTab = 'supplies' | 'upgrades' | 'angler' | 'decor' | 'themes';

// ---------------------------------------------------------------------------
// Angler progression (WoW-style fishing skill)
// ---------------------------------------------------------------------------

export type LureId = 'glimmer' | 'siren' | 'deep' | 'pearl' | 'leviathan_bait' | 'feast_chum';

export type BobberId = 'plain' | 'pearl' | 'lantern' | 'shield' | 'salvager' | 'champion' | 'magma' | 'harbor';

export type OrderKind =
  | 'catch_species'
  | 'catch_rarity'
  | 'zone_haul'
  | 'reach_depth'
  | 'dive_pearls'
  | 'trigger_pool';

export interface OrderSlot {
  id: string;
  kind: OrderKind;
  title: string;
  description: string;
  targetId?: string;
  target: number;
  progress: number;
  rewardPearls: number;
  rewardXp: number;
  rewardBait?: number;
  rewardFood?: number;
  rewardLure?: LureId;
}

export type DailyQuestId = 'land_fish_3' | 'land_rare_1' | 'collect_pearls_25' | 'land_fish_6';

export interface DailyState {
  /** Local calendar date, YYYY-MM-DD. */
  dateKey: string;
  questId: DailyQuestId;
  progress: number;
  claimed: boolean;
}

export interface DerbyState {
  /** Local week key (date of that week's Monday, YYYY-MM-DD). */
  weekKey: string;
  active: boolean;
  castsUsed: number;
  score: number;
  bestScore: number;
  /** 0 = none, 1 = bronze, 2 = silver, 3 = gold. */
  rewardTier: number;
  rewarded: boolean;
}

export interface SaveStats {
  eggsHatched: number;
  visitorTips: number;
  fishDonated: number;
  fishLanded: number;
  junkLanded: number;
  divePearls: number;
  mythicsLanded: number;
  snapsWithMythic: number;
  festivalCatches: number;
  fullMoonDives: number;
  ordersCompleted: number;
  poolsTriggered: number;
  photosTaken: number;
  decorArranged: number;
  companionPearls: number;
  expeditionsCompleted: number;
  festivalPurchases: number;
}

/** One-cast modifiers derived from the selected lure, equipped bobber and skill. */
export interface DiveModifiers {
  effectiveSkill: number;
  luckLevels: number;
  depthBonusMeters: number;
  pearlMult: number;
  pearlRadiusMult: number;
  hazardRadiusMult: number;
  shieldBonus: number;
  junkPearlMult: number;
  /** Multiplier on the Quick Tug cooldown (Tackle Bench). */
  tugCooldownMult: number;
  /** Extra pearl pools spawned per dive (Tackle Bench). */
  poolBonus: number;
  /** Added to the named-rare chance (moon phase). */
  namedRareBonus: number;
  /** Multiplier on the junk chance (Salvage Tide festival). */
  junkChanceMult: number;
  /** Multiplier on Steady Line cooldown (Tackle Bench). */
  steadyCooldownMult: number;
  /** Extra seconds added to Steady Line duration (Tackle Bench / Bobber). */
  steadyDurationBonus: number;
  /** Extra chance added to leviathan spawning (Lure). */
  bossChanceBonus: number;
  /** Added size factor bonus for spawned fish (Chum Satchel). */
  sizeBonus: number;
  /** Multiplier on dive XP earned when surfacing (Bobber). */
  xpMult: number;
  /** Endless Deep Dive: fixed 420m line, thickening hazards, no leviathan. */
  endless?: boolean;
  /** Weekly Endless mutator active for this cast (only honoured when `endless` is true). */
  mutator?: MutatorId;
  /** True when this cast spends a charged Tide Blessing from the tank. */
  blessedCast?: boolean;
}

export type DecorTapEffect = 'tune' | 'pearl' | 'bloom' | 'bubbles' | 'sparkle';

export interface DecorTapResult {
  triggered: boolean;
  effect: DecorTapEffect;
  pearlValue?: number;
  message?: string;
}

export interface HudSnapshot {
  mode: GameMode;
  pearls: number;
  level: number;
  xp: number;
  xpForNext: number;
  bait: number;
  maxBait: number;
  food: number;
  maxFood: number;
  stamina: number;
  maxStamina: number;
  staminaRegenSec: number;
  forageCooldownSec: number;
  tankCount: number;
  tankCapacity: number;
  hungryFishCount: number;
  discoveredCount: number;
  totalSpecies: number;
  muted: boolean;
  pearlRatePerMin: number;
  pendingPearls: number;
  rodTitle: string;
  rodTier: GearTier;
  shieldMax: number;
  // Dive live stats
  diveZone: ZoneId;
  divePhase: DivePhase;
  diveDepth: number;
  diveMaxLineDepth: number;
  divePearls: number;
  diveCatches: number;
  diveHookCapacity: number;
  diveShieldCharges: number;
  diveShieldMax: number;
  tugCooldown: number;
  tugMaxCooldown: number;
  tugUnlocked: boolean;
  steadyCooldown: number;
  steadyMaxCooldown: number;
  steadyActiveSec: number;
  steadyUnlocked: boolean;
  // Angler progression
  anglerSkill: number;
  skillCap: number;
  skillRankName: string;
  effectiveSkill: number;
  titleName: string | null;
  dailyClaimable: boolean;
  derbyActive: boolean;
  // Leviathan encounter
  bossName: string | null;
  bossStrikes: number;
  bossRounds: number;
  /** Seconds left on the current leviathan telegraph (0 when none). */
  bossTelegraphSec: number;
  // Living Ocean
  moonPhase: MoonPhaseId;
  festivalId: FestivalId;
  // Harbor Orders (Drop 4)
  claimableOrders: number;
  // Living Aquarium (Drop 5)
  activeTankId: TankId;
  activeTankName: string;
  unlockedTankCount: number;
  arrangeMode: boolean;
  selectedDecorId: string | null;
  // Dynamic Weather, Tides & Expeditions (Drop 6)
  weatherId: WeatherId;
  festivalTokens: number;
  readyExpeditions: number;
  // Tank Ecosystem & Synergy
  waterQuality: number;
  tankCharge: number;
  tideBlessingReady: boolean;
  oceanBreezeSec: number;
  harmonyScore: number;
  activeSynergyCount: number;
  blessedDive: boolean;
  // Specialist Reefs & Reef Goals
  activeRoleCount: number;
  balancedReef: boolean;
  goalClaimable: boolean;
}

export type ExpeditionRouteId = 'reef_patrol' | 'wreck_salvage' | 'trench_survey' | 'caldera_chart';

export interface ExpeditionSlot {
  id: string;
  routeId: ExpeditionRouteId;
  fishUid: string;
  startedAt: number;
  endsAt: number;
}

export type CompanionId = 'hermit_crab' | 'cleaner_shrimp' | 'sun_starfish' | 'whale_calf';

export type TankId = 'main' | 'sanctuary' | 'gallery';

export interface DecorPlacement {
  /** Normalized horizontal position across tank width, clamped 0.08..0.92. */
  x: number;
  /** Horizontal mirror flip when true. */
  flipped?: boolean;
}

export interface TankWingState {
  fish: FishInstance[];
  activeTheme: string;
  activeDecor: string[];
  decorLayout: Record<string, DecorPlacement>;
}

export type FishTrait = 'curious' | 'playful' | 'shy' | 'chill';

export type PhotoFrameId = 'none' | 'polaroid' | 'reef_gold' | 'deep_glass';

// ---------------------------------------------------------------------------
// Weekly Endless mutators (Drop 7)
// ---------------------------------------------------------------------------

export type MutatorId =
  | 'swift_currents'
  | 'double_pools'
  | 'no_shields'
  | 'lantern_dark'
  | 'shoal_season'
  | 'calm_waters';

/** Numeric effect payload; every field is a neutral multiplier/flag at its default. */
export interface MutatorEffects {
  /** Multiplier on eel/barracuda patrol speed. */
  hazardSpeedMult: number;
  /** Multiplier on fish swim speed. */
  fishSpeedMult: number;
  /** Multiplier on the per-band hazard spawn chance. */
  hazardChanceMult: number;
  /** Multiplier on the per-band fish spawn chance (above 1 adds a second-fish roll). */
  fishChanceMult: number;
  /** Multiplier on the number of interactive pools generated. */
  poolCountMult: number;
  /** Multiplier on kept pearls (folded into the dive pearl multiplier). */
  pearlMult: number;
  /** Iron Leader shield charges are disabled. */
  shieldsDisabled: boolean;
  /** Visible radius around the hook in px (0 = full visibility). */
  visibilityRadius: number;
  /** Multiplier on the final Endless score. */
  scoreMult: number;
}
