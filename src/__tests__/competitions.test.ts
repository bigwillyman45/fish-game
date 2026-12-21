import { describe, expect, it } from 'vitest';
import {
  COMPETITION_STATE_VERSION,
  applyRaceResult,
  ensureCompetitions,
  finishCupCast,
  sanitizeCompetitions
} from '../competitions';
import {
  CUP_CASTS_PER_ROUND,
  CUP_RARITY_POINTS,
  CUP_ROUNDS,
  consumeCupCast,
  createCupAnglers,
  createCupState,
  cupMatchTotals,
  cupPointsForCatch,
  sanitizeCupState,
  scoreCupCast,
  simulateMatchRivalCast,
  simulateRivalCast,
  startCupBracket,
  syncCupWeek,
  withdrawCup,
  type CupBracket,
  type CupMatch,
  type CupState
} from '../cup';
import { getHookCapacity, ZONE_MAP, getZoneSpecies } from '../data/catalog';
import { getWeekKey } from '../data/fishing';
import {
  RACE_DT,
  RACE_FIRST_WIN_BONUS,
  createRace,
  formatRaceTime,
  getRaceCourse,
  getRaceOutcome,
  raceBestKey,
  racePlaceLabel,
  ribbonForPlace,
  stepRace,
  type RaceAppearance,
  type RaceInput,
  type RaceLane,
  type RaceState
} from '../race';
import type { DiveCatchItem, DiveResult, SaveState, ZoneId } from '../types';
import { freshSave, makeResult } from './helpers';

const PLAYER: RaceAppearance = { speciesId: 'tangerine_clown', name: 'Sunny', sizeFactor: 0.92 };
const COURSE_ID = 'kelp_gate_sprint';
const COURSE = getRaceCourse(COURSE_ID);
const NOW = new Date(2026, 11, 16, 12, 0, 0).getTime();
const WEEK = getWeekKey(new Date(NOW));
const CAP = getHookCapacity(freshSave().upgrades.hook);

function catchItem(speciesId: string, sizeFactor: number): DiveCatchItem {
  return { speciesId, sizeFactor, isNew: false, xpEarned: 0, addedToTank: false, stored: false };
}

/** Build common catches whose scored points add up exactly to target (0 or >= 5). */
function catchesForScore(target: number): DiveCatchItem[] {
  const catches: DiveCatchItem[] = [];
  if (target === 0) return catches;
  if (!Number.isInteger(target) || target < 5) throw new Error(`unsupported score target ${target}`);
  let remaining = target;
  while (remaining > 16) {
    catches.push(catchItem('tangerine_clown', 1));
    remaining -= 10;
  }
  if (remaining > 0) catches.push(catchItem('tangerine_clown', remaining / 10));
  return catches;
}

function scoredResult(target: number, over: Partial<DiveResult> = {}): DiveResult {
  return makeResult({
    zoneId: 'shallow',
    maxDepth: 20,
    maxLineDepth: 20,
    snapped: false,
    ...over,
    catches: catchesForScore(target)
  });
}

function strongResult(zoneId: ZoneId = 'shallow'): DiveResult {
  // Eight mythic 1.6x catches = 2,048 points, safely above any seeded rival cast.
  return makeResult({
    zoneId,
    maxDepth: 40,
    maxLineDepth: 40,
    catches: Array.from({ length: 8 }, () => catchItem('old_barnaby', 1.6))
  });
}

function protectedSnapshot(save: SaveState): string {
  return JSON.stringify({
    derby: save.derby,
    endlessBest: save.endlessBest,
    endlessMutatorBests: save.endlessMutatorBests,
    bait: save.bait,
    stamina: save.stamina,
    tankFish: save.tankFish,
    storedFish: save.storedFish,
    tankWings: save.tankWings,
    stats: save.stats
  });
}

function prepareCupSave(now = NOW): { save: SaveState; cup: CupState } {
  const save = freshSave();
  const state = ensureCompetitions(save);
  syncCupWeek(state.cup, getWeekKey(new Date(now)), now);
  return { save, cup: state.cup };
}

function trialBracket(seed: number): CupBracket {
  const cup = createCupState(WEEK, 0);
  const bracket = startCupBracket(cup, NOW, { seed });
  if (!bracket) throw new Error('bracket was not created');
  return bracket;
}

function findSeed(predicate: (bracket: CupBracket, match: CupMatch) => boolean): number {
  for (let seed = 1; seed <= 800; seed++) {
    const bracket = trialBracket(seed);
    if (predicate(bracket, bracket.matches[0])) return seed;
  }
  throw new Error('no matching seed found');
}

// ---------------------------------------------------------------------------
// Reef Races
// ---------------------------------------------------------------------------

