import { RARE_SPECIES } from './fishing';
import { FESTIVAL_SPECIES } from './ocean';
import type {
  AbilityUnlock,
  DecorDef,
  DiscoveryEntry,
  FishSpecies,
  GearTier,
  Rarity,
  SupplyDef,
  ThemeDef,
  UpgradeDef,
  UpgradeId,
  ZoneDef,
  ZoneId
} from '../types';

export const MAX_PLAYER_LEVEL = 60;
export const MAX_BAIT_STOCK = 15;
export const MAX_FOOD_STOCK = 30;
export const STAMINA_REGEN_SECONDS = 45; // 1 stamina every 45s (scarcity!)
export const FORAGE_COOLDOWN_SECONDS = 25; // Emergency +1 worm & +1 food when broke

// Hunger & feeding tuning
export const HUNGER_DRAIN_PER_SEC = 0.12; // ~6.5 min from 90 to 35 (cozy, not nagging)
export const HUNGRY_THRESHOLD = 35; // below this fish produce only 25% pearls
export const FEED_XP_HUNGER_CAP = 60; // player XP and bonus pearls require a meaningful meal
export const FEED_BOND_XP = 6; // every eaten flake advances bonding, even for a full fish

/** Player XP for one meaningful meal. 0 when the fish was already full-ish. */
export function feedXpFor(wasHunger: number): number {
  return wasHunger < FEED_XP_HUNGER_CAP ? FEED_BOND_XP : 0;
}

// Fish bonding (grows every time a fish eats, stored in fish.xp)
export interface BondTier {
  tier: number;
  name: string;
  minXp: number;
  bonusPct: number;
}

export const BOND_TIERS: BondTier[] = [
  { tier: 0, name: 'New Friend', minXp: 0, bonusPct: 0 },
  { tier: 1, name: 'Buddy', minXp: 24, bonusPct: 5 },
  { tier: 2, name: 'Companion', minXp: 72, bonusPct: 10 },
  { tier: 3, name: 'Beloved', minXp: 144, bonusPct: 18 },
  { tier: 4, name: 'Soulmate', minXp: 240, bonusPct: 28 }
];

export function getBondTier(xp: number): BondTier {
  const val = Number.isFinite(xp) ? Math.max(0, xp) : 0;
  let current = BOND_TIERS[0];
  for (const t of BOND_TIERS) {
    if (val >= t.minXp) current = t;
  }
  return current;
}

export interface BondInfo {
  tier: number;
  name: string;
  bonusPct: number;
  xp: number;
  /** XP needed for the next tier, or null at max bond. */
  nextXp: number | null;
  progressPct: number;
}

export function getBondInfo(fish: { xp: number }): BondInfo {
  const xp = Number.isFinite(fish.xp) ? Math.max(0, fish.xp) : 0;
  const cur = getBondTier(xp);
  const next = BOND_TIERS.find((t) => t.tier === cur.tier + 1) ?? null;
  const progressPct = next
    ? Math.max(0, Math.min(100, Math.round(((xp - cur.minXp) / Math.max(1, next.minXp - cur.minXp)) * 100)))
    : 100;
  return {
    tier: cur.tier,
    name: cur.name,
    bonusPct: cur.bonusPct,
    xp,
    nextXp: next ? next.minXp : null,
    progressPct
  };
}

export function getBondPearlMultiplier(fish: { xp: number }): number {
  return 1 + getBondTier(fish.xp).bonusPct / 100;
}

/** Permanent +5% tank pearl rate for each zone whose 5 species are all discovered. */
export function getCollectionPearlBonus(discoveries: Record<string, DiscoveryEntry> | undefined): number {
  if (!discoveries) return 0;
  let pct = 0;
  for (const z of ZONES) {
    const list = getZoneSpecies(z.id);
    if (list.length > 0 && list.every((s) => !!discoveries[s.id])) pct += 5;
  }
  return pct;
}

export function getCollectionPearlMultiplier(discoveries: Record<string, DiscoveryEntry> | undefined): number {
  return 1 + getCollectionPearlBonus(discoveries) / 100;
}

export const BOND_CONFIRM_RELEASE_TIER = 1; // Buddy+ fish need a two-tap release confirm

export interface ReleaseConfirmFish {
  xp: number;
  speciesId: string;
  nickname?: string;
  morph?: string;
  dyeId?: string;
  accessoryId?: string;
}

/**
 * Fish that need a two-tap confirm before selling or donating: Rare/Mythic species,
 * Buddy+ bond, Golden/Prismatic morphs, or any fish the player named or dressed up.
 */
export function fishNeedsReleaseConfirm(fish: ReleaseConfirmFish): boolean {
  const sp = SPECIES_MAP[fish.speciesId];
  const rare = !!sp && (sp.rarity === 'rare' || sp.rarity === 'mythic');
  const specialMorph = fish.morph === 'golden' || fish.morph === 'prismatic';
  const personalised = !!(fish.nickname?.trim() || fish.dyeId || fish.accessoryId);
  return rare || specialMorph || personalised || getBondTier(fish.xp).tier >= BOND_CONFIRM_RELEASE_TIER;
}

export const RARITY_META: Record<
  Rarity,
  { label: string; color: string; bg: string; glow: string; weight: number }
> = {
  common: {
    label: 'Common',
    color: '#d8f3f7',
    bg: 'rgba(130, 210, 224, 0.24)',
    glow: 'rgba(160, 232, 245, 0.35)',
    weight: 66
  },
  uncommon: {
    label: 'Uncommon',
    color: '#8cf5c1',
    bg: 'rgba(56, 204, 138, 0.24)',
    glow: 'rgba(110, 245, 180, 0.45)',
    weight: 22
  },
  rare: {
    label: 'Rare',
    color: '#ffd470',
    bg: 'rgba(255, 196, 61, 0.26)',
    glow: 'rgba(255, 214, 102, 0.55)',
    weight: 9.5
  },
  mythic: {
    label: 'Mythic',
    color: '#f5a6ff',
    bg: 'rgba(220, 100, 255, 0.26)',
    glow: 'rgba(244, 140, 255, 0.72)',
    weight: 2.5
  }
};

export const GEAR_TIER_META: Record<GearTier, { label: string; color: string; bg: string }> = {
  scrap: { label: 'Scrap', color: '#c4cdd4', bg: 'rgba(155, 168, 178, 0.22)' },
  uncommon: { label: 'Sturdy', color: '#7bf09c', bg: 'rgba(62, 214, 108, 0.22)' },
  rare: { label: 'Fine', color: '#6ec0ff', bg: 'rgba(58, 152, 255, 0.24)' },
  epic: { label: 'Epic', color: '#cf94ff', bg: 'rgba(176, 92, 255, 0.24)' },
  legendary: { label: 'Mythic', color: '#ffbd59', bg: 'rgba(255, 156, 42, 0.26)' }
};

/**
 * Gut-wrenching Level 1 -> heroic Level 60 line depth curve!
 * Start at a pathetic 14m frayed twine — can barely scratch the Shallow Reef!
 */
export const LINE_DEPTH_TABLE = [14, 22, 32, 46, 64, 88, 118, 156, 210, 280, 360, 450, 600];

export const ABILITIES: AbilityUnlock[] = [
  {
    id: 'tug',
    name: 'Quick Tug',
    description: 'Snap-dash horizontally to dodge hazards or snipe a fish.',
    unlockLevel: 5,
    cooldownSec: 6
  },
  {
    id: 'steady',
    name: 'Steady Line',
    description: 'Slow fish & hazards by 60% for 2.6 seconds.',
    unlockLevel: 12,
    cooldownSec: 11
  }
];

export function getXpForNextLevel(level: number): number {
  if (level >= MAX_PLAYER_LEVEL) return 0;
  // Classic MMO exponential-ish curve: Lv1->2 = 30 XP, Lv10->11 ~ 160 XP, Lv30 ~ 680 XP, Lv59 ~ 2100 XP
  return Math.round(28 + level * 14 + Math.pow(level, 1.72) * 1.45);
}

export function getIronLeaderCharges(playerLevel: number): number {
  if (playerLevel >= 45) return 2;
  if (playerLevel >= 22) return 1;
  return 0;
}

export function getPlayerLevelPearlBonus(playerLevel: number): number {
  // Subtle permanent mastery scaling (+2% pearls per level -> +118% at Lv 60!)
  return 1 + (playerLevel - 1) * 0.02;
}

