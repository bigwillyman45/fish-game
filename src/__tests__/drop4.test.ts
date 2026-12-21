import { describe, expect, it, vi } from 'vitest';

vi.mock('../audio', () => ({
  audio: new Proxy({}, { get: () => () => undefined })
}));

// Pin the moon and festival to a neutral "no effect" state so modifier maths stays date-independent.
vi.mock('../data/ocean', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../data/ocean')>();
  return {
    ...actual,
    getMoonPhase: () => ({ ...actual.MOON_MAP.waxing_crescent, pearlMult: 1 }),
    getOceanWeather: () => ({ ...actual.WEATHER_MAP.sunburst, xpMult: 1 }),
    getWeekFestival: () => ({ ...actual.FESTIVALS[0], id: 'none' as never })
  };
});

import { ACHIEVEMENT_MAP } from '../data/achievements';
import {
  DECOR_MAP,
  MAX_BAIT_STOCK,
  MAX_FOOD_STOCK,
  SPECIES,
  SPECIES_MAP,
  THEME_MAP,
  ZONES,
  ZONE_MAP,
  getMaxLineDepth,
  getZoneSpecies
} from '../data/catalog';
import { CRAFT_MAP, craftRecipe, getCraftCheck, getCraftedModifiers } from '../data/crafting';
import {
  ACCESSORY_MAP,
  ACCESSORY_LIST,
  DYE_LIST,
  DYE_MAP,
  getAccessoryDef,
  getDyeDef,
  isAccessoryId,
  isDyeId
} from '../data/customization';
import {
  BOBBER_MAP,
  DEFAULT_DIVE_MODIFIERS,
  JUNK_MAP,
  LURE_LIST,
  LURE_MAP,
  MAX_ANGLER_SKILL,
  RARE_BY_ZONE,
  RARE_MAP,
  SKILL_RANKS,
  ZONE_SKILL_FLOOR,
  buildDiveModifiers,
  emptyLureInventory,
  getBaseEffectiveSkill
} from '../data/fishing';
import { isBreedableSpecies, morphCount } from '../data/hatchery';
import { LEVIATHANS, LEVIATHAN_MAP, leviathansByZone, rollBoss } from '../data/leviathans';
import {
  ORDER_KINDS,
  ORDER_REROLL_COST,
  ORDER_SLOTS,
  claimOrder,
  ensureOrders,
  generateOrder,
  getOrderHighlightZones,
  getOrderPearlPayout,
  isOrderComplete,
  rerollOrder,
  updateOrdersFromDive
} from '../data/orders';
import { getDecorEffect } from '../gameLogic';
import { DiveScene, getPlumeStage } from '../render/diveRenderer';
import { createDefaultSave, migrateSave, seedSkillFromZones } from '../storage';
import { catchOf, freshSave, makeResult } from './helpers';
import type { DiveModifiers, DiveResult, OrderSlot, SaveState, ZoneId } from '../types';

function order(over: Partial<OrderSlot> = {}): OrderSlot {
  return {
    id: 'test_order',
    kind: 'dive_pearls',
    title: 'Test Order',
    description: 'Test order description',
    target: 1,
    progress: 0,
    rewardPearls: 25,
    rewardXp: 20,
    ...over
  };
}

const orderKey = (o: Pick<OrderSlot, 'kind' | 'targetId'>): string => `${o.kind}:${o.targetId ?? ''}`;

describe('Grandmaster rank and Thermal Caldera', () => {
  it('adds Grandmaster at rank 5 with cap 450 and a caldera skill floor of 375', () => {
    expect(MAX_ANGLER_SKILL).toBe(525);
    expect(SKILL_RANKS[5]).toEqual({ rank: 5, name: 'Grandmaster', cap: 450, cost: 3400, requiredLevel: 55 });
    expect(ZONE_SKILL_FLOOR.caldera).toBe(375);
    expect(seedSkillFromZones(['shallow', 'caldera'])).toBe(375);
  });

  it('defines Thermal Caldera as the sixth zone', () => {
    expect(ZONES.map((z) => z.id)).toEqual(['shallow', 'kelp', 'shipwreck', 'trench', 'cathedral', 'caldera', 'astral']);
    expect(ZONE_MAP.caldera).toMatchObject({
      id: 'caldera',
      requiredSkill: 375,
      maxDepthMeters: 450,
      minLineDepth: 280,
      unlockCost: 4200,
      requiredSpecies: 18,
      hazardType: 'plume',
      pearlMultiplier: 8.2
    });
  });

  it('has 6 caldera species (2 common, 2 uncommon, 1 rare, 1 mythic) with octopus/turtle shapes and rising depths', () => {
    const list = getZoneSpecies('caldera');
    expect(list).toHaveLength(6);
    const byRarity = (r: string) => list.filter((s) => s.rarity === r).length;
    expect([byRarity('common'), byRarity('uncommon'), byRarity('rare'), byRarity('mythic')]).toEqual([2, 2, 1, 1]);
    const shapes = new Set(list.map((s) => s.shape));
    expect(shapes.has('octopus')).toBe(true);
    expect(shapes.has('turtle')).toBe(true);
    const mins = list.map((s) => s.diveDepthMin).sort((a, b) => a - b);
    expect(mins).toEqual([0.06, 0.16, 0.3, 0.42, 0.54, 0.66]);
  });
});

describe('caldera named rare', () => {
  it('defines caldera_empress as the zone named rare outside the Field Guide', () => {
    expect(RARE_BY_ZONE.caldera.id).toBe('caldera_empress');
    expect(RARE_BY_ZONE.caldera.zone).toBe('caldera');
    expect(RARE_MAP.caldera_empress).toBe(RARE_BY_ZONE.caldera);
    expect(SPECIES_MAP.caldera_empress).toBe(RARE_BY_ZONE.caldera);
    expect(SPECIES.some((s) => s.id === 'caldera_empress')).toBe(false);
    expect(isBreedableSpecies('caldera_empress')).toBe(false);
  });

  it('excludes caldera_empress from morphCount', () => {
    const s = freshSave();
    s.morphsDiscovered = { caldera_empress: ['normal', 'neon'] };
    expect(morphCount(s)).toBe(0);
    s.morphsDiscovered[SPECIES[0].id] = ['normal', 'neon'];
    expect(morphCount(s)).toBe(2);
  });
});

