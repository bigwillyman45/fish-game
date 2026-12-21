import type { FishInstance, SaveState } from '../types';
import { getBondTier, getTankCapacity, PRISM_PAIRS, SPECIES, SPECIES_MAP } from './catalog';
import { hashString, RARE_MAP } from './fishing';
import { getAllOwnedFish, getAllTankFish } from './tanks';

export const MORPH_LIST = [
  { id: 'normal', name: 'Natural', weight: 62, hueShift: 0, satMult: 1, lightMult: 1, pearlBonusPct: 0 },
  { id: 'pastel', name: 'Pastel', weight: 18, hueShift: -6, satMult: .68, lightMult: 1.16, pearlBonusPct: 0 },
  { id: 'neon', name: 'Neon', weight: 10, hueShift: 12, satMult: 1.6, lightMult: 1.06, pearlBonusPct: 0 },
  { id: 'golden', name: 'Golden', weight: 7, hueShift: 15, satMult: 1.35, lightMult: 1.12, pearlBonusPct: 5 },
  { id: 'prismatic', name: 'Prismatic', weight: 3, hueShift: 125, satMult: 1.35, lightMult: 1.08, pearlBonusPct: 10 }
] as const;
export type MorphId = typeof MORPH_LIST[number]['id'];
export function isMorph(id: unknown): id is MorphId {
  return MORPH_LIST.some(m => m.id === id);
}
export function morphDef(id?: string) {
  return MORPH_LIST.find(m => m.id === id) ?? MORPH_LIST[0];
}
export function recordMorph(save: SaveState, fish: FishInstance) {
  const found = save.morphsDiscovered[fish.speciesId] ??= [];
  const id = fish.morph ?? 'normal';
  if (!found.includes(id)) found.push(id);
}
/** Distinct species x morph pairs discovered, counting only the 26 Field Guide species (named rares/festival fish excluded). */
export function morphCount(save: SaveState) {
  return SPECIES.reduce((sum, sp) => sum + (save.morphsDiscovered[sp.id]?.length ?? 0), 0);
}
export const WHOPPER_SIZE_FACTOR = 1.15;
export function isWhopper(records: SaveState['discoveries'], id: string) {
  return records[id]?.bestSize >= WHOPPER_SIZE_FACTOR;
}
export function getWhopperPearlMultiplier(records: SaveState['discoveries'], id: string) {
  return isWhopper(records, id) ? 1.02 : 1;
}
export function getMorphPearlMultiplier(fish: FishInstance) {
  return 1 + morphDef(fish.morph).pearlBonusPct / 100;
}
export function fishPearlBonus(save: SaveState, fish: FishInstance) {
  return getMorphPearlMultiplier(fish) * getWhopperPearlMultiplier(save.discoveries, fish.speciesId);
}
export function getMasteryStars(count: number) {
  return count >= 15 ? 3 : count >= 5 ? 2 : count >= 1 ? 1 : 0;
}

