import { RARITY_META, SPECIES, SPECIES_MAP, ZONE_MAP, getHookCapacity, getZoneSpecies } from './data/catalog';
import { hashString } from './data/fishing';
import { getWeekFestival } from './data/ocean';
import { getCatchRarity } from './gameLogic';
import type { DiveResult, FishSpecies, Rarity, SaveState, ZoneId } from './types';
import { mulberry32 } from './race';

export const CUP_ROUNDS = 3;
export const CUP_CASTS_PER_ROUND = 3;
export const CUP_ANGLER_COUNT = 8;
export const CUP_RIVAL_COUNT = 7;
export const CUP_RIVAL_SNAP_CHANCE = 0.1;
export const CUP_ROUND_NAMES = ['Quarterfinal', 'Semifinal', 'Final'] as const;

/** Kept catches score their rarity value multiplied by size factor. */
export const CUP_RARITY_POINTS: Record<Rarity, number> = {
  common: 10,
  uncommon: 24,
  rare: 60,
  mythic: 160
};

export type CupRound = 0 | 1 | 2;
export type CupMatchStatus = 'playing' | 'won' | 'lost';
export type CupSummaryStatus = 'champion' | 'eliminated' | 'withdrawn' | 'expired';
export type CupDecidedBy = 'score' | 'depth' | 'sudden_death';

export interface CupAngler {
  id: string;
  seed: number;
  name: string;
  speciesId: string;
  title: string;
  isPlayer?: boolean;
}

export interface CupRivalTemplate {
  name: string;
  title: string;
  speciesId: string;
}

export const CUP_RIVAL_POOL: CupRivalTemplate[] = [
  { name: 'Mira Tidecaller', title: 'Harbour Regular', speciesId: 'lagoon_tang' },
  { name: 'Old Brack', title: 'Dock Veteran', speciesId: 'cloud_puffer' },
  { name: 'Sable Finn', title: 'Reef Angler', speciesId: 'jade_seahorse' },
  { name: 'Pearl Juno', title: 'Pearl Diver', speciesId: 'peach_butterfly' },
  { name: 'Captain Rook', title: 'Jetty Captain', speciesId: 'prism_betta' },
  { name: 'Nori Drift', title: 'Kelp Forager', speciesId: 'leafy_ray' },
  { name: 'Wren Kelp', title: 'Tide Watcher', speciesId: 'moss_minnow' },
  { name: 'Luma Reef', title: 'Lantern Keeper', speciesId: 'amber_damsel' },
  { name: 'Gale Stern', title: 'Storm Caster', speciesId: 'ribbon_eel' },
  { name: 'Pip Coral', title: 'Cove Regular', speciesId: 'crown_lionfish' },
  { name: 'Hollis Brine', title: 'Old Salt', speciesId: 'sunspot_koi' },
  { name: 'Tessa Shoal', title: 'Shoal Runner', speciesId: 'brass_goby' }
];

export interface CupCatchScore {
  speciesId: string;
  sizeFactor: number;
  points: number;
  rarity: Rarity;
}

export interface CupPlayerCast {
  castIndex: number;
  zoneId: ZoneId;
  score: number;
  /** Deepest successful (un-snapped) cast depth used for the tiebreak; 0 when snapped. */
  depth: number;
  maxDepth: number;
  snapped: boolean;
  catches: CupCatchScore[];
  suddenDeath: boolean;
  at: number;
}

export interface CupRivalCast {
  castIndex: number;
  zoneId: ZoneId;
  score: number;
  /** Deepest successful (un-snapped) cast depth used for the tiebreak; 0 when snapped. */
  depth: number;
  maxDepth: number;
  snapped: boolean;
  catches: CupCatchScore[];
  suddenDeath: boolean;
  seed: number;
}

export interface CupSuddenDeath {
  playerCasts: CupPlayerCast[];
  rivalCasts: CupRivalCast[];
}

export interface CupMatch {
  round: CupRound;
  opponentId: string;
  opponentName: string;
  opponentSpeciesId: string;
  opponentTitle: string;
  opponentSeed: number;
  playerCasts: CupPlayerCast[];
  rivalCasts: CupRivalCast[];
  suddenDeath: CupSuddenDeath | null;
  status: CupMatchStatus;
  decidedBy: CupDecidedBy | null;
}

export interface CupSideResult {
  round: CupRound;
  aId: string;
  bId: string;
  winnerId: string;
  aScore: number;
  bScore: number;
}

export interface CupBracket {
  id: string;
  seed: number;
  weekKey: string;
  practice: boolean;
  createdAt: number;
  anglers: CupAngler[];
  opponents: string[];
  sideResults: CupSideResult[];
  round: CupRound;
  matches: CupMatch[];
}

export interface CupTitleAward {
  id: string;
  label: string;
  weekKey: string;
  wonAt: number;
  entryId: string;
}

export interface CupMatchSummary {
  round: CupRound;
  opponentId: string;
  opponentName: string;
  opponentSpeciesId: string;
  playerScore: number;
  rivalScore: number;
  playerDepth: number;
  rivalDepth: number;
  playerCasts: number;
  rivalCasts: number;
  outcome: 'won' | 'lost' | 'pending';
  decidedBy: CupDecidedBy | null;
}

export interface CupSummary {
  id: string;
  seed: number;
  weekKey: string;
  practice: boolean;
  status: CupSummaryStatus;
  roundReached: CupRound;
  wins: number;
  startedAt: number;
  endedAt: number;
  titleLabel: string | null;
  trophyAwarded: boolean;
  note: string;
  matches: CupMatchSummary[];
}

