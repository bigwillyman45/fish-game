import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, ACHIEVEMENT_MAP, TITLE_MAP, getEquippedTitleName, isTitleUnlocked } from '../data/achievements';
import { SPECIES } from '../data/catalog';
import { JUNK_ITEMS } from '../data/fishing';
import { discoverAll, freshSave } from './helpers';
import type { SaveState } from '../types';

type Case = { id: string; pass: (s: SaveState) => void };

const cases: Case[] = [
  { id: 'first_catch', pass: (s) => (s.stats.fishLanded = 1) },
  { id: 'journeyman', pass: (s) => (s.skillRank = 1) },
  { id: 'expert_angler', pass: (s) => (s.skillRank = 2) },
  { id: 'artisan_angler', pass: (s) => (s.skillRank = 3) },
  { id: 'master_rank', pass: (s) => (s.skillRank = 4) },
  { id: 'old_salt', pass: (s) => (s.anglerSkill = 450) },
  { id: 'zone_shallow', pass: (s) => discoverAll(s, 'shallow') },
  { id: 'zone_kelp', pass: (s) => discoverAll(s, 'kelp') },
  { id: 'zone_shipwreck', pass: (s) => discoverAll(s, 'shipwreck') },
  { id: 'zone_trench', pass: (s) => discoverAll(s, 'trench') },
  { id: 'zone_cathedral', pass: (s) => discoverAll(s, 'cathedral') },
  { id: 'mythic_hunter', pass: (s) => (s.stats.mythicsLanded = 1) },
  { id: 'pearl_diver', pass: (s) => (s.stats.divePearls = 250) },
  { id: 'junk_hoarder', pass: (s) => JUNK_ITEMS.forEach((j) => (s.junkCaught[j.id] = 1)) },
  { id: 'named_rare_hunter', pass: (s) => (s.namedRares['old_barnaby'] = { count: 1, firstAt: 1 }) },
  { id: 'one_that_got_away', pass: (s) => (s.stats.snapsWithMythic = 1) },
  { id: 'derby_champion', pass: (s) => (s.derby.rewardTier = 3) },
  { id: 'leviathan_slayer', pass: (s) => (s.leviathansDefeated['leviathan_kelp'] = 1) },
  { id: 'endless_diver', pass: (s) => (s.endlessBest = 300) },
  { id: 'first_hatch', pass: s => s.stats.eggsHatched++ },
  { id: 'morph_collector', pass: s => SPECIES.slice(0, 6).forEach(sp => {
    s.morphsDiscovered[sp.id] = ['normal', 'neon'];
  }) },
  { id: 'whopper_hunter', pass: s => SPECIES.slice(0, 5).forEach(sp => {
    s.discoveries[sp.id] = { count: 1, bestSize: 1.15, firstCaughtAt: 1 };
  }) },
  { id: 'museum_curator', pass: (s) => (s.museumFame = 1800) },
  { id: 'festival_friend', pass: (s) => (s.stats.festivalCatches = 3) },
  { id: 'night_owl', pass: (s) => (s.stats.fullMoonDives = 1) },
  { id: 'master_angler', pass: (s) => discoverAll(s) },
  { id: 'grandmaster_rank', pass: (s) => (s.skillRank = 5) },
  { id: 'zone_caldera', pass: (s) => discoverAll(s, 'caldera') },
  { id: 'caldera_slayer', pass: (s) => (s.leviathansDefeated['leviathan_caldera'] = 1) },
  { id: 'harbor_contractor', pass: (s) => (s.stats.ordersCompleted = 10) },
  {
    id: 'fashion_icon',
    pass: (s) => {
      s.ownedDyes.push('sunset', 'seafoam', 'orchid', 'gilded');
      s.ownedAccessories.push('bandana', 'snorkel', 'hibiscus', 'pearl_chain');
    }
  },
  {
    id: 'species_master',
    pass: (s) => SPECIES.slice(0, 5).forEach((sp) => {
      s.discoveries[sp.id] = { count: 15, bestSize: 1, firstCaughtAt: 1 };
    })
  },
  { id: 'reef_companion', pass: (s) => (s.ownedCompanions = ['hermit_crab']) },
  {
    id: 'full_crew',
    pass: (s) => (s.ownedCompanions = ['hermit_crab', 'cleaner_shrimp', 'sun_starfish', 'whale_calf'])
  },
  { id: 'wing_expander', pass: (s) => (s.unlockedTanks = ['main', 'sanctuary']) },
  { id: 'grand_gallery', pass: (s) => (s.unlockedTanks = ['main', 'sanctuary', 'gallery']) },
  { id: 'tank_designer', pass: (s) => (s.stats.decorArranged = 1) },
  { id: 'memory_keeper', pass: (s) => (s.stats.photosTaken = 1) },
  { id: 'weather_watcher', pass: (s) => (s.weatherSeen = ['sunburst', 'reef_drizzle', 'biolum_fog']) },
  { id: 'all_weathers', pass: (s) => (s.weatherSeen = ['sunburst', 'reef_drizzle', 'biolum_fog', 'spring_tide', 'starfall']) },
  { id: 'festival_shopper', pass: (s) => (s.stats.festivalPurchases = 1) },
  {
    id: 'festival_collector',
    pass: (s) => {
      s.festivalCatches = { moon_jelly: 1, star_fry: 1, cog_crab: 1 };
    }
  },
  { id: 'first_expedition', pass: (s) => (s.stats.expeditionsCompleted = 1) },
  { id: 'master_navigator', pass: (s) => (s.stats.expeditionsCompleted = 10) }
];

describe('achievements', () => {
  it('has a fixture for every achievement', () => {
    expect(cases.map((c) => c.id).sort()).toEqual(ACHIEVEMENTS.map((a) => a.id).sort());
  });

  for (const c of cases) {
    it(`${c.id}: false on a fresh save, true when satisfied`, () => {
      const def = ACHIEVEMENT_MAP[c.id];
      const fresh = freshSave();
      fresh.discoveries = {};
      expect(def.check(fresh)).toBe(false);
      const s = freshSave();
      s.discoveries = {};
      c.pass(s);
      expect(def.check(s)).toBe(true);
    });
  }

  it('zone achievements need every species of that zone', () => {
    const s = freshSave();
    s.discoveries = {};
    discoverAll(s, 'shallow');
    const first = SPECIES.find((x) => x.zone === 'shallow');
    if (first) delete s.discoveries[first.id];
    expect(ACHIEVEMENT_MAP['zone_shallow'].check(s)).toBe(false);
  });

  it('junk hoarder needs every kind', () => {
    const s = freshSave();
    JUNK_ITEMS.slice(1).forEach((j) => (s.junkCaught[j.id] = 3));
    expect(ACHIEVEMENT_MAP['junk_hoarder'].check(s)).toBe(false);
  });

  it('titles map to unlock state', () => {
    const s = freshSave();
    expect(TITLE_MAP['old_salt'].title).toBe('Old Salt');
    expect(isTitleUnlocked(s, 'old_salt')).toBe(false);
    s.achievements['old_salt'] = 5;
    expect(isTitleUnlocked(s, 'old_salt')).toBe(true);
    expect(isTitleUnlocked(s, 'first_catch')).toBe(false);
    expect(getEquippedTitleName('old_salt')).toBe('Old Salt');
    expect(getEquippedTitleName('nope')).toBeNull();
    expect(getEquippedTitleName(null)).toBeNull();
  });
});
