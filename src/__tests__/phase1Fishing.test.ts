import { describe, expect, it, vi } from 'vitest';

vi.mock('../audio', () => ({
  audio: new Proxy({}, { get: () => () => undefined })
}));

import { DERBY_CASTS, DERBY_TIERS, DEFAULT_DIVE_MODIFIERS, LURE_LIST } from '../data/fishing';
import {
  applyDerbyDive,
  enterDerbyState,
  getDerbyProgress,
  groupLuresByReadiness
} from '../gameLogic';
import {
  COACH_EMPTY_TIP_DIVES,
  COACH_HINT_DIVES,
  getFinishedDiveCount,
  shouldPulseReelButton,
  shouldShowDiveHint,
  shouldShowEmptyHaulTip
} from '../ui/coaching';
import { DiveScene } from '../render/diveRenderer';
import { catchOf, freshSave, makeResult } from './helpers';
import { derbyProgressLabel } from '../ui/uiState';
import domSource from '../ui/dom.ts?raw';
import gameSource from '../game.ts?raw';

describe('O-5: Endless runs never use Derby casts', () => {
  it('returns null and leaves derby state untouched for an endless result', () => {
    const s = freshSave();
    enterDerbyState(s);
    const out = applyDerbyDive(
      s,
      makeResult({ endless: true, pearlsCollected: 500, catches: [catchOf('lagoon_tang')] })
    );
    expect(out).toBeNull();
    expect(s.derby.castsUsed).toBe(0);
    expect(s.derby.score).toBe(0);
    expect(s.derby.active).toBe(true);
  });

  it('an endless dive between normal casts does not shift the cast count or final score', () => {
    const s = freshSave();
    enterDerbyState(s);
    const dive = makeResult({ pearlsCollected: 30 });
    for (let i = 0; i < DERBY_CASTS - 1; i++) applyDerbyDive(s, dive);
    expect(applyDerbyDive(s, makeResult({ endless: true, pearlsCollected: 999 }))).toBeNull();
    expect(s.derby.castsUsed).toBe(DERBY_CASTS - 1);
    expect(s.derby.active).toBe(true);
    const last = applyDerbyDive(s, dive);
    expect(last?.finished).toBe(true);
    expect(s.derby.score).toBe(DERBY_CASTS * 30);
  });

  it('a normal (non-endless) result still scores while the derby is active', () => {
    const s = freshSave();
    enterDerbyState(s);
    const out = applyDerbyDive(s, makeResult({ endless: false, pearlsCollected: 25 }));
    expect(out?.scored).toBe(25);
    expect(s.derby.castsUsed).toBe(1);
  });
});

describe('O-5: Endless thermal updraft is speed-only', () => {
  it('does not raise an Endless line (even one below its cap) and shows the speed-only text', () => {
    const scene = new DiveScene(() => {});
    scene.resize(390, 844);
    scene.start('shallow', freshSave(), { ...DEFAULT_DIVE_MODIFIERS, endless: true });
    const e = scene as unknown as {
      phase: string;
      maxLineDepth: number;
      updraftTimer: number;
      particles: Array<{ kind: string; text?: string }>;
      consumePool(p: { id: number; kind: string; x: number; y: number; radius: number; phase: number }): void;
    };
    e.phase = 'descending';
    e.maxLineDepth = 300;
    e.consumePool({ id: 1, kind: 'thermal_updraft', x: 195, y: 200, radius: 36, phase: 0 });
    expect(e.maxLineDepth).toBe(300);
    expect(e.updraftTimer).toBeGreaterThan(0);
    const texts = e.particles.filter((p) => p.kind === 'text').map((p) => p.text ?? '');
    expect(texts).toContain('Updraft surge! Speed boost');
  });
});

describe('first-dive coaching decisions', () => {
  it('derives the dive count defensively from existing counters', () => {
    expect(getFinishedDiveCount({ divesCompleted: 2, divesLost: 1 })).toBe(3);
    expect(getFinishedDiveCount({})).toBe(0);
    expect(getFinishedDiveCount({ divesCompleted: NaN, divesLost: -4 })).toBe(0);
    expect(getFinishedDiveCount(freshSave())).toBe(0);
  });

  it('shows the dive hint for exactly the first 3 dives, counting snapped dives', () => {
    expect(COACH_HINT_DIVES).toBe(3);
    expect(shouldShowDiveHint({ divesCompleted: 0, divesLost: 0 })).toBe(true);
    expect(shouldShowDiveHint({ divesCompleted: 1, divesLost: 1 })).toBe(true);
    expect(shouldShowDiveHint({ divesCompleted: 2, divesLost: 1 })).toBe(false);
    expect(shouldShowDiveHint({ divesCompleted: 0, divesLost: 3 })).toBe(false);
  });

  it('shows the empty-haul tip only for a surfaced, empty, non-endless dive in the first 5', () => {
    expect(COACH_EMPTY_TIP_DIVES).toBe(5);
    const empty = makeResult();
    expect(shouldShowEmptyHaulTip({ divesCompleted: 1, divesLost: 0 }, empty)).toBe(true);
    expect(shouldShowEmptyHaulTip({ divesCompleted: 5, divesLost: 0 }, empty)).toBe(true);
    expect(shouldShowEmptyHaulTip({ divesCompleted: 4, divesLost: 2 }, empty)).toBe(false);
    expect(shouldShowEmptyHaulTip({ divesCompleted: 2, divesLost: 0 }, makeResult({ catches: [catchOf('lagoon_tang')] }))).toBe(false);
    expect(shouldShowEmptyHaulTip({ divesCompleted: 2, divesLost: 0 }, makeResult({ snapped: true }))).toBe(false);
    expect(shouldShowEmptyHaulTip({ divesCompleted: 2, divesLost: 0 }, makeResult({ endless: true }))).toBe(false);
  });

  it('pulses Reel only during coached descent near the line limit', () => {
    expect(shouldPulseReelButton(true, 'descending', 28, 30)).toBe(true);
    expect(shouldPulseReelButton(true, 'descending', 30, 30)).toBe(true);
    expect(shouldPulseReelButton(true, 'descending', 10, 30)).toBe(false);
    expect(shouldPulseReelButton(true, 'reeling', 30, 30)).toBe(false);
    expect(shouldPulseReelButton(false, 'descending', 30, 30)).toBe(false);
    expect(shouldPulseReelButton(true, 'descending', 5, 0)).toBe(false);
  });
});

