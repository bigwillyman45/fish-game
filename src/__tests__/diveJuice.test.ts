import { describe, expect, it, vi } from 'vitest';
import { SPECIES_MAP, ZONE_MAP } from '../data/catalog';
import { DEFAULT_DIVE_MODIFIERS } from '../data/fishing';
import { DiveScene } from '../render/diveRenderer';
import { freshSave } from './helpers';
import type { DiveModifiers, DiveResult, ZoneId } from '../types';

interface HazardStub {
  id: number;
  kind: 'jelly' | 'urchin' | 'barracuda' | 'eel' | 'plume';
  x: number;
  baseX: number;
  y: number;
  vx: number;
  facing: 1 | -1;
  phase: number;
  radius: number;
  speed: number;
  nearMissed?: boolean;
  nearPassActive?: boolean;
  nearMissPrevDist?: number;
}

interface Internals {
  hazards: HazardStub[];
  fish: unknown[];
  pearls: unknown[];
  pools: unknown[];
  walls: unknown[];
  attached: unknown[];
  catches: unknown[];
  particles: Array<{ kind: string; text?: string }>;
  hookX: number;
  hookY: number;
  targetX: number;
  phase: string;
  invulnTimer: number;
  shieldCharges: number;
  shieldBlocksUsed: number;
  hitstopTimer: number;
  steadyActiveSec: number;
  tugDashTimer: number;
  keys: Set<string>;
  pearlsCollected: number;
  catchStreak: number;
  nearMissCount: number;
  modifiers: DiveModifiers;
  boss: { phase: string; round: number } | null;
  bossDef: unknown;
  shakeTimer: number;
  shakeAmp: number;
  checkCollisions(): void;
  attachFish(f: unknown): void;
  applyBossStep(step: { type: 'round'; hit: boolean; final: null }): void;
  triggerLineSnap(reason: string): void;
  addShake(duration: number, amp: number): void;
}

function internals(scene: DiveScene): Internals {
  return scene as unknown as Internals;
}

function setupScene(mods: Partial<DiveModifiers> = {}, opts: { forceBoss?: boolean } = {}) {
  const save = freshSave();
  const state: { result: DiveResult | null } = { result: null };
  const scene = new DiveScene((r) => {
    state.result = r;
  });
  scene.resize(390, 844);
  scene.start('shallow', save, { ...DEFAULT_DIVE_MODIFIERS, ...mods }, { forceBoss: opts.forceBoss });
  return { scene, save, getResult: () => state.result };
}

/** Clear a started scene into an isolated deterministic sandbox. */
function isolate(scene: DiveScene, keepBoss = false): Internals {
  const it = internals(scene);
  it.hazards = [];
  it.fish = [];
  it.pearls = [];
  it.pools = [];
  it.walls = [];
  it.attached = [];
  it.catches = [];
  it.particles = [];
  it.phase = 'reeling';
  it.invulnTimer = 0;
  it.steadyActiveSec = 0;
  it.tugDashTimer = 0;
  it.hitstopTimer = 0;
  it.keys.clear();
  if (!keepBoss) {
    it.boss = null;
    it.bossDef = null;
  }
  return it;
}

function makeHazard(over: Partial<HazardStub> = {}): HazardStub {
  return {
    id: 1,
    kind: 'jelly',
    x: 160,
    baseX: 160,
    y: 200,
    vx: 0,
    facing: 1,
    phase: 0,
    radius: 17,
    speed: 1,
    ...over
  };
}

/** Move a stationary hook horizontally past a hazard at (160, 200). */
function sweepHook(it: Internals, hazard: HazardStub, xs: number[]): void {
  it.hazards = [hazard];
  it.hookY = hazard.y;
  for (const x of xs) {
    it.hookX = x;
    it.checkCollisions();
  }
}

function fishStub(id: number) {
  return {
    id,
    species: SPECIES_MAP.tangerine_clown,
    sizeFactor: 1,
    x: 100,
    y: 100,
    vx: 0,
    facing: 1 as const,
    phase: 0,
    isNew: false,
    shimmerPhase: 0,
    bounceCooldown: 0
  };
}

/** Put the hook just below the surface in reeling phase. */
function primeForSurfacing(it: Internals, pearlsCollected: number): void {
  it.pearlsCollected = pearlsCollected;
  it.phase = 'reeling';
  it.hookX = 100;
  it.targetX = 100;
  it.hookY = 2;
  it.hitstopTimer = 0;
}

