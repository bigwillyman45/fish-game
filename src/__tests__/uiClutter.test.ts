import { describe, expect, it } from 'vitest';
import { HUNGRY_THRESHOLD, SPECIES_MAP } from '../data/catalog';
import { LURE_LIST, DERBY_CASTS, getDateKey, getWeekKey } from '../data/fishing';
import { createDefaultSave, createFishInstance } from '../storage';
import type { OrderSlot, SaveState, ShopTab } from '../types';
import {
  getDiveAbilityVisibility,
  getNotificationSummary,
  getOwnedLureIds,
  resolveShopSection,
  sortOrdersForDisplay
} from '../ui/uiState';
import type {
  DockSubTab,
  GearSubTab,
  GuideTab,
  NotificationSummary,
  RosterTab,
  SpeciesView,
  TankSubTab
} from '../ui/uiState';

function makeOrder(
  id: string,
  progress: number,
  target: number,
  kind: OrderSlot['kind'] = 'dive_pearls'
): OrderSlot {
  return {
    id,
    kind,
    title: `Order ${id}`,
    description: `Description ${id}`,
    target,
    progress,
    rewardPearls: 25,
    rewardXp: 20
  };
}

// ---------------------------------------------------------------------------
// Exported tab/view types & NotificationSummary contract
// ---------------------------------------------------------------------------

describe('uiState exported types', () => {
  it('exposes the tab and view unions', () => {
    const rosterTabs: RosterTab[] = ['fish', 'hatchery', 'expeditions'];
    const guideTabs: GuideTab[] = ['species', 'ocean', 'museum', 'awards'];
    const gearTabs: GearSubTab[] = ['upgrades', 'lures', 'bobbers', 'craft'];
    const tankTabs: TankSubTab[] = ['decor', 'companions', 'themes', 'wings'];
    const dockTabs: DockSubTab[] = ['tasks', 'trainer'];
    const speciesViews: SpeciesView[] = ['guide', 'morphs', 'leviathans'];
    expect(rosterTabs).toHaveLength(3);
    expect(guideTabs).toHaveLength(4);
    expect(gearTabs).toHaveLength(4);
    expect(tankTabs).toHaveLength(4);
    expect(dockTabs).toHaveLength(2);
    expect(speciesViews).toHaveLength(3);
  });
});