export function getRodRank(playerLevel: number): { title: string; tier: GearTier } {
  if (playerLevel >= 45) return { title: 'Leviathan Master', tier: 'legendary' };
  if (playerLevel >= 30) return { title: 'Abyssal Angler', tier: 'epic' };
  if (playerLevel >= 15) return { title: 'Reef Captain', tier: 'rare' };
  if (playerLevel >= 6) return { title: 'Pier Hand', tier: 'uncommon' };
  return { title: 'Twig Rod Novice', tier: 'scrap' };
}

export const ZONES: ZoneDef[] = [
  {
    id: 'shallow',
    name: 'Shallow Reef',
    subtitle: 'Sunlit shoals — jellies patrol below 12m',
    depthLabel: '0m – 48m',
    minLineDepth: 0,
    requiredSkill: 1,
    startDepthMeters: 0,
    maxDepthMeters: 48,
    unlockCost: 0,
    requiredSpecies: 0,
    topColor: '#35c7d0',
    midColor: '#1382a2',
    deepColor: '#0b4b6e',
    wallColor: '#0e5268',
    wallHighlight: '#2795a8',
    lightColor: 'rgba(218, 255, 248, 0.22)',
    hazardType: 'jelly',
    hazardDensity: 0.56,
    pearlMultiplier: 1,
    badgeColor: '#3fd3cf'
  },
  {
    id: 'kelp',
    name: 'Kelp Forest',
    subtitle: 'Spiky urchins & darting gliders',
    depthLabel: '0m – 95m',
    minLineDepth: 32,
    requiredSkill: 75,
    startDepthMeters: 0,
    maxDepthMeters: 95,
    unlockCost: 160,
    requiredSpecies: 3,
    topColor: '#1b9e8d',
    midColor: '#0d6766',
    deepColor: '#073b46',
    wallColor: '#08423f',
    wallHighlight: '#1e8a74',
    lightColor: 'rgba(182, 255, 214, 0.18)',
    hazardType: 'urchin',
    hazardDensity: 0.68,
    pearlMultiplier: 1.85,
    badgeColor: '#52e09d'
  },
  {
    id: 'shipwreck',
    name: 'Sunken Ship',
    subtitle: 'Barracudas guard rare brass treasures',
    depthLabel: '0m – 160m',
    minLineDepth: 64,
    requiredSkill: 150,
    startDepthMeters: 0,
    maxDepthMeters: 160,
    unlockCost: 460,
    requiredSpecies: 6,
    topColor: '#1b6d96',
    midColor: '#12416b',
    deepColor: '#0a2240',
    wallColor: '#192a3d',
    wallHighlight: '#4a5d6e',
    lightColor: 'rgba(176, 224, 255, 0.15)',
    hazardType: 'jelly_shark',
    hazardDensity: 0.78,
    pearlMultiplier: 3.1,
    badgeColor: '#ffb85c'
  },
  {
    id: 'trench',
    name: 'Deep Trench',
    subtitle: 'Mythic abyss — only Lv 32+ masters survive',
    depthLabel: '0m – 280m',
    minLineDepth: 118,
    requiredSkill: 225,
    startDepthMeters: 0,
    maxDepthMeters: 280,
    unlockCost: 1150,
    requiredSpecies: 10,
    topColor: '#1a2f66',
    midColor: '#121944',
    deepColor: '#070a24',
    wallColor: '#0b0f2a',
    wallHighlight: '#363b7a',
    lightColor: 'rgba(130, 175, 255, 0.14)',
    hazardType: 'deep_mix',
    hazardDensity: 0.88,
    pearlMultiplier: 5.2,
    badgeColor: '#da8cff'
  },
  {
    id: 'cathedral',
    name: 'Coral Cathedral',
    subtitle: 'Singing coral halls patrolled by electric eels',
    depthLabel: '0m - 360m',
    minLineDepth: 210,
    requiredSkill: 300,
    startDepthMeters: 0,
    maxDepthMeters: 360,
    unlockCost: 2600,
    requiredSpecies: 14,
    topColor: '#6a3fb8',
    midColor: '#41298c',
    deepColor: '#1d1550',
    wallColor: '#2a1b5e',
    wallHighlight: '#7a5bd6',
    lightColor: 'rgba(255, 205, 245, 0.16)',
    hazardType: 'eel',
    hazardDensity: 0.92,
    pearlMultiplier: 6.5,
    badgeColor: '#ff8fd0'
  },
  {
    id: 'caldera',
    name: 'Thermal Caldera',
    subtitle: 'Volcanic vent abyss — pulsing magma plumes & ancient giants',
    depthLabel: '0m - 450m',
    minLineDepth: 280,
    requiredSkill: 375,
    startDepthMeters: 0,
    maxDepthMeters: 450,
    unlockCost: 4200,
    requiredSpecies: 18,
    topColor: '#5e2444',
    midColor: '#36132b',
    deepColor: '#160714',
    wallColor: '#260f1d',
    wallHighlight: '#b8452e',
    lightColor: 'rgba(255, 168, 102, 0.18)',
    hazardType: 'plume',
    hazardDensity: 0.94,
    pearlMultiplier: 8.2,
    badgeColor: '#ff7a45'
  },
  {
    id: 'astral', name: 'Sunken Astral Reef', subtitle: 'Follow the jelly lights through the whale migration.',
    depthLabel: '0m - 600m', minLineDepth: 450, requiredSkill: 450, startDepthMeters: 0,
    maxDepthMeters: 600, unlockCost: 7500, requiredSpecies: 24, topColor: '#37428a',
    midColor: '#22174b', deepColor: '#090822', wallColor: '#171135', wallHighlight: '#806bd4',
    lightColor: 'rgba(135, 212, 255, 0.2)', hazardType: 'deep_mix', hazardDensity: 0.95,
    pearlMultiplier: 10, badgeColor: '#b5a4ff'
  }
];

export const ZONE_MAP: Record<ZoneId, ZoneDef> = Object.fromEntries(
  ZONES.map((z) => [z.id, z])
) as Record<ZoneId, ZoneDef>;

