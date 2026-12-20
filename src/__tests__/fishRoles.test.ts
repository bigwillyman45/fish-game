import { describe, expect, it, vi } from 'vitest';

// Pin moon, weather and festival to neutral values so buildDiveModifiers tests
// isolate the Tank Role contributions.
vi.mock('../data/ocean', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../data/ocean')>();
  return {
    ...actual,
    getMoonPhase: () => ({ ...actual.MOON_MAP.waxing_crescent, pearlMult: 1 }),
    getOceanWeather: () => ({ ...actual.WEATHER_MAP.sunburst, xpMult: 1 }),
    getWeekFestival: () => ({ ...actual.FESTIVALS[0], id: 'none' as never })
  };
});

import {
  MAX_BAIT_STOCK,
  MAX_FOOD_STOCK,
  SPECIES,
  SPECIES_MAP,
  getZoneSpecies
} from '../data/catalog';
import {
  TANK_ROLES,
  TANK_ROLE_MAP,
  getSpeciesTankRole,
  getTankRoleSummary
} from '../data/fishRoles';
import {
  REEF_GOALS,
  REEF_GOAL_MAP,
  canClaimReefGoal,
  claimReefGoal,
  getActiveReefGoal,
  getReefGoalProgress
} from '../data/milestones';
import {
  drainWaterQuality,
  getEcosystemBondMultiplier,
  getEcosystemPearlMultiplier,
  getTankDiveBonuses
} from '../data/ecosystem';
import {
  DEFAULT_DIVE_MODIFIERS,
  LURE_MAP,
  buildDiveModifiers,
  getBaseEffectiveSkill
} from '../data/fishing';
import {
  SAVE_KEY,
  SAVE_VERSION,
  createDefaultSave,
  createFishInstance,
  migrateSave
} from '../storage';
import { getNotificationSummary } from '../ui/uiState';
import type { FishInstance, FishSpecies, SaveState, TankRoleId } from '../types';

let fishSeq = 0;

function fish(speciesId: string, opts: { xp?: number; hunger?: number; uid?: string } = {}): FishInstance {
  fishSeq += 1;
  return {
    uid: opts.uid ?? `role_${fishSeq}`,
    speciesId,
    sizeFactor: 1,
    caughtAt: 0,
    hunger: opts.hunger ?? 90,
    xp: opts.xp ?? 0
  };
}

/** Fresh save with starter fish, decor and companions stripped for isolated role tests. */
function bareSave(): SaveState {
  const s = createDefaultSave();
  s.tankFish = [];
  s.storedFish = [];
  s.ownedDecor = [];
  s.activeDecor = [];
  s.ownedCompanions = [];
  s.activeCompanions = [];
  s.activeTheme = 'lagoon';
  return s;
}

function addDiscoveries(save: SaveState, count: number): void {
  for (const sp of SPECIES.slice(0, count)) {
    save.discoveries[sp.id] = { count: 1, bestSize: 1, firstCaughtAt: 1 };
  }
}

// ---------------------------------------------------------------------------
// Specialist species catalog additions
// ---------------------------------------------------------------------------

