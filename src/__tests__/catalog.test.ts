import { describe, expect, it } from 'vitest';
import {
  BOND_TIERS,
  FEED_BOND_XP,
  FEED_XP_HUNGER_CAP,
  HUNGER_DRAIN_PER_SEC,
  HUNGRY_THRESHOLD,
  ZONES,
  fishNeedsReleaseConfirm,
  feedXpFor,
  getBondInfo,
  getBondPearlMultiplier,
  getBondTier,
  getCollectionPearlBonus,
  getCollectionPearlMultiplier
} from '../data/catalog';
import { discoverAll, freshSave } from './helpers';

describe('feeding rewards', () => {
  it('gates meaningful-meal player XP on hunger boundaries', () => {
    expect(FEED_XP_HUNGER_CAP).toBe(60);
    expect(feedXpFor(59)).toBe(6);
    expect(feedXpFor(59.99)).toBe(6);
    expect(feedXpFor(60)).toBe(0);
    expect(feedXpFor(100)).toBe(0);
    expect(feedXpFor(0)).toBe(6);
  });

  it('grants bond XP for every eaten flake', () => {
    expect(FEED_BOND_XP).toBeGreaterThan(0);
    expect(FEED_BOND_XP).toBe(6);
  });
});

describe('hunger constants', () => {
  it('match the spec', () => {
    expect(HUNGER_DRAIN_PER_SEC).toBe(0.12);
    expect(HUNGRY_THRESHOLD).toBe(35);
  });
});

describe('bond tiers', () => {
  it('maps xp to tiers', () => {
    expect(getBondTier(0).name).toBe('New Friend');
    expect(getBondTier(23).tier).toBe(0);
    expect(getBondTier(24).name).toBe('Buddy');
    expect(getBondTier(72).name).toBe('Companion');
    expect(getBondTier(144).name).toBe('Beloved');
    expect(getBondTier(240).name).toBe('Soulmate');
    expect(getBondTier(99999).tier).toBe(BOND_TIERS.length - 1);
    expect(getBondTier(Number.NaN).tier).toBe(0);
  });

  it('reports progress to the next tier', () => {
    const info = getBondInfo({ xp: 48 });
    expect(info.name).toBe('Buddy');
    expect(info.nextXp).toBe(72);
    expect(info.progressPct).toBe(50);
    expect(getBondInfo({ xp: 500 }).nextXp).toBeNull();
  });

  it('gives pearl multipliers', () => {
    expect(getBondPearlMultiplier({ xp: 0 })).toBe(1);
    expect(getBondPearlMultiplier({ xp: 24 })).toBeCloseTo(1.05);
    expect(getBondPearlMultiplier({ xp: 240 })).toBeCloseTo(1.28);
  });

  it('flags protected fish for release confirm', () => {
    expect(fishNeedsReleaseConfirm({ xp: 0, speciesId: 'tangerine_clown' })).toBe(false);
    expect(fishNeedsReleaseConfirm({ xp: 24, speciesId: 'tangerine_clown' })).toBe(true);
    expect(fishNeedsReleaseConfirm({ xp: 0, speciesId: 'aurora_dragon' })).toBe(true);
  });
});

describe('collection bonus', () => {
  it('adds 5% per fully discovered zone', () => {
    const s = freshSave();
    s.discoveries = {};
    expect(getCollectionPearlBonus(s.discoveries)).toBe(0);
    discoverAll(s, 'shallow');
    expect(getCollectionPearlBonus(s.discoveries)).toBe(5);
    discoverAll(s, 'kelp');
    expect(getCollectionPearlMultiplier(s.discoveries)).toBeCloseTo(1.1);
    discoverAll(s);
    expect(getCollectionPearlBonus(s.discoveries)).toBe(ZONES.length * 5);
    expect(getCollectionPearlBonus(undefined)).toBe(0);
  });
});
