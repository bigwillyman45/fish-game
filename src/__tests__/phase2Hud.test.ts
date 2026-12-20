import { describe, expect, it } from 'vitest';
import { COMPANION_MAP } from '../data/companions';
import { REEF_GOALS } from '../data/milestones';
import { SUPPLIES } from '../data/catalog';
import { createDefaultSave, createFishInstance } from '../storage';
import { COACH_EMPTY_HAUL_TIP, shouldShowEmptyHaulTip } from '../ui/coaching';
import {
  COMPANION_MANAGE_HINT,
  EARN_PEARLS_HINT,
  formatBreezeClock,
  formatCompanionTapMessage,
  formatEmptyHaulLine,
  formatRosterSubtitle,
  getBreezeChipState,
  getEmptyWingGuidance,
  getNextGoalChip,
  getShopAffordHint,
  getTideChipState
} from '../ui/uiState';
import { makeResult } from './helpers';
import domSource from '../ui/dom.ts?raw';
import gameSource from '../game.ts?raw';

describe('Tide Blessing and Ocean Breeze HUD chips', () => {
  it('hides the tide chip below 50% and shows it at 50%+', () => {
    expect(getTideChipState({ tankCharge: 12, tideBlessingReady: false }).show).toBe(false);
    expect(getTideChipState({ tankCharge: 49, tideBlessingReady: false }).show).toBe(false);
    const half = getTideChipState({ tankCharge: 50, tideBlessingReady: false });
    expect(half).toMatchObject({ show: true, ready: false, text: 'Tide 50%' });
  });

  it('keeps chip existence stable while the percent text changes (text is patched, not keyed)', () => {
    const a = getTideChipState({ tankCharge: 61, tideBlessingReady: false });
    const b = getTideChipState({ tankCharge: 87, tideBlessingReady: false });
    expect(a.show).toBe(b.show);
    expect(a.text).not.toBe(b.text);
  });

  it('reads "Blessed cast ready" when the blessing is ready', () => {
    const ready = getTideChipState({ tankCharge: 100, tideBlessingReady: true });
    expect(ready).toMatchObject({ show: true, ready: true, text: 'Blessed cast ready' });
  });

  it('sanitizes bad charge values', () => {
    expect(getTideChipState({ tankCharge: Number.NaN, tideBlessingReady: false }).show).toBe(false);
  });

  it('shows the breeze chip only while the breeze runs, with an m:ss countdown', () => {
    expect(getBreezeChipState(0).show).toBe(false);
    expect(getBreezeChipState(-3).show).toBe(false);
    const on = getBreezeChipState(125.2);
    expect(on.show).toBe(true);
    expect(on.text).toBe('Breeze 2:06');
    expect(getBreezeChipState(59).text).toBe('Breeze 0:59');
    expect(formatBreezeClock(5)).toBe('0:05');
  });

  it('dom keys only the chip booleans and patches the text in place', () => {
    const src = domSource;
    expect(src).toContain('tideChip: getTideChipState(hud).show');
    expect(src).toContain('oceanBreezeActive: hud.oceanBreezeSec > 0');
    expect(src).not.toMatch(/liveKey[\s\S]{0,2500}getTideChipState\(hud\)\.text/);
    expect(src).toContain('this.tideChipTextEl.textContent !== text');
    expect(src).toContain('this.breezeChipTextEl.textContent !== text');
  });
});

describe('next goal chip', () => {
  it('points at the first Reef Goal on a fresh save', () => {
    const save = createDefaultSave();
    const chip = getNextGoalChip(save);
    expect(chip).not.toBeNull();
    expect(chip?.claimable).toBe(false);
    expect(chip?.title).toBe(REEF_GOALS[0].title);
    expect(chip?.label).toBe(`Next goal: ${REEF_GOALS[0].title} \u2192`);
  });

  it('switches to a claim label when the goal is complete', () => {
    const save = createDefaultSave();
    save.divesCompleted = 1;
    const chip = getNextGoalChip(save);
    expect(chip?.claimable).toBe(true);
    expect(chip?.label).toBe(`Goal ready: ${REEF_GOALS[0].title} - Claim`);
  });

  it('advances after a claim and hides once every goal is claimed', () => {
    const save = createDefaultSave();
    save.claimedGoals = [REEF_GOALS[0].id];
    expect(getNextGoalChip(save)?.title).toBe(REEF_GOALS[1].title);
    save.claimedGoals = REEF_GOALS.map((g) => g.id);
    expect(getNextGoalChip(save)).toBeNull();
  });
});

