import { SPECIES_MAP } from './catalog';
import type { CompanionId, FishInstance, FishTrait, SaveState } from '../types';

// ---------------------------------------------------------------------------
// Aquarium Companions (Drop 5)
// ---------------------------------------------------------------------------

export interface CompanionDef {
  id: CompanionId;
  name: string;
  icon: string;
  layer: 'sand' | 'deep';
  cost: number;
  requiredLevel: number;
  primaryColor: string;
  secondaryColor: string;
  description: string;
  bonusLabel: string;
  autoCollectSec?: number;
  hungerDrainMult?: number;
  pearlBonusPct?: number;
}

export const COMPANIONS: CompanionDef[] = [
  {
    id: 'hermit_crab',
    name: 'Harbor Hermit Crab',
    icon: '🦀',
    layer: 'sand',
    cost: 280,
    requiredLevel: 4,
    primaryColor: '#ff7d57',
    secondaryColor: '#ffe0b5',
    autoCollectSec: 4.5,
    bonusLabel: 'Auto-collects orbs',
    description: 'Scuttles across the sandbed and scoops up resting pearl orbs for you.'
  },
  {
    id: 'cleaner_shrimp',
    name: 'Reef Cleaner Shrimp',
    icon: '🦐',
    layer: 'sand',
    cost: 520,
    requiredLevel: 9,
    primaryColor: '#ff6b8b',
    secondaryColor: '#ffffff',
    hungerDrainMult: 0.78,
    bonusLabel: '-22% hunger drain',
    description: 'Keeps fish spotless and calm, slowing both live and offline hunger drain by 22%.'
  },
  {
    id: 'sun_starfish',
    name: 'Sunbeam Starfish',
    icon: '★',
    layer: 'sand',
    cost: 880,
    requiredLevel: 15,
    primaryColor: '#ffb74d',
    secondaryColor: '#fff1a8',
    pearlBonusPct: 8,
    bonusLabel: '+8% tank pearls',
    description: 'Radiates cozy reef warmth from the sandbed, boosting all tank pearl rates by 8%.'
  },
  {
    id: 'whale_calf',
    name: 'Deepwater Whale Calf',
    icon: '🐋',
    layer: 'deep',
    cost: 1650,
    requiredLevel: 24,
    primaryColor: '#3a7ca5',
    secondaryColor: '#9be7ff',
    pearlBonusPct: 12,
    bonusLabel: '+12% tank pearls',
    description: 'A gentle whale calf that glides through the deep backdrop, boosting all tank pearls by 12%.'
  }
];

export const COMPANION_MAP: Record<CompanionId, CompanionDef> = Object.fromEntries(
  COMPANIONS.map((c) => [c.id, c])
) as Record<CompanionId, CompanionDef>;

export function isCompanionId(v: unknown): v is CompanionId {
  return typeof v === 'string' && Object.hasOwn(COMPANION_MAP, v);
}

