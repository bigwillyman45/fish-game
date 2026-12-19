import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COMPANIONS,
  COMPANION_MAP,
  FISH_TRAITS,
  TRAIT_MAP,
  buyOrToggleCompanion,
  getAutoCollectIntervalSec,
  getCompanionHungerDrainMult,
  getCompanionPearlMultiplier,
  getFishTrait,
  isCompanionId,
  isFishTrait,
  rollFishTrait
} from '../data/companions';
import {
  DECOR_X_MAX,
  DECOR_X_MIN,
  TANKS,
  TANK_MAP,
  calculateInactiveWingsPearlRate,
  calculateSingleWingBasePearlRate,
  clampDecorX,
  flipDecor,
  getAllOwnedFish,
  getAllTankFish,
  getDecorPlacement,
  getTankWingSnapshot,
  isTankId,
  moveFishBetweenWings,
  removeFishFromAllLocations,
  resetDecorLayout,
  setDecorPosition,
  switchTankWing,
  unlockTankWing
} from '../data/tanks';
import {
  DECOR_MAP,
  SPECIES_MAP,
  THEME_MAP,
  getCollectionPearlMultiplier,
  getDecorPearlMultiplier,
  getPlayerLevelPearlBonus,
  getTankCapacity
} from '../data/catalog';
import { BREED_DURATION_MS, breedingDuration, isVisitorRequestMet } from '../data/hatchery';
import { getMuseumTankBonusPct } from '../data/ocean';
import { donateFishToMuseum, findFishByUid, isLastFish } from '../gameLogic';
import {
  SAVE_KEY,
  calculateTankPearlRate,
  createFishInstance,
  loadSave,
  migrateSave,
  persistSave
} from '../storage';
import {
  PHOTO_FRAMES,
  PHOTO_FRAME_MAP,
  composeTankPhoto,
  formatPhotoCaption,
  getPhotoFrameDef,
  getPhotoLayoutMetrics,
  isPhotoFrameId
} from '../render/photoStudio';
import { AquariumScene } from '../render/aquariumRenderer';
import { freshSave, memoryStorage } from './helpers';
import type { CompanionId, FishInstance, FishTrait, PhotoFrameId, SaveState, TankId } from '../types';

afterEach(() => {
  vi.unstubAllGlobals();
});

const NOW = new Date(2026, 5, 17, 12).getTime();
let uidSeq = 0;

function fish(speciesId: string, over: Partial<FishInstance> = {}): FishInstance {
  uidSeq += 1;
  return {
    uid: `test_fish_${uidSeq}`,
    speciesId,
    sizeFactor: 1,
    caughtAt: 1000,
    hunger: 80,
    xp: 0,
    ...over
  };
}

function wingState(save: SaveState, id: TankId) {
  const wing = save.tankWings[id];
  if (!wing) throw new Error(`Missing wing state for ${id}`);
  return wing;
}

function unlockTwoExtraWings(save: SaveState) {
  save.level = Math.max(save.level, 35);
  save.pearls = Math.max(save.pearls, 20000);
  save.totalPearlsEarned = Math.max(save.totalPearlsEarned, 60000);
  save.ownedThemes = ['lagoon', 'sunset', 'midnight'];
  save.ownedDecor = ['kelp_left', 'coral_fan_pink', 'brain_coral', 'driftwood_arch', 'pearl_clam'];
  expect(unlockTankWing(save, 'sanctuary')).not.toBeNull();
  expect(unlockTankWing(save, 'gallery')).not.toBeNull();
}

function expectedRate(
  save: SaveState,
  wings: Array<{ fish: FishInstance[]; activeDecor: string[] }>,
  companionMult: number
): number {
  let base = 0;
  for (const w of wings) {
    base += calculateSingleWingBasePearlRate(w.fish, save) * getDecorPearlMultiplier(w.activeDecor);
  }
  const lvlMult = getPlayerLevelPearlBonus(save.level);
  const collectionMult = getCollectionPearlMultiplier(save.discoveries);
  const museumMult = 1 + getMuseumTankBonusPct(save.museumClaimed) / 100;
  return Math.round(base * lvlMult * collectionMult * museumMult * companionMult * 10) / 10;
}

describe('companions', () => {
  it('defines all 4 companions with valid unique ids, gates, and bonus labels', () => {
    expect(COMPANIONS).toHaveLength(4);
    const ids = COMPANIONS.map((c) => c.id);
    expect(new Set(ids).size).toBe(4);
    expect([...ids].sort()).toEqual(['cleaner_shrimp', 'hermit_crab', 'sun_starfish', 'whale_calf']);
    for (const c of COMPANIONS) {
      expect(COMPANION_MAP[c.id]).toBe(c);
      expect(isCompanionId(c.id)).toBe(true);
      expect(c.name.length).toBeGreaterThan(0);
      expect(c.cost).toBeGreaterThan(0);
      expect(c.requiredLevel).toBeGreaterThan(0);
      expect(c.bonusLabel.length).toBeGreaterThan(0);
      expect(c.description.length).toBeGreaterThan(0);
    }
    expect(isCompanionId('nope')).toBe(false);
    expect(isCompanionId('toString')).toBe(false);
    expect(isCompanionId(null)).toBe(false);
    expect(isCompanionId(42)).toBe(false);
  });

  it('buyOrToggleCompanion enforces level and pearl gates, charges once, and toggles cleanly', () => {
    for (const c of COMPANIONS) {
      const poorLevel = freshSave();
      poorLevel.level = c.requiredLevel - 1;
      poorLevel.pearls = c.cost + 500;
      expect(buyOrToggleCompanion(poorLevel, c.id)).toBeNull();
      expect(poorLevel.pearls).toBe(c.cost + 500);
      expect(poorLevel.ownedCompanions).toEqual([]);
      expect(poorLevel.activeCompanions).toEqual([]);

      const poorPearls = freshSave();
      poorPearls.level = c.requiredLevel;
      poorPearls.pearls = c.cost - 1;
      expect(buyOrToggleCompanion(poorPearls, c.id)).toBeNull();
      expect(poorPearls.pearls).toBe(c.cost - 1);
      expect(poorPearls.ownedCompanions).toEqual([]);
    }

    const s = freshSave();
    s.level = 4;
    s.pearls = 280;
    expect(buyOrToggleCompanion(s, 'hermit_crab')).toBe('bought');
    expect(s.pearls).toBe(0);
    expect(s.ownedCompanions).toEqual(['hermit_crab']);
    expect(s.activeCompanions).toEqual(['hermit_crab']);

    expect(buyOrToggleCompanion(s, 'hermit_crab')).toBe('rested');
    expect(s.activeCompanions).toEqual([]);
    expect(s.ownedCompanions).toEqual(['hermit_crab']);
    expect(s.pearls).toBe(0);

    expect(buyOrToggleCompanion(s, 'hermit_crab')).toBe('activated');
    expect(s.activeCompanions).toEqual(['hermit_crab']);
    expect(s.ownedCompanions).toEqual(['hermit_crab']);
    expect(s.pearls).toBe(0);

    const before = JSON.stringify(s);
    expect(buyOrToggleCompanion(s, 'not_a_companion' as CompanionId)).toBeNull();
    expect(JSON.stringify(s)).toBe(before);
  });

  it('computes companion multipliers and auto-collect intervals with dedup', () => {
    expect(getCompanionHungerDrainMult(undefined)).toBe(1);
    expect(getCompanionHungerDrainMult([])).toBe(1);
    expect(getCompanionHungerDrainMult(['cleaner_shrimp'])).toBeCloseTo(0.78, 10);
    expect(getCompanionHungerDrainMult(['cleaner_shrimp', 'cleaner_shrimp'])).toBeCloseTo(0.78, 10);
    expect(getCompanionHungerDrainMult(['hermit_crab', 'sun_starfish', 'whale_calf'])).toBe(1);
    expect(getCompanionHungerDrainMult(['cleaner_shrimp', 'hermit_crab', 'cleaner_shrimp'])).toBeCloseTo(
      0.78,
      10
    );
    expect(getCompanionHungerDrainMult(['bogus' as CompanionId])).toBe(1);

    expect(getCompanionPearlMultiplier(undefined)).toBe(1);
    expect(getCompanionPearlMultiplier([])).toBe(1);
    expect(getCompanionPearlMultiplier(['sun_starfish'])).toBeCloseTo(1.08, 10);
    expect(getCompanionPearlMultiplier(['whale_calf'])).toBeCloseTo(1.12, 10);
    expect(getCompanionPearlMultiplier(['sun_starfish', 'whale_calf'])).toBeCloseTo(1.2, 10);
    expect(getCompanionPearlMultiplier(['sun_starfish', 'sun_starfish', 'whale_calf'])).toBeCloseTo(1.2, 10);
    expect(getCompanionPearlMultiplier(['cleaner_shrimp', 'hermit_crab'])).toBe(1);

    expect(getAutoCollectIntervalSec(undefined)).toBeNull();
    expect(getAutoCollectIntervalSec([])).toBeNull();
    expect(getAutoCollectIntervalSec(['cleaner_shrimp', 'sun_starfish'])).toBeNull();
    expect(getAutoCollectIntervalSec(['hermit_crab'])).toBe(4.5);
    expect(getAutoCollectIntervalSec(['hermit_crab', 'hermit_crab'])).toBe(4.5);
    expect(getAutoCollectIntervalSec(['bogus' as CompanionId, 'hermit_crab'])).toBe(4.5);
  });

  it('loadSave applies cleaner_shrimp offline hunger drain to active and inactive wings', () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);

    const makeSave = (withShrimp: boolean) => {
      const s = freshSave();
      s.unlockedTanks = ['main', 'sanctuary'];
      s.tankFish = [fish('tangerine_clown', { uid: 'active_fish', hunger: 100 })];
      s.tankWings = {
        sanctuary: {
          fish: [fish('lagoon_tang', { uid: 'wing_fish', hunger: 100 })],
          activeTheme: 'lagoon',
          activeDecor: [],
          decorLayout: {}
        }
      };
      s.storedFish = [fish('cloud_puffer', { uid: 'stored_fish', hunger: 100 })];
      if (withShrimp) {
        s.ownedCompanions = ['cleaner_shrimp'];
        s.activeCompanions = ['cleaner_shrimp'];
      }
      return s;
    };

    const reloadAway = (s: SaveState) => {
      persistSave(s);
      const raw = JSON.parse(store.getItem(SAVE_KEY) as string);
      raw.lastSavedAt = Date.now() - 10 * 60 * 60 * 1000;
      store.setItem(SAVE_KEY, JSON.stringify(raw));
      return loadSave();
    };

    const base = reloadAway(makeSave(false));
    const withShrimp = reloadAway(makeSave(true));

    const baseActive = base.state.tankFish[0].hunger;
    const baseWing = wingState(base.state, 'sanctuary').fish[0].hunger;
    const shrimpActive = withShrimp.state.tankFish[0].hunger;
    const shrimpWing = wingState(withShrimp.state, 'sanctuary').fish[0].hunger;

    expect(base.offlineMinutes).toBe(240);
    expect(withShrimp.offlineMinutes).toBe(240);
    expect(baseActive).toBe(Math.round((100 - 48) * 10) / 10);
    expect(baseWing).toBe(Math.round((100 - 48) * 10) / 10);
    expect(shrimpActive).toBe(Math.round((100 - 48 * 0.78) * 10) / 10);
    expect(shrimpWing).toBe(Math.round((100 - 48 * 0.78) * 10) / 10);
    expect(shrimpActive).toBeCloseTo(62.6, 1);
    expect(shrimpWing).toBeCloseTo(62.6, 1);
    expect((100 - shrimpActive) / (100 - baseActive)).toBeCloseTo(0.78, 2);
    expect(base.state.storedFish[0].hunger).toBe(100);
    expect(withShrimp.state.storedFish[0].hunger).toBe(100);
  });
});

