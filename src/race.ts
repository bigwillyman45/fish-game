import { hashString } from './data/fishing';

export type RaceLane = 0 | 1 | 2;
export type RaceAssistMode = 'manual' | 'assist';
export type RaceRibbon = 'gold' | 'silver' | 'bronze';

export interface RaceCourseDef {
  id: string;
  name: string;
  blurb: string;
  lengthMeters: number;
  baseSpeed: number;
  gateCount: number;
}

export const RACE_COURSES: RaceCourseDef[] = [
  {
    id: 'kelp_gate_sprint',
    name: 'Kelp Gate Sprint',
    blurb: 'A short three-lane sprint through drifting kelp-current gates.',
    lengthMeters: 360,
    baseSpeed: 24,
    gateCount: 9
  }
];

export const DEFAULT_RACE_COURSE_ID = RACE_COURSES[0].id;
export const RACE_LANE_COUNT = 3;
export const RACE_TICK_RATE = 60;
export const RACE_DT = 1 / RACE_TICK_RATE;
export const RACE_BURST_MAX = 100;
export const RACE_BURST_DRAIN_PER_SEC = 55;
export const RACE_BURST_REGEN_PER_SEC = 18;
export const RACE_BURST_REGEN_DELAY = 0.6;
export const RACE_BURST_MULT = 1.32;
export const RACE_GATE_BOOST_MULT = 1.14;
export const RACE_GATE_BOOST_TIME = 1.3;
export const RACE_GATE_SLOW_MULT = 0.82;
export const RACE_GATE_SLOW_TIME = 1.2;
export const RACE_LANE_SPEED = 11;
/** Capped first-win bonus pearls, one per assist mode. */
export const RACE_FIRST_WIN_BONUS: Record<RaceAssistMode, number> = { manual: 120, assist: 80 };
export const RACE_LANE_NAMES = ['Top lane', 'Middle lane', 'Bottom lane'] as const;

export function getRaceCourse(id: string | undefined | null): RaceCourseDef {
  return RACE_COURSES.find((c) => c.id === id) ?? RACE_COURSES[0];
}

export function raceModeLabel(assist: boolean): RaceAssistMode {
  return assist ? 'assist' : 'manual';
}

export function raceBestKey(courseId: string, assist: boolean): string {
  return `${courseId}:${assist ? 'assist' : 'manual'}`;
}

export function formatRaceTime(ms: number): string {
  const safe = Math.max(0, Number.isFinite(ms) ? ms : 0);
  return `${(safe / 1000).toFixed(2)}s`;
}

export function ribbonForPlace(place: number): RaceRibbon {
  if (place === 1) return 'gold';
  if (place === 2) return 'silver';
  return 'bronze';
}

export function racePlaceLabel(place: number, tied = false): string {
  const suffix = place === 1 ? 'st' : place === 2 ? 'nd' : place === 3 ? 'rd' : 'th';
  return `${tied ? 'Tied ' : ''}${place}${suffix}`;
}

/** Small deterministic 32-bit RNG shared by races and the Harbour Cup. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeRaceSeed(seedInput: number | string): number {
  const n = typeof seedInput === 'number' ? Math.floor(seedInput) : hashString(String(seedInput));
  return (n >>> 0) || 1;
}

export interface RaceAppearance {
  speciesId: string;
  name: string;
  dyeId?: string;
  morphId?: string;
  accessoryId?: string;
  sizeFactor?: number;
}

export interface RaceRivalTemplate {
  name: string;
  speciesId: string;
}

export const RACE_RIVAL_POOL: RaceRivalTemplate[] = [
  { name: 'Mira Tidecaller', speciesId: 'lagoon_tang' },
  { name: 'Old Brack', speciesId: 'cloud_puffer' },
  { name: 'Sable Finn', speciesId: 'jade_seahorse' },
  { name: 'Pearl Juno', speciesId: 'peach_butterfly' },
  { name: 'Captain Rook', speciesId: 'prism_betta' },
  { name: 'Nori Drift', speciesId: 'leafy_ray' },
  { name: 'Wren Kelp', speciesId: 'moss_minnow' },
  { name: 'Luma Reef', speciesId: 'amber_damsel' },
  { name: 'Gale Stern', speciesId: 'ribbon_eel' },
  { name: 'Pip Coral', speciesId: 'crown_lionfish' }
];

export interface RaceGate {
  index: number;
  atMeters: number;
  openLanes: RaceLane[];
}

export interface RaceAiProfile {
  pace: number;
  lookahead: number;
  mistakeRate: number;
  burstThreshold: number;
  burstReserve: number;
}

export interface RaceRacer {
  id: string;
  name: string;
  isPlayer: boolean;
  appearance: RaceAppearance;
  lanePos: number;
  targetLane: RaceLane;
  progress: number;
  energy: number;
  regenDelay: number;
  burstActive: boolean;
  boostTimer: number;
  slowTimer: number;
  gateNext: number;
  gatesCleared: number;
  gatesMissed: number;
  finished: boolean;
  finishTime: number | null;
  place: number | null;
  ai: RaceAiProfile | null;
  aiDecidedGate: number;
  aiBurstLatch: boolean;
}

export interface RaceState {
  courseId: string;
  seed: number;
  assist: boolean;
  tick: number;
  elapsed: number;
  gates: RaceGate[];
  racers: RaceRacer[];
  complete: boolean;
}

export interface RaceInput {
  /** Manual lane command. Ignored while assist steering is enabled. */
  targetLane: RaceLane | null;
  /** Hold to spend the limited burst meter. */
  burst: boolean;
}

