// Specialist Reef Tank Roles (pure, DOM-free).
//
// Every species resolves to a TankRoleDef: an explicit `species.tankRole` wins,
// otherwise the role is derived from the species' shape (with a safe 'mentor'
// fallback). The summary folds well-fed roles in the active tank into neutral
// multipliers on freshSave() so existing balance is preserved until the player
// curates a specialist reef.
import { SPECIES_MAP } from './catalog';
import type { FishInstance, FishShape, FishSpecies, SaveState, TankRoleId } from '../types';

export interface TankRoleDef {
  id: TankRoleId;
  name: string;
  icon: string;
  shortDesc: string;
  description: string;
  color: string;
  bg: string;
}

export const TANK_ROLES: TankRoleDef[] = [
  {
    id: 'cleaner',
    name: 'Purifier',
    icon: '🫧',
    shortDesc: 'Restores Water Clarity and slows clouding.',
    description:
      'Grazes algae to restore Water Clarity (+2.5 periodically) and slows clouding (-15% drain per well-fed Purifier, floor 0.55x).',
    color: '#7fe8ff',
    bg: 'rgba(90, 205, 245, 0.22)'
  },
  {
    id: 'harvester',
    name: 'Pearl Diver',
    icon: '💎',
    shortDesc: 'Scoops resting pearl orbs with a bonus.',
    description: 'Swoops down to scoop resting pearl orbs with a +15% pearl bonus.',
    color: '#ffd470',
    bg: 'rgba(255, 196, 61, 0.22)'
  },
  {
    id: 'beacon',
    name: 'Tide Muse',
    icon: '✨',
    shortDesc: 'Pulses light rings that charge Tide Blessing.',
    description: 'Pulses bioluminescent light rings that passively charge Tide Blessing (+3 periodically).',
    color: '#ff9ee2',
    bg: 'rgba(240, 130, 220, 0.22)'
  },
  {
    id: 'forager',
    name: 'Reef Scavenger',
    icon: '🪱',
    shortDesc: 'Digs up tappable Bait and Food bubbles.',
    description: 'Digs near the sandbed to release tappable Bait/Food Forage Bubbles.',
    color: '#ffb07a',
    bg: 'rgba(230, 145, 95, 0.22)'
  },
  {
    id: 'mentor',
    name: 'Shoal Mentor',
    icon: '🎵',
    shortDesc: 'Shares golden bond ripples with tankmates.',
    description:
      'Shares golden bond ripples (+1 Bond XP to tankmates periodically) and boosts feeding bond XP by +15% when swimming with at least 1 tankmate while well-fed.',
    color: '#a6f08c',
    bg: 'rgba(130, 225, 130, 0.22)'
  },
  {
    id: 'guardian',
    name: 'Reef Sentinel',
    icon: '🛡️',
    shortDesc: 'Patrols the reef and flares its spines.',
    description:
      'Patrols & flares spines; a well-fed Reef Sentinel grants +10% Dive Pearls, 8% smaller hazards, and +0.6s Steady Line duration when bonded.',
    color: '#9db8ff',
    bg: 'rgba(120, 150, 240, 0.24)'
  }
];

export const TANK_ROLE_MAP: Record<TankRoleId, TankRoleDef> = Object.fromEntries(
  TANK_ROLES.map((role) => [role.id, role])
) as Record<TankRoleId, TankRoleDef>;

/** Shape-based role fallback used whenever a species has no explicit `tankRole`. */
const SHAPE_ROLE_FALLBACK: Record<FishShape, TankRoleId> = {
  whale: 'guardian',
  turtle: 'cleaner',
  koi: 'cleaner',
  nautilus: 'harvester',
  octopus: 'harvester',
  ray: 'harvester',
  jellyfish: 'beacon',
  lantern: 'beacon',
  eel: 'forager',
  seahorse: 'forager',
  sleek: 'forager',
  betta: 'mentor',
  angel: 'mentor',
  dragon: 'mentor',
  round: 'mentor',
  lionfish: 'guardian',
  puffer: 'guardian'
};

