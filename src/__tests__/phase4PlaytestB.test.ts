import { describe, expect, it, vi } from 'vitest';

vi.mock('../audio', () => ({
  audio: new Proxy({}, { get: () => () => undefined })
}));

import { ZONE_MAP } from '../data/catalog';
import { HAZARD_GRACE_METERS } from '../render/diveRenderer';
import { isEmptyHaul, shouldShowEmptyHaulTip } from '../ui/coaching';
import { getEndlessLureWarning } from '../ui/uiState';

describe('phase 4 playtest B: leviathan with an empty hook', () => {
  const win = { catches: [], snapped: false, bossId: 'snapping_king' };

  it('a subdued leviathan is not an empty haul and never shows the coaching tip', () => {
    expect(isEmptyHaul(win)).toBe(false);
    expect(shouldShowEmptyHaulTip({ divesCompleted: 1, divesLost: 0 }, win)).toBe(false);
  });

  it('a plain empty haul still counts as empty and coaches on early dives', () => {
    const empty = { catches: [], snapped: false };
    expect(isEmptyHaul(empty)).toBe(true);
    expect(shouldShowEmptyHaulTip({ divesCompleted: 2, divesLost: 0 }, empty)).toBe(true);
  });

  it('a haul with fish is never empty', () => {
    expect(isEmptyHaul({ catches: [{}], snapped: false })).toBe(false);
  });
});

describe('phase 4 playtest B: Endless lure warning', () => {
  it('warns for lures whose effect Endless ignores', () => {
    expect(getEndlessLureWarning('deep')).toMatch(/extra line/);
    expect(getEndlessLureWarning('leviathan_bait')).toMatch(/Leviathan chance/);
  });

  it('stays quiet for no lure and lures that still help', () => {
    expect(getEndlessLureWarning(null)).toBeNull();
    expect(getEndlessLureWarning(undefined)).toBeNull();
    for (const id of ['glimmer', 'siren', 'pearl', 'feast_chum'] as const) {
      expect(getEndlessLureWarning(id)).toBeNull();
    }
  });
});

describe('phase 4 playtest B: zone copy matches the hazard grace window', () => {
  it('Shallow Reef subtitle quotes the real grace depth', () => {
    expect(ZONE_MAP.shallow.subtitle).toContain(`below ${HAZARD_GRACE_METERS}m`);
  });
});
