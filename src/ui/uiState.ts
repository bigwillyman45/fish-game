// Pure, DOM-free UI state helpers shared by the HUD and sheets.
// Import catalog first so module evaluation order stays cycle-safe
// (catalog -> fishing -> ecosystem -> catalog is only safe when catalog's
// body has not started evaluating yet).
import { DECOR_ITEMS, HUNGRY_THRESHOLD, SPECIES_MAP, SUPPLIES, THEMES, UPGRADES, ZONE_MAP, getUpgradeCost } from '../data/catalog';
import { WATER_CLEAN_SUGGEST_THRESHOLD, isTideBlessingReady } from '../data/ecosystem';
import {
  DERBY_CASTS,
  LURE_LIST,
  LURE_MAP,
  SKILL_RANKS,
  ensureDerbyWeek,
  getDerbyTierDef,
  getTrainSkillState,
  isDailyComplete
} from '../data/fishing';
import { countClaimableOrders, isOrderComplete } from '../data/orders';
import {
  EXPEDITION_ROUTE_MAP,
  countReadyExpeditions,
  getAvailableExpeditionFish,
  hasBiomeAffinity
} from '../data/expeditions';
import { isVisitorRequestMet } from '../data/hatchery';
import { MUSEUM_MILESTONES, canClaimMuseumMilestone } from '../data/ocean';
import { canClaimReefGoal, getActiveReefGoal } from '../data/milestones';
import { COMPANIONS } from '../data/companions';
import { TANKS, TANK_MAP, getAllTankFish } from '../data/tanks';
import { getSupplyPurchaseBlock, type DerbyProgress } from '../gameLogic';
import { isFishOnExpedition } from '../data/expeditions';
import type { ActiveSheet, DivePhase, ExpeditionRouteId, HudSnapshot, LureId, OrderSlot, SaveState, ShopTab } from '../types';

export function derbyProgressLabel(progress: DerbyProgress, active: boolean): string {
  if (!active) return `Final score ${progress.score} · ${progress.reached?.name ?? 'No medal'}`;
  return progress.next ? `${progress.remaining} ${progress.remaining === 1 ? 'pt' : 'pts'} to ${progress.next.name}` : 'Gold reached!';
}

// ---------------------------------------------------------------------------
// Tab types
// ---------------------------------------------------------------------------

export type RosterTab = 'fish' | 'hatchery' | 'expeditions';
export type GuideTab = 'species' | 'ocean' | 'museum' | 'awards';
export type GearSubTab = 'upgrades' | 'lures' | 'bobbers' | 'craft';
export type TankSubTab = 'decor' | 'companions' | 'themes' | 'wings';
export type DockSubTab = 'tasks' | 'trainer';
export type SpeciesView = 'guide' | 'morphs' | 'leviathans';

// ---------------------------------------------------------------------------
// Notification summary (tab badges & HUD alerts)
// ---------------------------------------------------------------------------

export interface NotificationSummary {
  dockCount: number;
  rosterCount: number;
  hatcheryCount: number;
  expeditionsCount: number;
  museumCount: number;
  hasHungryFish: boolean;
  canTrainRank: boolean;
  derbyClaimable: boolean;
  eggReady: boolean;
  visitorClaimable: boolean;
  waterNeedsClean: boolean;
  tideBlessingReady: boolean;
  goalClaimable: boolean;
}

