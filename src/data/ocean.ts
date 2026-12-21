// Living Ocean (Drop 3): moon phases, weekly Tide Festivals, species mastery stars
// and the Harbor Museum. Plus Drop 6: hourly weather, expanded festivals and the
// Festival Token Stall. Pure module: imports types only (never the catalog).
import type { DiveResult, FishSpecies, LureId } from '../types';
import type { AccessoryId, DyeId } from './customization';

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
// Hourly Ocean Weather (Drop 6)
// ---------------------------------------------------------------------------

export type WeatherId = 'sunburst' | 'reef_drizzle' | 'biolum_fog' | 'spring_tide' | 'starfall';

export interface WeatherDef {
  id: WeatherId;
  name: string;
  shortName: string;
  icon: string;
  pearlMult: number;
  xpMult: number;
  luckLevels: number;
  poolBonus: number;
  depthBonusMeters: number;
  namedRareBonus: number;
  sizeBonus: number;
}

export const WEATHERS: WeatherDef[] = [
  {
    id: 'sunburst',
    name: 'Sunburst',
    shortName: 'Sunburst',
    icon: '☀️',
    pearlMult: 1,
    xpMult: 1.1,
    luckLevels: 0,
    poolBonus: 0,
    depthBonusMeters: 0,
    namedRareBonus: 0,
    sizeBonus: 0
  },
  {
    id: 'reef_drizzle',
    name: 'Reef Drizzle',
    shortName: 'Drizzle',
    icon: '🌧️',
    pearlMult: 1,
    xpMult: 1,
    luckLevels: 0,
    poolBonus: 1,
    depthBonusMeters: 0,
    namedRareBonus: 0,
    sizeBonus: 0.05
  },
  {
    id: 'biolum_fog',
    name: 'Biolum Fog',
    shortName: 'Biolum Fog',
    icon: '🌫️',
    pearlMult: 1,
    xpMult: 1,
    luckLevels: 1,
    poolBonus: 0,
    depthBonusMeters: 0,
    namedRareBonus: 0.004,
    sizeBonus: 0
  },
  {
    id: 'spring_tide',
    name: 'Spring Tide',
    shortName: 'Spring Tide',
    icon: '🌊',
    pearlMult: 1.08,
    xpMult: 1,
    luckLevels: 0,
    poolBonus: 0,
    depthBonusMeters: 6,
    namedRareBonus: 0,
    sizeBonus: 0
  },
  {
    id: 'starfall',
    name: 'Starfall',
    shortName: 'Starfall',
    icon: '🌠',
    pearlMult: 1.12,
    xpMult: 1.1,
    luckLevels: 0,
    poolBonus: 0,
    depthBonusMeters: 0,
    namedRareBonus: 0,
    sizeBonus: 0
  }
];

export const WEATHER_MAP: Record<WeatherId, WeatherDef> = Object.fromEntries(
  WEATHERS.map((w) => [w.id, w])
) as Record<WeatherId, WeatherDef>;

export function isWeatherId(v: unknown): v is WeatherId {
  return typeof v === 'string' && Object.hasOwn(WEATHER_MAP, v);
}

export function getOceanWeatherIndex(date: Date = new Date()): number {
  const hourNum = Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()) / 3600000
  );
  const n = WEATHERS.length;
  return ((hourNum % n) + n) % n;
}

export function getOceanWeather(date: Date = new Date()): WeatherDef {
  return WEATHERS[getOceanWeatherIndex(date)];
}

/** Short player-facing effect line for a weather condition. */
export function describeWeather(w: WeatherDef): string {
  const parts: string[] = [];
  if (w.pearlMult !== 1) parts.push(`dive pearls x${w.pearlMult.toFixed(2)}`);
  if (w.xpMult !== 1) parts.push(`+${Math.round((w.xpMult - 1) * 100)}% dive XP`);
  if (w.luckLevels > 0) parts.push(`+${w.luckLevels} luck level${w.luckLevels > 1 ? 's' : ''}`);
  if (w.poolBonus > 0) parts.push(`+${w.poolBonus} pearl pool${w.poolBonus > 1 ? 's' : ''} per dive`);
  if (w.depthBonusMeters > 0) parts.push(`+${w.depthBonusMeters}m depth`);
  if (w.namedRareBonus > 0) parts.push(`+${(w.namedRareBonus * 100).toFixed(1)}% named rare chance`);
  if (w.sizeBonus > 0) parts.push(`+${Math.round(w.sizeBonus * 100)}% fish size`);
  return parts.length ? parts.join(', ') : 'No special effect.';
}

