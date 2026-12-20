import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { drawFish, getFishThumbnail } from '../render/fishRenderer';
import { drawAccessory } from '../render/accessories';
import { AquariumScene, type AquariumCallbacks } from '../render/aquariumRenderer';
import { HUNGRY_THRESHOLD, SPECIES_MAP } from '../data/catalog';
import { createFishInstance } from '../storage';
import { freshSave } from './helpers';
import type { FishInstance, FishSpecies, SaveState } from '../types';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function mockCanvasCtx(): { ctx: CanvasRenderingContext2D; calls: string[] } {
  const calls: string[] = [];
  const gradient = { addColorStop: vi.fn() };
  const target: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
    createLinearGradient: vi.fn(() => {
      calls.push('createLinearGradient');
      return gradient;
    }),
    createRadialGradient: vi.fn(() => {
      calls.push('createRadialGradient');
      return gradient;
    }),
    measureText: vi.fn(() => ({ width: 10 }))
  };
  const proxy = new Proxy(target, {
    get(t, prop) {
      if (typeof prop === 'symbol') return undefined;
      if (prop in t) return t[prop];
      const fn = vi.fn(() => {
        calls.push(String(prop));
      });
      t[prop] = fn;
      return fn;
    },
    set(t, prop, value) {
      if (typeof prop === 'symbol') return true;
      t[prop] = value;
      return true;
    }
  });
  return { ctx: proxy as unknown as CanvasRenderingContext2D, calls };
}

let fishSeq = 0;
function makeFish(
  speciesId: string,
  opts: { uid?: string; hunger?: number; xp?: number } = {}
): FishInstance {
  fishSeq += 1;
  const fish = createFishInstance(speciesId, 1);
  fish.uid = opts.uid ?? `test_fish_${fishSeq}`;
  fish.hunger = opts.hunger ?? 90;
  fish.xp = opts.xp ?? 0;
  return fish;
}

function bareSave(): SaveState {
  const s = freshSave();
  s.tankFish = [];
  s.storedFish = [];
  s.ownedDecor = [];
  s.activeDecor = [];
  s.ownedCompanions = [];
  s.activeCompanions = [];
  s.activeTheme = 'lagoon';
  s.waterQuality = 100;
  s.tankCharge = 0;
  s.pearls = 0;
  s.totalPearlsEarned = 0;
  return s;
}

interface SwimmerRef {
  uid: string;
  speciesId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hunger: number;
  happyTimer: number;
  roleCooldown: number;
  harvesterTargetId: number | null;
  guardianShimmer: number;
  guardianTapCooldown: number;
  targetX: number;
  targetY: number;
  wanderTimer: number;
}

interface OrbRef {
  id?: number;
  x: number;
  y: number;
  vy: number;
  bobPhase: number;
  value: number;
  radius: number;
  life: number;
  age?: number;
  golden: boolean;
  reservedByUid?: string;
  reserveUntil?: number;
}

interface BubbleRef {
  id: number;
  kind: 'bait' | 'food';
  x: number;
  y: number;
  vy: number;
  radius: number;
  wobble: number;
  life: number;
}

interface ParticleRef {
  kind: string;
  text?: string;
  x: number;
  y: number;
}

interface SceneInternals {
  swimmers: SwimmerRef[];
  pearls: OrbRef[];
  forageBubbles: BubbleRef[];
  flakes: Array<{ x: number; y: number }>;
  particles: ParticleRef[];
  harvesterBonusCarry: number;
  crabX: number;
  crabCollectTimer: number;
  armedBubbleId: number | null;
  consumedBubbleThisGesture: boolean;
  pickedUpPearlThisGesture: boolean;
  pointerDown: boolean;
  nextRoleFeedbackAt: number;
  time: number;
}

function internalsOf(scene: AquariumScene): SceneInternals {
  return scene as unknown as SceneInternals;
}

function makeScene(save: SaveState, overrides: Partial<AquariumCallbacks> = {}) {
  const callbacks: AquariumCallbacks = {
    onCollectPearl: vi.fn(),
    onSelectFish: vi.fn(),
    onPendingChanged: vi.fn(),
    onTryConsumeFood: vi.fn(() => {
      if (save.food <= 0) return false;
      save.food -= 1;
      return true;
    }),
    onFishFed: vi.fn(),
    onDecorTapped: () => ({ triggered: false, effect: 'sparkle' }),
    onCompanionCollectPearl: vi.fn(),
    ...overrides
  };
  const scene = new AquariumScene(callbacks);
  scene.resize(400, 800);
  scene.syncFish(save);
  return {
    scene,
    callbacks,
    internals: internalsOf(scene),
    onCollectPearl: callbacks.onCollectPearl as unknown as Mock,
    onCompanionCollectPearl: callbacks.onCompanionCollectPearl as unknown as Mock | undefined,
    onFishFed: callbacks.onFishFed as unknown as Mock,
    onPendingChanged: callbacks.onPendingChanged as unknown as Mock,
    onTryConsumeFood: callbacks.onTryConsumeFood as unknown as Mock
  };
}

