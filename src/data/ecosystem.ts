// Tank Ecosystem & Tank<->Fishing Synergy engine (pure, DOM-free).
//
// IMPORTANT (circular imports): storage.ts imports catalog/tanks/fishing, and
// this module imports catalog/tanks/storage. catalog.ts and achievements.ts
// read fishing's top-level exports while they evaluate, so fishing.ts must NOT
// import this module at runtime. Instead this module registers its
// getTankDiveBonuses implementation into fishing.ts (one-way runtime edge), and
// storage.ts side-effect imports this module so the hook is always wired.
// Never read catalog/tanks/storage bindings at this module's top level: every
// such import is only touched inside function bodies.
import { DECOR_MAP, SPECIES_MAP, THEME_MAP } from './catalog';
import { getTankRoleSummary } from './fishRoles';
import { getAllTankFish } from './tanks';
import { calculateTankPearlRate } from '../storage';
import { registerTankDiveBonusProvider } from './fishing';
import type { DecorKind, SaveState, ZoneId } from '../types';

// ---------------------------------------------------------------------------
// Theme -> Zone biome affinities
// ---------------------------------------------------------------------------

export const THEME_ZONE_AFFINITY: Record<string, ZoneId[]> = {
  lagoon: ['shallow'],
  emerald: ['shallow', 'kelp'],
  sunset: ['shallow', 'shipwreck'],
  kelp_cathedral: ['kelp', 'cathedral'],
  midnight: ['shipwreck', 'trench'],
  coral_court: ['cathedral', 'trench'],
  caldera_glow: ['caldera', 'trench']
};

/** True when the species' home zone is one of the active theme's biome affinities. */
export function isFishAtHomeInTheme(speciesId: string, themeId: string): boolean {
  const sp = SPECIES_MAP[speciesId];
  if (!sp) return false;
  if (!Object.hasOwn(THEME_ZONE_AFFINITY, themeId)) return false;
  return THEME_ZONE_AFFINITY[themeId].includes(sp.zone);
}

// ---------------------------------------------------------------------------
// Bond thresholds (mirror catalog BOND_TIERS: Companion = 72, Beloved = 144)
// ---------------------------------------------------------------------------

/** Bond XP required for the Companion tier (catalog BOND_TIERS tier 2). */
export const COMPANION_BOND_XP = 72;
/** Bond XP required for "Best Friend+" synergy credit (spec threshold 150). */
export const BEST_FRIEND_BOND_XP = 150;

// ---------------------------------------------------------------------------
// Tank Ecosystem Synergies
// ---------------------------------------------------------------------------

export type EcosystemSynergyId =
  | 'schooling'
  | 'biodiverse'
  | 'sheltered'
  | 'deep_resonance'
  | 'bonded_pod'
  | 'biome_mastery';

export interface EcosystemSynergyDef {
  id: EcosystemSynergyId;
  name: string;
  description: string;
  tankPearlBonusPct?: number;
  diveLuck?: number;
  diveXpBonusPct?: number;
  hungerDrainMult?: number;
  bondXpBonusPct?: number;
  divePearlBonusPct?: number;
  diveDepthBonusM?: number;
  tugCooldownMult?: number;
  diveSizeBonus?: number;
}

