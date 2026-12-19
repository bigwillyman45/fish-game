import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio', () => ({
  audio: new Proxy({}, { get: () => () => undefined })
}));

import { ACHIEVEMENTS, ACHIEVEMENT_MAP, TITLE_MAP } from '../data/achievements';
import {
  MAX_BAIT_STOCK,
  MAX_FOOD_STOCK,
  SPECIES,
  SPECIES_MAP,
  ZONE_MAP
} from '../data/catalog';
import { DYE_LIST, DYE_MAP } from '../data/customization';
import {
  EXPEDITION_FISH_XP,
  EXPEDITION_ROUTE_MAP,
  EXPEDITION_ROUTES,
  MAX_EXPEDITIONS,
  cancelExpedition,
  claimExpedition,
  countReadyExpeditions,
  getAvailableExpeditionFish,
  hasBiomeAffinity,
  isExpeditionReady,
  isExpeditionRouteId,
  isFishOnExpedition,
  startExpedition
} from '../data/expeditions';
import {
  DEFAULT_DIVE_MODIFIERS,
  JUNK_MAP,
  LURE_MAP,
  buildDiveModifiers
} from '../data/fishing';
import { isBreedableSpecies } from '../data/hatchery';
import {
  FESTIVAL_MAP,
  FESTIVAL_OFFERS,
  FESTIVAL_OFFER_MAP,
  FESTIVAL_SPECIES,
  FESTIVAL_SPECIES_MAP,
  FESTIVALS,
  WEATHERS,
  WEATHER_MAP,
  describeWeather,
  getDiveFestivalTokens,
  getFestivalStallOffers,
  getMoonPhase,
  getOceanWeather,
  getOceanWeatherIndex,
  getWeekFestival,
  isFestivalId,
  isFestivalSpeciesId,
  isWeatherId,
  type WeatherId
} from '../data/ocean';
import { moveFishBetweenWings } from '../data/tanks';
import { awardFestivalTokens, buyFestivalOffer, donateFishToMuseum } from '../gameLogic';
import { DIVE_POOL_KINDS, DiveScene, POOL_META, type PoolKind } from '../render/diveRenderer';
import { createFishInstance, migrateSave } from '../storage';
import { catchOf, freshSave, makeResult } from './helpers';
import type { DiveResult, ExpeditionSlot, FishInstance, SaveState, ZoneId } from '../types';

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function findDate(pred: (d: Date) => boolean, label: string): Date {
  for (let day = 0; day < 1000; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const d = new Date(2025, 0, 1 + day, hour, 0, 0, 0);
      if (pred(d)) return d;
    }
  }
  throw new Error(`No date found for ${label}`);
}

/** waxing_crescent has no luck/junk/named-rare/size effect; only pearlMult 1.1. */
function weatherDate(weatherId: WeatherId): Date {
  return findDate(
    (d) =>
      getMoonPhase(d).id === 'waxing_crescent' &&
      getWeekFestival(d).id === 'jelly_bloom' &&
      getOceanWeather(d).id === weatherId,
    `weather ${weatherId}`
  );
}

/** waxing_crescent moon + reef_drizzle weather (xp/pearl neutral; +1 pool, +5% size). */
function festivalDate(festivalId: string): Date {
  return findDate(
    (d) =>
      getMoonPhase(d).id === 'waxing_crescent' &&
      getOceanWeather(d).id === 'reef_drizzle' &&
      getWeekFestival(d).id === festivalId,
    `festival ${festivalId}`
  );
}

let fishSeq = 0;
function storedFish(speciesId: string, over: Partial<FishInstance> = {}): FishInstance {
  fishSeq += 1;
  return {
    uid: `drop6_fish_${fishSeq}`,
    speciesId,
    sizeFactor: 1,
    caughtAt: 1000,
    hunger: 80,
    xp: 0,
    ...over
  };
}

const NOW = 1_700_000_000_000;

// ---------------------------------------------------------------------------
// Hourly Ocean Weather
// ---------------------------------------------------------------------------

describe('Drop 6 hourly weather', () => {
  it('defines 5 valid weathers with unique ids and a prototype-safe guard', () => {
    expect(WEATHERS).toHaveLength(5);
    const ids = WEATHERS.map((w) => w.id);
    expect(new Set(ids).size).toBe(5);
    expect([...ids].sort()).toEqual(['biolum_fog', 'reef_drizzle', 'spring_tide', 'starfall', 'sunburst']);
    for (const w of WEATHERS) {
      expect(WEATHER_MAP[w.id]).toBe(w);
      expect(isWeatherId(w.id)).toBe(true);
      expect(w.name.length).toBeGreaterThan(0);
      expect(w.shortName.length).toBeGreaterThan(0);
      expect(w.icon.length).toBeGreaterThan(0);
      expect(w.pearlMult).toBeGreaterThan(0);
      expect(w.xpMult).toBeGreaterThan(0);
    }
    expect(isWeatherId('toString')).toBe(false);
    expect(isWeatherId('__proto__')).toBe(false);
    expect(isWeatherId('constructor')).toBe(false);
    expect(isWeatherId('rainbow')).toBe(false);
    expect(isWeatherId(null)).toBe(false);
    expect(isWeatherId(undefined)).toBe(false);
    expect(isWeatherId(42)).toBe(false);
  });

  it('cycles through all 5 weathers hourly in order and stays constant within each hour', () => {
    const start = new Date(2026, 0, 12, 0, 0, 0, 0);
    const startIdx = getOceanWeatherIndex(start);
    expect(startIdx).toBeGreaterThanOrEqual(0);
    expect(startIdx).toBeLessThan(5);
    const seen: string[] = [];
    for (let h = 0; h < 10; h++) {
      const expected = WEATHERS[(startIdx + h) % 5];
      for (const min of [0, 15, 59]) {
        const d = new Date(2026, 0, 12, h, min, 0, 0);
        expect(getOceanWeather(d)).toBe(expected);
      }
      seen.push(getOceanWeather(new Date(2026, 0, 12, h, 0, 0, 0)).id);
    }
    expect(new Set(seen.slice(0, 5)).size).toBe(5);
    expect(seen.slice(5)).toEqual(seen.slice(0, 5));
  });

  it('describes each weather effect and handles neutral weather', () => {
    const neutral = { ...WEATHER_MAP.sunburst, xpMult: 1 };
    expect(describeWeather(neutral)).toBe('No special effect.');
    expect(describeWeather(WEATHER_MAP.sunburst)).toContain('+10% dive XP');
    expect(describeWeather(WEATHER_MAP.reef_drizzle)).toContain('+1 pearl pool per dive');
    expect(describeWeather(WEATHER_MAP.reef_drizzle)).toContain('+5% fish size');
    expect(describeWeather(WEATHER_MAP.biolum_fog)).toContain('+1 luck level');
    expect(describeWeather(WEATHER_MAP.biolum_fog)).toContain('+0.4% named rare chance');
    expect(describeWeather(WEATHER_MAP.spring_tide)).toContain('dive pearls x1.08');
    expect(describeWeather(WEATHER_MAP.spring_tide)).toContain('+6m depth');
    expect(describeWeather(WEATHER_MAP.starfall)).toContain('dive pearls x1.12');
    expect(describeWeather(WEATHER_MAP.starfall)).toContain('+10% dive XP');
  });

  for (const w of WEATHERS) {
    it(`folds ${w.id} weather into buildDiveModifiers`, () => {
      const d = weatherDate(w.id);
      const m = buildDiveModifiers(freshSave(), d);
      expect(m.luckLevels).toBe(w.luckLevels);
      expect(m.depthBonusMeters).toBe(w.depthBonusMeters);
      expect(m.pearlMult).toBeCloseTo(1.1 * w.pearlMult);
      expect(m.poolBonus).toBe(1 + w.poolBonus);
      expect(m.namedRareBonus).toBeCloseTo(w.namedRareBonus);
      expect(m.sizeBonus).toBeCloseTo(w.sizeBonus);
      expect(m.xpMult).toBeCloseTo(w.xpMult);
      expect(m.junkPearlMult).toBe(1);
      expect(m.junkChanceMult).toBe(1);
      expect(m.steadyDurationBonus).toBe(0);
    });
  }
});

