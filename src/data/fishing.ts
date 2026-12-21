import { getCraftedModifiers } from './crafting';
import { getMoonPhase, getMuseumDiveBonusPct, getMuseumLuckBonus, getOceanWeather, getWeekFestival } from './ocean';
import type { TankDiveBonuses } from './ecosystem';
import type {
  BobberId,
  DailyQuestId,
  DailyState,
  DerbyState,
  DiveModifiers,
  DiveResult,
  FishSpecies,
  LureId,
  Rarity,
  SaveState,
  ZoneId
} from '../types';

// ---------------------------------------------------------------------------
// Tank ecosystem hook
// ---------------------------------------------------------------------------
// ecosystem.ts imports catalog/tanks/storage, which transitively import this
// module and read its top-level exports while evaluating. A static runtime
// import of ecosystem.ts here would therefore create a fatal catalog<->fishing
// cycle. Instead, ecosystem.ts registers its getTankDiveBonuses implementation
// below at module init (and storage.ts side-effect imports ecosystem.ts so the
// hook is always wired).

export type TankDiveBonusProvider = (save: SaveState) => TankDiveBonuses;

let tankDiveBonusProvider: TankDiveBonusProvider | null = null;

/** Wired once by ecosystem.ts. */
export function registerTankDiveBonusProvider(provider: TankDiveBonusProvider): void {
  tankDiveBonusProvider = provider;
}

/** Neutral tank bonuses used only if the ecosystem module has not loaded yet. */
export function neutralTankDiveBonuses(): TankDiveBonuses {
  return {
    effectiveSkill: 0,
    luckLevels: 0,
    depthBonusMeters: 0,
    pearlMult: 1,
    xpMult: 1,
    tugCooldownMult: 1,
    poolBonus: 0,
    sizeBonus: 0,
    hazardRadiusMult: 1,
    steadyDurationBonus: 0,
    blessedCast: false,
    activeSynergies: [],
    summaryTags: []
  };
}

// ===========================================================================
// Angler Skill ladder (WoW-style profession: 1-300, trainable caps)
// ===========================================================================

export interface SkillRankDef {
  rank: number;
  name: string;
  cap: number;
  cost: number;
  requiredLevel: number;
}

export const SKILL_RANKS: SkillRankDef[] = [
  { rank: 0, name: 'Apprentice', cap: 75, cost: 0, requiredLevel: 1 },
  { rank: 1, name: 'Journeyman', cap: 150, cost: 120, requiredLevel: 8 },
  { rank: 2, name: 'Expert', cap: 225, cost: 350, requiredLevel: 18 },
  { rank: 3, name: 'Artisan', cap: 300, cost: 900, requiredLevel: 32 },
  { rank: 4, name: 'Master', cap: 375, cost: 1800, requiredLevel: 45 },
  { rank: 5, name: 'Grandmaster', cap: 450, cost: 3400, requiredLevel: 55 },
  { rank: 6, name: 'Celestial', cap: 525, cost: 6000, requiredLevel: 60 }
];

export const MAX_ANGLER_SKILL = 525;

/** Minimum base Angler Skill required to cast in each zone. */
export const ZONE_SKILL_FLOOR: Record<ZoneId, number> = {
  shallow: 1,
  kelp: 75,
  shipwreck: 150,
  trench: 225,
  cathedral: 300,
  caldera: 375,
  astral: 450
};

export const ROD_SKILL_BONUS: Record<string, number> = {
  scrap: 0,
  uncommon: 5,
  rare: 10,
  epic: 15,
  legendary: 20
};

export function clampSkill(skill: number): number {
  return Math.max(1, Math.min(MAX_ANGLER_SKILL, Math.round(Number.isFinite(skill) ? skill : 1)));
}

export function getSkillRankDef(rank: number): SkillRankDef {
  return SKILL_RANKS[Math.max(0, Math.min(SKILL_RANKS.length - 1, Math.floor(rank || 0)))];
}

export function getSkillCap(rank: number): number {
  return getSkillRankDef(rank).cap;
}