describe('caldera leviathan and Steady Line tackle', () => {
  it('defines the sixth leviathan leviathan_caldera with ember_core and 1600 rewards', () => {
    const l = LEVIATHAN_MAP.leviathan_caldera;
    expect(l).toMatchObject({
      id: 'leviathan_caldera',
      zone: 'caldera',
      trophyId: 'ember_core',
      rewardPearls: 1600,
      rewardXp: 1600
    });
    expect(l.species.id).toBe('leviathan_caldera');
    expect(l.species.rarity).toBe('mythic');
    expect(LEVIATHANS.map((x) => x.id)).toContain('leviathan_caldera');
    expect(leviathansByZone('caldera')).toEqual([l]);
  });

  it('rollBoss applies bonusChance with an 0.85 cap and stays off in Endless', () => {
    expect(rollBoss(false, false, () => 0.18, 0)).toBe(false);
    expect(rollBoss(false, false, () => 0.179, 0)).toBe(true);
    // 0.18 + 0.32 = 0.50
    expect(rollBoss(false, false, () => 0.5, 0.32)).toBe(false);
    expect(rollBoss(false, false, () => 0.499, 0.32)).toBe(true);
    // Negative bonus is ignored.
    expect(rollBoss(false, false, () => 0.18, -0.5)).toBe(false);
    expect(rollBoss(false, false, () => 0.179, -0.5)).toBe(true);
    // Capped at 0.85 even with a huge bonus.
    expect(rollBoss(false, false, () => 0.85, 2)).toBe(false);
    expect(rollBoss(false, false, () => 0.849, 2)).toBe(true);
    // Endless never spawns a leviathan, forced or not.
    expect(rollBoss(false, true, () => 0, 0.32)).toBe(false);
    expect(rollBoss(true, true, () => 0, 2)).toBe(false);
  });

  it('defines caldera_anchor and stacks Steady modifiers with Obsidian Bobber (magma)', () => {
    expect(CRAFT_MAP.caldera_anchor).toMatchObject({
      id: 'caldera_anchor',
      name: 'Caldera Anchor',
      trophyId: 'ember_core',
      pearls: 3000,
      steadyCooldownMult: 0.75,
      steadyDurationBonus: 0.8
    });

    const s = freshSave();
    expect(getCraftCheck(s, 'caldera_anchor').reason).toBe('no_trophy');
    s.trophies.ember_core = 1;
    expect(getCraftCheck(s, 'caldera_anchor').reason).toBe('no_pearls');
    s.pearls = 3100;
    expect(getCraftCheck(s, 'caldera_anchor')).toEqual({ ok: true, reason: null });
    expect(craftRecipe(s, 'caldera_anchor')).toBe('Caldera Anchor');
    expect(s.pearls).toBe(100);
    expect(s.trophies.ember_core).toBe(0);
    expect(s.crafted).toEqual(['caldera_anchor']);

    expect(getCraftedModifiers([])).toMatchObject({ steadyCooldownMult: 1, steadyDurationBonus: 0 });
    expect(getCraftedModifiers(['caldera_anchor'])).toMatchObject({
      steadyCooldownMult: 0.75,
      steadyDurationBonus: 0.8
    });
    expect(BOBBER_MAP.magma).toMatchObject({
      name: 'Obsidian Bobber',
      steadyDurationBonus: 1.0,
      diveXpMult: 1.1
    });

    s.ownedBobbers.push('magma');
    s.equippedBobber = 'magma';
    const m = buildDiveModifiers(s);
    expect(m.steadyCooldownMult).toBeCloseTo(0.75);
    expect(m.steadyDurationBonus).toBeCloseTo(1.8);
    expect(m.xpMult).toBeCloseTo(1.1);
  });
});

describe('Drop 4 content additions', () => {
  it('adds leviathan_bait and feast_chum lures and folds them into modifiers', () => {
    expect(emptyLureInventory()).toEqual({
      glimmer: 0,
      siren: 0,
      deep: 0,
      pearl: 0,
      leviathan_bait: 0,
      feast_chum: 0
    });
    expect(LURE_LIST.map((l) => l.id)).toEqual(expect.arrayContaining(['leviathan_bait', 'feast_chum']));
    expect(LURE_MAP.leviathan_bait).toMatchObject({
      id: 'leviathan_bait',
      name: 'Leviathan Bell',
      cost: 45,
      requiredRank: 2,
      skillBonus: 10,
      bossChanceBonus: 0.32
    });
    expect(LURE_MAP.feast_chum).toMatchObject({
      id: 'feast_chum',
      name: 'Chum Satchel',
      cost: 36,
      requiredRank: 3,
      poolBonus: 1,
      sizeBonus: 0.15
    });

    expect(DEFAULT_DIVE_MODIFIERS).toMatchObject({
      steadyCooldownMult: 1,
      steadyDurationBonus: 0,
      bossChanceBonus: 0,
      sizeBonus: 0,
      xpMult: 1
    });

    const s = freshSave();
    s.lures.leviathan_bait = 1;
    s.selectedLure = 'leviathan_bait';
    const leviathanMods = buildDiveModifiers(s);
    expect(leviathanMods.effectiveSkill).toBe(getBaseEffectiveSkill(s) + 10);
    expect(leviathanMods.bossChanceBonus).toBeCloseTo(0.32);
    expect(leviathanMods.poolBonus).toBe(0);
    expect(leviathanMods.sizeBonus).toBe(0);

    s.lures.feast_chum = 1;
    s.selectedLure = 'feast_chum';
    const chumMods = buildDiveModifiers(s);
    expect(chumMods.poolBonus).toBe(1);
    expect(chumMods.sizeBonus).toBeCloseTo(0.15);
    expect(chumMods.bossChanceBonus).toBe(0);
  });

  it('adds magma and harbor bobbers', () => {
    expect(BOBBER_MAP.magma).toMatchObject({
      id: 'magma',
      name: 'Obsidian Bobber',
      steadyDurationBonus: 1.0,
      diveXpMult: 1.1
    });
    expect(BOBBER_MAP.harbor).toMatchObject({
      id: 'harbor',
      name: 'Harbor Bell Bobber',
      divePearlMult: 1.05,
      orderPearlMult: 1.2
    });

    const s = freshSave();
    s.ownedBobbers.push('harbor');
    s.equippedBobber = 'harbor';
    const m = buildDiveModifiers(s);
    expect(m.pearlMult).toBeCloseTo(1.05);
  });

  it('adds barnacle_compass and sunken_locket junk', () => {
    expect(JUNK_MAP.barnacle_compass).toMatchObject({
      id: 'barnacle_compass',
      name: 'Barnacle Compass',
      pearlValue: 8
    });
    expect(JUNK_MAP.sunken_locket).toMatchObject({
      id: 'sunken_locket',
      name: 'Tarnished Locket',
      pearlValue: 16
    });
  });

  it('adds ember/abyssal/sakura dyes and sunglasses/top_hat/halo accessories', () => {
    expect(DYE_LIST).toHaveLength(12);
    expect(ACCESSORY_LIST).toHaveLength(10);
    expect(getDyeDef('ember')).toMatchObject({ id: 'ember', name: 'Ember', cost: 55 });
    expect(getDyeDef('abyssal')).toMatchObject({ id: 'abyssal', name: 'Abyssal', cost: 65 });
    expect(getDyeDef('sakura')).toMatchObject({ id: 'sakura', name: 'Sakura', cost: 50 });
    expect(DYE_MAP.ember).toBe(getDyeDef('ember'));
    expect([isDyeId('ember'), isDyeId('abyssal'), isDyeId('sakura')]).toEqual([true, true, true]);

    expect(getAccessoryDef('sunglasses')).toMatchObject({ id: 'sunglasses', name: 'Reef Shades', cost: 45 });
    expect(getAccessoryDef('top_hat')).toMatchObject({ id: 'top_hat', name: 'Dapper Top Hat', cost: 75 });
    expect(getAccessoryDef('halo')).toMatchObject({ id: 'halo', name: 'Abyssal Halo', cost: 110 });
    expect(ACCESSORY_MAP.halo).toBe(getAccessoryDef('halo'));
    expect([isAccessoryId('sunglasses'), isAccessoryId('top_hat'), isAccessoryId('halo')]).toEqual([true, true, true]);
  });

  it('adds sunken_lantern and thermal_vent decor with tap effects', () => {
    expect(DECOR_MAP.sunken_lantern).toMatchObject({
      id: 'sunken_lantern',
      name: 'Harbor Lantern',
      kind: 'lantern_post',
      cost: 480,
      pearlBonusPct: 14,
      requiredLevel: 22
    });
    expect(DECOR_MAP.thermal_vent).toMatchObject({
      id: 'thermal_vent',
      name: 'Mini Caldera Vent',
      kind: 'thermal_vent',
      cost: 1050,
      pearlBonusPct: 28,
      requiredLevel: 48
    });
    expect(getDecorEffect(DECOR_MAP.sunken_lantern.kind)).toBe('sparkle');
    expect(getDecorEffect(DECOR_MAP.thermal_vent.kind)).toBe('bubbles');
  });

  it('adds kelp_cathedral and caldera_glow themes', () => {
    expect(THEME_MAP.kelp_cathedral).toMatchObject({
      id: 'kelp_cathedral',
      name: 'Sunlit Kelp',
      cost: 580,
      requiredLevel: 20
    });
    expect(THEME_MAP.caldera_glow).toMatchObject({
      id: 'caldera_glow',
      name: 'Caldera Hearth',
      cost: 1600,
      requiredLevel: 50
    });
  });
});