export const BREED_COOLDOWN_MS = 8 * 3600 * 1000;
export const BREED_DURATION_MS = 180000;
export const BREED_FOOD_COST = 2;
export interface Egg {
  parentA: string;
  parentB: string;
  parentNames?: [string, string];
  startedAt: number;
  readyAt: number;
  babySpeciesId: string;
  babyMorph: MorphId;
  babySize: number;
}
/** Named rares and festival fish can never breed (nor be copied by breeding). */
export function isBreedableSpecies(speciesId: string): boolean {
  const sp = SPECIES_MAP[speciesId];
  return !!sp && !sp.festival && !RARE_MAP[speciesId];
}
export function eligibleParents(save: SaveState, now: number) {
  return save.tankFish.filter(f => isBreedableSpecies(f.speciesId) && getBondTier(f.xp).tier >= 2 && f.hunger >= 60 &&
    now - (f.lastBredAt ?? 0) >= BREED_COOLDOWN_MS &&
    f.uid !== save.breeding?.parentA && f.uid !== save.breeding?.parentB);
}
export function breedingDuration(save: SaveState) {
  const hasCarousel =
    save.activeDecor.includes('seahorse_carousel') ||
    Object.entries(save.tankWings ?? {}).some(
      ([tid, w]) =>
        tid !== save.activeTankId &&
        (save.unlockedTanks ?? []).includes(tid as SaveState['activeTankId']) &&
        !!w?.activeDecor?.includes('seahorse_carousel')
    );
  return BREED_DURATION_MS * (hasCarousel ? .75 : 1);
}
export function breedingOdds(a: FishInstance, b: FishInstance) {
  const pair = PRISM_PAIRS.find(([x, y]) =>
    (x === a.speciesId && y === b.speciesId) || (y === a.speciesId && x === b.speciesId));
  const species: Record<string, number> = {};
  if (pair) {
    species[a.speciesId] = 0;
    species[pair[2]] = 20;
  }
  for (const parent of [a, b]) species[parent.speciesId] = (species[parent.speciesId] ?? 0) + (pair ? 40 : 50);
  const weights = MORPH_LIST.map(m => m.weight + (m.id === 'normal' ? 0 :
    4 * Number(a.morph === m.id) + 4 * Number(b.morph === m.id)));
  return { species, weights, total: weights.reduce((sum, w) => sum + w, 0) };
}

export function rollEgg(a: FishInstance, b: FishInstance, now: number, duration: number, rng = Math.random): Egg {
  const { species, weights, total } = breedingOdds(a, b);
  let roll = rng() * 100;
  let babySpeciesId = Object.keys(species).find(id => (roll -= species[id]) < 0) ?? b.speciesId;
  if (!isBreedableSpecies(babySpeciesId)) {
    const alt = babySpeciesId === a.speciesId ? b.speciesId : a.speciesId;
    babySpeciesId = isBreedableSpecies(alt) ? alt : 'tangerine_clown';
  }
  let ticket = rng() * total;
  const babyMorph = MORPH_LIST.find((_, i) => (ticket -= weights[i]) < 0)?.id ?? 'prismatic';
  const size = (a.sizeFactor + b.sizeFactor) / 2 - .1 + rng() * .22;
  return { parentA: a.uid, parentB: b.uid, startedAt: now, readyAt: now + duration,
    babySpeciesId, babyMorph, babySize: Math.round(Math.min(1.3, Math.max(.75, size)) * 100) / 100 };
}
export function hasRoom(save: SaveState) {
  return save.tankFish.length < getTankCapacity(save.upgrades.capacity);
}
export function startBreeding(save: SaveState, now: number, rng = Math.random, pair?: [string, string]) {
  if (save.breeding || !hasRoom(save) || save.food < BREED_FOOD_COST) return false;
  const candidates = eligibleParents(save, now);
  const [a,b] = pair ? pair.map(uid => candidates.find(f => f.uid === uid)) : candidates;
  if (!a || !b || a === b) return false;
  save.breeding = rollEgg(a, b, now, breedingDuration(save), rng);
  save.breeding.parentNames = [a.nickname || SPECIES_MAP[a.speciesId].name, b.nickname || SPECIES_MAP[b.speciesId].name];
  save.food -= BREED_FOOD_COST;
  a.lastBredAt = b.lastBredAt = now;
  return true;
}
export function eggParentNames(save: SaveState, egg: Egg): [string, string] {
  if (egg.parentNames) return egg.parentNames;
  const owned = getAllOwnedFish(save);
  const label = (uid: string) => {
    const fish = owned.find(f => f.uid === uid);
    return fish ? fish.nickname || SPECIES_MAP[fish.speciesId].name : 'Former resident';
  };
  return [label(egg.parentA), label(egg.parentB)];
}