// ---------------------------------------------------------------------------
// Weekly Tide Festival
// ---------------------------------------------------------------------------

export type FestivalId =
  | 'jelly_bloom'
  | 'meteor_shower'
  | 'salvage_tide'
  | 'coral_spawning'
  | 'abyssal_aurora'
  | 'crab_migration';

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
  { id: 'salvage_tide', name: 'Salvage Tide', shortName: 'Salvage', icon: '⚓', boon: 'Junk pearls x2, junk chance x1.5', speciesId: 'cog_crab' },
  { id: 'coral_spawning', name: 'Coral Spawning', shortName: 'Spawning', icon: '🪸', boon: '+1 luck level & +10% fish size', speciesId: 'polyp_sprite' },
  { id: 'abyssal_aurora', name: 'Abyssal Aurora', shortName: 'Aurora', icon: '🌌', boon: '+15% dive XP & +0.5% named rare chance', speciesId: 'aurora_kite' },
  { id: 'crab_migration', name: 'Crab Migration', shortName: 'Crab March', icon: '🦀', boon: 'Steady Line +1.0s & +2 Festival Tokens on dives', speciesId: 'march_shell' }
];

export const FESTIVAL_MAP: Record<FestivalId, FestivalDef> = Object.fromEntries(
  FESTIVALS.map((f) => [f.id, f])
) as Record<FestivalId, FestivalDef>;

