import { describe, expect, it, vi } from 'vitest';

vi.mock('../audio', () => ({
  audio: new Proxy({}, { get: () => () => undefined })
}));

// Pin the moon and festival to a neutral "no effect" state so legacy modifier maths stays date-independent.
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
  LINE_DEPTH_TABLE,
  RARITY_META,
  SPECIES,
  UPGRADES,
  ZONES,
  ZONE_MAP,
  getMaxLineDepth,
  getZoneSpecies
} from '../data/catalog';
import { CRAFT_RECIPES, craftRecipe, getCraftCheck, getCraftedModifiers } from '../data/crafting';
import {
  DEFAULT_DIVE_MODIFIERS,
  MAX_ANGLER_SKILL,
  RARE_BY_ZONE,
  SKILL_RANKS,
  ZONE_SKILL_FLOOR,
  buildDiveModifiers,
  getTrainSkillState
} from '../data/fishing';
import {
  BOSS_GAP_SEC,
  BOSS_ROUNDS,
  BOSS_TELEGRAPH_SEC,
  LEVIATHANS,
  awakenBoss,
  createBossState,
  failedRoundKnocksFish,
  getBossFinalOutcome,
  getLandedBossId,
  isBossActive,
  isBossTelegraph,
  leviathansByZone,
  parryBoss,
  rollBoss,
  shouldBossAwaken,
  tickBoss
} from '../data/leviathans';
import { applyEndlessResult, applyLandedBoss, canStartEndless, craftTackle, getEndlessLockReason, getEndlessScore } from '../gameLogic';
import { DiveScene } from '../render/diveRenderer';
import { migrateSave } from '../storage';
import { catchOf, freshSave, makeResult } from './helpers';
import type { DiveResult } from '../types';

describe('Master rank and deeper line', () => {
  it('adds the Master rank at skill 375', () => {
    expect(MAX_ANGLER_SKILL).toBe(525);
    expect(SKILL_RANKS[4]).toEqual({ rank: 4, name: 'Master', cap: 375, cost: 1800, requiredLevel: 45 });
    const st = getTrainSkillState({ anglerSkill: 300, skillRank: 3, level: 45, pearls: 1800 });
    expect(st.canTrain).toBe(true);
  });

  it('extends the line table to 600m and the line upgrade to level 12', () => {
    expect(LINE_DEPTH_TABLE).toEqual([14, 22, 32, 46, 64, 88, 118, 156, 210, 280, 360, 450, 600]);
    const line = UPGRADES.find((u) => u.id === 'line');
    expect(line?.maxLevel).toBe(12);
    expect(line?.tierNames).toHaveLength(13);
    expect(line?.tierNames.slice(10,12)).toEqual(['Starforged Line', 'Leviathan Braid']);
    expect(line?.requiredPlayerLevel(10)).toBe(46);
    expect(line?.requiredPlayerLevel(11)).toBe(50);
    expect(getMaxLineDepth(11)).toBe(450);
    expect(getMaxLineDepth(99)).toBe(600);
  });
});

describe('Coral Cathedral', () => {
  it('is the fifth zone with a skill floor of 300', () => {
    expect(ZONE_SKILL_FLOOR.cathedral).toBe(300);
    expect(ZONES.map((z) => z.id)).toEqual(['shallow', 'kelp', 'shipwreck', 'trench', 'cathedral', 'caldera', 'astral']);
    const z = ZONE_MAP.cathedral;
    expect(z).toMatchObject({ requiredSkill: 300, maxDepthMeters: 360, minLineDepth: 210, unlockCost: 2600, requiredSpecies: 14, hazardType: 'eel' });
    expect(ZONES.every((zone) => zone.requiredSkill === ZONE_SKILL_FLOOR[zone.id])).toBe(true);
  });

  it('has 6 species (2 common, 2 uncommon, 1 rare, 1 mythic) rising from 0.05 to 0.62', () => {
    const list = getZoneSpecies('cathedral');
    expect(list).toHaveLength(6);
    expect(SPECIES).toHaveLength(46);
    const by = (r: string) => list.filter((s) => s.rarity === r).length;
    expect([by('common'), by('uncommon'), by('rare'), by('mythic')]).toEqual([2, 2, 1, 1]);
    const mins = list.map((s) => s.diveDepthMin).sort((a, b) => a - b);
    expect(mins[0]).toBe(0.05);
    expect(mins[mins.length - 1]).toBe(0.62);
    expect(RARE_BY_ZONE.cathedral.zone).toBe('cathedral');
    expect(RARITY_META.common.label).toBe('Common');
  });
});

