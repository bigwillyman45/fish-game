import { SPECIES, getZoneSpecies } from '../data/catalog';
import { createDefaultSave } from '../storage';
import type { DiveCatchItem, DiveResult, SaveState, ZoneId } from '../types';

export function freshSave(): SaveState {
  return createDefaultSave();
}

export function discoverAll(save: SaveState, zone?: ZoneId): void {
  const list = zone ? getZoneSpecies(zone) : SPECIES;
  for (const s of list) save.discoveries[s.id] = { count: 1, bestSize: 1, firstCaughtAt: 1 };
}

export function catchOf(speciesId: string): DiveCatchItem {
  return { speciesId, sizeFactor: 1, isNew: false, xpEarned: 10, addedToTank: false, stored: false };
}

export function makeResult(over: Partial<DiveResult> = {}): DiveResult {
  return {
    zoneId: 'shallow',
    maxDepth: 10,
    maxLineDepth: 14,
    pearlsCollected: 0,
    bonusPearls: 0,
    xpGained: 0,
    catches: [],
    snapped: false,
    reachedBottom: false,
    shieldBlocksUsed: 0,
    junkCatches: [],
    snappedWithMythic: false,
    ...over
  };
}

export function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k: string) => (data.has(k) ? (data.get(k) as string) : null),
    key: (i: number) => Array.from(data.keys())[i] ?? null,
    removeItem: (k: string) => {
      data.delete(k);
    },
    setItem: (k: string, v: string) => {
      data.set(k, String(v));
    }
  };
}
