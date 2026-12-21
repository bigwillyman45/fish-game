import { describe, expect, it, vi } from 'vitest';

// Pin the moon and festival to a neutral "no effect" state so legacy modifier maths stays date-independent.
vi.mock('../data/ocean', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../data/ocean')>();
  return {
    ...actual,
    getMoonPhase: () => ({ ...actual.MOON_MAP.waxing_crescent, pearlMult: 1 }),
    getOceanWeather: () => ({ ...actual.WEATHER_MAP.sunburst, xpMult: 1 }),
    getWeekFestival: () => ({ ...actual.FESTIVALS[0], id: 'none' as never })
  };
});

import { RARITY_META, ZONES } from '../data/catalog';
import {
  DAILY_QUEST_LIST,
  DEFAULT_DIVE_MODIFIERS,
  DERBY_CASTS,
  JUNK_ITEMS,
  SKILL_RANKS,
  ZONE_SKILL_FLOOR,
  applyLuckShift,
  buildDiveModifiers,
  createDailyState,
  ensureDerbyWeek,
  getBaseEffectiveSkill,
  getDateKey,
  getDerbyDiveScore,
  getDerbyTier,
  getJunkChance,
  getNamedRareChance,
  getRankForSkill,
  getRodSkillBonus,
  getSkillCap,
  getSkillGainForCatch,
  getTrainSkillState,
  getWeekKey,
  getZoneMastery,
  pickDailyQuestId,
  rollJunk
} from '../data/fishing';
import { catchOf, freshSave, makeResult } from './helpers';

describe('skill ranks', () => {
  it('exposes the ladder caps', () => {
    expect(SKILL_RANKS.map((r) => r.cap)).toEqual([75, 150, 225, 300, 375, 450, 525]);
    expect(getSkillCap(0)).toBe(75);
    expect(getSkillCap(4)).toBe(375);
    expect(getSkillCap(5)).toBe(450);
    expect(getSkillCap(99)).toBe(525);
    expect(getRankForSkill(1)).toBe(0);
    expect(getRankForSkill(75)).toBe(0);
    expect(getRankForSkill(76)).toBe(1);
    expect(getRankForSkill(226)).toBe(3);
    expect(getRankForSkill(301)).toBe(4);
    expect(getRankForSkill(376)).toBe(5);
  });

  it('matches zone skill floors with the catalog', () => {
    for (const z of ZONES) expect(z.requiredSkill).toBe(ZONE_SKILL_FLOOR[z.id]);
  });

  it('rod bonus follows level thresholds', () => {
    expect([1, 5, 6, 14, 15, 29, 30, 44, 45].map(getRodSkillBonus)).toEqual([0, 0, 5, 5, 10, 10, 15, 15, 20]);
  });

  it('skill gain per rarity', () => {
    expect(getSkillGainForCatch('common')).toBe(1);
    expect(getSkillGainForCatch('uncommon')).toBe(1);
    expect(getSkillGainForCatch('rare')).toBe(2);
    expect(getSkillGainForCatch('mythic')).toBe(3);
  });
});