interface CtxStub {
  ctx: CanvasRenderingContext2D;
  translateCalls: Array<[number, number]>;
}

function makeCtxStub(): CtxStub {
  const gradient = { addColorStop: () => undefined };
  const translateCalls: Array<[number, number]> = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(t, prop) {
      if (prop === 'translate') {
        return (dx: number, dy: number) => {
          translateCalls.push([dx, dy]);
        };
      }
      if (typeof prop === 'string' && prop.startsWith('create')) {
        return () => gradient;
      }
      if (prop in t) return t[prop as string];
      return () => undefined;
    },
    set(t, prop, value) {
      t[prop as string] = value;
      return true;
    }
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, translateCalls };
}

describe('DiveScene near-miss dodge', () => {
  it('awards +2 once per hazard when passing cleanly inside [hitDist, hitDist + 22]', () => {
    const { scene } = setupScene();
    const it = isolate(scene);
    const hazard = makeHazard({ kind: 'jelly', radius: 17 }); // hitDist 28, band [28, 50]
    // d: 55 -> 45 -> 39 -> 36 -> 38 (closest approach passed) -> 60 (exit band)
    sweepHook(it, hazard, [215, 205, 199, 196, 198, 220]);

    expect(it.nearMissCount).toBe(1);
    expect(it.pearlsCollected).toBe(2);
    expect(hazard.nearMissed).toBe(true);
    expect(it.phase).toBe('reeling');
    expect(it.particles.filter((p) => p.kind === 'text' && p.text === 'Close! +2')).toHaveLength(1);

    // Lingering inside / re-exiting the band never pays a second time.
    sweepHook(it, hazard, [199, 215, 198, 220]);
    expect(it.nearMissCount).toBe(1);
    expect(it.pearlsCollected).toBe(2);
  });

  it('awards 0 near-miss bonuses while invulnerable', () => {
    const { scene } = setupScene();
    const it = isolate(scene);
    it.invulnTimer = 5;
    const hazard = makeHazard({ kind: 'jelly', radius: 17 });
    sweepHook(it, hazard, [215, 205, 199, 196, 198, 220]);

    expect(it.nearMissCount).toBe(0);
    expect(it.pearlsCollected).toBe(0);
    expect(hazard.nearMissed).toBeFalsy();
  });

  it('ignores inactive plumes but rewards an erupting plume cleanly passed', () => {
    const dormant = setupScene();
    const itDormant = isolate(dormant.scene);
    const dormantPlume = makeHazard({ kind: 'plume', radius: 22, phase: 0 }); // dormant; hitDist 33, band [33, 55]
    sweepHook(itDormant, dormantPlume, [220, 212, 206, 203, 205, 224]);
    expect(itDormant.nearMissCount).toBe(0);
    expect(itDormant.pearlsCollected).toBe(0);
    expect(dormantPlume.nearMissed).toBeFalsy();

    const telegraph = setupScene();
    const itTelegraph = isolate(telegraph.scene);
    const telegraphPlume = makeHazard({ kind: 'plume', radius: 22, phase: Math.PI * 2 * 0.5 });
    sweepHook(itTelegraph, telegraphPlume, [220, 212, 206, 203, 205, 224]);
    expect(itTelegraph.nearMissCount).toBe(0);
    expect(itTelegraph.pearlsCollected).toBe(0);

    const erupting = setupScene();
    const itErupting = isolate(erupting.scene);
    const eruptingPlume = makeHazard({ kind: 'plume', radius: 22, phase: Math.PI * 2 * 0.8 });
    sweepHook(itErupting, eruptingPlume, [220, 212, 206, 203, 205, 224]);
    expect(itErupting.nearMissCount).toBe(1);
    expect(itErupting.pearlsCollected).toBe(2);
    expect(eruptingPlume.nearMissed).toBe(true);
  });

  it('never awards near-miss when a shield block destroys the hazard', () => {
    const { scene } = setupScene();
    const it = isolate(scene);
    it.shieldCharges = 1;
    it.shieldBlocksUsed = 0;
    const hazard = makeHazard({ kind: 'jelly', radius: 17, x: 160 });
    it.hazards = [hazard];
    it.hookX = 180; // d = 20 < hitDist 28 -> collision
    it.hookY = 200;
    it.checkCollisions();

    expect(it.shieldBlocksUsed).toBe(1);
    expect(it.shieldCharges).toBe(0);
    expect(it.hazards).toHaveLength(0);
    expect(it.nearMissCount).toBe(0);
    expect(it.pearlsCollected).toBe(0);
    expect(it.phase).toBe('reeling');
    expect(hazard.nearMissed).toBeFalsy();
  });

  it('never awards near-miss when a colliding approach snaps the line', () => {
    const { scene } = setupScene();
    const it = isolate(scene);
    it.shieldCharges = 0;
    const hazard = makeHazard({ kind: 'jelly', radius: 17, x: 160 });
    // Enters the band cleanly (d=50, 42, 32) then closes to d=25 (collision) -> snap.
    sweepHook(it, hazard, [210, 202, 192, 185, 180]);

    expect(it.phase).toBe('snapped');
    expect(it.nearMissCount).toBe(0);
    expect(it.pearlsCollected).toBe(0);
    expect(hazard.nearMissed).toBeFalsy();
    expect(it.particles.some((p) => p.kind === 'text' && p.text === 'Close! +2')).toBe(false);
  });
});

