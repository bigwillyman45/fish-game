import { describe, expect, it } from 'vitest';
import { getFishFeedBlock, getFishFeedBlockMessage } from '../gameLogic';
import { evaluateTankSynergies, getNextSynergyHint } from '../data/ecosystem';
import { createDefaultSave } from '../storage';
import {
  clampProgress,
  feedButtonLabel,
  getSheetPearlKey,
  pearlAffordabilityTier,
  pickSmallestGapIndex,
  summarizeSynergies
} from '../ui/uiState';
import type { FishInstance, SaveState } from '../types';

let seq = 0;
function fish(speciesId: string, hunger = 80, xp = 0): FishInstance {
  seq += 1;
  return { uid: `p1_${seq}`, speciesId, sizeFactor: 1, caughtAt: 0, hunger, xp };
}

function bareSave(): SaveState {
  const s = createDefaultSave();
  s.tankFish = [];
  s.storedFish = [];
  s.ownedDecor = [];
  s.activeDecor = [];
  s.ownedCompanions = [];
  s.activeCompanions = [];
  s.activeTheme = 'lagoon';
  s.expeditions = [];
  s.tankWings = {};
  return s;
}

describe('O-8: open-sheet pearl key', () => {
  const costs = [25, 60, 120, 400];

  it('tier is the highest threshold currently affordable', () => {
    expect(pearlAffordabilityTier(0, costs)).toBe(0);
    expect(pearlAffordabilityTier(24, costs)).toBe(0);
    expect(pearlAffordabilityTier(25, costs)).toBe(25);
    expect(pearlAffordabilityTier(119, costs)).toBe(60);
    expect(pearlAffordabilityTier(9999, costs)).toBe(400);
  });

  it('stays identical across pearl ticks that cross no price threshold', () => {
    const keys = [61, 70, 85, 99, 119].map((p) => getSheetPearlKey('shop', p, costs));
    expect(new Set(keys).size).toBe(1);
  });

  it('changes when a price threshold is crossed upward or downward', () => {
    const below = getSheetPearlKey('shop', 119, costs);
    const above = getSheetPearlKey('shop', 120, costs);
    expect(above).not.toBe(below);
    expect(getSheetPearlKey('shop', 119, costs)).toBe(below);
  });

  it('never keys the haul sheet, so ticking pearls cannot rebuild it', () => {
    const keys = [0, 50, 500, 100000].map((p) => getSheetPearlKey('haul', p, costs));
    expect(keys.every((k) => k === undefined)).toBe(true);
    expect(getSheetPearlKey(null, 500, costs)).toBeUndefined();
    expect(getSheetPearlKey('roster', 500, costs)).toBeUndefined();
  });

  it('keys the price-bearing sheets', () => {
    for (const sheet of ['shop', 'dive_select', 'guide', 'customize'] as const) {
      expect(getSheetPearlKey(sheet, 130, costs)).toBe(120);
    }
  });
});

describe('Feed fab accessibility label', () => {
  it('includes the hungry count when fish are hungry', () => {
    expect(feedButtonLabel(2)).toBe('Feed fish, 2 hungry');
    expect(feedButtonLabel(1)).toBe('Feed fish, 1 hungry');
  });

  it('omits the count when nobody is hungry', () => {
    expect(feedButtonLabel(0)).toBe('Feed fish');
  });

  it('can append the remaining food', () => {
    expect(feedButtonLabel(2, 3)).toBe('Feed fish, 2 hungry. 3 food left');
  });
});

describe('daily progress display clamp', () => {
  it('never shows more than the target', () => {
    expect(clampProgress(999, 25)).toBe(25);
    expect(clampProgress(10, 25)).toBe(10);
    expect(clampProgress(-4, 25)).toBe(0);
  });
});