export function getNotificationSummary(save: SaveState, now: number = Date.now()): NotificationSummary {
  const dailyClaimable = !save.daily.claimed && isDailyComplete(save.daily);

  const derby = ensureDerbyWeek(save.derby);
  const derbyClaimable =
    !derby.active &&
    derby.castsUsed >= DERBY_CASTS &&
    !!getDerbyTierDef(derby.rewardTier) &&
    !derby.rewarded;

  const canTrainRank = getTrainSkillState(save).canTrain;
  const goalClaimable = canClaimReefGoal(save);

  const dockCount =
    (dailyClaimable ? 1 : 0) +
    countClaimableOrders(save) +
    (derbyClaimable ? 1 : 0) +
    (canTrainRank ? 1 : 0) +
    (goalClaimable ? 1 : 0);

  const eggReady = !!save.breeding && now >= save.breeding.readyAt;
  const visitorClaimable = !!save.visitor && !save.visitor.claimed && isVisitorRequestMet(save);

  const hatcheryCount = (eggReady ? 1 : 0) + (visitorClaimable ? 1 : 0);
  const expeditionsCount = countReadyExpeditions(save, now);
  const rosterCount = hatcheryCount + expeditionsCount;

  const museumCount = MUSEUM_MILESTONES.filter((m) => canClaimMuseumMilestone(save, m.index)).length;

  const hasHungryFish = (save.tankFish ?? []).some((f) => f.hunger < HUNGRY_THRESHOLD);

  const rawWater = save.waterQuality;
  const waterQuality =
    typeof rawWater === 'number' && Number.isFinite(rawWater) ? rawWater : 100;
  const waterNeedsClean = waterQuality < WATER_CLEAN_SUGGEST_THRESHOLD;

  const tideBlessingReady = isTideBlessingReady(save);

  return {
    dockCount,
    rosterCount,
    hatcheryCount,
    expeditionsCount,
    museumCount,
    hasHungryFish,
    canTrainRank,
    derbyClaimable,
    eggReady,
    visitorClaimable,
    waterNeedsClean,
    tideBlessingReady,
    goalClaimable
  };
}

// ---------------------------------------------------------------------------
// Shop section resolution
// ---------------------------------------------------------------------------

export interface ResolvedShopSection {
  topTab: 'supplies' | 'upgrades' | 'decor' | 'angler';
  tankSub: TankSubTab;
}

/**
 * Map a legacy ShopTab to the top-level shop sections. The old 'themes' tab
 * lives under Decor -> Themes; every other tab passes through unchanged.
 */
export function resolveShopSection(shopTab: ShopTab, currentTankSub: TankSubTab): ResolvedShopSection {
  if (shopTab === 'themes') return { topTab: 'decor', tankSub: 'themes' };
  return { topTab: shopTab, tankSub: currentTankSub };
}

// ---------------------------------------------------------------------------
// Dive ability visibility
// ---------------------------------------------------------------------------

export interface DiveAbilityVisibility {
  showTug: boolean;
  showSteady: boolean;
  showBar: boolean;
}

/**
 * Which dive ability controls should be visible. Tug is revealed by a live
 * leviathan encounter even before its level unlock, because the leviathan
 * parry always works for Lv 1-4 players.
 */
export function getDiveAbilityVisibility(
  hud: Pick<HudSnapshot, 'tugUnlocked' | 'steadyUnlocked' | 'bossName'>
): DiveAbilityVisibility {
  const showTug = hud.tugUnlocked || !!hud.bossName;
  const showSteady = hud.steadyUnlocked;
  const showBar = showTug || showSteady;
  return { showTug, showSteady, showBar };
}

// ---------------------------------------------------------------------------
// Lure & order display helpers
// ---------------------------------------------------------------------------

/** Owned lure ids (count > 0) in LURE_LIST display order. */
export function getOwnedLureIds(save: SaveState): LureId[] {
  const owned: LureId[] = [];
  for (const lure of LURE_LIST) {
    if ((save.lures?.[lure.id] ?? 0) > 0) owned.push(lure.id);
  }
  return owned;
}

/** New array with claimable (complete) orders first, preserving relative order. */
export function sortOrdersForDisplay(orders: OrderSlot[]): OrderSlot[] {
  const list = Array.isArray(orders) ? orders : [];
  return [...list.filter(isOrderComplete), ...list.filter((o) => !isOrderComplete(o))];
}