export interface CupState {
  weekKey: string;
  attempts: number;
  practiceRuns: number;
  trophies: number;
  titles: CupTitleAward[];
  activeTitleId: string | null;
  bracket: CupBracket | null;
  last: CupSummary | null;
  notice: string | null;
}

export interface CupCastOutcome {
  scored: boolean;
  expiredWeek?: boolean;
  cast?: CupPlayerCast;
  rivalCast?: CupRivalCast;
  matchStatus?: CupMatchStatus;
  awaitingSuddenDeath?: boolean;
  advanced?: boolean;
  champion?: boolean;
  eliminated?: boolean;
  trophyAwarded?: boolean;
  title?: CupTitleAward | null;
  summary?: CupSummary | null;
  note?: string;
}

export interface CupMatchTotals {
  playerTotal: number;
  rivalTotal: number;
  playerDepth: number;
  rivalDepth: number;
  playerCasts: number;
  rivalCasts: number;
  regulationComplete: boolean;
  suddenDeath: boolean;
}

// ---------------------------------------------------------------------------
// Small sanitize helpers
// ---------------------------------------------------------------------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function safeNum(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function nonNegNum(v: unknown, fallback = 0): number {
  return Math.max(0, safeNum(v, fallback));
}

function nonNegInt(v: unknown, fallback = 0): number {
  return Math.floor(nonNegNum(v, fallback));
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = Math.floor(safeNum(v, fallback));
  return Math.max(min, Math.min(max, n));
}

function safeString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function isZoneId(v: unknown): v is ZoneId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(ZONE_MAP, v);
}

function isRarity(v: unknown): v is Rarity {
  return v === 'common' || v === 'uncommon' || v === 'rare' || v === 'mythic';
}

// ---------------------------------------------------------------------------
// Scoring and cast simulation
// ---------------------------------------------------------------------------

export function cupPointsForCatch(speciesId: string, sizeFactor: number): number {
  const rarity = getCatchRarity(speciesId);
  const base = CUP_RARITY_POINTS[rarity] ?? CUP_RARITY_POINTS.common;
  const size = Math.max(0.5, Math.min(1.6, Number.isFinite(sizeFactor) ? sizeFactor : 1));
  return Math.max(1, Math.round(base * size));
}

export function scoreCupCatches(
  catches: readonly { speciesId: string; sizeFactor: number }[]
): { catches: CupCatchScore[]; score: number } {
  const out: CupCatchScore[] = [];
  let score = 0;
  for (const item of catches) {
    const speciesId = typeof item?.speciesId === 'string' ? item.speciesId : '';
    if (!speciesId) continue;
    const sizeFactor = Math.max(0.5, Math.min(1.6, Number.isFinite(item.sizeFactor) ? item.sizeFactor : 1));
    const points = cupPointsForCatch(speciesId, sizeFactor);
    const rarity = getCatchRarity(speciesId);
    out.push({ speciesId, sizeFactor, points, rarity });
    score += points;
  }
  return { catches: out, score };
}

/** Score a finished normal cast for the Cup: only landed (kept) catches count. */
export function scoreCupCast(
  result: DiveResult,
  at: number = 0,
  castIndex: number = 0,
  suddenDeath: boolean = false
): CupPlayerCast {
  const scored = scoreCupCatches(Array.isArray(result?.catches) ? result.catches : []);
  const snapped = !!result?.snapped;
  const maxDepth = Math.max(0, safeNum(result?.maxDepth, 0));
  return {
    castIndex: Math.max(0, Math.floor(castIndex)),
    zoneId: isZoneId(result?.zoneId) ? result.zoneId : 'shallow',
    score: scored.score,
    depth: snapped ? 0 : maxDepth,
    maxDepth,
    snapped,
    catches: scored.catches,
    suddenDeath,
    at: nonNegNum(at, 0)
  };
}

export interface RivalCastSimInput {
  zoneId: ZoneId;
  maxLineDepth: number;
  capacity: number;
  seed: number;
  castIndex: number;
  suddenDeath: boolean;
}

function pickWeightedSpecies(
  pool: readonly FishSpecies[],
  weights: Record<Rarity, number>,
  rng: () => number
): FishSpecies {
  let total = 0;
  for (const sp of pool) total += weights[sp.rarity];
  let roll = rng() * total;
  for (const sp of pool) {
    roll -= weights[sp.rarity];
    if (roll <= 0) return sp;
  }
  return pool[pool.length - 1];
}

/**
 * Generate a seeded rival cast under the same zone, line depth and hook capacity as the
 * player's cast. Same inputs always produce the exact same cast, so a reload cannot
 * change a rival's score.
 */
