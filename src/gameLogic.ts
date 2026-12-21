import { ACHIEVEMENTS, type AchievementDef } from './data/achievements';
import { MAX_BAIT_STOCK, MAX_FOOD_STOCK, SPECIES, SPECIES_MAP, getMaxLineDepth, getMaxStamina } from './data/catalog';
import {
  DAILY_QUEST_MAP,
  DERBY_CASTS,
  DERBY_TIERS,
  type DerbyTierDef,
  JUNK_MAP,
  LURE_MAP,
  RARE_MAP,
  buildDiveModifiers,
  getDailyQuest,
  getEquippedBobberDef,
  getEquippedLureDef,
  getDateKey,
  getDerbyDiveScore,
  getDerbyTier,
  getDerbyTierDef,
  getNextSkillRank,
  getSkillCap,
  getSkillGainForCatch,
  ZONE_SKILL_FLOOR,
  createDailyState,
  ensureDerbyWeek,
  getWeekKey
} from './data/fishing';
import { CRAFT_MAP, craftRecipe, getCraftCheck } from './data/crafting';
import { ACCESSORY_MAP, DYE_MAP, isAccessoryId, isDyeId } from './data/customization';
import { LEVIATHAN_MAP, type LeviathanDef } from './data/leviathans';
import {
  FESTIVAL_OFFER_MAP,
  MUSEUM_MILESTONES,
  canClaimMuseumMilestone,
  getDonatePearls,
  getFestivalStallOffers,
  isFestivalId,
  isFestivalSpeciesId,
  type FestivalId,
  type FestivalOffer,
  type MuseumMilestone
} from './data/ocean';
import { isFishOnExpedition } from './data/expeditions';
import { TANK_CHARGE_MAX, getTankDiveBonuses, isTideBlessingReady } from './data/ecosystem';
import { getTankRoleSummary } from './data/fishRoles';
import { getCraftedModifiers } from './data/crafting';
import { MUTATOR_MAP } from './data/mutators';
import { getMoonPhase, getMuseumDiveBonusPct, getMuseumLuckBonus, getOceanWeather, getWeekFestival } from './data/ocean';
import { getAllOwnedFish, removeFishFromAllLocations } from './data/tanks';
import type { AccessoryId, DyeId } from './data/customization';
import type {
  DecorKind,
  DecorTapEffect,
  DiveResult,
  FishInstance,
  LureId,
  MutatorId,
  PendingCastSpend,
  Rarity,
  SaveState,
  SupplyDef,
  ZoneId
} from './types';

// ---------------------------------------------------------------------------
// Skill-ups
// ---------------------------------------------------------------------------

export interface SkillUpResult {
  gained: number;
  skill: number;
  cap: number;
  /** True when skill sits at the current rank cap after applying catches. */
  atCap: boolean;
  /** True when some of the earned skill was lost to the cap. */
  blocked: boolean;
  /** Next rank to train, if any. */
  nextRankName: string | null;
}

/** Field Guide species discovered (named rares are tracked in discoveries but are not counted). */
export function countDiscoveredSpecies(discoveries: SaveState['discoveries']): number {
  return SPECIES.filter((s) => !!discoveries[s.id]).length;
}

export function getCatchRarity(speciesId: string): Rarity {
  return SPECIES_MAP[speciesId]?.rarity ?? 'common';
}

/** Apply Angler Skill gains for landed (non-junk) fish, clamped to the current rank cap. */
export function applySkillUps(save: SaveState, speciesIds: string[]): SkillUpResult {
  const cap = getSkillCap(save.skillRank);
  const before = save.anglerSkill;
  let skill = before;
  let blocked = false;
  for (const id of speciesIds) {
    const gain = getSkillGainForCatch(getCatchRarity(id));
    if (skill + gain > cap) blocked = true;
    skill = Math.min(cap, skill + gain);
  }
  skill = Math.max(before, skill);
  save.anglerSkill = skill;
  return {
    gained: skill - before,
    skill,
    cap,
    atCap: skill >= cap,
    blocked,
    nextRankName: getNextSkillRank(save.skillRank)?.name ?? null
  };
}

// ---------------------------------------------------------------------------
// Junk salvage
// ---------------------------------------------------------------------------

export interface SalvageResult {
  pearls: number;
  count: number;
}

/** Salvage junk ids: pearls (value * mult, rounded), junkCaught and stats. Kept even on a snap. */
export function salvageJunk(save: SaveState, junkIds: string[] | undefined, pearlMult: number): SalvageResult {
  let pearls = 0;
  let count = 0;
  for (const id of junkIds ?? []) {
    const def = JUNK_MAP[id];
    if (!def) continue;
    pearls += Math.round(def.pearlValue * pearlMult);
    count += 1;
    save.junkCaught[id] = (save.junkCaught[id] ?? 0) + 1;
  }
  save.stats.junkLanded += count;
  save.pearls += pearls;
  save.totalPearlsEarned += pearls;
  return { pearls, count };
}

// ---------------------------------------------------------------------------
// Landed catches (discoveries, named rares, stats)
// ---------------------------------------------------------------------------

