import { MUTATORS, MUTATOR_MAP, describeMutatorRotation, getWeekMutator } from '../data/mutators';
import {
  ABILITIES,
  HUNGRY_THRESHOLD,
  MAX_BAIT_STOCK,
  MAX_FOOD_STOCK,
  fishNeedsReleaseConfirm,
  getBondInfo,
  DECOR_ITEMS,
  PRISM_PAIRS,
  DECOR_MAP,
  GEAR_TIER_META,
  MAX_PLAYER_LEVEL,
  RARITY_META,
  SPECIES,
  SPECIES_MAP,
  SUPPLIES,
  THEMES,
  THEME_MAP,
  UPGRADES,
  ZONES,
  ZONE_MAP,
  getCastReach,
  getHookCapacity,
  getIronLeaderCharges,
  getMaxStamina,
  getTankCapacity,
  getUpgradeCost,
  getUpgradeTier,
  getZoneSpecies
} from '../data/catalog';
import { musicTrackName } from '../soundscape';
import { ACHIEVEMENTS, TITLES, getZoneBonusPct } from '../data/achievements';
import {
  BOBBER_LIST, DERBY_CASTS, DERBY_TIERS, JUNK_ITEMS, JUNK_MAP, LURE_LIST, LURE_MAP, RARE_SPECIES, SKILL_RANKS,
  ensureDerbyWeek, getBaseEffectiveSkill, getDailyQuest, getDateKey, getDerbyTierDef,
  getRodSkillBonus, getTrainSkillState, isDailyComplete
} from '../data/fishing';
import {
  ORDER_REROLL_COST,
  getOrderHighlightZones,
  getOrderPearlPayout,
  isOrderComplete
} from '../data/orders';
import { ACCESSORY_LIST, DYE_LIST, getAccessoryDef, getDyeDef } from '../data/customization';
import type { AccessoryId, DyeId } from '../data/customization';
import { CRAFT_RECIPES, getCraftCheck } from '../data/crafting';
import { LEVIATHANS, LEVIATHAN_MAP, getTrophyName } from '../data/leviathans';
import {
  ENDLESS_LINE_METERS,
  countDiscoveredSpecies,
  getEffectiveLineDepth,
  getNextCastBreakdown,
  getSupplyProjection,
  getEndlessLockReason,
  getDerbyProgress,
  hasActiveCup,
  getEndlessBreakdown,
  getSupplyPurchaseBlock,
  groupLuresByReadiness
} from '../gameLogic';
import {
  eggParentNames, breedingOdds, breedingDuration, eligibleParents, getMasteryStars, hasRoom, isVisitorRequestMet, isWhopper,
  MORPH_LIST, morphDef, visitorRequest, VISITORS, BREED_FOOD_COST
} from '../data/hatchery';
import {
  FESTIVALS, FESTIVAL_MAP, FESTIVAL_SPECIES_MAP, MOON_MAP, MUSEUM_MILESTONES, WEATHER_MAP,
  canClaimMuseumMilestone, describeMoon, describeWeather, formatMasteryStars, getDonatePearls,
  getFestivalStallOffers, getMoonPhase, getOceanWeather, getWeekFestival
} from '../data/ocean';
import {
  EXPEDITION_ROUTES, EXPEDITION_ROUTE_MAP, MAX_EXPEDITIONS,
  getAvailableExpeditionFish, hasBiomeAffinity, isExpeditionReady, isFishOnExpedition
} from '../data/expeditions';
import { TANK_ROLES, getSpeciesTankRole, getTankRoleSummary } from '../data/fishRoles';
import type { TankRoleDef } from '../data/fishRoles';
import { REEF_GOALS, getActiveReefGoal, getReefGoalProgress } from '../data/milestones';
import { COMPANIONS, TRAIT_MAP, getFishTrait } from '../data/companions';
import { TANKS, TANK_MAP, getAllOwnedFish, getTankWingSnapshot } from '../data/tanks';
import {
  HARMONY_STAMINA_REGEN_THRESHOLD,
  THEME_ZONE_AFFINITY,
  WATER_CLEAN_SUGGEST_THRESHOLD,
  evaluateTankSynergies,
  formatWaterClarity,
  getNextSynergyHint,
  getTankDiveBonuses,
  isFishAtHomeInTheme
} from '../data/ecosystem';
import {
  formatLureOptionLabel,
  getEndlessLureWarning,
  derbyProgressLabel,
  getBossStatusText,
  getCompanionStateLabel,
  getCompanionToggleLabel,
  getDiveAbilityVisibility,
  getDivePhaseLabel,
  getExpeditionDispatchPreview,
  getNotificationSummary,
  clampProgress,
  feedButtonLabel,
  getOwnedLureIds,
  getSheetPearlKey,
  formatEmptyHaulLine,
  formatRosterSubtitle,
  getBreezeChipState,
  getEmptyWingGuidance,
  getNextGoalChip,
  getShopAffordHint,
  getTideChipState,
  summarizeSynergies,
  getXpBarPercent,
  resolveShopSection,
  sortOrdersForDisplay
} from './uiState';
import type {
  DockSubTab,
  GearSubTab,
  GuideTab,
  RosterTab,
  ShopHintSection,
  SpeciesView,
  TankSubTab
} from './uiState';
import {
  COACH_EMPTY_HAUL_TIP,
  isEmptyHaul,
  shouldPulseReelButton,
  shouldShowDiveHint,
  shouldShowEmptyHaulTip
} from './coaching';
import { getFishThumbnail } from '../render/fishRenderer';
import { PHOTO_FRAMES, composeTankPhoto, formatPhotoCaption } from '../render/photoStudio';
import type {
  ActiveSheet,
  BobberId,
  CompanionId,
  DiveResult,
  ExpeditionRouteId,
  FishInstance,
  FishSpecies,
  HudSnapshot,
  LureId,
  PhotoFrameId,
  SaveState,
  ShopTab,
  SupplyId,
  TankId,
  UpgradeId,
  ZoneId
} from '../types';

export interface UIActions {
  onToggleMute: () => void;
  /** Toggle the ocean ambience bed (independent of the global mute). */
  onToggleAmbience: () => void;
  /** Cycle the Music Shell melody (off -> 1..N -> off). */
  onCycleMusicShell: () => void;
  onFeed: () => void;
  /** Hand-feed one specific fish (fish card / popover). */
  onFeedFish: (uid: string) => void;
  onCollectAll: () => void;
  onForage: () => void;
  // Angler progression / aquarium actions
  onTrainSkill: () => void;
  onBuyLure: (id: LureId) => void;
  onSelectLure: (id: LureId | null) => void;
  onEquipBobber: (id: BobberId) => void;
  onClaimDaily: () => void;
  onClaimOrder: (orderId: string) => void;
  onRerollOrder: (orderId: string) => void;
  onBuyFestivalOffer: (offerId: string) => void;
  onStartExpedition: (routeId: ExpeditionRouteId, fishUid: string) => void;
  onClaimExpedition: (expId: string) => void;
  onCancelExpedition: (expId: string) => void;
  onEnterDerby: () => void;
  onClaimDerby: () => void;
  onClaimReefGoal: () => void;
  onEquipTitle: (id: string | null) => void;
  onStartBreeding(pair: [string, string]): void;
  onHatchEgg(): void;
  onClaimVisitor(): void;
  onDonateFish: (uid: string) => void;
  onClaimMuseum: (index: number) => void;
  onRenameFish: (uid: string, nickname: string) => void;
  onCustomizeFish: (uid: string) => void;
  onSetFishDye: (uid: string, id: DyeId) => void;
  onSetFishAccessory: (uid: string, id: AccessoryId) => void;
  onBuyDye: (id: DyeId) => void;
  onBuyAccessory: (id: AccessoryId) => void;
  onCraft: (recipeId: string) => void;
  onStartEndless: () => void;
  onOpenSheet: (sheet: ActiveSheet) => void;
  onSetShopTab: (tab: ShopTab) => void;
  onStartDive: (zoneId: ZoneId) => void;
  onUnlockZone: (zoneId: ZoneId) => void;
  onReelNow: () => void;
  onTriggerTug: () => void;
  onTriggerSteady: () => void;
  onBuySupply: (id: SupplyId, fill?: boolean) => void;
  onBuyUpgrade: (id: UpgradeId) => void;
  onBuyOrToggleDecor: (id: string) => void;
  onBuyOrEquipTheme: (id: string) => void;
  onMoveFishToTank: (uid: string) => void;
  onMoveFishToStorage: (uid: string) => void;
  onReleaseFish: (uid: string) => void;
  onResetSave: () => void;
  onClearSelectedFish: () => void;
  onBuyOrToggleCompanion: (id: CompanionId) => void;
  onSwitchTank: (id: TankId) => void;
  onUnlockTank: (id: TankId) => void;
  onMoveFishToWing: (uid: string, targetId: TankId) => void;
  onToggleArrangeMode: (force?: boolean) => void;
  onFlipSelectedDecor: () => void;
  onResetDecorLayout: () => void;
  onPhotoSaved: () => void;
  onPhotoModeChanged: (enabled: boolean) => void;
  onCleanTank: () => void;
}

