import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio', () => ({
  audio: new Proxy({}, { get: () => () => undefined })
}));

import { ACHIEVEMENT_MAP } from '../data/achievements';
import { SPECIES, SPECIES_MAP, ZONES } from '../data/catalog';
import { DEFAULT_DIVE_MODIFIERS, buildDiveModifiers } from '../data/fishing';
import { getMasteryStars } from '../data/hatchery';
import {
  FESTIVALS,
  FESTIVAL_SPECIES,
  FESTIVAL_SPECIES_MAP,
  MOON_PHASES,
  MUSEUM_MILESTONES,
  SYNODIC_MONTH_DAYS,
  canClaimMuseumMilestone,
  formatMasteryStars,
  getDonatePearls,
  getMoonPhase,
  getMoonPhaseIndex,
  getMuseumDiveBonusPct,
  getMuseumLuckBonus,
  getMuseumTankBonusPct,
  getOceanWeather,
  getWeekFestival
} from '../data/ocean';
import {
  claimMuseumMilestone,
  donateFishToMuseum,
  recordLandedCatches,
  unlockAchievements
} from '../gameLogic';
import { DiveScene } from '../render/diveRenderer';
import { calculateTankPearlRate, createFishInstance, migrateSave } from '../storage';
import { catchOf, freshSave, makeResult } from './helpers';
import type { DiveResult, SaveState } from '../types';

const NEW_MOON = new Date('2000-01-06T18:14:00Z');
const DAY = 86400000;

afterEach(() => vi.useRealTimers());

