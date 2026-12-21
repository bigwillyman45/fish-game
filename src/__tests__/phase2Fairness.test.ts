import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio', () => ({
  audio: new Proxy({}, { get: () => () => undefined })
}));

import { SPECIES, SUPPLIES, SUPPLY_MAP, MAX_BAIT_STOCK, getMaxLineDepth, getMaxStamina } from '../data/catalog';
import { ENDLESS_LINE_METERS, getCastReach, ZONES } from '../data/catalog';
import { getSpeciesTankRole } from '../data/fishRoles';
import { buildDiveModifiers } from '../data/fishing';
import {
  applySupplyPurchase,
  getEffectiveLineDepth,
  getNextCastBreakdown,
  getSupplyProjection,
  getSupplyPurchaseBlock
} from '../gameLogic';
import type { FishInstance, SaveState } from '../types';
import { DEFAULT_DIVE_MODIFIERS } from '../data/fishing';
import {
  DiveScene,
  HAZARD_GRACE_METERS,
  MAX_MOVING_HAZARDS_PER_WINDOW,
  MOVING_HAZARD_WINDOW_METERS,
  getHazardPatrolSpeedMult
} from '../render/diveRenderer';
import { freshSave } from './helpers';
import type { DiveModifiers, DiveResult, ZoneId } from '../types';

// ---------------------------------------------------------------------------
// Deterministic headless dive harness with a simple steering bot
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SceneInternals {
  hazards: Array<{
    kind: string;
    x: number;
    baseX: number;
    y: number;
    vx: number;
    phase: number;
    speed: number;
    radius: number;
  }>;
  fish: Array<{ x: number; y: number; vx: number; sizeFactor: number; species: { baseSize: number } }>;
  hookX: number;
  hookY: number;
  width: number;
  phase: string;
  steerMult: number;
  hookCapacity: number;
}

/** Choose a steering target: dodge the predicted position of hazards ahead, drift toward fish. */
function botTarget(s: SceneInternals, noise: () => number): number {
  const reeling = s.phase === 'reeling';
  const look = 230;
  const sink = reeling ? 235 : 230;
  let best = s.hookX;
  let bestCost = Infinity;
  const nearestFish = s.fish
    .filter((f) => (reeling ? s.hookY - f.y : f.y - s.hookY) > 20 && Math.abs(f.y - s.hookY) < 220)
    .sort((a, b) => Math.abs(a.y - s.hookY) - Math.abs(b.y - s.hookY))[0];
  for (let c = 40; c <= s.width - 40; c += 16) {
    let cost = Math.abs(c - s.hookX) * 0.05;
    for (const hz of s.hazards) {
      const dy = reeling ? s.hookY - hz.y : hz.y - s.hookY;
      if (dy < -30 || dy > look) continue;
      const t = Math.max(0, dy) / sink;
      let px = hz.x;
      if (hz.kind === 'eel' || hz.kind === 'barracuda') {
        const span = s.width - 68;
        let raw = hz.x - 34 + hz.vx * t * (hz.kind === 'eel' ? 1.3 : 1);
        raw = ((raw % (2 * span)) + 2 * span) % (2 * span);
        px = 34 + (raw > span ? 2 * span - raw : raw);
      } else if (hz.kind === 'jelly') {
        px = hz.baseX + Math.sin((hz.phase + 2.4 * hz.speed * t) * 0.7) * 42;
      }
      const clearance = Math.abs(px - c) - (hz.radius + 13 + 14);
      if (clearance < 0) cost += (900 - clearance * -8) / (1 + t * 2);
    }
    if (!reeling) {
      // Snagging any fish on the way down starts the reel: a depth run steers around them too.
      for (const f of s.fish) {
        const dy = f.y - s.hookY;
        if (dy < -20 || dy > 240) continue;
        const t = Math.max(0, dy) / sink;
        const span = s.width - 68;
        let raw = f.x - 34 + f.vx * t;
        raw = ((raw % (2 * span)) + 2 * span) % (2 * span);
        const px = 34 + (raw > span ? 2 * span - raw : raw);
        const clearance = Math.abs(px - c) - (f.species.baseSize * f.sizeFactor * 0.7 + 13 + 10);
        if (clearance < 0) cost += (500 - clearance * -6) / (1 + t * 2);
      }
    } else if (nearestFish && Math.abs(c - nearestFish.x) < 22) cost -= 3;
    cost += noise() * 6; // imperfect judgement
    if (cost < bestCost) {
      bestCost = cost;
      best = c;
    }
  }
  return best;
}