describe('DiveScene catch streak combo', () => {
  function baseBonusForShallow(zone: ZoneId): number {
    // reachedBottom=false, catches>0: round(3 * zone.pearlMultiplier * levelBonus(lv1=1) * pearlMult(1))
    return Math.round(3 * ZONE_MAP[zone].pearlMultiplier * 1 * 1);
  }

  it('computes the capped streak delta once in comboBonusPearls and folds it into bonusPearls', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9);
    try {
      const { scene, getResult } = setupScene();
      const it = isolate(scene);
      for (let i = 0; i < 4; i++) it.attachFish(fishStub(i + 1));
      expect(it.catchStreak).toBe(4);
      expect(it.catches).toHaveLength(4);

      primeForSurfacing(it, 100);
      scene.update(1 / 60);
      const res = getResult();
      expect(res).not.toBeNull();
      if (!res) return;
      expect(res.snapped).toBe(false);
      expect(res.pearlsCollected).toBe(100);
      // streak 4 -> min(0.25, (4-1)*0.05) = 0.15 -> round(100 * 0.15) = 15
      expect(res.comboBonusPearls).toBe(15);
      const base = baseBonusForShallow('shallow');
      expect(res.bonusPearls).toBe(base + 15);
      expect(res.bonusPearls).not.toBe(base + 30);
      expect(res.blessedCast).toBe(false);
      expect(res.nearMissCount).toBe(0);
    } finally {
      randomSpy.mockRestore();
    }
  });

  it('caps the streak bonus at 25% and skips it when no pearls were collected', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9);
    try {
      const capped = setupScene();
      const itCapped = isolate(capped.scene);
      for (let i = 0; i < 8; i++) itCapped.attachFish(fishStub(i + 1));
      expect(itCapped.catchStreak).toBe(8);
      primeForSurfacing(itCapped, 100);
      capped.scene.update(1 / 60);
      const resCapped = capped.getResult();
      expect(resCapped).not.toBeNull();
      if (!resCapped) return;
      // streak 8 -> raw 0.35 capped at 0.25 -> round(100 * 0.25) = 25
      expect(resCapped.comboBonusPearls).toBe(25);
      expect(resCapped.bonusPearls).toBe(baseBonusForShallow('shallow') + 25);

      const noPearls = setupScene();
      const itNoPearls = isolate(noPearls.scene);
      for (let i = 0; i < 4; i++) itNoPearls.attachFish(fishStub(i + 1));
      primeForSurfacing(itNoPearls, 0);
      noPearls.scene.update(1 / 60);
      const resNoPearls = noPearls.getResult();
      expect(resNoPearls).not.toBeNull();
      if (!resNoPearls) return;
      expect(resNoPearls.comboBonusPearls).toBe(0);
      expect(resNoPearls.bonusPearls).toBe(baseBonusForShallow('shallow'));
    } finally {
      randomSpy.mockRestore();
    }
  });

  it('does not let a boss knock-off inflate the streak or the combo bonus', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9);
    try {
      const { scene, getResult } = setupScene({}, { forceBoss: true });
      const it = isolate(scene, true);
      expect(it.boss).not.toBeNull();
      expect(it.bossDef).toBeTruthy();
      for (let i = 0; i < 3; i++) it.attachFish(fishStub(i + 1));
      expect(it.catchStreak).toBe(3);
      expect(it.attached).toHaveLength(3);

      // A missed leviathan round knocks one fish off the hook.
      it.applyBossStep({ type: 'round', hit: false, final: null });
      expect(it.attached).toHaveLength(2);
      expect(it.catches).toHaveLength(2);
      expect(it.catchStreak).toBe(2);
      if (it.boss) it.boss.phase = 'lurking';

      primeForSurfacing(it, 100);
      scene.update(1 / 60);
      const res = getResult();
      expect(res).not.toBeNull();
      if (!res) return;
      expect(res.catches).toHaveLength(2);
      // streak 2 -> min(0.25, (2-1)*0.05) = 0.05 -> round(100 * 0.05) = 5.
      // Had the knocked-off fish still counted (streak 3) this would be 10.
      expect(res.comboBonusPearls).toBe(5);
      expect(res.bonusPearls).toBe(baseBonusForShallow('shallow') + 5);
    } finally {
      randomSpy.mockRestore();
    }
  });
});