export function recordLandedCatches(save: SaveState, result: DiveResult, now: number): void {
  const kept = result.pearlsCollected + result.bonusPearls;
  save.stats.divePearls += kept;
  for (const item of result.catches) {
    if (isFestivalSpeciesId(item.speciesId)) {
      // Festival species are temporary: tracked in festivalCatches, never in the Field Guide.
      save.festivalCatches[item.speciesId] = (save.festivalCatches[item.speciesId] ?? 0) + 1;
      save.stats.festivalCatches += 1;
      save.stats.fishLanded += 1;
      continue;
    }
    const existing = save.discoveries[item.speciesId];
    if (!existing) {
      save.discoveries[item.speciesId] = { count: 1, bestSize: item.sizeFactor, firstCaughtAt: now };
    } else {
      existing.count += 1;
      existing.bestSize = Math.max(existing.bestSize, item.sizeFactor);
    }
    save.stats.fishLanded += 1;
    if (getCatchRarity(item.speciesId) === 'mythic') save.stats.mythicsLanded += 1;
    if (RARE_MAP[item.speciesId]) {
      const nr = save.namedRares[item.speciesId];
      if (nr) nr.count += 1;
      else save.namedRares[item.speciesId] = { count: 1, firstAt: now };
    }
  }
}

// ---------------------------------------------------------------------------
// Dock Daily
// ---------------------------------------------------------------------------

export function refreshDaily(save: SaveState, today: string = getDateKey()): boolean {
  if (save.daily.dateKey === today) return false;
  save.daily = createDailyState(today);
  return true;
}

export function dailyProgressDelta(questId: string, result: DiveResult): number {
  if (result.snapped) return 0;
  switch (questId) {
    case 'land_fish_3':
    case 'land_fish_6':
      return result.catches.length;
    case 'land_rare_1':
      return result.catches.filter((c) => {
        const r = getCatchRarity(c.speciesId);
        return r === 'rare' || r === 'mythic';
      }).length;
    case 'collect_pearls_25':
      return result.pearlsCollected + result.bonusPearls;
    default:
      return 0;
  }
}

export function updateDailyProgress(save: SaveState, result: DiveResult): boolean {
  const quest = DAILY_QUEST_MAP[save.daily.questId];
  if (!quest || save.daily.claimed) return false;
  const delta = dailyProgressDelta(quest.id, result);
  if (delta <= 0) return false;
  const before = save.daily.progress;
  save.daily.progress = Math.min(quest.target, before + delta);
  return save.daily.progress >= quest.target && before < quest.target;
}

export function canClaimDaily(save: SaveState): boolean {
  return !save.daily.claimed && save.daily.progress >= getDailyQuest(save.daily).target;
}

/** Applies the reward and marks claimed. Returns false when not claimable. */
export function claimDailyReward(save: SaveState): boolean {
  if (!canClaimDaily(save)) return false;
  const q = getDailyQuest(save.daily);
  save.pearls += q.pearls;
  save.totalPearlsEarned += q.pearls;
  if (q.bait) save.bait = Math.min(MAX_BAIT_STOCK, save.bait + q.bait);
  if (q.food) save.food = Math.min(MAX_FOOD_STOCK, save.food + q.food);
  if (q.lure) save.lures[q.lure] = (save.lures[q.lure] ?? 0) + (q.lureCount ?? 1);
  save.daily.claimed = true;
  return true;
}

// ---------------------------------------------------------------------------
// Weekly Pearl Derby
// ---------------------------------------------------------------------------

export function refreshDerby(save: SaveState, weekKey: string = getWeekKey()): boolean {
  if (save.derby.weekKey === weekKey) return false;
  claimExpiredDerbyIfNeeded(save, weekKey);
  save.derby = ensureDerbyWeek(save.derby, weekKey);
  return true;
}

export function hasActiveCup(save: SaveState): boolean {
  const cup = save.competitions?.cup;
  return !!cup?.bracket && cup.weekKey === getWeekKey();
}

export function canEnterDerby(save: SaveState): boolean {
  return !hasActiveCup(save) && !save.derby.active && save.derby.castsUsed === 0;
}

export function enterDerbyState(save: SaveState): boolean {
  if (!canEnterDerby(save)) return false;
  save.derby.active = true;
  save.derby.castsUsed = 0;
  save.derby.score = 0;
  save.derby.rewardTier = 0;
  save.derby.rewarded = false;
  return true;
}

export interface DerbyDiveOutcome {
  scored: number;
  finished: boolean;
  tier: number;
}

/**
 * Score a finished dive while the derby is active; finalises on the last cast.
 * Endless Deep Dive runs never use a Derby cast or add Derby score (owner decision O-5).
 */
export function applyDerbyDive(save: SaveState, result: DiveResult): DerbyDiveOutcome | null {
  const d = save.derby;
  if (!d.active) return null;
  if (result.endless) return null;
  const scored = getDerbyDiveScore(result);
  d.score += scored;
  d.castsUsed += 1;
  let finished = false;
  if (d.castsUsed >= DERBY_CASTS) {
    finished = true;
    d.active = false;
    d.bestScore = Math.max(d.bestScore, d.score);
    d.rewardTier = getDerbyTier(d.score);
    if (d.rewardTier === 0) d.rewarded = true; // nothing to claim
  }
  return { scored, finished, tier: d.rewardTier };
}

export interface DerbyProgress {
  score: number;
  /** Highest tier already reached (null before Bronze). */
  reached: DerbyTierDef | null;
  /** Next tier to chase (null once Gold is reached). */
  next: DerbyTierDef | null;
  /** Points still needed for `next` (0 when maxed). */
  remaining: number;
  /** 0..1 fill of a single bar whose full width is the Gold threshold. */
  fillFraction: number;
  /** Tier thresholds as 0..1 positions along that same bar (for tick marks). */
  ticks: { tier: number; name: string; at: number }[];
}