// ---------------------------------------------------------------------------
// Six Festivals & Festival Token Stall
// ---------------------------------------------------------------------------

describe('Drop 6 festivals', () => {
  it('defines 6 festivals and 6 festival species excluded from the Field Guide', () => {
    expect(FESTIVALS).toHaveLength(6);
    const ids = FESTIVALS.map((f) => f.id);
    expect(new Set(ids).size).toBe(6);
    expect([...ids].sort()).toEqual([
      'abyssal_aurora',
      'coral_spawning',
      'crab_migration',
      'jelly_bloom',
      'meteor_shower',
      'salvage_tide'
    ]);
    for (const f of FESTIVALS) {
      expect(FESTIVAL_MAP[f.id]).toBe(f);
      expect(isFestivalId(f.id)).toBe(true);
    }
    expect(isFestivalId('toString')).toBe(false);
    expect(isFestivalId('__proto__')).toBe(false);
    expect(isFestivalId('constructor')).toBe(false);
    expect(isFestivalId('nope')).toBe(false);
    expect(isFestivalId(null)).toBe(false);

    expect(FESTIVAL_SPECIES).toHaveLength(6);
    expect(FESTIVAL_SPECIES.map((sp) => sp.id).sort()).toEqual(Object.keys(FESTIVAL_SPECIES_MAP).sort());
    expect(FESTIVALS.map((f) => f.speciesId).sort()).toEqual(FESTIVAL_SPECIES.map((sp) => sp.id).sort());
    for (const sp of FESTIVAL_SPECIES) {
      expect(sp.festival).toBe(true);
      expect(SPECIES_MAP[sp.id]).toBe(sp);
      expect(SPECIES.some((s) => s.id === sp.id)).toBe(false);
      expect(isFestivalSpeciesId(sp.id)).toBe(true);
      expect(isBreedableSpecies(sp.id)).toBe(false);
    }
    expect(isFestivalSpeciesId('toString')).toBe(false);
    expect(isFestivalSpeciesId('tangerine_clown')).toBe(false);
  });

  it('applies coral_spawning boon: +1 luck & +10% size on top of weather', () => {
    const m = buildDiveModifiers(freshSave(), festivalDate('coral_spawning'));
    expect(m.luckLevels).toBe(1);
    expect(m.sizeBonus).toBeCloseTo(0.05 + 0.1);
    expect(m.pearlMult).toBeCloseTo(1.1);
    expect(m.xpMult).toBe(1);
    expect(m.poolBonus).toBe(1);
    expect(m.namedRareBonus).toBe(0);
    expect(m.steadyDurationBonus).toBe(0);
  });

  it('applies abyssal_aurora boon: +15% dive XP & +0.5% named rare chance', () => {
    const m = buildDiveModifiers(freshSave(), festivalDate('abyssal_aurora'));
    expect(m.xpMult).toBeCloseTo(1.15);
    expect(m.namedRareBonus).toBeCloseTo(0.005);
    expect(m.luckLevels).toBe(0);
    expect(m.pearlMult).toBeCloseTo(1.1);
    expect(m.sizeBonus).toBeCloseTo(0.05);
    expect(m.poolBonus).toBe(1);
    expect(m.steadyDurationBonus).toBe(0);
  });

  it('applies crab_migration boon: +1.0s Steady Line duration', () => {
    const m = buildDiveModifiers(freshSave(), festivalDate('crab_migration'));
    expect(m.steadyDurationBonus).toBeCloseTo(1.0);
    expect(m.xpMult).toBe(1);
    expect(m.luckLevels).toBe(0);
    expect(m.namedRareBonus).toBe(0);
    expect(m.pearlMult).toBeCloseTo(1.1);
    expect(m.sizeBonus).toBeCloseTo(0.05);
  });
});

