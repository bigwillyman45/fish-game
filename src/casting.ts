// Drop 8: aim-and-cast feel, optional haptics, local inbox and casting preferences.
// This module stays free of DOM lookups at import time so Vitest can exercise it in Node.

export const CAST_MAX_HOLD_SEC = 1;
export const CAST_ENTRY_SEC = 0.48;
/** Extra hold at full charge before a held gesture auto-launches (legacy/auto-cast only). */
export const CAST_FULL_AUTO_LAUNCH_SEC = 1.15;
export const CAST_AIR_START_Y = -72;
export const CAST_QUICK_DEPTH_PX = 18;
export const CAST_FULL_HEAD_START_PX = 160;
export const CAST_PX_PER_METER = 32;
export const CAST_WATER_MARGIN = 34;
export const CAST_KEYBOARD_AIM_STEP = 0.5;

export type CastLane = 'left' | 'center' | 'right';
export type CastGestureKind = 'none' | 'pointer' | 'keyboard' | 'auto' | 'idle';
export type CastStage = 'aim' | 'flight' | 'done';

export interface CastPreview {
  width: number;
  charge: number;
  chargeRatio: number;
  aim: number;
  lane: CastLane;
  landingX: number;
  landingFrac: number;
  entryDepthPx: number;
  entryDepthMeters: number;
  full: boolean;
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampCastAim(aim: number): number {
  if (!Number.isFinite(aim)) return 0;
  return clampNumber(aim, -1, 1);
}

export function getCastChargeRatio(heldSec: number): number {
  if (!Number.isFinite(heldSec) || heldSec <= 0) return 0;
  // One extra millisecond of tolerance keeps a nominal 1.0s hold "full" at 30/60/120 fps
  // despite floating-point accumulation of frame deltas.
  if (heldSec >= CAST_MAX_HOLD_SEC - 0.001) return 1;
  return clampNumber(heldSec / CAST_MAX_HOLD_SEC, 0, 1);
}

/**
 * Starting depth after the entry arc. A full hold adds a real head start
 * instead of cancelling out at the end of the old animation, and stays well
 * inside the protected 12 m surface band (178 px = 5.56 m).
 */
export function getCastEntryDepthPx(charge: number): number {
  const c = clampNumber(Number.isFinite(charge) ? charge : 0, 0, 1);
  return CAST_QUICK_DEPTH_PX + c * CAST_FULL_HEAD_START_PX;
}

export function getCastEntryDepthMeters(charge: number): number {
  return getCastEntryDepthPx(charge) / CAST_PX_PER_METER;
}

/** Entry arc after launch (independent of aiming/charging while the player decides). */
export function getCastEntryY(progress: number, charge: number): number {
  const p = clampNumber(Number.isFinite(progress) ? progress : 0, 0, 1);
  const c = clampNumber(Number.isFinite(charge) ? charge : 0, 0, 1);
  const endY = getCastEntryDepthPx(c);
  // A deeper charge drops through the same 0.48s arc a little more steeply.
  return CAST_AIR_START_Y + Math.pow(p, 1.55 - c * 0.35) * (Math.abs(CAST_AIR_START_Y) + endY);
}

export function getCastEntryX(progress: number, fromX: number, toX: number): number {
  const p = clampNumber(Number.isFinite(progress) ? progress : 0, 0, 1);
  const eased = 1 - (1 - p) * (1 - p);
  return fromX + (toX - fromX) * eased;
}

export function getCastWaterBounds(width: number): { minX: number; maxX: number } {
  const w = Math.max(120, Number.isFinite(width) ? width : 390);
  const margin = Math.min(CAST_WATER_MARGIN, w * 0.25);
  return { minX: margin, maxX: Math.max(margin, w - margin) };
}

/** Drag distance away from the pointer-down anchor to full left/right aim. */
export function getCastAimFromDrag(deltaX: number, width: number): number {
  const span = Math.max(120, (Number.isFinite(width) ? width : 390) * 0.36);
  return clampCastAim((Number.isFinite(deltaX) ? deltaX : 0) / span);
}

export function applyKeyboardAim(aim: number, direction: -1 | 1, step = CAST_KEYBOARD_AIM_STEP): number {
  const next = clampCastAim(aim) + direction * Math.max(0.05, step);
  // Keep the two edge presses at the exact edges rather than 0.5/1 drift.
  return clampCastAim(Math.round(next * 100) / 100);
}

export function getCastLane(aim: number): CastLane {
  const a = clampCastAim(aim);
  if (a <= -0.3) return 'left';
  if (a >= 0.3) return 'right';
  return 'center';
}

/** Landing point along the water surface, clamped inside the playable water. */
export function getCastLandingX(width: number, aim: number): number {
  const w = Math.max(120, Number.isFinite(width) ? width : 390);
  const bounds = getCastWaterBounds(w);
  const half = w / 2;
  const maxOffset = Math.max(0, half - bounds.minX);
  return clampNumber(half + clampCastAim(aim) * maxOffset, bounds.minX, bounds.maxX);
}

export function getCastPreview(width: number, charge: number, aim: number): CastPreview {
  const ratio = clampNumber(Number.isFinite(charge) ? charge : 0, 0, 1);
  const safeAim = clampCastAim(aim);
  const w = Math.max(120, Number.isFinite(width) ? width : 390);
  const landingX = getCastLandingX(w, safeAim);
  const bounds = getCastWaterBounds(w);
  const span = Math.max(1, bounds.maxX - bounds.minX);
  return {
    width: w,
    charge: ratio * CAST_MAX_HOLD_SEC,
    chargeRatio: ratio,
    aim: safeAim,
    lane: getCastLane(safeAim),
    landingX,
    landingFrac: clampNumber((landingX - bounds.minX) / span, 0, 1),
    entryDepthPx: getCastEntryDepthPx(ratio),
    entryDepthMeters: getCastEntryDepthMeters(ratio),
    full: ratio >= 0.999
  };
}

// ---------------------------------------------------------------------------
// Haptics (optional, capability-checked)
// ---------------------------------------------------------------------------

export type CastHapticKind = 'full_charge' | 'landed_catch';

export const CAST_HAPTIC_PATTERNS: Record<CastHapticKind, number | number[]> = {
  full_charge: 18,
  landed_catch: [16, 32, 26]
};

export interface DeviceNavigatorLike {
  vibrate?: (pattern: number | number[]) => boolean;
}

export interface DeviceEnv {
  navigator?: DeviceNavigatorLike;
  Notification?: NotificationConstructorLike;
}

export interface NotificationConstructorLike {
  permission?: string;
  requestPermission?: () => Promise<string> | string;
  new (title: string, options?: { body?: string; tag?: string }): unknown;
}

function resolveEnv(env?: DeviceEnv): DeviceEnv {
  if (env) return env;
  return globalThis as unknown as DeviceEnv;
}

export function isHapticsSupported(env?: DeviceEnv): boolean {
  const e = resolveEnv(env);
  return typeof e.navigator?.vibrate === 'function';
}

/** Fire a vibration only when the player enabled haptics and the device supports it. */
export function triggerCastHaptic(kind: CastHapticKind, enabled: boolean, env?: DeviceEnv): boolean {
  if (!enabled) return false;
  const e = resolveEnv(env);
  const vibrate = e.navigator?.vibrate;
  if (typeof vibrate !== 'function') return false;
  try {
    return vibrate.call(e.navigator, CAST_HAPTIC_PATTERNS[kind]) !== false;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Casting preferences, grouped inbox and device notifications
// ---------------------------------------------------------------------------

export const CASTING_STORE_KEY = 'tideglass_drop8_v1';

export type InboxKind = 'rare' | 'quest' | 'egg';

export interface InboxEntry {
  id: string;
  kind: InboxKind;
  /** Repeats of the same group (e.g. the same species, daily quest or egg-ready event) merge here. */
  groupKey: string;
  title: string;
  body: string;
  count: number;
  firstAt: number;
  lastAt: number;
  read: boolean;
}

export interface CastingPrefs {
  autoCast: boolean;
  haptics: boolean;
  notifications: boolean;
}

export interface CastingStore {
  version: 1;
  prefs: CastingPrefs;
  inbox: InboxEntry[];
  /** Identifies the last egg that already produced a ready notification (avoids repeat on reload). */
  notifiedEggKey: string | null;
}

export const INBOX_MAX_ENTRIES = 40;
const INBOX_KINDS: readonly InboxKind[] = ['rare', 'quest', 'egg'];
let inboxIdCounter = 0;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createDefaultCastingStore(): CastingStore {
  return {
    version: 1,
    prefs: { autoCast: false, haptics: false, notifications: false },
    inbox: [],
    notifiedEggKey: null
  };
}

function cleanText(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.slice(0, maxLen) : '';
}

function sanitizeEntry(raw: unknown, index: number): InboxEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.kind !== 'string' || !INBOX_KINDS.includes(r.kind as InboxKind)) return null;
  const groupKey = cleanText(r.groupKey, 90).trim();
  const title = cleanText(r.title, 120).trim();
  if (!groupKey || !title) return null;
  const firstAtRaw = typeof r.firstAt === 'number' && Number.isFinite(r.firstAt) ? r.firstAt : 0;
  const lastAtRaw = typeof r.lastAt === 'number' && Number.isFinite(r.lastAt) ? r.lastAt : firstAtRaw;
  const firstAt = Math.max(0, Math.floor(firstAtRaw));
  const lastAt = Math.max(firstAt, Math.floor(lastAtRaw));
  const count = typeof r.count === 'number' && Number.isFinite(r.count)
    ? clampNumber(Math.floor(r.count), 1, 9999)
    : 1;
  const id = cleanText(r.id, 120).trim() || `inbox_${index}_${groupKey.slice(0, 40)}`;
  return {
    id,
    kind: r.kind as InboxKind,
    groupKey,
    title,
    body: cleanText(r.body, 260),
    count,
    firstAt,
    lastAt,
    read: r.read === true
  };
}

/** Defensive validation for the optional localStorage payload. */
export function sanitizeCastingStore(raw: unknown): CastingStore {
  const base = createDefaultCastingStore();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const prefsRaw = r.prefs && typeof r.prefs === 'object' ? (r.prefs as Record<string, unknown>) : {};
  base.prefs = {
    autoCast: prefsRaw.autoCast === true,
    haptics: prefsRaw.haptics === true,
    notifications: prefsRaw.notifications === true
  };
  if (Array.isArray(r.inbox)) {
    const entries: InboxEntry[] = [];
    for (let i = 0; i < r.inbox.length; i++) {
      const entry = sanitizeEntry(r.inbox[i], i);
      if (entry) entries.push(entry);
    }
    entries.sort((a, b) => b.lastAt - a.lastAt);
    base.inbox = entries.slice(0, INBOX_MAX_ENTRIES);
  }
  base.notifiedEggKey = typeof r.notifiedEggKey === 'string' && r.notifiedEggKey.length > 0
    ? r.notifiedEggKey.slice(0, 160)
    : null;
  return base;
}

export function loadCastingStore(storage?: StorageLike | null): CastingStore {
  const store = resolveStorage(storage);
  if (!store) return createDefaultCastingStore();
  try {
    const raw = store.getItem(CASTING_STORE_KEY);
    if (!raw) return createDefaultCastingStore();
    return sanitizeCastingStore(JSON.parse(raw) as unknown);
  } catch {
    return createDefaultCastingStore();
  }
}

export function saveCastingStore(data: CastingStore, storage?: StorageLike | null): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.setItem(CASTING_STORE_KEY, JSON.stringify(sanitizeCastingStore(data)));
    return true;
  } catch {
    return false;
  }
}