/** Progress of a Derby score toward the Bronze / Silver / Gold thresholds. */
export function getDerbyProgress(score: number): DerbyProgress {
  const s = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
  const top = DERBY_TIERS[DERBY_TIERS.length - 1].threshold;
  const reachedTier = getDerbyTier(s);
  const reached = getDerbyTierDef(reachedTier);
  const next = DERBY_TIERS.find((t) => t.threshold > s) ?? null;
  return {
    score: s,
    reached,
    next,
    remaining: next ? next.threshold - s : 0,
    fillFraction: Math.min(1, s / top),
    ticks: DERBY_TIERS.map((t) => ({ tier: t.tier, name: t.name, at: t.threshold / top }))
  };
}

export interface LureShelfGroups {
  /** Owned lures the player's rank can use now. */
  ready: LureId[];
  /** Owned lures that need a higher skill rank (disabled in the picker). */
  locked: { id: LureId; requiredRank: number }[];
}

/** Split owned lure ids into usable ("Ready") and rank-locked groups, keeping input order. */
export function groupLuresByReadiness(ownedIds: readonly LureId[], skillRank: number): LureShelfGroups {
  const ready: LureId[] = [];
  const locked: { id: LureId; requiredRank: number }[] = [];
  for (const id of ownedIds) {
    const def = LURE_MAP[id];
    if (def && skillRank < def.requiredRank) locked.push({ id, requiredRank: def.requiredRank });
    else ready.push(id);
  }
  return { ready, locked };
}

export function canClaimDerby(save: SaveState): boolean {
  const d = save.derby;
  return !d.active && d.castsUsed >= DERBY_CASTS && d.rewardTier > 0 && !d.rewarded;
}

export function claimDerbyReward(save: SaveState): boolean {
  if (!canClaimDerby(save)) return false;
  const tier = getDerbyTierDef(save.derby.rewardTier);
  if (!tier) return false;
  save.pearls += tier.pearls;
  save.totalPearlsEarned += tier.pearls;
  if (tier.bait) save.bait = Math.min(MAX_BAIT_STOCK, save.bait + tier.bait);
  if (tier.lure) save.lures[tier.lure] = (save.lures[tier.lure] ?? 0) + (tier.lureCount ?? 1);
  save.derby.rewarded = true;
  return true;
}

/**
 * If the week rolled over while a finished derby reward was still unclaimed, auto-grant it
 * so it is never lost. Returns the reward text when something was granted.
 */
export function claimExpiredDerbyIfNeeded(save: SaveState, weekKey: string = getWeekKey()): string | null {
  if (save.derby.weekKey === weekKey) return null;
  if (!canClaimDerby(save)) return null;
  const tier = getDerbyTierDef(save.derby.rewardTier);
  if (!tier) return null;
  save.pearls += tier.pearls;
  save.totalPearlsEarned += tier.pearls;
  if (tier.bait) save.bait = Math.min(MAX_BAIT_STOCK, save.bait + tier.bait);
  if (tier.lure) save.lures[tier.lure] = (save.lures[tier.lure] ?? 0) + (tier.lureCount ?? 1);
  save.derby.rewarded = true;
  return tier.rewardText;
}

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

/** Unlock every satisfied achievement not yet recorded; grant pearls and bobbers. Returns the new ones. */
export function unlockAchievements(save: SaveState, now: number = Date.now()): AchievementDef[] {
  const unlocked: AchievementDef[] = [];
  for (const a of ACHIEVEMENTS) {
    if (save.achievements[a.id]) continue;
    if (!a.check(save)) continue;
    save.achievements[a.id] = now;
    if (a.pearls) {
      save.pearls += a.pearls;
      save.totalPearlsEarned += a.pearls;
    }
    if (a.unlockBobber && !save.ownedBobbers.includes(a.unlockBobber)) {
      save.ownedBobbers.push(a.unlockBobber);
    }
    unlocked.push(a);
  }
  return unlocked;
}

// ---------------------------------------------------------------------------
// Interactive decor
// ---------------------------------------------------------------------------

export const DECOR_COOLDOWN_SEC: Record<DecorTapEffect, number> = {
  tune: 20,
  pearl: 45,
  bloom: 60,
  bubbles: 15,
  sparkle: 15
};

export function getDecorEffect(kind: DecorKind): DecorTapEffect {
  switch (kind) {
    case 'pearl_clam':
      return 'pearl';
    case 'shell': return 'tune';
    case 'carousel':
    case 'coral_fan':
    case 'brain_coral':
    case 'anemone':
      return 'bloom';
    case 'volcano':
    case 'thermal_vent':
      return 'bubbles';
    case 'lantern_post':
      return 'sparkle';
    default:
      return 'sparkle';
  }
}

/** Value of the orb a pearl clam gives: a quarter of a minute of tank income, clamped 4..40. */
export function getClamPearlValue(tankRatePerMin: number): number {
  return Math.max(4, Math.min(40, Math.round(tankRatePerMin * 0.25)));
}

// ---------------------------------------------------------------------------
// Fish customization (dyes + accessories)
// ---------------------------------------------------------------------------

export function findFishByUid(save: SaveState, uid: string): FishInstance | undefined {
  return getAllOwnedFish(save).find((f) => f.uid === uid);
}

/** Apply an owned dye to a fish ('natural' clears it). Returns false if unowned/unknown/missing. */
export function applyFishDye(save: SaveState, uid: string, id: DyeId): boolean {
  const fish = findFishByUid(save, uid);
  if (!fish || !DYE_MAP[id] || !save.ownedDyes.includes(id)) return false;
  if (id === 'natural') delete fish.dyeId;
  else fish.dyeId = id;
  return true;
}

/** Apply an owned accessory to a fish ('none' clears it). Returns false if unowned/unknown/missing. */
export function applyFishAccessory(save: SaveState, uid: string, id: AccessoryId): boolean {
  const fish = findFishByUid(save, uid);
  if (!fish || !ACCESSORY_MAP[id] || !save.ownedAccessories.includes(id)) return false;
  if (id === 'none') delete fish.accessoryId;
  else fish.accessoryId = id;
  return true;
}