describe('Harbor Orders generation', () => {
  type OrderSave = Pick<SaveState, 'unlockedZones' | 'upgrades' | 'skillRank'>;

  function assertReachable(save: OrderSave, o: OrderSlot): void {
    const unlocked = new Set(save.unlockedZones);
    const maxLine = getMaxLineDepth(save.upgrades.line);
    expect(ORDER_KINDS).toContain(o.kind);
    expect(Number.isInteger(o.target)).toBe(true);
    expect(o.target).toBeGreaterThanOrEqual(1);
    expect(o.rewardPearls).toBeGreaterThanOrEqual(10);
    expect(o.rewardXp).toBeGreaterThanOrEqual(10);
    if (o.rewardBait !== undefined) expect(o.rewardBait).toBeGreaterThan(0);
    if (o.rewardFood !== undefined) expect(o.rewardFood).toBeGreaterThan(0);
    if (o.rewardLure !== undefined) {
      expect(LURE_MAP[o.rewardLure]).toBeTruthy();
      expect(LURE_MAP[o.rewardLure].requiredRank).toBeLessThanOrEqual(save.skillRank);
    }

    switch (o.kind) {
      case 'catch_species': {
        const sp = SPECIES_MAP[o.targetId ?? ''];
        expect(sp).toBeTruthy();
        if (!sp) break;
        expect(unlocked.has(sp.zone)).toBe(true);
        const zone = ZONE_MAP[sp.zone];
        const reachableFrac = Math.min(zone.maxDepthMeters, maxLine) / zone.maxDepthMeters;
        expect(sp.diveDepthMin).toBeLessThanOrEqual(reachableFrac);
        break;
      }
      case 'catch_rarity':
        expect(['uncommon', 'rare']).toContain(o.targetId);
        break;
      case 'zone_haul': {
        const zid = o.targetId as ZoneId;
        expect(unlocked.has(zid)).toBe(true);
        expect(o.target).toBeGreaterThanOrEqual(3);
        break;
      }
      case 'reach_depth': {
        const zid = o.targetId as ZoneId;
        const zone = ZONE_MAP[zid];
        expect(zone).toBeTruthy();
        if (!zone) break;
        expect(unlocked.has(zid)).toBe(true);
        expect(o.target).toBeLessThanOrEqual(Math.min(zone.maxDepthMeters, maxLine));
        expect(o.target).toBeGreaterThanOrEqual(8);
        break;
      }
      case 'dive_pearls':
        expect(o.target).toBeGreaterThanOrEqual(12);
        break;
      case 'trigger_pool':
        expect(o.target).toBeGreaterThanOrEqual(1);
        expect(o.target).toBeLessThanOrEqual(2);
        break;
      default:
        break;
    }
  }

  it('generateOrder is deterministic and reachable at Lv 1 / line 0 with shallow only', () => {
    const save = freshSave();
    expect(save.unlockedZones).toEqual(['shallow']);
    expect(save.upgrades.line).toBe(0);
    for (let seq = 0; seq < 80; seq++) {
      const a = generateOrder(save, seq);
      const b = generateOrder({ ...save }, seq);
      expect(b).toEqual(a);
      expect(a.id).toBe(`ord_${seq}`);
      assertReachable(save, a);

      const avoid = new Set([orderKey(a)]);
      const c = generateOrder(save, seq, avoid);
      expect(avoid.has(orderKey(c))).toBe(false);
    }
  });

  it('generateOrder stays deterministic and reachable with all zones maxed', () => {
    const save = freshSave();
    save.unlockedZones = ['shallow', 'kelp', 'shipwreck', 'trench', 'cathedral', 'caldera'];
    save.upgrades.line = 11;
    save.skillRank = 5;
    for (let seq = 0; seq < 200; seq++) {
      const a = generateOrder(save, seq);
      const b = generateOrder(save, seq);
      expect(b).toEqual(a);
      assertReachable(save, a);
    }
  });

  it('ensureOrders fills to ORDER_SLOTS with unique kind:targetId keys', () => {
    const s = freshSave();
    s.orders = [];
    s.orderSeq = 0;
    expect(ensureOrders(s)).toBe(true);
    expect(s.orders).toHaveLength(ORDER_SLOTS);
    expect(s.orderSeq).toBe(ORDER_SLOTS);
    expect(new Set(s.orders.map(orderKey)).size).toBe(ORDER_SLOTS);
    expect(ensureOrders(s)).toBe(false);
    expect(s.orders).toHaveLength(ORDER_SLOTS);

    const existing = s.orders[0];
    s.orders = [existing];
    expect(ensureOrders(s)).toBe(true);
    expect(s.orders[0]).toBe(existing);
    expect(s.orders).toHaveLength(ORDER_SLOTS);
    expect(new Set(s.orders.map(orderKey)).size).toBe(ORDER_SLOTS);
  });
});