describe('moon phases', () => {
  it('reference new moon is new and half a month later is full', () => {
    expect(getMoonPhase(NEW_MOON).id).toBe('new');
    expect(getMoonPhase(new Date(NEW_MOON.getTime() + 14.77 * DAY)).id).toBe('full');
  });

  it('cycles through indices 0..7 across a synodic month', () => {
    const seen: number[] = [];
    for (let k = 0; k < 8; k++) {
      seen.push(getMoonPhaseIndex(new Date(NEW_MOON.getTime() + ((k * SYNODIC_MONTH_DAYS) / 8) * DAY)));
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(MOON_PHASES.map((m) => m.id)[seen[4]]).toBe('full');
  });

  it('is deterministic and handles dates before the reference', () => {
    const d = new Date('2026-03-14T12:00:00Z');
    expect(getMoonPhase(d)).toBe(getMoonPhase(new Date(d)));
    const idx = getMoonPhaseIndex(new Date('1990-05-05T00:00:00Z'));
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(idx).toBeLessThan(8);
  });
});

describe('weekly festival', () => {
  it('rotates through all six festivals on consecutive weeks', () => {
    const monday = new Date(2025, 0, 6, 12);
    const ids = Array.from({ length: 12 }, (_, w) => getWeekFestival(new Date(2025, 0, 6 + w * 7, 12)).id);
    expect(new Set(ids.slice(0, 6)).size).toBe(6);
    expect(ids.slice(6)).toEqual(ids.slice(0, 6));
    expect(getWeekFestival(monday).id).toBe(ids[0]);
  });

  it('is constant within a Monday-Sunday week', () => {
    const ids = [0, 1, 2, 3, 4, 5, 6].map((d) => getWeekFestival(new Date(2025, 0, 6 + d, 9)).id);
    expect(new Set(ids).size).toBe(1);
  });
});

describe('festival species', () => {
  it('are in SPECIES_MAP but not the Field Guide SPECIES list', () => {
    for (const sp of FESTIVAL_SPECIES) {
      expect(sp.festival).toBe(true);
      expect(sp.rarity).toBe('rare');
      expect(SPECIES_MAP[sp.id]).toBe(sp);
      expect(SPECIES.some((s) => s.id === sp.id)).toBe(false);
    }
    expect(FESTIVALS.map((f) => f.speciesId).sort()).toEqual(Object.keys(FESTIVAL_SPECIES_MAP).sort());
  });

  it('are recorded in festivalCatches, not discoveries', () => {
    const s = freshSave();
    const before = Object.keys(s.discoveries).length;
    recordLandedCatches(s, makeResult({ catches: [catchOf('moon_jelly'), catchOf('moon_jelly')] }), 5);
    expect(s.festivalCatches.moon_jelly).toBe(2);
    expect(s.stats.festivalCatches).toBe(2);
    expect(s.discoveries.moon_jelly).toBeUndefined();
    expect(Object.keys(s.discoveries).length).toBe(before);
  });
});

describe('buildDiveModifiers with moon, festival and museum', () => {
  function findDate(moonId: string, festivalId: string): Date {
    for (let i = 0; i < 800; i++) {
      const d = new Date(2024, 0, 1 + i, 22);
      if (getMoonPhase(d).id === moonId && getWeekFestival(d).id === festivalId) return d;
    }
    throw new Error('no date');
  }

  it('merges full moon + meteor shower + museum + weather bonuses', () => {
    const d = findDate('full', 'meteor_shower');
    const weather = getOceanWeather(d);
    const s = freshSave();
    s.museumClaimed = [2, 4];
    const m = buildDiveModifiers(s, d);
    expect(m.luckLevels).toBe(2 + 1 + weather.luckLevels);
    expect(m.pearlMult).toBeCloseTo(1.1 * 1.15 * 1.05 * weather.pearlMult);
    expect(m.namedRareBonus).toBeCloseTo(0.006 + weather.namedRareBonus);
    expect(m.junkChanceMult).toBe(1);
    expect(m.poolBonus).toBe(weather.poolBonus);
  });

  it('jelly bloom adds a pool and salvage tide boosts junk', () => {
    const jellyDate = findDate('waxing_crescent', 'jelly_bloom');
    const jellyWeather = getOceanWeather(jellyDate);
    const jelly = buildDiveModifiers(freshSave(), jellyDate);
    expect(jelly.poolBonus).toBe(1 + jellyWeather.poolBonus);
    expect(jelly.pearlMult).toBeCloseTo(1.1 * jellyWeather.pearlMult);
    const salvageDate = findDate('new', 'salvage_tide');
    const salvageWeather = getOceanWeather(salvageDate);
    const salvage = buildDiveModifiers(freshSave(), salvageDate);
    expect(salvage.junkPearlMult).toBeCloseTo(2.5 * 2);
    expect(salvage.junkChanceMult).toBe(1.5);
    expect(salvage.namedRareBonus).toBeCloseTo(0.006 + salvageWeather.namedRareBonus);
  });

  it('defaults keep the new fields neutral', () => {
    expect(DEFAULT_DIVE_MODIFIERS.namedRareBonus).toBe(0);
    expect(DEFAULT_DIVE_MODIFIERS.junkChanceMult).toBe(1);
  });
});

describe('mastery stars', () => {
  it('awards 1/2/3 stars at 1/5/15 catches', () => {
    expect([0, 1, 4, 5, 14, 15, 40].map(getMasteryStars)).toEqual([0, 1, 1, 2, 2, 3, 3]);
    expect(formatMasteryStars(2)).toBe('★★☆');
    expect(formatMasteryStars(0)).toBe('☆☆☆');
  });
});

describe('Harbor Museum', () => {
  it('milestone helpers sum claimed bonuses only', () => {
    expect(getMuseumTankBonusPct([])).toBe(0);
    expect(getMuseumTankBonusPct([1])).toBe(3);
    expect(getMuseumDiveBonusPct([0, 1, 2])).toBe(5);
    expect(getMuseumLuckBonus([4])).toBe(1);
    expect(getMuseumLuckBonus([0, 1, 2, 3])).toBe(0);
  });

  it('claim eligibility needs fame and an unclaimed index', () => {
    const s = freshSave();
    expect(canClaimMuseumMilestone(s, 0)).toBe(false);
    s.museumFame = 150;
    expect(canClaimMuseumMilestone(s, 0)).toBe(true);
    expect(canClaimMuseumMilestone(s, 1)).toBe(false);
    expect(canClaimMuseumMilestone(s, 9)).toBe(false);
    const before = s.pearls;
    expect(claimMuseumMilestone(s, 0)?.pearls).toBe(50);
    expect(s.pearls).toBe(before + 50);
    expect(claimMuseumMilestone(s, 0)).toBeNull();
    expect(s.museumClaimed).toEqual([0]);
  });

  it('milestone 3 pays 100 pearls and curator unlocks at 1800 fame', () => {
    const s = freshSave();
    s.museumFame = 1800;
    expect(claimMuseumMilestone(s, 3)?.pearls).toBe(100);
    expect(unlockAchievements(s, 1).map((a) => a.id)).toContain('museum_curator');
  });

  it('tank pearl milestone raises the tank rate', () => {
    const s = freshSave();
    const base = calculateTankPearlRate(s);
    s.museumClaimed = [1];
    expect(calculateTankPearlRate(s)).toBeGreaterThan(base);
  });

  it('donating pays 60% pearls, adds fame, and keeps the last fish', () => {
    const s = freshSave();
    expect(donateFishToMuseum(s, s.tankFish[0].uid)).toBeNull();
    const extra = createFishInstance('tangerine_clown', 1);
    s.storedFish.push(extra);
    const value = SPECIES_MAP[extra.speciesId].sellValue;
    const pearls = s.pearls;
    const res = donateFishToMuseum(s, extra.uid);
    expect(res).toMatchObject({ pearls: getDonatePearls(value), fame: value });
    expect(s.pearls).toBe(pearls + getDonatePearls(value));
    expect(s.museumFame).toBe(value);
    expect(s.museumDonated.tangerine_clown).toBe(1);
    expect(s.stats.fishDonated).toBe(1);
    expect(s.storedFish).toHaveLength(0);
    expect(MUSEUM_MILESTONES).toHaveLength(8);
  });
});

describe('Drop 3 achievements', () => {
  const unlocked = (id: string, s: SaveState) => ACHIEVEMENT_MAP[id].check(s);
  it('check thresholds', () => {
    const s = freshSave();
    expect(unlocked('museum_curator', s)).toBe(false);
    expect(unlocked('festival_friend', s)).toBe(false);
    expect(unlocked('night_owl', s)).toBe(false);
    s.museumFame = 1799;
    expect(unlocked('museum_curator', s)).toBe(false);
    s.museumFame = 1800;
    s.stats.festivalCatches = 3;
    s.stats.fullMoonDives = 1;
    expect(unlocked('museum_curator', s)).toBe(true);
    expect(unlocked('festival_friend', s)).toBe(true);
    expect(unlocked('night_owl', s)).toBe(true);
    expect(ACHIEVEMENT_MAP.museum_curator.title).toBe('Harbor Curator');
  });
});

describe('migrateSave Drop 3 fields', () => {
  it('defaults for old saves', () => {
    const s = migrateSave({});
    expect(s.museumFame).toBe(0);
    expect(s.museumDonated).toEqual({});
    expect(s.museumClaimed).toEqual([]);
    expect(s.festivalCatches).toEqual({});
    expect(s.stats.festivalCatches).toBe(0);
    expect(s.stats.fullMoonDives).toBe(0);
  });

  it('validates and sanitizes the fields', () => {
    const s = migrateSave({
      museumFame: -5,
      museumDonated: { tangerine_clown: 3, nope: 4, moon_jelly: 'x' },
      museumClaimed: [1, 1, 2.5, 8, -1, '3', 4],
      festivalCatches: { moon_jelly: 2, star_fry: -1, tangerine_clown: 5 },
      stats: { festivalCatches: 4, fullMoonDives: 2 }
    });
    expect(s.museumFame).toBe(0);
    expect(s.museumDonated).toEqual({ tangerine_clown: 3 });
    expect(s.museumClaimed).toEqual([1, 4]);
    expect(s.festivalCatches).toEqual({ moon_jelly: 2 });
    expect(s.stats.festivalCatches).toBe(4);
    expect(s.stats.fullMoonDives).toBe(2);
  });
});

describe('festival dive smoke', () => {
  it('lands festival species on a festival week without touching discoveries', () => {
    const date = new Date(2025, 0, 8, 12);
    const fest = getWeekFestival(date);
    vi.useFakeTimers();
    vi.setSystemTime(date);
    let festivalCatches = 0;
    for (let i = 0; i < 160 && festivalCatches === 0; i++) {
      const save = freshSave();
      save.level = 40;
      save.upgrades.hook = 4;
      save.upgrades.line = 9;
      let out: DiveResult | null = null;
      const scene = new DiveScene((r) => {
        out = r;
      });
      scene.resize(390, 844);
      scene.start(ZONES[i % ZONES.length].id, save, buildDiveModifiers(save, date));
      const x = 60 + ((i * 37) % 270);
      scene.handlePointerDown(x);
      scene.handlePointerMove(x);
      for (let f = 0; f < 60 * 240 && !out; f++) scene.update(1 / 60);
      const result = out as DiveResult | null;
      if (!result) continue;
      for (const c of result.catches) {
        if (c.speciesId === fest.speciesId) {
          // A second festival catch on the same line already counts as discovered.
          const first = festivalCatches++ === 0;
          expect(c.isNew).toBe(first);
          expect(c.xpEarned).toBe(Math.round(SPECIES_MAP[c.speciesId].xpValue * (first ? 1.6 : 1)));
          expect(save.discoveries[c.speciesId]).toBeUndefined();
        }
      }
    }
    expect(festivalCatches).toBeGreaterThan(0);
  });
});