describe('getNotificationSummary', () => {
  it('reports all clear on a fresh save', () => {
    const summary: NotificationSummary = getNotificationSummary(createDefaultSave());
    expect(summary).toEqual({
      dockCount: 0,
      rosterCount: 0,
      hatcheryCount: 0,
      expeditionsCount: 0,
      museumCount: 0,
      hasHungryFish: false,
      canTrainRank: false,
      derbyClaimable: false,
      eggReady: false,
      visitorClaimable: false,
      waterNeedsClean: false,
      tideBlessingReady: false,
      goalClaimable: false
    });
    expect(Object.keys(summary).sort()).toEqual([
      'canTrainRank',
      'derbyClaimable',
      'dockCount',
      'eggReady',
      'expeditionsCount',
      'goalClaimable',
      'hasHungryFish',
      'hatcheryCount',
      'museumCount',
      'rosterCount',
      'tideBlessingReady',
      'visitorClaimable',
      'waterNeedsClean'
    ]);
  });

  it('flags hungry fish below HUNGRY_THRESHOLD in the active tank', () => {
    const s = createDefaultSave();
    s.tankFish[0].hunger = HUNGRY_THRESHOLD;
    expect(getNotificationSummary(s).hasHungryFish).toBe(false);
    s.tankFish[0].hunger = HUNGRY_THRESHOLD - 0.1;
    expect(getNotificationSummary(s).hasHungryFish).toBe(true);
    s.tankFish[0].hunger = 0;
    expect(getNotificationSummary(s).hasHungryFish).toBe(true);

    // hungry stored fish do not count
    const stored = createDefaultSave();
    stored.storedFish = [{ ...createFishInstance('tangerine_clown', 1), hunger: 5 }];
    expect(getNotificationSummary(stored).hasHungryFish).toBe(false);

    // any hungry fish among several active fish counts
    const many = createDefaultSave();
    many.tankFish.push({ ...createFishInstance('lagoon_tang', 1), hunger: 10 });
    expect(getNotificationSummary(many).hasHungryFish).toBe(true);
  });

  it('flags water needing cleaning below 85 (missing defaults to 100)', () => {
    const s = createDefaultSave();
    expect(getNotificationSummary(s).waterNeedsClean).toBe(false);
    s.waterQuality = 85;
    expect(getNotificationSummary(s).waterNeedsClean).toBe(false);
    s.waterQuality = 84.9;
    expect(getNotificationSummary(s).waterNeedsClean).toBe(true);
    s.waterQuality = 40;
    expect(getNotificationSummary(s).waterNeedsClean).toBe(true);

    const missing = createDefaultSave();
    delete (missing as Partial<SaveState>).waterQuality;
    expect(getNotificationSummary(missing).waterNeedsClean).toBe(false);
    missing.waterQuality = Number.NaN;
    expect(getNotificationSummary(missing).waterNeedsClean).toBe(false);
  });

  it('flags Tide Blessing ready at 100 charge', () => {
    const s = createDefaultSave();
    s.tankCharge = 99;
    expect(getNotificationSummary(s).tideBlessingReady).toBe(false);
    s.tankCharge = 100;
    expect(getNotificationSummary(s).tideBlessingReady).toBe(true);
    s.tankCharge = 0;
    expect(getNotificationSummary(s).tideBlessingReady).toBe(false);
  });

  it('flags canTrainRank from getTrainSkillState and adds it to dockCount', () => {
    const s = createDefaultSave();
    s.anglerSkill = 74;
    s.skillRank = 0;
    s.level = 8;
    s.pearls = 120;
    expect(getNotificationSummary(s).canTrainRank).toBe(false);

    s.anglerSkill = 75;
    let summary = getNotificationSummary(s);
    expect(summary.canTrainRank).toBe(true);
    expect(summary.dockCount).toBe(1);

    s.pearls = 119;
    summary = getNotificationSummary(s);
    expect(summary.canTrainRank).toBe(false);
    expect(summary.dockCount).toBe(0);

    s.pearls = 120;
    s.level = 7;
    expect(getNotificationSummary(s).canTrainRank).toBe(false);
  });

  it('counts a claimable daily quest (unclaimed + complete) in dockCount', () => {
    const s = createDefaultSave();
    s.daily = { dateKey: '2026-06-17', questId: 'land_fish_3', progress: 2, claimed: false };
    expect(getNotificationSummary(s).dockCount).toBe(0);

    s.daily.progress = 3;
    expect(getNotificationSummary(s).dockCount).toBe(1);

    s.daily.progress = 5;
    expect(getNotificationSummary(s).dockCount).toBe(1);

    s.daily.claimed = true;
    expect(getNotificationSummary(s).dockCount).toBe(0);
  });

  it('counts completed harbor orders in dockCount', () => {
    const s = createDefaultSave();
    expect(s.orders.length).toBeGreaterThanOrEqual(2);
    expect(getNotificationSummary(s).dockCount).toBe(0);

    s.orders[0].progress = s.orders[0].target;
    expect(getNotificationSummary(s).dockCount).toBe(1);

    s.orders[1].progress = s.orders[1].target;
    expect(getNotificationSummary(s).dockCount).toBe(2);
  });

  it('detects a claimable derby reward and ignores ineligible or stale derbies', () => {
    const s = createDefaultSave();
    s.derby = {
      weekKey: getWeekKey(),
      active: false,
      castsUsed: DERBY_CASTS,
      score: 200,
      bestScore: 200,
      rewardTier: 2,
      rewarded: false
    };
    let summary = getNotificationSummary(s);
    expect(summary.derbyClaimable).toBe(true);
    expect(summary.dockCount).toBe(1);

    s.derby.active = true;
    expect(getNotificationSummary(s).derbyClaimable).toBe(false);
    s.derby.active = false;

    s.derby.castsUsed = DERBY_CASTS - 1;
    expect(getNotificationSummary(s).derbyClaimable).toBe(false);
    s.derby.castsUsed = DERBY_CASTS;

    s.derby.rewardTier = 0;
    expect(getNotificationSummary(s).derbyClaimable).toBe(false);
    s.derby.rewardTier = 3;

    s.derby.rewarded = true;
    expect(getNotificationSummary(s).derbyClaimable).toBe(false);
    s.derby.rewarded = false;

    // stale week resets via ensureDerbyWeek -> not claimable
    s.derby.weekKey = '2020-01-06';
    expect(getNotificationSummary(s).derbyClaimable).toBe(false);
  });

  it('sums all four Dock sources into dockCount', () => {
    const s = createDefaultSave();
    s.anglerSkill = 75;
    s.skillRank = 0;
    s.level = 8;
    s.pearls = 120;
    s.daily = { dateKey: '2026-06-17', questId: 'land_fish_3', progress: 3, claimed: false };
    s.orders[0].progress = s.orders[0].target;
    s.derby = {
      weekKey: getWeekKey(),
      active: false,
      castsUsed: DERBY_CASTS,
      score: 130,
      bestScore: 130,
      rewardTier: 1,
      rewarded: false
    };
    const summary = getNotificationSummary(s);
    expect(summary.canTrainRank).toBe(true);
    expect(summary.derbyClaimable).toBe(true);
    expect(summary.dockCount).toBe(4);
  });

  it('detects a ready egg and counts it in hatchery/roster counts', () => {
    const s = createDefaultSave();
    s.breeding = {
      parentA: 'a',
      parentB: 'b',
      startedAt: 1000,
      readyAt: 5000,
      babySpeciesId: 'tangerine_clown',
      babyMorph: 'normal',
      babySize: 1
    };
    expect(getNotificationSummary(s, 4999).eggReady).toBe(false);
    expect(getNotificationSummary(s, 4999).hatcheryCount).toBe(0);

    let summary = getNotificationSummary(s, 5000);
    expect(summary.eggReady).toBe(true);
    expect(summary.hatcheryCount).toBe(1);
    expect(summary.rosterCount).toBe(1);

    summary = getNotificationSummary(s, 9000);
    expect(summary.eggReady).toBe(true);

    // readyAt 0 means ready immediately
    s.breeding.readyAt = 0;
    expect(getNotificationSummary(s, 1).eggReady).toBe(true);
  });

  it('detects a claimable visitor request', () => {
    const s = createDefaultSave();
    s.visitor = { ...s.visitor!, requestKind: 'show_rare', rewardPearls: 35, claimed: false };
    // starter fish is common -> not met
    expect(getNotificationSummary(s).visitorClaimable).toBe(false);

    s.tankFish = [createFishInstance('cloud_puffer', 1)]; // rare
    let summary = getNotificationSummary(s);
    expect(summary.visitorClaimable).toBe(true);
    expect(summary.hatcheryCount).toBe(1);
    expect(summary.rosterCount).toBe(1);

    s.visitor.claimed = true;
    summary = getNotificationSummary(s);
    expect(summary.visitorClaimable).toBe(false);
    expect(summary.hatcheryCount).toBe(0);

    s.visitor = null;
    expect(getNotificationSummary(s).visitorClaimable).toBe(false);
  });

  it('counts ready expeditions and combines hatchery + expeditions into rosterCount', () => {
    const s = createDefaultSave();
    const f1 = createFishInstance('tangerine_clown', 1);
    const f2 = createFishInstance('lagoon_tang', 1);
    s.storedFish = [f1, f2];
    s.expeditions = [
      { id: 'exp_1', routeId: 'reef_patrol', fishUid: f1.uid, startedAt: 0, endsAt: 1000 },
      { id: 'exp_2', routeId: 'reef_patrol', fishUid: f2.uid, startedAt: 0, endsAt: 2000 }
    ];
    let summary = getNotificationSummary(s, 999);
    expect(summary.expeditionsCount).toBe(0);
    expect(summary.rosterCount).toBe(0);

    summary = getNotificationSummary(s, 1000);
    expect(summary.expeditionsCount).toBe(1);
    expect(summary.rosterCount).toBe(1);

    summary = getNotificationSummary(s, 5000);
    expect(summary.expeditionsCount).toBe(2);
    expect(summary.rosterCount).toBe(2);
  });

  it('combines egg, visitor and expedition counts into rosterCount', () => {
    const s = createDefaultSave();
    s.visitor = { ...s.visitor!, requestKind: 'show_rare', rewardPearls: 35, claimed: false };
    s.tankFish = [createFishInstance('cloud_puffer', 1)];
    s.breeding = {
      parentA: 'a',
      parentB: 'b',
      startedAt: 1000,
      readyAt: 2000,
      babySpeciesId: 'tangerine_clown',
      babyMorph: 'normal',
      babySize: 1
    };
    const f1 = createFishInstance('tangerine_clown', 1);
    const f2 = createFishInstance('lagoon_tang', 1);
    s.storedFish = [f1, f2];
    s.expeditions = [
      { id: 'exp_1', routeId: 'reef_patrol', fishUid: f1.uid, startedAt: 0, endsAt: 1000 },
      { id: 'exp_2', routeId: 'reef_patrol', fishUid: f2.uid, startedAt: 0, endsAt: 5000 }
    ];
    const summary = getNotificationSummary(s, 3000);
    expect(summary.eggReady).toBe(true);
    expect(summary.visitorClaimable).toBe(true);
    expect(summary.hatcheryCount).toBe(2);
    expect(summary.expeditionsCount).toBe(1);
    expect(summary.rosterCount).toBe(3);
  });

  it('counts claimable museum milestones', () => {
    const s = createDefaultSave();
    expect(getNotificationSummary(s).museumCount).toBe(0);

    s.museumFame = 149;
    expect(getNotificationSummary(s).museumCount).toBe(0);

    s.museumFame = 400; // milestones 0 (150) and 1 (400)
    expect(getNotificationSummary(s).museumCount).toBe(2);

    s.museumClaimed = [0];
    expect(getNotificationSummary(s).museumCount).toBe(1);

    s.museumFame = 4999;
    expect(getNotificationSummary(s).museumCount).toBe(4);

    s.museumClaimed = [0, 1, 2, 3, 4];
    expect(getNotificationSummary(s).museumCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// resolveShopSection
// ---------------------------------------------------------------------------

describe('resolveShopSection', () => {
  it('maps the legacy themes tab to decor -> themes', () => {
    expect(resolveShopSection('themes', 'decor')).toEqual({ topTab: 'decor', tankSub: 'themes' });
    expect(resolveShopSection('themes', 'wings')).toEqual({ topTab: 'decor', tankSub: 'themes' });
    expect(resolveShopSection('themes', 'companions')).toEqual({ topTab: 'decor', tankSub: 'themes' });
  });

  it('passes other tabs through while preserving currentTankSub', () => {
    expect(resolveShopSection('supplies', 'themes')).toEqual({ topTab: 'supplies', tankSub: 'themes' });
    expect(resolveShopSection('upgrades', 'wings')).toEqual({ topTab: 'upgrades', tankSub: 'wings' });
    expect(resolveShopSection('angler', 'companions')).toEqual({ topTab: 'angler', tankSub: 'companions' });
    expect(resolveShopSection('decor', 'themes')).toEqual({ topTab: 'decor', tankSub: 'themes' });
    expect(resolveShopSection('decor', 'decor')).toEqual({ topTab: 'decor', tankSub: 'decor' });
  });

  it('always returns a valid top tab for every ShopTab', () => {
    const tabs: ShopTab[] = ['supplies', 'upgrades', 'angler', 'decor', 'themes'];
    const subs: TankSubTab[] = ['decor', 'companions', 'themes', 'wings'];
    for (const tab of tabs) {
      for (const sub of subs) {
        const out = resolveShopSection(tab, sub);
        expect(['supplies', 'upgrades', 'decor', 'angler']).toContain(out.topTab);
        expect(subs).toContain(out.tankSub);
        if (tab === 'themes') {
          expect(out).toEqual({ topTab: 'decor', tankSub: 'themes' });
        } else {
          expect(out).toEqual({ topTab: tab, tankSub: sub });
        }
      }
    }
  });
});

// ---------------------------------------------------------------------------
// getDiveAbilityVisibility
// ---------------------------------------------------------------------------

describe('getDiveAbilityVisibility', () => {
  it('hides both abilities and the bar for Lv 1-4 without a leviathan', () => {
    expect(getDiveAbilityVisibility({ tugUnlocked: false, steadyUnlocked: false, bossName: null })).toEqual({
      showTug: false,
      showSteady: false,
      showBar: false
    });
  });

  it('Lv 1-4 Leviathan parry: reveals Tug during a leviathan encounter', () => {
    expect(
      getDiveAbilityVisibility({ tugUnlocked: false, steadyUnlocked: false, bossName: 'The Snapping King' })
    ).toEqual({ showTug: true, showSteady: false, showBar: true });
    expect(
      getDiveAbilityVisibility({ tugUnlocked: false, steadyUnlocked: false, bossName: 'Kelpback Colossus' })
    ).toEqual({ showTug: true, showSteady: false, showBar: true });
  });

  it('Lv 5-11: shows Tug (and bar) but not Steady', () => {
    expect(getDiveAbilityVisibility({ tugUnlocked: true, steadyUnlocked: false, bossName: null })).toEqual({
      showTug: true,
      showSteady: false,
      showBar: true
    });
    expect(
      getDiveAbilityVisibility({ tugUnlocked: true, steadyUnlocked: false, bossName: 'Abyssal Maw' })
    ).toEqual({ showTug: true, showSteady: false, showBar: true });
  });

  it('Lv 12+: shows both abilities and the bar', () => {
    expect(getDiveAbilityVisibility({ tugUnlocked: true, steadyUnlocked: true, bossName: null })).toEqual({
      showTug: true,
      showSteady: true,
      showBar: true
    });
    expect(
      getDiveAbilityVisibility({ tugUnlocked: true, steadyUnlocked: true, bossName: 'The Magma Sovereign' })
    ).toEqual({ showTug: true, showSteady: true, showBar: true });
  });

  it('shows only Steady/bar if somehow Steady is unlocked without Tug', () => {
    expect(getDiveAbilityVisibility({ tugUnlocked: false, steadyUnlocked: true, bossName: null })).toEqual({
      showTug: false,
      showSteady: true,
      showBar: true
    });
  });

  it('treats an empty bossName as no encounter', () => {
    expect(getDiveAbilityVisibility({ tugUnlocked: false, steadyUnlocked: false, bossName: '' })).toEqual({
      showTug: false,
      showSteady: false,
      showBar: false
    });
  });
});

// ---------------------------------------------------------------------------
// getOwnedLureIds
// ---------------------------------------------------------------------------

describe('getOwnedLureIds', () => {
  it('returns an empty list on a fresh save', () => {
    expect(getOwnedLureIds(createDefaultSave())).toEqual([]);
  });

  it('lists owned lures in LURE_LIST order', () => {
    const s = createDefaultSave();
    s.lures.glimmer = 1;
    s.lures.deep = 2;
    s.lures.feast_chum = 1;
    expect(getOwnedLureIds(s)).toEqual(['glimmer', 'deep', 'feast_chum']);
    expect(LURE_LIST.map((l) => l.id)).toEqual([
      'glimmer',
      'siren',
      'deep',
      'pearl',
      'leviathan_bait',
      'feast_chum'
    ]);

    for (const l of LURE_LIST) s.lures[l.id] = 1;
    expect(getOwnedLureIds(s)).toEqual(LURE_LIST.map((l) => l.id));
  });

  it('ignores zero/negative counts, missing keys and the selected lure', () => {
    const s = createDefaultSave();
    s.selectedLure = 'siren';
    expect(getOwnedLureIds(s)).toEqual([]);

    s.lures.siren = 0;
    s.lures.pearl = -3;
    expect(getOwnedLureIds(s)).toEqual([]);

    s.lures.pearl = 2;
    expect(getOwnedLureIds(s)).toEqual(['pearl']);

    s.lures = { glimmer: 1 } as SaveState['lures'];
    expect(getOwnedLureIds(s)).toEqual(['glimmer']);
  });

  it('returns a fresh array', () => {
    const s = createDefaultSave();
    s.lures.glimmer = 1;
    const ids = getOwnedLureIds(s);
    ids.push('siren');
    expect(getOwnedLureIds(s)).toEqual(['glimmer']);
  });
});

// ---------------------------------------------------------------------------
// sortOrdersForDisplay
// ---------------------------------------------------------------------------

describe('sortOrdersForDisplay', () => {
  it('puts complete orders first while keeping stable order inside each group', () => {
    const a = makeOrder('a', 0, 5); // incomplete
    const b = makeOrder('b', 5, 5); // complete
    const c = makeOrder('c', 2, 5); // incomplete
    const d = makeOrder('d', 9, 5); // complete (over target)
    const orders = [a, b, c, d];
    const sorted = sortOrdersForDisplay(orders);
    expect(sorted.map((o) => o.id)).toEqual(['b', 'd', 'a', 'c']);
    // original array untouched
    expect(orders.map((o) => o.id)).toEqual(['a', 'b', 'c', 'd']);
    // new array reference
    expect(sorted).not.toBe(orders);
    expect(sorted[0]).toBe(b);
    expect(sorted[2]).toBe(a);
  });

  it('handles all-complete, all-incomplete and empty lists', () => {
    const complete = [makeOrder('x', 3, 3), makeOrder('y', 4, 3)];
    expect(sortOrdersForDisplay(complete).map((o) => o.id)).toEqual(['x', 'y']);

    const incomplete = [makeOrder('x', 0, 3), makeOrder('y', 2, 3)];
    expect(sortOrdersForDisplay(incomplete).map((o) => o.id)).toEqual(['x', 'y']);

    expect(sortOrdersForDisplay([])).toEqual([]);
  });

  it('works on real generated harbor orders', () => {
    const orders = createDefaultSave().orders;
    expect(orders.length).toBeGreaterThanOrEqual(2);
    orders[1].progress = orders[1].target;
    const sorted = sortOrdersForDisplay(orders);
    expect(sorted[0].id).toBe(orders[1].id);
    expect(sorted).toHaveLength(orders.length);
    expect(sorted[0].progress).toBeGreaterThanOrEqual(sorted[0].target);
  });
});

// Reference SPECIES_MAP to make sure test fixtures stay aligned with catalog.
describe('catalog sanity for UI tests', () => {
  it('cloud_puffer is rare (visitor showcase fixture)', () => {
    expect(SPECIES_MAP.cloud_puffer.rarity).toBe('rare');
    expect(getDateKey).toBeTypeOf('function');
  });
});