describe('Harbor Orders dive progress', () => {
  it('catch_species counts matching catches', () => {
    const s = freshSave();
    const o = order({ id: 'o', kind: 'catch_species', targetId: 'tangerine_clown', target: 2 });
    s.orders = [o];
    const done = updateOrdersFromDive(
      s,
      makeResult({ catches: [catchOf('tangerine_clown'), catchOf('lagoon_tang'), catchOf('tangerine_clown')] })
    );
    expect(o.progress).toBe(2);
    expect(isOrderComplete(o)).toBe(true);
    expect(done).toContain(o);
  });

  it('catch_rarity treats uncommon as uncommon+ and rare as rare+', () => {
    const s = freshSave();
    const u = order({ id: 'u', kind: 'catch_rarity', targetId: 'uncommon', target: 3 });
    const r = order({ id: 'r', kind: 'catch_rarity', targetId: 'rare', target: 2 });
    s.orders = [u, r];
    const done = updateOrdersFromDive(
      s,
      makeResult({
        catches: [
          catchOf('tangerine_clown'), // common
          catchOf('peach_butterfly'), // uncommon
          catchOf('cloud_puffer'), // rare
          catchOf('prism_betta') // mythic
        ]
      })
    );
    expect(u.progress).toBe(3);
    expect(isOrderComplete(u)).toBe(true);
    expect(r.progress).toBe(2);
    expect(isOrderComplete(r)).toBe(true);
    expect(done).toContain(u);
    expect(done).toContain(r);

    const sCommonOnly = freshSave();
    const commonOrder = order({ id: 'c', kind: 'catch_rarity', targetId: 'uncommon', target: 1 });
    sCommonOnly.orders = [commonOrder];
    updateOrdersFromDive(sCommonOnly, makeResult({ catches: [catchOf('tangerine_clown')] }));
    expect(commonOrder.progress).toBe(0);
    expect(isOrderComplete(commonOrder)).toBe(false);

    const sUncommonOnly = freshSave();
    const rareOrder = order({ id: 'rc', kind: 'catch_rarity', targetId: 'rare', target: 1 });
    sUncommonOnly.orders = [rareOrder];
    updateOrdersFromDive(sUncommonOnly, makeResult({ catches: [catchOf('peach_butterfly')] }));
    expect(rareOrder.progress).toBe(0);
    expect(isOrderComplete(rareOrder)).toBe(false);
  });

  it('zone_haul counts catches in the target zone and ignores Endless or wrong zones', () => {
    const s = freshSave();
    const matching = order({ id: 'zh', kind: 'zone_haul', targetId: 'kelp', target: 2 });
    const wrongZone = order({ id: 'zhw', kind: 'zone_haul', targetId: 'shallow', target: 2 });
    s.orders = [matching, wrongZone];
    const done = updateOrdersFromDive(
      s,
      makeResult({ zoneId: 'kelp', catches: [catchOf('moss_minnow'), catchOf('amber_damsel')] })
    );
    expect(matching.progress).toBe(2);
    expect(isOrderComplete(matching)).toBe(true);
    expect(wrongZone.progress).toBe(0);
    expect(done).toContain(matching);
    expect(done).not.toContain(wrongZone);

    const sEndless = freshSave();
    const endlessOrder = order({ id: 'zhe', kind: 'zone_haul', targetId: 'kelp', target: 2 });
    sEndless.orders = [endlessOrder];
    updateOrdersFromDive(
      sEndless,
      makeResult({ zoneId: 'kelp', endless: true, catches: [catchOf('moss_minnow'), catchOf('amber_damsel')] })
    );
    expect(endlessOrder.progress).toBe(0);
  });

  it('reach_depth completes only at target depth in the right zone and not in Endless', () => {
    const s = freshSave();
    const matching = order({ id: 'rd', kind: 'reach_depth', targetId: 'trench', target: 200 });
    const wrongZone = order({ id: 'rdw', kind: 'reach_depth', targetId: 'shallow', target: 100 });
    s.orders = [matching, wrongZone];
    const done = updateOrdersFromDive(s, makeResult({ zoneId: 'trench', maxDepth: 200 }));
    expect(matching.progress).toBe(200);
    expect(isOrderComplete(matching)).toBe(true);
    expect(wrongZone.progress).toBe(0);
    expect(done).toContain(matching);

    const sShort = freshSave();
    const shortOrder = order({ id: 'rds', kind: 'reach_depth', targetId: 'trench', target: 200 });
    sShort.orders = [shortOrder];
    updateOrdersFromDive(sShort, makeResult({ zoneId: 'trench', maxDepth: 199 }));
    expect(shortOrder.progress).toBe(0);

    const sEndless = freshSave();
    const endlessOrder = order({ id: 'rde', kind: 'reach_depth', targetId: 'trench', target: 200 });
    sEndless.orders = [endlessOrder];
    updateOrdersFromDive(sEndless, makeResult({ zoneId: 'trench', maxDepth: 400, endless: true }));
    expect(endlessOrder.progress).toBe(0);
  });

  it('dive_pearls counts collected plus bonus pearls', () => {
    const s = freshSave();
    const o = order({ id: 'dp', kind: 'dive_pearls', target: 30 });
    s.orders = [o];
    const done = updateOrdersFromDive(s, makeResult({ pearlsCollected: 20, bonusPearls: 12 }));
    expect(o.progress).toBe(30);
    expect(isOrderComplete(o)).toBe(true);
    expect(done).toContain(o);
  });

  it('trigger_pool counts poolsTriggered and completes cumulatively', () => {
    const s = freshSave();
    const o = order({ id: 'tp', kind: 'trigger_pool', target: 2 });
    s.orders = [o];
    const first = updateOrdersFromDive(s, makeResult({ poolsTriggered: 1 }));
    expect(o.progress).toBe(1);
    expect(isOrderComplete(o)).toBe(false);
    expect(first).toEqual([]);
    const second = updateOrdersFromDive(s, makeResult({ poolsTriggered: 1 }));
    expect(o.progress).toBe(2);
    expect(isOrderComplete(o)).toBe(true);
    expect(second).toContain(o);
  });

  it('ignores snapped dives for every order kind', () => {
    const s = freshSave();
    const orders = [
      order({ id: 'a1', kind: 'catch_species', targetId: 'tangerine_clown', target: 1 }),
      order({ id: 'a2', kind: 'catch_rarity', targetId: 'uncommon', target: 1 }),
      order({ id: 'a3', kind: 'zone_haul', targetId: 'shallow', target: 1 }),
      order({ id: 'a4', kind: 'reach_depth', targetId: 'shallow', target: 10 }),
      order({ id: 'a5', kind: 'dive_pearls', target: 10 }),
      order({ id: 'a6', kind: 'trigger_pool', target: 1 })
    ];
    s.orders = orders;
    const completed = updateOrdersFromDive(
      s,
      makeResult({
        snapped: true,
        zoneId: 'shallow',
        maxDepth: 20,
        pearlsCollected: 50,
        bonusPearls: 5,
        poolsTriggered: 2,
        catches: [catchOf('tangerine_clown'), catchOf('peach_butterfly')]
      })
    );
    expect(completed).toEqual([]);
    for (const o of orders) expect(o.progress).toBe(0);
  });
});