interface DiveSample {
  maxDepth: number;
  snapped: boolean;
  lineDepth: number;
  shieldBlocks: number;
  reason?: string;
  /** Highest count of moving hazards inside any 18m window seen during the dive. */
  peakMovingInWindow: number;
  /** Shallowest hazard depth (m) at start of dive. */
  shallowestHazardM: number;
}

const MAX_GEAR_MODS: DiveModifiers = {
  ...DEFAULT_DIVE_MODIFIERS,
  effectiveSkill: 600,
  luckLevels: 2,
  pearlMult: 1.3
};

function movingWindowPeak(s: SceneInternals, windowPx: number): number {
  const ys = s.hazards.filter((h) => h.kind === 'eel' || h.kind === 'barracuda').map((h) => h.y).sort((a, b) => a - b);
  let peak = 0;
  for (let i = 0, j = 0; i < ys.length; i++) {
    while (ys[i] - ys[j] > windowPx) j++;
    peak = Math.max(peak, i - j + 1);
  }
  return peak;
}

function runBotDive(zone: ZoneId, endless: boolean, seed: number): DiveSample {
  const rng = mulberry32(seed);
  const spy = vi.spyOn(Math, 'random').mockImplementation(rng);
  try {
    const save = freshSave();
    save.level = 60;
    save.upgrades.hook = 6;
    save.upgrades.weight = 6;
    save.upgrades.line = 11;
    let out: DiveResult | null = null;
    const scene = new DiveScene((r) => {
      out = r;
    });
    scene.resize(390, 844);
    scene.start(zone, save, { ...MAX_GEAR_MODS, endless, shieldBonus: 0 });
    const s = scene as unknown as SceneInternals;
    // Measure hazards, not hook capacity: a full hook would auto-reel the bot before it reaches depth.
    s.hookCapacity = 99;
    const sample: DiveSample = {
      maxDepth: 0,
      snapped: false,
      lineDepth: 0,
      shieldBlocks: 0,
      peakMovingInWindow: movingWindowPeak(s, MOVING_HAZARD_WINDOW_METERS * 32),
      shallowestHazardM: Math.min(...s.hazards.map((h) => h.y / 32), Infinity)
    };
    scene.handlePointerDown(s.hookX);
    const botRng = mulberry32(seed ^ 0x9e3779b9);
    let aim = s.hookX;
    for (let frame = 0; frame < 60 * 240 && !out; frame++) {
      // Human-ish: replans ~4x/sec and aims with a little error.
      if (frame % 15 === 0) aim = botTarget(s, botRng) + (botRng() - 0.5) * 30;
      scene.handlePointerMove(aim);
      scene.update(1 / 60);
    }
    const res = out as DiveResult | null;
    expect(res).not.toBeNull();
    sample.maxDepth = res?.maxDepth ?? 0;
    sample.snapped = !!res?.snapped;
    sample.reason = res?.snapReason ?? "";
    sample.lineDepth = res?.maxLineDepth ?? 0;
    sample.shieldBlocks = res?.shieldBlocksUsed ?? 0;
    return sample;
  } finally {
    spy.mockRestore();
  }
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  return v.length === 0 ? 0 : v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
}

interface ZoneStats {
  label: string;
  medianDepth: number;
  medianFrac: number;
  snapRate: number;
  medianSnapDepth: number;
  samples: DiveSample[];
}

const DIVES_PER_ZONE = 60;

