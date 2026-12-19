import { describe, expect, it } from 'vitest';
import { HUNGER_DRAIN_PER_SEC, SPECIES, ZONE_MAP, feedXpFor, getZoneSpecies } from '../data/catalog';

describe('economy', () => {
  it('ten minutes of feeding one fish is far below ten shallow dives in XP', () => {
    // Player feeds the instant a meal becomes meaningful (best case for feeding).
    let hunger = 90;
    let feedXp = 0;
    for (let sec = 0; sec < 10 * 60; sec++) {
      hunger = Math.max(0, hunger - HUNGER_DRAIN_PER_SEC);
      const xp = feedXpFor(hunger);
      if (xp > 0) {
        feedXp += xp;
        hunger = Math.min(100, hunger + 38);
      }
    }

    // A deliberately pessimistic shallow dive: the cheapest shallow fish plus the depth bonus.
    const cheapest = Math.min(...getZoneSpecies('shallow').map((s) => s.xpValue));
    const depthBonus = Math.round(ZONE_MAP.shallow.maxDepthMeters * 0.3 * 0.6);
    const tenDives = 10 * (cheapest + depthBonus);

    expect(feedXp).toBeGreaterThan(0);
    expect(feedXp).toBeLessThan(tenDives / 5);
  });

  it('keeps sane table sizes', () => {
    expect(SPECIES).toHaveLength(26);
  });
});