describe('leviathan data', () => {
  it('defines seven bosses with the spec ids, trophies and rewards', () => {
    expect(LEVIATHANS.map((l) => l.id)).toEqual([
      'leviathan_shallow',
      'leviathan_kelp',
      'leviathan_shipwreck',
      'leviathan_trench',
      'leviathan_cathedral',
      'leviathan_caldera',
      'leviathan_astral'
    ]);
    expect(LEVIATHANS.map((l) => l.trophyId)).toEqual(['pincer', 'frond', 'spyglass', 'maw_fang', 'seraph_feather', 'ember_core', 'orbit_crown']);
    expect(LEVIATHANS.map((l) => l.rewardPearls)).toEqual([150, 300, 500, 800, 1200, 1600, 2300]);
    expect(LEVIATHANS.map((l) => l.rewardXp)).toEqual([150, 300, 500, 800, 1200, 1600, 2300]);
    for (const l of LEVIATHANS) {
      expect(l.species.id).toBe(l.id);
      expect(l.species.rarity).toBe('mythic');
      expect(leviathansByZone(l.zone)).toEqual([l]);
    }
  });

  it('keeps recipe trophy ids in sync with the leviathans', () => {
    const trophies = new Set(LEVIATHANS.map((l) => l.trophyId));
    for (const r of CRAFT_RECIPES) expect(trophies.has(r.trophyId)).toBe(true);
  });
});