export function getNextSkillRank(rank: number): SkillRankDef | null {
  return SKILL_RANKS[rank + 1] ?? null;
}

export interface TrainSkillState {
  next: SkillRankDef | null;
  atCap: boolean;
  canTrain: boolean;
  reason: string | null;
}

/**
 * Training rule: you must have filled the current rank's cap, meet the next
 * manual's character-level requirement and afford its pearl cost.
 */
export function getTrainSkillState(
  save: Pick<SaveState, 'anglerSkill' | 'skillRank' | 'level' | 'pearls'>
): TrainSkillState {
  const cap = getSkillCap(save.skillRank);
  const atCap = save.anglerSkill >= cap;
  const next = getNextSkillRank(save.skillRank);
  if (!next) return { next: null, atCap, canTrain: false, reason: null };
  if (!atCap) return { next, atCap, canTrain: false, reason: `Reach skill ${cap}` };
  if (save.level < next.requiredLevel) return { next, atCap, canTrain: false, reason: `Lv ${next.requiredLevel} req` };
  if (save.pearls < next.cost) return { next, atCap, canTrain: false, reason: `Need ${next.cost} pearls` };
  return { next, atCap, canTrain: true, reason: null };
}

/** Lowest rank whose cap covers the given skill (used for save migration). */
export function getRankForSkill(skill: number): number {
  const s = clampSkill(skill);
  for (const r of SKILL_RANKS) {
    if (s <= r.cap) return r.rank;
  }
  return SKILL_RANKS.length - 1;
}

/** Permanent rod skill bonus derived from character level (mirrors getRodRank tiers). */
export function getRodSkillBonus(level: number): number {
  if (level >= 45) return ROD_SKILL_BONUS.legendary;
  if (level >= 30) return ROD_SKILL_BONUS.epic;
  if (level >= 15) return ROD_SKILL_BONUS.rare;
  if (level >= 6) return ROD_SKILL_BONUS.uncommon;
  return ROD_SKILL_BONUS.scrap;
}

export function getSkillGainForCatch(rarity: Rarity): number {
  if (rarity === 'mythic') return 3;
  if (rarity === 'rare') return 2;
  return 1;
}

/** Effective skill above the zone floor: every 25 points = 1 mastery level (max 5). */
export function getZoneMastery(effectiveSkill: number, zoneRequiredSkill: number): number {
  return Math.min(5, Math.floor(Math.max(0, effectiveSkill - zoneRequiredSkill) / 25));
}

/**
 * Shift rarity weights for mastery / luck. Each level makes commons a little
 * less likely and lifts uncommon, rare and mythic weights.
 */
export function applyLuckShift(weights: Record<Rarity, number>, shiftLevels: number): Record<Rarity, number> {
  const out: Record<Rarity, number> = { ...weights };
  const levels = Math.max(0, Math.floor(shiftLevels));
  for (let i = 0; i < levels; i++) {
    out.common = Math.max(8, out.common - 4);
    out.uncommon += 1.5;
    out.rare += 1.6;
    out.mythic += 0.5;
  }
  return out;
}

// ===========================================================================
// Lures (consumable, one active per cast)
// ===========================================================================

export interface LureDef {
  id: LureId;
  name: string;
  icon: string;
  description: string;
  cost: number;
  requiredRank: number;
  skillBonus: number;
  luckLevels: number;
  depthBonusM: number;
  pearlMult: number;
  bossChanceBonus?: number;
  poolBonus?: number;
  sizeBonus?: number;
}