export function resetCastingStore(storage?: StorageLike | null): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.removeItem(CASTING_STORE_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}

export interface InboxInput {
  kind: InboxKind;
  groupKey: string;
  title: string;
  body: string;
}

export interface InboxAddResult {
  entry: InboxEntry;
  /** True when this group did not exist before. */
  isNew: boolean;
  /** True when an existing grouped entry had its repeat count increased. */
  repeated: boolean;
}

/**
 * Add an inbox item, merging repeats with the same groupKey into one counted entry.
 * Mutates `store.inbox` so callers can save it back as-is.
 */
export function addInboxEntry(store: CastingStore, input: InboxInput, now: number = Date.now()): InboxAddResult {
  const at = Number.isFinite(now) ? Math.max(0, Math.floor(now)) : Date.now();
  const groupKey = input.groupKey.slice(0, 90);
  const title = input.title.slice(0, 120);
  const body = input.body.slice(0, 260);
  const existingIndex = store.inbox.findIndex((e) => e.groupKey === groupKey);
  if (existingIndex >= 0) {
    const existing = store.inbox[existingIndex];
    existing.count = Math.min(9999, existing.count + 1);
    existing.lastAt = Math.max(existing.lastAt, at);
    existing.title = title;
    existing.body = body;
    existing.read = false;
    store.inbox.splice(existingIndex, 1);
    store.inbox.unshift(existing);
    return { entry: existing, isNew: false, repeated: true };
  }
  inboxIdCounter += 1;
  const entry: InboxEntry = {
    id: `inbox_${at.toString(36)}_${inboxIdCounter.toString(36)}`,
    kind: input.kind,
    groupKey,
    title,
    body,
    count: 1,
    firstAt: at,
    lastAt: at,
    read: false
  };
  store.inbox.unshift(entry);
  if (store.inbox.length > INBOX_MAX_ENTRIES) store.inbox.length = INBOX_MAX_ENTRIES;
  return { entry, isNew: true, repeated: false };
}