describe('specialist species catalog', () => {
  it('adds 8 specialist species without touching cathedral or caldera', () => {
    expect(SPECIES).toHaveLength(40);
    expect(getZoneSpecies('shallow')).toHaveLength(7);
    expect(getZoneSpecies('kelp')).toHaveLength(7);
    expect(getZoneSpecies('shipwreck')).toHaveLength(7);
    expect(getZoneSpecies('trench')).toHaveLength(7);
    expect(getZoneSpecies('cathedral')).toHaveLength(6);
    expect(getZoneSpecies('caldera')).toHaveLength(6);

    const expected: Array<{
      id: string;
      zone: string;
      rarity: string;
      shape: string;
      pattern: string;
      tankRole: TankRoleId;
      diveDepthMin: number;
    }> = [
      { id: 'moonbell_jelly', zone: 'shallow', rarity: 'uncommon', shape: 'jellyfish', pattern: 'biolum', tankRole: 'beacon', diveDepthMin: 0.34 },
      { id: 'sunspot_koi', zone: 'shallow', rarity: 'rare', shape: 'koi', pattern: 'spots', tankRole: 'cleaner', diveDepthMin: 0.52 },
      { id: 'ribbon_eel', zone: 'kelp', rarity: 'uncommon', shape: 'eel', pattern: 'ombre', tankRole: 'forager', diveDepthMin: 0.36 },
      { id: 'crown_lionfish', zone: 'kelp', rarity: 'rare', shape: 'lionfish', pattern: 'stripes', tankRole: 'guardian', diveDepthMin: 0.58 },
      { id: 'pearl_nautilus', zone: 'shipwreck', rarity: 'uncommon', shape: 'nautilus', pattern: 'gold_rim', tankRole: 'harvester', diveDepthMin: 0.38 },
      { id: 'imperial_koi', zone: 'shipwreck', rarity: 'rare', shape: 'koi', pattern: 'gold_rim', tankRole: 'mentor', diveDepthMin: 0.58 },
      { id: 'abyssal_jelly', zone: 'trench', rarity: 'rare', shape: 'jellyfish', pattern: 'biolum', tankRole: 'beacon', diveDepthMin: 0.44 },
      { id: 'phantom_lionfish', zone: 'trench', rarity: 'mythic', shape: 'lionfish', pattern: 'biolum', tankRole: 'guardian', diveDepthMin: 0.72 }
    ];

    for (const e of expected) {
      const sp = SPECIES_MAP[e.id];
      expect(sp, e.id).toBeDefined();
      expect(sp.zone).toBe(e.zone);
      expect(sp.rarity).toBe(e.rarity);
      expect(sp.shape).toBe(e.shape);
      expect(sp.pattern).toBe(e.pattern);
      expect(sp.tankRole).toBe(e.tankRole);
      expect(sp.diveDepthMin).toBe(e.diveDepthMin);
      expect(sp.baseSize).toBeGreaterThan(0);
      expect(sp.speed).toBeGreaterThan(0);
      expect(sp.pearlRate).toBeGreaterThan(0);
      expect(sp.sellValue).toBeGreaterThan(0);
      expect(sp.xpValue).toBeGreaterThan(0);
      expect(sp.fleeStrength).toBeGreaterThanOrEqual(0);
      expect(sp.fleeStrength).toBeLessThanOrEqual(1);
      expect(sp.note.length).toBeGreaterThan(0);
      expect(SPECIES.filter((s) => s.id === e.id)).toHaveLength(1);
      expect(sp.namedRare).not.toBe(true);
      expect(sp.festival).not.toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Species -> Tank Role resolution
// ---------------------------------------------------------------------------

describe('Tank Role definitions & getSpeciesTankRole', () => {
  it('defines all six roles in order', () => {
    expect(TANK_ROLES).toHaveLength(6);
    expect(TANK_ROLES.map((r) => r.id)).toEqual(['cleaner', 'harvester', 'beacon', 'forager', 'mentor', 'guardian']);
    expect(TANK_ROLES.map((r) => r.name)).toEqual([
      'Purifier',
      'Pearl Diver',
      'Tide Muse',
      'Reef Scavenger',
      'Shoal Mentor',
      'Reef Sentinel'
    ]);
    expect(TANK_ROLES.map((r) => r.icon)).toEqual(['🫧', '💎', '✨', '🪱', '🎵', '🛡️']);
    for (const role of TANK_ROLES) {
      expect(TANK_ROLE_MAP[role.id]).toBe(role);
      expect(role.shortDesc.length).toBeGreaterThan(0);
      expect(role.description.length).toBeGreaterThan(0);
      expect(role.color.length).toBeGreaterThan(0);
      expect(role.bg.length).toBeGreaterThan(0);
    }
  });

  it('resolves every one of the 40 species to a valid TankRoleDef', () => {
    for (const sp of SPECIES) {
      const role = getSpeciesTankRole(sp.id);
      expect(role, sp.id).toBe(TANK_ROLE_MAP[role.id]);
      expect(role.id).toBe(getSpeciesTankRole(sp).id);
    }
  });

  it('maps explicit tankRole values and starter species correctly', () => {
    expect(getSpeciesTankRole('tangerine_clown').id).toBe('mentor');
    expect(getSpeciesTankRole('moonbell_jelly').id).toBe('beacon');
    expect(getSpeciesTankRole('sunspot_koi').id).toBe('cleaner');
    expect(getSpeciesTankRole('ribbon_eel').id).toBe('forager');
    expect(getSpeciesTankRole('crown_lionfish').id).toBe('guardian');
    expect(getSpeciesTankRole('pearl_nautilus').id).toBe('harvester');
    // koi shape normally maps to cleaner, but imperial_koi declares mentor explicitly.
    expect(getSpeciesTankRole('imperial_koi').id).toBe('mentor');
    expect(getSpeciesTankRole('abyssal_jelly').id).toBe('beacon');
    expect(getSpeciesTankRole('phantom_lionfish').id).toBe('guardian');
  });

  it('falls back to shape mapping when species.tankRole is absent', () => {
    const byShape: Array<[FishSpecies['shape'], TankRoleId]> = [
      ['turtle', 'cleaner'],
      ['koi', 'cleaner'],
      ['nautilus', 'harvester'],
      ['octopus', 'harvester'],
      ['ray', 'harvester'],
      ['jellyfish', 'beacon'],
      ['lantern', 'beacon'],
      ['eel', 'forager'],
      ['seahorse', 'forager'],
      ['sleek', 'forager'],
      ['betta', 'mentor'],
      ['angel', 'mentor'],
      ['dragon', 'mentor'],
      ['round', 'mentor'],
      ['lionfish', 'guardian'],
      ['puffer', 'guardian']
    ];
    for (const [shape, roleId] of byShape) {
      const synthetic = { id: `synthetic_${shape}`, shape } as FishSpecies;
      expect(getSpeciesTankRole(synthetic).id).toBe(roleId);
    }
    // Explicit tankRole wins over shape fallback.
    const overridden = { id: 'synthetic_override', shape: 'koi', tankRole: 'guardian' } as FishSpecies;
    expect(getSpeciesTankRole(overridden).id).toBe('guardian');
  });

  it('falls back to mentor for unknown ids, prototype keys and unknown shapes', () => {
    expect(getSpeciesTankRole('not_a_species').id).toBe('mentor');
    expect(getSpeciesTankRole('toString').id).toBe('mentor');
    expect(getSpeciesTankRole('__proto__').id).toBe('mentor');
    expect(getSpeciesTankRole({ id: 'mystery', shape: 'blob' } as unknown as FishSpecies).id).toBe('mentor');
  });
});

// ---------------------------------------------------------------------------
// Tank Role summary & multipliers
// ---------------------------------------------------------------------------

describe('getTankRoleSummary', () => {
  it('is strictly neutral on freshSave()', () => {
    const fresh = createDefaultSave();
    const summary = getTankRoleSummary(fresh);
    expect(summary.rolesPresent).toEqual(['mentor']);
    expect(summary.counts).toEqual({ cleaner: 0, harvester: 0, beacon: 0, forager: 0, mentor: 1, guardian: 0 });
    expect(summary.balancedReef).toBe(false);
    expect(summary.hasActiveGuardian).toBe(false);
    expect(summary.hasBondedGuardian).toBe(false);
    expect(summary.hasActiveMentor).toBe(false);
    expect(summary.cleanerCount).toBe(0);
    expect(summary.tankPearlBonusPct).toBe(0);
    expect(summary.bondXpMult).toBe(1);
    expect(summary.waterDrainMult).toBe(1);
    expect(summary.divePearlMult).toBe(1);
    expect(summary.diveXpMult).toBe(1);
    expect(summary.hazardRadiusMult).toBe(1);
    expect(summary.steadyDurationBonus).toBe(0);
    expect(summary.summaryTags).toEqual([]);
  });

  it('is neutral for an empty tank or two roles', () => {
    const empty = bareSave();
    const emptySummary = getTankRoleSummary(empty);
    expect(emptySummary.rolesPresent).toEqual([]);
    expect(emptySummary.balancedReef).toBe(false);
    expect(emptySummary.divePearlMult).toBe(1);
    expect(emptySummary.diveXpMult).toBe(1);

    const two = bareSave();
    two.tankFish = [fish('tangerine_clown', { hunger: 40 }), fish('lagoon_tang', { hunger: 40 })];
    const twoSummary = getTankRoleSummary(two);
    expect(twoSummary.rolesPresent).toEqual(['forager', 'mentor']);
    expect(twoSummary.counts.forager).toBe(1);
    expect(twoSummary.counts.mentor).toBe(1);
    expect(twoSummary.balancedReef).toBe(false);
    expect(twoSummary.tankPearlBonusPct).toBe(0);
    expect(twoSummary.divePearlMult).toBe(1);
    expect(twoSummary.diveXpMult).toBe(1);
    expect(twoSummary.summaryTags).toEqual([]);
  });

  it('activates Balanced Reef with 3+ distinct roles in the active tank', () => {
    const s = bareSave();
    s.tankFish = [
      fish('tangerine_clown', { hunger: 40 }), // mentor
      fish('lagoon_tang', { hunger: 40 }), // forager
      fish('moonbell_jelly', { hunger: 40 }) // beacon
    ];
    const summary = getTankRoleSummary(s);
    expect(summary.rolesPresent).toEqual(['beacon', 'forager', 'mentor']);
    expect(summary.balancedReef).toBe(true);
    expect(summary.tankPearlBonusPct).toBe(12);
    expect(summary.divePearlMult).toBeCloseTo(1.08);
    expect(summary.diveXpMult).toBeCloseTo(1.05);
    expect(summary.hazardRadiusMult).toBe(1);
    expect(summary.steadyDurationBonus).toBe(0);
    expect(summary.bondXpMult).toBe(1); // mentor is hungry, so no active mentor bonus
    expect(summary.summaryTags).toEqual(['Balanced Reef']);

    // Stored fish and inactive wings do not count toward the active tank's roles.
    s.storedFish = [fish('sunspot_koi', { hunger: 90 })];
    expect(getTankRoleSummary(s).rolesPresent).toEqual(['beacon', 'forager', 'mentor']);
  });

  it('grants Guardian ward bonuses only when well-fed, and Steady bonus when bonded', () => {
    const hungry = bareSave();
    hungry.tankFish = [fish('cloud_puffer', { hunger: 49, xp: 200 })];
    const hungrySummary = getTankRoleSummary(hungry);
    expect(hungrySummary.counts.guardian).toBe(1);
    expect(hungrySummary.hasActiveGuardian).toBe(false);
    expect(hungrySummary.hasBondedGuardian).toBe(false);
    expect(hungrySummary.divePearlMult).toBe(1);
    expect(hungrySummary.hazardRadiusMult).toBe(1);
    expect(hungrySummary.steadyDurationBonus).toBe(0);
    expect(hungrySummary.summaryTags).toEqual([]);

    const fed = bareSave();
    fed.tankFish = [fish('cloud_puffer', { hunger: 50, xp: 0 })];
    const fedSummary = getTankRoleSummary(fed);
    expect(fedSummary.hasActiveGuardian).toBe(true);
    expect(fedSummary.hasBondedGuardian).toBe(false);
    expect(fedSummary.divePearlMult).toBeCloseTo(1.1);
    expect(fedSummary.hazardRadiusMult).toBeCloseTo(0.92);
    expect(fedSummary.steadyDurationBonus).toBe(0);
    expect(fedSummary.summaryTags).toEqual(['Sentinel Ward']);

    const bonded = bareSave();
    bonded.tankFish = [fish('phantom_lionfish', { hunger: 80, xp: 72 })];
    const bondedSummary = getTankRoleSummary(bonded);
    expect(bondedSummary.hasActiveGuardian).toBe(true);
    expect(bondedSummary.hasBondedGuardian).toBe(true);
    expect(bondedSummary.steadyDurationBonus).toBeCloseTo(0.6);
    expect(bondedSummary.summaryTags).toEqual(['Sentinel Ward', 'Bonded Sentinel']);
  });

  it('stacks Guardian ward with Balanced Reef', () => {
    const s = bareSave();
    s.tankFish = [
      fish('crown_lionfish', { hunger: 80, xp: 72 }), // guardian, bonded
      fish('tangerine_clown', { hunger: 80 }), // mentor
      fish('lagoon_tang', { hunger: 80 }) // forager
    ];
    const summary = getTankRoleSummary(s);
    expect(summary.balancedReef).toBe(true);
    expect(summary.hasActiveGuardian).toBe(true);
    expect(summary.hasBondedGuardian).toBe(true);
    expect(summary.tankPearlBonusPct).toBe(12);
    expect(summary.divePearlMult).toBeCloseTo(1.1 * 1.08);
    expect(summary.diveXpMult).toBeCloseTo(1.05);
    expect(summary.hazardRadiusMult).toBeCloseTo(0.92);
    expect(summary.steadyDurationBonus).toBeCloseTo(0.6);
    expect(summary.summaryTags).toEqual(['Balanced Reef', 'Sentinel Ward', 'Bonded Sentinel']);
  });

  it('activates Shoal Mentor bond XP boost with at least 1 tankmate while well-fed', () => {
    const lone = bareSave();
    lone.tankFish = [fish('tangerine_clown', { hunger: 90 })];
    expect(getTankRoleSummary(lone).hasActiveMentor).toBe(false);
    expect(getTankRoleSummary(lone).bondXpMult).toBe(1);

    const pair = bareSave();
    pair.tankFish = [fish('tangerine_clown', { hunger: 90 }), fish('lagoon_tang', { hunger: 90 })];
    const pairSummary = getTankRoleSummary(pair);
    expect(pairSummary.hasActiveMentor).toBe(true);
    expect(pairSummary.bondXpMult).toBeCloseTo(1.15);

    const hungryMentor = bareSave();
    hungryMentor.tankFish = [fish('tangerine_clown', { hunger: 49 }), fish('lagoon_tang', { hunger: 90 })];
    expect(getTankRoleSummary(hungryMentor).hasActiveMentor).toBe(false);

    const twoMentors = bareSave();
    twoMentors.tankFish = [fish('tangerine_clown', { hunger: 20 }), fish('peach_butterfly', { hunger: 80 })];
    expect(getTankRoleSummary(twoMentors).hasActiveMentor).toBe(true);
  });

  it('counts well-fed Purifiers and scales water drain to a 0.55x floor', () => {
    const one = bareSave();
    one.tankFish = [fish('basalt_turtle', { hunger: 80 })];
    expect(getTankRoleSummary(one).cleanerCount).toBe(1);
    expect(getTankRoleSummary(one).waterDrainMult).toBeCloseTo(0.85);

    const two = bareSave();
    two.tankFish = [fish('basalt_turtle'), fish('sunspot_koi')];
    expect(getTankRoleSummary(two).cleanerCount).toBe(2);
    expect(getTankRoleSummary(two).waterDrainMult).toBeCloseTo(0.7);

    const three = bareSave();
    three.tankFish = [fish('basalt_turtle'), fish('sunspot_koi'), fish('basalt_turtle')];
    expect(getTankRoleSummary(three).cleanerCount).toBe(3);
    expect(getTankRoleSummary(three).waterDrainMult).toBeCloseTo(0.55);

    const four = bareSave();
    four.tankFish = [
      fish('basalt_turtle'),
      fish('sunspot_koi'),
      fish('basalt_turtle'),
      fish('sunspot_koi')
    ];
    expect(getTankRoleSummary(four).cleanerCount).toBe(4);
    expect(getTankRoleSummary(four).waterDrainMult).toBeCloseTo(0.55);

    const hungryCleaner = bareSave();
    hungryCleaner.tankFish = [fish('basalt_turtle', { hunger: 49 })];
    const hcSummary = getTankRoleSummary(hungryCleaner);
    expect(hcSummary.counts.cleaner).toBe(1);
    expect(hcSummary.cleanerCount).toBe(0);
    expect(hcSummary.waterDrainMult).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Ecosystem & dive integration
// ---------------------------------------------------------------------------

describe('Tank Role integration into ecosystem and dive modifiers', () => {
  it('keeps buildDiveModifiers exactly neutral on freshSave()', () => {
    const s = createDefaultSave();
    const m = buildDiveModifiers(s);
    expect(m).toEqual({ ...DEFAULT_DIVE_MODIFIERS, effectiveSkill: getBaseEffectiveSkill(s) });
    expect(m.hazardRadiusMult).toBe(1);
    expect(m.steadyDurationBonus).toBe(0);
  });

  it('folds Guardian ward and bonded Steady Line bonuses into dive modifiers', () => {
    const s = bareSave();
    s.tankFish = [fish('cloud_puffer', { hunger: 90, xp: 72 })];
    const m = buildDiveModifiers(s);
    expect(m.pearlMult).toBeCloseTo(1.1);
    expect(m.xpMult).toBe(1);
    expect(m.hazardRadiusMult).toBeCloseTo(0.92);
    expect(m.steadyDurationBonus).toBeCloseTo(0.6);

    // Stacks multiplicatively with bobbers.
    s.ownedBobbers.push('lantern', 'magma');
    s.equippedBobber = 'lantern';
    expect(buildDiveModifiers(s).hazardRadiusMult).toBeCloseTo(0.8 * 0.92);
    s.equippedBobber = 'magma';
    expect(buildDiveModifiers(s).steadyDurationBonus).toBeCloseTo(1.0 + 0.6);
  });

  it('folds Balanced Reef and Guardian together into dive modifiers', () => {
    const balanced = bareSave();
    balanced.tankFish = [
      fish('tangerine_clown', { hunger: 40 }),
      fish('lagoon_tang', { hunger: 40 }),
      fish('moonbell_jelly', { hunger: 40 })
    ];
    const bm = buildDiveModifiers(balanced);
    // 3 distinct species also activates Biodiverse Reef (+10% Dive XP).
    expect(bm.pearlMult).toBeCloseTo(1.08);
    expect(bm.xpMult).toBeCloseTo(1.1 * 1.05);
    expect(bm.hazardRadiusMult).toBe(1);
    expect(bm.steadyDurationBonus).toBe(0);

    const stacked = bareSave();
    stacked.tankFish = [
      fish('cloud_puffer', { hunger: 90, xp: 72 }),
      fish('tangerine_clown', { hunger: 90 }),
      fish('lagoon_tang', { hunger: 90 })
    ];
    const sm = buildDiveModifiers(stacked);
    expect(sm.pearlMult).toBeCloseTo(1.1 * 1.08);
    expect(sm.xpMult).toBeCloseTo(1.1 * 1.05);
    expect(sm.hazardRadiusMult).toBeCloseTo(0.92);
    expect(sm.steadyDurationBonus).toBeCloseTo(0.6);

    const tank = getTankDiveBonuses(stacked);
    expect(tank.hazardRadiusMult).toBeCloseTo(0.92);
    expect(tank.steadyDurationBonus).toBeCloseTo(0.6);
    // Also active: Bonded Crew skill (+3), Biodiverse Reef (+10% XP), Biome Sanctuary (+10% size).
    expect(tank.summaryTags).toEqual([
      '+3 Skill',
      '+19% Dive Pearls',
      '+16% Dive XP',
      '+10% Fish Size',
      'Balanced Reef',
      'Sentinel Ward',
      'Bonded Sentinel'
    ]);
  });

  it('folds Balanced Reef tank pearls and Shoal Mentor bond XP into ecosystem multipliers', () => {
    const fresh = createDefaultSave();
    expect(getEcosystemPearlMultiplier(fresh, 1000)).toBe(1.15);
    expect(getEcosystemBondMultiplier(fresh, 1000)).toBe(1);

    const balanced = bareSave();
    balanced.tankFish = [
      fish('ribbon_eel', { hunger: 40 }), // forager (kelp)
      fish('abyssal_jelly', { hunger: 40 }), // beacon (trench)
      fish('vent_octopus', { hunger: 40 }) // harvester (caldera)
    ];
    // 3 distinct species also activates Biodiverse Reef (+15% tank pearls) alongside
    // Balanced Reef (+12%); no fish at home in lagoon -> at-home share 0. (1 + 27/100) * 1.15 clarity
    expect(getEcosystemPearlMultiplier(balanced, 1000)).toBeCloseTo(1.27 * 1.15);

    const mentored = bareSave();
    mentored.tankFish = [fish('tangerine_clown'), fish('lagoon_tang')];
    expect(getEcosystemBondMultiplier(mentored, 1000)).toBeCloseTo(1.15);
  });

  it('slows water drain with well-fed Purifiers alongside Cleaner Shrimp', () => {
    const one = bareSave();
    one.tankFish = [fish('basalt_turtle', { hunger: 90 })];
    expect(drainWaterQuality(one, 100)).toBeCloseTo(100 - 0.055 * 100 * 0.85, 5);

    one.waterQuality = 100;
    one.ownedCompanions = ['cleaner_shrimp'];
    one.activeCompanions = ['cleaner_shrimp'];
    expect(drainWaterQuality(one, 100)).toBeCloseTo(100 - 0.055 * 100 * 0.5 * 0.85, 5);

    const four = bareSave();
    four.tankFish = [
      fish('basalt_turtle'),
      fish('sunspot_koi'),
      fish('basalt_turtle'),
      fish('sunspot_koi')
    ];
    expect(drainWaterQuality(four, 100)).toBeCloseTo(100 - 0.055 * 100 * 0.55, 5);

    const hungry = bareSave();
    hungry.tankFish = [fish('basalt_turtle', { hunger: 49 })];
    expect(drainWaterQuality(hungry, 100)).toBeCloseTo(94.5, 5);
  });
});

// ---------------------------------------------------------------------------
// Reef Goals chain
// ---------------------------------------------------------------------------

describe('Reef Goals definitions', () => {
  it('defines 10 progressive goals in order with valid lure rewards', () => {
    expect(REEF_GOALS).toHaveLength(10);
    expect(REEF_GOALS.map((g) => g.id)).toEqual([
      'goal_first_cast',
      'goal_first_bond',
      'goal_two_roles',
      'goal_harmony',
      'goal_tide_blessing',
      'goal_balanced_reef',
      'goal_kelp_explorer',
      'goal_bonded_crew',
      'goal_living_gallery',
      'goal_master_aquarist'
    ]);
    for (const goal of REEF_GOALS) {
      expect(REEF_GOAL_MAP[goal.id]).toBe(goal);
      expect(goal.title.length).toBeGreaterThan(0);
      expect(goal.description.length).toBeGreaterThan(0);
      expect(goal.rewardText.length).toBeGreaterThan(0);
      expect(goal.rewardPearls).toBeGreaterThan(0);
      if (goal.rewardLure) expect(LURE_MAP[goal.rewardLure]).toBeDefined();
    }
    expect(REEF_GOALS.map((g) => g.rewardLure ?? null)).toEqual([
      null,
      null,
      'glimmer',
      null,
      'pearl',
      'deep',
      null,
      'siren',
      null,
      null
    ]);
  });

  it('reports no claimable goal on a fresh save', () => {
    const fresh = createDefaultSave();
    expect(getActiveReefGoal(fresh)?.id).toBe('goal_first_cast');
    expect(canClaimReefGoal(fresh)).toBe(false);
    expect(claimReefGoal(fresh)).toBeNull();
    expect(fresh.claimedGoals).toEqual([]);
    expect(fresh.pearls).toBe(10);
    for (const goal of REEF_GOALS) {
      const progress = getReefGoalProgress(fresh, goal);
      expect(progress.complete, goal.id).toBe(false);
      expect(progress.current, goal.id).toBeLessThan(progress.target);
    }
  });

  it('models OR / AND / swimming-only goal progress edge cases', () => {
    // goal_tide_blessing completes via either 100% charge OR 6 discovered species.
    const species = bareSave();
    addDiscoveries(species, 6);
    const tideGoal = REEF_GOAL_MAP.goal_tide_blessing;
    expect(getReefGoalProgress(species, tideGoal)).toEqual({ current: 6, target: 6, complete: true });
    const blessed = bareSave();
    blessed.tankCharge = 100;
    expect(getReefGoalProgress(blessed, tideGoal)).toEqual({ current: 6, target: 6, complete: true });

    // goal_kelp_explorer needs both the kelp unlock AND 8 species.
    const kelpGoal = REEF_GOAL_MAP.goal_kelp_explorer;
    const speciesOnly = bareSave();
    addDiscoveries(speciesOnly, 8);
    expect(getReefGoalProgress(speciesOnly, kelpGoal)).toEqual({ current: 8, target: 9, complete: false });
    const kelpOnly = bareSave();
    kelpOnly.unlockedZones = ['shallow', 'kelp'];
    addDiscoveries(kelpOnly, 7);
    expect(getReefGoalProgress(kelpOnly, kelpGoal)).toEqual({ current: 8, target: 9, complete: false });
    kelpOnly.discoveries[SPECIES[7].id] = { count: 1, bestSize: 1, firstCaughtAt: 1 };
    expect(getReefGoalProgress(kelpOnly, kelpGoal)).toEqual({ current: 9, target: 9, complete: true });

    // goal_first_bond only counts swimming fish (not stored fish); inactive wings still swim.
    const storedOnly = bareSave();
    storedOnly.storedFish = [fish('tangerine_clown', { xp: 500 })];
    expect(getReefGoalProgress(storedOnly, REEF_GOAL_MAP.goal_first_bond).complete).toBe(false);
    const wingSwimmer = bareSave();
    wingSwimmer.unlockedTanks = ['main', 'sanctuary'];
    wingSwimmer.tankWings = {
      sanctuary: { fish: [fish('lagoon_tang', { xp: 24 })], activeTheme: 'sunset', activeDecor: [], decorLayout: {} }
    };
    expect(getReefGoalProgress(wingSwimmer, REEF_GOAL_MAP.goal_first_bond).complete).toBe(true);

    // goal_living_gallery completes via either a companion OR a second tank wing.
    const galleryGoal = REEF_GOAL_MAP.goal_living_gallery;
    const companion = bareSave();
    companion.ownedCompanions = ['hermit_crab'];
    expect(getReefGoalProgress(companion, galleryGoal).complete).toBe(true);
    const secondWing = bareSave();
    secondWing.unlockedTanks = ['main', 'sanctuary'];
    expect(getReefGoalProgress(secondWing, galleryGoal).complete).toBe(true);

    // goal_master_aquarist needs BOTH 20 species and 5 completed orders.
    const masterGoal = REEF_GOAL_MAP.goal_master_aquarist;
    const manySpecies = bareSave();
    addDiscoveries(manySpecies, 20);
    expect(getReefGoalProgress(manySpecies, masterGoal)).toEqual({ current: 20, target: 25, complete: false });
    const manyOrders = bareSave();
    manyOrders.stats.ordersCompleted = 5;
    expect(getReefGoalProgress(manyOrders, masterGoal).complete).toBe(false);
    manyOrders.stats.ordersCompleted = 5;
    addDiscoveries(manyOrders, 20);
    expect(getReefGoalProgress(manyOrders, masterGoal)).toEqual({ current: 25, target: 25, complete: true });
  });

  it('advances sequentially through all 10 goals and grants rewards with stock caps', () => {
    const s = createDefaultSave();
    const startPearls = s.pearls;
    const startTotal = s.totalPearlsEarned;
    const rewardSum = REEF_GOALS.reduce((sum, g) => sum + g.rewardPearls, 0);
    expect(rewardSum).toBe(1110);

    const claimNext = (id: string) => {
      expect(getActiveReefGoal(s)?.id).toBe(id);
      expect(canClaimReefGoal(s)).toBe(true);
      const claimed = claimReefGoal(s);
      expect(claimed?.id).toBe(id);
      expect(s.claimedGoals[s.claimedGoals.length - 1]).toBe(id);
    };

    // 1. goal_first_cast: complete 1 dive -> +25 pearls, +2 bait
    s.divesCompleted = 1;
    expect(getReefGoalProgress(s, REEF_GOAL_MAP.goal_first_cast)).toEqual({ current: 1, target: 1, complete: true });
    claimNext('goal_first_cast');
    expect(s.bait).toBe(Math.min(MAX_BAIT_STOCK, 4 + 2));
    expect(s.pearls).toBe(startPearls + 25);
    expect(s.totalPearlsEarned).toBe(startTotal + 25);

    // 2. goal_first_bond: bond a swimming fish to Friendly (24 xp) -> +30 pearls, +2 food
    s.tankFish[0].xp = 24;
    claimNext('goal_first_bond');
    expect(s.food).toBe(4 + 2);
    expect(s.pearls).toBe(startPearls + 25 + 30);

    // 3. goal_two_roles: add a second role (forager) -> +45 pearls, Glimmer Lure
    s.tankFish.push(createFishInstance('lagoon_tang', 1));
    expect(getTankRoleSummary(s).rolesPresent).toHaveLength(2);
    claimNext('goal_two_roles');
    expect(s.lures.glimmer).toBe(1);

    // 4. goal_harmony: harmony 70+ -> +55 pearls, +2 bait & +2 food (capped at stock max)
    s.tankFish = [fish('tangerine_clown', { hunger: 100 }), fish('tangerine_clown', { hunger: 100 })];
    s.waterQuality = 100;
    s.ownedDecor = ['kelp_left', 'coral_fan_pink', 'brain_coral', 'driftwood_arch'];
    s.activeDecor = ['kelp_left', 'coral_fan_pink', 'brain_coral', 'driftwood_arch'];
    s.bait = MAX_BAIT_STOCK - 1;
    s.food = MAX_FOOD_STOCK - 1;
    expect(getReefGoalProgress(s, REEF_GOAL_MAP.goal_harmony)).toEqual({ current: 70, target: 70, complete: true });
    claimNext('goal_harmony');
    expect(s.bait).toBe(MAX_BAIT_STOCK);
    expect(s.food).toBe(MAX_FOOD_STOCK);

    // 5. goal_tide_blessing: 100% Tide Blessing charge -> +65 pearls, Pearl Magnet Lure
    s.tankCharge = 100;
    claimNext('goal_tide_blessing');
    expect(s.lures.pearl).toBe(1);

    // 6. goal_balanced_reef: 3 distinct roles -> +90 pearls, Deep Diver Lure
    s.tankFish = [
      fish('tangerine_clown', { hunger: 90 }),
      fish('lagoon_tang', { hunger: 90 }),
      fish('moonbell_jelly', { hunger: 90 })
    ];
    expect(getTankRoleSummary(s).balancedReef).toBe(true);
    claimNext('goal_balanced_reef');
    expect(s.lures.deep).toBe(1);

    // 7. goal_kelp_explorer: kelp unlocked + 8 discovered species -> +110 pearls, +3 bait
    if (!s.unlockedZones.includes('kelp')) s.unlockedZones.push('kelp');
    addDiscoveries(s, 8);
    claimNext('goal_kelp_explorer');
    expect(s.bait).toBe(MAX_BAIT_STOCK);

    // 8. goal_bonded_crew: 2 swimming fish at Companion (72 xp) -> +140 pearls, Siren's Charm
    s.tankFish[0].xp = 72;
    s.tankFish[1].xp = 72;
    expect(getReefGoalProgress(s, REEF_GOAL_MAP.goal_bonded_crew)).toEqual({ current: 2, target: 2, complete: true });
    claimNext('goal_bonded_crew');
    expect(s.lures.siren).toBe(1);

    // 9. goal_living_gallery: adopt a companion -> +200 pearls, +3 food (capped)
    s.ownedCompanions = ['hermit_crab'];
    s.food = MAX_FOOD_STOCK - 1;
    claimNext('goal_living_gallery');
    expect(s.food).toBe(MAX_FOOD_STOCK);

    // 10. goal_master_aquarist: 20 species + 5 Harbor Orders -> +350 pearls, +5 Festival Tokens
    addDiscoveries(s, 20);
    s.stats.ordersCompleted = 5;
    s.festivalTokens = 2;
    expect(getReefGoalProgress(s, REEF_GOAL_MAP.goal_master_aquarist)).toEqual({ current: 25, target: 25, complete: true });
    claimNext('goal_master_aquarist');
    expect(s.festivalTokens).toBe(7);

    // All rewards paid out, chain complete.
    expect(s.claimedGoals).toHaveLength(10);
    expect(s.pearls).toBe(startPearls + rewardSum);
    expect(s.totalPearlsEarned).toBe(startTotal + rewardSum);
    expect(s.lures.glimmer).toBe(1);
    expect(s.lures.pearl).toBe(1);
    expect(s.lures.deep).toBe(1);
    expect(s.lures.siren).toBe(1);
    expect(getActiveReefGoal(s)).toBeNull();
    expect(canClaimReefGoal(s)).toBe(false);
    expect(claimReefGoal(s)).toBeNull();
  });

  it('keeps claimReefGoal idempotent for an already-claimed goal and refuses incomplete goals', () => {
    const s = createDefaultSave();
    expect(claimReefGoal(s)).toBeNull();
    s.divesCompleted = 1;
    expect(claimReefGoal(s)?.id).toBe('goal_first_cast');
    const pearlsAfter = s.pearls;
    // Next goal (first bond) is incomplete.
    expect(canClaimReefGoal(s)).toBe(false);
    expect(claimReefGoal(s)).toBeNull();
    expect(s.pearls).toBe(pearlsAfter);
    expect(s.claimedGoals).toEqual(['goal_first_cast']);
  });
});

// ---------------------------------------------------------------------------
// UI notification summary & save migration
// ---------------------------------------------------------------------------

describe('Reef Goal notification flag & save migration', () => {
  it('flags a claimable Reef Goal in getNotificationSummary and adds it to dockCount', () => {
    const fresh = createDefaultSave();
    const freshSummary = getNotificationSummary(fresh);
    expect(freshSummary.goalClaimable).toBe(false);

    const ready = createDefaultSave();
    ready.divesCompleted = 1;
    const readySummary = getNotificationSummary(ready);
    expect(readySummary.goalClaimable).toBe(true);
    expect(readySummary.dockCount).toBe(freshSummary.dockCount + 1);
  });

  it('initialises claimedGoals and keeps save version/key constants stable', () => {
    expect(SAVE_VERSION).toBe(4);
    expect(SAVE_KEY).toBe('tideglass_save_v3');
    const fresh = createDefaultSave();
    expect(fresh.claimedGoals).toEqual([]);
  });

  it('sanitises claimedGoals in migrateSave (valid ids only, deduplicated)', () => {
    const legacy = migrateSave({ version: 3 });
    expect(legacy.claimedGoals).toEqual([]);

    const sanitized = migrateSave({
      claimedGoals: [
        'goal_first_cast',
        'not_a_goal',
        'goal_first_cast',
        42,
        null,
        'goal_two_roles',
        'toString',
        '__proto__',
        'goal_master_aquarist'
      ]
    });
    expect(sanitized.claimedGoals).toEqual(['goal_first_cast', 'goal_two_roles', 'goal_master_aquarist']);

    const notArray = migrateSave({ claimedGoals: 'goal_first_cast' });
    expect(notArray.claimedGoals).toEqual([]);

    const fresh = createDefaultSave();
    fresh.claimedGoals = ['goal_first_cast', 'goal_harmony'];
    const roundTrip = migrateSave(JSON.parse(JSON.stringify(fresh)), fresh.lastSavedAt);
    expect(roundTrip).toEqual(fresh);
    expect(roundTrip.claimedGoals).toEqual(['goal_first_cast', 'goal_harmony']);
  });
});