describe('leviathan encounter state machine', () => {
  it('rolls deterministically: never in endless, forced always, 18% otherwise', () => {
    expect(rollBoss(false, false, () => 0.179)).toBe(true);
    expect(rollBoss(false, false, () => 0.18)).toBe(false);
    expect(rollBoss(true, false, () => 0.99)).toBe(true);
    expect(rollBoss(true, true, () => 0)).toBe(false);
  });

  it('awakens past 65% of the line only', () => {
    expect(shouldBossAwaken(649, 1000)).toBe(false);
    expect(shouldBossAwaken(650, 1000)).toBe(true);
    const s = createBossState();
    expect(awakenBoss(s)).toBe(true);
    expect(awakenBoss(s)).toBe(false);
    expect(s.phase).toBe('idle');
    expect(isBossActive(s)).toBe(true);
  });

  it('does not progress while not reeling', () => {
    const s = createBossState();
    awakenBoss(s);
    expect(tickBoss(s, 5, false)).toBeNull();
    expect(s.phase).toBe('idle');
  });

  it('telegraphs for 1.5s and a missed telegraph is a failed round', () => {
    const s = createBossState();
    awakenBoss(s);
    expect(tickBoss(s, 1.1, true)).toEqual({ type: 'telegraph' });
    expect(isBossTelegraph(s)).toBe(true);
    expect(tickBoss(s, BOSS_TELEGRAPH_SEC - 0.1, true)).toBeNull();
    expect(tickBoss(s, 0.2, true)).toEqual({ type: 'round', hit: false, final: null });
    expect(s.round).toBe(1);
    expect(s.strikes).toBe(0);
    expect(s.phase).toBe('idle');
  });

  it('a parry during the telegraph lands a strike; parry outside it does nothing', () => {
    const s = createBossState();
    awakenBoss(s);
    expect(parryBoss(s)).toBeNull();
    tickBoss(s, 1.1, true);
    expect(parryBoss(s)).toEqual({ type: 'round', hit: true, final: null });
    expect(s.strikes).toBe(1);
    expect(parryBoss(s)).toBeNull();
  });

  function run(strikePattern: boolean[]) {
    const s = createBossState();
    awakenBoss(s);
    let last: ReturnType<typeof tickBoss> = null;
    for (const strike of strikePattern) {
      tickBoss(s, BOSS_GAP_SEC + 1, true);
      last = strike ? parryBoss(s) : tickBoss(s, BOSS_TELEGRAPH_SEC + 0.1, true);
    }
    return { s, last };
  }

  it('2+ strikes of 3 rounds subdues the leviathan', () => {
    const a = run([true, false, true]);
    expect(a.last).toEqual({ type: 'round', hit: true, final: 'subdued' });
    expect(a.s.phase).toBe('subdued');
    expect(a.s.round).toBe(BOSS_ROUNDS);
    expect(isBossActive(a.s)).toBe(false);
    const b = run([true, true, true]);
    expect(b.s.phase).toBe('subdued');
  });

  it('fewer than 2 strikes lets it escape', () => {
    const a = run([false, true, false]);
    expect(a.last).toEqual({ type: 'round', hit: false, final: 'escaped' });
    expect(a.s.phase).toBe('escaped');
    expect(run([false, false, false]).s.phase).toBe('escaped');
    expect(getBossFinalOutcome(1)).toBe('escaped');
    expect(getBossFinalOutcome(2)).toBe('subdued');
  });

  it('a Steady-slowed clock drains the telegraph slower', () => {
    const s = createBossState();
    awakenBoss(s);
    tickBoss(s, 1.1, true);
    // 1.5s of real time at 0.38 time scale = 0.57s of telegraph: still live.
    for (let i = 0; i < 90; i++) tickBoss(s, (1 / 60) * 0.38, true);
    expect(isBossTelegraph(s)).toBe(true);
  });

  it('a failed round knocks a fish only when one is attached', () => {
    expect(failedRoundKnocksFish(0)).toBe(false);
    expect(failedRoundKnocksFish(2)).toBe(true);
  });

  it('only reports a landed boss when subdued and not snapped', () => {
    const subdued = run([true, true, false]).s;
    expect(getLandedBossId(subdued, 'leviathan_kelp', false)).toBe('leviathan_kelp');
    expect(getLandedBossId(subdued, 'leviathan_kelp', true)).toBeUndefined();
    expect(getLandedBossId(run([false, false, false]).s, 'leviathan_kelp', false)).toBeUndefined();
    expect(getLandedBossId(null, 'x', false)).toBeUndefined();
  });
});

describe('Tackle Bench', () => {
  it('merges crafted recipes into modifiers', () => {
    expect(getCraftedModifiers([])).toEqual({
      tugCooldownMult: 1,
      poolBonus: 0,
      pearlMult: 1,
      depthBonusMeters: 0,
      luckLevels: 0,
      steadyCooldownMult: 1,
      steadyDurationBonus: 0
    });
    const all = getCraftedModifiers(CRAFT_RECIPES.map((r) => r.id));
    expect(all.tugCooldownMult).toBeCloseTo(0.75);
    expect(all.poolBonus).toBe(1);
    expect(all.pearlMult).toBeCloseTo(1.1);
    expect(all.depthBonusMeters).toBe(12);
    expect(all.luckLevels).toBe(1);
    expect(all.steadyCooldownMult).toBeCloseTo(0.75);
    expect(all.steadyDurationBonus).toBeCloseTo(0.8);
    expect(getCraftedModifiers(['tidecaller_rod', 'tidecaller_rod', 'nope']).tugCooldownMult).toBeCloseTo(0.75);
  });

  it('checks eligibility: crafted, trophy and pearls', () => {
    const s = freshSave();
    expect(getCraftCheck(s, 'nope').reason).toBe('unknown');
    expect(getCraftCheck(s, 'tidecaller_rod').reason).toBe('no_trophy');
    s.trophies.pincer = 1;
    expect(getCraftCheck(s, 'tidecaller_rod').reason).toBe('no_pearls');
    s.pearls = 400;
    expect(getCraftCheck(s, 'tidecaller_rod').ok).toBe(true);
  });

  it('crafting spends pearls and a trophy, once only', () => {
    const s = freshSave();
    s.pearls = 1000;
    s.trophies.pincer = 2;
    expect(craftRecipe(s, 'tidecaller_rod')).toBe('Tidecaller Rod');
    expect(s.pearls).toBe(600);
    expect(s.trophies.pincer).toBe(1);
    expect(s.crafted).toEqual(['tidecaller_rod']);
    expect(craftTackle(s, 'tidecaller_rod')).toBeNull();
    expect(s.pearls).toBe(600);
    expect(craftTackle(s, 'shoal_charm')).toBeNull();
  });

  it('crafted bonuses stack with a lure and bobber in buildDiveModifiers', () => {
    const s = freshSave();
    s.crafted = ['tidecaller_rod', 'pearlweave_net', 'abyssal_compass', 'seraph_bell', 'shoal_charm'];
    s.lures.siren = 1;
    s.lures.deep = 1;
    s.selectedLure = 'deep';
    s.ownedBobbers = ['plain', 'champion'];
    s.equippedBobber = 'champion';
    const m = buildDiveModifiers(s);
    expect(m.depthBonusMeters).toBe(20); // deep lure 8 + compass 12
    expect(m.luckLevels).toBe(1);
    expect(m.pearlMult).toBeCloseTo(1.1 * 1.1);
    expect(m.tugCooldownMult).toBeCloseTo(0.75);
    expect(m.poolBonus).toBe(1);
    expect(buildDiveModifiers(freshSave())).toMatchObject({ tugCooldownMult: 1, poolBonus: 0 });
  });
});