export function hatchEgg(save: SaveState, now: number, create: (id: string, size: number) => FishInstance) {
  const egg = save.breeding;
  if (!egg || now < egg.readyAt || !hasRoom(save)) return null;
  const babySpeciesId = isBreedableSpecies(egg.babySpeciesId) ? egg.babySpeciesId : 'tangerine_clown';
  const baby = create(babySpeciesId, egg.babySize);
  baby.morph = egg.babyMorph;
  baby.parents = eggParentNames(save, egg);
  baby.hunger = 80;
  baby.xp = 0;
  save.tankFish.push(baby);
  recordMorph(save, baby);
  save.breeding = null;
  save.stats.eggsHatched++;
  return baby;
}

export const VISITORS = [
  { id: 'marina', name: 'Marina the Collector', shortName: 'Marina', icon: '✧', greeting: 'Every scale tells a story.' },
  { id: 'pell', name: 'Old Pell the Painter', shortName: 'Pell', icon: '✎', greeting: 'I brought my watercolours.' },
  { id: 'tavi', name: 'Tavi the Snorkeler', shortName: 'Tavi', icon: '≈', greeting: 'The reef is quiet today.' },
  { id: 'lumi', name: 'Lumi the Keeper', shortName: 'Lumi', icon: '☼', greeting: 'The lighthouse can wait a minute.' },
  { id: 'pip', name: 'Pip the Baker', shortName: 'Pip', icon: '♡', greeting: 'Just popping by while the dough rises.' },
  { id: 'nell', name: 'Nell the Sailor', shortName: 'Nell', icon: '⚓', greeting: 'Good to be back in port!' }
];
const requests = [
  ['show_rare', 35, 'Show me a Rare or better fish!'],
  ['show_whopper', 45, 'Show me a fish that is 1.15× or bigger!'],
  ['show_beloved', 55, 'Show me a fish that adores you (Beloved bond)!'],
  ['show_named_rare', 90, 'Is it true you landed a named rare?'],
  ['show_morph', 60, "I'd love to see a Pastel morph!", 'pastel'],
  ['show_morph', 60, "I'd love to see a Neon morph!", 'neon'],
  ['show_morph', 80, "I'd love to see a Golden morph!", 'golden'],
  ['show_morph', 100, "I'd love to see a Prismatic morph!", 'prismatic']
] as const;
export function createVisitorState(dateKey: string) {
  const seed = hashString(dateKey + 'visitor');
  const [requestKind, rewardPearls, , requestTarget] = requests[seed % requests.length];
  const visitorId = VISITORS[Math.floor(seed / requests.length) % VISITORS.length].id;
  return { dateKey, visitorId, requestKind, requestTarget, rewardPearls, claimed: false };
}
export type Visitor = ReturnType<typeof createVisitorState>;
export function visitorRequest(v: Visitor) {
  return requests.find(r => r[0] === v.requestKind && r[3] === v.requestTarget)?.[2];
}
export function isVisitorRequestMet(save: SaveState) {
  const v = save.visitor;
  return getAllTankFish(save).some(f => {
    switch (v?.requestKind) {
      case 'show_rare': return ['rare', 'mythic'].includes(SPECIES_MAP[f.speciesId].rarity);
      case 'show_whopper': return f.sizeFactor >= WHOPPER_SIZE_FACTOR;
      case 'show_morph': return f.morph === v.requestTarget;
      case 'show_beloved': return getBondTier(f.xp).tier >= 3;
      case 'show_named_rare': return !!RARE_MAP[f.speciesId];
      default: return false;
    }
  });
}
export function claimVisitor(save: SaveState) {
  const v = save.visitor;
  if (!v || v.claimed || !isVisitorRequestMet(save)) return false;
  save.pearls += v.rewardPearls;
  save.totalPearlsEarned += v.rewardPearls;
  save.postcards[v.visitorId] = (save.postcards[v.visitorId] ?? 0) + 1;
  save.stats.visitorTips++;
  v.claimed = true;
  return true;
}