export const LURE_LIST: LureDef[] = [
  {
    id: 'glimmer',
    name: 'Glimmer Lure',
    icon: '✨',
    description: '+15 effective skill for one cast.',
    cost: 18,
    requiredRank: 1,
    skillBonus: 15,
    luckLevels: 0,
    depthBonusM: 0,
    pearlMult: 1
  },
  {
    id: 'siren',
    name: "Siren's Charm",
    icon: '🧜',
    description: 'Rarity odds improve by 2 luck levels for one cast.',
    cost: 30,
    requiredRank: 1,
    skillBonus: 0,
    luckLevels: 2,
    depthBonusM: 0,
    pearlMult: 1
  },
  {
    id: 'deep',
    name: 'Deep Diver Lure',
    icon: '🪝',
    description: 'Pay out 8m of extra line for one cast.',
    cost: 24,
    requiredRank: 2,
    skillBonus: 0,
    luckLevels: 0,
    depthBonusM: 8,
    pearlMult: 1
  },
  {
    id: 'pearl',
    name: 'Pearl Magnet Lure',
    icon: '🫧',
    description: '+25% pearls collected during one dive.',
    cost: 26,
    requiredRank: 2,
    skillBonus: 0,
    luckLevels: 0,
    depthBonusM: 0,
    pearlMult: 1.25
  },
  {
    id: 'leviathan_bait',
    name: 'Leviathan Bell',
    icon: '🔔',
    description: '+10 effective skill & +32% Leviathan chance for one cast.',
    cost: 45,
    requiredRank: 2,
    skillBonus: 10,
    luckLevels: 0,
    depthBonusM: 0,
    pearlMult: 1,
    bossChanceBonus: 0.32
  },
  {
    id: 'feast_chum',
    name: 'Chum Satchel',
    icon: '🦐',
    description: '+1 dive pool & +15% larger fish (better Whopper odds) for one cast.',
    cost: 36,
    requiredRank: 3,
    skillBonus: 0,
    luckLevels: 0,
    depthBonusM: 0,
    pearlMult: 1,
    poolBonus: 1,
    sizeBonus: 0.15
  }
];

export const LURE_MAP: Record<LureId, LureDef> = Object.fromEntries(
  LURE_LIST.map((l) => [l.id, l])
) as Record<LureId, LureDef>;

export function emptyLureInventory(): Record<LureId, number> {
  return { glimmer: 0, siren: 0, deep: 0, pearl: 0, leviathan_bait: 0, feast_chum: 0 };
}

// ===========================================================================
// Bobbers (permanent unlocks, one equipped)
// ===========================================================================

export interface BobberDef {
  id: BobberId;
  name: string;
  icon: string;
  description: string;
  source: string;
  pearlRadiusMult: number;
  hazardRadiusMult: number;
  shieldBonus: number;
  junkPearlMult: number;
  divePearlMult: number;
  steadyDurationBonus: number;
  diveXpMult: number;
  orderPearlMult: number;
}

const bobber = (
  id: BobberId,
  name: string,
  icon: string,
  description: string,
  source: string,
  overrides: Partial<Omit<BobberDef, 'id' | 'name' | 'icon' | 'description' | 'source'>> = {}
): BobberDef => ({
  id,
  name,
  icon,
  description,
  source,
  pearlRadiusMult: 1,
  hazardRadiusMult: 1,
  shieldBonus: 0,
  junkPearlMult: 1,
  divePearlMult: 1,
  steadyDurationBonus: 0,
  diveXpMult: 1,
  orderPearlMult: 1,
  ...overrides
});