describe('Harbor Orders claiming and rerolling', () => {
  it('claimOrder guards, pays rewards with bait/food caps, grants lures, increments ordersCompleted and replaces in place', () => {
    const s = freshSave();
    const active = order({
      id: 'ord_a',
      kind: 'catch_species',
      targetId: 'tangerine_clown',
      target: 1,
      progress: 1,
      rewardPearls: 100,
      rewardXp: 80,
      rewardBait: 10,
      rewardFood: 10,
      rewardLure: 'leviathan_bait'
    });
    const incomplete = order({ id: 'ord_b', kind: 'zone_haul', targetId: 'kelp', target: 3, progress: 0 });
    const other = order({ id: 'ord_c', kind: 'dive_pearls', target: 20, progress: 20 });
    s.orders = [active, incomplete, other];
    s.orderSeq = 10;
    s.pearls = 50;
    s.totalPearlsEarned = 50;
    s.bait = MAX_BAIT_STOCK - 2;
    s.food = MAX_FOOD_STOCK - 3;
    s.lures.leviathan_bait = 2;

    expect(claimOrder(s, 'missing')).toBeNull();
    expect(claimOrder(s, 'ord_b')).toBeNull();
    expect(s.pearls).toBe(50);
    expect(s.stats.ordersCompleted).toBe(0);

    const res = claimOrder(s, 'ord_a');
    expect(res).not.toBeNull();
    expect(res?.order).toBe(active);
    expect(res?.pearls).toBe(100);
    expect(res?.xp).toBe(80);
    expect(s.pearls).toBe(150);
    expect(s.totalPearlsEarned).toBe(150);
    expect(s.bait).toBe(MAX_BAIT_STOCK);
    expect(s.food).toBe(MAX_FOOD_STOCK);
    expect(s.lures.leviathan_bait).toBe(3);
    expect(s.stats.ordersCompleted).toBe(1);
    expect(s.orders).toHaveLength(3);
    expect(s.orders[1]).toBe(incomplete);
    expect(s.orders[2]).toBe(other);
    expect(s.orders[0]).not.toBe(active);
    expect(s.orderSeq).toBe(11);
    const oldKeys = new Set([orderKey(active), orderKey(incomplete), orderKey(other)]);
    expect(new Set(s.orders.map(orderKey)).size).toBe(3);
    expect(oldKeys.has(orderKey(s.orders[0]))).toBe(false);
  });

  it('Harbor Bell Bobber adds 20% pearl payout to Harbor Orders', () => {
    const s = freshSave();
    const o = order({
      id: 'ord_h',
      kind: 'zone_haul',
      targetId: 'shallow',
      target: 1,
      progress: 1,
      rewardPearls: 100,
      rewardXp: 70
    });
    s.orders = [o];
    s.ownedBobbers = ['plain'];
    s.equippedBobber = 'plain';
    expect(getOrderPearlPayout(s, o)).toBe(100);
    expect(getOrderPearlPayout(s, { ...o, rewardPearls: 33 })).toBe(33);

    s.ownedBobbers.push('harbor');
    s.equippedBobber = 'harbor';
    expect(getOrderPearlPayout(s, o)).toBe(120);
    expect(getOrderPearlPayout(s, { ...o, rewardPearls: 33 })).toBe(40);

    const before = s.pearls;
    const beforeTotal = s.totalPearlsEarned;
    const res = claimOrder(s, 'ord_h');
    expect(res?.pearls).toBe(120);
    expect(res?.xp).toBe(70);
    expect(s.pearls).toBe(before + 120);
    expect(s.totalPearlsEarned).toBe(beforeTotal + 120);
  });

  it('rerollOrder guards, deducts 15 pearls and replaces the slot avoiding old keys', () => {
    const s = freshSave();
    const active = order({ id: 'ord_active', kind: 'zone_haul', targetId: 'kelp', target: 3, progress: 0, rewardPearls: 40 });
    const complete = order({ id: 'ord_done', kind: 'dive_pearls', target: 10, progress: 10 });
    const other = order({ id: 'ord_other', kind: 'trigger_pool', target: 1, progress: 0 });
    s.orders = [active, complete, other];
    s.orderSeq = 20;
    s.pearls = 100;

    expect(ORDER_REROLL_COST).toBe(15);
    expect(rerollOrder(s, 'nope')).toBeNull();
    expect(s.pearls).toBe(100);
    expect(rerollOrder(s, 'ord_done')).toBeNull();
    expect(s.pearls).toBe(100);

    s.pearls = ORDER_REROLL_COST - 1;
    expect(rerollOrder(s, 'ord_active')).toBeNull();
    expect(s.pearls).toBe(ORDER_REROLL_COST - 1);
    expect(s.orders[0]).toBe(active);

    s.pearls = 100;
    const oldKeys = new Set(s.orders.map(orderKey));
    const next = rerollOrder(s, 'ord_active');
    expect(next).not.toBeNull();
    expect(s.pearls).toBe(85);
    expect(s.orders[0]).toBe(next);
    expect(s.orders[1]).toBe(complete);
    expect(s.orders[2]).toBe(other);
    expect(s.orderSeq).toBe(21);
    expect(new Set(s.orders.map(orderKey)).size).toBe(3);
    expect(oldKeys.has(orderKey(next as OrderSlot))).toBe(false);

    s.pearls = ORDER_REROLL_COST;
    const cheap = rerollOrder(s, other.id);
    expect(cheap).not.toBeNull();
    expect(s.pearls).toBe(0);
  });

  it('getOrderHighlightZones highlights incomplete zone, depth and species orders only', () => {
    const s = freshSave();
    s.orders = [
      order({ id: '1', kind: 'zone_haul', targetId: 'kelp', target: 3 }),
      order({ id: '2', kind: 'reach_depth', targetId: 'caldera', target: 100 }),
      order({ id: '3', kind: 'catch_species', targetId: 'lagoon_tang', target: 2 }),
      order({ id: '4', kind: 'zone_haul', targetId: 'trench', target: 1, progress: 1 }),
      order({ id: '5', kind: 'catch_species', targetId: 'cinder_minnow', target: 1, progress: 1 }),
      order({ id: '6', kind: 'dive_pearls', target: 10 }),
      order({ id: '7', kind: 'trigger_pool', target: 1 }),
      order({ id: '8', kind: 'catch_rarity', targetId: 'rare', target: 1 }),
      order({ id: '9', kind: 'zone_haul', targetId: 'moon', target: 1 }),
      order({ id: '10', kind: 'catch_species', targetId: 'not_a_fish', target: 1 })
    ];
    const zones = getOrderHighlightZones(s);
    expect([...zones].sort()).toEqual(['caldera', 'kelp', 'shallow']);
  });
});