describe('DiveScene blessed cast', () => {
  it('exposes blessedDive in live stats and blessedCast on surfaced and snapped results', () => {
    const blessed = setupScene({ blessedCast: true });
    expect(blessed.scene.getLiveStats().blessedDive).toBe(true);

    const plain = setupScene();
    expect(plain.scene.getLiveStats().blessedDive).toBe(false);

    const itSurfaced = isolate(blessed.scene);
    primeForSurfacing(itSurfaced, 10);
    blessed.scene.update(1 / 60);
    const surfaced = blessed.getResult();
    expect(surfaced).not.toBeNull();
    expect(surfaced?.snapped).toBe(false);
    expect(surfaced?.blessedCast).toBe(true);
    expect(surfaced?.comboBonusPearls).toBe(0);
    expect(surfaced?.nearMissCount).toBe(0);

    const snappedRun = setupScene({ blessedCast: true });
    const itSnapped = isolate(snappedRun.scene);
    itSnapped.triggerLineSnap('Test snap');
    for (let f = 0; f < 80 && !snappedRun.getResult(); f++) snappedRun.scene.update(1 / 60);
    const snapped = snappedRun.getResult();
    expect(snapped).not.toBeNull();
    expect(snapped?.snapped).toBe(true);
    expect(snapped?.blessedCast).toBe(true);
    expect(snapped?.comboBonusPearls).toBe(0);
    expect(typeof snapped?.nearMissCount).toBe('number');
  });
});

describe('DiveScene headless rendering', () => {
  it('runs and renders without throwing and keeps micro shake render-only and capped at 4px', () => {
    const { scene } = setupScene({ blessedCast: true });
    const it = internals(scene);
    const stub = makeCtxStub();

    expect(() => {
      for (let f = 0; f < 40; f++) {
        scene.handlePointerDown(200);
        scene.handlePointerMove(180 + (f % 5) * 10);
        scene.update(1 / 60);
        scene.render(stub.ctx);
      }
      scene.triggerTug();
      scene.triggerSteady();
      scene.update(1 / 60);
      scene.render(stub.ctx);
    }).not.toThrow();

    // Shake amplitude is hard-capped at 4px and decays with the timer.
    it.addShake(0.5, 99);
    expect(it.shakeAmp).toBeLessThanOrEqual(4);
    expect(it.shakeAmp).toBe(4);

    const beforeX = it.hookX;
    const beforeY = it.hookY;
    stub.translateCalls.length = 0;
    scene.render(stub.ctx);

    // The first translate is the render-only shake offset, bounded to +/-4px.
    expect(stub.translateCalls.length).toBeGreaterThan(0);
    expect(Math.abs(stub.translateCalls[0][0])).toBeLessThanOrEqual(4);
    expect(Math.abs(stub.translateCalls[0][1])).toBeLessThanOrEqual(4);
    // Rendering never mutates simulation coordinates.
    expect(it.hookX).toBe(beforeX);
    expect(it.hookY).toBe(beforeY);

    // Shake decays to zero through update().
    scene.update(0.6);
    expect(it.shakeTimer).toBe(0);
    expect(it.shakeAmp).toBe(0);
  });
});
