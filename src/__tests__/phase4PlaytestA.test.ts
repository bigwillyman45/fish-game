import { describe, expect, it } from 'vitest';
import { OCEAN_BREEZE_DURATION_MS, getOceanBreezeRemainingSec } from '../data/ecosystem';
import { createDefaultSave, migrateSave } from '../storage';

describe('phase 4 playtest A: Ocean Breeze stamp sanitizing', () => {
  const now = 1_800_000_000_000;

  it('clamps a far-future breeze stamp to the 5 minute duration', () => {
    const raw = { ...createDefaultSave(), oceanBreezeUntil: now + 400 * 24 * 3600 * 1000 };
    const save = migrateSave(raw, now);
    expect(save.oceanBreezeUntil).toBe(now + OCEAN_BREEZE_DURATION_MS);
    expect(getOceanBreezeRemainingSec(save, now)).toBeLessThanOrEqual(OCEAN_BREEZE_DURATION_MS / 1000);
  });

  it('keeps a legitimate remaining breeze and expired stamps untouched', () => {
    const active = migrateSave({ ...createDefaultSave(), oceanBreezeUntil: now + 90_000 }, now);
    expect(active.oceanBreezeUntil).toBe(now + 90_000);
    const expired = migrateSave({ ...createDefaultSave(), oceanBreezeUntil: now - 5_000 }, now);
    expect(expired.oceanBreezeUntil).toBe(now - 5_000);
    expect(getOceanBreezeRemainingSec(expired, now)).toBe(0);
  });

  it('rejects non-numeric and negative stamps', () => {
    for (const bad of ['soon', null, Number.NaN, -50]) {
      const save = migrateSave({ ...createDefaultSave(), oceanBreezeUntil: bad }, now);
      expect(save.oceanBreezeUntil).toBe(0);
    }
  });
});
