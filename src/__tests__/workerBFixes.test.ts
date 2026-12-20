import { describe, expect, it } from 'vitest';
import { MAX_BAIT_STOCK, MAX_FOOD_STOCK, SUPPLY_MAP } from '../data/catalog';
import { getWeekKey } from '../data/fishing';
import {
  getEffectiveLineDepth,
  getSupplyPurchaseBlock,
  type SupplyPurchaseBlock
} from '../gameLogic';
import { migrateSave } from '../storage';
import { freshSave } from './helpers';

/** Local noon on 2026-12-20: Sunburst weather (no depth bonus) with no depth festival. */
const CALM_DATE = new Date(2026, 11, 20, 12, 0, 0);

describe('Shop supply purchases at full stock (worker-b B-01)', () => {
  const worms = SUPPLY_MAP.worms_small;
  const flakes = SUPPLY_MAP.food_small;
  const tonic = SUPPLY_MAP.stamina_tonic;

  it('blocks bait supplies when bait is already at the stock cap', () => {
    const s = freshSave();
    s.level = 12;
    s.pearls = 500;
    s.bait = MAX_BAIT_STOCK;
    expect(getSupplyPurchaseBlock(s, worms)).toBe('bait_full');
    expect(getSupplyPurchaseBlock(s, SUPPLY_MAP.worms_pack)).toBe('bait_full');
    // one worm below the cap is a legitimate purchase
    s.bait = MAX_BAIT_STOCK - 1;
    expect(getSupplyPurchaseBlock(s, worms)).toBeNull();
  });

  it('blocks food supplies when food is already at the stock cap', () => {
    const s = freshSave();
    s.level = 12;
    s.pearls = 500;
    s.food = MAX_FOOD_STOCK;
    expect(getSupplyPurchaseBlock(s, flakes)).toBe('food_full');
    expect(getSupplyPurchaseBlock(s, SUPPLY_MAP.food_pack)).toBe('food_full');
    s.food = MAX_FOOD_STOCK - 1;
    expect(getSupplyPurchaseBlock(s, flakes)).toBeNull();
  });

  it('blocks stamina tonics at full stamina and keeps the existing level/pearls gates', () => {
    const s = freshSave();
    s.level = 12;
    s.pearls = 500;
    s.upgrades.stamina = 2; // max stamina = 5
    s.stamina = 5;
    expect(getSupplyPurchaseBlock(s, tonic)).toBe('stamina_full');
    s.stamina = 4;
    expect(getSupplyPurchaseBlock(s, tonic)).toBeNull();
    s.pearls = tonic.cost - 1;
    expect(getSupplyPurchaseBlock(s, tonic)).toBe('pearls');
    s.level = 1;
    expect(getSupplyPurchaseBlock(s, tonic)).toBe('level');
  });

  it('never blocks a supply for an unrelated full stock', () => {
    const s = freshSave();
    s.level = 12;
    s.pearls = 500;
    s.bait = MAX_BAIT_STOCK;
    s.food = MAX_FOOD_STOCK;
    s.stamina = 3;
    const blocks: Array<[string, SupplyPurchaseBlock]> = [
      ['worms_small', 'bait_full'],
      ['worms_pack', 'bait_full'],
      ['food_small', 'food_full'],
      ['food_pack', 'food_full'],
      ['stamina_tonic', 'stamina_full']
    ];
    for (const [id, expected] of blocks) {
      expect(getSupplyPurchaseBlock(s, SUPPLY_MAP[id])).toBe(expected);
    }
  });
});

describe('Cast sheet effective line depth (worker-b B-02)', () => {
  it('matches the gear line on a bare save with no depth bonuses', () => {
    const s = freshSave();
    s.upgrades.line = 2; // 32m
    s.crafted = [];
    s.selectedLure = null;
    expect(getEffectiveLineDepth(s, CALM_DATE)).toBe(32);
  });

  it('adds crafted tackle depth bonuses', () => {
    const s = freshSave();
    s.upgrades.line = 0; // 14m
    s.crafted = ['abyssal_compass']; // +12m
    expect(getEffectiveLineDepth(s, CALM_DATE)).toBe(26);
  });

  it('includes the selected Deep Diver Lure bonus and drops it when unequipped', () => {
    const s = freshSave();
    s.anglerSkill = 150;
    s.skillRank = 2;
    s.crafted = [];
    s.lures.deep = 1;
    s.selectedLure = 'deep';
    const date = CALM_DATE;
    const withLure = getEffectiveLineDepth(s, date);
    expect(withLure).toBeGreaterThan(getEffectiveLineDepth({ ...s, selectedLure: null }, date));
    expect(withLure - getEffectiveLineDepth({ ...s, selectedLure: null }, date)).toBe(8);
  });
});

describe('expired unclaimed Gold Pearl Derby reward on load (worker-b B-03)', () => {
  const NOW = new Date(2026, 11, 24, 12, 0, 0).getTime();
  const lastWeek = (() => {
    const d = new Date(NOW);
    d.setDate(d.getDate() - 7);
    return getWeekKey(d);
  })();

  it('auto-grants the Gold reward and the Derby Champion achievement + Champion Bobber', () => {
    const s = freshSave();
    const parsed = {
      ...s,
      pearls: 50,
      totalPearlsEarned: 50,
      achievements: {},
      ownedBobbers: ['plain'],
      derby: { weekKey: lastWeek, active: false, castsUsed: 10, score: 520, bestScore: 520, rewardTier: 3, rewarded: false }
    };
    const loaded = migrateSave(parsed, NOW);
    expect(loaded.derby.weekKey).toBe(getWeekKey(new Date(NOW)));
    expect(loaded.derby.rewardTier).toBe(0);
    expect(loaded.pearls).toBe(350);
    expect(loaded.achievements.derby_champion).toBe(NOW);
    expect(loaded.ownedBobbers).toContain('champion');
  });

  it('does not grant the Gold achievement for Bronze/Silver expired rewards', () => {
    for (const tier of [1, 2]) {
      const s = freshSave();
      const loaded = migrateSave(
        {
          ...s,
          achievements: {},
          ownedBobbers: ['plain'],
          derby: { weekKey: lastWeek, active: false, castsUsed: 10, score: 150, bestScore: 150, rewardTier: tier, rewarded: false }
        },
        NOW
      );
      expect(loaded.achievements.derby_champion).toBeUndefined();
      expect(loaded.ownedBobbers).not.toContain('champion');
    }
  });

  it('leaves an already-claimed or already-rewarded derby untouched', () => {
    const s = freshSave();
    const loaded = migrateSave(
      {
        ...s,
        achievements: {},
        ownedBobbers: ['plain'],
        derby: { weekKey: lastWeek, active: false, castsUsed: 10, score: 520, bestScore: 520, rewardTier: 3, rewarded: true }
      },
      NOW
    );
    expect(loaded.achievements.derby_champion).toBeUndefined();
    expect(loaded.ownedBobbers).not.toContain('champion');
  });
});