describe('getTrainSkillState', () => {
  const base = { anglerSkill: 75, skillRank: 0, level: 8, pearls: 120 };
  it('requires a full cap, level and pearls', () => {
    expect(getTrainSkillState(base).canTrain).toBe(true);
    expect(getTrainSkillState({ ...base, anglerSkill: 74 })).toMatchObject({ canTrain: false, atCap: false });
    expect(getTrainSkillState({ ...base, level: 7 }).reason).toBe('Lv 8 req');
    expect(getTrainSkillState({ ...base, pearls: 119 }).reason).toBe('Need 120 pearls');
  });
  it('Artisan can train Master at level 45 with 1800 pearls', () => {
    const s = getTrainSkillState({ anglerSkill: 300, skillRank: 3, level: 45, pearls: 1800 });
    expect(s.next?.name).toBe('Master');
    expect(s.canTrain).toBe(true);
    expect(getTrainSkillState({ anglerSkill: 300, skillRank: 3, level: 44, pearls: 1800 }).reason).toBe('Lv 45 req');
    expect(getTrainSkillState({ anglerSkill: 299, skillRank: 3, level: 60, pearls: 9999 }).canTrain).toBe(false);
  });
  it('Master can train Grandmaster at level 55 with 3400 pearls', () => {
    const s = getTrainSkillState({ anglerSkill: 375, skillRank: 4, level: 55, pearls: 3400 });
    expect(s.next).toEqual({ rank: 5, name: 'Grandmaster', cap: 450, cost: 3400, requiredLevel: 55 });
    expect(s.canTrain).toBe(true);
    expect(getTrainSkillState({ anglerSkill: 375, skillRank: 4, level: 54, pearls: 3400 }).reason).toBe('Lv 55 req');
    expect(getTrainSkillState({ anglerSkill: 374, skillRank: 4, level: 60, pearls: 9999 }).canTrain).toBe(false);
    expect(getTrainSkillState({ anglerSkill: 375, skillRank: 4, level: 55, pearls: 3399 }).reason).toBe('Need 3400 pearls');
  });
  it('has nothing to train at Celestial', () => {
    const s = getTrainSkillState({ anglerSkill: 525, skillRank: 6, level: 60, pearls: 9999 });
    expect(s.next).toBeNull();
    expect(s.canTrain).toBe(false);
  });
});

describe('mastery and luck', () => {
  it('computes zone mastery with a cap of 5', () => {
    expect(getZoneMastery(10, 75)).toBe(0);
    expect(getZoneMastery(99, 75)).toBe(0);
    expect(getZoneMastery(100, 75)).toBe(1);
    expect(getZoneMastery(1000, 75)).toBe(5);
  });

  it('shifts rarity weights within bounds', () => {
    const w = {
      common: RARITY_META.common.weight,
      uncommon: RARITY_META.uncommon.weight,
      rare: RARITY_META.rare.weight,
      mythic: RARITY_META.mythic.weight
    };
    expect(applyLuckShift(w, 0)).toEqual(w);
    const s = applyLuckShift(w, 3);
    expect(s.common).toBe(w.common - 12);
    expect(s.uncommon).toBeCloseTo(w.uncommon + 4.5);
    expect(s.rare).toBeCloseTo(w.rare + 4.8);
    expect(s.mythic).toBeCloseTo(w.mythic + 1.5);
    expect(applyLuckShift(w, 100).common).toBe(8);
    expect(applyLuckShift(w, -4)).toEqual(w);
    expect(w.common).toBe(RARITY_META.common.weight); // input not mutated
  });

  it('junk and named rare chances', () => {
    expect(getJunkChance(0)).toBeCloseTo(0.08);
    expect(getJunkChance(5)).toBeCloseTo(0.03);
    expect(getJunkChance(50)).toBeGreaterThanOrEqual(0.02);
    expect(getNamedRareChance(0)).toBeCloseTo(0.01);
    expect(getNamedRareChance(5)).toBeCloseTo(0.03);
    expect(getNamedRareChance(100)).toBeLessThanOrEqual(0.03);
  });

  it('rollJunk stays inside the table', () => {
    expect(rollJunk(() => 0)).toBe(JUNK_ITEMS[0]);
    expect(rollJunk(() => 0.9999)).toBe(JUNK_ITEMS[JUNK_ITEMS.length - 1]);
  });
});