describe('Reef Races engine', () => {
  it('builds one deterministic three-lane course with seeded rivals and gates', () => {
    const a = createRace(12345, PLAYER, false);
    const b = createRace(12345, PLAYER, false);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.courseId).toBe(COURSE_ID);
    expect(a.racers).toHaveLength(3);
    expect(a.racers.filter((r) => r.isPlayer)).toHaveLength(1);
    expect(a.gates).toHaveLength(COURSE.gateCount);
    expect(a.gates[0].openLanes).toHaveLength(2);
    expect(a.gates[1].openLanes).toHaveLength(2);
    for (let i = 2; i < a.gates.length; i++) {
      expect(a.gates[i].openLanes).toHaveLength(1);
      if (i >= 3) expect(a.gates[i].openLanes[0]).not.toBe(a.gates[i - 1].openLanes[0]);
    }
    for (const gate of a.gates) {
      for (const lane of gate.openLanes) expect([0, 1, 2]).toContain(lane);
    }
    const c = createRace(54321, PLAYER, false);
    expect(JSON.stringify(c.gates)).not.toBe(JSON.stringify(a.gates));
    expect(getRaceOutcome(a)).toBeNull();
  });

  it('normalises pace across species and sizes so a starter fish is competitive', () => {
    const starter = createRace(77, { speciesId: 'tangerine_clown', name: 'Starter', sizeFactor: 0.8 }, true);
    const giant = createRace(77, { speciesId: 'solaris_dragon', name: 'Giant', sizeFactor: 1.6 }, true);
    const run = (state: RaceState): RaceState => {
      let latched = false;
      let guard = 0;
      while (!state.complete && guard++ < 5000) {
        const p = state.racers.find((r) => r.isPlayer)!;
        const remaining = COURSE.lengthMeters - p.progress;
        const threshold = remaining <= 70 ? 4 : 60;
        if (!latched) {
          if (p.energy >= threshold && p.slowTimer <= 0) latched = true;
        } else if (p.energy <= 0) {
          latched = false;
        }
        stepRace(state, { targetLane: null, burst: latched });
      }
      return state;
    };
    run(starter);
    run(giant);
    const sp = starter.racers.find((r) => r.isPlayer)!;
    const gp = giant.racers.find((r) => r.isPlayer)!;
    expect(sp.appearance.speciesId).toBe('tangerine_clown');
    expect(gp.appearance.speciesId).toBe('solaris_dragon');
    expect(gp.finishTime).toBe(sp.finishTime);
    expect(gp.gatesCleared).toBe(sp.gatesCleared);
    expect(gp.gatesMissed).toBe(sp.gatesMissed);
    expect(gp.energy).toBe(sp.energy);
    expect(getRaceOutcome(starter)!.playerPlace).toBe(getRaceOutcome(giant)!.playerPlace);
  });

  it('replays a fixed input sequence identically independent of frame rate', () => {
    const reference = createRace(2026, PLAYER, false);
    const inputs: RaceInput[] = [];
    let target: RaceLane = 1;
    let decidedGate = -1;
    let latched = false;
    let guard = 0;
    while (!reference.complete && guard++ < 5000) {
      const p = reference.racers.find((r) => r.isPlayer)!;
      const gate = reference.gates[p.gateNext];
      if (gate) {
        const dist = gate.atMeters - p.progress;
        if (dist <= 26 && decidedGate !== gate.index) {
          decidedGate = gate.index;
          target = gate.openLanes
            .slice()
            .sort((a, b) => Math.abs(a - p.targetLane) - Math.abs(b - p.targetLane))[0];
        }
      } else {
        target = 1;
      }
      const remaining = COURSE.lengthMeters - p.progress;
      const threshold = remaining <= 70 ? 4 : 60;
      if (!latched) {
        if (p.energy >= threshold && p.slowTimer <= 0) latched = true;
      } else if (p.energy <= 0) {
        latched = false;
      }
      const input: RaceInput = { targetLane: target, burst: latched };
      inputs.push(input);
      stepRace(reference, input);
    }
    expect(reference.complete).toBe(true);
    expect(inputs.length).toBe(reference.tick);
    const refOutcome = getRaceOutcome(reference)!;
    expect(refOutcome.standings).toHaveLength(3);
    expect(ribbonForPlace(refOutcome.playerPlace)).toMatch(/gold|silver|bronze/);

    const replayAt = (frameDt: number): RaceState => {
      const state = createRace(2026, PLAYER, false);
      let acc = 0;
      let frames = 0;
      while (!state.complete && frames++ < 100000) {
        acc += frameDt;
        while (acc >= RACE_DT && !state.complete) {
          acc -= RACE_DT;
          const input = inputs[state.tick];
          if (!input) throw new Error('input sequence ran out');
          stepRace(state, input);
        }
      }
      return state;
    };
    const sequential = createRace(2026, PLAYER, false);
    for (const input of inputs) stepRace(sequential, input);
    for (const dt of [1 / 30, 1 / 120, 1 / 144]) {
      const replay = replayAt(dt);
      expect(replay.complete).toBe(true);
      expect(replay.elapsed).toBe(reference.elapsed);
      expect(replay.tick).toBe(reference.tick);
      expect(JSON.stringify(replay.racers.map((r) => [r.finishTime, r.place, r.gatesCleared, r.gatesMissed, r.energy]))).toBe(
        JSON.stringify(reference.racers.map((r) => [r.finishTime, r.place, r.gatesCleared, r.gatesMissed, r.energy]))
      );
      expect(JSON.stringify(getRaceOutcome(replay))).toBe(JSON.stringify(refOutcome));
    }
    expect(sequential.elapsed).toBe(reference.elapsed);
  });

  it('keeps a starter fish competitive: skilled steering and burst win most seeds, careless racing loses', () => {
    const seeds = 60;
    const runPolicy = (
      seed: number,
      assist: boolean,
      policy: { reactive: number; threshold: number; reserve: number }
    ): number => {
      const state = createRace(seed, PLAYER, assist);
      let target: RaceLane = 1;
      let decidedGate = -1;
      let latched = false;
      let guard = 0;
      while (!state.complete && guard++ < 5000) {
        const p = state.racers.find((r) => r.isPlayer)!;
        const gate = state.gates[p.gateNext];
        if (gate) {
          const dist = gate.atMeters - p.progress;
          if (dist <= policy.reactive && decidedGate !== gate.index) {
            decidedGate = gate.index;
            target = gate.openLanes
              .slice()
              .sort((a, b) => Math.abs(a - p.targetLane) - Math.abs(b - p.targetLane))[0];
          }
        } else {
          target = 1;
        }
        const remaining = COURSE.lengthMeters - p.progress;
        const threshold = remaining <= 70 ? 4 : policy.threshold;
        if (!latched) {
          if (p.energy >= threshold && p.slowTimer <= 0) latched = true;
        } else if (p.energy <= policy.reserve) {
          latched = false;
        }
        stepRace(state, { targetLane: assist ? null : target, burst: latched });
      }
      return getRaceOutcome(state)!.playerPlace;
    };
    let skilledWins = 0;
    let carelessWins = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      if (runPolicy(seed, false, { reactive: 26, threshold: 60, reserve: 0 }) === 1) skilledWins++;
      if (runPolicy(seed, false, { reactive: 26, threshold: 999, reserve: 0 }) === 1) carelessWins++;
    }
    expect(skilledWins / seeds).toBeGreaterThanOrEqual(0.75);
    expect(carelessWins / seeds).toBeLessThanOrEqual(0.2);
    // Auto-steer with good burst timing is also a strong, fair assist mode.
    let assistWins = 0;
    for (let seed = 1; seed <= 30; seed++) {
      if (runPolicy(seed, true, { reactive: 0, threshold: 60, reserve: 0 }) === 1) assistWins++;
    }
    expect(assistWins / 30).toBeGreaterThanOrEqual(0.8);
  });

  it('handles ties and ignores duplicate finish events', () => {
    const state = createRace(3, PLAYER, true);
    state.gates = [];
    for (const racer of state.racers) {
      racer.energy = 0;
      racer.lanePos = 1;
      racer.targetLane = 1;
      racer.progress = COURSE.lengthMeters - 0.2;
      if (racer.ai) {
        racer.ai = { ...racer.ai, pace: 1, lookahead: 1, mistakeRate: 0, burstThreshold: 999, burstReserve: 0 };
      }
    }
    stepRace(state, { targetLane: null, burst: false });
    expect(state.complete).toBe(true);
    expect(state.racers.every((r) => r.place === 1)).toBe(true);
    const outcome = getRaceOutcome(state)!;
    expect(outcome.playerPlace).toBe(1);
    expect(outcome.tied).toBe(true);
    expect(outcome.standings.every((s) => s.place === 1)).toBe(true);
    expect(racePlaceLabel(outcome.playerPlace, outcome.tied)).toBe('Tied 1st');
    const frozen = JSON.stringify(state);
    stepRace(state, { targetLane: 0, burst: true });
    stepRace(state, { targetLane: 2, burst: true });
    expect(JSON.stringify(state)).toBe(frozen);
    expect(JSON.stringify(getRaceOutcome(state))).toBe(JSON.stringify(outcome));

    // Two racers already ahead on the same tick: the trailing pair share 2nd.
    const second = createRace(4, PLAYER, true);
    second.gates = [];
    const player = second.racers.find((r) => r.isPlayer)!;
    const rivalA = second.racers.find((r) => !r.isPlayer && r.id === 'rival_0')!;
    const rivalB = second.racers.find((r) => r.id === 'rival_1')!;
    for (const racer of [player, rivalA, rivalB]) {
      racer.energy = 0;
      racer.lanePos = 1;
      racer.targetLane = 1;
      if (racer.ai) {
        racer.ai = { ...racer.ai, pace: 1, lookahead: 1, mistakeRate: 0, burstThreshold: 999, burstReserve: 0 };
      }
    }
    rivalA.progress = COURSE.lengthMeters - 0.1;
    player.progress = COURSE.lengthMeters - 0.2;
    rivalB.progress = COURSE.lengthMeters - 0.2;
    stepRace(second, { targetLane: null, burst: false });
    const secondOutcome = getRaceOutcome(second)!;
    expect(rivalA.place).toBe(1);
    expect(player.place).toBe(2);
    expect(rivalB.place).toBe(2);
    expect(secondOutcome.playerPlace).toBe(2);
    expect(secondOutcome.tied).toBe(true);
    expect(racePlaceLabel(2, true)).toBe('Tied 2nd');
  });
});