export const BOBBER_LIST: BobberDef[] = [
  bobber('plain', 'Cork Bobber', '⚪', 'A trusty cork. No special effect.', 'Starter tackle'),
  bobber(
    'pearl',
    'Pearl Magnet Bobber',
    '🔮',
    'Dive pearl pickup radius is 70% larger.',
    'Achievement: Pearl Diver',
    { pearlRadiusMult: 1.7 }
  ),
  bobber(
    'lantern',
    'Lantern Bobber',
    '🏮',
    'Hazards are easier to read: their hit radius is 20% smaller.',
    'Achievement: Legend of the Deep',
    { hazardRadiusMult: 0.8 }
  ),
  bobber(
    'shield',
    'Ironwood Bobber',
    '🛡️',
    'Start every dive with +1 shield charge.',
    'Achievement: Mythic Hunter',
    { shieldBonus: 1 }
  ),
  bobber(
    'salvager',
    'Salvager Bobber',
    '🧲',
    'Junk you hook is worth double pearls.',
    'Achievement: Junk Hoarder',
    { junkPearlMult: 2 }
  ),
  bobber(
    'champion',
    'Champion Bobber',
    '🏆',
    '+10% pearls collected during dives.',
    'Achievement: Derby Champion',
    { divePearlMult: 1.1 }
  ),
  bobber(
    'magma',
    'Obsidian Bobber',
    '🌋',
    'Steady Line lasts +1.0s longer and +10% dive XP.',
    'Achievement: Caldera Sovereign',
    { steadyDurationBonus: 1.0, diveXpMult: 1.1 }
  ),
  bobber(
    'harbor',
    'Harbor Bell Bobber',
    '🛎️',
    '+5% dive pearls and +20% Harbor Order pearl rewards.',
    'Achievement: Harbor Contractor',
    { divePearlMult: 1.05, orderPearlMult: 1.2 }
  )
];

export const BOBBER_MAP: Record<BobberId, BobberDef> = Object.fromEntries(
  BOBBER_LIST.map((b) => [b.id, b])
) as Record<BobberId, BobberDef>;

export function getEquippedBobberDef(save: Pick<SaveState, 'equippedBobber' | 'ownedBobbers'>): BobberDef {
  const id = save.equippedBobber;
  if (id && id !== 'plain' && Array.isArray(save.ownedBobbers) && save.ownedBobbers.includes(id) && BOBBER_MAP[id]) {
    return BOBBER_MAP[id];
  }
  return BOBBER_MAP.plain;
}

export function getEquippedLureDef(save: Pick<SaveState, 'selectedLure' | 'lures'>): LureDef | null {
  const id = save.selectedLure;
  if (!id) return null;
  const count = save.lures ? save.lures[id] ?? 0 : 0;
  if (count <= 0) return null;
  return LURE_MAP[id] ?? null;
}

/** Base effective skill = trained skill + the rod bonus from character level. */
export function getBaseEffectiveSkill(save: Pick<SaveState, 'anglerSkill' | 'level'>): number {
  return clampSkill(save.anglerSkill) + getRodSkillBonus(save.level);
}

/** One-cast modifiers from skill, selected lure, equipped bobber, crafted tackle, moon, festival and museum. */
export function buildDiveModifiers(save: SaveState, date: Date = new Date()): DiveModifiers {
  const lure = getEquippedLureDef(save);
  const bob = getEquippedBobberDef(save);
  const craft = getCraftedModifiers(save.crafted);
  const moon = getMoonPhase(date);
  const festival = getWeekFestival(date);
  const weather = getOceanWeather(date);
  const museumPct = getMuseumDiveBonusPct(save.museumClaimed);
  const tank = tankDiveBonusProvider ? tankDiveBonusProvider(save) : neutralTankDiveBonuses();
  const mods: DiveModifiers = {
    effectiveSkill: getBaseEffectiveSkill(save) + (lure?.skillBonus ?? 0) + tank.effectiveSkill,
    luckLevels:
      (lure?.luckLevels ?? 0) +
      craft.luckLevels +
      moon.luckLevels +
      getMuseumLuckBonus(save.museumClaimed) +
      weather.luckLevels +
      (festival.id === 'coral_spawning' ? 1 : 0) +
      tank.luckLevels,
    depthBonusMeters:
      (lure?.depthBonusM ?? 0) + craft.depthBonusMeters + weather.depthBonusMeters + tank.depthBonusMeters,
    pearlMult:
      (lure?.pearlMult ?? 1) *
      bob.divePearlMult *
      craft.pearlMult *
      moon.pearlMult *
      (festival.id === 'meteor_shower' ? 1.15 : 1) *
      (1 + museumPct / 100) *
      weather.pearlMult *
      tank.pearlMult,
    pearlRadiusMult: bob.pearlRadiusMult,
    hazardRadiusMult: bob.hazardRadiusMult * (tank.hazardRadiusMult ?? 1),
    shieldBonus: bob.shieldBonus,
    junkPearlMult: bob.junkPearlMult * moon.junkPearlMult * (festival.id === 'salvage_tide' ? 2 : 1),
    tugCooldownMult: craft.tugCooldownMult * tank.tugCooldownMult,
    poolBonus:
      craft.poolBonus +
      (lure?.poolBonus ?? 0) +
      (festival.id === 'jelly_bloom' ? 1 : 0) +
      weather.poolBonus +
      tank.poolBonus,
    namedRareBonus:
      moon.namedRareBonus + weather.namedRareBonus + (festival.id === 'abyssal_aurora' ? 0.005 : 0),
    junkChanceMult: festival.id === 'salvage_tide' ? 1.5 : 1,
    steadyCooldownMult: craft.steadyCooldownMult,
    steadyDurationBonus:
      craft.steadyDurationBonus +
      bob.steadyDurationBonus +
      (festival.id === 'crab_migration' ? 1.0 : 0) +
      (tank.steadyDurationBonus ?? 0),
    bossChanceBonus: lure?.bossChanceBonus ?? 0,
    sizeBonus:
      (lure?.sizeBonus ?? 0) +
      weather.sizeBonus +
      (festival.id === 'coral_spawning' ? 0.1 : 0) +
      tank.sizeBonus,
    xpMult:
      bob.diveXpMult * weather.xpMult * (festival.id === 'abyssal_aurora' ? 1.15 : 1) * tank.xpMult
  };
  if (tank.blessedCast) mods.blessedCast = true;
  return mods;
}

