import {
  ABILITIES,
  DECOR_ITEMS,
  GEAR_TIER_META,
  MAX_PLAYER_LEVEL,
  RARITY_META,
  SPECIES,
  SPECIES_MAP,
  SUPPLIES,
  THEMES,
  UPGRADES,
  ZONES,
  ZONE_MAP,
  getIronLeaderCharges,
  getMaxLineDepth,
  getMaxStamina,
  getTankCapacity,
  getUpgradeCost,
  getUpgradeTier,
  getZoneSpecies
} from '../data/catalog';
import { getFishThumbnail } from '../render/fishRenderer';
import type {
  ActiveSheet,
  BobberId,
  DiveResult,
  FishInstance,
  HudSnapshot,
  LureId,
  SaveState,
  ShopTab,
  SupplyId,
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
  onEnterDerby: () => void;
  onClaimDerby: () => void;
  onEquipTitle: (id: string | null) => void;
  onRenameFish: (uid: string, nickname: string) => void;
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

export class GameUI {
  private root: HTMLElement;
  private actions: UIActions;
  private toastEl: HTMLElement | null = null;
  private toastTimer: number | null = null;

  private lastHudKey = '';
  private lastHud: HudSnapshot | null = null;
  private confirmReset = false;

  // Live aquarium DOM refs (updated without thrashing)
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

    if (this.tugBtnEl && this.tugSubEl) {
      if (!hud.tugUnlocked) {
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
  }

  render(
    save: SaveState,
    hud: HudSnapshot,
    activeSheet: ActiveSheet,
    shopTab: ShopTab,
    selectedFish: FishInstance | null,
    lastResult: DiveResult | null
  ): void {
    this.lastHud = hud;

    const hungerKey =
      activeSheet === 'roster'
        ? `${save.tankFish.map((f) => Math.round(f.hunger / 5)).join(',')}|${save.storedFish.map((f) => Math.round(f.hunger / 5)).join(',')}`
        : '';

    const key = JSON.stringify({
      m: hud.mode,
      p: hud.pearls,
      lv: hud.level,
      xp: hud.xp,
      b: hud.bait,
      f: hud.food,
      st: hud.stamina,
      sm: hud.maxStamina,
      fr: hud.forageCooldownSec <= 0,
      hfc: hud.hungryFishCount,
      tc: hud.tankCount,
      tcap: hud.tankCapacity,
      dc: hud.discoveredCount,
      mu: hud.muted,
      pp: hud.pendingPearls,
      sh: activeSheet,
      tab: shopTab,
      sf: selectedFish?.uid ?? null,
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
      hk: hungerKey,
      lr: lastResult
        ? `${lastResult.zoneId}:${lastResult.catches.length}:${lastResult.snapped}:${lastResult.xpGained}:${lastResult.leveledUpTo ?? 0}:${lastResult.shieldBlocksUsed}`
        : '',
      cr: this.confirmReset
    });

    if (key === this.lastHudKey) {
      if (hud.mode === 'aquarium') {
        this.updateLiveAquariumTimers(hud);
      }
      return;
    }
    this.lastHudKey = key;

    this.root.innerHTML = '';
    this.clearLiveRefs();

    if (hud.mode === 'dive') {
      this.renderDiveHUD(hud, save.divesCompleted === 0);
      return;
    }

    this.renderAquariumHUD(hud);

    // Side Quick Actions
    if (!activeSheet) {
      const fabWrap = document.createElement('div');
      fabWrap.className = 'aquarium-actions';
      if (hud.pendingPearls > 0) {
        const colBtn = document.createElement('button');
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
        const isHungry = selectedFish.hunger < 35;
        const pop = document.createElement('div');
        pop.className = 'fish-popover';
        pop.innerHTML = `
          <button class="fish-popover-close" aria-label="Close">×</button>
          <img src="${getFishThumbnail(sp, true)}" alt="${sp.name}" />
          <div>
            <div class="fish-popover-title">${sp.name}</div>
            <div class="fish-popover-meta">
              <span class="badge" style="color:${meta.color};background:${meta.bg};padding:1px 6px;">${meta.label}</span>
              · ${Math.round(sp.baseSize * selectedFish.sizeFactor * 0.6)}cm
            </div>
            <div class="fish-popover-meta${isHungry ? ' rate-dim' : ''}">
              +${sp.pearlRate}/min${isHungry ? ' · Hungry!' : ''}
            </div>
          </div>
        `;
        pop.querySelector('.fish-popover-close')?.addEventListener('click', () => {
          this.actions.onClearSelectedFish();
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
      this.renderSheet(save, activeSheet, shopTab, lastResult);
    }
  }

  private renderAquariumHUD(hud: HudSnapshot): void {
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
        <button class="icon-btn" id="btn-mute" aria-label="Toggle sound">
          ${hud.muted ? ICONS.soundOff : ICONS.soundOn}
        </button>
      </div>
      <div class="resource-row">
        <div class="res-pill" title="Pearls">
          <span class="pearl-dot res-pearl"></span>
          <span>${hud.pearls}</span>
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
        <button class="res-pill res-btn" id="btn-roster" title="Manage fish in tank">
          <span>🐟</span>
          <span>${hud.tankCount}/${hud.tankCapacity}</span>
          ${hud.hungryFishCount > 0 ? `<span class="res-hungry-dot" title="${hud.hungryFishCount} hungry"></span>` : ''}
        </button>
      </div>
    `;

    this.root.appendChild(top);
    this.staminaRegenEl = top.querySelector('#stamina-regen');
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
    lastResult: DiveResult | null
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
    const currentLine = getMaxLineDepth(save.upgrades.line);
    panel.appendChild(
      this.makeHeader(
        'Cast Your Line',
        `Each cast costs 1 🪱 Bait & 1 ⚡ Stamina · Line ${currentLine}m`
      )
    );
    const body = document.createElement('div');
    body.className = 'sheet-body';
    const discoveredCount = Object.keys(save.discoveries).length;

    const noBait = save.bait <= 0;
    const noStamina = save.stamina <= 0;

    for (const z of ZONES) {
      const unlocked = save.unlockedZones.includes(z.id);
      const levelLocked = save.anglerSkill < z.requiredSkill;
      const zSpecies = getZoneSpecies(z.id);
      const foundInZone = zSpecies.filter((s) => !!save.discoveries[s.id]).length;
      const canUnlock = !levelLocked && discoveredCount >= z.requiredSpecies && save.pearls >= z.unlockCost;
      const shortLine = currentLine < z.minLineDepth;

      const card = document.createElement('div');
      card.className = `zone-card${levelLocked ? ' zone-locked' : ''}`;
      card.style.background = `linear-gradient(135deg, ${z.topColor}cc, ${z.deepColor}f2)`;
      card.innerHTML = `
        <div class="card-col">
          <div class="card-title">
            <span>${z.name}</span>
            ${levelLocked ? `<span class="badge lock-badge">Skill ${z.requiredSkill}</span>` : ''}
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
        if (levelLocked) {
          btn.className = 'btn btn-ghost';
          btn.disabled = true;
          btn.textContent = `Skill ${z.requiredSkill} req`;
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
      } else if (levelLocked) {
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

  private makeCastAgainButton(save: SaveState, zoneId: ZoneId, primaryClass: string): HTMLButtonElement {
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
      btn.textContent = 'Cast Again';
      btn.addEventListener('click', () => this.actions.onStartDive(zoneId));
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

      const actions = document.createElement('div');
      actions.className = 'haul-actions';
      const tankBtn = document.createElement('button');
      tankBtn.className = 'btn btn-ghost';
      tankBtn.textContent = 'Back to Tank';
      tankBtn.addEventListener('click', () => this.actions.onOpenSheet(null));
      actions.appendChild(tankBtn);
      actions.appendChild(this.makeCastAgainButton(save, result.zoneId, 'btn-gold'));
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
    actions.appendChild(this.makeCastAgainButton(save, result.zoneId, 'btn-primary'));
    body.appendChild(actions);

    panel.appendChild(body);
  }

  private fillGuideSheet(panel: HTMLElement, save: SaveState): void {
    const discovered = Object.keys(save.discoveries).length;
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
      head.innerHTML = `<span style="color:${z.badgeColor}">${z.name}</span><span style="color:var(--text-muted);font-size:12px;">${found}/${list.length}</span>`;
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
    tabs.className = 'tabs tabs-4';
    const tabDefs: { id: ShopTab; label: string }[] = [
      { id: 'supplies', label: 'Supplies' },
      { id: 'upgrades', label: 'Gear' },
      { id: 'decor', label: 'Decor' },
      { id: 'themes', label: 'Themes' }
    ];
    tabDefs.forEach(({ id, label }) => {
      const btn = document.createElement('button');
      btn.className = `tab-btn${shopTab === id ? ' active' : ''}`;
      btn.textContent = label;
      btn.addEventListener('click', () => this.actions.onSetShopTab(id));
      tabs.appendChild(btn);
    });
    panel.appendChild(tabs);

    const body = document.createElement('div');
    body.className = 'sheet-body';

    if (shopTab === 'supplies') {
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
              <span>${d.name}</span>
              ${levelLocked ? `<span class="badge lock-badge">Lv ${d.requiredLevel}</span>` : ''}
            </div>
            <div class="card-desc">${d.description}</div>
          </div>
          <button class="btn ${owned ? (active ? 'btn-gold' : 'btn-ghost') : levelLocked ? 'btn-ghost' : 'btn-primary'}" ${!owned && (levelLocked || save.pearls < d.cost) ? 'disabled' : ''}>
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
              <span>${t.name}</span>
              ${levelLocked ? `<span class="badge lock-badge">Lv ${t.requiredLevel}</span>` : ''}
            </div>
            <div class="card-desc">${t.description}</div>
          </div>
          <button class="btn ${owned ? (active ? 'btn-gold' : 'btn-ghost') : levelLocked ? 'btn-ghost' : 'btn-primary'}" ${!owned && (levelLocked || save.pearls < t.cost) ? 'disabled' : ''}>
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

  private renderFishHungerRow(fish: FishInstance, pearlRate: number): string {
    const hunger = Math.max(0, Math.min(100, Math.round(fish.hunger)));
    const isHungry = hunger < 35;
    const fillColor = isHungry ? '#ff9f43' : hunger < 65 ? '#ffd466' : '#5ef0b2';
    return `
      <div class="card-desc${isHungry ? ' rate-dim' : ''}">
        <span class="${isHungry ? 'rate-striked' : ''}">+${pearlRate}/min pearls</span>
        ${isHungry ? `<span class="badge hungry-badge">Hungry!</span>` : ''}
      </div>
      <div class="hunger-bar-wrap" title="Hunger ${hunger}%">
        <div class="hunger-bar-fill" style="width:${hunger}%;background:${fillColor};"></div>
      </div>
    `;
  }

  private fillRosterSheet(panel: HTMLElement, save: SaveState): void {
    const cap = getTankCapacity(save.upgrades.capacity);
    panel.appendChild(
      this.makeHeader('My Fish', `${save.tankFish.length}/${cap} swimming · ${save.storedFish.length} in cove storage`)
    );
    const body = document.createElement('div');
    body.className = 'sheet-body';

    const tankLbl = document.createElement('div');
    tankLbl.className = 'section-label';
    tankLbl.textContent = 'Swimming in Aquarium';
    body.appendChild(tankLbl);

    for (const f of save.tankFish) {
      const sp = SPECIES_MAP[f.speciesId];
      if (!sp) continue;
      const meta = RARITY_META[sp.rarity];
      const canRelease = save.tankFish.length + save.storedFish.length > 1;
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = `
        <img src="${getFishThumbnail(sp, true)}" alt="${sp.name}" style="width:54px;height:40px;object-fit:contain;" />
        <div class="card-col">
          <div class="card-title">${sp.name} <span class="badge" style="color:${meta.color};background:${meta.bg};">${meta.label}</span></div>
          <div class="card-desc">${Math.round(sp.baseSize * f.sizeFactor * 0.6)}cm</div>
          ${this.renderFishHungerRow(f, sp.pearlRate)}
        </div>
        <div style="display:flex;flex-direction:column;gap:5px;">
          <button class="btn btn-ghost" data-act="store" style="padding:5px 10px;font-size:11px;">Store</button>
          <button class="btn btn-danger" data-act="sell" ${canRelease ? '' : 'disabled'} style="padding:5px 10px;font-size:11px;">+${sp.sellValue}</button>
        </div>
      `;
      card.querySelector('[data-act="store"]')?.addEventListener('click', () => this.actions.onMoveFishToStorage(f.uid));
      card.querySelector('[data-act="sell"]')?.addEventListener('click', () => this.actions.onReleaseFish(f.uid));
      body.appendChild(card);
    }

    if (save.storedFish.length > 0) {
      const storeLbl = document.createElement('div');
      storeLbl.className = 'section-label';
      storeLbl.textContent = 'Cove Storage';
      body.appendChild(storeLbl);

      const hasRoom = save.tankFish.length < cap;
      for (const f of save.storedFish) {
        const sp = SPECIES_MAP[f.speciesId];
        if (!sp) continue;
        const meta = RARITY_META[sp.rarity];
        const card = document.createElement('div');
        card.className = 'card';
        card.innerHTML = `
          <img src="${getFishThumbnail(sp, true)}" alt="${sp.name}" style="width:54px;height:40px;object-fit:contain;" />
          <div class="card-col">
            <div class="card-title">${sp.name} <span class="badge" style="color:${meta.color};background:${meta.bg};">${meta.label}</span></div>
            <div class="card-desc">${Math.round(sp.baseSize * f.sizeFactor * 0.6)}cm</div>
            ${this.renderFishHungerRow(f, sp.pearlRate)}
          </div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            <button class="btn btn-primary" data-act="add" ${hasRoom ? '' : 'disabled'} style="padding:5px 10px;font-size:11px;">Add</button>
            <button class="btn btn-danger" data-act="sell" style="padding:5px 10px;font-size:11px;">+${sp.sellValue}</button>
          </div>
        `;
        card.querySelector('[data-act="add"]')?.addEventListener('click', () => this.actions.onMoveFishToTank(f.uid));
        card.querySelector('[data-act="sell"]')?.addEventListener('click', () => this.actions.onReleaseFish(f.uid));
        body.appendChild(card);
      }
    }

    const resetBtn = document.createElement('button');
    resetBtn.className = 'btn btn-danger';
    resetBtn.style.marginTop = '10px';
    resetBtn.textContent = this.confirmReset ? 'Tap again to reset all progress' : 'Reset Tank & Progress';
    resetBtn.addEventListener('click', () => {
      if (!this.confirmReset) {
        this.confirmReset = true;
        if (this.lastHud) {
          this.render(save, this.lastHud, 'roster', 'supplies', null, null);
        }
      } else {
        this.confirmReset = false;
        this.actions.onResetSave();
      }
    });
    body.appendChild(resetBtn);

    panel.appendChild(body);
  }
}
