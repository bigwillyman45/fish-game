import { describe, expect, it } from 'vitest';
import { DERBY_CASTS, createDailyState } from '../data/fishing';
import {
  DECOR_COOLDOWN_SEC,
  applyDerbyDive,
  applySkillUps,
  canClaimDaily,
  canClaimDerby,
  canEnterDerby,
  claimDailyReward,
  claimDerbyReward,
  countDiscoveredSpecies,
  dailyProgressDelta,
  enterDerbyState,
  getClamPearlValue,
  getDecorEffect,
  recordLandedCatches,
  refreshDaily,
  refreshDerby,
  salvageJunk,
  unlockAchievements,
  updateDailyProgress
} from '../gameLogic';
import { catchOf, freshSave, makeResult } from './helpers';

describe('applySkillUps', () => {
  it('adds skill by rarity and clamps to the rank cap', () => {
    const s = freshSave();
    s.anglerSkill = 70;
    const r = applySkillUps(s, ['tangerine_clown', 'prism_betta', 'aurora_dragon']);
    // common +1, rare/mythic capped at 75
    expect(s.anglerSkill).toBe(75);
    expect(r.gained).toBe(5);
    expect(r.atCap).toBe(true);
    expect(r.blocked).toBe(true);
    expect(r.nextRankName).toBe('Journeyman');
  });

  it('does not exceed the cap and reports nothing gained at cap', () => {
    const s = freshSave();
    s.anglerSkill = 75;
    const r = applySkillUps(s, ['tangerine_clown']);
    expect(r.gained).toBe(0);
    expect(s.anglerSkill).toBe(75);
  });

  it('counts named rares as mythic (+3)', () => {
    const s = freshSave();
    expect(applySkillUps(s, ['old_barnaby']).gained).toBe(3);
  });
});

describe('salvageJunk', () => {
  it('pays out scaled pearls and records counts', () => {
    const s = freshSave();
    const before = s.pearls;
    const r = salvageJunk(s, ['rusty_boot', 'message_bottle', 'unknown'], 2);
    expect(r.count).toBe(2);
    expect(r.pearls).toBe(2 * 2 + 12 * 2);
    expect(s.pearls).toBe(before + r.pearls);
    expect(s.junkCaught).toEqual({ rusty_boot: 1, message_bottle: 1 });
    expect(s.stats.junkLanded).toBe(2);
  });

  it('is a no-op for undefined', () => {
    const s = freshSave();
    expect(salvageJunk(s, undefined, 1)).toEqual({ pearls: 0, count: 0 });
  });
});

describe('countDiscoveredSpecies', () => {
  it('does not count named rares', () => {
    const s = freshSave();
    s.discoveries = {};
    expect(countDiscoveredSpecies(s.discoveries)).toBe(0);
    recordLandedCatches(s, makeResult({ catches: [catchOf('lagoon_tang'), catchOf('cloud_puffer'), catchOf('old_barnaby')] }), 1);
    expect(Object.keys(s.discoveries)).toHaveLength(3);
    expect(countDiscoveredSpecies(s.discoveries)).toBe(2);
  });
});

describe('recordLandedCatches', () => {
  it('updates discoveries, stats and named rares', () => {
    const s = freshSave();
    recordLandedCatches(
      s,
      makeResult({ pearlsCollected: 7, bonusPearls: 3, catches: [catchOf('lagoon_tang'), catchOf('old_barnaby')] }),
      99
    );
    expect(s.discoveries['lagoon_tang'].count).toBe(1);
    expect(s.stats.fishLanded).toBe(2);
    expect(s.stats.mythicsLanded).toBe(1);
    expect(s.stats.divePearls).toBe(10);
    expect(s.namedRares['old_barnaby']).toEqual({ count: 1, firstAt: 99 });
    recordLandedCatches(s, makeResult({ catches: [catchOf('old_barnaby')] }), 200);
    expect(s.namedRares['old_barnaby'].count).toBe(2);
    expect(s.namedRares['old_barnaby'].firstAt).toBe(99);
  });
});