export const DEFAULT_DIVE_MODIFIERS: DiveModifiers = {
  effectiveSkill: 1,
  luckLevels: 0,
  depthBonusMeters: 0,
  pearlMult: 1,
  pearlRadiusMult: 1,
  hazardRadiusMult: 1,
  shieldBonus: 0,
  junkPearlMult: 1,
  tugCooldownMult: 1,
  poolBonus: 0,
  namedRareBonus: 0,
  junkChanceMult: 1,
  steadyCooldownMult: 1,
  steadyDurationBonus: 0,
  bossChanceBonus: 0,
  sizeBonus: 0,
  xpMult: 1
};

// ===========================================================================
// Junk table
// ===========================================================================

export interface JunkDef {
  id: string;
  name: string;
  icon: string;
  pearlValue: number;
  flavor: string;
}

export const JUNK_ITEMS: JunkDef[] = [
  { id: 'rusty_boot', name: 'Rusty Boot', icon: '🥾', pearlValue: 2, flavor: 'Someone lost more than their footing.' },
  { id: 'kelp_knot', name: 'Kelp Knot', icon: '🌿', pearlValue: 2, flavor: 'A stubborn tangle of ribbon kelp.' },
  { id: 'dented_tin', name: 'Dented Tin Can', icon: '🥫', pearlValue: 3, flavor: 'Still smells faintly of anchovies.' },
  { id: 'sea_glass', name: 'Sea Glass', icon: '🔹', pearlValue: 4, flavor: 'Polished soft by decades of tide.' },
  { id: 'soggy_crate', name: 'Soggy Crate', icon: '📦', pearlValue: 6, flavor: 'Mostly waterlogged rope... and a few loose pearls.' },
  {
    id: 'message_bottle',
    name: 'Message in a Bottle',
    icon: '📜',
    pearlValue: 12,
    flavor: '“The fish are biting at dawn. Bring extra worms. — A friend from the surface”'
  },
  { id: 'barnacle_compass', name: 'Barnacle Compass', icon: '🧭', pearlValue: 8, flavor: 'Its needle stubbornly points straight down.' },
  { id: 'sunken_locket', name: 'Tarnished Locket', icon: '📿', pearlValue: 16, flavor: 'Inside is a tiny painted sketch of a smiling pufferfish.' }
];

export const JUNK_MAP: Record<string, JunkDef> = Object.fromEntries(JUNK_ITEMS.map((j) => [j.id, j]));