export function simulateRivalCast(input: RivalCastSimInput): CupRivalCast {
  const zone = isZoneId(input.zoneId) ? ZONE_MAP[input.zoneId] : ZONE_MAP.shallow;
  const zoneId = zone.id;
  const maxLine = Math.max(1, safeNum(input.maxLineDepth, zone.maxDepthMeters));
  const capacity = Math.max(1, Math.min(12, Math.floor(safeNum(input.capacity, 2))));
  const rng = mulberry32((Number.isFinite(input.seed) ? input.seed : 1) >>> 0);

  const zoneMax = Math.max(1, zone.maxDepthMeters);
  const effectiveMax = Math.min(maxLine, zoneMax);
  const snapped = rng() < CUP_RIVAL_SNAP_CHANCE;
  const landed = snapped ? Math.floor(rng() * capacity) : capacity;

  const reachFrac = Math.max(
    0.2,
    Math.min(1, (maxLine - zone.startDepthMeters) / Math.max(1, zone.maxDepthMeters - zone.startDepthMeters))
  );
  const depthFrac = Math.min(1, 0.25 + reachFrac * 0.75);
  const zoneSpecies = getZoneSpecies(zoneId);
  let pool = zoneSpecies.filter((sp) => sp.diveDepthMin <= 0.15 + depthFrac * 0.85);
  if (pool.length === 0) pool = zoneSpecies;
  if (pool.length === 0) {
    pool = SPECIES.filter((sp) => sp.zone === zoneId);
  }
  if (pool.length === 0) pool = SPECIES.slice(0, 1);

  const weights: Record<Rarity, number> = {
    common: Math.max(26, RARITY_META.common.weight - depthFrac * 26),
    uncommon: RARITY_META.uncommon.weight + depthFrac * 10,
    rare: RARITY_META.rare.weight + depthFrac * 12,
    mythic: RARITY_META.mythic.weight + depthFrac * 6
  };

  const catches: CupCatchScore[] = [];
  let score = 0;
  for (let i = 0; i < landed; i++) {
    const species = pickWeightedSpecies(pool, weights, rng);
    const sizeFactor = Math.round((0.84 + rng() * 0.42) * 100) / 100;
    const points = cupPointsForCatch(species.id, sizeFactor);
    catches.push({ speciesId: species.id, sizeFactor, points, rarity: species.rarity });
    score += points;
  }

  const rawDepth = snapped
    ? Math.round(rng() * effectiveMax * 0.7 * 10) / 10
    : Math.round(effectiveMax * 10) / 10;

  return {
    castIndex: Math.max(0, Math.floor(safeNum(input.castIndex, 0))),
    zoneId,
    score,
    depth: snapped ? 0 : rawDepth,
    maxDepth: rawDepth,
    snapped,
    catches,
    suddenDeath: !!input.suddenDeath,
    seed: (Number.isFinite(input.seed) ? input.seed : 1) >>> 0
  };
}

// ---------------------------------------------------------------------------
// Seeded roster and bracket construction
// ---------------------------------------------------------------------------

export function createCupAnglers(seed: number, weekKey: string): CupAngler[] {
  const rng = mulberry32((hashString(`cup:anglers:${seed}:${weekKey}`) ^ 0x9e3779b9) >>> 0);
  const pool = CUP_RIVAL_POOL.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picked = pool.slice(0, CUP_RIVAL_COUNT);
  const rivals: CupAngler[] = picked.map((entry, index) => ({
    id: `r${index + 1}`,
    seed: index + 1,
    name: entry.name,
    speciesId: SPECIES_MAP[entry.speciesId] ? entry.speciesId : 'lagoon_tang',
    title: entry.title
  }));
  const player: CupAngler = {
    id: 'you',
    seed: CUP_ANGLER_COUNT,
    name: 'You',
    speciesId: 'tangerine_clown',
    title: 'Challenger',
    isPlayer: true
  };
  return [...rivals, player];
}

export function cupRoundName(round: number): string {
  return CUP_ROUND_NAMES[Math.max(0, Math.min(CUP_ROUND_NAMES.length - 1, Math.floor(round)))] ?? 'Round';
}

export function cupAnglerById(anglers: readonly CupAngler[], id: string): CupAngler | null {
  return anglers.find((a) => a.id === id) ?? null;
}

function cupAnglerBySeed(anglers: readonly CupAngler[], seed: number): CupAngler | null {
  return anglers.find((a) => a.seed === seed) ?? null;
}

function simulateSideDuel(
  seed: number,
  weekKey: string,
  round: CupRound,
  a: CupAngler,
  b: CupAngler
): CupSideResult {
  const scoreFor = (angler: CupAngler): number => {
    const rng = mulberry32((hashString(`cup:side:${seed}:${weekKey}:r${round}:${angler.id}`) ^ 0x27d4eb2f) >>> 0);
    let total = 0;
    for (let i = 0; i < CUP_CASTS_PER_ROUND; i++) total += 26 + Math.floor(rng() * 58);
    return total;
  };
  const aScore = scoreFor(a);
  const bScore = scoreFor(b);
  let winnerId = a.id;
  if (bScore > aScore) winnerId = b.id;
  else if (bScore === aScore) {
    // Deterministic coin flip only when the simulated totals are level.
    const flip = hashString(`cup:side-tie:${seed}:${weekKey}:r${round}:${a.id}:${b.id}`) >>> 0;
    winnerId = flip % 2 === 0 ? a.id : b.id;
  }
  return { round, aId: a.id, bId: b.id, winnerId, aScore, bScore };
}

