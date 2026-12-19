import { audio } from '../audio';
import {
  DECOR_MAP,
  HUNGER_DRAIN_PER_SEC,
  HUNGRY_THRESHOLD,
  SPECIES_MAP,
  THEME_MAP,
  feedXpFor,
  getBondPearlMultiplier,
  getCollectionPearlMultiplier,
  getDecorPearlMultiplier,
  getPlayerLevelPearlBonus
} from '../data/catalog';
import type { DecorDef, DecorTapResult, FishInstance, SaveState } from '../types';
import { fishPearlBonus, type MorphId } from '../data/hatchery';
import { getMuseumTankBonusPct } from '../data/ocean';
import { getDyedSpecies } from '../data/customization';
import type { AccessoryId, DyeId } from '../data/customization';
import { drawFish } from './fishRenderer';

interface SwimFish {
  uid: string;
  speciesId: string;
  sizeFactor: number;
  morph?: MorphId;
  dyeId?: DyeId;
  accessoryId?: AccessoryId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  phase: number;
  happyTimer: number;
  pearlCooldown: number;
  hungerTimer: number;
  hunger: number;
  wanderTimer: number;
  targetX: number;
  targetY: number;
}

interface FoodFlake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  wobble: number;
  size: number;
  life: number;
}

interface PearlOrb {
  x: number;
  y: number;
  vy: number;
  bobPhase: number;
  value: number;
  radius: number;
  life: number;
  golden: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  kind: 'bubble' | 'sparkle' | 'heart' | 'ripple' | 'text';
  text?: string;
}

interface AmbientBubble {
  x: number;
  y: number;
  r: number;
  speed: number;
  wobble: number;
  alpha: number;
}

interface Plankton {
  x: number;
  y: number;
  r: number;
  speed: number;
  phase: number;
  alpha: number;
}

export interface AquariumCallbacks {
  onCollectPearl: (amount: number) => void;
  onSelectFish: (fish: FishInstance | null) => void;
  onPendingChanged: (pending: number) => void;
  onTryConsumeFood: () => boolean;
  onFishFed: (fishUid: string, xpGain: number) => void;
  /** Called when the player taps a decorative item placed in the tank. */
  onDecorTapped: (decorId: string) => DecorTapResult;
}

export class AquariumScene {
  private width = 390;
  private height = 844;
  private time = 0;
  private swimmers: SwimFish[] = [];
  private flakes: FoodFlake[] = [];
  private pearls: PearlOrb[] = [];
  private particles: Particle[] = [];
  private ambientBubbles: AmbientBubble[] = [];
  private plankton: Plankton[] = [];
  private selectedUid: string | null = null;
  private pointerDown = false;
  private pointerMoved = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private passiveTimer = 0;
  private bubbleSpawnTimer = 0;
  private initialized = false;
  private callbacks: AquariumCallbacks;

  constructor(callbacks: AquariumCallbacks) {
    this.callbacks = callbacks;
  }

  resize(width: number, height: number): void {
    const prevW = this.width || width;
    const prevH = this.height || height;
    this.width = Math.max(240, width);
    this.height = Math.max(360, height);

    if (!this.initialized) {
      this.seedAmbient();
      this.initialized = true;
    } else {
      const sx = this.width / prevW;
      const sy = this.height / prevH;
      for (const f of this.swimmers) {
        f.x = Math.min(this.width - 36, Math.max(36, f.x * sx));
        f.y = Math.min(this.sandY() - 36, Math.max(96, f.y * sy));
        f.targetX = Math.min(this.width - 40, Math.max(40, f.targetX * sx));
        f.targetY = Math.min(this.sandY() - 40, Math.max(96, f.targetY * sy));
      }
      for (const b of this.ambientBubbles) {
        b.x *= sx;
        b.y *= sy;
      }
      for (const p of this.plankton) {
        p.x *= sx;
        p.y *= sy;
      }
    }
  }

  private sandY(): number {
    return this.height * 0.81;
  }

  private topSafeY(): number {
    return Math.max(88, this.height * 0.12);
  }

  private seedAmbient(): void {
    this.ambientBubbles = [];
    for (let i = 0; i < 20; i++) {
      this.ambientBubbles.push({
        x: Math.random() * this.width,
        y: Math.random() * this.sandY(),
        r: 2 + Math.random() * 5,
        speed: 18 + Math.random() * 28,
        wobble: Math.random() * Math.PI * 2,
        alpha: 0.16 + Math.random() * 0.3
      });
    }
    this.plankton = [];
    for (let i = 0; i < 28; i++) {
      this.plankton.push({
        x: Math.random() * this.width,
        y: this.topSafeY() * 0.6 + Math.random() * (this.sandY() - this.topSafeY() * 0.4),
        r: 1 + Math.random() * 2.1,
        speed: 4 + Math.random() * 9,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.15 + Math.random() * 0.38
      });
    }
  }

  syncFish(save: SaveState): void {
    const existing = new Map(this.swimmers.map((s) => [s.uid, s]));
    const next: SwimFish[] = [];
    const usableH = Math.max(120, this.sandY() - this.topSafeY() - 40);

    for (const inst of save.tankFish) {
      const sp = SPECIES_MAP[inst.speciesId];
      if (!sp) continue;
      const found = existing.get(inst.uid);
      if (found) {
        found.sizeFactor = inst.sizeFactor;
        found.morph = inst.morph;
        found.dyeId = inst.dyeId;
        found.accessoryId = inst.accessoryId;
        found.hunger = Math.max(0, Math.min(100, inst.hunger));
        next.push(found);
      } else {
        const minY = this.topSafeY() + sp.depthPref[0] * usableH;
        const maxY = this.topSafeY() + sp.depthPref[1] * usableH;
        const x = 44 + Math.random() * Math.max(60, this.width - 88);
        const y = minY + Math.random() * Math.max(20, maxY - minY);
        const facing: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
        next.push({
          uid: inst.uid,
          speciesId: inst.speciesId,
          sizeFactor: inst.sizeFactor,
          morph: inst.morph,
          dyeId: inst.dyeId,
          accessoryId: inst.accessoryId,
          x,
          y,
          vx: facing * (20 + Math.random() * 20),
          vy: (Math.random() - 0.5) * 10,
          facing,
          phase: Math.random() * Math.PI * 2,
          happyTimer: 1.4,
          pearlCooldown: 6 + Math.random() * 8,
          hungerTimer: 0,
          hunger: Math.max(0, Math.min(100, inst.hunger)),
          wanderTimer: 1.2 + Math.random() * 2.4,
          targetX: 48 + Math.random() * Math.max(60, this.width - 96),
          targetY: minY + Math.random() * Math.max(20, maxY - minY)
        });
        this.spawnSparkles(x, y, sp.glowColor ?? '#9cf7ff', 6);
      }
    }
    this.swimmers = next;
    if (this.selectedUid && !save.tankFish.some((f) => f.uid === this.selectedUid)) {
      this.selectedUid = null;
      this.callbacks.onSelectFish(null);
    }
  }