describe('daily', () => {
  it('computes progress deltas per quest and ignores snaps', () => {
    const r = makeResult({
      pearlsCollected: 20,
      bonusPearls: 5,
      catches: [catchOf('tangerine_clown'), catchOf('prism_betta'), catchOf('lagoon_tang')]
    });
    expect(dailyProgressDelta('land_fish_3', r)).toBe(3);
    expect(dailyProgressDelta('land_fish_6', r)).toBe(3);
    expect(dailyProgressDelta('land_rare_1', r)).toBe(1);
    expect(dailyProgressDelta('collect_pearls_25', r)).toBe(25);
    expect(dailyProgressDelta('land_fish_3', { ...r, snapped: true })).toBe(0);
  });

  it('updates progress, caps at target and claims once', () => {
    const s = freshSave();
    s.daily = { ...createDailyState('2026-01-01'), questId: 'land_fish_3' };
    expect(updateDailyProgress(s, makeResult({ catches: [catchOf('lagoon_tang'), catchOf('lagoon_tang')] }))).toBe(false);
    expect(canClaimDaily(s)).toBe(false);
    expect(updateDailyProgress(s, makeResult({ catches: [catchOf('lagoon_tang'), catchOf('lagoon_tang')] }))).toBe(true);
    expect(s.daily.progress).toBe(3);
    expect(canClaimDaily(s)).toBe(true);
    const pearls = s.pearls;
    const bait = s.bait;
    expect(claimDailyReward(s)).toBe(true);
    expect(s.pearls).toBe(pearls + 25);
    expect(s.bait).toBe(bait + 2);
    expect(claimDailyReward(s)).toBe(false);
  });

  it('grants lure rewards and resets on a new date', () => {
    const s = freshSave();
    s.daily = { ...createDailyState('2026-01-01'), questId: 'land_rare_1', progress: 1 };
    expect(claimDailyReward(s)).toBe(true);
    expect(s.lures.glimmer).toBe(1);
    expect(refreshDaily(s, '2026-01-01')).toBe(false);
    expect(refreshDaily(s, '2026-01-02')).toBe(true);
    expect(s.daily.dateKey).toBe('2026-01-02');
    expect(s.daily.claimed).toBe(false);
  });
});

describe('derby', () => {
  it('enters once, scores casts and finalises on the last cast', () => {
    const s = freshSave();
    expect(applyDerbyDive(s, makeResult())).toBeNull();
    expect(enterDerbyState(s)).toBe(true);
    expect(enterDerbyState(s)).toBe(false);
    const dive = makeResult({ pearlsCollected: 40, bonusPearls: 5, catches: [catchOf('lagoon_tang'), catchOf('lagoon_tang')] });
    let last = null;
    for (let i = 0; i < DERBY_CASTS; i++) last = applyDerbyDive(s, dive);
    expect(last?.finished).toBe(true);
    expect(s.derby.active).toBe(false);
    expect(s.derby.castsUsed).toBe(DERBY_CASTS);
    expect(s.derby.score).toBe(DERBY_CASTS * 85);
    expect(s.derby.bestScore).toBe(850);
    expect(s.derby.rewardTier).toBe(3);
    expect(canEnterDerby(s)).toBe(false);
    expect(canClaimDerby(s)).toBe(true);
    const pearls = s.pearls;
    expect(claimDerbyReward(s)).toBe(true);
    expect(s.pearls).toBe(pearls + 300);
    expect(claimDerbyReward(s)).toBe(false);
  });

  it('marks tier-less results as nothing to claim and resets weekly', () => {
    const s = freshSave();
    enterDerbyState(s);
    for (let i = 0; i < DERBY_CASTS; i++) applyDerbyDive(s, makeResult({ snapped: true }));
    expect(s.derby.rewardTier).toBe(0);
    expect(canClaimDerby(s)).toBe(false);
    expect(refreshDerby(s, s.derby.weekKey)).toBe(false);
    expect(refreshDerby(s, '2099-01-05')).toBe(true);
    expect(s.derby.castsUsed).toBe(0);
    expect(canEnterDerby(s)).toBe(true);
  });
});

describe('unlockAchievements', () => {
  it('unlocks once, grants pearls and bobbers', () => {
    const s = freshSave();
    s.stats.fishLanded = 1;
    s.stats.mythicsLanded = 1;
    const pearls = s.pearls;
    const first = unlockAchievements(s, 123);
    expect(first.map((a) => a.id).sort()).toEqual(['first_catch', 'mythic_hunter']);
    expect(s.achievements['first_catch']).toBe(123);
    expect(s.pearls).toBe(pearls + 15);
    expect(s.ownedBobbers).toContain('shield');
    expect(unlockAchievements(s, 456)).toEqual([]);
  });
});

describe('decor helpers', () => {
  it('maps kinds to effects and cooldowns', () => {
    expect(getDecorEffect('pearl_clam')).toBe('pearl');
    expect(getDecorEffect('anemone')).toBe('bloom');
    expect(getDecorEffect('volcano')).toBe('bubbles');
    expect(getDecorEffect('ruins')).toBe('sparkle');
    expect(getDecorEffect('shell')).toBe('tune');
    expect(getDecorEffect('carousel')).toBe('bloom');
    expect(DECOR_COOLDOWN_SEC).toEqual({ tune: 20, pearl: 45, bloom: 60, bubbles: 15, sparkle: 15 });
  });

  it('clamps clam pearl value', () => {
    expect(getClamPearlValue(0)).toBe(4);
    expect(getClamPearlValue(100)).toBe(25);
    expect(getClamPearlValue(10000)).toBe(40);
  });
});