/** Buy a dye (account-wide). Also equips it on `fish` when given. Returns the dye name, or null if not purchasable. */
export function purchaseDye(save: SaveState, id: DyeId, fish?: FishInstance | null): string | null {
  const def = DYE_MAP[id];
  if (!def || def.museumOnly || save.ownedDyes.includes(id) || save.pearls < def.cost) return null;
  save.pearls -= def.cost;
  save.ownedDyes.push(id);
  if (fish) {
    if (id === 'natural') delete fish.dyeId;
    else fish.dyeId = id;
  }
  return def.name;
}

/** Buy an accessory (account-wide). Also equips it on `fish` when given. Returns its name, or null if not purchasable. */
export function purchaseAccessory(save: SaveState, id: AccessoryId, fish?: FishInstance | null): string | null {
  const def = ACCESSORY_MAP[id];
  if (!def || save.ownedAccessories.includes(id) || save.pearls < def.cost) return null;
  save.pearls -= def.cost;
  save.ownedAccessories.push(id);
  if (fish) {
    if (id === 'none') delete fish.accessoryId;
    else fish.accessoryId = id;
  }
  return def.name;
}

// ---------------------------------------------------------------------------
// Leviathans, Tackle Bench and Endless Deep Dive (Drop 1)
// ---------------------------------------------------------------------------

/** Minimum Angler rank (Expert) to enter the Endless Deep Dive. */
export const ENDLESS_REQUIRED_RANK = 2;
export { ENDLESS_LINE_METERS } from './data/catalog';

/** Endless uses the Deep Trench, so it also requires the Trench's skill and unlock gates. */
export function canStartEndless(save: Pick<SaveState, 'skillRank' | 'unlockedZones' | 'anglerSkill'>): boolean {
  return getEndlessLockReason(save) === null;
}

/** Short player-facing reason the Endless Deep Dive is locked, or null when it is open. */
export function getEndlessLockReason(save: Pick<SaveState, 'skillRank' | 'unlockedZones' | 'anglerSkill'>): string | null {
  if (save.skillRank < ENDLESS_REQUIRED_RANK) return 'Expert rank req';
  if (!save.unlockedZones.includes('trench')) return 'Unlock Deep Trench';
  if (save.anglerSkill < ZONE_SKILL_FLOOR.trench) return `Skill ${ZONE_SKILL_FLOOR.trench} req`;
  return null;
}

/** Endless score: depth plus kept loot (loot is lost when the line snaps). */
export function getEndlessBreakdown(result: DiveResult) {
  const loot = result.snapped
    ? 0
    : Math.max(0, result.pearlsCollected) +
      Math.max(0, result.bonusPearls) +
      20 * result.catches.length +
      10 * (result.junkCatches?.length ?? 0);
  const depth = Math.max(0, result.maxDepth);
  const mult = result.mutatorId ? (MUTATOR_MAP[result.mutatorId]?.effects.scoreMult ?? 1) : 1;
  return { depth, loot, mult, score: Math.round((depth + loot) * mult) };
}

export function getEndlessScore(result: DiveResult): number {
  return getEndlessBreakdown(result).score;
}

/** Scores an endless result, stores it on the result and updates the best. Returns whether it is a new record. */
export function applyEndlessResult(
  save: SaveState,
  result: DiveResult
): { score: number; newRecord: boolean; mutatorId?: MutatorId; newMutatorRecord?: boolean } {
  const score = getEndlessScore(result);
  result.endlessScore = score;
  const newRecord = score > (save.endlessBest ?? 0);
  result.endlessNewRecord = newRecord;
  if (newRecord) save.endlessBest = score;
  // Drop 7: personal best under the weekly mutator that was active for this run.
  let newMutatorRecord = false;
  const mutatorId = result.mutatorId && MUTATOR_MAP[result.mutatorId] ? result.mutatorId : undefined;
  if (mutatorId) {
    save.endlessMutatorBests ??= {};
    if (score > (save.endlessMutatorBests[mutatorId] ?? 0)) {
      save.endlessMutatorBests[mutatorId] = score;
      newMutatorRecord = true;
    }
  }
  result.endlessNewMutatorRecord = newMutatorRecord;
  // Mutator fields are only present for mutator runs, so plain runs keep the original shape.
  return mutatorId ? { score, newRecord, mutatorId, newMutatorRecord } : { score, newRecord };
}

/** Record a landed leviathan: counts, trophy, pearls. XP is granted by the caller. Returns the def or null. */
export function applyLandedBoss(save: SaveState, bossId: string | undefined): LeviathanDef | null {
  if (!bossId) return null;
  const def = LEVIATHAN_MAP[bossId];
  if (!def) return null;
  save.leviathansDefeated[def.id] = (save.leviathansDefeated[def.id] ?? 0) + 1;
  save.trophies[def.trophyId] = (save.trophies[def.trophyId] ?? 0) + 1;
  save.pearls += def.rewardPearls;
  save.totalPearlsEarned += def.rewardPearls;
  return def;
}

export function canCraft(save: SaveState, recipeId: string): boolean {
  return getCraftCheck(save, recipeId).ok;
}

/** Craft a Tackle Bench recipe. Returns its name or null. */
export function craftTackle(save: SaveState, recipeId: string): string | null {
  if (!CRAFT_MAP[recipeId]) return null;
  return craftRecipe(save, recipeId);
}