describe('Festival Tokens', () => {
  it('getDiveFestivalTokens pays base, festival catches, and reliquary bonus, with crab_migration base', () => {
    expect(getDiveFestivalTokens(makeResult(), 'jelly_bloom')).toBe(0);
    expect(getDiveFestivalTokens(makeResult({ catches: [catchOf('tangerine_clown')] }), 'jelly_bloom')).toBe(2);
    expect(getDiveFestivalTokens(makeResult({ catches: [catchOf('tangerine_clown')] }), 'crab_migration')).toBe(4);
    expect(
      getDiveFestivalTokens(
        makeResult({ catches: [catchOf('moon_jelly'), catchOf('tangerine_clown')] }),
        'jelly_bloom'
      )
    ).toBe(5);
    expect(
      getDiveFestivalTokens(
        makeResult({ catches: [catchOf('moon_jelly'), catchOf('star_fry'), catchOf('march_shell')] }),
        'crab_migration'
      )
    ).toBe(4 + 9);
    expect(
      getDiveFestivalTokens(makeResult({ catches: [catchOf('tangerine_clown')], bonusTokens: 2 }), 'jelly_bloom')
    ).toBe(4);
    expect(
      getDiveFestivalTokens(
        makeResult({ catches: [catchOf('tangerine_clown'), catchOf('moon_jelly')], bonusTokens: 3 }),
        'crab_migration'
      )
    ).toBe(4 + 3 + 3);
  });

  it('getDiveFestivalTokens keeps only reliquary bonusTokens when the dive snaps', () => {
    expect(
      getDiveFestivalTokens(
        makeResult({ snapped: true, catches: [catchOf('moon_jelly')], bonusTokens: 2 }),
        'crab_migration'
      )
    ).toBe(2);
    expect(
      getDiveFestivalTokens(makeResult({ snapped: true, catches: [catchOf('moon_jelly')] }), 'jelly_bloom')
    ).toBe(0);
    expect(getDiveFestivalTokens(makeResult({ snapped: true, bonusTokens: -3 }), 'jelly_bloom')).toBe(0);
    expect(getDiveFestivalTokens(makeResult({ snapped: true }), 'jelly_bloom')).toBe(0);
  });

  it('awardFestivalTokens adds rounded positive amounts and rejects invalid values', () => {
    const s = freshSave();
    s.festivalTokens = 2;
    expect(awardFestivalTokens(s, 3.6)).toBe(4);
    expect(s.festivalTokens).toBe(6);
    expect(awardFestivalTokens(s, NaN)).toBe(0);
    expect(awardFestivalTokens(s, Infinity)).toBe(0);
    expect(awardFestivalTokens(s, -5)).toBe(0);
    expect(awardFestivalTokens(s, 0)).toBe(0);
    expect(awardFestivalTokens(s, '3' as never)).toBe(0);
    expect(s.festivalTokens).toBe(6);
  });

  it('offers 4 stall items per festival with 24 unique ids', () => {
    expect(FESTIVAL_OFFERS).toHaveLength(24);
    expect(new Set(FESTIVAL_OFFERS.map((o) => o.id)).size).toBe(24);
    for (const [id, offer] of Object.entries(FESTIVAL_OFFER_MAP)) {
      expect(FESTIVAL_OFFERS.find((o) => o.id === id)).toBe(offer);
      expect(isFestivalId(offer.festivalId)).toBe(true);
      expect(offer.name.length).toBeGreaterThan(0);
      expect(offer.tokenCost).toBeGreaterThan(0);
    }
    for (const f of FESTIVALS) {
      const offers = getFestivalStallOffers(f.id);
      expect(offers).toHaveLength(4);
      expect(offers.every((o) => o.festivalId === f.id)).toBe(true);
    }
    expect(Object.hasOwn(FESTIVAL_OFFER_MAP, 'toString')).toBe(false);
  });

  it('buyFestivalOffer refuses missing tokens, wrong festival, unknown/prototype keys', () => {
    const s = freshSave();
    expect(buyFestivalOffer(s, 'jb_lure', 'jelly_bloom')).toBeNull();
    s.festivalTokens = 5;
    expect(buyFestivalOffer(s, 'jb_lure', 'jelly_bloom')).toBeNull();
    s.festivalTokens = 6;
    expect(buyFestivalOffer(s, 'jb_lure', 'meteor_shower')).toBeNull();
    expect(buyFestivalOffer(s, 'toString', 'jelly_bloom')).toBeNull();
    expect(buyFestivalOffer(s, '__proto__', 'jelly_bloom')).toBeNull();
    expect(buyFestivalOffer(s, 'constructor', 'jelly_bloom')).toBeNull();
    expect(buyFestivalOffer(s, 'jb_lure', 'toString' as never)).toBeNull();
    expect(buyFestivalOffer(s, 'jb_lure', 'nope' as never)).toBeNull();
    expect(s.festivalTokens).toBe(6);
    expect(s.stats.festivalPurchases).toBe(0);
  });

  it('buyFestivalOffer supports repeatable lure, pearl, and ration offers', () => {
    const s = freshSave();
    s.festivalTokens = 12;
    expect(buyFestivalOffer(s, 'jb_lure', 'jelly_bloom')?.id).toBe('jb_lure');
    expect(s.festivalTokens).toBe(6);
    expect(s.lures.pearl).toBe(2);
    expect(s.stats.festivalPurchases).toBe(1);
    expect(buyFestivalOffer(s, 'jb_lure', 'jelly_bloom')?.id).toBe('jb_lure');
    expect(s.festivalTokens).toBe(0);
    expect(s.lures.pearl).toBe(4);
    expect(s.stats.festivalPurchases).toBe(2);
    expect(buyFestivalOffer(s, 'jb_lure', 'jelly_bloom')).toBeNull();

    const p = freshSave();
    p.pearls = 10;
    p.totalPearlsEarned = 10;
    p.festivalTokens = 16;
    expect(buyFestivalOffer(p, 'ms_satchel', 'meteor_shower')?.pearlsGain).toBe(120);
    expect(buyFestivalOffer(p, 'ms_satchel', 'meteor_shower')?.pearlsGain).toBe(120);
    expect(p.pearls).toBe(250);
    expect(p.totalPearlsEarned).toBe(250);
    expect(p.festivalTokens).toBe(0);
    expect(p.stats.festivalPurchases).toBe(2);

    const r = freshSave();
    r.bait = MAX_BAIT_STOCK - 1;
    r.food = MAX_FOOD_STOCK - 2;
    r.festivalTokens = 8;
    expect(buyFestivalOffer(r, 'jb_rations', 'jelly_bloom')).not.toBeNull();
    expect(r.bait).toBe(MAX_BAIT_STOCK);
    expect(r.food).toBe(MAX_FOOD_STOCK);
    expect(r.festivalTokens).toBe(4);
    expect(r.stats.festivalPurchases).toBe(1);
    // Refuses pure rations when both bait and food are already full.
    expect(buyFestivalOffer(r, 'jb_rations', 'jelly_bloom')).toBeNull();
    expect(r.festivalTokens).toBe(4);
    expect(r.stats.festivalPurchases).toBe(1);
    // Still allows buying when at least one stock can be gained.
    r.food = MAX_FOOD_STOCK - 1;
    expect(buyFestivalOffer(r, 'jb_rations', 'jelly_bloom')).not.toBeNull();
    expect(r.bait).toBe(MAX_BAIT_STOCK);
    expect(r.food).toBe(MAX_FOOD_STOCK);
    expect(r.festivalTokens).toBe(0);
    expect(r.stats.festivalPurchases).toBe(2);
  });

  it('buyFestivalOffer enforces one-time cosmetic ownership for dyes and accessories', () => {
    const s = freshSave();
    s.festivalTokens = 25;
    expect(s.ownedDyes).toEqual(['natural']);
    expect(buyFestivalOffer(s, 'jb_dye', 'jelly_bloom')?.dyeId).toBe('frost');
    expect(s.festivalTokens).toBe(15);
    expect(s.ownedDyes).toContain('frost');
    expect(s.stats.festivalPurchases).toBe(1);
    expect(buyFestivalOffer(s, 'jb_dye', 'jelly_bloom')).toBeNull();
    expect(s.festivalTokens).toBe(15);
    expect(s.stats.festivalPurchases).toBe(1);

    const preOwned = freshSave();
    preOwned.festivalTokens = 12;
    preOwned.ownedDyes.push('frost');
    expect(buyFestivalOffer(preOwned, 'jb_dye', 'jelly_bloom')).toBeNull();
    expect(preOwned.festivalTokens).toBe(12);
    expect(preOwned.ownedDyes.filter((d) => d === 'frost')).toHaveLength(1);

    const a = freshSave();
    a.festivalTokens = 12;
    expect(buyFestivalOffer(a, 'jb_acc', 'jelly_bloom')?.accessoryId).toBe('pearl_chain');
    expect(a.festivalTokens).toBe(0);
    expect(a.ownedAccessories).toContain('pearl_chain');
    a.festivalTokens = 20;
    expect(buyFestivalOffer(a, 'jb_acc', 'jelly_bloom')).toBeNull();
    expect(a.festivalTokens).toBe(20);
    expect(a.ownedAccessories.filter((id) => id === 'pearl_chain')).toHaveLength(1);
    expect(a.stats.festivalPurchases).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Charted Expeditions
// ---------------------------------------------------------------------------

describe('Charted Expeditions', () => {
  it('defines 4 valid routes and guards route ids against prototype keys', () => {
    expect(EXPEDITION_ROUTES).toHaveLength(4);
    expect(EXPEDITION_ROUTES.map((r) => r.id)).toEqual([
      'reef_patrol',
      'wreck_salvage',
      'trench_survey',
      'caldera_chart'
    ]);
    for (const route of EXPEDITION_ROUTES) {
      expect(EXPEDITION_ROUTE_MAP[route.id]).toBe(route);
      expect(isExpeditionRouteId(route.id)).toBe(true);
      expect(route.durationMs).toBe(route.durationMin * 60000);
      expect(route.durationMin).toBeGreaterThan(0);
      expect(route.preferredZones.length).toBeGreaterThan(0);
      expect(route.lurePool.length).toBeGreaterThan(0);
      for (const lure of route.lurePool) expect(LURE_MAP[lure]).toBeDefined();
      expect(route.requiredLevel).toBeGreaterThan(0);
      expect(route.basePearls).toBeGreaterThan(0);
      expect(route.baseXp).toBeGreaterThan(0);
      expect(route.baseTokens).toBeGreaterThan(0);
      expect(route.dyeChance).toBeGreaterThan(0);
      expect(route.dyeChance).toBeLessThanOrEqual(1);
      expect(route.junkCount).toBeGreaterThanOrEqual(0);
    }
    expect(isExpeditionRouteId('toString')).toBe(false);
    expect(isExpeditionRouteId('__proto__')).toBe(false);
    expect(isExpeditionRouteId('constructor')).toBe(false);
    expect(isExpeditionRouteId('nope')).toBe(false);
    expect(isExpeditionRouteId(null)).toBe(false);
    expect(isExpeditionRouteId(42)).toBe(false);
  });

  it('startExpedition enforces route, level, capacity, stored-fish, busy, and id gates', () => {
    const save = freshSave();
    const fishA = storedFish('tangerine_clown');
    const fishB = storedFish('brass_goby');
    const fishC = storedFish('moss_minnow');
    save.storedFish = [fishA, fishB, fishC];

    expect(startExpedition(save, 'toString' as never, fishA.uid, NOW)).toBeNull();
    expect(startExpedition(save, 'nope' as never, fishA.uid, NOW)).toBeNull();
    expect(save.expeditions).toHaveLength(0);

    save.level = EXPEDITION_ROUTE_MAP.reef_patrol.requiredLevel - 1;
    expect(startExpedition(save, 'reef_patrol', fishA.uid, NOW)).toBeNull();
    save.level = 40;

    // Must be in storedFish, not the tank or an unknown uid.
    expect(startExpedition(save, 'reef_patrol', save.tankFish[0].uid, NOW)).toBeNull();
    expect(startExpedition(save, 'reef_patrol', 'missing_uid', NOW)).toBeNull();
    // Invalid generated id.
    expect(startExpedition(save, 'reef_patrol', fishA.uid, NOW, () => '')).toBeNull();

    const slotA = startExpedition(save, 'reef_patrol', fishA.uid, NOW, () => 'exp_custom');
    expect(slotA).not.toBeNull();
    expect(slotA).toMatchObject({
      id: 'exp_custom',
      routeId: 'reef_patrol',
      fishUid: fishA.uid,
      startedAt: NOW,
      endsAt: NOW + EXPEDITION_ROUTE_MAP.reef_patrol.durationMs
    });
    expect(save.expeditions).toHaveLength(1);
    expect(isFishOnExpedition(save, fishA.uid)).toBe(true);
    expect(isFishOnExpedition(save, fishB.uid)).toBe(false);
    expect(getAvailableExpeditionFish(save).map((f) => f.uid)).toEqual([fishB.uid, fishC.uid]);

    // Busy fish cannot be sent again.
    expect(startExpedition(save, 'wreck_salvage', fishA.uid, NOW + 1)).toBeNull();

    const slotB = startExpedition(save, 'wreck_salvage', fishB.uid, NOW + 2);
    expect(slotB).not.toBeNull();
    expect(save.expeditions).toHaveLength(MAX_EXPEDITIONS);
    expect(getAvailableExpeditionFish(save).map((f) => f.uid)).toEqual([fishC.uid]);

    // Capacity gate.
    expect(startExpedition(save, 'trench_survey', fishC.uid, NOW + 3)).toBeNull();
    expect(save.expeditions).toHaveLength(MAX_EXPEDITIONS);
  });

  it('isFishOnExpedition blocks moveFishBetweenWings and donateFishToMuseum', () => {
    const save = freshSave();
    save.level = 40;
    save.unlockedTanks = ['main', 'sanctuary'];
    const traveler = storedFish('tangerine_clown', { nickname: 'Voyager' });
    const stayHome = storedFish('tangerine_clown');
    save.storedFish = [traveler, stayHome];
    expect(startExpedition(save, 'reef_patrol', traveler.uid, NOW)).not.toBeNull();

    expect(moveFishBetweenWings(save, traveler.uid, 'sanctuary')).toBe(false);
    expect(save.storedFish.some((f) => f.uid === traveler.uid)).toBe(true);
    expect(save.tankWings.sanctuary?.fish.some((f) => f.uid === traveler.uid) ?? false).toBe(false);

    // A stored fish that is not away can still move.
    expect(moveFishBetweenWings(save, stayHome.uid, 'sanctuary')).toBe(true);
    expect(save.tankWings.sanctuary?.fish.map((f) => f.uid)).toContain(stayHome.uid);

    const pearlsBefore = save.pearls;
    const fameBefore = save.museumFame;
    const donatedBefore = save.stats.fishDonated;
    expect(donateFishToMuseum(save, traveler.uid)).toBeNull();
    expect(save.storedFish.some((f) => f.uid === traveler.uid)).toBe(true);
    expect(save.pearls).toBe(pearlsBefore);
    expect(save.museumFame).toBe(fameBefore);
    expect(save.stats.fishDonated).toBe(donatedBefore);

    // Canceling frees the fish for donation.
    const slot = save.expeditions[0];
    expect(cancelExpedition(save, slot.id, NOW)).toBe(true);
    expect(isFishOnExpedition(save, traveler.uid)).toBe(false);
    expect(donateFishToMuseum(save, traveler.uid)).not.toBeNull();
  });

  it('hasBiomeAffinity matches species zone against route preferred zones', () => {
    const reef = EXPEDITION_ROUTE_MAP.reef_patrol;
    expect(hasBiomeAffinity(reef, 'tangerine_clown')).toBe(true);
    expect(hasBiomeAffinity(reef, 'moss_minnow')).toBe(true);
    expect(hasBiomeAffinity(reef, 'brass_goby')).toBe(false);
    expect(hasBiomeAffinity(reef, 'does_not_exist')).toBe(false);
    expect(hasBiomeAffinity(reef, 'toString')).toBe(false);
    const caldera = EXPEDITION_ROUTE_MAP.caldera_chart;
    expect(hasBiomeAffinity(caldera, 'cinder_minnow')).toBe(true);
    expect(hasBiomeAffinity(caldera, 'tangerine_clown')).toBe(false);
  });

  it('claimExpedition scales affinity by 1.4x pearls/XP, +1 token, and 2 lures vs 1', () => {
    const route = EXPEDITION_ROUTE_MAP.reef_patrol;
    const duration = route.durationMs;

    const affinitySave = freshSave();
    affinitySave.level = 40;
    const affinityFish = storedFish('tangerine_clown', { nickname: 'Scout' });
    affinitySave.storedFish.push(affinityFish);
    const affinitySlot = startExpedition(affinitySave, 'reef_patrol', affinityFish.uid, NOW);
    expect(affinitySlot).not.toBeNull();
    const aPearlsBefore = affinitySave.pearls;
    const aTotalBefore = affinitySave.totalPearlsEarned;
    const aXpBefore = affinitySave.xp;
    const aResult = claimExpedition(affinitySave, affinitySlot!.id, NOW + duration, () => 0.99);
    expect(aResult).not.toBeNull();
    expect(aResult?.affinity).toBe(true);
    expect(aResult?.routeName).toBe(route.name);
    expect(aResult?.fishName).toBe('Scout');
    expect(aResult?.pearls).toBe(Math.round(route.basePearls * 1.4));
    expect(aResult?.xp).toBe(Math.round(route.baseXp * 1.4));
    expect(aResult?.tokens).toBe(route.baseTokens + 1);
    expect(aResult?.lureId).toBe('siren');
    expect(aResult?.lureCount).toBe(2);
    expect(aResult?.unlockedDyeId).toBeUndefined();
    expect(aResult?.fishXpGain).toBe(EXPEDITION_FISH_XP);
    expect(aResult?.junkIds).toHaveLength(route.junkCount);
    expect(affinitySave.lures.siren).toBe(2);
    expect(affinitySave.festivalTokens).toBe(route.baseTokens + 1);
    expect(affinitySave.pearls).toBe(aPearlsBefore + (aResult?.pearls ?? 0));
    expect(affinitySave.totalPearlsEarned).toBe(aTotalBefore + (aResult?.pearls ?? 0));
    expect(affinitySave.xp).toBe(aXpBefore);
    expect(affinitySave.stats.expeditionsCompleted).toBe(1);
    expect(affinitySave.stats.junkLanded).toBe(route.junkCount);
    expect(affinityFish.xp).toBe(EXPEDITION_FISH_XP);
    expect(affinitySave.expeditions).toHaveLength(0);
    for (const junkId of aResult?.junkIds ?? []) {
      expect(JUNK_MAP[junkId]).toBeDefined();
      expect(affinitySave.junkCaught[junkId]).toBe(1);
    }

    const plainSave = freshSave();
    plainSave.level = 40;
    const plainFish = storedFish('brass_goby');
    plainSave.storedFish.push(plainFish);
    const plainSlot = startExpedition(plainSave, 'reef_patrol', plainFish.uid, NOW);
    expect(plainSlot).not.toBeNull();
    const pPearlsBefore = plainSave.pearls;
    const plainResult = claimExpedition(plainSave, plainSlot!.id, NOW + duration, () => 0.99);
    expect(plainResult).not.toBeNull();
    expect(plainResult?.affinity).toBe(false);
    expect(plainResult?.fishName).toBe(SPECIES_MAP.brass_goby.name);
    expect(plainResult?.pearls).toBe(route.basePearls);
    expect(plainResult?.xp).toBe(route.baseXp);
    expect(plainResult?.tokens).toBe(route.baseTokens);
    expect(plainResult?.lureId).toBe('siren');
    expect(plainResult?.lureCount).toBe(1);
    expect(plainResult?.pearls).toBe(Math.round((aResult?.pearls ?? 0) / 1.4));
    expect(plainResult?.xp).toBe(Math.round((aResult?.xp ?? 0) / 1.4));
    expect(plainSave.lures.siren).toBe(1);
    expect(plainSave.festivalTokens).toBe(route.baseTokens);
    expect(plainSave.pearls).toBe(pPearlsBefore + route.basePearls);
    expect(plainFish.xp).toBe(EXPEDITION_FISH_XP);
    expect(plainSave.expeditions).toHaveLength(0);
  });

  it('claimExpedition unlocks an unowned dye and pays +45 pearls when all dyes are owned', () => {
    const route = EXPEDITION_ROUTE_MAP.reef_patrol;
    const duration = route.durationMs;

    const dyeSave = freshSave();
    dyeSave.level = 40;
    const dyeFish = storedFish('tangerine_clown');
    dyeSave.storedFish.push(dyeFish);
    const dyeSlot = startExpedition(dyeSave, 'reef_patrol', dyeFish.uid, NOW);
    expect(dyeSlot).not.toBeNull();
    const dyeResult = claimExpedition(dyeSave, dyeSlot!.id, NOW + duration, () => 0);
    expect(dyeResult).not.toBeNull();
    expect(dyeResult?.affinity).toBe(true);
    expect(dyeResult?.unlockedDyeId).toBe('sunset');
    expect(DYE_MAP.sunset).toBeDefined();
    expect(dyeSave.ownedDyes).toContain('sunset');
    expect(dyeResult?.pearls).toBe(Math.round(route.basePearls * 1.4));
    expect(dyeResult?.lureId).toBe('glimmer');
    for (const junkId of dyeResult?.junkIds ?? []) expect(JUNK_MAP[junkId]).toBeDefined();

    const fullSave = freshSave();
    fullSave.level = 40;
    fullSave.ownedDyes = DYE_LIST.map((d) => d.id);
    const fullFish = storedFish('tangerine_clown');
    fullSave.storedFish.push(fullFish);
    const fullSlot = startExpedition(fullSave, 'reef_patrol', fullFish.uid, NOW);
    expect(fullSlot).not.toBeNull();
    const pearlsBefore = fullSave.pearls;
    const totalBefore = fullSave.totalPearlsEarned;
    const fullResult = claimExpedition(fullSave, fullSlot!.id, NOW + duration, () => 0);
    expect(fullResult).not.toBeNull();
    expect(fullResult?.unlockedDyeId).toBeUndefined();
    expect(fullResult?.pearls).toBe(Math.round(route.basePearls * 1.4) + 45);
    expect(fullSave.pearls).toBe(pearlsBefore + Math.round(route.basePearls * 1.4) + 45);
    expect(fullSave.totalPearlsEarned).toBe(totalBefore + Math.round(route.basePearls * 1.4) + 45);
    expect(fullSave.ownedDyes).toEqual(DYE_LIST.map((d) => d.id));
  });

  it('claimExpedition refuses early/missing claims and removes orphaned slots', () => {
    const save = freshSave();
    save.level = 40;
    const fish = storedFish('tangerine_clown');
    save.storedFish.push(fish);
    const slot = startExpedition(save, 'reef_patrol', fish.uid, NOW);
    expect(slot).not.toBeNull();
    expect(claimExpedition(save, 'missing', NOW + 10_000_000)).toBeNull();
    expect(claimExpedition(save, slot!.id, NOW + 1)).toBeNull();
    expect(save.expeditions).toHaveLength(1);
    expect(fish.xp).toBe(0);
    expect(save.stats.expeditionsCompleted).toBe(0);

    const orphanSave = freshSave();
    orphanSave.expeditions = [
      { id: 'orphan', routeId: 'reef_patrol', fishUid: 'gone', startedAt: NOW, endsAt: NOW }
    ];
    expect(claimExpedition(orphanSave, 'orphan', NOW)).toBeNull();
    expect(orphanSave.expeditions).toHaveLength(0);

    const badRouteSave = freshSave();
    const fish3 = storedFish('tangerine_clown');
    badRouteSave.storedFish.push(fish3);
    badRouteSave.expeditions = [
      { id: 'bad_route', routeId: 'nope' as never, fishUid: fish3.uid, startedAt: NOW, endsAt: NOW }
    ];
    expect(claimExpedition(badRouteSave, 'bad_route', NOW)).toBeNull();
    expect(badRouteSave.expeditions).toHaveLength(0);
    expect(fish3.xp).toBe(0);
  });

  it('claimExpedition reports bondTierUp when crossing a bond tier', () => {
    const route = EXPEDITION_ROUTE_MAP.reef_patrol;
    const upSave = freshSave();
    upSave.level = 40;
    const fishUp = storedFish('tangerine_clown', { xp: 20 });
    upSave.storedFish.push(fishUp);
    const upSlot = startExpedition(upSave, 'reef_patrol', fishUp.uid, NOW);
    expect(upSlot).not.toBeNull();
    const upRes = claimExpedition(upSave, upSlot!.id, NOW + route.durationMs, () => 0.99);
    expect(upRes?.bondTierUp).toBe('Buddy');
    expect(fishUp.xp).toBe(20 + EXPEDITION_FISH_XP);

    const sameSave = freshSave();
    sameSave.level = 40;
    const fishSame = storedFish('tangerine_clown', { xp: 0 });
    sameSave.storedFish.push(fishSame);
    const sameSlot = startExpedition(sameSave, 'reef_patrol', fishSame.uid, NOW);
    expect(sameSlot).not.toBeNull();
    const sameRes = claimExpedition(sameSave, sameSlot!.id, NOW + route.durationMs, () => 0.99);
    expect(sameRes?.bondTierUp).toBeUndefined();
    expect(fishSame.xp).toBe(EXPEDITION_FISH_XP);
  });

  it('cancelExpedition frees an active fish without granting rewards and refuses ready slots', () => {
    const save = freshSave();
    save.level = 40;
    const fish = storedFish('tangerine_clown');
    save.storedFish.push(fish);
    const slot = startExpedition(save, 'reef_patrol', fish.uid, NOW);
    expect(slot).not.toBeNull();
    const pearls = save.pearls;
    const total = save.totalPearlsEarned;
    expect(cancelExpedition(save, 'missing', NOW)).toBe(false);
    // Refuses to cancel once ready so finished hauls cannot be lost.
    expect(cancelExpedition(save, slot!.id, slot!.endsAt)).toBe(false);
    expect(save.expeditions).toHaveLength(1);
    expect(cancelExpedition(save, slot!.id, NOW)).toBe(true);
    expect(save.expeditions).toHaveLength(0);
    expect(isFishOnExpedition(save, fish.uid)).toBe(false);
    expect(save.storedFish.some((f) => f.uid === fish.uid)).toBe(true);
    expect(save.pearls).toBe(pearls);
    expect(save.totalPearlsEarned).toBe(total);
    expect(save.festivalTokens).toBe(0);
    expect(save.stats.expeditionsCompleted).toBe(0);
    expect(save.stats.junkLanded).toBe(0);
    expect(fish.xp).toBe(0);
    expect(cancelExpedition(save, slot!.id, NOW)).toBe(false);
    expect(cancelExpedition({ ...freshSave(), expeditions: undefined as never }, slot!.id, NOW)).toBe(false);
  });

  it('tracks expedition readiness at the endsAt threshold', () => {
    const a: ExpeditionSlot = { id: 'a', routeId: 'reef_patrol', fishUid: 'f1', startedAt: 1000, endsAt: 2000 };
    const b: ExpeditionSlot = { id: 'b', routeId: 'reef_patrol', fishUid: 'f2', startedAt: 1000, endsAt: 3000 };
    expect(isExpeditionReady(a, 1999)).toBe(false);
    expect(isExpeditionReady(a, 2000)).toBe(true);
    expect(isExpeditionReady(b, 2999)).toBe(false);
    expect(isExpeditionReady(b, 3000)).toBe(true);
    const save = freshSave();
    save.expeditions = [a, b];
    expect(countReadyExpeditions(save, 1500)).toBe(0);
    expect(countReadyExpeditions(save, 2000)).toBe(1);
    expect(countReadyExpeditions(save, 3000)).toBe(2);
    expect(countReadyExpeditions({ ...save, expeditions: undefined as never }, 3000)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// New Dive Pools (DiveScene)
// ---------------------------------------------------------------------------

interface PoolInternals {
  phase: string;
  phaseTimer: number;
  hookY: number;
  pearls: Array<{ id: number; kind: string; x: number; y: number; value: number; phase: number; radius: number }>;
  particles: Array<{ kind: string; text?: string }>;
  pearlsCollected: number;
  junkCatches: string[];
  bonusTokens: number;
  updraftTimer: number;
  invulnTimer: number;
  maxLineDepth: number;
  maxLinePx: number;
  columnPx: number;
  poolsTriggered: number;
  consumePool(pool: { id: number; kind: PoolKind; x: number; y: number; radius: number; phase: number }): void;
  update(dt: number): void;
}

const testPool = (kind: PoolKind, x = 195, y = 200) => ({ id: 1, kind, x, y, radius: 36, phase: 0 });

function poolScene(zoneId: ZoneId) {
  const scene = new DiveScene(() => {});
  scene.resize(390, 844);
  scene.start(zoneId, freshSave(), DEFAULT_DIVE_MODIFIERS);
  return scene as unknown as PoolInternals;
}

describe('Drop 6 dive pools', () => {
  it('registers all 7 pool kinds in DIVE_POOL_KINDS and POOL_META', () => {
    expect(DIVE_POOL_KINDS).toHaveLength(7);
    expect(new Set(DIVE_POOL_KINDS).size).toBe(7);
    expect(DIVE_POOL_KINDS).toContain('thermal_updraft');
    expect(DIVE_POOL_KINDS).toContain('pearl_geyser');
    expect(DIVE_POOL_KINDS).toContain('sunken_reliquary');
    expect(Object.keys(POOL_META).sort()).toEqual([...DIVE_POOL_KINDS].sort());
    for (const kind of DIVE_POOL_KINDS) {
      const meta = POOL_META[kind];
      expect(meta).toBeDefined();
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.color.length).toBeGreaterThan(0);
      expect(meta.weight).toBeGreaterThan(0);
    }
  });

  it('thermal_updraft starts timers and extends maxLineDepth up to zone.maxDepthMeters', () => {
    const cap = ZONE_MAP.shallow.maxDepthMeters;
    const a = poolScene('shallow');
    a.phase = 'descending';
    const beforeDepth = a.maxLineDepth;
    expect(beforeDepth).toBeLessThan(cap);
    expect(a.updraftTimer).toBe(0);
    expect(a.invulnTimer).toBe(0);

    a.consumePool(testPool('thermal_updraft'));
    expect(a.updraftTimer).toBeGreaterThan(0);
    expect(a.invulnTimer).toBeGreaterThanOrEqual(0.65);
    expect(a.maxLineDepth).toBe(Math.min(cap, beforeDepth + 6));
    expect(a.maxLineDepth).toBeGreaterThan(beforeDepth);
    expect(a.maxLinePx).toBeLessThanOrEqual(a.columnPx);
    expect(a.poolsTriggered).toBe(1);

    const b = poolScene('shallow');
    b.phase = 'descending';
    b.maxLineDepth = cap - 2;
    b.maxLinePx = (cap - 2) * 32;
    b.consumePool(testPool('thermal_updraft'));
    expect(b.maxLineDepth).toBe(cap);
    b.consumePool(testPool('thermal_updraft'));
    expect(b.maxLineDepth).toBe(cap);
    expect(b.maxLineDepth).toBeLessThanOrEqual(cap);

    const normalTexts = a.particles.filter((p) => p.kind === 'text').map((p) => p.text ?? '');
    expect(normalTexts).toContain('Updraft surge! Speed & +depth');

    const endlessScene = new DiveScene(() => {});
    endlessScene.resize(390, 844);
    endlessScene.start('shallow', freshSave(), { ...DEFAULT_DIVE_MODIFIERS, endless: true });
    const e = endlessScene as unknown as PoolInternals;
    e.phase = 'descending';
    e.consumePool(testPool('thermal_updraft'));
    expect(e.maxLineDepth).toBe(420);
    const endlessTexts = e.particles.filter((p) => p.kind === 'text').map((p) => p.text ?? '');
    expect(endlessTexts).toContain('Updraft surge! Speed boost');
    expect(endlessTexts.some((t) => t.includes('+depth'))).toBe(false);
  });

  it('pearl_geyser spawns 5 pearls including 1 gold pearl and grants instant pearls', () => {
    const internal = poolScene('shallow');
    const beforeCount = internal.pearls.length;
    const beforeCollected = internal.pearlsCollected;
    internal.consumePool(testPool('pearl_geyser', 195, 240));
    const spawned = internal.pearls.slice(beforeCount);
    expect(spawned).toHaveLength(5);
    expect(spawned.filter((p) => p.kind === 'gold_pearl')).toHaveLength(1);
    expect(spawned.filter((p) => p.kind === 'pearl')).toHaveLength(4);
    expect(spawned.every((p) => p.value >= 2)).toBe(true);
    expect(internal.pearlsCollected).toBeGreaterThan(beforeCollected);
    const zone = ZONE_MAP.shallow;
    const minInstant = Math.max(2, Math.round(2 * zone.pearlMultiplier));
    expect(internal.pearlsCollected - beforeCollected).toBeGreaterThanOrEqual(minInstant);
  });

  it('sunken_reliquary adds a junk relic and bonus token that survive a snap', () => {
    const save = freshSave();
    let out: DiveResult | null = null;
    const scene = new DiveScene((r) => {
      out = r;
    });
    scene.resize(390, 844);
    scene.start('shallow', save, DEFAULT_DIVE_MODIFIERS, { weatherId: 'starfall' });
    const internal = scene as unknown as PoolInternals;

    const beforeJunk = internal.junkCatches.length;
    const beforeTokens = internal.bonusTokens;
    internal.consumePool(testPool('sunken_reliquary', 150, 200));
    expect(internal.junkCatches).toHaveLength(beforeJunk + 1);
    const relicId = internal.junkCatches[internal.junkCatches.length - 1];
    expect(JUNK_MAP[relicId]).toBeDefined();
    expect(internal.bonusTokens).toBe(beforeTokens + 1);
    expect(internal.poolsTriggered).toBe(1);

    internal.phase = 'snapped';
    internal.phaseTimer = 0.01;
    internal.hookY = 300;
    internal.update(0.05);

    const result = out as DiveResult | null;
    expect(result).not.toBeNull();
    if (!result) throw new Error('Expected dive result');
    expect(result.snapped).toBe(true);
    expect(result.junkCatches).toContain(relicId);
    expect(result.bonusTokens).toBe(1);
    expect(result.weatherId).toBe('starfall');
    expect(getDiveFestivalTokens(result, 'jelly_bloom')).toBe(1);
    expect(getDiveFestivalTokens(result, 'crab_migration')).toBe(1);
  });

  it('DiveResult reports the weather active at start', () => {
    const save = freshSave();
    save.level = 40;
    const cases: Array<{ weatherId?: WeatherId; expected: WeatherId }> = [
      { weatherId: 'spring_tide', expected: 'spring_tide' },
      { expected: getOceanWeather().id }
    ];
    for (const c of cases) {
      let out: DiveResult | null = null;
      const scene = new DiveScene((r) => {
        out = r;
      });
      scene.resize(390, 844);
      const options = c.weatherId ? { weatherId: c.weatherId } : {};
      scene.start('shallow', save, DEFAULT_DIVE_MODIFIERS, options);
      const internal = scene as unknown as PoolInternals;
      internal.phase = 'snapped';
      internal.phaseTimer = 0.01;
      internal.hookY = 100;
      internal.update(0.05);
      const result = out as DiveResult | null;
      expect(result).not.toBeNull();
      expect(result?.weatherId).toBe(c.expected);
    }
  });
});

// ---------------------------------------------------------------------------
// Save Migration & Achievements
// ---------------------------------------------------------------------------

describe('Drop 6 save migration', () => {
  it('round-trips a rich Drop 6 save', () => {
    const save = freshSave();
    const f1 = storedFish('tangerine_clown', { xp: 7 });
    const f2 = storedFish('brass_goby');
    save.storedFish = [f1, f2];
    save.festivalTokens = 37;
    save.weatherSeen = ['sunburst', 'reef_drizzle', 'biolum_fog'];
    save.stats.expeditionsCompleted = 6;
    save.stats.festivalPurchases = 4;
    save.expeditions = [
      { id: 'exp_a', routeId: 'reef_patrol', fishUid: f1.uid, startedAt: 1000, endsAt: 5000 },
      { id: 'exp_b', routeId: 'caldera_chart', fishUid: f2.uid, startedAt: 2000, endsAt: 9000 }
    ];
    const out = migrateSave(JSON.parse(JSON.stringify(save)), 10_000);
    expect(out.festivalTokens).toBe(37);
    expect(out.weatherSeen).toEqual(['sunburst', 'reef_drizzle', 'biolum_fog']);
    expect(out.stats.expeditionsCompleted).toBe(6);
    expect(out.stats.festivalPurchases).toBe(4);
    expect(out.expeditions).toEqual(save.expeditions);
    expect(out.storedFish.map((f) => f.uid)).toEqual([f1.uid, f2.uid]);
    expect(out.storedFish[0].xp).toBe(7);
  });

  it('sanitizes invalid values, drops orphaned/duplicate expeditions, and caps at MAX_EXPEDITIONS', () => {
    const fishA = storedFish('tangerine_clown');
    const fishB = storedFish('brass_goby');
    const fishC = storedFish('moss_minnow');
    const s = migrateSave(
      {
        storedFish: [fishA, fishB, fishC],
        festivalTokens: -12,
        weatherSeen: ['sunburst', 'rainbow', 'sunburst', 'starfall', 'toString', 42, null],
        stats: { expeditionsCompleted: -3, festivalPurchases: 'x' },
        expeditions: [
          { id: 'ok_a', routeId: 'reef_patrol', fishUid: fishA.uid, startedAt: 100, endsAt: 200 },
          'not-an-object',
          { id: '', routeId: 'reef_patrol', fishUid: fishA.uid, startedAt: 100, endsAt: 200 },
          { id: 'bad_route', routeId: 'toString', fishUid: fishB.uid, startedAt: 100, endsAt: 200 },
          { id: 'orphan', routeId: 'reef_patrol', fishUid: 'nope', startedAt: 100, endsAt: 200 },
          { id: 'dup_fish', routeId: 'wreck_salvage', fishUid: fishA.uid, startedAt: 100, endsAt: 200 },
          { id: 'ok_a', routeId: 'wreck_salvage', fishUid: fishB.uid, startedAt: 100, endsAt: 200 },
          { id: 'bad_time', routeId: 'wreck_salvage', fishUid: fishB.uid, startedAt: -1, endsAt: 200 },
          { id: 'bad_order', routeId: 'wreck_salvage', fishUid: fishB.uid, startedAt: 500, endsAt: 200 },
          { id: 'nan', routeId: 'wreck_salvage', fishUid: fishB.uid, startedAt: 100, endsAt: Number.NaN },
          { id: 'ok_b', routeId: 'wreck_salvage', fishUid: fishB.uid, startedAt: 0, endsAt: 999 },
          { id: 'ok_c', routeId: 'trench_survey', fishUid: fishC.uid, startedAt: 0, endsAt: 999 }
        ]
      },
      10_000
    );
    expect(s.festivalTokens).toBe(0);
    expect(s.weatherSeen).toEqual(['sunburst', 'starfall']);
    expect(s.stats.expeditionsCompleted).toBe(0);
    expect(s.stats.festivalPurchases).toBe(0);
    expect(s.expeditions).toEqual([
      { id: 'ok_a', routeId: 'reef_patrol', fishUid: fishA.uid, startedAt: 100, endsAt: 200 },
      { id: 'ok_b', routeId: 'wreck_salvage', fishUid: fishB.uid, startedAt: 0, endsAt: 999 }
    ]);
    expect(s.expeditions).toHaveLength(MAX_EXPEDITIONS);

    const weird = migrateSave(
      {
        storedFish: [createFishInstance('tangerine_clown')],
        festivalTokens: 12.6,
        weatherSeen: 'sunburst',
        expeditions: 'nope'
      },
      10_000
    );
    expect(weird.festivalTokens).toBe(13);
    expect(weird.weatherSeen).toEqual([]);
    expect(weird.expeditions).toEqual([]);

    const fishD = storedFish('tangerine_clown');
    const fishE = storedFish('brass_goby');
    const routeDur = EXPEDITION_ROUTE_MAP.reef_patrol.durationMs;
    const clamped = migrateSave(
      {
        storedFish: [fishD, fishE],
        expeditions: [
          { id: 'over_end', routeId: 'reef_patrol', fishUid: fishD.uid, startedAt: 1000, endsAt: 1000 + routeDur * 5 },
          { id: 'zero_end', routeId: 'reef_patrol', fishUid: fishE.uid, startedAt: 1000, endsAt: 0 }
        ]
      },
      10_000
    );
    expect(clamped.expeditions).toEqual([
      { id: 'over_end', routeId: 'reef_patrol', fishUid: fishD.uid, startedAt: 1000, endsAt: 1000 + routeDur },
      { id: 'zero_end', routeId: 'reef_patrol', fishUid: fishE.uid, startedAt: 1000, endsAt: 0 }
    ]);
  });

  it('defaults Drop 6 fields for pre-Drop-6 saves while preserving legacy data', () => {
    const legacy = {
      version: 3,
      pearls: 123,
      totalPearlsEarned: 456,
      level: 9,
      tankFish: [storedFish('tangerine_clown')],
      discoveries: { tangerine_clown: { count: 3, bestSize: 1, firstCaughtAt: 1 } },
      stats: { fishLanded: 12 },
      museumFame: 200
    };
    const s = migrateSave(legacy, 10_000);
    expect(s.festivalTokens).toBe(0);
    expect(s.expeditions).toEqual([]);
    expect(s.weatherSeen).toEqual([]);
    expect(s.stats.expeditionsCompleted).toBe(0);
    expect(s.stats.festivalPurchases).toBe(0);
    expect(s.stats.fishLanded).toBe(12);
    expect(s.pearls).toBe(123);
    expect(s.level).toBe(9);
    expect(s.museumFame).toBe(200);

    const empty = migrateSave({});
    expect(empty.festivalTokens).toBe(0);
    expect(empty.expeditions).toEqual([]);
    expect(empty.weatherSeen).toEqual([]);
    expect(empty.stats.expeditionsCompleted).toBe(0);
    expect(empty.stats.festivalPurchases).toBe(0);
  });
});

describe('Drop 6 achievements', () => {
  const check = (id: string, s: SaveState) => ACHIEVEMENT_MAP[id].check(s);

  it('exposes all six achievements and their titles', () => {
    expect(ACHIEVEMENTS).toHaveLength(44);
    const drop6 = [
      'weather_watcher',
      'all_weathers',
      'festival_shopper',
      'festival_collector',
      'first_expedition',
      'master_navigator'
    ];
    for (const id of drop6) expect(ACHIEVEMENT_MAP[id]).toBeDefined();
    expect(TITLE_MAP.all_weathers.title).toBe('Tide Watcher');
    expect(TITLE_MAP.festival_collector.title).toBe('Tide Celebrant');
    expect(TITLE_MAP.master_navigator.title).toBe('Tide Voyager');
  });

  it('weather_watcher triggers at exactly 3 weathers; all_weathers needs all 5', () => {
    const s = freshSave();
    s.weatherSeen = [];
    expect(check('weather_watcher', s)).toBe(false);
    expect(check('all_weathers', s)).toBe(false);
    s.weatherSeen = ['sunburst', 'reef_drizzle'];
    expect(check('weather_watcher', s)).toBe(false);
    s.weatherSeen.push('biolum_fog');
    expect(check('weather_watcher', s)).toBe(true);
    expect(check('all_weathers', s)).toBe(false);
    s.weatherSeen.push('spring_tide');
    expect(check('all_weathers', s)).toBe(false);
    s.weatherSeen.push('starfall');
    expect(check('all_weathers', s)).toBe(true);
  });

  it('all_weathers ignores duplicates when checking coverage', () => {
    const s = freshSave();
    s.weatherSeen = ['sunburst', 'sunburst', 'reef_drizzle', 'biolum_fog', 'spring_tide'];
    expect(check('weather_watcher', s)).toBe(true);
    expect(check('all_weathers', s)).toBe(false);
    s.weatherSeen.push('starfall');
    expect(check('all_weathers', s)).toBe(true);
  });

  it('festival_shopper triggers on the first stall purchase', () => {
    const s = freshSave();
    s.stats.festivalPurchases = 0;
    expect(check('festival_shopper', s)).toBe(false);
    s.festivalTokens = 6;
    expect(buyFestivalOffer(s, 'jb_lure', 'jelly_bloom')).not.toBeNull();
    expect(s.stats.festivalPurchases).toBe(1);
    expect(check('festival_shopper', s)).toBe(true);
  });

  it('festival_collector triggers at exactly 3 distinct festival species', () => {
    const s = freshSave();
    s.festivalCatches = { moon_jelly: 5, star_fry: 2 };
    expect(check('festival_collector', s)).toBe(false);
    s.festivalCatches.cog_crab = 1;
    expect(check('festival_collector', s)).toBe(true);

    const dup = freshSave();
    dup.festivalCatches = { moon_jelly: 10, tangerine_clown: 4 };
    expect(check('festival_collector', dup)).toBe(false);
  });

  it('first_expedition and master_navigator trigger at 1 and 10 completions', () => {
    const s = freshSave();
    s.stats.expeditionsCompleted = 0;
    expect(check('first_expedition', s)).toBe(false);
    expect(check('master_navigator', s)).toBe(false);
    s.stats.expeditionsCompleted = 1;
    expect(check('first_expedition', s)).toBe(true);
    expect(check('master_navigator', s)).toBe(false);
    s.stats.expeditionsCompleted = 9;
    expect(check('master_navigator', s)).toBe(false);
    s.stats.expeditionsCompleted = 10;
    expect(check('master_navigator', s)).toBe(true);
  });

  it('claiming an expedition increments stats so first_expedition unlocks', () => {
    const s = freshSave();
    s.level = 40;
    const fish = storedFish('tangerine_clown');
    s.storedFish.push(fish);
    const slot = startExpedition(s, 'reef_patrol', fish.uid, NOW);
    expect(slot).not.toBeNull();
    expect(check('first_expedition', s)).toBe(false);
    const result = claimExpedition(
      s,
      slot!.id,
      NOW + EXPEDITION_ROUTE_MAP.reef_patrol.durationMs,
      () => 0.99
    );
    expect(result).not.toBeNull();
    expect(s.stats.expeditionsCompleted).toBe(1);
    expect(check('first_expedition', s)).toBe(true);
  });
});
