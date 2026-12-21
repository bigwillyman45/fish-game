import './competitions.css';
import { RARITY_META, SPECIES_MAP, ZONE_MAP, getHookCapacity } from './data/catalog';
import { getDyedSpecies } from './data/customization';
import { getWeekKey, hashString } from './data/fishing';
import { getAllOwnedFish } from './data/tanks';
import { drawFish, getFishThumbnail } from './render/fishRenderer';
import type { DiveResult, FishInstance, FishSpecies, Rarity, SaveState } from './types';
import {
  CUP_CASTS_PER_ROUND,
  CUP_RARITY_POINTS,
  CUP_ROUNDS,
  consumeCupCast,
  createCupState,
  cupAnglerById,
  cupMatchTotals,
  cupRoundName,
  sanitizeCupState,
  startCupBracket,
  syncCupWeek,
  withdrawCup,
  type CupBracket,
  type CupCastOutcome,
  type CupCatchScore,
  type CupMatch,
  type CupState,
  type CupSummary
} from './cup';
import {
  DEFAULT_RACE_COURSE_ID,
  RACE_DT,
  RACE_FIRST_WIN_BONUS,
  RACE_LANE_COUNT,
  RACE_LANE_NAMES,
  createRace,
  formatRaceTime,
  getRaceCourse,
  getRaceOutcome,
  normalizeRaceSeed,
  raceBestKey,
  raceModeLabel,
  racePlaceLabel,
  ribbonForPlace,
  stepRace,
  type RaceAppearance,
  type RaceAssistMode,
  type RaceCourseDef,
  type RaceInput,
  type RaceLane,
  type RaceOutcome,
  type RaceRibbon,
  type RaceState
} from './race';

export const COMPETITION_STATE_VERSION = 1;

/** Live render instances keyed by Harbour tab body, used to tear down listeners/overlays. */
const activeInstances = new WeakMap<HTMLElement, () => void>();

export interface RaceBestRecord {
  ms: number;
  at: number;
  fishName: string;
  speciesId: string;
}

export interface CompetitionState {
  version: number;
  /** Lifetime Reef Race wins (tracked separately from the Harbour Cup). */
  raceWins: number;
  /** Lifetime Harbour Cup wins (also mirrored by cup.trophies). */
  cupWins: number;
  raceRuns: number;
  /** Personal bests keyed by courseId + steering mode (manual / assist). */
  raceBests: Record<string, RaceBestRecord>;
  raceRibbons: Record<RaceRibbon, number>;
  /** First-win pearl bonus already claimed, once per steering mode. */
  raceFirstWinBonus: Record<RaceAssistMode, boolean>;
  raceSelectedFishUid: string | null;
  /** Remembered steering mode for the lobby (separate bests per mode). */
  raceAssist: boolean;
  cup: CupState;
}

type CompetitionHost = SaveState & { competitions?: CompetitionState };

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

function boolFlag(v: unknown): boolean {
  return v === true || v === 1 || v === 'true' || v === '1';
}

/** Build a complete, defensive CompetitionState from legacy or partial save data. */
export function sanitizeCompetitions(raw: unknown): CompetitionState {
  const fallbackWeek = getWeekKey();
  const empty = (): CompetitionState => ({
    version: COMPETITION_STATE_VERSION,
    raceWins: 0,
    cupWins: 0,
    raceRuns: 0,
    raceBests: {},
    raceRibbons: { gold: 0, silver: 0, bronze: 0 },
    raceFirstWinBonus: { manual: false, assist: false },
    raceSelectedFishUid: null,
    raceAssist: false,
    cup: createCupState(fallbackWeek, 0)
  });
  if (!isRecord(raw)) return empty();

  const raceWins = nonNegInt(raw.raceWins, 0);
  const cupWinsRaw = nonNegInt(raw.cupWins, 0);
  const cup = sanitizeCupState(raw.cup, cupWinsRaw, fallbackWeek);
  const cupWins = Math.max(cupWinsRaw, cup.trophies);
  if (cup.trophies < cupWins) cup.trophies = cupWins;

  const raceBests: Record<string, RaceBestRecord> = {};
  if (isRecord(raw.raceBests)) {
    for (const [key, value] of Object.entries(raw.raceBests)) {
      if (!/^[a-z0-9_]{1,48}:(manual|assist)$/.test(key)) continue;
      if (!isRecord(value)) continue;
      const ms = nonNegNum(value.ms, 0);
      if (ms <= 0) continue;
      const speciesId =
        typeof value.speciesId === 'string' && SPECIES_MAP[value.speciesId] ? value.speciesId : 'tangerine_clown';
      raceBests[key] = {
        ms: Math.max(1, Math.round(ms)),
        at: nonNegNum(value.at, 0),
        fishName: typeof value.fishName === 'string' ? value.fishName.slice(0, 40) : '',
        speciesId
      };
    }
  }

  const ribbons = isRecord(raw.raceRibbons) ? raw.raceRibbons : {};
  const raceRibbons: Record<RaceRibbon, number> = {
    gold: nonNegInt(ribbons.gold, 0),
    silver: nonNegInt(ribbons.silver, 0),
    bronze: nonNegInt(ribbons.bronze, 0)
  };

  const firstWin = isRecord(raw.raceFirstWinBonus) ? raw.raceFirstWinBonus : {};
  const raceFirstWinBonus: Record<RaceAssistMode, boolean> = {
    manual: boolFlag(firstWin.manual) || boolFlag(raw.raceFirstWinManual),
    assist: boolFlag(firstWin.assist) || boolFlag(raw.raceFirstWinAssist)
  };

  const selectedRaw = raw.raceSelectedFishUid;
  const raceSelectedFishUid = typeof selectedRaw === 'string' && selectedRaw.length > 0 ? selectedRaw.slice(0, 80) : null;

  return {
    version: COMPETITION_STATE_VERSION,
    raceWins,
    cupWins,
    raceRuns: nonNegInt(raw.raceRuns, 0),
    raceBests,
    raceRibbons,
    raceFirstWinBonus,
    raceSelectedFishUid,
    raceAssist: boolFlag(raw.raceAssist),
    cup
  };
}

/** Return the save's live CompetitionState, creating or sanitizing it when absent. */
export function ensureCompetitions(save: SaveState): CompetitionState {
  const host = save as CompetitionHost;
  const current = host.competitions as unknown;
  if (!isRecord(current) || current.version !== COMPETITION_STATE_VERSION || !isRecord(current.cup)) {
    host.competitions = sanitizeCompetitions(current);
  }
  return host.competitions as CompetitionState;
}

// ---------------------------------------------------------------------------
// Harbour Cup cast hook (called by the game after each finished normal cast)
// ---------------------------------------------------------------------------

/**
 * Consume one finished normal cast into the active Harbour Cup bracket. Safe to call for
 * every cast: casts outside an active bracket, Endless runs, and duplicate finish calls
 * are ignored. The bracket is saved/cleared before any reward is granted so a winning
 * entry can only ever award one trophy and one seasonal title.
 */
export function finishCupCast(save: SaveState, result: DiveResult, now: number = Date.now()): void {
  if (save.derby.active) return;
  const state = ensureCompetitions(save);
  const weekKey = getWeekKey(new Date(now));
  const outcome: CupCastOutcome = consumeCupCast(state.cup, result, save, now, weekKey);
  if (outcome.trophyAwarded) {
    state.cupWins += 1;
  }
}

// ---------------------------------------------------------------------------
// Reef Race result hook
// ---------------------------------------------------------------------------

export interface RaceResultInput {
  courseId: string;
  assist: boolean;
  timeMs: number;
  place: number;
  tied?: boolean;
  fish?: { name?: string; speciesId?: string } | null;
}

export interface RaceRewardResult {
  courseId: string;
  assist: boolean;
  timeMs: number;
  place: number;
  tied: boolean;
  ribbon: RaceRibbon;
  newBest: boolean;
  previousBestMs: number | null;
  bonusPearls: number;
  firstWinBonus: boolean;
}

/**
 * Record a completed (or forfeited) race: personal best per course/mode, ribbons, and a
 * capped first-win pearl bonus. Never touches bait, stamina, the Derby, or fish arrays.
 */