// ---------------------------------------------------------------------------
// Harbor Museum (Drop 3)
// ---------------------------------------------------------------------------

export interface DonateResult {
  name: string;
  pearls: number;
  fame: number;
}

/** True when donating/selling would leave the player without any fish. */
export function isLastFish(save: SaveState): boolean {
  return getAllOwnedFish(save).length <= 1;
}

/** Donate a fish: removes it, pays 60% of sell value, adds full sell value as fame. Null if refused. */
export function donateFishToMuseum(save: SaveState, uid: string): DonateResult | null {
  if (isFishOnExpedition(save, uid)) return null;
  if (isLastFish(save)) return null;
  const fish = findFishByUid(save, uid);
  if (!fish) return null;
  const sp = SPECIES_MAP[fish.speciesId];
  if (!sp) return null;
  const pearls = getDonatePearls(sp.sellValue);
  const fame = sp.sellValue;
  if (!removeFishFromAllLocations(save, uid)) return null;
  save.pearls += pearls;
  save.totalPearlsEarned += pearls;
  save.museumFame += fame;
  save.museumDonated[sp.id] = (save.museumDonated[sp.id] ?? 0) + 1;
  save.stats.fishDonated += 1;
  return { name: sp.name, pearls, fame };
}

/** Claim a reached museum milestone. Returns the milestone or null when not claimable. */
export function claimMuseumMilestone(save: SaveState, index: number): MuseumMilestone | null {
  if (!canClaimMuseumMilestone(save, index)) return null;
  const m = MUSEUM_MILESTONES[index];
  const dye = index === 5 ? 'opal' : index === 7 ? 'eclipse' : null;
  if (dye && !save.ownedDyes.includes(dye)) save.ownedDyes.push(dye);
  if (index === 6 && !save.ownedDecor.includes('curator_lantern')) save.ownedDecor.push('curator_lantern');
  save.museumClaimed.push(index);
  save.museumClaimed.sort((a, b) => a - b);
  if (m.pearls) {
    save.pearls += m.pearls;
    save.totalPearlsEarned += m.pearls;
  }
  return m;
}

// ---------------------------------------------------------------------------
// Festival Token Stall (Drop 6)
// ---------------------------------------------------------------------------

/** Add Festival Tokens to the save. Returns the amount actually added (0 for invalid/non-positive amounts). */
export function awardFestivalTokens(save: SaveState, amount: number): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return 0;
  const gain = Math.max(0, Math.round(amount));
  if (gain <= 0) return 0;
  save.festivalTokens = (save.festivalTokens ?? 0) + gain;
  return gain;
}

/** Buy an offer from the active week's Festival Stall. Returns the offer or null when refused. */
export function buyFestivalOffer(
  save: SaveState,
  offerId: string,
  activeFestivalId: FestivalId
): FestivalOffer | null {
  if (!isFestivalId(activeFestivalId)) return null;
  if (typeof offerId !== 'string' || !Object.hasOwn(FESTIVAL_OFFER_MAP, offerId)) return null;
  const offer = FESTIVAL_OFFER_MAP[offerId];
  if (!offer || !getFestivalStallOffers(activeFestivalId).some((o) => o.id === offer.id)) return null;
  const tokens = save.festivalTokens ?? 0;
  if (tokens < offer.tokenCost) return null;
  if (offer.dyeId) {
    if (!isDyeId(offer.dyeId) || !Array.isArray(save.ownedDyes) || save.ownedDyes.includes(offer.dyeId)) {
      return null;
    }
  }
  if (offer.accessoryId) {
    if (
      !isAccessoryId(offer.accessoryId) ||
      !Array.isArray(save.ownedAccessories) ||
      save.ownedAccessories.includes(offer.accessoryId)
    ) {
      return null;
    }
  }
  const isPureSupply =
    Boolean(offer.baitGain || offer.foodGain) &&
    !offer.lureId &&
    !offer.pearlsGain &&
    !offer.dyeId &&
    !offer.accessoryId;
  if (isPureSupply) {
    const canAddBait = Boolean(offer.baitGain && save.bait < MAX_BAIT_STOCK);
    const canAddFood = Boolean(offer.foodGain && save.food < MAX_FOOD_STOCK);
    if (!canAddBait && !canAddFood) return null;
  }

  save.festivalTokens = tokens - offer.tokenCost;
  if (offer.lureId && offer.lureCount) {
    save.lures[offer.lureId] = (save.lures[offer.lureId] ?? 0) + offer.lureCount;
  }
  if (offer.baitGain) {
    save.bait = Math.min(MAX_BAIT_STOCK, save.bait + offer.baitGain);
  }
  if (offer.foodGain) {
    save.food = Math.min(MAX_FOOD_STOCK, save.food + offer.foodGain);
  }
  if (offer.pearlsGain) {
    save.pearls += offer.pearlsGain;
    save.totalPearlsEarned += offer.pearlsGain;
  }
  if (offer.dyeId) save.ownedDyes.push(offer.dyeId);
  if (offer.accessoryId) save.ownedAccessories.push(offer.accessoryId);
  save.stats.festivalPurchases = (save.stats.festivalPurchases ?? 0) + 1;
  return offer;
}

// ---------------------------------------------------------------------------
// Tackle Shop supplies & Cast sheet line depth
// ---------------------------------------------------------------------------

export type SupplyPurchaseBlock = 'level' | 'pearls' | 'stamina_full' | 'bait_full' | 'food_full' | null;

/**
 * Why buying a Shop supply would be refused right now (null when the purchase can go through).
 * A supply is blocked once the stock it refills is already at its cap, so pearls are never spent
 * for nothing.
 */