/** Species sub-views: the shared SpeciesView plus the local Rares & Junk pill. */
type SpeciesPill = SpeciesView | 'rares';
type HudPopover = null | 'ocean' | 'tools' | 'wings';

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const ICONS = {
  tank: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="4"/><path d="M7 13c2-2 4-2 6 0s4 2 4 0"/><circle cx="8" cy="9" r="1"/></svg>`,
  cast: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11a4 4 0 0 1-8 0"/><path d="M12 3h2"/><path d="M4 14l2-2"/></svg>`,
  fish: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12c3-5 8-6 12-3l5-3v12l-5-3c-4 3-9 2-12-3z"/><circle cx="8" cy="11" r="1" fill="currentColor"/></svg>`,
  guide: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  shop: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`,
  tools: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/><circle cx="8" cy="17" r="2" fill="currentColor"/></svg>`,
  soundOn: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
  soundOff: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`
};

const TUG_ABILITY = ABILITIES.find((a) => a.id === 'tug');
const STEADY_ABILITY = ABILITIES.find((a) => a.id === 'steady');

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function meter(value: number, max: number, cls = 'skill-bar'): string {
  return `<span class="${cls}"><span style="width:${Math.min(100, value / max * 100)}%"></span></span>`;
}

function bondLabel(fish: FishInstance): string {
  const bond = getBondInfo(fish);
  return `${morphDef(fish.morph).name} · Bond: ${bond.name} +${bond.bonusPct}%`;
}

function bondRow(fish: FishInstance): string {
  const bond = getBondInfo(fish);
  return `<div class="bond-badge">${bondLabel(fish)}</div>${meter(bond.progressPct, 100, 'bond-bar')}`;
}

/** Compact Tank Role pill tinted with the role's palette. */
function roleBadge(role: TankRoleDef): string {
  return `<span class="role-badge" style="color:${role.color};background:${role.bg};border-color:${role.color}66" title="${escapeHtml(`${role.name}: ${role.description}`)}">${role.icon} ${escapeHtml(role.name)}</span>`;
}

function fishThumb(fish: FishInstance, sp: FishSpecies, over?: { dyeId?: DyeId; accessoryId?: AccessoryId }): string {
  return getFishThumbnail(sp, true, {
    morphId: fish.morph,
    dyeId: over && 'dyeId' in over ? over.dyeId : fish.dyeId,
    accessoryId: over && 'accessoryId' in over ? over.accessoryId : fish.accessoryId
  });
}

export class GameUI {
  private root: HTMLElement;
  private actions: UIActions;
  private nextCastOpen = false;
  private selectedParents?: [string, string];
  private toastEl: HTMLElement | null = null;
  private toastTimer: number | null = null;

  private lastHudKey = '';
  private lastStateKey = '';
  private lastNavSig = '';
  /** Stable key + confirm tail of the last actually-rendered tree (used to keep typing/confirm in place). */
  private renderedHoldBase = '';
  private lastArgs?: Parameters<GameUI['render']>;
  private photoMode = false;
  private photoFrame: PhotoFrameId = 'none';
  private photoStamp = true;
  /** Pending 2-tap sell/donate confirmation. Action-scoped so Sell then Donate never confirms Donate. */
  private confirmAction: { action: 'sell' | 'donate' | 'derby'; uid: string } | null = null;
  private drafts = new Map<string, string>();
  private collectPillEl: HTMLButtonElement | null = null;
  private hungerRefs = new Map<string, { bar: HTMLElement; label: HTMLElement }>();
  /** Bond badge + bar fill per mounted fish card/popover, patched in place on Mentor/feeding XP ticks. */
  private bondRefs: { uid: string; badge: HTMLElement; fill: HTMLElement }[] = [];
  private confirmReset = false;
  private expRouteId: ExpeditionRouteId = 'reef_patrol';
  private expFishUid = '';

  // Navigation / sub-tab state
  private rosterTab: RosterTab = 'fish';
  private guideTab: GuideTab = 'species';
  private gearSubTab: GearSubTab = 'upgrades';
  private tankSubTab: TankSubTab = 'decor';
  private dockSubTab: DockSubTab = 'tasks';
  private speciesView: SpeciesPill = 'guide';
  private guideZoneFilter: ZoneId | 'all' = 'all';
  private openPopover: HudPopover = null;
  private expandedFishUid: string | null = null;
  /** My Fish ecosystem card: synergy chips + crew roles hidden until expanded. */
  private ecoExpanded = false;
  private popoverRenamingUid: string | null = null;
  private focusNickUid: string | null = null;

  // Live aquarium DOM refs (updated without thrashing)
  private pearlCountEl: HTMLElement | null = null;
  private xpFillEl: HTMLElement | null = null;
  private staminaRegenEl: HTMLElement | null = null;
  private forageLabelEl: HTMLElement | null = null;
  private forageBtnEl: HTMLButtonElement | null = null;
  private breezeTimerEl: HTMLElement | null = null;
  private tideChipTextEl: HTMLElement | null = null;
  private breezeChipTextEl: HTMLElement | null = null;
  private diveAbilityBarEl: HTMLElement | null = null;

  // Live dive DOM refs (updated smoothly at 60fps without rebuilding DOM)
  private lineFillEl: HTMLElement | null = null;
  private lineLabelEl: HTMLElement | null = null;
  private phaseEl: HTMLElement | null = null;
  private divePearlEl: HTMLElement | null = null;
  private diveCatchEl: HTMLElement | null = null;
  private diveShieldEl: HTMLElement | null = null;
  private reelBtnEl: HTMLButtonElement | null = null;
  /** First-dive coaching is active for the current dive (patched in place, never in the render key). */
  private reelCoachActive = false;
  private tugBtnEl: HTMLButtonElement | null = null;
  private tugSubEl: HTMLElement | null = null;
  private steadyBtnEl: HTMLButtonElement | null = null;
  private steadySubEl: HTMLElement | null = null;
  private bossBarEl: HTMLElement | null = null;
  private bossNameEl: HTMLElement | null = null;
  private bossStatusEl: HTMLElement | null = null;
  private bossTelegraphFillEl: HTMLElement | null = null;

  constructor(root: HTMLElement, actions: UIActions) {
    this.root = root;
    this.actions = actions;
  }

  showToast(message: string): void {
    if (this.toastEl) this.toastEl.remove();
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    this.root.parentElement?.appendChild(el);
    this.toastEl = el;
    this.toastTimer = window.setTimeout(() => {
      el.remove();
      this.toastEl = null;
    }, 2450);
  }

  updateDiveGauges(hud: HudSnapshot): void {
    if (hud.mode !== 'dive') return;
    if (this.lineFillEl && this.lineLabelEl) {
      const frac = Math.max(0, Math.min(1, hud.diveDepth / Math.max(1, hud.diveMaxLineDepth)));
      this.lineFillEl.style.width = `${Math.round(frac * 100)}%`;
      const cls =
        hud.divePhase === 'reeling'
          ? 'o2-fill reeling'
          : frac > 0.8
            ? 'o2-fill warn'
            : 'o2-fill';
      this.lineFillEl.className = cls;
      this.lineLabelEl.textContent = `LINE ${hud.diveDepth}m / ${hud.diveMaxLineDepth}m`;
    }
    if (this.phaseEl) {
      const phaseText = getDivePhaseLabel(hud.divePhase);
      const text = hud.blessedDive ? `${phaseText} ✨` : phaseText;
      if (this.phaseEl.textContent !== text) this.phaseEl.textContent = text;
      this.phaseEl.parentElement?.classList.toggle('blessed', hud.blessedDive);
      this.phaseEl.classList.toggle('cast-aiming', hud.divePhase === 'casting');
    }
    if (this.divePearlEl) this.divePearlEl.textContent = `${hud.divePearls}`;
    if (this.diveCatchEl) this.diveCatchEl.textContent = `${hud.diveCatches}/${hud.diveHookCapacity}`;
    if (this.diveShieldEl) {
      this.diveShieldEl.textContent = `${hud.diveShieldCharges}`;
      const pill = this.diveShieldEl.parentElement;
      if (pill) {
        pill.classList.toggle('shield-spent', hud.diveShieldCharges <= 0);
      }
    }
    if (this.reelBtnEl) {
      this.reelBtnEl.disabled = hud.divePhase !== 'descending';
      this.reelBtnEl.style.opacity = hud.divePhase === 'descending' ? '1' : '0.45';
      this.reelBtnEl.classList.toggle(
        'reel-pulse',
        shouldPulseReelButton(this.reelCoachActive, hud.divePhase, hud.diveDepth, hud.diveMaxLineDepth)
      );
    }

    const inPlay = hud.divePhase === 'descending' || hud.divePhase === 'reeling';

    // Ability bar: Tug/Steady stay mounted; visibility follows unlocks (Tug also appears for leviathans).
    const vis = getDiveAbilityVisibility(hud);
    if (this.diveAbilityBarEl) this.diveAbilityBarEl.hidden = !vis.showBar;
    if (this.tugBtnEl) this.tugBtnEl.hidden = !vis.showTug;
    if (this.steadyBtnEl) this.steadyBtnEl.hidden = !vis.showSteady;

    if (this.bossBarEl && this.bossNameEl && this.bossStatusEl && this.bossTelegraphFillEl) {
      const show = !!hud.bossName;
      this.bossBarEl.hidden = !show;
      if (show) {
        this.bossNameEl.textContent = hud.bossName ?? '';
        const parrying = hud.bossTelegraphSec > 0;
        this.bossBarEl.classList.toggle('telegraph', parrying);
        this.bossStatusEl.textContent = getBossStatusText(hud.bossStrikes, hud.bossRounds, parrying);
        this.bossTelegraphFillEl.style.width = `${Math.round(Math.min(1, hud.bossTelegraphSec / 1.5) * 100)}%`;
      }
    }

    if (this.tugBtnEl && this.tugSubEl) {
      if (hud.bossTelegraphSec > 0 && hud.divePhase === 'reeling') {
        // The leviathan parry always works, even if Tug is locked or cooling down.
        this.tugBtnEl.disabled = false;
        this.tugBtnEl.className = 'ability-btn ready tug-ready boss-parry';
        this.tugSubEl.textContent = 'PARRY!';
      } else if (!hud.tugUnlocked) {
        this.tugBtnEl.disabled = true;
        this.tugBtnEl.className = 'ability-btn locked';
        this.tugSubEl.textContent = `LV ${TUG_ABILITY?.unlockLevel ?? 5}`;
      } else if (!inPlay) {
        this.tugBtnEl.disabled = true;
        this.tugBtnEl.className = 'ability-btn cooling';
        this.tugSubEl.textContent = 'WAIT';
      } else if (hud.tugCooldown > 0) {
        this.tugBtnEl.disabled = true;
        this.tugBtnEl.className = 'ability-btn cooling';
        this.tugSubEl.textContent = `${Math.ceil(hud.tugCooldown)}s`;
      } else {
        this.tugBtnEl.disabled = false;
        this.tugBtnEl.className = 'ability-btn ready tug-ready';
        this.tugSubEl.textContent = 'READY';
      }
    }

    if (this.steadyBtnEl && this.steadySubEl) {
      if (!hud.steadyUnlocked) {
        this.steadyBtnEl.disabled = true;
        this.steadyBtnEl.className = 'ability-btn locked';
        this.steadySubEl.textContent = `LV ${STEADY_ABILITY?.unlockLevel ?? 12}`;
      } else if (hud.steadyActiveSec > 0) {
        this.steadyBtnEl.disabled = true;
        this.steadyBtnEl.className = 'ability-btn active';
        this.steadySubEl.textContent = `${hud.steadyActiveSec.toFixed(1)}s`;
      } else if (!inPlay) {
        this.steadyBtnEl.disabled = true;
        this.steadyBtnEl.className = 'ability-btn cooling';
        this.steadySubEl.textContent = 'WAIT';
      } else if (hud.steadyCooldown > 0) {
        this.steadyBtnEl.disabled = true;
        this.steadyBtnEl.className = 'ability-btn cooling';
        this.steadySubEl.textContent = `${Math.ceil(hud.steadyCooldown)}s`;
      } else {
        this.steadyBtnEl.disabled = false;
        this.steadyBtnEl.className = 'ability-btn ready steady-ready';
        this.steadySubEl.textContent = 'READY';
      }
    }
  }

  /**
   * Keep the Collect pill in sync with the number of resting pearls without rebuilding the
   * HUD: create it above the other fab pills when pearls appear, patch the count in place,
   * and remove it once everything is collected.
   */
  private syncCollectPill(hud: HudSnapshot): void {
    const wrap = this.root.querySelector<HTMLElement>('.aquarium-actions');
    if (!wrap) {
      this.collectPillEl = null;
      return;
    }
    if (hud.pendingPearls > 0) {
      if (!this.collectPillEl || !this.collectPillEl.isConnected) {
        const colBtn = document.createElement('button');
        colBtn.type = 'button';
        colBtn.className = 'fab-pill collect';
        colBtn.innerHTML = `<span class="pearl-dot gold"></span> Collect +${hud.pendingPearls}`;
        colBtn.addEventListener('click', () => this.actions.onCollectAll());
        wrap.insertBefore(colBtn, wrap.firstChild);
        this.collectPillEl = colBtn;
      } else {
        const label = this.collectPillEl.lastChild;
        const text = ` Collect +${hud.pendingPearls}`;
        if (label && label.textContent !== text) label.textContent = text;
      }
    } else if (this.collectPillEl) {
      this.collectPillEl.remove();
      this.collectPillEl = null;
    }
  }

  /**
   * Every pearl price an open sheet can gate a button on. Over-inclusion only costs an extra
   * rebuild at that threshold; omission would leave a stale disabled Buy button.
   */
  private collectPearlCosts(save: SaveState): number[] {
    const costs: number[] = [ORDER_REROLL_COST];
    for (const z of ZONES) costs.push(z.unlockCost);
    for (const l of LURE_LIST) costs.push(l.cost);
    for (const d of DECOR_ITEMS) costs.push(d.cost);
    for (const c of COMPANIONS) costs.push(c.cost);
    for (const t of THEMES) costs.push(t.cost);
    for (const t of TANKS) costs.push(t.cost);
    for (const s of SUPPLIES) costs.push(s.cost);
    for (const r of CRAFT_RECIPES) costs.push(r.pearls);
    for (const d of DYE_LIST) costs.push(d.cost);
    for (const a of ACCESSORY_LIST) costs.push(a.cost);
    for (const u of UPGRADES) {
      const lvl = save.upgrades[u.id];
      if (lvl < u.maxLevel) costs.push(getUpgradeCost(u.id, lvl));
    }
    const next = getTrainSkillState(save).next;
    if (next) costs.push(next.cost);
    return costs;
  }

  private updateLiveAquariumTimers(hud: HudSnapshot): void {
    if (this.pearlCountEl) this.pearlCountEl.textContent = String(hud.pearls);
    // Pearl text inside open sheets (shop / dress-up headers) is patched, never keyed.
    this.root.querySelectorAll<HTMLElement>('[data-live-pearls]').forEach((el) => {
      const text = String(hud.pearls);
      if (el.textContent !== text) el.textContent = text;
    });
    this.syncCollectPill(hud);
    if (this.xpFillEl) {
      const pct = getXpBarPercent(hud.level, hud.xp, hud.xpForNext, MAX_PLAYER_LEVEL);
      this.xpFillEl.style.width = `${pct}%`;
    }
    if (this.staminaRegenEl) {
      const show = hud.stamina < hud.maxStamina && hud.staminaRegenSec > 0;
      this.staminaRegenEl.textContent = show ? `+1 ${Math.ceil(hud.staminaRegenSec)}s` : '';
      this.staminaRegenEl.style.display = show ? 'inline' : 'none';
    }
    if (this.forageBtnEl && this.forageLabelEl) {
      const ready = hud.forageCooldownSec <= 0;
      this.forageBtnEl.disabled = !ready;
      this.forageBtnEl.className = ready ? 'fab-pill forage-ready' : 'fab-pill forage-wait';
      this.forageLabelEl.textContent = ready
        ? 'Forage +1🪱 +1🥣'
        : `Forage ${Math.ceil(hud.forageCooldownSec)}s`;
    }
    if (this.breezeTimerEl) this.breezeTimerEl.textContent = formatClock(hud.oceanBreezeSec);
    // HUD chips: existence is keyed (booleans); the % and the countdown are patched here.
    if (this.tideChipTextEl) {
      const text = getTideChipState(hud).text;
      if (this.tideChipTextEl.textContent !== text) this.tideChipTextEl.textContent = text;
    }
    if (this.breezeChipTextEl) {
      const text = getBreezeChipState(hud.oceanBreezeSec).text;
      if (this.breezeChipTextEl.textContent !== text) this.breezeChipTextEl.textContent = text;
    }
    // Ecosystem card values drift every tick; patch them in place (bucketed keys decide rebuilds).
    const eco = (key: string): HTMLElement | null => this.root.querySelector<HTMLElement>(`[data-eco="${key}"]`);
    const harmonyEl = eco('harmony');
    if (harmonyEl) {
      harmonyEl.textContent = String(hud.harmonyScore);
      const clarity = formatWaterClarity(hud.waterQuality);
      const charge = Math.max(0, Math.min(100, Math.round(hud.tankCharge ?? 0)));
      const waterEl = eco('water');
      if (waterEl) waterEl.textContent = clarity.text;
      const waterFill = eco('water-fill');
      if (waterFill) waterFill.style.width = `${clarity.percent}%`;
      const chargeEl = eco('charge');
      if (chargeEl && !hud.tideBlessingReady) chargeEl.textContent = `${charge}%`;
      const chargeFill = eco('charge-fill');
      if (chargeFill && !hud.tideBlessingReady) chargeFill.style.width = `${charge}%`;
    }
    // Free Forage cards (Cast help banner / Shop supplies) tick without a rebuild.
    this.root.querySelectorAll<HTMLButtonElement>('[data-forage-now]').forEach((btn) => {
      const ready = hud.forageCooldownSec <= 0;
      btn.disabled = !ready;
      btn.textContent = ready ? 'Forage Free' : `Forage ${Math.ceil(hud.forageCooldownSec)}s`;
    });
  }

  /**
   * Close any open HUD popover (Ocean Sky, Tank Tools, Wings) and cancel the
   * Reset confirmation. Returns true when something was dismissed.
   */
  dismissTransientUI(): boolean {
    if (this.openPopover === null) return false;
    this.openPopover = null;
    this.confirmReset = false;
    this.refresh();
    return true;
  }

  private clearLiveRefs(): void {
    this.breezeTimerEl = null;
    this.tideChipTextEl = null;
    this.breezeChipTextEl = null;
    this.diveAbilityBarEl = null;
    this.collectPillEl = null;
    this.hungerRefs.clear();
    this.bondRefs = [];
    this.pearlCountEl = null;
    this.xpFillEl = null;
    this.staminaRegenEl = null;
    this.forageLabelEl = null;
    this.forageBtnEl = null;
    this.lineFillEl = null;
    this.lineLabelEl = null;
    this.phaseEl = null;
    this.divePearlEl = null;
    this.diveCatchEl = null;
    this.diveShieldEl = null;
    this.reelBtnEl = null;
    this.tugBtnEl = null;
    this.tugSubEl = null;
    this.steadyBtnEl = null;
    this.steadySubEl = null;
    this.bossBarEl = null;
    this.bossNameEl = null;
    this.bossStatusEl = null;
    this.bossTelegraphFillEl = null;
  }

  render(
    save: SaveState,
    hud: HudSnapshot,
    activeSheet: ActiveSheet,
    shopTab: ShopTab,
    selectedFish: FishInstance | null,
    lastResult: DiveResult | null
  ): void {
    const prev = this.lastArgs;
    const prevSheet = prev?.[2] ?? null;
    // The legacy 'themes' shop tab lives under Tank -> Themes.
    if (activeSheet === 'shop') this.tankSubTab = resolveShopSection(shopTab, this.tankSubTab).tankSub;
    const navSig = [
      this.rosterTab, this.guideTab, this.gearSubTab, this.tankSubTab,
      this.dockSubTab, this.speciesView, this.guideZoneFilter
    ].join('|');
    const sameSheet = !!activeSheet && prevSheet === activeSheet &&
      (activeSheet !== 'shop' || prev?.[3] === shopTab) && navSig === this.lastNavSig;
    this.lastNavSig = navSig;
    const sheetChanged =
      prevSheet !== activeSheet || (activeSheet === 'shop' && prev?.[3] !== shopTab);
    const selectedUid = selectedFish?.uid ?? null;
    const selectionChanged = (prev?.[4]?.uid ?? null) !== selectedUid;
    const modeChanged = !!prev && prev[1].mode !== hud.mode;
    const arrangeStarted = !!hud.arrangeMode && !prev?.[1].arrangeMode;
    // Transitions that originate outside the DOM (canvas taps, game.ts state) close transient UI here.
    if (sheetChanged || modeChanged || arrangeStarted || (selectionChanged && selectedUid)) {
      this.openPopover = null;
      this.confirmReset = false;
    }
    if (sheetChanged) {
      // Note: nickname drafts are intentionally NOT cleared here. A blur auto-save may be in
      // flight when a sheet closes; the draft is removed when it commits (or on Escape).
      this.confirmAction = null;
      this.expandedFishUid = null;
    }
    if (selectionChanged) {
      this.popoverRenamingUid = null;
      this.confirmAction = null;
    }
    if (this.confirmAction && this.confirmAction.action !== 'derby' && !getAllOwnedFish(save).some((f) => f.uid === this.confirmAction?.uid)) {
      this.confirmAction = null;
    }
    this.lastArgs = [save, hud, activeSheet, shopTab, selectedFish, lastResult];
    const notif = getNotificationSummary(save);

    // Stable state = everything the player changed themselves (roster/actions/sheets).
    // Live state (below) = values that tick on their own: stamina regen, forage timer,
    // hunger count, egg timer and visitor request status.
    const gameState = {
      m: hud.mode,
      lv: hud.level,
      // Raw xp is NOT keyed: the XP bar fill is patched in place (getXpBarPercent) so meal XP
      // ticks during a feeding burst never rebuild the HUD under the pointer. `lv` still rebuilds.
      b: hud.bait,
      f: hud.food,
      sm: hud.maxStamina,
      tc: hud.tankCount,
      tcap: hud.tankCapacity,
      dc: hud.discoveredCount,
      mu: hud.muted,
      snd: [save.ambienceOn !== false, save.musicShellTrack ?? 0, save.ownedDecor.includes('music_shell'), save.activeDecor.includes('music_shell')],
      photoStudio: [this.photoMode, this.photoFrame, this.photoStamp],
      companions: [save.ownedCompanions, save.activeCompanions],
      tanks: [
        save.activeTankId,
        save.unlockedTanks,
        Object.entries(save.tankWings).map(([id, w]) => [id, w?.fish.length ?? 0, w?.activeTheme])
      ],
      arrange: [hud.arrangeMode, hud.selectedDecorId, save.decorLayout],
      daily: save.daily,
      orders: [save.orders, save.stats.ordersCompleted, hud.claimableOrders],
      derby: save.derby,
      // Claiming advances to the next Reef Goal (structural). Raw goal progress is NOT keyed; it is patched in place.
      claimedGoals: (save.claimedGoals ?? []).length,
      ocean: [
        hud.moonPhase, hud.festivalId, save.festivalCatches,
        activeSheet === 'guide' || activeSheet === 'shop' ? [save.museumFame, save.museumClaimed, save.museumDonated] : null
      ],
      drop6: [
        save.festivalTokens,
        (save.expeditions ?? []).map((e) => [e.id, e.routeId, e.fishUid, e.endsAt]),
        activeSheet === 'roster' ? this.expRouteId : null
      ],
      skill: [save.anglerSkill, save.skillRank, hud.titleName],
      gear: [save.lures, save.selectedLure, save.ownedBobbers, save.equippedBobber],
      d1: [save.trophies, save.crafted, save.endlessBest, save.endlessMutatorBests, save.leviathansDefeated, getWeekMutator().id],
      guide: activeSheet === 'guide' ? [save.achievements, save.equippedTitle, save.namedRares, save.junkCaught] : undefined,
      sh: activeSheet,
      tab: shopTab,
      sf: selectedFish?.uid ?? null,
      cz: [
        save.ownedDyes,
        save.ownedAccessories,
        selectedFish?.nickname ?? null,
        selectedFish?.dyeId ?? null,
        selectedFish?.accessoryId ?? null
      ],
      dz: hud.diveZone,
      dp: hud.diveMaxLineDepth,
      hc: hud.diveHookCapacity,
      dsm: hud.diveShieldMax,
      tu: hud.tugUnlocked,
      su: hud.steadyUnlocked,
      dives: save.divesCompleted,
      decor: save.activeDecor.length,
      ownDecor: save.ownedDecor.length,
      theme: save.activeTheme,
      ownTheme: save.ownedThemes.length,
      zones: save.unlockedZones.length,
      upg: save.upgrades,
      stored: save.storedFish.length,
      hatchery: activeSheet === 'roster' ? [
        save.breeding?.startedAt, hasRoom(save), breedingDuration(save),
        save.visitor?.dateKey, save.visitor?.claimed
      ] : null,
      roster: activeSheet === 'roster'
        // Bond tier (not raw xp): Mentor/feeding XP ticks must never cancel Sell/Donate confirms or reset scroll.
        ? getAllOwnedFish(save).map(f => [f.uid, f.nickname, getBondInfo(f).tier, f.morph, f.dyeId, f.accessoryId, f.trait])
        : undefined,

      lr: lastResult
        ? `${lastResult.zoneId}:${lastResult.catches.length}:${lastResult.snapped}:${lastResult.xpGained}:${lastResult.leveledUpTo ?? 0}:${lastResult.shieldBlocksUsed}:${lastResult.bossId ?? ''}:${lastResult.endlessScore ?? ''}`
        : '',
    };
    const gameKey = JSON.stringify(gameState);
    // Player-driven navigation/UI state is part of the stable key so tab and popover changes rebuild.
    const stableKey = gameKey + '|ui:' + JSON.stringify([
      this.rosterTab, this.guideTab, this.gearSubTab, this.tankSubTab, this.dockSubTab,
      this.speciesView, this.guideZoneFilter, this.openPopover, this.expandedFishUid,
      this.popoverRenamingUid, this.ecoExpanded
    ]);

    // Live state: bucketed so background ticks never rebuild the DOM every second.
    // Values that tick continuously and are patched in place by updateLiveAquariumTimers are
    // intentionally NOT keyed here: tank charge %, water clarity text, pending-pearl Collect
    // pill and the XP bar fill (plus pearls on the bare tank). During a feeding burst each
    // pellet grants charge (and sometimes XP) and fish shed pearls, so keying those values
    // destroyed/recreated the Feed fab and dock under the pointer. Key only values that change
    // DOM structure (tide blessing ready, clean suggestion, badges, hunger count, ...).
    const water = hud.waterQuality ?? 100;
    const liveKey = JSON.stringify({
      // Coarse affordability tier, not raw pearls: aquarium pearls credit every few seconds and a
      // full rebuild would swallow fast taps (haul "View Tank"/"Cast Again"). Haul keys nothing.
      p: getSheetPearlKey(activeSheet, hud.pearls, activeSheet ? this.collectPearlCosts(save) : []),
      st: hud.stamina,
      fr: hud.forageCooldownSec <= 0,
      hfc: hud.hungryFishCount,
      waterNeedsClean: water < WATER_CLEAN_SUGGEST_THRESHOLD,
      tideBlessingReady: hud.tideBlessingReady,
      tideChip: getTideChipState(hud).show,
      goalClaimable: hud.goalClaimable,
      activeRoleCount: hud.activeRoleCount,
      balancedReef: hud.balancedReef,
      oceanBreezeActive: hud.oceanBreezeSec > 0,
      harmonyReady: hud.harmonyScore >= HARMONY_STAMINA_REGEN_THRESHOLD,
      dockCount: notif.dockCount,
      rosterCount: notif.rosterCount,
      museumCount: notif.museumCount,
      eggReady: notif.eggReady,
      visitorClaimable: notif.visitorClaimable,
      readyExp: hud.readyExpeditions,
      dailyClaimable: hud.dailyClaimable,
      claimableOrders: hud.claimableOrders,
      derbyClaimable: notif.derbyClaimable,
      canTrainRank: notif.canTrainRank,
      hasHungryFish: notif.hasHungryFish,
      eligible: activeSheet === 'roster' ? eligibleParents(save, Date.now()).length : 0,
      synergies: activeSheet === 'roster' || activeSheet === 'dive_select'
        ? evaluateTankSynergies(save).activeIds.join(',')
        : '',
      ocean: [hud.moonPhase, hud.festivalId, hud.weatherId]
    });

    // Background ticks must never cancel a pending sale/donate confirmation or steal
    // focus/caret from a text box. Only a real game-state change resets the confirm.
    if (gameKey !== this.lastStateKey) this.confirmAction = null;
    this.lastStateKey = gameKey;
    const confirmTail = this.confirmReset + ':' +
      (this.confirmAction ? `${this.confirmAction.action}:${this.confirmAction.uid}` : '');
    // While confirming or typing, live ticks are held back from rebuilds (held renders patch
    // numbers in place). Pending pearls no longer force rebuilds at all: the Collect pill is
    // created/updated/removed in place by syncCollectPill.
    const holdLive = !!this.confirmAction || this.confirmReset || this.isEditingText();
    const holdBase = stableKey + ':' + confirmTail;
    const liveKeyFull = stableKey + '|live:' + liveKey + ':' + confirmTail;
    // Entering typing/confirm mode must not itself trigger a rebuild: if nothing structural changed
    // since the last actual render, keep the existing tree (and the focused input / pending Sure?).
    let key: string;
    if (holdLive && holdBase === this.renderedHoldBase) {
      key = this.lastHudKey;
    } else if (holdLive) {
      key = holdBase;
    } else {
      key = liveKeyFull;
    }
    if (key === this.lastHudKey) {
      // Held/unchanged render: patch live values in place wherever the elements are mounted.
      this.renderedHoldBase = holdBase;
      if (save.breeding) this.updateEggTimer(this.root, save.breeding);
      if ((save.expeditions ?? []).length > 0) this.updateExpeditionTimers(this.root, save);
      this.updateBondBars(save);
      this.updateReefGoalCard(save);
      if (hud.mode === 'aquarium') {
        this.updateLiveAquariumTimers(hud);
        this.updateHunger(save);
      }
      return;
    }
    this.lastHudKey = key;
    this.renderedHoldBase = holdBase;

    const scroll = sameSheet ? this.root.querySelector('.sheet-body')?.scrollTop : 0;
    this.root.innerHTML = '';
    this.clearLiveRefs();
    this.root.classList.toggle('photo-mode', this.photoMode);
    if (this.photoMode) {
      const stampInfo = {
        wingName: hud.activeTankName,
        themeName: THEME_MAP[save.activeTheme]?.name ?? 'Sunlit Lagoon',
        fishCount: save.tankFish.length,
        anglerLevel: save.level,
        titleName: hud.titleName,
        dateLabel: getDateKey()
      };
      const caption = formatPhotoCaption(stampInfo);
      const frameBtns = PHOTO_FRAMES.map(
        (f) =>
          `<button type="button" class="photo-frame-pill${f.id === this.photoFrame ? ' active' : ''}" data-frame="${f.id}">${escapeHtml(f.name)}</button>`
      ).join('');
      this.root.innerHTML = `
        <div class="photo-frame-overlay frame-${this.photoFrame}">
          ${
            this.photoStamp
              ? `<div class="photo-stamp-preview">
                   <div class="photo-stamp-primary">${escapeHtml(caption.primary)}</div>
                   <div class="photo-stamp-secondary">${escapeHtml(caption.secondary)}</div>
                 </div>`
              : ''
          }
        </div>
        <div class="photo-studio-bar">
          <div class="photo-frame-row">${frameBtns}</div>
          <div class="photo-bar">
            <button type="button" class="btn btn-ghost" id="btn-photo-stamp">Stamp: ${this.photoStamp ? 'On' : 'Off'}</button>
            <button type="button" class="btn btn-primary" id="btn-photo-save">Save Photo</button>
            <button type="button" class="btn btn-ghost" id="btn-photo-exit">Exit</button>
          </div>
        </div>
      `;
      this.root.querySelectorAll<HTMLButtonElement>('[data-frame]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.photoFrame = btn.dataset.frame as PhotoFrameId;
          this.refresh();
        });
      });
      this.root.querySelector('#btn-photo-stamp')?.addEventListener('click', () => {
        this.photoStamp = !this.photoStamp;
        this.refresh();
      });
      this.root.querySelector('#btn-photo-save')?.addEventListener('click', () => this.savePhoto(save, hud));
      this.root.querySelector('#btn-photo-exit')?.addEventListener('click', () => this.togglePhotoMode());
      return;
    }

    if (hud.mode === 'aquarium' && hud.arrangeMode) {
      const selectedLabel =
        hud.selectedDecorId && DECOR_MAP[hud.selectedDecorId]
          ? escapeHtml(DECOR_MAP[hud.selectedDecorId].name)
          : 'Tap decor to select';
      const hasLayout = Object.keys(save.decorLayout).length > 0;
      this.root.innerHTML = `
        <div class="arrange-banner">Arrange Mode · Drag decor left or right</div>
        <div class="arrange-bar">
          <span class="arrange-selected">${selectedLabel}</span>
          <button type="button" class="btn btn-ghost" id="btn-arrange-flip" ${!hud.selectedDecorId ? 'disabled' : ''}>Flip</button>
          <button type="button" class="btn btn-ghost" id="btn-arrange-reset" ${!hasLayout ? 'disabled' : ''}>Reset</button>
          <button type="button" class="btn btn-primary" id="btn-arrange-done">Done</button>
        </div>
      `;
      this.root.querySelector('#btn-arrange-flip')?.addEventListener('click', () => this.actions.onFlipSelectedDecor());
      this.root.querySelector('#btn-arrange-reset')?.addEventListener('click', () => this.actions.onResetDecorLayout());
      this.root.querySelector('#btn-arrange-done')?.addEventListener('click', () => this.actions.onToggleArrangeMode(false));
      return;
    }

    if (hud.mode === 'dive') {
      this.reelCoachActive = shouldShowDiveHint(save);
      this.renderDiveHUD(hud, this.reelCoachActive);
      return;
    }

    this.renderAquariumHUD(hud, save, notif, !activeSheet);

    // Quick actions only appear on the bare tank so they never overlap a sheet or the fish card.
    if (!activeSheet && !selectedFish) {
      const fabWrap = document.createElement('div');
      fabWrap.className = 'aquarium-actions';
      if (hud.pendingPearls > 0) {
        const colBtn = document.createElement('button');
        this.collectPillEl = colBtn;
        colBtn.type = 'button';
        colBtn.className = 'fab-pill collect';
        colBtn.innerHTML = `<span class="pearl-dot gold"></span> Collect +${hud.pendingPearls}`;
        colBtn.addEventListener('click', () => this.actions.onCollectAll());
        fabWrap.appendChild(colBtn);
      }

      if (hud.waterQuality < WATER_CLEAN_SUGGEST_THRESHOLD) {
        const cleanBtn = document.createElement('button');
        cleanBtn.type = 'button';
        cleanBtn.id = 'btn-clean';
        cleanBtn.className = 'fab-pill clean';
        cleanBtn.setAttribute('aria-label', 'Clean the tank water');
        cleanBtn.innerHTML = '<span>✨</span><span>Clean</span>';
        cleanBtn.addEventListener('click', () => this.actions.onCleanTank());
        fabWrap.appendChild(cleanBtn);
      }

      const feedBtn = document.createElement('button');
      feedBtn.type = 'button';
      const noFood = hud.food <= 0;
      const noFish = save.tankFish.length === 0;
      feedBtn.className = `fab-pill${noFood || noFish ? ' dimmed' : ''}`;
      feedBtn.setAttribute('aria-label', noFish
        ? 'Feed fish. No fish in this wing yet. Opens My Fish'
        : feedButtonLabel(hud.hungryFishCount, hud.food));
      feedBtn.innerHTML = `
        <span aria-hidden="true">🥣</span>
        <span>Feed (${hud.food})</span>
        ${hud.hungryFishCount > 0 ? `<span class="hungry-dot-badge" aria-hidden="true" title="${hud.hungryFishCount} hungry">${hud.hungryFishCount}</span>` : ''}
      `;
      feedBtn.addEventListener('click', () => {
        // Empty wing: onFeed explains with a toast and keeps the food; we also offer the way out.
        this.actions.onFeed();
        if (noFish && getEmptyWingGuidance(save).hasFishElsewhere) {
          this.goTo('roster', () => { this.rosterTab = 'fish'; });
        }
      });
      fabWrap.appendChild(feedBtn);

      if (hud.bait <= 0 || hud.food <= 0) {
        const forageBtn = document.createElement('button');
        forageBtn.type = 'button';
        forageBtn.id = 'btn-forage';
        const ready = hud.forageCooldownSec <= 0;
        forageBtn.className = ready ? 'fab-pill forage-ready' : 'fab-pill forage-wait';
        forageBtn.disabled = !ready;
        const label = document.createElement('span');
        label.textContent = ready
          ? 'Forage +1🪱 +1🥣'
          : `Forage ${Math.ceil(hud.forageCooldownSec)}s`;
        forageBtn.appendChild(label);
        forageBtn.addEventListener('click', () => this.actions.onForage());
        fabWrap.appendChild(forageBtn);
        this.forageBtnEl = forageBtn;
        this.forageLabelEl = label;
      }

      this.root.appendChild(fabWrap);
    }

    // Selected Fish Popover (centered above the dock)
    if (selectedFish && !activeSheet) {
      const pop = this.buildFishPopover(save, selectedFish);
      if (pop) this.root.appendChild(pop);
    }

    // Bottom Navigation Dock (five tabs). It stays above sheets so tabs switch in one tap;
    // only the post-dive haul modal covers it.
    const dock = document.createElement('nav');
    dock.className = `bottom-dock${activeSheet === 'haul' ? ' dock-under' : ''}`;
    dock.setAttribute('aria-label', 'Main navigation');
    const rosterActive = activeSheet === 'roster' || activeSheet === 'customize';
    const dockBadge = (cls: string, label: string): string =>
      `<span class="dock-badge ${cls}" role="img" aria-label="${label}"></span>`;
    dock.innerHTML = `
      <button type="button" class="dock-btn${activeSheet === null ? ' active' : ''}" data-nav="tank"${activeSheet === null ? ' aria-current="page"' : ''}>
        ${ICONS.tank}<span>Tank</span>
      </button>
      <button type="button" class="dock-btn${rosterActive ? ' active' : ''}" data-nav="roster"${rosterActive ? ' aria-current="page"' : ''}>
        ${ICONS.fish}<span>My Fish</span>
        ${notif.rosterCount > 0 ? dockBadge('mint', 'Ready to collect') : notif.hasHungryFish ? dockBadge('amber', 'Hungry fish') : ''}
      </button>
      <button type="button" class="dock-btn dive-cta${activeSheet === 'dive_select' ? ' active' : ''}${hud.tideBlessingReady ? ' blessed' : ''}" data-nav="dive_select"${activeSheet === 'dive_select' ? ' aria-current="page"' : ''}
        ${hud.tideBlessingReady ? 'aria-label="Cast. Blessed Cast ready"' : ''}>
        ${ICONS.cast}<span>Cast</span>
        ${hud.tideBlessingReady ? '<span class="dock-spark" aria-hidden="true">✨</span>' : ''}
      </button>
      <button type="button" class="dock-btn${activeSheet === 'shop' ? ' active' : ''}" data-nav="shop"${activeSheet === 'shop' ? ' aria-current="page"' : ''}>
        ${ICONS.shop}<span>Shop</span>
        ${notif.dockCount > 0 ? dockBadge('mint', 'Rewards ready') : ''}
      </button>
      <button type="button" class="dock-btn${activeSheet === 'guide' ? ' active' : ''}" data-nav="guide"${activeSheet === 'guide' ? ' aria-current="page"' : ''}
        title="${hud.discoveredCount}/${hud.totalSpecies} species discovered">
        ${ICONS.guide}<span>Log</span>
        ${notif.museumCount > 0 ? dockBadge('mint', 'Museum reward ready') : ''}
      </button>
    `;
    dock.querySelectorAll<HTMLButtonElement>('.dock-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nav = btn.dataset.nav;
        this.openPopover = null;
        this.confirmReset = false;
        this.confirmAction = null;
        if (nav === 'tank') this.actions.onOpenSheet(null);
        else this.actions.onOpenSheet(nav as ActiveSheet);
      });
    });
    this.root.appendChild(dock);

    if (activeSheet) {
      this.renderSheet(save, hud, activeSheet, shopTab, lastResult, selectedFish, notif);
      this.updateHunger(save);
      if (save.breeding) this.updateEggTimer(this.root, save.breeding);
      const body = this.root.querySelector('.sheet-body');
      if (body && scroll) body.scrollTop = scroll;
    }
    this.applyPendingFocus();
  }

  /** Collapsing a rename UI must never lose a typed name: commit any pending draft first. */
  private commitDraft(fish: FishInstance): void {
    const draft = this.drafts.get(fish.uid);
    this.drafts.delete(fish.uid);
    if (draft !== undefined && draft.trim().slice(0, 16) !== (fish.nickname ?? '')) {
      this.actions.onRenameFish(fish.uid, draft);
    }
  }

  /** Focus a nickname input that was just revealed by the rename toggle / More drawer. */
  private applyPendingFocus(): void {
    const uid = this.focusNickUid;
    if (!uid) return;
    this.focusNickUid = null;
    const input = Array.from(this.root.querySelectorAll<HTMLInputElement>('input[data-nick-input]'))
      .find((el) => el.dataset.nickInput === uid);
    input?.focus();
  }

  private buildFishPopover(save: SaveState, fish: FishInstance): HTMLElement | null {
    const sp = SPECIES_MAP[fish.speciesId];
    if (!sp) return null;
    const meta = RARITY_META[sp.rarity];
    const hunger = Math.max(0, Math.min(100, Math.round(fish.hunger)));
    const isHungry = fish.hunger < HUNGRY_THRESHOLD;
    const pop = document.createElement('div');
    pop.className = 'fish-popover';
    const puid = escapeHtml(fish.uid);
    const canSell = getAllOwnedFish(save).length > 1;
    const trait = TRAIT_MAP[getFishTrait(fish)];
    const confirming = this.confirmAction?.action === 'sell' && this.confirmAction.uid === fish.uid;
    const atHome = isFishAtHomeInTheme(fish.speciesId, save.activeTheme);
    const role = getSpeciesTankRole(sp);
    const renaming = this.popoverRenamingUid === fish.uid || this.drafts.has(fish.uid);
    pop.innerHTML = `
      <button type="button" class="fish-popover-close" aria-label="Close">×</button>
      <div class="fish-popover-head">
        <button type="button" class="fish-popover-thumb" data-act="customize" aria-label="Dress up ${escapeHtml(sp.name)}">
          <img src="${fishThumb(fish, sp)}" alt="${escapeHtml(sp.name)}" />
        </button>
        <div class="fish-popover-info">
          <div class="fish-popover-titlerow">
            <div class="fish-popover-title">${escapeHtml(fish.nickname || sp.name)}</div>
            <button type="button" class="fish-rename-toggle" data-act="rename-toggle" aria-label="Rename fish" aria-expanded="${renaming}">✏️</button>
          </div>
          ${fish.nickname ? `<div class="fish-popover-meta">${escapeHtml(sp.name)}</div>` : ''}
          <div class="fish-popover-meta fish-popover-tags">
            <span class="badge" style="color:${meta.color};background:${meta.bg};">${meta.label}</span>
            <span class="trait-badge">${trait.icon} ${escapeHtml(trait.label)}</span>
            ${atHome ? '<span class="at-home-badge" title="At home in this theme">🏡 At Home</span>' : ''}
            ${roleBadge(role)}
          </div>
          <div class="role-hint" title="${escapeHtml(role.description)}">${escapeHtml(role.shortDesc)}</div>
          <div class="fish-popover-meta">
            ${Math.round(sp.baseSize * fish.sizeFactor * 0.6)}cm · +${sp.pearlRate}/min ·
            <span class="${isHungry ? 'rate-dim' : ''}">${isHungry ? 'Hungry' : 'Fed'} ${hunger}%</span>
          </div>
        </div>
      </div>
      ${renaming ? `<div class="nick-row">
        <input class="nick-input" maxlength="16" placeholder="Nickname" aria-label="Nickname for ${escapeHtml(sp.name)}" data-nick-input="${puid}">
        <button type="button" class="btn btn-ghost" data-act="rename">Save</button>
      </div>` : ''}
      ${bondRow(fish)}
      <div class="popover-actions popover-actions-3">
        <button type="button" class="btn btn-primary" data-act="feed-fish" aria-label="Feed ${escapeHtml(fish.nickname || sp.name)}">🥣 Feed</button>
        <button type="button" class="btn btn-ghost" data-act="customize">Dress Up</button>
        <button type="button" class="btn btn-danger${confirming ? ' confirm-release' : ''}" data-act="sell"
          ${canSell ? '' : 'disabled'}>${confirming ? 'Sure?' : 'Sell'} +${sp.sellValue}</button>
      </div>
    `;
    this.registerBondRefs(pop, fish.uid);
    pop.querySelector('.fish-popover-close')?.addEventListener('click', () => {
      this.confirmAction = null;
      this.actions.onClearSelectedFish();
    });
    const nickInput = pop.querySelector<HTMLInputElement>('.nick-input');
    if (nickInput) {
      const commitNick = this.wireNickInput(nickInput, fish);
      pop.querySelector('[data-act="rename"]')?.addEventListener('click', () => {
        // Close the rename row first so the commit-triggered render shows the saved name.
        this.popoverRenamingUid = null;
        commitNick();
        this.refresh();
      });
    }
    pop.querySelector('[data-act="rename-toggle"]')?.addEventListener('click', () => {
      if (renaming) {
        this.commitDraft(fish);
        this.popoverRenamingUid = null;
      } else {
        this.popoverRenamingUid = fish.uid;
        this.focusNickUid = fish.uid;
      }
      this.refresh();
    });
    pop.querySelectorAll('[data-act="customize"]').forEach((el) =>
      el.addEventListener('click', () => {
        this.confirmAction = null;
        this.actions.onCustomizeFish(fish.uid);
      })
    );
    pop.querySelector('[data-act="feed-fish"]')?.addEventListener('click', () => {
      this.confirmAction = null;
      this.actions.onFeedFish(fish.uid);
    });
    pop.querySelector('[data-act="sell"]')?.addEventListener('click', () => {
      if (!confirming && fishNeedsReleaseConfirm(fish)) {
        this.confirmAction = { action: 'sell', uid: fish.uid };
        this.refresh();
        return;
      }
      this.confirmAction = null;
      this.actions.onReleaseFish(fish.uid);
    });
    return pop;
  }

  private isEditingText(): boolean {
    const el = document.activeElement;
    return (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) && this.root.contains(el);
  }

  /**
   * Wires a fish nickname input. Typing is buffered in `drafts` so UI ticks never lose it;
   * Enter or the Save button commits immediately, and blurring auto-commits after a short
   * delay so a typed name is never lost by tapping elsewhere. Clicks on buttons run first
   * and cancel or supersede the pending blur commit. Returns the commit function.
   */
  private wireNickInput(input: HTMLInputElement, fish: FishInstance): () => boolean {
    const uid = fish.uid;
    input.value = this.drafts.get(uid) ?? fish.nickname ?? '';
    let blurTimer: number | null = null;
    const clearTimer = () => {
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
    };
    const commit = (): boolean => {
      clearTimer();
      const raw = input.value;
      const next = raw.trim().slice(0, 16);
      const prev = fish.nickname ?? '';
      this.drafts.delete(uid);
      if (next === prev) return false;
      this.confirmAction = null;
      this.actions.onRenameFish(uid, raw);
      return true;
    };
    input.addEventListener('input', () => {
      this.drafts.set(uid, input.value);
      clearTimer();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (commit()) this.refresh();
      } else if (e.key === 'Escape') {
        // Cancel only the edit: stop the bubbling Escape from also closing the popover/sheet
        // (the blur below clears activeElement, so the window handler would no longer see an input).
        e.stopPropagation();
        clearTimer();
        this.drafts.delete(uid);
        input.value = fish.nickname ?? '';
        input.blur();
      }
    });
    input.addEventListener('blur', () => {
      clearTimer();
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        if (!this.drafts.has(uid)) return;
        if (commit()) this.refresh();
      }, 110);
    });
    return commit;
  }

  private refresh(): void {
    if (this.lastArgs) this.render(...this.lastArgs);
  }

  private togglePhotoMode(): void {
    this.openPopover = null;
    this.confirmReset = false;
    this.confirmAction = null;
    this.photoMode = !this.photoMode;
    this.actions.onPhotoModeChanged(this.photoMode);
    this.refresh();
  }

  exitPhotoMode(): void {
    if (!this.photoMode) return;
    this.photoMode = false;
    this.actions.onPhotoModeChanged(false);
  }

  private savePhoto(save: SaveState, hud: HudSnapshot): void {
    const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) return this.showToast('Photo unavailable');
    const stampInfo = {
      wingName: hud.activeTankName,
      themeName: THEME_MAP[save.activeTheme]?.name ?? 'Sunlit Lagoon',
      fishCount: save.tankFish.length,
      anglerLevel: save.level,
      titleName: hud.titleName,
      dateLabel: getDateKey()
    };
    try {
      const composed = composeTankPhoto(canvas, { frame: this.photoFrame, showStamp: this.photoStamp }, stampInfo);
      composed.toBlob((blob) => {
        if (!blob) return this.showToast('Photo unavailable');
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `tideglass-${save.activeTankId}-${Date.now()}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1500);
        this.actions.onPhotoSaved();
        this.showToast('Photo saved!');
      }, 'image/png');
    } catch {
      this.showToast('Photo unavailable');
    }
  }

  /** Jump to a sheet from HUD chrome: close transient UI first, then set tab state, then open. */
  private goTo(sheet: ActiveSheet, prep?: () => void): void {
    this.openPopover = null;
    this.confirmReset = false;
    this.confirmAction = null;
    prep?.();
    this.actions.onOpenSheet(sheet);
  }

  private goToShop(tab: ShopTab, prep?: () => void): void {
    this.openPopover = null;
    this.confirmReset = false;
    this.confirmAction = null;
    prep?.();
    this.actions.onSetShopTab(tab);
    this.actions.onOpenSheet('shop');
  }

  private togglePopover(kind: Exclude<HudPopover, null>): void {
    this.openPopover = this.openPopover === kind ? null : kind;
    this.confirmReset = false;
    this.confirmAction = null;
    this.refresh();
  }

  private renderAquariumHUD(hud: HudSnapshot, save: SaveState, notif: ReturnType<typeof getNotificationSummary>, showChips = false): void {
    const tierMeta = GEAR_TIER_META[hud.rodTier];
    const xpPct = getXpBarPercent(hud.level, hud.xp, hud.xpForNext, MAX_PLAYER_LEVEL);
    const showRegen = hud.stamina < hud.maxStamina && hud.staminaRegenSec > 0;
    const moon = MOON_MAP[hud.moonPhase];
    const weather = WEATHER_MAP[hud.weatherId];
    const fest = FESTIVAL_MAP[hud.festivalId];
    const popover = this.openPopover;
    const anglerLabel =
      `Level ${hud.level} ${hud.rodTitle}. ${hud.skillRankName} angler, skill ${hud.anglerSkill} of ${hud.skillCap}` +
      `${hud.titleName ? `. Title: ${hud.titleName}` : ''}` +
      `${notif.dockCount > 0 ? `. ${notif.dockCount} dock reward${notif.dockCount === 1 ? '' : 's'} ready` : ''}`;
    const dockChip = notif.dockCount > 0
      ? `<span class="angler-chip">${notif.canTrainRank && notif.dockCount === 1 ? 'Train!' : `${notif.dockCount} Ready`}</span>`
      : '';
    const supplyCell = (icon: string, value: number, title: string, id: string): string =>
      value <= 0
        ? `<button type="button" class="res-seg res-empty res-link" id="${id}" title="${title} - get more" aria-label="${title}: none. Open supplies shop"><span>${icon}</span><span>0</span></button>`
        : `<span class="res-seg" title="${title}"><span>${icon}</span><span>${value}</span></span>`;
    const multiWing = save.unlockedTanks.filter((tid) => !!TANK_MAP[tid]).length > 1;
    const wingShort = TANK_MAP[save.activeTankId]?.shortName ?? 'Wing';

    if (popover) {
      const scrim = document.createElement('div');
      scrim.className = 'hud-scrim';
      scrim.addEventListener('click', () => {
        this.dismissTransientUI();
      });
      this.root.appendChild(scrim);
    }

    const top = document.createElement('div');
    top.className = 'hud-top hud-top-stacked hud-top-v2';
    top.innerHTML = `
      <div class="hud-top-bar">
        <button type="button" class="angler-badge" id="btn-angler" title="${escapeHtml(anglerLabel)}" aria-label="${escapeHtml(anglerLabel)}">
          <span class="level-pill" style="color:${tierMeta.color};border-color:${tierMeta.color}66;background:${tierMeta.bg};">LV ${hud.level}</span>
          <span class="angler-xp" aria-hidden="true">
            <span class="level-xp-bar"><span class="level-xp-fill" style="width:${xpPct}%;background:${tierMeta.color};box-shadow:0 0 8px ${tierMeta.color}99;"></span></span>
          </span>
          ${dockChip}
        </button>
        <div class="hud-pearl-pill" title="Pearls">
          <span class="pearl-dot res-pearl"></span>
          <span id="hud-pearls">${hud.pearls}</span>
        </div>
        <div class="hud-right">
          <button type="button" class="ocean-chip${popover === 'ocean' ? ' open' : ''}" id="btn-ocean" aria-expanded="${popover === 'ocean'}" aria-haspopup="dialog"
            aria-label="Ocean sky: ${escapeHtml(`${moon.name}, ${weather.name}, ${fest.name}`)}" title="${escapeHtml(`${moon.name} · ${weather.name} · ${fest.name}`)}">
            <span>${moon.icon}</span><span>${weather.icon}</span><span>${fest.icon}</span>
          </button>
          <button type="button" class="icon-btn" id="btn-mute" aria-label="Toggle sound">
            ${hud.muted ? ICONS.soundOff : ICONS.soundOn}
          </button>
          <button type="button" class="icon-btn${popover === 'tools' ? ' open' : ''}" id="btn-tank-menu" aria-label="Tank tools" aria-expanded="${popover === 'tools'}" aria-haspopup="menu" title="Tank tools">
            ${ICONS.tools}
          </button>
        </div>
      </div>
      <div class="hud-resource-bar" role="group" aria-label="Supplies">
        ${supplyCell('🪱', hud.bait, 'Bait worms (1 per cast)', 'btn-res-bait')}
        <span class="res-div" aria-hidden="true"></span>
        ${supplyCell('🥣', hud.food, 'Fish food', 'btn-res-food')}
        <span class="res-div" aria-hidden="true"></span>
        <span class="res-seg res-stamina${hud.stamina <= 0 ? ' res-empty' : ''}" title="Angler stamina">
          <span>⚡</span><span>${hud.stamina}/${hud.maxStamina}</span>
          <span class="res-sub" id="stamina-regen" style="display:${showRegen ? 'inline' : 'none'}">${showRegen ? `+1 ${Math.ceil(hud.staminaRegenSec)}s` : ''}</span>
        </span>
        ${multiWing
          ? `<button type="button" class="wing-menu-btn${popover === 'wings' ? ' open' : ''}" id="btn-wing-menu" aria-expanded="${popover === 'wings'}" aria-haspopup="menu" aria-label="Switch tank wing, current ${escapeHtml(wingShort)}">${escapeHtml(wingShort)} ▾</button>`
          : ''}
      </div>
      <div class="hud-chip-row" id="hud-chip-row" hidden></div>
      ${popover === 'ocean' ? this.oceanPopoverHtml(hud) : ''}
      ${popover === 'tools' ? this.toolsPopoverHtml(hud, save) : ''}
      ${popover === 'wings' ? this.wingPopoverHtml(save) : ''}
    `;

    this.root.appendChild(top);
    this.pearlCountEl = top.querySelector('#hud-pearls');
    this.xpFillEl = top.querySelector('.level-xp-fill');
    this.staminaRegenEl = top.querySelector('#stamina-regen');

    if (showChips) this.buildHudChips(top.querySelector<HTMLElement>('#hud-chip-row'), hud, save);
    else top.querySelector('#hud-chip-row')?.remove();

    top.querySelector('#btn-angler')?.addEventListener('click', () => {
      this.goToShop('angler', () => {
        this.dockSubTab = notif.canTrainRank && notif.dockCount === 1 ? 'trainer' : 'tasks';
      });
    });
    top.querySelector('#btn-ocean')?.addEventListener('click', () => this.togglePopover('ocean'));
    top.querySelector('#btn-tank-menu')?.addEventListener('click', () => this.togglePopover('tools'));
    top.querySelector('#btn-wing-menu')?.addEventListener('click', () => this.togglePopover('wings'));
    top.querySelector('#btn-mute')?.addEventListener('click', () => this.actions.onToggleMute());
    top.querySelectorAll<HTMLButtonElement>('#btn-res-bait, #btn-res-food').forEach((btn) =>
      btn.addEventListener('click', () => this.goToShop('supplies'))
    );

    // Ocean popover
    top.querySelector('[data-ocean-log]')?.addEventListener('click', () => {
      this.goTo('guide', () => {
        this.guideTab = 'ocean';
      });
    });
    // Tools popover
    top.querySelector('[data-tool="photo"]')?.addEventListener('click', () => this.togglePhotoMode());
    top.querySelector('[data-tool="ambience"]')?.addEventListener('click', () => this.actions.onToggleAmbience());
    top.querySelector('[data-tool="music"]')?.addEventListener('click', () => this.actions.onCycleMusicShell());
    top.querySelector('[data-tool="arrange"]')?.addEventListener('click', () => {
      if (save.activeDecor.length === 0) return;
      this.openPopover = null;
      this.confirmReset = false;
      this.actions.onToggleArrangeMode(true);
    });
    top.querySelector('[data-tool="titles"]')?.addEventListener('click', () => {
      this.goTo('guide', () => {
        this.guideTab = 'awards';
      });
    });
    top.querySelector('[data-tool="reset"]')?.addEventListener('click', () => {
      if (!this.confirmReset) {
        this.confirmReset = true;
        this.confirmAction = null;
        this.refresh();
        return;
      }
      this.confirmReset = false;
      this.openPopover = null;
      this.actions.onResetSave();
    });
    // Wing popover
    top.querySelectorAll<HTMLButtonElement>('[data-wing]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tid = btn.dataset.wing as TankId;
        this.openPopover = null;
        this.actions.onSwitchTank(tid);
        this.refresh();
      });
    });
  }

  /**
   * Compact chip row under the top HUD (bare tank only): equipped title, Tide Blessing charge,
   * Ocean Breeze countdown and the onboarding next-goal chip. Which chips exist is keyed;
   * the Tide % and breeze countdown are patched in place by updateLiveAquariumTimers.
   */
  private buildHudChips(row: HTMLElement | null, hud: HudSnapshot, save: SaveState): void {
    if (!row) return;
    const mk = (cls: string, html: string, onClick: () => void, label: string): HTMLButtonElement => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `hud-chip ${cls}`;
      btn.setAttribute('aria-label', label);
      btn.innerHTML = html;
      btn.addEventListener('click', onClick);
      row.appendChild(btn);
      return btn;
    };
    if (hud.titleName) {
      const t = escapeHtml(hud.titleName);
      mk('hud-chip-title', `<span aria-hidden="true">🏅</span><span class="hud-chip-text">${t}</span>`,
        () => this.goTo('guide', () => { this.guideTab = 'awards'; }), `Title: ${hud.titleName}`);
    }
    const tide = getTideChipState(hud);
    if (tide.show) {
      const btn = mk(`hud-chip-tide${tide.ready ? ' ready' : ''}`,
        `<span aria-hidden="true">✨</span><span class="hud-chip-text" data-hud-tide>${escapeHtml(tide.text)}</span>`,
        () => this.goTo('roster', () => { this.rosterTab = 'fish'; }),
        tide.ready ? 'Blessed cast ready. Open tank ecosystem' : 'Tide Blessing charge. Open tank ecosystem');
      this.tideChipTextEl = btn.querySelector('[data-hud-tide]');
    }
    const breeze = getBreezeChipState(hud.oceanBreezeSec);
    if (breeze.show) {
      const btn = mk('hud-chip-breeze',
        `<span aria-hidden="true">🌊</span><span class="hud-chip-text" data-hud-breeze>${escapeHtml(breeze.text)}</span>`,
        () => this.goTo('roster', () => { this.rosterTab = 'fish'; }), 'Ocean Breeze active. Open tank ecosystem');
      this.breezeChipTextEl = btn.querySelector('[data-hud-breeze]');
    }
    const goal = getNextGoalChip(save);
    if (goal) {
      mk(`hud-chip-goal${goal.claimable ? ' ready' : ''}`,
        `<span class="hud-chip-text">${escapeHtml(goal.label)}</span>`,
        () => {
          if (goal.claimable) {
            this.actions.onClaimReefGoal();
          } else {
            this.goToShop('angler', () => { this.dockSubTab = 'tasks'; });
          }
        }, goal.claimable ? `Goal ready: ${goal.title}. Claim reward` : `Next goal: ${goal.title}. Open Dock tasks`);
    }
    if (row.childElementCount === 0) row.remove();
    else row.hidden = false;
  }

  private oceanPopoverHtml(hud: HudSnapshot): string {
    const moon = MOON_MAP[hud.moonPhase];
    const weather = WEATHER_MAP[hud.weatherId];
    const fest = FESTIVAL_MAP[hud.festivalId];
    return `
      <div class="hud-popover ocean-popover" role="dialog" aria-label="Ocean sky">
        <div class="pop-row"><span class="pop-ico">${moon.icon}</span><div class="pop-text"><strong>${escapeHtml(moon.name)}</strong><span>${escapeHtml(describeMoon(moon))}</span></div></div>
        <div class="pop-row"><span class="pop-ico">${weather.icon}</span><div class="pop-text"><strong>${escapeHtml(weather.name)}</strong><span>${escapeHtml(describeWeather(weather))}</span></div></div>
        <div class="pop-row"><span class="pop-ico">${fest.icon}</span><div class="pop-text"><strong>${escapeHtml(fest.name)} <em class="pop-tokens">🎟️ ${hud.festivalTokens}</em></strong><span>${escapeHtml(fest.boon)}</span></div></div>
        <button type="button" class="btn btn-ghost pop-link" data-ocean-log>Full Ocean Log →</button>
      </div>`;
  }

  private toolsPopoverHtml(hud: HudSnapshot, save: SaveState): string {
    const noDecor = save.activeDecor.length === 0;
    const ambOn = save.ambienceOn !== false;
    const ownsShell = save.ownedDecor.includes('music_shell');
    const shellPlaced = save.activeDecor.includes('music_shell');
    const musicRow = ownsShell
      ? `<button type="button" class="pop-item" role="menuitem" data-tool="music">
          <span class="pop-ico">🐚</span><span class="pop-label">Music Shell: ${escapeHtml(musicTrackName(save.musicShellTrack ?? 0))}<small>${shellPlaced ? 'Tap to change tune' : 'Place it in the tank to hear it'}</small></span>
        </button>`
      : '';
    return `
      <div class="hud-popover tools-popover" role="menu" aria-label="Tank tools">
        <button type="button" class="pop-item" role="menuitemcheckbox" aria-checked="${ambOn}" data-tool="ambience">
          <span class="pop-ico">🌊</span><span class="pop-label">Ocean Ambience<small>${ambOn ? 'On' : 'Off'}</small></span>
        </button>
        ${musicRow}
        <div class="pop-divider" role="separator"></div>
        <button type="button" class="pop-item" role="menuitem" data-tool="photo"><span class="pop-ico">📷</span><span class="pop-label">Photo Studio</span></button>
        <button type="button" class="pop-item" role="menuitem" data-tool="arrange"${noDecor ? ' disabled' : ''}>
          <span class="pop-ico">🧭</span><span class="pop-label">Arrange Decor${noDecor ? '<small>Place decor from the Shop first</small>' : ''}</span>
        </button>
        <button type="button" class="pop-item" role="menuitem" data-tool="titles">
          <span class="pop-ico">🏅</span><span class="pop-label">Titles<small>${hud.titleName ? escapeHtml(hud.titleName) : 'Choose Title'}</small></span>
        </button>
        <div class="pop-divider" role="separator"></div>
        <button type="button" class="pop-item pop-danger${this.confirmReset ? ' confirm-release' : ''}" role="menuitem" data-tool="reset">
          <span class="pop-ico">⚠️</span><span class="pop-label">${this.confirmReset ? 'Tap again to reset all progress' : 'Reset Tank &amp; Progress'}</span>
        </button>
      </div>`;
  }

  private wingPopoverHtml(save: SaveState): string {
    const items = save.unlockedTanks
      .filter((tid) => !!TANK_MAP[tid])
      .map((tid) => {
        const snap = getTankWingSnapshot(save, tid);
        const active = tid === save.activeTankId;
        return `<button type="button" class="pop-item${active ? ' active' : ''}" role="menuitem" data-wing="${tid}"${active ? ' aria-current="true" disabled' : ''}>
          <span class="pop-label">${escapeHtml(TANK_MAP[tid].name)}<small>${snap?.fish.length ?? 0} fish${active ? ' · viewing' : ''}</small></span>
        </button>`;
      })
      .join('');
    return `<div class="hud-popover wing-popover" role="menu" aria-label="Tank wings">${items}</div>`;
  }

  private renderDiveHUD(hud: HudSnapshot, showHint: boolean): void {
    const zone = ZONE_MAP[hud.diveZone];
    const top = document.createElement('div');
    top.className = 'hud-top';
    top.innerHTML = `
      <div class="dive-hud">
        <div class="dive-hud-row">
          <div class="o2-wrap">
            <div class="o2-fill" id="line-fill" style="width:0%"></div>
            <div class="o2-label" id="line-label">LINE 0m / ${hud.diveMaxLineDepth}m</div>
          </div>
          <button class="surface-btn" id="btn-reel">Reel ↑</button>
        </div>
        <div class="dive-hud-row">
          <div class="hud-group dive-stats-group">
            <div class="pill dive-stat-pill">
              <span style="color:${zone.badgeColor}">●</span>
              <span id="dive-phase">↓ SINKING</span>
            </div>
            <div class="pill dive-stat-pill">
              <span>🪝</span>
              <span id="dive-catches">0/${hud.diveHookCapacity}</span>
            </div>
            <div class="pill dive-stat-pill">
              <span class="pearl-dot" style="width:11px;height:11px;"></span>
              <span id="dive-pearls">0</span>
            </div>
            ${
              hud.diveShieldMax > 0
                ? `<div class="pill dive-stat-pill shield-pill" title="Iron Leader Shield charges">
                    <span>🛡️</span>
                    <span id="dive-shield">${hud.diveShieldCharges}</span>
                  </div>`
                : ''
            }
          </div>
        </div>
        <div class="boss-bar" id="boss-bar" hidden>
          <div class="boss-name" id="boss-name"></div>
          <div class="boss-status" id="boss-status"></div>
          <div class="boss-telegraph"><span id="boss-telegraph-fill"></span></div>
        </div>
        ${showHint ? `<div class="dive-hint dive-hint-coach">Drag left/right to steer · Dodge hazards<br>Fish bite on the way up too - let the line sink before you Reel</div>` : ''}
      </div>
    `;
    this.root.appendChild(top);

    const abilityBar = document.createElement('div');
    abilityBar.className = 'dive-ability-bar';
    abilityBar.innerHTML = `
      <button class="ability-btn" id="btn-tug" type="button">
        <span class="ability-icon">💨</span>
        <span class="ability-text">
          <span class="ability-name">Tug</span>
          <span class="ability-sub" id="tug-sub">LV ${TUG_ABILITY?.unlockLevel ?? 5}</span>
        </span>
      </button>
      <button class="ability-btn" id="btn-steady" type="button">
        <span class="ability-icon">⚓</span>
        <span class="ability-text">
          <span class="ability-name">Steady</span>
          <span class="ability-sub" id="steady-sub">LV ${STEADY_ABILITY?.unlockLevel ?? 12}</span>
        </span>
      </button>
    `;
    this.root.appendChild(abilityBar);

    this.lineFillEl = top.querySelector('#line-fill');
    this.lineLabelEl = top.querySelector('#line-label');
    this.phaseEl = top.querySelector('#dive-phase');
    this.divePearlEl = top.querySelector('#dive-pearls');
    this.diveCatchEl = top.querySelector('#dive-catches');
    this.diveShieldEl = top.querySelector('#dive-shield');
    this.reelBtnEl = top.querySelector('#btn-reel');
    this.tugBtnEl = abilityBar.querySelector('#btn-tug');
    this.tugSubEl = abilityBar.querySelector('#tug-sub');
    this.bossBarEl = top.querySelector('#boss-bar');
    this.bossNameEl = top.querySelector('#boss-name');
    this.bossStatusEl = top.querySelector('#boss-status');
    this.bossTelegraphFillEl = top.querySelector('#boss-telegraph-fill');
    this.steadyBtnEl = abilityBar.querySelector('#btn-steady');
    this.steadySubEl = abilityBar.querySelector('#steady-sub');
    this.diveAbilityBarEl = abilityBar;

    this.reelBtnEl?.addEventListener('click', () => this.actions.onReelNow());
    this.tugBtnEl?.addEventListener('click', () => this.actions.onTriggerTug());
    this.steadyBtnEl?.addEventListener('click', () => this.actions.onTriggerSteady());
    this.updateDiveGauges(hud);
  }

  private renderSheet(
    save: SaveState,
    hud: HudSnapshot,
    sheet: ActiveSheet,
    shopTab: ShopTab,
    lastResult: DiveResult | null,
    selectedFish: FishInstance | null,
    notif: ReturnType<typeof getNotificationSummary>
  ): void {
    const backdrop = document.createElement('div');
    // The dock stays above every sheet except the post-dive haul modal.
    backdrop.className = `sheet-backdrop${sheet === 'haul' ? ' haul' : ' with-dock'}`;
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop && sheet !== 'haul') {
        this.confirmReset = false;
        this.confirmAction = null;
        this.actions.onOpenSheet(null);
      }
    });

    const panel = document.createElement('div');
    panel.className = 'sheet';
    panel.innerHTML = `<div class="sheet-handle"></div>`;

    if (sheet === 'dive_select') {
      this.fillDiveSelect(panel, save, hud);
    } else if (sheet === 'haul' && lastResult) {
      this.fillHaulSheet(panel, save, lastResult);
    } else if (sheet === 'guide') {
      this.fillGuideSheet(panel, save, notif);
    } else if (sheet === 'shop') {
      this.fillShopSheet(panel, save, hud, shopTab, notif);
    } else if (sheet === 'roster') {
      this.fillRosterSheet(panel, save, hud, notif);
    } else if (sheet === 'customize') {
      this.fillCustomizeSheet(panel, save, selectedFish);
    }

    backdrop.appendChild(panel);
    this.root.appendChild(backdrop);
  }

  private makeHeader(title: string, subtitle: string, showClose = true): HTMLElement {
    const header = document.createElement('div');
    header.className = 'sheet-header';
    header.innerHTML = `
      <div class="sheet-header-text">
        <h2 class="sheet-title">${title}</h2>
        <div class="sheet-subtitle">${subtitle}</div>
      </div>
      ${showClose ? `<button type="button" class="sheet-close" aria-label="Close">×</button>` : ''}
    `;
    header.querySelector('.sheet-close')?.addEventListener('click', () => {
      this.confirmReset = false;
      this.confirmAction = null;
      this.actions.onOpenSheet(null);
    });
    return header;
  }

  /** Reset transient confirmations whenever the player switches a tab or pill. */
  private switchView(apply: () => void): void {
    this.openPopover = null;
    this.confirmReset = false;
    this.confirmAction = null;
    apply();
    this.refresh();
  }

  private makeTabs<T extends string>(
    cols: 3 | 4,
    defs: { id: T; label: string; dot?: boolean }[],
    current: T,
    onPick: (id: T) => void
  ): HTMLElement {
    const tabs = document.createElement('div');
    tabs.className = `tabs tabs-${cols}`;
    tabs.setAttribute('role', 'tablist');
    for (const def of defs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tab-btn${current === def.id ? ' active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(current === def.id));
      btn.innerHTML = `<span>${escapeHtml(def.label)}</span>${def.dot ? '<span class="tab-dot" role="img" aria-label="Ready"></span>' : ''}`;
      btn.addEventListener('click', () => {
        if (current === def.id) return;
        this.switchView(() => onPick(def.id));
      });
      tabs.appendChild(btn);
    }
    return tabs;
  }

  private makePills<T extends string>(
    defs: { id: T; label: string }[],
    current: T,
    onPick: (id: T) => void,
    label: string
  ): HTMLElement {
    const bar = document.createElement('div');
    bar.className = 'sub-pills';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', label);
    for (const def of defs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sub-pill${current === def.id ? ' active' : ''}`;
      btn.setAttribute('aria-pressed', String(current === def.id));
      btn.textContent = def.label;
      btn.addEventListener('click', () => {
        if (current === def.id) return;
        this.switchView(() => onPick(def.id));
      });
      bar.appendChild(btn);
    }
    return bar;
  }

  /**
   * Lure picker options grouped into "Ready" and one "Unlocks at <Rank>" group per locked rank.
   * Locked lures are disabled options (B-04: the change handler still snaps back as a safety net).
   */
  private buildLureOptionGroups(save: SaveState, ownedLures: LureId[]): string {
    const { ready, locked } = groupLuresByReadiness(ownedLures, save.skillRank);
    const opt = (id: LureId, disabled: boolean): string => {
      const label = formatLureOptionLabel(id, save.lures[id] ?? 0, false);
      return `<option value="${escapeHtml(id)}"${save.selectedLure === id ? ' selected' : ''}${disabled ? ' disabled' : ''}>${escapeHtml(label)}</option>`;
    };
    let html = '';
    if (ready.length > 0) {
      html += `<optgroup label="Ready">${ready.map((id) => opt(id, false)).join('')}</optgroup>`;
    }
    const ranks = [...new Set(locked.map((l) => l.requiredRank))].sort((a, b) => a - b);
    for (const rank of ranks) {
      const name = SKILL_RANKS[rank]?.name ?? 'a higher rank';
      html += `<optgroup label="${escapeHtml(`Unlocks at ${name}`)}">${locked
        .filter((l) => l.requiredRank === rank)
        .map((l) => opt(l.id, true))
        .join('')}</optgroup>`;
    }
    return html;
  }

  /** Collapsed-by-default "Next cast" breakdown: where line depth, pearl multiplier, luck and pools come from. */
  private buildNextCastBreakdown(save: SaveState, castDate: Date): HTMLElement {
    const groups = getNextCastBreakdown(save, castDate);
    const details = document.createElement('details');
    details.className = 'next-cast';
    details.open = this.nextCastOpen;
    const line = groups.find((g) => g.id === 'line');
    const pearls = groups.find((g) => g.id === 'pearls');
    const headline = [line ? `${line.total}m capacity` : '', pearls ? `x${Math.round(pearls.total * 100) / 100} pearls` : '']
      .filter(Boolean)
      .join(' · ');
    const sum = document.createElement('summary');
    sum.innerHTML = `<span class="next-cast-title">Next cast</span><span class="next-cast-head">${escapeHtml(headline)}</span>`;
    details.appendChild(sum);
    for (const g of groups) {
      const row = document.createElement('div');
      row.className = 'next-cast-row';
      row.textContent = g.summary;
      details.appendChild(row);
    }
    details.addEventListener('toggle', () => {
      this.nextCastOpen = details.open;
    });
    return details;
  }

  private fillDiveSelect(panel: HTMLElement, save: SaveState, hud: HudSnapshot): void {
    // Match the max line DiveScene will actually pay out (gear + craft/weather/lure/tank bonuses).
    const castDate = new Date();
    const currentLine = getEffectiveLineDepth(save, castDate);
    const maxStamina = getMaxStamina(save.upgrades.stamina);
    panel.appendChild(
      this.makeHeader(
        'Cast Your Line',
        `1 🪱 Bait &amp; 1 ⚡ Stamina per cast${save.derby.active ? ` <span class="derby-badge">Derby cast ${Math.min(DERBY_CASTS, save.derby.castsUsed + 1)}/${DERBY_CASTS}</span>` : ''}`
      )
    );
    const body = document.createElement('div');
    body.className = 'sheet-body';
    const discoveredCount = countDiscoveredSpecies(save.discoveries);

    const noBait = save.bait <= 0;
    const noStamina = save.stamina <= 0;
    const orderZones = getOrderHighlightZones(save);

    // Loadout strip (+ lure picker when the player owns lures)
    const ownedLures = getOwnedLureIds(save);
    const strip = document.createElement('div');
    strip.className = 'loadout-strip';
    strip.innerHTML = `
      <span class="load-chip${noBait ? ' res-empty' : ''}" title="Bait worms">🪱 ${save.bait}</span>
      <span class="load-chip${noStamina ? ' res-empty' : ''}" title="Stamina">⚡ ${save.stamina}/${maxStamina}</span>
      <span class="load-chip" title="Line capacity before zone limits">📏 ${currentLine}m</span>
      <span class="load-chip" title="Hook capacity">🪝 ${getHookCapacity(save.upgrades.hook)}</span>
      ${ownedLures.length > 0
        ? `<label class="lure-pick" title="Lure for the next cast"><span aria-hidden="true">🎣</span>
            <select class="lure-select" aria-label="Lure for the next cast">
              <option value="">No lure</option>
              ${this.buildLureOptionGroups(save, ownedLures)}
            </select></label>`
        : ''}
    `;
    strip.querySelector<HTMLSelectElement>('.lure-select')?.addEventListener('change', (e) => {
      const el = e.target as HTMLSelectElement;
      const value = el.value;
      this.actions.onSelectLure(value ? (value as LureId) : null);
      // A refused choice (lure above the player's rank) does not change the render key, so the
      // native picker must be snapped back to the real selection explicitly.
      el.value = save.selectedLure ?? '';
    });
    body.appendChild(strip);

    // Tank synergy / blessing banner
    if (hud.tideBlessingReady) {
      const banner = document.createElement('div');
      banner.className = 'synergy-banner blessed';
      banner.innerHTML = `<strong>✨ Blessed Cast Ready!</strong><span>+25% Pearls &amp; XP · +1 Luck · +1 Pool · +0.15× Size</span>`;
      body.appendChild(banner);
    }
    const tags = getTankDiveBonuses(save).summaryTags.filter((t) => !(hud.tideBlessingReady && t === 'Blessed Cast'));
    if (tags.length > 0) {
      const chips = document.createElement('div');
      chips.className = 'synergy-banner chips';
      chips.innerHTML = `<span class="synergy-label">Tank bonuses</span>${tags.map((t) => `<span class="synergy-chip">${escapeHtml(t)}</span>`).join('')}`;
      body.appendChild(chips);
    } else if (!hud.tideBlessingReady) {
      const hint = getNextSynergyHint(save);
      if (hint) {
        const el = document.createElement('div');
        el.className = 'synergy-hint';
        el.textContent = `Tank tip: ${hint}`;
        body.appendChild(el);
      }
    }

    body.appendChild(this.buildNextCastBreakdown(save, castDate));

    // Out of bait / stamina help
    if (noBait || noStamina) {
      const help = document.createElement('div');
      help.className = 'cast-help-banner';
      const forageReady = hud.forageCooldownSec <= 0;
      help.innerHTML = `
        <span class="cast-help-text">${noBait ? 'Out of bait.' : 'Out of stamina.'} ${noBait ? 'Forage for free or restock.' : 'Rest a moment or grab a tonic.'}</span>
        <span class="cast-help-actions">
          ${noBait ? `<button type="button" class="btn btn-gold" data-forage-now${forageReady ? '' : ' disabled'}>${forageReady ? 'Forage Free' : `Forage ${Math.ceil(hud.forageCooldownSec)}s`}</button>` : ''}
          <button type="button" class="btn btn-ghost" data-get-supplies>Get Supplies →</button>
        </span>`;
      help.querySelector('[data-forage-now]')?.addEventListener('click', () => this.actions.onForage());
      help.querySelector('[data-get-supplies]')?.addEventListener('click', () => this.goToShop('supplies'));
      body.appendChild(help);
    }

    const unlockedCards: HTMLElement[] = [];
    const lockedCards: HTMLElement[] = [];

    for (const z of ZONES) {
      const unlocked = save.unlockedZones.includes(z.id);
      const skillLocked = save.anglerSkill < z.requiredSkill;
      const zSpecies = getZoneSpecies(z.id);
      const foundInZone = zSpecies.filter((s) => !!save.discoveries[s.id]).length;
      const canUnlock = !skillLocked && discoveredCount >= z.requiredSpecies && save.pearls >= z.unlockCost;
      const reach = getCastReach(z.id, currentLine);
      const shortLine = reach < z.minLineDepth;

      const card = document.createElement('div');
      card.className = `zone-card${skillLocked || !unlocked ? ' zone-locked' : ''}`;
      card.style.background = `linear-gradient(135deg, ${z.topColor}cc, ${z.deepColor}f2)`;
      card.innerHTML = `
        <div class="card-col">
          <div class="card-title">
            <span>${z.name}</span>
            ${unlocked && orderZones.has(z.id) ? `<span class="badge order-zone-badge">Order</span>` : ''}
            ${unlocked && !skillLocked && save.derby.active ? `<span class="badge derby-badge">Derby cast</span>` : ''}
            ${skillLocked ? `<span class="badge lock-badge">Skill ${z.requiredSkill}</span>` : ''}
          </div>
          <div class="card-desc" style="color:rgba(240,253,255,0.86)">${z.subtitle}</div>
          <div class="zone-meta">
            <span>${reach === z.maxDepthMeters ? `Full depth ${reach}m` : `Reach ${reach}m of ${z.maxDepthMeters}m`}</span>
            <span>·</span>
            <span>${foundInZone}/${zSpecies.length} found</span>
            <span>·</span>
            <span>${z.pearlMultiplier}× pearls</span>
          </div>
          ${shortLine ? `<div class="zone-warn">Upgrade Reel Line to ${z.minLineDepth}m+ to reach deeper fish</div>` : ''}
        </div>
        <div class="zone-cta"></div>
      `;
      const cta = card.querySelector('.zone-cta') as HTMLElement;
      const btn = document.createElement('button');
      btn.type = 'button';
      if (unlocked) {
        if (skillLocked) {
          btn.className = 'btn btn-ghost';
          btn.disabled = true;
          btn.textContent = `Need Skill ${z.requiredSkill}`;
        } else if (noBait) {
          btn.className = 'btn btn-ghost';
          btn.disabled = true;
          btn.textContent = 'Need Bait';
        } else if (noStamina) {
          btn.className = 'btn btn-ghost';
          btn.disabled = true;
          btn.textContent = 'Resting...';
        } else {
          btn.className = 'btn btn-gold';
          btn.textContent = 'Cast!';
          btn.addEventListener('click', () => this.actions.onStartDive(z.id));
        }
      } else if (skillLocked) {
        btn.className = 'btn btn-ghost';
        btn.disabled = true;
        btn.textContent = `Skill ${z.requiredSkill} req`;
      } else if (discoveredCount < z.requiredSpecies) {
        btn.className = 'btn btn-ghost';
        btn.disabled = true;
        btn.textContent = `${discoveredCount}/${z.requiredSpecies} found`;
      } else {
        btn.className = 'btn btn-primary';
        btn.disabled = !canUnlock;
        btn.innerHTML = `<span class="pearl-dot" style="width:11px;height:11px;"></span> ${z.unlockCost}`;
        btn.addEventListener('click', () => this.actions.onUnlockZone(z.id));
      }
      cta.appendChild(btn);
      (unlocked ? unlockedCards : lockedCards).push(card);
    }

    // Endless Deep Dive (stays with the unlocked group when it is open)
    const endlessLockReason = getEndlessLockReason(save);
    const endlessOpen = endlessLockReason === null;
    const weekMutator = getWeekMutator();
    const endlessLureWarning = getEndlessLureWarning(save.selectedLure);
    const endlessCard = document.createElement('div');
    endlessCard.className = `zone-card endless-card${endlessOpen ? '' : ' zone-locked'}`;
    endlessCard.innerHTML = `
      <div class="card-col">
        <div class="card-title"><span>Endless Deep Dive</span>${endlessOpen ? '' : `<span class="badge lock-badge">${escapeHtml(endlessLockReason)}</span>`}</div>
        <div class="card-desc" style="color:rgba(240,253,255,0.86)">${ENDLESS_LINE_METERS}m of open water, thickening hazards, score = depth + kept loot. One cast.</div>
        <div class="zone-meta"><span>Best score ${save.endlessBest}</span></div>
        <div class="mutator-note" style="margin-top:4px;font-size:12px;line-height:1.3;color:rgba(240,253,255,0.9)">
          <strong>${weekMutator.icon} ${escapeHtml(weekMutator.name)}</strong> · ${escapeHtml(weekMutator.description)}<br>
          <span style="opacity:0.75">Your best ${save.endlessMutatorBests?.[weekMutator.id] ?? 0} · ${escapeHtml(describeMutatorRotation())}</span>
        </div>
        ${save.derby.active ? `<div class="zone-warn derby-note">Endless runs don't use Derby casts</div>` : ''}
        ${endlessLureWarning ? `<div class="zone-warn lure-note">${escapeHtml(endlessLureWarning)}</div>` : ''}
      </div>
      <div class="zone-cta"></div>
    `;
    const eCta = endlessCard.querySelector('.zone-cta') as HTMLElement;
    const eBtn = document.createElement('button');
    eBtn.type = 'button';
    if (!endlessOpen) {
      eBtn.className = 'btn btn-ghost';
      eBtn.disabled = true;
      eBtn.textContent = endlessLockReason ?? 'Locked';
    } else if (noBait) {
      eBtn.className = 'btn btn-ghost';
      eBtn.disabled = true;
      eBtn.textContent = 'Need Bait';
    } else if (noStamina) {
      eBtn.className = 'btn btn-ghost';
      eBtn.disabled = true;
      eBtn.textContent = 'Resting...';
    } else {
      eBtn.className = 'btn btn-gold';
      eBtn.textContent = 'Dive Endless';
      eBtn.addEventListener('click', () => this.actions.onStartEndless());
    }
    eCta.appendChild(eBtn);
    (endlessOpen ? unlockedCards : lockedCards).push(endlessCard);

    for (const card of unlockedCards) body.appendChild(card);
    if (lockedCards.length > 0) {
      this.section(body, 'Locked Waters');
      for (const card of lockedCards) body.appendChild(card);
    }

    panel.appendChild(body);
  }

  private buildLevelUpBanner(from: number | undefined, to: number): HTMLElement {
    const unlocks: string[] = [];
    const prev = from ?? to - 1;
    for (const a of ABILITIES) {
      if (prev < a.unlockLevel && to >= a.unlockLevel) {
        unlocks.push(`Unlocked ${a.name}!`);
      }
    }
    const prevShield = getIronLeaderCharges(prev);
    const nextShield = getIronLeaderCharges(to);
    if (nextShield > prevShield) {
      unlocks.push(`Iron Leader Shield ×${nextShield}!`);
    }

    const banner = document.createElement('div');
    banner.className = 'levelup-banner';
    banner.innerHTML = `
      <div class="levelup-spark">★ LEVEL UP! ★</div>
      <div class="levelup-nums">Lv ${prev} → Lv ${to}</div>
      <div class="levelup-sub">${unlocks.length > 0 ? unlocks.join(' · ') : '+2% permanent pearl mastery'}</div>
    `;
    return banner;
  }

  private buildHaulExtras(save: SaveState, result: DiveResult): HTMLElement | null {
    const lines: string[] = [];
    const boss = result.bossId ? LEVIATHAN_MAP[result.bossId] : undefined;
    if (boss && !result.snapped) {
      lines.push(
        `<div class="boss-landed">Leviathan landed! ${escapeHtml(boss.name)}<br>Trophy: ${escapeHtml(boss.trophyName)} · +${boss.rewardPearls} pearls · +${boss.rewardXp} XP</div>`
      );
    }
    if (result.endless) {
      const { depth, loot, mult, score } = getEndlessBreakdown(result);
      const mode = result.mutatorId && MUTATOR_MAP[result.mutatorId];
      const best = mode ? save.endlessMutatorBests?.[mode.id] ?? 0 : 0;
      const breakdown = result.snapped ? `${depth} depth only` : `${depth} depth + ${loot} loot`;
      lines.push(
        `<div class="endless-score">
          <strong>Endless score ${score}</strong> · ${result.endlessNewRecord ? 'New overall best!' : `Overall best ${save.endlessBest}`}
          <div>${mult === 1 ? breakdown : `(${breakdown}) × ${mult}`}</div>
          ${mode ? `<div>${escapeHtml(mode.name)} · ${result.endlessNewMutatorRecord ? 'New best!' : `Best ${best}`}</div>` : ''}
        </div>`
      );
    }
    if ((result.junkCatches?.length ?? 0) > 0) {
      const counts = new Map<string, number>();
      for (const id of result.junkCatches!) {
        const name = JUNK_MAP[id]?.name ?? id;
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      const summary = Array.from(counts.entries())
        .map(([name, count]) => `${escapeHtml(name)}${count > 1 ? ` ×${count}` : ''}`)
        .join(', ');
      lines.push(`<div class="junk-salvaged">Salvaged: ${summary}</div>`);
    }
    if ((result.bonusTokens ?? 0) > 0) {
      lines.push(
        `<div class="token-pill">Reliquary bonus: +${result.bonusTokens} Festival Token${result.bonusTokens === 1 ? '' : 's'}</div>`
      );
    }
    const chips: string[] = [];
    if (result.blessedCast) chips.push('<span class="haul-chip blessed">✨ Blessed Cast</span>');
    if ((result.comboBonusPearls ?? 0) > 0) {
      chips.push(`<span class="haul-chip">Streak Bonus +${result.comboBonusPearls} pearls</span>`);
    }
    if ((result.nearMissCount ?? 0) > 0) {
      chips.push(`<span class="haul-chip">Near Misses ×${result.nearMissCount}</span>`);
    }
    if ((result.bonusFoodEarned ?? 0) > 0) {
      chips.push(`<span class="haul-chip">+${result.bonusFoodEarned} 🥣 Food</span>`);
    }
    if (!result.snapped && result.catches.length > 0) {
      chips.push('<span class="haul-chip breeze">🌊 Ocean Breeze · +25% tank pearls · +50% bond</span>');
    }
    if (chips.length > 0) lines.push(`<div class="haul-chips">${chips.join('')}</div>`);
    if (lines.length === 0) return null;
    const el = document.createElement('div');
    el.className = 'haul-extras';
    el.innerHTML = lines.join('');
    return el;
  }

  private makeCastAgainButton(save: SaveState, zoneId: ZoneId, primaryClass: string, endless = false): HTMLButtonElement {
    const btn = document.createElement('button');
    if (save.bait <= 0) {
      btn.className = 'btn btn-ghost';
      btn.disabled = true;
      btn.textContent = 'Need Bait';
    } else if (save.stamina <= 0) {
      btn.className = 'btn btn-ghost';
      btn.disabled = true;
      btn.textContent = 'Resting...';
    } else {
      btn.className = `btn ${primaryClass}`;
      btn.textContent = endless ? 'Dive Endless Again' : 'Cast Again';
      btn.addEventListener('click', () => (endless ? this.actions.onStartEndless() : this.actions.onStartDive(zoneId)));
    }
    return btn;
  }

  private fillHaulSheet(panel: HTMLElement, save: SaveState, result: DiveResult): void {
    const zone = ZONE_MAP[result.zoneId];

    if (result.snapped) {
      panel.appendChild(
        this.makeHeader(
          'Line Snapped!',
          result.snapReason || 'Hit a hazard and lost this cast',
          false
        )
      );
      const body = document.createElement('div');
      body.className = 'sheet-body';

      if (result.leveledUpTo) {
        body.appendChild(this.buildLevelUpBanner(result.leveledUpFrom, result.leveledUpTo));
      }

      const banner = document.createElement('div');
      banner.className = 'snapped-banner';
      banner.innerHTML = `
        <div style="font-size:34px;line-height:1;">🪝💥</div>
        <div style="font-family:var(--font-display);font-size:15px;font-weight:700;color:#ffd0da;">Cast lost — 0 fish & 0 pearls kept</div>
        <div class="pity-xp-pill">+${result.xpGained} XP learned</div>
        <div style="font-size:12px;color:var(--text-muted);">
          Reached ${result.maxDepth}m / ${result.maxLineDepth}m. Watch out for glowing red hazards on the way down AND up!
        </div>
      `;
      body.appendChild(banner);
      const snapExtras = this.buildHaulExtras(save, result);
      if (snapExtras) body.appendChild(snapExtras);

      const actions = document.createElement('div');
      actions.className = 'haul-actions';
      const tankBtn = document.createElement('button');
      tankBtn.className = 'btn btn-ghost';
      tankBtn.textContent = 'Back to Tank';
      tankBtn.addEventListener('click', () => this.actions.onOpenSheet(null));
      actions.appendChild(tankBtn);
      actions.appendChild(this.makeCastAgainButton(save, result.zoneId, 'btn-gold', result.endless === true));
      panel.append(body, actions);
      return;
    }

    panel.appendChild(
      this.makeHeader(
        isEmptyHaul(result) ? 'Back at the Boat' : 'Catch Landed!',
        `${zone.name} · ${result.reachedBottom ? 'Hit max line depth!' : 'Reeled back safely'}${result.shieldBlocksUsed > 0 ? ` · 🛡️ blocked ${result.shieldBlocksUsed}` : ''}`,
        false
      )
    );
    const body = document.createElement('div');
    body.className = 'sheet-body';

    if (result.leveledUpTo) {
      body.appendChild(this.buildLevelUpBanner(result.leveledUpFrom, result.leveledUpTo));
    }

    const stats = document.createElement('div');
    stats.className = 'haul-stats haul-stats-4';
    stats.innerHTML = `
      <div class="stat-box">
        <div class="stat-val">${result.maxDepth}m</div>
        <div class="stat-lbl">Depth</div>
      </div>
      <div class="stat-box">
        <div class="stat-val">+${result.pearlsCollected + result.bonusPearls}</div>
        <div class="stat-lbl">Pearls</div>
      </div>
      <div class="stat-box">
        <div class="stat-val">${result.catches.length}</div>
        <div class="stat-lbl">Landed</div>
      </div>
      <div class="stat-box stat-box-xp">
        <div class="stat-val xp-val">+${result.xpGained}</div>
        <div class="stat-lbl">XP</div>
      </div>
    `;
    body.appendChild(stats);
    const extras = this.buildHaulExtras(save, result);
    if (extras) body.appendChild(extras);

    if (result.catches.length === 0) {
      // A subdued leviathan with nothing on the hook is a win: no "Empty hook" line or coaching tip.
      if (isEmptyHaul(result)) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        const showTip = shouldShowEmptyHaulTip(save, result);
        empty.textContent = formatEmptyHaulLine(showTip);
        body.appendChild(empty);
        if (showTip) {
          const tip = document.createElement('div');
          tip.className = 'coach-tip';
          tip.textContent = COACH_EMPTY_HAUL_TIP;
          body.appendChild(tip);
        }
      }
    } else {
      const grid = document.createElement('div');
      grid.className = 'fish-grid';
      for (const item of result.catches) {
        const sp = SPECIES_MAP[item.speciesId];
        if (!sp) continue;
        const meta = RARITY_META[sp.rarity];
        const card = document.createElement('div');
        card.className = 'fish-card';
        card.innerHTML = `
          ${item.isNew ? `<span class="badge" style="background:rgba(255,220,92,0.28);color:#ffe885;">★ NEW</span>` : `<span class="badge" style="background:${meta.bg};color:${meta.color};">${meta.label}</span>`}
          <img src="${getFishThumbnail(sp, true)}" alt="${sp.name}" />
          <div class="fish-card-name">${sp.name}</div>
          <div class="fish-card-note">${item.addedToTank ? 'Added to Tank' : 'Saved in Storage'} · +${item.xpEarned} XP</div>
        `;
        grid.appendChild(card);
      }
      body.appendChild(grid);
    }

    const actions = document.createElement('div');
    actions.className = 'haul-actions';
    const tankBtn = document.createElement('button');
    tankBtn.className = 'btn btn-ghost';
    tankBtn.textContent = 'View Tank';
    tankBtn.addEventListener('click', () => this.actions.onOpenSheet(null));
    actions.appendChild(tankBtn);
    actions.appendChild(this.makeCastAgainButton(save, result.zoneId, 'btn-primary', result.endless === true));
    panel.append(body, actions);
  }

  private section(body: HTMLElement, title: string): void {
    const heading = document.createElement('div');
    heading.className = 'section-label';
    heading.textContent = title;
    body.appendChild(heading);
  }

  private entry(body: HTMLElement, title: string, description: string, locked = false): HTMLElement {
    const card = document.createElement('section');
    card.className = `card log-card${locked ? ' locked' : ''}`;
    card.innerHTML = `<div class="card-title">${title}</div><div class="card-desc">${description}</div>`;
    body.appendChild(card);
    return card;
  }

  private action(card: HTMLElement, label: string, run: () => void, disabled = false): void {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-primary';
    button.textContent = label;
    button.disabled = disabled;
    button.addEventListener('click', run);
    card.appendChild(button);
  }

  /** Single active Reef Goal card; hidden once all goals are claimed. Progress is patched live by updateReefGoalCard. */
  private appendReefGoalCard(body: HTMLElement, save: SaveState): void {
    const goal = getActiveReefGoal(save);
    if (!goal) return;
    const idx = REEF_GOALS.findIndex((g) => g.id === goal.id);
    const prog = getReefGoalProgress(save, goal);
    const card = document.createElement('section');
    card.className = `card log-card reef-goal-card${prog.complete ? ' ready' : ''}`;
    card.dataset.goalCard = goal.id;
    card.innerHTML = `
      <div class="reef-goal-meta">
        <span class="reef-goal-step">Goal ${idx + 1}/${REEF_GOALS.length}</span>
        <span class="reef-goal-state" data-goal-state>${prog.complete ? 'Ready to claim' : ''}</span>
      </div>
      <div class="card-title reef-goal-title">${escapeHtml(goal.title)}</div>
      <div class="card-desc">${escapeHtml(goal.description)}</div>
      <div class="reef-goal-progress">
        <span class="skill-bar"><span data-goal-bar style="width:${Math.round((prog.current / prog.target) * 100)}%"></span></span>
        <span class="reef-goal-count" data-goal-label>${prog.current}/${prog.target}</span>
      </div>
      <div class="reef-goal-foot">
        <span class="reef-goal-reward">Reward: ${escapeHtml(goal.rewardText)}</span>
        <button type="button" class="btn btn-primary" data-goal-claim${prog.complete ? '' : ' disabled'}>Claim</button>
      </div>`;
    card.querySelector('[data-goal-claim]')?.addEventListener('click', () => this.actions.onClaimReefGoal());
    body.appendChild(card);
  }

  private fillDockTasks(body: HTMLElement, save: SaveState): void {
    this.appendReefGoalCard(body, save);
    const daily = save.daily;
    const q = getDailyQuest(daily);
    const quest = this.entry(body, `Dock Daily · ${q.title}`, `
      ${q.description} · ${clampProgress(daily.progress, q.target)}/${q.target}${meter(clampProgress(daily.progress, q.target), q.target)}
      Reward: ${q.rewardText}${daily.claimed ? '<br>Claimed today - come back tomorrow.' : ''}`);
    if (!daily.claimed) this.action(quest, 'Claim', () => this.actions.onClaimDaily(), !isDailyComplete(daily));

    this.section(body, 'Harbor Orders · Completed ' + save.stats.ordersCompleted);
    for (const order of sortOrdersForDisplay(save.orders)) {
      const bonusParts: string[] = [];
      if (order.rewardBait) bonusParts.push(`+${order.rewardBait} bait`);
      if (order.rewardFood) bonusParts.push(`+${order.rewardFood} food`);
      if (order.rewardLure) bonusParts.push(`+1 ${LURE_MAP[order.rewardLure]?.name ?? order.rewardLure}`);
      const bonusText = bonusParts.join(' · ');
      const payout = getOrderPearlPayout(save, order);
      const done = isOrderComplete(order);
      const card = this.entry(
        body,
        escapeHtml(order.title),
        `${escapeHtml(order.description)} · ${order.progress}/${order.target}${meter(order.progress, order.target)}` +
          `Reward: +${payout} pearls · +${order.rewardXp} XP${bonusText ? ` · ${escapeHtml(bonusText)}` : ''}`
      );
      card.classList.add('order-card');
      if (done) card.classList.add('order-done');

      const actions = document.createElement('div');
      actions.className = 'order-actions';
      actions.innerHTML =
        `<button type="button" class="btn btn-primary" data-act="claim"${done ? '' : ' disabled'}>Claim</button>` +
        (!done
          ? `<button type="button" class="btn btn-ghost" data-act="reroll"${save.pearls < ORDER_REROLL_COST ? ' disabled' : ''}>Reroll · ${ORDER_REROLL_COST}</button>`
          : '');
      actions.querySelector('[data-act="claim"]')?.addEventListener('click', () => this.actions.onClaimOrder(order.id));
      actions.querySelector('[data-act="reroll"]')?.addEventListener('click', () => this.actions.onRerollOrder(order.id));
      card.appendChild(actions);
    }

    const derby = ensureDerbyWeek(save.derby);
    const tier = getDerbyTierDef(derby.rewardTier);
    const status = derby.active
      ? `Cast ${derby.castsUsed}/${DERBY_CASTS} complete - Score ${derby.score}`
      : !derby.castsUsed
        ? hasActiveCup(save) ? 'Finish or withdraw from the Harbour Cup in Games first.'
          : `Enter the Derby to lock in ${DERBY_CASTS} casts this week.`
        : tier
          ? `Reward: ${tier.rewardText}${derby.rewarded ? '<br>Reward claimed.' : ''}`
          : 'Try again next week.';
    const confirmingDerby = this.confirmAction?.action === 'derby';
    const progress = getDerbyProgress(derby.score);
    const progressLabel = derbyProgressLabel(progress, derby.active);
    const showProgress = derby.active || derby.castsUsed > 0;
    const progressHtml = showProgress
      ? `<div class="derby-progress" role="img" aria-label="${derby.active ? `Derby score ${progress.score}, ` : ''}${progressLabel}">
          <div class="derby-bar"><div class="derby-bar-fill" style="width:${Math.round(progress.fillFraction * 100)}%"></div>${
            progress.ticks.map((t) => `<span class="derby-tick${progress.score >= DERBY_TIERS[t.tier - 1].threshold ? ' reached' : ''}" style="left:${Math.round(t.at * 100)}%" title="${t.name}"></span>`).join('')
          }</div>
          <div class="derby-bar-note">${progressLabel}</div>
        </div>`
      : '';
    const race = this.entry(body, `Pearl Derby · Best ${derby.bestScore}`, `
      ${DERBY_CASTS} casts - pearls kept + 20 per fish + 10 per junk<br>
      ${DERBY_TIERS.map(t => `${t.name} ${t.threshold}`).join(' · ')}<br>
      Endless runs don't use Derby casts.
      ${progressHtml}
      <div class="rank-note">${confirmingDerby ? `Enter this week's Derby? ${DERBY_CASTS} casts, one attempt per week.` : status}</div>`);
    if (!derby.active && !derby.castsUsed && hasActiveCup(save)) {
      this.action(race, 'Finish Cup first', () => {}, true);
    } else if (!derby.active && !derby.castsUsed) {
      this.action(race, confirmingDerby ? 'Sure? Enter Derby' : 'Enter', () => {
        if (!confirmingDerby) {
          this.confirmAction = { action: 'derby', uid: '' };
          this.refresh();
          return;
        }
        this.confirmAction = null;
        this.actions.onEnterDerby();
      });
      if (confirmingDerby) {
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'btn btn-ghost';
        cancel.textContent = 'Cancel';
        cancel.addEventListener('click', () => {
          this.confirmAction = null;
          this.refresh();
        });
        race.appendChild(cancel);
      }
    }
    if (!derby.active && tier && !derby.rewarded) this.action(race, 'Claim', () => this.actions.onClaimDerby());
  }

  private fillDockTrainer(body: HTMLElement, save: SaveState): void {
    const rank = SKILL_RANKS[save.skillRank];
    const { next, atCap, canTrain, reason } = getTrainSkillState(save);
    const trainer = this.entry(body, `Dock Trainer · ${rank.name}`, `
      Skill ${save.anglerSkill} / ${rank.cap}${meter(save.anglerSkill, rank.cap)}
      Rod +${getRodSkillBonus(save.level)} · Effective skill ${getBaseEffectiveSkill(save)}<br>
      Exceed a zone’s skill requirement to improve mastery, find rarer fish and catch less junk.
      <div class="rank-note">${next
        ? `${atCap ? 'Skill cap reached - train to raise it.<br>' : ''}Level ${next.requiredLevel} ${save.level >= next.requiredLevel ? 'met' : 'required'} · ${reason ?? 'Ready to train'}`
        : `${rank.name} rank mastered - skill cap ${rank.cap}.`}</div>`);
    if (next) this.action(trainer, `Train ${next.name} - ${next.cost} pearls`, () => this.actions.onTrainSkill(), !canTrain);

    const fest = FESTIVAL_MAP[getWeekFestival().id];
    const tokens = save.festivalTokens ?? 0;
    this.section(body, `Festival Stall · ${fest.icon} ${fest.name} · 🎟️ ${tokens} tokens`);
    for (const o of getFestivalStallOffers(fest.id)) {
      const owned =
        !o.repeatable &&
        ((!!o.dyeId && save.ownedDyes.includes(o.dyeId)) ||
          (!!o.accessoryId && save.ownedAccessories.includes(o.accessoryId)));
      const isPureSupply =
        Boolean(o.baitGain || o.foodGain) &&
        !o.lureId &&
        !o.pearlsGain &&
        !o.dyeId &&
        !o.accessoryId;
      const stockFull =
        isPureSupply &&
        (!o.baitGain || save.bait >= MAX_BAIT_STOCK) &&
        (!o.foodGain || save.food >= MAX_FOOD_STOCK);
      const canBuy = !owned && !stockFull && tokens >= o.tokenCost;
      const lureReqRank = o.lureId ? (LURE_MAP[o.lureId]?.requiredRank ?? 0) : 0;
      const rankNote =
        lureReqRank > save.skillRank
          ? ` (Usable at ${SKILL_RANKS[lureReqRank]?.name ?? `Rank ${lureReqRank}`})`
          : '';
      const locked = owned || stockFull;
      const card = document.createElement('div');
      card.className = `card festival-stall-card${locked ? ' locked' : ''}`;
      card.innerHTML = `
        <div class="supply-icon">${o.icon}</div>
        <div class="card-col">
          <div class="card-title"><span>${escapeHtml(o.name)}</span></div>
          <div class="card-desc">${escapeHtml(o.description + rankNote)}</div>
        </div>
        <button type="button" class="btn ${locked ? 'btn-ghost' : 'btn-primary'}" ${canBuy ? '' : 'disabled'}>
          ${owned ? 'Owned' : stockFull ? 'Full' : `🎟️ ${o.tokenCost}`}
        </button>
      `;
      card.querySelector('button')?.addEventListener('click', () => this.actions.onBuyFestivalOffer(o.id));
      body.appendChild(card);
    }

    const moon = MOON_MAP[getMoonPhase().id];
    const festCaught = save.festivalCatches[fest.speciesId] ?? 0;
    this.section(body, "Tonight's Ocean");
    this.entry(body, `${moon.icon} ${moon.name} · ${fest.icon} ${fest.name}`, `
      ${escapeHtml(describeMoon(moon))}<br>
      ${escapeHtml(fest.boon)}
      <div class="rank-note">${escapeHtml(FESTIVAL_SPECIES_MAP[fest.speciesId].name)} ×${festCaught} · all festival fish ×${Object.values(save.festivalCatches).reduce((a, b) => a + b, 0)}</div>`);

    this.section(body, 'Leviathan Trophies');
    const owned = LEVIATHANS.filter((l) => (save.trophies[l.trophyId] ?? 0) > 0);
    this.entry(
      body,
      `Trophies · ${owned.length}/${LEVIATHANS.length} held`,
      LEVIATHANS.map((l) => `${escapeHtml(l.trophyName)} ×${save.trophies[l.trophyId] ?? 0}`).join('<br>') +
        `<div class="rank-note">Endless Deep Dive best: ${save.endlessBest}</div>` +
        `<div class="rank-note">${MUTATORS.map((m) => `${m.icon} ${escapeHtml(m.name)} ${save.endlessMutatorBests?.[m.id] ?? '-'}`).join(' · ')}</div>`
    );
  }

  private fillGearCraft(body: HTMLElement, save: SaveState): void {
    const held = LEVIATHANS.reduce((n, l) => n + (save.trophies[l.trophyId] ?? 0), 0);
    this.entry(
      body,
      `Leviathan Trophies · ${held} held`,
      LEVIATHANS.map((l) => `${escapeHtml(l.trophyName)} ×${save.trophies[l.trophyId] ?? 0}`).join(' · ')
    );
    this.section(body, 'Tackle Bench');
    for (const rec of CRAFT_RECIPES) {
      const crafted = save.crafted.includes(rec.id);
      const check = getCraftCheck(save, rec.id);
      const have = save.trophies[rec.trophyId] ?? 0;
      const card = this.entry(
        body,
        `${escapeHtml(rec.name)}${crafted ? ' · Crafted' : ''}`,
        `${escapeHtml(rec.description)}<br>Needs: ${escapeHtml(getTrophyName(rec.trophyId))} (owned ${have}) + ${rec.pearls} pearls`,
        !crafted && check.reason === 'no_trophy'
      );
      card.classList.toggle('selected-gear', crafted);
      const label = crafted ? 'Crafted' : check.reason === 'no_trophy' ? 'Need trophy' : `Craft · ${rec.pearls} pearls`;
      this.action(card, label, () => this.actions.onCraft(rec.id), !check.ok);
    }
  }

  private fillLuresTab(body: HTMLElement, save: SaveState): void {
    for (const lure of LURE_LIST) {
      const count = save.lures[lure.id] ?? 0;
      const selected = save.selectedLure === lure.id;
      const locked = save.skillRank < lure.requiredRank;
      const card = this.entry(body, `${lure.icon} ${lure.name} · Owned ${count}`,
        lure.description + (selected ? '<div class="rank-note">Selected for next cast</div>' : ''));
      card.classList.toggle('selected-gear', selected);
      this.action(card, locked ? `${SKILL_RANKS[lure.requiredRank].name} required` : `Buy · ${lure.cost} pearls`,
        () => this.actions.onBuyLure(lure.id), locked || save.pearls < lure.cost);
      if (count) {
        // Lures bought from the Festival Stall above the player's rank stay unusable until trained.
        const useLocked = locked && !selected;
        this.action(
          card,
          selected ? 'Unequip (next cast)' : useLocked ? `${SKILL_RANKS[lure.requiredRank].name} required` : 'Use next cast',
          () => this.actions.onSelectLure(selected ? null : lure.id),
          useLocked
        );
      }
    }
  }

  private fillBobbersTab(body: HTMLElement, save: SaveState): void {
    for (const b of BOBBER_LIST) {
      const owned = save.ownedBobbers.includes(b.id);
      const equipped = save.equippedBobber === b.id;
      const card = this.entry(body, `${b.icon} ${b.name}`,
        b.description + (owned ? '' : `<br>Locked · ${b.source}`), !owned);
      card.classList.toggle('selected-gear', equipped);
      if (owned) this.action(card, equipped ? 'Equipped' : 'Equip', () => this.actions.onEquipBobber(b.id), equipped);
    }
  }

  private fillLivingOcean(body: HTMLElement, save: SaveState): void {
    const moon = MOON_MAP[getMoonPhase().id];
    const weather = getOceanWeather();
    const current = FESTIVAL_MAP[getWeekFestival().id];
    this.section(body, 'Living Ocean');
    this.entry(body, `${moon.icon} ${escapeHtml(moon.name)}`, escapeHtml(describeMoon(moon)));
    this.entry(body, `${weather.icon} ${escapeHtml(weather.name)}`, escapeHtml(describeWeather(weather)));
    this.entry(body, `${current.icon} ${escapeHtml(current.name)} (this week)`,
      `${escapeHtml(current.boon)}<br>6% of hooked fish may be the week's festival species.<br>Festival Tokens: 🎟️ ${save.festivalTokens ?? 0}`);
    for (const f of FESTIVALS) {
      const sp = FESTIVAL_SPECIES_MAP[f.speciesId];
      const n = save.festivalCatches[sp.id] ?? 0;
      this.entry(body, `${f.icon} ${escapeHtml(sp.name)} · ${n > 0 ? `Caught ×${n}` : 'Not caught'}`,
        `${escapeHtml(f.name)} festival species · ${escapeHtml(sp.note)}`, n === 0);
    }
  }

  private fillMuseum(body: HTMLElement, save: SaveState): void {
    const donatedSpecies = Object.keys(save.museumDonated).length;
    const donatedTotal = Object.values(save.museumDonated).reduce((a, b) => a + b, 0);
    const nextM = MUSEUM_MILESTONES.find((m) => !save.museumClaimed.includes(m.index));
    this.section(body, 'Harbor Museum');
    this.entry(body, `Fame ${save.museumFame}`,
      `${donatedTotal} fish donated · ${donatedSpecies} species<br>${nextM
        ? `Next reward at ${nextM.fame} fame${meter(Math.min(save.museumFame, nextM.fame), nextM.fame)}`
        : 'All milestones claimed.'}
      <div class="rank-note">Donate fish from My Fish: you get 60% of the sell value in pearls and the full value as fame.</div>`);
    this.section(body, 'Gallery');
    const gallery = document.createElement('div');
    gallery.className = 'museum-gallery';
    const plaque = document.createElement('div');
    plaque.className = 'rank-note';
    const exhibits = [
      ...Object.entries(save.museumDonated).filter(([id,n]) => n > 0 && SPECIES_MAP[id]).map(([id,n]) => ({
        sp: SPECIES_MAP[id], name: SPECIES_MAP[id].name, detail: n + ' donated · ' + SPECIES_MAP[id].note
      })),
      ...LEVIATHANS.filter(l => save.trophies[l.trophyId] > 0).map(l => ({
        sp: l.species, name: l.trophyName, detail: l.name + ' · ' + l.trophyDescription
      }))
    ];
    plaque.setAttribute('aria-live', 'polite');
    plaque.textContent = exhibits.length ? 'Select a display to read its plaque.' : 'Donate a fish or land a Leviathan to open your first display.';
    for (const exhibit of exhibits) {
      const plinth = document.createElement('button');
      plinth.type = 'button';
      plinth.innerHTML = `<img alt="" src="${getFishThumbnail(exhibit.sp, true)}"><span>${escapeHtml(exhibit.name)}</span>`;
      plinth.onclick = () => {
        for (const b of gallery.children) b.setAttribute('aria-pressed', String(b === plinth));
        plaque.textContent = exhibit.name + ' · ' + exhibit.detail;
      };
      gallery.appendChild(plinth);
    }
    body.append(plaque, gallery);
    this.section(body, 'Milestones');
    for (const m of MUSEUM_MILESTONES) {
      const claimed = save.museumClaimed.includes(m.index);
      const reached = save.museumFame >= m.fame;
      const card = this.entry(body, `${m.fame} fame · ${claimed ? 'Claimed' : reached ? 'Ready' : 'Locked'}`,
        escapeHtml(m.rewardText), !claimed && !reached);
      this.action(card, claimed ? 'Claimed' : 'Claim', () => this.actions.onClaimMuseum(m.index),
        claimed || !canClaimMuseumMilestone(save, m.index));
    }
  }

  private fillAwards(body: HTMLElement, save: SaveState): void {
    const equippedDef = TITLES.find((t) => t.id === save.equippedTitle);
    this.section(body, `Equipped Title · ${equippedDef ? equippedDef.title : 'None'}`);
    for (const t of TITLES) {
      const unlocked = save.achievements[t.id] != null;
      const equipped = save.equippedTitle === t.id;
      const card = this.entry(body, t.title, t.achievementName, !unlocked);
      card.classList.toggle('selected-gear', equipped);
      if (unlocked) this.action(card, equipped ? 'Unequip' : 'Equip',
        () => this.actions.onEquipTitle(equipped ? null : t.id));
    }

    const earned = ACHIEVEMENTS.filter(a => save.achievements[a.id] != null).length;
    this.section(body, `Achievements (${earned}/${ACHIEVEMENTS.length})`);
    this.entry(body, `Progress · ${earned}/${ACHIEVEMENTS.length}`, meter(earned, Math.max(1, ACHIEVEMENTS.length)));
    for (const a of ACHIEVEMENTS) {
      const unlocked = save.achievements[a.id] != null;
      this.entry(body, `${a.name} · ${unlocked ? 'Unlocked' : 'Locked'}`,
        `${a.description}<br>Reward: ${a.rewardText}`, !unlocked);
    }

    const rares = RARE_SPECIES.filter(s => save.discoveries[s.id] || save.namedRares[s.id]);
    const junk = JUNK_ITEMS.filter(j => save.junkCaught[j.id] > 0);
    this.section(body, 'Collections');
    const link = this.entry(body, `Named Rares ${rares.length}/${RARE_SPECIES.length} · Junk ${junk.length}/${JUNK_ITEMS.length}`,
      'Rare catches and dock junk live under Species → Rares &amp; Junk.');
    this.action(link, 'View Collections →', () => this.switchView(() => {
      this.guideTab = 'species';
      this.speciesView = 'rares';
    }));
  }

  private fillRaresAndJunk(body: HTMLElement, save: SaveState): void {
    const rares = RARE_SPECIES.filter(s => save.discoveries[s.id] || save.namedRares[s.id]);
    this.section(body, `Named Rares (${rares.length}/${RARE_SPECIES.length})`);
    for (const sp of RARE_SPECIES) {
      const zone = ZONE_MAP[sp.zone].name;
      const caught = save.namedRares[sp.id] ?? save.discoveries[sp.id];
      const record = save.discoveries[sp.id];
      const best = record ? ` · Best ${record.bestSize.toFixed(2)}× ${isWhopper(save.discoveries, sp.id) ? '♛ Whopper' : ''}` : '';
      if (caught) this.entry(body, `${sp.name} · Caught ×${caught.count} ${'★'.repeat(getMasteryStars(caught.count))}`, `${zone}${best} · ${sp.note}`);
      else this.entry(body, '???', `Rumored to haunt ${zone}`, true);
    }

    const junk = JUNK_ITEMS.filter(j => save.junkCaught[j.id] > 0);
    this.section(body, `Dock Junk Collection (${junk.length}/${JUNK_ITEMS.length})`);
    for (const j of JUNK_ITEMS) {
      const count = save.junkCaught[j.id];
      if (count > 0) this.entry(body, `${j.icon} ${j.name} ×${count}`, `${j.flavor} · ${j.pearlValue} pearls`);
      else this.entry(body, '???', 'Undiscovered', true);
    }
  }

  private fillSpeciesGuide(body: HTMLElement, save: SaveState): void {
    // Zone filter pills so any zone is one tap away.
    const filter = document.createElement('div');
    filter.className = 'sub-pills zone-filter';
    filter.setAttribute('role', 'group');
    filter.setAttribute('aria-label', 'Filter by zone');
    const filterDefs: { id: ZoneId | 'all'; label: string }[] = [
      { id: 'all', label: 'All' },
      ...ZONES.map((z) => ({ id: z.id, label: z.name }))
    ];
    for (const def of filterDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sub-pill${this.guideZoneFilter === def.id ? ' active' : ''}`;
      btn.setAttribute('aria-pressed', String(this.guideZoneFilter === def.id));
      btn.textContent = def.label;
      btn.addEventListener('click', () => {
        if (this.guideZoneFilter === def.id) return;
        this.switchView(() => {
          this.guideZoneFilter = def.id;
        });
      });
      filter.appendChild(btn);
    }
    body.appendChild(filter);

    for (const z of ZONES) {
      if (this.guideZoneFilter !== 'all' && this.guideZoneFilter !== z.id) continue;
      const list = getZoneSpecies(z.id);
      const found = list.filter((s) => !!save.discoveries[s.id]).length;
      const head = document.createElement('div');
      head.className = 'zone-section-title';
      const bonus = getZoneBonusPct(save.discoveries, z.id);
      head.innerHTML = `<span style="color:${z.badgeColor}">${z.name}</span><span style="color:var(--text-muted);font-size:12px;">${found}/${list.length}</span>${bonus ? `<small>+${bonus}% tank pearls complete!</small>` : ""}`;
      body.appendChild(head);

      const grid = document.createElement('div');
      grid.className = 'fish-grid';
      for (const sp of list) {
        const entry = save.discoveries[sp.id];
        const meta = RARITY_META[sp.rarity];
        const minDepthM = Math.round(sp.diveDepthMin * z.maxDepthMeters);
        const card = document.createElement('div');
        card.className = `fish-card${entry ? '' : ' locked'}`;
        if (entry) {
          card.innerHTML = `
            <span class="badge" style="color:${meta.color};background:${meta.bg};">${meta.label}</span>
            <img src="${getFishThumbnail(sp, true)}" alt="${sp.name}" />
            <div class="fish-card-name">${sp.name}</div>
            ${roleBadge(getSpeciesTankRole(sp))}
            <div class="fish-card-note role-note">${escapeHtml(getSpeciesTankRole(sp).shortDesc)}</div>
            <div class="fish-card-note">${formatMasteryStars(getMasteryStars(entry.count))} ×${entry.count} · Best ${entry.bestSize.toFixed(2)}× ${isWhopper(save.discoveries, sp.id) ? '♛ Whopper' : ''}</div>
            <div class="fish-card-note">${sp.note}</div>
            <div class="fish-card-note" style="color:var(--accent-aqua);font-weight:700;">Caught ×${entry.count} · +${sp.pearlRate}/m · ${sp.xpValue} XP</div>
          `;
        } else {
          card.innerHTML = `
            <span class="badge" style="color:${meta.color};background:${meta.bg};opacity:0.7;">${meta.label}</span>
            <img src="${getFishThumbnail(sp, false)}" alt="Undiscovered fish" />
            <div class="fish-card-name" style="opacity:0.65">???</div>
            <div class="fish-card-note">Below ${minDepthM}m in ${z.name}</div>
          `;
        }
        grid.appendChild(card);
      }
      body.appendChild(grid);
    }
  }

  private fillMorphs(body: HTMLElement, save: SaveState): void {
    const pairs = SPECIES.reduce((n, sp) => n + (save.morphsDiscovered[sp.id]?.length ?? 0), 0);
    this.section(body, `Morphs (${pairs}/${SPECIES.length * MORPH_LIST.length})`);
    const collection = document.createElement('div');
    collection.className = 'morph-list';
    for (const sp of SPECIES) {
      const found = save.morphsDiscovered[sp.id] ?? [];
      const row = document.createElement('div');
      row.className = 'morph-row';
      row.innerHTML = `<strong>${found.length ? sp.name : 'Unknown'}</strong>` +
        MORPH_LIST.map(m => `<span class="morph-chip ${found.includes(m.id) ? 'found' : ''}"
          title="${m.name}">${found.includes(m.id) ? m.name : '?'}</span>`).join('');
      collection.appendChild(row);
    }
    body.appendChild(collection);
  }

  private fillLeviathans(body: HTMLElement, save: SaveState): void {
    this.section(body, 'Leviathans');
    for (const l of LEVIATHANS) {
      const zone = ZONE_MAP[l.zone];
      const n = save.leviathansDefeated[l.id] ?? 0;
      this.entry(
        body,
        `${escapeHtml(l.name)} · ${n > 0 ? `Landed ×${n}` : 'Not yet landed'}`,
        `${escapeHtml(zone.name)} · Trophy: ${escapeHtml(l.trophyName)}<br>${
          n > 0
            ? escapeHtml(l.trophyDescription)
            : `Hint: it sometimes lurks in ${escapeHtml(zone.name)}. Dive past 65% of your line, then Tug during its ${l.zone === 'astral' ? 'lunges and pulses' : 'lunges'}.`
        }`,
        n === 0
      );
    }
  }

  private fillGuideSheet(panel: HTMLElement, save: SaveState, notif: ReturnType<typeof getNotificationSummary>): void {
    const discovered = SPECIES.filter(sp => save.discoveries[sp.id]).length;
    panel.appendChild(
      this.makeHeader('Field Guide', `${discovered} of ${SPECIES.length} species discovered`)
    );
    panel.appendChild(
      this.makeTabs<GuideTab>(4, [
        { id: 'species', label: 'Species' },
        { id: 'ocean', label: 'Ocean' },
        { id: 'museum', label: 'Museum', dot: notif.museumCount > 0 },
        { id: 'awards', label: 'Awards' }
      ], this.guideTab, (id) => {
        this.guideTab = id;
      })
    );
    if (this.guideTab === 'species') {
      panel.appendChild(
        this.makePills<SpeciesPill>([
          { id: 'guide', label: 'Guide' },
          { id: 'morphs', label: 'Morphs' },
          { id: 'leviathans', label: 'Leviathans' },
          { id: 'rares', label: 'Rares & Junk' }
        ], this.speciesView, (id) => {
          this.speciesView = id;
        }, 'Species views')
      );
    }

    const body = document.createElement('div');
    body.className = 'sheet-body';
    if (this.guideTab === 'species') {
      if (this.speciesView === 'morphs') this.fillMorphs(body, save);
      else if (this.speciesView === 'leviathans') this.fillLeviathans(body, save);
      else if (this.speciesView === 'rares') this.fillRaresAndJunk(body, save);
      else this.fillSpeciesGuide(body, save);
    } else if (this.guideTab === 'ocean') {
      this.fillLivingOcean(body, save);
    } else if (this.guideTab === 'museum') {
      this.fillMuseum(body, save);
    } else {
      this.fillAwards(body, save);
    }
    panel.appendChild(body);
  }

  private priceLabel(cost: number): string {
    return `<span class="pearl-dot" style="width:11px;height:11px;"></span> ${cost}`;
  }

  private fillTankDecor(body: HTMLElement, save: SaveState): void {
    const arrangeCard = document.createElement('div');
    arrangeCard.className = 'card';
    arrangeCard.innerHTML = `
      <div class="card-col">
        <div class="card-title"><span>Decor Layout</span></div>
        <div class="card-desc">Drag placed decor left or right and mirror-flip pieces in ${escapeHtml(TANK_MAP[save.activeTankId]?.name ?? 'this tank')}.</div>
      </div>
      <button type="button" class="btn btn-ghost" id="btn-shop-arrange" ${save.activeDecor.length === 0 ? 'disabled' : ''}>Arrange</button>
    `;
    arrangeCard.querySelector('#btn-shop-arrange')?.addEventListener('click', () => this.actions.onToggleArrangeMode(true));
    body.appendChild(arrangeCard);

    this.section(body, 'Aquarium Decor');
    for (const d of DECOR_ITEMS) {
      const owned = save.ownedDecor.includes(d.id);
      if (!owned && d.id === 'curator_lantern') continue;
      const active = save.activeDecor.includes(d.id);
      const levelLocked = !owned && save.level < d.requiredLevel;
      const card = document.createElement('div');
      card.className = `card${levelLocked ? ' card-locked' : ''}`;
      card.innerHTML = `
        <div class="theme-swatch" style="background:linear-gradient(135deg, ${d.primaryColor}, ${d.secondaryColor});"></div>
        <div class="card-col">
          <div class="card-title">
            <span>${escapeHtml(d.name)}</span>
            ${levelLocked ? `<span class="badge lock-badge">Lv ${d.requiredLevel}</span>` : ''}
          </div>
          <div class="card-desc">${escapeHtml(d.description)}</div>
        </div>
        <button type="button" class="btn ${owned ? (active ? 'btn-gold' : 'btn-ghost') : levelLocked ? 'btn-ghost' : 'btn-primary'}" ${!owned && (levelLocked || save.pearls < d.cost) ? 'disabled' : ''}>
          ${owned ? (active ? 'Placed' : 'Place') : levelLocked ? `Lv ${d.requiredLevel} req` : this.priceLabel(d.cost)}
        </button>
      `;
      card.querySelector('button')?.addEventListener('click', () => this.actions.onBuyOrToggleDecor(d.id));
      body.appendChild(card);
    }
  }

  private fillTankCompanions(body: HTMLElement, save: SaveState): void {
    this.section(body, 'Reef Companions');
    for (const c of COMPANIONS) {
      const owned = save.ownedCompanions.includes(c.id);
      const active = save.activeCompanions.includes(c.id);
      const levelLocked = !owned && save.level < c.requiredLevel;
      const toggleLabel = owned ? getCompanionToggleLabel(active) : '';
      const stateLabel = owned ? getCompanionStateLabel(active) : '';
      const toggleAria = owned
        ? ` aria-label="${escapeHtml(`${toggleLabel} ${c.name} (currently ${stateLabel.toLowerCase()})`)}"`
        : '';
      const card = document.createElement('div');
      card.className = `card${levelLocked ? ' card-locked' : ''}`;
      card.innerHTML = `
        <div class="companion-swatch" style="background:linear-gradient(135deg, ${c.primaryColor}, ${c.secondaryColor});">${escapeHtml(c.icon)}</div>
        <div class="card-col">
          <div class="card-title">
            <span>${escapeHtml(c.name)}</span>
            <span class="companion-bonus-badge">${escapeHtml(c.bonusLabel)}</span>
            ${owned ? `<span class="companion-state-badge${active ? ' on' : ''}">${stateLabel}</span>` : ''}
            ${levelLocked ? `<span class="badge lock-badge">Lv ${c.requiredLevel}</span>` : ''}
          </div>
          <div class="card-desc">${escapeHtml(c.description)}</div>
        </div>
        <button type="button" class="btn ${owned ? (active ? 'btn-gold' : 'btn-ghost') : levelLocked ? 'btn-ghost' : 'btn-primary'}"${toggleAria} ${!owned && (levelLocked || save.pearls < c.cost) ? 'disabled' : ''}>
          ${owned ? toggleLabel : levelLocked ? `Lv ${c.requiredLevel} req` : this.priceLabel(c.cost)}
        </button>
      `;
      card.querySelector('button')?.addEventListener('click', () => this.actions.onBuyOrToggleCompanion(c.id));
      body.appendChild(card);
    }
  }

  private fillTankThemes(body: HTMLElement, save: SaveState): void {
    this.section(body, `Tank Themes (${TANK_MAP[save.activeTankId]?.shortName ?? 'Lagoon'})`);
    for (const t of THEMES) {
      const owned = save.ownedThemes.includes(t.id);
      const active = save.activeTheme === t.id;
      const levelLocked = !owned && save.level < t.requiredLevel;
      const biomes = (Object.hasOwn(THEME_ZONE_AFFINITY, t.id) ? THEME_ZONE_AFFINITY[t.id] : [])
        .map((zid) => ZONE_MAP[zid]?.name)
        .filter((n): n is string => !!n);
      const card = document.createElement('div');
      card.className = `card${levelLocked ? ' card-locked' : ''}`;
      card.innerHTML = `
        <div class="theme-swatch" style="background:linear-gradient(180deg, ${t.waterTop}, ${t.waterMid}, ${t.waterBottom});"></div>
        <div class="card-col">
          <div class="card-title">
            <span>${escapeHtml(t.name)}</span>
            ${levelLocked ? `<span class="badge lock-badge">Lv ${t.requiredLevel}</span>` : ''}
          </div>
          <div class="card-desc">${escapeHtml(t.description)}</div>
          ${biomes.length > 0
            ? `<div class="biome-tags" title="Fish from these zones are at home here and boost tank pearls">🏡 ${biomes.map((n) => `<span class="biome-tag">${escapeHtml(n)}</span>`).join('')}</div>`
            : ''}
        </div>
        <button type="button" class="btn ${owned ? (active ? 'btn-gold' : 'btn-ghost') : levelLocked ? 'btn-ghost' : 'btn-primary'}" ${!owned && (levelLocked || save.pearls < t.cost) ? 'disabled' : ''}>
          ${owned ? (active ? 'Active' : 'Use') : levelLocked ? `Lv ${t.requiredLevel} req` : this.priceLabel(t.cost)}
        </button>
      `;
      card.querySelector('button')?.addEventListener('click', () => this.actions.onBuyOrEquipTheme(t.id));
      body.appendChild(card);
    }
  }

  private fillTankWings(body: HTMLElement, save: SaveState): void {
    this.section(body, 'Aquarium Wings');
    for (const t of TANKS) {
      const unlocked = save.unlockedTanks.includes(t.id);
      const isActive = save.activeTankId === t.id;
      const levelLocked = !unlocked && save.level < t.requiredLevel;
      const snap = unlocked ? getTankWingSnapshot(save, t.id) : null;
      const card = document.createElement('div');
      card.className = `card${levelLocked ? ' card-locked' : ''}`;
      card.innerHTML = `
        <div class="theme-swatch" style="background:radial-gradient(circle at 30% 30%, ${t.accentColor}, #072235);"></div>
        <div class="card-col">
          <div class="card-title">
            <span>${escapeHtml(t.name)}</span>
            ${unlocked ? `<span class="badge" style="color:${t.accentColor};background:rgba(255,255,255,0.1);">${snap?.fish.length ?? 0} fish</span>` : ''}
            ${levelLocked ? `<span class="badge lock-badge">Lv ${t.requiredLevel}</span>` : ''}
          </div>
          <div class="card-desc">${escapeHtml(t.description)}</div>
        </div>
        <button type="button" class="btn ${unlocked ? (isActive ? 'btn-gold' : 'btn-ghost') : levelLocked ? 'btn-ghost' : 'btn-primary'}" ${isActive || (!unlocked && (levelLocked || save.pearls < t.cost)) ? 'disabled' : ''}>
          ${unlocked ? (isActive ? 'Viewing' : 'Switch') : levelLocked ? `Lv ${t.requiredLevel} req` : this.priceLabel(t.cost)}
        </button>
      `;
      card.querySelector('button')?.addEventListener('click', () => {
        if (unlocked) this.actions.onSwitchTank(t.id);
        else this.actions.onUnlockTank(t.id);
      });
      body.appendChild(card);
    }
  }

  /** Stock projection under a supply's description, plus a proportional "Fill to cap" button when the pack would overshoot. */
  private supplyProjectionHtml(save: SaveState, s: (typeof SUPPLIES)[number]): string {
    const p = getSupplyProjection(save, s);
    if (!p || p.fillGain <= 0) return '';
    const fill =
      p.fillOffered
        ? `<button type="button" class="btn btn-ghost supply-fill" data-fill-supply${save.pearls < p.fillCost || save.level < s.requiredLevel ? ' disabled' : ''}>Fill +${p.fillGain} for ${p.fillCost}</button>`
        : '';
    return `<div class="supply-projection${p.wasted > 0 ? ' supply-waste' : ''}">${escapeHtml(p.text)}</div>${fill}`;
  }

  private fillSupplies(body: HTMLElement, save: SaveState, hud: HudSnapshot): void {
    if (save.bait <= 0 || save.food <= 0) {
      const ready = hud.forageCooldownSec <= 0;
      const card = document.createElement('div');
      card.className = 'card forage-card';
      card.innerHTML = `
        <div class="supply-icon">🌿</div>
        <div class="card-col">
          <div class="card-title"><span>Free Forage</span></div>
          <div class="card-desc">Scrounge up +1 🪱 bait and +1 🥣 food for free.</div>
        </div>
        <button type="button" class="btn btn-gold" data-forage-now${ready ? '' : ' disabled'}>${ready ? 'Forage Free' : `Forage ${Math.ceil(hud.forageCooldownSec)}s`}</button>
      `;
      card.querySelector('[data-forage-now]')?.addEventListener('click', () => this.actions.onForage());
      body.appendChild(card);
    }
    for (const s of SUPPLIES) {
      const levelLocked = save.level < s.requiredLevel;
      const block = getSupplyPurchaseBlock(save, s);
      const stockFull = block === 'stamina_full' || block === 'bait_full' || block === 'food_full';
      const canBuy = block === null;
      const card = document.createElement('div');
      card.className = `card${levelLocked ? ' card-locked' : ''}`;
      card.innerHTML = `
        <div class="supply-icon">${s.icon}</div>
        <div class="card-col">
          <div class="card-title">
            <span>${s.name}</span>
            ${levelLocked ? `<span class="badge lock-badge">Lv ${s.requiredLevel}</span>` : ''}
          </div>
          <div class="card-desc">${s.description}</div>
          ${levelLocked ? '' : this.supplyProjectionHtml(save, s)}
        </div>
        <button type="button" class="btn ${levelLocked || stockFull ? 'btn-ghost' : 'btn-primary'}" data-buy-supply ${canBuy ? '' : 'disabled'}>
          ${levelLocked ? `Lv ${s.requiredLevel} req` : stockFull ? 'Full' : this.priceLabel(s.cost)}
        </button>
      `;
      card.querySelector('[data-buy-supply]')?.addEventListener('click', () => this.actions.onBuySupply(s.id));
      card.querySelector('[data-fill-supply]')?.addEventListener('click', () => this.actions.onBuySupply(s.id, true));
      body.appendChild(card);
    }
  }

  private fillUpgrades(body: HTMLElement, save: SaveState): void {
    for (const u of UPGRADES) {
      const lvl = save.upgrades[u.id];
      const isMax = lvl >= u.maxLevel;
      const cost = getUpgradeCost(u.id, lvl);
      const reqLevel = isMax ? 0 : u.requiredPlayerLevel(lvl + 1);
      const levelLocked = !isMax && save.level < reqLevel;
      const tier = getUpgradeTier(lvl, u.maxLevel);
      const tierMeta = GEAR_TIER_META[tier];
      const tierName = u.tierNames[Math.min(u.tierNames.length - 1, lvl)] ?? u.name;

      const card = document.createElement('div');
      card.className = `card${levelLocked ? ' card-locked' : ''}`;
      card.style.borderColor = `${tierMeta.color}44`;
      const pips = Array.from({ length: u.maxLevel }, (_, i) =>
        `<span class="level-pip${i < lvl ? ' filled' : ''}"${i < lvl ? ` style="background:${tierMeta.color};box-shadow:0 0 6px ${tierMeta.color}99;"` : ''}></span>`
      ).join('');
      card.innerHTML = `
        <div class="card-col">
          <div class="card-title">
            <span>${u.name}</span>
            <span class="badge" style="color:${tierMeta.color};background:${tierMeta.bg};border:1px solid ${tierMeta.color}44;">${tierMeta.label}</span>
            <span class="upgrade-stat">${u.valueLabel(lvl)}</span>
          </div>
          <div class="upgrade-tier-name" style="color:${tierMeta.color}">${tierName}</div>
          <div class="card-desc">${u.description}</div>
          <div class="level-pips">${pips}</div>
        </div>
        <button type="button" class="btn ${isMax || levelLocked ? 'btn-ghost' : 'btn-primary'}" ${isMax || levelLocked || save.pearls < cost ? 'disabled' : ''}>
          ${isMax ? 'MAX' : levelLocked ? `Lv ${reqLevel} req` : this.priceLabel(cost)}
        </button>
      `;
      card.querySelector('button')?.addEventListener('click', () => this.actions.onBuyUpgrade(u.id));
      body.appendChild(card);
    }
  }

  private fillShopSheet(
    panel: HTMLElement,
    save: SaveState,
    hud: HudSnapshot,
    shopTab: ShopTab,
    notif: ReturnType<typeof getNotificationSummary>
  ): void {
    const maxStamina = getMaxStamina(save.upgrades.stamina);
    panel.appendChild(
      this.makeHeader(
        'Tackle Shop',
        `<span data-live-pearls>${save.pearls}</span> pearls · 🪱 ${save.bait} · 🥣 ${save.food} · ⚡ ${save.stamina}/${maxStamina}`
      )
    );

    const { topTab, tankSub } = resolveShopSection(shopTab, this.tankSubTab);
    panel.appendChild(
      this.makeTabs<ShopTab>(4, [
        { id: 'supplies', label: 'Supplies' },
        { id: 'upgrades', label: 'Gear' },
        { id: 'decor', label: 'Tank' },
        { id: 'angler', label: 'Dock', dot: notif.dockCount > 0 }
      ], topTab, (id) => {
        this.actions.onSetShopTab(id);
      })
    );

    if (topTab === 'upgrades') {
      panel.appendChild(
        this.makePills<GearSubTab>([
          { id: 'upgrades', label: 'Upgrades' },
          { id: 'lures', label: 'Lures' },
          { id: 'bobbers', label: 'Bobbers' },
          { id: 'craft', label: 'Craft' }
        ], this.gearSubTab, (id) => {
          this.gearSubTab = id;
        }, 'Gear sections')
      );
    } else if (topTab === 'decor') {
      panel.appendChild(
        this.makePills<TankSubTab>([
          { id: 'decor', label: 'Decor' },
          { id: 'companions', label: 'Companions' },
          { id: 'themes', label: 'Themes' },
          { id: 'wings', label: 'Wings' }
        ], tankSub, (id) => {
          this.tankSubTab = id;
          // Leave the legacy 'themes' shop tab so the resolved sub-tab follows the pill.
          if (shopTab === 'themes') this.actions.onSetShopTab('decor');
        }, 'Tank sections')
      );
    } else if (topTab === 'angler') {
      panel.appendChild(
        this.makePills<DockSubTab>([
          { id: 'tasks', label: 'Tasks' },
          { id: 'trainer', label: 'Trainer & Stall' }
        ], this.dockSubTab, (id) => {
          this.dockSubTab = id;
        }, 'Dock sections')
      );
    }

    const body = document.createElement('div');
    body.className = 'sheet-body';

    const hintSection: ShopHintSection | null =
      topTab === 'supplies' ? 'supplies' : topTab === 'upgrades' ? 'gear' : topTab === 'decor' ? 'tank' : null;
    const affordHint = hintSection ? getShopAffordHint(save, hintSection) : null;
    if (affordHint) {
      const hint = document.createElement('div');
      hint.className = 'shop-afford-hint';
      hint.dataset.shopHint = '';
      hint.textContent = affordHint;
      body.appendChild(hint);
    }

    if (topTab === 'supplies') {
      this.fillSupplies(body, save, hud);
    } else if (topTab === 'upgrades') {
      if (this.gearSubTab === 'lures') this.fillLuresTab(body, save);
      else if (this.gearSubTab === 'bobbers') this.fillBobbersTab(body, save);
      else if (this.gearSubTab === 'craft') this.fillGearCraft(body, save);
      else this.fillUpgrades(body, save);
    } else if (topTab === 'decor') {
      if (tankSub === 'companions') this.fillTankCompanions(body, save);
      else if (tankSub === 'themes') this.fillTankThemes(body, save);
      else if (tankSub === 'wings') this.fillTankWings(body, save);
      else this.fillTankDecor(body, save);
    } else {
      if (this.dockSubTab === 'trainer') this.fillDockTrainer(body, save);
      else this.fillDockTasks(body, save);
    }

    panel.appendChild(body);
  }

  /** Register the bond badge/bar inside a freshly built card or popover for in-place patching. */
  private registerBondRefs(root: HTMLElement, uid: string): void {
    const badge = root.querySelector<HTMLElement>('.bond-badge');
    const fill = root.querySelector<HTMLElement>('.bond-bar > span');
    if (badge && fill) this.bondRefs.push({ uid, badge, fill });
  }

  private updateBondBars(save: SaveState): void {
    if (!this.bondRefs.length) return;
    const owned = new Map(getAllOwnedFish(save).map((f) => [f.uid, f] as const));
    for (const ref of this.bondRefs) {
      if (!ref.badge.isConnected) continue;
      const fish = owned.get(ref.uid);
      if (!fish) continue;
      const text = bondLabel(fish);
      if (ref.badge.textContent !== text) ref.badge.textContent = text;
      const width = `${getBondInfo(fish).progressPct}%`;
      if (ref.fill.style.width !== width) ref.fill.style.width = width;
    }
  }

  /** Patch the mounted Reef Goal card (bar, count, Claim state) without rebuilding the sheet. */
  private updateReefGoalCard(save: SaveState): void {
    const card = this.root.querySelector<HTMLElement>('[data-goal-card]');
    if (!card) return;
    const goal = getActiveReefGoal(save);
    // A claimed/advanced goal changes claimedGoals (stable key) and rebuilds; never patch a stale card.
    if (!goal || card.dataset.goalCard !== goal.id) return;
    const prog = getReefGoalProgress(save, goal);
    const width = `${Math.round((prog.current / prog.target) * 100)}%`;
    const bar = card.querySelector<HTMLElement>('[data-goal-bar]');
    if (bar && bar.style.width !== width) bar.style.width = width;
    const label = card.querySelector<HTMLElement>('[data-goal-label]');
    const text = `${prog.current}/${prog.target}`;
    if (label && label.textContent !== text) label.textContent = text;
    const claim = card.querySelector<HTMLButtonElement>('[data-goal-claim]');
    if (claim && claim.disabled === prog.complete) claim.disabled = !prog.complete;
    card.classList.toggle('ready', prog.complete);
    const state = card.querySelector<HTMLElement>('[data-goal-state]');
    const stateText = prog.complete ? 'Ready to claim' : '';
    if (state && state.textContent !== stateText) state.textContent = stateText;
  }

  private updateHunger(save: SaveState): void {
    if (!this.hungerRefs.size) return;
    for (const fish of getAllOwnedFish(save)) {
      const refs = this.hungerRefs.get(fish.uid);
      if (!refs) continue;
      const hunger = Math.max(0, Math.min(100, Math.round(fish.hunger)));
      const hungry = fish.hunger < HUNGRY_THRESHOLD;
      const text = `Hunger ${hunger}%${hungry ? ' · Hungry!' : ''}`;
      if (refs.label.textContent === text) continue;
      refs.label.textContent = text;
      refs.bar.style.width = `${hunger}%`;
      refs.bar.style.background = hungry ? '#ff9f43' : hunger < 65 ? '#ffd466' : 'var(--accent-mint)';
      refs.label.classList.toggle('rate-dim', hungry);
    }
  }

  private fillCustomizeSheet(panel: HTMLElement, save: SaveState, fish: FishInstance | null): void {
    const sp = fish ? SPECIES_MAP[fish.speciesId] : undefined;
    if (!fish || !sp) {
      panel.appendChild(this.makeHeader('Dress Up', 'Pick a fish from the tank or My Fish first.'));
      return;
    }
    const name = escapeHtml(fish.nickname || sp.name);
    panel.appendChild(
      this.makeHeader(`Dress Up · ${name}`, `${escapeHtml(sp.name)} · <span class="pearl-dot res-pearl"></span> <span data-live-pearls>${save.pearls}</span> pearls`)
    );
    const body = document.createElement('div');
    body.className = 'sheet-body';

    const preview = document.createElement('div');
    preview.className = 'dress-preview';
    preview.innerHTML = `<img src="${fishThumb(fish, sp)}" alt="${name} preview" />`;
    body.appendChild(preview);

    this.section(body, 'Nickname');
    const nickRow = document.createElement('div');
    nickRow.className = 'nick-row dress-nick-row';
    nickRow.innerHTML = `
      <input class="nick-input" maxlength="16" placeholder="Nickname" aria-label="Nickname for ${escapeHtml(sp.name)}" data-nick-input="${escapeHtml(fish.uid)}">
      <button type="button" class="btn btn-ghost" data-act="rename">Save</button>`;
    body.appendChild(nickRow);
    const dressNickInput = nickRow.querySelector<HTMLInputElement>('input')!;
    const commitDressNick = this.wireNickInput(dressNickInput, fish);
    nickRow.querySelector('[data-act="rename"]')?.addEventListener('click', () => {
      if (commitDressNick()) this.refresh();
    });

    this.entry(body, `${morphDef(fish.morph).name} morph`, 'Dyes layer over the original colours.');

    const curDye = fish.dyeId ?? 'natural';
    const curAcc = fish.accessoryId ?? 'none';

    this.section(body, 'Colour Sets');
    const dyeGrid = document.createElement('div');
    dyeGrid.className = 'swatch-grid';
    for (const d of DYE_LIST) {
      const owned = save.ownedDyes.includes(d.id);
      if (!owned && d.museumOnly) continue;
      dyeGrid.appendChild(
        this.makeSwatch({
          img: fishThumb(fish, sp, { dyeId: d.id, accessoryId: fish.accessoryId }),
          label: getDyeDef(d.id).name,
          owned,
          selected: curDye === d.id,
          cost: d.cost,
          canAfford: save.pearls >= d.cost,
          onUse: () => this.actions.onSetFishDye(fish.uid, d.id),
          onBuy: () => this.actions.onBuyDye(d.id)
        })
      );
    }
    body.appendChild(dyeGrid);

    this.section(body, 'Accessories');
    const accGrid = document.createElement('div');
    accGrid.className = 'swatch-grid';
    for (const a of ACCESSORY_LIST) {
      const owned = save.ownedAccessories.includes(a.id);
      accGrid.appendChild(
        this.makeSwatch({
          img: fishThumb(fish, sp, { dyeId: fish.dyeId, accessoryId: a.id }),
          label: getAccessoryDef(a.id).name,
          title: a.description,
          owned,
          selected: curAcc === a.id,
          cost: a.cost,
          canAfford: save.pearls >= a.cost,
          onUse: () => this.actions.onSetFishAccessory(fish.uid, a.id),
          onBuy: () => this.actions.onBuyAccessory(a.id)
        })
      );
    }
    body.appendChild(accGrid);

    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'btn btn-primary dress-done';
    done.textContent = 'Done';
    done.addEventListener('click', () => this.actions.onOpenSheet(null));
    body.appendChild(done);

    panel.appendChild(body);
  }

  private makeSwatch(o: {
    img: string;
    label: string;
    title?: string;
    owned: boolean;
    selected: boolean;
    cost: number;
    canAfford: boolean;
    onUse: () => void;
    onBuy: () => void;
  }): HTMLElement {
    const cell = document.createElement('div');
    cell.className = `swatch${o.selected ? ' selected' : ''}${o.owned ? '' : ' locked'}`;
    if (o.title) cell.title = o.title;
    const face = document.createElement(o.owned ? 'button' : 'div');
    face.className = 'swatch-face';
    face.innerHTML = `<img src="${o.img}" alt="" /><span class="swatch-name">${escapeHtml(o.label)}</span>`;
    if (o.owned) {
      const btn = face as HTMLButtonElement;
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(o.selected));
      btn.setAttribute('aria-label', `${o.label}${o.selected ? ' (equipped)' : ''}`);
      btn.addEventListener('click', () => {
        if (!o.selected) o.onUse();
      });
    }
    cell.appendChild(face);
    if (!o.owned) {
      const buy = document.createElement('button');
      buy.type = 'button';
      buy.className = 'btn btn-gold swatch-buy';
      buy.disabled = !o.canAfford;
      buy.setAttribute('aria-label', `Buy ${o.label} for ${o.cost} pearls`);
      buy.textContent = `Buy · ${o.cost}`;
      buy.addEventListener('click', o.onBuy);
      cell.appendChild(buy);
    }
    return cell;
  }

  private updateEggTimer(root: HTMLElement, egg: NonNullable<SaveState['breeding']>): void {
    const bar = root.querySelector<HTMLProgressElement>('.egg-progress');
    const label = root.querySelector<HTMLElement>('.egg-time');
    if (!bar || !label) return;
    const remaining = Math.max(0, egg.readyAt - Date.now());
    const seconds = Math.ceil(remaining / 1000);
    bar.value = 1 - remaining / Math.max(1, egg.readyAt - egg.startedAt);
    label.textContent = seconds
      ? `Hatching… ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
      : 'Ready to hatch!';
  }

  private updateExpeditionTimers(root: HTMLElement, save: SaveState): void {
    const exps = save.expeditions ?? [];
    if (exps.length === 0) return;
    const byId = new Map(exps.map((e) => [e.id, e]));
    const now = Date.now();
    root.querySelectorAll<HTMLProgressElement>('.exp-progress').forEach((bar) => {
      const id = bar.dataset.expProgress;
      const exp = id ? byId.get(id) : undefined;
      if (!exp) return;
      const remaining = Math.max(0, exp.endsAt - now);
      const total = Math.max(1, exp.endsAt - exp.startedAt);
      bar.max = 1;
      bar.value = Math.max(0, Math.min(1, 1 - remaining / total));
    });
    root.querySelectorAll<HTMLElement>('.exp-time').forEach((label) => {
      const id = label.dataset.expTime;
      const exp = id ? byId.get(id) : undefined;
      if (!exp) return;
      const remaining = Math.max(0, exp.endsAt - now);
      if (remaining <= 0) {
        label.textContent = 'Ready to claim!';
      } else {
        const totalSec = Math.ceil(remaining / 1000);
        const hrs = Math.floor(totalSec / 3600);
        const mins = Math.floor((totalSec % 3600) / 60);
        const secs = totalSec % 60;
        label.textContent = hrs > 0
          ? `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`
          : `${mins}:${String(secs).padStart(2, '0')}`;
      }
    });
    root.querySelectorAll<HTMLButtonElement>('[data-exp-claim]').forEach((btn) => {
      const id = btn.dataset.expClaim;
      const exp = id ? byId.get(id) : undefined;
      if (!exp) return;
      const ready = now >= exp.endsAt;
      btn.disabled = !ready;
      btn.closest('.expedition-card')?.classList.toggle('ready', ready);
    });
    root.querySelectorAll<HTMLButtonElement>('[data-exp-recall]').forEach((btn) => {
      const id = btn.dataset.expRecall;
      const exp = id ? byId.get(id) : undefined;
      if (!exp) return;
      btn.disabled = now >= exp.endsAt;
    });
  }

  private fillExpeditions(body: HTMLElement, save: SaveState): void {
    const exps = save.expeditions ?? [];
    this.section(body, `Charted Expeditions (${exps.length}/${MAX_EXPEDITIONS})`);

    for (const e of exps) {
      const route = EXPEDITION_ROUTE_MAP[e.routeId];
      const fish = (save.storedFish ?? []).find((f) => f.uid === e.fishUid);
      const sp = fish ? SPECIES_MAP[fish.speciesId] : undefined;
      const fishLabel = fish ? (fish.nickname || sp?.name || fish.speciesId) : 'Scout';
      const affinity = !!(route && fish && hasBiomeAffinity(route, fish.speciesId));
      const ready = isExpeditionReady(e);
      const expIdEsc = escapeHtml(e.id);

      const card = document.createElement('section');
      card.className = `card log-card expedition-card${ready ? ' ready' : ''}`;
      card.innerHTML = `
        <div class="card-title">
          <span>${route ? `${route.icon} ${escapeHtml(route.name)}` : escapeHtml(e.routeId)}</span>
          ${affinity ? '<span class="badge affinity-badge">★ Affinity</span>' : ''}
        </div>
        <div class="card-desc">
          Scout: <strong>${escapeHtml(fishLabel)}</strong>
          <progress class="exp-progress" data-exp-progress="${expIdEsc}" aria-label="Expedition progress" max="1" value="0"></progress>
          <span class="exp-time" data-exp-time="${expIdEsc}"></span>
        </div>
        <div class="order-actions">
          <button type="button" class="btn btn-primary" data-act="claim" data-exp-claim="${expIdEsc}"${ready ? '' : ' disabled'}>Claim Haul</button>
          <button type="button" class="btn btn-ghost" data-act="cancel" data-exp-recall="${expIdEsc}"${ready ? ' disabled' : ''}>Recall</button>
        </div>
      `;
      card.querySelector('[data-act="claim"]')?.addEventListener('click', () => this.actions.onClaimExpedition(e.id));
      card.querySelector('[data-act="cancel"]')?.addEventListener('click', () => this.actions.onCancelExpedition(e.id));
      this.updateExpeditionTimers(card, save);
      body.appendChild(card);
    }

    if (exps.length < MAX_EXPEDITIONS) {
      const unlockedRoutes = EXPEDITION_ROUTES.filter((r) => save.level >= r.requiredLevel);
      const curRoute = EXPEDITION_ROUTE_MAP[this.expRouteId];
      if (!curRoute || save.level < curRoute.requiredLevel) {
        this.expRouteId = unlockedRoutes[0]?.id ?? EXPEDITION_ROUTES[0].id;
      }
      const selectedRoute = EXPEDITION_ROUTE_MAP[this.expRouteId];
      const availableFish = getAvailableExpeditionFish(save);
      if (!availableFish.some((f) => f.uid === this.expFishUid)) {
        this.expFishUid = availableFish[0]?.uid ?? '';
      }

      const routeOptions = EXPEDITION_ROUTES.map((r) => {
        const locked = save.level < r.requiredLevel;
        const label = `${r.icon} ${r.name} (${r.durationMin}m)${locked ? ` · Lv ${r.requiredLevel} req` : ''}`;
        return `<option value="${escapeHtml(r.id)}"${r.id === this.expRouteId ? ' selected' : ''}${locked ? ' disabled' : ''}>${escapeHtml(label)}</option>`;
      }).join('');

      const fishOptions =
        availableFish.length > 0
          ? availableFish
              .map((f) => {
                const sp = SPECIES_MAP[f.speciesId];
                const aff = selectedRoute && hasBiomeAffinity(selectedRoute, f.speciesId);
                const label = `${f.nickname || sp?.name || f.speciesId}${aff ? ' ★ Affinity' : ''}`;
                return `<option value="${escapeHtml(f.uid)}"${f.uid === this.expFishUid ? ' selected' : ''}>${escapeHtml(label)}</option>`;
              })
              .join('')
          : '<option value="">No idle fish in Cove Storage</option>';

      const canDispatch =
        availableFish.length > 0 &&
        unlockedRoutes.length > 0 &&
        save.level >= selectedRoute.requiredLevel &&
        !!this.expFishUid;

      const preview = getExpeditionDispatchPreview(save, this.expRouteId, this.expFishUid);
      const previewHtml =
        availableFish.length === 0 || !preview
          ? 'Move a fish to Cove Storage to send on expeditions.'
          : `${escapeHtml(preview.routeLine)}<br><span class="exp-affinity-hint${preview.affinity ? ' on' : ''}" data-exp-affinity>${escapeHtml(preview.affinityHint)}</span>`;

      const form = document.createElement('div');
      form.className = 'card exp-dispatch-form';
      form.innerHTML = `
        <div class="exp-form-fields">
          <select class="exp-select" id="exp-route-select" aria-label="Expedition route">${routeOptions}</select>
          <select class="exp-select" id="exp-fish-select" aria-label="Scout fish"${availableFish.length === 0 ? ' disabled' : ''}>${fishOptions}</select>
        </div>
        <div class="card-desc" data-exp-preview>${previewHtml}</div>
        <button type="button" class="btn btn-primary" id="btn-dispatch-exp"${canDispatch ? '' : ' disabled'}>Dispatch Scout</button>
      `;

      const routeSel = form.querySelector<HTMLSelectElement>('#exp-route-select')!;
      const fishSel = form.querySelector<HTMLSelectElement>('#exp-fish-select')!;
      routeSel.addEventListener('change', () => {
        this.expRouteId = routeSel.value as ExpeditionRouteId;
        this.refresh();
      });
      fishSel.addEventListener('change', () => {
        // Refresh the route description + affinity hint in place (the select keeps its
        // value/focus and the route's rebuild key stays untouched).
        this.expFishUid = fishSel.value;
        const next = getExpeditionDispatchPreview(save, this.expRouteId, this.expFishUid);
        const desc = form.querySelector<HTMLElement>('[data-exp-preview]');
        if (desc && next) {
          desc.innerHTML = `${escapeHtml(next.routeLine)}<br><span class="exp-affinity-hint${next.affinity ? ' on' : ''}" data-exp-affinity>${escapeHtml(next.affinityHint)}</span>`;
        }
      });
      form.querySelector('#btn-dispatch-exp')?.addEventListener('click', () => {
        if (!this.expFishUid) return;
        this.actions.onStartExpedition(this.expRouteId, this.expFishUid);
      });
      body.appendChild(form);
    }
  }

  private fillHatchery(body: HTMLElement, save: SaveState): void {
    const v = save.visitor;
    const visitor = VISITORS.find(item => item.id === v?.visitorId);
    if (v && visitor) {
      const card = this.entry(body, `Tank Visitor · ${visitor.icon} ${visitor.name}`,
        `${visitor.greeting}<br>${visitorRequest(v)}<br>Tip +${v.rewardPearls} pearls · Postcards from ${visitor.shortName}: ${save.postcards[v.visitorId] ?? 0}`);
      card.classList.add('visitor-card');
      this.action(card, v.claimed ? 'Claimed today' : 'Claim Tip', () => this.actions.onClaimVisitor(),
        v.claimed || !isVisitorRequestMet(save));
    }
    const children = getAllOwnedFish(save).filter(f => f.parents);
    if (children.length) {
      const tree = document.createElement('details');
      tree.innerHTML = '<summary>Family tree</summary>';
      for (const f of children) {
        const row = document.createElement('div');
        row.textContent = (f.nickname || SPECIES_MAP[f.speciesId].name) + ' ← ' + f.parents!.join(' + ');
        tree.appendChild(row);
      }
      body.appendChild(tree);
    }
    const egg = save.breeding;
    const now = Date.now();
    const full = !hasRoom(save);
    if (egg) {
      const [parentA, parentB] = eggParentNames(save, egg);
      const card = this.entry(body, 'Hatchery',
        `${escapeHtml(parentA)} &amp; ${escapeHtml(parentB)}<progress class="egg-progress" aria-label="Egg progress"></progress><span class="egg-time"></span>`);
      card.classList.add('hatchery-card');
      this.updateEggTimer(card, egg);
      this.action(card, full ? 'Tank full · make room' : 'Hatch Egg', () => this.actions.onHatchEgg(),
        full || now < egg.readyAt);
      return;
    }
    const recipes = document.createElement('details');
    recipes.innerHTML = '<summary>Prism hybrids · 20% chance per pairing</summary>';
    for (const [a,b,id,name] of PRISM_PAIRS) {
      const row = document.createElement('div');
      row.textContent = SPECIES_MAP[a].name + ' + ' + SPECIES_MAP[b].name + ' → ' +
        (save.morphsDiscovered[id]?.length ? name : 'Undiscovered');
      recipes.appendChild(row);
    }
    body.appendChild(recipes);
    const parents = eligibleParents(save, now);
    const count = parents.length;
    const reason = full ? 'Tank full · make room' : count < 2 ? 'Need two eligible Companion+ fish'
      : save.food < BREED_FOOD_COST ? 'Need 2 food' : '';
    const scopeLabel =
      save.unlockedTanks.length > 1
        ? ` in ${escapeHtml(TANK_MAP[save.activeTankId]?.name ?? 'current tank')}`
        : '';
    const card = this.entry(body, 'Hatchery',
      `${count} eligible${scopeLabel} · Companion or closer, hunger 60+, 8h between eggs.<br>${reason}`);
    card.classList.add('hatchery-card');
    const pair: [string, string] = this.selectedParents?.every(uid => parents.some(f => f.uid === uid))
      ? this.selectedParents : [parents[0]?.uid, parents[1]?.uid];
    if (count >= 2) {
      const preview = document.createElement('div');
      preview.className = 'rank-note';
      const picks = pair.map((uid, i) => {
        const select = document.createElement('select');
        select.className = 'lure-select';
        select.setAttribute('aria-label', 'Parent ' + (i + 1));
        parents.forEach((f, n) => select.add(new Option(
          (n + 1) + '. ' + (f.nickname || SPECIES_MAP[f.speciesId].name) + ' / ' + morphDef(f.morph).name, f.uid)));
        select.value = uid;
        select.onchange = () => { pair[i] = select.value; this.selectedParents = pair; update(); };
        card.appendChild(select);
        return select;
      });
      const update = () => {
        picks.forEach((pick, i) => Array.from(pick.options).forEach(o => o.disabled = o.value === pair[1 - i]));
        const [a,b] = pair.map(uid => parents.find(f => f.uid === uid)!);
        const odds = breedingOdds(a,b);
        preview.textContent = Object.entries(odds.species).map(([id,p]) => SPECIES_MAP[id].name + ' ' + p + '%').join(' / ') +
          ' · ' + MORPH_LIST.map((m,i) => m.name + ' ' + (100 * odds.weights[i] / odds.total).toFixed(1) + '%').join(' / ');
      };
      update();
      card.appendChild(preview);
    }
    const duration = breedingDuration(save) / 1000;
    const time = `${Math.floor(duration / 60)} min` + (duration % 60 ? ` ${duration % 60} s` : '');
    this.action(card, `Start Breeding (${BREED_FOOD_COST} food · ${time})`,
      () => this.actions.onStartBreeding(pair), !!reason);
  }

  /** Short human summary of what a synergy grants. */
  private synergyBonusText(def: ReturnType<typeof evaluateTankSynergies>['active'][number]): string {
    const parts: string[] = [];
    if (def.tankPearlBonusPct) parts.push(`+${def.tankPearlBonusPct}% tank pearls`);
    if (def.diveLuck) parts.push(`+${def.diveLuck} luck`);
    if (def.diveXpBonusPct) parts.push(`+${def.diveXpBonusPct}% dive XP`);
    if (def.divePearlBonusPct) parts.push(`+${def.divePearlBonusPct}% dive pearls`);
    if (def.diveDepthBonusM) parts.push(`+${def.diveDepthBonusM}m depth`);
    if (def.bondXpBonusPct) parts.push(`+${def.bondXpBonusPct}% bond`);
    if (def.hungerDrainMult && def.hungerDrainMult < 1) parts.push(`-${Math.round((1 - def.hungerDrainMult) * 100)}% hunger drain`);
    if (def.tugCooldownMult && def.tugCooldownMult < 1) parts.push(`-${Math.round((1 - def.tugCooldownMult) * 100)}% tug cooldown`);
    if (def.diveSizeBonus) parts.push(`+${Math.round(def.diveSizeBonus * 100)}% fish size`);
    return parts.join(' · ');
  }

  private fillEcosystemCard(body: HTMLElement, save: SaveState, hud: HudSnapshot): void {
    // Tier from the raw value (same as the pearl multiplier); only the % is rounded.
    const clarity = formatWaterClarity(hud.waterQuality);
    const charge = Math.max(0, Math.min(100, Math.round(hud.tankCharge ?? 0)));
    const evaluation = evaluateTankSynergies(save);
    const hint = getNextSynergyHint(save);
    const synergySummary = summarizeSynergies(evaluation);
    const expanded = this.ecoExpanded;
    const synergyChipsHtml = evaluation.active.length > 0
      ? `<div class="synergy-chips">${evaluation.active.map((def) =>
          `<span class="synergy-chip" title="${escapeHtml(`${def.description} ${this.synergyBonusText(def)}`)}">${escapeHtml(def.name)}<small>${escapeHtml(this.synergyBonusText(def))}</small></span>`
        ).join('')}</div>`
      : '';
    const harmonyOn = hud.harmonyScore >= HARMONY_STAMINA_REGEN_THRESHOLD;
    const roleSummary = getTankRoleSummary(save);
    const crewPips = TANK_ROLES.map((role) => {
      const count = roleSummary.counts[role.id];
      const on = count > 0;
      const tip = `${role.name}: ${role.shortDesc} ${on ? `(${count} in this tank)` : '(none in this tank)'}`;
      return `<span class="crew-role-pip${on ? ' on' : ''}" role="img" style="--role-color:${role.color};--role-bg:${role.bg}" title="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}">${role.icon}</span>`;
    }).join('');
    const crewRowHtml = `
      <div class="crew-roles-row">
        <span class="crew-roles-label">Crew Roles <strong>${roleSummary.rolesPresent.length}/${TANK_ROLES.length}</strong></span>
        <span class="crew-role-pips">${crewPips}</span>
        ${roleSummary.balancedReef
          ? '<span class="balanced-reef-chip" title="3+ Tank Roles: +12% tank pearls, +8% dive pearls, +5% dive XP">⚖️ Balanced Reef</span>'
          : ''}
      </div>
      ${roleSummary.balancedReef
        ? ''
        : '<div class="role-hint crew-roles-hint">Mix 3+ fish roles for Balanced Reef (+12% tank pearls, +8% dive pearls)</div>'}`;
    const card = document.createElement('section');
    card.className = 'card ecosystem-card';
    card.innerHTML = `
      <div class="eco-head">
        <span class="eco-title">Tank Ecosystem</span>
        <span class="eco-harmony" title="Harmony rises with clean water, fed fish, synergies, decor and companions">
          Harmony <strong data-eco="harmony">${hud.harmonyScore}</strong>/100
        </span>
        ${harmonyOn ? '<span class="eco-chip">⚡ +25% Stamina</span>' : ''}
      </div>
      <div class="eco-row">
        <div class="eco-label"><span>Water Clarity</span><span data-eco="water">${clarity.text}</span></div>
        <div class="eco-meter"><span data-eco="water-fill" style="width:${clarity.percent}%"></span></div>
        ${hud.waterQuality < WATER_CLEAN_SUGGEST_THRESHOLD
          ? '<button type="button" class="btn btn-primary eco-clean" data-eco-clean aria-label="Clean the tank water">✨ Clean</button>'
          : ''}
      </div>
      <div class="eco-row">
        <div class="eco-label"><span>Tide Blessing</span><span data-eco="charge">${hud.tideBlessingReady ? '✨ Blessed Cast Ready!' : `${charge}%`}</span></div>
        <div class="eco-meter charge${hud.tideBlessingReady ? ' ready' : ''}"><span data-eco="charge-fill" style="width:${hud.tideBlessingReady ? 100 : charge}%"></span></div>
      </div>
      ${hud.oceanBreezeSec > 0
        ? `<div class="breeze-pill">🌊 <strong>Ocean Breeze</strong> <span id="breeze-timer">${formatClock(hud.oceanBreezeSec)}</span><small>+25% Pearls · +50% Bond</small></div>`
        : ''}
      <button type="button" class="eco-summary-toggle" data-eco-toggle aria-expanded="${expanded}">
        <span class="eco-summary-label">${escapeHtml(synergySummary.label)}</span>
        <span class="eco-summary-action">${expanded ? 'Hide details ▴' : 'Show details ▾'}</span>
      </button>
      ${synergySummary.allActive
        ? '<div class="synergy-hint synergy-harmony">✨ Reef in full harmony</div>'
        : hint ? `<div class="synergy-hint">Next: ${escapeHtml(hint)}</div>` : ''}
      ${expanded ? `${synergyChipsHtml}${crewRowHtml}` : ''}
    `;
    card.querySelector('[data-eco-clean]')?.addEventListener('click', () => this.actions.onCleanTank());
    card.querySelector('[data-eco-toggle]')?.addEventListener('click', () => {
      this.ecoExpanded = !this.ecoExpanded;
      this.refresh();
    });
    this.breezeTimerEl = card.querySelector('#breeze-timer');
    body.appendChild(card);
  }

  private fillRosterSheet(
    panel: HTMLElement,
    save: SaveState,
    hud: HudSnapshot,
    notif: ReturnType<typeof getNotificationSummary>
  ): void {
    const cap = getTankCapacity(save.upgrades.capacity);
    const allOwned = getAllOwnedFish(save);
    const activeWingName = TANK_MAP[save.activeTankId]?.name ?? 'Main Lagoon';
    panel.appendChild(
      this.makeHeader(
        'My Fish',
        escapeHtml(formatRosterSubtitle(save, cap))
      )
    );
    panel.appendChild(
      this.makeTabs<RosterTab>(3, [
        { id: 'fish', label: 'Fish' },
        { id: 'hatchery', label: 'Hatchery', dot: notif.hatcheryCount > 0 },
        { id: 'expeditions', label: 'Expeditions', dot: notif.expeditionsCount > 0 }
      ], this.rosterTab, (id) => {
        this.rosterTab = id;
      })
    );
    const body = document.createElement('div');
    body.className = 'sheet-body';

    if (this.rosterTab === 'hatchery') {
      this.fillHatchery(body, save);
      panel.appendChild(body);
      return;
    }
    if (this.rosterTab === 'expeditions') {
      this.fillExpeditions(body, save);
      panel.appendChild(body);
      return;
    }

    this.fillEcosystemCard(body, save, hud);

    // Wing switcher chips only matter once a second wing is unlocked.
    if (save.unlockedTanks.length > 1) {
      const wingStrip = document.createElement('div');
      wingStrip.className = 'wing-strip';
      for (const t of TANKS) {
        if (!save.unlockedTanks.includes(t.id)) continue;
        const isActive = save.activeTankId === t.id;
        const snap = getTankWingSnapshot(save, t.id);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `wing-chip${isActive ? ' active' : ''}`;
        btn.disabled = isActive;
        btn.innerHTML = `<span>${escapeHtml(t.shortName)} ${snap?.fish.length ?? 0}/${cap}</span><small>${isActive ? 'Viewing' : 'Switch'}</small>`;
        btn.addEventListener('click', () => this.actions.onSwitchTank(t.id));
        wingStrip.appendChild(btn);
      }
      body.appendChild(wingStrip);
      if (save.unlockedTanks.length < TANKS.length) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'link-note';
        more.textContent = 'Unlock Wings in Shop →';
        more.addEventListener('click', () => this.goToShop('decor', () => {
          this.tankSubTab = 'wings';
        }));
        body.appendChild(more);
      }
    }

    const canRelease = allOwned.length > 1;
    const otherUnlocked = save.unlockedTanks.filter((tid) => tid !== save.activeTankId && !!TANK_MAP[tid]);

    const appendFishCard = (
      f: FishInstance,
      location: { kind: 'active' } | { kind: 'other'; wingId: TankId } | { kind: 'stored' }
    ): void => {
      const sp = SPECIES_MAP[f.speciesId];
      if (!sp) return;
      const uid = escapeHtml(f.uid);
      const meta = RARITY_META[sp.rarity];
      const trait = TRAIT_MAP[getFishTrait(f)];
      const ca = this.confirmAction;
      const confirmingSell = ca?.action === 'sell' && ca.uid === f.uid;
      const confirmingDonate = ca?.action === 'donate' && ca.uid === f.uid;
      const scouting = location.kind === 'stored' && isFishOnExpedition(save, f.uid);
      const themeId = location.kind === 'active'
        ? save.activeTheme
        : location.kind === 'other'
          ? getTankWingSnapshot(save, location.wingId)?.activeTheme
          : undefined;
      const atHome = !!themeId && isFishAtHomeInTheme(f.speciesId, themeId);
      const drawerOpen = this.expandedFishUid === f.uid || !!ca && ca.uid === f.uid || this.drafts.has(f.uid);

      const moveButtonsHtml =
        location.kind === 'active' && otherUnlocked.length > 0
          ? otherUnlocked
              .map((otherId) => {
                const snap = getTankWingSnapshot(save, otherId);
                const full = (snap?.fish.length ?? 0) >= cap;
                return `<button type="button" class="btn btn-ghost" data-move-wing="${otherId}" ${full ? 'disabled' : ''}>→ ${escapeHtml(TANK_MAP[otherId].shortName)}</button>`;
              })
              .join('')
          : location.kind === 'other'
            ? `<button type="button" class="btn btn-ghost" data-move-wing="${save.activeTankId}" ${save.tankFish.length >= cap ? 'disabled' : ''}>Move Here</button>`
            : '';

      const primaryBtnHtml =
        location.kind === 'stored'
          ? `<button type="button" class="btn btn-ghost" data-act="add" ${save.tankFish.length >= cap || scouting ? 'disabled' : ''}>Add</button>`
          : `<button type="button" class="btn btn-ghost" data-act="store">Store</button>`;

      const card = document.createElement('div');
      card.className = 'card roster-card';
      card.dataset.fishUid = f.uid;
      card.innerHTML = `
        <img src="${fishThumb(f, sp)}" alt="${escapeHtml(sp.name)}" />
        <div class="card-col">
          <div class="card-title">
            <span class="fish-name">${escapeHtml(f.nickname || sp.name)}</span>
            <span class="badge" style="color:${meta.color};background:${meta.bg};">${meta.label}</span>
            <span class="trait-badge">${trait.icon} ${escapeHtml(trait.label)}</span>
            ${atHome ? '<span class="at-home-badge" title="At home in this theme">🏡</span>' : ''}
            ${roleBadge(getSpeciesTankRole(sp))}
            ${scouting ? '<span class="badge scouting-badge">Scouting</span>' : ''}
          </div>
          <div class="card-desc">${f.nickname ? `${escapeHtml(sp.name)} · ` : ''}${Math.round(sp.baseSize * f.sizeFactor * 0.6)}cm · +${sp.pearlRate}/min</div>
          ${bondRow(f)}
          <div class="card-desc" data-hunger-label="${uid}"></div>
          <div class="hunger-bar-wrap"><div class="hunger-bar-fill" data-hunger-bar="${uid}"></div></div>
        </div>
        <div class="fish-action-row">
          <button type="button" class="btn btn-ghost${location.kind === 'active' ? '' : ' dimmed'}" data-act="feed-fish" aria-label="Feed ${escapeHtml(f.nickname || sp.name)}">🥣 Feed</button>
          <button type="button" class="btn btn-ghost" data-act="customize">Dress Up</button>
          ${primaryBtnHtml}
          <button type="button" class="btn btn-ghost more-toggle" data-act="more" aria-expanded="${drawerOpen}">More ${drawerOpen ? '▴' : '▾'}</button>
        </div>
        ${drawerOpen ? `<div class="fish-more-drawer">
          <div class="nick-row">
            <input class="nick-input" maxlength="16" placeholder="Nickname" aria-label="Nickname for ${escapeHtml(sp.name)}" data-nick-input="${uid}">
            <button type="button" class="btn btn-ghost" data-act="rename">Save</button>
          </div>
          ${moveButtonsHtml ? `<div class="drawer-row">${moveButtonsHtml}</div>` : ''}
          <div class="drawer-row">
            <button type="button" class="btn btn-ghost${confirmingDonate ? ' confirm-release' : ''}" data-act="donate" ${canRelease && !scouting ? '' : 'disabled'}
              title="Donate to the Harbor Museum: +${getDonatePearls(sp.sellValue)} pearls, +${sp.sellValue} fame">${confirmingDonate ? 'Sure? Donate' : 'Donate'}<small>+${getDonatePearls(sp.sellValue)}🫧 +${sp.sellValue} fame</small></button>
            <button type="button" class="btn btn-danger${confirmingSell ? ' confirm-release' : ''}" data-act="sell"
              ${canRelease && !scouting ? '' : 'disabled'}>${confirmingSell ? 'Sure?' : 'Sell'} +${sp.sellValue}</button>
          </div>
        </div>` : ''}`;
      this.hungerRefs.set(f.uid, {
        bar: card.querySelector<HTMLElement>('[data-hunger-bar]')!,
        label: card.querySelector<HTMLElement>('[data-hunger-label]')!
      });
      this.registerBondRefs(card, f.uid);
      const input = card.querySelector<HTMLInputElement>('input.nick-input');
      if (input) {
        const commitNick = this.wireNickInput(input, f);
        card.querySelector('[data-act="rename"]')?.addEventListener('click', () => {
          if (commitNick()) this.refresh();
        });
      }
      card.querySelector('[data-act="more"]')?.addEventListener('click', () => {
        if (drawerOpen) {
          this.expandedFishUid = null;
          this.commitDraft(f);
          if (this.confirmAction?.uid === f.uid) this.confirmAction = null;
        } else {
          this.expandedFishUid = f.uid;
        }
        this.confirmReset = false;
        this.refresh();
      });
      card.querySelector('[data-act="feed-fish"]')?.addEventListener('click', () => {
        this.confirmAction = null;
        this.actions.onFeedFish(f.uid);
      });
      card.querySelector('[data-act="customize"]')?.addEventListener('click', () => {
        this.confirmAction = null;
        this.actions.onCustomizeFish(f.uid);
      });
      card.querySelectorAll<HTMLButtonElement>('[data-move-wing]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.confirmAction = null;
          this.actions.onMoveFishToWing(f.uid, btn.dataset.moveWing as TankId);
        });
      });
      card.querySelector('[data-act="add"]')?.addEventListener('click', () => {
        this.confirmAction = null;
        this.actions.onMoveFishToTank(f.uid);
      });
      card.querySelector('[data-act="store"]')?.addEventListener('click', () => {
        this.confirmAction = null;
        this.actions.onMoveFishToStorage(f.uid);
      });
      card.querySelector('[data-act="donate"]')?.addEventListener('click', () => {
        this.confirmReset = false;
        if (!confirmingDonate && fishNeedsReleaseConfirm(f)) {
          this.confirmAction = { action: 'donate', uid: f.uid };
          this.expandedFishUid = f.uid;
          this.refresh();
          return;
        }
        this.confirmAction = null;
        this.actions.onDonateFish(f.uid);
      });
      card.querySelector('[data-act="sell"]')?.addEventListener('click', () => {
        this.confirmReset = false;
        if (!confirmingSell && fishNeedsReleaseConfirm(f)) {
          this.confirmAction = { action: 'sell', uid: f.uid };
          this.expandedFishUid = f.uid;
          this.refresh();
          return;
        }
        this.confirmAction = null;
        this.actions.onReleaseFish(f.uid);
      });
      body.appendChild(card);
    };

    this.section(body, `Swimming in ${activeWingName}`);
    if (save.tankFish.length === 0) {
      const guide = getEmptyWingGuidance(save);
      const empty = document.createElement('div');
      empty.className = 'empty-state empty-wing';
      empty.innerHTML = `<div>No fish in this wing yet.</div>${
        guide.hasFishElsewhere ? '' : '<div class="empty-wing-sub">Cast a line to catch your first fish.</div>'
      }`;
      if (guide.hasFishElsewhere) {
        const actionsRow = document.createElement('div');
        actionsRow.className = 'empty-wing-actions';
        const scrollTo = (sel: string): void => {
          const el = body.querySelector<HTMLElement>(sel);
          if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start', behavior: 'smooth' });
        };
        if (guide.movable) {
          const movable = guide.movable;
          const bring = document.createElement('button');
          bring.type = 'button';
          bring.className = 'btn btn-primary';
          bring.dataset.bringFish = '';
          bring.textContent = 'Bring a fish here';
          bring.addEventListener('click', () => {
            this.confirmAction = null;
            if (movable.kind === 'wing') {
              this.expandedFishUid = movable.uid;
              this.refresh();
              scrollTo(`[data-fish-uid="${movable.uid}"]`);
            } else {
              scrollTo(`[data-fish-uid="${movable.uid}"]`);
            }
          });
          actionsRow.appendChild(bring);
        }
        if (guide.storedCount > 0) {
          const open = document.createElement('button');
          open.type = 'button';
          open.className = 'btn btn-ghost';
          open.dataset.openStorage = '';
          open.textContent = 'Open Cove Storage';
          open.addEventListener('click', () => scrollTo('[data-roster-section="stored"]'));
          actionsRow.appendChild(open);
        }
        empty.appendChild(actionsRow);
      }
      body.appendChild(empty);
    } else {
      for (const f of save.tankFish) appendFishCard(f, { kind: 'active' });
    }

    for (const otherId of otherUnlocked) {
      const snap = getTankWingSnapshot(save, otherId);
      if (!snap || snap.fish.length === 0) continue;
      this.section(body, `Swimming in ${TANK_MAP[otherId].name}`);
      for (const f of snap.fish) appendFishCard(f, { kind: 'other', wingId: otherId });
    }

    if (save.storedFish.length > 0) {
      this.section(body, 'Cove Storage');
      (body.lastElementChild as HTMLElement | null)?.setAttribute('data-roster-section', 'stored');
      for (const f of save.storedFish) appendFishCard(f, { kind: 'stored' });
    }

    panel.appendChild(body);
  }
}
