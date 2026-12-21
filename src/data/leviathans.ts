import type { FishSpecies, ZoneId } from '../types';

export interface LeviathanDef {
  id: string;
  zone: ZoneId;
  name: string;
  title: string;
  trophyId: string;
  trophyName: string;
  trophyDescription: string;
  rewardPearls: number;
  rewardXp: number;
  /** Big visual only (id `leviathan_<zone>`, mythic). Not part of SPECIES_MAP. */
  species: FishSpecies;
}

const boss = (
  zone: ZoneId,
  shape: FishSpecies['shape'],
  name: string,
  title: string,
  trophyId: string,
  trophyName: string,
  trophyDescription: string,
  reward: number,
  look: Pick<FishSpecies, 'bodyColor' | 'bellyColor' | 'finColor' | 'patternColor' | 'eyeColor' | 'glowColor' | 'pattern'>,
  baseSize: number,
  note: string
): LeviathanDef => ({
  id: `leviathan_${zone}`,
  zone,
  name,
  title,
  trophyId,
  trophyName,
  trophyDescription,
  rewardPearls: reward,
  rewardXp: reward,
  species: {
    id: `leviathan_${zone}`,
    name,
    zone,
    rarity: 'mythic',
    shape,
    baseSize,
    speed: 0.7,
    depthPref: [0.5, 1],
    diveDepthMin: 0.65,
    pearlRate: 0,
    sellValue: 0,
    xpValue: reward,
    fleeStrength: 0,
    note,
    ...look
  }
});

export const LEVIATHANS: LeviathanDef[] = [
  boss(
    'shallow',
    'puffer',
    'The Snapping King',
    'Tyrant of the Shallows',
    'pincer',
    "Snapping King's Pincer",
    'A claw the size of a dinner plate, still snapping.',
    150,
    { pattern: 'spots', bodyColor: '#2a1a24', bellyColor: '#5a2d3d', finColor: '#7a2230', patternColor: '#a63b4a', eyeColor: '#ff5a4a', glowColor: '#ff6f5a' },
    92,
    'A hulking shadow that rules the sunlit reef.'
  ),
  boss(
    'kelp',
    'ray',
    'Kelpback Colossus',
    'Elder of the Green Deep',
    'frond',
    'Colossus Frond',
    'A living frond that still sways with a slow, patient tide.',
    300,
    { pattern: 'scales', bodyColor: '#0f2a1f', bellyColor: '#245a3f', finColor: '#1f6b46', patternColor: '#4fbf7a', eyeColor: '#d6ff5a', glowColor: '#8dff7a' },
    118,
    'Moss and kelp grow along its enormous back.'
  ),
  boss(
    'shipwreck',
    'sleek',
    'The Drowned Captain',
    'Ghost of the Brass Hull',
    'spyglass',
    "Captain's Spyglass",
    'A tarnished brass spyglass that still points toward the surface.',
    500,
    { pattern: 'chevron', bodyColor: '#141c2a', bellyColor: '#2d3d55', finColor: '#3a4d6b', patternColor: '#c9a24a', eyeColor: '#7af0ff', glowColor: '#7ad8ff' },
    150,
    'A barnacled predator wearing the last captain\'s brass buttons.'
  ),
  boss(
    'trench',
    'lantern',
    'Abyssal Maw',
    'Mouth of the Trench',
    'maw_fang',
    'Maw Fang',
    'A curved fang that glows faintly in the dark.',
    800,
    { pattern: 'biolum', bodyColor: '#0a0a1c', bellyColor: '#1d1a45', finColor: '#3b2a7a', patternColor: '#7a5cff', eyeColor: '#ff3b6a', glowColor: '#b08cff' },
    170,
    'All teeth and hunger, lit by a single cold lantern.'
  ),
  boss(
    'cathedral',
    'angel',
    'The Hymn Seraph',
    'Choirmaster of the Coral Halls',
    'seraph_feather',
    'Seraph Feather',
    'A shimmering feather that hums one pure note.',
    1200,
    { pattern: 'gold_rim', bodyColor: '#1b0f3a', bellyColor: '#4a2a80', finColor: '#8a4ad0', patternColor: '#ffd36a', eyeColor: '#fff2a8', glowColor: '#ffb8f0' },
    190,
    'Six shadowy wings beat in time with the singing coral.'
  ),
  boss(
    'caldera',
    'dragon',
    'The Magma Sovereign',
    'Heart of the Thermal Vent',
    'ember_core',
    'Sovereign Ember Core',
    'A fist-sized crystal of sea glass that never loses its warmth.',
    1600,
    { pattern: 'gold_rim', bodyColor: '#240b18', bellyColor: '#66202e', finColor: '#b83c24', patternColor: '#ffbe4f', eyeColor: '#ffe985', glowColor: '#ff7d47' },
    205,
    'A blazing obsidian wyrm crowned in molten gold.'
  ),
  boss(
    'astral', 'whale', 'The Sidereal Choir', 'Voice of the Abyss', 'orbit_crown', 'Orbit Crown',
    'A halo of glass that hums in two voices.', 2300,
    { pattern: 'biolum', bodyColor: '#46399f', bellyColor: '#beeaff', finColor: '#9b8aff', patternColor: '#ffe999', eyeColor: '#ffffff', glowColor: '#86dfff' },
    210, 'Its call bends the water into expanding rings.'
  )
];

