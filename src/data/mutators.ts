import { getWeekNumber } from './ocean';
import type { MutatorEffects, MutatorId } from '../types';

export interface MutatorDef {
  id: MutatorId;
  name: string;
  icon: string;
  /** One-line player-facing effect. */
  description: string;
  effects: MutatorEffects;
}

export const NEUTRAL_MUTATOR_EFFECTS: Readonly<MutatorEffects> = {
  hazardSpeedMult: 1,
  fishSpeedMult: 1,
  hazardChanceMult: 1,
  fishChanceMult: 1,
  poolCountMult: 1,
  pearlMult: 1,
  shieldsDisabled: false,
  visibilityRadius: 0,
  scoreMult: 1
};

function fx(over: Partial<MutatorEffects>): MutatorEffects {
  return { ...NEUTRAL_MUTATOR_EFFECTS, ...over };
}

/** Rotation order; the active one is picked by week number. */
export const MUTATORS: readonly MutatorDef[] = [
  {
    id: 'swift_currents',
    name: 'Swift Currents',
    icon: '🌊',
    description: 'Fish and patrolling hazards move 35% faster. Score +25%.',
    effects: fx({ hazardSpeedMult: 1.35, fishSpeedMult: 1.35, scoreMult: 1.25 })
  },
  {
    id: 'double_pools',
    name: 'Double Pools',
    icon: '🫧',
    description: 'Twice as many special pools. No score change.',
    effects: fx({ poolCountMult: 2 })
  },
  {
    id: 'no_shields',
    name: 'No Shields',
    icon: '🪢',
    description: 'Shield charges are off, kept pearls count double.',
    effects: fx({ shieldsDisabled: true, pearlMult: 2 })
  },
  {
    id: 'lantern_dark',
    name: 'Lantern Dark',
    icon: '🏮',
    description: 'Only the water near your hook is lit. Score +30%.',
    effects: fx({ visibilityRadius: 230, scoreMult: 1.3 })
  },
  {
    id: 'shoal_season',
    name: 'Shoal Season',
    icon: '🐟',
    description: 'Many more fish crowd the line, with a few more hazards. Score +10%.',
    effects: fx({ fishChanceMult: 1.7, hazardChanceMult: 1.12, scoreMult: 1.1 })
  },
  {
    id: 'calm_waters',
    name: 'Calm Waters',
    icon: '🕊️',
    description: 'Fewer hazards and gentler fish. Score -15%.',
    effects: fx({ hazardChanceMult: 0.7, fishSpeedMult: 0.85, scoreMult: 0.85 })
  }
];

export const MUTATOR_MAP: Record<MutatorId, MutatorDef> = Object.fromEntries(
  MUTATORS.map((m) => [m.id, m])
) as Record<MutatorId, MutatorDef>;

export function isMutatorId(id: unknown): id is MutatorId {
  return typeof id === 'string' && Object.hasOwn(MUTATOR_MAP, id);
}

/** Offset so the mutator does not step in lockstep with the festival on the same week. */
const MUTATOR_WEEK_OFFSET = 3;

/** Deterministic weekly mutator; rolls over on the same Monday boundary as the Pearl Derby and festivals. */
export function getWeekMutator(date: Date = new Date()): MutatorDef {
  const n = MUTATORS.length;
  return MUTATORS[(((getWeekNumber(date) + MUTATOR_WEEK_OFFSET) % n) + n) % n];
}

/** Coarse "Changes in 3d" / "Changes in 5h" text until the next Monday (local) rotation. */
export function describeMutatorRotation(date: Date = new Date()): string {
  const day = date.getDay();
  const daysToMonday = day === 0 ? 1 : 8 - day;
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + daysToMonday);
  const ms = Math.max(0, next.getTime() - date.getTime());
  const hours = Math.ceil(ms / 3_600_000);
  if (hours <= 24) return `Changes in ${Math.max(1, hours)}h`;
  return `Changes in ${Math.ceil(ms / 86_400_000)}d`;
}