/** Full 8-angler bracket: seed 8 (you) vs seed 1, with the other six seeds on the other lines. */
export function createCupBracketSides(
  seed: number,
  weekKey: string,
  anglers: readonly CupAngler[]
): { opponents: string[]; sideResults: CupSideResult[] } {
  const bySeed = (n: number): CupAngler => cupAnglerBySeed(anglers, n) ?? anglers[Math.max(0, anglers.length - 1)];
  const seed1 = bySeed(1);
  const qf45 = simulateSideDuel(seed, weekKey, 0, bySeed(4), bySeed(5));
  const qf27 = simulateSideDuel(seed, weekKey, 0, bySeed(2), bySeed(7));
  const qf36 = simulateSideDuel(seed, weekKey, 0, bySeed(3), bySeed(6));
  const sfA = cupAnglerById(anglers, qf27.winnerId) ?? bySeed(2);
  const sfB = cupAnglerById(anglers, qf36.winnerId) ?? bySeed(3);
  const sfOther = simulateSideDuel(seed, weekKey, 1, sfA, sfB);
  return {
    opponents: [seed1.id, qf45.winnerId, sfOther.winnerId],
    sideResults: [qf45, qf27, qf36, sfOther]
  };
}

function createMatch(
  round: CupRound,
  anglers: readonly CupAngler[],
  opponents: readonly string[]
): CupMatch {
  const wantedId = opponents[round] ?? opponents[0] ?? 'r1';
  const angler = cupAnglerById(anglers, wantedId) ?? anglers[0];
  return {
    round,
    opponentId: angler.id,
    opponentName: angler.name,
    opponentSpeciesId: angler.speciesId,
    opponentTitle: angler.title,
    opponentSeed: angler.seed,
    playerCasts: [],
    rivalCasts: [],
    suddenDeath: null,
    status: 'playing',
    decidedBy: null
  };
}

export function cupMatchTotals(match: CupMatch): CupMatchTotals {
  const playerTotal = match.playerCasts.reduce((sum, c) => sum + c.score, 0);
  const rivalTotal = match.rivalCasts.reduce((sum, c) => sum + c.score, 0);
  const playerDepth = match.playerCasts.reduce((best, c) => Math.max(best, c.depth), 0);
  const rivalDepth = match.rivalCasts.reduce((best, c) => Math.max(best, c.depth), 0);
  return {
    playerTotal,
    rivalTotal,
    playerDepth,
    rivalDepth,
    playerCasts: match.playerCasts.length,
    rivalCasts: match.rivalCasts.length,
    regulationComplete: match.playerCasts.length >= CUP_CASTS_PER_ROUND,
    suddenDeath: !!match.suddenDeath
  };
}

export function cupTitleLabel(now: number): string {
  const date = new Date(Number.isFinite(now) ? now : Date.now());
  const festival = getWeekFestival(date);
  return `Harbour Cup Champion · ${festival.name} ${date.getFullYear()}`;
}

export function createCupState(weekKey: string, legacyWins = 0): CupState {
  const wins = nonNegInt(legacyWins, 0);
  return {
    weekKey,
    attempts: 0,
    practiceRuns: 0,
    trophies: wins,
    titles: [],
    activeTitleId: null,
    bracket: null,
    last: null,
    notice: null
  };
}

function finishBracket(
  bracket: CupBracket,
  status: CupSummaryStatus,
  now: number,
  extra: { titleLabel?: string | null; trophyAwarded?: boolean; note?: string } = {}
): CupSummary {
  const matches: CupMatchSummary[] = bracket.matches.map((m) => {
    const totals = cupMatchTotals(m);
    return {
      round: m.round,
      opponentId: m.opponentId,
      opponentName: m.opponentName,
      opponentSpeciesId: m.opponentSpeciesId,
      playerScore: totals.playerTotal,
      rivalScore: totals.rivalTotal,
      playerDepth: totals.playerDepth,
      rivalDepth: totals.rivalDepth,
      playerCasts: totals.playerCasts,
      rivalCasts: totals.rivalCasts,
      outcome: m.status === 'won' ? 'won' : m.status === 'lost' ? 'lost' : 'pending',
      decidedBy: m.decidedBy
    };
  });
  return {
    id: bracket.id,
    seed: bracket.seed,
    weekKey: bracket.weekKey,
    practice: bracket.practice,
    status,
    roundReached: bracket.round,
    wins: bracket.matches.filter((m) => m.status === 'won').length,
    startedAt: bracket.createdAt,
    endedAt: now,
    titleLabel: extra.titleLabel ?? null,
    trophyAwarded: !!extra.trophyAwarded,
    note: extra.note ?? '',
    matches
  };
}

// ---------------------------------------------------------------------------
// Weekly rollover, entry, withdrawal
// ---------------------------------------------------------------------------

/**
 * Roll the Cup over to a new week. An unfinished bracket is retired as expired with no
 * trophy; lifetime attempts and titles are kept. Returns true when the state changed.
 */
export function syncCupWeek(cup: CupState, weekKey: string, now: number = Date.now()): boolean {
  if (cup.weekKey === weekKey) return false;
  if (cup.bracket) {
    const summary = finishBracket(cup.bracket, 'expired', now, {
      note: 'Unfinished Cup bracket expired at the weekly rollover. No trophy was awarded.'
    });
    cup.last = summary;
    cup.bracket = null;
    cup.notice = 'The week rolled over before your Cup bracket finished, so that entry expired. A fresh Cup is open this week.';
  } else {
    cup.notice = null;
  }
  cup.weekKey = weekKey;
  return true;
}