describe('Harbor Orders save migration', () => {
  const NOW = new Date(2026, 5, 17, 12).getTime();

  it('sanitizes malformed orders and preserves valid fields', () => {
    const s = migrateSave(
      {
        orders: [
          null,
          { id: 'no_kind' },
          {
            id: 'a',
            kind: 'zone_haul',
            targetId: 'kelp',
            target: 0,
            progress: 99,
            rewardPearls: -4,
            rewardXp: -9,
            rewardBait: -2,
            rewardFood: 3,
            rewardLure: 'nope'
          },
          { id: 'a', kind: 'reach_depth', targetId: 'shallow' },
          { id: 'b', kind: 'catch_rarity', targetId: 'common' },
          { id: 'c', kind: 'catch_species', targetId: 'not_a_fish' },
          { id: 'f', kind: 'zone_haul', targetId: 'moon' },
          {
            id: 'd',
            kind: 'catch_species',
            targetId: 'cinder_minnow',
            target: 2.6,
            progress: 1.2,
            rewardPearls: 50.4,
            rewardXp: 30.6,
            rewardLure: 'feast_chum',
            title: 'Caldera Contract',
            description: 123
          },
          { id: 'e', kind: 'dive_pearls', target: 5, progress: 2, rewardLure: 'nope' },
          { id: 'g', kind: 'trigger_pool', target: 1, title: 'Extra ignored' }
        ],
        orderSeq: 7
      },
      NOW
    );

    expect(s.orders).toHaveLength(ORDER_SLOTS);
    expect(s.orderSeq).toBe(7);
    expect(s.orders[0]).toEqual({
      id: 'a',
      kind: 'zone_haul',
      title: 'zone_haul',
      description: '',
      targetId: 'kelp',
      target: 1,
      progress: 1,
      rewardPearls: 1,
      rewardXp: 0,
      rewardFood: 3
    });
    expect(s.orders[1]).toEqual({
      id: 'd',
      kind: 'catch_species',
      title: 'Caldera Contract',
      description: '',
      targetId: 'cinder_minnow',
      target: 3,
      progress: 1,
      rewardPearls: 50,
      rewardXp: 31,
      rewardLure: 'feast_chum'
    });
    expect(s.orders[2]).toEqual({
      id: 'e',
      kind: 'dive_pearls',
      title: 'dive_pearls',
      description: '',
      target: 5,
      progress: 2,
      rewardPearls: 25,
      rewardXp: 20
    });
  });

  it('sanitizes malformed orderSeq and order stats and fills missing orders', () => {
    const s = migrateSave(
      {
        orders: 'not-an-array',
        orderSeq: -5,
        stats: { ordersCompleted: -3, poolsTriggered: Number.NaN }
      },
      NOW
    );
    expect(s.orders).toHaveLength(ORDER_SLOTS);
    expect(new Set(s.orders.map(orderKey)).size).toBe(ORDER_SLOTS);
    expect(s.orderSeq).toBe(ORDER_SLOTS);
    expect(s.stats.ordersCompleted).toBe(0);
    expect(s.stats.poolsTriggered).toBe(0);

    const kept = migrateSave(
      {
        orders: s.orders,
        orderSeq: 4.9,
        stats: { ordersCompleted: 12, poolsTriggered: 17 }
      },
      NOW
    );
    expect(kept.orderSeq).toBe(5);
    expect(kept.stats.ordersCompleted).toBe(12);
    expect(kept.stats.poolsTriggered).toBe(17);
  });

  it('round-trips a fresh save orders and orderSeq intact', () => {
    const fresh = createDefaultSave();
    expect(fresh.orders).toHaveLength(ORDER_SLOTS);
    expect(fresh.orderSeq).toBe(ORDER_SLOTS);
    const loaded = migrateSave(JSON.parse(JSON.stringify(fresh)), fresh.lastSavedAt);
    expect(loaded.orders).toEqual(fresh.orders);
    expect(loaded.orderSeq).toBe(fresh.orderSeq);
  });
});

describe('thermal plume stages', () => {
  it('cycles dormant -> telegraph -> erupting and wraps negative phases', () => {
    const TAU = Math.PI * 2;
    expect(getPlumeStage(0)).toBe('dormant');
    expect(getPlumeStage(TAU * 0.2)).toBe('dormant');
    expect(getPlumeStage(TAU * 0.449)).toBe('dormant');
    expect(getPlumeStage(TAU * 0.451)).toBe('telegraph');
    expect(getPlumeStage(TAU * 0.5)).toBe('telegraph');
    expect(getPlumeStage(TAU * 0.649)).toBe('telegraph');
    expect(getPlumeStage(TAU * 0.651)).toBe('erupting');
    expect(getPlumeStage(TAU * 0.8)).toBe('erupting');
    expect(getPlumeStage(TAU + TAU * 0.5)).toBe('telegraph');
    expect(getPlumeStage(-TAU * 0.2)).toBe('erupting');
    expect(getPlumeStage(-TAU * 0.5)).toBe('telegraph');
    expect(getPlumeStage(-TAU * 0.8)).toBe('dormant');
    expect(getPlumeStage(-TAU)).toBe('dormant');
  });
});

