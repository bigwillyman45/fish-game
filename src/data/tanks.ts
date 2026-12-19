import {
  DECOR_MAP,
  HUNGRY_THRESHOLD,
  SPECIES_MAP,
  getBondPearlMultiplier,
  getCollectionPearlMultiplier,
  getDecorPearlMultiplier,
  getPlayerLevelPearlBonus,
  getTankCapacity
} from './catalog';
import { fishPearlBonus } from './hatchery';
import { getMuseumTankBonusPct } from './ocean';
import { getCompanionPearlMultiplier } from './companions';
import { isFishOnExpedition } from './expeditions';
import type { DecorPlacement, FishInstance, SaveState, TankId, TankWingState } from '../types';

// ---------------------------------------------------------------------------
// Aquarium Wings (Drop 5)
//
// STRICT INVARIANT: the active wing's state always lives in
// save.tankFish / save.activeTheme / save.activeDecor / save.decorLayout.
// save.tankWings only ever holds archived state for INACTIVE unlocked wings
// and must never contain save.activeTankId.
// ---------------------------------------------------------------------------

export interface TankDef {
  id: TankId;
  name: string;
  shortName: string;
  cost: number;
  requiredLevel: number;
  defaultTheme: string;
  accentColor: string;
  description: string;
}

export const TANKS: TankDef[] = [
  {
    id: 'main',
    name: 'Main Lagoon',
    shortName: 'Lagoon',
    cost: 0,
    requiredLevel: 1,
    defaultTheme: 'lagoon',
    accentColor: '#55e6e0',
    description: 'Your original sunlit aquarium gallery.'
  },
  {
    id: 'sanctuary',
    name: 'Coral Sanctuary',
    shortName: 'Sanctuary',
    cost: 900,
    requiredLevel: 12,
    defaultTheme: 'sunset',
    accentColor: '#ff9a76',
    description: 'A second full-capacity wing for curating a reef or kelp biome.'
  },
  {
    id: 'gallery',
    name: 'Abyssal Gallery',
    shortName: 'Gallery',
    cost: 2400,
    requiredLevel: 28,
    defaultTheme: 'midnight',
    accentColor: '#9b8aff',
    description: 'A third full-capacity wing suited for deep trench and caldera showcases.'
  }
];

export const TANK_MAP: Record<TankId, TankDef> = Object.fromEntries(
  TANKS.map((t) => [t.id, t])
) as Record<TankId, TankDef>;

export function isTankId(v: unknown): v is TankId {
  return typeof v === 'string' && Object.hasOwn(TANK_MAP, v);
}

/** Owned default theme for a wing, falling back to lagoon when unowned. */
function resolveWingTheme(def: TankDef, ownedThemes: string[]): string {
  return ownedThemes.includes(def.defaultTheme) ? def.defaultTheme : 'lagoon';
}

// ---------------------------------------------------------------------------
// Decor Arrange Mode (horizontal placement + mirror flip)
// ---------------------------------------------------------------------------

export const DECOR_X_MIN = 0.08;
export const DECOR_X_MAX = 0.92;

/** Clamp a normalized horizontal decor position to [0.08, 0.92], rounded to 3 decimals. */
export function clampDecorX(x: number): number {
  if (typeof x !== 'number' || !Number.isFinite(x)) return 0.5;
  const clamped = Math.max(DECOR_X_MIN, Math.min(DECOR_X_MAX, x));
  return Math.round(clamped * 1000) / 1000;
}

/** Effective placement of a decor item: custom override when valid, else catalog default. */
export function getDecorPlacement(
  decorId: string,
  layout: Record<string, DecorPlacement> | undefined
): { x: number; flipped: boolean } {
  const raw = layout && typeof layout === 'object' ? layout[decorId] : undefined;
  const rawX = raw?.x;
  const x =
    typeof rawX === 'number' && Number.isFinite(rawX)
      ? clampDecorX(rawX)
      : DECOR_MAP[decorId]?.defaultX ?? 0.5;
  return { x, flipped: raw?.flipped === true };
}

function isPlacedDecor(save: SaveState, decorId: string): boolean {
  return Object.hasOwn(DECOR_MAP, decorId) && Array.isArray(save.activeDecor) && save.activeDecor.includes(decorId);
}

/** Move a placed decor item horizontally in the active wing. Returns false when not placed. */
export function setDecorPosition(save: SaveState, decorId: string, x: number): boolean {
  if (!isPlacedDecor(save, decorId)) return false;
  if (!save.decorLayout || typeof save.decorLayout !== 'object') save.decorLayout = {};
  const flipped = save.decorLayout[decorId]?.flipped === true;
  const nextX = clampDecorX(x);
  save.decorLayout[decorId] = flipped ? { x: nextX, flipped: true } : { x: nextX };
  save.stats.decorArranged = (save.stats.decorArranged ?? 0) + 1;
  return true;
}