export function startCupBracket(
  cup: CupState,
  now: number,
  options: { practice?: boolean; seed?: number } = {}
): CupBracket | null {
  if (cup.bracket) return cup.bracket;
  const practice = !!options.practice;
  const rawSeed =
    options.seed !== undefined
      ? Math.floor(safeNum(options.seed, 1))
      : hashString(`cup:${cup.weekKey}:${now}:${cup.attempts}:${cup.practiceRuns}:${practice ? 'p' : 'r'}`);
  const seed = (rawSeed >>> 0) || 1;
  if (practice) cup.practiceRuns += 1;
  else cup.attempts += 1;
  const entryNumber = practice ? cup.practiceRuns : cup.attempts;
  const id = `cup_${cup.weekKey}_${practice ? 'p' : 'r'}${entryNumber}_${seed.toString(36)}`;
  const anglers = createCupAnglers(seed, cup.weekKey);
  const sides = createCupBracketSides(seed, cup.weekKey, anglers);
  const bracket: CupBracket = {
    id,
    seed,
    weekKey: cup.weekKey,
    practice,
    createdAt: now,
    anglers,
    opponents: sides.opponents,
    sideResults: sides.sideResults,
    round: 0,
    matches: []
  };
  bracket.matches.push(createMatch(0, anglers, bracket.opponents));
  cup.bracket = bracket;
  cup.notice = `Cup bracket started! ${cupRoundName(0)}: you vs ${bracket.matches[0].opponentName}. Your next normal cast counts.`;
  return bracket;
}

export function withdrawCup(cup: CupState, now: number = Date.now()): boolean {
  const bracket = cup.bracket;
  if (!bracket) return false;
  const summary = finishBracket(bracket, 'withdrawn', now, {
    note: bracket.practice ? 'Practice bracket ended.' : 'Withdrew from the Cup. No trophy was awarded.'
  });
  cup.last = summary;
  cup.bracket = null;
  cup.notice = bracket.practice
    ? 'Practice bracket ended.'
    : 'You withdrew from the Cup. Enter again or try a practice bracket.';
  return true;
}

// ---------------------------------------------------------------------------
// Playing casts
// ---------------------------------------------------------------------------

function rivalCastSeed(
  bracket: CupBracket,
  match: CupMatch,
  castIndex: number,
  suddenDeath: boolean,
  zoneId: ZoneId,
  maxLineDepth: number
): number {
  const key = `${bracket.seed}:${bracket.weekKey}:r${match.round}:${match.opponentId}:${
    suddenDeath ? 'sd' : 'reg'
  }:${castIndex}:${zoneId}:${Math.round(maxLineDepth * 10)}`;
  return hashString(`cup:rival:${key}`) >>> 0;
}

/**
 * The seeded rival answer for one cast of the current match, under the exact same zone,
 * line depth and hook capacity as the player's cast. Deterministic and safe to preview:
 * the stored cast made during the cast is this same simulation.
 */
export function simulateMatchRivalCast(
  bracket: CupBracket,
  match: CupMatch,
  castIndex: number,
  suddenDeath: boolean,
  zoneId: ZoneId,
  maxLineDepth: number,
  capacity: number
): CupRivalCast {
  return simulateRivalCast({
    zoneId,
    maxLineDepth,
    capacity,
    seed: rivalCastSeed(bracket, match, castIndex, suddenDeath, zoneId, maxLineDepth),
    castIndex,
    suddenDeath
  });
}

/**
 * Consume one finished normal cast into the active Cup bracket. Mutates cup and returns a
 * description of what happened (score, rival answer, round advance, trophy/title award).
 * Duplicate or out-of-week calls are harmless: a finished entry is cleared before awards.
 */
