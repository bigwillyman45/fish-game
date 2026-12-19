import { describe, expect, it } from 'vitest';
import { SPECIES, fishNeedsReleaseConfirm } from '../data/catalog';
import { RARE_SPECIES, createDerbyState, getWeekKey } from '../data/fishing';
import { FESTIVAL_SPECIES } from '../data/ocean';
import {
  eligibleParents, hatchEgg, isBreedableSpecies, morphCount, rollEgg
} from '../data/hatchery';
import { claimExpiredDerbyIfNeeded, refreshDerby } from '../gameLogic';
import { migrateSave } from '../storage';
import { createFishInstance } from '../storage';
import { freshSave } from './helpers';

const NOW = 1_900_000_000_000;

function bonded(id: string, speciesId: string, xp = 100) {
  return { ...createFishInstance(speciesId, 1), uid: id, xp, hunger: 90 };
}

describe('breeding never copies named rares or festival fish', () => {
  const rareId = RARE_SPECIES[0].id;
  const festivalId = FESTIVAL_SPECIES[0].id;

  it('flags only ordinary species as breedable', () => {
    expect(isBreedableSpecies('tangerine_clown')).toBe(true);
    expect(isBreedableSpecies(rareId)).toBe(false);
    expect(isBreedableSpecies(festivalId)).toBe(false);
  });

  it('excludes named rares and festival fish from eligible parents', () => {
    const s = freshSave();
    s.tankFish = [bonded('a', rareId), bonded('b', festivalId), bonded('c', 'tangerine_clown', 72)];
    expect(eligibleParents(s, NOW).map(f => f.uid)).toEqual(['c']);
  });

  it('rollEgg falls back to an ordinary species when a parent is special', () => {
    const rare = bonded('a', rareId);
    const normal = bonded('b', 'tangerine_clown');
    // rng() = 0 always picks parent A (the named rare) for species - must fall back to the other parent.
    const egg = rollEgg(rare, normal, NOW, 1000, () => 0);
    expect(egg.babySpeciesId).toBe('tangerine_clown');
    const bothRare = rollEgg(bonded('a', rareId), bonded('b', rareId), NOW, 1000, () => 0);
    expect(bothRare.babySpeciesId).toBe('tangerine_clown');
  });

  it('hatchEgg sanitizes a legacy egg that stored a special species', () => {
    const s = freshSave();
    s.tankFish = [];
    s.breeding = {
      parentA: 'a', parentB: 'b', startedAt: NOW, readyAt: NOW,
      babySpeciesId: rareId, babyMorph: 'normal', babySize: 1
    };
    const baby = hatchEgg(s, NOW + 1, createFishInstance);
    expect(baby).not.toBeNull();
    expect(baby!.speciesId).toBe('tangerine_clown');
  });
});

describe('morphCount ignores non-guide species', () => {
  it('counts only the Field Guide species', () => {
    const s = freshSave();
    s.morphsDiscovered = {
      [SPECIES[0].id]: ['normal', 'golden'],
      [RARE_SPECIES[0].id]: ['normal'],
      [FESTIVAL_SPECIES[0].id]: ['neon']
    };
    expect(morphCount(s)).toBe(2);
  });
});

describe('release/donate protection covers personalised and special-morph fish', () => {
  const plain = { xp: 0, speciesId: 'tangerine_clown' };
  it('protects Golden/Prismatic morphs, nicknames, dyes and accessories', () => {
    expect(fishNeedsReleaseConfirm(plain)).toBe(false);
    expect(fishNeedsReleaseConfirm({ ...plain, morph: 'normal' })).toBe(false);
    expect(fishNeedsReleaseConfirm({ ...plain, morph: 'pastel' })).toBe(false);
    expect(fishNeedsReleaseConfirm({ ...plain, morph: 'golden' })).toBe(true);
    expect(fishNeedsReleaseConfirm({ ...plain, morph: 'prismatic' })).toBe(true);
    expect(fishNeedsReleaseConfirm({ ...plain, nickname: 'Bubbles' })).toBe(true);
    expect(fishNeedsReleaseConfirm({ ...plain, nickname: '   ' })).toBe(false);
    expect(fishNeedsReleaseConfirm({ ...plain, dyeId: 'sunset' })).toBe(true);
    expect(fishNeedsReleaseConfirm({ ...plain, accessoryId: 'bandana' })).toBe(true);
  });
});

describe('finished derby rewards survive the weekly rollover', () => {
  const GOLD = { weekKey: '2026-12-14', active: false, castsUsed: 10, score: 500, bestScore: 500, rewardTier: 3, rewarded: false };
  const NEXT = '2026-12-21';

  it('claimExpiredDerbyIfNeeded auto-grants only an expired unclaimed reward', () => {
    const s = freshSave();
    s.derby = { ...GOLD };
    const before = s.pearls;
    expect(claimExpiredDerbyIfNeeded(s, '2026-12-14')).toBeNull(); // same week: still claimable normally
    expect(s.pearls).toBe(before);
    const text = claimExpiredDerbyIfNeeded(s, NEXT);
    expect(text).toBeTruthy();
    expect(s.pearls).toBe(before + 300);
    expect(s.derby.rewarded).toBe(true);
    expect(claimExpiredDerbyIfNeeded(s, NEXT)).toBeNull(); // idempotent
  });

  it('refreshDerby grants the expired reward and keeps the all-time best', () => {
    const s = freshSave();
    s.derby = { ...GOLD };
    const before = s.pearls;
    expect(refreshDerby(s, NEXT)).toBe(true);
    expect(s.pearls).toBe(before + 300);
    expect(s.derby.weekKey).toBe(NEXT);
    expect(s.derby.rewardTier).toBe(0);
    expect(s.derby.bestScore).toBe(500);
  });

  it('does not double-grant an already rewarded or unearned derby', () => {
    const rewarded = freshSave();
    rewarded.derby = { ...GOLD, rewarded: true };
    const before = rewarded.pearls;
    refreshDerby(rewarded, NEXT);
    expect(rewarded.pearls).toBe(before);

    const empty = freshSave();
    empty.derby = { ...createDerbyState('2026-12-14', 0), castsUsed: 10, score: 40, bestScore: 40, rewardTier: 0, rewarded: true };
    const beforeEmpty = empty.pearls;
    refreshDerby(empty, NEXT);
    expect(empty.pearls).toBe(beforeEmpty);
  });

  it('migrateSave auto-grants an expired unclaimed reward on load', () => {
    const s = freshSave();
    const parsed = { ...s, pearls: 50, totalPearlsEarned: 50, derby: { ...GOLD } };
    const loaded = migrateSave(parsed, NOW);
    const thisWeek = getWeekKey(new Date(NOW));
    expect(loaded.derby.weekKey).toBe(thisWeek);
    expect(loaded.derby.rewardTier).toBe(0);
    expect(loaded.derby.bestScore).toBe(500);
    expect(loaded.pearls).toBe(350);
    expect(loaded.totalPearlsEarned).toBeGreaterThanOrEqual(350);
  });
});
