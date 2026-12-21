// Dynamic Weather, Tides & Expeditions (Drop 6): Charted Expeditions.
// Fish stored in the warehouse can be sent out on timed routes for pearls,
// XP, Festival Tokens, lures, junk salvage and one-off dyes.
import { SPECIES_MAP, getBondTier } from './catalog';
import { rollJunk } from './fishing';
import { DYE_LIST } from './customization';
import type { DyeId } from './customization';
import type {
  ExpeditionRouteId,
  ExpeditionSlot,
  FishInstance,
  LureId,
  Rarity,
  SaveState,
  ZoneId
} from '../types';

export const MAX_EXPEDITIONS = 2;
export const EXPEDITION_FISH_XP = 18;

export interface ExpeditionRouteDef {
  id: ExpeditionRouteId;
  name: string;
  icon: string;
  durationMin: number;
  durationMs: number;
  preferredZones: ZoneId[];
  requiredLevel: number;
  basePearls: number;
  baseXp: number;
  baseTokens: number;
  lurePool: LureId[];
  dyeChance: number;
  junkCount: number;
  description: string;
}

export const EXPEDITION_ROUTES: ExpeditionRouteDef[] = [
  {
    id: 'reef_patrol',
    name: 'Reef Drift',
    icon: '🧭',
    durationMin: 15,
    durationMs: 15 * 60000,
    preferredZones: ['shallow', 'kelp'],
    requiredLevel: 3,
    basePearls: 35,
    baseXp: 40,
    baseTokens: 2,
    lurePool: ['glimmer', 'siren'],
    dyeChance: 0.18,
    junkCount: 1,
    description: 'A breezy scouting loop around the reef shelves.'
  },
  {
    id: 'wreck_salvage',
    name: 'Wreckage Run',
    icon: '⚓',
    durationMin: 45,
    durationMs: 45 * 60000,
    preferredZones: ['kelp', 'shipwreck'],
    requiredLevel: 10,
    basePearls: 95,
    baseXp: 95,
    baseTokens: 3,
    lurePool: ['deep', 'pearl'],
    dyeChance: 0.3,
    junkCount: 2,
    description: 'Sifts sunken hulls for salvaged relics and spare tackle.'
  },
  {
    id: 'trench_survey',
    name: 'Abyssal Survey',
    icon: '🔦',
    durationMin: 120,
    durationMs: 120 * 60000,
    preferredZones: ['shipwreck', 'trench', 'cathedral'],
    requiredLevel: 22,
    basePearls: 240,
    baseXp: 210,
    baseTokens: 4,
    lurePool: ['leviathan_bait', 'pearl', 'siren'],
    dyeChance: 0.45,
    junkCount: 2,
    description: 'Maps glowing trench ridges for rare lures and pigments.'
  },
  {
    id: 'caldera_chart',
    name: 'Caldera Charting',
    icon: '🌋',
    durationMin: 240,
    durationMs: 240 * 60000,
    preferredZones: ['cathedral', 'caldera'],
    requiredLevel: 35,
    basePearls: 520,
    baseXp: 420,
    baseTokens: 5,
    lurePool: ['feast_chum', 'leviathan_bait'],
    dyeChance: 0.65,
    junkCount: 3,
    description: 'Surveys deep volcanic vents for high-yield treasure and dyes.'
  }
];

export const EXPEDITION_ROUTE_MAP: Record<ExpeditionRouteId, ExpeditionRouteDef> = Object.fromEntries(
  EXPEDITION_ROUTES.map((r) => [r.id, r])
) as Record<ExpeditionRouteId, ExpeditionRouteDef>;

export function isExpeditionRouteId(v: unknown): v is ExpeditionRouteId {
  return typeof v === 'string' && Object.hasOwn(EXPEDITION_ROUTE_MAP, v);
}

export function isFishOnExpedition(save: Pick<SaveState, 'expeditions'>, uid: string): boolean {
  return (save.expeditions ?? []).some((e) => e.fishUid === uid);
}

/** Stored fish that are not currently away on an expedition. */
export function getAvailableExpeditionFish(save: Pick<SaveState, 'storedFish' | 'expeditions'>): FishInstance[] {
  return (save.storedFish ?? []).filter((f) => !isFishOnExpedition(save, f.uid));
}

export function hasBiomeAffinity(route: ExpeditionRouteDef, speciesId: string): boolean {
  const sp = SPECIES_MAP[speciesId];
  return !!sp && route.preferredZones.includes(sp.zone);
}

export function isExpeditionReady(exp: ExpeditionSlot, now: number = Date.now()): boolean {
  return now >= exp.endsAt;
}

export function countReadyExpeditions(save: Pick<SaveState, 'expeditions'>, now: number = Date.now()): number {
  return (save.expeditions ?? []).filter((e) => isExpeditionReady(e, now)).length;
}

let expeditionSeq = 0;