export interface RaceStanding {
  id: string;
  name: string;
  isPlayer: boolean;
  place: number;
  finishTime: number;
  timeMs: number;
}

export interface RaceOutcome {
  complete: true;
  playerPlace: number;
  playerTimeMs: number;
  tied: boolean;
  standings: RaceStanding[];
}

function clampLane(n: number): RaceLane {
  return Math.max(0, Math.min(2, Math.round(n))) as RaceLane;
}

function generateGates(seed: number, count: number, lengthMeters: number): RaceGate[] {
  const rng = mulberry32((seed ^ 0x85ebca6b) >>> 0);
  const gates: RaceGate[] = [];
  let prevSingle: RaceLane | null = null;
  for (let i = 0; i < count; i++) {
    const atMeters = Math.round(((lengthMeters * (i + 1)) / (count + 1)) * 100) / 100;
    let openLanes: RaceLane[];
    if (i < 2) {
      // Gentle opening gates leave two lanes open.
      const closed = Math.floor(rng() * RACE_LANE_COUNT) as RaceLane;
      openLanes = ([0, 1, 2] as RaceLane[]).filter((lane) => lane !== closed);
    } else {
      let lane = Math.floor(rng() * RACE_LANE_COUNT) as RaceLane;
      if (prevSingle !== null && lane === prevSingle) {
        lane = ((lane + 1 + Math.floor(rng() * 2)) % RACE_LANE_COUNT) as RaceLane;
      }
      openLanes = [lane];
      prevSingle = lane;
    }
    gates.push({ index: i, atMeters, openLanes });
  }
  return gates;
}

function createRacer(
  id: string,
  name: string,
  appearance: RaceAppearance,
  startLane: RaceLane,
  isPlayer: boolean,
  ai: RaceAiProfile | null
): RaceRacer {
  return {
    id,
    name,
    isPlayer,
    appearance,
    lanePos: startLane,
    targetLane: startLane,
    progress: 0,
    energy: RACE_BURST_MAX,
    regenDelay: 0,
    burstActive: false,
    boostTimer: 0,
    slowTimer: 0,
    gateNext: 0,
    gatesCleared: 0,
    gatesMissed: 0,
    finished: false,
    finishTime: null,
    place: null,
    ai,
    aiDecidedGate: -1,
    aiBurstLatch: false
  };
}