  getPendingPearls(): number {
    let sum = 0;
    for (const p of this.pearls) sum += p.value;
    return sum;
  }

  collectAllPearls(): number {
    if (this.pearls.length === 0) return 0;
    let total = 0;
    for (const p of this.pearls) {
      total += p.value;
      this.spawnSparkles(p.x, p.y, p.golden ? '#ffe37a' : '#d6faff', 5);
      this.spawnText(p.x, p.y - 8, `+${p.value}`, p.golden ? '#ffe37a' : '#ffffff');
    }
    this.pearls = [];
    this.callbacks.onPendingChanged(0);
    this.callbacks.onCollectPearl(total);
    audio.playPearl(Math.min(5, Math.floor(total / 8)));
    return total;
  }

  dropFoodAt(x: number, y?: number): boolean {
    if (!this.callbacks.onTryConsumeFood()) return false;
    const dropX = Math.min(this.width - 28, Math.max(28, x));
    const dropY = Math.min(this.sandY() - 80, Math.max(this.topSafeY() - 10, y ?? this.topSafeY()));
    const count = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i++) {
      this.flakes.push({
        x: dropX + (Math.random() - 0.5) * 32,
        y: dropY + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 14,
        vy: 28 + Math.random() * 18,
        wobble: Math.random() * Math.PI * 2,
        size: 3.5 + Math.random() * 2.2,
        life: 14
      });
    }
    this.particles.push({
      x: dropX,
      y: dropY,
      vx: 0,
      vy: 0,
      size: 6,
      color: '#ffffff',
      alpha: 0.65,
      life: 0.45,
      maxLife: 0.45,
      kind: 'ripple'
    });
    audio.playFeed();
    return true;
  }

  celebrateNewFish(count: number): void {
    const cx = this.width * 0.5;
    const cy = this.height * 0.42;
    this.spawnSparkles(cx, cy, '#ffe780', Math.min(24, 8 + count * 4));
    for (let i = 0; i < Math.min(10, count * 3); i++) {
      this.particles.push({
        x: cx + (Math.random() - 0.5) * 120,
        y: cy + (Math.random() - 0.5) * 80,
        vx: (Math.random() - 0.5) * 20,
        vy: -30 - Math.random() * 35,
        size: 3 + Math.random() * 4,
        color: '#ffffff',
        alpha: 0.7,
        life: 1.4,
        maxLife: 1.4,
        kind: 'bubble'
      });
    }
  }

  handlePointerDown(x: number, y: number): void {
    this.pointerDown = true;
    this.pointerMoved = false;
    this.lastPointerX = x;
    this.lastPointerY = y;

    // Immediately collect any pearl under finger
    if (this.tryCollectPearlNear(x, y, 36)) return;
  }

  handlePointerMove(x: number, y: number): void {
    if (!this.pointerDown) return;
    if (Math.hypot(x - this.lastPointerX, y - this.lastPointerY) > 10) {
      this.pointerMoved = true;
    }
    this.lastPointerX = x;
    this.lastPointerY = y;
    // Smooth swipe-to-collect pearls
    this.tryCollectPearlNear(x, y, 42);
  }

  handlePointerUp(x: number, y: number, save: SaveState): void {
    const wasTap = this.pointerDown && !this.pointerMoved;
    this.pointerDown = false;
    if (!wasTap) return;

    // Check pearl tap first
    if (this.tryCollectPearlNear(x, y, 38)) return;

    // Check fish tap
    let hit: SwimFish | null = null;
    let bestDist = 42;
    for (const f of this.swimmers) {
      const sp = SPECIES_MAP[f.speciesId];
      if (!sp) continue;
      const d = Math.hypot(x - f.x, y - f.y);
      const rad = Math.max(30, sp.baseSize * f.sizeFactor * 1.35);
      if (d < rad && d < bestDist) {
        bestDist = d;
        hit = f;
      }
    }

    if (hit) {
      hit.happyTimer = 2.0;
      hit.vy -= 36;
      hit.vx += (Math.random() < 0.5 ? -1 : 1) * 28;
      this.selectedUid = hit.uid;
      this.spawnHeart(hit.x, hit.y - 22);
      this.spawnSparkles(hit.x, hit.y, SPECIES_MAP[hit.speciesId]?.glowColor ?? '#ffffff', 6);
      audio.playBubble(1.2);
      const inst = save.tankFish.find((i) => i.uid === hit!.uid) ?? null;
      this.callbacks.onSelectFish(inst);
      return;
    }

    // Interactive decor (after pearls and fish, before empty-tank feeding)
    if (this.tryTapDecor(x, y, save)) return;

    // Clear fish selection and drop cozy food flakes!
    if (this.selectedUid) {
      this.selectedUid = null;
      this.callbacks.onSelectFish(null);
    }
    if (y > this.topSafeY() - 24 && y < this.sandY()) {
      this.dropFoodAt(x, y);
    }
  }

  private tryTapDecor(x: number, y: number, save: SaveState): boolean {
    const sandTop = this.sandY();
    let best: DecorDef | null = null;
    let bestDist = Infinity;
    for (const id of save.activeDecor) {
      const d = DECOR_MAP[id];
      if (!d) continue;
      const fx = d.defaultX * this.width;
      const halfW = Math.max(30, 36 * d.scale);
      const top = sandTop - 105 * d.scale;
      if (Math.abs(x - fx) <= halfW && y >= top && y <= sandTop + 10) {
        const dist = Math.abs(x - fx);
        if (dist < bestDist) {
          bestDist = dist;
          best = d;
        }
      }
    }
    if (!best) return false;
    const res = this.callbacks.onDecorTapped(best.id);
    if (res && res.triggered) this.playDecorEffect(best, res);
    return true;
  }

  private playDecorEffect(d: DecorDef, res: DecorTapResult): void {
    const sandTop = this.sandY();
    const fx = d.defaultX * this.width;
    const midY = sandTop - 50 * d.scale;
    const glow = d.glowColor ?? d.primaryColor;
    const bubbles = (count: number, spread: number): void => {
      for (let i = 0; i < count; i++) {
        this.particles.push({
          x: fx + (Math.random() - 0.5) * spread,
          y: sandTop - 20 * d.scale - Math.random() * 30,
          vx: (Math.random() - 0.5) * 16,
          vy: -50 - Math.random() * 40,
          size: 2.5 + Math.random() * 4.5,
          color: '#e8ffff',
          alpha: 0.6,
          life: 1.6 + Math.random() * 1.0,
          maxLife: 2.6,
          kind: 'bubble'
        });
      }
    };
    if (res.effect === 'pearl') {
      const value = Math.max(1, Math.round(res.pearlValue ?? 4));
      this.spawnPearl(fx + 26, midY, value, value >= 20);
      this.spawnSparkles(fx, midY, '#fff3b0', 10);
      this.particles.push({
        x: fx,
        y: midY,
        vx: 0,
        vy: 0,
        size: 8,
        color: '#fff3b0',
        alpha: 0.7,
        life: 0.5,
        maxLife: 0.5,
        kind: 'ripple'
      });
      audio.playBubble(1.4);
    } else if (res.effect === 'bloom') {
      for (let i = 0; i < 4; i++) this.spawnHeart(fx + (Math.random() - 0.5) * 50, midY - Math.random() * 20);
      this.spawnSparkles(fx, midY, glow, 12);
      bubbles(6, 40);
      audio.playBubble(1.2);
    } else if (res.effect === 'tune') {
      bubbles(9, 36);
      for (let i = -1; i <= 1; i++) this.spawnText(fx + i * 20, midY - 20 + i * 9, '♪', '#fff4af');
    } else if (res.effect === 'bubbles') {
      bubbles(14, 30);
      this.spawnSparkles(fx, midY, '#e8ffff', 6);
      audio.playBubble(0.9);
    } else {
      this.spawnSparkles(fx, midY, glow, 8);
      bubbles(4, 30);
      audio.playBubble(1.1);
    }
    if (res.message) this.spawnText(fx, midY - 36 * d.scale, res.message, '#ffffff');
  }

  clearSelection(): void {
    this.selectedUid = null;
  }

  private tryCollectPearlNear(x: number, y: number, radius: number): boolean {
    let collected = 0;
    let lastX = x;
    let lastY = y;
    let anyGold = false;
    const keep: PearlOrb[] = [];
    for (const p of this.pearls) {
      if (Math.hypot(x - p.x, y - p.y) <= radius + p.radius) {
        collected += p.value;
        lastX = p.x;
        lastY = p.y;
        if (p.golden) anyGold = true;
        this.spawnSparkles(p.x, p.y, p.golden ? '#ffe37a' : '#e0faff', 6);
        this.spawnText(p.x, p.y - 10, `+${p.value}`, p.golden ? '#ffe37a' : '#ffffff');
      } else {
        keep.push(p);
      }
    }
    if (collected > 0) {
      this.pearls = keep;
      this.callbacks.onPendingChanged(this.getPendingPearls());
      this.callbacks.onCollectPearl(collected);
      audio.playPearl(anyGold ? 4 : Math.floor(Math.random() * 4));
      this.particles.push({
        x: lastX,
        y: lastY,
        vx: 0,
        vy: 0,
        size: 8,
        color: anyGold ? '#ffe37a' : '#e8ffff',
        alpha: 0.75,
        life: 0.4,
        maxLife: 0.4,
        kind: 'ripple'
      });
      return true;
    }
    return false;
  }

  update(dt: number, save: SaveState): void {
    this.time += dt;
    const sandTop = this.sandY();
    const topY = this.topSafeY();
    const usableH = Math.max(120, sandTop - topY - 40);
    const decorMult = getDecorPearlMultiplier(save.activeDecor);
    const levelMult = getPlayerLevelPearlBonus(save.level);
    // Live drops use the same multiplier stack as calculateTankPearlRate (decor, level, collection, museum).
    const collectionMult = getCollectionPearlMultiplier(save.discoveries);
    const museumMult = 1 + getMuseumTankBonusPct(save.museumClaimed) / 100;
    const pearlMult = decorMult * levelMult * collectionMult * museumMult;
    const fishMap = new Map<string, FishInstance>();
    for (const inst of save.tankFish) {
      fishMap.set(inst.uid, inst);
    }

    // Ambient bubbles
    for (const b of this.ambientBubbles) {
      b.y -= b.speed * dt;
      b.wobble += dt * 1.8;
      b.x += Math.sin(b.wobble) * 10 * dt;
      if (b.y < 12) {
        b.y = sandTop - 6;
        b.x = Math.random() * this.width;
      }
    }

    // Bubble vent decor emits extra cozy stream
    this.bubbleSpawnTimer -= dt;
    if (this.bubbleSpawnTimer <= 0) {
      this.bubbleSpawnTimer = 0.22;
      for (const id of save.activeDecor) {
        const d = DECOR_MAP[id];
        if (d && d.kind === 'thermal_vent') {
          this.particles.push({
            x: d.defaultX * this.width + 3 * d.scale + (Math.random() - 0.5) * 10,
            y: sandTop - 4 - 68 * d.scale,
            vx: (Math.random() - 0.5) * 10,
            vy: -30 - Math.random() * 24,
            size: 2 + Math.random() * 3.5,
            color: Math.random() < 0.5 ? '#ffb88c' : '#ffe6a8',
            alpha: 0.7,
            life: 2.2,
            maxLife: 2.2,
            kind: 'bubble'
          });
        }
        if (d && d.kind === 'volcano') {
          this.particles.push({
            x: d.defaultX * this.width + (Math.random() - 0.5) * 14,
            y: sandTop - 44 * d.scale,
            vx: (Math.random() - 0.5) * 12,
            vy: -45 - Math.random() * 28,
            size: 2.5 + Math.random() * 4.5,
            color: '#e8ffff',
            alpha: 0.55,
            life: 2.4,
            maxLife: 2.4,
            kind: 'bubble'
          });
        }
      }
    }

    // Drifting plankton
    for (const p of this.plankton) {
      p.phase += dt * 0.9;
      p.x += Math.sin(p.phase) * p.speed * dt;
      p.y += Math.cos(p.phase * 0.7) * p.speed * 0.4 * dt;
      if (p.x < 0) p.x = this.width;
      if (p.x > this.width) p.x = 0;
    }

    // Food flakes fall slowly
    for (let i = this.flakes.length - 1; i >= 0; i--) {
      const f = this.flakes[i];
      f.life -= dt;
      f.wobble += dt * 2.8;
      f.x += (f.vx + Math.sin(f.wobble) * 14) * dt;
      f.y += f.vy * dt;
      f.vx *= 0.98;
      if (f.y > sandTop - 4 || f.life <= 0) {
        this.flakes.splice(i, 1);
      }
    }

    // Passive pearl drop check
    this.passiveTimer += dt;
    if (this.passiveTimer >= 1) {
      this.passiveTimer = 0;
      // Keep pearl clutter cozy (max 14 orbs)
      if (this.pearls.length < 14 && this.swimmers.length > 0) {
        // Check each swimmer's cooldown
        for (const s of this.swimmers) {
          const inst = fishMap.get(s.uid);
          const hunger = inst ? inst.hunger : s.hunger;
          const isHungry = hunger < HUNGRY_THRESHOLD;
          // Hungry fish generate pearls at only 25% rate (0.5x cooldown speed * 0.5x value)
          s.pearlCooldown -= isHungry ? 0.5 : 1;
          if (s.pearlCooldown <= 0 && this.pearls.length < 14) {
            const sp = SPECIES_MAP[s.speciesId];
            if (sp) {
              const hungerValMult = isHungry ? 0.5 : 1;
              const bondMult = inst ? getBondPearlMultiplier(inst) * fishPearlBonus(save, inst) : 1;
              const val = Math.max(
                isHungry ? 1 : 2,
                Math.round(sp.pearlRate * 0.55 * pearlMult * hungerValMult * bondMult)
              );
              this.spawnPearl(s.x, s.y + 8, val, sp.rarity === 'rare' || sp.rarity === 'mythic');
              s.pearlCooldown = 26 + Math.random() * 14;
            }
          }
        }
      }
    }

    // Swimmer AI
    for (const s of this.swimmers) {
      const sp = SPECIES_MAP[s.speciesId];
      if (!sp) continue;

      const inst = fishMap.get(s.uid);
      if (inst) {
        inst.hunger = Math.max(0, inst.hunger - HUNGER_DRAIN_PER_SEC * dt);
        s.hunger = inst.hunger;
      } else {
        s.hunger = Math.max(0, s.hunger - HUNGER_DRAIN_PER_SEC * dt);
      }
      const isHungry = s.hunger < HUNGRY_THRESHOLD;

      s.happyTimer = Math.max(0, s.happyTimer - dt);
      s.hungerTimer = Math.max(0, s.hungerTimer - dt);

      // Seek nearest food flake if any
      let targetX = s.targetX;
      let targetY = s.targetY;
      let seekingFood = false;
      let foodIdx = -1;
      if (this.flakes.length > 0) {
        let best = isHungry ? 280 : 240;
        for (let i = 0; i < this.flakes.length; i++) {
          const fl = this.flakes[i];
          const d = Math.hypot(fl.x - s.x, fl.y - s.y);
          if (d < best) {
            best = d;
            foodIdx = i;
            targetX = fl.x;
            targetY = fl.y;
            seekingFood = true;
          }
        }
      }

      if (!seekingFood) {
        s.wanderTimer -= dt;
        const distToTarget = Math.hypot(s.targetX - s.x, s.targetY - s.y);
        if (s.wanderTimer <= 0 || distToTarget < 28) {
          const minY = topY + sp.depthPref[0] * usableH;
          const maxY = topY + sp.depthPref[1] * usableH;
          s.targetX = 46 + Math.random() * Math.max(60, this.width - 92);
          s.targetY = minY + Math.random() * Math.max(20, maxY - minY);
          s.wanderTimer = 2.6 + Math.random() * 3.8;
        }
      }

      // Gentle steering (hungry fish move slightly slower)
      const dx = targetX - s.x;
      const dy = targetY - s.y;
      const dist = Math.hypot(dx, dy) || 1;
      const speedMult = isHungry ? 0.72 : 1;
      const maxSpeed = (seekingFood ? 88 : 42) * sp.speed * speedMult;
      const desiredVx = (dx / dist) * maxSpeed;
      const desiredVy = (dy / dist) * maxSpeed * (seekingFood ? 1 : 0.65);

      const steer = seekingFood ? 5.2 : 1.9;
      s.vx += (desiredVx - s.vx) * Math.min(1, steer * dt);
      s.vy += (desiredVy - s.vy) * Math.min(1, steer * dt);

      // Soft separation between fish so they don't pile up
      for (const o of this.swimmers) {
        if (o.uid === s.uid) continue;
        const ox = s.x - o.x;
        const oy = s.y - o.y;
        const od = Math.hypot(ox, oy);
        if (od > 0 && od < 46) {
          const push = ((46 - od) / 46) * 28;
          s.vx += (ox / od) * push * dt;
          s.vy += (oy / od) * push * dt;
        }
      }

      s.x += s.vx * dt;
      s.y += s.vy * dt;

      // Soft tank bounds
      const padX = Math.max(30, sp.baseSize * s.sizeFactor);
      if (s.x < padX) {
        s.x = padX;
        s.vx = Math.abs(s.vx);
      } else if (s.x > this.width - padX) {
        s.x = this.width - padX;
        s.vx = -Math.abs(s.vx);
      }
      if (s.y < topY) {
        s.y = topY;
        s.vy = Math.abs(s.vy);
      } else if (s.y > sandTop - 26) {
        s.y = sandTop - 26;
        s.vy = -Math.abs(s.vy);
      }

      if (Math.abs(s.vx) > 6) {
        s.facing = s.vx >= 0 ? 1 : -1;
      }

      const speedNow = Math.hypot(s.vx, s.vy);
      s.phase += dt * (4.2 + speedNow * 0.09);

      // Eat flake
      if (seekingFood && foodIdx >= 0) {
        const fl = this.flakes[foodIdx];
        if (fl && Math.hypot(fl.x - s.x, fl.y - s.y) < sp.baseSize * s.sizeFactor * 0.95 + 8) {
          const wasHunger = inst ? inst.hunger : s.hunger;
          const feedXp = feedXpFor(wasHunger);
          const meaningfulMeal = feedXp > 0;
          this.flakes.splice(foodIdx, 1);
          const nextHunger = Math.min(100, wasHunger + 38);
          s.hunger = nextHunger;
          if (inst) {
            inst.hunger = nextHunger;
          }
          s.happyTimer = 2.0;
          this.spawnHeart(s.x, s.y - 20);
          this.spawnSparkles(s.x, s.y, '#ffe69e', 4);
          if (feedXp > 0) this.callbacks.onFishFed(s.uid, feedXp);
          audio.playEat();
          if (meaningfulMeal && s.hungerTimer <= 0 && this.pearls.length < 16) {
            const bondMult = inst ? getBondPearlMultiplier(inst) * fishPearlBonus(save, inst) : 1;
            const reward = Math.max(2, Math.round(sp.pearlRate * 0.45 * pearlMult * bondMult));
            this.spawnPearl(s.x, s.y + 4, reward, sp.rarity === 'mythic');
            s.hungerTimer = 12;
          }
        }
      }
    }

    // Pearls bob gently above sand
    for (let i = this.pearls.length - 1; i >= 0; i--) {
      const p = this.pearls[i];
      p.life += dt;
      p.bobPhase += dt * 2.4;
      p.y += p.vy * dt;
      p.vy *= 0.95;
      if (p.y > sandTop - 16) {
        p.y = sandTop - 16;
        p.vy = -6;
      }
      if (p.y < topY + 24) {
        p.y = topY + 24;
        p.vy = 10;
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (pt.kind === 'ripple') {
        pt.size += dt * 62;
        pt.alpha = (pt.life / pt.maxLife) * 0.6;
      } else if (pt.kind === 'bubble') {
        pt.x += Math.sin(this.time * 4 + i) * 14 * dt + pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.alpha = Math.min(0.65, pt.life / pt.maxLife);
      } else if (pt.kind === 'heart' || pt.kind === 'text') {
        pt.y += pt.vy * dt;
        pt.alpha = Math.min(1, (pt.life / pt.maxLife) * 1.4);
      } else {
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vx *= 0.94;
        pt.vy *= 0.94;
        pt.alpha = pt.life / pt.maxLife;
      }
    }
  }

  private spawnPearl(x: number, y: number, value: number, golden = false): void {
    this.pearls.push({
      x: Math.min(this.width - 32, Math.max(32, x)),
      y: Math.min(this.sandY() - 18, Math.max(this.topSafeY() + 20, y)),
      vy: 16 + Math.random() * 14,
      bobPhase: Math.random() * Math.PI * 2,
      value,
      radius: golden ? 13 : 11,
      life: 0,
      golden
    });
    this.callbacks.onPendingChanged(this.getPendingPearls());
  }

  private spawnSparkles(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 24 + Math.random() * 68;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 2.5 + Math.random() * 3.5,
        color,
        alpha: 1,
        life: 0.55 + Math.random() * 0.35,
        maxLife: 0.9,
        kind: 'sparkle'
      });
    }
  }

  private spawnHeart(x: number, y: number): void {
    this.particles.push({
      x: x + (Math.random() - 0.5) * 10,
      y,
      vx: 0,
      vy: -28,
      size: 11,
      color: '#ff8da8',
      alpha: 1,
      life: 1.05,
      maxLife: 1.05,
      kind: 'heart'
    });
  }

  private spawnText(x: number, y: number, text: string, color: string): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: -36,
      size: 14,
      color,
      alpha: 1,
      life: 0.95,
      maxLife: 0.95,
      kind: 'text',
      text
    });
  }

  render(ctx: CanvasRenderingContext2D, save: SaveState): void {
    const w = this.width;
    const h = this.height;
    const sandTop = this.sandY();
    const theme = THEME_MAP[save.activeTheme] ?? THEME_MAP.lagoon;

    // 1. Water gradient backdrop
    const wg = ctx.createLinearGradient(0, 0, 0, h);
    wg.addColorStop(0, theme.waterTop);
    wg.addColorStop(0.54, theme.waterMid);
    wg.addColorStop(1, theme.waterBottom);
    ctx.fillStyle = wg;
    ctx.fillRect(0, 0, w, h);

    // 2. Animated soft sunbeam shafts from water surface
    ctx.save();
    for (let i = 0; i < 4; i++) {
      const sway = Math.sin(this.time * 0.35 + i * 1.6) * 28;
      const topX = w * (0.14 + i * 0.25) + sway;
      const beamW = 52 + (i % 2) * 26;
      const g = ctx.createLinearGradient(topX, 0, topX + 35, sandTop);
      g.addColorStop(0, theme.rayColor);
      g.addColorStop(0.8, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(topX - beamW * 0.35, 0);
      ctx.lineTo(topX + beamW * 0.35, 0);
      ctx.lineTo(topX + beamW * 1.25 + 24, sandTop);
      ctx.lineTo(topX - beamW * 0.45 + 24, sandTop);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 3. Soft shimmering water surface band
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let x = 0; x <= w; x += 24) {
      const wy = 18 + Math.sin(x * 0.032 + this.time * 1.8) * 4 + Math.cos(x * 0.017 - this.time * 1.1) * 2.5;
      ctx.lineTo(x, wy);
    }
    ctx.lineTo(w, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 4. Distant soft reef silhouettes
    ctx.save();
    ctx.fillStyle = 'rgba(6, 36, 56, 0.22)';
    ctx.beginPath();
    ctx.moveTo(0, sandTop);
    ctx.quadraticCurveTo(w * 0.18, sandTop - 108, w * 0.36, sandTop - 44);
    ctx.quadraticCurveTo(w * 0.62, sandTop - 134, w * 0.84, sandTop - 52);
    ctx.quadraticCurveTo(w * 0.94, sandTop - 92, w, sandTop - 36);
    ctx.lineTo(w, sandTop + 10);
    ctx.lineTo(0, sandTop + 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 5. Drifting plankton motes
    ctx.save();
    for (const p of this.plankton) {
      ctx.fillStyle = `rgba(230, 255, 252, ${p.alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Active decor sorted by layer
    const activeDefs = save.activeDecor
      .map((id) => DECOR_MAP[id])
      .filter((d): d is DecorDef => !!d);

    // 6. Back decor
    for (const d of activeDefs) {
      if (d.layer === 'back') this.drawDecor(ctx, d, sandTop);
    }

    // 7. Ambient rising bubbles
    this.drawAmbientBubbles(ctx);

    // 8. Sandy curved bed
    const sg = ctx.createLinearGradient(0, sandTop - 12, 0, h);
    sg.addColorStop(0, theme.sandTop);
    sg.addColorStop(1, theme.sandBottom);
    ctx.save();
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(0, sandTop + 8);
    ctx.bezierCurveTo(w * 0.28, sandTop - 18, w * 0.72, sandTop + 18, w, sandTop - 4);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Subtle light caustics dappled onto sand
    ctx.fillStyle = 'rgba(255, 255, 240, 0.16)';
    for (let i = 0; i < 6; i++) {
      const cx = (w * (0.1 + i * 0.17) + Math.sin(this.time * 0.8 + i * 2) * 14) % w;
      ctx.beginPath();
      ctx.ellipse(cx, sandTop + 16 + (i % 2) * 16, 26, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft pebbles
    ctx.fillStyle = 'rgba(70, 52, 34, 0.18)';
    for (let i = 0; i < 9; i++) {
      const px = w * (0.06 + (i * 0.113) % 0.9);
      const py = sandTop + 26 + ((i * 29) % 44);
      ctx.beginPath();
      ctx.ellipse(px, py, 6 + (i % 4) * 2.4, 3 + (i % 3) * 1.1, 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 9. Mid decor
    for (const d of activeDefs) {
      if (d.layer === 'mid') this.drawDecor(ctx, d, sandTop);
    }

    // 10. Food flakes
    for (const fl of this.flakes) {
      ctx.save();
      ctx.translate(fl.x, fl.y);
      ctx.rotate(Math.sin(fl.wobble) * 0.5);
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.ellipse(0, 0, fl.size * 1.2, fl.size * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff9f68';
      ctx.beginPath();
      ctx.ellipse(1, 0.5, fl.size * 0.6, fl.size * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 11. Fish swimmers (depth-sorted subtly by y)
    const sortedFish = [...this.swimmers].sort((a, b) => a.y - b.y);
    for (const s of sortedFish) {
      const sp = SPECIES_MAP[s.speciesId];
      if (!sp) continue;
      const tilt = Math.max(-0.35, Math.min(0.35, (s.vy / 110) * 0.45));
      const isSelected = s.uid === this.selectedUid;
      if (s.morph && s.morph !== 'normal') {
        const r = sp.baseSize * s.sizeFactor * 1.6;
        const phase = this.time * 2 + s.phase;
        const halo = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
        halo.addColorStop(0, 'white');
        halo.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.save();
        ctx.globalAlpha = .32 + .12 * Math.sin(phase);
        ctx.fillStyle = halo;
        ctx.fillRect(s.x - r, s.y - r, r * 2, r * 2);
        if (s.morph === 'prismatic') {
          ctx.globalAlpha = .85;
          ctx.fillStyle = '#fff5be';
          for (let i = 0; i < 5; i++) {
            const angle = phase + i * Math.PI * .4;
            const x = s.x + Math.cos(angle) * r * .8;
            const y = s.y + Math.sin(angle) * r * .55;
            ctx.fillRect(x - 2, y, 5, 1);
            ctx.fillRect(x, y - 2, 1, 5);
          }
        }
        ctx.restore();
      }
      drawFish(ctx, getDyedSpecies(sp, s.dyeId, s.morph), {
        x: s.x,
        y: s.y,
        scale: s.sizeFactor,
        accessoryId: s.accessoryId,
        facing: s.facing,
        tilt,
        phase: s.phase,
        happy: Math.min(1, s.happyTimer * 0.8),
        glowBoost: isSelected ? 0.65 : 0,
        shadow: s.y > sandTop - 95
      });
      if (isSelected) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(s.x, s.y, sp.baseSize * s.sizeFactor * 1.48, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (s.hunger < 30) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 4.5 + s.phase);
        const ix = s.x;
        const iy =
          s.y - sp.baseSize * s.sizeFactor * 1.18 - 10 + Math.sin(this.time * 3 + s.phase) * 2.2;
        ctx.save();
        ctx.fillStyle = `rgba(255, 179, 71, ${0.18 + pulse * 0.2})`;
        ctx.beginPath();
        ctx.arc(ix, iy, 8.5 + pulse * 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(30, 22, 16, 0.72)';
        ctx.strokeStyle = `rgba(255, 198, 92, ${0.72 + pulse * 0.28})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(ix, iy, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.ellipse(ix, iy, 3, 1.9, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff9f68';
        ctx.beginPath();
        ctx.arc(ix + 1, iy + 0.5, 1.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 12. Collectible pearl orbs
    for (const p of this.pearls) {
      const by = p.y + Math.sin(p.bobPhase) * 4;
      ctx.save();
      const pulse = 1 + Math.sin(p.bobPhase * 1.6) * 0.08;
      // Soft halo
      const hg = ctx.createRadialGradient(p.x, by, 2, p.x, by, p.radius * 2.2 * pulse);
      hg.addColorStop(0, p.golden ? 'rgba(255, 224, 115, 0.7)' : 'rgba(218, 252, 255, 0.65)');
      hg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(p.x, by, p.radius * 2.2 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Pearl sphere
      const pg = ctx.createRadialGradient(
        p.x - p.radius * 0.3,
        by - p.radius * 0.32,
        1,
        p.x,
        by,
        p.radius
      );
      if (p.golden) {
        pg.addColorStop(0, '#fffce0');
        pg.addColorStop(0.55, '#ffd466');
        pg.addColorStop(1, '#d98a2b');
      } else {
        pg.addColorStop(0, '#ffffff');
        pg.addColorStop(0.6, '#d9f5ff');
        pg.addColorStop(1, '#79bfd4');
      }
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(p.x, by, p.radius * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Glint
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x - p.radius * 0.32, by - p.radius * 0.32, p.radius * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 13. Front decor
    for (const d of activeDefs) {
      if (d.layer === 'front') this.drawDecor(ctx, d, sandTop);
    }

    // 14. Effects & particles
    this.drawParticles(ctx);

    // 15. Subtle glass vignette for cozy depth
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.35, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(4, 22, 36, 0.26)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }

  private drawDecor(ctx: CanvasRenderingContext2D, d: DecorDef, sandTop: number): void {
    const x = d.defaultX * this.width;
    const y = sandTop + (d.layer === 'front' ? 14 : d.layer === 'mid' ? 4 : -4);
    const s = d.scale;
    const sway = Math.sin(this.time * 1.45 + d.defaultX * 8) * 10;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);

    if (d.glowColor) {
      const gg = ctx.createRadialGradient(0, -34, 4, 0, -34, 72);
      gg.addColorStop(0, d.glowColor);
      gg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save();
      ctx.globalAlpha = 0.24 + Math.sin(this.time * 1.8) * 0.06;
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(0, -34, 72, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    switch (d.kind) {
      case 'shell': {
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.moveTo(-14, -43);
        ctx.lineTo(43, -3);
        ctx.lineTo(-6, 0);
        ctx.ellipse(-6, -22, 23, 22, 0, Math.PI / 2, Math.PI * 1.5);
        ctx.fill();
        ctx.strokeStyle = d.secondaryColor;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let t = 0; t <= 13; t += .12) {
          ctx.lineTo(-6 + Math.cos(t) * t * 1.65, -22 + Math.sin(t) * t * 1.55);
        }
        ctx.stroke();
        break;
      }
      case 'carousel': {
        ctx.fillStyle = d.secondaryColor;
        ctx.fillRect(-3, -76, 6, 76);
        ctx.fillRect(-37, -6, 74, 7);
        for (let i = 0; i < 8; i++) {
          ctx.fillStyle = i % 2 ? d.primaryColor : d.secondaryColor;
          ctx.beginPath();
          ctx.moveTo(0, -90);
          ctx.lineTo(i * 11 - 44, -64);
          ctx.lineTo(i * 11 - 33, -64);
          ctx.fill();
        }
        for (const side of [-1, 1]) {
          ctx.save();
          ctx.translate(side * 28 * Math.cos(this.time), -34 + side * Math.sin(this.time * 3) * 6);
          ctx.scale(side, 1);
          ctx.strokeStyle = side > 0 ? '#70f4df' : '#ffc192';
          ctx.lineCap = 'round';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(10, -9);
          ctx.bezierCurveTo(-3, -22, -13, -8, -3, 1);
          ctx.bezierCurveTo(10, 11, -7, 20, -6, 10);
          ctx.stroke();
          ctx.fillStyle = '#213754';
          ctx.fillRect(0, -14, 3, 3);
          ctx.restore();
        }
        break;
      }
      case 'kelp': {
        for (let i = -1; i <= 1; i++) {
          const bx = i * 16;
          const h = i === 0 ? 155 : i < 0 ? 120 : 132;
          ctx.strokeStyle = i === 0 ? d.secondaryColor : d.primaryColor;
          ctx.lineWidth = 7;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(bx, 0);
          ctx.bezierCurveTo(bx + sway * 0.6, -h * 0.35, bx - sway * 0.8, -h * 0.7, bx + sway, -h);
          ctx.stroke();

          ctx.fillStyle = i === 0 ? d.secondaryColor : d.primaryColor;
          for (let j = 1; j <= 4; j++) {
            const t = j / 4.5;
            const lx = bx + Math.sin(t * 3 + this.time * 1.4) * 6;
            const ly = -h * t;
            ctx.beginPath();
            ctx.ellipse(lx + (j % 2 === 0 ? 9 : -9), ly, 10, 4.5, j % 2 === 0 ? -0.45 : 0.45, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        break;
      }
      case 'coral_fan': {
        ctx.strokeStyle = d.primaryColor;
        ctx.lineCap = 'round';
        for (let i = -2; i <= 2; i++) {
          ctx.lineWidth = 8 - Math.abs(i) * 1.1;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(i * 12 + sway * 0.25, -42, i * 21 + sway * 0.4, -76 + Math.abs(i) * 10);
          ctx.stroke();
        }
        ctx.fillStyle = d.secondaryColor;
        for (let i = -2; i <= 2; i++) {
          ctx.beginPath();
          ctx.arc(i * 21 + sway * 0.4, -76 + Math.abs(i) * 10, 5.5, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'brain_coral': {
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.ellipse(0, -14, 34, 24, 0, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = d.secondaryColor;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-20, -14);
        ctx.quadraticCurveTo(-12, -28, 0, -24);
        ctx.quadraticCurveTo(14, -20, 22, -12);
        ctx.moveTo(-12, -8);
        ctx.quadraticCurveTo(0, -18, 12, -8);
        ctx.stroke();
        break;
      }
      case 'driftwood': {
        ctx.strokeStyle = d.primaryColor;
        ctx.lineWidth = 22;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-58, 6);
        ctx.bezierCurveTo(-40, -68, 38, -74, 58, 6);
        ctx.stroke();
        ctx.strokeStyle = d.secondaryColor;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(-42, -10);
        ctx.bezierCurveTo(-24, -60, 26, -64, 42, -10);
        ctx.stroke();
        break;
      }
      case 'pearl_clam': {
        const open = 0.25 + Math.sin(this.time * 0.9) * 0.14;
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.ellipse(0, -8, 32, 14, 0, 0, Math.PI);
        ctx.fill();
        ctx.save();
        ctx.translate(0, -10);
        ctx.rotate(-open);
        ctx.fillStyle = '#b49ce8';
        ctx.beginPath();
        ctx.ellipse(0, -8, 32, 18, 0, Math.PI, 0);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = d.secondaryColor;
        ctx.beginPath();
        ctx.arc(0, -14, 9.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-3, -17, 3, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'anemone': {
        ctx.fillStyle = '#963c68';
        ctx.beginPath();
        ctx.ellipse(0, -4, 24, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        for (let i = -3; i <= 3; i++) {
          const tx = i * 7 + sway * 0.45;
          const ty = -42 - (3 - Math.abs(i)) * 6;
          ctx.strokeStyle = d.primaryColor;
          ctx.lineWidth = 6.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(i * 4.5, -6);
          ctx.quadraticCurveTo(i * 7 - sway * 0.2, -26, tx, ty);
          ctx.stroke();
          ctx.fillStyle = d.secondaryColor;
          ctx.beginPath();
          ctx.arc(tx, ty, 4.2, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'anchor': {
        ctx.save();
        ctx.rotate(-0.22);
        ctx.strokeStyle = d.primaryColor;
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.lineTo(0, -70);
        ctx.moveTo(-20, -56);
        ctx.lineTo(20, -56);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -24, 26, 0.25, Math.PI - 0.25);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -76, 8, 0, Math.PI * 2);
        ctx.stroke();
        // Cozy moss tuft
        ctx.fillStyle = d.secondaryColor;
        ctx.beginPath();
        ctx.ellipse(-16, -12, 10, 6, 0.2, 0, Math.PI * 2);
        ctx.ellipse(18, -56, 8, 5, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        break;
      }
      case 'volcano': {
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.moveTo(-36, 4);
        ctx.lineTo(-14, -46);
        ctx.lineTo(14, -46);
        ctx.lineTo(36, 4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = d.secondaryColor;
        ctx.beginPath();
        ctx.ellipse(0, -45, 13, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'lantern_post': {
        const lsw = Math.sin(this.time * 1.6 + d.defaultX * 5) * 0.09;
        // Wrought-brass curved post
        ctx.strokeStyle = d.primaryColor;
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, 2);
        ctx.bezierCurveTo(0, -50, -2, -92, 20, -104);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(20, -104);
        ctx.quadraticCurveTo(32, -108, 34, -96);
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.ellipse(0, 2, 14, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        // Hanging glass lantern
        ctx.save();
        ctx.translate(34, -96);
        ctx.rotate(lsw);
        ctx.strokeStyle = d.primaryColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 8);
        ctx.stroke();
        const lflick = 0.85 + Math.sin(this.time * 5 + d.defaultX * 9) * 0.1;
        const halo = ctx.createRadialGradient(0, 24, 2, 0, 24, 46);
        halo.addColorStop(0, 'rgba(255, 224, 140, 0.85)');
        halo.addColorStop(1, 'rgba(255, 200, 100, 0)');
        ctx.save();
        ctx.globalAlpha = lflick;
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 24, 46, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.moveTo(-8, 10);
        ctx.lineTo(0, 5);
        ctx.lineTo(8, 10);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 244, 200, 0.45)';
        ctx.beginPath();
        ctx.roundRect(-7, 10, 14, 22, 3);
        ctx.fill();
        ctx.strokeStyle = d.primaryColor;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = d.secondaryColor;
        ctx.beginPath();
        ctx.ellipse(0, 22, 4, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fffbe0';
        ctx.beginPath();
        ctx.arc(0, 22, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = d.primaryColor;
        ctx.fillRect(-8, 32, 16, 3);
        ctx.restore();
        break;
      }
      case 'thermal_vent': {
        const pulse = 0.5 + Math.sin(this.time * 2.4 + d.defaultX * 6) * 0.5;
        // Stacked obsidian chimney rocks
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.moveTo(-40, 4);
        ctx.lineTo(-30, -22);
        ctx.lineTo(-14, -30);
        ctx.lineTo(-12, -58);
        ctx.lineTo(-4, -70);
        ctx.lineTo(10, -66);
        ctx.lineTo(16, -40);
        ctx.lineTo(30, -24);
        ctx.lineTo(42, 4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.beginPath();
        ctx.moveTo(-30, -20);
        ctx.lineTo(-14, -30);
        ctx.lineTo(-12, -56);
        ctx.lineTo(-18, -34);
        ctx.closePath();
        ctx.fill();
        // Smaller side rock
        ctx.fillStyle = d.primaryColor;
        ctx.beginPath();
        ctx.moveTo(24, 4);
        ctx.lineTo(30, -20);
        ctx.lineTo(44, -26);
        ctx.lineTo(52, 4);
        ctx.closePath();
        ctx.fill();
        // Glowing magma fissures
        ctx.save();
        ctx.globalAlpha = 0.6 + pulse * 0.4;
        ctx.strokeStyle = d.secondaryColor;
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-6, -64);
        ctx.lineTo(-2, -48);
        ctx.lineTo(-8, -34);
        ctx.lineTo(0, -18);
        ctx.moveTo(-26, -14);
        ctx.lineTo(-18, -8);
        ctx.lineTo(-22, 0);
        ctx.moveTo(34, -10);
        ctx.lineTo(40, -2);
        ctx.stroke();
        ctx.restore();
        // Pulsing vent rim
        const rimG = ctx.createRadialGradient(3, -68, 1, 3, -68, 18 + pulse * 6);
        rimG.addColorStop(0, 'rgba(255, 220, 150, 0.9)');
        rimG.addColorStop(1, 'rgba(255, 110, 60, 0)');
        ctx.fillStyle = rimG;
        ctx.beginPath();
        ctx.arc(3, -68, 18 + pulse * 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pulse > 0.5 ? '#ff8a4c' : '#ff6f61';
        ctx.beginPath();
        ctx.ellipse(3, -68, 9, 3.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe6a8';
        ctx.beginPath();
        ctx.ellipse(3, -68.5, 4.5, 1.5, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'ruins': {
        ctx.fillStyle = d.primaryColor;
        ctx.fillRect(-34, -84, 18, 86);
        ctx.fillRect(16, -64, 18, 66);
        ctx.fillRect(-40, -92, 30, 10);
        ctx.fillStyle = d.secondaryColor;
        ctx.beginPath();
        ctx.ellipse(-25, -88, 12, 6, 0, 0, Math.PI * 2);
        ctx.ellipse(25, -62, 11, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'crystal': {
        const shards = [
          { x: -16, h: 52, w: 12, a: -0.22, c: d.secondaryColor },
          { x: 0, h: 78, w: 16, a: 0.04, c: d.primaryColor },
          { x: 18, h: 48, w: 11, a: 0.25, c: d.secondaryColor }
        ];
        for (const sh of shards) {
          ctx.save();
          ctx.translate(sh.x, 0);
          ctx.rotate(sh.a);
          ctx.fillStyle = sh.c;
          ctx.globalAlpha = 0.9;
          ctx.beginPath();
          ctx.moveTo(-sh.w, 0);
          ctx.lineTo(-sh.w * 0.5, -sh.h * 0.72);
          ctx.lineTo(0, -sh.h);
          ctx.lineTo(sh.w * 0.5, -sh.h * 0.72);
          ctx.lineTo(sh.w, 0);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.45)';
          ctx.beginPath();
          ctx.moveTo(-sh.w * 0.2, -6);
          ctx.lineTo(-sh.w * 0.2, -sh.h * 0.68);
          ctx.lineTo(0, -sh.h);
          ctx.lineTo(sh.w * 0.12, -sh.h * 0.65);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        break;
      }
      default:
        break;
    }

    ctx.restore();
  }

  private drawAmbientBubbles(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const b of this.ambientBubbles) {
      ctx.strokeStyle = `rgba(255,255,255,${b.alpha})`;
      ctx.fillStyle = `rgba(225,252,255,${b.alpha * 0.35})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = `rgba(255,255,255,${b.alpha * 0.9})`;
      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.32, b.y - b.r * 0.32, b.r * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const pt of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.alpha));
      if (pt.kind === 'bubble') {
        ctx.strokeStyle = pt.color;
        ctx.fillStyle = 'rgba(225,252,255,0.22)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (pt.kind === 'sparkle') {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.kind === 'ripple') {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (pt.kind === 'heart') {
        ctx.fillStyle = pt.color;
        const s = pt.size * 0.55;
        ctx.translate(pt.x, pt.y);
        ctx.beginPath();
        ctx.moveTo(0, s * 0.7);
        ctx.bezierCurveTo(-s * 1.4, -s * 0.4, -s * 0.6, -s * 1.4, 0, -s * 0.4);
        ctx.bezierCurveTo(s * 0.6, -s * 1.4, s * 1.4, -s * 0.4, 0, s * 0.7);
        ctx.fill();
      } else if (pt.kind === 'text' && pt.text) {
        ctx.font = '700 15px Fredoka, Nunito, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(6, 30, 48, 0.7)';
        ctx.strokeText(pt.text, pt.x, pt.y);
        ctx.fillStyle = pt.color;
        ctx.fillText(pt.text, pt.x, pt.y);
      }
      ctx.restore();
    }
  }
}