export function applyRaceResult(
  save: SaveState,
  input: RaceResultInput,
  now: number = Date.now()
): RaceRewardResult {
  const state = ensureCompetitions(save);
  const course = getRaceCourse(input.courseId);
  const courseId = course.id;
  const assist = !!input.assist;
  const timeMs = Math.max(1, Math.round(Number.isFinite(input.timeMs) ? input.timeMs : 1));
  const place = Math.max(1, Math.min(3, Math.floor(Number.isFinite(input.place) ? input.place : 3)));
  const ribbon = ribbonForPlace(place);
  const key = raceBestKey(courseId, assist);
  const previous = state.raceBests[key] ?? null;
  const newBest = !previous || timeMs < previous.ms;
  if (newBest) {
    const speciesId =
      input.fish?.speciesId && SPECIES_MAP[input.fish.speciesId] ? input.fish.speciesId : 'tangerine_clown';
    state.raceBests[key] = {
      ms: timeMs,
      at: now,
      fishName: (input.fish?.name ?? 'Race fish').slice(0, 40),
      speciesId
    };
  }
  state.raceRuns += 1;
  state.raceRibbons[ribbon] += 1;

  let bonusPearls = 0;
  let firstWinBonus = false;
  if (place === 1) {
    state.raceWins += 1;
    const mode = raceModeLabel(assist);
    if (!state.raceFirstWinBonus[mode]) {
      state.raceFirstWinBonus[mode] = true;
      bonusPearls = RACE_FIRST_WIN_BONUS[mode];
      firstWinBonus = true;
      const pearls = Math.max(0, safeNum(save.pearls, 0));
      save.pearls = pearls + bonusPearls;
      save.totalPearlsEarned = Math.max(0, safeNum(save.totalPearlsEarned, 0)) + bonusPearls;
    }
  }

  return {
    courseId,
    assist,
    timeMs,
    place,
    tied: !!input.tied,
    ribbon,
    newBest,
    previousBestMs: previous?.ms ?? null,
    bonusPearls,
    firstWinBonus
  };
}

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function buttonEl(
  label: string,
  className: string,
  onClick: (ev: MouseEvent) => void,
  opts: { disabled?: boolean; title?: string; ariaLabel?: string } = {}
): HTMLButtonElement {
  const btn = el('button', className, label);
  btn.type = 'button';
  if (opts.disabled) btn.disabled = true;
  if (opts.title) btn.title = opts.title;
  if (opts.ariaLabel) btn.setAttribute('aria-label', opts.ariaLabel);
  btn.addEventListener('click', onClick);
  return btn;
}

function statChip(parent: HTMLElement, label: string, value: string | number): HTMLElement {
  const chip = el('span', 'tg-comp-chip');
  chip.appendChild(el('span', 'tg-comp-chip-value', String(value)));
  chip.appendChild(el('span', 'tg-comp-chip-label', label));
  parent.appendChild(chip);
  return chip;
}

function formatNumber(n: number): string {
  return Math.max(0, Math.round(Number.isFinite(n) ? n : 0)).toLocaleString('en-US');
}

// ---------------------------------------------------------------------------
// Owned fish choices
// ---------------------------------------------------------------------------

interface RaceFishChoice {
  key: string;
  fish: FishInstance | null;
  name: string;
  species: FishSpecies;
  appearance: RaceAppearance;
  thumb: string | null;
}

const FALLBACK_CHOICE: RaceFishChoice = {
  key: 'guest:guest',
  fish: null,
  name: 'Sunny Clown',
  species: SPECIES_MAP['tangerine_clown'],
  appearance: { speciesId: 'tangerine_clown', name: 'Sunny Clown', sizeFactor: 1 },
  thumb: null
};

function choiceFromFish(fish: FishInstance): RaceFishChoice {
  const species = SPECIES_MAP[fish.speciesId] ?? SPECIES_MAP['tangerine_clown'];
  const name = fish.nickname && fish.nickname.trim() ? fish.nickname.trim() : species.name;
  let thumb: string | null = null;
  try {
    thumb = getFishThumbnail(species, true, {
      morphId: fish.morph,
      dyeId: fish.dyeId,
      accessoryId: fish.accessoryId
    });
  } catch {
    thumb = null;
  }
  return {
    key: fish.uid,
    fish,
    name,
    species,
    appearance: {
      speciesId: species.id,
      name,
      dyeId: fish.dyeId,
      morphId: fish.morph,
      accessoryId: fish.accessoryId,
      sizeFactor: fish.sizeFactor
    },
    thumb
  };
}

function getRaceChoices(save: SaveState): RaceFishChoice[] {
  let owned: FishInstance[] = [];
  try {
    owned = getAllOwnedFish(save);
  } catch {
    owned = [];
  }
  return owned.map(choiceFromFish);
}

function pickRaceChoice(choices: RaceFishChoice[], state: CompetitionState): RaceFishChoice {
  if (choices.length === 0) return FALLBACK_CHOICE;
  if (state.raceSelectedFishUid) {
    const found = choices.find((c) => c.fish?.uid === state.raceSelectedFishUid);
    if (found) return found;
  }
  return choices[0];
}

function speciesForAppearance(app: RaceAppearance): FishSpecies {
  const base = SPECIES_MAP[app.speciesId] ?? SPECIES_MAP['tangerine_clown'];
  return getDyedSpecies(base, app.dyeId, app.morphId);
}

// ---------------------------------------------------------------------------
// Reef Race overlay (canvas race, touch + keyboard controls, pause/withdraw)
// ---------------------------------------------------------------------------

interface RaceOverlayHandle {
  close: () => void;
}

function seedForRace(state: CompetitionState, choice: RaceFishChoice, runIndex: number): number {
  return normalizeRaceSeed(
    hashString(
      `${Date.now()}:${state.raceRuns}:${state.raceWins}:${choice.key}:${runIndex}:${state.raceSelectedFishUid ?? 'guest'}`
    )
  );
}

