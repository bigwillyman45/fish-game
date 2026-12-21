import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio', () => ({
  audio: new Proxy({}, { get: () => () => undefined })
}));

import { SPECIES_MAP } from '../data/catalog';
import { DEFAULT_DIVE_MODIFIERS } from '../data/fishing';
import {
  CAST_ENTRY_SEC,
  CAST_FULL_HEAD_START_PX,
  CAST_MAX_HOLD_SEC,
  CAST_QUICK_DEPTH_PX,
  CAST_WATER_MARGIN,
  addInboxEntry,
  applyKeyboardAim,
  canSendDeviceNotification,
  clearReadInbox,
  countUnreadInbox,
  createDefaultCastingStore,
  formatInboxAge,
  getCastAimFromDrag,
  getCastChargeRatio,
  getCastEntryDepthMeters,
  getCastEntryDepthPx,
  getCastLandingX,
  getCastLane,
  getCastPreview,
  getNotificationPermission,
  isHapticsSupported,
  isNotificationsSupported,
  loadCastingStore,
  markInboxRead,
  requestNotificationPermission,
  resetCastingStore,
  sanitizeCastingStore,
  saveCastingStore,
  sendDeviceNotification,
  triggerCastHaptic,
  type CastingStore,
  type DeviceEnv
} from '../casting';
import { HAZARD_GRACE_METERS, DiveScene, type DiveStartOptions } from '../render/diveRenderer';
import type { DiveResult, SaveState } from '../types';
import { freshSave, memoryStorage } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

interface SceneInternals {
  hookX: number;
  hookY: number;
  castStage: string;
  castGestureKind: string;
  castGesturePointerId: number | null;
  castHoldSec: number;
  castChargeRatio: number;
  castAim: number;
  phase: string;
  particles: Array<{ kind: string; text?: string }>;
  tugCooldown: number;
  attachFish(f: {
    id: number;
    species: typeof SPECIES_MAP.tangerine_clown;
    sizeFactor: number;
    x: number;
    y: number;
    vx: number;
    facing: 1 | -1;
    phase: number;
    isNew: boolean;
    shimmerPhase: number;
    bounceCooldown: number;
  }): void;
  pickSpeciesForDepth(zoneDepthFrac: number, extraShift?: number): typeof SPECIES_MAP.tangerine_clown | null;
  tideFeatures: Array<{ id: number; kind: 'side_pool' | 'cache'; x: number; y: number; radius: number; label: string }>;
  tideEffects: unknown;
  tideStage: string | null;
  poolsTriggered: number;
  pools: unknown[];
  hazards: unknown[];
  fish: unknown[];
  pearls: unknown[];
}

function internals(scene: DiveScene): SceneInternals {
  return scene as unknown as SceneInternals;
}

function makeScene(
  options: DiveStartOptions = { manualCast: true },
  save: SaveState = freshSave(),
  zone: 'shallow' = 'shallow'
): { scene: DiveScene; getResult: () => DiveResult | null; save: SaveState } {
  let result: DiveResult | null = null;
  const scene = new DiveScene((r) => {
    result = r;
  });
  scene.resize(390, 844);
  scene.start(zone, save, { ...DEFAULT_DIVE_MODIFIERS, effectiveSkill: 1 }, options);
  return { scene, getResult: () => result, save };
}

function step(scene: DiveScene, seconds: number, fps = 60): void {
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) scene.update(1 / fps);
}

function finishEntry(scene: DiveScene, fps = 60): void {
  for (let i = 0; i < Math.ceil(CAST_ENTRY_SEC * fps) + 4; i++) {
    if (scene.getLiveStats().phase !== 'casting') break;
    scene.update(1 / fps);
  }
}

function castWithHold(holdSec: number, fps: number, aimPx = 0): { startDepthPx: number; landingX: number } {
  const { scene } = makeScene();
  scene.handlePointerDown(195, 1);
  scene.handlePointerMove(195 + aimPx, 1);
  const holdFrames = Math.round(holdSec * fps);
  for (let i = 0; i < holdFrames; i++) scene.update(1 / fps);
  scene.handlePointerUp(1);
  // Stop on the exact frame the entry arc hands over, before sinking changes the head start.
  finishEntry(scene, fps);
  const it = internals(scene);
  return { startDepthPx: it.hookY, landingX: it.hookX };
}

