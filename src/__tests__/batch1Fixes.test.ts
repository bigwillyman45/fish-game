import { describe, expect, it } from 'vitest';
import {
  formatWaterClarity,
  getWaterClarityMultiplier,
  getWaterClarityTier
} from '../data/ecosystem';
import { createFishInstance } from '../storage';
import {
  formatLureOptionLabel,
  getCompanionStateLabel,
  getCompanionToggleLabel,
  getExpeditionDispatchPreview,
  getXpBarPercent,
  resolveShopSection
} from '../ui/uiState';
import type { ExpeditionRouteId, FishInstance } from '../types';
import domSource from '../ui/dom.ts?raw';
import gameSource from '../game.ts?raw';
import { freshSave } from './helpers';

// QA Batch 1 fix pass: regression tests for D-01, D-02, D-03, D-04, D-05 and O-6.
// Pure helpers are unit-tested directly; DOM/CSS-only contracts (which Vitest's node
// environment cannot render) are asserted against the source AND verified in a real
// browser via the QA harness scripts under `qa/batch1-*.mjs`.

function fish(speciesId: string, uid: string, over: Partial<FishInstance> = {}): FishInstance {
  return { ...createFishInstance(speciesId, 1), uid, hunger: 90, xp: 0, ...over };
}

// ---------------------------------------------------------------------------
// D-01 Companion toggle labels
// ---------------------------------------------------------------------------

describe('D-01 companion toggle labels are action verbs with a separate state badge', () => {
  it('active companions offer "Rest"; resting companions offer "Wake"', () => {
    expect(getCompanionToggleLabel(true)).toBe('Rest');
    expect(getCompanionToggleLabel(false)).toBe('Wake');
  });

  it('state badges read Active / Resting, never the old action-like "Rest"', () => {
    expect(getCompanionStateLabel(true)).toBe('Active');
    expect(getCompanionStateLabel(false)).toBe('Resting');
    expect(['Active', 'Resting']).not.toContain(getCompanionToggleLabel(false));
  });

  it('dom.ts uses the helpers and drops the old Active/Rest toggle expression', () => {
    expect(domSource).toContain('getCompanionToggleLabel(active)');
    expect(domSource).toContain('getCompanionStateLabel(active)');
    expect(domSource).not.toContain("active ? 'Active' : 'Rest'");
    expect(domSource).toContain('companion-state-badge');
    expect(domSource).toContain('(currently ${stateLabel.toLowerCase()})');
  });
});

// ---------------------------------------------------------------------------
// D-02 Lure picker option labels
// ---------------------------------------------------------------------------

describe('D-02 concise lure picker labels (name + count + rank hint)', () => {
  it('omits the redundant icon and keeps the count', () => {
    expect(formatLureOptionLabel('glimmer', 2, false)).toBe('Glimmer Lure ×2');
    expect(formatLureOptionLabel('pearl', 14, false)).toBe('Pearl Magnet Lure ×14');
  });

  it("keeps Worker B's rank hint when the player's rank is below the lure's requirement", () => {
    expect(formatLureOptionLabel('leviathan_bait', 2, true)).toBe('Leviathan Bell ×2 · Expert req');
    expect(formatLureOptionLabel('feast_chum', 1, true)).toBe('Chum Satchel ×1 · Artisan req');
    expect(formatLureOptionLabel('deep', 3, false)).toBe('Deep Diver Lure ×3');
  });

  it('sanitizes odd counts and unknown ids', () => {
    expect(formatLureOptionLabel('glimmer', Number.NaN, false)).toBe('Glimmer Lure ×0');
    expect(formatLureOptionLabel('glimmer', -4, false)).toBe('Glimmer Lure ×0');
    expect(formatLureOptionLabel('glimmer', 2.9, false)).toBe('Glimmer Lure ×2');
    expect(formatLureOptionLabel('not_a_lure' as never, 1, true)).toBe('not_a_lure ×1');
  });

  it('dom.ts renders options via the helper and keeps B-04 refusal snap-back', () => {
    expect(domSource).toContain('formatLureOptionLabel(id, save.lures[id] ?? 0, rankLocked)');
    expect(domSource).not.toContain('${def?.icon ?? \'\'} ${def?.name ?? id} ×');
    expect(domSource).toContain('el.value = save.selectedLure ?? \'\';');
    expect(domSource).toContain('this.actions.onSelectLure(value ? (value as LureId) : null);');
  });
});

// ---------------------------------------------------------------------------
// D-03 Shop default tab
// ---------------------------------------------------------------------------