export const SPECIES: FishSpecies[] = [
  // === SHALLOW REEF (0m - 48m) ===
  {
    id: 'tangerine_clown',
    name: 'Sunny Clown',
    zone: 'shallow',
    rarity: 'common',
    shape: 'round',
    pattern: 'stripes',
    bodyColor: '#ff7d47',
    bellyColor: '#ffd28e',
    finColor: '#ff9e5e',
    patternColor: '#fff6eb',
    eyeColor: '#172330',
    baseSize: 18,
    speed: 1.05,
    depthPref: [0.22, 0.72],
    diveDepthMin: 0.12,
    pearlRate: 2.2,
    sellValue: 9,
    xpValue: 12,
    fleeStrength: 0.08,
    note: 'Loves weaving through bubbles and greeting fingers at the glass.'
  },
  {
    id: 'lagoon_tang',
    name: 'Lagoon Tang',
    zone: 'shallow',
    rarity: 'common',
    shape: 'sleek',
    pattern: 'chevron',
    bodyColor: '#2ea8ff',
    bellyColor: '#98e2ff',
    finColor: '#ffd659',
    patternColor: '#123e75',
    eyeColor: '#102136',
    baseSize: 19,
    speed: 1.32,
    depthPref: [0.16, 0.56],
    diveDepthMin: 0.2,
    pearlRate: 3,
    sellValue: 12,
    xpValue: 16,
    fleeStrength: 0.18,
    note: 'Darts in bright sunbeams with a cheerful flash of lemon tail.'
  },
  {
    id: 'peach_butterfly',
    name: 'Coral Wing',
    zone: 'shallow',
    rarity: 'uncommon',
    shape: 'angel',
    pattern: 'stripes',
    bodyColor: '#ffe07d',
    bellyColor: '#fff7d6',
    finColor: '#ff9c75',
    patternColor: '#ff6f61',
    eyeColor: '#1e2736',
    baseSize: 20,
    speed: 1.24,
    depthPref: [0.25, 0.65],
    diveDepthMin: 0.36,
    pearlRate: 5,
    sellValue: 24,
    xpValue: 32,
    fleeStrength: 0.35,
    note: 'Glides gracefully above fan coral like a tiny kite.'
  },
  {
    id: 'cloud_puffer',
    name: 'Mochi Puffer',
    zone: 'shallow',
    rarity: 'rare',
    shape: 'puffer',
    pattern: 'spots',
    bodyColor: '#ffd6a5',
    bellyColor: '#fff9ed',
    finColor: '#ffb5a7',
    patternColor: '#d98a5b',
    eyeColor: '#1e1c2b',
    glowColor: '#ffe6b3',
    baseSize: 20,
    speed: 1.05,
    depthPref: [0.42, 0.8],
    diveDepthMin: 0.56,
    pearlRate: 9,
    sellValue: 52,
    xpValue: 64,
    fleeStrength: 0.5,
    note: 'Soft as steamed rice dough; puffs up slightly when excited.'
  },
  {
    id: 'prism_betta',
    name: 'Sunrise Ribbon',
    zone: 'shallow',
    rarity: 'mythic',
    shape: 'betta',
    pattern: 'ombre',
    bodyColor: '#ff5d8f',
    bellyColor: '#ffde7a',
    finColor: '#6bf0ff',
    patternColor: '#ff9e68',
    eyeColor: '#1d1430',
    glowColor: '#ff9ce6',
    baseSize: 21,
    speed: 1.45,
    depthPref: [0.15, 0.5],
    diveDepthMin: 0.72,
    pearlRate: 16,
    sellValue: 120,
    xpValue: 135,
    fleeStrength: 0.75,
    note: 'Trails silk-like fins that shimmer pink and seafoam at dusk.'
  },
  {
    id: 'moonbell_jelly',
    name: 'Moonbell Jelly',
    zone: 'shallow',
    rarity: 'uncommon',
    shape: 'jellyfish',
    pattern: 'biolum',
    tankRole: 'beacon',
    bodyColor: '#b7a8ff',
    bellyColor: '#eaf6ff',
    finColor: '#8fe6ff',
    patternColor: '#fff2b8',
    eyeColor: '#1b1736',
    glowColor: '#c9d8ff',
    baseSize: 19,
    speed: 0.96,
    depthPref: [0.3, 0.72],
    diveDepthMin: 0.34,
    pearlRate: 5.2,
    sellValue: 25,
    xpValue: 34,
    fleeStrength: 0.3,
    note: 'Drifts like a tiny paper lantern; its bell chimes softly when the reef is calm.'
  },
  {
    id: 'sunspot_koi',
    name: 'Sunspot Koi',
    zone: 'shallow',
    rarity: 'rare',
    shape: 'koi',
    pattern: 'spots',
    tankRole: 'cleaner',
    bodyColor: '#ffe9c9',
    bellyColor: '#fff8ea',
    finColor: '#ffb35c',
    patternColor: '#ff7a3d',
    eyeColor: '#2a1d14',
    glowColor: '#ffe3a1',
    baseSize: 23,
    speed: 1.2,
    depthPref: [0.42, 0.82],
    diveDepthMin: 0.52,
    pearlRate: 9.4,
    sellValue: 54,
    xpValue: 68,
    fleeStrength: 0.46,
    note: 'Warm sunspot freckles scatter across its back as it nibbles algae off the glass.'
  },

  // === KELP FOREST (0m - 95m) ===
  {
    id: 'moss_minnow',
    name: 'Emerald Dart',
    zone: 'kelp',
    rarity: 'common',
    shape: 'sleek',
    pattern: 'ombre',
    bodyColor: '#43d19e',
    bellyColor: '#d4ffe9',
    finColor: '#7cf2c8',
    patternColor: '#136e5b',
    eyeColor: '#0e2420',
    baseSize: 16,
    speed: 1.44,
    depthPref: [0.18, 0.62],
    diveDepthMin: 0.14,
    pearlRate: 4.5,
    sellValue: 18,
    xpValue: 26,
    fleeStrength: 0.25,
    note: 'Hides in swaying kelp fronds and zips out in bright schools.'
  },
  {
    id: 'amber_damsel',
    name: 'Honey Damsel',
    zone: 'kelp',
    rarity: 'common',
    shape: 'round',
    pattern: 'spots',
    bodyColor: '#ffb74d',
    bellyColor: '#fff0b3',
    finColor: '#ff8a5b',
    patternColor: '#fff8db',
    eyeColor: '#1a202c',
    baseSize: 17,
    speed: 1.2,
    depthPref: [0.3, 0.78],
    diveDepthMin: 0.22,
    pearlRate: 5.2,
    sellValue: 22,
    xpValue: 30,
    fleeStrength: 0.22,
    note: 'Collects warm pebbles near the roots of giant kelp.'
  },
  {
    id: 'jade_seahorse',
    name: 'Jade Seahorse',
    zone: 'kelp',
    rarity: 'uncommon',
    shape: 'seahorse',
    pattern: 'scales',
    bodyColor: '#56e39f',
    bellyColor: '#d9ffcb',
    finColor: '#ffdf6b',
    patternColor: '#1b8a6b',
    eyeColor: '#102920',
    baseSize: 19,
    speed: 0.92,
    depthPref: [0.35, 0.82],
    diveDepthMin: 0.36,
    pearlRate: 8.5,
    sellValue: 40,
    xpValue: 55,
    fleeStrength: 0.38,
    note: 'Bobs calmly on currents like a carved jade charm.'
  },
  {
    id: 'leafy_ray',
    name: 'Kelp Kite Ray',
    zone: 'kelp',
    rarity: 'rare',
    shape: 'ray',
    pattern: 'spots',
    bodyColor: '#2c9a92',
    bellyColor: '#c9f7ee',
    finColor: '#69e5c5',
    patternColor: '#d8ff9e',
    eyeColor: '#0e2929',
    glowColor: '#8effd2',
    baseSize: 22,
    speed: 1.32,
    depthPref: [0.5, 0.86],
    diveDepthMin: 0.56,
    pearlRate: 14,
    sellValue: 74,
    xpValue: 110,
    fleeStrength: 0.56,
    note: 'Sweeps close to the sand bed, stirring tiny glittery bubbles.'
  },
  {
    id: 'sage_dragon',
    name: 'Willow Seadragon',
    zone: 'kelp',
    rarity: 'mythic',
    shape: 'dragon',
    pattern: 'gold_rim',
    bodyColor: '#37c9a6',
    bellyColor: '#fff5b8',
    finColor: '#99ff7a',
    patternColor: '#ffd966',
    eyeColor: '#0e2b22',
    glowColor: '#a2ffbd',
    baseSize: 23,
    speed: 1.38,
    depthPref: [0.22, 0.68],
    diveDepthMin: 0.72,
    pearlRate: 24,
    sellValue: 175,
    xpValue: 220,
    fleeStrength: 0.82,
    note: 'Drift-leaf fins make it nearly vanish inside sunlit kelp halls.'
  },
  {
    id: 'ribbon_eel',
    name: 'Emerald Ribbon Eel',
    zone: 'kelp',
    rarity: 'uncommon',
    shape: 'eel',
    pattern: 'ombre',
    tankRole: 'forager',
    bodyColor: '#1fa87a',
    bellyColor: '#d6ffe8',
    finColor: '#6bf0c2',
    patternColor: '#0c5a48',
    eyeColor: '#0c201c',
    baseSize: 22,
    speed: 1.22,
    depthPref: [0.42, 0.86],
    diveDepthMin: 0.36,
    pearlRate: 9,
    sellValue: 42,
    xpValue: 58,
    fleeStrength: 0.44,
    note: 'Ribbon-thin and endlessly curious, it pokes its head out of kelp roots to forage.'
  },
  {
    id: 'crown_lionfish',
    name: 'Coral Lionfish',
    zone: 'kelp',
    rarity: 'rare',
    shape: 'lionfish',
    pattern: 'stripes',
    tankRole: 'guardian',
    bodyColor: '#ff7f6a',
    bellyColor: '#ffe5d1',
    finColor: '#ffce7a',
    patternColor: '#fff4e0',
    eyeColor: '#26141a',
    glowColor: '#ffb37a',
    baseSize: 22,
    speed: 1.12,
    depthPref: [0.46, 0.88],
    diveDepthMin: 0.58,
    pearlRate: 14.5,
    sellValue: 78,
    xpValue: 112,
    fleeStrength: 0.52,
    note: 'Fans its striped crown of spines to shepherd smaller fish away from urchins.'
  },

  // === SUNKEN SHIP (0m - 160m) ===
  {
    id: 'brass_goby',
    name: 'Compass Goby',
    zone: 'shipwreck',
    rarity: 'common',
    shape: 'round',
    pattern: 'chevron',
    bodyColor: '#d89b4a',
    bellyColor: '#ffe7b3',
    finColor: '#76b5c5',
    patternColor: '#6e451e',
    eyeColor: '#1a1e24',
    baseSize: 17,
    speed: 1.24,
    depthPref: [0.45, 0.85],
    diveDepthMin: 0.16,
    pearlRate: 7.5,
    sellValue: 28,
    xpValue: 48,
    fleeStrength: 0.3,
    note: 'Nests inside tarnished brass portholes along the sunken deck.'
  },
  {
    id: 'royal_blue',
    name: 'Captain Angel',
    zone: 'shipwreck',
    rarity: 'common',
    shape: 'angel',
    pattern: 'stripes',
    bodyColor: '#3e6bd9',
    bellyColor: '#94c5ff',
    finColor: '#ffd257',
    patternColor: '#ffe885',
    eyeColor: '#111a2e',
    baseSize: 20,
    speed: 1.24,
    depthPref: [0.2, 0.64],
    diveDepthMin: 0.24,
    pearlRate: 8.5,
    sellValue: 34,
    xpValue: 56,
    fleeStrength: 0.34,
    note: 'Patrols the wreck with regal gold stripes and steady poise.'
  },
  {
    id: 'velvet_koi',
    name: 'Lantern Puffer',
    zone: 'shipwreck',
    rarity: 'uncommon',
    shape: 'puffer',
    pattern: 'gold_rim',
    bodyColor: '#e85d75',
    bellyColor: '#ffd6e0',
    finColor: '#ffbe6b',
    patternColor: '#fff0a8',
    eyeColor: '#1f1629',
    glowColor: '#ffba82',
    baseSize: 20,
    speed: 1.15,
    depthPref: [0.35, 0.78],
    diveDepthMin: 0.4,
    pearlRate: 13,
    sellValue: 62,
    xpValue: 96,
    fleeStrength: 0.46,
    note: 'Carries a warm amber sheen reminiscent of ship cabin lamps.'
  },
  {
    id: 'gilded_ray',
    name: 'Doubloon Ray',
    zone: 'shipwreck',
    rarity: 'rare',
    shape: 'ray',
    pattern: 'gold_rim',
    bodyColor: '#30497a',
    bellyColor: '#dbe9ff',
    finColor: '#ffd166',
    patternColor: '#ffe899',
    eyeColor: '#0e1626',
    glowColor: '#ffd97a',
    baseSize: 24,
    speed: 1.4,
    depthPref: [0.52, 0.88],
    diveDepthMin: 0.56,
    pearlRate: 20,
    sellValue: 112,
    xpValue: 175,
    fleeStrength: 0.68,
    note: 'Gold-rimmed wings glint like sunken coins in deep water.'
  },
  {
    id: 'pearl_siren',
    name: 'Galleon Betta',
    zone: 'shipwreck',
    rarity: 'mythic',
    shape: 'betta',
    pattern: 'scales',
    bodyColor: '#7b68ee',
    bellyColor: '#ffd9e8',
    finColor: '#ffbe55',
    patternColor: '#7ef9ff',
    eyeColor: '#15122b',
    glowColor: '#c3b5ff',
    baseSize: 23,
    speed: 1.48,
    depthPref: [0.16, 0.56],
    diveDepthMin: 0.74,
    pearlRate: 34,
    sellValue: 265,
    xpValue: 340,
    fleeStrength: 0.88,
    note: 'Sails past broken masts with royal violet & sunlit gold fins.'
  },
  {
    id: 'pearl_nautilus',
    name: 'Chambered Nautilus',
    zone: 'shipwreck',
    rarity: 'uncommon',
    shape: 'nautilus',
    pattern: 'gold_rim',
    tankRole: 'harvester',
    bodyColor: '#f4e7d0',
    bellyColor: '#fffaf0',
    finColor: '#e8a86b',
    patternColor: '#b35c3e',
    eyeColor: '#221712',
    glowColor: '#ffe9c4',
    baseSize: 20,
    speed: 1.06,
    depthPref: [0.36, 0.8],
    diveDepthMin: 0.38,
    pearlRate: 13.5,
    sellValue: 66,
    xpValue: 100,
    fleeStrength: 0.42,
    note: 'Drifts past portholes with a pearly spiral shell, scooping up loose treasure.'
  },
  {
    id: 'imperial_koi',
    name: 'Gilded Shogun Koi',
    zone: 'shipwreck',
    rarity: 'rare',
    shape: 'koi',
    pattern: 'gold_rim',
    tankRole: 'mentor',
    bodyColor: '#f7f1e3',
    bellyColor: '#fffdf6',
    finColor: '#ffcf5c',
    patternColor: '#e8a53a',
    eyeColor: '#241a10',
    glowColor: '#ffe28a',
    baseSize: 25,
    speed: 1.26,
    depthPref: [0.5, 0.88],
    diveDepthMin: 0.58,
    pearlRate: 21,
    sellValue: 118,
    xpValue: 182,
    fleeStrength: 0.62,
    note: 'An elegant gold-rimmed elder that calmly guides younger fish around sunken beams.'
  },

  // === DEEP TRENCH (0m - 280m) ===
  {
    id: 'spark_tetra',
    name: 'Starlight Tetra',
    zone: 'trench',
    rarity: 'common',
    shape: 'sleek',
    pattern: 'biolum',
    bodyColor: '#243c7a',
    bellyColor: '#66b2ff',
    finColor: '#6df6ff',
    patternColor: '#9effff',
    eyeColor: '#081024',
    glowColor: '#66f2ff',
    baseSize: 16,
    speed: 1.54,
    depthPref: [0.18, 0.65],
    diveDepthMin: 0.16,
    pearlRate: 12,
    sellValue: 48,
    xpValue: 85,
    fleeStrength: 0.42,
    note: 'A twinkling stripe glows softly along its flank in dark water.'
  },
  {
    id: 'plum_angler',
    name: 'Pocket Lantern',
    zone: 'trench',
    rarity: 'common',
    shape: 'lantern',
    pattern: 'biolum',
    bodyColor: '#5c4196',
    bellyColor: '#a694e0',
    finColor: '#8d7dff',
    patternColor: '#ffe980',
    eyeColor: '#110b26',
    glowColor: '#ffdf78',
    baseSize: 19,
    speed: 1.16,
    depthPref: [0.45, 0.85],
    diveDepthMin: 0.28,
    pearlRate: 14,
    sellValue: 56,
    xpValue: 105,
    fleeStrength: 0.4,
    note: 'Surprisingly gentle; uses its glowing bobber as a cozy nightlight.'
  },
  {
    id: 'opal_seahorse',
    name: 'Opal Seahorse',
    zone: 'trench',
    rarity: 'uncommon',
    shape: 'seahorse',
    pattern: 'biolum',
    bodyColor: '#ff70c7',
    bellyColor: '#ffd4f3',
    finColor: '#78e8ff',
    patternColor: '#fff5a8',
    eyeColor: '#210e24',
    glowColor: '#ff9ee2',
    baseSize: 20,
    speed: 1.08,
    depthPref: [0.3, 0.76],
    diveDepthMin: 0.44,
    pearlRate: 20,
    sellValue: 96,
    xpValue: 165,
    fleeStrength: 0.54,
    note: 'Shifts softly between rose, aqua, and moonlit pearl.'
  },
  {
    id: 'comet_angel',
    name: 'Comet Angel',
    zone: 'trench',
    rarity: 'rare',
    shape: 'angel',
    pattern: 'biolum',
    bodyColor: '#2b246e',
    bellyColor: '#66f7ff',
    finColor: '#ff7ad9',
    patternColor: '#ffe77a',
    eyeColor: '#0c0824',
    glowColor: '#7af0ff',
    baseSize: 22,
    speed: 1.46,
    depthPref: [0.22, 0.68],
    diveDepthMin: 0.58,
    pearlRate: 30,
    sellValue: 175,
    xpValue: 280,
    fleeStrength: 0.76,
    note: 'Leaves delicate constellations of light wherever it turns.'
  },
  {
    id: 'aurora_dragon',
    name: 'Aurora Leviathan',
    zone: 'trench',
    rarity: 'mythic',
    shape: 'dragon',
    pattern: 'biolum',
    bodyColor: '#5c2fa6',
    bellyColor: '#72fff1',
    finColor: '#ff8be6',
    patternColor: '#fff48f',
    eyeColor: '#120726',
    glowColor: '#9afff7',
    baseSize: 25,
    speed: 1.54,
    depthPref: [0.16, 0.62],
    diveDepthMin: 0.76,
    pearlRate: 52,
    sellValue: 420,
    xpValue: 520,
    fleeStrength: 0.94,
    note: 'Legendary deep-sea dancer painted in living northern lights.'
  },
  {
    id: 'abyssal_jelly',
    name: 'Starlight Jelly',
    zone: 'trench',
    rarity: 'rare',
    shape: 'jellyfish',
    pattern: 'biolum',
    tankRole: 'beacon',
    bodyColor: '#3b3a9e',
    bellyColor: '#b6f4ff',
    finColor: '#ff8be0',
    patternColor: '#fff5b0',
    eyeColor: '#0b0a24',
    glowColor: '#9ef2ff',
    baseSize: 22,
    speed: 1.02,
    depthPref: [0.35, 0.78],
    diveDepthMin: 0.44,
    pearlRate: 31,
    sellValue: 182,
    xpValue: 290,
    fleeStrength: 0.58,
    note: 'Hangs in midnight water like a lantern constellation, pulsing soft rings of light.'
  },
  {
    id: 'phantom_lionfish',
    name: 'Abyssal Lionfish',
    zone: 'trench',
    rarity: 'mythic',
    shape: 'lionfish',
    pattern: 'biolum',
    tankRole: 'guardian',
    bodyColor: '#2b1e58',
    bellyColor: '#a88cff',
    finColor: '#ff6fd8',
    patternColor: '#8ff6ff',
    eyeColor: '#0a0720',
    glowColor: '#b79bff',
    baseSize: 26,
    speed: 1.36,
    depthPref: [0.34, 0.8],
    diveDepthMin: 0.72,
    pearlRate: 54,
    sellValue: 440,
    xpValue: 540,
    fleeStrength: 0.88,
    note: 'A ghostly sentinel whose glowing spines flare like aurora ribbons when it patrols.'
  },

  // === CORAL CATHEDRAL (0m - 360m) ===
  {
    id: 'chorus_tang',
    name: 'Chorus Tang',
    zone: 'cathedral',
    rarity: 'common',
    shape: 'sleek',
    pattern: 'chevron',
    bodyColor: '#8a5be0',
    bellyColor: '#f0d6ff',
    finColor: '#ff9ad8',
    patternColor: '#3d2380',
    eyeColor: '#150b30',
    baseSize: 17,
    speed: 1.5,
    depthPref: [0.15, 0.6],
    diveDepthMin: 0.05,
    pearlRate: 24,
    sellValue: 96,
    xpValue: 150,
    fleeStrength: 0.4,
    note: 'Sings a thin silver note when the cathedral light hits its flanks.'
  },
  {
    id: 'hymn_damsel',
    name: 'Hymn Damsel',
    zone: 'cathedral',
    rarity: 'common',
    shape: 'round',
    pattern: 'spots',
    bodyColor: '#ff8fb8',
    bellyColor: '#ffe6f0',
    finColor: '#c58cff',
    patternColor: '#fff3fa',
    eyeColor: '#1c0e2a',
    baseSize: 18,
    speed: 1.18,
    depthPref: [0.25, 0.75],
    diveDepthMin: 0.14,
    pearlRate: 28,
    sellValue: 112,
    xpValue: 175,
    fleeStrength: 0.38,
    note: 'Hums along the coral pipes and follows every echo.'
  },
  {
    id: 'rosette_seahorse',
    name: 'Rosette Seahorse',
    zone: 'cathedral',
    rarity: 'uncommon',
    shape: 'seahorse',
    pattern: 'scales',
    bodyColor: '#d86bff',
    bellyColor: '#ffd9f6',
    finColor: '#7fe8ff',
    patternColor: '#7a2db0',
    eyeColor: '#1b0b2b',
    glowColor: '#eaa0ff',
    baseSize: 20,
    speed: 1.0,
    depthPref: [0.3, 0.8],
    diveDepthMin: 0.28,
    pearlRate: 44,
    sellValue: 190,
    xpValue: 300,
    fleeStrength: 0.55,
    note: 'Wears a ring of petal-like scales that open at the first chord.'
  },
  {
    id: 'bell_ray',
    name: 'Bell Ray',
    zone: 'cathedral',
    rarity: 'uncommon',
    shape: 'ray',
    pattern: 'spots',
    bodyColor: '#5e6be0',
    bellyColor: '#d8dcff',
    finColor: '#9ef0ff',
    patternColor: '#ffe58a',
    eyeColor: '#0f1230',
    glowColor: '#9eb0ff',
    baseSize: 23,
    speed: 1.28,
    depthPref: [0.4, 0.85],
    diveDepthMin: 0.4,
    pearlRate: 52,
    sellValue: 220,
    xpValue: 340,
    fleeStrength: 0.58,
    note: 'Glides in slow circles; its wing tips chime softly in the current.'
  },
  {
    id: 'organ_angel',
    name: 'Organ Angel',
    zone: 'cathedral',
    rarity: 'rare',
    shape: 'angel',
    pattern: 'biolum',
    bodyColor: '#3a2a8c',
    bellyColor: '#7ff0ff',
    finColor: '#ff6ad0',
    patternColor: '#fff08a',
    eyeColor: '#0c0826',
    glowColor: '#8ff4ff',
    baseSize: 24,
    speed: 1.5,
    depthPref: [0.25, 0.7],
    diveDepthMin: 0.52,
    pearlRate: 86,
    sellValue: 420,
    xpValue: 640,
    fleeStrength: 0.8,
    note: 'Its long fins ripple like the pipes of a drowned cathedral organ.'
  },
  {
    id: 'seraph_betta',
    name: 'Seraph Ribbon',
    zone: 'cathedral',
    rarity: 'mythic',
    shape: 'betta',
    pattern: 'ombre',
    bodyColor: '#ff6fb5',
    bellyColor: '#fff0a8',
    finColor: '#80f4ff',
    patternColor: '#b78cff',
    eyeColor: '#1a0a30',
    glowColor: '#ffc2f0',
    baseSize: 27,
    speed: 1.6,
    depthPref: [0.15, 0.55],
    diveDepthMin: 0.62,
    pearlRate: 140,
    sellValue: 780,
    xpValue: 1000,
    fleeStrength: 0.95,
    note: 'A six-finned choir leader that only sings in the deepest hall.'
  },

  // === THERMAL CALDERA (0m - 450m) ===
  {
    id: 'cinder_minnow',
    name: 'Cinder Dart',
    zone: 'caldera',
    rarity: 'common',
    shape: 'sleek',
    pattern: 'biolum',
    bodyColor: '#8a2a24',
    bellyColor: '#ffc07a',
    finColor: '#ff7a3d',
    patternColor: '#ffe08a',
    eyeColor: '#1a0a0c',
    glowColor: '#ffb05c',
    baseSize: 16,
    speed: 1.56,
    depthPref: [0.16, 0.62],
    diveDepthMin: 0.06,
    pearlRate: 34,
    sellValue: 140,
    xpValue: 220,
    fleeStrength: 0.44,
    note: 'A spark-bright minnow that zips along magma cracks in shimmering schools.'
  },
  {
    id: 'ember_puffer',
    name: 'Ember Puffer',
    zone: 'caldera',
    rarity: 'common',
    shape: 'puffer',
    pattern: 'spots',
    bodyColor: '#c9431f',
    bellyColor: '#ffe0a3',
    finColor: '#ff8a3d',
    patternColor: '#fff1c2',
    eyeColor: '#1c0d0a',
    glowColor: '#ffc66e',
    baseSize: 21,
    speed: 1.18,
    depthPref: [0.24, 0.72],
    diveDepthMin: 0.16,
    pearlRate: 40,
    sellValue: 165,
    xpValue: 260,
    fleeStrength: 0.42,
    note: 'Puffs up like a glowing coal when startled by vent bubbles.'
  },
  {
    id: 'vent_octopus',
    name: 'Cinder Dumbo',
    zone: 'caldera',
    rarity: 'uncommon',
    shape: 'octopus',
    pattern: 'spots',
    bodyColor: '#9c2f3f',
    bellyColor: '#ffd0b0',
    finColor: '#ff6f4d',
    patternColor: '#ffd76e',
    eyeColor: '#1b0a12',
    glowColor: '#ff9a6b',
    baseSize: 24,
    speed: 1.02,
    depthPref: [0.34, 0.82],
    diveDepthMin: 0.30,
    pearlRate: 62,
    sellValue: 280,
    xpValue: 430,
    fleeStrength: 0.58,
    note: 'Dumbo fins flutter like embers as it drifts between warm vents.'
  },
  {
    id: 'basalt_turtle',
    name: 'Magma Hatchling',
    zone: 'caldera',
    rarity: 'uncommon',
    shape: 'turtle',
    pattern: 'scales',
    bodyColor: '#3b2028',
    bellyColor: '#ffb36b',
    finColor: '#ff7b45',
    patternColor: '#ffab5e',
    eyeColor: '#160a0e',
    glowColor: '#ff9a5c',
    baseSize: 26,
    speed: 0.9,
    depthPref: [0.42, 0.88],
    diveDepthMin: 0.42,
    pearlRate: 74,
    sellValue: 330,
    xpValue: 500,
    fleeStrength: 0.56,
    note: 'Its obsidian shell still glows with cooling magma veins.'
  },
  {
    id: 'obsidian_ray',
    name: 'Obsidian Manta',
    zone: 'caldera',
    rarity: 'rare',
    shape: 'ray',
    pattern: 'gold_rim',
    bodyColor: '#1d121c',
    bellyColor: '#4a2634',
    finColor: '#b8452e',
    patternColor: '#ffc65c',
    eyeColor: '#ffdf8a',
    glowColor: '#ff924f',
    baseSize: 30,
    speed: 1.42,
    depthPref: [0.52, 0.9],
    diveDepthMin: 0.54,
    pearlRate: 122,
    sellValue: 620,
    xpValue: 920,
    fleeStrength: 0.82,
    note: 'Glossy black wings trimmed in molten gold sweep over the caldera rim.'
  },
  {
    id: 'solaris_dragon',
    name: 'Solaris Wyrm',
    zone: 'caldera',
    rarity: 'mythic',
    shape: 'dragon',
    pattern: 'ombre',
    bodyColor: '#5c1a2e',
    bellyColor: '#ffd27a',
    finColor: '#ff5b3a',
    patternColor: '#ffe98a',
    eyeColor: '#fff5c4',
    glowColor: '#ffb057',
    baseSize: 34,
    speed: 1.58,
    depthPref: [0.2, 0.68],
    diveDepthMin: 0.66,
    pearlRate: 195,
    sellValue: 1150,
    xpValue: 1450,
    fleeStrength: 0.96,
    note: 'A blazing serpent of living sunlight that coils through the deepest plumes.'
  },
  {
    id: 'moonbell', name: 'Moonbell', zone: 'astral', rarity: 'common',
    shape: 'jellyfish', pattern: 'biolum', bodyColor: '#76ddff', bellyColor: '#e5faff',
    finColor: '#6859be', patternColor: '#fff4bd', eyeColor: '#191735', glowColor: '#76ddff',
    baseSize: 18, speed: 0.7, depthPref: [0.18, 0.82], diveDepthMin: 0,
    pearlRate: 42, sellValue: 180, xpValue: 260, fleeStrength: 0.4,
    note: 'It folds its bell like a small blue umbrella.'
  },
  {
    id: 'comet_dart', name: 'Comet Dart', zone: 'astral', rarity: 'common',
    shape: 'sleek', pattern: 'biolum', bodyColor: '#ff996e', bellyColor: '#e5faff',
    finColor: '#6859be', patternColor: '#fff4bd', eyeColor: '#191735', glowColor: '#ff996e',
    baseSize: 15, speed: 1.65, depthPref: [0.18, 0.82], diveDepthMin: 0.1,
    pearlRate: 47, sellValue: 195, xpValue: 290, fleeStrength: 0.5,
    note: 'Its tail leaves a streak of copper light.'
  },
  {
    id: 'eclipse_ray', name: 'Eclipse Ray', zone: 'astral', rarity: 'uncommon',
    shape: 'ray', pattern: 'biolum', bodyColor: '#af89ff', bellyColor: '#e5faff',
    finColor: '#6859be', patternColor: '#fff4bd', eyeColor: '#191735', glowColor: '#af89ff',
    baseSize: 26, speed: 1, depthPref: [0.18, 0.82], diveDepthMin: 0.22,
    pearlRate: 68, sellValue: 350, xpValue: 440, fleeStrength: 0.6000000000000001,
    note: 'It glides beneath the shadows of whales.'
  },
  {
    id: 'halo_jelly', name: 'Halo Jelly', zone: 'astral', rarity: 'rare',
    shape: 'jellyfish', pattern: 'biolum', bodyColor: '#ff90cf', bellyColor: '#e5faff',
    finColor: '#6859be', patternColor: '#fff4bd', eyeColor: '#191735', glowColor: '#ff90cf',
    baseSize: 23, speed: 0.75, depthPref: [0.18, 0.82], diveDepthMin: 0.4,
    pearlRate: 105, sellValue: 580, xpValue: 700, fleeStrength: 0.7,
    note: 'Each ring marks a migration.'
  },
  {
    id: 'nebula_koi', name: 'Nebula Koi', zone: 'astral', rarity: 'rare',
    shape: 'koi', pattern: 'biolum', bodyColor: '#ffd388', bellyColor: '#e5faff',
    finColor: '#6859be', patternColor: '#fff4bd', eyeColor: '#191735', glowColor: '#ffd388',
    baseSize: 25, speed: 1.2, depthPref: [0.18, 0.82], diveDepthMin: 0.55,
    pearlRate: 145, sellValue: 790, xpValue: 980, fleeStrength: 0.8,
    note: 'Its golden spots map a vanished sky.'
  },
  {
    id: 'starfall_whale', name: 'Starfall Whale', zone: 'astral', rarity: 'mythic',
    shape: 'whale', pattern: 'biolum', bodyColor: '#74f4de', bellyColor: '#e5faff',
    finColor: '#6859be', patternColor: '#fff4bd', eyeColor: '#191735', glowColor: '#74f4de',
    baseSize: 39, speed: 0.8, depthPref: [0.18, 0.82], diveDepthMin: 0.73,
    pearlRate: 250, sellValue: 1600, xpValue: 1900, fleeStrength: 0.9,
    note: 'It sings to the stars reflected on the seabed.'
  }
];