function measure(): ZoneStats[] {
  const rows: ZoneStats[] = [];
  const targets: Array<{ label: string; zone: ZoneId; endless: boolean }> = [
    ...ZONES.map((z) => ({ label: z.id, zone: z.id, endless: false })),
    { label: 'endless', zone: 'trench' as ZoneId, endless: true }
  ];
  for (const [ti, t] of targets.entries()) {
    const samples: DiveSample[] = [];
    // Pin the original six-zone and Endless samples when adding new zones.
    const seedGroup = t.endless ? 7 : ti < 6 ? ti + 1 : ti + 2;
    for (let i = 0; i < DIVES_PER_ZONE; i++) samples.push(runBotDive(t.zone, t.endless, 1000 * seedGroup + i));
    const snaps = samples.filter((x) => x.snapped);
    rows.push({
      label: t.label,
      medianDepth: median(samples.map((x) => x.maxDepth)),
      medianFrac: median(samples.map((x) => (x.lineDepth > 0 ? x.maxDepth / x.lineDepth : 0))),
      snapRate: snaps.length / samples.length,
      medianSnapDepth: median(snaps.map((x) => x.maxDepth)),
      samples
    });
  }
  return rows;
}

function table(title: string, rows: ZoneStats[]): string {
  const lines = [`${title} (${DIVES_PER_ZONE} bot dives per row, max gear, no bonus shields)`];
  lines.push('zone        medDepth  medFrac  snapRate  medSnapDepth');
  for (const r of rows) {
    lines.push(
      `${r.label.padEnd(11)} ${String(r.medianDepth).padStart(7)}m ${r.medianFrac.toFixed(2).padStart(8)} ${(r.snapRate * 100).toFixed(0).padStart(8)}% ${String(r.medianSnapDepth).padStart(10)}m`
    );
  }
  return lines.join('\n');
}

afterEach(() => vi.restoreAllMocks());

/**
 * Baseline measured with this exact harness (seeded, 60 dives per row) BEFORE the fairness pass:
 *   zone       medDepth snapRate      zone       medDepth snapRate
 *   shipwreck   160m      2%          cathedral   152.5m   43%
 *   trench      201.5m   18%          caldera     203.5m   23%
 *   endless     195m     33%
 * Snap causes before: eel 42, barracuda 13, urchin 11, jelly 4, plume 2.
 */
const BEFORE = { endlessMedian: 195, deepSnapRate: (0.18 + 0.43 + 0.23) / 3 };