describe('empty wing guidance', () => {
  it('reports nothing elsewhere on a brand-new tank', () => {
    const save = createDefaultSave();
    save.tankFish = [];
    save.storedFish = [];
    const g = getEmptyWingGuidance(save);
    expect(g.empty).toBe(true);
    expect(g.hasFishElsewhere).toBe(false);
    expect(g.movable).toBeNull();
  });

  it('offers cove storage fish', () => {
    const save = createDefaultSave();
    save.tankFish = [];
    const stored = createFishInstance('glimmer_minnow');
    save.storedFish = [stored];
    const g = getEmptyWingGuidance(save);
    expect(g.storedCount).toBe(1);
    expect(g.movable).toEqual({ kind: 'stored', uid: stored.uid });
  });

  it('skips stored fish that are scouting and prefers other-wing fish', () => {
    const save = createDefaultSave();
    save.tankFish = [];
    const scout = createFishInstance('glimmer_minnow');
    save.storedFish = [scout];
    save.expeditions = [{ id: 'e1', routeId: 'reef_patrol', fishUid: scout.uid, startedAt: 0, endsAt: Date.now() + 99999 }];
    expect(getEmptyWingGuidance(save).movable).toBeNull();
    const wingFish = createFishInstance('glimmer_minnow');
    save.unlockedTanks = ['main', 'sanctuary'];
    save.tankWings = { sanctuary: { fish: [wingFish], activeTheme: 'lagoon', activeDecor: [], decorLayout: {} } };
    const g = getEmptyWingGuidance(save);
    expect(g.otherWingFish).toBe(1);
    expect(g.movable).toEqual({ kind: 'wing', uid: wingFish.uid, wingId: 'sanctuary' });
  });

  it('is not empty when the active wing has fish', () => {
    const save = createDefaultSave();
    save.tankFish = [createFishInstance('glimmer_minnow')];
    expect(getEmptyWingGuidance(save).empty).toBe(false);
  });
});

describe('wing-aware My Fish header', () => {
  it('omits "other wings" with a single wing', () => {
    const save = createDefaultSave();
    save.tankFish = [createFishInstance('glimmer_minnow'), createFishInstance('glimmer_minnow')];
    save.storedFish = [];
    expect(formatRosterSubtitle(save, 21)).toBe('2/21 in Lagoon \u00b7 0 in cove storage');
  });

  it('counts fish in other wings separately from the active wing', () => {
    const save = createDefaultSave();
    save.tankFish = Array.from({ length: 8 }, () => createFishInstance('glimmer_minnow'));
    save.unlockedTanks = ['main', 'sanctuary'];
    save.tankWings = {
      sanctuary: {
        fish: Array.from({ length: 5 }, () => createFishInstance('glimmer_minnow')),
        activeTheme: 'lagoon', activeDecor: [], decorLayout: {}
      }
    };
    save.storedFish = [];
    expect(formatRosterSubtitle(save, 21)).toBe('8/21 in Lagoon \u00b7 5 in other wings \u00b7 0 in cove storage');
  });

  it('omits "other wings" when the other wing is empty', () => {
    const save = createDefaultSave();
    save.unlockedTanks = ['main', 'sanctuary'];
    save.tankWings = { sanctuary: { fish: [], activeTheme: 'lagoon', activeDecor: [], decorLayout: {} } };
    save.storedFish = [createFishInstance('glimmer_minnow')];
    expect(formatRosterSubtitle(save, 21)).not.toContain('other wings');
    expect(formatRosterSubtitle(save, 21)).toContain('1 in cove storage');
  });
});

describe('shop affordability hint', () => {
  it('suggests an affordable supply on other tabs when nothing here is affordable', () => {
    const save = createDefaultSave();
    save.pearls = 9; // Fish Flakes (8) only
    const hint = getShopAffordHint(save, 'tank');
    expect(hint).toBe('You can afford: 5 Fish Flakes (8)');
  });

  it('points at earning pearls when nothing is affordable anywhere', () => {
    const save = createDefaultSave();
    save.pearls = 0;
    expect(getShopAffordHint(save, 'supplies')).toBe(`${EARN_PEARLS_HINT}.`);
    expect(getShopAffordHint(save, 'gear')).toBe(`${EARN_PEARLS_HINT}.`);
  });

  it('stays silent when something on the tab is affordable', () => {
    const save = createDefaultSave();
    save.pearls = Math.min(...SUPPLIES.filter((s) => s.requiredLevel <= save.level).map((s) => s.cost));
    expect(getShopAffordHint(save, 'supplies')).toBeNull();
  });

  it('never hints on the Dock tab', () => {
    expect(getShopAffordHint(createDefaultSave(), 'dock')).toBeNull();
  });
});

describe('copy polish', () => {
  it('companion tap message points at Shop > Tank > Companions', () => {
    const c = COMPANION_MAP.hermit_crab;
    const msg = formatCompanionTapMessage(c);
    expect(msg).toContain(c.name);
    expect(msg).toContain(c.bonusLabel);
    expect(msg.endsWith(COMPANION_MANAGE_HINT)).toBe(true);
    expect(COMPANION_MANAGE_HINT).toBe('Manage in Shop > Tank > Companions');
  });

  it('game.ts routes the companion tap through the helper and queueToast', () => {
    const src = gameSource;
    expect(src).toContain('this.queueToast(formatCompanionTapMessage(c))');
  });

  it('empty haul copy is not redundant with the coaching tip', () => {
    const save = createDefaultSave();
    save.divesCompleted = 1;
    const empty = makeResult({ catches: [] });
    const tip = shouldShowEmptyHaulTip(save, empty);
    expect(tip).toBe(true);
    expect(formatEmptyHaulLine(tip)).toBe('Empty hook this time.');
    expect(COACH_EMPTY_HAUL_TIP.length).toBeGreaterThan(10);
    save.divesCompleted = 40;
    const later = shouldShowEmptyHaulTip(save, empty);
    expect(later).toBe(false);
    expect(formatEmptyHaulLine(later)).toContain('line up fish on the way up');
  });
});
