import { claimVisitor, createVisitorState, hatchEgg, isWhopper, morphDef, recordMorph, startBreeding, VISITORS } from './data/hatchery';
import { getDateKey } from './data/fishing';
import {
  COMPANION_BOND_XP,
  WATER_QUALITY_MAX,
  activateOceanBreeze,
  addTankCharge,
  calculateEffectiveTankPearlRate,
  consumeTideBlessing,
  drainWaterQuality,
  evaluateTankSynergies,
  getEcosystemBondMultiplier,
  getEcosystemHungerDrainMult,
  getHarmonyStaminaRegenMult,
  getOceanBreezeRemainingSec,
  getTankHarmonyScore,
  isTideBlessingReady,
  restoreWaterQuality
} from './data/ecosystem';
import { getTankRoleSummary } from './data/fishRoles';
import { canClaimReefGoal, claimReefGoal } from './data/milestones';
import { getDiveFestivalTokens, getMoonPhase, getOceanWeather, getWeekFestival, isWeatherId, type FestivalId } from './data/ocean';
import {
  EXPEDITION_ROUTE_MAP,
  cancelExpedition,
  claimExpedition,
  countReadyExpeditions,
  isFishOnExpedition,
  startExpedition
} from './data/expeditions';
import { audio } from './audio';
import { musicTrackName, nextMusicTrack, sanitizeMusicTrack } from './soundscape';
import { DYE_MAP } from './data/customization';
import type { AccessoryId, DyeId } from './data/customization';
import { CRAFT_MAP } from './data/crafting';
import { LEVIATHAN_MAP } from './data/leviathans';
import { MUTATOR_MAP, getWeekMutator } from './data/mutators';
import { getEquippedTitleName, isTitleUnlocked } from './data/achievements';
import {
  ORDER_REROLL_COST,
  claimOrder,
  countClaimableOrders,
  ensureOrders,
  rerollOrder,
  updateOrdersFromDive
} from './data/orders';
import {
  COMPANION_MAP,
  COMPANIONS,
  buyOrToggleCompanion,
  getCompanionHungerDrainMult
} from './data/companions';
import {
  TANK_MAP,
  TANKS,
  calculateInactiveWingsPearlRate,
  flipDecor,
  getAllOwnedFish,
  moveFishBetweenWings,
  removeFishFromAllLocations,
  resetDecorLayout,
  setDecorPosition,
  switchTankWing,
  unlockTankWing
} from './data/tanks';
import {
  DECOR_MAP,
  FORAGE_COOLDOWN_SECONDS,
  HUNGER_DRAIN_PER_SEC,
  HUNGRY_THRESHOLD,
  MAX_BAIT_STOCK,
  MAX_FOOD_STOCK,
  SPECIES,
  SPECIES_MAP,
  STAMINA_REGEN_SECONDS,
  SUPPLY_MAP,
  THEME_MAP,
  UPGRADES,
  ZONES,
  ZONE_MAP,
  getBondTier,
  getIronLeaderCharges,
  getMaxLineDepth,
  getMaxStamina,
  getRodRank,
  getTankCapacity,
  getUpgradeCost,
  getXpForNextLevel
} from './data/catalog';
import {
  BOBBER_MAP,
  DERBY_CASTS,
  LURE_MAP,
  buildDiveModifiers,
  createDerbyState,
  getBaseEffectiveSkill,
  getDailyQuest,
  getDerbyTierDef,
  getEquippedLureDef,
  getSkillCap,
  getSkillRankDef,
  getTrainSkillState,
  getWeekKey
} from './data/fishing';
import {
  DECOR_COOLDOWN_SEC,
  applyDerbyDive,
  applyFishAccessory,
  applyFishDye,
  applySkillUps,
  awardFestivalTokens,
  beginPendingCast,
  clearPendingCast,
  buyFestivalOffer,
  canClaimDaily,
  claimDailyReward,
  applyEndlessResult,
  applyLandedBoss,
  canStartEndless,
  claimDerbyReward,
  claimExpiredDerbyIfNeeded,
  claimMuseumMilestone,
  countDiscoveredSpecies,
  craftTackle,
  donateFishToMuseum,
  enterDerbyState,
  findFishByUid,
  getClamPearlValue,
  getDecorEffect,
  getEndlessLockReason,
  getFishFeedBlock,
  getFishFeedBlockMessage,
  applySupplyPurchase,
  isLastFish,
  purchaseAccessory,
  purchaseDye,
  recordLandedCatches,
  refundInterruptedCast,
  refreshDaily,
  refreshDerby,
  salvageJunk,
  unlockAchievements,
  updateDailyProgress
} from './gameLogic';
import { AquariumScene } from './render/aquariumRenderer';
import { DiveScene } from './render/diveRenderer';
import {
  calculateTankPearlRate,
  clearSave,
  createFishInstance,
  grantPlayerXp,
  loadAndPersistIfNew,
  persistSave
} from './storage';
import { ToastQueue, formatCompanionTapMessage } from './ui/uiState';
import type {
  ActiveSheet,
  BobberId,
  CompanionId,
  DecorTapResult,
  DiveModifiers,
  DiveResult,
  ExpeditionRouteId,
  FishInstance,
  GameMode,
  HudSnapshot,
  LureId,
  SaveState,
  ShopTab,
  SupplyId,
  TankId,
  UpgradeId,
  ZoneId
} from './types';
import { GameUI } from './ui/dom';

export class TideglassGame {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private wipeEl: HTMLElement | null;
  private save: SaveState;
  private mode: GameMode = 'aquarium';
  private activeSheet: ActiveSheet = null;
  // Open the Shop on Supplies so a fresh player lands on items they can afford.
  private shopTab: ShopTab = 'supplies';
  private selectedFish: FishInstance | null = null;
  private lastResult: DiveResult | null = null;
  private pendingPearls = 0;

  private aquarium: AquariumScene;
  private dive: DiveScene;
  private ui: GameUI;

