// Reef Goal chain (pure, DOM-free).
//
// Ten progressive one-time goals claimed in order. All catalog/ecosystem
// bindings are only read inside function bodies so this module stays safe in
// the storage <-> ecosystem import cycle.
import { MAX_BAIT_STOCK, MAX_FOOD_STOCK, SPECIES } from './catalog';
import { getTankHarmonyScore, isTideBlessingReady } from './ecosystem';
import { getTankRoleSummary } from './fishRoles';
import { getAllTankFish } from './tanks';
import type { FishInstance, LureId, SaveState } from '../types';

export interface ReefGoalDef {
  id: string;
  title: string;
  description: string;
  rewardPearls: number;
  rewardBait?: number;
  rewardFood?: number;
  rewardLure?: LureId;
  rewardTokens?: number;
  rewardText: string;
  getProgress: (save: SaveState) => { current: number; target: number };
}

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function readDiscoveredSpecies(save: SaveState): number {
  const discoveries = save?.discoveries && typeof save.discoveries === 'object' ? save.discoveries : {};
  let count = 0;
  for (const sp of SPECIES) {
    if (Object.hasOwn(discoveries, sp.id) && discoveries[sp.id]) count++;
  }
  return count;
}

function swimmingFish(save: SaveState): FishInstance[] {
  return getAllTankFish(save);
}

function fishXp(f: FishInstance): number {
  return typeof f.xp === 'number' && Number.isFinite(f.xp) ? f.xp : 0;
}

function countBonded(fish: FishInstance[], minXp: number, cap: number): number {
  let count = 0;
  for (const f of fish) {
    if (fishXp(f) >= minXp) count++;
  }
  return Math.min(cap, count);
}

function activeRoleCount(save: SaveState): number {
  return getTankRoleSummary(save).rolesPresent.length;
}

function hasKelpUnlocked(save: SaveState): boolean {
  return Array.isArray(save?.unlockedZones) && save.unlockedZones.includes('kelp');
}

function ordersCompleted(save: SaveState): number {
  const raw = save?.stats?.ordersCompleted;
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
}

export const REEF_GOALS: ReefGoalDef[] = [
  {
    id: 'goal_first_cast',
    title: 'First Cast',
    description: 'Complete your first dive into the reef.',
    rewardPearls: 25,
    rewardBait: 2,
    rewardText: '+25 Pearls · +2 Bait Worms',
    getProgress: (save) => {
      const current = Math.min(1, toCount(save?.divesCompleted));
      return { current, target: 1 };
    }
  },
  {
    id: 'goal_first_bond',
    title: 'A Friendly Wave',
    description: 'Bond any swimming fish to Friendly (24 Bond XP).',
    rewardPearls: 30,
    rewardFood: 2,
    rewardText: '+30 Pearls · +2 Fish Flakes',
    getProgress: (save) => {
      const current = countBonded(swimmingFish(save), 24, 1);
      return { current, target: 1 };
    }
  },
  {
    id: 'goal_two_roles',
    title: 'Helping Fins',
    description: 'Swim 2 different Tank Roles in your active tank.',
    rewardPearls: 45,
    rewardLure: 'glimmer',
    rewardText: '+45 Pearls · Glimmer Lure',
    getProgress: (save) => {
      const current = Math.min(2, activeRoleCount(save));
      return { current, target: 2 };
    }
  },
  {
    id: 'goal_harmony',
    title: 'Tank Harmony',
    description: 'Reach a Tank Harmony score of 70 or higher.',
    rewardPearls: 55,
    rewardBait: 2,
    rewardFood: 2,
    rewardText: '+55 Pearls · +2 Bait Worms · +2 Fish Flakes',
    getProgress: (save) => {
      const score = getTankHarmonyScore(save);
      const current = Math.max(0, Math.min(70, Number.isFinite(score) ? Math.floor(score) : 0));
      return { current, target: 70 };
    }
  },
  {
    id: 'goal_tide_blessing',
    title: "Tide's Favor",
    description: 'Charge Tide Blessing to 100% or discover 6 species.',
    rewardPearls: 65,
    rewardLure: 'pearl',
    rewardText: '+65 Pearls · Pearl Magnet Lure',
    getProgress: (save) => {
      const discovered = Math.min(6, readDiscoveredSpecies(save));
      const current = isTideBlessingReady(save) ? 6 : discovered;
      return { current, target: 6 };
    }
  },
  {
    id: 'goal_balanced_reef',
    title: 'Balanced Reef',
    description: 'Activate Balanced Reef with 3+ different Tank Roles in your active tank.',
    rewardPearls: 90,
    rewardLure: 'deep',
    rewardText: '+90 Pearls · Deep Diver Lure',
    getProgress: (save) => {
      const current = Math.min(3, activeRoleCount(save));
      return { current, target: 3 };
    }
  },
  {
    id: 'goal_kelp_explorer',
    title: 'Kelp Forest Explorer',
    description: 'Unlock the Kelp Forest and discover 8 species.',
    rewardPearls: 110,
    rewardBait: 3,
    rewardText: '+110 Pearls · +3 Bait Worms',
    getProgress: (save) => {
      const unlocked = hasKelpUnlocked(save) ? 1 : 0;
      const discovered = Math.min(8, readDiscoveredSpecies(save));
      const current = Math.min(9, unlocked + discovered);
      return { current, target: 9 };
    }
  },
  {
    id: 'goal_bonded_crew',
    title: 'Bonded Crew',
    description: 'Raise 2 swimming fish to Companion bond (72 Bond XP each).',
    rewardPearls: 140,
    rewardLure: 'siren',
    rewardText: "+140 Pearls · Siren's Charm",
    getProgress: (save) => {
      const current = countBonded(swimmingFish(save), 72, 2);
      return { current, target: 2 };
    }
  },
  {
    id: 'goal_living_gallery',
    title: 'Living Gallery',
    description: 'Adopt a Reef Companion or unlock a second Tank Wing.',
    rewardPearls: 200,
    rewardFood: 3,
    rewardText: '+200 Pearls · +3 Fish Flakes',
    getProgress: (save) => {
      const hasCompanion = Array.isArray(save?.ownedCompanions) && save.ownedCompanions.length > 0;
      const hasSecondWing = Array.isArray(save?.unlockedTanks) && save.unlockedTanks.length >= 2;
      return { current: hasCompanion || hasSecondWing ? 1 : 0, target: 1 };
    }
  },
  {
    id: 'goal_master_aquarist',
    title: 'Master Aquarist',
    description: 'Discover 20 species and complete 5 Harbor Orders.',
    rewardPearls: 350,
    rewardTokens: 5,
    rewardText: '+350 Pearls · +5 Festival Tokens',
    getProgress: (save) => {
      const discovered = Math.min(20, readDiscoveredSpecies(save));
      const orders = Math.min(5, ordersCompleted(save));
      const current = discovered + orders;
      return { current, target: 25 };
    }
  }
];