function openRaceOverlay(
  host: HTMLElement,
  save: SaveState,
  state: CompetitionState,
  changed: () => void,
  choice: RaceFishChoice,
  assist: boolean,
  onClosed: () => void
): RaceOverlayHandle {
  const course = getRaceCourse(DEFAULT_RACE_COURSE_ID);
  const overlay = el('div', 'tg-comp-overlay tg-comp-race-overlay');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', `${course.name} reef race`);

  const panel = el('div', 'tg-comp-race-panel');
  const header = el('header', 'tg-comp-race-header');
  const titleWrap = el('div', 'tg-comp-race-title-wrap');
  titleWrap.appendChild(el('h3', 'tg-comp-race-title', course.name));
  const sub = el('p', 'tg-comp-race-sub', `${choice.name} vs two seeded local rivals - 360 m`);
  titleWrap.appendChild(sub);
  header.appendChild(titleWrap);

  const headerActions = el('div', 'tg-comp-race-header-actions');
  const pauseBtn = buttonEl('Pause', 'tg-comp-btn tg-comp-btn-small', () => togglePause());
  const withdrawBtn = buttonEl('Withdraw', 'tg-comp-btn tg-comp-btn-small tg-comp-btn-ghost', () => closeOverlay(true), {
    title: 'Leave this race without recording a time or reward'
  });
  headerActions.appendChild(pauseBtn);
  headerActions.appendChild(withdrawBtn);
  header.appendChild(headerActions);
  panel.appendChild(header);

  const stage = el('div', 'tg-comp-race-stage');
  const canvas = el('canvas', 'tg-comp-race-canvas');
  canvas.setAttribute('aria-label', 'Three-lane reef race. Steer between the open current gates and time your burst.');
  canvas.setAttribute('role', 'img');
  const msg = el('div', 'tg-comp-race-msg');
  msg.setAttribute('aria-live', 'polite');
  stage.appendChild(canvas);
  stage.appendChild(msg);
  panel.appendChild(stage);

  const hud = el('div', 'tg-comp-race-hud');
  const hudTop = el('div', 'tg-comp-race-hud-row');
  const timeEl = el('span', 'tg-comp-race-stat', '0.00s');
  const placeEl = el('span', 'tg-comp-race-stat', '3rd');
  const laneEl = el('span', 'tg-comp-race-stat', 'Middle lane');
  const gatesEl = el('span', 'tg-comp-race-stat', `0/${course.gateCount} gates`);
  hudTop.appendChild(timeEl);
  hudTop.appendChild(placeEl);
  hudTop.appendChild(laneEl);
  hudTop.appendChild(gatesEl);
  hud.appendChild(hudTop);

  const burstRow = el('div', 'tg-comp-race-burst');
  burstRow.appendChild(el('span', 'tg-comp-race-burst-label', 'Burst'));
  const burstTrack = el('div', 'tg-comp-race-burst-track');
  const burstFill = el('div', 'tg-comp-race-burst-fill');
  burstTrack.appendChild(burstFill);
  burstRow.appendChild(burstTrack);
  const assistBadge = el('span', 'tg-comp-race-assist', assist ? 'Auto-steer ON' : 'Manual steer');
  burstRow.appendChild(assistBadge);
  hud.appendChild(burstRow);
  panel.appendChild(hud);

  const controls = el('div', 'tg-comp-race-controls');
  const upBtn = buttonEl('\u25B2 Up', 'tg-comp-btn tg-comp-race-ctrl', () => undefined, {
    ariaLabel: 'Steer up one lane'
  });
  const burstBtn = buttonEl('Burst', 'tg-comp-btn tg-comp-btn-primary tg-comp-race-ctrl tg-comp-race-burst-btn', () => undefined, {
    ariaLabel: 'Hold to burst'
  });
  const downBtn = buttonEl('\u25BC Down', 'tg-comp-btn tg-comp-race-ctrl', () => undefined, {
    ariaLabel: 'Steer down one lane'
  });
  controls.appendChild(upBtn);
  controls.appendChild(burstBtn);
  controls.appendChild(downBtn);
  panel.appendChild(controls);

  const help = el(
    'p',
    'tg-comp-race-help',
    assist
      ? 'Auto-steer slides you toward each open gate. Hold Burst (or the Burst button) for a short surge - it recharges after you release. P pauses.'
      : 'Up/Down, W/S, or the on-screen buttons slide between lanes before each gate. Hold Burst (Space) for a short surge; it recharges after you release. P pauses.'
  );
  panel.appendChild(help);

  const result = el('div', 'tg-comp-race-result');
  result.hidden = true;
  panel.appendChild(result);

  overlay.tabIndex = -1;
  overlay.appendChild(panel);
  host.appendChild(overlay);
  try {
    overlay.focus({ preventScroll: true });
  } catch {
    // Focus management is best-effort on older browsers.
  }

  // ----- mutable run state -----
  let runIndex = 0;
  let race: RaceState = createRace(seedForRace(state, choice, runIndex), choice.appearance, assist, course.id);
  let paused = false;
  let finished = false;
  let rafId = 0;
  let lastTs = 0;
  let accumulator = 0;
  let playerTargetLane: RaceLane = 1;
  let spaceHeld = false;
  let pointerBurst = false;
  let closed = false;
  let speciesCache = new Map<string, FishSpecies>();

  const getDrawSpecies = (app: RaceAppearance): FishSpecies => {
    const key = `${app.speciesId}|${app.dyeId ?? ''}|${app.morphId ?? ''}`;
    const hit = speciesCache.get(key);
    if (hit) return hit;
    const species = speciesForAppearance(app);
    speciesCache.set(key, species);
    return species;
  };

  const updateLiveHud = (): void => {
    const player = race.racers.find((r) => r.isPlayer);
    if (!player) return;
    timeEl.textContent = formatRaceTime(Math.round(race.elapsed * 1000));
    const liveRank = 1 + race.racers.filter((r) => r.progress > player.progress + 1e-6).length;
    placeEl.textContent = race.complete && player.place !== null ? racePlaceLabel(player.place, false).replace('Tied ', '') : racePlaceLabel(liveRank);
    laneEl.textContent = RACE_LANE_NAMES[Math.max(0, Math.min(2, Math.round(player.lanePos)))];
    gatesEl.textContent = `${player.gatesCleared}/${race.gates.length} gates`;
    burstFill.style.width = `${Math.max(0, Math.min(100, Math.round(player.energy)))}%`;
    burstFill.classList.toggle('is-low', player.energy < 25);
    burstBtn.classList.toggle('is-active', player.burstActive);
    burstFill.parentElement?.setAttribute('aria-label', `Burst energy ${Math.round(player.energy)} percent`);
    const playerLane = Math.round(player.lanePos);
    upBtn.disabled = assist || finished || (playerLane <= 0 && playerTargetLane <= 0);
    downBtn.disabled = assist || finished || (playerLane >= 2 && playerTargetLane >= 2);
    burstBtn.disabled = finished;
    if (finished || paused) {
      msg.textContent = paused ? 'Paused' : '';
      msg.hidden = !paused;
    } else if (race.elapsed < 0.65) {
      msg.textContent = 'Go!';
      msg.hidden = false;
    } else {
      msg.textContent = '';
      msg.hidden = true;
    }
    stage.classList.toggle('is-paused', paused);
  };

  const drawNow = (nowMs: number): void => {
    const cssW = Math.max(240, canvas.clientWidth || 360);
    const cssH = Math.max(240, canvas.clientHeight || 400);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    drawRaceScene(ctx, cssW, cssH, race, course, getDrawSpecies, nowMs);
  };

  const tieLookup = (outcome: RaceOutcome): Map<number, number> => {
    const counts = new Map<number, number>();
    for (const s of outcome.standings) counts.set(s.place, (counts.get(s.place) ?? 0) + 1);
    return counts;
  };

  const ribbonName = (ribbon: RaceRibbon): string => (ribbon === 'gold' ? 'Gold' : ribbon === 'silver' ? 'Silver' : 'Bronze');

  const presentResult = (outcome: RaceOutcome): void => {
    const reward = applyRaceResult(
      save,
      {
        courseId: course.id,
        assist,
        timeMs: outcome.playerTimeMs,
        place: outcome.playerPlace,
        tied: outcome.tied,
        fish: { name: choice.name, speciesId: choice.species.id }
      },
      Date.now()
    );
    try {
      changed();
    } catch {
      // Persistence is owned by the parent; the race result is already recorded in memory.
    }

    result.replaceChildren();
    const ribbon = ribbonName(reward.ribbon);
    const heading = el(
      'h4',
      'tg-comp-result-heading',
      `${racePlaceLabel(reward.place, reward.tied)} - ${ribbon} ribbon`
    );
    result.appendChild(heading);
    const timeLine = el(
      'p',
      'tg-comp-result-time',
      `${formatRaceTime(reward.timeMs)}${reward.newBest ? ' - New personal best!' : ''}`
    );
    result.appendChild(timeLine);
    if (!reward.newBest && reward.previousBestMs) {
      result.appendChild(el('p', 'tg-comp-result-meta', `Personal best (${assist ? 'auto-steer' : 'manual'}): ${formatRaceTime(reward.previousBestMs)}`));
    } else {
      result.appendChild(el('p', 'tg-comp-result-meta', `Saved as personal best for ${assist ? 'auto-steer' : 'manual'} steering.`));
    }
    if (reward.firstWinBonus) {
      result.appendChild(
        el(
          'p',
          'tg-comp-result-bonus',
          `First ${assist ? 'auto-steer' : 'manual'} win bonus: +${reward.bonusPearls} pearls (capped at one bonus per steering mode).`
        )
      );
    } else if (reward.place === 1) {
      result.appendChild(el('p', 'tg-comp-result-meta', 'First-win bonus for this steering mode was already claimed.'));
    }

    const standings = el('ol', 'tg-comp-result-standings');
    const ties = tieLookup(outcome);
    for (const s of outcome.standings) {
      const row = el('li', s.isPlayer ? 'is-player' : '');
      row.appendChild(el('span', 'tg-comp-result-place', racePlaceLabel(s.place, (ties.get(s.place) ?? 0) > 1)));
      row.appendChild(el('span', 'tg-comp-result-name', s.name));
      row.appendChild(el('span', 'tg-comp-result-time', formatRaceTime(s.timeMs)));
      standings.appendChild(row);
    }
    result.appendChild(standings);

    const actions = el('div', 'tg-comp-race-result-actions');
    actions.appendChild(buttonEl('Race again', 'tg-comp-btn tg-comp-btn-primary', () => startNewRun()));
    actions.appendChild(
      buttonEl('Back to Harbour', 'tg-comp-btn', () => {
        closeOverlay(true);
      })
    );
    result.appendChild(actions);
    result.hidden = false;
    controls.classList.add('is-finished');
    help.hidden = true;
    updateLiveHud();
  };

  const handleFinish = (): void => {
    if (finished) return;
    const outcome = getRaceOutcome(race);
    if (!outcome) return;
    finished = true;
    cancelFrame();
    presentResult(outcome);
    drawNow(performance.now());
  };

  const cancelFrame = (): void => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const ensureFrame = (): void => {
    if (!rafId && !closed) rafId = requestAnimationFrame(frame);
  };

  function frame(ts: number): void {
    rafId = 0;
    if (closed) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.1, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    if (!paused && !finished) {
      accumulator += dt;
      let steps = 0;
      while (accumulator >= RACE_DT && steps < 8) {
        accumulator -= RACE_DT;
        steps += 1;
        const input: RaceInput = { targetLane: assist ? null : playerTargetLane, burst: spaceHeld || pointerBurst };
        stepRace(race, input);
        if (race.complete) {
          handleFinish();
          break;
        }
      }
      if (accumulator > RACE_DT * 8) accumulator = 0;
    }
    updateLiveHud();
    drawNow(performance.now());
    if (!finished) ensureFrame();
  }

  const nudgeLane = (delta: number): void => {
    if (closed || paused || finished || assist) return;
    playerTargetLane = Math.max(0, Math.min(2, playerTargetLane + delta)) as RaceLane;
  };

  const setPaused = (value: boolean): void => {
    if (finished || closed || paused === value) return;
    paused = value;
    accumulator = 0;
    lastTs = 0;
    spaceHeld = false;
    pointerBurst = false;
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
    panel.classList.toggle('is-paused', paused);
    updateLiveHud();
    if (!paused) ensureFrame();
  };

  function togglePause(): void {
    setPaused(!paused);
  }

  // ----- pointer controls -----
  const pointerState = new WeakMap<HTMLElement, { handled: boolean }>();

  const makeLaneButton = (btn: HTMLButtonElement, delta: number): void => {
    const meta = { handled: false };
    pointerState.set(btn, meta);
    const press = (ev: PointerEvent): void => {
      ev.preventDefault();
      meta.handled = true;
      nudgeLane(delta);
      try {
        btn.setPointerCapture(ev.pointerId);
      } catch {
        // Pointer capture is best-effort on older browsers.
      }
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('click', (ev) => {
      if (meta.handled) {
        meta.handled = false;
        return;
      }
      // Keyboard activation (detail 0) nudges the lane; mouse clicks were handled on pointerdown.
      if (ev.detail === 0) nudgeLane(delta);
    });
  };
  makeLaneButton(upBtn, -1);
  makeLaneButton(downBtn, 1);

  const setPointerBurst = (value: boolean): void => {
    if (paused || finished || closed) {
      pointerBurst = false;
      return;
    }
    pointerBurst = value;
    burstBtn.classList.toggle('is-active', pointerBurst);
  };
  burstBtn.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    setPointerBurst(true);
    try {
      burstBtn.setPointerCapture(ev.pointerId);
    } catch {
      // ignore
    }
  });
  const endPointerBurst = (): void => setPointerBurst(false);
  burstBtn.addEventListener('pointerup', endPointerBurst);
  burstBtn.addEventListener('pointercancel', endPointerBurst);
  burstBtn.addEventListener('lostpointercapture', endPointerBurst);
  burstBtn.addEventListener('keydown', (ev) => {
    if (ev.code === 'Enter') {
      ev.preventDefault();
      setPointerBurst(true);
    }
  });
  burstBtn.addEventListener('keyup', (ev) => {
    if (ev.code === 'Enter' || ev.code === 'Space') {
      ev.preventDefault();
      endPointerBurst();
    }
  });

  // ----- keyboard controls (window listeners removed on close) -----
  const isSpace = (e: KeyboardEvent): boolean => e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar';

  const onKeyDown = (e: KeyboardEvent): void => {
    if (closed) return;
    if (e.code === 'Escape' || e.code === 'KeyP' || e.key === 'p' || e.key === 'P') {
      if (finished) {
        if (e.code === 'Escape') {
          e.preventDefault();
          closeOverlay(true);
        }
        return;
      }
      e.preventDefault();
      togglePause();
      return;
    }
    if (isSpace(e)) {
      e.preventDefault();
      if (!paused && !finished) spaceHeld = true;
      return;
    }
    if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
      e.preventDefault();
      if (!e.repeat) nudgeLane(-1);
      return;
    }
    if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
      e.preventDefault();
      if (!e.repeat) nudgeLane(1);
    }
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    if (isSpace(e)) spaceHeld = false;
  };

  const onWindowBlur = (): void => {
    spaceHeld = false;
    pointerBurst = false;
    if (!finished) setPaused(true);
  };

  const onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden' && !finished) onWindowBlur();
  };

  // Capture phase so the Harbour dialog's own key handler cannot swallow race controls.
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);

  function startNewRun(): void {
    if (closed) return;
    runIndex += 1;
    race = createRace(seedForRace(state, choice, runIndex), choice.appearance, assist, course.id);
    speciesCache = new Map<string, FishSpecies>();
    paused = false;
    finished = false;
    accumulator = 0;
    lastTs = 0;
    playerTargetLane = 1;
    spaceHeld = false;
    pointerBurst = false;
    result.hidden = true;
    result.replaceChildren();
    controls.classList.remove('is-finished');
    help.hidden = false;
    pauseBtn.textContent = 'Pause';
    panel.classList.remove('is-paused');
    updateLiveHud();
    ensureFrame();
  }

  let closedViaCleanup = false;
  function closeOverlay(notifyLobby: boolean): void {
    if (closed) return;
    closed = true;
    cancelFrame();
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', onWindowBlur);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    overlay.remove();
    if (notifyLobby && !closedViaCleanup) onClosed();
  }

  updateLiveHud();
  ensureFrame();

  return {
    close: () => {
      closedViaCleanup = true;
      closeOverlay(false);
    }
  };
}

function drawRaceScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  race: RaceState,
  course: RaceCourseDef,
  speciesFor: (app: RaceAppearance) => FishSpecies,
  nowMs: number
): void {
  const left = Math.max(24, w * 0.075);
  const right = w - 14;
  const top = 10;
  const bottom = h - 10;
  const trackW = Math.max(60, right - left);
  const laneH = (bottom - top) / RACE_LANE_COUNT;
  const xFor = (meters: number): number => left + Math.max(0, Math.min(1, meters / course.lengthMeters)) * trackW;

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0b4f76');
  bg.addColorStop(0.55, '#073a5b');
  bg.addColorStop(1, '#04243d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Soft surface light shafts.
  ctx.save();
  ctx.globalAlpha = 0.09;
  ctx.fillStyle = '#bff7ff';
  for (let i = 0; i < 4; i++) {
    const sx = ((i * 137 + nowMs * 0.006) % (w + 120)) - 60;
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx + 34, 0);
    ctx.lineTo(sx - 12, h);
    ctx.lineTo(sx - 48, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Lanes.
  for (let l = 0; l < RACE_LANE_COUNT; l++) {
    const y = top + l * laneH;
    ctx.fillStyle = l % 2 === 0 ? 'rgba(138, 236, 255, 0.055)' : 'rgba(2, 18, 34, 0.12)';
    ctx.fillRect(0, y, w, laneH);
    if (l > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(160, 235, 250, 0.18)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 7]);
      ctx.beginPath();
      ctx.moveTo(left - 6, y);
      ctx.lineTo(right + 6, y);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Slow current chevrons drifting with the flow.
  ctx.save();
  ctx.strokeStyle = 'rgba(180, 245, 255, 0.11)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let l = 0; l < RACE_LANE_COUNT; l++) {
    const cy = top + (l + 0.5) * laneH;
    for (let k = 0; k < 5; k++) {
      const x = ((k * 96 + nowMs * 0.018) % (trackW + 80)) + left - 40;
      ctx.beginPath();
      ctx.moveTo(x - 5, cy - 5);
      ctx.lineTo(x + 1, cy);
      ctx.lineTo(x - 5, cy + 5);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Gates.
  for (const gate of race.gates) {
    const gx = xFor(gate.atMeters);
    for (let l = 0; l < RACE_LANE_COUNT; l++) {
      const cy = top + (l + 0.5) * laneH;
      const open = gate.openLanes.includes(l as RaceLane);
      const rx = Math.min(13, laneH * 0.16);
      const ry = laneH * 0.33;
      ctx.save();
      ctx.translate(gx, cy);
      if (open) {
        ctx.shadowColor = '#7df9ff';
        ctx.shadowBlur = 12;
        ctx.strokeStyle = 'rgba(125, 249, 255, 0.95)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255, 214, 102, 0.8)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 0.62, ry * 0.7, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 240, 180, 0.65)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-3, -4);
        ctx.lineTo(2, 0);
        ctx.lineTo(-3, 4);
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(255, 132, 150, 0.4)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 0.86, ry * 0.9, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(255, 150, 165, 0.34)';
        ctx.beginPath();
        ctx.moveTo(-rx * 0.6, -ry * 0.32);
        ctx.lineTo(rx * 0.6, ry * 0.32);
        ctx.moveTo(-rx * 0.6, ry * 0.32);
        ctx.lineTo(rx * 0.6, -ry * 0.32);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Finish line checkers.
  const finishX = xFor(course.lengthMeters);
  const cell = 7;
  for (let yy = top, row = 0; yy < bottom; yy += cell, row++) {
    for (let col = 0; col < 2; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? 'rgba(244, 253, 255, 0.9)' : 'rgba(7, 38, 58, 0.85)';
      ctx.fillRect(finishX - 4 + col * cell, yy, cell, Math.min(cell, bottom - yy));
    }
  }
  ctx.save();
  ctx.fillStyle = '#ffd466';
  ctx.beginPath();
  ctx.moveTo(finishX + 10, top + 2);
  ctx.lineTo(finishX + 24, top + 7);
  ctx.lineTo(finishX + 10, top + 12);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Racers (sorted so the player is drawn on top when overlapping).
  const drawList = race.racers
    .slice()
    .sort((a, b) => Number(a.isPlayer) - Number(b.isPlayer))
    .map((racer) => ({
      racer,
      x: xFor(racer.progress),
      y: top + (racer.lanePos + 0.5) * laneH,
      species: speciesFor(racer.appearance)
    }));

  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < drawList.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = drawList[i];
        const b = drawList[j];
        if (Math.abs(a.x - b.x) < 36 && Math.abs(a.y - b.y) < laneH * 0.34) {
          const dir = a.y >= b.y ? 1 : -1;
          a.y += dir * laneH * 0.2;
          a.y = Math.max(top + laneH * 0.26, Math.min(bottom - laneH * 0.26, a.y));
        }
      }
    }
  }

  for (const item of drawList) {
    const { racer, x, species } = item;
    const y = item.y;
    const scale = Math.max(0.16, Math.min(1.15, 12.5 / Math.max(8, species.baseSize)));

    // Burst bubbles and speed lines behind the fish.
    if (racer.burstActive) {
      ctx.save();
      ctx.strokeStyle = 'rgba(190, 250, 255, 0.55)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        const bx = x - 22 - k * 11;
        const by = y - 8 + k * 8;
        const len = 10 + ((nowMs * 0.05 + k * 7) % 8);
        ctx.globalAlpha = 0.65 - k * 0.16;
        ctx.beginPath();
        ctx.moveTo(bx - len, by);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (racer.slowTimer > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 146, 160, 0.55)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (let k = 0; k < 2; k++) {
        const bx = x - 24 - k * 10;
        ctx.beginPath();
        ctx.moveTo(bx, y - 5);
        ctx.quadraticCurveTo(bx - 5, y, bx, y + 5);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (racer.boostTimer > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(180, 250, 255, 0.65)';
      for (let k = 0; k < 3; k++) {
        const ang = nowMs * 0.01 + k * 2.1 + racer.lanePos;
        const px = x + Math.cos(ang) * 19;
        const py = y + Math.sin(ang) * 12;
        ctx.beginPath();
        ctx.arc(px, py, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Shadow ellipse then the actual fish appearance (species, dye, morph, accessory).
    ctx.save();
    ctx.fillStyle = 'rgba(1, 12, 24, 0.32)';
    ctx.beginPath();
    ctx.ellipse(x, y + 14, 16 * Math.max(0.45, scale), 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawFish(ctx, species, {
      x,
      y,
      scale,
      facing: 1,
      tilt: racer.burstActive ? 0.08 : Math.sin(nowMs * 0.004 + racer.lanePos) * 0.025,
      phase: nowMs * 0.012 + racer.lanePos * 1.9 + (racer.isPlayer ? 0 : 1.6),
      happy: racer.isPlayer ? 0.85 : 0.35,
      glowBoost: racer.burstActive ? 0.22 : 0,
      accessoryId: racer.appearance.accessoryId
    });

    // Name tag above the fish.
    const label = racer.isPlayer ? 'You' : racer.name;
    ctx.save();
    ctx.font = '700 10px Nunito, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const lx = Math.max(30, Math.min(w - 30, x));
    const ly = Math.max(11, y - Math.max(18, laneH * 0.2));
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(2, 20, 34, 0.75)';
    ctx.strokeText(label, lx, ly);
    ctx.fillStyle = racer.isPlayer ? '#ffe28a' : 'rgba(228, 248, 255, 0.9)';
    ctx.fillText(label, lx, ly);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Lobby UI
// ---------------------------------------------------------------------------

function buildRulesPreview(compact = false): HTMLElement {
  const wrap = el('div', compact ? 'tg-comp-preview is-compact' : 'tg-comp-preview');
  wrap.appendChild(el('h4', 'tg-comp-preview-title', 'Scoring & tiebreak'));
  const points = el('div', 'tg-comp-points');
  (['common', 'uncommon', 'rare', 'mythic'] as Rarity[]).forEach((rarity) => {
    const chip = el('span', `tg-comp-point tg-comp-point-${rarity}`);
    chip.appendChild(el('strong', '', String(CUP_RARITY_POINTS[rarity])));
    chip.appendChild(el('span', '', RARITY_META[rarity].label));
    points.appendChild(chip);
  });
  wrap.appendChild(points);
  wrap.appendChild(
    el(
      'p',
      'tg-comp-preview-line',
      'Kept catches score rarity value x size factor (a 1.15x Rare is 69 pts). Junk and pearls do not score.'
    )
  );
  wrap.appendChild(
    el(
      'p',
      'tg-comp-preview-line',
      'Each round is 3 casts each. Higher total score wins; your next finished normal cast in any zone counts automatically.'
    )
  );
  wrap.appendChild(
    el(
      'p',
      'tg-comp-preview-line',
      'Tiebreak: deepest un-snapped cast. If still level, one sudden-death cast each repeats until the tie breaks.'
    )
  );
  wrap.appendChild(
    el(
      'p',
      'tg-comp-preview-line',
      'Rival casts are seeded and use the same zone, line depth and hook capacity as your cast. A snapped line keeps landed catches for score but counts as 0 m for depth.'
    )
  );
  if (!compact) {
    wrap.appendChild(
      el(
        'p',
        'tg-comp-preview-line',
        'Win Quarterfinal, Semifinal and Final for a display trophy and a seasonal title. Cup entries are counted separately from Derby casts and Endless records.'
      )
    );
  }
  return wrap;
}

function summarizeCastCatches(catches: readonly CupCatchScore[]): string {
  if (catches.length === 0) return 'no kept catches';
  const counts = new Map<string, number>();
  for (const item of catches) counts.set(item.rarity, (counts.get(item.rarity) ?? 0) + 1);
  const order: Rarity[] = ['common', 'uncommon', 'rare', 'mythic'];
  const parts: string[] = [];
  for (const rarity of order) {
    const n = counts.get(rarity) ?? 0;
    if (n > 0) parts.push(`${n} ${RARITY_META[rarity].label.toLowerCase()}`);
  }
  return parts.join(', ');
}

function renderRacesCard(
  parent: HTMLElement,
  save: SaveState,
  state: CompetitionState,
  changed: () => void,
  refresh: () => void,
  launch: (choice: RaceFishChoice, assist: boolean) => void
): void {
  const course = getRaceCourse(DEFAULT_RACE_COURSE_ID);
  const card = el('section', 'tg-comp-card tg-comp-races');
  card.appendChild(el('h3', 'tg-comp-title', 'Reef Races'));
  card.appendChild(
    el(
      'p',
      'tg-comp-lede',
      `${course.name}: a ${course.lengthMeters} m three-lane sprint. Pick an owned fish, out-steer two seeded rivals through glowing current gates, and time your burst.`
    )
  );

  const stats = el('div', 'tg-comp-stats');
  statChip(stats, 'Race wins', formatNumber(state.raceWins));
  statChip(stats, 'Gold ribbons', formatNumber(state.raceRibbons.gold));
  statChip(stats, 'Silver ribbons', formatNumber(state.raceRibbons.silver));
  statChip(stats, 'Bronze ribbons', formatNumber(state.raceRibbons.bronze));
  card.appendChild(stats);

  const choices = getRaceChoices(save);
  const selected = pickRaceChoice(choices, state);

  const picker = el('div', 'tg-comp-picker');
  const pickerHead = el('div', 'tg-comp-picker-head');
  pickerHead.appendChild(el('span', 'tg-comp-label', 'Race fish'));
  pickerHead.appendChild(el('span', 'tg-comp-hint', 'Appearance only - every fish races at the same pace and stays in its wing.'));
  picker.appendChild(pickerHead);

  if (choices.length === 0) {
    picker.appendChild(el('p', 'tg-comp-empty', 'No owned fish found - Sunny Clown will race as a guest.'));
  } else {
    const row = el('div', 'tg-comp-fish-row');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Choose a fish for the race');
    for (const choice of choices) {
      const isSelected = choice.fish?.uid === selected.fish?.uid;
      const btn = el('button', `tg-comp-fish-choice${isSelected ? ' is-selected' : ''}`);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(isSelected));
      if (choice.thumb) {
        const img = el('img', 'tg-comp-fish-thumb');
        img.src = choice.thumb;
        img.alt = '';
        img.width = 44;
        img.height = 33;
        img.draggable = false;
        btn.appendChild(img);
      } else {
        const ph = el('span', 'tg-comp-fish-thumb tg-comp-fish-thumb-empty', choice.species.name.slice(0, 1));
        ph.setAttribute('aria-hidden', 'true');
        btn.appendChild(ph);
      }
      const meta = el('span', 'tg-comp-fish-meta');
      meta.appendChild(el('span', 'tg-comp-fish-name', choice.name));
      const subName = choice.name === choice.species.name ? 'Natural' : choice.species.name;
      meta.appendChild(el('span', 'tg-comp-fish-species', subName));
      btn.appendChild(meta);
      btn.addEventListener('click', () => {
        state.raceSelectedFishUid = choice.fish?.uid ?? null;
        try {
          changed();
        } catch {
          // ignore parent persistence errors; state is already updated
        }
        refresh();
      });
      row.appendChild(btn);
    }
    picker.appendChild(row);
  }
  card.appendChild(picker);

  const modeRow = el('div', 'tg-comp-mode-row');
  const modeLabel = el('span', 'tg-comp-label', 'Steering');
  modeRow.appendChild(modeLabel);
  const segmented = el('div', 'tg-comp-segmented');
  segmented.setAttribute('role', 'group');
  segmented.setAttribute('aria-label', 'Steering mode');
  ([false, true] as const).forEach((assist) => {
    const pressed = state.raceAssist === assist;
    const btn = el('button', `tg-comp-seg${pressed ? ' is-selected' : ''}`, assist ? 'Auto-steer' : 'Manual steer');
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(pressed));
    btn.addEventListener('click', () => {
      if (state.raceAssist === assist) return;
      state.raceAssist = assist;
      try {
        changed();
      } catch {
        // ignore
      }
      refresh();
    });
    segmented.appendChild(btn);
  });
  modeRow.appendChild(segmented);
  card.appendChild(modeRow);
  card.appendChild(
    el(
      'p',
      'tg-comp-hint',
      'Auto-steer handles lane changes toward each open gate; burst stays manual. Each mode keeps its own personal best.'
    )
  );

  const bestWrap = el('div', 'tg-comp-best-row');
  ([false, true] as const).forEach((assist) => {
    const record = state.raceBests[raceBestKey(course.id, assist)];
    const pill = el('div', `tg-comp-best${state.raceAssist === assist ? ' is-current' : ''}`);
    pill.appendChild(el('span', 'tg-comp-best-mode', assist ? 'Auto-steer best' : 'Manual best'));
    pill.appendChild(el('strong', 'tg-comp-best-time', record ? formatRaceTime(record.ms) : 'No time yet'));
    if (record) pill.appendChild(el('span', 'tg-comp-best-fish', record.fishName || 'Race fish'));
    bestWrap.appendChild(pill);
  });
  card.appendChild(bestWrap);

  const bonusRow = el('p', 'tg-comp-hint tg-comp-bonus-note');
  const manualClaimed = state.raceFirstWinBonus.manual;
  const assistClaimed = state.raceFirstWinBonus.assist;
  bonusRow.textContent =
    `First-win bonus once per mode: ${RACE_FIRST_WIN_BONUS.manual} pearls (manual - ${manualClaimed ? 'claimed' : 'available'}), ` +
    `${RACE_FIRST_WIN_BONUS.assist} pearls (auto-steer - ${assistClaimed ? 'claimed' : 'available'}).`;
  card.appendChild(bonusRow);

  const how = el('ul', 'tg-comp-how');
  const lines = [
    'Slide up or down between the three lanes before the gate column reaches you.',
    'Glowing cyan gate = current boost. Closed coral gate = drag.',
    'Hold Burst for a limited surge; release to recharge it.',
    'Races use no bait, stamina, or Pearl Derby casts.'
  ];
  for (const line of lines) how.appendChild(el('li', '', line));
  card.appendChild(how);

  const actions = el('div', 'tg-comp-actions');
  actions.appendChild(
    buttonEl(
      state.raceAssist ? `Start race (auto-steer) - ${selected.name}` : `Start race (manual) - ${selected.name}`,
      'tg-comp-btn tg-comp-btn-primary tg-comp-start-race',
      () => launch(selected, state.raceAssist),
      { ariaLabel: 'Start reef race' }
    )
  );
  card.appendChild(actions);
  parent.appendChild(card);
}

function buildBracketPath(bracket: CupBracket, currentMatch: CupMatch): HTMLElement {
  const path = el('ol', 'tg-comp-path');
  for (let r = 0; r < CUP_ROUNDS; r++) {
    const opponentId = bracket.opponents[r];
    const angler = cupAnglerById(bracket.anglers, opponentId);
    const done = bracket.matches.find((m) => m.round === r);
    const li = el('li', `tg-comp-path-step${r < bracket.round ? ' is-done' : r === bracket.round ? ' is-current' : ''}`);
    li.appendChild(el('span', 'tg-comp-path-round', cupRoundName(r)));
    let text = angler ? angler.name : r === bracket.round ? currentMatch.opponentName : 'Winner TBD';
    if (done && done.status !== 'playing') {
      const totals = cupMatchTotals(done);
      text += ` - ${done.status === 'won' ? 'Won' : 'Lost'} ${totals.playerTotal}-${totals.rivalTotal}`;
    } else if (r === bracket.round) {
      text += ' - Now';
    } else {
      text += ' - Ahead';
    }
    li.appendChild(el('span', 'tg-comp-path-text', text));
    path.appendChild(li);
  }
  return path;
}

function buildBracketDetails(bracket: CupBracket): HTMLElement {
  const details = el('details', 'tg-comp-details');
  details.appendChild(el('summary', '', 'Full 8-angler bracket'));
  const list = el('ul', 'tg-comp-bracket-list');
  for (const angler of bracket.anglers) {
    const li = el('li', angler.isPlayer ? 'is-player' : '');
    li.appendChild(el('span', 'tg-comp-seed', `#${angler.seed}`));
    li.appendChild(el('span', 'tg-comp-bracket-name', `${angler.name}${angler.isPlayer ? ' (You)' : ''}`));
    li.appendChild(el('span', 'tg-comp-bracket-title', angler.title));
    list.appendChild(li);
  }
  details.appendChild(list);
  const sides = el('ul', 'tg-comp-side-list');
  for (const side of bracket.sideResults) {
    const a = cupAnglerById(bracket.anglers, side.aId);
    const b = cupAnglerById(bracket.anglers, side.bId);
    const w = cupAnglerById(bracket.anglers, side.winnerId);
    sides.appendChild(
      el(
        'li',
        '',
        `${cupRoundName(side.round)}: ${a?.name ?? 'Rival'} ${side.aScore}-${side.bScore} ${b?.name ?? 'Rival'} - ${w?.name ?? 'Winner'} advanced`
      )
    );
  }
  details.appendChild(sides);
  return details;
}

function renderActiveBracket(
  card: HTMLElement,
  cup: CupState,
  bracket: CupBracket,
  changed: () => void,
  refresh: (keepArmed?: boolean) => void,
  withdrawArm: boolean,
  setWithdrawArm: (armed: boolean) => void
): void {
  const match = bracket.matches[bracket.round];
  if (!match) return;
  const totals = cupMatchTotals(match);

  const head = el('div', 'tg-comp-bracket-head');
  const headTitle = el('h4', 'tg-comp-subtitle', `${cupRoundName(bracket.round)} - Round ${bracket.round + 1} of ${CUP_ROUNDS}`);
  head.appendChild(headTitle);
  const badges = el('div', 'tg-comp-badge-row');
  if (bracket.practice) badges.appendChild(el('span', 'tg-comp-badge tg-comp-badge-practice', 'Practice - no trophy'));
  else badges.appendChild(el('span', 'tg-comp-badge tg-comp-badge-ranked', 'Ranked entry'));
  badges.appendChild(el('span', 'tg-comp-badge', `Seed #${bracket.seed % 1000}`));
  head.appendChild(badges);
  card.appendChild(head);

  // Opponent panel.
  const vs = el('div', 'tg-comp-vs');
  const opp = el('div', 'tg-comp-opponent');
  const oppSpecies = SPECIES_MAP[match.opponentSpeciesId] ?? SPECIES_MAP['lagoon_tang'];
  let oppThumb: string | null = null;
  try {
    oppThumb = getFishThumbnail(oppSpecies, true);
  } catch {
    oppThumb = null;
  }
  if (oppThumb) {
    const img = el('img', 'tg-comp-opponent-thumb');
    img.src = oppThumb;
    img.alt = '';
    img.width = 54;
    img.height = 40;
    vs.appendChild(img);
  }
  const oppMeta = el('div', 'tg-comp-opponent-meta');
  oppMeta.appendChild(el('span', 'tg-comp-vs-label', 'You vs'));
  oppMeta.appendChild(el('strong', 'tg-comp-opponent-name', match.opponentName));
  oppMeta.appendChild(
    el('span', 'tg-comp-opponent-sub', `${match.opponentTitle} - seed #${match.opponentSeed}`)
  );
  opp.appendChild(oppMeta);
  vs.appendChild(opp);
  card.appendChild(vs);

  card.appendChild(buildBracketPath(bracket, match));
  card.appendChild(buildBracketDetails(bracket));

  // Completed earlier rounds in this entry.
  const past = bracket.matches.filter((m) => m.round < bracket.round);
  if (past.length > 0) {
    const pastList = el('ul', 'tg-comp-past-list');
    for (const m of past) {
      const t = cupMatchTotals(m);
      pastList.appendChild(
        el(
          'li',
          '',
          `${cupRoundName(m.round)} vs ${m.opponentName}: ${m.status === 'won' ? 'Won' : 'Lost'} ${t.playerTotal}-${t.rivalTotal}` +
            `${m.decidedBy && m.decidedBy !== 'score' ? ` (${m.decidedBy === 'depth' ? 'depth tiebreak' : 'sudden death'})` : ''}`
        )
      );
    }
    card.appendChild(pastList);
  }

  // Scoreboard table.
  const table = el('table', 'tg-comp-table');
  const caption = el('caption', 'tg-comp-sr', `Scoreboard: you vs ${match.opponentName}`);
  table.appendChild(caption);
  const thead = el('thead');
  const headRow = el('tr');
  headRow.appendChild(el('th', 'tg-comp-th-name', 'Angler'));
  for (let i = 0; i < CUP_CASTS_PER_ROUND; i++) headRow.appendChild(el('th', '', `Cast ${i + 1}`));
  headRow.appendChild(el('th', '', 'Total'));
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = el('tbody');
  const playerRow = el('tr', 'is-player');
  playerRow.appendChild(el('th', 'tg-comp-th-name', 'You'));
  for (let i = 0; i < CUP_CASTS_PER_ROUND; i++) {
    const cast = match.playerCasts[i];
    const td = el('td');
    if (cast) {
      td.appendChild(el('span', 'tg-comp-cast-score', `${cast.score}`));
      td.appendChild(el('span', 'tg-comp-cast-sub', cast.snapped ? 'snapped' : `${cast.depth}m`));
      td.title = `${summarizeCastCatches(cast.catches)}${cast.snapped ? ' - line snapped, 0 m for depth' : ` - deepest ${cast.depth}m`}`;
    } else {
      td.appendChild(el('span', 'tg-comp-cast-pending', '-'));
    }
    playerRow.appendChild(td);
  }
  const pTotalCell = el('td', 'tg-comp-total-cell');
  pTotalCell.appendChild(el('strong', '', String(totals.playerTotal)));
  playerRow.appendChild(pTotalCell);
  tbody.appendChild(playerRow);

  const rivalRow = el('tr', 'is-rival');
  rivalRow.appendChild(el('th', 'tg-comp-th-name', match.opponentName));
  for (let i = 0; i < CUP_CASTS_PER_ROUND; i++) {
    const cast = match.rivalCasts[i];
    const td = el('td');
    if (cast) {
      td.appendChild(el('span', 'tg-comp-cast-score', `${cast.score}`));
      td.appendChild(el('span', 'tg-comp-cast-sub', cast.snapped ? 'snapped' : `${cast.depth}m`));
      td.title = `${summarizeCastCatches(cast.catches)}${cast.snapped ? ' - line snapped, 0 m for depth' : ` - deepest ${cast.depth}m`}`;
    } else {
      td.appendChild(el('span', 'tg-comp-cast-pending', '-'));
    }
    rivalRow.appendChild(td);
  }
  const rTotalCell = el('td', 'tg-comp-total-cell');
  rTotalCell.appendChild(el('strong', '', String(totals.rivalTotal)));
  rivalRow.appendChild(rTotalCell);
  tbody.appendChild(rivalRow);
  table.appendChild(tbody);
  card.appendChild(table);

  // Latest cast summary.
  const latestPlayer = match.playerCasts[match.playerCasts.length - 1];
  const latestRival = match.rivalCasts[match.rivalCasts.length - 1];
  if (latestPlayer) {
    const zoneName = ZONE_MAP[latestPlayer.zoneId]?.name ?? latestPlayer.zoneId;
    const detail = el(
      'p',
      'tg-comp-cast-detail',
      `Last cast (${zoneName}): ${summarizeCastCatches(latestPlayer.catches)} = ${latestPlayer.score} pts` +
        `${latestPlayer.snapped ? ' - line snapped, 0 m depth' : ` - ${latestPlayer.depth}m`}. ` +
        `${match.opponentName} answered with ${latestRival ? latestRival.score : 0} pts.`
    );
    card.appendChild(detail);
  }

  // Tiebreak status.
  const tieLine = el(
    'p',
    'tg-comp-tiebreak',
    `Depth tiebreak (deepest un-snapped cast): You ${totals.playerDepth}m vs ${match.opponentName} ${totals.rivalDepth}m.`
  );
  card.appendChild(tieLine);

  if (totals.suddenDeath && match.suddenDeath) {
    const sdBox = el('div', 'tg-comp-sudden');
    sdBox.appendChild(el('strong', '', 'Sudden death!'));
    sdBox.appendChild(
      el(
        'p',
        '',
        'Scores and depth are level. Your next finished normal cast in any zone decides the round; your rival answers in the same zone and line depth.'
      )
    );
    if (match.suddenDeath.playerCasts.length > 0) {
      const sdList = el('ul', 'tg-comp-sd-list');
      match.suddenDeath.playerCasts.forEach((pc, index) => {
        const rc = match.suddenDeath?.rivalCasts[index];
        if (!rc) return;
        sdList.appendChild(
          el(
            'li',
            '',
            `Sudden death ${index + 1}: You ${pc.score} pts (${pc.depth}m) vs ${match.opponentName} ${rc.score} pts (${rc.depth}m) - still level`
          )
        );
      });
      if (sdList.childElementCount > 0) sdBox.appendChild(sdList);
    }
    card.appendChild(sdBox);
  } else if (!totals.regulationComplete) {
    card.appendChild(
      el(
        'p',
        'tg-comp-turn-hint',
        `Cast ${totals.playerCasts + 1} of ${CUP_CASTS_PER_ROUND} next. Finish any normal cast in any zone and it will be scored here automatically; the rival answers with a seeded cast in the same zone and line depth.`
      )
    );
  }

  if (cup.notice) {
    card.appendChild(el('p', 'tg-comp-notice', cup.notice));
  }

  card.appendChild(buildRulesPreview(true));

  const actions = el('div', 'tg-comp-actions');
  actions.appendChild(
    buttonEl(
      withdrawArm ? 'Confirm withdraw (no trophy)' : bracket.practice ? 'End practice bracket' : 'Withdraw from Cup',
      `tg-comp-btn ${withdrawArm ? 'tg-comp-btn-danger' : 'tg-comp-btn-ghost'}`,
      () => {
        if (!withdrawArm) {
          setWithdrawArm(true);
          refresh(true);
          return;
        }
        withdrawCup(cup, Date.now());
        setWithdrawArm(false);
        try {
          changed();
        } catch {
          // ignore
        }
        refresh();
      }
    )
  );
  if (withdrawArm) {
    actions.appendChild(
      buttonEl('Keep fishing', 'tg-comp-btn', () => {
        setWithdrawArm(false);
        refresh(true);
      })
    );
  }
  card.appendChild(actions);
}

const CUP_SUMMARY_STATUS_LABEL: Record<string, string> = {
  champion: 'Champion',
  eliminated: 'Eliminated',
  withdrawn: 'Withdrawn',
  expired: 'Expired at weekly rollover'
};

function renderCupSummaryBlock(parent: HTMLElement, last: CupSummary): void {
  const box = el('div', 'tg-comp-last');
  const title = last.practice ? 'Last practice bracket' : 'Last Cup bracket';
  box.appendChild(el('h4', 'tg-comp-subtitle', title));
  const status = el('p', 'tg-comp-last-status');
  if (last.status === 'champion') {
    status.textContent = last.practice ? 'Practice bracket cleared (no trophy awarded)' : 'Harbour Cup Champion!';
    status.classList.add('is-win');
  } else {
    status.textContent = `${CUP_SUMMARY_STATUS_LABEL[last.status] ?? last.status} in the ${cupRoundName(last.roundReached)}`;
  }
  box.appendChild(status);
  if (last.titleLabel) box.appendChild(el('p', 'tg-comp-last-title', `Seasonal title: ${last.titleLabel}`));
  if (last.status === 'expired' && !last.practice) {
    box.appendChild(el('p', 'tg-comp-hint', 'Unfinished brackets expire when the Cup week rolls over; entries and lifetime wins are kept.'));
  }
  if (last.matches.length > 0) {
    const list = el('ul', 'tg-comp-past-list');
    for (const m of last.matches) {
      const outcome = m.outcome === 'won' ? 'Won' : m.outcome === 'lost' ? 'Lost' : 'Unfinished';
      list.appendChild(
        el(
          'li',
          '',
          `${cupRoundName(m.round)} vs ${m.opponentName}: ${outcome} ${m.playerScore}-${m.rivalScore}`
        )
      );
    }
    box.appendChild(list);
  }
  parent.appendChild(box);
}

function renderCupCard(
  parent: HTMLElement,
  save: SaveState,
  state: CompetitionState,
  changed: () => void,
  refresh: (keepArmed?: boolean) => void,
  withdrawArm: boolean,
  setWithdrawArm: (armed: boolean) => void
): void {
  const cup = state.cup;
  const card = el('section', 'tg-comp-card tg-comp-cup');
  card.appendChild(el('h3', 'tg-comp-title', 'Harbour Cup'));
  card.appendChild(
    el(
      'p',
      'tg-comp-lede',
      'An eight-angler local fishing bracket against seven seeded rivals. Win three rounds of three casts each to lift the Cup.'
    )
  );

  const stats = el('div', 'tg-comp-stats');
  statChip(stats, 'Trophies', formatNumber(cup.trophies));
  statChip(stats, 'Cup entries', formatNumber(cup.attempts));
  statChip(stats, 'Seasonal titles', formatNumber(cup.titles.length));
  statChip(stats, 'Cup wins', formatNumber(state.cupWins));
  card.appendChild(stats);

  // Trophy shelf and seasonal title.
  const shelf = el('div', 'tg-comp-trophy-row');
  const badge = el('span', 'tg-comp-cup-badge', 'CUP');
  badge.setAttribute('aria-hidden', 'true');
  shelf.appendChild(badge);
  const shelfText = el('div', 'tg-comp-trophy-text');
  const activeTitle = cup.activeTitleId ? cup.titles.find((t) => t.id === cup.activeTitleId) : null;
  if (cup.trophies > 0) {
    shelfText.appendChild(el('strong', '', `${cup.trophies} display ${cup.trophies === 1 ? 'trophy' : 'trophies'} earned`));
    if (activeTitle) shelfText.appendChild(el('span', 'tg-comp-title-award', `Current seasonal title: ${activeTitle.label}`));
    else shelfText.appendChild(el('span', 'tg-comp-hint', `${cup.titles.length} seasonal title${cup.titles.length === 1 ? '' : 's'} on record`));
  } else {
    shelfText.appendChild(el('strong', '', 'No Cup trophies yet'));
    shelfText.appendChild(el('span', 'tg-comp-hint', 'Win the Final to earn a display trophy and a seasonal title.'));
  }
  shelf.appendChild(shelfText);
  card.appendChild(shelf);

  if (cup.titles.length > 0) {
    const details = el('details', 'tg-comp-details');
    details.appendChild(el('summary', '', `Seasonal titles (${cup.titles.length})`));
    const list = el('ul', 'tg-comp-title-list');
    for (const t of cup.titles.slice().reverse().slice(0, 8)) {
      const li = el('li');
      li.appendChild(el('span', '', t.label));
      const btn = buttonEl(
        cup.activeTitleId === t.id ? 'Displayed' : 'Display',
        'tg-comp-btn tg-comp-btn-small',
        () => {
          cup.activeTitleId = cup.activeTitleId === t.id ? null : t.id;
          try {
            changed();
          } catch {
            // ignore
          }
          refresh();
        },
        { disabled: cup.activeTitleId === t.id }
      );
      li.appendChild(btn);
      list.appendChild(li);
    }
    details.appendChild(list);
    card.appendChild(details);
  }

  if (cup.bracket) {
    renderActiveBracket(card, cup, cup.bracket, changed, refresh, withdrawArm, setWithdrawArm);
    parent.appendChild(card);
    return;
  }

  if (cup.notice) {
    card.appendChild(el('p', 'tg-comp-notice', cup.notice));
  }

  if (cup.last) {
    renderCupSummaryBlock(card, cup.last);
  }

  if (save.derby.active) {
    card.appendChild(el('p', 'tg-comp-notice', 'Finish the Pearl Derby before entering a ranked or practice Cup.'));
    parent.appendChild(card);
    return;
  }

  // Preview scoring and tiebreak before entry.
  card.appendChild(buildRulesPreview(false));

  const hookCap = getHookCapacity(Math.max(0, Math.floor(safeNum(save.upgrades?.hook, 0))));
  const entryInfo = el(
    'p',
    'tg-comp-hint',
    `Entries this profile: ${cup.attempts} ranked${cup.practiceRuns > 0 ? `, ${cup.practiceRuns} practice` : ''}. ` +
      `Your current hook rig can land up to ${hookCap} fish per cast, and rival casts use the same capacity.`
  );
  card.appendChild(entryInfo);

  const actions = el('div', 'tg-comp-actions');
  actions.appendChild(
    buttonEl(
      cup.attempts > 0 || cup.last ? 'Enter new Cup bracket' : 'Enter Cup bracket',
      'tg-comp-btn tg-comp-btn-primary tg-comp-enter-cup',
      () => {
        setWithdrawArm(false);
        const now = Date.now();
        syncCupWeek(cup, getWeekKey(new Date(now)), now);
        startCupBracket(cup, now, { practice: false });
        try {
          changed();
        } catch {
          // ignore
        }
        refresh();
      }
    )
  );
  if (cup.last || cup.attempts > 0) {
    actions.appendChild(
      buttonEl('Practice bracket (no trophy)', 'tg-comp-btn tg-comp-practice-cup', () => {
        setWithdrawArm(false);
        const now = Date.now();
        syncCupWeek(cup, getWeekKey(new Date(now)), now);
        startCupBracket(cup, now, { practice: true });
        try {
          changed();
        } catch {
          // ignore
        }
        refresh();
      })
    );
  }
  card.appendChild(actions);
  parent.appendChild(card);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Render the Reef Races and Harbour Cup cards into the parent Harbour tab body.
 * The body is expected to be light text on a dark blue panel, 320-450 px wide.
 * All listeners are scoped to created elements or an open race overlay and are removed
 * when the root is replaced or removed from the document.
 */
export function renderCompetitions(body: HTMLElement, save: SaveState, changed: () => void): void {
  const previous = activeInstances.get(body);
  if (previous) previous();

  const host = save as CompetitionHost;
  const hadState =
    !!host.competitions &&
    typeof host.competitions === 'object' &&
    (host.competitions as unknown as Record<string, unknown>).version === COMPETITION_STATE_VERSION &&
    !!host.competitions.cup;
  const state = ensureCompetitions(save);
  const now = Date.now();
  const rolled = syncCupWeek(state.cup, getWeekKey(new Date(now)), now);

  let disposed = false;
  const root = el('div', 'tg-comp');
  let observer: MutationObserver | null = null;
  let overlayHandle: RaceOverlayHandle | null = null;
  let withdrawArm = false;

  const cleanup = (): void => {
    if (disposed) return;
    disposed = true;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (overlayHandle) {
      const handle = overlayHandle;
      overlayHandle = null;
      handle.close();
    }
    root.remove();
    if (activeInstances.get(body) === cleanup) activeInstances.delete(body);
  };
  activeInstances.set(body, cleanup);

  const launchRace = (choice: RaceFishChoice, assist: boolean): void => {
    if (disposed) return;
    if (overlayHandle) {
      const old = overlayHandle;
      overlayHandle = null;
      old.close();
    }
    const overlayHost = (root.closest('dialog') as HTMLElement | null) ?? document.body;
    const handle = openRaceOverlay(
      overlayHost,
      save,
      state,
      changed,
      choice,
      assist,
      () => {
        if (!disposed) refresh();
      }
    );
    overlayHandle = handle;
  };

  const refresh = (keepArmed = false): void => {
    if (disposed) return;
    if (!keepArmed) withdrawArm = false;
    const scrollTop = body.scrollTop;
    root.replaceChildren();
    renderRacesCard(root, save, state, changed, () => refresh(), launchRace);
    renderCupCard(root, save, state, changed, (keep) => refresh(keep), withdrawArm, (armed) => {
      withdrawArm = armed;
    });
    if (!root.isConnected) body.appendChild(root);
    body.scrollTop = scrollTop;
  };

  refresh();
  if (!root.isConnected) body.appendChild(root);

  if (typeof MutationObserver !== 'undefined' && document.body) {
    observer = new MutationObserver(() => {
      if (disposed) return;
      if (!root.isConnected || !document.body.contains(root)) cleanup();
    });
    // Only watch direct child-list changes (tab body rebuilds and dialog removal), never
    // subtree text updates, so race HUD updates do not wake the cleanup observer.
    observer.observe(body, { childList: true });
    if (document.body !== body) observer.observe(document.body, { childList: true });
  }

  // Persist a weekly rollover (expired unfinished bracket) or a freshly created state.
  if (rolled || !hadState) {
    try {
      changed();
    } catch {
      // Parent persists saves; state is already updated in memory.
    }
  }
}