/** Mirror-flip a placed decor item in the active wing. Returns false when not placed. */
export function flipDecor(save: SaveState, decorId: string): boolean {
  if (!isPlacedDecor(save, decorId)) return false;
  if (!save.decorLayout || typeof save.decorLayout !== 'object') save.decorLayout = {};
  const cur = getDecorPlacement(decorId, save.decorLayout);
  const nextFlipped = !cur.flipped;
  save.decorLayout[decorId] = nextFlipped ? { x: cur.x, flipped: true } : { x: cur.x };
  save.stats.decorArranged = (save.stats.decorArranged ?? 0) + 1;
  return true;
}

/** Clear all custom decor placements in the active wing. Returns false when already empty. */
export function resetDecorLayout(save: SaveState): boolean {
  if (!save.decorLayout || Object.keys(save.decorLayout).length === 0) return false;
  save.decorLayout = {};
  return true;
}

// ---------------------------------------------------------------------------
// Wing state helpers
// ---------------------------------------------------------------------------

/** Snapshot of a wing's state without mutating the save. Null when the wing doesn't exist. */
export function getTankWingSnapshot(save: SaveState, tankId: TankId): TankWingState | null {
  if (!isTankId(tankId)) return null;
  if (tankId === save.activeTankId) {
    return {
      fish: [...(save.tankFish ?? [])],
      activeTheme: save.activeTheme,
      activeDecor: [...(save.activeDecor ?? [])],
      decorLayout: { ...(save.decorLayout ?? {}) }
    };
  }
  if (!(save.unlockedTanks ?? []).includes(tankId)) return null;
  const wing = save.tankWings?.[tankId];
  if (!wing) return null;
  return {
    fish: [...(wing.fish ?? [])],
    activeTheme: wing.activeTheme,
    activeDecor: [...(wing.activeDecor ?? [])],
    decorLayout: { ...(wing.decorLayout ?? {}) }
  };
}

/** Every swimming fish across the active wing and all inactive unlocked wings. Excludes storedFish. */
export function getAllTankFish(save: SaveState): FishInstance[] {
  const out: FishInstance[] = [...(save.tankFish ?? [])];
  const wings = save.tankWings;
  if (!wings) return out;
  const unlocked = save.unlockedTanks ?? [];
  for (const def of TANKS) {
    const tid = def.id;
    if (tid === save.activeTankId || !unlocked.includes(tid)) continue;
    const wing = wings[tid];
    if (wing?.fish) out.push(...wing.fish);
  }
  return out;
}

/** Every fish the player owns: swimming fish in all wings plus stored fish. */
export function getAllOwnedFish(save: SaveState): FishInstance[] {
  return [...getAllTankFish(save), ...(save.storedFish ?? [])];
}

/**
 * Remove a fish by uid from wherever it lives (active wing, any inactive wing,
 * or storage) and return it. Null when no fish has that uid.
 */