export const ECOSYSTEM_SYNERGIES: EcosystemSynergyDef[] = [
  {
    id: 'schooling',
    name: 'Schooling Harmony',
    description: 'House 2 fish of the same species in the active tank.',
    tankPearlBonusPct: 12,
    diveLuck: 1
  },
  {
    id: 'biodiverse',
    name: 'Biodiverse Reef',
    description: 'House 3 distinct species in the active tank.',
    tankPearlBonusPct: 15,
    diveXpBonusPct: 10
  },
  {
    id: 'sheltered',
    name: 'Sheltered Sanctuary',
    description: 'Place 2+ decor items (with a shelter piece) and keep 2+ fish at 60+ average hunger.',
    hungerDrainMult: 0.85,
    bondXpBonusPct: 20
  },
  {
    id: 'deep_resonance',
    name: 'Deep Resonance',
    description: 'House 2 Rare or Mythic fish in the active tank.',
    divePearlBonusPct: 10,
    diveDepthBonusM: 6
  },
  {
    id: 'bonded_pod',
    name: 'Bonded Pod',
    description: 'Raise 2 fish to Companion bond (or 1 fish to Best Friend).',
    tankPearlBonusPct: 15,
    tugCooldownMult: 0.88
  },
  {
    id: 'biome_mastery',
    name: 'Biome Sanctuary',
    description: 'House 3 fish that are at home in your active theme.',
    tankPearlBonusPct: 15,
    diveSizeBonus: 0.1
  }
];

export const ECOSYSTEM_SYNERGY_MAP: Record<EcosystemSynergyId, EcosystemSynergyDef> = Object.fromEntries(
  ECOSYSTEM_SYNERGIES.map((s) => [s.id, s])
) as Record<EcosystemSynergyId, EcosystemSynergyDef>;

const SHELTER_KINDS: ReadonlySet<DecorKind> = new Set<DecorKind>([
  'kelp',
  'coral_fan',
  'brain_coral',
  'anemone',
  'driftwood',
  'ruins'
]);

export interface SynergyProgress {
  def: EcosystemSynergyDef;
  active: boolean;
  /** Progress toward the requirement, capped at target. */
  progress: number;
  target: number;
}

export interface SynergyTotals {
  tankPearlBonusPct: number;
  diveLuck: number;
  diveXpBonusPct: number;
  bondXpBonusPct: number;
  divePearlBonusPct: number;
  diveDepthBonusM: number;
  tugCooldownMult: number;
  hungerDrainMult: number;
  diveSizeBonus: number;
}

export interface TankSynergyEvaluation {
  /** Active synergy ids in catalog order. */
  activeIds: EcosystemSynergyId[];
  /** Active synergy definitions in catalog order. */
  active: EcosystemSynergyDef[];
  /** All six synergies with live progress / active state. */
  entries: SynergyProgress[];
  /** Aggregated bonuses from active synergies only. */
  totals: SynergyTotals;
}

interface SynergyRequirement {
  progress: number;
  target: number;
}

function activeTankFish(save: SaveState): SaveState['tankFish'] {
  return Array.isArray(save.tankFish) ? save.tankFish : [];
}