// Named rares (RARE_SPECIES) are catchable and can live in the tank, but they are
// not part of the 20-species Field Guide list.
export const PRISM_PAIRS = [
  ['tangerine_clown', 'lagoon_tang', 'prism_sunrise', 'Sunrise Prism', '#ff9673'],
  ['peach_butterfly', 'cloud_puffer', 'prism_mist', 'Mist Prism', '#86e7ff'],
  ['prism_betta', 'sunspot_koi', 'prism_aurora', 'Aurora Prism', '#b48aff']
] as const;

export const PRISM_SPECIES: FishSpecies[] = PRISM_PAIRS.map(([a, b, id, name, bodyColor]) => {
  const first = SPECIES.find(sp => sp.id === a)!;
  const second = SPECIES.find(sp => sp.id === b)!;
  return {
    ...first, id, name, bodyColor, rarity: 'rare', pattern: 'biolum',
    pearlRate: Math.max(first.pearlRate, second.pearlRate),
    sellValue: Math.max(first.sellValue, second.sellValue),
    xpValue: Math.max(first.xpValue, second.xpValue),
    fleeStrength: (first.fleeStrength + second.fleeStrength) / 2,
    finColor: '#89ffe3', patternColor: '#fff2b4', glowColor: bodyColor,
    note: 'A Prism hybrid born in the Hatchery.'
  };
});