export function markInboxRead(store: CastingStore): boolean {
  let changed = false;
  for (const entry of store.inbox) {
    if (!entry.read) {
      entry.read = true;
      changed = true;
    }
  }
  return changed;
}

export function clearReadInbox(store: CastingStore): number {
  const before = store.inbox.length;
  store.inbox = store.inbox.filter((entry) => !entry.read);
  return before - store.inbox.length;
}

export function countUnreadInbox(store: CastingStore): number {
  return store.inbox.reduce((sum, entry) => sum + (entry.read ? 0 : 1), 0);
}

export function formatInboxAge(timestamp: number, now: number = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 'just now';
  const diff = Math.max(0, now - timestamp);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// ---------------------------------------------------------------------------
// Device notifications: strictly opt-in and feature/permission checked
// ---------------------------------------------------------------------------

export type DeviceNotificationPermission = 'unsupported' | 'default' | 'denied' | 'granted';

function normalizePermission(value: unknown): DeviceNotificationPermission {
  if (value === 'granted' || value === 'denied' || value === 'default') return value;
  return 'default';
}

export function isNotificationsSupported(env?: DeviceEnv): boolean {
  const e = resolveEnv(env);
  return typeof e.Notification === 'function';
}

export function getNotificationPermission(env?: DeviceEnv): DeviceNotificationPermission {
  const e = resolveEnv(env);
  if (!isNotificationsSupported(e)) return 'unsupported';
  return normalizePermission(e.Notification?.permission);
}

export async function requestNotificationPermission(env?: DeviceEnv): Promise<DeviceNotificationPermission> {
  const e = resolveEnv(env);
  if (!isNotificationsSupported(e)) return 'unsupported';
  const ctor = e.Notification;
  if (!ctor || typeof ctor.requestPermission !== 'function') {
    return normalizePermission(ctor?.permission);
  }
  try {
    const result = await ctor.requestPermission();
    return normalizePermission(result);
  } catch {
    return normalizePermission(ctor?.permission);
  }
}

export function canSendDeviceNotification(prefs: CastingPrefs, env?: DeviceEnv): boolean {
  if (!prefs.notifications) return false;
  const e = resolveEnv(env);
  return isNotificationsSupported(e) && getNotificationPermission(e) === 'granted';
}

/** Show a device notification only when the player enabled it and permission is granted. */
export function sendDeviceNotification(
  title: string,
  body: string,
  prefs: CastingPrefs,
  env?: DeviceEnv,
  tag?: string
): boolean {
  if (!canSendDeviceNotification(prefs, env)) return false;
  const e = resolveEnv(env);
  const Ctor = e.Notification;
  if (typeof Ctor !== 'function') return false;
  try {
    const options: { body?: string; tag?: string } = { body };
    if (tag) options.tag = tag.slice(0, 64);
    new Ctor(title.slice(0, 120), options);
    return true;
  } catch {
    return false;
  }
}