export function getSupplyPurchaseBlock(
  save: Pick<SaveState, 'level' | 'pearls' | 'bait' | 'food' | 'stamina' | 'upgrades'>,
  def: SupplyDef
): SupplyPurchaseBlock {
  if (save.level < def.requiredLevel) return 'level';
  if (save.pearls < def.cost) return 'pearls';
  if (def.staminaGain && save.stamina >= getMaxStamina(save.upgrades.stamina)) return 'stamina_full';
  if (def.baitGain && save.bait >= MAX_BAIT_STOCK) return 'bait_full';
  if (def.foodGain && save.food >= MAX_FOOD_STOCK) return 'food_full';
  return null;
}

export type SupplyStat = 'bait' | 'food' | 'stamina';

export interface SupplyProjection {
  stat: SupplyStat;
  current: number;
  cap: number;
  /** Units the pack advertises. */
  gain: number;
  /** Stock after buying the whole pack (clamped to the cap). */
  after: number;
  /** Units of the pack that would be lost over the cap. */
  wasted: number;
  /** Units needed to reach the cap exactly (0 when already full). */
  fillGain: number;
  /** Pearls for exactly fillGain units, priced at the pack's unit price and rounded up. */
  fillCost: number;
  /** True when a cheaper "fill to cap" purchase makes sense (the full pack would overshoot). */
  fillOffered: boolean;
  /** Short projection, e.g. "+8 -> 15/15 (3 over cap)". */
  text: string;
}

function supplyStat(def: SupplyDef): { stat: SupplyStat; gain: number } | null {
  if (def.baitGain) return { stat: 'bait', gain: def.baitGain };
  if (def.foodGain) return { stat: 'food', gain: def.foodGain };
  if (def.staminaGain) return { stat: 'stamina', gain: def.staminaGain };
  return null;
}

/**
 * What buying this Shop supply would do to the stock right now, including waste over the cap and
 * the proportional "Fill to cap" price (unit price = cost / gain, rounded up so it is never cheaper
 * per unit than the pack itself).
 */
export function getSupplyProjection(
  save: Pick<SaveState, 'bait' | 'food' | 'stamina' | 'upgrades'>,
  def: SupplyDef
): SupplyProjection | null {
  const info = supplyStat(def);
  if (!info) return null;
  const { stat, gain } = info;
  const cap = stat === 'bait' ? MAX_BAIT_STOCK : stat === 'food' ? MAX_FOOD_STOCK : getMaxStamina(save.upgrades.stamina);
  const current = Math.max(0, save[stat]);
  const after = Math.min(cap, current + gain);
  const wasted = Math.max(0, current + gain - cap);
  const fillGain = Math.max(0, cap - current);
  const fillCost = fillGain > 0 ? Math.max(1, Math.ceil((def.cost * Math.min(fillGain, gain)) / gain)) : 0;
  const fillOffered = wasted > 0 && fillGain > 0 && fillCost < def.cost;
  return {
    stat,
    current,
    cap,
    gain,
    after,
    wasted,
    fillGain,
    fillCost,
    fillOffered,
    text: `+${gain} → ${after}/${cap}${wasted > 0 ? ` (${wasted} over cap)` : ''}`
  };
}

export interface SupplyBuyResult {
  ok: boolean;
  spent: number;
  gained: number;
  /** Why nothing happened (null on success). */
  block: SupplyPurchaseBlock | 'fill_unavailable';
}

/**
 * Apply a Shop supply purchase. fill=true buys only what fits under the cap at the proportional
 * price (falls back to refusing with 'fill_unavailable' when no fill is offered). Mutates the save.
 */
export function applySupplyPurchase(save: SaveState, def: SupplyDef, fill = false): SupplyBuyResult {
  const projection = getSupplyProjection(save, def);
  if (fill) {
    if (!projection || !projection.fillOffered) return { ok: false, spent: 0, gained: 0, block: 'fill_unavailable' };
    if (save.level < def.requiredLevel) return { ok: false, spent: 0, gained: 0, block: 'level' };
    if (save.pearls < projection.fillCost) return { ok: false, spent: 0, gained: 0, block: 'pearls' };
    save.pearls -= projection.fillCost;
    save[projection.stat] = projection.cap;
    return { ok: true, spent: projection.fillCost, gained: projection.fillGain, block: null };
  }
  const block = getSupplyPurchaseBlock(save, def);
  if (block) return { ok: false, spent: 0, gained: 0, block };
  const before = projection ? projection.current : 0;
  save.pearls -= def.cost;
  if (projection) save[projection.stat] = projection.after;
  return { ok: true, spent: def.cost, gained: projection ? projection.after - before : 0, block: null };
}

/**
 * Line capacity before applying a zone cap: gear line depth plus every
 * per-cast depth bonus (crafted tackle, weather, lure, tank synergies) — identical to the
 * capacity DiveScene derives at cast time.
 */
export function getEffectiveLineDepth(save: SaveState, date: Date = new Date()): number {
  return getMaxLineDepth(save.upgrades.line) + (buildDiveModifiers(save, date).depthBonusMeters ?? 0);
}

// ---------------------------------------------------------------------------
// Next-cast modifier breakdown (Cast sheet)
// ---------------------------------------------------------------------------

export interface CastBreakdownLine {
  label: string;
  /** Additive groups: signed amount. Multiplicative groups: the factor (e.g. 1.25). */
  value: number;
}

export interface CastBreakdownGroup {
  id: 'line' | 'luck' | 'pearls' | 'pools';
  title: string;
  mode: 'add' | 'mult';
  /** Exactly what DiveScene receives (line: getEffectiveLineDepth; others: buildDiveModifiers). */
  total: number;
  lines: CastBreakdownLine[];
  /** One-line text, e.g. "Line 32m = 14 gear + 12 Crafted tackle + 6 Spring Tide". */
  summary: string;
}