describe('Hazard fairness pass', () => {
  it('prints the measured bot table and holds the after-fairness floors', { timeout: 600000 }, () => {
    const rows = measure();
    console.log('\n' + table('HAZARD TABLE (after)', rows));
    const tally: Record<string, number> = {};
    for (const r of rows) for (const x of r.samples) if (x.snapped) tally[x.reason ?? '?'] = (tally[x.reason ?? '?'] ?? 0) + 1;
    console.log('snap causes after: ' + JSON.stringify(tally));
    const byLabel = Object.fromEntries(rows.map((r) => [r.label, r]));
    // Median Endless depth clearly beats the pre-pass baseline (195m) but is nowhere near the 420m floor.
    expect(byLabel.endless.medianDepth).toBeGreaterThanOrEqual(BEFORE.endlessMedian + 20);
    expect(byLabel.endless.medianDepth).toBeLessThan(400);
    // Deep tour zones snap less often than before, yet still snap (dives stay skilful).
    const deepRate = (byLabel.trench.snapRate + byLabel.cathedral.snapRate + byLabel.caldera.snapRate) / 3;
    expect(deepRate).toBeLessThan(BEFORE.deepSnapRate - 0.08);
    expect(byLabel.endless.snapRate).toBeGreaterThan(0.05);
    expect(deepRate).toBeGreaterThan(0.04);
    // Fast horizontal hazards cause fewer snaps than the 55 they caused before.
    expect((tally['Shocked by an Electric Eel!'] ?? 0) + (tally['Snapped by a Barracuda!'] ?? 0)).toBeLessThan(45);
  });

  it('keeps cursed encounters near their pool, clear of the hook and within reach', () => {
    const spy = vi.spyOn(Math, 'random');
    let triggered = 0;
    let starterPools = 0;
    for (const level of [0, 1, 2]) {
      const save = freshSave();
      save.upgrades.line = level;
      for (let seed = 0; seed < 100; seed++) {
        spy.mockImplementation(mulberry32(9200 + seed));
        const scene = new DiveScene(() => undefined);
        scene.resize(320, 700);
        scene.start('shallow', save, { ...DEFAULT_DIVE_MODIFIERS, poolBonus: 2 });
        type Pool = { kind: string; x: number; y: number };
        const dive = scene as unknown as SceneInternals & {
          pools: Pool[];
          maxLinePx: number;
          consumePool(pool: Pool): void;
        };
        if (!level) starterPools += dive.pools.length;
        for (const pool of dive.pools.filter(p => p.kind === 'cursed_pool')) {
          expect(level).toBeGreaterThan(0);
          dive.hookX = pool.x;
          dive.hookY = pool.y;
          const before = dive.hazards.length;
          dive.consumePool(pool);
          const spawned = dive.hazards.slice(before);
          expect(spawned.length).toBeGreaterThan(0);
          for (const h of spawned) {
            expect(h.y).toBeGreaterThanOrEqual((HAZARD_GRACE_METERS + 1) * 32);
            expect(h.y).toBeLessThanOrEqual(dive.maxLinePx);
            expect(Math.abs(h.y - pool.y)).toBeLessThanOrEqual(60);
            expect(Math.abs(h.x - pool.x)).toBeGreaterThanOrEqual(90);
          }
          triggered++;
        }
      }
    }
    expect(starterPools).toBeGreaterThan(0);
    expect(triggered).toBeGreaterThan(0);
  });

  it('never spawns a hazard inside the grace window, and caps moving hazards per window', () => {
    const targets: Array<{ zone: ZoneId; endless: boolean }> = [
      ...ZONES.map((z) => ({ zone: z.id, endless: false })),
      { zone: 'trench' as ZoneId, endless: true }
    ];
    const spy = vi.spyOn(Math, 'random');
    const windowPx = MOVING_HAZARD_WINDOW_METERS * 32;
    let totalHazards = 0;
    let totalMoving = 0;
    for (const [ti, t] of targets.entries()) {
      for (let seed = 0; seed < 25; seed++) {
        spy.mockImplementation(mulberry32(7000 + ti * 100 + seed));
        const scene = new DiveScene(() => undefined);
        scene.resize(390, 844);
        const save = freshSave();
        save.upgrades.line = 11;
        scene.start(t.zone, save, { ...MAX_GEAR_MODS, endless: t.endless });
        const s = scene as unknown as SceneInternals;
        for (const h of s.hazards) expect(h.y).toBeGreaterThanOrEqual(HAZARD_GRACE_METERS * 32);
        expect(movingWindowPeak(s, windowPx)).toBeLessThanOrEqual(MAX_MOVING_HAZARDS_PER_WINDOW);
        totalHazards += s.hazards.length;
        totalMoving += s.hazards.filter((h) => h.kind === 'eel' || h.kind === 'barracuda').length;
      }
    }
    // Sanity: the check is not vacuous (lots of hazards, some still patrol).
    expect(totalHazards).toBeGreaterThan(1500);
    expect(totalMoving).toBeGreaterThan(100);
  });

  it('keeps the bot unhurt for the first seconds of descent', () => {
    for (let seed = 0; seed < 30; seed++) {
      const spy = vi.spyOn(Math, 'random').mockImplementation(mulberry32(31000 + seed));
      const scene = new DiveScene(() => undefined);
      scene.resize(390, 844);
      scene.start('caldera', freshSave(), { ...MAX_GEAR_MODS, shieldBonus: 0 });
      const s = scene as unknown as SceneInternals & { shieldCharges: number };
      scene.handlePointerDown(s.hookX);
      for (let f = 0; f < 60 * 2 && s.hookY < 11 * 32; f++) {
        scene.update(1 / 60);
        expect(s.phase === 'snapped').toBe(false);
      }
      spy.mockRestore();
    }
  });

  it('ramps patrol speed with depth up to the old full speed', () => {
    expect(getHazardPatrolSpeedMult(0)).toBeLessThan(getHazardPatrolSpeedMult(60));
    expect(getHazardPatrolSpeedMult(60)).toBeLessThan(getHazardPatrolSpeedMult(200));
    expect(getHazardPatrolSpeedMult(300)).toBe(1);
    expect(getHazardPatrolSpeedMult(900)).toBe(1);
    expect(getHazardPatrolSpeedMult(0)).toBeGreaterThanOrEqual(0.7);
    // Actual spawned patrollers: deep Endless eels outrun shallow tour eels.
    const spy = vi.spyOn(Math, 'random');
    const speeds = (zone: ZoneId, endless: boolean, lo: number, hi: number): number => {
      const v: number[] = [];
      for (let seed = 0; seed < 30; seed++) {
        spy.mockImplementation(mulberry32(900 + seed));
        const scene = new DiveScene(() => undefined);
        scene.resize(390, 844);
        scene.start(zone, freshSave(), { ...MAX_GEAR_MODS, endless });
        for (const h of (scene as unknown as SceneInternals).hazards) {
          const m = h.y / 32;
          if ((h.kind === 'eel' || h.kind === 'barracuda') && m >= lo && m < hi) v.push(Math.abs(h.vx));
        }
      }
      return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
    };
    expect(speeds('kelp', false, 12, 40)).toBeLessThan(speeds('trench', true, 300, 420));
  });

  it('draws a faint lane telegraph for patrolling hazards only', () => {
    const scene = new DiveScene(() => undefined);
    scene.resize(390, 844);
    scene.start('kelp', freshSave(), DEFAULT_DIVE_MODIFIERS);
    const calls: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_t, prop: string) => {
          if (prop === 'createLinearGradient') return () => ({ addColorStop: () => undefined });
          return (...args: unknown[]) => {
            calls.push(prop + (prop === 'setLineDash' ? JSON.stringify(args[0]) : ''));
          };
        },
        set: () => true
      }
    ) as unknown as CanvasRenderingContext2D;
    const lane = (kind: string): string[] => {
      calls.length = 0;
      const hz = { id: 1, kind, x: 200, baseX: 200, y: 400, vx: 120, facing: 1, phase: 0, radius: 13, speed: 1 };
      (scene as unknown as { drawHazardLane(c: CanvasRenderingContext2D, h: unknown, sy: number): void }).drawHazardLane(
        ctx,
        hz,
        300
      );
      return [...calls];
    };
    expect(lane('eel')).toContain('stroke');
    expect(lane('barracuda').some((c) => c.startsWith('setLineDash[6'))).toBe(true);
    expect(lane('urchin')).toEqual([]);
    expect(lane('jelly')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Next cast breakdown
// ---------------------------------------------------------------------------

function roleFish(): FishInstance[] {
  const picked = new Map<string, string>();
  for (const sp of SPECIES) {
    const role = getSpeciesTankRole(sp).id;
    if (!picked.has(role)) picked.set(role, sp.id);
  }
  return [...picked.values()].slice(0, 3).map((id, i) => ({
    uid: 'f' + i,
    speciesId: id,
    sizeFactor: 1,
    caughtAt: 1,
    hunger: 100,
    xp: 0
  }));
}

function loadedSave(): SaveState {
  const save = freshSave();
  save.level = 50;
  save.upgrades.line = 4;
  save.crafted = ['abyssal_compass', 'pearlweave_net', 'shoal_charm', 'tidecaller_rod'];
  save.lures = { ...save.lures, deep: 2 };
  save.selectedLure = 'deep';
  save.museumClaimed = [0, 1, 2];
  save.tankFish = roleFish();
  save.tankCharge = 100;
  return save;
}

describe('Next cast modifier breakdown', () => {
  it('matches the starting dive limit for short, boosted, capped and Endless casts', () => {
    const save = freshSave();
    for (const zone of ZONES) {
      for (const level of [0, 11]) {
        save.upgrades.line = level;
        for (const endless of [false, true]) {
          if (endless && zone.id !== 'trench') continue;
          const capacity = getMaxLineDepth(level) + 6;
          const expected = endless ? ENDLESS_LINE_METERS : Math.min(capacity, zone.maxDepthMeters);
          const scene = new DiveScene(() => undefined);
          scene.resize(390, 844);
          scene.start(zone.id, save, { ...DEFAULT_DIVE_MODIFIERS, depthBonusMeters: 6, endless });
          expect(getCastReach(zone.id, capacity, endless)).toBe(expected);
          expect((scene as unknown as { maxLineDepth: number }).maxLineDepth).toBe(expected);
        }
      }
    }
  });

  const dates = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i * 6, 12)));

  it('line items add back to getEffectiveLineDepth and the real depth bonus', () => {
    for (const save of [freshSave(), loadedSave()]) {
      for (const date of dates) {
        const line = getNextCastBreakdown(save, date).find((g) => g.id === 'line');
        expect(line).toBeDefined();
        const sum = (line?.lines ?? []).reduce((a, l) => a + l.value, 0);
        expect(sum).toBe(getEffectiveLineDepth(save, date));
        expect(line?.total).toBe(getEffectiveLineDepth(save, date));
        expect(line?.lines[0]).toEqual({ label: 'gear', value: getMaxLineDepth(save.upgrades.line) });
        expect(sum - getMaxLineDepth(save.upgrades.line)).toBe(buildDiveModifiers(save, date).depthBonusMeters);
      }
    }
  });

  it('pearl factors multiply to buildDiveModifiers.pearlMult; luck and pools add up', () => {
    const save = loadedSave();
    let sawBlessing = false;
    let sawRoles = false;
    for (const date of dates) {
      const mods = buildDiveModifiers(save, date);
      const groups = getNextCastBreakdown(save, date);
      const pearls = groups.find((g) => g.id === 'pearls');
      expect(pearls?.total).toBeCloseTo(mods.pearlMult, 9);
      expect((pearls?.lines ?? []).reduce((a, l) => a * l.value, 1)).toBeCloseTo(mods.pearlMult, 9);
      const luck = groups.find((g) => g.id === 'luck');
      expect((luck?.lines ?? []).reduce((a, l) => a + l.value, 0)).toBe(mods.luckLevels);
      const pools = groups.find((g) => g.id === 'pools');
      expect((pools?.lines ?? []).reduce((a, l) => a + l.value, 0)).toBe(mods.poolBonus);
      if (pearls?.lines.some((l) => l.label === 'Blessed' && l.value === 1.25)) sawBlessing = true;
      if (pearls?.lines.some((l) => /Balanced Reef|Guardian/.test(l.label))) sawRoles = true;
      expect(pearls?.summary).toContain('Pearls x');
    }
    expect(sawBlessing).toBe(true);
    expect(sawRoles).toBe(true);
  });

  it('is neutral and compact on a fresh save, and formats like the spec', () => {
    const date = new Date(Date.UTC(2026, 0, 1, 12));
    const groups = getNextCastBreakdown(freshSave(), date);
    expect(groups[0].id).toBe('line');
    expect(groups[0].summary).toMatch(/^Line \d+m = 14 gear/);
    for (const g of groups) for (const l of g.lines) expect(l.value).not.toBe(g.mode === 'add' ? 0 : 1);
    const loaded = getNextCastBreakdown(loadedSave(), date);
    const line = loaded.find((g) => g.id === 'line');
    expect(line?.summary).toMatch(/^Line \d+m = 64 gear \+ 8 Deep Diver Lure \+ 12 Crafted tackle/);
    expect(loaded.find((g) => g.id === 'pearls')?.summary).toMatch(/^Pearls x\d+(\.\d+)? = x/);
  });
});