export function consumeCupCast(
  cup: CupState,
  result: DiveResult,
  save: SaveState,
  now: number = Date.now(),
  weekKey: string = getWeekKeyFor(now)
): CupCastOutcome {
  const outcome: CupCastOutcome = { scored: false };
  if (syncCupWeek(cup, weekKey, now)) {
    outcome.expiredWeek = true;
    if (!cup.bracket) {
      outcome.note = cup.notice ?? undefined;
      return outcome;
    }
  }
  if (!result || (result as DiveResult).endless) return outcome;
  const bracket = cup.bracket;
  if (!bracket) return outcome;
  const match = bracket.matches[bracket.round];
  if (!match || match.status !== 'playing') return outcome;

  const hookLevel = Math.max(0, Math.floor(safeNum(save?.upgrades?.hook, 0)));
  const capacity = getHookCapacity(hookLevel);
  const sudden = match.suddenDeath;
  const isSudden = !!sudden;
  if (!isSudden && match.playerCasts.length >= CUP_CASTS_PER_ROUND) return outcome;
  if (isSudden && sudden.playerCasts.length > 32) return outcome;

  const castIndex = isSudden ? sudden.playerCasts.length : match.playerCasts.length;
  const playerCast = scoreCupCast(result, now, castIndex, isSudden);
  const zoneMax = (ZONE_MAP[playerCast.zoneId] ?? ZONE_MAP.shallow).maxDepthMeters;
  const maxLineDepth = Math.max(1, safeNum(result.maxLineDepth, zoneMax) || zoneMax);
  const rivalCast = simulateMatchRivalCast(
    bracket,
    match,
    castIndex,
    isSudden,
    playerCast.zoneId,
    maxLineDepth,
    capacity
  );

  if (isSudden) {
    sudden.playerCasts.push(playerCast);
    sudden.rivalCasts.push(rivalCast);
  } else {
    match.playerCasts.push(playerCast);
    match.rivalCasts.push(rivalCast);
  }
  outcome.scored = true;
  outcome.cast = playerCast;
  outcome.rivalCast = rivalCast;
  outcome.matchStatus = 'playing';

  let resolution: { won: boolean; decidedBy: CupDecidedBy } | null = null;

  if (isSudden) {
    if (playerCast.score !== rivalCast.score) {
      resolution = { won: playerCast.score > rivalCast.score, decidedBy: 'sudden_death' };
    } else if (playerCast.depth !== rivalCast.depth) {
      resolution = { won: playerCast.depth > rivalCast.depth, decidedBy: 'sudden_death' };
    } else {
      outcome.awaitingSuddenDeath = true;
      outcome.note = `Sudden death is still level at ${playerCast.score} pts (${playerCast.depth}m vs ${rivalCast.depth}m). Make another cast!`;
    }
  } else if (match.playerCasts.length >= CUP_CASTS_PER_ROUND) {
    const totals = cupMatchTotals(match);
    if (totals.playerTotal !== totals.rivalTotal) {
      resolution = { won: totals.playerTotal > totals.rivalTotal, decidedBy: 'score' };
    } else if (totals.playerDepth !== totals.rivalDepth) {
      resolution = { won: totals.playerDepth > totals.rivalDepth, decidedBy: 'depth' };
    } else {
      match.suddenDeath = { playerCasts: [], rivalCasts: [] };
      outcome.awaitingSuddenDeath = true;
      outcome.note = `Scores and depth are level at ${totals.playerTotal} pts and ${totals.playerDepth}m. Next cast is sudden death!`;
    }
  } else {
    const used = match.playerCasts.length;
    outcome.note = `Cast ${used}/${CUP_CASTS_PER_ROUND}: you scored ${playerCast.score} pts and your rival answered with ${rivalCast.score}.`;
  }

  if (!resolution) {
    // A normal scored cast clears stale start/advance notices; level sudden-death and
    // round-advance notices stay visible until the next cast is played.
    cup.notice = outcome.awaitingSuddenDeath ? outcome.note ?? null : null;
    return outcome;
  }

  match.status = resolution.won ? 'won' : 'lost';
  match.decidedBy = resolution.decidedBy;
  outcome.matchStatus = match.status;

  if (resolution.won) {
    if (match.round < CUP_ROUNDS - 1) {
      bracket.round = (match.round + 1) as CupRound;
      const nextMatch = createMatch(bracket.round, bracket.anglers, bracket.opponents);
      bracket.matches.push(nextMatch);
      outcome.advanced = true;
      const totals = cupMatchTotals(match);
      outcome.note = `You won the ${cupRoundName(match.round)} ${totals.playerTotal}-${totals.rivalTotal}! Next: ${cupRoundName(
        bracket.round
      )} vs ${nextMatch.opponentName}.`;
      cup.notice = outcome.note;
    } else {
      outcome.champion = true;
      let title: CupTitleAward | null = null;
      let trophyAwarded = false;
      if (!bracket.practice) {
        trophyAwarded = true;
        cup.trophies += 1;
        title = {
          id: `harbor_cup_${bracket.weekKey}_${bracket.id}`,
          label: cupTitleLabel(now),
          weekKey: bracket.weekKey,
          wonAt: now,
          entryId: bracket.id
        };
        if (!cup.titles.some((t) => t.id === title!.id)) {
          cup.titles.push(title);
          if (cup.titles.length > 50) cup.titles = cup.titles.slice(-50);
        }
        cup.activeTitleId = title.id;
      }
      const note = bracket.practice
        ? 'Practice bracket cleared! Practice wins do not award trophies or titles.'
        : `Harbour Cup champion! You earned a display trophy and the seasonal title "${title?.label ?? ''}".`;
      const summary = finishBracket(bracket, 'champion', now, {
        titleLabel: title?.label ?? null,
        trophyAwarded,
        note
      });
      cup.last = summary;
      cup.bracket = null;
      cup.notice = note;
      outcome.trophyAwarded = trophyAwarded;
      outcome.title = title;
      outcome.summary = summary;
      outcome.note = note;
    }
  } else {
    outcome.eliminated = true;
    const totals = cupMatchTotals(match);
    const note = bracket.practice
      ? `Practice bracket ended in the ${cupRoundName(match.round)} (${totals.playerTotal}–${totals.rivalTotal}).`
      : `Eliminated in the ${cupRoundName(match.round)} ${totals.playerTotal}–${totals.rivalTotal}. Practice or enter a new bracket anytime.`;
    const summary = finishBracket(bracket, 'eliminated', now, { note });
    cup.last = summary;
    cup.bracket = null;
    cup.notice = note;
    outcome.summary = summary;
    outcome.note = note;
  }
  return outcome;
}