function placeFish(sw: SwimmerRef, x: number, y: number): void {
  sw.x = x;
  sw.y = y;
  sw.vx = 0;
  sw.vy = 0;
  sw.targetX = x;
  sw.targetY = y;
  sw.wanderTimer = 999;
}

function settledOrb(id: number, x: number, y: number, value: number, age = 3): OrbRef {
  return {
    id,
    x,
    y,
    vy: 0,
    bobPhase: 0,
    value,
    radius: 11,
    life: age,
    age,
    golden: false
  };
}

// ---------------------------------------------------------------------------
// 1. New specialist fish shapes render cleanly
// ---------------------------------------------------------------------------

describe('new fish shapes rendering', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const NEW_SPECIES: Array<[string, FishSpecies['shape']]> = [
    ['moonbell_jelly', 'jellyfish'],
    ['pearl_nautilus', 'nautilus'],
    ['ribbon_eel', 'eel'],
    ['crown_lionfish', 'lionfish'],
    ['sunspot_koi', 'koi']
  ];
  const ACCESSORIES = ['coral_crown', 'sunglasses', 'bandana'] as const;

  it('draws all 5 shapes in color, silhouette and decorated modes without throwing', () => {
    for (const [speciesId, shape] of NEW_SPECIES) {
      const sp = SPECIES_MAP[speciesId];
      expect(sp, speciesId).toBeDefined();
      expect(sp.shape).toBe(shape);

      // Normal render (happy > 0 exercises blush + lionfish spine flare).
      {
        const { ctx, calls } = mockCanvasCtx();
        expect(() =>
          drawFish(ctx, sp, { x: 64, y: 48, scale: 1, facing: 1, phase: 0.9, happy: 0.8 })
        ).not.toThrow();
        expect(calls, `${speciesId} normal fill`).toContain('fill');
        expect(calls.filter((c) => c === 'fill').length, `${speciesId} layered fills`).toBeGreaterThan(1);
      }

      // Filled silhouette path (used for locked thumbnails and silhouettes).
      {
        const { ctx, calls } = mockCanvasCtx();
        expect(() =>
          drawFish(ctx, sp, { x: 64, y: 48, scale: 1, silhouetteOnly: true, phase: 0.4 })
        ).not.toThrow();
        expect(calls, `${speciesId} silhouette fill`).toContain('fill');
        // Silhouette mode returns before body gradients.
        expect(calls).not.toContain('createLinearGradient');
      }

      // Accessories anchored to the new head regions.
      {
        const base = mockCanvasCtx();
        drawFish(base.ctx, sp, { x: 64, y: 48, scale: 1, phase: 0.4 });
        for (const accessoryId of ACCESSORIES) {
          const decorated = mockCanvasCtx();
          expect(() =>
            drawFish(decorated.ctx, sp, { x: 64, y: 48, scale: 1, phase: 0.4, accessoryId })
          ).not.toThrow();
          expect(
            decorated.calls.length,
            `${speciesId} + ${accessoryId} draws accessory`
          ).toBeGreaterThan(base.calls.length);
          expect(() => drawAccessory(mockCanvasCtx().ctx, sp, 22, accessoryId)).not.toThrow();
        }
      }
    }
  });

  it('gives every new shape a distinct filled silhouette outline', () => {
    // A filled silhouette must use path commands AND at least one curved/spine/body primitive.
    for (const [speciesId] of NEW_SPECIES) {
      const sp = SPECIES_MAP[speciesId];
      const { ctx, calls } = mockCanvasCtx();
      drawFish(ctx, sp, { x: 64, y: 48, scale: 1, silhouetteOnly: true, phase: 0.4 });
      expect(calls, speciesId).toContain('fill');
      expect(calls, speciesId).toContain('beginPath');
      expect(calls, speciesId).toContain('closePath');
      const pathOps = calls.filter((c) => c === 'bezierCurveTo' || c === 'quadraticCurveTo' || c === 'ellipse' || c === 'arc');
      expect(pathOps.length, speciesId).toBeGreaterThan(0);
    }
  });

  it('caches thumbnails by species, unlock state, morph, dye and accessory', () => {
    const created: Array<{ width: number; height: number; calls: string[] }> = [];
    vi.stubGlobal('document', {
      createElement: () => {
        const { ctx, calls } = mockCanvasCtx();
        const canvas = {
          width: 0,
          height: 0,
          getContext: () => ctx,
          toDataURL: () => `data:image/png;base64,thumb_${created.length}`
        };
        created.push({
          get width() {
            return canvas.width;
          },
          get height() {
            return canvas.height;
          },
          calls
        });
        return canvas;
      }
    });

    const sp = SPECIES_MAP.phantom_lionfish;
    const plain = getFishThumbnail(sp);
    expect(getFishThumbnail(sp)).toBe(plain);
    expect(created).toHaveLength(1);
    expect(created[0].width).toBe(128);
    expect(created[0].height).toBe(96);

    const dyed = getFishThumbnail(sp, true, { dyeId: 'sunset' });
    expect(getFishThumbnail(sp, true, { dyeId: 'sunset' })).toBe(dyed);
    const accessorized = getFishThumbnail(sp, true, { accessoryId: 'coral_crown' });
    const morphed = getFishThumbnail(sp, true, { morphId: 'golden' });
    const locked = getFishThumbnail(sp, false);
    expect(new Set([plain, dyed, accessorized, morphed, locked]).size).toBe(5);
    expect(created).toHaveLength(5);
    // Locked thumbnail uses silhouette path only.
    expect(created[4].calls).toContain('fill');
    expect(created[4].calls).not.toContain('createLinearGradient');
  });
});

