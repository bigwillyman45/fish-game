// Living Ocean (Drop 3): moon phases, weekly Tide Festivals, species mastery stars
// and the Harbor Museum. Pure module: imports types only (never the catalog).
import type { FishSpecies } from '../types';

// ---------------------------------------------------------------------------
// Moon phases
// ---------------------------------------------------------------------------

export type MoonPhaseId =
  | 'new'
  | 'waxing_crescent'
  | 'first_quarter'
  | 'waxing_gibbous'
  | 'full'
  | 'waning_gibbous'
  | 'last_quarter'
  | 'waning_crescent';

export interface MoonPhaseDef {
  id: MoonPhaseId;
  name: string;
  icon: string;
  pearlMult: number;
  luckLevels: number;
  junkPearlMult: number;
  namedRareBonus: number;
}

export const MOON_PHASES: MoonPhaseDef[] = [
  { id: 'new', name: 'New Moon', icon: '🌑', pearlMult: 1, luckLevels: 0, junkPearlMult: 2.5, namedRareBonus: 0.006 },
  { id: 'waxing_crescent', name: 'Waxing Crescent', icon: '🌒', pearlMult: 1.1, luckLevels: 0, junkPearlMult: 1, namedRareBonus: 0 },
  { id: 'first_quarter', name: 'First Quarter', icon: '🌓', pearlMult: 1, luckLevels: 1, junkPearlMult: 1.2, namedRareBonus: 0 },
  { id: 'waxing_gibbous', name: 'Waxing Gibbous', icon: '🌔', pearlMult: 1.15, luckLevels: 0, junkPearlMult: 1, namedRareBonus: 0 },
  { id: 'full', name: 'Full Moon', icon: '🌕', pearlMult: 1.1, luckLevels: 2, junkPearlMult: 1, namedRareBonus: 0.006 },
  { id: 'waning_gibbous', name: 'Waning Gibbous', icon: '🌖', pearlMult: 1.12, luckLevels: 0, junkPearlMult: 1, namedRareBonus: 0 },
  { id: 'last_quarter', name: 'Last Quarter', icon: '🌗', pearlMult: 1, luckLevels: 1, junkPearlMult: 1.5, namedRareBonus: 0.003 },
  { id: 'waning_crescent', name: 'Waning Crescent', icon: '🌘', pearlMult: 1.06, luckLevels: 0, junkPearlMult: 1, namedRareBonus: 0 }
];

export const MOON_MAP: Record<MoonPhaseId, MoonPhaseDef> = Object.fromEntries(
  MOON_PHASES.map((m) => [m.id, m])
) as Record<MoonPhaseId, MoonPhaseDef>;

export const SYNODIC_MONTH_DAYS = 29.530588853;
/** Reference new moon: 2000-01-06T18:14:00Z. */
export const NEW_MOON_REFERENCE_MS = Date.UTC(2000, 0, 6, 18, 14, 0);
const DAY_MS = 86400000;

export function getMoonPhaseIndex(date: Date = new Date()): number {
  const days = (date.getTime() - NEW_MOON_REFERENCE_MS) / DAY_MS;
  const age = ((days % SYNODIC_MONTH_DAYS) + SYNODIC_MONTH_DAYS) % SYNODIC_MONTH_DAYS;
  return Math.floor((age / SYNODIC_MONTH_DAYS) * 8 + 0.5) % 8;
}

export function getMoonPhase(date: Date = new Date()): MoonPhaseDef {
  return MOON_PHASES[getMoonPhaseIndex(date)];
}

/** Short player-facing effect line for a moon phase. */
export function describeMoon(m: MoonPhaseDef): string {
  const parts: string[] = [];
  if (m.pearlMult > 1) parts.push(`dive pearls x${m.pearlMult.toFixed(2)}`);
  if (m.luckLevels > 0) parts.push(`+${m.luckLevels} luck level${m.luckLevels > 1 ? 's' : ''}`);
  if (m.junkPearlMult > 1) parts.push(`junk pearls x${m.junkPearlMult}`);
  if (m.namedRareBonus > 0) parts.push(`+${(m.namedRareBonus * 100).toFixed(1)}% named rare chance`);
  return parts.length ? parts.join(', ') : 'No special effect tonight.';
}

// ---------------------------------------------------------------------------
// Weekly Tide Festival
// ---------------------------------------------------------------------------

export type FestivalId = 'jelly_bloom' | 'meteor_shower' | 'salvage_tide';

export interface FestivalDef {
  id: FestivalId;
  name: string;
  shortName: string;
  icon: string;
  boon: string;
  speciesId: string;
}

export const FESTIVALS: FestivalDef[] = [
  { id: 'jelly_bloom', name: 'Jellyfish Bloom', shortName: 'Jelly Bloom', icon: '🪼', boon: '+1 pearl pool per dive', speciesId: 'moon_jelly' },
  { id: 'meteor_shower', name: 'Meteor Shower', shortName: 'Meteors', icon: '☄️', boon: 'Dive pearls x1.15', speciesId: 'star_fry' },
  { id: 'salvage_tide', name: 'Salvage Tide', shortName: 'Salvage', icon: '⚓', boon: 'Junk pearls x2, junk chance x1.5', speciesId: 'cog_crab' }
];

export const FESTIVAL_MAP: Record<FestivalId, FestivalDef> = Object.fromEntries(
  FESTIVALS.map((f) => [f.id, f])
) as Record<FestivalId, FestivalDef>;

/** Chance that a hooked fish turns out to be this week's festival species. */
export const FESTIVAL_SPECIES_CHANCE = 0.06;