describe('DiveScene caldera headless smoke', () => {
  function runCalderaDive(
    opts: {
      mods?: Partial<DiveModifiers>;
      force?: boolean;
      endless?: boolean;
      hookX?: number;
      line?: number;
      tug?: boolean;
    } = {}
  ): { out: DiveResult | null; sawTelegraph: boolean } {
    const save = freshSave();
    save.level = 55;
    save.upgrades.hook = 4;
    save.upgrades.line = opts.line ?? 11;
    let out: DiveResult | null = null;
    const scene = new DiveScene((r) => {
      out = r;
    });
    scene.resize(390, 844);
    const mods: DiveModifiers = { ...DEFAULT_DIVE_MODIFIERS, effectiveSkill: 450, shieldBonus: 3, ...opts.mods };
    if (opts.endless) mods.endless = true;
    scene.start('caldera', save, mods, { forceBoss: opts.force });
    scene.handlePointerDown(opts.hookX ?? 195);
    let sawTelegraph = false;
    for (let f = 0; f < 60 * 400 && !out; f++) {
      const live = scene.getLiveStats();
      if (live.bossTelegraphSec > 0) {
        sawTelegraph = true;
        if (opts.tug) scene.triggerTug();
      }
      scene.update(1 / 60);
    }
    return { out: out as DiveResult | null, sawTelegraph };
  }

  it('finishes caldera dives cleanly with integer poolsTriggered', () => {
    let finished = 0;
    for (let i = 0; i < 10; i++) {
      const { out } = runCalderaDive({ hookX: 50 + ((i * 31) % 290) });
      expect(out).not.toBeNull();
      if (!out) continue;
      finished++;
      expect(out.zoneId).toBe('caldera');
      expect(out.maxLineDepth).toBe(450);
      expect(Array.isArray(out.catches)).toBe(true);
      expect(Array.isArray(out.junkCatches)).toBe(true);
      expect(out.pearlsCollected).toBeGreaterThanOrEqual(0);
      expect(typeof out.poolsTriggered).toBe('number');
      expect(Number.isInteger(out.poolsTriggered)).toBe(true);
      expect(out.poolsTriggered as number).toBeGreaterThanOrEqual(0);
    }
    expect(finished).toBe(10);
  });

  it('applies steadyDurationBonus/steadyCooldownMult to live stats', () => {
    const save = freshSave();
    save.level = 55;
    save.upgrades.line = 11;
    save.crafted = ['caldera_anchor'];
    save.ownedBobbers = ['plain', 'magma'];
    save.equippedBobber = 'magma';
    save.lures.feast_chum = 1;
    save.selectedLure = 'feast_chum';
    const mods = buildDiveModifiers(save);
    expect(mods.steadyCooldownMult).toBeCloseTo(0.75);
    expect(mods.steadyDurationBonus).toBeCloseTo(1.8);
    expect(mods.sizeBonus).toBeCloseTo(0.15);

    const scene = new DiveScene(() => {});
    scene.resize(390, 844);
    scene.start('caldera', save, { ...mods, shieldBonus: 3 });
    for (let f = 0; f < 40; f++) scene.update(1 / 60);
    let live = scene.getLiveStats();
    expect(live.phase).toBe('descending');
    expect(live.steadyUnlocked).toBe(true);
    expect(live.steadyMaxCooldown).toBeCloseTo(8.25, 5);

    scene.triggerSteady();
    live = scene.getLiveStats();
    expect(live.steadyMaxCooldown).toBeCloseTo(8.25, 5);
    expect(live.steadyCooldown).toBeCloseTo(8.25, 5);
    expect(live.steadyActiveSec).toBeCloseTo(2.6 + 1.8, 5);

    scene.update(1 / 60);
    live = scene.getLiveStats();
    expect(live.steadyActiveSec).toBeCloseTo(4.4 - 1 / 60, 4);
  });

  it('applies sizeBonus when rolling fish sizes', () => {
    const save = freshSave();
    save.level = 55;
    save.upgrades.line = 11;
    const scene = new DiveScene(() => {});
    scene.resize(390, 844);
    scene.start('caldera', save, { ...DEFAULT_DIVE_MODIFIERS, effectiveSkill: 450, sizeBonus: 0.15 });
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const roll = (scene as unknown as { rollSizeFactor(): number }).rollSizeFactor();
      expect(roll).toBe(1.03);
    } finally {
      randomSpy.mockRestore();
    }
  });

  it('can force and land leviathan_caldera', () => {
    let telegraphs = 0;
    let landed = 0;
    for (let i = 0; i < 12 && landed === 0; i++) {
      const { out, sawTelegraph } = runCalderaDive({
        force: true,
        tug: true,
        hookX: 40 + ((i * 47) % 300),
        // A short line lets the hook reach 65% of the line and awaken the forced leviathan before dense fish bands interrupt the descent.
        line: 2,
        mods: { shieldBonus: 50 }
      });
      expect(out).not.toBeNull();
      if (sawTelegraph) telegraphs++;
      if (out?.bossId) {
        landed++;
        expect(out.bossId).toBe('leviathan_caldera');
        expect(out.snapped).toBe(false);
      }
    }
    expect(telegraphs).toBeGreaterThan(0);
    expect(landed).toBeGreaterThan(0);
  });
});