// ---------------------------------------------------------------------------
// 2. Active Tank Role AI
// ---------------------------------------------------------------------------

describe('active Tank Role AI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('seeds deterministic staggered role cooldowns per fish uid', () => {
    const save = bareSave();
    save.tankFish = [makeFish('sunspot_koi', { uid: 'koi-a' })];
    const first = makeScene(save).internals.swimmers[0].roleCooldown;
    const repeat = makeScene(save).internals.swimmers[0].roleCooldown;
    expect(first).toBe(repeat); // deterministic for the same uid
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThanOrEqual(14);

    const other = bareSave();
    other.tankFish = [makeFish('sunspot_koi', { uid: 'koi-b' })];
    const second = makeScene(other).internals.swimmers[0].roleCooldown;
    expect(second).not.toBe(first);

    // A shoal of 8 never seeds all timers identically.
    const shoal = bareSave();
    shoal.tankFish = Array.from({ length: 8 }, (_, i) =>
      makeFish('moonbell_jelly', { uid: `jelly-${i}` })
    );
    const cooldowns = makeScene(shoal).internals.swimmers.map((s) => s.roleCooldown);
    expect(new Set(cooldowns.map((c) => c.toFixed(4))).size).toBeGreaterThan(4);
  });

  it('Purifier cleans water only when cloudy and pauses while hungry', () => {
    const save = bareSave();
    save.tankFish = [
      makeFish('sunspot_koi', { uid: 'koi-clean', hunger: HUNGRY_THRESHOLD - 10 })
    ];
    save.waterQuality = 55;
    const onRoleWaterClean = vi.fn();
    const { scene, internals } = makeScene(save, { onRoleWaterClean });
    const sw = internals.swimmers[0];
    placeFish(sw, 200, 300);
    sw.roleCooldown = 0;

    // Hungry: role timer is paused and never triggers.
    scene.update(0.05, save);
    expect(onRoleWaterClean).not.toHaveBeenCalled();
    expect(sw.roleCooldown).toBe(0);

    // Well-fed: triggers once for +2.5 clarity and resets on its ~14s interval.
    save.tankFish[0].hunger = 90;
    sw.hunger = 90;
    scene.update(0.05, save);
    expect(onRoleWaterClean).toHaveBeenCalledTimes(1);
    expect(onRoleWaterClean).toHaveBeenCalledWith(2.5);
    expect(sw.roleCooldown).toBeGreaterThan(12);

    // Sparkling water: no wasted clean pulse.
    onRoleWaterClean.mockClear();
    sw.roleCooldown = 0;
    save.waterQuality = 100;
    scene.update(0.05, save);
    expect(onRoleWaterClean).not.toHaveBeenCalled();
    expect(sw.roleCooldown).toBeLessThanOrEqual(4);
  });

  it('Tide Muse charges Tide Blessing only below 100 and respects its interval', () => {
    const save = bareSave();
    save.tankFish = [makeFish('moonbell_jelly', { uid: 'jelly-tide', hunger: 90 })];
    save.tankCharge = 10;
    const onRoleTideCharge = vi.fn();
    const { scene, internals } = makeScene(save, { onRoleTideCharge });
    const sw = internals.swimmers[0];
    placeFish(sw, 200, 260);
    sw.roleCooldown = 0;

    scene.update(0.05, save);
    expect(onRoleTideCharge).toHaveBeenCalledTimes(1);
    expect(onRoleTideCharge).toHaveBeenCalledWith(3);
    expect(sw.roleCooldown).toBeGreaterThan(13);

    onRoleTideCharge.mockClear();
    sw.roleCooldown = 0;
    save.tankCharge = 100;
    scene.update(0.05, save);
    expect(onRoleTideCharge).not.toHaveBeenCalled();
    expect(sw.roleCooldown).toBeLessThanOrEqual(5);
  });

  it('Shoal Mentor pulses tankmates once with at least two fish and never feeds them', () => {
    const save = bareSave();
    save.tankFish = [
      makeFish('tangerine_clown', { uid: 'mentor-src', hunger: 90 }),
      makeFish('lagoon_tang', { uid: 'mentor-mate', hunger: 90 })
    ];
    const onRoleMentorPulse = vi.fn(() => 1);
    const { scene, internals, onFishFed } = makeScene(save, { onRoleMentorPulse });
    const sw = internals.swimmers.find((s) => s.uid === 'mentor-src')!;
    placeFish(sw, 200, 300);
    sw.roleCooldown = 0;
    scene.update(0.05, save);
    expect(onRoleMentorPulse).toHaveBeenCalledTimes(1);
    expect(onRoleMentorPulse).toHaveBeenCalledWith('mentor-src');
    expect(onFishFed).not.toHaveBeenCalled();
    expect(sw.roleCooldown).toBeGreaterThan(16);

    // A lone Mentor waits instead of pulsing into an empty bond pool.
    const lone = bareSave();
    lone.tankFish = [makeFish('tangerine_clown', { uid: 'lone-mentor', hunger: 90 })];
    const lonePulse = vi.fn(() => 0);
    const loneSetup = makeScene(lone, { onRoleMentorPulse: lonePulse });
    const loneFish = loneSetup.internals.swimmers[0];
    placeFish(loneFish, 200, 300);
    loneFish.roleCooldown = 0;
    loneSetup.scene.update(0.05, lone);
    expect(lonePulse).not.toHaveBeenCalled();
    expect(loneFish.roleCooldown).toBeLessThanOrEqual(4);
  });

  it('caps tank-wide role feedback pulses to one floating pulse per 1.5s', () => {
    const save = bareSave();
    save.tankFish = [
      makeFish('sunspot_koi', { uid: 'cap-clean', hunger: 90 }),
      makeFish('moonbell_jelly', { uid: 'cap-tide', hunger: 90 })
    ];
    save.waterQuality = 40;
    save.tankCharge = 5;
    const onRoleWaterClean = vi.fn();
    const onRoleTideCharge = vi.fn();
    const { scene, internals } = makeScene(save, { onRoleWaterClean, onRoleTideCharge });
    const [koi, jelly] = internals.swimmers;
    placeFish(koi, 120, 300);
    placeFish(jelly, 280, 280);
    koi.roleCooldown = 0;
    jelly.roleCooldown = 0;
    scene.update(0.05, save);

    // Both gameplay effects fire independently...
    expect(onRoleWaterClean).toHaveBeenCalledTimes(1);
    expect(onRoleTideCharge).toHaveBeenCalledTimes(1);
    // ...but only ONE floating role text/ripple is emitted tank-wide.
    const roleTexts = internals.particles.filter(
      (p) => p.kind === 'text' && (p.text === '🫧 +Clarity' || p.text === '✨ +Tide')
    );
    expect(roleTexts).toHaveLength(1);
    expect(internals.nextRoleFeedbackAt).toBeGreaterThanOrEqual(internals.time + 1.4);
  });

  it('Reef Sentinel flares a throttled shield ripple on tap (min 3s per fish)', () => {
    const save = bareSave();
    save.tankFish = [makeFish('crown_lionfish', { uid: 'lion-tap', hunger: 90 })];
    const { scene, internals } = makeScene(save);
    const sw = internals.swimmers[0];
    placeFish(sw, 200, 300);

    scene.handlePointerDown(200, 300);
    scene.handlePointerUp(200, 300, save);
    expect(sw.guardianTapCooldown).toBe(3);
    expect(sw.guardianShimmer).toBeGreaterThan(0);
    expect(internals.particles.some((p) => p.kind === 'text' && p.text === '🛡️')).toBe(true);

    // Immediate second tap is throttled: cooldown does not refresh and no new ripple spawns.
    const shieldTextsAfterFirst = internals.particles.filter(
      (p) => p.kind === 'text' && p.text === '🛡️'
    ).length;
    sw.guardianTapCooldown = 2.4;
    scene.handlePointerDown(200, 300);
    scene.handlePointerUp(200, 300, save);
    expect(sw.guardianTapCooldown).toBeLessThan(2.5);
    expect(
      internals.particles.filter((p) => p.kind === 'text' && p.text === '🛡️').length
    ).toBe(shieldTextsAfterFirst);
  });
});