const festivalSpecies = (
  base: Pick<FishSpecies, 'id' | 'name' | 'shape' | 'pattern' | 'bodyColor' | 'bellyColor' | 'finColor' | 'patternColor' | 'eyeColor' | 'glowColor' | 'note'>
): FishSpecies => ({
  zone: 'kelp',
  rarity: 'rare',
  baseSize: 22,
  speed: 0.9,
  depthPref: [0.3, 0.85],
  diveDepthMin: 0.2,
  pearlRate: 18,
  sellValue: 120,
  xpValue: 120,
  fleeStrength: 0.6,
  festival: true,
  ...base
});

export const FESTIVAL_SPECIES: FishSpecies[] = [
  festivalSpecies({
    id: 'moon_jelly',
    name: 'Moon Jelly',
    shape: 'lantern',
    pattern: 'biolum',
    bodyColor: '#cfe6ff',
    bellyColor: '#f4fbff',
    finColor: '#a9c8ff',
    patternColor: '#ffffff',
    eyeColor: '#2b3a6b',
    glowColor: '#bfe0ff',
    note: 'A drifting, softly glowing bloom that only rises when the jellies gather.'
  }),
  festivalSpecies({
    id: 'star_fry',
    name: 'Star Fry',
    shape: 'angel',
    pattern: 'gold_rim',
    bodyColor: '#3b3f9e',
    bellyColor: '#c9c5ff',
    finColor: '#ffe27a',
    patternColor: '#ffe27a',
    eyeColor: '#fff6c2',
    glowColor: '#ffe9a0',
    note: 'A tiny silver-blue fry that follows falling stars down to the surface.'
  }),
  festivalSpecies({
    id: 'cog_crab',
    name: 'Cog Crab',
    shape: 'puffer',
    pattern: 'scales',
    bodyColor: '#b8793c',
    bellyColor: '#f0d2a0',
    finColor: '#8a5a2b',
    patternColor: '#5a3a1a',
    eyeColor: '#1b1b2b',
    note: 'A salvage-loving crab wearing a clockwork shell it found on the tide.'
  })
];

export const FESTIVAL_SPECIES_MAP: Record<string, FishSpecies> = Object.fromEntries(
  FESTIVAL_SPECIES.map((s) => [s.id, s])
);

export function isFestivalSpeciesId(id: string): boolean {
  return Object.hasOwn(FESTIVAL_SPECIES_MAP, id);
}

/** Monday (local) of the week containing d, as a UTC-midnight timestamp of that calendar date. */
function weekMondayUtc(d: Date): number {
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + diff);
}

/** 2024-01-01 is a Monday; the festival rotates one step per local week from it. */
const FESTIVAL_EPOCH_UTC = Date.UTC(2024, 0, 1);

export function getWeekFestivalIndex(date: Date = new Date()): number {
  const weeks = Math.round((weekMondayUtc(date) - FESTIVAL_EPOCH_UTC) / (7 * DAY_MS));
  return ((weeks % 3) + 3) % 3;
}

export function getWeekFestival(date: Date = new Date()): FestivalDef {
  return FESTIVALS[getWeekFestivalIndex(date)];
}

// ---------------------------------------------------------------------------
// Mastery stars
// ---------------------------------------------------------------------------

// getMasteryStars(count) lives in ./hatchery (1 star at 1, 2 at 5, 3 at 15 catches).

/** '★★☆' style display for 0..3 stars. */
export function formatMasteryStars(stars: number): string {
  const s = Math.max(0, Math.min(3, Math.floor(stars)));
  return '★'.repeat(s) + '☆'.repeat(3 - s);
}

// ---------------------------------------------------------------------------
// Harbor Museum
// ---------------------------------------------------------------------------

export interface MuseumMilestone {
  index: number;
  fame: number;
  rewardText: string;
  pearls?: number;
  tankPearlPct?: number;
  divePearlPct?: number;
  luckLevels?: number;
}

export const MUSEUM_MILESTONES: MuseumMilestone[] = [
  { index: 0, fame: 150, rewardText: '+50 pearls', pearls: 50 },
  { index: 1, fame: 400, rewardText: 'Permanent +3% tank pearls', tankPearlPct: 3 },
  { index: 2, fame: 900, rewardText: 'Permanent +5% dive pearls', divePearlPct: 5 },
  { index: 3, fame: 1800, rewardText: '+100 pearls and the Harbor Curator title', pearls: 100 },
  { index: 4, fame: 3200, rewardText: 'Permanent +1 luck level in every dive', luckLevels: 1 }
];

/** Pearls paid for donating a fish (60% of sell value). */
export function getDonatePearls(sellValue: number): number {
  return Math.round(sellValue * 0.6);
}

const claimedSet = (claimed: readonly number[] | undefined): Set<number> => new Set(claimed ?? []);

export function getMuseumTankBonusPct(claimed: readonly number[] | undefined): number {
  const c = claimedSet(claimed);
  return MUSEUM_MILESTONES.reduce((n, m) => n + (c.has(m.index) ? m.tankPearlPct ?? 0 : 0), 0);
}

export function getMuseumDiveBonusPct(claimed: readonly number[] | undefined): number {
  const c = claimedSet(claimed);
  return MUSEUM_MILESTONES.reduce((n, m) => n + (c.has(m.index) ? m.divePearlPct ?? 0 : 0), 0);
}

export function getMuseumLuckBonus(claimed: readonly number[] | undefined): number {
  const c = claimedSet(claimed);
  return MUSEUM_MILESTONES.reduce((n, m) => n + (c.has(m.index) ? m.luckLevels ?? 0 : 0), 0);
}

export function canClaimMuseumMilestone(
  save: { museumFame: number; museumClaimed: readonly number[] },
  index: number
): boolean {
  const m = MUSEUM_MILESTONES[index];
  return !!m && Number.isInteger(index) && !save.museumClaimed.includes(index) && save.museumFame >= m.fame;
}