describe('Drop 8 pure casting helpers', () => {
  it('gives quick, half and full holds increasing entry depths while staying in the protected surface band', () => {
    expect(getCastChargeRatio(-1)).toBe(0);
    expect(getCastChargeRatio(CAST_MAX_HOLD_SEC / 2)).toBe(0.5);
    expect(getCastChargeRatio(99)).toBe(1);
    const quick = getCastEntryDepthPx(0);
    const half = getCastEntryDepthPx(0.5);
    const full = getCastEntryDepthPx(1);
    expect(quick).toBe(CAST_QUICK_DEPTH_PX);
    expect(full - quick).toBe(CAST_FULL_HEAD_START_PX);
    expect(half).toBeGreaterThan(quick);
    expect(full).toBeGreaterThan(half);
    // Full charge is a real head start, but still above the 12 m hazard-protected surface band.
    expect(full).toBeGreaterThan(quick + 100);
    expect(getCastEntryDepthMeters(1)).toBeLessThan(HAZARD_GRACE_METERS);
    expect(getCastEntryDepthMeters(1) - getCastEntryDepthMeters(0)).toBeGreaterThan(2);
  });

  it('previews a landing point clamped inside the water for either edge lane', () => {
    for (const width of [240, 320, 390, 480]) {
      const left = getCastLandingX(width, -5);
      const right = getCastLandingX(width, 5);
      expect(left).toBeGreaterThanOrEqual(CAST_WATER_MARGIN - 1e-9);
      expect(right).toBeLessThanOrEqual(width - CAST_WATER_MARGIN + 1e-9);
      expect(left).toBeLessThan(width / 2);
      expect(right).toBeGreaterThan(width / 2);
      expect(getCastLandingX(width, 0)).toBeCloseTo(width / 2, 5);
      const p = getCastPreview(width, 1, -5);
      expect(p.full).toBe(true);
      expect(p.lane).toBe('left');
      expect(p.landingX).toBe(left);
    }
  });

  it('maps drag distance and keyboard steps to lanes', () => {
    expect(getCastAimFromDrag(0, 390)).toBe(0);
    expect(getCastAimFromDrag(200, 390)).toBe(1);
    expect(getCastAimFromDrag(-999, 390)).toBe(-1);
    expect(getCastLane(-0.4)).toBe('left');
    expect(getCastLane(0.1)).toBe('center');
    expect(getCastLane(0.4)).toBe('right');
    let aim = 0;
    aim = applyKeyboardAim(aim, -1);
    aim = applyKeyboardAim(aim, -1);
    expect(aim).toBe(-1);
    aim = applyKeyboardAim(applyKeyboardAim(applyKeyboardAim(applyKeyboardAim(aim, 1), 1), 1), 1);
    expect(aim).toBe(1);
  });
});