// ---------------------------------------------------------------------------
// 3. Forage Bubbles
// ---------------------------------------------------------------------------

describe('Forage Bubbles', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function foragerSetup(overrides: Partial<AquariumCallbacks> = {}) {
    const save = bareSave();
    save.tankFish = [makeFish('ribbon_eel', { uid: 'eel-forage', hunger: 90 })];
    save.food = 5;
    const onForageBubblePopped = vi.fn((kind: 'bait' | 'food') => ({
      label: kind === 'bait' ? '+1 🪱 Bait' : '+1 🥣 Food'
    }));
    const setup = makeScene(save, { onForageBubblePopped, ...overrides });
    const sw = setup.internals.swimmers[0];
    placeFish(sw, 200, 500);
    return { ...setup, save, sw, onForageBubblePopped };
  }

  it('spawns at most 2 bubbles on screen', () => {
    const { scene, internals, save, sw } = foragerSetup();
    sw.roleCooldown = 0;
    scene.update(0.05, save);
    expect(internals.forageBubbles).toHaveLength(1);
    expect(sw.roleCooldown).toBeGreaterThan(40);

    sw.roleCooldown = 0;
    scene.update(0.05, save);
    expect(internals.forageBubbles).toHaveLength(2);
    expect(internals.forageBubbles.map((b) => b.kind)).toEqual(['bait', 'food']);
    expect(internals.forageBubbles.every((b) => b.life > 0 && b.radius > 0)).toBe(true);

    // Cap reached: a third ready forager waits briefly instead of spawning a third bubble.
    sw.roleCooldown = 0;
    scene.update(0.05, save);
    expect(internals.forageBubbles).toHaveLength(2);
    expect(sw.roleCooldown).toBeLessThanOrEqual(4);
  });

  it('gives bubbles tap priority over pearls and never drops food on lift', () => {
    const { scene, internals, save, onForageBubblePopped, onCollectPearl, onTryConsumeFood } =
      foragerSetup();
    const sw = internals.swimmers[0];
    sw.roleCooldown = 0;
    scene.update(0.05, save);
    sw.roleCooldown = 0;
    scene.update(0.05, save);
    expect(internals.forageBubbles).toHaveLength(2);

    // Park the second bubble far away, then stack a pearl directly under the first bubble.
    const [bubble, other] = internals.forageBubbles;
    other.x = 60;
    other.y = 180;
    other.vy = 0;
    internals.pearls.push(settledOrb(99, bubble.x, bubble.y, 7));
    const foodBefore = save.food;

    scene.handlePointerDown(bubble.x, bubble.y);
    // Bubble armed first; pearl NOT collected on pointerdown even though it overlaps.
    expect(internals.armedBubbleId).toBe(bubble.id);
    expect(onCollectPearl).not.toHaveBeenCalled();
    expect(internals.pearls).toHaveLength(1);

    scene.handlePointerUp(bubble.x, bubble.y, save);
    expect(onForageBubblePopped).toHaveBeenCalledTimes(1);
    expect(onForageBubblePopped).toHaveBeenCalledWith('bait');
    expect(internals.forageBubbles).toHaveLength(1);
    expect(internals.pearls).toHaveLength(1); // pearl untouched
    expect(onCollectPearl).not.toHaveBeenCalled();
    expect(save.food).toBe(foodBefore);
    expect(onTryConsumeFood).not.toHaveBeenCalled();
    expect(internals.consumedBubbleThisGesture).toBe(true);

    // A stray pointerup without a fresh pointerdown stays latched (no accidental food drop).
    scene.handlePointerUp(bubble.x, bubble.y, save);
    expect(save.food).toBe(foodBefore);
    expect(onCollectPearl).not.toHaveBeenCalled();

    // Next fresh gesture at the same spot collects the pearl instead.
    scene.handlePointerDown(bubble.x, bubble.y);
    expect(onCollectPearl).toHaveBeenCalledTimes(1);
    expect(onCollectPearl).toHaveBeenCalledWith(7);
    scene.handlePointerUp(bubble.x, bubble.y, save);
    expect(internals.pearls).toHaveLength(0);
    expect(save.food).toBe(foodBefore);
  });

  it('swiping past 10px cancels a bubble arm, pops swiped bubbles, and latches the gesture', () => {
    const { scene, internals, save, onForageBubblePopped, onTryConsumeFood } = foragerSetup();
    internals.forageBubbles.push({
      id: 501,
      kind: 'food',
      x: 220,
      y: 300,
      vy: 0,
      radius: 18,
      wobble: 0,
      life: 18
    });

    scene.handlePointerDown(200, 300); // within arm range of bubble 501
    expect(internals.armedBubbleId).toBe(501);
    scene.handlePointerMove(230, 300); // > 10px: cancels arm and swipes through the bubble
    expect(internals.armedBubbleId).toBeNull();
    expect(internals.forageBubbles).toHaveLength(0);
    expect(onForageBubblePopped).toHaveBeenCalledWith('food');
    expect(internals.consumedBubbleThisGesture).toBe(true);

    scene.handlePointerUp(230, 300, save);
    expect(save.food).toBe(5);
    expect(onTryConsumeFood).not.toHaveBeenCalled();
  });

  it('still drops food on a plain empty-water tap with no bubble or pearl', () => {
    const { scene, internals, save, sw, onTryConsumeFood } = foragerSetup();
    placeFish(sw, 320, 180);
    internals.forageBubbles = [];
    internals.pearls = [];
    save.food = 5;
    scene.handlePointerDown(100, 400);
    scene.handlePointerUp(100, 400, save);
    expect(onTryConsumeFood).toHaveBeenCalledTimes(1);
    expect(save.food).toBe(4);
    expect(internals.flakes.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// 4. Pearl Diver harvester atomic claims, reservations & bonus carry
// ---------------------------------------------------------------------------

describe('Pearl Diver harvester & atomic orb claims', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('Hermit Crab skips reserved orbs; manual swipe preempts and credits once', () => {
    const save = bareSave();
    save.tankFish = [makeFish('pearl_nautilus', { uid: 'harv-1', hunger: 90 })];
    save.activeCompanions = ['hermit_crab'];
    const { scene, internals, onCollectPearl, onCompanionCollectPearl } = makeScene(save);
    const sw = internals.swimmers[0];
    const companionMock = onCompanionCollectPearl as unknown as Mock;
    internals.crabX = 0.5;
    internals.crabCollectTimer = 0.01;
    placeFish(sw, 80, 400);
    internals.pearls.push(settledOrb(1, 300, 600, 5));
    sw.roleCooldown = 0;

    // Harvester reserves the settled orb and begins its swoop.
    scene.update(0.05, save);
    const orb = internals.pearls[0];
    expect(orb.reservedByUid).toBe('harv-1');
    expect(orb.reserveUntil).toBeCloseTo(internals.time + 5, 5);
    expect(sw.harvesterTargetId).toBe(1);
    expect(onCollectPearl).not.toHaveBeenCalled();

    // Hermit Crab timer fires right beside the reserved orb but must skip it.
    internals.crabX = 300 / 400;
    internals.crabCollectTimer = 0.01;
    scene.update(0.05, save);
    expect(companionMock).not.toHaveBeenCalled();
    expect(onCollectPearl).not.toHaveBeenCalled();
    expect(internals.pearls).toHaveLength(1);
    expect(orb.reservedByUid).toBe('harv-1');

    // Manual swipe/tap preempts the reservation cleanly and credits exactly once.
    scene.handlePointerDown(orb.x, orb.y);
    expect(internals.pearls).toHaveLength(0);
    expect(onCollectPearl).toHaveBeenCalledTimes(1);
    expect(onCollectPearl).toHaveBeenCalledWith(5);
    expect(sw.harvesterTargetId).toBeNull();
    scene.handlePointerUp(orb.x, orb.y, save);

    // Advancing well past the old reservation never double-credits.
    for (let i = 0; i < 60; i++) scene.update(0.05, save);
    expect(onCollectPearl).toHaveBeenCalledTimes(1);
    expect(companionMock).not.toHaveBeenCalled();
    expect(internals.pearls).toHaveLength(0);
  });

  it('Hermit Crab resumes collecting an unreserved settled orb', () => {
    const save = bareSave();
    save.tankFish = [makeFish('tangerine_clown', { uid: 'non-harv', hunger: 90 })];
    save.activeCompanions = ['hermit_crab'];
    const { scene, internals, onCollectPearl, onCompanionCollectPearl } = makeScene(save);
    const companionMock = onCompanionCollectPearl as unknown as Mock;
    internals.crabX = 0.5;
    internals.crabCollectTimer = 0.01;
    internals.pearls.push(settledOrb(5, 200, 600, 8));
    scene.update(0.05, save);
    expect(companionMock).toHaveBeenCalledTimes(1);
    expect(companionMock).toHaveBeenCalledWith(8);
    expect(onCollectPearl).not.toHaveBeenCalled();
    expect(internals.pearls).toHaveLength(0);
  });

  it('credits orb.value + 15% bonus with fractional carry, removing before credit', () => {
    const save = bareSave();
    save.tankFish = [makeFish('pearl_nautilus', { uid: 'harv-2', hunger: 90 })];
    const credited: number[] = [];
    let pearlsRemainingAtCredit = -1;
    let sceneRef: AquariumScene | null = null;
    const onCollectPearl = vi.fn((amount: number) => {
      credited.push(amount);
      if (sceneRef) pearlsRemainingAtCredit = internalsOf(sceneRef).pearls.length;
    });
    const setup = makeScene(save, { onCollectPearl });
    const { scene, internals } = setup;
    sceneRef = scene;
    const sw = internals.swimmers[0];

    const harvestOnce = (id: number, value: number, resetFeedbackGate = false) => {
      if (resetFeedbackGate) internals.nextRoleFeedbackAt = 0;
      placeFish(sw, 200, 500);
      sw.harvesterTargetId = null;
      sw.vx = 0;
      sw.vy = 0;
      internals.pearls.push(settledOrb(id, 220, 500, value));
      sw.roleCooldown = 0;
      for (let i = 0; i < 60 && internals.pearls.length > 0; i++) {
        scene.update(0.05, save);
      }
      expect(internals.pearls).toHaveLength(0);
    };

    // Orb 1: 3 * 0.15 = 0.45 -> bonus 0, carry 0.45
    harvestOnce(1, 3);
    expect(credited).toEqual([3]);
    expect(pearlsRemainingAtCredit).toBe(0); // removed BEFORE onCollectPearl fired
    expect(internals.harvesterBonusCarry).toBeCloseTo(0.45, 6);

    // Orb 2: 0.45 + 0.45 = 0.9 -> bonus 0, carry 0.9
    harvestOnce(2, 3);
    expect(credited).toEqual([3, 3]);
    expect(internals.harvesterBonusCarry).toBeCloseTo(0.9, 6);

    // Orb 3: 0.45 + 0.9 = 1.35 -> bonus 1 (total 4), carry 0.35
    harvestOnce(3, 3, true);
    expect(credited).toEqual([3, 3, 4]);
    expect(internals.harvesterBonusCarry).toBeCloseTo(0.35, 6);
    expect(internals.particles.some((p) => p.kind === 'text' && p.text === '💎 +4')).toBe(true);

    // No duplicate credits on later frames.
    for (let i = 0; i < 30; i++) scene.update(0.05, save);
    expect(onCollectPearl).toHaveBeenCalledTimes(3);
  });

  it('two harvesters never double-claim the same orb in one frame', () => {
    const save = bareSave();
    save.tankFish = [
      makeFish('pearl_nautilus', { uid: 'harv-a', hunger: 90 }),
      makeFish('pearl_nautilus', { uid: 'harv-b', hunger: 90 })
    ];
    const onCollectPearl = vi.fn();
    const { scene, internals } = makeScene(save, { onCollectPearl });
    const [a, b] = internals.swimmers;
    placeFish(a, 200, 500);
    placeFish(b, 240, 500);
    internals.pearls.push(settledOrb(1, 220, 500, 10));
    a.roleCooldown = 0;
    b.roleCooldown = 0;
    scene.update(0.05, save);
    // First fish reserves and claims atomically; second sees no eligible orb.
    expect(onCollectPearl).toHaveBeenCalledTimes(1);
    expect(onCollectPearl).toHaveBeenCalledWith(11); // 10 + floor(1.5)
    expect(internals.pearls).toHaveLength(0);
    for (let i = 0; i < 30; i++) scene.update(0.05, save);
    expect(onCollectPearl).toHaveBeenCalledTimes(1);
  });

  it('Collect All routes through the atomic helper and clears reservations', () => {
    const save = bareSave();
    save.tankFish = [makeFish('tangerine_clown', { uid: 'collect-fish', hunger: 90 })];
    const onCollectPearl = vi.fn();
    const { scene, internals, onPendingChanged } = makeScene(save, { onCollectPearl });
    const reserved = settledOrb(1, 100, 500, 4);
    reserved.reservedByUid = 'ghost';
    reserved.reserveUntil = 999;
    const fresh = settledOrb(2, 180, 520, 6);
    internals.pearls.push(reserved, fresh);
    onPendingChanged.mockClear();
    const total = scene.collectAllPearls();
    expect(total).toBe(10);
    expect(internals.pearls).toHaveLength(0);
    expect(onCollectPearl).toHaveBeenCalledTimes(1);
    expect(onCollectPearl).toHaveBeenCalledWith(10);
    expect(onPendingChanged).toHaveBeenLastCalledWith(0);
    // Calling again is safe and credits nothing more.
    expect(scene.collectAllPearls()).toBe(0);
    expect(onCollectPearl).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// 5. Wing switch cleanup
// ---------------------------------------------------------------------------

describe('wing switch transient cleanup', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resetTransientVisuals clears bubbles, orb reservations and pointer latches but keeps role cooldowns', () => {
    const save = bareSave();
    save.tankFish = [
      makeFish('ribbon_eel', { uid: 'eel-wing', hunger: 90 }),
      makeFish('pearl_nautilus', { uid: 'harv-wing', hunger: 90 })
    ];
    const { scene, internals } = makeScene(save);
    const eel = internals.swimmers.find((s) => s.uid === 'eel-wing')!;
    const harv = internals.swimmers.find((s) => s.uid === 'harv-wing')!;
    placeFish(eel, 150, 500);
    placeFish(harv, 260, 520);
    // Orb far enough that the harvester reserves it without claiming in one frame.
    internals.pearls.push(settledOrb(7, 370, 520, 4));
    eel.roleCooldown = 0;
    harv.roleCooldown = 0;

    scene.update(0.05, save);
    expect(internals.forageBubbles.length).toBeGreaterThan(0);
    const orb = internals.pearls[0];
    expect(orb.reservedByUid).toBe('harv-wing');
    expect(orb.reserveUntil).toBeDefined();
    expect(harv.harvesterTargetId).toBe(7);

    const eelCooldownBefore = eel.roleCooldown;
    const harvCooldownBefore = harv.roleCooldown;
    expect(eelCooldownBefore).toBeGreaterThan(40);
    expect(harvCooldownBefore).toBeGreaterThan(1);

    // Arm a Forage Bubble and simulate a latched bubble gesture.
    const bubble = internals.forageBubbles[0];
    scene.handlePointerDown(bubble.x, bubble.y);
    expect(internals.armedBubbleId).toBe(bubble.id);
    internals.consumedBubbleThisGesture = true;
    internals.pickedUpPearlThisGesture = true;
    internals.harvesterBonusCarry = 0.45;

    scene.resetTransientVisuals();

    expect(internals.forageBubbles).toHaveLength(0);
    expect(orb.reservedByUid).toBeUndefined();
    expect(orb.reserveUntil).toBeUndefined();
    expect(internals.pearls).toContain(orb); // orbs themselves are banked separately
    expect(harv.harvesterTargetId).toBeNull();
    expect(internals.armedBubbleId).toBeNull();
    expect(internals.consumedBubbleThisGesture).toBe(false);
    expect(internals.pickedUpPearlThisGesture).toBe(false);
    expect(internals.pointerDown).toBe(false);
    expect(internals.harvesterBonusCarry).toBe(0);
    expect(internals.particles).toHaveLength(0);

    // Per-UID role cooldowns are retained across the wing switch.
    expect(eel.roleCooldown).toBe(eelCooldownBefore);
    expect(harv.roleCooldown).toBe(harvCooldownBefore);
  });
});