describe('Reef Race rewards', () => {
  it('saves separate manual/assist bests, awards ribbons and a capped first-win bonus without touching bait, Derby or fish', () => {
    const save = freshSave();
    const before = protectedSnapshot(save);
    const state = ensureCompetitions(save);
    const startPearls = save.pearls;
    const startTotal = save.totalPearlsEarned;

    expect(state.raceBests[raceBestKey(COURSE_ID, false)]).toBeUndefined();
    const firstManual = applyRaceResult(
      save,
      { courseId: COURSE_ID, assist: false, timeMs: 13250, place: 1, fish: { name: 'Sunny', speciesId: 'tangerine_clown' } },
      NOW
    );
    expect(firstManual).toMatchObject({
      courseId: COURSE_ID,
      assist: false,
      place: 1,
      tied: false,
      ribbon: 'gold',
      newBest: true,
      previousBestMs: null,
      bonusPearls: RACE_FIRST_WIN_BONUS.manual,
      firstWinBonus: true
    });
    expect(state.raceWins).toBe(1);
    expect(state.raceRuns).toBe(1);
    expect(state.raceRibbons).toEqual({ gold: 1, silver: 0, bronze: 0 });
    expect(state.raceFirstWinBonus).toEqual({ manual: true, assist: false });
    expect(state.raceBests[raceBestKey(COURSE_ID, false)]).toMatchObject({ ms: 13250, fishName: 'Sunny', speciesId: 'tangerine_clown' });
    expect(save.pearls).toBe(startPearls + RACE_FIRST_WIN_BONUS.manual);
    expect(save.totalPearlsEarned).toBe(startTotal + RACE_FIRST_WIN_BONUS.manual);
    expect(protectedSnapshot(save)).toBe(before);

    // Second manual win is slower: still counts a win + gold ribbon, no second bonus, best stays.
    const secondManual = applyRaceResult(
      save,
      { courseId: COURSE_ID, assist: false, timeMs: 13900, place: 1, fish: { name: 'Sunny', speciesId: 'tangerine_clown' } },
      NOW + 1
    );
    expect(secondManual.newBest).toBe(false);
    expect(secondManual.previousBestMs).toBe(13250);
    expect(secondManual.firstWinBonus).toBe(false);
    expect(secondManual.bonusPearls).toBe(0);
    expect(state.raceWins).toBe(2);
    expect(state.raceRibbons.gold).toBe(2);
    expect(state.raceBests[raceBestKey(COURSE_ID, false)].ms).toBe(13250);
    expect(save.pearls).toBe(startPearls + RACE_FIRST_WIN_BONUS.manual);

    // Auto-steer has its own best and its own one-time capped first-win bonus.
    const firstAssist = applyRaceResult(
      save,
      { courseId: COURSE_ID, assist: true, timeMs: 14000, place: 1, fish: { name: 'Sunny', speciesId: 'tangerine_clown' } },
      NOW + 2
    );
    expect(firstAssist.newBest).toBe(true);
    expect(firstAssist.firstWinBonus).toBe(true);
    expect(firstAssist.bonusPearls).toBe(RACE_FIRST_WIN_BONUS.assist);
    expect(state.raceWins).toBe(3);
    expect(state.raceFirstWinBonus).toEqual({ manual: true, assist: true });
    expect(state.raceBests[raceBestKey(COURSE_ID, true)].ms).toBe(14000);
    expect(state.raceBests[raceBestKey(COURSE_ID, false)].ms).toBe(13250);
    expect(save.pearls).toBe(startPearls + RACE_FIRST_WIN_BONUS.manual + RACE_FIRST_WIN_BONUS.assist);

    const fasterAssist = applyRaceResult(
      save,
      { courseId: COURSE_ID, assist: true, timeMs: 12100, place: 1, fish: { name: 'Sunny', speciesId: 'tangerine_clown' } },
      NOW + 3
    );
    expect(fasterAssist.newBest).toBe(true);
    expect(fasterAssist.previousBestMs).toBe(14000);
    expect(fasterAssist.firstWinBonus).toBe(false);
    expect(state.raceBests[raceBestKey(COURSE_ID, true)].ms).toBe(12100);
    expect(save.pearls).toBe(startPearls + RACE_FIRST_WIN_BONUS.manual + RACE_FIRST_WIN_BONUS.assist);

    // Lower places award ribbons only.
    const silver = applyRaceResult(save, { courseId: COURSE_ID, assist: false, timeMs: 13500, place: 2 }, NOW + 4);
    const bronze = applyRaceResult(save, { courseId: COURSE_ID, assist: false, timeMs: 13600, place: 3 }, NOW + 5);
    expect(silver).toMatchObject({ ribbon: 'silver', newBest: false, bonusPearls: 0, firstWinBonus: false });
    expect(bronze).toMatchObject({ ribbon: 'bronze', newBest: false, bonusPearls: 0, firstWinBonus: false });
    expect(state.raceWins).toBe(4);
    expect(state.raceRibbons).toEqual({ gold: 4, silver: 1, bronze: 1 });
    expect(state.raceRuns).toBe(6);
    expect(state.raceBests[raceBestKey(COURSE_ID, false)].ms).toBe(13250);
    expect(protectedSnapshot(save)).toBe(before);
    expect(formatRaceTime(13250)).toBe('13.25s');
  });
});

// ---------------------------------------------------------------------------
// Harbour Cup: scoring, seeded rivals, storage
// ---------------------------------------------------------------------------