describe('Derby progress', () => {
  it('reports the next tier and remaining points between thresholds', () => {
    const [bronze, silver, gold] = DERBY_TIERS;
    const p0 = getDerbyProgress(0);
    expect(p0.reached).toBeNull();
    expect(p0.next?.name).toBe('Bronze');
    expect(p0.remaining).toBe(bronze.threshold);
    expect(p0.fillFraction).toBe(0);

    const p1 = getDerbyProgress(bronze.threshold + 5);
    expect(p1.reached?.name).toBe('Bronze');
    expect(p1.next?.name).toBe('Silver');
    expect(p1.remaining).toBe(silver.threshold - bronze.threshold - 5);

    const pGold = getDerbyProgress(gold.threshold + 100);
    expect(pGold.reached?.name).toBe('Gold');
    expect(pGold.next).toBeNull();
    expect(pGold.remaining).toBe(0);
    expect(pGold.fillFraction).toBe(1);
  });

  it('places tick marks proportionally and tolerates junk input', () => {
    const p = getDerbyProgress(NaN);
    expect(p.score).toBe(0);
    expect(p.ticks).toHaveLength(3);
    expect(p.ticks[2].at).toBe(1);
    expect(p.ticks[0].at).toBeCloseTo(DERBY_TIERS[0].threshold / DERBY_TIERS[2].threshold);
    expect(getDerbyProgress(DERBY_TIERS[1].threshold / 2).fillFraction).toBeCloseTo(
      DERBY_TIERS[1].threshold / 2 / DERBY_TIERS[2].threshold
    );
  });
});

describe('lure shelf grouping', () => {
  it('splits owned lures into ready and rank-locked by skill rank', () => {
    const low = LURE_LIST.find((l) => l.requiredRank <= 1)!;
    const high = LURE_LIST.find((l) => l.requiredRank >= 3)!;
    const g0 = groupLuresByReadiness([low.id, high.id], 1);
    expect(g0.ready).toEqual([low.id]);
    expect(g0.locked).toEqual([{ id: high.id, requiredRank: high.requiredRank }]);
    const g1 = groupLuresByReadiness([low.id, high.id], high.requiredRank);
    expect(g1.ready).toEqual([low.id, high.id]);
    expect(g1.locked).toEqual([]);
    expect(groupLuresByReadiness([], 0)).toEqual({ ready: [], locked: [] });
  });
});

describe('source contracts for cast-time messaging', () => {
  it('queues "Last <lure> used" through queueToast when the final unit is spent', () => {
    expect(gameSource).toContain('this.queueToast(`Last ${lure.name} used`);');
    expect(gameSource).not.toMatch(/ui\.showToast\(`Last /);
  });

  it('Cast sheet notes Endless excludes Derby, locked lures are disabled optgroup options, and Derby entry confirms', () => {
    expect(domSource).toContain("Endless runs don't use Derby casts");
    expect(domSource).toContain('<optgroup label="Ready">');
    expect(domSource).toContain('Unlocks at ${name}');
    expect(domSource).toContain("action: 'derby'");
    expect(domSource).toContain('Enter this week\'s Derby?');
  });
});

it('only offers medal targets while the Derby is active', () => {
  const [bronze, silver, gold] = DERBY_TIERS;
  const progress = getDerbyProgress(silver.threshold - 1);
  expect(derbyProgressLabel(progress, true)).toBe(`1 pt to ${silver.name}`);
  expect(derbyProgressLabel(progress, false)).toBe(`Final score ${progress.score} · ${bronze.name}`);
  expect(derbyProgressLabel(getDerbyProgress(0), false)).toBe('Final score 0 · No medal');
  expect(derbyProgressLabel(getDerbyProgress(gold.threshold), false)).toContain(gold.name);
});