describe('D-03 Shop defaults to the Supplies tab', () => {
  it('game.ts initialises shopTab to supplies (not upgrades)', () => {
    expect(gameSource).toContain("private shopTab: ShopTab = 'supplies';");
    expect(gameSource).not.toContain("private shopTab: ShopTab = 'upgrades';");
  });

  it('resolveShopSection keeps supplies as the Supplies top tab', () => {
    expect(resolveShopSection('supplies', 'wings')).toEqual({ topTab: 'supplies', tankSub: 'wings' });
  });
});

// ---------------------------------------------------------------------------
// D-04 Water clarity label rounding
// ---------------------------------------------------------------------------

describe('D-04 water clarity tier and pearl multiplier use the same raw value', () => {
  it('boundary 79.4 / 79.6 / 80.0', () => {
    expect(formatWaterClarity(79.4)).toEqual({ percent: 79, tier: 'clear', label: 'Clear', text: '79% · Clear' });
    expect(formatWaterClarity(79.6)).toEqual({ percent: 80, tier: 'clear', label: 'Clear', text: '80% · Clear' });
    expect(formatWaterClarity(80.0)).toEqual({ percent: 80, tier: 'sparkling', label: 'Sparkling', text: '80% · Sparkling' });
    // raw 79.6 still shows 80% but the label is Clear, matching the 1.0x Clear multiplier
    expect(getWaterClarityTier(79.6)).toBe('clear');
    expect(getWaterClarityMultiplier(79.6)).toBe(1);
    expect(getWaterClarityTier(80)).toBe('sparkling');
    expect(getWaterClarityMultiplier(80)).toBe(1.15);
  });

  it('clear/cloudy boundary at 60 and clamping at the 40..100 rails', () => {
    expect(formatWaterClarity(59.9)).toEqual({ percent: 60, tier: 'cloudy', label: 'Cloudy', text: '60% · Cloudy' });
    expect(getWaterClarityMultiplier(59.6)).toBe(0.85);
    expect(formatWaterClarity(60)).toEqual({ percent: 60, tier: 'clear', label: 'Clear', text: '60% · Clear' });
    expect(formatWaterClarity(40).text).toBe('40% · Cloudy');
    expect(formatWaterClarity(12).percent).toBe(40);
    expect(formatWaterClarity(140).percent).toBe(100);
  });

  it('missing/invalid values default to sparkling 100%', () => {
    expect(formatWaterClarity(Number.NaN).text).toBe('100% · Sparkling');
    expect(formatWaterClarity(undefined as unknown as number).tier).toBe('sparkling');
    expect(getWaterClarityMultiplier(Number.NaN)).toBe(1.15);
  });

  it('label and multiplier agree across the whole 40..100 range', () => {
    for (let q = 40; q <= 100.0001; q += 0.05) {
      const v = Math.round(q * 100) / 100;
      const { tier, label } = formatWaterClarity(v);
      const mult = getWaterClarityMultiplier(v);
      expect(tier).toBe(getWaterClarityTier(v));
      if (tier === 'sparkling') {
        expect(label).toBe('Sparkling');
        expect(mult).toBe(1.15);
      } else if (tier === 'clear') {
        expect(label).toBe('Clear');
        expect(mult).toBe(1);
      } else {
        expect(label).toBe('Cloudy');
        expect(mult).toBe(0.85);
      }
    }
  });

  it('dom.ts formats the eco card with formatWaterClarity instead of pre-rounding', () => {
    expect(domSource).toContain('formatWaterClarity(hud.waterQuality)');
    expect(domSource).not.toContain('private clarityLabel(');
    expect(domSource).not.toContain('this.clarityLabel(');
  });
});

// ---------------------------------------------------------------------------
// D-05 HUD quiet in-place updates
// ---------------------------------------------------------------------------

describe('D-05 HUD rebuild key excludes values that are patched in place', () => {
  it('getXpBarPercent rounds, clamps and pins max level to 100%', () => {
    expect(getXpBarPercent(1, 10, 40, 60)).toBe(25);
    expect(getXpBarPercent(1, 9, 40, 60)).toBe(23);
    expect(getXpBarPercent(1, 999, 40, 60)).toBe(100);
    expect(getXpBarPercent(1, -5, 40, 60)).toBe(0);
    expect(getXpBarPercent(1, 5, 0, 60)).toBe(100);
    expect(getXpBarPercent(60, 0, 0, 60)).toBe(100);
  });

  it('charge bucket, water bucket, raw xp and pending-pearl count are not in the rebuild keys', () => {
    expect(domSource).not.toContain('chargeBucket');
    expect(domSource).not.toContain('waterBucket');
    expect(domSource).not.toContain('ppPart');
    expect(domSource).not.toContain('xp: hud.xp,');
    // structural live ticks stay keyed so badges/buttons still rebuild when they appear
    for (const key of ['tideBlessingReady', 'waterNeedsClean', 'hfc', 'dockCount', 'rosterCount', 'hasHungryFish']) {
      expect(domSource).toContain(key);
    }
  });

  it('live patchers cover XP fill and the pending-pearl Collect pill', () => {
    expect(domSource).toContain("this.xpFillEl = top.querySelector('.level-xp-fill');");
    expect(domSource).toContain('this.xpFillEl.style.width = `${pct}%`;');
    expect(domSource).toContain('this.syncCollectPill(hud);');
    expect(domSource).toContain('private syncCollectPill(hud: HudSnapshot): void');
    expect(domSource).toContain('wrap.insertBefore(colBtn, wrap.firstChild);');
    expect(domSource).toContain('this.collectPillEl.remove();');
  });

  it('preserves the pending-confirm / typing hold contract', () => {
    expect(domSource).toContain('const holdLive = !!this.confirmAction || this.confirmReset || this.isEditingText();');
    expect(domSource).toContain('if (holdLive && holdBase === this.renderedHoldBase) {');
    expect(domSource).toContain('if (gameKey !== this.lastStateKey) this.confirmAction = null;');
  });
});