export function getJunkChance(masteryLevels: number): number {
  const m = Math.max(0, Math.min(5, Math.floor(masteryLevels || 0)));
  return Math.max(0.02, 0.08 - 0.01 * m);
}

export function rollJunk(random: () => number = Math.random): JunkDef {
  const idx = Math.min(JUNK_ITEMS.length - 1, Math.max(0, Math.floor(random() * JUNK_ITEMS.length)));
  return JUNK_ITEMS[idx];
}

// ===========================================================================
// Named rares (ultra-rare catches, one per zone)
// ===========================================================================

export const RARE_SPECIES: FishSpecies[] = [
  {
    id: 'old_barnaby',
    name: 'Old Barnaby',
    zone: 'shallow',
    rarity: 'mythic',
    shape: 'round',
    pattern: 'stripes',
    bodyColor: '#ff7a3d',
    bellyColor: '#ffe3b8',
    finColor: '#fff1e0',
    patternColor: '#ffffff',
    eyeColor: '#1b1b2b',
    glowColor: '#ffd27a',
    baseSize: 46,
    speed: 0.95,
    depthPref: [0.2, 0.8],
    diveDepthMin: 0.1,
    pearlRate: 34,
    sellValue: 600,
    xpValue: 700,
    fleeStrength: 0.72,
    note: 'An ancient clownfish older than the reef itself. Locals swear it grants a wish.',
    namedRare: true
  },
  {
    id: 'grand_kelp_eel',
    name: 'Grand Kelp Eel',
    zone: 'kelp',
    rarity: 'mythic',
    shape: 'sleek',
    pattern: 'scales',
    bodyColor: '#2f8f5b',
    bellyColor: '#c9f5a8',
    finColor: '#6fe08f',
    patternColor: '#0f4a2e',
    eyeColor: '#ffe66d',
    glowColor: '#7dffb0',
    baseSize: 92,
    speed: 0.8,
    depthPref: [0.25, 0.9],
    diveDepthMin: 0.3,
    pearlRate: 62,
    sellValue: 950,
    xpValue: 1000,
    fleeStrength: 0.8,
    note: 'A moss-backed elder eel that coils through the kelp like a slow green river.',
    namedRare: true
  },
  {
    id: 'ghost_grouper',
    name: "Captain's Ghost Grouper",
    zone: 'shipwreck',
    rarity: 'mythic',
    shape: 'round',
    pattern: 'spots',
    bodyColor: '#b8c7d9',
    bellyColor: '#f1f7ff',
    finColor: '#8fa4bd',
    patternColor: '#5d6f8a',
    eyeColor: '#ffffff',
    glowColor: '#bfe4ff',
    baseSize: 118,
    speed: 0.62,
    depthPref: [0.3, 0.95],
    diveDepthMin: 0.35,
    pearlRate: 105,
    sellValue: 1500,
    xpValue: 1350,
    fleeStrength: 0.7,
    note: "The ghost of the ship's last captain, still guarding his brass-bound chest.",
    namedRare: true
  },
  {
    id: 'lantern_king',
    name: 'The Lantern King',
    zone: 'trench',
    rarity: 'mythic',
    shape: 'lantern',
    pattern: 'biolum',
    bodyColor: '#27306b',
    bellyColor: '#5a6bd8',
    finColor: '#7a5cff',
    patternColor: '#8ff7ff',
    eyeColor: '#ffe86b',
    glowColor: '#9ff5ff',
    baseSize: 74,
    speed: 0.78,
    depthPref: [0.35, 0.98],
    diveDepthMin: 0.4,
    pearlRate: 150,
    sellValue: 2600,
    xpValue: 2200,
    fleeStrength: 0.86,
    note: 'A crown of lights on a mythic anglerfish. Sightings are once-in-a-lifetime.',
    namedRare: true
  },
  {
    id: 'choir_regent',
    name: 'The Choir Regent',
    zone: 'cathedral',
    rarity: 'mythic',
    shape: 'dragon',
    pattern: 'gold_rim',
    bodyColor: '#7a3cd8',
    bellyColor: '#ffe6fb',
    finColor: '#ff8fd0',
    patternColor: '#ffe27a',
    eyeColor: '#fff6c2',
    glowColor: '#ffc2f4',
    baseSize: 80,
    speed: 0.8,
    depthPref: [0.35, 0.98],
    diveDepthMin: 0.45,
    pearlRate: 210,
    sellValue: 3800,
    xpValue: 3200,
    fleeStrength: 0.88,
    note: 'A crowned serpent said to conduct the coral choir. Few ever hear it sing twice.',
    namedRare: true
  },
  {
    id: 'orbits_end', name: 'Orbit’s End', zone: 'astral', rarity: 'mythic', shape: 'whale',
    pattern: 'biolum', bodyColor: '#292550', bellyColor: '#b8edff', finColor: '#9877ff',
    patternColor: '#fff9a1', eyeColor: '#fff6da', glowColor: '#70cfff', baseSize: 78,
    speed: 0.8, depthPref: [0.3, 0.9], diveDepthMin: 0.58, pearlRate: 340, sellValue: 7000,
    xpValue: 5500, fleeStrength: 0.94, note: 'Its song returns a full tide before it arrives.', namedRare: true
  },
  {
    id: 'caldera_empress',
    name: 'The Caldera Empress',
    zone: 'caldera',
    rarity: 'mythic',
    shape: 'octopus',
    pattern: 'biolum',
    bodyColor: '#7a183b',
    bellyColor: '#ffd1a8',
    finColor: '#ff7847',
    patternColor: '#ffe57a',
    eyeColor: '#fff3b0',
    glowColor: '#ff9c6e',
    baseSize: 86,
    speed: 0.82,
    depthPref: [0.35, 0.98],
    diveDepthMin: 0.48,
    pearlRate: 270,
    sellValue: 5200,
    xpValue: 4400,
    fleeStrength: 0.9,
    note: 'A crowned volcanic octopus draped in embers. Legends say it tends the deepest vents.',
    namedRare: true
  }
];