/** Valid, de-duplicated active companions in their original order. */
function uniqueActiveCompanions(active: CompanionId[] | undefined): CompanionDef[] {
  if (!Array.isArray(active) || active.length === 0) return [];
  const seen = new Set<CompanionId>();
  const out: CompanionDef[] = [];
  for (const id of active) {
    if (!isCompanionId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(COMPANION_MAP[id]);
  }
  return out;
}

/** Multiplier on hunger drain from active companions, clamped to >= 0.5 (1 when none). */
export function getCompanionHungerDrainMult(active: CompanionId[] | undefined): number {
  let mult = 1;
  for (const def of uniqueActiveCompanions(active)) {
    mult *= def.hungerDrainMult ?? 1;
  }
  return Math.max(0.5, mult);
}

/** Multiplier on tank pearl rate from active companions (1 when none). */
export function getCompanionPearlMultiplier(active: CompanionId[] | undefined): number {
  let bonusPct = 0;
  for (const def of uniqueActiveCompanions(active)) {
    bonusPct += def.pearlBonusPct ?? 0;
  }
  return 1 + bonusPct / 100;
}

/** Shortest auto-collect interval among active companions, or null when none auto-collect. */
export function getAutoCollectIntervalSec(active: CompanionId[] | undefined): number | null {
  let min: number | null = null;
  for (const def of uniqueActiveCompanions(active)) {
    const sec = def.autoCollectSec;
    if (typeof sec === 'number' && Number.isFinite(sec) && (min === null || sec < min)) min = sec;
  }
  return min;
}

/** Buy an unowned companion (auto-activates), or toggle an owned one between active and resting. */
export function buyOrToggleCompanion(
  save: SaveState,
  id: CompanionId
): 'bought' | 'activated' | 'rested' | null {
  if (!isCompanionId(id)) return null;
  const def = COMPANION_MAP[id];
  if (!def) return null;
  if (!Array.isArray(save.ownedCompanions)) save.ownedCompanions = [];
  if (!Array.isArray(save.activeCompanions)) save.activeCompanions = [];
  const owned = save.ownedCompanions;
  const active = save.activeCompanions;

  if (!owned.includes(id)) {
    if (save.level < def.requiredLevel || save.pearls < def.cost) return null;
    save.pearls -= def.cost;
    owned.push(id);
    if (!active.includes(id)) active.push(id);
    return 'bought';
  }

  if (active.includes(id)) {
    save.activeCompanions = active.filter((c) => c !== id);
    return 'rested';
  }

  active.push(id);
  return 'activated';
}

// ---------------------------------------------------------------------------
// Fish Personalities (Drop 5)
// ---------------------------------------------------------------------------

export interface FishTraitDef {
  id: FishTrait;
  label: string;
  icon: string;
  description: string;
}

export const FISH_TRAITS: readonly FishTraitDef[] = [
  { id: 'curious', label: 'Curious', icon: '✦', description: 'Greets taps on the glass & spots food quickly.' },
  { id: 'playful', label: 'Playful', icon: '≈', description: 'Schools eagerly with buddies & loves lively spins.' },
  { id: 'shy', label: 'Shy', icon: '❀', description: 'Peeks softly near kelp, coral & driftwood arches.' },
  { id: 'chill', label: 'Chill', icon: '☾', description: 'Glides calmly through the tank in unhurried arcs.' }
];

export const TRAIT_MAP: Record<FishTrait, FishTraitDef> = Object.fromEntries(
  FISH_TRAITS.map((t) => [t.id, t])
) as Record<FishTrait, FishTraitDef>;

export function isFishTrait(v: unknown): v is FishTrait {
  return typeof v === 'string' && Object.hasOwn(TRAIT_MAP, v);
}

const TRAIT_ORDER: readonly FishTrait[] = ['curious', 'playful', 'shy', 'chill'];

function traitWeightsForShape(shape: string | undefined): Record<FishTrait, number> {
  if (shape === 'seahorse' || shape === 'octopus' || shape === 'turtle') {
    return { curious: 15, playful: 15, shy: 35, chill: 35 };
  }
  if (shape === 'sleek' || shape === 'round') {
    return { curious: 35, playful: 35, shy: 15, chill: 15 };
  }
  return { curious: 25, playful: 25, shy: 25, chill: 25 };
}

/** Roll a personality for a newly created fish, nudged by its species body shape. */
export function rollFishTrait(speciesId: string, rng: () => number = Math.random): FishTrait {
  const weights = traitWeightsForShape(SPECIES_MAP[speciesId]?.shape);
  const total = TRAIT_ORDER.reduce((sum, t) => sum + weights[t], 0);
  const roll = rng();
  const r = typeof roll === 'number' && Number.isFinite(roll) ? Math.max(0, Math.min(0.999999, roll)) : 0;
  let ticket = r * total;
  for (const t of TRAIT_ORDER) {
    ticket -= weights[t];
    if (ticket < 0) return t;
  }
  return TRAIT_ORDER[TRAIT_ORDER.length - 1];
}

/** Avalanched 32-bit hash (FNV-1a mix + murmur3 finalizer) for stable legacy traits. */
function hashTraitSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Personality for a fish: its stored trait when valid, otherwise a stable
 * deterministic trait derived from species + uid (so legacy fish never flicker).
 */
export function getFishTrait(fish: Pick<FishInstance, 'uid' | 'speciesId' | 'trait'>): FishTrait {
  if (isFishTrait(fish.trait)) return fish.trait;
  const seed = hashTraitSeed(`${fish.speciesId}:${fish.uid}`);
  return TRAIT_ORDER[seed % TRAIT_ORDER.length];
}