/** Rivals are seeded and race at a normalised, species-independent pace. */
export function createRace(
  seedInput: number | string,
  player: RaceAppearance,
  assist: boolean,
  courseId: string = DEFAULT_RACE_COURSE_ID
): RaceState {
  const course = getRaceCourse(courseId);
  const seed = normalizeRaceSeed(seedInput);
  const gates = generateGates(seed, course.gateCount, course.lengthMeters);
  const rng = mulberry32((seed ^ 0x1b873593) >>> 0);

  const pool = RACE_RIVAL_POOL.slice();
  // Fisher-Yates shuffle the local rival roster deterministically.
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const rivals: RaceRacer[] = [];
  const rivalLanes: RaceLane[] = [0, 2];
  for (let i = 0; i < 4 && rivals.length < rivalLanes.length; i++) {
    const tpl = pool[i % pool.length];
    const ai: RaceAiProfile = {
      pace: 0.971 + rng() * 0.03,
      lookahead: 25 + rng() * 8,
      mistakeRate: 0.03 + rng() * 0.08,
      burstThreshold: 42 + rng() * 32,
      burstReserve: rng() * 5
    };
    rivals.push(
      createRacer(
        `rival_${rivals.length}`,
        tpl.name,
        { speciesId: tpl.speciesId, name: tpl.name, sizeFactor: 1 },
        rivalLanes[rivals.length],
        false,
        ai
      )
    );
  }

  const playerRacer = createRacer('player', player.name || 'You', player, 1, true, null);
  return {
    courseId: course.id,
    seed,
    assist,
    tick: 0,
    elapsed: 0,
    gates,
    racers: [rivals[0], playerRacer, rivals[1]].filter(Boolean),
    complete: false
  };
}

function autoPlayerTargetLane(state: RaceState, racer: RaceRacer): RaceLane {
  const nextGate = state.gates[racer.gateNext];
  if (!nextGate) return 1;
  if (nextGate.openLanes.includes(racer.targetLane)) return racer.targetLane;
  return nextGate.openLanes
    .slice()
    .sort((a, b) => Math.abs(a - racer.lanePos) - Math.abs(b - racer.lanePos))[0];
}

function decideAiTargetLane(state: RaceState, racer: RaceRacer): void {
  const ai = racer.ai;
  if (!ai) return;
  const nextGate = state.gates[racer.gateNext];
  if (!nextGate) {
    racer.targetLane = 1;
    return;
  }
  const dist = nextGate.atMeters - racer.progress;
  if (dist > ai.lookahead || racer.aiDecidedGate === nextGate.index) return;
  racer.aiDecidedGate = nextGate.index;
  const roll = (hashString(`${state.seed}:${racer.id}:gate:${nextGate.index}`) % 1000) / 1000;
  const mistake = roll < ai.mistakeRate;
  const closed = ([0, 1, 2] as RaceLane[]).filter((lane) => !nextGate.openLanes.includes(lane));
  if (mistake && closed.length > 0) {
    racer.targetLane = closed
      .slice()
      .sort((a, b) => Math.abs(a - racer.targetLane) - Math.abs(b - racer.targetLane))[0];
    return;
  }
  racer.targetLane = nextGate.openLanes
    .slice()
    .sort((a, b) => Math.abs(a - racer.targetLane) - Math.abs(b - racer.targetLane))[0];
}

function assignPlaces(state: RaceState): void {
  const finishers = state.racers.filter((r) => r.finished && r.finishTime !== null);
  const epsilon = 1e-6;
  for (const racer of finishers) {
    racer.place =
      1 +
      finishers.filter(
        (other) =>
          other !== racer &&
          other.finishTime !== null &&
          racer.finishTime !== null &&
          other.finishTime < racer.finishTime - epsilon
      ).length;
  }
}

/**
 * Advance the race by one fixed simulation tick (1/60 s). The result depends only on the
 * starting state and the sequence of per-tick inputs, never on render frame rate.
 */
