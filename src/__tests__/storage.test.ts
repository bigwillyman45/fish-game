import { afterEach, describe, expect, it, vi } from 'vitest';
import { BACKUP_KEY_PREFIX, SAVE_KEY, calculateTankPearlRate, createDefaultSave, loadSave, migrateSave, persistSave } from '../storage';
import { discoverAll, memoryStorage } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('migrateSave', () => {
  it('repairs malformed hatchery fields and restores daily visitor data', () => {
    const s = migrateSave({
      tankFish: [{ uid: 'a', speciesId: 'tangerine_clown', morph: 'bogus', lastBredAt: -1 }],
      morphsDiscovered: { tangerine_clown: ['neon', 'neon', 'foo'], bogus: ['pastel'] },
      visitor: { dateKey: 'yesterday', claimed: true, rewardPearls: 999 },
      postcards: { marina: 2, pell: -3, bogus: 99 }, breeding: { readyAt: 0 }
    });
    expect(s.morphsDiscovered).toEqual({ tangerine_clown: ['neon', 'normal'] });
    expect(s.tankFish[0].morph).toBeUndefined();
    expect(s.tankFish[0].lastBredAt).toBe(0);
    expect(s.breeding).toBeNull();
    expect(s.visitor?.claimed).toBe(false);
    expect(s.postcards).toEqual({ marina: 2 });
    expect(s.stats).toMatchObject({ eggsHatched: 0, visitorTips: 0, fishDonated: 0 });
  });

  it('preserves a ready egg without parents and same-day claim across reload', () => {
    const s = createDefaultSave();
    s.visitor!.claimed = true;
    s.breeding = { parentA: 'gone', parentB: 'sold', startedAt: 1, readyAt: 0,
      babySpeciesId: 'tangerine_clown', babySize: 1.2, babyMorph: 'golden' };
    const loaded = migrateSave(JSON.parse(JSON.stringify(s)));
    expect(loaded.breeding).toEqual(s.breeding);
    expect(loaded.visitor?.claimed).toBe(true);
  });

  const NOW = new Date(2026, 5, 17, 12).getTime();

  it('upgrades an old v3 save and keeps its progress', () => {
    const old = {
      version: 3,
      pearls: 250,
      level: 9,
      xp: 12,
      unlockedZones: ['shallow', 'kelp'],
      tankFish: [{ uid: 'a', speciesId: 'tangerine_clown', sizeFactor: 1, caughtAt: 5, hunger: 50, xp: 3 }]
    };
    const s = migrateSave(old, NOW);
    expect(s.version).toBe(4);
    expect(s.pearls).toBe(250);
    expect(s.level).toBe(9);
    expect(s.tankFish[0].xp).toBe(3);
    expect(s.anglerSkill).toBe(76);
    expect(s.skillRank).toBe(1);
    expect(s.ownedBobbers).toEqual(['plain']);
    expect(s.daily.dateKey).toBe('2026-06-17');
    expect(s.derby.weekKey).toBe('2026-06-15');
  });

  it('seeds skill from the deepest unlocked zone', () => {
    const seed = (zones: string[]) => migrateSave({ unlockedZones: zones }, NOW);
    expect(seed(['shallow']).anglerSkill).toBe(1);
    expect(seed(['shallow', 'kelp']).anglerSkill).toBe(76);
    expect(seed(['shallow', 'kelp', 'shipwreck']).anglerSkill).toBe(151);
    const trench = seed(['shallow', 'kelp', 'shipwreck', 'trench']);
    expect(trench.anglerSkill).toBe(226);
    expect(trench.skillRank).toBe(3);
  });

  it('never leaves rank below what the skill requires', () => {
    const s = migrateSave({ anglerSkill: 200, skillRank: 0 }, NOW);
    expect(s.anglerSkill).toBe(200);
    expect(s.skillRank).toBe(2);
  });

  it('fills missing fish fields and drops unknown species', () => {
    const s = migrateSave(
      {
        tankFish: [{ speciesId: 'lagoon_tang' }, { speciesId: 'not_a_fish', uid: 'x' }],
        storedFish: [{ uid: 's1', speciesId: 'cloud_puffer', hunger: 'bad', nickname: '  Bubbles the Brave Indeed  ' }]
      },
      NOW
    );
    expect(s.tankFish).toHaveLength(1);
    const f = s.tankFish[0];
    expect(f.uid).toBeTruthy();
    expect(f.hunger).toBe(60);
    expect(f.xp).toBe(0);
    expect(f.sizeFactor).toBe(1);
    expect(s.storedFish[0].hunger).toBe(60);
    expect(s.storedFish[0].nickname).toBe('Bubbles the Brav');
  });

  it('defaults and sanitises customization fields', () => {
    const fresh = migrateSave({ tankFish: [{ uid: 'a', speciesId: 'tangerine_clown' }] }, NOW);
    expect(fresh.ownedDyes).toEqual(['natural']);
    expect(fresh.ownedAccessories).toEqual(['none']);
    expect(fresh.tankFish[0].dyeId).toBeUndefined();
    expect(fresh.tankFish[0].accessoryId).toBeUndefined();

    const s = migrateSave(
      {
        ownedDyes: ['sunset', 'bogus', 'sunset', 7],
        ownedAccessories: ['bandana', 'nope', 'bandana'],
        tankFish: [
          { uid: 'a', speciesId: 'tangerine_clown', dyeId: 'sunset', accessoryId: 'bandana' },
          { uid: 'b', speciesId: 'tangerine_clown', dyeId: 'bogus', accessoryId: 42 },
          { uid: 'c', speciesId: 'tangerine_clown', dyeId: 'natural', accessoryId: 'none' }
        ]
      },
      NOW
    );
    expect(s.ownedDyes).toEqual(['natural', 'sunset']);
    expect(s.ownedAccessories).toEqual(['none', 'bandana']);
    expect(s.tankFish[0]).toMatchObject({ dyeId: 'sunset', accessoryId: 'bandana' });
    expect(s.tankFish[1].dyeId).toBeUndefined();
    expect(s.tankFish[1].accessoryId).toBeUndefined();
    expect('dyeId' in s.tankFish[2]).toBe(false);
    expect('accessoryId' in s.tankFish[2]).toBe(false);
  });

  it('sanitizes NaN numbers, invalid ids and out of range values', () => {
    const s = migrateSave(
      {
        pearls: Number.NaN,
        level: 999,
        bait: -4,
        food: 9999,
        upgrades: { line: 99, hook: 'x' },
        unlockedZones: ['kelp', 'moon'],
        ownedDecor: ['kelp_left', 'nope'],
        activeDecor: ['kelp_left', 'driftwood_arch'],
        ownedThemes: ['bogus'],
        activeTheme: 'bogus',
        lures: { glimmer: 3, siren: -2, fake: 5 },
        selectedLure: 'siren',
        ownedBobbers: ['lantern', 'fake'],
        equippedBobber: 'champion',
        namedRares: { old_barnaby: { count: 2, firstAt: 9 }, nope: { count: 1 } },
        junkCaught: { rusty_boot: 2, nope: 4 },
        achievements: { first_catch: 77, nope: 1 },
        equippedTitle: 'old_salt',
        stats: { fishLanded: Number.NaN, junkLanded: 4 }
      },
      NOW
    );
    expect(s.pearls).toBe(10);
    expect(s.level).toBe(60);
    expect(s.bait).toBe(0);
    expect(s.food).toBe(30);
    expect(s.upgrades.line).toBeLessThanOrEqual(11);
    expect(s.upgrades.hook).toBe(0);
    expect(s.unlockedZones).toEqual(['shallow', 'kelp']);
    expect(s.ownedDecor).toEqual(['kelp_left']);
    expect(s.activeDecor).toEqual(['kelp_left']);
    expect(s.ownedThemes).toEqual(['lagoon']);
    expect(s.activeTheme).toBe('lagoon');
    expect(s.lures).toEqual({ glimmer: 3, siren: 0, deep: 0, pearl: 0, leviathan_bait: 0, feast_chum: 0 });
    expect(s.selectedLure).toBeNull();
    expect(s.ownedBobbers).toEqual(['plain', 'lantern']);
    expect(s.equippedBobber).toBe('plain');
    expect(Object.keys(s.namedRares)).toEqual(['old_barnaby']);
    expect(s.junkCaught).toEqual({ rusty_boot: 2 });
    expect(s.achievements).toEqual({ first_catch: 77 });
    expect(s.equippedTitle).toBeNull();
    expect(s.stats.fishLanded).toBe(0);
    expect(s.stats.junkLanded).toBe(4);
  });

  it('resets a stale derby week but keeps the best score', () => {
    const s = migrateSave(
      { derby: { weekKey: '2020-01-06', active: true, castsUsed: 4, score: 99, bestScore: 321, rewardTier: 2, rewarded: false } },
      NOW
    );
    expect(s.derby.weekKey).toBe('2026-06-15');
    expect(s.derby.active).toBe(false);
    expect(s.derby.bestScore).toBe(321);
    expect(s.derby.score).toBe(0);
  });

  it('throws for non-object payloads', () => {
    expect(() => migrateSave(null)).toThrow();
    expect(() => migrateSave('hello')).toThrow();
    expect(() => migrateSave([1, 2])).toThrow();
  });

  it('round-trips a fresh v4 save', () => {
    const fresh = createDefaultSave();
    const again = migrateSave(JSON.parse(JSON.stringify(fresh)), fresh.lastSavedAt);
    expect(again).toEqual(fresh);
  });
});