describe('advisor review regressions', () => {
  it('decouples order zone and kind across 2, 3, 4 and 6 unlocked zones (caldera gets zone orders)', () => {
    const sets: ZoneId[][] = [
      ['shallow', 'kelp'],
      ['shallow', 'kelp', 'shipwreck'],
      ['shallow', 'kelp', 'shipwreck', 'trench'],
      ['shallow', 'kelp', 'shipwreck', 'trench', 'cathedral', 'caldera']
    ];
    for (const unlockedZones of sets) {
      const save = freshSave();
      save.unlockedZones = unlockedZones;
      save.upgrades.line = 11;
      save.skillRank = 5;
      const seenKindsByZone = new Map<string, Set<string>>();
      for (let seq = 0; seq < 240; seq++) {
        const o = generateOrder(save, seq);
        expect(o.description).not.toContain('on a single dive');
        expect(o.description).not.toContain('on a dive.');
        const zid =
          o.kind === 'catch_species'
            ? SPECIES_MAP[o.targetId ?? '']?.zone
            : o.kind === 'zone_haul' || o.kind === 'reach_depth'
              ? o.targetId
              : undefined;
        if (zid) {
          let set = seenKindsByZone.get(zid);
          if (!set) {
            set = new Set();
            seenKindsByZone.set(zid, set);
          }
          set.add(o.kind);
        }
      }
      for (const z of unlockedZones) {
        expect(seenKindsByZone.get(z)?.size ?? 0).toBeGreaterThanOrEqual(2);
      }
      if (unlockedZones.includes('caldera')) {
        const calderaKinds = seenKindsByZone.get('caldera')!;
        expect(calderaKinds.has('catch_species')).toBe(true);
        expect(calderaKinds.has('zone_haul')).toBe(true);
        expect(calderaKinds.has('reach_depth')).toBe(true);
      }
    }
  });

  it('never emits unreachable catch_species or unspawnable zone_haul with short line and deep zones unlocked', () => {
    const save = freshSave();
    save.unlockedZones = ['shallow', 'shipwreck', 'caldera'];
    save.upgrades.line = 0; // 14m line — shipwreck (25.6m min) and caldera (27m min) have 0 reachable fish
    save.skillRank = 5;
    for (let seq = 0; seq < 200; seq++) {
      const o = generateOrder(save, seq);
      if (o.kind === 'catch_species') {
        const sp = SPECIES_MAP[o.targetId ?? ''];
        expect(sp).toBeTruthy();
        const zone = ZONE_MAP[sp.zone];
        expect(sp.diveDepthMin * zone.maxDepthMeters).toBeLessThanOrEqual(Math.min(zone.maxDepthMeters, 14));
      }
      if (o.kind === 'zone_haul') {
        expect(o.targetId).toBe('shallow');
      }
    }
  });

  it('avoids duplicate order ids during migrateSave backfill when orderSeq collides', () => {
    const s = migrateSave({
      orders: [{ id: 'ord_1', kind: 'dive_pearls', target: 10, progress: 0, rewardPearls: 25, rewardXp: 20 }],
      orderSeq: 1
    });
    expect(s.orders).toHaveLength(ORDER_SLOTS);
    expect(new Set(s.orders.map((o) => o.id)).size).toBe(ORDER_SLOTS);
  });

  it('gates thermal plume collisions by stage and spawns stationary plumes in deep Endless', () => {
    const save = freshSave();
    save.level = 55;
    save.upgrades.line = 11;
    const scene = new DiveScene(() => {});
    scene.resize(390, 844);
    scene.start('caldera', save, { ...DEFAULT_DIVE_MODIFIERS, effectiveSkill: 450, shieldBonus: 2 });
    const internal = scene as unknown as {
      phase: string;
      hookX: number;
      hookY: number;
      shieldCharges: number;
      hazards: Array<{ id: number; kind: string; x: number; baseX: number; y: number; vx: number; facing: 1 | -1; phase: number; radius: number; speed: number }>;
      checkCollisions(): void;
      spawnHazard(x: number, y: number): void;
      endless: boolean;
    };
    internal.phase = 'descending';
    internal.hookX = 195;
    internal.hookY = 500;
    const TAU = Math.PI * 2;
    // Level 55 gives 2 Iron Leader shield charges + shieldBonus 2 = 4 total.
    const startShields = internal.shieldCharges;
    expect(startShields).toBe(4);
    // Dormant plume -> no collision / shield untouched
    internal.hazards = [{ id: 1, kind: 'plume', x: 195, baseX: 195, y: 500, vx: 0, facing: 1, phase: TAU * 0.2, radius: 22, speed: 0.72 }];
    internal.checkCollisions();
    expect(internal.shieldCharges).toBe(startShields);
    expect(internal.phase).toBe('descending');
    // Telegraph plume -> no collision / shield untouched
    internal.hazards[0].phase = TAU * 0.55;
    internal.checkCollisions();
    expect(internal.shieldCharges).toBe(startShields);
    expect(internal.phase).toBe('descending');
    // Erupting plume -> consumes shield charge
    internal.hazards[0].phase = TAU * 0.8;
    internal.checkCollisions();
    expect(internal.shieldCharges).toBe(startShields - 1);

    // Endless deep spawns (>350m) produce stationary plumes with sane stats
    internal.hazards = [];
    internal.endless = true;
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    try {
      internal.spawnHazard(150, 380 * 32);
    } finally {
      spy.mockRestore();
    }
    expect(internal.hazards).toHaveLength(1);
    expect(internal.hazards[0]).toMatchObject({ kind: 'plume', vx: 0, radius: 22, speed: 0.72 });
  });

  it('applies Obsidian Bobber xpMult, Chum Satchel poolBonus, and reports poolsTriggered on snap', () => {
    const save = freshSave();
    save.level = 55;
    save.upgrades.line = 11;
    let out: DiveResult | null = null;
    const scene = new DiveScene((r) => {
      out = r;
    });
    scene.resize(390, 844);
    scene.start('caldera', save, { ...DEFAULT_DIVE_MODIFIERS, effectiveSkill: 450, xpMult: 1.1, poolBonus: 2 });
    const internal = scene as unknown as {
      pools: unknown[];
      poolsTriggered: number;
      phase: string;
      phaseTimer: number;
      hookY: number;
      update(dt: number): void;
    };
    expect(internal.pools.length).toBeGreaterThanOrEqual(3);
    internal.poolsTriggered = 2;
    internal.phase = 'snapped';
    internal.phaseTimer = 0.01;
    internal.hookY = 300;
    internal.update(0.05);
    expect(out).not.toBeNull();
    expect((out as DiveResult | null)?.snapped).toBe(true);
    expect((out as DiveResult | null)?.poolsTriggered).toBe(2);

    // Surface path applies xpMult
    let surfOut: DiveResult | null = null;
    const surfScene = new DiveScene((r) => {
      surfOut = r;
    });
    surfScene.resize(390, 844);
    surfScene.start('shallow', save, { ...DEFAULT_DIVE_MODIFIERS, effectiveSkill: 450, xpMult: 1.5 });
    const surfInternal = surfScene as unknown as {
      phase: string;
      hookY: number;
      maxDepthReached: number;
      update(dt: number): void;
    };
    surfInternal.phase = 'reeling';
    surfInternal.hookY = 1;
    surfInternal.maxDepthReached = 100; // depthBonusXp = 60 -> *1.5 = 90
    surfInternal.update(0.05);
    expect(surfOut).not.toBeNull();
    expect((surfOut as DiveResult | null)?.xpGained).toBe(90);
  });

  it('enforces fashion_icon negative boundary and Tide Sovereign naming', () => {
    expect(ACHIEVEMENT_MAP.grandmaster_rank.name).toBe('Tide Sovereign');
    const s = freshSave();
    s.ownedDyes = ['natural', 'sunset', 'seafoam', 'orchid']; // only 3 non-natural
    s.ownedAccessories = ['none', 'bandana', 'snorkel', 'hibiscus', 'halo'];
    expect(ACHIEVEMENT_MAP.fashion_icon.check(s)).toBe(false);
    s.ownedDyes.push('ember');
    s.ownedAccessories = ['none', 'bandana', 'snorkel', 'hibiscus']; // only 3 non-none
    expect(ACHIEVEMENT_MAP.fashion_icon.check(s)).toBe(false);
    s.ownedAccessories.push('halo');
    expect(ACHIEVEMENT_MAP.fashion_icon.check(s)).toBe(true);
  });
});