// ---------------------------------------------------------------------------
// Companion toggle labels (Shop -> Tank -> Companions)
// ---------------------------------------------------------------------------

export type CompanionToggleLabel = 'Rest' | 'Wake';

/**
 * Action verb for an owned companion's toggle button. The button always describes what
 * tapping it will do: an active companion can be rested ("Rest"), a resting one woken ("Wake").
 */
export function getCompanionToggleLabel(active: boolean): CompanionToggleLabel {
  return active ? 'Rest' : 'Wake';
}

/** Current state shown as a badge on owned companions. */
export function getCompanionStateLabel(active: boolean): 'Active' | 'Resting' {
  return active ? 'Active' : 'Resting';
}

// ---------------------------------------------------------------------------
// HUD live helpers (patched in place without rebuilding the HUD)
// ---------------------------------------------------------------------------

/** XP bar fill percentage; clamped to 0..100 and pinned to 100 at max level. */
export function getXpBarPercent(level: number, xp: number, xpForNext: number, maxLevel: number): number {
  if (level >= maxLevel) return 100;
  return Math.max(0, Math.min(100, Math.round((xp / Math.max(1, xpForNext)) * 100)));
}

// ---------------------------------------------------------------------------
// Cast sheet lure picker
// ---------------------------------------------------------------------------

/**
 * Concise closed-select label for an owned lure: "Name ×count" plus Worker B's
 * " · <Rank> req" hint when the player's rank is below the lure's requirement.
 * The picker already shows a lure icon next to the select, so no icon is repeated here;
 * keeping the text short lets the native select show the whole selected option at 360px.
 */
export function formatLureOptionLabel(id: LureId, count: number, rankLocked: boolean): string {
  const def = LURE_MAP[id];
  const n = typeof count === 'number' && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const suffix = rankLocked && def ? ` · ${SKILL_RANKS[def.requiredRank]?.name ?? 'Higher rank'} req` : '';
  return `${def?.name ?? id} ×${n}${suffix}`;
}

/**
 * Endless fixes its line at ENDLESS_LINE_METERS and never rolls a Leviathan, so a Deep Diver Lure or
 * Leviathan Bell equipped for an Endless cast is used up for nothing. Returns a short warning for the
 * Endless card, or null when the equipped lure (if any) still helps.
 */
export function getEndlessLureWarning(lureId: LureId | null | undefined): string | null {
  const def = lureId ? LURE_MAP[lureId] : undefined;
  if (!def) return null;
  const wasted: string[] = [];
  if ((def.depthBonusM ?? 0) > 0) wasted.push('extra line');
  if ((def.bossChanceBonus ?? 0) > 0) wasted.push('Leviathan chance');
  if (wasted.length === 0) return null;
  return `${def.name}: ${wasted.join(' & ')} has no effect in Endless but the lure is still used up.`;
}

// ---------------------------------------------------------------------------
// Expedition dispatch preview (My Fish -> Expeditions form)
// ---------------------------------------------------------------------------

export interface ExpeditionDispatchPreview {
  routeId: ExpeditionRouteId;
  fishUid: string;
  fishName: string;
  affinity: boolean;
  /** Route description + base payout; does not depend on the scout fish. */
  routeLine: string;
  /** Affinity hint for the selected scout fish; empty when no idle fish is selected. */
  affinityHint: string;
  /** Combined one-line preview used by the dispatch form. */
  text: string;
}

/**
 * Pure preview for the expedition dispatch form. Resolves the route and the selected
 * scout fish (must be an idle fish in Cove Storage) so the description and biome-affinity
 * hint refresh together whenever either select changes.
 */