export const REEF_GOAL_MAP: Record<string, ReefGoalDef> = Object.fromEntries(
  REEF_GOALS.map((goal) => [goal.id, goal])
);

/** First goal in chain order that has not been claimed yet, or null when all are done. */
export function getActiveReefGoal(save: SaveState): ReefGoalDef | null {
  const claimed = Array.isArray(save?.claimedGoals) ? save.claimedGoals : [];
  for (const goal of REEF_GOALS) {
    if (!claimed.includes(goal.id)) return goal;
  }
  return null;
}

export interface ReefGoalProgress {
  current: number;
  target: number;
  complete: boolean;
}

/** Clamped progress report for one goal against the given save. */
export function getReefGoalProgress(save: SaveState, goal: ReefGoalDef): ReefGoalProgress {
  const raw = goal.getProgress(save);
  const target = Number.isFinite(raw.target) && raw.target > 0 ? raw.target : 1;
  const current = Number.isFinite(raw.current) ? Math.max(0, Math.min(target, raw.current)) : 0;
  return { current, target, complete: current >= target };
}

/** True when the current active Reef Goal exists and is complete. */
export function canClaimReefGoal(save: SaveState): boolean {
  const goal = getActiveReefGoal(save);
  if (!goal) return false;
  return getReefGoalProgress(save, goal).complete;
}

/**
 * Claim the current active Reef Goal when complete: grants pearls (also counted
 * in totalPearlsEarned), stock-capped bait/food, lure count +1, festival tokens,
 * and records the goal id in save.claimedGoals. Returns the claimed goal or null.
 */
export function claimReefGoal(save: SaveState): ReefGoalDef | null {
  const goal = getActiveReefGoal(save);
  if (!goal) return null;
  if (!getReefGoalProgress(save, goal).complete) return null;

  const pearls = toCount(goal.rewardPearls);
  if (pearls > 0) {
    save.pearls = (Number.isFinite(save.pearls) ? Math.max(0, save.pearls) : 0) + pearls;
    save.totalPearlsEarned =
      (Number.isFinite(save.totalPearlsEarned) ? Math.max(0, save.totalPearlsEarned) : 0) + pearls;
  }
  if (goal.rewardBait && goal.rewardBait > 0) {
    save.bait = Math.min(MAX_BAIT_STOCK, toCount(save.bait) + goal.rewardBait);
  }
  if (goal.rewardFood && goal.rewardFood > 0) {
    save.food = Math.min(MAX_FOOD_STOCK, toCount(save.food) + goal.rewardFood);
  }
  if (goal.rewardLure) {
    if (!save.lures || typeof save.lures !== 'object') save.lures = {} as Record<LureId, number>;
    const current = save.lures[goal.rewardLure];
    save.lures[goal.rewardLure] = (typeof current === 'number' && Number.isFinite(current) ? current : 0) + 1;
  }
  if (goal.rewardTokens && goal.rewardTokens > 0) {
    const current = save.festivalTokens;
    save.festivalTokens = (typeof current === 'number' && Number.isFinite(current) ? current : 0) + goal.rewardTokens;
  }
  if (!Array.isArray(save.claimedGoals)) save.claimedGoals = [];
  if (!save.claimedGoals.includes(goal.id)) save.claimedGoals.push(goal.id);
  return goal;
}
