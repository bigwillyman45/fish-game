import type { SaveState } from '../types';

export interface CraftRecipeDef {
  id: string;
  name: string;
  description: string;
  trophyId: string;
  pearls: number;
  tugCooldownMult?: number;
  poolBonus?: number;
  pearlMult?: number;
  depthBonusMeters?: number;
  luckLevels?: number;
  steadyCooldownMult?: number;
  steadyDurationBonus?: number;
}

export const CRAFT_RECIPES: CraftRecipeDef[] = [
  {
    id: 'tidecaller_rod',
    name: 'Tidecaller Rod',
    description: 'Tug cooldown reduced by 25%.',
    trophyId: 'pincer',
    pearls: 400,
    tugCooldownMult: 0.75
  },
  {
    id: 'shoal_charm',
    name: 'Shoal Charm',
    description: '+1 pool spawns in every dive.',
    trophyId: 'frond',
    pearls: 700,
    poolBonus: 1
  },
  {
    id: 'pearlweave_net',
    name: 'Pearlweave Net',
    description: '+10% pearls collected on dives.',
    trophyId: 'spyglass',
    pearls: 1100,
    pearlMult: 1.1
  },
  {
    id: 'abyssal_compass',
    name: 'Abyssal Compass',
    description: '+12m line depth on every dive.',
    trophyId: 'maw_fang',
    pearls: 1600,
    depthBonusMeters: 12
  },
  {
    id: 'seraph_bell',
    name: 'Seraph Bell',
    description: '+1 luck level in every dive.',
    trophyId: 'seraph_feather',
    pearls: 2200,
    luckLevels: 1
  },
  {
    id: 'caldera_anchor',
    name: 'Caldera Anchor',
    description: 'Steady Line cooldown -25% and duration +0.8s.',
    trophyId: 'ember_core',
    pearls: 3000,
    steadyCooldownMult: 0.75,
    steadyDurationBonus: 0.8
  }
];

export const CRAFT_MAP: Record<string, CraftRecipeDef> = Object.fromEntries(CRAFT_RECIPES.map((r) => [r.id, r]));

export interface CraftedModifiers {
  tugCooldownMult: number;
  poolBonus: number;
  pearlMult: number;
  depthBonusMeters: number;
  luckLevels: number;
  steadyCooldownMult: number;
  steadyDurationBonus: number;
}

/** Merge every crafted recipe into one set of permanent dive modifiers. */
export function getCraftedModifiers(crafted: readonly string[] | undefined): CraftedModifiers {
  const out: CraftedModifiers = {
    tugCooldownMult: 1,
    poolBonus: 0,
    pearlMult: 1,
    depthBonusMeters: 0,
    luckLevels: 0,
    steadyCooldownMult: 1,
    steadyDurationBonus: 0
  };
  const seen = new Set<string>();
  for (const id of crafted ?? []) {
    const r = CRAFT_MAP[id];
    if (!r || seen.has(id)) continue;
    seen.add(id);
    out.tugCooldownMult *= r.tugCooldownMult ?? 1;
    out.poolBonus += r.poolBonus ?? 0;
    out.pearlMult *= r.pearlMult ?? 1;
    out.depthBonusMeters += r.depthBonusMeters ?? 0;
    out.luckLevels += r.luckLevels ?? 0;
    out.steadyCooldownMult *= r.steadyCooldownMult ?? 1;
    out.steadyDurationBonus += r.steadyDurationBonus ?? 0;
  }
  return out;
}

export interface CraftCheck {
  ok: boolean;
  reason: 'unknown' | 'crafted' | 'no_trophy' | 'no_pearls' | null;
}

export function getCraftCheck(
  save: Pick<SaveState, 'crafted' | 'trophies' | 'pearls'>,
  recipeId: string
): CraftCheck {
  const r = CRAFT_MAP[recipeId];
  if (!r) return { ok: false, reason: 'unknown' };
  if ((save.crafted ?? []).includes(recipeId)) return { ok: false, reason: 'crafted' };
  if ((save.trophies?.[r.trophyId] ?? 0) < 1) return { ok: false, reason: 'no_trophy' };
  if (save.pearls < r.pearls) return { ok: false, reason: 'no_pearls' };
  return { ok: true, reason: null };
}

/** Craft a recipe: spends the pearls and one trophy. Returns the recipe name, or null if not craftable. */
export function craftRecipe(
  save: Pick<SaveState, 'crafted' | 'trophies' | 'pearls'>,
  recipeId: string
): string | null {
  if (!getCraftCheck(save, recipeId).ok) return null;
  const r = CRAFT_MAP[recipeId];
  save.pearls -= r.pearls;
  save.trophies[r.trophyId] -= 1;
  save.crafted.push(recipeId);
  return r.name;
}