export function getExpeditionDispatchPreview(
  save: Pick<SaveState, 'storedFish' | 'expeditions'>,
  routeId: ExpeditionRouteId,
  fishUid: string
): ExpeditionDispatchPreview | null {
  const route = EXPEDITION_ROUTE_MAP[routeId];
  if (!route) return null;
  const routeLine = `${route.description} (+${route.basePearls} pearls · +${route.baseTokens} tokens)`;
  const fish = getAvailableExpeditionFish(save).find((f) => f.uid === fishUid) ?? null;
  if (!fish) {
    return { routeId, fishUid: '', fishName: '', affinity: false, routeLine, affinityHint: '', text: routeLine };
  }
  const sp = SPECIES_MAP[fish.speciesId];
  const fishName = fish.nickname || sp?.name || fish.speciesId;
  const affinity = hasBiomeAffinity(route, fish.speciesId);
  const zones = route.preferredZones.map((z) => ZONE_MAP[z]?.name ?? z).join(' / ');
  const affinityHint = affinity
    ? `★ Affinity: ${fishName} boosts this route (×1.4 pearls & XP, +1 token, +1 lure).`
    : `${fishName} has no biome affinity for this route — send a fish from ${zones} for ×1.4 pearls & XP, +1 token and +1 lure.`;
  return {
    routeId,
    fishUid: fish.uid,
    fishName,
    affinity,
    routeLine,
    affinityHint,
    text: `${routeLine} ${affinityHint}`
  };
}

// ---------------------------------------------------------------------------
// Dive HUD labels
// ---------------------------------------------------------------------------

/** Player-facing phase-pill label for the live dive HUD. */
export function getDivePhaseLabel(phase: DivePhase): string {
  switch (phase) {
    case 'reeling':
      return '↑ REELING';
    case 'snapped':
      return '✕ SNAPPED';
    case 'surfaced':
      return '↑ SURFACED';
    case 'casting':
    case 'descending':
    default:
      return '↓ SINKING';
  }
}

export const BOSS_ROUNDS_TOTAL = 3;
export const BOSS_STRIKES_NEEDED = 2;

/**
 * Boss bar status line. Strikes are clamped to the 2 needed and a finished encounter
 * reads as a coherent "Subdued" state instead of "Strikes 3/2 needed".
 */
export function getBossStatusText(bossStrikes: number, bossRounds: number, parrying: boolean): string {
  const roundsDone = Number.isFinite(bossRounds) ? Math.max(0, Math.floor(bossRounds)) : 0;
  const strikes = Number.isFinite(bossStrikes) ? Math.max(0, Math.min(BOSS_STRIKES_NEEDED, Math.floor(bossStrikes))) : 0;
  if (!parrying && roundsDone >= BOSS_ROUNDS_TOTAL && strikes >= BOSS_STRIKES_NEEDED) {
    return `Subdued! · Strikes ${strikes}/${BOSS_STRIKES_NEEDED}`;
  }
  const round = Math.min(BOSS_ROUNDS_TOTAL, Math.max(1, roundsDone + (parrying ? 1 : 0)));
  return `Round ${round}/${BOSS_ROUNDS_TOTAL} · Strikes ${strikes}/${BOSS_STRIKES_NEEDED} needed`;
}

// ---------------------------------------------------------------------------
// Toast scheduling
// ---------------------------------------------------------------------------

/** Minimum gap between two consecutive toasts so each stays readable. */
export const TOAST_SPACING_MS = 1900;

export interface ToastSchedule {
  message: string;
  /** Milliseconds from "now" until this toast should be shown (0 = immediately). */
  delayMs: number;
}

/**
 * Pure FIFO clock for player-facing toasts. Every scheduled message is placed at least
 * `spacingMs` after the previous one, so a follow-up (e.g. an achievement toast) can never
 * overwrite the main message in the same tick; an idle queue fires immediately.
 */
export class ToastQueue {
  private nextAt = 0;

  schedule(message: string, now: number, spacingMs: number = TOAST_SPACING_MS): ToastSchedule {
    const at = Math.max(now, this.nextAt);
    this.nextAt = at + Math.max(0, spacingMs);
    return { message, delayMs: at - now };
  }