const fmtFactor = (v: number): string => {
  const r = Math.round(v * 100) / 100;
  return String(r);
};

function addGroup(
  id: CastBreakdownGroup['id'],
  title: string,
  total: number,
  lines: CastBreakdownLine[],
  unit: string,
  prefix: string
): CastBreakdownGroup {
  const kept = lines.filter((l) => l.value !== 0);
  // Bonus groups (luck, pools) read as signed bonuses: "Luck +1 = +1 Biolum Fog".
  const signed = unit === '';
  const parts = kept.map((l, i) =>
    l.value < 0 ? `- ${-l.value} ${l.label}` : `${i === 0 ? (signed ? '+' : '') : '+ '}${l.value} ${l.label}`
  );
  const totalText = signed && total > 0 ? `+${total}` : `${total}`;
  return {
    id,
    title,
    mode: 'add',
    total,
    lines: kept,
    summary: `${prefix} ${totalText}${unit}${kept.length > 0 ? ` = ${parts.join(' ')}` : ''}`
  };
}

function multGroup(total: number, lines: CastBreakdownLine[]): CastBreakdownGroup {
  const kept = lines.filter((l) => Math.abs(l.value - 1) > 1e-9);
  return {
    id: 'pearls',
    title: 'Dive pearls',
    mode: 'mult',
    total,
    lines: kept,
    summary: `Pearls x${fmtFactor(total)}${kept.length > 0 ? ` = ${kept.map((l) => `x${fmtFactor(l.value)} ${l.label}`).join(' ')}` : ''}`
  };
}

/**
 * Labelled sources behind the next cast's line depth, luck, dive-pearl multiplier and pool count.
 * Built from the same inputs as buildDiveModifiers / getEffectiveLineDepth: group totals are the
 * real values, and the line items add (or multiply) back to them. Neutral sources are omitted;
 * luck and pools are only returned when non-zero.
 */
export function getNextCastBreakdown(save: SaveState, date: Date = new Date()): CastBreakdownGroup[] {
  const mods = buildDiveModifiers(save, date);
  const lure = getEquippedLureDef(save);
  const bob = getEquippedBobberDef(save);
  const craft = getCraftedModifiers(save.crafted);
  const moon = getMoonPhase(date);
  const festival = getWeekFestival(date);
  const weather = getOceanWeather(date);
  const museumPct = getMuseumDiveBonusPct(save.museumClaimed);
  const tank = getTankDiveBonuses(save);
  const roles = getTankRoleSummary(save);
  const blessed = tank.blessedCast;
  const lureName = lure?.name ?? 'Lure';

  // Line depth: gear + per-cast depth bonuses (identical terms to buildDiveModifiers).
  const lineLines: CastBreakdownLine[] = [
    { label: 'gear', value: getMaxLineDepth(save.upgrades.line) },
    { label: lureName, value: lure?.depthBonusM ?? 0 },
    { label: 'Crafted tackle', value: craft.depthBonusMeters },
    { label: weather.name, value: weather.depthBonusMeters },
    { label: 'Tank synergies', value: tank.depthBonusMeters }
  ];

  const luckLines: CastBreakdownLine[] = [
    { label: lureName, value: lure?.luckLevels ?? 0 },
    { label: 'Crafted tackle', value: craft.luckLevels },
    { label: moon.name, value: moon.luckLevels },
    { label: 'Museum', value: getMuseumLuckBonus(save.museumClaimed) },
    { label: weather.name, value: weather.luckLevels },
    { label: festival.name, value: festival.id === 'coral_spawning' ? 1 : 0 },
    { label: 'Tank synergies', value: tank.luckLevels - (blessed ? 1 : 0) },
    { label: 'Tide Blessing', value: blessed ? 1 : 0 }
  ];

  const roleLabel = [roles.hasActiveGuardian ? 'Guardian' : '', roles.balancedReef ? 'Balanced Reef' : '']
    .filter(Boolean)
    .join(' + ');
  const roleFactor = roles.divePearlMult;
  const blessFactor = blessed ? 1.25 : 1;
  const pearlLines: CastBreakdownLine[] = [
    { label: lureName, value: lure?.pearlMult ?? 1 },
    { label: bob.name, value: bob.divePearlMult },
    { label: 'Crafted tackle', value: craft.pearlMult },
    { label: moon.name, value: moon.pearlMult },
    { label: festival.name, value: festival.id === 'meteor_shower' ? 1.15 : 1 },
    { label: 'Museum', value: 1 + museumPct / 100 },
    { label: weather.name, value: weather.pearlMult },
    // The tank factor is split into Blessing x roles x (synergies = exact remainder).
    { label: 'Tank synergies', value: tank.pearlMult / (blessFactor * roleFactor) },
    { label: 'Blessed', value: blessFactor },
    { label: roleLabel || 'Reef roles', value: roleFactor }
  ];

  const poolLines: CastBreakdownLine[] = [
    { label: 'Crafted tackle', value: craft.poolBonus },
    { label: lureName, value: lure?.poolBonus ?? 0 },
    { label: festival.name, value: festival.id === 'jelly_bloom' ? 1 : 0 },
    { label: weather.name, value: weather.poolBonus },
    { label: 'Tank synergies', value: tank.poolBonus - (blessed ? 1 : 0) },
    { label: 'Tide Blessing', value: blessed ? 1 : 0 }
  ];

  const groups: CastBreakdownGroup[] = [
    addGroup('line', 'Line depth', getEffectiveLineDepth(save, date), lineLines, 'm', 'Line'),
    multGroup(mods.pearlMult, pearlLines)
  ];
  if (mods.luckLevels !== 0) groups.push(addGroup('luck', 'Luck', mods.luckLevels, luckLines, '', 'Luck'));
  if (mods.poolBonus !== 0) groups.push(addGroup('pools', 'Pearl pools', mods.poolBonus, poolLines, '', 'Pools'));
  return groups;
}