describe('Endless Deep Dive', () => {
  it('scores depth plus kept loot, and only depth when snapped', () => {
    const ok = makeResult({
      maxDepth: 300,
      pearlsCollected: 20,
      bonusPearls: 5,
      catches: [catchOf('spark_tetra'), catchOf('plum_angler')],
      junkCatches: ['rusty_boot']
    });
    expect(getEndlessScore(ok)).toBe(300 + 20 + 5 + 40 + 10);
    expect(getEndlessScore({ ...ok, snapped: true })).toBe(300);
  });

  it('tracks the best score and flags records', () => {
    const s = freshSave();
    const r: DiveResult = makeResult({ maxDepth: 250, endless: true });
    expect(applyEndlessResult(s, r)).toEqual({ score: 250, newRecord: true });
    expect(s.endlessBest).toBe(250);
    expect(r.endlessScore).toBe(250);
    expect(applyEndlessResult(s, makeResult({ maxDepth: 100 })).newRecord).toBe(false);
    expect(s.endlessBest).toBe(250);
  });

  it('requires Expert rank, the Deep Trench unlock and Trench skill', () => {
    const base = { skillRank: 2, anglerSkill: 225, unlockedZones: ['shallow', 'trench'] as ('shallow' | 'trench')[] };
    expect(canStartEndless({ ...base, skillRank: 1 })).toBe(false);
    expect(canStartEndless({ ...base, unlockedZones: ['shallow'] })).toBe(false);
    expect(canStartEndless({ ...base, anglerSkill: 224 })).toBe(false);
    expect(canStartEndless(base)).toBe(true);
    expect(getEndlessLockReason({ ...base, skillRank: 1 })).toBe('Expert rank req');
    expect(getEndlessLockReason({ ...base, unlockedZones: ['shallow'] })).toBe('Unlock Deep Trench');
    expect(getEndlessLockReason({ ...base, anglerSkill: 224 })).toContain('225');
    expect(getEndlessLockReason(base)).toBeNull();
  });
});

describe('landed leviathans', () => {
  it('records defeats, trophy and pearls', () => {
    const s = freshSave();
    const before = s.pearls;
    const def = applyLandedBoss(s, 'leviathan_trench');
    expect(def?.trophyId).toBe('maw_fang');
    expect(s.leviathansDefeated.leviathan_trench).toBe(1);
    expect(s.trophies.maw_fang).toBe(1);
    expect(s.pearls).toBe(before + 800);
    expect(s.totalPearlsEarned).toBeGreaterThanOrEqual(before + 800);
    expect(applyLandedBoss(s, undefined)).toBeNull();
    expect(applyLandedBoss(s, 'bogus')).toBeNull();
  });
});