  reset(): void {
    this.nextAt = 0;
  }
}

// ---------------------------------------------------------------------------
// Open-sheet pearl signature (O-8)
// ---------------------------------------------------------------------------

/** Sheets whose buttons/prices depend on whether the player can afford something. */
const PEARL_DEPENDENT_SHEETS: ReadonlySet<NonNullable<ActiveSheet>> = new Set([
  'dive_select', 'guide', 'shop', 'customize'
]);

/**
 * Coarse affordability tier: the largest price threshold the player can currently pay
 * (0 when nothing is affordable). It only changes when pearls cross a threshold, so it is
 * safe to key a DOM rebuild on while pearls tick continuously.
 */
export function pearlAffordabilityTier(pearls: number, costs: readonly number[]): number {
  let tier = 0;
  for (const cost of costs) {
    if (cost > 0 && cost <= pearls && cost > tier) tier = cost;
  }
  return tier;
}

/**
 * Key contribution for the open sheet's pearl-dependent structure. Sheets with no
 * affordability-driven DOM (haul, roster, nothing open) return undefined so a pearl tick
 * never rebuilds them and cannot swallow a fast tap on their buttons.
 */
export function getSheetPearlKey(
  sheet: ActiveSheet,
  pearls: number,
  costs: readonly number[]
): number | undefined {
  if (!sheet || !PEARL_DEPENDENT_SHEETS.has(sheet)) return undefined;
  return pearlAffordabilityTier(pearls, costs);
}

// ---------------------------------------------------------------------------
// Compact ecosystem card
// ---------------------------------------------------------------------------

export interface SynergyCardSummary {
  activeCount: number;
  totalCount: number;
  allActive: boolean;
  /** "3/6 synergies active" */
  label: string;
}

export function summarizeSynergies(evaluation: { entries: readonly { active: boolean }[] }): SynergyCardSummary {
  const totalCount = evaluation.entries.length;
  const activeCount = evaluation.entries.filter((e) => e.active).length;
  return {
    activeCount,
    totalCount,
    allActive: totalCount > 0 && activeCount === totalCount,
    label: `${activeCount}/${totalCount} synergies active`
  };
}

/** Index of the unmet entry with the smallest remaining gap (ties: first), or -1. */
export function pickSmallestGapIndex(entries: readonly { active: boolean; progress: number; target: number }[]): number {
  let best = -1;
  let bestGap = Infinity;
  entries.forEach((entry, i) => {
    if (entry.active) return;
    const gap = Math.max(0, entry.target - entry.progress);
    if (gap < bestGap) {
      best = i;
      bestGap = gap;
    }
  });
  return best;
}

// ---------------------------------------------------------------------------
// Feed accessibility / display clamps
// ---------------------------------------------------------------------------

export function feedButtonLabel(hungryCount: number, food?: number): string {
  const base = hungryCount > 0 ? `Feed fish, ${hungryCount} hungry` : 'Feed fish';
  return food === undefined ? base : `${base}. ${food} food left`;
}

/** Hand-edited saves must never show 999/25 (value and meter fill are both clamped). */
export function clampProgress(progress: number, target: number): number {
  return Math.max(0, Math.min(progress, target));
}


// ---------------------------------------------------------------------------
// Phase 2 HUD: tide/breeze chips, next-goal chip, empty states, copy helpers
// ---------------------------------------------------------------------------

/** Tank charge at which the compact Tide Blessing chip appears on the bare tank HUD. */
export const TIDE_CHIP_MIN_CHARGE = 50;

export interface TideChipState {
  /** Structural: whether the chip exists. The text is patched in place, never keyed. */
  show: boolean;
  ready: boolean;
  text: string;
}