describe('Drop 8 DiveScene aim and charge', () => {
  it('keeps waiting in manual mode until a tap is released, then plays the entry arc and hands over to steering', () => {
    const { scene, getResult } = makeScene();
    step(scene, 2);
    expect(scene.getLiveStats().phase).toBe('casting');
    expect(scene.getLiveStats().castStage).toBe('aim');
    expect(getResult()).toBeNull();

    scene.handlePointerDown(100, 1);
    expect(scene.getLiveStats().castStage).toBe('aim');
    // Tapping off-centre without dragging still casts centred (existing quick tap behaviour).
    scene.handlePointerUp(1);
    expect(scene.getLiveStats().castStage).toBe('flight');
    expect(scene.getLiveStats().castLandingX).toBeCloseTo(195, 5);
    finishEntry(scene);
    const live = scene.getLiveStats();
    expect(live.phase).toBe('descending');
    expect(internals(scene).hookY).toBeCloseTo(CAST_QUICK_DEPTH_PX, 3);
    expect(live.castStage).toBe('done');
  });

  it('returns an increasing real head start for tap, half and full charge at both 30 and 60 fps', () => {
    for (const fps of [30, 60]) {
      const tap = castWithHold(0, fps);
      const half = castWithHold(0.5, fps);
      const full = castWithHold(1, fps);
      expect(tap.startDepthPx).toBeCloseTo(getCastEntryDepthPx(0), 2);
      expect(half.startDepthPx).toBeCloseTo(getCastEntryDepthPx(0.5), 2);
      expect(full.startDepthPx).toBeCloseTo(getCastEntryDepthPx(1), 2);
      expect(full.startDepthPx).toBeGreaterThan(half.startDepthPx + 40);
      expect(half.startDepthPx).toBeGreaterThan(tap.startDepthPx + 40);
      expect(full.startDepthPx / 32).toBeLessThan(HAZARD_GRACE_METERS);
    }
    const at30 = castWithHold(0.5, 30);
    const at60 = castWithHold(0.5, 60);
    expect(at30.startDepthPx).toBeCloseTo(at60.startDepthPx, 4);
  });

  it('aims both edge lanes with a drag and clamps the landing point inside the water', () => {
    const left = castWithHold(0.2, 60, -400);
    const right = castWithHold(0.4, 60, 400);
    expect(left.landingX).toBeCloseTo(CAST_WATER_MARGIN, 3);
    expect(right.landingX).toBeCloseTo(390 - CAST_WATER_MARGIN, 3);
    // A short swipe picks a lane without needing a full charge.
    const { scene } = makeScene();
    scene.handlePointerDown(195, 1);
    step(scene, 0.1);
    scene.handlePointerMove(100, 1);
    const preview = scene.getCastPreview();
    expect(preview.lane).toBe('left');
    expect(preview.chargeRatio).toBeLessThan(0.2);
    scene.handlePointerUp(1);
    expect(scene.getLiveStats().castLandingX).toBeLessThan(195);
    finishEntry(scene);
    expect(internals(scene).hookX).toBeCloseTo(preview.landingX, 1);
  });

  it('has keyboard parity: arrows move the marker while Space charges and releases', () => {
    const save = freshSave();
    save.level = 5;
    const { scene } = makeScene({ manualCast: true }, save);
    scene.handleKeyDown('ArrowLeft');
    scene.handleKeyDown('ArrowLeft');
    expect(scene.getLiveStats().castAim).toBe(-1);
    expect(scene.getLiveStats().castLane).toBe('left');
    expect(scene.getLiveStats().castLandingX).toBeCloseTo(CAST_WATER_MARGIN, 3);

    scene.handleKeyDown(' ');
    step(scene, 1);
    expect(scene.getLiveStats().castCharge).toBeCloseTo(1, 3);
    expect(scene.getLiveStats().castFull).toBe(true);
    scene.handleKeyUp(' ');
    expect(scene.getLiveStats().castStage).toBe('flight');
    finishEntry(scene);
    expect(scene.getLiveStats().phase).toBe('descending');
    expect(internals(scene).hookY).toBeCloseTo(getCastEntryDepthPx(1), 3);
    expect(internals(scene).hookX).toBeCloseTo(CAST_WATER_MARGIN, 2);

    // After launch Space is Tug again, not another charge.
    scene.handleKeyDown(' ');
    expect(scene.getLiveStats().tugCooldown).toBeGreaterThan(0);
    scene.handleKeyUp(' ');
    expect(scene.getLiveStats().phase).toBe('descending');
  });

  it('cancels cleanly on pointer loss and ignores extra fingers', () => {
    const { scene, getResult } = makeScene();
    scene.handlePointerDown(195, 1);
    step(scene, 0.4);
    scene.handlePointerCancel(1);
    expect(scene.getLiveStats().castGesture).toBe('none');
    expect(scene.getLiveStats().castCharge).toBe(0);
    expect(scene.getLiveStats().castStage).toBe('aim');
    step(scene, 1.5);
    expect(scene.getLiveStats().phase).toBe('casting');
    expect(getResult()).toBeNull();

    // Primary finger owns the cast; a second finger cannot move or cancel it.
    scene.handlePointerDown(150, 7);
    step(scene, 0.2);
    scene.handlePointerDown(300, 8);
    scene.handlePointerMove(320, 8);
    scene.handlePointerCancel(8);
    scene.handlePointerUp(8);
    expect(scene.getLiveStats().castGesture).toBe('pointer');
    expect(scene.getLiveStats().castAim).toBe(0);
    scene.handlePointerMove(260, 7);
    expect(scene.getLiveStats().castAim).toBeGreaterThan(0);
    scene.handlePointerUp(7);
    expect(scene.getLiveStats().castStage).toBe('flight');
  });

  it('offers optional automatic cast and full-charge visual feedback', () => {
    const { scene } = makeScene({ manualCast: true, autoCast: true });
    step(scene, 0.5);
    expect(scene.getLiveStats().castGesture).toBe('auto');
    expect(scene.getLiveStats().castCharge).toBeGreaterThan(0.4);
    expect(scene.getLiveStats().castAim).toBe(0);
    let sawFlight = false;
    for (let i = 0; i < 120 && scene.getLiveStats().phase === 'casting'; i++) {
      if (scene.getLiveStats().castStage === 'flight') sawFlight = true;
      scene.update(1 / 60);
    }
    expect(sawFlight).toBe(true);
    expect(scene.getLiveStats().phase).toBe('descending');
    expect(internals(scene).hookY).toBeCloseTo(getCastEntryDepthPx(1), 2);
    expect(internals(scene).particles.some((p) => p.kind === 'text' && p.text === 'FULL CHARGE!')).toBe(true);
  });

  it('fires optional haptics for full charge and landed catches with safe fallbacks', () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });

    const { scene } = makeScene({ manualCast: true, haptics: true });
    scene.handlePointerDown(195, 1);
    step(scene, 1);
    expect(vibrate).toHaveBeenCalledWith(18);
    expect(internals(scene).particles.some((p) => p.kind === 'text' && p.text === 'FULL CHARGE!')).toBe(true);
    scene.handlePointerUp(1);
    finishEntry(scene);
    vibrate.mockClear();
    internals(scene).attachFish({
      id: 1,
      species: SPECIES_MAP.tangerine_clown,
      sizeFactor: 1,
      x: 195,
      y: 200,
      vx: 0,
      facing: 1,
      phase: 0,
      isNew: false,
      shimmerPhase: 0,
      bounceCooldown: 0
    });
    expect(vibrate).toHaveBeenCalledWith([16, 32, 26]);

    // Disabled haptics never vibrate; unsupported devices never throw.
    vibrate.mockClear();
    const quiet = makeScene({ manualCast: true, haptics: false }).scene;
    quiet.handlePointerDown(195, 1);
    step(quiet, 1);
    expect(vibrate).not.toHaveBeenCalled();
    expect(triggerCastHaptic('full_charge', true, { navigator: {} })).toBe(false);
    expect(isHapticsSupported({ navigator: {} })).toBe(false);
    expect(triggerCastHaptic('landed_catch', false, { navigator: { vibrate } })).toBe(false);
  });
});