export const SPECIES_MAP: Record<string, FishSpecies> = Object.fromEntries(
  [...SPECIES, ...RARE_SPECIES, ...FESTIVAL_SPECIES, ...PRISM_SPECIES].map((s) => [s.id, s])
);

export const SUPPLIES: SupplyDef[] = [
  {
    id: 'worms_small',
    name: '3 Bait Worms',
    description: 'Each cast uses 1 worm. Keep casting to climb the depths.',
    cost: 12,
    icon: '🪱',
    baitGain: 3,
    requiredLevel: 1
  },
  {
    id: 'worms_pack',
    name: '8 Bait Worms',
    description: 'Value tackle tin for longer fishing sessions.',
    cost: 28,
    icon: '🪣',
    baitGain: 8,
    requiredLevel: 4
  },
  {
    id: 'food_small',
    name: '5 Fish Flakes',
    description: 'Feed hungry fish to restore full pearl output + XP.',
    cost: 8,
    icon: '🥣',
    foodGain: 5,
    requiredLevel: 1
  },
  {
    id: 'food_pack',
    name: '15 Kelp Pellets',
    description: 'Hearty jar of pellets for a growing aquarium.',
    cost: 20,
    icon: '🫙',
    foodGain: 15,
    requiredLevel: 5
  },
  {
    id: 'stamina_tonic',
    name: 'Sea Salt Tonic',
    description: 'Instantly restores +3 Angler Stamina for more casts.',
    cost: 22,
    icon: '⚡',
    staminaGain: 3,
    requiredLevel: 2
  }
];