function nextExpeditionId(now: number): string {
  expeditionSeq += 1;
  return `exp_${now.toString(36)}_${expeditionSeq.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function startExpedition(
  save: SaveState,
  routeId: ExpeditionRouteId,
  fishUid: string,
  now: number = Date.now(),
  createId?: () => string
): ExpeditionSlot | null {
  if (!isExpeditionRouteId(routeId)) return null;
  const route = EXPEDITION_ROUTE_MAP[routeId];
  if (!route) return null;
  if (!Array.isArray(save.expeditions)) save.expeditions = [];
  if (save.expeditions.length >= MAX_EXPEDITIONS) return null;
  if (save.level < route.requiredLevel) return null;
  if (!(save.storedFish ?? []).some((f) => f.uid === fishUid)) return null;
  if (isFishOnExpedition(save, fishUid)) return null;

  const id = createId ? createId() : nextExpeditionId(now);
  if (typeof id !== 'string' || !id) return null;
  const slot: ExpeditionSlot = {
    id,
    routeId,
    fishUid,
    startedAt: now,
    endsAt: now + route.durationMs
  };
  save.expeditions.push(slot);
  return slot;
}

export function cancelExpedition(
  save: SaveState,
  expId: string,
  now: number = Date.now()
): boolean {
  if (!Array.isArray(save.expeditions)) return false;
  const idx = save.expeditions.findIndex((e) => e.id === expId);
  if (idx < 0) return false;
  if (isExpeditionReady(save.expeditions[idx], now)) return false;
  save.expeditions.splice(idx, 1);
  return true;
}

export interface ExpeditionClaimResult {
  routeName: string;
  fishName: string;
  affinity: boolean;
  pearls: number;
  xp: number;
  tokens: number;
  lureId: LureId;
  lureCount: number;
  junkIds: string[];
  unlockedDyeId?: DyeId;
  bondTierUp?: string;
  fishXpGain: number;
}

const RARITY_EXPEDITION_MULT: Record<Rarity, number> = {
  common: 1,
  uncommon: 1.15,
  rare: 1.35,
  mythic: 1.6
};

/**
 * Claim a finished expedition. Credits pearls, tokens, lures, junk and dyes to the save
 * and adds fish XP. Does NOT touch save.xp: the caller must grant player XP itself.
 */
export function claimExpedition(
  save: SaveState,
  expId: string,
  now: number = Date.now(),
  rng: () => number = Math.random
): ExpeditionClaimResult | null {
  const list = save.expeditions ?? [];
  const idx = list.findIndex((e) => e.id === expId);
  if (idx < 0) return null;
  const slot = list[idx];
  if (now < slot.endsAt) return null;

  const route = EXPEDITION_ROUTE_MAP[slot.routeId];
  const fish = (save.storedFish ?? []).find((f) => f.uid === slot.fishUid);
  if (!route || !fish) {
    list.splice(idx, 1);
    save.expeditions = list;
    return null;
  }

  const sp = SPECIES_MAP[fish.speciesId];
  const affinity = hasBiomeAffinity(route, fish.speciesId);
  const rarityMult = sp ? RARITY_EXPEDITION_MULT[sp.rarity] ?? 1 : 1;
  const affinityMult = affinity ? 1.4 : 1;
  let pearls = Math.round(route.basePearls * rarityMult * affinityMult);
  const xp = Math.round(route.baseXp * rarityMult * affinityMult);
  const tokens = route.baseTokens + (affinity ? 1 : 0);

  // Lure reward
  const lureLen = route.lurePool.length;
  const lureId = route.lurePool[Math.max(0, Math.min(lureLen - 1, Math.floor(rng() * lureLen)))];
  const lureCount = affinity ? 2 : 1;
  if (!save.lures || typeof save.lures !== 'object') save.lures = {} as Record<LureId, number>;
  save.lures[lureId] = (save.lures[lureId] ?? 0) + lureCount;

  // Junk salvage
  if (!save.junkCaught || typeof save.junkCaught !== 'object') save.junkCaught = {};
  const junkIds: string[] = [];
  for (let i = 0; i < route.junkCount; i++) {
    const junk = rollJunk(rng);
    junkIds.push(junk.id);
    save.junkCaught[junk.id] = (save.junkCaught[junk.id] ?? 0) + 1;
    save.stats.junkLanded = (save.stats.junkLanded ?? 0) + 1;
  }

  // Dye roll (duplicate protection: all dyes owned pays 45 bonus pearls instead)
  let unlockedDyeId: DyeId | undefined;
  if (rng() < route.dyeChance + (affinity ? 0.2 : 0)) {
    if (!Array.isArray(save.ownedDyes)) save.ownedDyes = ['natural'];
    const candidates = DYE_LIST.filter((d) => !d.museumOnly && d.id !== 'natural' && !save.ownedDyes.includes(d.id));
    if (candidates.length > 0) {
      const pick = candidates[Math.max(0, Math.min(candidates.length - 1, Math.floor(rng() * candidates.length)))];
      save.ownedDyes.push(pick.id);
      unlockedDyeId = pick.id;
    } else {
      pearls += 45;
    }
  }

  // Credit rewards
  save.pearls += pearls;
  save.totalPearlsEarned += pearls;
  save.festivalTokens = (save.festivalTokens ?? 0) + tokens;
  save.stats.expeditionsCompleted = (save.stats.expeditionsCompleted ?? 0) + 1;
  const beforeBondTier = getBondTier(fish.xp).tier;
  fish.xp += EXPEDITION_FISH_XP;
  const afterBond = getBondTier(fish.xp);

  list.splice(idx, 1);
  save.expeditions = list;

  const result: ExpeditionClaimResult = {
    routeName: route.name,
    fishName: fish.nickname || sp?.name || fish.speciesId,
    affinity,
    pearls,
    xp,
    tokens,
    lureId,
    lureCount,
    junkIds,
    fishXpGain: EXPEDITION_FISH_XP
  };
  if (unlockedDyeId) result.unlockedDyeId = unlockedDyeId;
  if (afterBond.tier > beforeBondTier) result.bondTierUp = afterBond.name;
  return result;
}