// ---------------------------------------------------------------------------
// Interrupted casts (reload/crash mid-dive)
// ---------------------------------------------------------------------------

/**
 * Record the exact supplies a cast is about to spend, BEFORE beginCast deducts them.
 * Returns null (and records nothing) when the save could not afford a cast.
 */
export function beginPendingCast(save: SaveState, zoneId: ZoneId, startedAt: number = Date.now()): PendingCastSpend | null {
  if (!(save.bait > 0) || !(save.stamina > 0)) return null;
  const lure = getEquippedLureDef(save);
  const spend: PendingCastSpend = {
    zoneId,
    startedAt: Number.isFinite(startedAt) ? Math.max(0, Math.round(startedAt)) : Date.now(),
    bait: 1,
    stamina: 1,
    tideBlessing: isTideBlessingReady(save)
  };
  if (lure) spend.lureId = lure.id;
  save.pendingCast = spend;
  return spend;
}

/** Clear the in-progress marker once a dive has ended legitimately (any outcome). */
export function clearPendingCast(save: SaveState): boolean {
  if (!save.pendingCast) return false;
  save.pendingCast = null;
  return true;
}

export interface InterruptedCastRefund {
  bait: number;
  stamina: number;
  lureId: LureId | null;
  tideBlessing: boolean;
}

/**
 * Resolve an unfinished cast on load: return exactly what that cast spent (clamped to the
 * current caps), grant no rewards, and clear the marker so it can only ever refund once.
 * Returns what was returned, or null when no cast was pending.
 */
export function refundInterruptedCast(save: SaveState): InterruptedCastRefund | null {
  const pending = save.pendingCast;
  if (!pending) return null;
  const beforeBait = Number.isFinite(save.bait) ? Math.max(0, save.bait) : 0;
  const beforeStamina = Number.isFinite(save.stamina) ? Math.max(0, save.stamina) : 0;
  const baitWanted = Math.max(0, Math.min(1, Math.floor(pending.bait) || 0));
  const staminaWanted = Math.max(0, Math.min(1, Math.floor(pending.stamina) || 0));
  save.bait = Math.min(MAX_BAIT_STOCK, beforeBait + baitWanted);
  save.stamina = Math.min(getMaxStamina(save.upgrades?.stamina ?? 0), beforeStamina + staminaWanted);
  let lureId: LureId | null = null;
  if (pending.lureId && Object.hasOwn(LURE_MAP, pending.lureId)) {
    lureId = pending.lureId;
    if (!save.lures || typeof save.lures !== 'object') save.lures = {} as Record<LureId, number>;
    const current = save.lures[lureId];
    save.lures[lureId] = (typeof current === 'number' && Number.isFinite(current) ? Math.max(0, current) : 0) + 1;
    // beginCast clears the selection when it consumes the last unit; hand the selection back too
    // so the pre-cast loadout is restored exactly (only when nothing else is selected).
    if (!save.selectedLure) save.selectedLure = lureId;
  }
  const tideBlessing = pending.tideBlessing === true;
  if (tideBlessing) {
    // consumeTideBlessing resets the charge to 0; hand the full charge back (clamped to max).
    const raw = save.tankCharge;
    const current = typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, raw) : 0;
    save.tankCharge = Math.min(TANK_CHARGE_MAX, current + TANK_CHARGE_MAX);
  }
  save.pendingCast = null;
  return {
    bait: save.bait - beforeBait,
    stamina: save.stamina - beforeStamina,
    lureId,
    tideBlessing
  };
}

// ---------------------------------------------------------------------------
// Per-fish feeding (fish card / popover "Feed")
// ---------------------------------------------------------------------------

export type FishFeedBlock = 'missing' | 'on_expedition' | 'stored' | 'other_wing' | 'no_food';

/**
 * Why a single fish cannot be hand-fed right now, or null when it can. Only fish swimming in the
 * active wing can eat; stored, scouting and other-wing fish are refused before any food is spent.
 */
export function getFishFeedBlock(
  save: Pick<SaveState, 'tankFish' | 'storedFish' | 'food' | 'expeditions' | 'tankWings'>,
  uid: string
): FishFeedBlock | null {
  if (save.tankFish.some((f) => f.uid === uid)) {
    return save.food <= 0 ? 'no_food' : null;
  }
  if (isFishOnExpedition(save, uid)) return 'on_expedition';
  if ((save.storedFish ?? []).some((f) => f.uid === uid)) return 'stored';
  const inOtherWing = Object.values(save.tankWings ?? {}).some((w) => w?.fish.some((f) => f.uid === uid));
  return inOtherWing ? 'other_wing' : 'missing';
}

export function getFishFeedBlockMessage(block: FishFeedBlock, name: string): string {
  switch (block) {
    case 'no_food':
      return 'Out of fish food. Forage for free or grab some in the Shop (Supplies)!';
    case 'on_expedition':
      return `${name} is away on an expedition and cannot be fed.`;
    case 'stored':
      return `${name} is in cove storage. Add them to the tank to feed them.`;
    case 'other_wing':
      return `${name} lives in another wing. Switch wings or move them here to feed them.`;
    default:
      return 'That fish is not in the tank.';
  }
}
