import { describe, expect, it, vi } from 'vitest';

// Pin moon, weather and festival to neutral values so buildDiveModifiers tests
// isolate the tank ecosystem contributions.
vi.mock('../data/ocean', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../data/ocean')>();
  return {
    ...actual,
    getMoonPhase: () => ({ ...actual.MOON_MAP.waxing_crescent, pearlMult: 1 }),
    getOceanWeather: () => ({ ...actual.WEATHER_MAP.sunburst, xpMult: 1 }),
    getWeekFestival: () => ({ ...actual.FESTIVALS[0], id: 'none' as never })
  };
});

import { BOND_TIERS, DECOR_MAP } from '../data/catalog';
import {
  BEST_FRIEND_BOND_XP,
  COMPANION_BOND_XP,
  ECOSYSTEM_SYNERGIES,
  ECOSYSTEM_SYNERGY_MAP,
  OCEAN_BREEZE_DURATION_MS,
  TANK_CHARGE_MAX,
  THEME_ZONE_AFFINITY,
  WATER_CLEAN_SUGGEST_THRESHOLD,
  WATER_DRAIN_PER_SEC,
  WATER_QUALITY_MAX,
  WATER_QUALITY_MIN,
  WATER_SPARKLING_THRESHOLD,
  activateOceanBreeze,
  addTankCharge,
  calculateEffectiveTankPearlRate,
  consumeTideBlessing,
  drainWaterQuality,
  evaluateTankSynergies,
  getEcosystemBondMultiplier,
  getEcosystemHungerDrainMult,
  getEcosystemPearlMultiplier,
  getHarmonyStaminaRegenMult,
  getNextSynergyHint,
  getOceanBreezeRemainingSec,
  getTankDiveBonuses,
  getTankHarmonyScore,
  getTankSkillBonus,
  getWaterClarityMultiplier,
  isFishAtHomeInTheme,
  isOceanBreezeActive,
  isTideBlessingReady,
  restoreWaterQuality
} from '../data/ecosystem';
import {
  DEFAULT_DIVE_MODIFIERS,
  buildDiveModifiers,
  getBaseEffectiveSkill
} from '../data/fishing';
import {
  SAVE_KEY,
  SAVE_VERSION,
  calculateTankPearlRate,
  createDefaultSave,
  migrateSave
} from '../storage';
import type { FishInstance, SaveState } from '../types';

let fishSeq = 0;

function fish(speciesId: string, opts: { xp?: number; hunger?: number } = {}): FishInstance {
  fishSeq += 1;
  return {
    uid: `eco_${fishSeq}`,
    speciesId,
    sizeFactor: 1,
    caughtAt: 0,
    hunger: opts.hunger ?? 90,
    xp: opts.xp ?? 0
  };
}

/** Fresh save with starter fish and decor stripped for isolated synergy tests. */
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

/** Save where all six synergies are active simultaneously (role-neutral: 2 roles, no Guardian). */
function allSixSave(): SaveState {
  const s = bareSave();
  s.activeTheme = 'emerald';
  s.tankFish = [
    fish('tangerine_clown', { xp: 72, hunger: 80 }),
    fish('tangerine_clown', { xp: 72, hunger: 80 }),
    fish('leafy_ray', { xp: 0, hunger: 80 }),
    fish('sage_dragon', { xp: 72, hunger: 80 })
  ];
  s.activeDecor = ['kelp_left', 'coral_fan_pink'];
  return s;
}

function addInactiveWing(save: SaveState, wingFish: FishInstance[]): void {
  save.unlockedTanks = ['main', 'sanctuary'];
  save.tankWings = {
    sanctuary: {
      fish: wingFish,
      activeTheme: 'sunset',
      activeDecor: [],
      decorLayout: {}
    }
  };
}

// ---------------------------------------------------------------------------
// Theme -> Zone biome affinities
// ---------------------------------------------------------------------------