describe('Drop 8 inbox, preferences and notifications', () => {
  it('groups repeated inbox entries and validates persistence', () => {
    const store: CastingStore = createDefaultCastingStore();
    expect(store.prefs).toEqual({ autoCast: false, haptics: false, notifications: false });
    const first = addInboxEntry(store, {
      kind: 'rare',
      groupKey: 'rare:moonbell_jelly',
      title: 'Moonbell Jelly landed!',
      body: 'Rare catch from Shallow Reef.'
    }, 1000);
    const second = addInboxEntry(store, {
      kind: 'rare',
      groupKey: 'rare:moonbell_jelly',
      title: 'Moonbell Jelly landed!',
      body: 'Rare catch from Shallow Reef.'
    }, 2000);
    expect(first.isNew).toBe(true);
    expect(second.repeated).toBe(true);
    expect(store.inbox).toHaveLength(1);
    expect(store.inbox[0].count).toBe(2);
    expect(store.inbox[0].firstAt).toBe(1000);
    expect(store.inbox[0].lastAt).toBe(2000);
    addInboxEntry(store, { kind: 'quest', groupKey: 'quest:daily', title: 'Dock Daily complete!', body: 'Claim it.' }, 3000);
    addInboxEntry(store, { kind: 'egg', groupKey: 'egg_ready', title: 'Egg ready to hatch!', body: 'Hatchery.' }, 4000);
    expect(store.inbox).toHaveLength(3);
    expect(countUnreadInbox(store)).toBe(3);
    expect(formatInboxAge(4000, 4000 + 5 * 60000)).toBe('5m ago');

    store.prefs.autoCast = true;
    store.prefs.notifications = true;
    store.notifiedEggKey = 'egg-key';
    const storage = memoryStorage();
    expect(saveCastingStore(store, storage)).toBe(true);
    const loaded = loadCastingStore(storage);
    expect(loaded.prefs.autoCast).toBe(true);
    expect(loaded.inbox).toHaveLength(3);
    expect(loaded.inbox.find((e) => e.groupKey === 'egg_ready')?.kind).toBe('egg');
    expect(loaded.notifiedEggKey).toBe('egg-key');

    expect(markInboxRead(loaded)).toBe(true);
    expect(countUnreadInbox(loaded)).toBe(0);
    expect(clearReadInbox(loaded)).toBe(3);
    expect(loaded.inbox).toHaveLength(0);
    resetCastingStore(storage);
    expect(storage.getItem('tideglass_drop8_v1')).toBeNull();
    expect(loadCastingStore(memoryStorage({ tideglass_drop8_v1: '{bad json' })).inbox).toEqual([]);

    const hostile = sanitizeCastingStore({
      prefs: { autoCast: 'yes', haptics: 1, notifications: true },
      inbox: [
        { kind: 'bogus', groupKey: 'x', title: 'Bad' },
        { kind: 'rare', groupKey: 'rare:a', title: 'A', body: 5, count: -9, read: 'yes' },
        { kind: 'quest', groupKey: 'q', title: 'Q', count: 2, firstAt: -4, lastAt: 'soon' }
      ],
      notifiedEggKey: 42
    });
    expect(hostile.prefs).toEqual({ autoCast: false, haptics: false, notifications: true });
    expect(hostile.inbox).toHaveLength(2);
    expect(hostile.inbox.every((e) => e.count >= 1 && Number.isFinite(e.firstAt))).toBe(true);
    expect(hostile.notifiedEggKey).toBeNull();
  });

  it('keeps device notifications off unless explicitly enabled, supported and granted', async () => {
    const created: Array<{ title: string; body?: string }> = [];
    class FakeNotification {
      static permission = 'default';
      static requestPermission = vi.fn(async () => FakeNotification.permission);
      constructor(title: string, options?: { body?: string }) {
        created.push({ title, body: options?.body });
      }
    }
    const env = { Notification: FakeNotification as unknown as NonNullable<DeviceEnv['Notification']> };
    const prefs = { autoCast: false, haptics: false, notifications: false };
    expect(isNotificationsSupported(env)).toBe(true);
    expect(getNotificationPermission(env)).toBe('default');
    expect(canSendDeviceNotification(prefs, env)).toBe(false);
    expect(sendDeviceNotification('Off', 'body', prefs, env)).toBe(false);
    expect(created).toHaveLength(0);
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();

    FakeNotification.permission = 'denied';
    expect(getNotificationPermission(env)).toBe('denied');
    expect(sendDeviceNotification('Denied', 'body', { ...prefs, notifications: true }, env)).toBe(false);
    expect(created).toHaveLength(0);
    expect(await requestNotificationPermission({ Notification: FakeNotification as unknown as NonNullable<DeviceEnv['Notification']> })).toBe('denied');

    FakeNotification.permission = 'granted';
    expect(sendDeviceNotification('On', 'body', { ...prefs, notifications: true }, env)).toBe(true);
    expect(created).toEqual([{ title: 'On', body: 'body' }]);

    // Unsupported browsers/devices degrade safely.
    const bare: DeviceEnv = {};
    expect(isNotificationsSupported(bare)).toBe(false);
    expect(getNotificationPermission(bare)).toBe('unsupported');
    expect(await requestNotificationPermission(bare)).toBe('unsupported');
    expect(sendDeviceNotification('None', 'body', { ...prefs, notifications: true }, bare)).toBe(false);
    expect(isHapticsSupported(bare)).toBe(false);
  });
});