export function removeFishFromAllLocations(save: SaveState, uid: string): FishInstance | null {
  const activeIdx = Array.isArray(save.tankFish) ? save.tankFish.findIndex((f) => f.uid === uid) : -1;
  if (activeIdx >= 0) {
    const [fish] = save.tankFish.splice(activeIdx, 1);
    return fish;
  }
  const wings = save.tankWings;
  if (wings) {
    for (const def of TANKS) {
      const tid = def.id;
      if (tid === save.activeTankId) continue;
      const wing = wings[tid];
      if (!wing || !Array.isArray(wing.fish)) continue;
      const idx = wing.fish.findIndex((f) => f.uid === uid);
      if (idx >= 0) {
        const [fish] = wing.fish.splice(idx, 1);
        return fish;
      }
    }
  }
  if (Array.isArray(save.storedFish)) {
    const storedIdx = save.storedFish.findIndex((f) => f.uid === uid);
    if (storedIdx >= 0) {
      const [fish] = save.storedFish.splice(storedIdx, 1);
      return fish;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Wing unlock / switch / fish transfer
// ---------------------------------------------------------------------------

/** Buy and unlock a new aquarium wing. Returns its def, or null when locked/unaffordable/owned. */
export function unlockTankWing(save: SaveState, tankId: TankId): TankDef | null {
  if (!isTankId(tankId)) return null;
  const def = TANK_MAP[tankId];
  if (!def) return null;
  if (!Array.isArray(save.unlockedTanks)) save.unlockedTanks = ['main'];
  const unlocked = save.unlockedTanks;
  if (unlocked.includes(tankId)) return null;
  if (save.level < def.requiredLevel || save.pearls < def.cost) return null;
  save.pearls -= def.cost;
  unlocked.push(tankId);
  if (tankId === save.activeTankId) {
    // Active wing state stays in the top-level save fields, never in tankWings.
    if (save.tankWings) delete save.tankWings[tankId];
  } else {
    if (!save.tankWings || typeof save.tankWings !== 'object') save.tankWings = {};
    save.tankWings[tankId] = {
      fish: [],
      activeTheme: resolveWingTheme(def, save.ownedThemes ?? []),
      activeDecor: [],
      decorLayout: {}
    };
  }
  return def;
}

/**
 * Archive the currently active wing and restore another unlocked wing as active.
 * Returns false when the target is unknown, locked, or already active.
 */
export function switchTankWing(save: SaveState, targetId: TankId): boolean {
  if (!isTankId(targetId)) return false;
  if (targetId === save.activeTankId) return false;
  const unlocked = save.unlockedTanks ?? [];
  if (!unlocked.includes(targetId)) return false;

  const ownedThemes = save.ownedThemes ?? [];
  const ownedDecor = save.ownedDecor ?? [];
  const prevTankId = save.activeTankId;
  if (!save.tankWings || typeof save.tankWings !== 'object') save.tankWings = {};

  const target = save.tankWings[targetId];

  // Archive the outgoing active wing under its own id (it is now inactive).
  save.tankWings[prevTankId] = {
    fish: save.tankFish ?? [],
    activeTheme: ownedThemes.includes(save.activeTheme) ? save.activeTheme : 'lagoon',
    activeDecor: (save.activeDecor ?? []).filter((id) => !!DECOR_MAP[id] && ownedDecor.includes(id)),
    decorLayout: { ...(save.decorLayout ?? {}) }
  };

  // Restore the incoming wing into the active save fields.
  const def = TANK_MAP[targetId];
  const nextThemeRaw = target?.activeTheme;
  const nextTheme =
    typeof nextThemeRaw === 'string' && ownedThemes.includes(nextThemeRaw)
      ? nextThemeRaw
      : def
        ? resolveWingTheme(def, ownedThemes)
        : 'lagoon';

  save.tankFish = target?.fish ?? [];
  save.activeTheme = nextTheme;
  save.activeDecor = (target?.activeDecor ?? []).filter((id) => !!DECOR_MAP[id] && ownedDecor.includes(id));
  save.decorLayout =
    target?.decorLayout && typeof target.decorLayout === 'object' ? { ...target.decorLayout } : {};
  save.activeTankId = targetId;
  delete save.tankWings[targetId];
  return true;
}

/** Move a fish between wings (or from storage into a wing), respecting wing capacity. */
export function moveFishBetweenWings(save: SaveState, uid: string, targetTankId: TankId): boolean {
  if (isFishOnExpedition(save, uid)) return false;
  if (!isTankId(targetTankId)) return false;
  const unlocked = save.unlockedTanks ?? [];
  if (!unlocked.includes(targetTankId)) return false;
  const def = TANK_MAP[targetTankId];
  if (!def) return false;

  let targetFish: FishInstance[];
  if (targetTankId === save.activeTankId) {
    targetFish = save.tankFish;
  } else {
    if (!save.tankWings || typeof save.tankWings !== 'object') save.tankWings = {};
    let wing = save.tankWings[targetTankId];
    if (!wing) {
      wing = {
        fish: [],
        activeTheme: resolveWingTheme(def, save.ownedThemes ?? []),
        activeDecor: [],
        decorLayout: {}
      };
      save.tankWings[targetTankId] = wing;
    }
    targetFish = wing.fish;
  }

  // Already in the target wing.
  if (targetFish.some((f) => f.uid === uid)) return false;
  if (targetFish.length >= getTankCapacity(save.upgrades.capacity)) return false;

  const fish = removeFishFromAllLocations(save, uid);
  if (!fish) return false;
  targetFish.push(fish);
  return true;
}

// ---------------------------------------------------------------------------
// Pearl rate helpers for wings
// ---------------------------------------------------------------------------

/** Unrounded base pearl rate for one wing's fish, before any multipliers. */
export function calculateSingleWingBasePearlRate(fishList: FishInstance[], save: SaveState): number {
  let base = 0;
  for (const fish of fishList) {
    const sp = SPECIES_MAP[fish.speciesId];
    if (!sp) continue;
    // Hungry fish (<35) produce only 25% of their pearls!
    const hungerMult = fish.hunger >= HUNGRY_THRESHOLD ? 1 : 0.25;
    base +=
      sp.pearlRate *
      (0.85 + 0.22 * fish.sizeFactor) *
      hungerMult *
      getBondPearlMultiplier(fish) *
      fishPearlBonus(save, fish);
  }
  return base;
}

/**
 * Pearl rate contributed by all inactive unlocked wings (decor applied per wing,
 * then level / collection / museum / companion multipliers), rounded to 1 decimal.
 */
export function calculateInactiveWingsPearlRate(save: SaveState): number {
  const unlocked = save.unlockedTanks ?? [];
  const wings = save.tankWings;
  let base = 0;
  if (wings) {
    for (const def of TANKS) {
      const tid = def.id;
      if (tid === save.activeTankId || !unlocked.includes(tid)) continue;
      const wing = wings[tid];
      if (!wing) continue;
      base +=
        calculateSingleWingBasePearlRate(wing.fish ?? [], save) *
        getDecorPearlMultiplier(wing.activeDecor ?? []);
    }
  }
  const lvlMult = getPlayerLevelPearlBonus(save.level);
  const collectionMult = getCollectionPearlMultiplier(save.discoveries);
  const museumMult = 1 + getMuseumTankBonusPct(save.museumClaimed) / 100;
  const companionMult = getCompanionPearlMultiplier(save.activeCompanions);
  return Math.round(base * lvlMult * collectionMult * museumMult * companionMult * 10) / 10;
}