// ---------------------------------------------------------------------------
// Supply projection + fill to cap
// ---------------------------------------------------------------------------

describe('Smarter supply purchasing', () => {
  const pack = SUPPLY_MAP.worms_pack;

  it('projects waste for an 8-worm pack at 10/15', () => {
    const save = freshSave();
    save.bait = 10;
    const p = getSupplyProjection(save, pack);
    expect(p).toMatchObject({ stat: 'bait', current: 10, cap: MAX_BAIT_STOCK, gain: 8, after: 15, wasted: 3, fillGain: 5 });
    expect(p?.text).toBe('+8 → 15/15 (3 over cap)');
    expect(p?.fillCost).toBe(Math.ceil((28 * 5) / 8));
    expect(p?.fillOffered).toBe(true);
  });

  it('reports no waste and no fill when the whole pack fits', () => {
    const save = freshSave();
    save.bait = 2;
    const p = getSupplyProjection(save, pack);
    expect(p?.wasted).toBe(0);
    expect(p?.fillOffered).toBe(false);
    expect(p?.text).toBe('+8 → 10/15');
  });

  it('never prices fill cheaper per unit than the pack, and cheaper in total than the pack when offered', () => {
    for (const def of SUPPLIES) {
      for (let cur = 0; cur <= 30; cur++) {
        const save = freshSave();
        save.bait = Math.min(cur, 15);
        save.food = cur;
        save.stamina = Math.min(cur, getMaxStamina(save.upgrades.stamina));
        const p = getSupplyProjection(save, def);
        expect(p).not.toBeNull();
        if (!p || p.fillGain === 0) continue;
        const units = Math.min(p.fillGain, p.gain);
        expect(p.fillCost).toBeGreaterThanOrEqual((def.cost * units) / p.gain);
        if (p.fillOffered) expect(p.fillCost).toBeLessThan(def.cost);
        expect(p.after).toBeLessThanOrEqual(p.cap);
      }
    }
  });

  it('fill spends the proportional price and tops up exactly to the cap', () => {
    const save = freshSave();
    save.level = 10;
    save.pearls = 100;
    save.bait = 10;
    const cost = getSupplyProjection(save, pack)?.fillCost ?? 0;
    const r = applySupplyPurchase(save, pack, true);
    expect(r).toMatchObject({ ok: true, spent: cost, gained: 5, block: null });
    expect(save.bait).toBe(MAX_BAIT_STOCK);
    expect(save.pearls).toBe(100 - cost);
    // Already full: both modes refuse and spend nothing.
    expect(applySupplyPurchase(save, pack, true).ok).toBe(false);
    const full = applySupplyPurchase(save, pack, false);
    expect(full).toMatchObject({ ok: false, block: 'bait_full' });
    expect(save.pearls).toBe(100 - cost);
  });

  it('fill is refused without pearls or when the whole pack already fits; normal buy matches the old rules', () => {
    const save = freshSave();
    save.level = 10;
    save.bait = 10;
    save.pearls = 1;
    expect(applySupplyPurchase(save, pack, true)).toMatchObject({ ok: false, block: 'pearls' });
    expect(save.pearls).toBe(1);
    save.bait = 2;
    save.pearls = 100;
    expect(applySupplyPurchase(save, pack, true)).toMatchObject({ ok: false, block: 'fill_unavailable' });
    expect(getSupplyPurchaseBlock(save, pack)).toBeNull();
    expect(applySupplyPurchase(save, pack)).toMatchObject({ ok: true, spent: 28, gained: 8 });
    expect(save.bait).toBe(10);
    // Over-cap full-price buy still clamps like before.
    save.bait = 10;
    expect(applySupplyPurchase(save, pack)).toMatchObject({ ok: true, gained: 5 });
    expect(save.bait).toBe(15);
  });

  it('works for stamina tonics against the real stamina cap', () => {
    const save = freshSave();
    save.level = 10;
    save.pearls = 100;
    const max = getMaxStamina(save.upgrades.stamina);
    save.stamina = max - 1;
    const tonic = SUPPLY_MAP.stamina_tonic;
    const p = getSupplyProjection(save, tonic);
    expect(p).toMatchObject({ stat: 'stamina', cap: max, wasted: 2, fillGain: 1, fillOffered: true });
    expect(p?.fillCost).toBe(Math.ceil(22 / 3));
    expect(applySupplyPurchase(save, tonic, true).ok).toBe(true);
    expect(save.stamina).toBe(max);
  });
});

describe('Shop supplies grant exactly one stock type', () => {
  // applySupplyPurchase projects and applies a single stat per supply; a multi-stat pack
  // would silently lose its other gains, so guard the catalog shape.
  it('every SUPPLIES entry has exactly one of baitGain / foodGain / staminaGain', () => {
    for (const s of SUPPLIES) {
      const gains = [s.baitGain, s.foodGain, s.staminaGain].filter((g) => (g ?? 0) > 0);
      expect(gains.length, s.id).toBe(1);
    }
  });
});

describe('Next cast breakdown copy', () => {
  it('bonus groups read as signed bonuses and line depth stays unsigned', () => {
    const save = freshSave();
    const groups = getNextCastBreakdown(save, new Date('2026-12-20T12:00:00Z'));
    const line = groups.find((g) => g.id === 'line')!;
    expect(line.summary).toMatch(/^Line \d+m = \d+ /);
    for (const g of groups.filter((x) => x.id === 'luck' || x.id === 'pools')) {
      expect(g.summary).toMatch(/^(Luck|Pools) [+-]\d+ = [+-]/);
      expect(g.summary).not.toContain('+ +');
    }
  });
});