export const SUPPLY_MAP: Record<string, SupplyDef> = Object.fromEntries(
  SUPPLIES.map((s) => [s.id, s])
);

export const DECOR_ITEMS: DecorDef[] = [
  {
    id: 'kelp_left',
    name: 'Ribbon Kelp',
    kind: 'kelp',
    layer: 'back',
    cost: 0,
    defaultX: 0.14,
    scale: 1.0,
    primaryColor: '#249e7e',
    secondaryColor: '#5ae0a8',
    pearlBonusPct: 0,
    requiredLevel: 1,
    description: 'Tall swaying kelp fronds for the tank corner.'
  },
  {
    id: 'coral_fan_pink',
    name: 'Rose Coral Fan',
    kind: 'coral_fan',
    layer: 'mid',
    cost: 0,
    defaultX: 0.82,
    scale: 1.0,
    primaryColor: '#ff7d8a',
    secondaryColor: '#ffc2c7',
    pearlBonusPct: 0,
    requiredLevel: 1,
    description: 'Delicate branching pink fan coral.'
  },
  {
    id: 'brain_coral',
    name: 'Sunny Dome Coral',
    kind: 'brain_coral',
    layer: 'front',
    cost: 75,
    defaultX: 0.28,
    scale: 0.92,
    primaryColor: '#f59e56',
    secondaryColor: '#ffd485',
    pearlBonusPct: 6,
    requiredLevel: 3,
    description: 'Warm fluted coral cushion (+6% pearls).'
  },
  {
    id: 'driftwood_arch',
    name: 'Driftwood Arch',
    kind: 'driftwood',
    layer: 'back',
    cost: 130,
    defaultX: 0.52,
    scale: 1.1,
    primaryColor: '#7a523c',
    secondaryColor: '#a67a5b',
    pearlBonusPct: 10,
    requiredLevel: 6,
    description: 'Smooth arch fish love swimming beneath (+10% pearls).'
  },
  {
    id: 'pearl_clam',
    name: 'Giant Pearl Clam',
    kind: 'pearl_clam',
    layer: 'front',
    cost: 190,
    defaultX: 0.68,
    scale: 0.95,
    primaryColor: '#9b83d1',
    secondaryColor: '#fff5e6',
    glowColor: '#fff3c4',
    pearlBonusPct: 14,
    requiredLevel: 10,
    description: 'Opens gently to reveal a glowing pearl (+14% pearls).'
  },
  {
    id: 'anemone_glow',
    name: 'Sunset Anemone',
    kind: 'anemone',
    layer: 'mid',
    cost: 260,
    defaultX: 0.4,
    scale: 0.96,
    primaryColor: '#ff6ba6',
    secondaryColor: '#ffe07d',
    glowColor: '#ff9ec7',
    pearlBonusPct: 16,
    requiredLevel: 14,
    description: 'Cozy swaying tendrils with warm tips (+16% pearls).'
  },
  {
    id: 'anchor_brass',
    name: 'Mossy Anchor',
    kind: 'anchor',
    layer: 'mid',
    cost: 340,
    defaultX: 0.2,
    scale: 1.0,
    primaryColor: '#5c6b78',
    secondaryColor: '#48a87e',
    pearlBonusPct: 18,
    requiredLevel: 18,
    description: 'Old diver anchor draped in soft moss (+18% pearls).'
  },
  {
    id: 'volcano_bubbles',
    name: 'Bubble Vent',
    kind: 'volcano',
    layer: 'back',
    cost: 440,
    defaultX: 0.74,
    scale: 1.05,
    primaryColor: '#4d4c61',
    secondaryColor: '#ff9f68',
    glowColor: '#ffbe82',
    pearlBonusPct: 22,
    requiredLevel: 24,
    description: 'Sends up a soothing curtain of bubbles (+22% pearls).'
  },
  {
    id: 'ruins_pillar',
    name: 'Sunken Ruins',
    kind: 'ruins',
    layer: 'back',
    cost: 600,
    defaultX: 0.34,
    scale: 1.05,
    primaryColor: '#9ab0b8',
    secondaryColor: '#55b899',
    pearlBonusPct: 26,
    requiredLevel: 30,
    description: 'Weathered stone columns from a lost garden (+26% pearls).'
  },
  {
    id: 'crystal_spire',
    name: 'Trench Crystal',
    kind: 'crystal',
    layer: 'mid',
    cost: 860,
    defaultX: 0.56,
    scale: 1.05,
    primaryColor: '#5ee8ff',
    secondaryColor: '#c98aff',
    glowColor: '#7af0ff',
    pearlBonusPct: 35,
    requiredLevel: 38,
    description: 'Humming prism cluster from deep waters (+35% pearls).'
  },
  {
    id: 'seahorse_carousel', name: 'Seahorse Carousel', kind: 'carousel', layer: 'front',
    cost: 700, defaultX: .5, scale: .95, requiredLevel: 40, pearlBonusPct: 8,
    primaryColor: '#f47987', secondaryColor: '#ffdb85',
    description: '+8% pearls and 25% faster breeding while placed.'
  },
  {
    id: 'music_shell', name: 'Music Shell', kind: 'shell', layer: 'mid',
    cost: 560, defaultX: .6, scale: .9, requiredLevel: 36, pearlBonusPct: 5,
    primaryColor: '#ffe1c8', secondaryColor: '#d57196',
    description: 'Tap for a tune. +5% pearls while placed.'
  },
  {
    id: 'curator_lantern', name: 'Curator Lantern', kind: 'lantern_post', layer: 'mid',
    cost: 1, defaultX: 0.72, scale: 1.17, primaryColor: '#7362c6', secondaryColor: '#b9fafa',
    glowColor: '#88edff', pearlBonusPct: 16, requiredLevel: 1,
    description: 'A museum beacon of violet glass (+16% pearls).'
  },
  {
    id: 'sunken_lantern',
    name: 'Harbor Lantern',
    kind: 'lantern_post',
    layer: 'mid',
    cost: 480,
    defaultX: 0.24,
    scale: 0.96,
    primaryColor: '#d9a441',
    secondaryColor: '#fff0a6',
    glowColor: '#ffe082',
    pearlBonusPct: 14,
    requiredLevel: 22,
    description: 'Warm brass diver lantern that sways softly (+14% pearls).'
  },
  {
    id: 'thermal_vent',
    name: 'Mini Caldera Vent',
    kind: 'thermal_vent',
    layer: 'back',
    cost: 1050,
    defaultX: 0.64,
    scale: 1.04,
    primaryColor: '#3d2129',
    secondaryColor: '#ff6b3d',
    glowColor: '#ff8654',
    pearlBonusPct: 28,
    requiredLevel: 48,
    description: 'Tiny glowing magma chimney releasing warm ember bubbles (+28% pearls).'
  }
];

