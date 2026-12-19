import {
  SPECIES_MAP,
  DECOR_ITEMS,
  MAX_PLAYER_LEVEL,
  getDecorPearlMultiplier,
  getMaxStamina,
  getPlayerLevelPearlBonus,
  getXpForNextLevel
} from './data/catalog';
import { createDailyState, createDerbyState, emptyLureInventory } from './data/fishing';
import type { FishInstance, SaveState } from './types';

const SAVE_KEY = 'tideglass_save_v3';
const SAVE_VERSION = 4;

let uidCounter = 1;
export function createUid(prefix = 'fish'): string {
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function createFishInstance(speciesId: string, sizeFactor?: number): FishInstance {
  const sf = sizeFactor ?? 0.86 + Math.random() * 0.36;
  return {
    uid: createUid('f'),
    speciesId,
    sizeFactor: Math.round(sf * 100) / 100,
    caughtAt: Date.now(),
    hunger: 72,
    xp: 0
  };
}

export function createDefaultSave(): SaveState {
  const now = Date.now();
  // Classic WoW Level 1 Gutter Start: 1 tiny common fish, scarce worms/food/stamina, barely any pearls!
  const starter1 = createFishInstance('tangerine_clown', 0.92);
  starter1.hunger = 65;
  const starterDecor = DECOR_ITEMS.filter((d) => d.cost === 0).map((d) => d.id);

  return {
    version: SAVE_VERSION,
    pearls: 10,
    totalPearlsEarned: 10,
    level: 1,
    xp: 0,
    bait: 4,
    food: 4,
    stamina: 3,
    lastStaminaRegenAt: now,
    lastForageAt: 0,
    tankFish: [starter1],
    storedFish: [],
    ownedDecor: [...starterDecor],
    activeDecor: [...starterDecor],
    ownedThemes: ['lagoon'],
    activeTheme: 'lagoon',
    unlockedZones: ['shallow'],
    discoveries: {
      tangerine_clown: { count: 1, bestSize: starter1.sizeFactor, firstCaughtAt: now }
    },
    upgrades: {
      line: 0,
      hook: 0,
      weight: 0,
      capacity: 0,
      stamina: 0
    },
    divesCompleted: 0,
    divesLost: 0,
    muted: false,
    lastSavedAt: now,
    anglerSkill: 1,
    skillRank: 0,
    lures: emptyLureInventory(),
    selectedLure: null,
    ownedBobbers: ['plain'],
    equippedBobber: 'plain',
    namedRares: {},
    junkCaught: {},
    achievements: {},
    equippedTitle: null,
    stats: {
      fishLanded: 0,
      junkLanded: 0,
      divePearls: 0,
      mythicsLanded: 0,
      snapsWithMythic: 0
    },
    daily: createDailyState(),
    derby: createDerbyState()
  };
}

export function grantPlayerXp(
  save: SaveState,
  amount: number
): { leveledUpFrom: number | null; leveledUpTo: number | null } {
  if (amount <= 0 || save.level >= MAX_PLAYER_LEVEL) {
    return { leveledUpFrom: null, leveledUpTo: null };
  }
  const startLvl = save.level;
  save.xp += Math.round(amount);
  while (save.level < MAX_PLAYER_LEVEL) {
    const needed = getXpForNextLevel(save.level);
    if (save.xp >= needed) {
      save.xp -= needed;
      save.level += 1;
      // Reward full stamina refresh on ding — classic WoW feel!
      save.stamina = getMaxStamina(save.upgrades.stamina);
    } else {
      break;
    }
  }
  if (save.level > startLvl) {
    return { leveledUpFrom: startLvl, leveledUpTo: save.level };
  }
  return { leveledUpFrom: null, leveledUpTo: null };
}

export function calculateTankPearlRate(save: SaveState): number {
  let base = 0;
  for (const fish of save.tankFish) {
    const sp = SPECIES_MAP[fish.speciesId];
    if (sp) {
      // Hungry fish (<35) produce only 25% of their pearls!
      const hungerMult = fish.hunger >= 35 ? 1 : 0.25;
      base += sp.pearlRate * (0.85 + 0.22 * fish.sizeFactor) * hungerMult;
    }
  }
  const decorMult = getDecorPearlMultiplier(save.activeDecor);
  const lvlMult = getPlayerLevelPearlBonus(save.level);
  return Math.round(base * decorMult * lvlMult * 10) / 10;
}

export function loadSave(): { state: SaveState; offlinePearls: number; offlineMinutes: number } {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) {
      return { state: createDefaultSave(), offlinePearls: 0, offlineMinutes: 0 };
    }
    const parsed = JSON.parse(raw) as Partial<SaveState>;
    const defaults = createDefaultSave();

    const merged: SaveState = {
      ...defaults,
      ...parsed,
      version: SAVE_VERSION,
      upgrades: { ...defaults.upgrades, ...(parsed.upgrades ?? {}) },
      discoveries: parsed.discoveries ?? defaults.discoveries,
      tankFish: Array.isArray(parsed.tankFish) ? parsed.tankFish : defaults.tankFish,
      storedFish: Array.isArray(parsed.storedFish) ? parsed.storedFish : [],
      ownedDecor: Array.isArray(parsed.ownedDecor) ? parsed.ownedDecor : defaults.ownedDecor,
      activeDecor: Array.isArray(parsed.activeDecor) ? parsed.activeDecor : defaults.activeDecor,
      ownedThemes: Array.isArray(parsed.ownedThemes) ? parsed.ownedThemes : defaults.ownedThemes,
      unlockedZones: Array.isArray(parsed.unlockedZones)
        ? parsed.unlockedZones
        : defaults.unlockedZones
    };

    merged.tankFish = merged.tankFish
      .filter((f) => !!SPECIES_MAP[f.speciesId])
      .map((f) => ({ ...f, hunger: typeof f.hunger === 'number' ? f.hunger : 60 }));
    merged.storedFish = merged.storedFish
      .filter((f) => !!SPECIES_MAP[f.speciesId])
      .map((f) => ({ ...f, hunger: typeof f.hunger === 'number' ? f.hunger : 60 }));

    const now = Date.now();
    const elapsedMs = Math.max(0, now - (merged.lastSavedAt || now));
    const cappedMinutes = Math.min(240, elapsedMs / 60000);
    let offlinePearls = 0;
    if (cappedMinutes >= 3) {
      const rate = calculateTankPearlRate(merged);
      offlinePearls = Math.floor(rate * cappedMinutes * 0.45);
      // Slight hunger drain while away
      for (const f of merged.tankFish) {
        f.hunger = Math.max(12, f.hunger - Math.floor(cappedMinutes * 0.6));
      }
    }

    merged.lastSavedAt = now;
    return { state: merged, offlinePearls, offlineMinutes: Math.floor(cappedMinutes) };
  } catch {
    return { state: createDefaultSave(), offlinePearls: 0, offlineMinutes: 0 };
  }
}

export function persistSave(state: SaveState): void {
  try {
    state.lastSavedAt = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch {
    // Ignore
  }
}

export function clearSave(): SaveState {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // Ignore
  }
  const fresh = createDefaultSave();
  persistSave(fresh);
  return fresh;
}