export const RARE_MAP: Record<string, FishSpecies> = Object.fromEntries(RARE_SPECIES.map((s) => [s.id, s]));

export const RARE_BY_ZONE: Record<ZoneId, FishSpecies> = Object.fromEntries(
  RARE_SPECIES.map((s) => [s.zone, s])
) as Record<ZoneId, FishSpecies>;

export function isNamedRareId(speciesId: string): boolean {
  return !!RARE_MAP[speciesId];
}

/** Chance that a hooked fish turns out to be the zone's named rare. */
export function getNamedRareChance(masteryLevels: number): number {
  const m = Math.max(0, Math.min(5, Math.floor(masteryLevels || 0)));
  return Math.min(0.03, 0.01 + 0.004 * m);
}

// ===========================================================================
// Dock Daily
// ===========================================================================

export interface DailyQuestDef {
  id: DailyQuestId;
  title: string;
  description: string;
  target: number;
  rewardText: string;
  pearls: number;
  bait?: number;
  food?: number;
  lure?: LureId;
  lureCount?: number;
}

export const DAILY_QUEST_LIST: DailyQuestDef[] = [
  {
    id: 'land_fish_3',
    title: 'Morning Haul',
    description: 'Land 3 fish on dives.',
    target: 3,
    rewardText: '+25 pearls, +2 bait',
    pearls: 25,
    bait: 2
  },
  {
    id: 'land_rare_1',
    title: 'A Rare Find',
    description: 'Land a Rare or better fish.',
    target: 1,
    rewardText: '+40 pearls, +1 Glimmer Lure',
    pearls: 40,
    lure: 'glimmer',
    lureCount: 1
  },
  {
    id: 'collect_pearls_25',
    title: 'Pearl Run',
    description: 'Collect 25 pearls on dives.',
    target: 25,
    rewardText: '+30 pearls, +2 fish food',
    pearls: 30,
    food: 2
  },
  {
    id: 'land_fish_6',
    title: 'Busy Tide',
    description: 'Land 6 fish on dives.',
    target: 6,
    rewardText: "+45 pearls, +1 Siren's Charm",
    pearls: 45,
    lure: 'siren',
    lureCount: 1
  }
];

