import { audio } from './audio';
import {
  DECOR_MAP,
  FORAGE_COOLDOWN_SECONDS,
  MAX_BAIT_STOCK,
  MAX_FOOD_STOCK,
  SPECIES,
  SPECIES_MAP,
  STAMINA_REGEN_SECONDS,
  SUPPLY_MAP,
  THEME_MAP,
  UPGRADES,
  ZONE_MAP,
  getIronLeaderCharges,
  getMaxLineDepth,
  getMaxStamina,
  getRodRank,
  getTankCapacity,
  getUpgradeCost,
  getXpForNextLevel
} from './data/catalog';
import { AquariumScene } from './render/aquariumRenderer';
import { DiveScene } from './render/diveRenderer';
import {
  calculateTankPearlRate,
  clearSave,
  createFishInstance,
  grantPlayerXp,
  loadSave,
  persistSave
} from './storage';
import type {
  ActiveSheet,
  DiveResult,
  FishInstance,
  GameMode,
  HudSnapshot,
  SaveState,
  ShopTab,
  SupplyId,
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
  private shopTab: ShopTab = 'upgrades';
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

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement, wipeEl: HTMLElement | null) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas not supported');
    this.ctx = ctx;
    this.wipeEl = wipeEl;

    const loaded = loadSave();
    this.save = loaded.state;
    audio.setMuted(this.save.muted);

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
      onFishFed: (fishUid, xpGain) => {
        const fish = this.save.tankFish.find((f) => f.uid === fishUid);
        if (fish) fish.xp += xpGain;
        this.grantXp(xpGain);
        this.dirtySave = true;
        this.syncUI();
      },
      onDecorTapped: () => ({ triggered: false, effect: 'sparkle' })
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
      onFeed: () => {
        audio.unlock();
        if (this.save.food <= 0) {
          audio.playEmpty();
          this.ui.showToast('Out of fish food — Forage or visit the Shop!');
          return;
        }
        this.aquarium.dropFoodAt(this.width * (0.28 + Math.random() * 0.44));
      },
      onCollectAll: () => {
        audio.unlock();
        this.aquarium.collectAllPearls();
      },
      onForage: () => this.forage(),
      onTrainSkill: () => {},
      onBuyLure: () => {},
      onSelectLure: () => {},
      onEquipBobber: () => {},
      onClaimDaily: () => {},
      onEnterDerby: () => {},
      onClaimDerby: () => {},
      onEquipTitle: () => {},
      onRenameFish: () => {},
      onOpenSheet: (sheet) => {
        audio.unlock();
        audio.playTap();
        this.activeSheet = sheet;
        if (sheet) {
          this.selectedFish = null;
          this.aquarium.clearSelection();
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
      onBuySupply: (id) => this.buySupply(id),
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
      }
    });

    this.handleResize();
    this.aquarium.syncFish(this.save);
    this.bindEvents();
    this.syncUI();

    if (loaded.offlinePearls > 0) {
      this.save.pearls += loaded.offlinePearls;
      this.save.totalPearlsEarned += loaded.offlinePearls;
      this.dirtySave = true;
      this.ui.showToast(`Welcome back! +${loaded.offlinePearls} pearls`);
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

    this.canvas.addEventListener('pointerdown', (e) => {
      audio.unlock();
      if (this.activeSheet) return;
      this.canvas.setPointerCapture(e.pointerId);
      const { x, y } = getPos(e);
      if (this.mode === 'aquarium') {
        this.aquarium.handlePointerDown(x, y);
      } else {
        this.dive.handlePointerDown(x);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.activeSheet) return;
      const { x, y } = getPos(e);
      if (this.mode === 'aquarium') {
        this.aquarium.handlePointerMove(x, y);
      } else {
        this.dive.handlePointerMove(x);
      }
    });

    const endPointer = (e: PointerEvent) => {
      const { x, y } = getPos(e);
      if (this.mode === 'aquarium') {
        this.aquarium.handlePointerUp(x, y, this.save);
      } else {
        this.dive.handlePointerUp();
      }
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);

    window.addEventListener('keydown', (e) => {
      if (this.mode === 'dive') this.dive.handleKeyDown(e.key);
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
      this.ui.showToast(`Level up! Lv ${res.leveledUpTo}`);
    }
  }

  private getStaminaRegenSec(now: number, maxStamina: number): number {
    if (this.save.stamina >= maxStamina) return 0;
    const elapsed = Math.max(0, now - this.save.lastStaminaRegenAt);
    return Math.max(0, STAMINA_REGEN_SECONDS - elapsed / 1000);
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
    const intervalMs = STAMINA_REGEN_SECONDS * 1000;
    const elapsed = now - this.save.lastStaminaRegenAt;
    if (elapsed < intervalMs) return;
    const gained = Math.min(maxStamina - this.save.stamina, Math.floor(elapsed / intervalMs));
    this.save.stamina += gained;
    this.save.lastStaminaRegenAt =
      this.save.stamina >= maxStamina ? now : this.save.lastStaminaRegenAt + gained * intervalMs;
    this.dirtySave = true;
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
      this.ui.showToast('Bait and food are already full!');
      return;
    }
    this.save.lastForageAt = now;
    audio.playBubble(1.3);
    this.ui.showToast('Foraged +1 🪱 & +1 🥣');
    this.dirtySave = true;
    this.syncUI();
  }

  private buySupply(id: SupplyId): void {
    const def = SUPPLY_MAP[id];
    if (!def) return;
    if (this.save.level < def.requiredLevel || this.save.pearls < def.cost) return;
    const maxStamina = getMaxStamina(this.save.upgrades.stamina);
    if (def.staminaGain && this.save.stamina >= maxStamina) {
      this.ui.showToast('Stamina is already full!');
      return;
    }
    this.save.pearls -= def.cost;
    if (def.baitGain) this.save.bait = Math.min(MAX_BAIT_STOCK, this.save.bait + def.baitGain);
    if (def.foodGain) this.save.food = Math.min(MAX_FOOD_STOCK, this.save.food + def.foodGain);
    if (def.staminaGain) this.save.stamina = Math.min(maxStamina, this.save.stamina + def.staminaGain);
    audio.playPurchase();
    this.ui.showToast(`${def.name} added!`);
    this.dirtySave = true;
    this.syncUI();
  }

  private startDive(zoneId: ZoneId): void {
    const zone = ZONE_MAP[zoneId];
    if (!zone || !this.save.unlockedZones.includes(zoneId)) return;
    if (this.save.anglerSkill < zone.requiredSkill) {
      this.ui.showToast(`Need Angler Skill ${zone.requiredSkill} to fish ${zone.name}`);
      return;
    }
    if (this.save.bait <= 0) {
      audio.playEmpty();
      this.ui.showToast('Out of bait — Forage or buy worms in the Shop');
      return;
    }
    if (this.save.stamina <= 0) {
      audio.playEmpty();
      this.ui.showToast('Out of stamina — rest a moment or drink a tonic');
      return;
    }
    audio.unlock();
    const maxStamina = getMaxStamina(this.save.upgrades.stamina);
    const wasFull = this.save.stamina >= maxStamina;
    this.save.bait -= 1;
    this.save.stamina -= 1;
    if (wasFull) this.save.lastStaminaRegenAt = Date.now();
    this.dirtySave = true;
    this.activeSheet = null;
    this.selectedFish = null;
    this.aquarium.clearSelection();
    this.transitionWithWipe(() => {
      this.mode = 'dive';
      this.dive.resize(this.width, this.height);
      this.dive.start(zoneId, this.save);
      this.syncUI();
    });
  }

  private handleDiveFinished(result: DiveResult): void {
    let addedCount = 0;

    const xp = grantPlayerXp(this.save, result.xpGained);
    result.leveledUpFrom = xp.leveledUpFrom ?? undefined;
    result.leveledUpTo = xp.leveledUpTo ?? undefined;
    if (xp.leveledUpTo) audio.playLevelUp();

    if (!result.snapped) {
      const totalPearls = result.pearlsCollected + result.bonusPearls;
      this.save.pearls += totalPearls;
      this.save.totalPearlsEarned += totalPearls;
      this.save.divesCompleted += 1;

      const capacity = getTankCapacity(this.save.upgrades.capacity);
      for (const item of result.catches) {
        const existing = this.save.discoveries[item.speciesId];
        if (!existing) {
          this.save.discoveries[item.speciesId] = {
            count: 1,
            bestSize: item.sizeFactor,
            firstCaughtAt: Date.now()
          };
        } else {
          existing.count += 1;
          existing.bestSize = Math.max(existing.bestSize, item.sizeFactor);
        }

        const inst = createFishInstance(item.speciesId, item.sizeFactor);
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
    }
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
    if (Object.keys(this.save.discoveries).length < zone.requiredSpecies) return;
    if (this.save.pearls < zone.unlockCost) return;

    this.save.pearls -= zone.unlockCost;
    this.save.unlockedZones.push(zoneId);
    audio.playPurchase();
    this.ui.showToast(`Unlocked ${zone.name}!`);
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
      if (this.save.level < def.requiredLevel) return;
      if (this.save.pearls < def.cost) return;
      this.save.pearls -= def.cost;
      this.save.ownedDecor.push(id);
      this.save.activeDecor.push(id);
      audio.playPurchase();
      this.ui.showToast(`Placed ${def.name}!`);
    } else if (this.save.activeDecor.includes(id)) {
      this.save.activeDecor = this.save.activeDecor.filter((x) => x !== id);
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
      this.ui.showToast(`${def.name} theme applied!`);
    } else {
      this.save.activeTheme = id;
      audio.playTap();
    }
    this.dirtySave = true;
    this.syncUI();
  }

  private moveFishToTank(uid: string): void {
    const cap = getTankCapacity(this.save.upgrades.capacity);
    if (this.save.tankFish.length >= cap) {
      this.ui.showToast('Tank is full — upgrade Tank Glass!');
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
    const idx = this.save.tankFish.findIndex((f) => f.uid === uid);
    if (idx < 0) return;
    const [fish] = this.save.tankFish.splice(idx, 1);
    this.save.storedFish.push(fish);
    this.aquarium.syncFish(this.save);
    audio.playTap();
    this.dirtySave = true;
    this.syncUI();
  }

  private releaseFish(uid: string): void {
    if (this.save.tankFish.length + this.save.storedFish.length <= 1) return;
    let idx = this.save.tankFish.findIndex((f) => f.uid === uid);
    let fish: FishInstance | undefined;
    if (idx >= 0) {
      [fish] = this.save.tankFish.splice(idx, 1);
    } else {
      idx = this.save.storedFish.findIndex((f) => f.uid === uid);
      if (idx >= 0) [fish] = this.save.storedFish.splice(idx, 1);
    }
    if (!fish) return;
    const sp = SPECIES_MAP[fish.speciesId];
    const value = sp ? sp.sellValue : 10;
    this.save.pearls += value;
    this.save.totalPearlsEarned += value;
    this.aquarium.syncFish(this.save);
    audio.playPearl(2);
    this.ui.showToast(`Released for +${value} pearls`);
    this.dirtySave = true;
    this.syncUI();
  }

  private resetProgress(): void {
    this.save = clearSave();
    this.activeSheet = null;
    this.selectedFish = null;
    this.lastResult = null;
    this.pendingPearls = 0;
    this.dirtySave = false;
    this.uiTickTimer = 0;
    this.aquarium.syncFish(this.save);
    this.ui.showToast('Fresh tank started!');
    this.syncUI();
  }

  private getHudSnapshot(): HudSnapshot {
    const diveStats = this.dive.getLiveStats();
    const now = Date.now();
    const level = this.save.level;
    const maxStamina = getMaxStamina(this.save.upgrades.stamina);
    const rodRank = getRodRank(level);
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
      hungryFishCount: this.save.tankFish.filter((f) => f.hunger < 35).length,
      discoveredCount: Object.keys(this.save.discoveries).length,
      totalSpecies: SPECIES.length,
      muted: this.save.muted,
      pearlRatePerMin: calculateTankPearlRate(this.save),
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
      skillCap: 75,
      skillRankName: 'Apprentice',
      effectiveSkill: this.save.anglerSkill,
      titleName: null,
      dailyClaimable: false,
      derbyActive: this.save.derby.active,
      diveShieldCharges: diveStats.shieldCharges,
      diveShieldMax: diveStats.shieldMax,
      tugCooldown: diveStats.tugCooldown,
      tugMaxCooldown: diveStats.tugMaxCooldown,
      tugUnlocked: diveStats.tugUnlocked,
      steadyCooldown: diveStats.steadyCooldown,
      steadyMaxCooldown: diveStats.steadyMaxCooldown,
      steadyActiveSec: diveStats.steadyActiveSec,
      steadyUnlocked: diveStats.steadyUnlocked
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
      this.aquarium.update(dt, this.save);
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
      this.syncUI();
    }

    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    persistSave(this.save);
  }
}