  private width = 390;
  private height = 844;
  private rafId = 0;
  private lastTime = 0;
  private dirtySave = false;
  private saveTimer = 0;
  private uiTickTimer = 0;
  private decorCooldowns = new Map<string, number>();
  private diveMods: DiveModifiers | null = null;
  private diveFestivalId: FestivalId | null = null;
  /** FIFO clock for player-facing toasts (see queueToast). */
  private readonly toastQueue = new ToastQueue();
  /** Debug only: the next normal cast always summons its zone's leviathan. */
  private forceBossNextCast = false;
  private arrangeMode = false;
  private photoMode = false;
  private selectedDecorId: string | null = null;
  private wingPearlAcc = 0;
  /** Per-fish petting cooldown timestamps (20s), keyed by fish UID across wing switches. */
  private fishPetCooldowns = new Map<string, number>();
  /** Guards against re-entrant casts while the transition wipe is in flight. */
  private castingInProgress = false;

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement, wipeEl: HTMLElement | null) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas not supported');
    this.ctx = ctx;
    this.wipeEl = wipeEl;

    const loaded = loadAndPersistIfNew();
    this.save = loaded.state;
    audio.setMuted(this.save.muted);
    audio.setAmbienceEnabled(this.save.ambienceOn !== false);

    this.aquarium = new AquariumScene({
      onCollectPearl: (amount) => {
        this.save.pearls += amount;
        this.save.totalPearlsEarned += amount;
        this.dirtySave = true;
        this.syncUI();
      },
      onSelectFish: (fish) => {
        this.selectedFish = fish;
        this.syncUI();
      },
      onPendingChanged: (pending) => {
        this.pendingPearls = pending;
        this.syncUI();
      },
      onTryConsumeFood: () => {
        if (this.save.food <= 0) return false;
        this.save.food -= 1;
        this.dirtySave = true;
        this.syncUI();
        return true;
      },
      onFishFed: (fishUid, bondXpGain, playerXpGain) => {
        if (bondXpGain <= 0) return;
        const fish = this.save.tankFish.find((f) => f.uid === fishUid);
        if (fish) {
          const scaledBond = Math.max(1, Math.round(bondXpGain * getEcosystemBondMultiplier(this.save)));
          const before = getBondTier(fish.xp).tier;
          fish.xp += scaledBond;
          const after = getBondTier(fish.xp);
          if (after.tier > before) {
            const label = fish.nickname || SPECIES_MAP[fish.speciesId]?.name || 'Your fish';
            this.queueToast(`${label} is now a ${after.name}!`);
          }
        }
        this.grantTankCharge(6);
        if (playerXpGain > 0) this.grantXp(playerXpGain);
        this.dirtySave = true;
        this.syncUI();
      },
      onDecorTapped: (decorId) => {
        const res = this.handleDecorTap(decorId);
        if (res.triggered) {
          this.grantTankCharge(10);
          this.syncUI();
        }
        return res;
      },
      onCompanionCollectPearl: (amount) => {
        this.save.pearls += amount;
        this.save.totalPearlsEarned += amount;
        this.save.stats.companionPearls = (this.save.stats.companionPearls ?? 0) + amount;
        this.dirtySave = true;
        this.syncUI();
      },
      onSelectDecor: (decorId) => {
        this.selectedDecorId = decorId;
        this.syncUI();
      },
      onMoveDecor: (decorId, x) => {
        if (setDecorPosition(this.save, decorId, x)) {
          audio.playTap();
          this.checkAchievements();
          this.dirtySave = true;
          this.syncUI();
        }
      },
      onCompanionTapped: (id) => {
        const c = COMPANION_MAP[id];
        if (c) this.queueToast(formatCompanionTapMessage(c));
      },
      onFishPetted: (fishUid) => this.handleFishPetted(fishUid),
      onPearlCombo: (_comboCount, bonusPearls) => {
        if (bonusPearls <= 0) return;
        this.save.pearls += bonusPearls;
        this.save.totalPearlsEarned += bonusPearls;
        this.grantTankCharge(2);
        this.dirtySave = true;
        this.syncUI();
      },
      onRoleWaterClean: (amount) => {
        restoreWaterQuality(this.save, amount);
        this.dirtySave = true;
      },
      onRoleTideCharge: (amount) => {
        this.grantTankCharge(amount);
        this.dirtySave = true;
      },
      onForageBubblePopped: (kind) => {
        let label: string;
        if (kind === 'bait' && this.save.bait < MAX_BAIT_STOCK) {
          this.save.bait += 1;
          label = '+1 🪱 Bait';
          audio.playBubble(1.4);
        } else if (kind === 'food' && this.save.food < MAX_FOOD_STOCK) {
          this.save.food += 1;
          label = '+1 🥣 Food';
          audio.playBubble(1.4);
        } else {
          this.save.pearls += 6;
          this.save.totalPearlsEarned += 6;
          label = '+6 Pearls';
          audio.playPearl(2);
        }
        this.dirtySave = true;
        this.syncUI();
        return { label };
      },
      onRoleMentorPulse: (sourceUid) => {
        let bonded = 0;
        for (const fish of this.save.tankFish) {
          if (fish.uid === sourceUid) continue;
          const before = getBondTier(fish.xp).tier;
          fish.xp += 1;
          bonded += 1;
          const after = getBondTier(fish.xp);
          if (after.tier > before) {
            const label = fish.nickname || SPECIES_MAP[fish.speciesId]?.name || 'Your fish';
            this.queueToast(`${label} is now a ${after.name}!`);
          }
        }
        if (bonded > 0) this.dirtySave = true;
        this.syncUI();
        return bonded;
      }
    });

    this.dive = new DiveScene((result) => this.handleDiveFinished(result));

    this.ui = new GameUI(uiRoot, {
      onToggleMute: () => {
        audio.unlock();
        this.save.muted = !this.save.muted;
        audio.setMuted(this.save.muted);
        if (!this.save.muted) audio.playTap();
        this.dirtySave = true;
        this.syncUI();
      },
      onToggleAmbience: () => {
        audio.unlock();
        this.save.ambienceOn = this.save.ambienceOn === false;
        audio.setAmbienceEnabled(this.save.ambienceOn);
        this.dirtySave = true;
        this.syncUI();
      },
      onCycleMusicShell: () => {
        audio.unlock();
        this.cycleMusicShell();
        this.syncUI();
      },
      onFeed: () => {
        audio.unlock();
        if (this.save.tankFish.length === 0) {
          audio.playEmpty();
          this.queueToast('No fish in this tank to feed — bring a fish in from My Fish first!');
          return;
        }
        if (this.save.food <= 0) {
          audio.playEmpty();
          this.queueToast('Out of fish food — Forage or visit the Shop!');
          return;
        }
        this.aquarium.dropFoodAt(this.width * (0.28 + Math.random() * 0.44));
      },
      onFeedFish: (uid) => this.feedFishById(uid),
      onCollectAll: () => {
        audio.unlock();
        this.aquarium.collectAllPearls();
      },
      onForage: () => this.forage(),
      onTrainSkill: () => this.trainSkill(),
      onBuyLure: (id) => this.buyLure(id),
      onSelectLure: (id) => this.selectLure(id),
      onEquipBobber: (id) => this.equipBobber(id),
      onClaimDaily: () => this.claimDaily(),
      onClaimOrder: (orderId) => this.claimOrder(orderId),
      onRerollOrder: (orderId) => this.rerollOrder(orderId),
      onBuyFestivalOffer: (offerId) => this.buyFestivalOffer(offerId),
      onStartExpedition: (routeId, fishUid) => this.startExpedition(routeId, fishUid),
      onClaimExpedition: (expId) => this.claimExpedition(expId),
      onCancelExpedition: (expId) => this.cancelExpedition(expId),
      onEnterDerby: () => this.enterDerby(),
      onClaimDerby: () => this.claimDerby(),
      onEquipTitle: (id) => this.equipTitle(id),
      onStartBreeding: (pair) => {
        if (!startBreeding(this.save, Date.now(), Math.random, pair)) return;
        audio.playBubble(1.2);
        this.queueToast('An egg appeared in the hatchery!');
        this.dirtySave = true;
        this.syncUI();
      },
      onHatchEgg: () => {
        const baby = hatchEgg(this.save, Date.now(), createFishInstance);
        if (!baby) return;
        this.aquarium.syncFish(this.save);
        audio.playPearl(3);
        this.queueToast(`Egg hatched! A ${morphDef(baby.morph).name} ${SPECIES_MAP[baby.speciesId].name} joined the tank.`);
        this.dirtySave = true;
        this.checkAchievements();
        this.syncUI();
      },
      onClaimVisitor: () => {
        this.refreshTimedStates();
        const v = this.save.visitor;
        if (!v || !claimVisitor(this.save)) return;
        audio.playPearl(2);
        this.queueToast(`${VISITORS.find(item => item.id === v.visitorId)?.name} loved the tank! Tip: +${v.rewardPearls} pearls`);
        this.dirtySave = true;
        this.syncUI();
      },
      onDonateFish: (uid) => this.donateFish(uid),
      onClaimMuseum: (index) => this.claimMuseum(index),
      onRenameFish: (uid, name) => this.renameFish(uid, name),
      onCustomizeFish: (uid) => this.customizeFish(uid),
      onSetFishDye: (uid, id) => this.setFishDye(uid, id),
      onSetFishAccessory: (uid, id) => this.setFishAccessory(uid, id),
      onCraft: (id) => this.craft(id),
      onStartEndless: () => this.startEndless(),
      onBuyDye: (id) => this.buyDye(id),
      onBuyAccessory: (id) => this.buyAccessory(id),
      onOpenSheet: (sheet) => {
        audio.unlock();
        audio.playTap();
        this.arrangeMode = false;
        this.selectedDecorId = null;
        this.aquarium.setArrangeMode(false);
        this.aquarium.handlePointerCancel();
        this.activeSheet = sheet;
        if (sheet && sheet !== 'customize') {
          this.selectedFish = null;
          this.aquarium.clearSelection();
        } else if (!sheet && this.selectedFish && !this.save.tankFish.some((f) => f.uid === this.selectedFish!.uid)) {
          // Left the dress-up sheet for a stored fish: there is no tank popover for it.
          this.selectedFish = null;
        }
        this.syncUI();
      },
      onSetShopTab: (tab) => {
        audio.unlock();
        audio.playTap();
        this.shopTab = tab;
        this.syncUI();
      },
      onStartDive: (zoneId) => this.startDive(zoneId),
      onUnlockZone: (zoneId) => this.unlockZone(zoneId),
      onReelNow: () => {
        audio.unlock();
        this.dive.reelNow();
      },
      onTriggerTug: () => {
        audio.unlock();
        this.dive.triggerTug();
      },
      onTriggerSteady: () => {
        audio.unlock();
        this.dive.triggerSteady();
      },
      onBuySupply: (id, fill) => this.buySupply(id, fill === true),
      onBuyUpgrade: (id) => this.buyUpgrade(id),
      onBuyOrToggleDecor: (id) => this.buyOrToggleDecor(id),
      onBuyOrEquipTheme: (id) => this.buyOrEquipTheme(id),
      onMoveFishToTank: (uid) => this.moveFishToTank(uid),
      onMoveFishToStorage: (uid) => this.moveFishToStorage(uid),
      onReleaseFish: (uid) => this.releaseFish(uid),
      onResetSave: () => this.resetProgress(),
      onClearSelectedFish: () => {
        this.selectedFish = null;
        this.aquarium.clearSelection();
        this.syncUI();
      },
      onBuyOrToggleCompanion: (id) => this.buyOrToggleCompanion(id),
      onSwitchTank: (id) => this.switchTank(id),
      onUnlockTank: (id) => this.unlockTank(id),
      onMoveFishToWing: (uid, targetId) => this.moveFishToWing(uid, targetId),
      onToggleArrangeMode: (force) => this.toggleArrangeMode(force),
      onFlipSelectedDecor: () => this.flipSelectedDecor(),
      onResetDecorLayout: () => this.resetCurrentDecorLayout(),
      onPhotoSaved: () => {
        this.save.stats.photosTaken = (this.save.stats.photosTaken ?? 0) + 1;
        this.checkAchievements();
        this.dirtySave = true;
        persistSave(this.save);
        this.syncUI();
      },
      onPhotoModeChanged: (enabled) => {
        this.photoMode = enabled;
        if (enabled) {
          this.aquarium.handlePointerCancel();
          this.selectedFish = null;
          this.aquarium.clearSelection();
          if (this.arrangeMode) {
            this.arrangeMode = false;
            this.selectedDecorId = null;
            this.aquarium.setArrangeMode(false);
          }
        }
        this.syncUI();
      },
      onCleanTank: () => this.cleanTank(),
      onClaimReefGoal: () => this.claimActiveReefGoal()
    });

    this.refreshTimedStates();
    this.checkAchievements(true);
    this.handleResize();
    this.aquarium.syncFish(this.save);
    this.bindEvents();
    this.installDebugPanel();

    // A dive interrupted by a reload/crash never paid out: hand back exactly what that cast spent.
    const interruptedRefund = refundInterruptedCast(this.save);
    if (interruptedRefund) {
      this.dirtySave = true;
      persistSave(this.save);
    }
    this.syncUI();

    if (loaded.backupKey) {
      this.queueToast('Your save could not be read. A backup copy was kept and a fresh tank was started.');
    }

    if (interruptedRefund) {
      const parts: string[] = [];
      if (interruptedRefund.bait > 0) parts.push(`+${interruptedRefund.bait} bait`);
      if (interruptedRefund.stamina > 0) parts.push(`+${interruptedRefund.stamina} stamina`);
      if (interruptedRefund.lureId) parts.push(LURE_MAP[interruptedRefund.lureId]?.name ?? interruptedRefund.lureId);
      if (interruptedRefund.tideBlessing) parts.push('Tide Blessing');
      this.queueToast(
        `Your last cast was interrupted - supplies returned${parts.length > 0 ? ` (${parts.join(', ')})` : ''}.`
      );
    }

    if (loaded.offlinePearls > 0) {
      this.save.pearls += loaded.offlinePearls;
      this.save.totalPearlsEarned += loaded.offlinePearls;
      this.dirtySave = true;
      this.queueToast(`Welcome back! +${loaded.offlinePearls} pearls`);
      this.syncUI();
    }

    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => this.handleResize());
    window.addEventListener('beforeunload', () => persistSave(this.save));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) persistSave(this.save);
    });

    const getPos = (e: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    // Pointer capture is best-effort: synthetic events / some browsers can throw.
    const capturePointer = (pointerId: number): void => {
      try {
        this.canvas.setPointerCapture(pointerId);
      } catch {
        // Ignore: gesture still works without capture.
      }
    };
    const releasePointer = (pointerId: number): void => {
      try {
        if (typeof this.canvas.hasPointerCapture === 'function' && this.canvas.hasPointerCapture(pointerId)) {
          this.canvas.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore already-released / synthetic captures.
      }
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      audio.unlock();
      if (this.activeSheet || this.photoMode) return;
      const { x, y } = getPos(e);
      if (this.mode === 'aquarium') {
        // Dismissing an open HUD popover must never also drop food / select a fish.
        if (this.ui.dismissTransientUI?.()) {
          this.syncUI();
          return;
        }
        // Arrange mode grants exclusive pointer ownership to this pointer.
        capturePointer(e.pointerId);
        this.aquarium.handlePointerDown(x, y, e.pointerId);
      } else {
        capturePointer(e.pointerId);
        this.dive.handlePointerDown(x);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.activeSheet || this.photoMode) return;
      const { x, y } = getPos(e);
      if (this.mode === 'aquarium') {
        this.aquarium.handlePointerMove(x, y, e.pointerId);
      } else {
        this.dive.handlePointerMove(x);
      }
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (this.activeSheet || this.photoMode) return;
      const { x, y } = getPos(e);
      if (this.mode === 'aquarium') {
        this.aquarium.handlePointerUp(x, y, this.save, e.pointerId);
      } else {
        this.dive.handlePointerUp();
      }
      releasePointer(e.pointerId);
    });

    const endPointer = (e: PointerEvent): void => {
      if (this.mode === 'aquarium') {
        this.aquarium.handlePointerCancel(e.pointerId);
      } else {
        this.dive.handlePointerUp();
      }
    };
    this.canvas.addEventListener('pointercancel', (e) => {
      endPointer(e);
      releasePointer(e.pointerId);
    });
    this.canvas.addEventListener('lostpointercapture', (e) => {
      endPointer(e);
    });

    window.addEventListener('keydown', (e) => {
      if (this.mode === 'dive') {
        if (e.key === ' ') {
          // Space is Tug/parry: stop it from also "clicking" a focused HUD button or scrolling.
          e.preventDefault();
          if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
        }
        this.dive.handleKeyDown(e.key);
        return;
      }
      if (this.mode === 'aquarium' && e.key === 'Escape') {
        const active = document.activeElement;
        if (
          active instanceof HTMLInputElement ||
          active instanceof HTMLTextAreaElement ||
          active instanceof HTMLSelectElement
        ) {
          return;
        }
        if (this.ui.dismissTransientUI?.()) {
          return;
        } else if (this.photoMode) {
          this.ui.exitPhotoMode();
          this.syncUI();
          return;
        } else if (this.arrangeMode) {
          this.setArrangeMode(false);
          return;
        } else if (this.activeSheet && this.activeSheet !== 'haul') {
          this.activeSheet = null;
          this.syncUI();
          return;
        } else if (this.selectedFish) {
          this.selectedFish = null;
          this.aquarium.clearSelection();
          this.syncUI();
          return;
        }
      }
    });
    window.addEventListener('keyup', (e) => {
      if (this.mode === 'dive') this.dive.handleKeyUp(e.key);
    });
  }

  private handleResize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = Math.max(240, rect.width);
    this.height = Math.max(360, rect.height);
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.aquarium.resize(this.width, this.height);
    this.dive.resize(this.width, this.height);
  }

  private transitionWithWipe(fn: () => void): void {
    if (!this.wipeEl) {
      fn();
      return;
    }
    this.wipeEl.classList.add('active');
    window.setTimeout(() => {
      fn();
      window.setTimeout(() => {
        this.wipeEl?.classList.remove('active');
      }, 90);
    }, 220);
  }

  private grantXp(amount: number): void {
    const res = grantPlayerXp(this.save, amount);
    if (res.leveledUpTo) {
      audio.playLevelUp();
      this.queueToast(`Level up! Lv ${res.leveledUpTo}`);
    }
  }

  private getStaminaRegenIntervalSec(): number {
    return STAMINA_REGEN_SECONDS / getHarmonyStaminaRegenMult(this.save);
  }

  private getStaminaRegenSec(now: number, maxStamina: number): number {
    if (this.save.stamina >= maxStamina) return 0;
    const elapsed = Math.max(0, now - this.save.lastStaminaRegenAt);
    return Math.max(0, this.getStaminaRegenIntervalSec() - elapsed / 1000);
  }

  private getForageCooldownSec(now: number): number {
    const elapsed = Math.max(0, now - this.save.lastForageAt);
    return Math.max(0, FORAGE_COOLDOWN_SECONDS - elapsed / 1000);
  }

  private processStaminaRegen(): void {
    const maxStamina = getMaxStamina(this.save.upgrades.stamina);
    const now = Date.now();
    if (this.save.stamina >= maxStamina) {
      this.save.lastStaminaRegenAt = now;
      return;
    }
    // Same effective interval as getStaminaRegenSec so countdown and award stay locked.
    // lastStaminaRegenAt is a wall-clock anchor, so partial progress is preserved when
    // Harmony crosses 70 (never discarded unless stamina is already full).
    const intervalMs = this.getStaminaRegenIntervalSec() * 1000;
    const elapsed = now - this.save.lastStaminaRegenAt;
    if (elapsed < intervalMs) return;
    const gained = Math.min(maxStamina - this.save.stamina, Math.floor(elapsed / intervalMs));
    this.save.stamina += gained;
    this.save.lastStaminaRegenAt =
      this.save.stamina >= maxStamina ? now : this.save.lastStaminaRegenAt + gained * intervalMs;
    this.dirtySave = true;
  }

  private grantTankCharge(amount: number): void {
    const res = addTankCharge(this.save, amount);
    if (res.justBecameReady) {
      this.queueToast('✨ Tide Blessing ready! Your next Cast is supercharged!');
    }
  }

  private handleFishPetted(fishUid: string): { rewarded: boolean; bondGain: number; giftText?: string } {
    const fish = this.save.tankFish.find((f) => f.uid === fishUid);
    if (!fish) return { rewarded: false, bondGain: 0 };
    const now = Date.now();
    const last = this.fishPetCooldowns.get(fishUid) ?? 0;
    if (now - last < 20_000) return { rewarded: false, bondGain: 0 };
    this.fishPetCooldowns.set(fishUid, now);
    const bondGain = Math.round(2 * getEcosystemBondMultiplier(this.save, now));
    const before = getBondTier(fish.xp).tier;
    fish.xp += bondGain;
    const after = getBondTier(fish.xp);
    if (after.tier > before) {
      const label = fish.nickname || SPECIES_MAP[fish.speciesId]?.name || 'Your fish';
      this.queueToast(`${label} is now a ${after.name}!`);
    }
    this.grantTankCharge(8);
    let giftText: string | undefined;
    if (fish.xp >= COMPANION_BOND_XP && Math.random() < 0.25) {
      if (this.save.bait < MAX_BAIT_STOCK) {
        this.save.bait += 1;
        giftText = '+1 🪱';
      } else if (this.save.food < MAX_FOOD_STOCK) {
        this.save.food += 1;
        giftText = '+1 🥣';
      } else {
        this.save.pearls += 6;
        this.save.totalPearlsEarned += 6;
        giftText = '+6 pearls';
      }
    }
    this.dirtySave = true;
    this.syncUI();
    return { rewarded: true, bondGain, giftText };
  }

  private cleanTank(): void {
    const quality = this.save.waterQuality ?? 100;
    if (quality >= 99) {
      this.queueToast('Water is already sparkling!');
      return;
    }
    restoreWaterQuality(this.save, WATER_QUALITY_MAX);
    const bondMult = getEcosystemBondMultiplier(this.save);
    const bondGain = Math.round(2 * bondMult);
    this.grantTankCharge(18);
    const bonus = Math.max(3, Math.min(25, Math.round(calculateEffectiveTankPearlRate(this.save) * 0.2)));
    this.save.pearls += bonus;
    this.save.totalPearlsEarned += bonus;
    // Main message first, then bond tier-ups and achievements queued behind it.
    this.queueToast(`Tank sparkling! +${bonus} pearls & +bond`);
    for (const fish of this.save.tankFish) {
      const before = getBondTier(fish.xp).tier;
      fish.xp += bondGain;
      const after = getBondTier(fish.xp);
      if (after.tier > before) {
        const label = fish.nickname || SPECIES_MAP[fish.speciesId]?.name || 'Your fish';
        this.queueToast(`${label} is now a ${after.name}!`);
      }
    }
    audio.playClean();
    this.aquarium.cleanTankVisuals();
    this.checkAchievements();
    this.dirtySave = true;
    persistSave(this.save);
    this.syncUI();
  }

  private forage(): void {
    audio.unlock();
    const now = Date.now();
    if (now - this.save.lastForageAt < FORAGE_COOLDOWN_SECONDS * 1000) return;
    const baitBefore = this.save.bait;
    const foodBefore = this.save.food;
    this.save.bait = Math.min(MAX_BAIT_STOCK, this.save.bait + 1);
    this.save.food = Math.min(MAX_FOOD_STOCK, this.save.food + 1);
    if (this.save.bait === baitBefore && this.save.food === foodBefore) {
      this.queueToast('Bait and food are already full!');
      return;
    }
    this.save.lastForageAt = now;
    audio.playBubble(1.3);
    this.queueToast('Foraged +1 🪱 & +1 🥣');
    this.dirtySave = true;
    this.syncUI();
  }

  private buySupply(id: SupplyId, fill = false): void {
    const def = SUPPLY_MAP[id];
    if (!def) return;
    const result = applySupplyPurchase(this.save, def, fill);
    if (!result.ok) {
      const block = result.block;
      if (block === 'level' || block === 'pearls' || block === 'fill_unavailable') return;
      // Never charge pearls when the stock this supply refills is already capped.
      const msg =
        block === 'stamina_full'
          ? 'Stamina is already full!'
          : block === 'bait_full'
            ? 'Bait is already full!'
            : 'Fish food is already full!';
      this.queueToast(msg);
      return;
    }
    audio.playPurchase();
    this.queueToast(fill ? `${def.name}: topped up +${result.gained} for ${result.spent} pearls` : `${def.name} added!`);
    this.dirtySave = true;
    this.syncUI();
  }

  private startDive(zoneId: ZoneId): void {
    const zone = ZONE_MAP[zoneId];
    if (!zone || !this.save.unlockedZones.includes(zoneId)) return;
    if (this.save.anglerSkill < zone.requiredSkill) {
      this.queueToast(`Need Angler Skill ${zone.requiredSkill} to fish ${zone.name}`);
      return;
    }
    this.beginCast(zoneId, false);
  }

  private startEndless(): void {
    if (!canStartEndless(this.save)) {
      this.queueToast(`Endless Deep Dive locked: ${getEndlessLockReason(this.save) ?? 'requirements not met'}`);
      return;
    }
    this.beginCast('trench', true);
  }

  /** Shared cast flow: 1 bait + 1 stamina + the selected lure, then the dive wipe. */
  private beginCast(zoneId: ZoneId, endless: boolean): void {
    if (this.castingInProgress) return;
    // Validate zone, bait and stamina BEFORE spending a charged Tide Blessing.
    const zone = ZONE_MAP[zoneId];
    if (!zone || !this.save.unlockedZones.includes(zoneId) || this.save.anglerSkill < zone.requiredSkill) return;
    if (this.save.bait <= 0) {
      audio.playEmpty();
      this.queueToast('Out of bait - Forage or buy worms in the Shop');
      return;
    }
    if (this.save.stamina <= 0) {
      audio.playEmpty();
      this.queueToast('Out of stamina - rest a moment or drink a tonic');
      return;
    }
    audio.unlock();
    this.castingInProgress = true;
    const castDate = new Date();
    // Persist what this cast spends BEFORE deducting it, so a reload/crash mid-dive can refund it.
    beginPendingCast(this.save, zoneId, castDate.getTime());
    const mods: DiveModifiers = { ...buildDiveModifiers(this.save, castDate), endless };
    // Drop 7: Endless runs carry this week's mutator (same weekly boundary as the Derby and festivals).
    if (endless) mods.mutator = getWeekMutator(castDate).id;
    // Spend the charged Tide Blessing only after validation has passed.
    const blessed = consumeTideBlessing(this.save);
    if (blessed) {
      mods.blessedCast = true;
      audio.playBlessedCast();
    }
    this.diveMods = mods;
    this.diveFestivalId = getWeekFestival(castDate).id;
    const castWeatherId = getOceanWeather(castDate).id;
    const lure = getEquippedLureDef(this.save);
    if (lure) {
      this.save.lures[lure.id] = Math.max(0, (this.save.lures[lure.id] ?? 0) - 1);
      if (this.save.lures[lure.id] <= 0) {
        this.save.selectedLure = null;
        this.queueToast(`Last ${lure.name} used`);
      }
    }
    const maxStamina = getMaxStamina(this.save.upgrades.stamina);
    const wasFull = this.save.stamina >= maxStamina;
    this.save.bait -= 1;
    this.save.stamina -= 1;
    if (wasFull) this.save.lastStaminaRegenAt = Date.now();
    const forceBoss = !endless && this.forceBossNextCast;
    if (!endless) this.forceBossNextCast = false;
    this.dirtySave = true;
    this.arrangeMode = false;
    this.selectedDecorId = null;
    this.aquarium.setArrangeMode(false);
    this.aquarium.handlePointerCancel();
    this.activeSheet = null;
    this.photoMode = false;
    this.ui.exitPhotoMode();
    this.selectedFish = null;
    this.aquarium.clearSelection();
    this.transitionWithWipe(() => {
      this.mode = 'dive';
      this.dive.resize(this.width, this.height);
      this.dive.start(zoneId, this.save, mods, { forceBoss, weatherId: castWeatherId });
      this.castingInProgress = false;
      this.syncUI();
    });
  }

  private craft(recipeId: string): void {
    audio.unlock();
    const name = craftTackle(this.save, recipeId);
    if (!name) {
      audio.playEmpty();
      const r = CRAFT_MAP[recipeId];
      this.queueToast(r ? 'Missing the trophy or pearls for that recipe' : 'Unknown recipe');
      return;
    }
    audio.playPurchase();
    this.queueToast(`Crafted ${name}!`);
    this.dirtySave = true;
    persistSave(this.save);
    this.syncUI();
  }

  private handleDiveFinished(result: DiveResult): void {
    this.castingInProgress = false;
    // The cast completed legitimately (surfaced or snapped): never refund these supplies on reload.
    clearPendingCast(this.save);
    let addedCount = 0;

    // A landed leviathan grants its bonus XP together with the dive XP.
    const bossDef = !result.snapped && result.bossId ? LEVIATHAN_MAP[result.bossId] : undefined;
    if (bossDef) result.xpGained += bossDef.rewardXp;

    const xp = grantPlayerXp(this.save, result.xpGained);
    result.leveledUpFrom = xp.leveledUpFrom ?? undefined;
    result.leveledUpTo = xp.leveledUpTo ?? undefined;
    if (xp.leveledUpTo) audio.playLevelUp();

    const now = Date.now();
    this.refreshTimedStates();
    const messages: string[] = [];

    // Night Owl: any finished normal-zone dive (snapped or not) under the Full Moon counts; Endless dives do not.
    if (!result.endless && getMoonPhase().id === 'full') this.save.stats.fullMoonDives += 1;

    // Record hourly weather encountered on this dive.
    if (result.weatherId && isWeatherId(result.weatherId)) {
      if (!Array.isArray(this.save.weatherSeen)) this.save.weatherSeen = [];
      if (!this.save.weatherSeen.includes(result.weatherId)) {
        this.save.weatherSeen.push(result.weatherId);
      }
    }

    const festId = this.diveFestivalId ?? getWeekFestival().id;
    this.diveFestivalId = null;
    const diveTokens = getDiveFestivalTokens(result, festId);
    if (diveTokens > 0) {
      awardFestivalTokens(this.save, diveTokens);
      messages.push(
        `Festival Tokens +${diveTokens}${result.bonusTokens ? ` (incl. +${result.bonusTokens} Reliquary)` : ''}`
      );
    }

    // Junk salvage is kept even when the line snapped.
    const junk = salvageJunk(this.save, result.junkCatches, this.diveMods?.junkPearlMult ?? 1);
    if (junk.count > 0) messages.push(`Salvaged ${junk.count} junk +${junk.pearls} pearls`);
    this.diveMods = null;

    if (!result.snapped) {
      const totalPearls = result.pearlsCollected + result.bonusPearls;
      this.save.pearls += totalPearls;
      this.save.totalPearlsEarned += totalPearls;
      this.save.divesCompleted += 1;
      const candidates = new Set(result.catches.map(c => c.speciesId)
        .filter(id => !isWhopper(this.save.discoveries, id)));
      recordLandedCatches(this.save, result, now);
      for (const id of candidates) {
        if (isWhopper(this.save.discoveries, id)) {
          messages.push(`Whopper! ${SPECIES_MAP[id].name} reached ${this.save.discoveries[id].bestSize.toFixed(2)}× · +2% pearls for this species.`);
        }
      }

      if (bossDef && applyLandedBoss(this.save, bossDef.id)) {
        messages.push(`Leviathan landed! Trophy: ${bossDef.trophyName}`);
      }

      const skill = applySkillUps(
        this.save,
        result.catches.map((c) => c.speciesId)
      );
      if (skill.gained > 0) {
        messages.push(`Angler Skill +${skill.gained}  (${skill.skill}/${skill.cap})`);
      }
      if (skill.atCap && skill.nextRankName && skill.gained > 0) {
        messages.push(`Skill cap reached (${skill.cap})! Train ${skill.nextRankName} at the Dock Trainer.`);
      }

      const capacity = getTankCapacity(this.save.upgrades.capacity);
      for (const item of result.catches) {
        const inst = createFishInstance(item.speciesId, item.sizeFactor);
        recordMorph(this.save, inst);
        if (this.save.tankFish.length < capacity) {
          this.save.tankFish.push(inst);
          item.addedToTank = true;
          addedCount += 1;
        } else {
          this.save.storedFish.push(inst);
          item.stored = true;
        }
      }
    } else {
      this.save.divesLost += 1;
      if (result.snappedWithMythic) this.save.stats.snapsWithMythic += 1;
    }

    if (result.endless) {
      const endless = applyEndlessResult(this.save, result);
      if (endless.newRecord) messages.push(`New Endless record: ${endless.score}!`);
      else if (endless.newMutatorRecord && endless.mutatorId) {
        messages.push(`New ${MUTATOR_MAP[endless.mutatorId].name} best: ${endless.score}!`);
      }
    }

    if (updateDailyProgress(this.save, result)) messages.push('Dock Daily complete! Claim it in the Angler tab.');

    this.save.stats.poolsTriggered += result.poolsTriggered ?? 0;
    const completedOrders = updateOrdersFromDive(this.save, result);
    for (const o of completedOrders) {
      messages.push(`Harbor Order ready: ${o.title}!`);
    }

    const derby = applyDerbyDive(this.save, result);
    if (derby) {
      if (derby.finished) {
        const tierDef = getDerbyTierDef(derby.tier);
        messages.push(
          tierDef
            ? `Pearl Derby over! ${tierDef.name} tier (score ${this.save.derby.score}). Claim your reward!`
            : `Pearl Derby over. Score ${this.save.derby.score}. Aim higher next week!`
        );
      } else {
        messages.push(`Derby cast ${this.save.derby.castsUsed}/${DERBY_CASTS}  +${derby.scored}`);
      }
    }

    // Fishing -> Tank rewards from this dive.
    if (!result.snapped && result.catches.length > 0) {
      activateOceanBreeze(this.save, now);
      messages.push('Ocean Breeze (5m): +25% Tank Pearls & +50% Bond XP!');
    }
    if (!result.snapped && result.catches.length >= 3 && this.save.food < MAX_FOOD_STOCK) {
      this.save.food += 1;
      result.bonusFoodEarned = 1;
      messages.push('Reef Treat salvaged: +1 🥣 Food!');
    }
    const poolsTriggered = result.poolsTriggered ?? 0;
    if (poolsTriggered > 0) {
      restoreWaterQuality(this.save, poolsTriggered * 8);
      this.grantTankCharge(poolsTriggered * 10);
    }

    // Note: result.comboBonusPearls is already folded into result.bonusPearls by DiveScene.
    messages.forEach((m) => this.queueToast(m));
    this.checkAchievements();
    this.dirtySave = true;
    persistSave(this.save);

    this.lastResult = result;

    this.transitionWithWipe(() => {
      this.mode = 'aquarium';
      this.activeSheet = 'haul';
      this.aquarium.syncFish(this.save);
      if (addedCount > 0) this.aquarium.celebrateNewFish(addedCount);
      this.syncUI();
    });
  }

  private unlockZone(zoneId: ZoneId): void {
    const zone = ZONE_MAP[zoneId];
    if (!zone || this.save.unlockedZones.includes(zoneId)) return;
    if (this.save.anglerSkill < zone.requiredSkill) return;
    if (countDiscoveredSpecies(this.save.discoveries) < zone.requiredSpecies) return;
    if (this.save.pearls < zone.unlockCost) return;

    this.save.pearls -= zone.unlockCost;
    this.save.unlockedZones.push(zoneId);
    ensureOrders(this.save);
    audio.playPurchase();
    this.queueToast(`Unlocked ${zone.name}!`);
    this.dirtySave = true;
    this.syncUI();
  }

  private buyUpgrade(id: UpgradeId): void {
    const def = UPGRADES.find((u) => u.id === id);
    const lvl = this.save.upgrades[id];
    if (!def || lvl >= def.maxLevel) return;
    if (this.save.level < def.requiredPlayerLevel(lvl + 1)) return;
    const cost = getUpgradeCost(id, lvl);
    if (!Number.isFinite(cost) || this.save.pearls < cost) return;
    this.save.pearls -= cost;
    this.save.upgrades[id] = lvl + 1;
    audio.playPurchase();
    this.dirtySave = true;
    this.syncUI();
  }

  private buyOrToggleDecor(id: string): void {
    const def = DECOR_MAP[id];
    if (!def) return;
    if (!this.save.ownedDecor.includes(id)) {
      if (id === 'curator_lantern') return;
      if (this.save.level < def.requiredLevel) return;
      if (this.save.pearls < def.cost) return;
      this.save.pearls -= def.cost;
      this.save.ownedDecor.push(id);
      this.save.activeDecor.push(id);
      audio.playPurchase();
      this.queueToast(`Placed ${def.name}!`);
    } else if (this.save.activeDecor.includes(id)) {
      this.save.activeDecor = this.save.activeDecor.filter((x) => x !== id);
      if (this.selectedDecorId === id) {
        this.selectedDecorId = null;
        this.aquarium.setSelectedDecor(null);
      }
      audio.playTap();
    } else {
      this.save.activeDecor.push(id);
      audio.playTap();
    }
    this.dirtySave = true;
    this.syncUI();
  }

  private buyOrEquipTheme(id: string): void {
    const def = THEME_MAP[id];
    if (!def) return;
    if (!this.save.ownedThemes.includes(id)) {
      if (this.save.level < def.requiredLevel) return;
      if (this.save.pearls < def.cost) return;
      this.save.pearls -= def.cost;
      this.save.ownedThemes.push(id);
      this.save.activeTheme = id;
      audio.playPurchase();
      this.queueToast(`${def.name} theme applied!`);
    } else {
      this.save.activeTheme = id;
      audio.playTap();
    }
    this.dirtySave = true;
    this.syncUI();
  }

  private buyOrToggleCompanion(id: CompanionId): void {
    const result = buyOrToggleCompanion(this.save, id);
    if (!result) return;
    const def = COMPANION_MAP[id];
    if (result === 'bought') {
      audio.playPurchase();
      this.queueToast(`${def.icon} ${def.name} joined your reef!`);
    } else if (result === 'activated') {
      audio.playTap();
      this.queueToast(`${def.icon} ${def.name} is active`);
    } else {
      audio.playTap();
      this.queueToast(`${def.icon} ${def.name} is resting`);
    }
    this.checkAchievements();
    this.dirtySave = true;
    this.syncUI();
  }

  private unlockTank(id: TankId): void {
    const def = unlockTankWing(this.save, id);
    if (!def) return;
    audio.playPurchase();
    this.queueToast(`Unlocked ${def.name}!`);
    this.checkAchievements();
    this.dirtySave = true;
    persistSave(this.save);
    this.syncUI();
  }

  private claimActiveReefGoal(): void {
    const goal = claimReefGoal(this.save);
    if (!goal) return;
    audio.playLevelUp();
    // Queue the goal message before any achievement it unlocks so the main toast shows first.
    this.queueToast(`Goal complete: ${goal.title} — ${goal.rewardText}`);
    this.checkAchievements();
    this.dirtySave = true;
    persistSave(this.save);
    this.syncUI();
  }

  private switchTank(id: TankId): void {
    if (id === this.save.activeTankId || !this.save.unlockedTanks.includes(id)) return;
    // Bank pending pearls ONCE before resetTransientVisuals clears wing visuals.
    this.aquarium.collectAllPearls();
    this.selectedFish = null;
    this.selectedDecorId = null;
    if (this.arrangeMode) {
      this.arrangeMode = false;
      this.aquarium.setArrangeMode(false);
    }
    if (!switchTankWing(this.save, id)) return;
    this.aquarium.resetTransientVisuals();
    this.aquarium.syncFish(this.save);
    audio.playBubble(1.1);
    this.queueToast(TANK_MAP[id]?.name ?? id);
    this.dirtySave = true;
    persistSave(this.save);
    this.syncUI();
  }

  private moveFishToWing(uid: string, targetId: TankId): void {
    if (isFishOnExpedition(this.save, uid)) {
      audio.playEmpty();
      this.queueToast('That fish is currently on an expedition!');
      return;
    }
    if (!moveFishBetweenWings(this.save, uid, targetId)) {
      this.queueToast('Target wing is full or unavailable');
      return;
    }
    if (this.selectedFish?.uid === uid && !this.save.tankFish.some((f) => f.uid === uid)) {
      this.selectedFish = null;
    }
    this.aquarium.syncFish(this.save);
    audio.playBubble(1.1);
    this.dirtySave = true;
    this.syncUI();
  }

  private toggleArrangeMode(force?: boolean): void {
    this.setArrangeMode(force ?? !this.arrangeMode);
  }

  private setArrangeMode(enabled: boolean): void {
    this.arrangeMode = enabled;
    if (this.arrangeMode) {
      this.activeSheet = null;
      this.selectedFish = null;
      this.aquarium.clearSelection();
    } else {
      this.selectedDecorId = null;
    }
    this.aquarium.setArrangeMode(this.arrangeMode);
    audio.playTap();
    this.syncUI();
  }

  private flipSelectedDecor(): void {
    if (!this.selectedDecorId) return;
    if (!flipDecor(this.save, this.selectedDecorId)) return;
    audio.playTap();
    this.checkAchievements();
    this.dirtySave = true;
    this.syncUI();
  }

  private resetCurrentDecorLayout(): void {
    if (!resetDecorLayout(this.save)) return;
    audio.playTap();
    this.queueToast('Decor positions reset');
    this.dirtySave = true;
    this.syncUI();
  }

  /**
   * Hand-feed one fish (fish card / popover). Reuses the normal flake path so eating still
   * grants bond XP via onFishFed; the pure gate refuses before any food is spent.
   */
  private feedFishById(uid: string): void {
    audio.unlock();
    const fish = getAllOwnedFish(this.save).find((f) => f.uid === uid);
    const name = fish ? (fish.nickname || SPECIES_MAP[fish.speciesId]?.name || 'That fish') : 'That fish';
    const block = getFishFeedBlock(this.save, uid);
    if (block) {
      audio.playEmpty();
      this.queueToast(getFishFeedBlockMessage(block, name));
      return;
    }
    if (!this.aquarium.feedFishNear(uid)) {
      audio.playEmpty();
      this.queueToast(getFishFeedBlockMessage('missing', name));
    }
  }

  private moveFishToTank(uid: string): void {
    if (isFishOnExpedition(this.save, uid)) {
      audio.playEmpty();
      this.queueToast('That fish is currently on an expedition!');
      return;
    }
    const cap = getTankCapacity(this.save.upgrades.capacity);
    if (this.save.tankFish.length >= cap) {
      this.queueToast('Tank is full — upgrade Tank Glass!');
      return;
    }
    const idx = this.save.storedFish.findIndex((f) => f.uid === uid);
    if (idx < 0) return;
    const [fish] = this.save.storedFish.splice(idx, 1);
    this.save.tankFish.push(fish);
    this.aquarium.syncFish(this.save);
    audio.playBubble(1.1);
    this.dirtySave = true;
    this.syncUI();
  }

  private moveFishToStorage(uid: string): void {
    if (this.save.storedFish.some((f) => f.uid === uid)) return;
    const fish = removeFishFromAllLocations(this.save, uid);
    if (!fish) return;
    this.save.storedFish.push(fish);
    if (this.selectedFish?.uid === uid) {
      this.selectedFish = null;
      this.aquarium.clearSelection();
    }
    this.aquarium.syncFish(this.save);
    audio.playTap();
    this.dirtySave = true;
    this.syncUI();
  }

  private releaseFish(uid: string): void {
    if (isFishOnExpedition(this.save, uid)) {
      audio.playEmpty();
      this.queueToast('That fish is currently on an expedition!');
      return;
    }
    if (isLastFish(this.save)) return;
    const fish = removeFishFromAllLocations(this.save, uid);
    if (!fish) return;
    const sp = SPECIES_MAP[fish.speciesId];
    const value = sp ? sp.sellValue : 10;
    this.save.pearls += value;
    this.save.totalPearlsEarned += value;
    if (this.selectedFish?.uid === uid) this.selectedFish = null;
    this.aquarium.clearSelection();
    this.aquarium.syncFish(this.save);
    audio.playPearl(2);
    this.queueToast(`Sold ${fish.nickname || sp?.name || 'fish'} for +${value} pearls`);
    this.dirtySave = true;
    this.syncUI();
  }

  private donateFish(uid: string): void {
    const res = donateFishToMuseum(this.save, uid);
    if (!res) return;
    if (this.selectedFish?.uid === uid) this.selectedFish = null;
    this.aquarium.clearSelection();
    this.aquarium.syncFish(this.save);
    audio.playPearl(2);
    this.queueToast(`Donated ${res.name} to the Harbor Museum (+${res.fame} fame)`);
    this.dirtySave = true;
    this.checkAchievements();
    this.syncUI();
  }

  private claimMuseum(index: number): void {
    const m = claimMuseumMilestone(this.save, index);
    if (!m) return;
    audio.playPurchase();
    this.queueToast(`Museum reward claimed: ${m.rewardText}`);
    this.dirtySave = true;
    this.checkAchievements();
    this.syncUI();
  }

  private resetProgress(): void {
    this.save = clearSave();
    this.toastQueue.reset();
    this.castingInProgress = false;
    this.fishPetCooldowns.clear();
    this.arrangeMode = false;
    this.selectedDecorId = null;
    this.aquarium.setArrangeMode(false);
    this.aquarium.resetTransientVisuals();
    this.wingPearlAcc = 0;
    this.diveMods = null;
    this.diveFestivalId = null;
    this.activeSheet = null;
    this.photoMode = false;
    this.ui.exitPhotoMode();
    this.selectedFish = null;
    this.lastResult = null;
    this.pendingPearls = 0;
    this.dirtySave = false;
    this.uiTickTimer = 0;
    this.decorCooldowns.clear();
    this.diveMods = null;
    this.aquarium.syncFish(this.save);
    this.queueToast('Fresh tank started!');
    this.syncUI();
  }

  // -------------------------------------------------------------------------
  // Angler progression actions
  // -------------------------------------------------------------------------

  /**
   * Single queued path for every player-facing toast. An idle queue fires immediately; follow-ups
   * (e.g. an achievement earned by the same action) are spaced so nothing overwrites the main
   * message in the same tick.
   */
  private queueToast(message: string): void {
    const { delayMs } = this.toastQueue.schedule(message, Date.now());
    if (delayMs <= 0) this.ui.showToast(message);
    else window.setTimeout(() => this.ui.showToast(message), delayMs);
  }

  private refreshTimedStates(): void {
    const today = getDateKey();
    if (this.save.visitor?.dateKey !== today) {
      this.save.visitor = createVisitorState(today);
      this.dirtySave = true;
    }
    const dailyChanged = refreshDaily(this.save);
    // Never lose a finished derby reward to the weekly rollover: auto-claim it first.
    const weekKey = getWeekKey();
    const expiredReward = claimExpiredDerbyIfNeeded(this.save, weekKey);
    if (expiredReward) {
      // Auto-claim message first, then any achievement it earns (e.g. Gold's Derby Champion,
      // unlocked while rewardTier is still set before refreshDerby resets the week below).
      this.queueToast(`Pearl Derby reward auto-claimed: ${expiredReward}`);
      this.checkAchievements();
    }
    const derbyChanged = refreshDerby(this.save, weekKey);
    if (dailyChanged || derbyChanged || expiredReward) this.dirtySave = true;
  }

  private checkAchievements(silent = false): void {
    const unlocked = unlockAchievements(this.save);
    if (unlocked.length === 0) return;
    this.dirtySave = true;
    if (silent) return;
    audio.playPearl(3);
    for (const a of unlocked) {
      let msg = `Achievement: ${a.name}!`;
      if (a.pearls) msg += ` +${a.pearls} pearls`;
      if (a.unlockBobber) msg += ` Unlocked ${BOBBER_MAP[a.unlockBobber].name}.`;
      if (a.title) msg += ` Title: ${a.title}`;
      this.queueToast(msg);
    }
  }

  private trainSkill(): void {
    audio.unlock();
    const st = getTrainSkillState(this.save);
    if (!st.canTrain || !st.next) {
      audio.playEmpty();
      if (st.reason) this.queueToast(st.reason);
      return;
    }
    this.save.pearls -= st.next.cost;
    this.save.skillRank = st.next.rank;
    audio.playPurchase();
    this.queueToast(`You learned ${st.next.name} Angling!`);
    this.checkAchievements();
    this.dirtySave = true;
    this.syncUI();
  }

  private buyLure(id: LureId): void {
    const def = LURE_MAP[id];
    if (!def) return;
    if (this.save.skillRank < def.requiredRank) {
      this.queueToast(`Requires ${getSkillRankDef(def.requiredRank).name} rank`);
      return;
    }
    if (this.save.pearls < def.cost) return;
    this.save.pearls -= def.cost;
    this.save.lures[id] = (this.save.lures[id] ?? 0) + 1;
    audio.playPurchase();
    this.queueToast(`${def.name} added!`);
    this.dirtySave = true;
    this.syncUI();
  }

  private selectLure(id: LureId | null): void {
    audio.playTap();
    if (id === null || id === this.save.selectedLure) {
      this.save.selectedLure = null;
    } else {
      const def = LURE_MAP[id];
      if (!def || (this.save.lures[id] ?? 0) <= 0 || this.save.skillRank < def.requiredRank) {
        // Refused choice: re-render so the picker snaps back, and explain a rank-locked lure.
        if (def && this.save.skillRank < def.requiredRank) {
          this.queueToast(`Requires ${getSkillRankDef(def.requiredRank).name} rank`);
        }
        this.syncUI();
        return;
      }
      this.save.selectedLure = id;
    }
    this.dirtySave = true;
    this.syncUI();
  }

  private equipBobber(id: BobberId): void {
    if (!BOBBER_MAP[id] || !this.save.ownedBobbers.includes(id)) return;
    this.save.equippedBobber = id;
    audio.playTap();
    this.dirtySave = true;
    this.syncUI();
  }

  private equipTitle(id: string | null): void {
    if (id !== null && !isTitleUnlocked(this.save, id)) return;
    this.save.equippedTitle = id;
    audio.playTap();
    this.dirtySave = true;
    this.syncUI();
  }

  private claimDaily(): void {
    if (!claimDailyReward(this.save)) return;
    awardFestivalTokens(this.save, 3);
    audio.playPurchase();
    this.queueToast('Dock Daily reward claimed! +3 Festival Tokens');
    this.checkAchievements();
    this.dirtySave = true;
    persistSave(this.save);
    this.syncUI();
  }

  private claimOrder(orderId: string): void {
    const res = claimOrder(this.save, orderId);
    if (!res) return;
    awardFestivalTokens(this.save, 2);
    this.grantXp(res.xp);
    audio.playPurchase();
    this.queueToast(`Order complete! +${res.pearls} pearls · +${res.xp} XP · +2 tokens`);
    this.checkAchievements();
    this.dirtySave = true;
    persistSave(this.save);
    this.syncUI();
  }

  private buyFestivalOffer(offerId: string): void {
    const offer = buyFestivalOffer(this.save, offerId, getWeekFestival().id);
    if (!offer) {
      audio.playEmpty();
      this.queueToast('Cannot claim that offer right now');
      return;
    }
    audio.playPurchase();
    this.queueToast(`${offer.name} claimed!`);
    this.checkAchievements();
    this.dirtySave = true;
    persistSave(this.save);
    this.syncUI();
  }

  private startExpedition(routeId: ExpeditionRouteId, fishUid: string): void {
    const slot = startExpedition(this.save, routeId, fishUid);
    if (!slot) {
      audio.playEmpty();
      this.queueToast('Cannot dispatch that scout right now');
      return;
    }
    audio.playBubble(1.2);
    this.queueToast(`${EXPEDITION_ROUTE_MAP[routeId].name} departed!`);
    this.dirtySave = true;
    persistSave(this.save);
    this.syncUI();
  }

  private claimExpedition(expId: string): void {
    const beforeCount = this.save.expeditions.length;
    const res = claimExpedition(this.save, expId);
    if (!res) {
      if (this.save.expeditions.length !== beforeCount) {
        this.dirtySave = true;
        persistSave(this.save);
        this.syncUI();
      }
      return;
    }
    this.grantXp(res.xp);
    audio.playPearl(3);
    const lureName = LURE_MAP[res.lureId]?.name ?? res.lureId;
    const relicPart =
      res.junkIds.length > 0
        ? `, +${res.junkIds.length} relic${res.junkIds.length === 1 ? '' : 's'}`
        : '';
    const dyePart = res.unlockedDyeId ? ` · Dye: ${DYE_MAP[res.unlockedDyeId]?.name ?? res.unlockedDyeId}` : '';
    const affPart = res.affinity ? ' · Affinity!' : '';
    this.queueToast(
      `${res.routeName}: +${res.pearls} pearls, +${res.xp} XP, +${res.tokens} tokens, +${res.lureCount} ${lureName}${relicPart}${dyePart}${affPart}`
    );
    if (res.bondTierUp) {
      this.queueToast(`${res.fishName} is now a ${res.bondTierUp}!`);
    }
    this.checkAchievements();
    this.dirtySave = true;
    persistSave(this.save);
    this.syncUI();
  }

  private cancelExpedition(expId: string): void {
    if (!cancelExpedition(this.save, expId)) {
      this.syncUI();
      return;
    }
    audio.playTap();
    this.queueToast('Scout recalled');
    this.dirtySave = true;
    persistSave(this.save);
    this.syncUI();
  }

  private rerollOrder(orderId: string): void {
    const next = rerollOrder(this.save, orderId);
    if (!next) {
      audio.playEmpty();
      this.queueToast(`Need ${ORDER_REROLL_COST} pearls to reroll`);
      return;
    }
    audio.playTap();
    this.queueToast('New Harbor Order posted!');
    this.dirtySave = true;
    this.syncUI();
  }

  private enterDerby(): void {
    this.refreshTimedStates();
    if (!enterDerbyState(this.save)) {
      this.queueToast('You already entered this week\'s Pearl Derby.');
      return;
    }
    audio.playPurchase();
    this.queueToast(`Pearl Derby entered! ${DERBY_CASTS} casts to score big.`);
    this.dirtySave = true;
    this.syncUI();
  }

  private claimDerby(): void {
    if (!claimDerbyReward(this.save)) return;
    audio.playPurchase();
    this.queueToast('Derby reward claimed!');
    this.checkAchievements();
    this.dirtySave = true;
    persistSave(this.save);
    this.syncUI();
  }

  private renameFish(uid: string, nickname: string): void {
    const fish = findFishByUid(this.save, uid);
    if (!fish) return;
    const name = nickname.trim().slice(0, 16);
    if (name) fish.nickname = name;
    else delete fish.nickname;
    audio.playTap();
    this.queueToast(name ? `Named ${name}!` : 'Nickname cleared');
    this.dirtySave = true;
    this.syncUI();
  }

  private customizeFish(uid: string): void {
    const fish = findFishByUid(this.save, uid);
    if (!fish) return;
    audio.unlock();
    audio.playTap();
    this.selectedFish = fish;
    this.activeSheet = 'customize';
    this.syncUI();
  }

  private setFishDye(uid: string, id: DyeId): void {
    if (!applyFishDye(this.save, uid, id)) return;
    this.dirtySave = true;
    audio.playTap();
    this.aquarium.syncFish(this.save);
    this.syncUI();
  }

  private setFishAccessory(uid: string, id: AccessoryId): void {
    if (!applyFishAccessory(this.save, uid, id)) return;
    this.dirtySave = true;
    audio.playTap();
    this.aquarium.syncFish(this.save);
    this.syncUI();
  }

  private buyDye(id: DyeId): void {
    const name = purchaseDye(this.save, id, this.selectedFish);
    if (!name) return;
    audio.playPurchase();
    this.queueToast(`${name} unlocked!`);
    this.checkAchievements();
    this.dirtySave = true;
    this.aquarium.syncFish(this.save);
    this.syncUI();
  }

  private buyAccessory(id: AccessoryId): void {
    const name = purchaseAccessory(this.save, id, this.selectedFish);
    if (!name) return;
    audio.playPurchase();
    this.queueToast(`${name} unlocked!`);
    this.checkAchievements();
    this.dirtySave = true;
    this.aquarium.syncFish(this.save);
    this.syncUI();
  }

  /** Advance the Music Shell melody (off -> 1..N -> off), persist it and toast the new choice. */
  private cycleMusicShell(): void {
    this.save.musicShellTrack = nextMusicTrack(this.save.musicShellTrack ?? 0);
    this.dirtySave = true;
    this.syncAudioScape();
    this.queueToast(`Music Shell: ${musicTrackName(this.save.musicShellTrack)}`);
  }

  /** Push mode/depth/music state into the audio engine. Idempotent and cheap; called every UI tick. */
  private syncAudioScape(): void {
    if (this.mode === 'dive') {
      const s = this.dive.getLiveStats();
      const max = s.maxLineDepth || getMaxLineDepth(this.save.upgrades.line);
      audio.setAmbienceContext('dive', max > 0 ? s.depth / max : 0);
    } else {
      audio.setAmbienceContext('aquarium', 0);
    }
    const shellPlaced = this.mode === 'aquarium' && this.save.activeDecor.includes('music_shell');
    audio.setMusicTrack(shellPlaced ? sanitizeMusicTrack(this.save.musicShellTrack) : 0);
  }

  private handleDecorTap(decorId: string): DecorTapResult {
    const def = DECOR_MAP[decorId];
    const effect = def ? getDecorEffect(def.kind) : 'sparkle';
    if (!def) return { triggered: false, effect };
    const now = Date.now();
    const readyAt = this.decorCooldowns.get(decorId) ?? 0;
    const isMusicShell = decorId === 'music_shell';
    // Every tap on the Music Shell cycles its melody; the cooldown only gates the tank-charge reward.
    if (isMusicShell) {
      this.cycleMusicShell();
      if (now < readyAt) return { triggered: false, effect };
    }
    if (!isMusicShell && now < readyAt) {
      const secs = Math.ceil((readyAt - now) / 1000);
      const message = `${def.name} is resting (${secs}s)`;
      this.queueToast(message);
      return { triggered: false, effect, message };
    }
    this.decorCooldowns.set(decorId, now + DECOR_COOLDOWN_SEC[effect] * 1000);
    const result: DecorTapResult = { triggered: true, effect };
    if (effect === 'pearl') {
      result.pearlValue = getClamPearlValue(calculateTankPearlRate(this.save));
    } else if (effect === 'tune' && !isMusicShell) {
      [1, 1.25, 1.5].forEach((pitch, i) => window.setTimeout(() => audio.playBubble(pitch), i * 140));
    } else if (effect === 'bloom') {
      for (const f of this.save.tankFish) f.hunger = Math.min(100, f.hunger + 5);
      this.dirtySave = true;
    }
    this.syncUI();
    return result;
  }

  // -------------------------------------------------------------------------
  // Debug panel (?debug=1 only)
  // -------------------------------------------------------------------------

  private installDebugPanel(): void {
    let enabled = false;
    try {
      enabled = new URLSearchParams(window.location.search).get('debug') === '1';
    } catch {
      enabled = false;
    }
    if (!enabled || document.getElementById('debug-panel')) return;

    const panel = document.createElement('div');
    panel.id = 'debug-panel';
    panel.style.cssText =
      'position:fixed;left:8px;bottom:8px;z-index:99999;display:flex;flex-direction:column;gap:4px;' +
      'padding:8px;background:rgba(10,20,34,0.88);border:1px solid #5fd0e0;border-radius:10px;' +
      'font:12px sans-serif;color:#dff;max-width:200px;';
    const title = document.createElement('div');
    title.textContent = 'DEBUG';
    title.style.cssText = 'font-weight:700;letter-spacing:1px;opacity:0.8;';
    panel.appendChild(title);

    const add = (label: string, fn: () => string): void => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.style.cssText =
        'padding:5px 8px;border-radius:6px;border:1px solid #3a7f90;background:#14465a;color:#fff;' +
        'font:12px sans-serif;cursor:pointer;text-align:left;';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const msg = fn();
        this.dirtySave = true;
        persistSave(this.save);
        this.syncUI();
        this.queueToast(msg);
      });
      panel.appendChild(btn);
    };

    add('Hatch Egg Now', () => {
      if (!this.save.breeding) return 'No egg';
      this.save.breeding.readyAt = 0;
      return 'Ready to hatch!';
    });
    add('+100 Pearls', () => {
      this.save.pearls += 100;
      this.save.totalPearlsEarned += 100;
      return '+100 pearls';
    });
    add('+100 XP', () => {
      this.grantXp(100);
      return '+100 XP';
    });
    add('Skill +25', () => {
      const cap = getSkillCap(this.save.skillRank);
      this.save.anglerSkill = Math.min(cap, this.save.anglerSkill + 25);
      this.checkAchievements();
      return `Skill ${this.save.anglerSkill}/${cap}`;
    });
    add('Refill Supplies', () => {
      this.save.bait = MAX_BAIT_STOCK;
      this.save.food = MAX_FOOD_STOCK;
      this.save.stamina = getMaxStamina(this.save.upgrades.stamina);
      return 'Supplies refilled';
    });
    add('Unlock All & Max Gear', () => {
      this.save.unlockedZones = ZONES.map((z) => z.id);
      for (const u of UPGRADES) this.save.upgrades[u.id] = u.maxLevel;
      this.save.stamina = getMaxStamina(this.save.upgrades.stamina);
      return 'All zones unlocked, gear maxed';
    });
    add('Force Leviathan Next Cast', () => {
      this.forceBossNextCast = true;
      return 'The next normal cast summons its leviathan';
    });
    add('Complete Daily + Reset Derby', () => {
      this.save.daily.progress = getDailyQuest(this.save.daily).target;
      this.save.derby = createDerbyState(getWeekKey(), this.save.derby.bestScore);
      return 'Daily complete, derby reset';
    });
    add('Complete Orders', () => {
      for (const o of this.save.orders) o.progress = o.target;
      return 'Orders ready to claim';
    });
    add('Unlock Wings & Companions', () => {
      for (const t of TANKS) {
        if (!this.save.unlockedTanks.includes(t.id)) {
          this.save.unlockedTanks.push(t.id);
        }
        if (t.id !== this.save.activeTankId && !this.save.tankWings[t.id]) {
          this.save.tankWings[t.id] = {
            fish: [],
            activeTheme: this.save.ownedThemes.includes(t.defaultTheme) ? t.defaultTheme : 'lagoon',
            activeDecor: [],
            decorLayout: {}
          };
        }
      }
      for (const c of COMPANIONS) {
        if (!this.save.ownedCompanions.includes(c.id)) this.save.ownedCompanions.push(c.id);
        if (!this.save.activeCompanions.includes(c.id)) this.save.activeCompanions.push(c.id);
      }
      this.checkAchievements();
      return 'All wings & companions unlocked';
    });
    add('Finish Expeditions & +20 Tokens', () => {
      for (const e of this.save.expeditions ?? []) e.endsAt = 0;
      this.save.festivalTokens = (this.save.festivalTokens ?? 0) + 20;
      this.checkAchievements();
      return 'Expeditions finished & +20 Festival Tokens';
    });
    document.body.appendChild(panel);
  }

  private getHudSnapshot(): HudSnapshot {
    const diveStats = this.dive.getLiveStats();
    const now = Date.now();
    const level = this.save.level;
    const maxStamina = getMaxStamina(this.save.upgrades.stamina);
    const rodRank = getRodRank(level);
    const roleSummary = getTankRoleSummary(this.save);
    return {
      mode: this.mode,
      pearls: this.save.pearls,
      level,
      xp: this.save.xp,
      xpForNext: getXpForNextLevel(level),
      bait: this.save.bait,
      maxBait: MAX_BAIT_STOCK,
      food: this.save.food,
      maxFood: MAX_FOOD_STOCK,
      stamina: this.save.stamina,
      maxStamina,
      staminaRegenSec: this.getStaminaRegenSec(now, maxStamina),
      forageCooldownSec: this.getForageCooldownSec(now),
      tankCount: this.save.tankFish.length,
      tankCapacity: getTankCapacity(this.save.upgrades.capacity),
      hungryFishCount: this.save.tankFish.filter((f) => f.hunger < HUNGRY_THRESHOLD).length,
      discoveredCount: countDiscoveredSpecies(this.save.discoveries),
      totalSpecies: SPECIES.length,
      muted: this.save.muted,
      pearlRatePerMin: calculateEffectiveTankPearlRate(this.save, now),
      pendingPearls: this.pendingPearls,
      rodTitle: rodRank.title,
      rodTier: rodRank.tier,
      shieldMax: getIronLeaderCharges(level),
      diveZone: diveStats.zoneId,
      divePhase: diveStats.phase,
      diveDepth: diveStats.depth,
      diveMaxLineDepth: diveStats.maxLineDepth || getMaxLineDepth(this.save.upgrades.line),
      divePearls: diveStats.pearls,
      diveCatches: diveStats.catches,
      diveHookCapacity: diveStats.hookCapacity,
      anglerSkill: this.save.anglerSkill,
      skillCap: getSkillCap(this.save.skillRank),
      skillRankName: getSkillRankDef(this.save.skillRank).name,
      effectiveSkill: getBaseEffectiveSkill(this.save),
      titleName:
        this.save.equippedTitle && isTitleUnlocked(this.save, this.save.equippedTitle)
          ? getEquippedTitleName(this.save.equippedTitle)
          : null,
      dailyClaimable: canClaimDaily(this.save),
      derbyActive: this.save.derby.active,
      diveShieldCharges: diveStats.shieldCharges,
      diveShieldMax: diveStats.shieldMax,
      tugCooldown: diveStats.tugCooldown,
      tugMaxCooldown: diveStats.tugMaxCooldown,
      tugUnlocked: diveStats.tugUnlocked,
      steadyCooldown: diveStats.steadyCooldown,
      steadyMaxCooldown: diveStats.steadyMaxCooldown,
      steadyActiveSec: diveStats.steadyActiveSec,
      steadyUnlocked: diveStats.steadyUnlocked,
      bossName: diveStats.bossName,
      bossStrikes: diveStats.bossStrikes,
      bossRounds: diveStats.bossRounds,
      bossTelegraphSec: diveStats.bossTelegraphSec,
      moonPhase: getMoonPhase().id,
      festivalId: getWeekFestival().id,
      weatherId: getOceanWeather().id,
      festivalTokens: this.save.festivalTokens ?? 0,
      readyExpeditions: countReadyExpeditions(this.save, now),
      claimableOrders: countClaimableOrders(this.save),
      activeTankId: this.save.activeTankId,
      activeTankName: TANK_MAP[this.save.activeTankId]?.name ?? 'Main Lagoon',
      unlockedTankCount: this.save.unlockedTanks.length,
      arrangeMode: this.arrangeMode,
      selectedDecorId: this.selectedDecorId,
      waterQuality: this.save.waterQuality ?? 100,
      tankCharge: this.save.tankCharge ?? 0,
      tideBlessingReady: isTideBlessingReady(this.save),
      oceanBreezeSec: getOceanBreezeRemainingSec(this.save, now),
      harmonyScore: getTankHarmonyScore(this.save),
      activeSynergyCount: evaluateTankSynergies(this.save).activeIds.length,
      blessedDive: diveStats.blessedDive,
      activeRoleCount: roleSummary.rolesPresent.length,
      balancedReef: roleSummary.balancedReef,
      goalClaimable: canClaimReefGoal(this.save)
    };
  }

  private syncUI(): void {
    this.ui.render(
      this.save,
      this.getHudSnapshot(),
      this.activeSheet,
      this.shopTab,
      this.selectedFish,
      this.lastResult
    );
  }

  private loop(now: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    if (this.mode === 'aquarium') {
      // Water quality drains only while fish actually live in the active tank.
      if (this.save.tankFish.length > 0) drainWaterQuality(this.save, dt);
      this.aquarium.update(dt, this.save);
      const hungerDrain =
        HUNGER_DRAIN_PER_SEC *
        getCompanionHungerDrainMult(this.save.activeCompanions) *
        getEcosystemHungerDrainMult(this.save) *
        0.5 *
        dt;
      for (const def of TANKS) {
        if (def.id === this.save.activeTankId || !this.save.unlockedTanks.includes(def.id)) continue;
        const wing = this.save.tankWings[def.id];
        if (!wing) continue;
        for (const f of wing.fish) f.hunger = Math.max(0, f.hunger - hungerDrain);
      }
      const inactiveRate = calculateInactiveWingsPearlRate(this.save);
      if (inactiveRate > 0) {
        this.wingPearlAcc += (inactiveRate / 60) * dt;
        const gained = Math.floor(this.wingPearlAcc);
        if (gained > 0) {
          this.wingPearlAcc -= gained;
          this.save.pearls += gained;
          this.save.totalPearlsEarned += gained;
          this.dirtySave = true;
        }
      }
      this.aquarium.showHungerCues = !this.photoMode;
      this.aquarium.render(this.ctx, this.save);
    } else {
      this.dive.update(dt);
      this.dive.render(this.ctx);
      this.ui.updateDiveGauges(this.getHudSnapshot());
    }

    this.saveTimer += dt;
    if (this.dirtySave && this.saveTimer >= 4) {
      this.saveTimer = 0;
      this.dirtySave = false;
      persistSave(this.save);
    }

    // Keep stamina regen, forage cooldown and live HUD timers ticking
    this.uiTickTimer += dt;
    if (this.uiTickTimer >= 0.25) {
      this.uiTickTimer = 0;
      this.processStaminaRegen();
      this.refreshTimedStates();
      this.syncAudioScape();
      this.syncUI();
    }

    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    persistSave(this.save);
  }
}