export function getTideChipState(hud: Pick<HudSnapshot, 'tankCharge' | 'tideBlessingReady'>): TideChipState {
  const raw = Number.isFinite(hud.tankCharge) ? hud.tankCharge : 0;
  const pct = Math.max(0, Math.min(100, Math.round(raw)));
  if (hud.tideBlessingReady) return { show: true, ready: true, text: 'Blessed cast ready' };
  return { show: raw >= TIDE_CHIP_MIN_CHARGE, ready: false, text: `Tide ${pct}%` };
}

/** m:ss countdown used by the Ocean Breeze chip. */
export function formatBreezeClock(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export interface BreezeChipState {
  show: boolean;
  text: string;
}

export function getBreezeChipState(oceanBreezeSec: number): BreezeChipState {
  const show = Number.isFinite(oceanBreezeSec) && oceanBreezeSec > 0;
  return { show, text: `Breeze ${formatBreezeClock(oceanBreezeSec)}` };
}

export interface NextGoalChip {
  title: string;
  claimable: boolean;
  label: string;
}

/** Onboarding chip under the top HUD; null once every Reef Goal is claimed. */
export function getNextGoalChip(save: SaveState): NextGoalChip | null {
  const goal = getActiveReefGoal(save);
  if (!goal) return null;
  const claimable = canClaimReefGoal(save);
  return {
    title: goal.title,
    claimable,
    label: claimable ? `Goal ready: ${goal.title} - Claim` : `Next goal: ${goal.title} \u2192`
  };
}

export interface EmptyWingGuidance {
  /** The active wing has no fish. */
  empty: boolean;
  storedCount: number;
  /** Fish elsewhere that can be moved in right now (stored fish not on an expedition, or other-wing fish). */
  movable: { kind: 'wing'; uid: string; wingId: string } | { kind: 'stored'; uid: string } | null;
  otherWingFish: number;
  /** Any fish exists outside the active wing. */
  hasFishElsewhere: boolean;
}

export function getEmptyWingGuidance(save: SaveState): EmptyWingGuidance {
  const stored = save.storedFish ?? [];
  const active = save.tankFish ?? [];
  let wingSource: EmptyWingGuidance['movable'] = null;
  let otherWingFish = 0;
  for (const tid of save.unlockedTanks ?? []) {
    if (tid === save.activeTankId || !TANK_MAP[tid]) continue;
    const fish = save.tankWings?.[tid]?.fish ?? [];
    otherWingFish += fish.length;
    if (!wingSource && fish.length > 0) wingSource = { kind: 'wing', uid: fish[0].uid, wingId: tid };
  }
  const idleStored = stored.find((f) => !isFishOnExpedition(save, f.uid));
  const movable: EmptyWingGuidance['movable'] = wingSource ?? (idleStored ? { kind: 'stored', uid: idleStored.uid } : null);
  return {
    empty: active.length === 0,
    storedCount: stored.length,
    movable,
    otherWingFish,
    hasFishElsewhere: stored.length > 0 || otherWingFish > 0
  };
}

/** My Fish header subtitle: wing-aware counts. "other wings" is omitted when zero. */
export function formatRosterSubtitle(save: SaveState, capacity: number): string {
  const active = (save.tankFish ?? []).length;
  const other = Math.max(0, getAllTankFish(save).length - active);
  const short = TANK_MAP[save.activeTankId]?.shortName ?? 'Lagoon';
  const parts = [`${active}/${capacity} in ${short}`];
  if (other > 0) parts.push(`${other} in other wings`);
  parts.push(`${(save.storedFish ?? []).length} in cove storage`);
  return parts.join(' \u00b7 ');
}

export type ShopHintSection = 'supplies' | 'gear' | 'tank' | 'dock';

interface ShopOption {
  name: string;
  cost: number;
  /** Level / rank / stock gates are met, so only pearls stand between the player and buying it. */
  ready: boolean;
}

/** Everything still unbought in a shop section; `ready` marks what is not level- or stock-gated. */
function getShopOptions(save: SaveState, section: ShopHintSection): ShopOption[] {
  const out: ShopOption[] = [];
  if (section === 'supplies') {
    const rich = { ...save, pearls: Number.MAX_SAFE_INTEGER };
    for (const s of SUPPLIES) {
      const block = getSupplyPurchaseBlock(rich, s);
      if (block === null || block === 'level') out.push({ name: s.name, cost: s.cost, ready: block === null });
    }
  } else if (section === 'gear') {
    for (const u of UPGRADES) {
      const lvl = save.upgrades?.[u.id] ?? 0;
      if (lvl < u.maxLevel) {
        out.push({ name: u.name, cost: getUpgradeCost(u.id, lvl), ready: save.level >= u.requiredPlayerLevel(lvl + 1) });
      }
    }
    for (const l of LURE_LIST) {
      if (l.cost > 0) out.push({ name: l.name, cost: l.cost, ready: (save.skillRank ?? 0) >= l.requiredRank });
    }
  } else if (section === 'tank') {
    for (const d of DECOR_ITEMS) {
      if (d.id !== 'curator_lantern' && !(save.ownedDecor ?? []).includes(d.id)) out.push({ name: d.name, cost: d.cost, ready: save.level >= d.requiredLevel });
    }
    for (const c of COMPANIONS) {
      if (!(save.ownedCompanions ?? []).includes(c.id)) out.push({ name: c.name, cost: c.cost, ready: save.level >= c.requiredLevel });
    }
    for (const t of THEMES) {
      if (!(save.ownedThemes ?? []).includes(t.id)) out.push({ name: t.name, cost: t.cost, ready: save.level >= t.requiredLevel });
    }
    for (const t of TANKS) {
      if (!(save.unlockedTanks ?? []).includes(t.id)) out.push({ name: t.name, cost: t.cost, ready: save.level >= t.requiredLevel });
    }
  }
  // Free starter items are not purchases; they must never count as "affordable".
  return out.filter((o) => o.cost > 0);
}

export const EARN_PEARLS_HINT = 'Earn pearls by diving or collecting from your tank';

/**
 * One-line hint for a Shop tab where nothing is affordable. Null when the player can already
 * afford something here, or when the tab has nothing left to buy. Elsewhere-affordable items
 * (cheapest first, Supplies preferred) are offered so the tab is never a dead end. It only
 * changes when pearls cross a listed price, which the pearl-tier key already rebuilds on.
 */
export function getShopAffordHint(save: SaveState, section: ShopHintSection): string | null {
  const here = getShopOptions(save, section);
  if (here.length === 0) return null;
  if (here.some((o) => o.ready && o.cost <= save.pearls)) return null;
  const others: ShopOption[] = [];
  for (const other of ['supplies', 'gear', 'tank'] as ShopHintSection[]) {
    if (other !== section) others.push(...getShopOptions(save, other).filter((o) => o.ready && o.cost <= save.pearls));
  }
  const supplies = section === 'supplies' ? [] : others.filter((o) => SUPPLIES.some((s) => s.name === o.name));
  const pool = supplies.length > 0 ? supplies : others;
  if (pool.length === 0) return `${EARN_PEARLS_HINT}.`;
  const cheapest = [...pool].sort((a, b) => a.cost - b.cost)[0];
  return `You can afford: ${cheapest.name} (${cheapest.cost})`;
}

export const COMPANION_MANAGE_HINT = 'Manage in Shop > Tank > Companions';

export function formatCompanionTapMessage(c: { icon: string; name: string; bonusLabel: string }): string {
  return `${c.icon} ${c.name}: ${c.bonusLabel}. ${COMPANION_MANAGE_HINT}`;
}

/** Empty-haul line: just the fact when the coaching tip follows, otherwise the full nudge. */
export function formatEmptyHaulLine(coachTipShown: boolean): string {
  return coachTipShown
    ? 'Empty hook this time.'
    : 'Empty hook this time \u2014 line up fish on the way up to hook them!';
}