export const DAILY_QUEST_MAP: Record<DailyQuestId, DailyQuestDef> = Object.fromEntries(
  DAILY_QUEST_LIST.map((q) => [q.id, q])
) as Record<DailyQuestId, DailyQuestDef>;

export function formatDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getDateKey(d: Date = new Date()): string {
  return formatDateKey(d);
}

export function hashString(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  }
  return h >>> 0;
}

export function pickDailyQuestId(dateKey: string): DailyQuestId {
  const ids = DAILY_QUEST_LIST.map((q) => q.id);
  return ids[hashString(dateKey) % ids.length];
}

export function createDailyState(dateKey: string = getDateKey()): DailyState {
  return { dateKey, questId: pickDailyQuestId(dateKey), progress: 0, claimed: false };
}

export function getDailyQuest(daily: DailyState): DailyQuestDef {
  return DAILY_QUEST_MAP[daily.questId] ?? DAILY_QUEST_LIST[0];
}

export function isDailyComplete(daily: DailyState): boolean {
  return daily.progress >= getDailyQuest(daily).target;
}

// ===========================================================================
// Weekly Pearl Derby (10 casts, score attack)
// ===========================================================================

export const DERBY_CASTS = 10;

export interface DerbyTierDef {
  tier: 1 | 2 | 3;
  name: string;
  threshold: number;
  pearls: number;
  bait?: number;
  lure?: LureId;
  lureCount?: number;
  rewardText: string;
}

export const DERBY_TIERS: DerbyTierDef[] = [
  { tier: 1, name: 'Bronze', threshold: 120, pearls: 40, bait: 2, rewardText: '40 pearls + 2 bait' },
  { tier: 2, name: 'Silver', threshold: 260, pearls: 120, lure: 'glimmer', lureCount: 1, rewardText: '120 pearls + 1 Glimmer Lure' },
  { tier: 3, name: 'Gold', threshold: 450, pearls: 300, rewardText: '300 pearls + Champion Bobber + title' }
];

export function getDerbyTier(score: number): number {
  let tier = 0;
  for (const t of DERBY_TIERS) {
    if (score >= t.threshold) tier = t.tier;
  }
  return tier;
}

export function getDerbyTierDef(tier: number): DerbyTierDef | null {
  return DERBY_TIERS.find((t) => t.tier === tier) ?? null;
}

/** Local week key = the date of that week's Monday (YYYY-MM-DD). */
export function getWeekKey(d: Date = new Date()): string {
  const day = d.getDay(); // 0 Sun .. 6 Sat
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diff);
  return formatDateKey(monday);
}

export function createDerbyState(weekKey: string = getWeekKey(), bestScore = 0): DerbyState {
  return { weekKey, active: false, castsUsed: 0, score: 0, bestScore, rewardTier: 0, rewarded: false };
}

/** Reset per-week derby progress when the week rolls over; keeps the all-time best. */
export function ensureDerbyWeek(derby: DerbyState | undefined, weekKey: string = getWeekKey()): DerbyState {
  const best = Math.max(0, Number.isFinite(derby?.bestScore) ? (derby as DerbyState).bestScore : 0);
  if (!derby || derby.weekKey !== weekKey) return createDerbyState(weekKey, best);
  return { ...createDerbyState(weekKey, best), ...derby, bestScore: Math.max(best, derby.bestScore || 0) };
}

/** Score a finished dive while the derby is active. */
export function getDerbyDiveScore(result: DiveResult): number {
  return (
    Math.max(0, result.pearlsCollected) +
    Math.max(0, result.bonusPearls) +
    20 * result.catches.length +
    10 * (result.junkCatches?.length ?? 0)
  );
}