describe('theme biome affinities', () => {
  it('maps all seven themes to the exact zone affinities', () => {
    expect(THEME_ZONE_AFFINITY).toEqual({
      lagoon: ['shallow'],
      emerald: ['shallow', 'kelp'],
      sunset: ['shallow', 'shipwreck'],
      kelp_cathedral: ['kelp', 'cathedral'],
      midnight: ['shipwreck', 'trench'],
      coral_court: ['cathedral', 'trench'],
      caldera_glow: ['caldera', 'trench']
    });
  });

  it('recognises fish at home in each theme', () => {
    // shallow
    for (const theme of ['lagoon', 'emerald', 'sunset']) {
      expect(isFishAtHomeInTheme('tangerine_clown', theme)).toBe(true);
    }
    expect(isFishAtHomeInTheme('tangerine_clown', 'kelp_cathedral')).toBe(false);
    // kelp
    expect(isFishAtHomeInTheme('moss_minnow', 'emerald')).toBe(true);
    expect(isFishAtHomeInTheme('moss_minnow', 'kelp_cathedral')).toBe(true);
    expect(isFishAtHomeInTheme('moss_minnow', 'lagoon')).toBe(false);
    // shipwreck
    expect(isFishAtHomeInTheme('brass_goby', 'sunset')).toBe(true);
    expect(isFishAtHomeInTheme('brass_goby', 'midnight')).toBe(true);
    expect(isFishAtHomeInTheme('brass_goby', 'emerald')).toBe(false);
    // cathedral
    expect(isFishAtHomeInTheme('chorus_tang', 'kelp_cathedral')).toBe(true);
    expect(isFishAtHomeInTheme('chorus_tang', 'coral_court')).toBe(true);
    expect(isFishAtHomeInTheme('chorus_tang', 'midnight')).toBe(false);
    // trench
    expect(isFishAtHomeInTheme('spark_tetra', 'midnight')).toBe(true);
    expect(isFishAtHomeInTheme('spark_tetra', 'coral_court')).toBe(true);
    expect(isFishAtHomeInTheme('spark_tetra', 'caldera_glow')).toBe(true);
    expect(isFishAtHomeInTheme('spark_tetra', 'lagoon')).toBe(false);
    // caldera
    expect(isFishAtHomeInTheme('cinder_minnow', 'caldera_glow')).toBe(true);
    expect(isFishAtHomeInTheme('cinder_minnow', 'coral_court')).toBe(false);
  });

  it('handles named rares, festival fish and unknown ids safely', () => {
    expect(isFishAtHomeInTheme('old_barnaby', 'lagoon')).toBe(true); // shallow named rare
    expect(isFishAtHomeInTheme('moon_jelly', 'emerald')).toBe(true); // kelp festival species
    expect(isFishAtHomeInTheme('not_a_species', 'lagoon')).toBe(false);
    expect(isFishAtHomeInTheme('tangerine_clown', 'not_a_theme')).toBe(false);
    expect(isFishAtHomeInTheme('tangerine_clown', 'toString')).toBe(false);
    expect(isFishAtHomeInTheme('tangerine_clown', '__proto__')).toBe(false);
    expect(isFishAtHomeInTheme('toString', 'lagoon')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Ecosystem synergies
// ---------------------------------------------------------------------------

describe('ECOSYSTEM_SYNERGIES definitions', () => {
  it('exposes six synergies in catalog order with the specified bonuses', () => {
    expect(ECOSYSTEM_SYNERGIES.map((s) => s.id)).toEqual([
      'schooling',
      'biodiverse',
      'sheltered',
      'deep_resonance',
      'bonded_pod',
      'biome_mastery'
    ]);
    expect(ECOSYSTEM_SYNERGIES.map((s) => s.name)).toEqual([
      'Schooling Harmony',
      'Biodiverse Reef',
      'Sheltered Sanctuary',
      'Deep Resonance',
      'Bonded Pod',
      'Biome Sanctuary'
    ]);
    expect(ECOSYSTEM_SYNERGY_MAP.schooling).toMatchObject({ tankPearlBonusPct: 12, diveLuck: 1 });
    expect(ECOSYSTEM_SYNERGY_MAP.biodiverse).toMatchObject({ tankPearlBonusPct: 15, diveXpBonusPct: 10 });
    expect(ECOSYSTEM_SYNERGY_MAP.sheltered).toMatchObject({ hungerDrainMult: 0.85, bondXpBonusPct: 20 });
    expect(ECOSYSTEM_SYNERGY_MAP.deep_resonance).toMatchObject({ divePearlBonusPct: 10, diveDepthBonusM: 6 });
    expect(ECOSYSTEM_SYNERGY_MAP.bonded_pod).toMatchObject({ tankPearlBonusPct: 15, tugCooldownMult: 0.88 });
    expect(ECOSYSTEM_SYNERGY_MAP.biome_mastery).toMatchObject({ tankPearlBonusPct: 15, diveSizeBonus: 0.1 });
  });

  it('documents bond thresholds matching the catalog Companion tier', () => {
    const companion = BOND_TIERS.find((t) => t.name === 'Companion');
    expect(companion?.minXp).toBe(COMPANION_BOND_XP);
    expect(COMPANION_BOND_XP).toBe(72);
    expect(BEST_FRIEND_BOND_XP).toBe(150);
  });
});

describe('evaluateTankSynergies', () => {
  it('has ALL six synergies inactive on freshSave()', () => {
    const fresh = createDefaultSave();
    const ev = evaluateTankSynergies(fresh);
    expect(ev.activeIds).toEqual([]);
    expect(ev.active).toEqual([]);
    expect(ev.entries).toHaveLength(6);
    expect(ev.entries.every((e) => !e.active)).toBe(true);
    expect(ev.entries.map((e) => e.def.id)).toEqual(ECOSYSTEM_SYNERGIES.map((s) => s.id));
    expect(ev.totals).toEqual({
      tankPearlBonusPct: 0,
      diveLuck: 0,
      diveXpBonusPct: 0,
      bondXpBonusPct: 0,
      divePearlBonusPct: 0,
      diveDepthBonusM: 0,
      tugCooldownMult: 1,
      hungerDrainMult: 1,
      diveSizeBonus: 0
    });
  });

  it('reports per-synergy progress on the starter tank', () => {
    const ev = evaluateTankSynergies(createDefaultSave());
    const byId = Object.fromEntries(ev.entries.map((e) => [e.def.id, e]));
    expect(byId.schooling).toMatchObject({ active: false, progress: 1, target: 2 });
    expect(byId.biodiverse).toMatchObject({ active: false, progress: 1, target: 3 });
    // Starter decor (kelp + coral fan) satisfies the decor half, but only 1 fish.
    expect(byId.sheltered).toMatchObject({ active: false, progress: 1, target: 2 });
    expect(byId.deep_resonance).toMatchObject({ active: false, progress: 0, target: 2 });
    expect(byId.bonded_pod).toMatchObject({ active: false, progress: 0, target: 2 });
    expect(byId.biome_mastery).toMatchObject({ active: false, progress: 1, target: 3 });
  });

  describe('schooling (Schooling Harmony)', () => {
    it('activates with 2 fish of the same species in save.tankFish', () => {
      const s = bareSave();
      s.tankFish = [fish('tangerine_clown'), fish('tangerine_clown')];
      const ev = evaluateTankSynergies(s);
      expect(ev.activeIds).toEqual(['schooling']);
      expect(ev.totals.tankPearlBonusPct).toBe(12);
      expect(ev.totals.diveLuck).toBe(1);
      expect(ev.entries.find((e) => e.def.id === 'schooling')).toMatchObject({
        active: true,
        progress: 2,
        target: 2
      });
    });

    it('stays inactive for different species or a single fish', () => {
      const diff = bareSave();
      diff.tankFish = [fish('tangerine_clown'), fish('lagoon_tang')];
      expect(evaluateTankSynergies(diff).activeIds).not.toContain('schooling');
      const one = bareSave();
      one.tankFish = [fish('tangerine_clown')];
      expect(evaluateTankSynergies(one).activeIds).toEqual([]);
    });

    it('only counts the active tank, not stored fish or inactive wings', () => {
      const stored = bareSave();
      stored.tankFish = [fish('tangerine_clown')];
      stored.storedFish = [fish('tangerine_clown')];
      expect(evaluateTankSynergies(stored).activeIds).not.toContain('schooling');

      const wing = bareSave();
      wing.tankFish = [fish('tangerine_clown')];
      addInactiveWing(wing, [fish('tangerine_clown')]);
      expect(evaluateTankSynergies(wing).activeIds).not.toContain('schooling');
    });

    it('caps progress at the target', () => {
      const s = bareSave();
      s.tankFish = [fish('tangerine_clown'), fish('tangerine_clown'), fish('tangerine_clown')];
      const entry = evaluateTankSynergies(s).entries.find((e) => e.def.id === 'schooling');
      expect(entry).toMatchObject({ active: true, progress: 2, target: 2 });
    });
  });

  describe('biodiverse (Biodiverse Reef)', () => {
    it('activates with 3 distinct species in save.tankFish', () => {
      const s = bareSave();
      s.tankFish = [fish('tangerine_clown'), fish('lagoon_tang'), fish('moss_minnow')];
      const ev = evaluateTankSynergies(s);
      expect(ev.activeIds).toEqual(['biodiverse']);
      expect(ev.totals.tankPearlBonusPct).toBe(15);
      expect(ev.totals.diveXpBonusPct).toBe(10);
    });

    it('stays inactive with only 2 distinct species', () => {
      const s = bareSave();
      s.tankFish = [fish('tangerine_clown'), fish('lagoon_tang'), fish('lagoon_tang')];
      const ev = evaluateTankSynergies(s);
      expect(ev.activeIds).not.toContain('biodiverse');
      expect(ev.entries.find((e) => e.def.id === 'biodiverse')).toMatchObject({
        active: false,
        progress: 2,
        target: 3
      });
    });
  });

  describe('sheltered (Sheltered Sanctuary)', () => {
    it('activates with 2+ placed shelter decor and 2+ fish averaging 60+ hunger', () => {
      const s = bareSave();
      s.tankFish = [fish('tangerine_clown', { hunger: 60 }), fish('lagoon_tang', { hunger: 60 })];
      s.activeDecor = ['kelp_left', 'coral_fan_pink'];
      const ev = evaluateTankSynergies(s);
      expect(ev.activeIds).toEqual(['sheltered']);
      expect(ev.totals.hungerDrainMult).toBe(0.85);
      expect(ev.totals.bondXpBonusPct).toBe(20);
    });

    it('accepts every shelter decor kind', () => {
      const shelterIds = ['kelp_left', 'coral_fan_pink', 'brain_coral', 'anemone_glow', 'driftwood_arch', 'ruins_pillar'];
      for (const id of shelterIds) {
        expect(['kelp', 'coral_fan', 'brain_coral', 'anemone', 'driftwood', 'ruins']).toContain(DECOR_MAP[id].kind);
        const s = bareSave();
        s.tankFish = [fish('tangerine_clown'), fish('lagoon_tang')];
        s.activeDecor = ['pearl_clam', id]; // pearl_clam is not a shelter kind
        expect(evaluateTankSynergies(s).activeIds).toContain('sheltered');
      }
    });

    it('requires a shelter kind among the placed decor', () => {
      const s = bareSave();
      s.tankFish = [fish('tangerine_clown'), fish('lagoon_tang')];
      s.activeDecor = ['pearl_clam', 'crystal_spire'];
      expect(evaluateTankSynergies(s).activeIds).not.toContain('sheltered');
    });

    it('requires at least 2 valid placed decor (ignores bogus ids and duplicates)', () => {
      const one = bareSave();
      one.tankFish = [fish('tangerine_clown'), fish('lagoon_tang')];
      one.activeDecor = ['kelp_left'];
      expect(evaluateTankSynergies(one).activeIds).not.toContain('sheltered');

      const bogus = bareSave();
      bogus.tankFish = [fish('tangerine_clown'), fish('lagoon_tang')];
      bogus.activeDecor = ['kelp_left', 'not_real_decor'];
      expect(evaluateTankSynergies(bogus).activeIds).not.toContain('sheltered');

      const dup = bareSave();
      dup.tankFish = [fish('tangerine_clown'), fish('lagoon_tang')];
      dup.activeDecor = ['kelp_left', 'kelp_left'];
      expect(evaluateTankSynergies(dup).activeIds).not.toContain('sheltered');
    });

    it('requires average hunger >= 60 and at least 2 fish', () => {
      const ok = bareSave();
      ok.tankFish = [fish('tangerine_clown', { hunger: 100 }), fish('lagoon_tang', { hunger: 20 })];
      ok.activeDecor = ['kelp_left', 'coral_fan_pink'];
      expect(evaluateTankSynergies(ok).activeIds).toContain('sheltered'); // avg exactly 60

      const low = bareSave();
      low.tankFish = [fish('tangerine_clown', { hunger: 100 }), fish('lagoon_tang', { hunger: 19 })];
      low.activeDecor = ['kelp_left', 'coral_fan_pink'];
      expect(evaluateTankSynergies(low).activeIds).not.toContain('sheltered');

      const oneFish = bareSave();
      oneFish.tankFish = [fish('tangerine_clown', { hunger: 100 })];
      oneFish.activeDecor = ['kelp_left', 'coral_fan_pink'];
      const entry = evaluateTankSynergies(oneFish).entries.find((e) => e.def.id === 'sheltered');
      expect(entry).toMatchObject({ active: false, progress: 1, target: 2 });
    });
  });

  describe('deep_resonance (Deep Resonance)', () => {
    it('activates with 2 Rare or Mythic fish', () => {
      const s = bareSave();
      s.tankFish = [fish('cloud_puffer'), fish('leafy_ray')]; // both rare
      const ev = evaluateTankSynergies(s);
      expect(ev.activeIds).toEqual(['deep_resonance']);
      expect(ev.totals.divePearlBonusPct).toBe(10);
      expect(ev.totals.diveDepthBonusM).toBe(6);

      const mixed = bareSave();
      mixed.tankFish = [fish('cloud_puffer'), fish('prism_betta')]; // rare + mythic
      expect(evaluateTankSynergies(mixed).activeIds).toEqual(['deep_resonance']);

      const mythics = bareSave();
      mythics.tankFish = [fish('prism_betta'), fish('aurora_dragon')];
      expect(evaluateTankSynergies(mythics).activeIds).toEqual(['deep_resonance']);
    });

    it('stays inactive with fewer than 2 rare/mythic fish in the active tank', () => {
      const s = bareSave();
      s.tankFish = [fish('cloud_puffer'), fish('tangerine_clown'), fish('lagoon_tang')];
      const ev = evaluateTankSynergies(s);
      expect(ev.activeIds).not.toContain('deep_resonance');
      expect(ev.entries.find((e) => e.def.id === 'deep_resonance')).toMatchObject({
        active: false,
        progress: 1,
        target: 2
      });

      const stored = bareSave();
      stored.tankFish = [fish('cloud_puffer')];
      stored.storedFish = [fish('leafy_ray')];
      expect(evaluateTankSynergies(stored).activeIds).not.toContain('deep_resonance');
    });
  });

  describe('bonded_pod (Bonded Pod)', () => {
    it('activates with 2 Companion+ fish (xp >= 72)', () => {
      const s = bareSave();
      s.tankFish = [fish('tangerine_clown', { xp: 72 }), fish('lagoon_tang', { xp: 72 })];
      const ev = evaluateTankSynergies(s);
      expect(ev.activeIds).toEqual(['bonded_pod']);
      expect(ev.totals.tankPearlBonusPct).toBe(15);
      expect(ev.totals.tugCooldownMult).toBeCloseTo(0.88);
    });

    it('activates with 1 Best Friend+ fish (xp >= 150)', () => {
      const s = bareSave();
      s.tankFish = [fish('tangerine_clown', { xp: 150 })];
      const ev = evaluateTankSynergies(s);
      expect(ev.activeIds).toEqual(['bonded_pod']);
      expect(ev.entries.find((e) => e.def.id === 'bonded_pod')).toMatchObject({
        active: true,
        progress: 2,
        target: 2
      });
    });

    it('stays inactive at xp 71 and with a single Companion+ fish', () => {
      const almost = bareSave();
      almost.tankFish = [fish('tangerine_clown', { xp: 71 }), fish('lagoon_tang', { xp: 71 })];
      expect(evaluateTankSynergies(almost).activeIds).not.toContain('bonded_pod');

      const one = bareSave();
      one.tankFish = [fish('tangerine_clown', { xp: 149 }), fish('lagoon_tang', { xp: 71 })];
      const entry = evaluateTankSynergies(one).entries.find((e) => e.def.id === 'bonded_pod');
      expect(entry).toMatchObject({ active: false, progress: 1, target: 2 });
    });

    it('counts swimming fish across inactive unlocked wings but never stored fish', () => {
      const wing = bareSave();
      wing.tankFish = [];
      addInactiveWing(wing, [fish('tangerine_clown', { xp: 72 }), fish('lagoon_tang', { xp: 72 })]);
      expect(evaluateTankSynergies(wing).activeIds).toEqual(['bonded_pod']);

      const stored = bareSave();
      stored.storedFish = [fish('tangerine_clown', { xp: 200 }), fish('lagoon_tang', { xp: 200 })];
      expect(evaluateTankSynergies(stored).activeIds).not.toContain('bonded_pod');

      const lockedWing = bareSave();
      lockedWing.tankFish = [];
      lockedWing.tankWings = {
        sanctuary: {
          fish: [fish('tangerine_clown', { xp: 72 }), fish('lagoon_tang', { xp: 72 })],
          activeTheme: 'sunset',
          activeDecor: [],
          decorLayout: {}
        }
      };
      // sanctuary is in tankWings but NOT unlocked
      expect(evaluateTankSynergies(lockedWing).activeIds).not.toContain('bonded_pod');
    });
  });

  describe('biome_mastery (Biome Sanctuary)', () => {
    it('activates with 3 fish at home in the active theme', () => {
      const s = bareSave();
      s.activeTheme = 'emerald';
      s.tankFish = [fish('moss_minnow'), fish('amber_damsel'), fish('tangerine_clown')];
      const ev = evaluateTankSynergies(s);
      expect(ev.activeIds).toContain('biome_mastery');
      expect(ev.totals.diveSizeBonus).toBe(0.1);
    });

    it('toggles when the active theme changes', () => {
      const s = bareSave();
      s.tankFish = [fish('moss_minnow'), fish('amber_damsel'), fish('jade_seahorse')];
      s.activeTheme = 'kelp_cathedral';
      expect(evaluateTankSynergies(s).activeIds).toContain('biome_mastery');
      s.activeTheme = 'lagoon';
      const ev = evaluateTankSynergies(s);
      expect(ev.activeIds).not.toContain('biome_mastery');
      expect(ev.entries.find((e) => e.def.id === 'biome_mastery')).toMatchObject({
        active: false,
        progress: 0,
        target: 3
      });
    });

    it('needs 3 at-home fish, not just 2 of 3', () => {
      const s = bareSave();
      s.activeTheme = 'lagoon';
      s.tankFish = [fish('tangerine_clown'), fish('lagoon_tang'), fish('moss_minnow')];
      const entry = evaluateTankSynergies(s).entries.find((e) => e.def.id === 'biome_mastery');
      expect(entry).toMatchObject({ active: false, progress: 2, target: 3 });
    });
  });

  it('activates all six synergies together and sums their totals', () => {
    const ev = evaluateTankSynergies(allSixSave());
    expect(ev.activeIds).toEqual([
      'schooling',
      'biodiverse',
      'sheltered',
      'deep_resonance',
      'bonded_pod',
      'biome_mastery'
    ]);
    expect(ev.active.map((d) => d.id)).toEqual(ev.activeIds);
    expect(ev.entries.every((e) => e.active && e.progress === e.target)).toBe(true);
    expect(ev.totals.tankPearlBonusPct).toBe(57);
    expect(ev.totals.diveLuck).toBe(1);
    expect(ev.totals.diveXpBonusPct).toBe(10);
    expect(ev.totals.bondXpBonusPct).toBe(20);
    expect(ev.totals.divePearlBonusPct).toBe(10);
    expect(ev.totals.diveDepthBonusM).toBe(6);
    expect(ev.totals.tugCooldownMult).toBeCloseTo(0.88);
    expect(ev.totals.hungerDrainMult).toBe(0.85);
    expect(ev.totals.diveSizeBonus).toBe(0.1);
  });
});

// ---------------------------------------------------------------------------
// Bonded Crew Skill Bonus
// ---------------------------------------------------------------------------

describe('getTankSkillBonus', () => {
  it('returns 0 on freshSave() and for fish below Companion bond', () => {
    expect(getTankSkillBonus(createDefaultSave())).toBe(0);
    const s = bareSave();
    s.tankFish = [fish('tangerine_clown', { xp: 71 }), fish('lagoon_tang', { xp: 0 })];
    expect(getTankSkillBonus(s)).toBe(0);
  });

  it('grants +3 per Companion+ fish across all swimming wings', () => {
    const s = bareSave();
    s.tankFish = [fish('tangerine_clown', { xp: 72 }), fish('lagoon_tang', { xp: 200 })];
    expect(getTankSkillBonus(s)).toBe(6);

    addInactiveWing(s, [fish('moss_minnow', { xp: 72 }), fish('amber_damsel', { xp: 71 })]);
    expect(getTankSkillBonus(s)).toBe(9);
  });

  it('ignores stored fish and locked wings', () => {
    const s = bareSave();
    s.storedFish = [fish('tangerine_clown', { xp: 300 }), fish('lagoon_tang', { xp: 300 })];
    expect(getTankSkillBonus(s)).toBe(0);

    s.tankWings = {
      sanctuary: {
        fish: [fish('moss_minnow', { xp: 300 })],
        activeTheme: 'sunset',
        activeDecor: [],
        decorLayout: {}
      }
    };
    expect(getTankSkillBonus(s)).toBe(0);
  });

  it('caps at +30 even with many Companion+ fish', () => {
    const s = bareSave();
    s.tankFish = Array.from({ length: 10 }, () => fish('tangerine_clown', { xp: 72 }));
    expect(getTankSkillBonus(s)).toBe(30);
    s.tankFish.push(fish('lagoon_tang', { xp: 240 }));
    expect(getTankSkillBonus(s)).toBe(30);
  });
});

// ---------------------------------------------------------------------------
// Water clarity
// ---------------------------------------------------------------------------

describe('water clarity', () => {
  it('exposes the specified constants', () => {
    expect(WATER_QUALITY_MIN).toBe(40);
    expect(WATER_QUALITY_MAX).toBe(100);
    expect(WATER_SPARKLING_THRESHOLD).toBe(80);
    expect(WATER_CLEAN_SUGGEST_THRESHOLD).toBe(85);
    expect(WATER_DRAIN_PER_SEC).toBe(0.055);
  });

  it('maps clarity tiers to pearl multipliers', () => {
    expect(getWaterClarityMultiplier(100)).toBe(1.15);
    expect(getWaterClarityMultiplier(80)).toBe(1.15);
    expect(getWaterClarityMultiplier(79.999)).toBe(1);
    expect(getWaterClarityMultiplier(60)).toBe(1);
    expect(getWaterClarityMultiplier(59.999)).toBe(0.85);
    expect(getWaterClarityMultiplier(40)).toBe(0.85);
    expect(getWaterClarityMultiplier(0)).toBe(0.85);
    expect(getWaterClarityMultiplier(-25)).toBe(0.85);
    expect(getWaterClarityMultiplier(Number.NaN)).toBe(1.15);
  });

  it('drains over time and clamps to [40, 100]', () => {
    const s = bareSave();
    expect(drainWaterQuality(s, 100)).toBeCloseTo(94.5);
    expect(s.waterQuality).toBeCloseTo(94.5);

    expect(drainWaterQuality(s, 100)).toBeCloseTo(89);
    // draining past the floor clamps at 40
    expect(drainWaterQuality(s, 1000)).toBe(40);
    // huge elapsed time stays at the floor
    expect(drainWaterQuality(s, 10_000_000)).toBe(40);
    expect(s.waterQuality).toBe(40);
    expect(drainWaterQuality(s, 100)).toBe(40);
  });

  it('halves the drain while a Cleaner Shrimp is active', () => {
    const s = bareSave();
    s.ownedCompanions = ['cleaner_shrimp'];
    s.activeCompanions = ['cleaner_shrimp'];
    expect(drainWaterQuality(s, 100)).toBeCloseTo(97.25); // 0.055 * 100 * 0.5 = 2.75
    expect(drainWaterQuality(s, 1_000_000)).toBe(40);

    const resting = bareSave();
    resting.ownedCompanions = ['cleaner_shrimp'];
    resting.activeCompanions = [];
    expect(drainWaterQuality(resting, 100)).toBeCloseTo(94.5);
  });

  it('initialises missing or invalid waterQuality to 100', () => {
    const s = bareSave();
    delete (s as Partial<SaveState>).waterQuality;
    expect(drainWaterQuality(s, 0)).toBe(100);
    expect(s.waterQuality).toBe(100);

    const nan = bareSave();
    nan.waterQuality = Number.NaN;
    expect(drainWaterQuality(nan, 0)).toBe(100);
    expect(nan.waterQuality).toBe(100);

    const negativeDt = bareSave();
    negativeDt.waterQuality = 70;
    expect(drainWaterQuality(negativeDt, -50)).toBe(70);
    expect(drainWaterQuality(negativeDt, Number.NaN)).toBe(70);
    expect(drainWaterQuality(negativeDt, Number.POSITIVE_INFINITY)).toBe(70);
    expect(negativeDt.waterQuality).toBe(70);
  });

  it('clamps out-of-range starting values before draining', () => {
    const low = bareSave();
    low.waterQuality = 5;
    expect(drainWaterQuality(low, 1)).toBe(40);

    const high = bareSave();
    high.waterQuality = 500;
    expect(drainWaterQuality(high, 10)).toBeCloseTo(100 - WATER_DRAIN_PER_SEC * 10);
  });

  it('restores water quality and clamps to [40, 100]', () => {
    const s = bareSave();
    s.waterQuality = 50;
    expect(restoreWaterQuality(s, 10)).toBe(60);
    expect(s.waterQuality).toBe(60);
    expect(restoreWaterQuality(s, 1000)).toBe(100);
    expect(restoreWaterQuality(s, 10)).toBe(100);
    expect(restoreWaterQuality(s, -500)).toBe(40);
    expect(restoreWaterQuality(s, 5)).toBe(45);
    expect(restoreWaterQuality(s, Number.NaN)).toBe(45);

    const missing = bareSave();
    delete (missing as Partial<SaveState>).waterQuality;
    expect(restoreWaterQuality(missing, 0)).toBe(100);
    expect(missing.waterQuality).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// Ocean Breeze Buff (Fishing -> Tank)
// ---------------------------------------------------------------------------

describe('Ocean Breeze buff', () => {
  it('activates for exactly five minutes and expires cleanly', () => {
    expect(OCEAN_BREEZE_DURATION_MS).toBe(5 * 60 * 1000);
    const s = bareSave();
    expect(isOceanBreezeActive(s, 1000)).toBe(false);
    expect(getOceanBreezeRemainingSec(s, 1000)).toBe(0);

    activateOceanBreeze(s, 1000);
    expect(s.oceanBreezeUntil).toBe(1000 + OCEAN_BREEZE_DURATION_MS);
    expect(isOceanBreezeActive(s, 1000)).toBe(true);
    expect(isOceanBreezeActive(s, 1000 + OCEAN_BREEZE_DURATION_MS - 1)).toBe(true);
    expect(isOceanBreezeActive(s, 1000 + OCEAN_BREEZE_DURATION_MS)).toBe(false);
    expect(isOceanBreezeActive(s, 1000 + OCEAN_BREEZE_DURATION_MS + 1)).toBe(false);

    expect(getOceanBreezeRemainingSec(s, 1000)).toBe(300);
    expect(getOceanBreezeRemainingSec(s, 1000 + 60_000)).toBe(240);
    expect(getOceanBreezeRemainingSec(s, 1000 + OCEAN_BREEZE_DURATION_MS)).toBe(0);
    expect(getOceanBreezeRemainingSec(s, 1000 + OCEAN_BREEZE_DURATION_MS + 50_000)).toBe(0);
  });

  it('treats missing or non-finite timestamps as inactive', () => {
    expect(isOceanBreezeActive({ oceanBreezeUntil: 0 }, 0)).toBe(false);
    expect(isOceanBreezeActive({ oceanBreezeUntil: Number.NaN }, 100)).toBe(false);
    expect(isOceanBreezeActive({ oceanBreezeUntil: undefined as unknown as number }, 100)).toBe(false);
    expect(getOceanBreezeRemainingSec({ oceanBreezeUntil: Number.NaN }, 100)).toBe(0);
    expect(getOceanBreezeRemainingSec({ oceanBreezeUntil: 500 }, Number.NaN)).toBe(0);
  });

  it('refreshes to now + duration when reactivated', () => {
    const s = bareSave();
    activateOceanBreeze(s, 1000);
    activateOceanBreeze(s, 50_000);
    expect(s.oceanBreezeUntil).toBe(50_000 + OCEAN_BREEZE_DURATION_MS);
    expect(getOceanBreezeRemainingSec(s, 50_000)).toBe(300);
  });
});

// ---------------------------------------------------------------------------
// Tide Blessing Charge (Tank -> Next Dive)
// ---------------------------------------------------------------------------

describe('Tide Blessing charge', () => {
  it('starts empty and cannot be consumed on freshSave()', () => {
    const s = createDefaultSave();
    expect(TANK_CHARGE_MAX).toBe(100);
    expect(s.tankCharge).toBe(0);
    expect(isTideBlessingReady(s)).toBe(false);
    expect(consumeTideBlessing(s)).toBe(false);
    expect(s.tankCharge).toBe(0);
  });

  it('adds charge, clamps at 100 and reports justBecameReady once', () => {
    const s = bareSave();
    expect(addTankCharge(s, 30)).toEqual({ charge: 30, justBecameReady: false });
    expect(s.tankCharge).toBe(30);
    expect(addTankCharge(s, 69)).toEqual({ charge: 99, justBecameReady: false });
    expect(addTankCharge(s, 1)).toEqual({ charge: 100, justBecameReady: true });
    expect(isTideBlessingReady(s)).toBe(true);
    // further charge while already ready never re-triggers
    expect(addTankCharge(s, 25)).toEqual({ charge: 100, justBecameReady: false });
    expect(consumeTideBlessing(s)).toBe(true);
    expect(s.tankCharge).toBe(0);
    expect(consumeTideBlessing(s)).toBe(false);
  });

  it('reports justBecameReady when a single large gain crosses the threshold', () => {
    const s = bareSave();
    expect(addTankCharge(s, 100)).toEqual({ charge: 100, justBecameReady: true });
    const s2 = bareSave();
    expect(addTankCharge(s2, 999)).toEqual({ charge: 100, justBecameReady: true });
  });

  it('ignores zero, negative and non-finite additions', () => {
    const s = bareSave();
    s.tankCharge = 40;
    expect(addTankCharge(s, 0)).toEqual({ charge: 40, justBecameReady: false });
    expect(addTankCharge(s, -10)).toEqual({ charge: 40, justBecameReady: false });
    expect(addTankCharge(s, Number.NaN)).toEqual({ charge: 40, justBecameReady: false });
    expect(addTankCharge(s, Number.POSITIVE_INFINITY)).toEqual({ charge: 40, justBecameReady: false });
    expect(s.tankCharge).toBe(40);
  });

  it('defaults missing or invalid tankCharge to 0', () => {
    const missing = bareSave();
    delete (missing as Partial<SaveState>).tankCharge;
    expect(isTideBlessingReady(missing)).toBe(false);
    expect(addTankCharge(missing, 55)).toEqual({ charge: 55, justBecameReady: false });

    const nan = bareSave();
    nan.tankCharge = Number.NaN;
    expect(isTideBlessingReady(nan)).toBe(false);
    expect(addTankCharge(nan, 10)).toEqual({ charge: 10, justBecameReady: false });
  });

  it('isTideBlessingReady only accepts values at or above 100', () => {
    expect(isTideBlessingReady({ tankCharge: 100 })).toBe(true);
    expect(isTideBlessingReady({ tankCharge: 150 })).toBe(true);
    expect(isTideBlessingReady({ tankCharge: 99.9 })).toBe(false);
    expect(isTideBlessingReady({ tankCharge: 0 })).toBe(false);
    expect(isTideBlessingReady({ tankCharge: undefined as unknown as number })).toBe(false);
    expect(isTideBlessingReady({ tankCharge: Number.NaN })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Tank -> Dive Bonus Aggregator
// ---------------------------------------------------------------------------

describe('getTankDiveBonuses', () => {
  it('returns completely neutral values on freshSave()', () => {
    expect(getTankDiveBonuses(createDefaultSave())).toEqual({
      effectiveSkill: 0,
      luckLevels: 0,
      depthBonusMeters: 0,
      pearlMult: 1,
      xpMult: 1,
      tugCooldownMult: 1,
      poolBonus: 0,
      sizeBonus: 0,
      hazardRadiusMult: 1,
      steadyDurationBonus: 0,
      blessedCast: false,
      activeSynergies: [],
      summaryTags: []
    });
  });

  it('grants +3 skill with one Companion+ fish', () => {
    const s = bareSave();
    s.tankFish = [fish('tangerine_clown', { xp: 72 })];
    expect(getTankDiveBonuses(s)).toEqual({
      effectiveSkill: 3,
      luckLevels: 0,
      depthBonusMeters: 0,
      pearlMult: 1,
      xpMult: 1,
      tugCooldownMult: 1,
      poolBonus: 0,
      sizeBonus: 0,
      hazardRadiusMult: 1,
      steadyDurationBonus: 0,
      blessedCast: false,
      activeSynergies: [],
      summaryTags: ['+3 Skill']
    });
  });

  it('aggregates individual synergies into dive bonuses and summary tags', () => {
    const school = bareSave();
    school.tankFish = [fish('tangerine_clown'), fish('tangerine_clown')];
    const schoolBonus = getTankDiveBonuses(school);
    expect(schoolBonus).toMatchObject({
      effectiveSkill: 0,
      luckLevels: 1,
      depthBonusMeters: 0,
      pearlMult: 1,
      xpMult: 1,
      tugCooldownMult: 1,
      poolBonus: 0,
      sizeBonus: 0,
      blessedCast: false,
      activeSynergies: ['schooling'],
      summaryTags: ['+1 Luck']
    });

    const bio = bareSave();
    bio.tankFish = [fish('tangerine_clown'), fish('lagoon_tang'), fish('moss_minnow')];
    expect(getTankDiveBonuses(bio)).toMatchObject({
      pearlMult: 1,
      xpMult: 1.1,
      activeSynergies: ['biodiverse'],
      summaryTags: ['+10% Dive XP']
    });

    const deep = bareSave();
    deep.tankFish = [fish('leafy_ray'), fish('sage_dragon')]; // rare + mythic, no Guardian role
    expect(getTankDiveBonuses(deep)).toMatchObject({
      depthBonusMeters: 6,
      pearlMult: 1.1,
      activeSynergies: ['deep_resonance'],
      summaryTags: ['+6m Depth', '+10% Dive Pearls']
    });

    const pod = bareSave();
    pod.tankFish = [fish('tangerine_clown', { xp: 72 }), fish('lagoon_tang', { xp: 72 })];
    const podBonus = getTankDiveBonuses(pod);
    expect(podBonus.effectiveSkill).toBe(6);
    expect(podBonus.tugCooldownMult).toBeCloseTo(0.88);
    expect(podBonus.activeSynergies).toEqual(['bonded_pod']);
    expect(podBonus.summaryTags).toEqual(['+6 Skill', '-12% Tug CD']);

    const biome = bareSave();
    biome.tankFish = [fish('lagoon_tang'), fish('lagoon_tang'), fish('peach_butterfly')];
    const biomeBonus = getTankDiveBonuses(biome);
    expect(biomeBonus.sizeBonus).toBe(0.1);
    expect(biomeBonus.activeSynergies).toEqual(['schooling', 'biome_mastery']);
    expect(biomeBonus.summaryTags).toEqual(['+1 Luck', '+10% Fish Size']);
  });

  it('adds the Tide Blessing bonuses when charged', () => {
    const s = bareSave();
    s.tankCharge = TANK_CHARGE_MAX;
    const b = getTankDiveBonuses(s);
    expect(b.blessedCast).toBe(true);
    expect(b.effectiveSkill).toBe(0);
    expect(b.luckLevels).toBe(1);
    expect(b.depthBonusMeters).toBe(0);
    expect(b.pearlMult).toBe(1.25);
    expect(b.xpMult).toBe(1.25);
    expect(b.tugCooldownMult).toBe(1);
    expect(b.poolBonus).toBe(1);
    expect(b.sizeBonus).toBeCloseTo(0.15);
    expect(b.activeSynergies).toEqual([]);
    expect(b.summaryTags).toEqual([
      '+1 Luck',
      '+25% Dive Pearls',
      '+25% Dive XP',
      '+1 Pool',
      '+15% Fish Size',
      'Blessed Cast'
    ]);
  });

  it('stacks all six synergies plus Tide Blessing', () => {
    const s = allSixSave();
    s.tankCharge = 100;
    const b = getTankDiveBonuses(s);
    expect(b.effectiveSkill).toBe(9); // 3 Companion+ fish * 3
    expect(b.luckLevels).toBe(2); // schooling + blessed
    expect(b.depthBonusMeters).toBe(6);
    expect(b.pearlMult).toBeCloseTo(1.1 * 1.25);
    expect(b.xpMult).toBeCloseTo(1.1 * 1.25);
    expect(b.tugCooldownMult).toBeCloseTo(0.88);
    expect(b.poolBonus).toBe(1);
    expect(b.sizeBonus).toBeCloseTo(0.25);
    expect(b.blessedCast).toBe(true);
    expect(b.activeSynergies).toEqual([
      'schooling',
      'biodiverse',
      'sheltered',
      'deep_resonance',
      'bonded_pod',
      'biome_mastery'
    ]);
    expect(b.summaryTags).toEqual([
      '+9 Skill',
      '+2 Luck',
      '+6m Depth',
      '+38% Dive Pearls',
      '+38% Dive XP',
      '-12% Tug CD',
      '+1 Pool',
      '+25% Fish Size',
      'Blessed Cast'
    ]);
  });

  it('returns a fresh activeSynergies array that callers cannot mutate', () => {
    const s = allSixSave();
    const first = getTankDiveBonuses(s);
    first.activeSynergies.push('schooling');
    first.summaryTags.push('mutated');
    const second = getTankDiveBonuses(s);
    expect(second.activeSynergies).toHaveLength(6);
    expect(second.summaryTags).not.toContain('mutated');
  });
});

// ---------------------------------------------------------------------------
// buildDiveModifiers integration
// ---------------------------------------------------------------------------

describe('buildDiveModifiers + tank ecosystem', () => {
  it('leaves a fresh save exactly as before (no blessedCast key)', () => {
    const s = createDefaultSave();
    const m = buildDiveModifiers(s);
    expect(m).toEqual({ ...DEFAULT_DIVE_MODIFIERS, effectiveSkill: getBaseEffectiveSkill(s) });
    expect('blessedCast' in m).toBe(false);
  });

  it('folds deep resonance and a charged Tide Blessing into dive modifiers', () => {
    const s = bareSave();
    s.tankFish = [fish('leafy_ray'), fish('sage_dragon')];
    s.tankCharge = 100;
    const m = buildDiveModifiers(s);
    expect(m.effectiveSkill).toBe(getBaseEffectiveSkill(s));
    expect(m.luckLevels).toBe(1);
    expect(m.depthBonusMeters).toBe(6);
    expect(m.pearlMult).toBeCloseTo(1.375);
    expect(m.xpMult).toBeCloseTo(1.25);
    expect(m.tugCooldownMult).toBe(1);
    expect(m.poolBonus).toBe(1);
    expect(m.sizeBonus).toBeCloseTo(0.15);
    expect(m.blessedCast).toBe(true);
  });

  it('stacks folded tank bonuses multiplicatively with lures and other modifiers', () => {
    const s = bareSave();
    s.tankFish = [fish('leafy_ray'), fish('sage_dragon')];
    s.tankCharge = 100;
    s.lures.pearl = 1;
    s.selectedLure = 'pearl';
    const m = buildDiveModifiers(s);
    expect(m.pearlMult).toBeCloseTo(1.25 * 1.1 * 1.25);
    expect(m.depthBonusMeters).toBe(6);
    expect(m.poolBonus).toBe(1);
    expect(m.blessedCast).toBe(true);
  });

  it('folds schooling, bonded pod and skill bonuses without blessing', () => {
    const s = bareSave();
    s.tankFish = [fish('tangerine_clown', { xp: 72 }), fish('tangerine_clown', { xp: 72 })];
    const m = buildDiveModifiers(s);
    expect(m.effectiveSkill).toBe(getBaseEffectiveSkill(s) + 6);
    expect(m.luckLevels).toBe(1);
    expect(m.depthBonusMeters).toBe(0);
    expect(m.pearlMult).toBe(1);
    expect(m.xpMult).toBe(1);
    expect(m.tugCooldownMult).toBeCloseTo(0.88);
    expect(m.poolBonus).toBe(0);
    expect(m.sizeBonus).toBe(0);
    expect('blessedCast' in m).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Effective tank pearl & bond multipliers
// ---------------------------------------------------------------------------

describe('ecosystem multipliers', () => {
  it('getEcosystemHungerDrainMult is 0.85 only with Sheltered Sanctuary', () => {
    expect(getEcosystemHungerDrainMult(createDefaultSave())).toBe(1);
    expect(getEcosystemHungerDrainMult(allSixSave())).toBe(0.85);

    const noDecor = allSixSave();
    noDecor.activeDecor = [];
    expect(getEcosystemHungerDrainMult(noDecor)).toBe(1);
  });

  it('getEcosystemBondMultiplier combines Sheltered Sanctuary and Ocean Breeze', () => {
    const now = 10_000;
    expect(getEcosystemBondMultiplier(createDefaultSave(), now)).toBe(1);

    // Sheltered only: 1.2 (two foragers -> no Shoal Mentor role bonus)
    const s = bareSave();
    s.tankFish = [fish('lagoon_tang'), fish('moss_minnow')];
    s.activeDecor = ['kelp_left', 'coral_fan_pink'];
    expect(getEcosystemBondMultiplier(s, now)).toBe(1.2);

    // Sheltered + Ocean Breeze: 1.2 * 1.5 = 1.8
    activateOceanBreeze(s, now);
    expect(getEcosystemBondMultiplier(s, now)).toBe(1.8);
    expect(getEcosystemBondMultiplier(s, now + OCEAN_BREEZE_DURATION_MS - 1)).toBe(1.8);
    // expired
    expect(getEcosystemBondMultiplier(s, now + OCEAN_BREEZE_DURATION_MS)).toBe(1.2);

    // Ocean Breeze without shelter: 1.5
    const breezeOnly = bareSave();
    activateOceanBreeze(breezeOnly, now);
    expect(getEcosystemBondMultiplier(breezeOnly, now)).toBe(1.5);
  });

  it('getEcosystemPearlMultiplier applies clarity, synergies, at-home share and breeze', () => {
    const now = 10_000;
    const fresh = createDefaultSave();
    // 100 quality = 1.15x clarity, only 1 fish so no at-home share
    expect(getEcosystemPearlMultiplier(fresh, now)).toBe(1.15);
    expect(getEcosystemPearlMultiplier(fresh, now)).toBeCloseTo(1.15);

    fresh.waterQuality = 80;
    expect(getEcosystemPearlMultiplier(fresh, now)).toBe(1.15);
    fresh.waterQuality = 79;
    expect(getEcosystemPearlMultiplier(fresh, now)).toBe(1);
    fresh.waterQuality = 60;
    expect(getEcosystemPearlMultiplier(fresh, now)).toBe(1);
    fresh.waterQuality = 59;
    expect(getEcosystemPearlMultiplier(fresh, now)).toBe(0.85);
    fresh.waterQuality = 40;
    expect(getEcosystemPearlMultiplier(fresh, now)).toBe(0.85);

    // missing water quality defaults to 100
    const missing = bareSave();
    delete (missing as Partial<SaveState>).waterQuality;
    expect(getEcosystemPearlMultiplier(missing, now)).toBe(1.15);
  });

  it('scales the at-home bonus by share of active fish when there are 2+ fish', () => {
    const now = 10_000;
    const both = bareSave();
    both.tankFish = [fish('tangerine_clown'), fish('lagoon_tang')]; // both shallow, distinct
    // 15% at-home * 1.15 clarity
    expect(getEcosystemPearlMultiplier(both, now)).toBe(1.3225);
    expect(getEcosystemPearlMultiplier(both, now)).toBeCloseTo(1.15 * 1.15);

    const half = bareSave();
    half.tankFish = [fish('tangerine_clown'), fish('leafy_ray')]; // 1 of 2 at home in lagoon
    // (1 + 7.5/100) * 1.15
    expect(getEcosystemPearlMultiplier(half, now)).toBe(1.23625);

    const none = bareSave();
    none.tankFish = [fish('leafy_ray'), fish('chorus_tang')]; // neither at home in lagoon
    expect(getEcosystemPearlMultiplier(none, now)).toBe(1.15);

    // 1 fish at home gets no share bonus
    const single = bareSave();
    single.tankFish = [fish('tangerine_clown')];
    expect(getEcosystemPearlMultiplier(single, now)).toBe(1.15);
  });

  it('adds synergy tank pearl bonuses, clarity and Ocean Breeze', () => {
    const now = 10_000;
    const s = bareSave();
    s.tankFish = [fish('tangerine_clown'), fish('tangerine_clown')];
    // schooling 12% + at-home 15% = 27% -> 1.27 * 1.15
    expect(getEcosystemPearlMultiplier(s, now)).toBe(1.4605);

    s.waterQuality = 50; // cloudy 0.85
    expect(getEcosystemPearlMultiplier(s, now)).toBeCloseTo(1.27 * 0.85);

    // Ocean Breeze x1.25
    const windy = bareSave();
    windy.tankFish = [fish('tangerine_clown'), fish('tangerine_clown')];
    activateOceanBreeze(windy, now);
    expect(getEcosystemPearlMultiplier(windy, now)).toBeCloseTo(1.27 * 1.15 * 1.25);
    expect(getEcosystemPearlMultiplier(windy, now + OCEAN_BREEZE_DURATION_MS)).toBeCloseTo(1.27 * 1.15);

    // All six + breeze: (1 + (57 + 15)/100) * 1.15 * 1.25
    const six = allSixSave();
    activateOceanBreeze(six, now);
    expect(getEcosystemPearlMultiplier(six, now)).toBe(2.4725);
    expect(getEcosystemPearlMultiplier(six, now)).toBeCloseTo(1.72 * 1.15 * 1.25);

    six.waterQuality = 50;
    expect(getEcosystemPearlMultiplier(six, now)).toBeCloseTo(1.72 * 0.85 * 1.25);
  });

  it('calculateEffectiveTankPearlRate scales calculateTankPearlRate and rounds to 0.1', () => {
    const now = 10_000;
    const fresh = createDefaultSave();
    const baseRate = calculateTankPearlRate(fresh);
    const expected = Math.round(baseRate * getEcosystemPearlMultiplier(fresh, now) * 10) / 10;
    expect(calculateEffectiveTankPearlRate(fresh, now)).toBe(expected);
    expect(calculateEffectiveTankPearlRate(fresh, now)).toBe(
      Math.round(baseRate * 1.15 * 10) / 10
    );

    const six = allSixSave();
    activateOceanBreeze(six, now);
    const sixBase = calculateTankPearlRate(six);
    const sixExpected = Math.round(sixBase * 2.4725 * 10) / 10;
    expect(calculateEffectiveTankPearlRate(six, now)).toBe(sixExpected);
    expect(calculateEffectiveTankPearlRate(six, now)).toBeGreaterThan(sixBase);

    const cloudy = bareSave();
    cloudy.waterQuality = 50;
    cloudy.tankFish = [fish('tangerine_clown', { hunger: 90 })];
    expect(calculateEffectiveTankPearlRate(cloudy, now)).toBe(
      Math.round(calculateTankPearlRate(cloudy) * 0.85 * 10) / 10
    );
  });
});

// ---------------------------------------------------------------------------
// Next synergy hint
// ---------------------------------------------------------------------------

describe('getNextSynergyHint', () => {
  it('suggests Schooling Harmony on freshSave()', () => {
    expect(getNextSynergyHint(createDefaultSave())).toBe(
      'Add another Sunny Clown to complete Schooling Harmony.'
    );
  });

  it('returns null when all six synergies are active', () => {
    expect(getNextSynergyHint(allSixSave())).toBeNull();
  });

  it('picks the smallest remaining gap, breaking ties by catalog order', () => {
    // No fish/decor: several synergies need 2 steps, schooling is first.
    expect(getNextSynergyHint(bareSave())).toBe(
      'House 2 fish of the same species to complete Schooling Harmony.'
    );

    // 1 fish in an empty tank: schooling gap 1, all others gap 2+.
    const one = bareSave();
    one.tankFish = [fish('leafy_ray')];
    expect(getNextSynergyHint(one)).toBe(
      'Add another Kelp Kite Ray to complete Schooling Harmony.'
    );
  });

  it('hints the missing shelter decor when Schooling is already active', () => {
    const s = bareSave();
    s.tankFish = [fish('tangerine_clown'), fish('tangerine_clown')];
    // schooling active; sheltered needs decor (gap 1); biome also gap 1 but comes later
    expect(getNextSynergyHint(s)).toBe(
      'Place 2 decor items including a shelter piece for Sheltered Sanctuary.'
    );
  });

  it('hints the hunger requirement when decor is placed but fish are underfed', () => {
    const s = bareSave();
    s.activeDecor = ['kelp_left', 'coral_fan_pink'];
    s.tankFish = [
      fish('tangerine_clown', { hunger: 50 }),
      fish('tangerine_clown', { hunger: 50 })
    ];
    expect(getNextSynergyHint(s)).toBe(
      'Keep 2 fish in the tank at 60+ average hunger for Sheltered Sanctuary.'
    );
  });

  it('hints Biome Sanctuary with the active theme name', () => {
    const s = bareSave();
    s.activeTheme = 'midnight';
    s.activeDecor = ['kelp_left', 'coral_fan_pink'];
    s.tankFish = [
      fish('gilded_ray', { hunger: 80 }),
      fish('gilded_ray', { hunger: 80 }),
      fish('peach_butterfly', { hunger: 80 }),
      fish('tangerine_clown', { hunger: 80 })
    ];
    // Schooling, Biodiverse, Sheltered and Deep Resonance active; Bonded Pod gap 2,
    // Biome Sanctuary has 2/4 at home in midnight (progress 2 of 3, gap 1).
    expect(getNextSynergyHint(s)).toBe(
      'House 1 more fish at home in Biolum Grotto to complete Biome Sanctuary.'
    );
  });

  it('hints Deep Resonance when it is the only unmet synergy', () => {
    const s = bareSave();
    s.activeDecor = ['kelp_left', 'coral_fan_pink'];
    s.tankFish = [
      fish('tangerine_clown', { xp: 72 }),
      fish('tangerine_clown', { xp: 72 }),
      fish('lagoon_tang'),
      fish('peach_butterfly')
    ];
    const ev = evaluateTankSynergies(s);
    expect(ev.activeIds).toEqual(['schooling', 'biodiverse', 'sheltered', 'bonded_pod', 'biome_mastery']);
    expect(getNextSynergyHint(s)).toBe(
      'Add 2 more Rare or Mythic fish to complete Deep Resonance.'
    );
  });

  it('hints Bonded Pod with progress-aware wording when it is the only unmet synergy', () => {
    const s = bareSave();
    s.activeDecor = ['kelp_left', 'coral_fan_pink'];
    // All shallow + at home (3 of 4) -> biome active; 2 rare -> deep active;
    // 3 distinct -> biodiverse active; 2 tangerine_clown -> schooling active;
    // shelter decor + well-fed -> sheltered active. Only bonded_pod is unmet.
    s.tankFish = [
      fish('tangerine_clown', { xp: 0 }),
      fish('tangerine_clown', { xp: 0 }),
      fish('cloud_puffer'),
      fish('leafy_ray')
    ];
    expect(evaluateTankSynergies(s).activeIds).toEqual([
      'schooling',
      'biodiverse',
      'sheltered',
      'deep_resonance',
      'biome_mastery'
    ]);
    expect(getNextSynergyHint(s)).toBe(
      'Raise 2 fish to Companion bond (or 1 fish to Best Friend) to complete Bonded Pod.'
    );

    s.tankFish[0].xp = 72;
    expect(getNextSynergyHint(s)).toBe(
      'Raise 1 more fish to Companion bond (or 1 fish to Best Friend) to complete Bonded Pod.'
    );
  });

  it('always returns a concise single-line tip or null', () => {
    const saves: SaveState[] = [
      createDefaultSave(),
      bareSave(),
      allSixSave(),
      (() => {
        const s = bareSave();
        s.tankFish = [fish('leafy_ray')];
        return s;
      })(),
      (() => {
        const s = bareSave();
        s.activeDecor = ['kelp_left', 'coral_fan_pink'];
        s.tankFish = [fish('tangerine_clown'), fish('tangerine_clown')];
        return s;
      })()
    ];
    for (const save of saves) {
      const hint = getNextSynergyHint(save);
      if (hint !== null) {
        expect(typeof hint).toBe('string');
        expect(hint.length).toBeGreaterThan(0);
        expect(hint).not.toContain('\n');
        expect(hint.endsWith('.')).toBe(true);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Tank Harmony Score
// ---------------------------------------------------------------------------

describe('getTankHarmonyScore & getHarmonyStaminaRegenMult', () => {
  it('scores a fresh save at 64 with no stamina regen bonus', () => {
    const fresh = createDefaultSave();
    // clarity 35 + hunger 23 (90/100 * 25 = 22.5 -> 23) + synergies 0 + decor 6 + companions 0
    expect(getTankHarmonyScore(fresh)).toBe(64);
    expect(getHarmonyStaminaRegenMult(fresh)).toBe(1);
  });

  it('contributes 0..35 from water clarity', () => {
    const bare = bareSave();
    const expected: Array<[number, number]> = [
      [100, 35],
      [90, 29],
      [80, 23],
      [70, 18],
      [60, 12],
      [50, 6],
      [40, 0]
    ];
    for (const [wq, score] of expected) {
      bare.waterQuality = wq;
      expect(getTankHarmonyScore(bare)).toBe(score);
    }
    // out-of-range values clamp: below 40 -> 0, above 100 -> 35
    bare.waterQuality = 10;
    expect(getTankHarmonyScore(bare)).toBe(0);
    bare.waterQuality = 500;
    expect(getTankHarmonyScore(bare)).toBe(35);
    delete (bare as Partial<SaveState>).waterQuality;
    expect(getTankHarmonyScore(bare)).toBe(35);
  });

  it('contributes 0..25 from active-tank average hunger', () => {
    const s = bareSave(); // clarity 35, no decor, no synergies with a single fish
    const cases: Array<[number, number]> = [
      [100, 25],
      [90, 23],
      [80, 20],
      [50, 13],
      [40, 10],
      [20, 5],
      [0, 0]
    ];
    for (const [hunger, expectedHungerScore] of cases) {
      s.tankFish = [fish('tangerine_clown', { hunger })];
      expect(getTankHarmonyScore(s)).toBe(35 + expectedHungerScore);
    }
    // clamps above 100 and averages multiple fish
    s.tankFish = [fish('tangerine_clown', { hunger: 150 })];
    expect(getTankHarmonyScore(s)).toBe(35 + 25);
    s.tankFish = [fish('tangerine_clown', { hunger: 100 }), fish('lagoon_tang', { hunger: 60 })];
    expect(getTankHarmonyScore(s)).toBe(35 + 20); // avg 80
  });

  it('contributes 0..15 from placed decor (max 9) and active companions (max 6)', () => {
    const s = bareSave();
    s.waterQuality = 40; // clarity 0
    s.tankFish = [];
    expect(getTankHarmonyScore(s)).toBe(0);

    s.activeDecor = ['kelp_left'];
    expect(getTankHarmonyScore(s)).toBe(3);
    s.activeDecor = ['kelp_left', 'coral_fan_pink'];
    expect(getTankHarmonyScore(s)).toBe(6);
    s.activeDecor = ['kelp_left', 'coral_fan_pink', 'brain_coral'];
    expect(getTankHarmonyScore(s)).toBe(9);
    s.activeDecor = ['kelp_left', 'coral_fan_pink', 'brain_coral', 'driftwood_arch', 'pearl_clam'];
    expect(getTankHarmonyScore(s)).toBe(9);

    // invalid/duplicate decor does not count
    s.activeDecor = ['not_real', 'kelp_left', 'kelp_left'];
    expect(getTankHarmonyScore(s)).toBe(3);

    s.activeDecor = [];
    s.activeCompanions = ['hermit_crab'];
    expect(getTankHarmonyScore(s)).toBe(3);
    s.activeCompanions = ['hermit_crab', 'cleaner_shrimp'];
    expect(getTankHarmonyScore(s)).toBe(6);
    s.activeCompanions = ['hermit_crab', 'cleaner_shrimp', 'sun_starfish', 'whale_calf'];
    expect(getTankHarmonyScore(s)).toBe(6);
    s.activeCompanions = ['hermit_crab', 'hermit_crab'];
    expect(getTankHarmonyScore(s)).toBe(3);

    s.activeDecor = ['kelp_left', 'coral_fan_pink', 'brain_coral'];
    s.activeCompanions = ['hermit_crab', 'cleaner_shrimp'];
    expect(getTankHarmonyScore(s)).toBe(15);
  });

  it('contributes 0..25 from active synergies (capped at 25)', () => {
    const single = bareSave();
    single.waterQuality = 40; // no clarity, no decor, no companions
    single.tankFish = [fish('tangerine_clown', { hunger: 0 }), fish('tangerine_clown', { hunger: 0 })];
    expect(evaluateTankSynergies(single).activeIds).toEqual(['schooling']);
    // round(1/6 * 25) = 4; hunger 0, decor 0, clarity 0
    expect(getTankHarmonyScore(single)).toBe(4);

    const two = bareSave();
    two.waterQuality = 40;
    two.tankFish = [
      fish('tangerine_clown', { hunger: 0 }),
      fish('tangerine_clown', { hunger: 0 }),
      fish('lagoon_tang', { hunger: 0 })
    ];
    // schooling + biome_mastery (3 at home in lagoon) = 2 synergies
    expect(evaluateTankSynergies(two).activeIds).toEqual(['schooling', 'biome_mastery']);
    expect(getTankHarmonyScore(two)).toBe(8); // round(2/6 * 25) = 8

    const six = allSixSave();
    expect(getTankHarmonyScore(six)).toBe(86); // 35 + 20 + 25 + 6
  });

  it('always returns an integer within 0..100', () => {
    const variants: SaveState[] = [createDefaultSave(), bareSave(), allSixSave()];
    const low = allSixSave();
    low.waterQuality = 40;
    low.activeDecor = ['kelp_left', 'coral_fan_pink'];
    variants.push(low);
    for (const save of variants) {
      const score = getTankHarmonyScore(save);
      expect(Number.isInteger(score)).toBe(true);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });

  it('grants 1.25x stamina regen at score 70 and 1x at 69', () => {
    // 5 synergies (all but sheltered): schooling, biodiverse, deep_resonance,
    // bonded_pod, biome_mastery; clarity 35; no decor/companions.
    const build = (hunger: number): SaveState => {
      const s = bareSave();
      s.tankFish = [
        fish('cloud_puffer', { xp: 72, hunger }),
        fish('cloud_puffer', { xp: 72, hunger }),
        fish('lagoon_tang', { hunger }),
        fish('peach_butterfly', { hunger })
      ];
      return s;
    };
    const at70 = build(56);
    expect(evaluateTankSynergies(at70).activeIds).toEqual([
      'schooling',
      'biodiverse',
      'deep_resonance',
      'bonded_pod',
      'biome_mastery'
    ]);
    expect(getTankHarmonyScore(at70)).toBe(70); // 35 + 14 + 21
    expect(getHarmonyStaminaRegenMult(at70)).toBe(1.25);

    const at69 = build(52);
    expect(getTankHarmonyScore(at69)).toBe(69); // 35 + 13 + 21
    expect(getHarmonyStaminaRegenMult(at69)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Save defaults & migration compatibility
// ---------------------------------------------------------------------------

describe('save migration for ecosystem fields', () => {
  it('keeps the save version and key constants stable', () => {
    expect(SAVE_VERSION).toBe(4);
    expect(SAVE_KEY).toBe('tideglass_save_v3');
  });

  it('initialises ecosystem fields in createDefaultSave()', () => {
    const fresh = createDefaultSave();
    expect(fresh.waterQuality).toBe(100);
    expect(fresh.tankCharge).toBe(0);
    expect(fresh.oceanBreezeUntil).toBe(0);
  });

  it('fills ecosystem defaults for legacy saves lacking the new fields', () => {
    const legacy = {
      version: 3,
      pearls: 123,
      level: 9,
      tankFish: [{ uid: 'a', speciesId: 'tangerine_clown', sizeFactor: 1, caughtAt: 5, hunger: 50, xp: 3 }]
    };
    const migrated = migrateSave(legacy, 10_000);
    expect(migrated.waterQuality).toBe(100);
    expect(migrated.tankCharge).toBe(0);
    expect(migrated.oceanBreezeUntil).toBe(0);
    expect(migrated.version).toBe(4);
    expect(migrated.pearls).toBe(123);

    const empty = migrateSave({});
    expect(empty.waterQuality).toBe(100);
    expect(empty.tankCharge).toBe(0);
    expect(empty.oceanBreezeUntil).toBe(0);
  });

  it('clamps out-of-range and non-finite ecosystem values', () => {
    const clamped = migrateSave({
      waterQuality: 5,
      tankCharge: 250,
      oceanBreezeUntil: -999
    });
    expect(clamped.waterQuality).toBe(40);
    expect(clamped.tankCharge).toBe(100);
    expect(clamped.oceanBreezeUntil).toBe(0);

    const high = migrateSave({ waterQuality: 999, tankCharge: -50, oceanBreezeUntil: 123456 });
    expect(high.waterQuality).toBe(100);
    expect(high.tankCharge).toBe(0);
    expect(high.oceanBreezeUntil).toBe(123456);

    const bogus = migrateSave({
      waterQuality: 'lots',
      tankCharge: Number.NaN,
      oceanBreezeUntil: Number.POSITIVE_INFINITY
    });
    expect(bogus.waterQuality).toBe(100);
    expect(bogus.tankCharge).toBe(0);
    expect(bogus.oceanBreezeUntil).toBe(0);
  });

  it('preserves valid in-range values across round trips', () => {
    const s = createDefaultSave();
    s.waterQuality = 62.5;
    s.tankCharge = 45;
    s.oceanBreezeUntil = 999_999;
    const loaded = migrateSave(JSON.parse(JSON.stringify(s)), s.lastSavedAt);
    expect(loaded.waterQuality).toBe(62.5);
    expect(loaded.tankCharge).toBe(45);
    expect(loaded.oceanBreezeUntil).toBe(999_999);
    expect(loaded).toEqual(s);
  });
});