// Local week helper kept here to avoid importing the Derby helpers directly.
function getWeekKeyFor(now: number): string {
  const d = new Date(Number.isFinite(now) ? now : Date.now());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diff);
  const y = monday.getFullYear();
  const m = String(monday.getMonth() + 1).padStart(2, '0');
  const dd = String(monday.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

// ---------------------------------------------------------------------------
// Sanitizing persisted state
// ---------------------------------------------------------------------------

function sanitizeCatchScores(raw: unknown): CupCatchScore[] {
  if (!Array.isArray(raw)) return [];
  const out: CupCatchScore[] = [];
  for (const item of raw.slice(0, 24)) {
    if (!isRecord(item)) continue;
    const speciesId = safeString(item.speciesId, '');
    if (!speciesId) continue;
    const sizeFactor = Math.max(0.5, Math.min(1.6, nonNegNum(item.sizeFactor, 1) || 1));
    const rarity = isRarity(item.rarity) ? item.rarity : getCatchRarity(speciesId);
    const points = nonNegNum(item.points, cupPointsForCatch(speciesId, sizeFactor));
    out.push({ speciesId, sizeFactor, points, rarity });
  }
  return out;
}

function sanitizePlayerCast(raw: unknown, index: number, suddenDeath: boolean): CupPlayerCast | null {
  if (!isRecord(raw)) return null;
  const catches = sanitizeCatchScores(raw.catches);
  const snapped = !!raw.snapped;
  const maxDepth = Math.round(nonNegNum(raw.maxDepth, 0) * 10) / 10;
  const sum = catches.reduce((total, c) => total + c.points, 0);
  return {
    castIndex: clampInt(raw.castIndex, 0, 999, index),
    zoneId: isZoneId(raw.zoneId) ? raw.zoneId : 'shallow',
    score: Math.round(nonNegNum(raw.score, sum)),
    depth: snapped ? 0 : Math.round(nonNegNum(raw.depth, maxDepth) * 10) / 10,
    maxDepth,
    snapped,
    catches,
    suddenDeath: raw.suddenDeath === undefined ? suddenDeath : !!raw.suddenDeath,
    at: nonNegNum(raw.at, 0)
  };
}

function sanitizeRivalCast(raw: unknown, index: number, suddenDeath: boolean): CupRivalCast | null {
  if (!isRecord(raw)) return null;
  const catches = sanitizeCatchScores(raw.catches);
  const snapped = !!raw.snapped;
  const maxDepth = Math.round(nonNegNum(raw.maxDepth, 0) * 10) / 10;
  const sum = catches.reduce((total, c) => total + c.points, 0);
  return {
    castIndex: clampInt(raw.castIndex, 0, 999, index),
    zoneId: isZoneId(raw.zoneId) ? raw.zoneId : 'shallow',
    score: Math.round(nonNegNum(raw.score, sum)),
    depth: snapped ? 0 : Math.round(nonNegNum(raw.depth, maxDepth) * 10) / 10,
    maxDepth,
    snapped,
    catches,
    suddenDeath: raw.suddenDeath === undefined ? suddenDeath : !!raw.suddenDeath,
    seed: nonNegInt(raw.seed, 1) >>> 0
  };
}

function sanitizeMatch(
  raw: unknown,
  round: CupRound,
  anglers: readonly CupAngler[],
  opponents: readonly string[],
  historical: boolean = false
): CupMatch {
  const base = createMatch(round, anglers, opponents);
  if (!isRecord(raw)) return base;
  const rawPlayer = Array.isArray(raw.playerCasts) ? raw.playerCasts : [];
  const rawRival = Array.isArray(raw.rivalCasts) ? raw.rivalCasts : [];
  const suddenRaw = isRecord(raw.suddenDeath) ? raw.suddenDeath : null;

  if (!suddenRaw) {
    const count = Math.min(CUP_CASTS_PER_ROUND, rawPlayer.length, rawRival.length);
    for (let i = 0; i < count; i++) {
      const p = sanitizePlayerCast(rawPlayer[i], i, false);
      const r = sanitizeRivalCast(rawRival[i], i, false);
      if (!p || !r) break;
      base.playerCasts.push(p);
      base.rivalCasts.push(r);
    }
    // Active matches always either have room for another regulation cast or are in sudden
    // death. Repair a corrupt active full set by leaving the final cast to be replayed;
    // finished earlier rounds legitimately keep all three casts.
    if (!historical && base.playerCasts.length >= CUP_CASTS_PER_ROUND) {
      base.playerCasts = base.playerCasts.slice(0, CUP_CASTS_PER_ROUND - 1);
      base.rivalCasts = base.rivalCasts.slice(0, CUP_CASTS_PER_ROUND - 1);
    }
  } else {
    const count = Math.min(CUP_CASTS_PER_ROUND, rawPlayer.length, rawRival.length);
    for (let i = 0; i < count; i++) {
      const p = sanitizePlayerCast(rawPlayer[i], i, false);
      const r = sanitizeRivalCast(rawRival[i], i, false);
      if (!p || !r) break;
      base.playerCasts.push(p);
      base.rivalCasts.push(r);
    }
    // Sudden death only starts after a complete, level regulation set.
    if (base.playerCasts.length < CUP_CASTS_PER_ROUND) {
      base.suddenDeath = null;
    } else {
      const sdPlayerRaw = Array.isArray(suddenRaw.playerCasts) ? suddenRaw.playerCasts : [];
      const sdRivalRaw = Array.isArray(suddenRaw.rivalCasts) ? suddenRaw.rivalCasts : [];
      const sdCount = Math.min(64, sdPlayerRaw.length, sdRivalRaw.length);
      const sd: CupSuddenDeath = { playerCasts: [], rivalCasts: [] };
      for (let i = 0; i < sdCount; i++) {
        const p = sanitizePlayerCast(sdPlayerRaw[i], i, true);
        const r = sanitizeRivalCast(sdRivalRaw[i], i, true);
        if (!p || !r) break;
        sd.playerCasts.push(p);
        sd.rivalCasts.push(r);
      }
      base.suddenDeath = sd;
    }
  }

  const status = raw.status === 'won' || raw.status === 'lost' || raw.status === 'playing' ? raw.status : 'playing';
  base.status = status;
  base.decidedBy =
    raw.decidedBy === 'score' || raw.decidedBy === 'depth' || raw.decidedBy === 'sudden_death'
      ? raw.decidedBy
      : null;
  return base;
}

export function sanitizeCupState(raw: unknown, legacyWins = 0, fallbackWeekKey: string = getWeekKeyFor(Date.now())): CupState {
  const base = createCupState(fallbackWeekKey, legacyWins);
  if (!isRecord(raw)) return base;
  const weekKey = safeString(raw.weekKey, '') || fallbackWeekKey;
  const attempts = nonNegInt(raw.attempts, 0);
  const practiceRuns = nonNegInt(raw.practiceRuns, 0);
  const trophies = Math.max(nonNegInt(raw.trophies, 0), nonNegInt(legacyWins, 0));

  const titles: CupTitleAward[] = [];
  if (Array.isArray(raw.titles)) {
    for (const t of raw.titles) {
      if (!isRecord(t)) continue;
      const id = safeString(t.id, '');
      const label = safeString(t.label, '');
      if (!id || !label) continue;
      if (titles.some((x) => x.id === id)) continue;
      titles.push({
        id,
        label,
        weekKey: safeString(t.weekKey, weekKey),
        wonAt: nonNegNum(t.wonAt, 0),
        entryId: safeString(t.entryId, '')
      });
    }
  }
  const trimmedTitles = titles.slice(-50);
  const activeTitleIdRaw = safeString(raw.activeTitleId, '');
  const activeTitleId = trimmedTitles.some((t) => t.id === activeTitleIdRaw) ? activeTitleIdRaw : null;

  let last: CupSummary | null = null;
  if (isRecord(raw.last)) {
    const l = raw.last;
    const status: CupSummaryStatus =
      l.status === 'champion' || l.status === 'eliminated' || l.status === 'withdrawn' || l.status === 'expired'
        ? l.status
        : 'eliminated';
    const matches: CupMatchSummary[] = [];
    if (Array.isArray(l.matches)) {
      for (const m of l.matches.slice(0, CUP_ROUNDS)) {
        if (!isRecord(m)) continue;
        matches.push({
          round: clampInt(m.round, 0, 2, 0) as CupRound,
          opponentId: safeString(m.opponentId, ''),
          opponentName: safeString(m.opponentName, 'Rival'),
          opponentSpeciesId: safeString(m.opponentSpeciesId, 'lagoon_tang'),
          playerScore: nonNegInt(m.playerScore, 0),
          rivalScore: nonNegInt(m.rivalScore, 0),
          playerDepth: nonNegNum(m.playerDepth, 0),
          rivalDepth: nonNegNum(m.rivalDepth, 0),
          playerCasts: nonNegInt(m.playerCasts, 0),
          rivalCasts: nonNegInt(m.rivalCasts, 0),
          outcome: m.outcome === 'won' || m.outcome === 'lost' ? m.outcome : 'pending',
          decidedBy: m.decidedBy === 'score' || m.decidedBy === 'depth' || m.decidedBy === 'sudden_death' ? m.decidedBy : null
        });
      }
    }
    last = {
      id: safeString(l.id, ''),
      seed: nonNegInt(l.seed, 1) >>> 0,
      weekKey: safeString(l.weekKey, weekKey),
      practice: !!l.practice,
      status,
      roundReached: clampInt(l.roundReached, 0, 2, 0) as CupRound,
      wins: nonNegInt(l.wins, 0),
      startedAt: nonNegNum(l.startedAt, 0),
      endedAt: nonNegNum(l.endedAt, 0),
      titleLabel: typeof l.titleLabel === 'string' ? l.titleLabel : null,
      trophyAwarded: !!l.trophyAwarded,
      note: safeString(l.note, ''),
      matches
    };
  }

  let bracket: CupBracket | null = null;
  const b = raw.bracket;
  if (isRecord(b)) {
    const seed = nonNegInt(b.seed, 1) || 1;
    const bracketWeek = safeString(b.weekKey, '') || weekKey;
    const practice = !!b.practice;
    const anglers = createCupAnglers(seed, bracketWeek);
    const sides = createCupBracketSides(seed, bracketWeek, anglers);
    const round = clampInt(b.round, 0, CUP_ROUNDS - 1, 0) as CupRound;
    const rawMatches = Array.isArray(b.matches) ? b.matches : [];
    const matches: CupMatch[] = [];
    for (let r = 0; r <= round; r++) {
      const rawMatch = rawMatches.find((m) => isRecord(m) && Number(m.round) === r) ?? rawMatches[r];
      const match = sanitizeMatch(rawMatch, r as CupRound, anglers, sides.opponents, r < round);
      if (r === round) {
        match.status = 'playing';
        match.decidedBy = null;
      } else if (match.status !== 'won') {
        match.status = 'won';
      }
      matches.push(match);
    }
    const rawId = safeString(b.id, '');
    const id = rawId || `cup_${bracketWeek}_${practice ? 'p' : 'r'}${practice ? Math.max(1, practiceRuns) : Math.max(1, attempts)}_${seed.toString(36)}`;
    bracket = {
      id,
      seed,
      weekKey: bracketWeek,
      practice,
      createdAt: nonNegNum(b.createdAt, 0),
      anglers,
      opponents: sides.opponents,
      sideResults: sides.sideResults,
      round,
      matches
    };
  }

  return {
    weekKey,
    attempts,
    practiceRuns,
    trophies,
    titles: trimmedTitles,
    activeTitleId,
    bracket,
    last,
    notice: typeof raw.notice === 'string' && raw.notice ? raw.notice : null
  };
}