export function isFestivalId(v: unknown): v is FestivalId {
  return typeof v === 'string' && Object.hasOwn(FESTIVAL_MAP, v);
}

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
  }),
  festivalSpecies({
    id: 'polyp_sprite',
    name: 'Polyp Sprite',
    shape: 'seahorse',
    pattern: 'biolum',
    bodyColor: '#ff7aa2',
    bellyColor: '#ffe5f0',
    finColor: '#ffd466',
    patternColor: '#fff3b0',
    eyeColor: '#2b1b3d',
    glowColor: '#ff9ec7',
    note: 'A jewel-bright seahorse drifting along coral spawning clouds.'
  }),
  festivalSpecies({
    id: 'aurora_kite',
    name: 'Aurora Kite',
    shape: 'ray',
    pattern: 'ombre',
    bodyColor: '#2ae0b8',
    bellyColor: '#d8fffa',
    finColor: '#9c7aff',
    patternColor: '#c8f5ff',
    eyeColor: '#102438',
    glowColor: '#7ef7ff',
    note: 'A ribbon-winged ray that trails emerald aurora ribbons through the deep.'
  }),
  festivalSpecies({
    id: 'march_shell',
    name: 'Marching Hermit',
    shape: 'turtle',
    pattern: 'chevron',
    bodyColor: '#e0623c',
    bellyColor: '#ffe0b8',
    finColor: '#ff9f5a',
    patternColor: '#ffd466',
    eyeColor: '#241612',
    glowColor: '#ffbe82',
    note: 'A stout migrating shellback marching across coastal ridges in autumn tides.'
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

/** Whole local weeks since the shared 2024-01-01 epoch (same boundary as the Pearl Derby week key). */
export function getWeekNumber(date: Date = new Date()): number {
  return Math.round((weekMondayUtc(date) - FESTIVAL_EPOCH_UTC) / (7 * DAY_MS));
}

export function getWeekFestivalIndex(date: Date = new Date()): number {
  const weeks = getWeekNumber(date);
  const n = FESTIVALS.length;
  return ((weeks % n) + n) % n;
}

export function getWeekFestival(date: Date = new Date()): FestivalDef {
  return FESTIVALS[getWeekFestivalIndex(date)];
}

// ---------------------------------------------------------------------------
// Festival Token Stall (Drop 6)
// ---------------------------------------------------------------------------

export interface FestivalOffer {
  id: string;
  festivalId: FestivalId;
  name: string;
  icon: string;
  description: string;
  tokenCost: number;
  repeatable: boolean;
  lureId?: LureId;
  lureCount?: number;
  baitGain?: number;
  foodGain?: number;
  pearlsGain?: number;
  dyeId?: DyeId;
  accessoryId?: AccessoryId;
}

export const FESTIVAL_OFFERS: FestivalOffer[] = [
  // Jellyfish Bloom
  {
    id: 'jb_lure',
    festivalId: 'jelly_bloom',
    name: 'Pearl Magnet Lure ×2',
    icon: '🫧',
    description: 'Two Pearl Magnet Lures: +25% pearls collected during a dive.',
    tokenCost: 6,
    repeatable: true,
    lureId: 'pearl',
    lureCount: 2
  },
  {
    id: 'jb_rations',
    festivalId: 'jelly_bloom',
    name: 'Bloom Rations',
    icon: '🍱',
    description: '+4 bait worms and +4 fish food.',
    tokenCost: 4,
    repeatable: true,
    baitGain: 4,
    foodGain: 4
  },
  {
    id: 'jb_dye',
    festivalId: 'jelly_bloom',
    name: 'Frost Dye',
    icon: '🎨',
    description: 'Unlocks the Frost colour set for your fish.',
    tokenCost: 10,
    repeatable: false,
    dyeId: 'frost'
  },
  {
    id: 'jb_acc',
    festivalId: 'jelly_bloom',
    name: 'Pearl Necklace',
    icon: '📿',
    description: 'Unlocks the Pearl Necklace accessory.',
    tokenCost: 12,
    repeatable: false,
    accessoryId: 'pearl_chain'
  },

  // Meteor Shower
  {
    id: 'ms_lure',
    festivalId: 'meteor_shower',
    name: "Siren's Charm ×2",
    icon: '🧜',
    description: "Two Siren's Charms: +2 luck levels for one cast each.",
    tokenCost: 6,
    repeatable: true,
    lureId: 'siren',
    lureCount: 2
  },
  {
    id: 'ms_satchel',
    festivalId: 'meteor_shower',
    name: 'Meteor Pearl Satchel',
    icon: '💰',
    description: '+120 pearls.',
    tokenCost: 8,
    repeatable: true,
    pearlsGain: 120
  },
  {
    id: 'ms_dye',
    festivalId: 'meteor_shower',
    name: 'Midnight Dye',
    icon: '🎨',
    description: 'Unlocks the Midnight colour set for your fish.',
    tokenCost: 10,
    repeatable: false,
    dyeId: 'midnight'
  },
  {
    id: 'ms_acc',
    festivalId: 'meteor_shower',
    name: 'Abyssal Halo',
    icon: '😇',
    description: 'Unlocks the Abyssal Halo accessory.',
    tokenCost: 14,
    repeatable: false,
    accessoryId: 'halo'
  },

  // Salvage Tide
  {
    id: 'st_lure',
    festivalId: 'salvage_tide',
    name: 'Deep Diver Lure ×2',
    icon: '🪝',
    description: 'Two Deep Diver Lures: +8m of extra line for one cast each.',
    tokenCost: 6,
    repeatable: true,
    lureId: 'deep',
    lureCount: 2
  },
  {
    id: 'st_rations',
    festivalId: 'salvage_tide',
    name: 'Salvage Rations',
    icon: '🍱',
    description: '+4 bait worms and +4 fish food.',
    tokenCost: 4,
    repeatable: true,
    baitGain: 4,
    foodGain: 4
  },
  {
    id: 'st_dye',
    festivalId: 'salvage_tide',
    name: 'Gilded Dye',
    icon: '🎨',
    description: 'Unlocks the Gilded colour set for your fish.',
    tokenCost: 10,
    repeatable: false,
    dyeId: 'gilded'
  },
  {
    id: 'st_acc',
    festivalId: 'salvage_tide',
    name: "Captain's Hat",
    icon: '⚓',
    description: "Unlocks the Captain's Hat accessory.",
    tokenCost: 12,
    repeatable: false,
    accessoryId: 'captain_hat'
  },

  // Coral Spawning
  {
    id: 'cs_lure',
    festivalId: 'coral_spawning',
    name: 'Chum Satchel ×2',
    icon: '🦐',
    description: 'Two Chum Satchels: +1 dive pool and +15% larger fish for one cast each.',
    tokenCost: 8,
    repeatable: true,
    lureId: 'feast_chum',
    lureCount: 2
  },
  {
    id: 'cs_rations',
    festivalId: 'coral_spawning',
    name: 'Coral Rations',
    icon: '🍱',
    description: '+4 bait worms and +4 fish food.',
    tokenCost: 4,
    repeatable: true,
    baitGain: 4,
    foodGain: 4
  },
  {
    id: 'cs_dye',
    festivalId: 'coral_spawning',
    name: 'Sakura Dye',
    icon: '🎨',
    description: 'Unlocks the Sakura colour set for your fish.',
    tokenCost: 10,
    repeatable: false,
    dyeId: 'sakura'
  },
  {
    id: 'cs_acc',
    festivalId: 'coral_spawning',
    name: 'Hibiscus Clip',
    icon: '🌺',
    description: 'Unlocks the Hibiscus Clip accessory.',
    tokenCost: 10,
    repeatable: false,
    accessoryId: 'hibiscus'
  },

  // Abyssal Aurora
  {
    id: 'aa_lure',
    festivalId: 'abyssal_aurora',
    name: 'Leviathan Bell ×2',
    icon: '🔔',
    description: 'Two Leviathan Bells: +10 effective skill and +32% Leviathan chance for one cast each.',
    tokenCost: 9,
    repeatable: true,
    lureId: 'leviathan_bait',
    lureCount: 2
  },
  {
    id: 'aa_satchel',
    festivalId: 'abyssal_aurora',
    name: 'Aurora Pearl Satchel',
    icon: '💰',
    description: '+150 pearls.',
    tokenCost: 9,
    repeatable: true,
    pearlsGain: 150
  },
  {
    id: 'aa_dye',
    festivalId: 'abyssal_aurora',
    name: 'Abyssal Dye',
    icon: '🎨',
    description: 'Unlocks the Abyssal colour set for your fish.',
    tokenCost: 12,
    repeatable: false,
    dyeId: 'abyssal'
  },
  {
    id: 'aa_acc',
    festivalId: 'abyssal_aurora',
    name: 'Dapper Top Hat',
    icon: '🎩',
    description: 'Unlocks the Dapper Top Hat accessory.',
    tokenCost: 12,
    repeatable: false,
    accessoryId: 'top_hat'
  },

  // Crab Migration
  {
    id: 'cm_lure',
    festivalId: 'crab_migration',
    name: 'Glimmer Lure ×2',
    icon: '✨',
    description: 'Two Glimmer Lures: +15 effective skill for one cast each.',
    tokenCost: 5,
    repeatable: true,
    lureId: 'glimmer',
    lureCount: 2
  },
  {
    id: 'cm_satchel',
    festivalId: 'crab_migration',
    name: 'Crab Pearl Satchel',
    icon: '💰',
    description: '+120 pearls.',
    tokenCost: 8,
    repeatable: true,
    pearlsGain: 120
  },
  {
    id: 'cm_dye',
    festivalId: 'crab_migration',
    name: 'Ember Dye',
    icon: '🎨',
    description: 'Unlocks the Ember colour set for your fish.',
    tokenCost: 10,
    repeatable: false,
    dyeId: 'ember'
  },
  {
    id: 'cm_acc',
    festivalId: 'crab_migration',
    name: 'Reef Shades',
    icon: '🕶️',
    description: 'Unlocks the Reef Shades accessory.',
    tokenCost: 11,
    repeatable: false,
    accessoryId: 'sunglasses'
  }
];

export const FESTIVAL_OFFER_MAP: Record<string, FestivalOffer> = Object.fromEntries(
  FESTIVAL_OFFERS.map((o) => [o.id, o])
);

export function getFestivalStallOffers(festivalId: FestivalId): FestivalOffer[] {
  return FESTIVAL_OFFERS.filter((o) => o.festivalId === festivalId);
}

/** Festival Tokens earned by a finished dive (Sunken Reliquary bonus tokens are kept even on a snap). */
export function getDiveFestivalTokens(result: DiveResult, festivalId: FestivalId): number {
  const bonus = Math.max(0, Math.round(result.bonusTokens ?? 0));
  if (result.snapped) return bonus;
  const base = result.catches.length > 0 ? (festivalId === 'crab_migration' ? 4 : 2) : 0;
  const festivalCatches = result.catches.filter((c) => isFestivalSpeciesId(c.speciesId)).length;
  return base + 3 * festivalCatches + bonus;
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
  { index: 4, fame: 3200, rewardText: 'Permanent +1 luck level in every dive', luckLevels: 1 },
  { index: 5, fame: 5000, rewardText: 'Curator Opal dye' },
  { index: 6, fame: 7500, rewardText: 'Curator Lantern decor (+16% pearls)' },
  { index: 7, fame: 10000, rewardText: 'Curator Eclipse dye and 1,000 pearls', pearls: 1000 }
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