/** Resolve the TankRoleDef for a species object or species id. Falls back to 'mentor'. */
export function getSpeciesTankRole(speciesOrId: FishSpecies | string): TankRoleDef {
  let sp: FishSpecies | undefined;
  if (typeof speciesOrId === 'string') {
    if (Object.hasOwn(SPECIES_MAP, speciesOrId)) sp = SPECIES_MAP[speciesOrId];
  } else if (speciesOrId && typeof speciesOrId === 'object') {
    sp = speciesOrId;
  }
  if (sp) {
    if (sp.tankRole && Object.hasOwn(TANK_ROLE_MAP, sp.tankRole)) return TANK_ROLE_MAP[sp.tankRole];
    if (sp.shape && Object.hasOwn(SHAPE_ROLE_FALLBACK, sp.shape)) return TANK_ROLE_MAP[SHAPE_ROLE_FALLBACK[sp.shape]];
  }
  return TANK_ROLE_MAP.mentor;
}

// Hunger at or above this value counts as well-fed for active Tank Role bonuses.
const WELL_FED_HUNGER = 50;
// Bond XP required for a Sentinel to count as bonded (Companion tier).
const BONDED_XP = 72;

export function isWellFed(f: FishInstance): boolean {
  const hunger = typeof f.hunger === 'number' && Number.isFinite(f.hunger) ? f.hunger : 0;
  return hunger >= WELL_FED_HUNGER;
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

export interface TankRoleSummary {
  /** Distinct roles present among active-tank fish, in TANK_ROLES order. */
  rolesPresent: TankRoleId[];
  /** Total active-tank fish per role (hunger-independent). */
  counts: Record<TankRoleId, number>;
  balancedReef: boolean;
  hasActiveGuardian: boolean;
  hasBondedGuardian: boolean;
  hasActiveMentor: boolean;
  /** Well-fed Purifiers in the active tank. */
  cleanerCount: number;
  tankPearlBonusPct: number;
  bondXpMult: number;
  waterDrainMult: number;
  divePearlMult: number;
  diveXpMult: number;
  hazardRadiusMult: number;
  steadyDurationBonus: number;
  summaryTags: string[];
}

/**
 * Evaluate the active tank's Tank Roles. Returns strictly neutral values on a
 * fresh save (single starter fish: no Balanced Reef, no active Mentor bonus).
 */
export function getTankRoleSummary(save: SaveState): TankRoleSummary {
  const fish: FishInstance[] = Array.isArray(save?.tankFish) ? save.tankFish : [];
  const counts: Record<TankRoleId, number> = {
    cleaner: 0,
    harvester: 0,
    beacon: 0,
    forager: 0,
    mentor: 0,
    guardian: 0
  };

  let hasActiveGuardian = false;
  let hasBondedGuardian = false;
  let hasWellFedMentor = false;
  let cleanerCount = 0;

  for (const f of fish) {
    if (!f || typeof f.speciesId !== 'string') continue;
    const roleId = getSpeciesTankRole(f.speciesId).id;
    counts[roleId] += 1;
    if (!isWellFed(f)) continue;
    if (roleId === 'guardian') {
      hasActiveGuardian = true;
      const xp = typeof f.xp === 'number' && Number.isFinite(f.xp) ? f.xp : 0;
      if (xp >= BONDED_XP) hasBondedGuardian = true;
    } else if (roleId === 'mentor') {
      hasWellFedMentor = true;
    } else if (roleId === 'cleaner') {
      cleanerCount += 1;
    }
  }

  const rolesPresent = TANK_ROLES.map((r) => r.id).filter((id) => counts[id] > 0);
  const balancedReef = rolesPresent.length >= 3;
  const hasActiveMentor = fish.length >= 2 && hasWellFedMentor;

  const tankPearlBonusPct = balancedReef ? 12 : 0;
  const bondXpMult = hasActiveMentor ? 1.15 : 1;
  const waterDrainMult = round6(Math.max(0.55, 1 - cleanerCount * 0.15));
  const divePearlMult = round6((hasActiveGuardian ? 1.1 : 1) * (balancedReef ? 1.08 : 1));
  const diveXpMult = balancedReef ? 1.05 : 1;
  const hazardRadiusMult = hasActiveGuardian ? 0.92 : 1;
  const steadyDurationBonus = hasBondedGuardian ? 0.6 : 0;

  const summaryTags: string[] = [];
  if (balancedReef) summaryTags.push('Balanced Reef');
  if (hasActiveGuardian) summaryTags.push('Sentinel Ward');
  if (hasBondedGuardian) summaryTags.push('Bonded Sentinel');

  return {
    rolesPresent,
    counts,
    balancedReef,
    hasActiveGuardian,
    hasBondedGuardian,
    hasActiveMentor,
    cleanerCount,
    tankPearlBonusPct,
    bondXpMult,
    waterDrainMult,
    divePearlMult,
    diveXpMult,
    hazardRadiusMult,
    steadyDurationBonus,
    summaryTags
  };
}