describe('compact ecosystem card helpers', () => {
  it('summarises a bare tank as 0/6 with no all-active flag', () => {
    const summary = summarizeSynergies(evaluateTankSynergies(bareSave()));
    expect(summary.totalCount).toBe(6);
    expect(summary.activeCount).toBe(0);
    expect(summary.allActive).toBe(false);
    expect(summary.label).toBe('0/6 synergies active');
  });

  it('flags full harmony when every entry is active and the hint disappears', () => {
    const s = bareSave();
    s.activeTheme = 'emerald';
    s.tankFish = [fish('tangerine_clown', 80, 72), fish('tangerine_clown', 80, 72), fish('leafy_ray'), fish('sage_dragon', 80, 72)];
    s.activeDecor = ['kelp_left', 'coral_fan_pink'];
    const evaluation = evaluateTankSynergies(s);
    const summary = summarizeSynergies(evaluation);
    expect(summary.allActive).toBe(true);
    expect(summary.label).toBe('6/6 synergies active');
    expect(pickSmallestGapIndex(evaluation.entries)).toBe(-1);
    expect(getNextSynergyHint(s)).toBeNull();
  });

  it('picks the unmet synergy with the smallest remaining gap, first on ties', () => {
    const entries = [
      { active: true, progress: 3, target: 3 },
      { active: false, progress: 0, target: 3 },
      { active: false, progress: 2, target: 3 },
      { active: false, progress: 2, target: 3 }
    ];
    expect(pickSmallestGapIndex(entries)).toBe(2);
    expect(pickSmallestGapIndex([{ active: true, progress: 1, target: 1 }])).toBe(-1);
  });

  it('agrees with the live evaluation on a partial tank', () => {
    const s = bareSave();
    s.tankFish = [fish('tangerine_clown', 80, 72)];
    const evaluation = evaluateTankSynergies(s);
    const idx = pickSmallestGapIndex(evaluation.entries);
    const gaps = evaluation.entries.filter((e) => !e.active).map((e) => e.target - e.progress);
    expect(idx).toBeGreaterThanOrEqual(0);
    const chosen = evaluation.entries[idx];
    expect(chosen.active).toBe(false);
    expect(chosen.target - chosen.progress).toBe(Math.min(...gaps));
    expect(getNextSynergyHint(s)).not.toBeNull();
  });
});

describe('feeding a specific fish', () => {
  function feedSave() {
    const s = bareSave();
    s.food = 3;
    const swimming = fish('tangerine_clown', 10);
    const stored = fish('tangerine_clown');
    const scouting = fish('tangerine_clown');
    const elsewhere = fish('tangerine_clown');
    s.tankFish = [swimming];
    s.storedFish = [stored, scouting];
    s.expeditions = [{ id: 'e1', routeId: 'shallow_scout' as never, fishUid: scouting.uid, startedAt: 0, endsAt: 1 }];
    s.tankWings = { sanctuary: { fish: [elsewhere], activeTheme: 'sunset', activeDecor: [], decorLayout: {} } };
    return { s, swimming, stored, scouting, elsewhere };
  }

  it('allows a swimming fish while food remains', () => {
    const { s, swimming } = feedSave();
    expect(getFishFeedBlock(s, swimming.uid)).toBeNull();
  });

  it('refuses with no_food when the pantry is empty', () => {
    const { s, swimming } = feedSave();
    s.food = 0;
    expect(getFishFeedBlock(s, swimming.uid)).toBe('no_food');
    expect(getFishFeedBlockMessage('no_food', 'Clown')).toMatch(/Shop/);
  });

  it('refuses stored, scouting, other-wing and unknown fish', () => {
    const { s, stored, scouting, elsewhere } = feedSave();
    expect(getFishFeedBlock(s, stored.uid)).toBe('stored');
    expect(getFishFeedBlock(s, scouting.uid)).toBe('on_expedition');
    expect(getFishFeedBlock(s, elsewhere.uid)).toBe('other_wing');
    expect(getFishFeedBlock(s, 'nope')).toBe('missing');
  });

  it('gives each refusal its own message that names the fish', () => {
    const blocks = ['on_expedition', 'stored', 'other_wing'] as const;
    const messages = blocks.map((b) => getFishFeedBlockMessage(b, 'Bubbles'));
    expect(new Set(messages).size).toBe(3);
    for (const m of messages) expect(m).toContain('Bubbles');
  });
});