describe('fish personalities', () => {
  it('defines 4 traits and validates trait ids', () => {
    expect(FISH_TRAITS).toHaveLength(4);
    expect(new Set(FISH_TRAITS.map((t) => t.id)).size).toBe(4);
    for (const t of FISH_TRAITS) {
      expect(TRAIT_MAP[t.id]).toBe(t);
      expect(isFishTrait(t.id)).toBe(true);
      expect(t.label.length).toBeGreaterThan(0);
      expect(t.icon.length).toBeGreaterThan(0);
      expect(t.description.length).toBeGreaterThan(0);
    }
    expect(Object.keys(TRAIT_MAP).sort()).toEqual(['chill', 'curious', 'playful', 'shy']);
    expect(isFishTrait('nope')).toBe(false);
    expect(isFishTrait('toString')).toBe(false);
    expect(isFishTrait(null)).toBe(false);
    expect(isFishTrait(3)).toBe(false);
  });

  it('rollFishTrait always returns a valid trait across species shapes and rng edges', () => {
    const speciesIds = [
      'tangerine_clown', // round
      'lagoon_tang', // sleek
      'jade_seahorse', // seahorse
      'vent_octopus', // octopus
      'basalt_turtle', // turtle
      'peach_butterfly', // angel
      'cloud_puffer', // puffer
      'prism_betta', // betta
      'leafy_ray', // ray
      'plum_angler', // lantern
      'bogus_species'
    ];
    const rolls = [0, 0.001, 0.15, 0.25, 0.35, 0.5, 0.65, 0.75, 0.85, 0.999999, 1, -1, NaN, Infinity];
    for (const speciesId of speciesIds) {
      for (const r of rolls) {
        expect(isFishTrait(rollFishTrait(speciesId, () => r))).toBe(true);
      }
      expect(isFishTrait(rollFishTrait(speciesId))).toBe(true);
    }
  });

  it('getFishTrait respects stored valid traits and falls back deterministically', () => {
    expect(getFishTrait({ uid: 'u1', speciesId: 'lagoon_tang', trait: 'shy' })).toBe('shy');
    expect(getFishTrait({ uid: 'u1', speciesId: 'lagoon_tang', trait: 'playful' })).toBe('playful');

    const missingA = getFishTrait({ uid: 'stable_uid', speciesId: 'lagoon_tang' });
    const missingB = getFishTrait({ uid: 'stable_uid', speciesId: 'lagoon_tang' });
    const invalid = getFishTrait({
      uid: 'stable_uid',
      speciesId: 'lagoon_tang',
      trait: 'grumpy' as FishTrait
    });
    const wrongType = getFishTrait({
      uid: 'stable_uid',
      speciesId: 'lagoon_tang',
      trait: 42 as unknown as FishTrait
    });
    expect(isFishTrait(missingA)).toBe(true);
    expect(missingB).toBe(missingA);
    expect(invalid).toBe(missingA);
    expect(wrongType).toBe(missingA);

    const seen = new Set<FishTrait>();
    for (let i = 0; i < 40; i++) {
      const a = getFishTrait({ uid: `uid_${i}`, speciesId: 'cloud_puffer' });
      const b = getFishTrait({ uid: `uid_${i}`, speciesId: 'cloud_puffer', trait: 'bogus' as FishTrait });
      expect(isFishTrait(a)).toBe(true);
      expect(b).toBe(a);
      seen.add(a);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('createFishInstance assigns a valid trait', () => {
    const seen = new Set<FishTrait>();
    for (const speciesId of ['tangerine_clown', 'lagoon_tang', 'jade_seahorse', 'prism_betta']) {
      for (let i = 0; i < 10; i++) {
        const f = createFishInstance(speciesId);
        expect(f.speciesId).toBe(speciesId);
        expect(f.uid.length).toBeGreaterThan(0);
        expect(isFishTrait(f.trait)).toBe(true);
        if (isFishTrait(f.trait)) seen.add(f.trait);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
  });
});

describe('multi-tank wings', () => {
  it('defines 3 wings with valid default themes', () => {
    expect(TANKS.map((t) => t.id)).toEqual(['main', 'sanctuary', 'gallery']);
    expect(TANKS.map((t) => t.defaultTheme)).toEqual(['lagoon', 'sunset', 'midnight']);
    for (const t of TANKS) {
      expect(TANK_MAP[t.id]).toBe(t);
      expect(isTankId(t.id)).toBe(true);
      expect(THEME_MAP[t.defaultTheme]).toBeDefined();
      expect(t.name.length).toBeGreaterThan(0);
      expect(t.shortName.length).toBeGreaterThan(0);
      expect(t.requiredLevel).toBeGreaterThan(0);
      expect(t.cost).toBeGreaterThanOrEqual(0);
    }
    expect(isTankId('main')).toBe(true);
    expect(isTankId('nope')).toBe(false);
    expect(isTankId('toString')).toBe(false);
    expect(isTankId(null)).toBe(false);
  });

  it('unlockTankWing enforces gates, avoids duplicates, and picks owned default themes', () => {
    const s = freshSave();
    s.level = 11;
    s.pearls = 5000;
    expect(unlockTankWing(s, 'sanctuary')).toBeNull();
    expect(s.pearls).toBe(5000);
    expect(s.unlockedTanks).toEqual(['main']);

    s.level = 12;
    s.pearls = 899;
    expect(unlockTankWing(s, 'sanctuary')).toBeNull();
    expect(s.pearls).toBe(899);

    s.pearls = 900;
    const def = unlockTankWing(s, 'sanctuary');
    expect(def).toBe(TANK_MAP.sanctuary);
    expect(s.pearls).toBe(0);
    expect(s.unlockedTanks).toEqual(['main', 'sanctuary']);
    expect(s.tankWings.sanctuary).toEqual({
      fish: [],
      activeTheme: 'lagoon',
      activeDecor: [],
      decorLayout: {}
    });

    expect(unlockTankWing(s, 'sanctuary')).toBeNull();
    expect(s.pearls).toBe(0);
    expect(s.unlockedTanks).toEqual(['main', 'sanctuary']);

    const themed = freshSave();
    themed.level = 28;
    themed.pearls = 10000;
    themed.ownedThemes = ['lagoon', 'sunset', 'midnight'];
    expect(unlockTankWing(themed, 'gallery')).toBe(TANK_MAP.gallery);
    expect(wingState(themed, 'gallery').activeTheme).toBe('midnight');
    expect(unlockTankWing(themed, 'sanctuary')).toBe(TANK_MAP.sanctuary);
    expect(wingState(themed, 'sanctuary').activeTheme).toBe('sunset');
    expect(themed.pearls).toBe(10000 - 2400 - 900);

    const unownedTheme = freshSave();
    unownedTheme.level = 28;
    unownedTheme.pearls = 2400;
    expect(unlockTankWing(unownedTheme, 'gallery')).toBe(TANK_MAP.gallery);
    expect(wingState(unownedTheme, 'gallery').activeTheme).toBe('lagoon');

    const galleryGated = freshSave();
    galleryGated.level = 27;
    galleryGated.pearls = 5000;
    expect(unlockTankWing(galleryGated, 'gallery')).toBeNull();
    galleryGated.level = 28;
    galleryGated.pearls = 2399;
    expect(unlockTankWing(galleryGated, 'gallery')).toBeNull();
    expect(unlockTankWing(galleryGated, 'unknown' as TankId)).toBeNull();
  });

  it('switchTankWing swaps active state cleanly and never archives the active wing', () => {
    const s = freshSave();
    unlockTwoExtraWings(s);
    const fMain = fish('tangerine_clown', { uid: 'main_fish' });
    const fSanct1 = fish('lagoon_tang', { uid: 'sanct_fish_1' });
    const fSanct2 = fish('cloud_puffer', { uid: 'sanct_fish_2' });
    const fGall = fish('jade_seahorse', { uid: 'gall_fish' });
    s.tankFish = [fMain];
    s.activeTheme = 'lagoon';
    s.activeDecor = ['kelp_left', 'brain_coral'];
    s.decorLayout = { kelp_left: { x: 0.25, flipped: true }, brain_coral: { x: 0.6 } };
    s.tankWings.sanctuary = {
      fish: [fSanct1, fSanct2],
      activeTheme: 'sunset',
      activeDecor: ['coral_fan_pink'],
      decorLayout: { coral_fan_pink: { x: 0.75, flipped: true } }
    };
    s.tankWings.gallery = {
      fish: [fGall],
      activeTheme: 'midnight',
      activeDecor: ['driftwood_arch', 'pearl_clam'],
      decorLayout: { driftwood_arch: { x: 0.35 } }
    };

    expect(getTankWingSnapshot(s, 'main')).toEqual({
      fish: [fMain],
      activeTheme: 'lagoon',
      activeDecor: ['kelp_left', 'brain_coral'],
      decorLayout: { kelp_left: { x: 0.25, flipped: true }, brain_coral: { x: 0.6 } }
    });
    expect(getTankWingSnapshot(s, 'sanctuary')).toEqual({
      fish: [fSanct1, fSanct2],
      activeTheme: 'sunset',
      activeDecor: ['coral_fan_pink'],
      decorLayout: { coral_fan_pink: { x: 0.75, flipped: true } }
    });
    expect(getTankWingSnapshot(freshSave(), 'sanctuary')).toBeNull();
    expect(getTankWingSnapshot(s, 'unknown' as TankId)).toBeNull();

    const locked = freshSave();
    const lockedStarter = locked.tankFish[0].uid;
    expect(switchTankWing(locked, 'main')).toBe(false); // already active
    expect(switchTankWing(locked, 'sanctuary')).toBe(false);
    expect(switchTankWing(locked, 'gallery')).toBe(false);
    expect(switchTankWing(locked, 'unknown' as TankId)).toBe(false);
    expect(locked.activeTankId).toBe('main');
    expect(locked.tankFish.map((f) => f.uid)).toEqual([lockedStarter]);
    expect(locked.tankWings).toEqual({});

    expect(switchTankWing(s, 'sanctuary')).toBe(true);
    expect(s.activeTankId).toBe('sanctuary');
    expect(s.tankFish.map((f) => f.uid)).toEqual(['sanct_fish_1', 'sanct_fish_2']);
    expect(s.activeTheme).toBe('sunset');
    expect(s.activeDecor).toEqual(['coral_fan_pink']);
    expect(s.decorLayout).toEqual({ coral_fan_pink: { x: 0.75, flipped: true } });
    expect(s.tankWings.sanctuary).toBeUndefined();
    expect('sanctuary' in s.tankWings).toBe(false);
    expect(s.tankWings[s.activeTankId]).toBeUndefined();
    expect(s.tankWings.main).toEqual({
      fish: [fMain],
      activeTheme: 'lagoon',
      activeDecor: ['kelp_left', 'brain_coral'],
      decorLayout: { kelp_left: { x: 0.25, flipped: true }, brain_coral: { x: 0.6 } }
    });
    expect(s.tankWings.gallery?.fish.map((f) => f.uid)).toEqual(['gall_fish']);

    const beforeReject = JSON.stringify(s);
    expect(switchTankWing(s, 'sanctuary')).toBe(false); // already active
    expect(JSON.stringify(s)).toBe(beforeReject);

    expect(switchTankWing(s, 'gallery')).toBe(true);
    expect(s.activeTankId).toBe('gallery');
    expect(s.tankWings.gallery).toBeUndefined();
    expect(s.tankFish.map((f) => f.uid)).toEqual(['gall_fish']);
    expect(s.activeTheme).toBe('midnight');
    expect(s.activeDecor).toEqual(['driftwood_arch', 'pearl_clam']);
    expect(s.decorLayout).toEqual({ driftwood_arch: { x: 0.35 } });
    expect(s.tankWings.sanctuary).toEqual({
      fish: [fSanct1, fSanct2],
      activeTheme: 'sunset',
      activeDecor: ['coral_fan_pink'],
      decorLayout: { coral_fan_pink: { x: 0.75, flipped: true } }
    });
    expect(s.tankWings.main?.fish.map((f) => f.uid)).toEqual(['main_fish']);

    expect(switchTankWing(s, 'main')).toBe(true);
    expect(s.activeTankId).toBe('main');
    expect(s.tankWings.main).toBeUndefined();
    expect(s.tankFish.map((f) => f.uid)).toEqual(['main_fish']);
    expect(s.activeTheme).toBe('lagoon');
    expect(s.activeDecor).toEqual(['kelp_left', 'brain_coral']);
    expect(s.decorLayout).toEqual({ kelp_left: { x: 0.25, flipped: true }, brain_coral: { x: 0.6 } });

    const allUids = getAllOwnedFish(s).map((f) => f.uid);
    expect(allUids).toHaveLength(4);
    expect(new Set(allUids).size).toBe(4);
    expect([...allUids].sort()).toEqual(['gall_fish', 'main_fish', 'sanct_fish_1', 'sanct_fish_2']);
    expect(Object.keys(s.tankWings).sort()).toEqual(['gallery', 'sanctuary']);
  });

  it('moveFishBetweenWings moves across wings and storage while respecting capacity', () => {
    const s = freshSave();
    s.level = 20;
    s.pearls = 5000;
    s.totalPearlsEarned = 5000;
    s.ownedThemes = ['lagoon', 'sunset'];
    expect(unlockTankWing(s, 'sanctuary')).not.toBeNull();
    s.tankFish = [fish('tangerine_clown', { uid: 'm1' }), fish('lagoon_tang', { uid: 'm2' })];
    s.tankWings.sanctuary!.fish = [fish('cloud_puffer', { uid: 's1' })];
    s.storedFish = [fish('jade_seahorse', { uid: 'st1' })];

    const ownedUids = () => getAllOwnedFish(s).map((f) => f.uid).sort();
    const initialUids = ownedUids();
    const capacity = getTankCapacity(s.upgrades.capacity);
    expect(capacity).toBe(3);

    expect(moveFishBetweenWings(s, 'm1', 'sanctuary')).toBe(true);
    expect(s.tankFish.map((f) => f.uid)).toEqual(['m2']);
    expect(s.tankWings.sanctuary!.fish.map((f) => f.uid)).toEqual(['s1', 'm1']);
    expect(ownedUids()).toEqual(initialUids);

    expect(moveFishBetweenWings(s, 's1', 'main')).toBe(true);
    expect(s.tankFish.map((f) => f.uid)).toEqual(['m2', 's1']);
    expect(s.tankWings.sanctuary!.fish.map((f) => f.uid)).toEqual(['m1']);
    expect(ownedUids()).toEqual(initialUids);

    expect(moveFishBetweenWings(s, 'st1', 'main')).toBe(true);
    expect(s.tankFish.map((f) => f.uid)).toEqual(['m2', 's1', 'st1']);
    expect(s.storedFish).toEqual([]);
    expect(ownedUids()).toEqual(initialUids);
    expect(s.tankFish).toHaveLength(capacity);

    // Active wing full: stored fish stays put.
    s.storedFish.push(fish('peach_butterfly', { uid: 'st2' }));
    const withStored = ownedUids();
    expect(moveFishBetweenWings(s, 'st2', 'main')).toBe(false);
    expect(s.storedFish.map((f) => f.uid)).toEqual(['st2']);
    expect(s.tankFish).toHaveLength(capacity);
    expect(ownedUids()).toEqual(withStored);

    // Inactive wing full: active and stored fish stay put.
    s.tankWings.sanctuary!.fish.push(fish('sage_dragon', { uid: 's2' }), fish('brass_goby', { uid: 's3' }));
    expect(s.tankWings.sanctuary!.fish).toHaveLength(capacity);
    const bothFull = ownedUids();
    expect(moveFishBetweenWings(s, 'st2', 'sanctuary')).toBe(false);
    expect(moveFishBetweenWings(s, 'm2', 'sanctuary')).toBe(false);
    expect(s.storedFish.map((f) => f.uid)).toEqual(['st2']);
    expect(s.tankFish.map((f) => f.uid)).toEqual(['m2', 's1', 'st1']);
    expect(ownedUids()).toEqual(bothFull);

    // Already in target wing is rejected.
    expect(moveFishBetweenWings(s, 's1', 'main')).toBe(false);
    expect(moveFishBetweenWings(s, 'm1', 'sanctuary')).toBe(false);
    expect(s.tankFish.map((f) => f.uid)).toEqual(['m2', 's1', 'st1']);
    expect(s.tankWings.sanctuary!.fish.map((f) => f.uid)).toEqual(['m1', 's2', 's3']);

    // Upgrade capacity and moves succeed again.
    s.upgrades.capacity = 1;
    expect(getTankCapacity(s.upgrades.capacity)).toBe(5);
    expect(moveFishBetweenWings(s, 'st2', 'main')).toBe(true);
    expect(s.tankFish.map((f) => f.uid)).toEqual(['m2', 's1', 'st1', 'st2']);
    expect(s.storedFish).toEqual([]);
    expect(moveFishBetweenWings(s, 'm2', 'sanctuary')).toBe(true);
    expect(s.tankWings.sanctuary!.fish.map((f) => f.uid)).toEqual(['m1', 's2', 's3', 'm2']);
    const finalUids = ownedUids();
    expect(finalUids).toHaveLength(7);
    expect(new Set(finalUids).size).toBe(7);

    // Locked, unknown, and missing targets are rejected without moving the fish.
    const locked = freshSave();
    const starterUid = locked.tankFish[0].uid;
    expect(moveFishBetweenWings(locked, starterUid, 'sanctuary')).toBe(false);
    expect(moveFishBetweenWings(locked, starterUid, 'gallery')).toBe(false);
    expect(locked.tankFish.map((f) => f.uid)).toEqual([starterUid]);
    expect(locked.tankWings).toEqual({});
    expect(moveFishBetweenWings(locked, 'ghost', 'main')).toBe(false);
    expect(moveFishBetweenWings(s, 'ghost', 'main')).toBe(false);
    expect(moveFishBetweenWings(s, 'm2', 'unknown' as TankId)).toBe(false);
  });

  it('calculateTankPearlRate sums wings with per-wing decor and companion multipliers', () => {
    const single = freshSave();
    single.level = 12;
    single.ownedDecor = ['kelp_left', 'coral_fan_pink', 'brain_coral'];
    single.activeDecor = ['kelp_left', 'brain_coral'];
    single.tankFish = [
      fish('lagoon_tang', { uid: 'single_a', hunger: 85, sizeFactor: 1.1 }),
      fish('tangerine_clown', { uid: 'single_b', hunger: 20, sizeFactor: 0.9 })
    ];
    single.unlockedTanks = ['main'];
    single.tankWings = {};
    single.activeCompanions = [];
    single.museumClaimed = [];

    const singleExpected =
      Math.round(
        calculateSingleWingBasePearlRate(single.tankFish, single) *
          getDecorPearlMultiplier(single.activeDecor) *
          getPlayerLevelPearlBonus(single.level) *
          getCollectionPearlMultiplier(single.discoveries) *
          10
      ) / 10;
    expect(calculateTankPearlRate(single)).toBe(singleExpected);
    expect(calculateInactiveWingsPearlRate(single)).toBe(0);

    single.ownedCompanions = ['sun_starfish'];
    single.activeCompanions = ['sun_starfish'];
    expect(calculateTankPearlRate(single)).toBe(
      Math.round(
        calculateSingleWingBasePearlRate(single.tankFish, single) *
          getDecorPearlMultiplier(single.activeDecor) *
          getPlayerLevelPearlBonus(single.level) *
          getCollectionPearlMultiplier(single.discoveries) *
          1.08 *
          10
      ) / 10
    );

    const s = freshSave();
    unlockTwoExtraWings(s);
    s.level = 20;
    s.upgrades.capacity = 5;
    s.tankFish = [
      fish('lagoon_tang', { uid: 'rate_m1', hunger: 80, sizeFactor: 1.1 }),
      fish('tangerine_clown', { uid: 'rate_m2', hunger: 25, sizeFactor: 0.9 })
    ];
    s.activeDecor = ['kelp_left'];
    s.tankWings.sanctuary!.fish = [fish('cloud_puffer', { uid: 'rate_s1', hunger: 90, sizeFactor: 1.2, morph: 'golden' })];
    s.tankWings.sanctuary!.activeDecor = ['brain_coral', 'driftwood_arch'];
    s.tankWings.gallery!.fish = [fish('jade_seahorse', { uid: 'rate_g1', hunger: 70, sizeFactor: 1.0 })];
    s.tankWings.gallery!.activeDecor = ['pearl_clam'];
    s.museumClaimed = [1];
    s.ownedCompanions = ['sun_starfish', 'whale_calf'];
    s.activeCompanions = ['sun_starfish'];

    const mainWing = { fish: s.tankFish, activeDecor: s.activeDecor };
    const sanctWing = { fish: s.tankWings.sanctuary!.fish, activeDecor: s.tankWings.sanctuary!.activeDecor };
    const gallWing = { fish: s.tankWings.gallery!.fish, activeDecor: s.tankWings.gallery!.activeDecor };

    expect(calculateTankPearlRate(s)).toBe(expectedRate(s, [mainWing, sanctWing, gallWing], 1.08));
    expect(calculateInactiveWingsPearlRate(s)).toBe(expectedRate(s, [sanctWing, gallWing], 1.08));
    expect(calculateTankPearlRate(s)).not.toBe(expectedRate(s, [mainWing], 1.08));

    s.activeCompanions = ['sun_starfish', 'whale_calf'];
    expect(getCompanionPearlMultiplier(s.activeCompanions)).toBeCloseTo(1.2, 10);
    const totalWithBoth = expectedRate(s, [mainWing, sanctWing, gallWing], 1.2);
    expect(calculateTankPearlRate(s)).toBe(totalWithBoth);

    // Switching wings keeps the total identical but changes which wing is active.
    expect(switchTankWing(s, 'sanctuary')).toBe(true);
    expect(calculateTankPearlRate(s)).toBe(totalWithBoth);
    const archivedMain = {
      fish: wingState(s, 'main').fish,
      activeDecor: wingState(s, 'main').activeDecor
    };
    const archivedGallery = wingState(s, 'gallery');
    expect(calculateInactiveWingsPearlRate(s)).toBe(
      expectedRate(
        s,
        [
          archivedMain,
          { fish: archivedGallery.fish, activeDecor: archivedGallery.activeDecor }
        ],
        1.2
      )
    );

    // Locked wings are excluded from both rates even if stale fish remain archived.
    s.unlockedTanks = ['main', 'sanctuary'];
    expect(calculateTankPearlRate(s)).toBe(
      expectedRate(s, [{ fish: s.tankFish, activeDecor: s.activeDecor }, archivedMain], 1.2)
    );
    expect(calculateInactiveWingsPearlRate(s)).toBe(expectedRate(s, [archivedMain], 1.2));
  });

  it('findFishByUid, isLastFish, and donateFishToMuseum cover all wings and storage', () => {
    const s = freshSave();
    s.level = 30;
    s.pearls = 5000;
    s.totalPearlsEarned = 5000;
    s.ownedThemes = ['lagoon', 'sunset'];
    expect(unlockTankWing(s, 'sanctuary')).not.toBeNull();
    const fa = fish('tangerine_clown', { uid: 'fa' });
    const fb = fish('lagoon_tang', { uid: 'fb' });
    const fc = fish('cloud_puffer', { uid: 'fc' });
    s.tankFish = [fa];
    s.tankWings.sanctuary!.fish = [fb];
    s.storedFish = [fc];

    expect(findFishByUid(s, 'fa')).toBe(fa);
    expect(findFishByUid(s, 'fb')).toBe(fb);
    expect(findFishByUid(s, 'fc')).toBe(fc);
    expect(findFishByUid(s, 'nope')).toBeUndefined();
    expect(isLastFish(s)).toBe(false);

    const pearlsBefore = s.pearls;
    const totalBefore = s.totalPearlsEarned;
    const fameBefore = s.museumFame;
    const donatedBefore = s.stats.fishDonated;
    const donateWing = donateFishToMuseum(s, 'fb');
    const sp = SPECIES_MAP['lagoon_tang'];
    expect(donateWing).not.toBeNull();
    expect(donateWing).toEqual({
      name: sp.name,
      pearls: Math.round(sp.sellValue * 0.6),
      fame: sp.sellValue
    });
    expect(s.tankWings.sanctuary!.fish).toEqual([]);
    expect(s.pearls).toBe(pearlsBefore + donateWing!.pearls);
    expect(s.totalPearlsEarned).toBe(totalBefore + donateWing!.pearls);
    expect(s.museumFame).toBe(fameBefore + sp.sellValue);
    expect(s.museumDonated['lagoon_tang']).toBe(1);
    expect(s.stats.fishDonated).toBe(donatedBefore + 1);

    expect(donateFishToMuseum(s, 'fc')).not.toBeNull();
    expect(s.storedFish).toEqual([]);
    expect(s.tankFish).toEqual([fa]);
    expect(isLastFish(s)).toBe(true);
    const pearlsFinal = s.pearls;
    expect(donateFishToMuseum(s, 'fa')).toBeNull();
    expect(s.tankFish).toEqual([fa]);
    expect(s.pearls).toBe(pearlsFinal);
    expect(donateFishToMuseum(s, 'ghost')).toBeNull();

    const onlyWing = freshSave();
    onlyWing.level = 30;
    onlyWing.pearls = 5000;
    onlyWing.totalPearlsEarned = 5000;
    onlyWing.ownedThemes = ['lagoon', 'sunset'];
    expect(unlockTankWing(onlyWing, 'sanctuary')).not.toBeNull();
    onlyWing.tankFish = [];
    onlyWing.tankWings.sanctuary!.fish = [fish('lagoon_tang', { uid: 'only_wing' })];
    expect(isLastFish(onlyWing)).toBe(true);
    onlyWing.storedFish.push(fish('tangerine_clown', { uid: 'extra_stored' }));
    expect(isLastFish(onlyWing)).toBe(false);
    expect(donateFishToMuseum(onlyWing, 'ghost')).toBeNull();

    const onlyStored = freshSave();
    onlyStored.tankFish = [];
    onlyStored.storedFish = [fish('lagoon_tang', { uid: 'only_stored' })];
    expect(isLastFish(onlyStored)).toBe(true);
  });

  it('removeFishFromAllLocations removes from active wing, inactive wing, and storage', () => {
    const s = freshSave();
    s.level = 30;
    s.pearls = 5000;
    s.totalPearlsEarned = 5000;
    s.ownedThemes = ['lagoon', 'sunset'];
    expect(unlockTankWing(s, 'sanctuary')).not.toBeNull();
    const fa = fish('tangerine_clown', { uid: 'rm_main' });
    const keep = fish('lagoon_tang', { uid: 'keep_main' });
    const fb = fish('lagoon_tang', { uid: 'rm_wing' });
    const fc = fish('cloud_puffer', { uid: 'rm_stored' });
    s.tankFish = [fa, keep];
    s.tankWings.sanctuary!.fish = [fb];
    s.storedFish = [fc];

    expect(removeFishFromAllLocations(s, 'rm_wing')).toBe(fb);
    expect(s.tankWings.sanctuary!.fish).toEqual([]);
    expect(removeFishFromAllLocations(s, 'rm_stored')).toBe(fc);
    expect(s.storedFish).toEqual([]);
    expect(removeFishFromAllLocations(s, 'rm_main')).toBe(fa);
    expect(s.tankFish).toEqual([keep]);
    expect(removeFishFromAllLocations(s, 'missing')).toBeNull();
  });

  it('isVisitorRequestMet checks all unlocked wings and still ignores storedFish', () => {
    const s = freshSave();
    unlockTwoExtraWings(s);
    s.tankFish = [];
    s.tankWings.sanctuary!.fish = [];
    s.tankWings.gallery!.fish = [];
    s.storedFish = [];
    s.visitor = { ...s.visitor!, requestKind: 'show_rare', requestTarget: undefined, claimed: false };
    const rare = fish('cloud_puffer', { uid: 'rare_visitor' });

    s.storedFish = [rare];
    expect(isVisitorRequestMet(s)).toBe(false);
    s.storedFish = [];

    s.tankWings.sanctuary!.fish = [rare];
    expect(isVisitorRequestMet(s)).toBe(true);
    s.tankWings.sanctuary!.fish = [];

    s.tankWings.gallery!.fish = [rare];
    expect(isVisitorRequestMet(s)).toBe(true);
    s.tankWings.gallery!.fish = [];

    s.tankFish = [rare];
    expect(isVisitorRequestMet(s)).toBe(true);

    // Locked wings do not count.
    s.unlockedTanks = ['main', 'sanctuary'];
    s.tankFish = [];
    s.tankWings.gallery!.fish = [rare];
    expect(isVisitorRequestMet(s)).toBe(false);

    // Common fish in every place plus a stored rare still fails with only storedFish.
    s.unlockedTanks = ['main', 'sanctuary', 'gallery'];
    s.tankFish = [fish('tangerine_clown', { uid: 'common_main' })];
    s.tankWings.sanctuary!.fish = [fish('lagoon_tang', { uid: 'common_sanct' })];
    s.tankWings.gallery!.fish = [fish('jade_seahorse', { uid: 'common_gall' })];
    s.storedFish = [rare];
    expect(isVisitorRequestMet(s)).toBe(false);
  });
});

describe('decor arrange mode and flip', () => {
  it('clampDecorX clamps to bounds, handles non-finite values, and rounds to 3 decimals', () => {
    expect(DECOR_X_MIN).toBe(0.08);
    expect(DECOR_X_MAX).toBe(0.92);
    expect(clampDecorX(0)).toBe(DECOR_X_MIN);
    expect(clampDecorX(-5)).toBe(DECOR_X_MIN);
    expect(clampDecorX(1)).toBe(DECOR_X_MAX);
    expect(clampDecorX(99)).toBe(DECOR_X_MAX);
    expect(clampDecorX(DECOR_X_MIN)).toBe(DECOR_X_MIN);
    expect(clampDecorX(DECOR_X_MAX)).toBe(DECOR_X_MAX);
    expect(clampDecorX(0.5)).toBe(0.5);
    expect(clampDecorX(0.12345)).toBe(0.123);
    expect(clampDecorX(0.45678)).toBe(0.457);
    expect(clampDecorX(Number.NaN)).toBe(0.5);
    expect(clampDecorX(Infinity)).toBe(0.5);
    expect(clampDecorX(-Infinity)).toBe(0.5);
  });

  it('getDecorPlacement falls back to defaultX and flipped false', () => {
    expect(getDecorPlacement('kelp_left', undefined)).toEqual({ x: 0.14, flipped: false });
    expect(getDecorPlacement('kelp_left', {})).toEqual({ x: 0.14, flipped: false });
    expect(getDecorPlacement('coral_fan_pink', undefined)).toEqual({ x: 0.82, flipped: false });
    expect(getDecorPlacement('driftwood_arch', { driftwood_arch: { x: Number.NaN } })).toEqual({
      x: DECOR_MAP['driftwood_arch'].defaultX,
      flipped: false
    });
    expect(getDecorPlacement('driftwood_arch', { driftwood_arch: { x: Infinity } })).toEqual({
      x: DECOR_MAP['driftwood_arch'].defaultX,
      flipped: false
    });
    expect(getDecorPlacement('driftwood_arch', { driftwood_arch: { x: 0.3, flipped: false } })).toEqual({
      x: 0.3,
      flipped: false
    });
    expect(getDecorPlacement('driftwood_arch', { driftwood_arch: { x: 0.3, flipped: true } })).toEqual({
      x: 0.3,
      flipped: true
    });
    expect(getDecorPlacement('driftwood_arch', { driftwood_arch: { x: 2 } })).toEqual({
      x: DECOR_X_MAX,
      flipped: false
    });
    expect(getDecorPlacement('driftwood_arch', { driftwood_arch: { x: -1, flipped: true } })).toEqual({
      x: DECOR_X_MIN,
      flipped: true
    });
    expect(getDecorPlacement('kelp_left', { kelp_left: { x: 0.4567 } })).toEqual({ x: 0.457, flipped: false });
    expect(getDecorPlacement('unknown_decor', {})).toEqual({ x: 0.5, flipped: false });
    expect(getDecorPlacement('unknown_decor', { unknown_decor: { x: 0.4, flipped: true } })).toEqual({
      x: 0.4,
      flipped: true
    });
  });

  it('setDecorPosition, flipDecor, and resetDecorLayout update layout, stats, and reject unplaced decor', () => {
    const s = freshSave();
    s.ownedDecor = ['kelp_left', 'coral_fan_pink', 'driftwood_arch'];
    s.activeDecor = ['kelp_left', 'coral_fan_pink'];
    s.decorLayout = {};

    expect(setDecorPosition(s, 'driftwood_arch', 0.4)).toBe(false);
    expect(flipDecor(s, 'driftwood_arch')).toBe(false);
    expect(setDecorPosition(s, 'unknown_decor', 0.4)).toBe(false);
    expect(flipDecor(s, 'unknown_decor')).toBe(false);
    expect(s.decorLayout).toEqual({});
    expect(s.stats.decorArranged).toBe(0);

    expect(setDecorPosition(s, 'kelp_left', 0.5)).toBe(true);
    expect(s.decorLayout.kelp_left).toEqual({ x: 0.5 });
    expect(Object.prototype.hasOwnProperty.call(s.decorLayout.kelp_left, 'flipped')).toBe(false);
    expect(s.stats.decorArranged).toBe(1);

    expect(setDecorPosition(s, 'kelp_left', 5)).toBe(true);
    expect(s.decorLayout.kelp_left).toEqual({ x: DECOR_X_MAX });
    expect(s.stats.decorArranged).toBe(2);

    expect(flipDecor(s, 'kelp_left')).toBe(true);
    expect(s.decorLayout.kelp_left).toEqual({ x: DECOR_X_MAX, flipped: true });
    expect(s.stats.decorArranged).toBe(3);

    expect(setDecorPosition(s, 'kelp_left', 0.12345)).toBe(true);
    expect(s.decorLayout.kelp_left).toEqual({ x: 0.123, flipped: true });
    expect(s.stats.decorArranged).toBe(4);

    expect(flipDecor(s, 'kelp_left')).toBe(true);
    expect(s.decorLayout.kelp_left).toEqual({ x: 0.123 });
    expect(Object.prototype.hasOwnProperty.call(s.decorLayout.kelp_left, 'flipped')).toBe(false);
    expect(s.stats.decorArranged).toBe(5);

    expect(resetDecorLayout(s)).toBe(true);
    expect(s.decorLayout).toEqual({});
    expect(resetDecorLayout(s)).toBe(false);
    expect(s.stats.decorArranged).toBe(5);
  });

  it('keeps decor layouts independent per wing across switchTankWing', () => {
    const s = freshSave();
    s.level = 30;
    s.pearls = 5000;
    s.totalPearlsEarned = 5000;
    s.ownedThemes = ['lagoon', 'sunset'];
    s.ownedDecor = ['kelp_left', 'coral_fan_pink', 'driftwood_arch'];
    s.activeDecor = ['kelp_left', 'driftwood_arch'];
    s.tankFish = [fish('tangerine_clown', { uid: 'decor_main' })];
    expect(unlockTankWing(s, 'sanctuary')).not.toBeNull();
    s.tankWings.sanctuary!.activeDecor = ['coral_fan_pink', 'driftwood_arch'];
    s.tankWings.sanctuary!.decorLayout = {};
    s.decorLayout = {};

    expect(setDecorPosition(s, 'kelp_left', 0.2)).toBe(true);
    expect(flipDecor(s, 'kelp_left')).toBe(true);
    expect(setDecorPosition(s, 'driftwood_arch', 0.45)).toBe(true);
    const mainLayout = { kelp_left: { x: 0.2, flipped: true }, driftwood_arch: { x: 0.45 } };
    expect(s.decorLayout).toEqual(mainLayout);
    expect(s.stats.decorArranged).toBe(3);

    expect(switchTankWing(s, 'sanctuary')).toBe(true);
    expect(s.decorLayout).toEqual({});
    expect(s.activeDecor).toEqual(['coral_fan_pink', 'driftwood_arch']);
    expect(setDecorPosition(s, 'coral_fan_pink', 0.8)).toBe(true);
    expect(flipDecor(s, 'driftwood_arch')).toBe(true);
    const sanctuaryLayout = {
      coral_fan_pink: { x: 0.8 },
      driftwood_arch: { x: 0.52, flipped: true }
    };
    expect(s.decorLayout).toEqual(sanctuaryLayout);
    expect(wingState(s, 'main').decorLayout).toEqual(mainLayout);
    expect(s.stats.decorArranged).toBe(5);

    expect(switchTankWing(s, 'main')).toBe(true);
    expect(s.decorLayout).toEqual(mainLayout);
    expect(wingState(s, 'sanctuary').decorLayout).toEqual(sanctuaryLayout);

    expect(switchTankWing(s, 'sanctuary')).toBe(true);
    expect(s.decorLayout).toEqual(sanctuaryLayout);

    expect(resetDecorLayout(s)).toBe(true);
    expect(s.decorLayout).toEqual({});
    expect(wingState(s, 'main').decorLayout).toEqual(mainLayout);
  });
});

describe('photo studio helpers', () => {
  it('defines all 4 valid photo frames and validates frame ids', () => {
    expect(PHOTO_FRAMES).toHaveLength(4);
    expect(PHOTO_FRAMES.map((f) => f.id)).toEqual(['none', 'polaroid', 'reef_gold', 'deep_glass']);
    expect(new Set(PHOTO_FRAMES.map((f) => f.id)).size).toBe(4);
    for (const f of PHOTO_FRAMES) {
      expect(PHOTO_FRAME_MAP[f.id]).toBe(f);
      expect(getPhotoFrameDef(f.id)).toBe(f);
      expect(isPhotoFrameId(f.id)).toBe(true);
      expect(f.name.length).toBeGreaterThan(0);
      expect(f.accent.length).toBeGreaterThan(0);
      expect(f.bg.length).toBeGreaterThan(0);
      expect(f.padX).toBeGreaterThanOrEqual(0);
      expect(f.padTop).toBeGreaterThanOrEqual(0);
      expect(f.padBottom).toBeGreaterThanOrEqual(0);
    }
    const none = getPhotoFrameDef('none');
    expect(none.padX).toBe(0);
    expect(none.padTop).toBe(0);
    expect(none.padBottom).toBe(0);
    for (const f of PHOTO_FRAMES.filter((x) => x.id !== 'none')) {
      expect(f.padX).toBeGreaterThan(0);
      expect(f.padTop).toBeGreaterThan(0);
      expect(f.padBottom).toBeGreaterThan(0);
    }
    expect(isPhotoFrameId('nope')).toBe(false);
    expect(isPhotoFrameId('toString')).toBe(false);
    expect(isPhotoFrameId(null)).toBe(false);
    expect(isPhotoFrameId(3)).toBe(false);
    expect(getPhotoFrameDef('bogus' as PhotoFrameId)).toBe(PHOTO_FRAME_MAP.none);
  });

  it('getPhotoLayoutMetrics returns exact none dims, enlarged framed dims, and proportional scaling', () => {
    expect(getPhotoLayoutMetrics(800, 500, 'none')).toEqual({
      outW: 800,
      outH: 500,
      imgX: 0,
      imgY: 0,
      imgW: 800,
      imgH: 500
    });
    expect(getPhotoLayoutMetrics(320, 640, 'none')).toEqual({
      outW: 320,
      outH: 640,
      imgX: 0,
      imgY: 0,
      imgW: 320,
      imgH: 640
    });

    expect(getPhotoLayoutMetrics(800, 600, 'polaroid')).toEqual({
      outW: 866,
      outH: 735,
      imgX: 33,
      imgY: 33,
      imgW: 800,
      imgH: 600
    });
    expect(getPhotoLayoutMetrics(600, 800, 'polaroid')).toEqual({
      outW: 666,
      outH: 935,
      imgX: 33,
      imgY: 33,
      imgW: 600,
      imgH: 800
    });

    for (const f of PHOTO_FRAMES) {
      if (f.id === 'none') continue;
      const def = getPhotoFrameDef(f.id);
      const base = 600;
      const padX = Math.round(def.padX * base);
      const padY = Math.round(def.padTop * base);
      const padBottom = Math.round(def.padBottom * base);
      const m = getPhotoLayoutMetrics(800, 600, f.id);
      expect(m).toEqual({
        outW: 800 + padX * 2,
        outH: 600 + padY + padBottom,
        imgX: padX,
        imgY: padY,
        imgW: 800,
        imgH: 600
      });
      expect(m.imgX).toBeGreaterThanOrEqual(0);
      expect(m.imgY).toBeGreaterThanOrEqual(0);
      expect(m.outW).toBeGreaterThan(800);
      expect(m.outH).toBeGreaterThan(600);
      expect(m.outW - m.imgW - m.imgX).toBe(m.imgX);
      expect(m.outH - m.imgH).toBe(m.imgY + padBottom);
    }

    for (const f of PHOTO_FRAMES) {
      const one = getPhotoLayoutMetrics(800, 600, f.id);
      const two = getPhotoLayoutMetrics(1600, 1200, f.id);
      expect(two).toEqual({
        outW: one.outW * 2,
        outH: one.outH * 2,
        imgX: one.imgX * 2,
        imgY: one.imgY * 2,
        imgW: one.imgW * 2,
        imgH: one.imgH * 2
      });
    }
  });

  it('formatPhotoCaption formats wing, theme, fish count, level, optional title, and date', () => {
    expect(
      formatPhotoCaption({
        wingName: 'Coral Sanctuary',
        themeName: 'Coral Sunset',
        fishCount: 7,
        anglerLevel: 28,
        titleName: 'Reef Keeper',
        dateLabel: '2026-12-19'
      })
    ).toEqual({
      primary: 'Coral Sanctuary · Coral Sunset',
      secondary: '7 fish · Lv 28 · Reef Keeper · 2026-12-19'
    });

    expect(
      formatPhotoCaption({
        wingName: 'Main Lagoon',
        themeName: 'Sunlit Lagoon',
        fishCount: 0,
        anglerLevel: 1,
        titleName: null,
        dateLabel: '2026-12-19'
      })
    ).toEqual({
      primary: 'Main Lagoon · Sunlit Lagoon',
      secondary: '0 fish · Lv 1 · 2026-12-19'
    });

    expect(
      formatPhotoCaption({
        wingName: 'Abyssal Gallery',
        themeName: 'Biolum Grotto',
        fishCount: 12,
        anglerLevel: 60,
        titleName: undefined,
        dateLabel: '2026-01-02'
      })
    ).toEqual({
      primary: 'Abyssal Gallery · Biolum Grotto',
      secondary: '12 fish · Lv 60 · 2026-01-02'
    });

    expect(
      formatPhotoCaption({
        wingName: 'Main Lagoon',
        themeName: 'Sunlit Lagoon',
        fishCount: 3,
        anglerLevel: 9,
        titleName: '',
        dateLabel: '2026-01-02'
      }).secondary
    ).toBe('3 fish · Lv 9 · 2026-01-02');
  });
});

describe('save migration and sanitization (Drop 5)', () => {
  it('round-trips a rich Drop 5 save identically', () => {
    const s = freshSave();
    s.level = 30;
    s.xp = 123;
    s.pearls = 20000;
    s.totalPearlsEarned = 60000;
    s.ownedThemes = ['lagoon', 'sunset', 'midnight'];
    s.ownedDecor = ['kelp_left', 'coral_fan_pink', 'brain_coral', 'driftwood_arch', 'pearl_clam'];
    s.activeDecor = ['kelp_left', 'brain_coral', 'driftwood_arch'];

    expect(unlockTankWing(s, 'sanctuary')).not.toBeNull();
    expect(unlockTankWing(s, 'gallery')).not.toBeNull();

    const fMain = createFishInstance('lagoon_tang', 0.95);
    fMain.uid = 'f_main';
    fMain.hunger = 70;
    fMain.xp = 5;
    fMain.morph = 'neon';
    fMain.trait = 'playful';
    fMain.nickname = 'Stripes';

    const fSanct = createFishInstance('cloud_puffer', 1.1);
    fSanct.uid = 'f_sanct';
    fSanct.hunger = 85;
    fSanct.xp = 12;
    fSanct.morph = 'golden';
    fSanct.trait = 'shy';

    const fGall = createFishInstance('jade_seahorse', 1.05);
    fGall.uid = 'f_gall';
    fGall.hunger = 60;
    fGall.xp = 0;
    fGall.trait = 'chill';

    const fStored = createFishInstance('tangerine_clown', 1.15);
    fStored.uid = 'f_stored';
    fStored.hunger = 40;
    fStored.xp = 2;
    fStored.morph = 'pastel';
    fStored.trait = 'curious';

    s.tankFish = [fMain];
    s.storedFish = [fStored];
    s.decorLayout = {};
    expect(setDecorPosition(s, 'kelp_left', 0.25)).toBe(true);
    expect(flipDecor(s, 'kelp_left')).toBe(true);
    expect(setDecorPosition(s, 'brain_coral', 0.6)).toBe(true);
    expect(setDecorPosition(s, 'driftwood_arch', 0.45)).toBe(true);
    expect(flipDecor(s, 'driftwood_arch')).toBe(true);

    s.tankWings.sanctuary!.fish = [fSanct];
    s.tankWings.sanctuary!.activeTheme = 'sunset';
    s.tankWings.sanctuary!.activeDecor = ['coral_fan_pink'];
    s.tankWings.sanctuary!.decorLayout = { coral_fan_pink: { x: 0.7, flipped: true } };

    s.tankWings.gallery!.fish = [fGall];
    s.tankWings.gallery!.activeTheme = 'midnight';
    s.tankWings.gallery!.activeDecor = ['pearl_clam'];
    s.tankWings.gallery!.decorLayout = { pearl_clam: { x: 0.3 } };

    expect(switchTankWing(s, 'sanctuary')).toBe(true);
    expect(setDecorPosition(s, 'coral_fan_pink', 0.65)).toBe(true);

    s.ownedCompanions = ['hermit_crab', 'cleaner_shrimp', 'sun_starfish', 'whale_calf'];
    s.activeCompanions = ['cleaner_shrimp', 'sun_starfish'];
    s.stats.photosTaken = 4;
    s.stats.companionPearls = 128;
    s.museumFame = 500;
    s.achievements = {
      reef_companion: 101,
      full_crew: 102,
      wing_expander: 103,
      grand_gallery: 104,
      tank_designer: 105,
      memory_keeper: 106
    };
    s.equippedTitle = 'full_crew';
    s.morphsDiscovered = {
      tangerine_clown: ['normal', 'pastel'],
      cloud_puffer: ['golden'],
      jade_seahorse: ['normal'],
      lagoon_tang: ['neon']
    };

    expect(s.activeTankId).toBe('sanctuary');
    expect(s.tankWings.sanctuary).toBeUndefined();
    expect(s.stats.decorArranged).toBe(6);
    expect(s.decorLayout).toEqual({ coral_fan_pink: { x: 0.65, flipped: true } });

    const migrated = migrateSave(JSON.parse(JSON.stringify(s)), s.lastSavedAt);
    expect(migrated).toEqual(s);
  });

  it('drops invalid companions, unowned active companions, invalid wings, and stray active wing entries', () => {
    const s = migrateSave(
      {
        tankFish: [{ uid: 'sanctuary_active', speciesId: 'cloud_puffer' }],
        ownedCompanions: ['hermit_crab', 'bogus', 'hermit_crab', 'sun_starfish', 99],
        activeCompanions: ['hermit_crab', 'whale_calf', 'bogus', 'hermit_crab', 'sun_starfish'],
        unlockedTanks: ['main', 'sanctuary', 'moon_base', 'main', null],
        activeTankId: 'sanctuary',
        ownedDecor: ['kelp_left', 'brain_coral'],
        ownedThemes: ['lagoon', 'sunset', 'midnight'],
        tankWings: {
          sanctuary: {
            fish: [{ uid: 'stray_fish', speciesId: 'tangerine_clown' }],
            activeTheme: 'sunset',
            activeDecor: [],
            decorLayout: {}
          },
          main: {
            fish: [{ uid: 'main_fish', speciesId: 'lagoon_tang' }],
            activeTheme: 'lagoon',
            activeDecor: ['kelp_left', 'driftwood_arch', 'bogus_decor'],
            decorLayout: {
              kelp_left: { x: 0.4, flipped: true },
              brain_coral: { x: 0.6 },
              driftwood_arch: { x: 0.3 },
              bogus_decor: { x: 0.5 }
            }
          },
          gallery: {
            fish: [{ uid: 'ghost_fish', speciesId: 'tangerine_clown' }],
            activeTheme: 'midnight',
            activeDecor: [],
            decorLayout: {}
          }
        },
        decorLayout: {
          kelp_left: { x: 0.33, flipped: true },
          brain_coral: { x: 0.77, flipped: false },
          driftwood_arch: { x: 0.2 },
          bogus_decor: { x: 0.1 }
        }
      },
      NOW
    );

    expect(s.ownedCompanions).toEqual(['hermit_crab', 'sun_starfish']);
    expect(s.activeCompanions).toEqual(['hermit_crab', 'sun_starfish']);
    expect(s.unlockedTanks).toEqual(['main', 'sanctuary']);
    expect(s.activeTankId).toBe('sanctuary');
    expect(Object.keys(s.tankWings)).toEqual(['main']);
    expect(s.tankWings.sanctuary).toBeUndefined();
    expect('sanctuary' in s.tankWings).toBe(false);
    expect(s.tankWings.gallery).toBeUndefined();
    expect(s.tankFish.map((f) => f.uid)).toEqual(['sanctuary_active']);
    expect(s.tankWings.main!.fish.map((f) => f.uid)).toEqual(['main_fish']);
    expect(s.tankWings.main!.activeDecor).toEqual(['kelp_left']);
    expect(s.tankWings.main!.decorLayout).toEqual({
      kelp_left: { x: 0.4, flipped: true },
      brain_coral: { x: 0.6 }
    });
    expect(s.decorLayout).toEqual({
      kelp_left: { x: 0.33, flipped: true },
      brain_coral: { x: 0.77 }
    });
    expect('flipped' in s.decorLayout.brain_coral).toBe(false);
    expect(getAllOwnedFish(s).map((f) => f.uid).sort()).toEqual(['main_fish', 'sanctuary_active']);

    const fallback = migrateSave(
      {
        tankFish: [{ uid: 'only', speciesId: 'tangerine_clown' }],
        unlockedTanks: ['main', 'sanctuary'],
        activeTankId: 'gallery',
        ownedThemes: ['lagoon'],
        ownedDecor: ['kelp_left'],
        tankWings: {
          main: {
            fish: [{ uid: 'stray_main', speciesId: 'lagoon_tang' }],
            activeTheme: 'lagoon',
            activeDecor: [],
            decorLayout: {}
          },
          sanctuary: {
            fish: [{ uid: 'wing_ok', speciesId: 'cloud_puffer' }],
            activeTheme: 'lagoon',
            activeDecor: [],
            decorLayout: {}
          }
        }
      },
      NOW
    );
    expect(fallback.activeTankId).toBe('main');
    expect(fallback.tankWings.main).toBeUndefined();
    expect(fallback.tankWings.sanctuary!.fish.map((f) => f.uid)).toEqual(['wing_ok']);
    expect(fallback.tankFish.map((f) => f.uid)).toEqual(['only']);
    expect(getAllOwnedFish(fallback).map((f) => f.uid).sort()).toEqual(['only', 'wing_ok']);
  });

  it('sanitizes decorLayout x and flipped values', () => {
    const base = {
      tankFish: [{ uid: 'f1', speciesId: 'tangerine_clown' }],
      ownedThemes: ['lagoon'],
      ownedDecor: ['kelp_left', 'coral_fan_pink', 'brain_coral', 'driftwood_arch']
    };

    const dropped = migrateSave(
      {
        ...base,
        decorLayout: {
          kelp_left: { x: Number.NaN, flipped: true },
          coral_fan_pink: { x: Infinity, flipped: true },
          brain_coral: { x: '0.5', flipped: true },
          driftwood_arch: { x: 0.001, flipped: 'yes' }
        }
      },
      NOW
    );
    expect(dropped.decorLayout).toEqual({ driftwood_arch: { x: 0.08 } });
    expect('flipped' in dropped.decorLayout.driftwood_arch).toBe(false);

    const kept = migrateSave(
      {
        ...base,
        decorLayout: {
          kelp_left: { x: 5, flipped: 1 },
          coral_fan_pink: { x: -3, flipped: false },
          brain_coral: { x: 0.4567, flipped: true },
          driftwood_arch: { flipped: true }
        }
      },
      NOW
    );
    expect(kept.decorLayout).toEqual({
      kelp_left: { x: 0.92 },
      coral_fan_pink: { x: 0.08 },
      brain_coral: { x: 0.457, flipped: true }
    });
    expect('flipped' in kept.decorLayout.kelp_left).toBe(false);
    expect('flipped' in kept.decorLayout.coral_fan_pink).toBe(false);
  });

  it('drops invalid fish traits while keeping valid ones in every location', () => {
    const s = migrateSave(
      {
        tankFish: [
          { uid: 'valid', speciesId: 'tangerine_clown', trait: 'shy' },
          { uid: 'invalid', speciesId: 'lagoon_tang', trait: 'grumpy' },
          { uid: 'wrongtype', speciesId: 'cloud_puffer', trait: 7 },
          { uid: 'missing', speciesId: 'jade_seahorse' }
        ],
        storedFish: [
          { uid: 'stored_valid', speciesId: 'tangerine_clown', trait: 'playful' },
          { uid: 'stored_invalid', speciesId: 'cloud_puffer', trait: 'bogus' }
        ],
        unlockedTanks: ['main', 'sanctuary'],
        activeTankId: 'main',
        tankWings: {
          sanctuary: {
            fish: [
              { uid: 'wing_invalid', speciesId: 'lagoon_tang', trait: 'curious!' },
              { uid: 'wing_valid', speciesId: 'leafy_ray', trait: 'chill' }
            ],
            activeTheme: 'lagoon',
            activeDecor: [],
            decorLayout: {}
          }
        }
      },
      NOW
    );

    const byUid = new Map(getAllOwnedFish(s).map((f) => [f.uid, f]));
    expect(byUid.get('valid')!.trait).toBe('shy');
    expect(byUid.get('stored_valid')!.trait).toBe('playful');
    expect(byUid.get('wing_valid')!.trait).toBe('chill');
    for (const uid of ['invalid', 'wrongtype', 'missing', 'stored_invalid', 'wing_invalid']) {
      const bad = byUid.get(uid)!;
      expect(bad).toBeDefined();
      expect('trait' in bad).toBe(false);
      expect(isFishTrait(getFishTrait(bad))).toBe(true);
    }
  });

  it('deduplicates colliding fish uids across active wing, inactive wings, and storage', () => {
    const s = migrateSave(
      {
        tankFish: [
          { uid: 'dup', speciesId: 'tangerine_clown' },
          { uid: 'main_only', speciesId: 'lagoon_tang' }
        ],
        storedFish: [
          { uid: 'dup', speciesId: 'cloud_puffer' },
          { uid: 'stored_only', speciesId: 'jade_seahorse' }
        ],
        unlockedTanks: ['main', 'sanctuary', 'gallery'],
        activeTankId: 'main',
        tankWings: {
          sanctuary: {
            fish: [
              { uid: 'dup', speciesId: 'leafy_ray' },
              { uid: 'sanct_only', speciesId: 'peach_butterfly' }
            ],
            activeTheme: 'lagoon',
            activeDecor: [],
            decorLayout: {}
          },
          gallery: {
            fish: [{ uid: 'dup', speciesId: 'prism_betta' }],
            activeTheme: 'lagoon',
            activeDecor: [],
            decorLayout: {}
          }
        }
      },
      NOW
    );

    const all = getAllOwnedFish(s);
    expect(all).toHaveLength(7);
    const uids = all.map((f) => f.uid);
    expect(new Set(uids).size).toBe(7);
    expect(uids.filter((uid) => uid === 'dup')).toHaveLength(1);
    expect(s.tankFish[0].uid).toBe('dup');
    expect(s.tankFish[0].speciesId).toBe('tangerine_clown');
    expect(uids).toContain('main_only');
    expect(uids).toContain('stored_only');
    expect(uids).toContain('sanct_only');

    for (const f of [...s.storedFish, ...wingState(s, 'sanctuary').fish, ...wingState(s, 'gallery').fish]) {
      if (f.uid !== 'stored_only' && f.uid !== 'sanct_only') {
        expect(f.uid).not.toBe('dup');
        expect(f.uid.length).toBeGreaterThan(0);
      }
    }

    const speciesCounts: Record<string, number> = {};
    for (const f of all) speciesCounts[f.speciesId] = (speciesCounts[f.speciesId] ?? 0) + 1;
    expect(speciesCounts).toEqual({
      tangerine_clown: 1,
      lagoon_tang: 1,
      cloud_puffer: 1,
      jade_seahorse: 1,
      leafy_ray: 1,
      peach_butterfly: 1,
      prism_betta: 1
    });
  });

  it('avoids phantom starter fish when fish exist elsewhere, and spawns one when none exist', () => {
    const inactiveHasFish = migrateSave(
      {
        tankFish: [],
        storedFish: [],
        unlockedTanks: ['main', 'sanctuary', 'gallery'],
        activeTankId: 'main',
        ownedThemes: ['lagoon'],
        tankWings: {
          sanctuary: {
            fish: [{ uid: 's1', speciesId: 'lagoon_tang' }],
            activeTheme: 'lagoon',
            activeDecor: [],
            decorLayout: {}
          },
          gallery: {
            fish: [],
            activeTheme: 'lagoon',
            activeDecor: [],
            decorLayout: {}
          }
        }
      },
      NOW
    );
    expect(inactiveHasFish.tankFish).toEqual([]);
    expect(inactiveHasFish.storedFish).toEqual([]);
    expect(wingState(inactiveHasFish, 'sanctuary').fish).toHaveLength(1);
    expect(getAllOwnedFish(inactiveHasFish)).toHaveLength(1);
    expect(getAllOwnedFish(inactiveHasFish).some((f) => f.speciesId === 'tangerine_clown')).toBe(false);

    const activeEmptyWithArchivedMain = migrateSave(
      {
        tankFish: [],
        storedFish: [],
        unlockedTanks: ['main', 'sanctuary'],
        activeTankId: 'sanctuary',
        ownedThemes: ['lagoon'],
        tankWings: {
          main: {
            fish: [{ uid: 'm1', speciesId: 'cloud_puffer' }],
            activeTheme: 'lagoon',
            activeDecor: [],
            decorLayout: {}
          }
        }
      },
      NOW
    );
    expect(activeEmptyWithArchivedMain.activeTankId).toBe('sanctuary');
    expect(activeEmptyWithArchivedMain.tankFish).toEqual([]);
    expect(wingState(activeEmptyWithArchivedMain, 'main').fish).toHaveLength(1);
    expect(getAllOwnedFish(activeEmptyWithArchivedMain)).toHaveLength(1);

    const storedOnly = migrateSave(
      {
        tankFish: [],
        storedFish: [{ uid: 'st', speciesId: 'lagoon_tang' }],
        unlockedTanks: ['main']
      },
      NOW
    );
    expect(storedOnly.tankFish).toEqual([]);
    expect(storedOnly.storedFish).toHaveLength(1);

    const noFishAnywhere = migrateSave(
      {
        tankFish: [],
        storedFish: [],
        unlockedTanks: ['main', 'sanctuary', 'gallery'],
        activeTankId: 'main',
        ownedThemes: ['lagoon'],
        tankWings: {
          sanctuary: {
            fish: [],
            activeTheme: 'lagoon',
            activeDecor: [],
            decorLayout: {}
          },
          gallery: {
            fish: [],
            activeTheme: 'lagoon',
            activeDecor: [],
            decorLayout: {}
          }
        }
      },
      NOW
    );
    expect(noFishAnywhere.tankFish).toHaveLength(1);
    expect(noFishAnywhere.tankFish[0].speciesId).toBe('tangerine_clown');
    expect(noFishAnywhere.storedFish).toEqual([]);
    expect(wingState(noFishAnywhere, 'sanctuary').fish).toEqual([]);
    expect(wingState(noFishAnywhere, 'gallery').fish).toEqual([]);
  });

  it('populates morphsDiscovered from fish in inactive wings too', () => {
    const s = migrateSave(
      {
        tankFish: [{ uid: 'a', speciesId: 'tangerine_clown' }],
        storedFish: [{ uid: 'b', speciesId: 'lagoon_tang', morph: 'pastel' }],
        unlockedTanks: ['main', 'sanctuary', 'gallery'],
        activeTankId: 'main',
        ownedThemes: ['lagoon'],
        tankWings: {
          sanctuary: {
            fish: [
              { uid: 'c', speciesId: 'lagoon_tang', morph: 'neon' },
              { uid: 'd', speciesId: 'cloud_puffer', morph: 'bogus' }
            ],
            activeTheme: 'lagoon',
            activeDecor: [],
            decorLayout: {}
          },
          gallery: {
            fish: [
              { uid: 'e', speciesId: 'jade_seahorse', morph: 'golden' },
              { uid: 'f', speciesId: 'jade_seahorse' }
            ],
            activeTheme: 'lagoon',
            activeDecor: [],
            decorLayout: {}
          }
        }
      },
      NOW
    );
    const sorted = (list: string[] | undefined) => [...(list ?? [])].sort();
    expect(sorted(s.morphsDiscovered['tangerine_clown'])).toEqual(['normal']);
    expect(sorted(s.morphsDiscovered['lagoon_tang'])).toEqual(['neon', 'pastel']);
    expect(sorted(s.morphsDiscovered['cloud_puffer'])).toEqual(['normal']);
    expect(sorted(s.morphsDiscovered['jade_seahorse'])).toEqual(['golden', 'normal']);
    expect(s.morphsDiscovered['prism_betta']).toBeUndefined();
  });

  it('preserves backward compatibility on pre-Drop-5 payloads missing all new fields', () => {
    const legacy = {
      version: 4,
      pearls: 350,
      totalPearlsEarned: 500,
      level: 15,
      xp: 22,
      bait: 5,
      food: 6,
      stamina: 2,
      tankFish: [
        { uid: 'legacy_tank', speciesId: 'lagoon_tang', sizeFactor: 1.05, caughtAt: 100, hunger: 70, xp: 40 }
      ],
      storedFish: [
        { uid: 'legacy_stored', speciesId: 'cloud_puffer', sizeFactor: 0.95, caughtAt: 200, hunger: 55, xp: 5 }
      ],
      ownedDecor: ['kelp_left', 'brain_coral'],
      activeDecor: ['kelp_left', 'brain_coral'],
      ownedThemes: ['lagoon', 'sunset'],
      activeTheme: 'sunset',
      unlockedZones: ['shallow', 'kelp'],
      discoveries: { lagoon_tang: { count: 2, bestSize: 1.05, firstCaughtAt: 100 } },
      upgrades: { line: 2, hook: 1, weight: 1, capacity: 1, stamina: 0 },
      divesCompleted: 4,
      divesLost: 1,
      muted: false,
      lastSavedAt: NOW,
      anglerSkill: 80,
      skillRank: 1,
      lures: {},
      selectedLure: null,
      ownedBobbers: ['plain', 'pearl'],
      equippedBobber: 'pearl',
      namedRares: {},
      junkCaught: {},
      achievements: {},
      equippedTitle: null,
      morphsDiscovered: {},
      breeding: null,
      visitor: null,
      postcards: {},
      stats: {
        eggsHatched: 1,
        visitorTips: 0,
        fishDonated: 0,
        fishLanded: 6,
        junkLanded: 1,
        divePearls: 90,
        mythicsLanded: 0,
        snapsWithMythic: 0,
        festivalCatches: 0,
        fullMoonDives: 0,
        ordersCompleted: 0,
        poolsTriggered: 0
      }
    };

    const s = migrateSave(legacy, NOW);
    expect(s.ownedCompanions).toEqual([]);
    expect(s.activeCompanions).toEqual([]);
    expect(s.activeTankId).toBe('main');
    expect(s.unlockedTanks).toEqual(['main']);
    expect(s.tankWings).toEqual({});
    expect(s.decorLayout).toEqual({});
    expect(s.stats.photosTaken).toBe(0);
    expect(s.stats.decorArranged).toBe(0);
    expect(s.stats.companionPearls).toBe(0);
    expect(s.stats.fishLanded).toBe(6);

    expect(s.pearls).toBe(350);
    expect(s.totalPearlsEarned).toBe(500);
    expect(s.level).toBe(15);
    expect(s.xp).toBe(22);
    expect(s.tankFish.map((f) => f.uid)).toEqual(['legacy_tank']);
    expect(s.tankFish[0]).toMatchObject({ speciesId: 'lagoon_tang', sizeFactor: 1.05, hunger: 70, xp: 40 });
    expect(s.storedFish.map((f) => f.uid)).toEqual(['legacy_stored']);
    expect(s.activeTheme).toBe('sunset');
    expect(s.activeDecor).toEqual(['kelp_left', 'brain_coral']);
    expect('trait' in s.tankFish[0]).toBe(false);
    expect(isFishTrait(getFishTrait(s.tankFish[0]))).toBe(true);
    expect(calculateTankPearlRate(s)).toBeGreaterThan(0);
    expect(getAllTankFish(s)).toHaveLength(1);
  });
});

describe('advisor regressions (Drop 5)', () => {
  it('rejects Object.prototype keys in buyOrToggleCompanion, unlockTankWing, and setDecorPosition', () => {
    const s = freshSave();
    s.level = 60;
    s.pearls = 500;
    expect(buyOrToggleCompanion(s, 'toString' as CompanionId)).toBeNull();
    expect(unlockTankWing(s, 'toString' as TankId)).toBeNull();
    expect(setDecorPosition(s, 'toString', 0.5)).toBe(false);
    expect(s.pearls).toBe(500);
    expect(Number.isFinite(s.pearls)).toBe(true);
    expect(s.ownedCompanions).toEqual([]);
    expect(s.unlockedTanks).toEqual(['main']);
  });

  it('keeps Seahorse Carousel breeding speedup active across unlocked wings', () => {
    const s = freshSave();
    s.level = 40;
    s.pearls = 5000;
    s.ownedDecor.push('seahorse_carousel');
    s.activeDecor.push('seahorse_carousel');
    expect(breedingDuration(s)).toBe(BREED_DURATION_MS * 0.75);
    unlockTankWing(s, 'sanctuary');
    switchTankWing(s, 'sanctuary');
    expect(s.activeDecor).toEqual([]);
    expect(breedingDuration(s)).toBe(BREED_DURATION_MS * 0.75);
  });

  it('computes offlinePearls across all unlocked wings with companion bonuses', () => {
    const baseStore = memoryStorage();
    vi.stubGlobal('localStorage', baseStore);
    const s = freshSave();
    s.level = 30;
    s.pearls = 5000;
    unlockTankWing(s, 'sanctuary');
    const extra = fish('lagoon_tang', { hunger: 100 });
    s.tankWings.sanctuary!.fish.push(extra);
    persistSave(s);
    const rawBase = JSON.parse(baseStore.getItem(SAVE_KEY) as string);
    rawBase.lastSavedAt = Date.now() - 60 * 60 * 1000;
    baseStore.setItem(SAVE_KEY, JSON.stringify(rawBase));
    const withoutCompanions = loadSave();

    const boostedStore = memoryStorage();
    vi.stubGlobal('localStorage', boostedStore);
    s.ownedCompanions = ['sun_starfish', 'whale_calf'];
    s.activeCompanions = ['sun_starfish', 'whale_calf'];
    persistSave(s);
    const rawBoosted = JSON.parse(boostedStore.getItem(SAVE_KEY) as string);
    rawBoosted.lastSavedAt = Date.now() - 60 * 60 * 1000;
    boostedStore.setItem(SAVE_KEY, JSON.stringify(rawBoosted));
    const withCompanions = loadSave();

    expect(withoutCompanions.offlinePearls).toBeGreaterThan(0);
    expect(withCompanions.offlinePearls).toBeGreaterThan(withoutCompanions.offlinePearls);
  });

  it('guards composeTankPhoto against 0x0 canvas and falls back for unknown frames', () => {
    const stamp = {
      wingName: 'Main Lagoon',
      themeName: 'Sunlit Lagoon',
      fishCount: 2,
      anglerLevel: 10,
      dateLabel: '2026-06-17'
    };
    const empty = { width: 0, height: 0 } as HTMLCanvasElement;
    expect(composeTankPhoto(empty, { frame: 'polaroid', showStamp: true }, stamp)).toBe(empty);

    const drawImage = vi.fn();
    const ctxStub = {
      drawImage,
      measureText: (text: string) => ({ width: text.length * 6 }),
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
      createRadialGradient: () => ({ addColorStop: vi.fn() }),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      textBaseline: 'middle',
      textAlign: 'left',
      font: '',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetY: 0
    };
    const outCanvas = { width: 0, height: 0, getContext: () => ctxStub };
    vi.stubGlobal('document', { createElement: () => outCanvas });
    const src = { width: 390, height: 600 } as HTMLCanvasElement;
    const composed = composeTankPhoto(src, { frame: 'unknown_frame' as PhotoFrameId, showStamp: false }, stamp);
    expect(composed.width).toBe(390);
    expect(composed.height).toBe(600);
    expect(drawImage).toHaveBeenCalledWith(src, 0, 0);
  });

  it('handles Arrange Mode pill hits, drag deadzone, grab offset, cancel, and cleanup', () => {
    const moved: Array<[string, number]> = [];
    const selected: Array<string | null> = [];
    const scene = new AquariumScene({
      onCollectPearl: vi.fn(),
      onSelectFish: vi.fn(),
      onPendingChanged: vi.fn(),
      onTryConsumeFood: () => false,
      onFishFed: vi.fn(),
      onDecorTapped: () => ({ triggered: false, effect: 'sparkle' }),
      onSelectDecor: (id) => selected.push(id),
      onMoveDecor: (id, x) => moved.push([id, x])
    });
    const s = freshSave();
    s.ownedDecor.push('kelp_left');
    s.activeDecor = ['kelp_left'];
    scene.resize(400, 800);
    scene.syncFish(s);
    scene.setArrangeMode(true);

    const anchorX = DECOR_MAP.kelp_left.defaultX * 400;
    const sandTop = 800 * 0.81;

    // 1. Grabbing inside the < ⋯ > pill selects and drags (does not deselect)
    scene.handlePointerDown(anchorX + 12, sandTop + 36);
    expect(selected.at(-1)).toBe('kelp_left');

    // 2. Small jitter (< 6px) must NOT call onMoveDecor
    scene.handlePointerMove(anchorX + 15, sandTop + 37);
    scene.handlePointerUp(anchorX + 15, sandTop + 37, s);
    expect(moved).toHaveLength(0);

    // 3. Drag preserves grab offset (offset = anchorX - (anchorX + 20) = -20)
    scene.handlePointerDown(anchorX + 20, sandTop - 20);
    scene.handlePointerMove(240, sandTop - 20);
    scene.handlePointerUp(240, sandTop - 20, s);
    expect(moved).toHaveLength(1);
    expect(moved[0][0]).toBe('kelp_left');
    expect(moved[0][1]).toBeCloseTo((240 - 20) / 400, 3);

    // 4. Cancel aborts drag without calling onMoveDecor
    scene.handlePointerDown(anchorX, sandTop - 20);
    scene.handlePointerMove(320, sandTop - 20);
    scene.handlePointerCancel();
    scene.handlePointerUp(320, sandTop - 20, s);
    expect(moved).toHaveLength(1);

    // 5. setArrangeMode(false) resets drag flags cleanly
    scene.handlePointerDown(anchorX, sandTop - 20);
    scene.setArrangeMode(false);
    expect((scene as unknown as { pointerDown: boolean; dragMoved: boolean }).pointerDown).toBe(false);
    expect((scene as unknown as { pointerDown: boolean; dragMoved: boolean }).dragMoved).toBe(false);
  });

  it('auto-collects only resting pearls via onCompanionCollectPearl with Hermit Crab', () => {
    const collect = vi.fn();
    const companionCollect = vi.fn();
    const pending = vi.fn();
    const scene = new AquariumScene({
      onCollectPearl: collect,
      onCompanionCollectPearl: companionCollect,
      onSelectFish: vi.fn(),
      onPendingChanged: pending,
      onTryConsumeFood: () => false,
      onFishFed: vi.fn(),
      onDecorTapped: () => ({ triggered: false, effect: 'sparkle' })
    });
    const s = freshSave();
    s.ownedCompanions = ['hermit_crab'];
    s.activeCompanions = ['hermit_crab'];
    scene.resize(400, 800);
    scene.syncFish(s);

    const internal = scene as unknown as {
      pearls: Array<{ x: number; y: number; vy: number; bobPhase: number; value: number; radius: number; life: number; golden: boolean }>;
      crabX: number;
      crabCollectTimer: number;
    };
    internal.crabX = 0.5;
    internal.crabCollectTimer = 0.01;
    // Fresh orb (life 0.5 < 2.2) should NOT be auto-collected yet
    internal.pearls.push({ x: 200, y: 630, vy: 0, bobPhase: 0, value: 9, radius: 11, life: 0.5, golden: false });
    scene.update(0.05, s);
    expect(companionCollect).not.toHaveBeenCalled();
    expect(collect).not.toHaveBeenCalled();

    // Resting orb (life >= 2.2) should be auto-collected once via onCompanionCollectPearl
    internal.pearls[0].life = 2.5;
    internal.crabCollectTimer = 0.01;
    scene.update(0.05, s);
    expect(companionCollect).toHaveBeenCalledTimes(1);
    expect(companionCollect).toHaveBeenCalledWith(9);
    expect(collect).not.toHaveBeenCalled();
    expect(scene.getPendingPearls()).toBe(0);
    expect(pending).toHaveBeenLastCalledWith(0);
  });
});