// ---------------------------------------------------------------------------
// O-6 Expedition dispatch affinity preview
// ---------------------------------------------------------------------------

describe('O-6 expedition dispatch preview refreshes route description and affinity hint per scout fish', () => {
  function expSave() {
    const s = freshSave();
    s.level = 10;
    s.storedFish = [
      fish('lagoon_tang', 'f_tang', { nickname: 'Tango' }),
      fish('moss_minnow', 'f_moss', { nickname: 'Mossy' })
    ];
    s.expeditions = [];
    return s;
  }

  it('route line carries the route description and base payout', () => {
    const s = expSave();
    const p = getExpeditionDispatchPreview(s, 'wreck_salvage', 'f_tang');
    expect(p).not.toBeNull();
    expect(p!.routeLine).toBe('Sifts sunken hulls for salvaged relics and spare tackle. (+95 pearls · +3 tokens)');
    expect(p!.text.startsWith(p!.routeLine)).toBe(true);
  });

  it('changing the scout fish changes the affinity hint and never mutates the selection', () => {
    const s = expSave();
    // Wreckage Run likes kelp/shipwreck: Tango (shallow) has no affinity, Mossy (kelp) does.
    const noAff = getExpeditionDispatchPreview(s, 'wreck_salvage', 'f_tang')!;
    const aff = getExpeditionDispatchPreview(s, 'wreck_salvage', 'f_moss')!;
    expect(noAff.fishUid).toBe('f_tang');
    expect(noAff.affinity).toBe(false);
    expect(noAff.affinityHint).toContain('Tango has no biome affinity for this route');
    expect(noAff.affinityHint).toContain('Kelp Forest / Sunken Ship');
    expect(aff.fishUid).toBe('f_moss');
    expect(aff.affinity).toBe(true);
    expect(aff.affinityHint).toBe('★ Affinity: Mossy boosts this route (×1.4 pearls & XP, +1 token, +1 lure).');
    expect(noAff.text).not.toBe(aff.text);
    expect(noAff.routeLine).toBe(aff.routeLine);
  });

  it('Reef Drift gives the shallow Tango affinity instead', () => {
    const s = expSave();
    expect(getExpeditionDispatchPreview(s, 'reef_patrol', 'f_tang')!.affinity).toBe(true);
    expect(getExpeditionDispatchPreview(s, 'reef_patrol', 'f_moss')!.affinity).toBe(true);
  });

  it('missing or away fish fall back to the plain route line; bad routes return null', () => {
    const s = expSave();
    const missing = getExpeditionDispatchPreview(s, 'wreck_salvage', 'nobody')!;
    expect(missing.fishUid).toBe('');
    expect(missing.affinity).toBe(false);
    expect(missing.affinityHint).toBe('');
    expect(missing.text).toBe(missing.routeLine);
    s.expeditions = [{ id: 'exp_1', routeId: 'reef_patrol', fishUid: 'f_moss', startedAt: 1, endsAt: 2 }];
    expect(getExpeditionDispatchPreview(s, 'wreck_salvage', 'f_moss')!.affinityHint).toBe('');
    expect(getExpeditionDispatchPreview(s, 'not_a_route' as ExpeditionRouteId, 'f_tang')).toBeNull();
  });

  it('dom.ts refreshes the preview in the fish select change handler, not just the route select', () => {
    const start = domSource.indexOf("const fishSel = form.querySelector<HTMLSelectElement>('#exp-fish-select')!;");
    expect(start).toBeGreaterThan(0);
    const block = domSource.slice(start, start + 900);
    expect(block).toContain('this.expFishUid = fishSel.value;');
    expect(block).toContain('getExpeditionDispatchPreview(save, this.expRouteId, this.expFishUid)');
    expect(block).toContain('data-exp-preview');
    expect(domSource).toContain('data-exp-affinity');
  });
});