export const DECOR_MAP: Record<string, DecorDef> = Object.fromEntries(
  DECOR_ITEMS.map((d) => [d.id, d])
);

export const THEMES: ThemeDef[] = [
  {
    id: 'lagoon',
    name: 'Sunlit Lagoon',
    cost: 0,
    waterTop: '#2fd0d8',
    waterMid: '#1382a2',
    waterBottom: '#094366',
    sandTop: '#f0d8a8',
    sandBottom: '#cfa66b',
    rayColor: 'rgba(225, 255, 248, 0.16)',
    requiredLevel: 1,
    description: 'Bright turquoise morning light & warm golden sand.'
  },
  {
    id: 'emerald',
    name: 'Jade Cove',
    cost: 220,
    waterTop: '#22c2a2',
    waterMid: '#0d756f',
    waterBottom: '#063d44',
    sandTop: '#d7cfb0',
    sandBottom: '#9f9473',
    rayColor: 'rgba(195, 255, 224, 0.14)',
    requiredLevel: 8,
    description: 'Restful sea-glass green with soft dappled sunbeams.'
  },
  {
    id: 'sunset',
    name: 'Coral Sunset',
    cost: 420,
    waterTop: '#ff9a76',
    waterMid: '#4c7fb8',
    waterBottom: '#1c2f63',
    sandTop: '#f0c4a8',
    sandBottom: '#bd8574',
    rayColor: 'rgba(255, 224, 178, 0.18)',
    requiredLevel: 16,
    description: 'Golden-hour glow dissolving into twilight indigo.'
  },
  {
    id: 'midnight',
    name: 'Biolum Grotto',
    cost: 760,
    waterTop: '#203c7a',
    waterMid: '#111b4d',
    waterBottom: '#070b26',
    sandTop: '#4e5d8c',
    sandBottom: '#2b3259',
    rayColor: 'rgba(126, 224, 255, 0.13)',
    requiredLevel: 28,
    description: 'Deep lantern night that makes glowing fish pop!'
  },
  {
    id: 'coral_court', name: 'Coral Court', cost: 1150, requiredLevel: 40,
    waterTop: '#5b3bb5', waterMid: '#3a2a86', waterBottom: '#1b1650',
    sandTop: '#e6c9ee', sandBottom: '#9a78c9', rayColor: 'rgba(255,214,246,0.16)',
    description: 'Violet dusk falls over lavender sands.'
  },
  {
    id: 'kelp_cathedral',
    name: 'Sunlit Kelp',
    cost: 580,
    waterTop: '#28b88a',
    waterMid: '#0f6e62',
    waterBottom: '#062f38',
    sandTop: '#d9d49e',
    sandBottom: '#8a9260',
    rayColor: 'rgba(218, 255, 198, 0.17)',
    requiredLevel: 20,
    description: 'Warm emerald shafts drifting through sunlit kelp beds.'
  },
  {
    id: 'caldera_glow',
    name: 'Caldera Hearth',
    cost: 1600,
    waterTop: '#632544',
    waterMid: '#36142c',
    waterBottom: '#140715',
    sandTop: '#6b4553',
    sandBottom: '#2e1722',
    rayColor: 'rgba(255, 178, 118, 0.17)',
    requiredLevel: 50,
    description: 'Cozy volcanic twilight glowing over warm obsidian sands.'
  }
];