describe('loadSave', () => {
  it('backs up unreadable JSON and returns defaults', () => {
    const store = memoryStorage({ [SAVE_KEY]: '{not json' });
    vi.stubGlobal('localStorage', store);
    const res = loadSave();
    expect(res.backupKey).toBeDefined();
    expect(res.backupKey?.startsWith(BACKUP_KEY_PREFIX)).toBe(true);
    expect(store.getItem(res.backupKey as string)).toBe('{not json');
    expect(res.state.version).toBe(4);
    expect(res.state.tankFish[0].hunger).toBe(90);
  });

  it('backs up non-object payloads', () => {
    const store = memoryStorage({ [SAVE_KEY]: '42' });
    vi.stubGlobal('localStorage', store);
    expect(loadSave().backupKey).toBeDefined();
  });

  it('returns defaults without backup when nothing is stored', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    const res = loadSave();
    expect(res.backupKey).toBeUndefined();
    expect(res.offlinePearls).toBe(0);
  });

  it('loads a persisted save and applies offline pearls and capped hunger drain', () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    const save = createDefaultSave();
    save.tankFish[0].hunger = 100;
    persistSave(save);
    const raw = JSON.parse(store.getItem(SAVE_KEY) as string);
    raw.lastSavedAt = Date.now() - 10 * 60 * 60 * 1000; // 10h away, capped at 240 min
    store.setItem(SAVE_KEY, JSON.stringify(raw));
    const res = loadSave();
    expect(res.backupKey).toBeUndefined();
    expect(res.offlineMinutes).toBe(240);
    expect(res.offlinePearls).toBeGreaterThan(0);
    expect(res.state.tankFish[0].hunger).toBeCloseTo(52, 0);
  });
});

describe('calculateTankPearlRate', () => {
  it('applies bond and collection multipliers', () => {
    const base = createDefaultSave();
    const baseRate = calculateTankPearlRate(base);
    const bonded = createDefaultSave();
    bonded.tankFish = base.tankFish.map((f) => ({ ...f, xp: 240 })); // Soulmate +28%
    expect(calculateTankPearlRate(bonded)).toBeCloseTo(baseRate * 1.28, 0);
    const collected = createDefaultSave();
    collected.tankFish = base.tankFish;
    discoverAll(collected, 'shallow'); // +5%
    expect(calculateTankPearlRate(collected)).toBeCloseTo(baseRate * 1.05, 0);
  });
});
