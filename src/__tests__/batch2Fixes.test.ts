import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_BAIT_STOCK, SUPPLY_MAP } from '../data/catalog';
import { consumeTideBlessing } from '../data/ecosystem';
import {
  clearPendingCast,
  refundInterruptedCast,
  beginPendingCast
} from '../gameLogic';
import { SAVE_KEY, loadAndPersistIfNew, loadSave, migrateSave } from '../storage';
import { TOAST_SPACING_MS, ToastQueue, getBossStatusText, getDivePhaseLabel } from '../ui/uiState';
import type { LureId, PendingCastSpend, SaveState } from '../types';
import { freshSave, memoryStorage } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// O-1: queued player messages
// ---------------------------------------------------------------------------

describe('ToastQueue (O-1: main message is never overwritten by a same-tick follow-up)', () => {
  it('fires an idle queue immediately and spaces follow-ups by TOAST_SPACING_MS', () => {
    expect(TOAST_SPACING_MS).toBe(1900);
    const q = new ToastQueue();
    expect(q.schedule('You learned Journeyman Angling!', 1000)).toEqual({
      message: 'You learned Journeyman Angling!',
      delayMs: 0
    });
    expect(q.schedule('Achievement: Journeyman Angler! +30 pearls', 1000)).toEqual({
      message: 'Achievement: Journeyman Angler! +30 pearls',
      delayMs: 1900
    });
    expect(q.schedule('Third', 1000).delayMs).toBe(3800);
  });

  it('fires immediately again once the queue has caught up, and waits when called early', () => {
    const q = new ToastQueue();
    q.schedule('a', 1000);
    q.schedule('b', 1000); // at 2900, nextAt 4800
    q.schedule('c', 1000); // at 4800, nextAt 6700
    expect(q.schedule('d', 6700).delayMs).toBe(0); // idle again -> timely (nextAt 8600)
    expect(q.schedule('e', 5000).delayMs).toBe(3600); // called early -> slot 8600, nextAt 10500
    expect(q.schedule('f', 10500).delayMs).toBe(0); // idle again
  });

  it('reset() clears any backlog', () => {
    const q = new ToastQueue();
    q.schedule('a', 1000);
    q.schedule('b', 1000);
    q.reset();
    expect(q.schedule('fresh tank started!', 1500).delayMs).toBe(0);
  });

  it('supports a zero spacing override without breaking FIFO', () => {
    const q = new ToastQueue();
    expect(q.schedule('a', 10, 0).delayMs).toBe(0);
    expect(q.schedule('b', 10, 0).delayMs).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// O-2: brand-new profile is persisted immediately
// ---------------------------------------------------------------------------

describe('fresh profile persistence (O-2)', () => {
  it('loadSave stays a pure read and flags freshProfile only when no save existed', () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    const res = loadSave();
    expect(res.freshProfile).toBe(true);
    expect(store.getItem(SAVE_KEY)).toBeNull(); // loadSave alone does not write
  });

  it('loadAndPersistIfNew writes the initial save once on a brand-new profile', () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    const first = loadAndPersistIfNew();
    expect(first.freshProfile).toBe(false);
    const raw = store.getItem(SAVE_KEY);
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw as string);
    expect(parsed.version).toBe(4);
    expect(parsed.pearls).toBe(first.state.pearls);
    expect(parsed.tankFish.length).toBe(first.state.tankFish.length);
    expect(store.length).toBe(1); // only the main save key, no backup created
  });

  it('a second load uses the stored save with no backup and preserves state', () => {
    const store = memoryStorage();
    vi.stubGlobal('localStorage', store);
    loadAndPersistIfNew();
    const saved = JSON.parse(store.getItem(SAVE_KEY) as string);
    saved.pearls = 321;
    store.setItem(SAVE_KEY, JSON.stringify(saved));
    const second = loadAndPersistIfNew();
    expect(second.freshProfile).toBeUndefined();
    expect(second.backupKey).toBeUndefined();
    expect(second.state.pearls).toBe(321);
    expect(store.length).toBe(1);
  });

  it('leaves corrupt-save handling unchanged: backup kept, main payload not overwritten at load', () => {
    const store = memoryStorage({ [SAVE_KEY]: '{broken' });
    vi.stubGlobal('localStorage', store);
    const res = loadAndPersistIfNew();
    expect(res.backupKey).toBeDefined();
    expect(res.freshProfile).toBeUndefined();
    expect(store.getItem(res.backupKey as string)).toBe('{broken');
    expect(store.getItem(SAVE_KEY)).toBe('{broken');
  });

  it('does not persist when localStorage is unavailable', () => {
    vi.stubGlobal('localStorage', {
      getItem() {
        throw new Error('denied');
      },
      setItem() {
        throw new Error('denied');
      }
    });
    const res = loadAndPersistIfNew();
    expect(res.state.level).toBe(1);
    expect(res.freshProfile).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// O-3: dive HUD labels
// ---------------------------------------------------------------------------

describe('dive HUD phase label (O-3)', () => {
  it('never shows SINKING for a surfaced dive and keeps the existing pill wording', () => {
    expect(getDivePhaseLabel('descending')).toBe('↓ SINKING');
    expect(getDivePhaseLabel('casting')).toBe('↓ SINKING');
    expect(getDivePhaseLabel('reeling')).toBe('↑ REELING');
    expect(getDivePhaseLabel('snapped')).toBe('✕ SNAPPED');
    expect(getDivePhaseLabel('surfaced')).toBe('↑ SURFACED');
    expect(getDivePhaseLabel('surfaced')).not.toContain('SINKING');
  });
});

describe('leviathan boss status text (O-3)', () => {
  it('formats rounds and clamps strikes to the 2 needed', () => {
    expect(getBossStatusText(0, 0, false)).toBe('Round 1/3 · Strikes 0/2 needed');
    expect(getBossStatusText(0, 0, true)).toBe('Round 1/3 · Strikes 0/2 needed');
    expect(getBossStatusText(1, 0, true)).toBe('Round 1/3 · Strikes 1/2 needed');
    expect(getBossStatusText(1, 1, true)).toBe('Round 2/3 · Strikes 1/2 needed');
    expect(getBossStatusText(2, 2, true)).toBe('Round 3/3 · Strikes 2/2 needed');
  });

  it('shows a coherent Subdued final state after 3 strikes instead of "3/2 needed"', () => {
    expect(getBossStatusText(3, 3, false)).toBe('Subdued! · Strikes 2/2');
    expect(getBossStatusText(5, 3, false)).toBe('Subdued! · Strikes 2/2');
    for (const strikes of [0, 1, 2, 3, 7]) {
      expect(getBossStatusText(strikes, 3, false)).not.toContain('3/2');
      expect(getBossStatusText(strikes, 3, true)).not.toContain('3/2');
    }
  });

  it('is defensive against non-finite values', () => {
    expect(getBossStatusText(Number.NaN, Number.NaN, false)).toBe('Round 1/3 · Strikes 0/2 needed');
    expect(getBossStatusText(-3, -1, false)).toBe('Round 1/3 · Strikes 0/2 needed');
  });
});

// ---------------------------------------------------------------------------
// O-4: interrupted cast marker + refund-on-load
// ---------------------------------------------------------------------------

/** Mirror the real beginCast spending order on a save. */
function castAndSpend(save: SaveState): PendingCastSpend | null {
  const pending = beginPendingCast(save, 'shallow', 1000);
  if (!pending) return null;
  consumeTideBlessing(save);
  if (pending.lureId) {
    save.lures[pending.lureId] = Math.max(0, (save.lures[pending.lureId] ?? 0) - 1);
    if (save.lures[pending.lureId] <= 0) save.selectedLure = null;
  }
  save.bait -= 1;
  save.stamina -= 1;
  return pending;
}

describe('interrupted cast marker + refund (O-4)', () => {
  it('records exactly what the cast is about to spend without mutating supplies', () => {
    const s = freshSave();
    s.bait = 5;
    s.stamina = 4;
    s.upgrades.stamina = 2; // max 5
    s.lures.glimmer = 2;
    s.selectedLure = 'glimmer';
    s.tankCharge = 100;
    const pending = beginPendingCast(s, 'kelp', 1234);
    expect(pending).toEqual({
      zoneId: 'kelp',
      startedAt: 1234,
      bait: 1,
      stamina: 1,
      lureId: 'glimmer',
      tideBlessing: true
    });
    expect(s.pendingCast).toEqual(pending);
    expect(s.bait).toBe(5);
    expect(s.lures.glimmer).toBe(2);
    expect(s.tankCharge).toBe(100);
  });

  it('records nothing when the save cannot afford a cast', () => {
    const s = freshSave();
    s.bait = 0;
    expect(beginPendingCast(s, 'shallow', 1)).toBeNull();
    expect(s.pendingCast).toBeUndefined();
  });

  it('refunds exactly what an interrupted cast spent, once only', () => {
    const s = freshSave();
    s.bait = 5;
    s.stamina = 4;
    s.upgrades.stamina = 2; // max 5
    s.lures.glimmer = 1;
    s.selectedLure = 'glimmer';
    s.tankCharge = 100;
    castAndSpend(s);
    // state persisted during the dive
    expect(s.bait).toBe(4);
    expect(s.stamina).toBe(3);
    expect(s.lures.glimmer).toBe(0);
    expect(s.selectedLure).toBeNull();
    expect(s.tankCharge).toBe(0);
    expect(s.pendingCast).toBeTruthy();

    const refund = refundInterruptedCast(s);
    expect(refund).toEqual({ bait: 1, stamina: 1, lureId: 'glimmer', tideBlessing: true });
    expect(s.bait).toBe(5);
    expect(s.stamina).toBe(4);
    expect(s.lures.glimmer).toBe(1);
    expect(s.selectedLure).toBe('glimmer'); // loadout restored exactly
    expect(s.tankCharge).toBe(100);
    expect(s.pendingCast).toBeNull();

    // second resolution is a no-op (refunded once only)
    expect(refundInterruptedCast(s)).toBeNull();
    expect(s.bait).toBe(5);
    expect(s.lures.glimmer).toBe(1);
    expect(s.selectedLure).toBe('glimmer');
  });

  it('does not steal a different lure selection when refunding', () => {
    const s = freshSave();
    s.bait = 3;
    s.stamina = 3;
    s.lures.glimmer = 1;
    s.lures.siren = 2;
    s.selectedLure = 'glimmer';
    castAndSpend(s);
    s.selectedLure = 'siren'; // player picked another lure before the refund resolves
    const refund = refundInterruptedCast(s);
    expect(refund?.lureId).toBe('glimmer');
    expect(s.lures.glimmer).toBe(1);
    expect(s.selectedLure).toBe('siren');
  });

  it('does not refund a dive that ended legitimately (marker cleared)', () => {
    const s = freshSave();
    s.bait = 5;
    s.stamina = 4;
    s.lures.siren = 2;
    s.selectedLure = 'siren';
    castAndSpend(s);
    expect(clearPendingCast(s)).toBe(true);
    expect(clearPendingCast(s)).toBe(false);
    expect(refundInterruptedCast(s)).toBeNull();
    expect(s.bait).toBe(4);
    expect(s.stamina).toBe(3);
    expect(s.lures.siren).toBe(1);
    expect(s.selectedLure).toBe('siren');
  });

  it('is a no-op when no cast was pending', () => {
    const s = freshSave();
    const before = JSON.stringify(s);
    expect(refundInterruptedCast(s)).toBeNull();
    expect(JSON.stringify(s)).toBe(before);
  });

  it('refunds casts without lure or blessing and never touches unrelated stocks', () => {
    const s = freshSave();
    s.bait = 2;
    s.stamina = 2;
    s.lures.pearl = 3;
    s.selectedLure = null;
    s.tankCharge = 40;
    castAndSpend(s);
    expect(s.tankCharge).toBe(40);
    const refund = refundInterruptedCast(s);
    expect(refund).toEqual({ bait: 1, stamina: 1, lureId: null, tideBlessing: false });
    expect(s.bait).toBe(2);
    expect(s.stamina).toBe(2);
    expect(s.lures.pearl).toBe(3);
    expect(s.tankCharge).toBe(40);
  });

  it('clamps refunds to the current stock caps', () => {
    const s = freshSave();
    s.bait = 1;
    s.stamina = 1;
    s.upgrades.stamina = 0; // max 3
    castAndSpend(s);
    expect(s.bait).toBe(0);
    expect(s.stamina).toBe(0);
    s.bait = MAX_BAIT_STOCK; // stock somehow refilled before the refund resolves
    s.stamina = 3;
    const refund = refundInterruptedCast(s);
    expect(refund).toEqual({ bait: 0, stamina: 0, lureId: null, tideBlessing: false });
    expect(s.bait).toBe(MAX_BAIT_STOCK);
    expect(s.stamina).toBe(3);
  });

  it('ignores an unknown lure id in a hand-edited marker', () => {
    const s = freshSave();
    s.pendingCast = {
      zoneId: 'shallow',
      startedAt: 1,
      bait: 1,
      stamina: 1,
      lureId: 'not_a_lure' as LureId,
      tideBlessing: false
    };
    const refund = refundInterruptedCast(s);
    expect(refund?.lureId).toBeNull();
    expect(Object.hasOwn(s.lures, 'not_a_lure')).toBe(false);
    expect(SUPPLY_MAP.worms_small).toBeTruthy();
  });
});

describe('pendingCast migration (O-4)', () => {
  it('keeps a valid marker through migrateSave and omits it for saves without one', () => {
    const base = freshSave();
    const withMarker = migrateSave({
      ...JSON.parse(JSON.stringify(base)),
      pendingCast: { zoneId: 'kelp', startedAt: 1234, bait: 1, stamina: 1, lureId: 'pearl', tideBlessing: true }
    });
    expect(withMarker.pendingCast).toEqual({
      zoneId: 'kelp',
      startedAt: 1234,
      bait: 1,
      stamina: 1,
      lureId: 'pearl',
      tideBlessing: true
    });
    const old = migrateSave(JSON.parse(JSON.stringify(base)));
    expect(old.pendingCast).toBeUndefined();
    expect('pendingCast' in old).toBe(false);
  });

  it('sanitizes/clamps a hostile marker and drops empty or invalid ones', () => {
    const base = JSON.parse(JSON.stringify(freshSave()));
    const clamped = migrateSave({
      ...base,
      pendingCast: { zoneId: 'shallow', startedAt: 'soon', bait: 99, stamina: -5, lureId: 'bogus', tideBlessing: 'yes' }
    });
    expect(clamped.pendingCast).toMatchObject({ zoneId: 'shallow', bait: 1, stamina: 0, tideBlessing: false });
    expect(clamped.pendingCast?.lureId).toBeUndefined();
    expect(Number.isFinite(clamped.pendingCast?.startedAt)).toBe(true);

    const badZone = migrateSave({ ...base, pendingCast: { zoneId: 'atlantis', bait: 1, stamina: 1 } });
    expect(badZone.pendingCast).toBeUndefined();

    const empty = migrateSave({ ...base, pendingCast: { zoneId: 'shallow', bait: 0, stamina: 0, tideBlessing: false } });
    expect(empty.pendingCast).toBeUndefined();

    const notObj = migrateSave({ ...base, pendingCast: 'yes' });
    expect(notObj.pendingCast).toBeUndefined();
  });
});
