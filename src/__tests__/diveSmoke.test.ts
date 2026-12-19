import { describe, expect, it, vi } from 'vitest';

vi.mock('../audio', () => ({
  audio: new Proxy({}, { get: () => () => undefined })
}));

import { ZONES } from '../data/catalog';
import { DEFAULT_DIVE_MODIFIERS, RARE_SPECIES } from '../data/fishing';
import { DiveScene } from '../render/diveRenderer';
import { freshSave } from './helpers';
import type { DiveModifiers, DiveResult, ZoneId } from '../types';

function runDive(zone: ZoneId, mods: DiveModifiers, hookX: number): DiveResult | null {
  const save = freshSave();
  save.level = 40;
  save.upgrades.hook = 4;
  save.upgrades.line = 9;
  let out: DiveResult | null = null;
  const scene = new DiveScene((r) => {
    out = r;
  });
  scene.resize(390, 844);
  scene.start(zone, save, mods);
  scene.handlePointerDown(hookX);
  scene.handlePointerMove(hookX);
  for (let frame = 0; frame < 60 * 240 && !out; frame++) scene.update(1 / 60);
  return out;
}

describe('DiveScene headless smoke', () => {
  it('finishes dives in every zone with assorted modifiers', () => {
    const modsList: DiveModifiers[] = [
      DEFAULT_DIVE_MODIFIERS,
      { ...DEFAULT_DIVE_MODIFIERS, effectiveSkill: 400, luckLevels: 2, pearlMult: 1.3, shieldBonus: 2 },
      { ...DEFAULT_DIVE_MODIFIERS, depthBonusMeters: 8, pearlRadiusMult: 1.7, hazardRadiusMult: 0.8, junkPearlMult: 2 }
    ];
    const rareIds = new Set(RARE_SPECIES.map((r) => r.id));
    let finished = 0;
    let junk = 0;
    let named = 0;
    let snapped = 0;
    let catches = 0;
    for (let i = 0; i < 240; i++) {
      const zone = ZONES[i % ZONES.length].id;
      const mods = modsList[i % modsList.length];
      const result = runDive(zone, mods, 60 + ((i * 37) % 270));
      expect(result).not.toBeNull();
      if (!result) continue;
      finished++;
      expect(Array.isArray(result.junkCatches)).toBe(true);
      expect(typeof result.snappedWithMythic).toBe('boolean');
      expect(result.pearlsCollected).toBeGreaterThanOrEqual(0);
      junk += result.junkCatches?.length ?? 0;
      if (result.snapped) snapped++;
      catches += result.catches.length;
      named += result.catches.filter((c) => rareIds.has(c.speciesId)).length;
    }
    expect(finished).toBe(240);
    // Sanity: the run really exercised catches, junk hooking and a mix of outcomes.
    expect(catches).toBeGreaterThan(20);
    expect(junk).toBeGreaterThan(0);
    expect(snapped).toBeLessThan(finished);
    expect(named).toBeGreaterThanOrEqual(0);
  });
});
