import { afterEach, describe, expect, it, vi } from 'vitest';
import { AquariumScene } from '../render/aquariumRenderer';
import { FEED_BOND_XP } from '../data/catalog';
import { createFishInstance } from '../storage';
import { freshSave } from './helpers';

function setupFeeding(hunger: number) {
  const save = freshSave();
  save.food = 5;
  const fish = createFishInstance('tangerine_clown', 1);
  fish.uid = 'bond-fish';
  fish.hunger = hunger;
  fish.xp = 0;
  save.tankFish = [fish];
  const onFishFed = vi.fn((fishUid: string, bondXpGain: number) => {
    const target = save.tankFish.find((f) => f.uid === fishUid);
    if (target && bondXpGain > 0) target.xp += bondXpGain;
  });

  const scene = new AquariumScene({
    onCollectPearl: vi.fn(),
    onSelectFish: vi.fn(),
    onPendingChanged: vi.fn(),
    onTryConsumeFood: () => {
      if (save.food <= 0) return false;
      save.food -= 1;
      return true;
    },
    onFishFed,
    onDecorTapped: () => ({ triggered: false, effect: 'sparkle' })
  });
  scene.resize(400, 800);
  scene.syncFish(save);

  const internal = scene as unknown as {
    swimmers: Array<{ x: number; y: number; vx: number; vy: number; targetX: number; targetY: number }>;
  };
  const swimmer = internal.swimmers[0];
  swimmer.x = 200;
  swimmer.y = 240;
  swimmer.vx = 0;
  swimmer.vy = 0;
  swimmer.targetX = 200;
  swimmer.targetY = 240;

  return { save, scene, onFishFed, swimmer };
}

function feedUntilFirstMeal(hunger: number) {
  const setup = setupFeeding(hunger);
  expect(setup.scene.dropFoodAt(200)).toBe(true);
  for (let i = 0; i < 400 && setup.onFishFed.mock.calls.length === 0; i++) {
    setup.scene.update(0.05, setup.save);
  }
  expect(setup.onFishFed).toHaveBeenCalled();
  return setup;
}

describe('feeding and bonding', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('advances bond XP when feeding a full fish, without granting meaningful-meal player XP', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const setup = feedUntilFirstMeal(90);
    expect(setup.onFishFed.mock.calls[0]).toEqual(['bond-fish', FEED_BOND_XP, 0]);
    expect(setup.save.tankFish[0].xp).toBe(FEED_BOND_XP);
    expect(setup.save.tankFish[0].hunger).toBe(100);
  });

  it('grants both bond XP and meaningful-meal player XP when a hungry fish eats', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const setup = feedUntilFirstMeal(50);
    expect(setup.onFishFed.mock.calls[0]).toEqual(['bond-fish', FEED_BOND_XP, FEED_BOND_XP]);
  });
});
