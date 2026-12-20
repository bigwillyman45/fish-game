/**
 * Pure helpers that decide when to show first-dive coaching. No DOM, no save mutation.
 * The dive counter is derived from existing stats (divesCompleted + divesLost) so no new
 * save field is needed.
 */

/** The dive HUD hint (steer / sink / reel) shows for this many first dives. */
export const COACH_HINT_DIVES = 3;
/** The empty-haul coaching tip shows while the player has finished at most this many dives. */
export const COACH_EMPTY_TIP_DIVES = 5;
/** Fraction of the line at which the Reel button starts to pulse during descent. */
export const COACH_REEL_PULSE_FRACTION = 0.9;

export const COACH_EMPTY_HAUL_TIP =
  'Fish bite on the way up too - steer into them while reeling, and wait for the line to reach its depth before reeling.';

function count(n: unknown): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

/** Dives finished so far (surfaced + snapped). Missing or corrupt counters count as 0. */
export function getFinishedDiveCount(save: { divesCompleted?: number; divesLost?: number }): number {
  return count(save?.divesCompleted) + count(save?.divesLost);
}

/**
 * Whether the steer + sink + reel hint shows for the dive about to start/running.
 * Called while the dive is in progress, so the count excludes the current dive.
 */
export function shouldShowDiveHint(save: { divesCompleted?: number; divesLost?: number }): boolean {
  return getFinishedDiveCount(save) < COACH_HINT_DIVES;
}

/**
 * A haul is "empty" when nothing was landed AND no leviathan was subdued. A landed leviathan
 * with no fish on the hook is a win, so it must not say "Empty hook this time".
 */
export function isEmptyHaul(result: { catches: readonly unknown[]; snapped?: boolean; bossId?: string }): boolean {
  if (result.catches.length > 0) return false;
  return !(result.bossId && !result.snapped);
}

/**
 * Whether the haul sheet shows the empty-hook coaching tip. The save already includes the dive
 * being displayed, so "first 5 dives" means a finished count of 1..5.
 */
export function shouldShowEmptyHaulTip(
  save: { divesCompleted?: number; divesLost?: number },
  result: { catches: readonly unknown[]; snapped: boolean; endless?: boolean; bossId?: string }
): boolean {
  if (result.snapped || result.endless) return false;
  if (!isEmptyHaul(result)) return false;
  return getFinishedDiveCount(save) <= COACH_EMPTY_TIP_DIVES;
}

/**
 * Whether the Reel button should pulse: only while coaching is active, the hook is still
 * descending, and it is nearly at its line limit.
 */
export function shouldPulseReelButton(
  coachingActive: boolean,
  phase: string,
  depth: number,
  maxLineDepth: number
): boolean {
  if (!coachingActive || phase !== 'descending') return false;
  if (!(maxLineDepth > 0) || !Number.isFinite(depth)) return false;
  return depth / maxLineDepth >= COACH_REEL_PULSE_FRACTION;
}