describe('migrateSave Drop 1 defaults', () => {
  it('fills defaults on old saves', () => {
    const s = migrateSave({ version: 4, pearls: 5 });
    expect(s.trophies).toEqual({});
    expect(s.leviathansDefeated).toEqual({});
    expect(s.crafted).toEqual([]);
    expect(s.endlessBest).toBe(0);
  });

  it('keeps valid data, drops invalid and keeps rank 4', () => {
    const s = migrateSave({
      pearls: 5,
      anglerSkill: 340,
      skillRank: 4,
      trophies: { pincer: 2, bogus: 3 },
      leviathansDefeated: { leviathan_kelp: 1, nope: 4 },
      crafted: ['shoal_charm', 'shoal_charm', 'nope'],
      endlessBest: 321.4,
      unlockedZones: ['shallow', 'cathedral']
    });
    expect(s.trophies).toEqual({ pincer: 2 });
    expect(s.leviathansDefeated).toEqual({ leviathan_kelp: 1 });
    expect(s.crafted).toEqual(['shoal_charm']);
    expect(s.endlessBest).toBe(321);
    expect(s.skillRank).toBe(4);
    expect(s.unlockedZones).toContain('cathedral');
  });

  it('seeds rank 3 skill 300 when only the cathedral is unlocked and skill is missing', () => {
    const s = migrateSave({ unlockedZones: ['shallow', 'cathedral'] });
    expect(s.anglerSkill).toBe(300);
    expect(s.skillRank).toBe(3);
  });
});

describe('DiveScene Drop 1 headless', () => {
  function run(zone: 'shallow' | 'kelp' | 'shipwreck' | 'trench' | 'cathedral', opts: { force?: boolean; endless?: boolean; hookX?: number; tug?: boolean }) {
    const save = freshSave();
    save.level = 50;
    save.upgrades.hook = 4;
    save.upgrades.line = 11;
    let out: DiveResult | null = null;
    const scene = new DiveScene((r) => {
      out = r;
    });
    scene.resize(390, 844);
    scene.start(zone, save, { ...DEFAULT_DIVE_MODIFIERS, shieldBonus: 3, effectiveSkill: 300, endless: opts.endless }, { forceBoss: opts.force });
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

  it('a forced leviathan fight resolves; parrying every telegraph lands the boss unless snapped', () => {
    let landed = 0;
    let telegraphs = 0;
    for (let i = 0; i < 40; i++) {
      const zone = (['shallow', 'kelp', 'shipwreck', 'trench', 'cathedral'] as const)[i % 5];
      const { out, sawTelegraph } = run(zone, { force: true, tug: true, hookX: 40 + ((i * 53) % 300) });
      expect(out).not.toBeNull();
      if (sawTelegraph) telegraphs++;
      if (out?.bossId) {
        landed++;
        expect(out.snapped).toBe(false);
        expect(out.bossId).toBe(`leviathan_${zone}`);
      }
    }
    expect(telegraphs).toBeGreaterThan(0);
    expect(landed).toBeGreaterThan(0);
  });

  it('never lands a boss when ignoring every telegraph', () => {
    for (let i = 0; i < 12; i++) {
      const { out } = run('kelp', { force: true, tug: false, hookX: 60 + ((i * 41) % 260) });
      expect(out).not.toBeNull();
      expect(out?.bossId).toBeUndefined();
    }
  });

  it('endless dives go to 420m with no leviathan and report endless', () => {
    for (let i = 0; i < 6; i++) {
      const { out, sawTelegraph } = run('trench', { endless: true, force: true, hookX: 60 + ((i * 67) % 260) });
      expect(out).not.toBeNull();
      expect(out?.endless).toBe(true);
      expect(out?.maxLineDepth).toBe(420);
      expect(out?.bossId).toBeUndefined();
      expect(sawTelegraph).toBe(false);
    }
  });

  it('cathedral dives (eels) finish', () => {
    for (let i = 0; i < 12; i++) {
      const { out } = run('cathedral', { hookX: 50 + ((i * 29) % 290) });
      expect(out).not.toBeNull();
    }
  });
});