export const LEVIATHAN_MAP: Record<string, LeviathanDef> = Object.fromEntries(LEVIATHANS.map((l) => [l.id, l]));

export const LEVIATHAN_BY_TROPHY: Record<string, LeviathanDef> = Object.fromEntries(
  LEVIATHANS.map((l) => [l.trophyId, l])
);

export function leviathansByZone(zone: ZoneId): LeviathanDef[] {
  return LEVIATHANS.filter((l) => l.zone === zone);
}

export function getLeviathanForZone(zone: ZoneId): LeviathanDef | null {
  return leviathansByZone(zone)[0] ?? null;
}

export function getTrophyName(trophyId: string): string {
  return LEVIATHAN_BY_TROPHY[trophyId]?.trophyName ?? trophyId;
}

// ---------------------------------------------------------------------------
// Encounter state machine (pure, deterministic given inputs)
// ---------------------------------------------------------------------------

/** Chance at dive start that the zone's leviathan lurks. */
export const BOSS_CHANCE = 0.18;
/** The leviathan awakens once the hook is past this fraction of the line. */
export const BOSS_WAKE_FRACTION = 0.65;
export const BOSS_ROUNDS = 3;

export function isStarPulse(zone: ZoneId, round: number): boolean {
  return zone === 'astral' && round % 2 === 1;
}
export const BOSS_STRIKES_TO_SUBDUE = 2;
export const BOSS_TELEGRAPH_SEC = 1.5;
export const BOSS_FIRST_GAP_SEC = 1.0;
export const BOSS_GAP_SEC = 1.6;

export type BossPhase = 'lurking' | 'idle' | 'telegraph' | 'subdued' | 'escaped';

export interface BossState {
  phase: BossPhase;
  /** Rounds already resolved (0..BOSS_ROUNDS). */
  round: number;
  strikes: number;
  /** Seconds left in the current gap or telegraph. */
  timer: number;
}

export type BossStep =
  | { type: 'telegraph' }
  | { type: 'round'; hit: boolean; final: 'subdued' | 'escaped' | null };

export function createBossState(): BossState {
  return { phase: 'lurking', round: 0, strikes: 0, timer: 0 };
}

/** Decide whether a leviathan lurks this dive. `random` is injectable for tests. */
export function rollBoss(
  forced: boolean,
  endless: boolean,
  random: () => number = Math.random,
  bonusChance = 0
): boolean {
  if (endless) return false;
  return forced || random() < Math.min(0.85, BOSS_CHANCE + Math.max(0, bonusChance));
}

export function shouldBossAwaken(hookY: number, maxLinePx: number): boolean {
  return maxLinePx > 0 && hookY >= maxLinePx * BOSS_WAKE_FRACTION;
}

export function awakenBoss(s: BossState): boolean {
  if (s.phase !== 'lurking') return false;
  s.phase = 'idle';
  s.timer = BOSS_FIRST_GAP_SEC;
  return true;
}

/** True while the encounter is unresolved and the boss is awake. */
export function isBossActive(s: BossState): boolean {
  return s.phase === 'idle' || s.phase === 'telegraph';
}

export function isBossTelegraph(s: BossState): boolean {
  return s.phase === 'telegraph';
}

export function getBossFinalOutcome(strikes: number): 'subdued' | 'escaped' {
  return strikes >= BOSS_STRIKES_TO_SUBDUE ? 'subdued' : 'escaped';
}

function resolveRound(s: BossState, hit: boolean): BossStep {
  s.round += 1;
  if (hit) s.strikes += 1;
  let final: 'subdued' | 'escaped' | null = null;
  if (s.round >= BOSS_ROUNDS) {
    final = getBossFinalOutcome(s.strikes);
    s.phase = final;
    s.timer = 0;
  } else {
    s.phase = 'idle';
    s.timer = BOSS_GAP_SEC;
  }
  return { type: 'round', hit, final };
}

/**
 * Advance the encounter by `dt` (already scaled by Steady Line). Rounds only
 * progress while the hook is reeling. Returns the event that happened, if any.
 */
export function tickBoss(s: BossState, dt: number, reeling: boolean): BossStep | null {
  if (s.phase === 'idle') {
    if (!reeling) return null;
    s.timer -= dt;
    if (s.timer <= 0) {
      s.phase = 'telegraph';
      s.timer = BOSS_TELEGRAPH_SEC;
      return { type: 'telegraph' };
    }
    return null;
  }
  if (s.phase === 'telegraph') {
    s.timer -= dt;
    if (s.timer <= 0) return resolveRound(s, false);
  }
  return null;
}

/** Player pressed Tug. Lands a strike only during a live telegraph. */
export function parryBoss(s: BossState): BossStep | null {
  if (s.phase !== 'telegraph') return null;
  return resolveRound(s, true);
}

/** A failed round knocks one attached fish off the hook (if any). */
export function failedRoundKnocksFish(attachedCount: number): boolean {
  return attachedCount > 0;
}

/** The boss id to report in the DiveResult: only when subdued and the line did not snap. */
export function getLandedBossId(s: BossState | null, bossId: string | null, snapped: boolean): string | undefined {
  if (!s || !bossId || snapped) return undefined;
  return s.phase === 'subdued' ? bossId : undefined;
}
