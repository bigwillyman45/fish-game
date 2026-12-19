export type ZoneId = 'shallow' | 'kelp' | 'shipwreck' | 'trench';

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
  | 'dragon';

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
  note: string;
}

export interface ZoneDef {
  id: ZoneId;
  name: string;
  subtitle: string;
  depthLabel: string;
  minLineDepth: number;
  requiredLevel: number;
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
  hazardType: 'jelly' | 'urchin' | 'jelly_shark' | 'deep_mix';
  hazardDensity: number;
  pearlMultiplier: number;
  badgeColor: string;
}

export type DecorLayer = 'back' | 'mid' | 'front';

export type DecorKind =
  | 'kelp'
  | 'coral_fan'
  | 'brain_coral'
  | 'anemone'
  | 'driftwood'
  | 'pearl_clam'
  | 'anchor'
  | 'ruins'
  | 'volcano'
  | 'crystal';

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
}

export type GameMode = 'aquarium' | 'dive';

export type ActiveSheet = null | 'dive_select' | 'haul' | 'guide' | 'shop' | 'roster';

export type ShopTab = 'supplies' | 'upgrades' | 'decor' | 'themes';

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
}