describe('Harbour Cup scoring and rival simulation', () => {
  it('scores kept catches by rarity and size and ignores junk/pearls', () => {
    expect(CUP_RARITY_POINTS.common).toBe(10);
    expect(cupPointsForCatch('tangerine_clown', 1)).toBe(10);
    expect(cupPointsForCatch('tangerine_clown', 0.5)).toBe(5);
    expect(cupPointsForCatch('tangerine_clown', 9)).toBe(16);
    const rare = getZoneSpecies('shallow').find((s) => s.rarity === 'rare')!;
    expect(cupPointsForCatch(rare.id, 1.15)).toBe(69);
    expect(cupPointsForCatch('old_barnaby', 1.6)).toBe(256);

    const result = makeResult({
      zoneId: 'shallow',
      maxDepth: 33.4,
      maxLineDepth: 40,
      snapped: false,
      catches: [catchItem('tangerine_clown', 1), catchItem(rare.id, 1.15)],
      junkCatches: ['barnacle_compass'],
      pearlsCollected: 999
    });
    const kept = scoreCupCast(result, NOW, 0, false);
    expect(kept.score).toBe(79);
    expect(kept.depth).toBe(33.4);
    expect(kept.maxDepth).toBe(33.4);
    expect(kept.snapped).toBe(false);
    expect(kept.catches.map((c) => c.points)).toEqual([10, 69]);

    const snapped = scoreCupCast({ ...result, snapped: true }, NOW, 2, false);
    expect(snapped.score).toBe(79);
    expect(snapped.snapped).toBe(true);
    expect(snapped.depth).toBe(0);
    expect(snapped.maxDepth).toBe(33.4);
    const empty = scoreCupCast(makeResult({ zoneId: 'shallow', snapped: true, maxDepth: 12 }), NOW, 0, false);
    expect(empty.score).toBe(0);
    expect(empty.depth).toBe(0);
  });

  it('generates deterministic seeded rival casts under matched zone, line depth and capacity', () => {
    const params = { zoneId: 'shallow' as ZoneId, maxLineDepth: 22, capacity: CAP, seed: 987654, castIndex: 1, suddenDeath: false };
    const a = simulateRivalCast(params);
    const b = simulateRivalCast(params);
    expect(a).toEqual(b);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    let sawDifference = false;
    for (let seed = 1; seed <= 12; seed++) {
      const cast = simulateRivalCast({ ...params, seed });
      expect(cast.seed).toBe(seed);
      expect(cast.zoneId).toBe('shallow');
      expect(cast.castIndex).toBe(1);
      expect(cast.catches.length).toBeLessThanOrEqual(CAP);
      if (cast.snapped) {
        expect(cast.depth).toBe(0);
      } else {
        expect(cast.catches.length).toBe(CAP);
        expect(cast.depth).toBe(Math.round(Math.min(22, ZONE_MAP.shallow.maxDepthMeters) * 10) / 10);
      }
      expect(cast.score).toBe(cast.catches.reduce((sum, c) => sum + c.points, 0));
      if (cast.score !== a.score || cast.snapped !== a.snapped) sawDifference = true;
    }
    expect(sawDifference).toBe(true);

    // Deep zone + larger hook capacity stays under the same reach and capacity limits.
    const deep = simulateRivalCast({ ...params, zoneId: 'trench', maxLineDepth: 240, capacity: 6, seed: 42 });
    expect(deep.zoneId).toBe('trench');
    expect(deep.catches.length).toBeLessThanOrEqual(6);
    if (!deep.snapped) expect(deep.depth).toBe(Math.min(240, ZONE_MAP.trench.maxDepthMeters));
  });

  it('answers each Cup cast with a seeded rival cast under matching conditions', () => {
    const { save, cup } = prepareCupSave();
    const bracket = startCupBracket(cup, NOW, { seed: 4242 })!;
    finishCupCast(save, scoredResult(50, { zoneId: 'kelp', maxDepth: 30, maxLineDepth: 36 }), NOW + 1000);
    const active = cup.bracket!;
    expect(active.matches[0].playerCasts).toHaveLength(1);
    expect(active.matches[0].rivalCasts).toHaveLength(1);
    const stored = active.matches[0].rivalCasts[0];
    const expected = simulateMatchRivalCast(active, active.matches[0], 0, false, 'kelp', 36, CAP);
    expect(stored).toEqual(expected);
    expect(stored.zoneId).toBe('kelp');
    expect(stored.catches.length).toBeLessThanOrEqual(CAP);
    if (stored.snapped) expect(stored.depth).toBe(0);
    else expect(stored.depth).toBe(Math.round(Math.min(36, ZONE_MAP.kelp.maxDepthMeters) * 10) / 10);
    expect(bracket.round).toBe(0);
  });

  it('keeps rival scores identical after a reload mid-round', () => {
    const { save, cup } = prepareCupSave();
    startCupBracket(cup, NOW, { seed: 13579 });
    finishCupCast(save, scoredResult(40), NOW + 1000);
    const storedRival = JSON.parse(JSON.stringify(cup.bracket!.matches[0].rivalCasts));
    const sanitized = sanitizeCompetitions(JSON.parse(JSON.stringify(save.competitions)));
    expect(sanitized.cup.bracket).not.toBeNull();
    const rebuilt = sanitized.cup.bracket!;
    expect(rebuilt.seed).toBe(13579);
    expect(rebuilt.round).toBe(0);
    expect(rebuilt.matches[0].opponentId).toBe(cup.bracket!.matches[0].opponentId);
    expect(rebuilt.matches[0].playerCasts).toHaveLength(1);
    expect(rebuilt.matches[0].rivalCasts).toEqual(storedRival);

    // Continue both the original and the reloaded profile with the same cast.
    const reloadedSave = freshSave();
    reloadedSave.competitions = sanitized;
    const nextCast = scoredResult(60, { zoneId: 'shallow', maxDepth: 24, maxLineDepth: 24 });
    finishCupCast(save, nextCast, NOW + 2000);
    finishCupCast(reloadedSave, nextCast, NOW + 2000);
    const originalCast = cup.bracket!.matches[0].rivalCasts[1];
    const reloadedCast = sanitized.cup.bracket!.matches[0].rivalCasts[1];
    expect(reloadedCast).toEqual(originalCast);
    expect(reloadedCast.score).toBe(originalCast.score);
    expect(reloadedCast.depth).toBe(originalCast.depth);
    expect(sanitized.cup.bracket!.matches[0].playerCasts).toHaveLength(2);
    expect(sanitized.cup.bracket!.matches[0].rivalCasts).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Harbour Cup: bracket flow
// ---------------------------------------------------------------------------

describe('Harbour Cup bracket', () => {
  it('seeds eight anglers (you + seven rivals) deterministically with a full side bracket', () => {
    const a = createCupAnglers(555, WEEK);
    const b = createCupAnglers(555, WEEK);
    expect(a).toEqual(b);
    expect(a).toHaveLength(8);
    const player = a.find((x) => x.isPlayer)!;
    expect(player.id).toBe('you');
    expect(player.seed).toBe(8);
    const rivals = a.filter((x) => !x.isPlayer);
    expect(rivals).toHaveLength(7);
    expect(new Set(rivals.map((r) => r.name)).size).toBe(7);
    expect(new Set(rivals.map((r) => r.seed)).size).toBe(7);
    const bracket = trialBracket(555);
    expect(bracket.opponents).toHaveLength(3);
    expect(bracket.opponents[0]).toBe(a.find((x) => x.seed === 1)!.id);
    expect(bracket.sideResults).toHaveLength(4);
    expect(bracket.matches).toHaveLength(1);
    expect(bracket.matches[0].opponentSeed).toBe(1);
  });

  it('plays three rounds of three casts, saves progress each cast and awards exactly one trophy/title per winning entry', () => {
    const { save, cup } = prepareCupSave();
    const state = ensureCompetitions(save);
    const before = protectedSnapshot(save);
    const startPearls = save.pearls;
    startCupBracket(cup, NOW, { seed: 777 });
    expect(cup.attempts).toBe(1);
    expect(cup.trophies).toBe(0);
    expect(state.cupWins).toBe(0);
    expect(state.cup.titles).toHaveLength(0);

    let castNumber = 0;
    for (let round = 0; round < CUP_ROUNDS; round++) {
      expect(cup.bracket).not.toBeNull();
      expect(cup.bracket!.round).toBe(round);
      expect(cup.bracket!.matches).toHaveLength(round + 1);
      const match = cup.bracket!.matches[round];
      expect(match.status).toBe('playing');
      for (let c = 0; c < CUP_CASTS_PER_ROUND; c++) {
        expect(cup.bracket!.round).toBe(round);
        finishCupCast(save, strongResult(), NOW + (castNumber + 1) * 1000);
        castNumber += 1;
        const played = cup.bracket ? cup.bracket.matches[round] : null;
        if (c < CUP_CASTS_PER_ROUND - 1) {
          expect(cup.bracket).not.toBeNull();
          expect(played!.status).toBe('playing');
          expect(played!.playerCasts).toHaveLength(c + 1);
          expect(played!.rivalCasts).toHaveLength(c + 1);
          expect(cup.bracket!.round).toBe(round);
        } else if (round < CUP_ROUNDS - 1) {
          expect(cup.bracket).not.toBeNull();
          expect(cup.bracket!.round).toBe(round + 1);
          expect(cup.bracket!.matches).toHaveLength(round + 2);
          const won = cup.bracket!.matches[round];
          expect(won.status).toBe('won');
          expect(won.decidedBy).toBe('score');
          expect(won.playerCasts).toHaveLength(3);
          expect(cup.bracket!.matches[round + 1].playerCasts).toHaveLength(0);
          expect(state.cupWins).toBe(0);
          expect(cup.trophies).toBe(0);
        }
      }
    }

    expect(castNumber).toBe(9);
    expect(cup.bracket).toBeNull();
    expect(state.cupWins).toBe(1);
    expect(cup.trophies).toBe(1);
    expect(cup.titles).toHaveLength(1);
    expect(cup.activeTitleId).toBe(cup.titles[0].id);
    expect(cup.titles[0].label).toContain('Harbour Cup Champion');
    expect(cup.titles[0].entryId).toContain('cup_');
    expect(cup.last).toMatchObject({ status: 'champion', practice: false, trophyAwarded: true, wins: 3, roundReached: 2 });
    expect(cup.last!.titleLabel).toBe(cup.titles[0].label);
    expect(cup.last!.matches).toHaveLength(3);
    expect(cup.last!.matches.every((m) => m.outcome === 'won')).toBe(true);
    expect(save.pearls).toBe(startPearls);
    expect(protectedSnapshot(save)).toBe(before);

    // Duplicate finish calls after the win are inert: still exactly one trophy/title/win.
    const lastSnapshot = JSON.stringify(cup);
    for (let i = 0; i < 3; i++) finishCupCast(save, strongResult(), NOW + 60000 + i * 1000);
    expect(state.cupWins).toBe(1);
    expect(cup.trophies).toBe(1);
    expect(cup.titles).toHaveLength(1);
    expect(JSON.stringify(cup)).toBe(lastSnapshot);
  });

  it('handles a snapped line: landed catches score, depth is 0 m, and the cast still advances', () => {
    const { save, cup } = prepareCupSave();
    startCupBracket(cup, NOW, { seed: 111 });
    const snapped = scoredResult(79, { snapped: true, maxDepth: 37.5, maxLineDepth: 40, zoneId: 'shallow' });
    finishCupCast(save, snapped, NOW + 1000);
    const match = cup.bracket!.matches[0];
    expect(match.playerCasts).toHaveLength(1);
    expect(match.rivalCasts).toHaveLength(1);
    const cast = match.playerCasts[0];
    expect(cast.snapped).toBe(true);
    expect(cast.score).toBe(79);
    expect(cast.depth).toBe(0);
    expect(cast.maxDepth).toBe(37.5);
    expect(cast.catches.length).toBe(8);
    expect(cast.catches.reduce((sum, c) => sum + c.points, 0)).toBe(79);
    const totals = cupMatchTotals(match);
    expect(totals.playerTotal).toBe(79);
    expect(totals.playerCasts).toBe(1);
    expect(totals.regulationComplete).toBe(false);

    // Snapped casts never count for the depth tiebreak.
    const tie = scoredResult(60, { snapped: true, maxDepth: 99, maxLineDepth: 99, zoneId: 'shallow' });
    const depthCheck = scoreCupCast(tie, NOW, 1, false);
    expect(depthCheck.depth).toBe(0);
    expect(depthCheck.score).toBe(60);
  });

  it('ignores Endless runs and casts when no bracket is active', () => {
    const save = freshSave();
    // Exercise an old save without the optional competitions field too.
    delete save.competitions;
    expect(save.competitions).toBeUndefined();
    finishCupCast(save, strongResult(), NOW);
    expect(save.competitions).toBeDefined();
    expect(save.competitions!.version).toBe(COMPETITION_STATE_VERSION);
    expect(save.competitions!.cup.attempts).toBe(0);
    expect(save.competitions!.cup.trophies).toBe(0);

    const cup = save.competitions!.cup;
    syncCupWeek(cup, getWeekKey(new Date(NOW)), NOW);
    startCupBracket(cup, NOW, { seed: 222 });
    finishCupCast(save, makeResult({ ...strongResult(), endless: true, endlessScore: 9999 }), NOW + 1000);
    expect(cup.bracket!.matches[0].playerCasts).toHaveLength(0);
    expect(cup.bracket!.matches[0].rivalCasts).toHaveLength(0);
    expect(save.endlessBest).toBe(0);
  });

  it('uses deepest un-snapped cast for tied scores, then sudden-death casts until the tie breaks', () => {
    const noSnapSeed = findSeed((b, m) =>
      [0, 1, 2].every((i) => !simulateMatchRivalCast(b, m, i, false, 'shallow', 20, CAP).snapped)
    );

    // Depth tiebreak loss: equal scores each cast, player only reached 10 m vs rival 20 m.
    {
      const { save, cup } = prepareCupSave();
      startCupBracket(cup, NOW, { seed: noSnapSeed });
      const bracket = cup.bracket!;
      for (let i = 0; i < 3; i++) {
        const rival = simulateMatchRivalCast(bracket, bracket.matches[0], i, false, 'shallow', 20, CAP);
        finishCupCast(save, scoredResult(rival.score, { maxDepth: 10, maxLineDepth: 20 }), NOW + (i + 1) * 1000);
      }
      expect(cup.bracket).toBeNull();
      expect(cup.last!.status).toBe('eliminated');
      expect(cup.last!.matches[0].outcome).toBe('lost');
      expect(cup.last!.matches[0].decidedBy).toBe('depth');
      expect(cup.last!.matches[0].playerScore).toBe(cup.last!.matches[0].rivalScore);
      expect(cup.last!.matches[0].playerDepth).toBe(10);
      expect(cup.last!.matches[0].rivalDepth).toBe(20);
      expect(cup.trophies).toBe(0);
      expect(cup.titles).toHaveLength(0);
    }

    // Depth tiebreak win: same scores, player reached 25 m vs rival 20 m.
    {
      const { save, cup } = prepareCupSave();
      startCupBracket(cup, NOW, { seed: noSnapSeed });
      const bracket = cup.bracket!;
      for (let i = 0; i < 3; i++) {
        const rival = simulateMatchRivalCast(bracket, bracket.matches[0], i, false, 'shallow', 20, CAP);
        finishCupCast(save, scoredResult(rival.score, { maxDepth: 25, maxLineDepth: 20 }), NOW + (i + 1) * 1000);
      }
      expect(cup.bracket).not.toBeNull();
      expect(cup.bracket!.round).toBe(1);
      expect(cup.bracket!.matches[0].status).toBe('won');
      expect(cup.bracket!.matches[0].decidedBy).toBe('depth');
    }

    // Scores and depth both level: sudden death repeats until a cast breaks the tie.
    {
      const { save, cup } = prepareCupSave();
      const state = ensureCompetitions(save);
      startCupBracket(cup, NOW, { seed: noSnapSeed });
      const bracket = cup.bracket!;
      for (let i = 0; i < 3; i++) {
        const rival = simulateMatchRivalCast(bracket, bracket.matches[0], i, false, 'shallow', 20, CAP);
        finishCupCast(save, scoredResult(rival.score, { maxDepth: 20, maxLineDepth: 20 }), NOW + (i + 1) * 1000);
      }
      expect(cup.bracket).not.toBeNull();
      expect(cup.bracket!.round).toBe(0);
      const tied = cup.bracket!.matches[0];
      expect(tied.status).toBe('playing');
      expect(tied.suddenDeath).toEqual({ playerCasts: [], rivalCasts: [] });
      const totals = cupMatchTotals(tied);
      expect(totals.regulationComplete).toBe(true);
      expect(totals.suddenDeath).toBe(true);
      expect(totals.playerTotal).toBe(totals.rivalTotal);
      expect(totals.playerDepth).toBe(totals.rivalDepth);

      // Sudden death 1: mirror rival exactly -> still level, another cast is required.
      const sdRival1 = simulateMatchRivalCast(cup.bracket!, tied, 0, true, 'shallow', 20, CAP);
      const mirror = scoredResult(sdRival1.score, {
        snapped: sdRival1.snapped,
        maxDepth: sdRival1.snapped ? sdRival1.maxDepth : 20,
        maxLineDepth: 20,
        zoneId: 'shallow'
      });
      finishCupCast(save, mirror, NOW + 5000);
      expect(cup.bracket).not.toBeNull();
      expect(cup.bracket!.round).toBe(0);
      expect(cup.bracket!.matches[0].status).toBe('playing');
      expect(cup.bracket!.matches[0].suddenDeath!.playerCasts).toHaveLength(1);
      expect(cup.bracket!.matches[0].suddenDeath!.rivalCasts).toHaveLength(1);
      expect(cup.bracket!.matches[0].suddenDeath!.playerCasts[0].suddenDeath).toBe(true);

      // Sudden death 2: beat the rival's answering cast -> round won on sudden death.
      const sdRival2 = simulateMatchRivalCast(cup.bracket!, cup.bracket!.matches[0], 1, true, 'shallow', 20, CAP);
      finishCupCast(save, scoredResult(sdRival2.score + 5, { maxDepth: 20, maxLineDepth: 20, zoneId: 'shallow' }), NOW + 6000);
      expect(cup.bracket).not.toBeNull();
      expect(cup.bracket!.round).toBe(1);
      expect(cup.bracket!.matches[0].status).toBe('won');
      expect(cup.bracket!.matches[0].decidedBy).toBe('sudden_death');
      expect(cup.bracket!.matches[0].suddenDeath!.playerCasts).toHaveLength(2);
      expect(state.cupWins).toBe(0);
      expect(cup.trophies).toBe(0);
    }
  });

  it('allows practice after elimination without awarding trophies/titles, keeping entry counters separate', () => {
    const loseSeed = findSeed((b, m) => simulateMatchRivalCast(b, m, 0, false, 'shallow', 20, CAP).score > 0);
    const { save, cup } = prepareCupSave();
    const state = ensureCompetitions(save);
    startCupBracket(cup, NOW, { seed: loseSeed });
    for (let i = 0; i < 3; i++) {
      finishCupCast(save, scoredResult(0, { maxDepth: 20, maxLineDepth: 20 }), NOW + (i + 1) * 1000);
    }
    expect(cup.bracket).toBeNull();
    expect(cup.last!.status).toBe('eliminated');
    expect(cup.last!.roundReached).toBe(0);
    expect(cup.attempts).toBe(1);
    expect(cup.practiceRuns).toBe(0);
    expect(state.cupWins).toBe(0);
    expect(cup.trophies).toBe(0);
    expect(cup.titles).toHaveLength(0);

    // Practice bracket starts afterwards without touching the ranked attempt counter.
    const practice = startCupBracket(cup, NOW + 5000, { practice: true, seed: 9001 });
    expect(practice).not.toBeNull();
    expect(practice!.practice).toBe(true);
    expect(cup.attempts).toBe(1);
    expect(cup.practiceRuns).toBe(1);
    expect(cup.bracket).not.toBeNull();
    let castNumber = 0;
    for (let c = 0; c < 9; c++) {
      finishCupCast(save, strongResult(), NOW + 6000 + castNumber * 1000);
      castNumber += 1;
    }
    expect(cup.bracket).toBeNull();
    expect(cup.last).toMatchObject({ status: 'champion', practice: true, trophyAwarded: false, titleLabel: null });
    expect(cup.last!.note).toContain('Practice');
    expect(cup.trophies).toBe(0);
    expect(state.cupWins).toBe(0);
    expect(cup.titles).toHaveLength(0);
    expect(cup.attempts).toBe(1);
    expect(cup.practiceRuns).toBe(1);

    // A new ranked entry increments only the attempt counter.
    startCupBracket(cup, NOW + 30000, { practice: false, seed: 9002 });
    expect(cup.attempts).toBe(2);
    expect(cup.practiceRuns).toBe(1);
    expect(state.cupWins).toBe(0);
    expect(cup.trophies).toBe(0);
    // Withdrawing ends the bracket with no reward and no extra entry.
    expect(withdrawCup(cup, NOW + 31000)).toBe(true);
    expect(withdrawCup(cup, NOW + 32000)).toBe(false);
    expect(cup.bracket).toBeNull();
    expect(cup.last!.status).toBe('withdrawn');
    expect(cup.trophies).toBe(0);
    expect(cup.attempts).toBe(2);
    expect(state.cupWins).toBe(0);
  });

  it('expires an unfinished bracket at weekly rollover without losing entries or awards', () => {
    const { save, cup } = prepareCupSave();
    const state = ensureCompetitions(save);
    state.cupWins = 2;
    cup.trophies = 2;
    startCupBracket(cup, NOW, { seed: 31337 });
    finishCupCast(save, strongResult(), NOW + 1000);
    expect(cup.bracket!.matches[0].playerCasts).toHaveLength(1);
    const attemptsBefore = cup.attempts;
    const nextNow = NOW + 7 * 24 * 3600 * 1000;
    expect(getWeekKey(new Date(nextNow))).not.toBe(WEEK);

    finishCupCast(save, strongResult(), nextNow);
    expect(cup.weekKey).toBe(getWeekKey(new Date(nextNow)));
    expect(cup.bracket).toBeNull();
    expect(cup.last).toMatchObject({ status: 'expired', trophyAwarded: false, titleLabel: null, roundReached: 0 });
    expect(cup.last!.wins).toBe(0);
    expect(cup.attempts).toBe(attemptsBefore);
    expect(cup.trophies).toBe(2);
    expect(state.cupWins).toBe(2);
    expect(cup.titles).toHaveLength(0);
    expect(cup.notice ?? '').toContain('expired');

    // Pure sync behaviour mirrors the same rollover rules.
    const pure = createCupState(WEEK, 1);
    expect(syncCupWeek(pure, WEEK, NOW)).toBe(false);
    const bracket = startCupBracket(pure, NOW, { seed: 99 })!;
    expect(bracket.round).toBe(0);
    pure.titles.push({ id: 't1', label: 'Old title', weekKey: WEEK, wonAt: NOW, entryId: 'e1' });
    pure.trophies = 3;
    pure.activeTitleId = 't1';
    expect(syncCupWeek(pure, getWeekKey(new Date(nextNow)), nextNow)).toBe(true);
    expect(pure.weekKey).toBe(getWeekKey(new Date(nextNow)));
    expect(pure.bracket).toBeNull();
    expect(pure.last!.status).toBe('expired');
    expect(pure.trophies).toBe(3);
    expect(pure.titles).toHaveLength(1);
    expect(pure.activeTitleId).toBe('t1');
    expect(syncCupWeek(pure, getWeekKey(new Date(nextNow)), nextNow + 1)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Persistence sanitization
// ---------------------------------------------------------------------------

describe('CompetitionState sanitization', () => {
  it('builds a complete default from nothing and preserves legacy numeric raceWins/cupWins', () => {
    const empty = sanitizeCompetitions(undefined);
    expect(empty).toMatchObject({
      version: COMPETITION_STATE_VERSION,
      raceWins: 0,
      cupWins: 0,
      raceRuns: 0,
      raceBests: {},
      raceRibbons: { gold: 0, silver: 0, bronze: 0 },
      raceFirstWinBonus: { manual: false, assist: false },
      raceSelectedFishUid: null,
      raceAssist: false
    });
    expect(empty.cup).toMatchObject({ attempts: 0, practiceRuns: 0, trophies: 0, titles: [], activeTitleId: null, bracket: null, last: null });
    expect(empty.cup.weekKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    for (const raw of [null, 'junk', 42, [], true]) {
      expect(sanitizeCompetitions(raw)).toEqual(empty);
    }

    const legacy = sanitizeCompetitions({ raceWins: 3, cupWins: 2 });
    expect(legacy.raceWins).toBe(3);
    expect(legacy.cupWins).toBe(2);
    expect(legacy.cup.trophies).toBe(2);
    expect(legacy.cup.bracket).toBeNull();
    expect(legacy.version).toBe(COMPETITION_STATE_VERSION);

    const messy = sanitizeCompetitions({
      raceWins: -5,
      cupWins: Number.NaN,
      raceRuns: '12',
      raceBests: {
        'kelp_gate_sprint:manual': { ms: 14000, at: 5, fishName: 'Sunny', speciesId: 'tangerine_clown' },
        'kelp_gate_sprint:assist': { ms: -1 },
        'bad key': { ms: 1000 },
        'kelp_gate_sprint:other': { ms: 1000 },
        'kelp_gate_sprint:manual2': { ms: 1000 }
      },
      raceRibbons: { gold: 2, silver: -1, bronze: '4', extra: 9 },
      raceFirstWinBonus: { manual: true, assist: 0 },
      raceSelectedFishUid: 123,
      raceAssist: 'yes'
    });
    expect(messy.raceWins).toBe(0);
    expect(messy.cupWins).toBe(0);
    expect(messy.raceRuns).toBe(12);
    expect(Object.keys(messy.raceBests)).toEqual(['kelp_gate_sprint:manual']);
    expect(messy.raceBests['kelp_gate_sprint:manual'].ms).toBe(14000);
    expect(messy.raceRibbons).toEqual({ gold: 2, silver: 0, bronze: 4 });
    expect(messy.raceFirstWinBonus).toEqual({ manual: true, assist: false });
    expect(messy.raceSelectedFishUid).toBeNull();
    expect(messy.raceAssist).toBe(false);
  });

  it('round-trips a real mid-round Cup bracket, titles and bests without corrupting progress', () => {
    const { save, cup } = prepareCupSave();
    const state = ensureCompetitions(save);
    state.raceWins = 5;
    state.raceAssist = true;
    state.raceSelectedFishUid = 'fish_uid_1';
    state.raceBests['kelp_gate_sprint:assist'] = { ms: 12345, at: NOW, fishName: 'Sunny', speciesId: 'tangerine_clown' };
    state.raceFirstWinBonus = { manual: true, assist: false };
    state.raceRibbons = { gold: 4, silver: 1, bronze: 2 };
    startCupBracket(cup, NOW, { seed: 2468 });
    finishCupCast(save, strongResult(), NOW + 1000);
    finishCupCast(save, strongResult(), NOW + 2000);
    // Win the quarterfinal so the semifinal bracket is live with a previous match summary.
    finishCupCast(save, strongResult(), NOW + 3000);
    expect(cup.bracket!.round).toBe(1);
    finishCupCast(save, strongResult(), NOW + 4000);
    const raw = JSON.parse(JSON.stringify(save.competitions));
    const restored = sanitizeCompetitions(raw);
    expect(restored.raceWins).toBe(5);
    expect(restored.cupWins).toBe(0);
    expect(restored.raceAssist).toBe(true);
    expect(restored.raceSelectedFishUid).toBe('fish_uid_1');
    expect(restored.raceBests['kelp_gate_sprint:assist'].ms).toBe(12345);
    expect(restored.raceFirstWinBonus).toEqual({ manual: true, assist: false });
    expect(restored.raceRibbons).toEqual({ gold: 4, silver: 1, bronze: 2 });
    expect(restored.cup.attempts).toBe(1);
    expect(restored.cup.bracket).not.toBeNull();
    const rb = restored.cup.bracket!;
    expect(rb.id).toBe(cup.bracket!.id);
    expect(rb.seed).toBe(2468);
    expect(rb.round).toBe(1);
    expect(rb.matches).toHaveLength(2);
    expect(rb.matches[0].status).toBe('won');
    expect(rb.matches[0].playerCasts).toHaveLength(3);
    expect(rb.matches[0].rivalCasts).toEqual(cup.bracket!.matches[0].rivalCasts);
    expect(rb.matches[1].opponentId).toBe(cup.bracket!.matches[1].opponentId);
    expect(rb.matches[1].playerCasts).toHaveLength(1);
    expect(rb.matches[1].rivalCasts).toEqual(cup.bracket!.matches[1].rivalCasts);

    // Continue from the restored state: cast 2 answers identically.
    const save2 = freshSave();
    save2.competitions = restored;
    finishCupCast(save, strongResult(), NOW + 5000);
    finishCupCast(save2, strongResult(), NOW + 5000);
    expect(restored.cup.bracket!.matches[1].rivalCasts[1]).toEqual(cup.bracket!.matches[1].rivalCasts[1]);

    // Titles and summaries survive too.
    const withWin = sanitizeCompetitions({
      ...raw,
      cupWins: 1,
      cup: {
        ...raw.cup,
        bracket: null,
        attempts: 4,
        trophies: 1,
        titles: [{ id: 't1', label: 'Harbour Cup Champion - Test', weekKey: WEEK, wonAt: NOW, entryId: 'e1' }, { bad: true }],
        activeTitleId: 't1',
        last: {
          id: 'e1',
          seed: 10,
          weekKey: WEEK,
          practice: false,
          status: 'champion',
          roundReached: 2,
          wins: 3,
          startedAt: NOW,
          endedAt: NOW + 10,
          titleLabel: 'Harbour Cup Champion - Test',
          trophyAwarded: true,
          note: 'Won it',
          matches: [{ round: 2, opponentName: 'Rival', playerScore: 300, rivalScore: 200, outcome: 'won', decidedBy: 'score' }]
        }
      }
    });
    expect(withWin.cupWins).toBe(1);
    expect(withWin.cup.trophies).toBe(1);
    expect(withWin.cup.titles).toHaveLength(1);
    expect(withWin.cup.titles[0].id).toBe('t1');
    expect(withWin.cup.activeTitleId).toBe('t1');
    expect(withWin.cup.last).toMatchObject({ status: 'champion', trophyAwarded: true, wins: 3 });
    expect(withWin.cup.last!.matches[0].playerScore).toBe(300);
  });

  it('repairs corrupt Cup state defensively instead of throwing', () => {
    const raw = {
      cup: {
        weekKey: 99,
        attempts: -3,
        practiceRuns: 'x',
        trophies: -1,
        titles: 'nope',
        activeTitleId: 'missing',
        notice: 123,
        bracket: {
          id: 42,
          seed: 'not-a-number',
          weekKey: null,
          practice: 'yes',
          createdAt: 'never',
          round: 99,
          matches: [
            { round: 0, playerCasts: 'bad', rivalCasts: null, suddenDeath: 'bad', status: 'won', decidedBy: 'aliens' },
            null
          ]
        },
        last: { status: 'weird', roundReached: 2, matches: [{ round: 99, playerScore: 'x' }] }
      }
    };
    const safe = sanitizeCompetitions(raw);
    expect(safe.version).toBe(COMPETITION_STATE_VERSION);
    expect(safe.cup.attempts).toBe(0);
    expect(safe.cup.titles).toEqual([]);
    expect(safe.cup.activeTitleId).toBeNull();
    expect(safe.cup.notice).toBeNull();
    expect(safe.cup.bracket).not.toBeNull();
    expect(safe.cup.bracket!.round).toBe(2);
    expect(safe.cup.bracket!.matches).toHaveLength(3);
    expect(safe.cup.bracket!.matches[2].status).toBe('playing');
    expect(safe.cup.bracket!.matches[2].playerCasts).toEqual([]);
    expect(safe.cup.last).toMatchObject({ status: 'eliminated', roundReached: 2 });
    expect(sanitizeCupState(null, 3).trophies).toBe(3);

    // Corrupt cast arrays are trimmed to valid alignment and never crash continue.
    const cup = createCupState(WEEK, 0);
    const b = startCupBracket(cup, NOW, { seed: 5 })!;
    b.matches[0].playerCasts = [scoreCupCast(strongResult(), NOW, 0, false), scoreCupCast(strongResult(), NOW, 1, false)];
    b.matches[0].rivalCasts = [simulateMatchRivalCast(b, b.matches[0], 0, false, 'shallow', 40, CAP)];
    const repaired = sanitizeCupState(JSON.parse(JSON.stringify(cup)), 0, WEEK);
    expect(repaired.bracket!.matches[0].playerCasts).toHaveLength(1);
    expect(repaired.bracket!.matches[0].rivalCasts).toHaveLength(1);
    const save = freshSave();
    save.competitions = { ...sanitizeCompetitions(null), cup: repaired };
    expect(() => finishCupCast(save, scoredResult(50), NOW + 9000)).not.toThrow();
    expect(save.competitions!.cup.bracket!.matches[0].playerCasts).toHaveLength(2);
  });

  it('supports direct consumeCupCast outcomes for UI feedback', () => {
    const cup = createCupState(WEEK, 0);
    startCupBracket(cup, NOW, { seed: 888 });
    const save = freshSave();
    const outcome = consumeCupCast(cup, scoredResult(50), save, NOW + 1000, WEEK);
    expect(outcome.scored).toBe(true);
    expect(outcome.matchStatus).toBe('playing');
    expect(outcome.cast?.score).toBe(50);
    expect(outcome.rivalCast?.zoneId).toBe('shallow');
    expect(outcome.note).toContain('Cast 1/3');
    const ignoredEndless = consumeCupCast(cup, makeResult({ ...strongResult(), endless: true }), save, NOW + 2000, WEEK);
    expect(ignoredEndless.scored).toBe(false);
    const expired = consumeCupCast(cup, strongResult(), save, NOW + 8 * 24 * 3600 * 1000, getWeekKey(new Date(NOW + 8 * 24 * 3600 * 1000)));
    expect(expired.scored).toBe(false);
    expect(expired.expiredWeek).toBe(true);
    expect(cup.bracket).toBeNull();
  });
});