export function stepRace(state: RaceState, input: RaceInput): RaceState {
  if (state.complete) return state;
  const course = getRaceCourse(state.courseId);
  const dt = RACE_DT;

  for (const racer of state.racers) {
    if (racer.finished) continue;

    let wantBurst = false;
    if (racer.isPlayer) {
      if (state.assist) {
        racer.targetLane = autoPlayerTargetLane(state, racer);
      } else if (input.targetLane !== null && input.targetLane !== undefined) {
        racer.targetLane = clampLane(input.targetLane);
      }
      wantBurst = !!input.burst;
    } else if (racer.ai) {
      decideAiTargetLane(state, racer);
      const ai = racer.ai;
      if (!racer.aiBurstLatch) {
        const remaining = course.lengthMeters - racer.progress;
        const threshold = remaining <= 70 ? 4 : ai.burstThreshold;
        if (racer.energy >= threshold && racer.slowTimer <= 0) racer.aiBurstLatch = true;
      }
      if (racer.aiBurstLatch && racer.energy <= ai.burstReserve) racer.aiBurstLatch = false;
      wantBurst = racer.aiBurstLatch;
    }

    const laneDiff = racer.targetLane - racer.lanePos;
    const laneStep = RACE_LANE_SPEED * dt;
    if (Math.abs(laneDiff) <= laneStep) racer.lanePos = racer.targetLane;
    else racer.lanePos += Math.sign(laneDiff) * laneStep;

    if (wantBurst && racer.energy > 0) {
      racer.burstActive = true;
      racer.energy = Math.max(0, racer.energy - RACE_BURST_DRAIN_PER_SEC * dt);
      racer.regenDelay = RACE_BURST_REGEN_DELAY;
    } else {
      racer.burstActive = false;
      if (!wantBurst) {
        if (racer.regenDelay > 0) racer.regenDelay = Math.max(0, racer.regenDelay - dt);
        else racer.energy = Math.min(RACE_BURST_MAX, racer.energy + RACE_BURST_REGEN_PER_SEC * dt);
      }
    }

    let speed = course.baseSpeed * (racer.ai ? racer.ai.pace : 1);
    if (racer.boostTimer > 0) speed *= RACE_GATE_BOOST_MULT;
    if (racer.slowTimer > 0) speed *= RACE_GATE_SLOW_MULT;
    if (racer.burstActive) speed *= RACE_BURST_MULT;

    const nextProgress = racer.progress + speed * dt;
    racer.boostTimer = Math.max(0, racer.boostTimer - dt);
    racer.slowTimer = Math.max(0, racer.slowTimer - dt);

    while (racer.gateNext < state.gates.length && state.gates[racer.gateNext].atMeters <= nextProgress) {
      const gate = state.gates[racer.gateNext];
      const lane = clampLane(Math.round(racer.lanePos));
      if (gate.openLanes.includes(lane)) {
        racer.gatesCleared += 1;
        racer.boostTimer = RACE_GATE_BOOST_TIME;
      } else {
        racer.gatesMissed += 1;
        racer.slowTimer = RACE_GATE_SLOW_TIME;
      }
      racer.gateNext += 1;
    }

    if (nextProgress >= course.lengthMeters) {
      const overshoot = nextProgress - course.lengthMeters;
      racer.progress = course.lengthMeters;
      racer.finished = true;
      racer.finishTime = state.elapsed + dt - overshoot / speed;
      racer.burstActive = false;
    } else {
      racer.progress = nextProgress;
    }
  }

  state.elapsed += dt;
  state.tick += 1;

  if (!state.complete && state.racers.every((r) => r.finished)) {
    assignPlaces(state);
    state.complete = true;
  }
  return state;
}

/** Run a race to completion with a fixed input provider (used by tests and simulations). */
export function simulateRaceToEnd(
  state: RaceState,
  inputForTick: (tick: number, state: RaceState) => RaceInput = () => ({ targetLane: null, burst: false }),
  maxTicks = RACE_TICK_RATE * 120
): RaceState {
  let guard = 0;
  while (!state.complete && guard < maxTicks) {
    stepRace(state, inputForTick(state.tick, state));
    guard += 1;
  }
  return state;
}

export function getRaceOutcome(state: RaceState): RaceOutcome | null {
  if (!state.complete) return null;
  const player = state.racers.find((r) => r.isPlayer);
  if (!player || player.finishTime === null || player.place === null) return null;
  const finishers = state.racers.filter((r) => r.finished && r.finishTime !== null && r.place !== null);
  const standings: RaceStanding[] = finishers
    .slice()
    .sort((a, b) => (a.place ?? 99) - (b.place ?? 99) || (a.finishTime as number) - (b.finishTime as number))
    .map((r) => ({
      id: r.id,
      name: r.name,
      isPlayer: r.isPlayer,
      place: r.place as number,
      finishTime: r.finishTime as number,
      timeMs: Math.round((r.finishTime as number) * 1000)
    }));
  const tied = finishers.filter((r) => r.place === player.place).length > 1;
  return {
    complete: true,
    playerPlace: player.place,
    playerTimeMs: Math.round(player.finishTime * 1000),
    tied,
    standings
  };
}

/** Build the stored outcome hook for a finished race. Kept here so tests can verify it. */
export function raceFinishPayload(courseId: string, assist: boolean, outcome: RaceOutcome): {
  courseId: string;
  assist: boolean;
  timeMs: number;
  place: number;
} {
  return { courseId, assist, timeMs: outcome.playerTimeMs, place: outcome.playerPlace };
}