export const THEME_MAP: Record<string, ThemeDef> = Object.fromEntries(
  THEMES.map((t) => [t.id, t])
);

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'line',
    name: 'Reel Line',
    description: 'Drop deeper into the reef to reach rarer species.',
    maxLevel: LINE_DEPTH_TABLE.length - 1,
    baseCost: 30,
    costGrowth: 1.72,
    tierNames: ['Frayed Twine', 'Cotton Line', 'Braided Hemp', 'Nylon Spool', 'Fluorocarbon', 'Steel Braid', 'Kevlar Cable', 'Titan Core', 'Abyssal Wire', 'Mythril Spool', 'Starforged Line', 'Leviathan Braid', 'Orbit Filament'],
    requiredPlayerLevel: (next) => [1, 2, 5, 9, 14, 20, 27, 35, 44, 46, 50, 60][Math.min(11, Math.max(0, next - 1))],
    valueLabel: (lvl) => `${getMaxLineDepth(lvl)}m`
  },
  {
    id: 'hook',
    name: 'Hook Rig',
    description: 'Start with a twin pin (2 fish per cast). Upgrade to haul whole clusters!',
    maxLevel: 6,
    baseCost: 48,
    costGrowth: 1.88,
    tierNames: ['Bent Safety Pin', 'Rusty Hook', 'Steel Barb', 'Twin Rig', 'Treble Rig', 'Deepsea Cluster', 'Leviathan Rig'],
    requiredPlayerLevel: (next) => [1, 4, 10, 18, 28, 40][Math.min(5, Math.max(0, next - 1))],
    valueLabel: (lvl) => `${getHookCapacity(lvl)} fish/cast`
  },
  {
    id: 'weight',
    name: 'Sinker & Rod',
    description: 'Lv 1 feels clumsy! Upgrade for razor-sharp hook control.',
    maxLevel: 6,
    baseCost: 36,
    costGrowth: 1.65,
    tierNames: ['Twig & Pebble', 'Pine Pole', 'Bamboo Flex', 'Fiberglass Rod', 'Carbon Whip', 'Abyssal Graphite', 'Master Rod'],
    requiredPlayerLevel: (next) => [1, 3, 7, 13, 21, 32][Math.min(5, Math.max(0, next - 1))],
    valueLabel: (lvl) => `${Math.round(getSteerMult(lvl) * 100)}% ctrl`
  },
  {
    id: 'stamina',
    name: 'Angler Flask',
    description: 'More stamina lets you cast more times before resting.',
    maxLevel: 5,
    baseCost: 40,
    costGrowth: 1.75,
    tierNames: ['Dry Throat', 'Tin Cup', 'Oak Canteen', 'Brass Flask', 'Reef Thermos', 'Endless Tide'],
    requiredPlayerLevel: (next) => [1, 5, 11, 19, 30][Math.min(4, Math.max(0, next - 1))],
    valueLabel: (lvl) => `${getMaxStamina(lvl)} max`
  },
  {
    id: 'capacity',
    name: 'Tank Glass',
    description: 'Start with a tiny 3-fish jar. Build up to a grand aquarium!',
    maxLevel: 9,
    baseCost: 42,
    costGrowth: 1.72,
    tierNames: ['Jam Jar', 'Small Bowl', 'Corner Tank', 'Starter Reef', 'Wide Glass', 'Coral Basin', 'Living Wall', 'Hall Aquarium', 'Grand Lagoon', 'Royal Ocean'],
    requiredPlayerLevel: (next) => [1, 2, 6, 11, 17, 24, 32, 40, 48][Math.min(8, Math.max(0, next - 1))],
    valueLabel: (lvl) => `${getTankCapacity(lvl)} fish`
  }
];

export function getUpgradeTier(lvl: number, maxLevel: number): GearTier {
  const frac = lvl / Math.max(1, maxLevel);
  if (frac >= 0.88) return 'legendary';
  if (frac >= 0.62) return 'epic';
  if (frac >= 0.36) return 'rare';
  if (frac >= 0.14) return 'uncommon';
  return 'scrap';
}

export function getUpgradeCost(id: UpgradeId, currentLevel: number): number {
  const def = UPGRADES.find((u) => u.id === id);
  if (!def || currentLevel >= def.maxLevel) return Infinity;
  return Math.round(def.baseCost * Math.pow(def.costGrowth, currentLevel));
}

export const ENDLESS_LINE_METERS = 420;

/** Starting reach before any mid-dive updrafts. */
export function getCastReach(zoneId: ZoneId, capacity: number, endless = false): number {
  return endless ? ENDLESS_LINE_METERS : Math.min(ZONE_MAP[zoneId].maxDepthMeters, capacity);
}

export function getMaxLineDepth(lineLevel: number): number {
  const idx = Math.max(0, Math.min(LINE_DEPTH_TABLE.length - 1, lineLevel));
  return LINE_DEPTH_TABLE[idx];
}

export function getHookCapacity(hookLevel: number): number {
  // Start with a twin pin: 2 fish per cast (max 8 at hook level 6).
  return 2 + hookLevel;
}

export function getSteerMult(weightLevel: number): number {
  // Lv 0 feels sluggish & heavy (0.68x); max feels silky godlike (1.64x)!
  return 0.68 + weightLevel * 0.16;
}

export function getMaxStamina(staminaLevel: number): number {
  return 3 + staminaLevel;
}

export function getTankCapacity(capacityLevel: number): number {
  // Start with a cramped 3-fish jar! Grow to 21!
  return 3 + capacityLevel * 2;
}

export function getZoneSpecies(zoneId: ZoneId): FishSpecies[] {
  return SPECIES.filter((s) => s.zone === zoneId);
}

export function getDecorPearlMultiplier(activeDecorIds: string[]): number {
  let bonusPct = 0;
  for (const id of activeDecorIds) {
    const def = DECOR_MAP[id];
    if (def) bonusPct += def.pearlBonusPct;
  }
  return 1 + bonusPct / 100;
}