describe('dive modifiers', () => {
  it('defaults without a lure or bobber', () => {
    const s = freshSave();
    const m = buildDiveModifiers(s);
    expect(m).toEqual({ ...DEFAULT_DIVE_MODIFIERS, effectiveSkill: getBaseEffectiveSkill(s) });
    expect(m).toMatchObject({
      steadyCooldownMult: 1,
      steadyDurationBonus: 0,
      bossChanceBonus: 0,
      sizeBonus: 0,
      xpMult: 1
    });
  });

  it('folds in lures', () => {
    const s = freshSave();
    s.lures.glimmer = 1;
    s.selectedLure = 'glimmer';
    expect(buildDiveModifiers(s).effectiveSkill).toBe(getBaseEffectiveSkill(s) + 15);
    s.selectedLure = 'siren';
    s.lures.siren = 1;
    expect(buildDiveModifiers(s).luckLevels).toBe(2);
    s.selectedLure = 'deep';
    s.lures.deep = 1;
    expect(buildDiveModifiers(s).depthBonusMeters).toBe(8);
    s.selectedLure = 'pearl';
    s.lures.pearl = 1;
    expect(buildDiveModifiers(s).pearlMult).toBeCloseTo(1.25);
  });

  it('ignores a selected lure with none left', () => {
    const s = freshSave();
    s.selectedLure = 'glimmer';
    expect(buildDiveModifiers(s).effectiveSkill).toBe(getBaseEffectiveSkill(s));
  });

  it('folds in owned bobbers only', () => {
    const s = freshSave();
    s.equippedBobber = 'pearl';
    expect(buildDiveModifiers(s).pearlRadiusMult).toBe(1);
    s.ownedBobbers.push('pearl', 'lantern', 'shield', 'salvager', 'champion');
    expect(buildDiveModifiers(s).pearlRadiusMult).toBe(1.7);
    s.equippedBobber = 'lantern';
    expect(buildDiveModifiers(s).hazardRadiusMult).toBe(0.8);
    s.equippedBobber = 'shield';
    expect(buildDiveModifiers(s).shieldBonus).toBe(1);
    s.equippedBobber = 'salvager';
    expect(buildDiveModifiers(s).junkPearlMult).toBe(2);
    s.equippedBobber = 'champion';
    expect(buildDiveModifiers(s).pearlMult).toBeCloseTo(1.1);
  });
});

describe('dock daily', () => {
  it('is deterministic per date key and covers the quest list', () => {
    expect(pickDailyQuestId('2026-03-01')).toBe(pickDailyQuestId('2026-03-01'));
    expect(createDailyState('2026-03-01')).toEqual(createDailyState('2026-03-01'));
    const seen = new Set<string>();
    for (let d = 1; d <= 28; d++) seen.add(pickDailyQuestId(`2026-02-${String(d).padStart(2, '0')}`));
    for (const q of DAILY_QUEST_LIST) expect(seen.has(q.id)).toBe(true);
  });

  it('formats local date keys', () => {
    expect(getDateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('weekly derby', () => {
  it('uses Monday as the week key', () => {
    expect(getWeekKey(new Date(2026, 5, 15))).toBe('2026-06-15'); // Monday
    expect(getWeekKey(new Date(2026, 5, 21))).toBe('2026-06-15'); // Sunday
    expect(getWeekKey(new Date(2026, 5, 22))).toBe('2026-06-22');
  });

  it('rolls over keeping the best score', () => {
    const prev = { weekKey: '2026-06-15', active: true, castsUsed: 6, score: 200, bestScore: 380, rewardTier: 0, rewarded: false };
    expect(ensureDerbyWeek(prev, '2026-06-15')).toEqual(prev);
    const next = ensureDerbyWeek(prev, '2026-06-22');
    expect(next).toMatchObject({ weekKey: '2026-06-22', active: false, castsUsed: 0, score: 0, bestScore: 380 });
  });

  it('assigns tiers by score', () => {
    expect(DERBY_CASTS).toBe(10);
    expect([0, 119, 120, 259, 260, 449, 450, 9999].map(getDerbyTier)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });

  it('scores a dive', () => {
    const r = makeResult({
      pearlsCollected: 10,
      bonusPearls: 5,
      catches: [catchOf('tangerine_clown'), catchOf('lagoon_tang')],
      junkCatches: ['rusty_boot']
    });
    expect(getDerbyDiveScore(r)).toBe(10 + 5 + 40 + 10);
  });
});