function validPlacedDecor(save: SaveState): string[] {
  const list = Array.isArray(save.activeDecor) ? save.activeDecor : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of list) {
    if (typeof id !== 'string' || !Object.hasOwn(DECOR_MAP, id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function hasShelterDecor(placed: string[]): boolean {
  for (const id of placed) {
    const kind = DECOR_MAP[id]?.kind;
    if (kind && SHELTER_KINDS.has(kind)) return true;
  }
  return false;
}

function avgHunger(fish: SaveState['tankFish']): number {
  if (fish.length === 0) return 0;
  let sum = 0;
  for (const f of fish) {
    const h = typeof f.hunger === 'number' && Number.isFinite(f.hunger) ? Math.max(0, Math.min(100, f.hunger)) : 0;
    sum += h;
  }
  return sum / fish.length;
}

function computeSynergyRequirements(save: SaveState): Record<EcosystemSynergyId, SynergyRequirement> {
  const fish = activeTankFish(save);

  // Species counts across the active tank.
  const speciesCounts = new Map<string, number>();
  for (const f of fish) {
    if (!f || typeof f.speciesId !== 'string') continue;
    speciesCounts.set(f.speciesId, (speciesCounts.get(f.speciesId) ?? 0) + 1);
  }
  let maxSameSpecies = 0;
  for (const count of speciesCounts.values()) {
    if (count > maxSameSpecies) maxSameSpecies = count;
  }
  const distinctSpecies = speciesCounts.size;

  // Sheltered Sanctuary: decor condition + fish/hunger condition.
  const placed = validPlacedDecor(save);
  const decorOk = placed.length >= 2 && hasShelterDecor(placed);
  const hungerOk = fish.length >= 2 && avgHunger(fish) >= 60;

  // Deep Resonance: Rare or Mythic fish in the active tank.
  let rareOrMythic = 0;
  for (const f of fish) {
    const rarity = SPECIES_MAP[f.speciesId]?.rarity;
    if (rarity === 'rare' || rarity === 'mythic') rareOrMythic++;
  }

  // Bonded Pod: across every swimming fish in all unlocked wings.
  const allSwimming = getAllTankFish(save);
  let companionPlus = 0;
  let bestFriendPlus = 0;
  for (const f of allSwimming) {
    const xp = typeof f.xp === 'number' && Number.isFinite(f.xp) ? f.xp : 0;
    if (xp >= COMPANION_BOND_XP) companionPlus++;
    if (xp >= BEST_FRIEND_BOND_XP) bestFriendPlus++;
  }
  const bondedProgress = bestFriendPlus >= 1 ? 2 : Math.min(2, companionPlus);

  // Biome Sanctuary: active-tank fish at home in the active theme.
  const themeId = typeof save.activeTheme === 'string' ? save.activeTheme : 'lagoon';
  let atHome = 0;
  for (const f of fish) {
    if (isFishAtHomeInTheme(f.speciesId, themeId)) atHome++;
  }

  return {
    schooling: { progress: Math.min(2, maxSameSpecies), target: 2 },
    biodiverse: { progress: Math.min(3, distinctSpecies), target: 3 },
    sheltered: { progress: (decorOk ? 1 : 0) + (hungerOk ? 1 : 0), target: 2 },
    deep_resonance: { progress: Math.min(2, rareOrMythic), target: 2 },
    bonded_pod: { progress: bondedProgress, target: 2 },
    biome_mastery: { progress: Math.min(3, atHome), target: 3 }
  };
}

function isRequirementMet(id: EcosystemSynergyId, req: SynergyRequirement): boolean {
  if (id === 'bonded_pod') return req.progress >= 2;
  return req.progress >= req.target;
}

/** Evaluate all six tank synergies: active ids/defs, per-synergy progress, and aggregated totals. */
export function evaluateTankSynergies(save: SaveState): TankSynergyEvaluation {
  const requirements = computeSynergyRequirements(save);
  const entries: SynergyProgress[] = [];
  const activeIds: EcosystemSynergyId[] = [];
  const active: EcosystemSynergyDef[] = [];

  for (const def of ECOSYSTEM_SYNERGIES) {
    const req = requirements[def.id];
    const isActive = isRequirementMet(def.id, req);
    entries.push({ def, active: isActive, progress: req.progress, target: req.target });
    if (isActive) {
      activeIds.push(def.id);
      active.push(def);
    }
  }

  const totals: SynergyTotals = {
    tankPearlBonusPct: 0,
    diveLuck: 0,
    diveXpBonusPct: 0,
    bondXpBonusPct: 0,
    divePearlBonusPct: 0,
    diveDepthBonusM: 0,
    tugCooldownMult: 1,
    hungerDrainMult: 1,
    diveSizeBonus: 0
  };
  for (const def of active) {
    totals.tankPearlBonusPct += def.tankPearlBonusPct ?? 0;
    totals.diveLuck += def.diveLuck ?? 0;
    totals.diveXpBonusPct += def.diveXpBonusPct ?? 0;
    totals.bondXpBonusPct += def.bondXpBonusPct ?? 0;
    totals.divePearlBonusPct += def.divePearlBonusPct ?? 0;
    totals.diveDepthBonusM += def.diveDepthBonusM ?? 0;
    totals.tugCooldownMult *= def.tugCooldownMult ?? 1;
    totals.hungerDrainMult *= def.hungerDrainMult ?? 1;
    totals.diveSizeBonus += def.diveSizeBonus ?? 0;
  }

  return { activeIds, active, entries, totals };
}

// ---------------------------------------------------------------------------
// Bonded Crew Skill Bonus
// ---------------------------------------------------------------------------

export const TANK_SKILL_BONUS_PER_FISH = 3;
export const TANK_SKILL_BONUS_CAP = 30;

/** +3 effective Angler Skill per Companion+ fish across all swimming tank fish, capped at +30. */
export function getTankSkillBonus(save: SaveState): number {
  let bonded = 0;
  for (const f of getAllTankFish(save)) {
    const xp = typeof f.xp === 'number' && Number.isFinite(f.xp) ? f.xp : 0;
    if (xp >= COMPANION_BOND_XP) bonded++;
  }
  return Math.min(TANK_SKILL_BONUS_CAP, bonded * TANK_SKILL_BONUS_PER_FISH);
}

// ---------------------------------------------------------------------------
// Water Clarity
// ---------------------------------------------------------------------------

export const WATER_QUALITY_MIN = 40;
export const WATER_QUALITY_MAX = 100;
export const WATER_SPARKLING_THRESHOLD = 80;
export const WATER_CLEAN_SUGGEST_THRESHOLD = 85;
export const WATER_DRAIN_PER_SEC = 0.055;

function clampWaterQuality(value: number): number {
  return Math.max(WATER_QUALITY_MIN, Math.min(WATER_QUALITY_MAX, value));
}

/** Current water quality clamped to [40, 100]; missing/invalid values default to 100. */
function readWaterQuality(save: Pick<SaveState, 'waterQuality'>): number {
  const raw = save.waterQuality;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return WATER_QUALITY_MAX;
  return clampWaterQuality(raw);
}

export type WaterClarityTier = 'sparkling' | 'clear' | 'cloudy';

/**
 * Clarity tier from the raw (unrounded) water quality, using the same thresholds as
 * getWaterClarityMultiplier. Never pass a pre-rounded percentage here: raw 79.6 is Clear
 * (display "80% · Clear"), not Sparkling, until raw reaches 80.
 */
export function getWaterClarityTier(waterQuality: number): WaterClarityTier {
  const q =
    typeof waterQuality === 'number' && Number.isFinite(waterQuality) ? waterQuality : WATER_QUALITY_MAX;
  if (q >= WATER_SPARKLING_THRESHOLD) return 'sparkling';
  if (q >= 60) return 'clear';
  return 'cloudy';
}

const WATER_CLARITY_LABEL: Record<WaterClarityTier, string> = {
  sparkling: 'Sparkling',
  clear: 'Clear',
  cloudy: 'Cloudy'
};

/**
 * Display text for the tank's water clarity. The tier comes from the raw value so the
 * label always agrees with getWaterClarityMultiplier; only the percentage is rounded
 * (e.g. raw 79.6 -> "80% · Clear", raw 80.0 -> "80% · Sparkling").
 */
export function formatWaterClarity(waterQuality: number): {
  percent: number;
  tier: WaterClarityTier;
  label: string;
  text: string;
} {
  const raw =
    typeof waterQuality === 'number' && Number.isFinite(waterQuality) ? waterQuality : WATER_QUALITY_MAX;
  const clamped = Math.max(WATER_QUALITY_MIN, Math.min(WATER_QUALITY_MAX, raw));
  const tier = getWaterClarityTier(clamped);
  const label = WATER_CLARITY_LABEL[tier];
  const percent = Math.round(clamped);
  return { percent, tier, label, text: `${percent}% · ${label}` };
}

/** Pearl multiplier from water clarity: 1.15 Sparkling (>=80), 1.0 Clear (60-79), 0.85 Cloudy (<60). */
export function getWaterClarityMultiplier(waterQuality: number): number {
  const tier = getWaterClarityTier(waterQuality);
  if (tier === 'sparkling') return 1.15;
  if (tier === 'clear') return 1;
  return 0.85;
}

/**
 * Drain water quality by WATER_DRAIN_PER_SEC * dtSec (halved while a Cleaner Shrimp
 * companion is active). Mutates and returns save.waterQuality clamped to [40, 100].
 */
export function drainWaterQuality(save: SaveState, dtSec: number): number {
  const current = readWaterQuality(save);
  const dt = typeof dtSec === 'number' && Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
  if (dt === 0) {
    save.waterQuality = current;
    return current;
  }
  const hasCleaner = Array.isArray(save.activeCompanions) && save.activeCompanions.includes('cleaner_shrimp');
  const roleDrainMult = getTankRoleSummary(save).waterDrainMult;
  const drain = WATER_DRAIN_PER_SEC * dt * (hasCleaner ? 0.5 : 1) * roleDrainMult;
  const next = clampWaterQuality(current - drain);
  save.waterQuality = next;
  return next;
}

/** Add `amount` to water quality, clamped to [40, 100]. Mutates and returns the new value. */
export function restoreWaterQuality(save: SaveState, amount: number): number {
  const current = readWaterQuality(save);
  const delta = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  const next = clampWaterQuality(current + delta);
  save.waterQuality = next;
  return next;
}

// ---------------------------------------------------------------------------
// Ocean Breeze Buff (Fishing -> Tank)
// ---------------------------------------------------------------------------

export const OCEAN_BREEZE_DURATION_MS = 5 * 60 * 1000;
export const OCEAN_BREEZE_PEARL_MULT = 1.25;
export const OCEAN_BREEZE_BOND_XP_MULT = 1.5;

export function isOceanBreezeActive(
  save: Pick<SaveState, 'oceanBreezeUntil'>,
  now: number = Date.now()
): boolean {
  const until = save.oceanBreezeUntil;
  return typeof until === 'number' && Number.isFinite(until) && Number.isFinite(now) && until > now;
}

export function getOceanBreezeRemainingSec(
  save: Pick<SaveState, 'oceanBreezeUntil'>,
  now: number = Date.now()
): number {
  const until = save.oceanBreezeUntil;
  if (typeof until !== 'number' || !Number.isFinite(until) || !Number.isFinite(now)) return 0;
  return Math.max(0, (until - now) / 1000);
}

/** Start (or refresh) the 5-minute Ocean Breeze buff from now. */
export function activateOceanBreeze(save: SaveState, now: number = Date.now()): void {
  const base = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  save.oceanBreezeUntil = base + OCEAN_BREEZE_DURATION_MS;
}

// ---------------------------------------------------------------------------
// Tide Blessing Charge (Tank -> Next Dive)
// ---------------------------------------------------------------------------

export const TANK_CHARGE_MAX = 100;

function readTankCharge(save: Pick<SaveState, 'tankCharge'>): number {
  const raw = save.tankCharge;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(TANK_CHARGE_MAX, raw));
}

/**
 * Add charge toward the next Tide Blessing. Mutates save.tankCharge and reports
 * whether this call crossed the ready threshold for the first time.
 */
export function addTankCharge(
  save: SaveState,
  amount: number
): { charge: number; justBecameReady: boolean } {
  const before = readTankCharge(save);
  const delta = typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? amount : 0;
  const charge = Math.max(0, Math.min(TANK_CHARGE_MAX, before + delta));
  save.tankCharge = charge;
  return { charge, justBecameReady: before < TANK_CHARGE_MAX && charge >= TANK_CHARGE_MAX };
}

export function isTideBlessingReady(save: Pick<SaveState, 'tankCharge'>): boolean {
  const raw = save.tankCharge;
  return typeof raw === 'number' && raw >= TANK_CHARGE_MAX;
}

/** Spend a full Tide Blessing charge. Returns true (and resets charge to 0) only when ready. */
export function consumeTideBlessing(save: SaveState): boolean {
  if (!isTideBlessingReady(save)) return false;
  save.tankCharge = 0;
  return true;
}

// ---------------------------------------------------------------------------
// Tank Harmony Score (0..100)
// ---------------------------------------------------------------------------

export const HARMONY_STAMINA_REGEN_THRESHOLD = 70;
export const HARMONY_STAMINA_REGEN_MULT = 1.25;

/**
 * Weighted integer harmony score (0..100):
 *  - water clarity: 0..35 (linear from 40..100 quality)
 *  - active-tank average hunger: 0..25 (linear from 0..100 hunger)
 *  - active synergies: 0..25 (scaled by active count / 6, capped at 25)
 *  - placed decor (up to 9: 3 each) + active companions (up to 6: 3 each): 0..15
 */
export function getTankHarmonyScore(save: SaveState): number {
  const quality = readWaterQuality(save);
  const clarityScore = Math.round(
    ((quality - WATER_QUALITY_MIN) / (WATER_QUALITY_MAX - WATER_QUALITY_MIN)) * 35
  );

  const fish = activeTankFish(save);
  const hungerScore = fish.length > 0 ? Math.round((avgHunger(fish) / 100) * 25) : 0;

  const evaluation = evaluateTankSynergies(save);
  const synergyScore = Math.min(
    25,
    Math.round((evaluation.activeIds.length / ECOSYSTEM_SYNERGIES.length) * 25)
  );

  const decorCount = validPlacedDecor(save).length;
  const decorScore = Math.min(9, decorCount * 3);
  const companionSet = new Set(
    (Array.isArray(save.activeCompanions) ? save.activeCompanions : []).filter(
      (id): id is NonNullable<typeof id> => typeof id === 'string' && id.length > 0
    )
  );
  const companionScore = Math.min(6, companionSet.size * 3);

  const total = clarityScore + hungerScore + synergyScore + decorScore + companionScore;
  return Math.max(0, Math.min(100, Math.round(total)));
}

/** 1.25x stamina regen while the tank is in high harmony (score >= 70), else 1x. */
export function getHarmonyStaminaRegenMult(save: SaveState): number {
  return getTankHarmonyScore(save) >= HARMONY_STAMINA_REGEN_THRESHOLD ? HARMONY_STAMINA_REGEN_MULT : 1;
}

// ---------------------------------------------------------------------------
// Tank -> Dive Bonus Aggregator
// ---------------------------------------------------------------------------

export interface TankDiveBonuses {
  effectiveSkill: number;
  luckLevels: number;
  depthBonusMeters: number;
  pearlMult: number;
  xpMult: number;
  tugCooldownMult: number;
  poolBonus: number;
  sizeBonus: number;
  hazardRadiusMult: number;
  steadyDurationBonus: number;
  blessedCast: boolean;
  activeSynergies: EcosystemSynergyId[];
  summaryTags: string[];
}

/**
 * All one-cast dive bonuses granted by the player's tank: Bonded Crew skill,
 * active ecosystem synergies and (when charged) the Tide Blessing. Returns
 * completely neutral values on a fresh save.
 */
export function getTankDiveBonuses(save: SaveState): TankDiveBonuses {
  const evaluation = evaluateTankSynergies(save);
  const totals = evaluation.totals;
  const role = getTankRoleSummary(save);

  const effectiveSkill = getTankSkillBonus(save);
  let luckLevels = totals.diveLuck;
  const depthBonusMeters = totals.diveDepthBonusM;
  let pearlMult = 1 + totals.divePearlBonusPct / 100;
  let xpMult = 1 + totals.diveXpBonusPct / 100;
  const tugCooldownMult = totals.tugCooldownMult;
  let poolBonus = 0;
  let sizeBonus = totals.diveSizeBonus;

  const blessedCast = isTideBlessingReady(save);
  if (blessedCast) {
    pearlMult *= 1.25;
    xpMult *= 1.25;
    luckLevels += 1;
    poolBonus += 1;
    sizeBonus += 0.15;
  }

  // Specialist Reef roles (Tide Muse / Reef Sentinel / Balanced Reef).
  pearlMult *= role.divePearlMult;
  xpMult *= role.diveXpMult;

  const summaryTags: string[] = [];
  if (effectiveSkill > 0) summaryTags.push(`+${effectiveSkill} Skill`);
  if (luckLevels > 0) summaryTags.push(`+${luckLevels} Luck`);
  if (depthBonusMeters > 0) summaryTags.push(`+${depthBonusMeters}m Depth`);
  if (pearlMult > 1.0001) summaryTags.push(`+${Math.round((pearlMult - 1) * 100)}% Dive Pearls`);
  if (xpMult > 1.0001) summaryTags.push(`+${Math.round((xpMult - 1) * 100)}% Dive XP`);
  if (tugCooldownMult < 1) summaryTags.push(`-${Math.round((1 - tugCooldownMult) * 100)}% Tug CD`);
  if (poolBonus > 0) summaryTags.push(`+${poolBonus} Pool`);
  if (sizeBonus > 0.0001) summaryTags.push(`+${Math.round(sizeBonus * 100)}% Fish Size`);
  if (blessedCast) summaryTags.push('Blessed Cast');
  for (const tag of role.summaryTags) summaryTags.push(tag);

  return {
    effectiveSkill,
    luckLevels,
    depthBonusMeters,
    pearlMult,
    xpMult,
    tugCooldownMult,
    poolBonus,
    sizeBonus,
    hazardRadiusMult: role.hazardRadiusMult,
    steadyDurationBonus: role.steadyDurationBonus,
    blessedCast,
    activeSynergies: [...evaluation.activeIds],
    summaryTags
  };
}

// ---------------------------------------------------------------------------
// Effective Tank Pearl & Bond Multipliers
// ---------------------------------------------------------------------------

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** Bond XP multiplier: Sheltered Sanctuary (1.2x) * Shoal Mentor (1.15x) * Ocean Breeze (1.5x when active). */
export function getEcosystemBondMultiplier(save: SaveState, now: number = Date.now()): number {
  const evaluation = evaluateTankSynergies(save);
  const synergyMult = 1 + evaluation.totals.bondXpBonusPct / 100;
  const breezeMult = isOceanBreezeActive(save, now) ? OCEAN_BREEZE_BOND_XP_MULT : 1;
  const roleMult = getTankRoleSummary(save).bondXpMult;
  return round6(synergyMult * breezeMult * roleMult);
}

/** Hunger drain multiplier: 0.85x while Sheltered Sanctuary is active, else 1x. */
export function getEcosystemHungerDrainMult(save: SaveState): number {
  return evaluateTankSynergies(save).totals.hungerDrainMult;
}

/** Share of active-tank fish that are at home in the active theme, as a 0..15 percentage bonus. */
function getAtHomeBonusPct(save: SaveState): number {
  const fish = activeTankFish(save);
  if (fish.length < 2) return 0;
  const themeId = typeof save.activeTheme === 'string' ? save.activeTheme : 'lagoon';
  let atHome = 0;
  for (const f of fish) {
    if (isFishAtHomeInTheme(f.speciesId, themeId)) atHome++;
  }
  return 15 * (atHome / fish.length);
}

/**
 * Effective tank pearl multiplier:
 *  (1 + (active synergy tank pearl % + at-home share %) / 100)
 *  * water clarity multiplier * Ocean Breeze (1.25x when active).
 */
export function getEcosystemPearlMultiplier(save: SaveState, now: number = Date.now()): number {
  const evaluation = evaluateTankSynergies(save);
  const rolePct = getTankRoleSummary(save).tankPearlBonusPct;
  const synergyPct = evaluation.totals.tankPearlBonusPct + getAtHomeBonusPct(save) + rolePct;
  const synergyMult = 1 + synergyPct / 100;
  const clarityMult = getWaterClarityMultiplier(readWaterQuality(save));
  const breezeMult = isOceanBreezeActive(save, now) ? OCEAN_BREEZE_PEARL_MULT : 1;
  return round6(synergyMult * clarityMult * breezeMult);
}

/** calculateTankPearlRate (unchanged) scaled by the ecosystem multiplier, rounded to 0.1. */
export function calculateEffectiveTankPearlRate(save: SaveState, now: number = Date.now()): number {
  return Math.round(calculateTankPearlRate(save) * getEcosystemPearlMultiplier(save, now) * 10) / 10;
}

// ---------------------------------------------------------------------------
// Next Synergy Hint
// ---------------------------------------------------------------------------

function buildSynergyHint(save: SaveState, entry: SynergyProgress): string {
  const id = entry.def.id;
  const gap = Math.max(1, entry.target - entry.progress);
  const fish = activeTankFish(save);

  switch (id) {
    case 'schooling': {
      const counts = new Map<string, number>();
      for (const f of fish) counts.set(f.speciesId, (counts.get(f.speciesId) ?? 0) + 1);
      let topId = '';
      let topCount = 0;
      for (const [speciesId, count] of counts) {
        if (count > topCount) {
          topId = speciesId;
          topCount = count;
        }
      }
      if (topCount === 1 && topId) {
        const name = SPECIES_MAP[topId]?.name ?? 'fish';
        return `Add another ${name} to complete Schooling Harmony.`;
      }
      return 'House 2 fish of the same species to complete Schooling Harmony.';
    }
    case 'biodiverse':
      return `Add ${gap} more distinct species to complete Biodiverse Reef.`;
    case 'sheltered': {
      const placed = validPlacedDecor(save);
      const decorOk = placed.length >= 2 && hasShelterDecor(placed);
      const hungerOk = fish.length >= 2 && avgHunger(fish) >= 60;
      if (!decorOk && !hungerOk) {
        return 'Place shelter decor (kelp, coral or driftwood) and keep 2 fish well-fed for Sheltered Sanctuary.';
      }
      if (!decorOk) return 'Place 2 decor items including a shelter piece for Sheltered Sanctuary.';
      if (!hungerOk) return 'Keep 2 fish in the tank at 60+ average hunger for Sheltered Sanctuary.';
      return 'Keep your fish well-fed for Sheltered Sanctuary.';
    }
    case 'deep_resonance':
      return `Add ${gap} more Rare or Mythic fish to complete Deep Resonance.`;
    case 'bonded_pod':
      return entry.progress === 1
        ? 'Raise 1 more fish to Companion bond (or 1 fish to Best Friend) to complete Bonded Pod.'
        : 'Raise 2 fish to Companion bond (or 1 fish to Best Friend) to complete Bonded Pod.';
    case 'biome_mastery': {
      const themeName = THEME_MAP[save.activeTheme]?.name ?? 'active theme';
      return `House ${gap} more fish at home in ${themeName} to complete Biome Sanctuary.`;
    }
    default:
      return '';
  }
}

/**
 * Concise one-line tip for the easiest next unmet synergy (smallest remaining
 * progress gap, ties broken by catalog order), or null when all six are active.
 */
export function getNextSynergyHint(save: SaveState): string | null {
  const evaluation = evaluateTankSynergies(save);
  let best: SynergyProgress | null = null;
  let bestGap = Infinity;
  for (const entry of evaluation.entries) {
    if (entry.active) continue;
    const gap = Math.max(0, entry.target - entry.progress);
    if (gap < bestGap) {
      best = entry;
      bestGap = gap;
    }
  }
  if (!best) return null;
  return buildSynergyHint(save, best);
}

// Ensure this module is retained for its registration side effect and wire
// the tank->dive provider into fishing.ts once fishing is fully evaluated.
registerTankDiveBonusProvider(getTankDiveBonuses);
