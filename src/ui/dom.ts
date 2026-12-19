import {
  ABILITIES,
  HUNGRY_THRESHOLD,
  MAX_BAIT_STOCK,
  MAX_FOOD_STOCK,
  fishNeedsReleaseConfirm,
  getBondInfo,
  DECOR_ITEMS,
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
  getHookCapacity,
  getIronLeaderCharges,
  getMaxLineDepth,
  getMaxStamina,
  getTankCapacity,
  getUpgradeCost,
  getUpgradeTier,
  getZoneSpecies
} from '../data/catalog';
import { ACHIEVEMENTS, TITLES, getZoneBonusPct } from '../data/achievements';
import {
  BOBBER_LIST, DERBY_CASTS, DERBY_TIERS, JUNK_ITEMS, JUNK_MAP, LURE_LIST, LURE_MAP, RARE_SPECIES, SKILL_RANKS,
  ensureDerbyWeek, getBaseEffectiveSkill, getDailyQuest, getDateKey, getDerbyTierDef, getEquippedLureDef,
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
import { ENDLESS_LINE_METERS, countDiscoveredSpecies, getEndlessLockReason } from '../gameLogic';
import {
  breedingDuration, eligibleParents, getMasteryStars, hasRoom, isVisitorRequestMet, isWhopper,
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
import { COMPANIONS, TRAIT_MAP, getFishTrait } from '../data/companions';
import { TANKS, TANK_MAP, getAllOwnedFish, getTankWingSnapshot } from '../data/tanks';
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
  onFeed: () => void;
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
  onEquipTitle: (id: string | null) => void;
  onStartBreeding(): void;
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
  onBuySupply: (id: SupplyId) => void;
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
}

const ICONS = {
  tank: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="4"/><path d="M7 13c2-2 4-2 6 0s4 2 4 0"/><circle cx="8" cy="9" r="1"/></svg>`,
  fish: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11a4 4 0 0 1-8 0"/><path d="M12 3h2"/><path d="M4 14l2-2"/></svg>`,
  guide: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  shop: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`,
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

function bondRow(fish: FishInstance): string {
  const bond = getBondInfo(fish);
  return `<div class="bond-badge">${morphDef(fish.morph).name} · Bond: ${bond.name} +${bond.bonusPct}%</div>${meter(bond.progressPct, 100, 'bond-bar')}`;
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
  private toastEl: HTMLElement | null = null;
  private toastTimer: number | null = null;

  private lastHudKey = '';
  private lastStateKey = '';
  /** Stable key + confirm tail of the last actually-rendered tree (used to keep typing/confirm in place). */
  private renderedHoldBase = '';
  private lastArgs?: Parameters<GameUI['render']>;
  private photoMode = false;
  private photoFrame: PhotoFrameId = 'none';
  private photoStamp = true;
  private confirmReleaseUid: string | null = null;
  private drafts = new Map<string, string>();
  private collectPillEl: HTMLButtonElement | null = null;
  private hungerRefs = new Map<string, { bar: HTMLElement; label: HTMLElement }>();
  private confirmReset = false;
  private expRouteId: ExpeditionRouteId = 'reef_patrol';
  private expFishUid = '';

  // Live aquarium DOM refs (updated without thrashing)
  private pearlCountEl: HTMLElement | null = null;
  private staminaRegenEl: HTMLElement | null = null;
  private forageLabelEl: HTMLElement | null = null;
  private forageBtnEl: HTMLButtonElement | null = null;

  // Live dive DOM refs (updated smoothly at 60fps without rebuilding DOM)
  private lineFillEl: HTMLElement | null = null;
  private lineLabelEl: HTMLElement | null = null;
  private phaseEl: HTMLElement | null = null;
  private divePearlEl: HTMLElement | null = null;
  private diveCatchEl: HTMLElement | null = null;
  private diveShieldEl: HTMLElement | null = null;
  private reelBtnEl: HTMLButtonElement | null = null;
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
      this.phaseEl.textContent =
        hud.divePhase === 'reeling'
          ? '↑ REELING'
          : hud.divePhase === 'snapped'
            ? '✕ SNAPPED'
            : '↓ SINKING';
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
    }

    const inPlay = hud.divePhase === 'descending' || hud.divePhase === 'reeling';

    if (this.bossBarEl && this.bossNameEl && this.bossStatusEl && this.bossTelegraphFillEl) {
      const show = !!hud.bossName;
      this.bossBarEl.hidden = !show;
      if (show) {
        this.bossNameEl.textContent = hud.bossName ?? '';
        const parrying = hud.bossTelegraphSec > 0;
        this.bossBarEl.classList.toggle('telegraph', parrying);
        this.bossStatusEl.textContent = `Round ${Math.min(3, hud.bossRounds + (parrying ? 1 : 0) || 1)}/3 · Strikes ${hud.bossStrikes}/2 needed`;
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

  private updateLiveAquariumTimers(hud: HudSnapshot): void {
    if (this.pearlCountEl) this.pearlCountEl.textContent = String(hud.pearls);
    const collect = this.collectPillEl?.lastChild;
    if (collect) collect.textContent = ` Collect +${hud.pendingPearls}`;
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
  }

  private clearLiveRefs(): void {
    this.collectPillEl = null;
    this.hungerRefs.clear();
    this.pearlCountEl = null;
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
    const sameSheet = activeSheet && this.lastArgs?.[2] === activeSheet &&
      (activeSheet !== 'shop' || this.lastArgs[3] === shopTab);
    const prevSheet = this.lastArgs?.[2] ?? null;
    const sheetChanged =
      prevSheet !== activeSheet || (activeSheet === 'shop' && this.lastArgs?.[3] !== shopTab);
    if (sheetChanged) {
      this.confirmReleaseUid = null;
      // Note: nickname drafts are intentionally NOT cleared here. A blur auto-save may be in
      // flight when a sheet closes; the draft is removed when it commits (or on Escape).
      this.confirmReset = false;
    }
    this.lastArgs = [save, hud, activeSheet, shopTab, selectedFish, lastResult];

    // Stable state = everything the player changed themselves (roster/actions/sheets).
    // Live state (below) = values that tick on their own: stamina regen, forage timer,
    // hunger count, egg timer and visitor request status.
    const stableKey = JSON.stringify({
      m: hud.mode,
      lv: hud.level,
      xp: hud.xp,
      b: hud.bait,
      f: hud.food,
      sm: hud.maxStamina,
      tc: hud.tankCount,
      tcap: hud.tankCapacity,
      dc: hud.discoveredCount,
      mu: hud.muted,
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
      d1: [save.trophies, save.crafted, save.endlessBest, save.leviathansDefeated],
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
        ? getAllOwnedFish(save).map(f => [f.uid, f.nickname, f.xp, f.morph, f.dyeId, f.accessoryId, f.trait])
        : undefined,

      lr: lastResult
        ? `${lastResult.zoneId}:${lastResult.catches.length}:${lastResult.snapped}:${lastResult.xpGained}:${lastResult.leveledUpTo ?? 0}:${lastResult.shieldBlocksUsed}:${lastResult.bossId ?? ''}:${lastResult.endlessScore ?? ''}`
        : '',
    });

    const liveKey = JSON.stringify({
      p: activeSheet ? hud.pearls : undefined,
      st: hud.stamina,
      fr: hud.forageCooldownSec <= 0,
      hfc: hud.hungryFishCount,
      eggReady: activeSheet === 'roster' && !!save.breeding && Date.now() >= save.breeding.readyAt,
      eligible: activeSheet === 'roster' ? eligibleParents(save, Date.now()).length : 0,
      visitorMet: activeSheet === 'roster' ? isVisitorRequestMet(save) : false,
      weather: hud.weatherId,
      readyExp: hud.readyExpeditions
    });

    // Background ticks must never cancel a pending sale/donate confirmation or steal
    // focus/caret from a text box. Only a real (stable) state change resets the confirm.
    if (stableKey !== this.lastStateKey) this.confirmReleaseUid = null;
    this.lastStateKey = stableKey;
    // While confirming or typing, pending pearls and live ticks are held back from rebuilds.
    const holdLive = !!this.confirmReleaseUid || this.isEditingText();
    const holdBase = stableKey + ':' + this.confirmReset + ':' + (this.confirmReleaseUid ?? '');
    const ppPart = activeSheet ? '' : String(hud.pendingPearls);
    const liveKeyFull = stableKey + '|live:' + liveKey + '|pp:' + ppPart + ':' + this.confirmReset + ':' + (this.confirmReleaseUid ?? '');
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
      this.renderedHoldBase = holdBase;
      if (activeSheet === 'roster' && save.breeding) this.updateEggTimer(this.root, save.breeding);
      if (activeSheet === 'roster' && (save.expeditions ?? []).length > 0) this.updateExpeditionTimers(this.root, save);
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
      this.renderDiveHUD(hud, save.divesCompleted === 0);
      return;
    }

    this.renderAquariumHUD(hud, save);

    // Side Quick Actions
    if (!activeSheet) {
      const fabWrap = document.createElement('div');
      fabWrap.className = 'aquarium-actions';
      if (hud.pendingPearls > 0) {
        const colBtn = document.createElement('button');
        this.collectPillEl = colBtn;
        colBtn.className = 'fab-pill collect';
        colBtn.innerHTML = `<span class="pearl-dot gold"></span> Collect +${hud.pendingPearls}`;
        colBtn.addEventListener('click', () => this.actions.onCollectAll());
        fabWrap.appendChild(colBtn);
      }

      const feedBtn = document.createElement('button');
      const noFood = hud.food <= 0;
      feedBtn.className = `fab-pill${noFood ? ' dimmed' : ''}`;
      feedBtn.innerHTML = `
        <span>🥣</span>
        <span>Feed (${hud.food})</span>
        ${hud.hungryFishCount > 0 ? `<span class="hungry-dot-badge" title="${hud.hungryFishCount} hungry">${hud.hungryFishCount}</span>` : ''}
      `;
      feedBtn.addEventListener('click', () => this.actions.onFeed());
      fabWrap.appendChild(feedBtn);

      if (hud.bait <= 0 || hud.food <= 0) {
        const forageBtn = document.createElement('button');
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

    // Selected Fish Popover
    if (selectedFish && !activeSheet) {
      const sp = SPECIES_MAP[selectedFish.speciesId];
      if (sp) {
        const meta = RARITY_META[sp.rarity];
        const isHungry = selectedFish.hunger < HUNGRY_THRESHOLD;
        const pop = document.createElement('div');
        pop.className = 'fish-popover';
        const puid = escapeHtml(selectedFish.uid);
        const canSell = getAllOwnedFish(save).length > 1;
        const trait = TRAIT_MAP[getFishTrait(selectedFish)];
        const confirming = this.confirmReleaseUid === selectedFish.uid;
        pop.innerHTML = `
          <button type="button" class="fish-popover-close" aria-label="Close">×</button>
          <div class="fish-popover-head">
            <button type="button" class="fish-popover-thumb" data-act="customize" aria-label="Customize ${escapeHtml(sp.name)}">
              <img src="${fishThumb(selectedFish, sp)}" alt="${escapeHtml(sp.name)}" />
            </button>
            <div class="fish-popover-info">
              <div class="fish-popover-title">${escapeHtml(selectedFish.nickname || sp.name)}</div>
              ${selectedFish.nickname ? `<div class="fish-popover-meta">${escapeHtml(sp.name)}</div>` : ''}
              <div class="fish-popover-meta">
                <span class="badge" style="color:${meta.color};background:${meta.bg};padding:1px 6px;">${meta.label}</span>
                <span class="trait-badge">${trait.icon} ${escapeHtml(trait.label)}</span>
                · ${Math.round(sp.baseSize * selectedFish.sizeFactor * 0.6)}cm
                · +${sp.pearlRate}/min${isHungry ? ' · <span class="rate-dim">Hungry!</span>' : ''}
              </div>
            </div>
          </div>
          <div class="nick-row">
            <input class="nick-input" maxlength="16" placeholder="Nickname" aria-label="Nickname for ${escapeHtml(sp.name)}" data-nick-input="${puid}">
            <button type="button" class="btn btn-ghost" data-act="rename">Save</button>
          </div>
          ${bondRow(selectedFish)}
          <div class="popover-actions">
            <button type="button" class="btn btn-ghost" data-act="customize">Customize</button>
            <button type="button" class="btn btn-danger${confirming ? ' confirm-release' : ''}" data-act="sell"
              ${canSell ? '' : 'disabled'}>${confirming ? 'Sure?' : 'Sell'} +${sp.sellValue}</button>
          </div>
        `;
        pop.querySelector('.fish-popover-close')?.addEventListener('click', () => {
          this.confirmReleaseUid = null;
          this.actions.onClearSelectedFish();
        });
        const fish = selectedFish;
        const nickInput = pop.querySelector<HTMLInputElement>('.nick-input')!;
        const commitNick = this.wireNickInput(nickInput, fish);
        pop.querySelector('[data-act="rename"]')?.addEventListener('click', () => {
          if (commitNick()) this.refresh();
        });
        pop.querySelectorAll('[data-act="customize"]').forEach((el) =>
          el.addEventListener('click', () => {
            this.confirmReleaseUid = null;
            this.actions.onCustomizeFish(fish.uid);
          })
        );
        pop.querySelector('[data-act="sell"]')?.addEventListener('click', () => {
          if (!confirming && fishNeedsReleaseConfirm(fish)) {
            this.confirmReleaseUid = fish.uid;
            this.refresh();
            return;
          }
          this.confirmReleaseUid = null;
          this.actions.onReleaseFish(fish.uid);
        });
        this.root.appendChild(pop);
      }
    }

    // Bottom Navigation Dock
    const dock = document.createElement('nav');
    dock.className = 'bottom-dock';
    dock.innerHTML = `
      <button class="dock-btn${activeSheet === null ? ' active' : ''}" data-nav="tank">
        ${ICONS.tank}<span>Tank</span>
      </button>
      <button class="dock-btn dive-cta${activeSheet === 'dive_select' ? ' active' : ''}" data-nav="dive_select">
        ${ICONS.fish}<span>Fish</span>
      </button>
      <button class="dock-btn${activeSheet === 'guide' ? ' active' : ''}" data-nav="guide">
        ${ICONS.guide}<span>${hud.discoveredCount}/${hud.totalSpecies}</span>
      </button>
      <button class="dock-btn${activeSheet === 'shop' ? ' active' : ''}" data-nav="shop">
        ${ICONS.shop}<span>Shop</span>
      </button>
    `;
    dock.querySelectorAll('.dock-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nav = (btn as HTMLElement).dataset.nav;
        this.confirmReset = false;
        if (nav === 'tank') this.actions.onOpenSheet(null);
        else this.actions.onOpenSheet(nav as ActiveSheet);
      });
    });
    this.root.appendChild(dock);

    if (activeSheet) {
      this.renderSheet(save, activeSheet, shopTab, lastResult, selectedFish);
      this.updateHunger(save);
      const body = this.root.querySelector('.sheet-body');
      if (body && scroll) body.scrollTop = scroll;
    }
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
      this.confirmReleaseUid = null;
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

  private renderAquariumHUD(hud: HudSnapshot, save: SaveState): void {
    const tierMeta = GEAR_TIER_META[hud.rodTier];
    const isMaxLevel = hud.level >= MAX_PLAYER_LEVEL;
    const xpPct = isMaxLevel
      ? 100
      : Math.max(0, Math.min(100, Math.round((hud.xp / Math.max(1, hud.xpForNext)) * 100)));
    const showRegen = hud.stamina < hud.maxStamina && hud.staminaRegenSec > 0;

    const top = document.createElement('div');
    top.className = 'hud-top hud-top-stacked';
    top.innerHTML = `
      <div class="hud-row">
        <div class="level-badge" title="${hud.rodTitle}">
          <span class="level-pill" style="color:${tierMeta.color};border-color:${tierMeta.color}66;background:${tierMeta.bg};">
            LV ${hud.level}
          </span>
          <div class="level-xp-col">
            <div class="level-xp-bar">
              <div class="level-xp-fill" style="width:${xpPct}%;background:${tierMeta.color};box-shadow:0 0 8px ${tierMeta.color}99;"></div>
            </div>
            <div class="level-xp-text">${isMaxLevel ? `${hud.rodTitle} · MAX` : `${hud.xp}/${hud.xpForNext} XP`}</div>
          </div>
        </div>
        <button type="button" class="icon-btn" id="btn-arrange" aria-label="Arrange decor" title="Arrange decor" ${save.activeDecor.length === 0 ? 'disabled' : ''}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M5 9l-3 3 3 3"/><path d="M19 9l3 3-3 3"/><line x1="2" y1="12" x2="22" y2="12"/>
            <path d="M9 5l3-3 3 3"/><path d="M9 19l3 3 3-3"/><line x1="12" y1="2" x2="12" y2="22"/>
          </svg>
        </button>
        <button type="button" class="icon-btn" id="btn-photo" aria-label="Photo mode">
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M3 7h5l2-3h4l2 3h5v13H3Z"/><circle cx="12" cy="13" r="4"/>
          </svg>
        </button>
        <button type="button" class="icon-btn" id="btn-mute" aria-label="Toggle sound">
          ${hud.muted ? ICONS.soundOff : ICONS.soundOn}
        </button>
      </div>
      ${
        save.unlockedTanks.length > 1
          ? `<div class="hud-row wing-row">
              ${save.unlockedTanks
                .filter((tid) => !!TANK_MAP[tid])
                .map((tid) => {
                  const snap = getTankWingSnapshot(save, tid);
                  return `<button type="button" class="wing-pill${tid === save.activeTankId ? ' active' : ''}" data-wing="${tid}">${escapeHtml(TANK_MAP[tid].shortName)} ${snap?.fish.length ?? 0}</button>`;
                })
                .join('')}
            </div>`
          : ''
      }
      <div class="hud-row angler-row">
        <button type="button" class="skill-pill" id="btn-angler">
          ${ICONS.fish}
          <span>${hud.skillRankName} ${hud.anglerSkill}/${hud.skillCap}${meter(hud.anglerSkill, hud.skillCap)}</span>
          ${hud.anglerSkill >= hud.skillCap && getTrainSkillState(save).canTrain ? '<span class="skill-train-hint">Train!</span>' : ''}
          ${hud.dailyClaimable || hud.claimableOrders > 0 ? `<span class="order-ready-pill">${(hud.dailyClaimable ? 1 : 0) + hud.claimableOrders} Ready</span>` : ''}
        </button>
        ${hud.titleName ? `<span class="equipped-title">${escapeHtml(hud.titleName)}</span>` : ''}
      </div>
      <div class="hud-row ocean-row">
        <span class="ocean-pill" id="moon-pill" title="${escapeHtml(`${MOON_MAP[hud.moonPhase].name}: ${describeMoon(MOON_MAP[hud.moonPhase])}`)}">
          <span>${MOON_MAP[hud.moonPhase].icon}</span><span>${escapeHtml(MOON_MAP[hud.moonPhase].name)}</span>
        </span>
        <span class="ocean-pill" id="weather-pill" title="${escapeHtml(`${WEATHER_MAP[hud.weatherId].name}: ${describeWeather(WEATHER_MAP[hud.weatherId])}`)}">
          <span>${WEATHER_MAP[hud.weatherId].icon}</span><span>${escapeHtml(WEATHER_MAP[hud.weatherId].shortName)}</span>
        </span>
        <span class="ocean-pill" id="festival-pill" title="${escapeHtml(`${FESTIVAL_MAP[hud.festivalId].name}: ${FESTIVAL_MAP[hud.festivalId].boon}. Temporary species: ${FESTIVAL_SPECIES_MAP[FESTIVAL_MAP[hud.festivalId].speciesId].name}`)}">
          <span>${FESTIVAL_MAP[hud.festivalId].icon}</span><span>${escapeHtml(FESTIVAL_MAP[hud.festivalId].shortName)}</span>
        </span>
      </div>
      <div class="resource-row">
        <div class="res-pill" title="Pearls">
          <span class="pearl-dot res-pearl"></span>
          <span id="hud-pearls">${hud.pearls}</span>
        </div>
        <div class="res-pill${hud.bait <= 0 ? ' res-empty' : ''}" title="Bait Worms (1 per cast)">
          <span>🪱</span>
          <span>${hud.bait}</span>
        </div>
        <div class="res-pill${hud.food <= 0 ? ' res-empty' : ''}" title="Fish Food">
          <span>🥣</span>
          <span>${hud.food}</span>
        </div>
        <div class="res-pill${hud.stamina <= 0 ? ' res-empty' : ''}" title="Angler Stamina">
          <span>⚡</span>
          <span>${hud.stamina}/${hud.maxStamina}</span>
          <span class="res-sub" id="stamina-regen" style="display:${showRegen ? 'inline' : 'none'}">${showRegen ? `+1 ${Math.ceil(hud.staminaRegenSec)}s` : ''}</span>
        </div>
        <button type="button" class="res-pill res-btn" id="btn-roster" title="Manage fish in tank">
          <span>🐟</span>
          <span>${hud.tankCount}/${hud.tankCapacity}</span>
          ${hud.hungryFishCount > 0 ? `<span class="res-hungry-dot" title="${hud.hungryFishCount} hungry"></span>` : ''}
          ${hud.readyExpeditions > 0 ? `<span class="exp-ready-dot" title="${hud.readyExpeditions} expedition ready"></span>` : ''}
        </button>
      </div>
    `;

    this.root.appendChild(top);
    this.pearlCountEl = top.querySelector('#hud-pearls');
    this.staminaRegenEl = top.querySelector('#stamina-regen');
    top.querySelector('#btn-arrange')?.addEventListener('click', () => this.actions.onToggleArrangeMode(true));
    top.querySelector('#btn-photo')?.addEventListener('click', () => this.togglePhotoMode());
    top.querySelectorAll<HTMLButtonElement>('[data-wing]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tid = btn.dataset.wing as TankId;
        this.actions.onSwitchTank(tid);
      });
    });
    top.querySelector('#btn-angler')?.addEventListener('click', () => {
      this.actions.onSetShopTab('angler');
      this.actions.onOpenSheet('shop');
    });
    top.querySelector('#btn-mute')?.addEventListener('click', () => this.actions.onToggleMute());
    top.querySelector('#btn-roster')?.addEventListener('click', () => {
      this.confirmReset = false;
      this.actions.onOpenSheet('roster');
    });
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
        ${showHint ? `<div class="dive-hint">Drag left/right · Dodge hazards · Hook fish on the way up!</div>` : ''}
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

    this.reelBtnEl?.addEventListener('click', () => this.actions.onReelNow());
    this.tugBtnEl?.addEventListener('click', () => this.actions.onTriggerTug());
    this.steadyBtnEl?.addEventListener('click', () => this.actions.onTriggerSteady());
    this.updateDiveGauges(hud);
  }

  private renderSheet(
    save: SaveState,
    sheet: ActiveSheet,
    shopTab: ShopTab,
    lastResult: DiveResult | null,
    selectedFish: FishInstance | null
  ): void {
    const backdrop = document.createElement('div');
    backdrop.className = 'sheet-backdrop';
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop && sheet !== 'haul') {
        this.confirmReset = false;
        this.actions.onOpenSheet(null);
      }
    });

    const panel = document.createElement('div');
    panel.className = 'sheet';
    panel.innerHTML = `<div class="sheet-handle"></div>`;

    if (sheet === 'dive_select') {
      this.fillDiveSelect(panel, save);
    } else if (sheet === 'haul' && lastResult) {
      this.fillHaulSheet(panel, save, lastResult);
    } else if (sheet === 'guide') {
      this.fillGuideSheet(panel, save);
    } else if (sheet === 'shop') {
      this.fillShopSheet(panel, save, shopTab);
    } else if (sheet === 'roster') {
      this.fillRosterSheet(panel, save);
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
      <div>
        <h2 class="sheet-title">${title}</h2>
        <div class="sheet-subtitle">${subtitle}</div>
      </div>
      ${showClose ? `<button class="sheet-close" aria-label="Close">×</button>` : ''}
    `;
    header.querySelector('.sheet-close')?.addEventListener('click', () => {
      this.confirmReset = false;
      this.actions.onOpenSheet(null);
    });
    return header;
  }

  private fillDiveSelect(panel: HTMLElement, save: SaveState): void {
    const lure = getEquippedLureDef(save);
    const currentLine = getMaxLineDepth(save.upgrades.line);
    panel.appendChild(
      this.makeHeader(
        'Cast Your Line',
        `Each cast costs 1 🪱 Bait & 1 ⚡ Stamina · Line ${currentLine}m · Hook ${getHookCapacity(save.upgrades.hook)} fish/cast · Lure: ${lure?.name ?? 'None'}${save.derby.active ? ` · Derby cast ${save.derby.castsUsed + 1}/${DERBY_CASTS}` : ''}`
      )
    );
    const body = document.createElement('div');
    body.className = 'sheet-body';
    const discoveredCount = countDiscoveredSpecies(save.discoveries);

    const noBait = save.bait <= 0;
    const noStamina = save.stamina <= 0;
    const orderZones = getOrderHighlightZones(save);

    for (const z of ZONES) {
      const unlocked = save.unlockedZones.includes(z.id);
      const skillLocked = save.anglerSkill < z.requiredSkill;
      const zSpecies = getZoneSpecies(z.id);
      const foundInZone = zSpecies.filter((s) => !!save.discoveries[s.id]).length;
      const canUnlock = !skillLocked && discoveredCount >= z.requiredSpecies && save.pearls >= z.unlockCost;
      const shortLine = currentLine < z.minLineDepth;

      const card = document.createElement('div');
      card.className = `zone-card${skillLocked ? ' zone-locked' : ''}`;
      card.style.background = `linear-gradient(135deg, ${z.topColor}cc, ${z.deepColor}f2)`;
      card.innerHTML = `
        <div class="card-col">
          <div class="card-title">
            <span>${z.name}</span>
            ${unlocked && orderZones.has(z.id) ? `<span class="badge order-zone-badge">Order</span>` : ''}
            ${skillLocked ? `<span class="badge lock-badge">Skill ${z.requiredSkill}</span>` : ''}
          </div>
          <div class="card-desc" style="color:rgba(240,253,255,0.86)">${z.subtitle}</div>
          <div class="zone-meta">
            <span>${z.depthLabel}</span>
            <span>·</span>
            <span>${foundInZone}/${zSpecies.length} found</span>
            <span>·</span>
            <span>${z.pearlMultiplier}× pearls</span>
          </div>
          ${shortLine ? `<div class="zone-warn">Upgrade Reel Line to ${z.minLineDepth}m+ to reach deeper fish</div>` : ''}
        </div>
        <div id="zone-cta"></div>
      `;
      const cta = card.querySelector('#zone-cta') as HTMLElement;
      if (unlocked) {
        const btn = document.createElement('button');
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
        cta.appendChild(btn);
      } else if (skillLocked) {
        const btn = document.createElement('button');
        btn.className = 'btn btn-ghost';
        btn.disabled = true;
        btn.textContent = `Skill ${z.requiredSkill} req`;
        cta.appendChild(btn);
      } else if (discoveredCount < z.requiredSpecies) {
        const btn = document.createElement('button');
        btn.className = 'btn btn-ghost';
        btn.disabled = true;
        btn.textContent = `${discoveredCount}/${z.requiredSpecies} found`;
        cta.appendChild(btn);
      } else {
        const btn = document.createElement('button');
        btn.className = 'btn btn-primary';
        btn.disabled = !canUnlock;
        btn.innerHTML = `<span class="pearl-dot" style="width:11px;height:11px;"></span> ${z.unlockCost}`;
        btn.addEventListener('click', () => this.actions.onUnlockZone(z.id));
        cta.appendChild(btn);
      }
      body.appendChild(card);
    }

    // Endless Deep Dive
    const endlessLockReason = getEndlessLockReason(save);
    const endlessOpen = endlessLockReason === null;
    const endlessCard = document.createElement('div');
    endlessCard.className = `zone-card endless-card${endlessOpen ? '' : ' zone-locked'}`;
    endlessCard.innerHTML = `
      <div class="card-col">
        <div class="card-title"><span>Endless Deep Dive</span>${endlessOpen ? '' : `<span class="badge lock-badge">${escapeHtml(endlessLockReason)}</span>`}</div>
        <div class="card-desc" style="color:rgba(240,253,255,0.86)">${ENDLESS_LINE_METERS}m of open water, thickening hazards, score = depth + kept loot. One cast.</div>
        <div class="zone-meta"><span>Best score ${save.endlessBest}</span></div>
      </div>
      <div id="endless-cta"></div>
    `;
    const eCta = endlessCard.querySelector('#endless-cta') as HTMLElement;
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
    body.appendChild(endlessCard);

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
      lines.push(
        `<div class="endless-score">Endless score <strong>${result.endlessScore ?? 0}</strong> · Best ${save.endlessBest}${
          result.endlessNewRecord ? ' · New record!' : ''
        }</div>`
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
      body.appendChild(actions);

      panel.appendChild(body);
      return;
    }

    panel.appendChild(
      this.makeHeader(
        result.catches.length > 0 ? 'Catch Landed!' : 'Back at the Boat',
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
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Empty hook this time — line up fish on the way up to hook them!';
      body.appendChild(empty);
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
    body.appendChild(actions);

    panel.appendChild(body);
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

  private fillAnglerTab(body: HTMLElement, save: SaveState): void {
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

    const moon = MOON_MAP[getMoonPhase().id];
    const fest = FESTIVAL_MAP[getWeekFestival().id];
    const festCaught = save.festivalCatches[fest.speciesId] ?? 0;
    this.entry(body, `Tonight · ${moon.icon} ${moon.name} · ${fest.icon} ${fest.name}`, `
      ${moon.icon} <strong>Moon:</strong> ${escapeHtml(describeMoon(moon))}<br>
      ${fest.icon} <strong>Festival:</strong> ${escapeHtml(fest.boon)}<br>
      <div class="rank-note">Festival catch: ${escapeHtml(FESTIVAL_SPECIES_MAP[fest.speciesId].name)} ×${festCaught} · all festival fish ×${Object.values(save.festivalCatches).reduce((a, b) => a + b, 0)}</div>`);

    const daily = save.daily;
    const q = getDailyQuest(daily);
    const quest = this.entry(body, `Dock Daily · ${q.title}`, `
      ${q.description} · ${daily.progress}/${q.target}${meter(daily.progress, q.target)}
      Reward: ${q.rewardText}${daily.claimed ? '<br>Claimed today - come back tomorrow.' : ''}`);
    if (!daily.claimed) this.action(quest, 'Claim', () => this.actions.onClaimDaily(), !isDailyComplete(daily));

    this.section(body, 'Harbor Orders · Completed ' + save.stats.ordersCompleted);
    for (const order of save.orders) {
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

    const derby = ensureDerbyWeek(save.derby);
    const tier = getDerbyTierDef(derby.rewardTier);
    const status = derby.active
      ? `Cast ${derby.castsUsed}/${DERBY_CASTS} complete - Score ${derby.score}`
      : !derby.castsUsed
        ? `Enter the Derby to lock in ${DERBY_CASTS} casts this week.`
        : tier
          ? `${tier.name} · Score ${derby.score}<br>Reward: ${tier.rewardText}${derby.rewarded ? '<br>Reward claimed.' : ''}`
          : 'No medal this week - try again next week.';
    const race = this.entry(body, `Pearl Derby · Best ${derby.bestScore}`, `
      ${DERBY_CASTS} casts - pearls kept + 20 per fish + 10 per junk<br>
      ${DERBY_TIERS.map(t => `${t.name} ${t.threshold}`).join(' · ')}
      <div class="rank-note">${status}</div>`);
    if (!derby.active && !derby.castsUsed) this.action(race, 'Enter', () => this.actions.onEnterDerby());
    if (!derby.active && tier && !derby.rewarded) this.action(race, 'Claim', () => this.actions.onClaimDerby());

    this.section(body, 'Leviathan Trophies');
    const owned = LEVIATHANS.filter((l) => (save.trophies[l.trophyId] ?? 0) > 0);
    this.entry(
      body,
      `Trophies · ${owned.length}/${LEVIATHANS.length} held`,
      LEVIATHANS.map((l) => `${escapeHtml(l.trophyName)} ×${save.trophies[l.trophyId] ?? 0}`).join('<br>') +
        `<div class="rank-note">Endless Deep Dive best: ${save.endlessBest}</div>`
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

    this.section(body, 'Lures');
    for (const lure of LURE_LIST) {
      const count = save.lures[lure.id] ?? 0;
      const selected = save.selectedLure === lure.id;
      const locked = save.skillRank < lure.requiredRank;
      const card = this.entry(body, `${lure.icon} ${lure.name} · Owned ${count}`,
        lure.description + (selected ? '<div class="rank-note">Selected for next cast</div>' : ''));
      card.classList.toggle('selected-gear', selected);
      this.action(card, locked ? `${SKILL_RANKS[lure.requiredRank].name} required` : `Buy · ${lure.cost} pearls`,
        () => this.actions.onBuyLure(lure.id), locked || save.pearls < lure.cost);
      if (count) this.action(card, selected ? 'Unequip (next cast)' : 'Use next cast',
        () => this.actions.onSelectLure(selected ? null : lure.id));
    }

    this.section(body, 'Bobbers');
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
    for (const m of MUSEUM_MILESTONES) {
      const claimed = save.museumClaimed.includes(m.index);
      const reached = save.museumFame >= m.fame;
      const card = this.entry(body, `${m.fame} fame · ${claimed ? 'Claimed' : reached ? 'Ready' : 'Locked'}`,
        escapeHtml(m.rewardText), !claimed && !reached);
      this.action(card, claimed ? 'Claimed' : 'Claim', () => this.actions.onClaimMuseum(m.index),
        claimed || !canClaimMuseumMilestone(save, m.index));
    }
  }

  private fillTideLog(body: HTMLElement, save: SaveState): void {
    const earned = ACHIEVEMENTS.filter(a => save.achievements[a.id] != null).length;
    this.section(body, `Tide Log · Achievements & Titles (${earned}/${ACHIEVEMENTS.length})`);
    for (const a of ACHIEVEMENTS) {
      const unlocked = save.achievements[a.id] != null;
      this.entry(body, `${a.name} · ${unlocked ? 'Unlocked' : 'Locked'}`,
        `${a.description}<br>Reward: ${a.rewardText}`, !unlocked);
    }
    this.section(body, 'Titles');
    for (const t of TITLES) {
      const unlocked = save.achievements[t.id] != null;
      const equipped = save.equippedTitle === t.id;
      const card = this.entry(body, t.title, t.achievementName, !unlocked);
      if (unlocked) this.action(card, equipped ? 'Unequip' : 'Equip',
        () => this.actions.onEquipTitle(equipped ? null : t.id));
    }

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

  private fillGuideSheet(panel: HTMLElement, save: SaveState): void {
    const discovered = SPECIES.filter(sp => save.discoveries[sp.id]).length;
    panel.appendChild(
      this.makeHeader('Field Guide', `${discovered} of ${SPECIES.length} species discovered`)
    );
    const body = document.createElement('div');
    body.className = 'sheet-body';

    for (const z of ZONES) {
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
            : `Hint: it sometimes lurks in ${escapeHtml(zone.name)}. Dive past 65% of your line, then Tug during its lunges.`
        }`,
        n === 0
      );
    }

    this.fillLivingOcean(body, save);
    this.fillMuseum(body, save);
    this.fillTideLog(body, save);
    panel.appendChild(body);
  }

  private fillShopSheet(panel: HTMLElement, save: SaveState, shopTab: ShopTab): void {
    const maxStamina = getMaxStamina(save.upgrades.stamina);
    panel.appendChild(
      this.makeHeader(
        'Tackle Shop',
        `${save.pearls} pearls · 🪱 ${save.bait} · 🥣 ${save.food} · ⚡ ${save.stamina}/${maxStamina}`
      )
    );

    const tabs = document.createElement('div');
    tabs.className = 'tabs tabs-5';
    const tabDefs: { id: ShopTab; label: string }[] = [
      { id: 'supplies', label: 'Supplies' },
      { id: 'upgrades', label: 'Gear' },
      { id: 'angler', label: 'Angler' },
      { id: 'decor', label: 'Decor' },
      { id: 'themes', label: 'Themes' }
    ];
    tabDefs.forEach(({ id, label }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tab-btn${shopTab === id ? ' active' : ''}`;
      btn.textContent = label;
      btn.addEventListener('click', () => this.actions.onSetShopTab(id));
      tabs.appendChild(btn);
    });
    panel.appendChild(tabs);

    const body = document.createElement('div');
    body.className = 'sheet-body';

    if (shopTab === 'angler') {
      this.fillAnglerTab(body, save);
    } else if (shopTab === 'supplies') {
      for (const s of SUPPLIES) {
        const levelLocked = save.level < s.requiredLevel;
        const canBuy = !levelLocked && save.pearls >= s.cost;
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
          </div>
          <button class="btn ${levelLocked ? 'btn-ghost' : 'btn-primary'}" ${canBuy ? '' : 'disabled'}>
            ${levelLocked ? `Lv ${s.requiredLevel} req` : `<span class="pearl-dot" style="width:11px;height:11px;"></span> ${s.cost}`}
          </button>
        `;
        card.querySelector('button')?.addEventListener('click', () => this.actions.onBuySupply(s.id));
        body.appendChild(card);
      }
    } else if (shopTab === 'upgrades') {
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
          <button class="btn ${isMax || levelLocked ? 'btn-ghost' : 'btn-primary'}" ${isMax || levelLocked || save.pearls < cost ? 'disabled' : ''}>
            ${
              isMax
                ? 'MAX'
                : levelLocked
                  ? `Lv ${reqLevel} req`
                  : `<span class="pearl-dot" style="width:11px;height:11px;"></span> ${cost}`
            }
          </button>
        `;
        card.querySelector('button')?.addEventListener('click', () => this.actions.onBuyUpgrade(u.id));
        body.appendChild(card);
      }
    } else if (shopTab === 'decor') {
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

      this.section(body, 'Reef Companions');
      for (const c of COMPANIONS) {
        const owned = save.ownedCompanions.includes(c.id);
        const active = save.activeCompanions.includes(c.id);
        const levelLocked = !owned && save.level < c.requiredLevel;
        const card = document.createElement('div');
        card.className = `card${levelLocked ? ' card-locked' : ''}`;
        card.innerHTML = `
          <div class="companion-swatch" style="background:linear-gradient(135deg, ${c.primaryColor}, ${c.secondaryColor});">${escapeHtml(c.icon)}</div>
          <div class="card-col">
            <div class="card-title">
              <span>${escapeHtml(c.name)}</span>
              <span class="companion-bonus-badge">${escapeHtml(c.bonusLabel)}</span>
              ${levelLocked ? `<span class="badge lock-badge">Lv ${c.requiredLevel}</span>` : ''}
            </div>
            <div class="card-desc">${escapeHtml(c.description)}</div>
          </div>
          <button type="button" class="btn ${owned ? (active ? 'btn-gold' : 'btn-ghost') : levelLocked ? 'btn-ghost' : 'btn-primary'}" ${!owned && (levelLocked || save.pearls < c.cost) ? 'disabled' : ''}>
            ${
              owned
                ? active
                  ? 'Active'
                  : 'Rest'
                : levelLocked
                  ? `Lv ${c.requiredLevel} req`
                  : `<span class="pearl-dot" style="width:11px;height:11px;"></span> ${c.cost}`
            }
          </button>
        `;
        card.querySelector('button')?.addEventListener('click', () => this.actions.onBuyOrToggleCompanion(c.id));
        body.appendChild(card);
      }

      this.section(body, 'Aquarium Decor');
      for (const d of DECOR_ITEMS) {
        const owned = save.ownedDecor.includes(d.id);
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
            ${
              owned
                ? active
                  ? 'Placed'
                  : 'Place'
                : levelLocked
                  ? `Lv ${d.requiredLevel} req`
                  : `<span class="pearl-dot" style="width:11px;height:11px;"></span> ${d.cost}`
            }
          </button>
        `;
        card.querySelector('button')?.addEventListener('click', () => this.actions.onBuyOrToggleDecor(d.id));
        body.appendChild(card);
      }
    } else {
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
            ${
              unlocked
                ? isActive
                  ? 'Viewing'
                  : 'Switch'
                : levelLocked
                  ? `Lv ${t.requiredLevel} req`
                  : `<span class="pearl-dot" style="width:11px;height:11px;"></span> ${t.cost}`
            }
          </button>
        `;
        card.querySelector('button')?.addEventListener('click', () => {
          if (unlocked) this.actions.onSwitchTank(t.id);
          else this.actions.onUnlockTank(t.id);
        });
        body.appendChild(card);
      }

      this.section(body, `Tank Themes (${TANK_MAP[save.activeTankId]?.shortName ?? 'Lagoon'})`);
      for (const t of THEMES) {
        const owned = save.ownedThemes.includes(t.id);
        const active = save.activeTheme === t.id;
        const levelLocked = !owned && save.level < t.requiredLevel;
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
          </div>
          <button type="button" class="btn ${owned ? (active ? 'btn-gold' : 'btn-ghost') : levelLocked ? 'btn-ghost' : 'btn-primary'}" ${!owned && (levelLocked || save.pearls < t.cost) ? 'disabled' : ''}>
            ${
              owned
                ? active
                  ? 'Active'
                  : 'Use'
                : levelLocked
                  ? `Lv ${t.requiredLevel} req`
                  : `<span class="pearl-dot" style="width:11px;height:11px;"></span> ${t.cost}`
            }
          </button>
        `;
        card.querySelector('button')?.addEventListener('click', () => this.actions.onBuyOrEquipTheme(t.id));
        body.appendChild(card);
      }
    }

    panel.appendChild(body);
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
      this.makeHeader(`Dress Up · ${name}`, `${escapeHtml(sp.name)} · <span class="pearl-dot res-pearl"></span> ${save.pearls} pearls`)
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

      const form = document.createElement('div');
      form.className = 'card exp-dispatch-form';
      form.innerHTML = `
        <div class="exp-form-fields">
          <select class="exp-select" id="exp-route-select" aria-label="Expedition route">${routeOptions}</select>
          <select class="exp-select" id="exp-fish-select" aria-label="Scout fish"${availableFish.length === 0 ? ' disabled' : ''}>${fishOptions}</select>
        </div>
        <div class="card-desc">
          ${
            availableFish.length === 0
              ? 'Move a fish to Cove Storage to send on expeditions.'
              : `${escapeHtml(selectedRoute.description)} (+${selectedRoute.basePearls} pearls · +${selectedRoute.baseTokens} tokens)`
          }
        </div>
        <button type="button" class="btn btn-primary" id="btn-dispatch-exp"${canDispatch ? '' : ' disabled'}>Dispatch Scout</button>
      `;

      const routeSel = form.querySelector<HTMLSelectElement>('#exp-route-select')!;
      const fishSel = form.querySelector<HTMLSelectElement>('#exp-fish-select')!;
      routeSel.addEventListener('change', () => {
        this.expRouteId = routeSel.value as ExpeditionRouteId;
        this.refresh();
      });
      fishSel.addEventListener('change', () => {
        this.expFishUid = fishSel.value;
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
        `${visitor.greeting}<br>${visitorRequest(v)}<br>Tip +${v.rewardPearls} pearls · Postcards from ${visitor.name.split(' ')[0]}: ${save.postcards[v.visitorId] ?? 0}`);
      card.classList.add('visitor-card');
      this.action(card, v.claimed ? 'Claimed today' : 'Claim Tip', () => this.actions.onClaimVisitor(),
        v.claimed || !isVisitorRequestMet(save));
    }
    const egg = save.breeding;
    const now = Date.now();
    const full = !hasRoom(save);
    if (egg) {
      const parent = (id: string) => {
        const fish = getAllOwnedFish(save).find(f => f.uid === id);
        return fish ? escapeHtml(fish.nickname || SPECIES_MAP[fish.speciesId].name) : 'Former resident';
      };
      const card = this.entry(body, 'Hatchery',
        `${parent(egg.parentA)} &amp; ${parent(egg.parentB)}<progress class="egg-progress" aria-label="Egg progress"></progress><span class="egg-time"></span>`);
      card.classList.add('hatchery-card');
      this.updateEggTimer(card, egg);
      this.action(card, full ? 'Tank full · make room' : 'Hatch Egg', () => this.actions.onHatchEgg(),
        full || now < egg.readyAt);
      return;
    }
    const count = eligibleParents(save, now).length;
    const reason = full ? 'Tank full · make room' : count < 2 ? 'Need two eligible Companion+ fish'
      : save.food < BREED_FOOD_COST ? 'Need 2 food' : '';
    const scopeLabel =
      save.unlockedTanks.length > 1
        ? ` in ${escapeHtml(TANK_MAP[save.activeTankId]?.name ?? 'current tank')}`
        : '';
    const card = this.entry(body, 'Hatchery',
      `${count} eligible${scopeLabel} · Companion or closer, hunger 60+, 8h between eggs.<br>${reason}`);
    card.classList.add('hatchery-card');
    const duration = breedingDuration(save) / 1000;
    const time = `${Math.floor(duration / 60)} min` + (duration % 60 ? ` ${duration % 60} s` : '');
    this.action(card, `Start Breeding (${BREED_FOOD_COST} food · ${time})`,
      () => this.actions.onStartBreeding(), !!reason);
  }

  private fillRosterSheet(panel: HTMLElement, save: SaveState): void {
    const cap = getTankCapacity(save.upgrades.capacity);
    const allOwned = getAllOwnedFish(save);
    const totalSwimming = allOwned.length - save.storedFish.length;
    const activeWingName = TANK_MAP[save.activeTankId]?.name ?? 'Main Lagoon';
    const activeWingShort = TANK_MAP[save.activeTankId]?.shortName ?? 'Lagoon';
    panel.appendChild(
      this.makeHeader(
        'My Fish',
        `${totalSwimming} swimming (${save.tankFish.length}/${cap} in ${escapeHtml(activeWingShort)}) · ${save.storedFish.length} in cove storage`
      )
    );
    const body = document.createElement('div');
    body.className = 'sheet-body';
    this.fillHatchery(body, save);

    const wingStrip = document.createElement('div');
    wingStrip.className = 'wing-strip';
    for (const t of TANKS) {
      const unlocked = save.unlockedTanks.includes(t.id);
      const isActive = save.activeTankId === t.id;
      const snap = unlocked ? getTankWingSnapshot(save, t.id) : null;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `wing-chip${isActive ? ' active' : ''}`;
      if (unlocked) {
        btn.disabled = isActive;
        btn.innerHTML = `<span>${escapeHtml(t.shortName)} ${snap?.fish.length ?? 0}/${cap}</span><small>${isActive ? 'Viewing' : 'Switch'}</small>`;
        btn.addEventListener('click', () => this.actions.onSwitchTank(t.id));
      } else {
        const locked = save.level < t.requiredLevel;
        btn.disabled = locked || save.pearls < t.cost;
        btn.innerHTML = `<span>${escapeHtml(t.shortName)}</span><small>${locked ? `Lv ${t.requiredLevel}` : `${t.cost} pearls`}</small>`;
        btn.addEventListener('click', () => this.actions.onUnlockTank(t.id));
      }
      wingStrip.appendChild(btn);
    }
    body.appendChild(wingStrip);
    this.fillExpeditions(body, save);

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
      const confirming = this.confirmReleaseUid === f.uid;
      const scouting = location.kind === 'stored' && isFishOnExpedition(save, f.uid);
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
      card.innerHTML = `
        <img src="${fishThumb(f, sp)}" alt="${escapeHtml(sp.name)}" />
        <div class="card-col">
          <div class="card-title">${escapeHtml(f.nickname || sp.name)}
            <span class="badge" style="color:${meta.color};background:${meta.bg};">${meta.label}</span>
            <span class="trait-badge">${trait.icon} ${escapeHtml(trait.label)}</span>
            ${scouting ? '<span class="badge scouting-badge">Scouting</span>' : ''}
          </div>
          <div class="card-desc">${f.nickname ? `${escapeHtml(sp.name)} · ` : ''}${Math.round(sp.baseSize * f.sizeFactor * 0.6)}cm · +${sp.pearlRate}/min</div>
          ${bondRow(f)}
          <div class="card-desc" data-hunger-label="${uid}"></div>
          <div class="hunger-bar-wrap"><div class="hunger-bar-fill" data-hunger-bar="${uid}"></div></div>
        </div>
        <div class="fish-actions">
          ${moveButtonsHtml}
          ${primaryBtnHtml}
          <button type="button" class="btn btn-ghost" data-act="customize">Customize</button>
          <button type="button" class="btn btn-danger${confirming ? ' confirm-release' : ''}" data-act="sell"
            ${canRelease && !scouting ? '' : 'disabled'}>${confirming ? 'Sure?' : 'Sell'} +${sp.sellValue}</button>
          <button type="button" class="btn btn-ghost${confirming ? ' confirm-release' : ''}" data-act="donate" ${canRelease && !scouting ? '' : 'disabled'}
            title="Donate to the Harbor Museum: +${getDonatePearls(sp.sellValue)} pearls, +${sp.sellValue} fame">${confirming ? 'Sure? Donate' : 'Donate'}</button>
        </div>
        <div class="nick-row">
          <input class="nick-input" maxlength="16" placeholder="Nickname" aria-label="Nickname for ${escapeHtml(sp.name)}" data-nick-input="${uid}">
          <button type="button" class="btn btn-ghost" data-act="rename">Save</button>
        </div>`;
      this.hungerRefs.set(f.uid, {
        bar: card.querySelector<HTMLElement>('[data-hunger-bar]')!,
        label: card.querySelector<HTMLElement>('[data-hunger-label]')!
      });
      const input = card.querySelector('input')!;
      const commitNick = this.wireNickInput(input, f);
      card.querySelector('[data-act="rename"]')?.addEventListener('click', () => {
        if (commitNick()) this.refresh();
      });
      card.querySelector('[data-act="customize"]')?.addEventListener('click', () => {
        this.confirmReleaseUid = null;
        this.actions.onCustomizeFish(f.uid);
      });
      card.querySelectorAll<HTMLButtonElement>('[data-move-wing]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.confirmReleaseUid = null;
          this.actions.onMoveFishToWing(f.uid, btn.dataset.moveWing as TankId);
        });
      });
      card.querySelector('[data-act="add"]')?.addEventListener('click', () => {
        this.confirmReleaseUid = null;
        this.actions.onMoveFishToTank(f.uid);
      });
      card.querySelector('[data-act="store"]')?.addEventListener('click', () => {
        this.confirmReleaseUid = null;
        this.actions.onMoveFishToStorage(f.uid);
      });
      card.querySelector('[data-act="donate"]')?.addEventListener('click', () => {
        this.confirmReset = false;
        if (!confirming && fishNeedsReleaseConfirm(f)) {
          this.confirmReleaseUid = f.uid;
          this.refresh();
          return;
        }
        this.confirmReleaseUid = null;
        this.actions.onDonateFish(f.uid);
      });
      card.querySelector('[data-act="sell"]')?.addEventListener('click', () => {
        this.confirmReset = false;
        if (!confirming && fishNeedsReleaseConfirm(f)) {
          this.confirmReleaseUid = f.uid;
          this.refresh();
          return;
        }
        this.confirmReleaseUid = null;
        this.actions.onReleaseFish(f.uid);
      });
      body.appendChild(card);
    };

    this.section(body, `Swimming in ${activeWingName}`);
    if (save.tankFish.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No fish in this wing yet.';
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
      for (const f of save.storedFish) appendFishCard(f, { kind: 'stored' });
    }

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn btn-danger';
    resetBtn.style.marginTop = '10px';
    resetBtn.textContent = this.confirmReset ? 'Tap again to reset all progress' : 'Reset Tank & Progress';
    resetBtn.addEventListener('click', () => {
      if (!this.confirmReset) {
        this.confirmReset = true;
        this.confirmReleaseUid = null;
        this.refresh();
      } else {
        this.confirmReset = false;
        this.actions.onResetSave();
      }
    });
    body.appendChild(resetBtn);

    panel.appendChild(body);
  }
}
