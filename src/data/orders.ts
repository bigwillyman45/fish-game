import type { DiveResult, LureId, OrderKind, OrderSlot, SaveState, ZoneId } from '../types';
import {
  MAX_BAIT_STOCK,
  MAX_FOOD_STOCK,
  SPECIES_MAP,
  ZONE_MAP,
  getMaxLineDepth,
  getZoneSpecies
} from './catalog';
import { LURE_LIST, getEquippedBobberDef, hashString } from './fishing';

export const ORDER_SLOTS = 3;
export const ORDER_REROLL_COST = 15;
export const ORDER_KINDS: OrderKind[] = [
  'catch_species',
  'catch_rarity',
  'zone_haul',
  'reach_depth',
  'dive_pearls',
  'trigger_pool'
];

export function isOrderKind(v: unknown): v is OrderKind {
  return typeof v === 'string' && (ORDER_KINDS as string[]).includes(v);
}

function orderKey(order: Pick<OrderSlot, 'kind' | 'targetId'>): string {
  return order.kind + ':' + (order.targetId ?? '');
}

function getReachableZoneSpecies(zoneId: ZoneId, maxLine: number) {
  const zone = ZONE_MAP[zoneId];
  if (!zone || zone.maxDepthMeters <= 0) return [];
  const effectiveMaxDepth = Math.min(zone.maxDepthMeters, maxLine);
  const all = getZoneSpecies(zoneId);
  const withMargin = all.filter((s) => s.diveDepthMin * zone.maxDepthMeters <= effectiveMaxDepth - 2);
  if (withMargin.length > 0) return withMargin;
  return all.filter((s) => s.diveDepthMin * zone.maxDepthMeters <= effectiveMaxDepth);
}

function nextFreeOrderSeq(save: Pick<SaveState, 'orders' | 'orderSeq'>, extraSeen?: Set<string>): number {
  const seenIds = new Set(save.orders.map((o) => o.id));
  if (extraSeen) {
    for (const id of extraSeen) seenIds.add(id);
  }
  let seq = Number.isFinite(save.orderSeq) && save.orderSeq >= 0 ? Math.floor(save.orderSeq) : 0;
  while (seenIds.has('ord_' + seq)) seq += 1;
  return seq;
}

function mixHash(seed: string): number {
  let h = hashString(seed);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Deterministic Harbor Order generator. Uses avalanched independent hashes per
 * dimension so unlocked zone counts never couple with order kinds, and guarantees
 * every order is reachable with the save's unlocked zones and current line depth.
 */
export function generateOrder(
  save: Pick<SaveState, 'unlockedZones' | 'upgrades' | 'skillRank'>,
  seq: number,
  avoidKeys: Set<string> = new Set()
): OrderSlot {
  const unlocked = (save.unlockedZones ?? []).filter((z): z is ZoneId => Object.hasOwn(ZONE_MAP, z));
  const validZones: ZoneId[] = unlocked.length > 0 ? unlocked : ['shallow'];
  const maxLine = getMaxLineDepth(save.upgrades?.line ?? 0);
  const zonesWithReachable = validZones.filter((zid) => getReachableZoneSpecies(zid, maxLine).length > 0);
  const avgMult = validZones.reduce((sum, id) => sum + ZONE_MAP[id].pearlMultiplier, 0) / validZones.length;
  const globalMult = Math.min(4.5, avgMult);

  let lastCandidate: OrderSlot | null = null;
  for (let offset = 0; offset < 12; offset++) {
    const seedZone = mixHash(`${seq}:${offset}:zone`);
    const seedKind = mixHash(`${seq}:${offset}:kind`);
    const seedVal = mixHash(`${seq}:${offset}:val`);
    const seedBonus = mixHash(`${seq}:${offset}:bonus`);

    const rolledZoneId = validZones[seedZone % validZones.length];
    let zone = ZONE_MAP[rolledZoneId];
    let effectiveMaxDepth = Math.min(zone.maxDepthMeters, maxLine);

    let kind: OrderKind = ORDER_KINDS[seedKind % ORDER_KINDS.length];
    let title = '';
    let description = '';
    let targetId: string | undefined;
    let target = 1;
    let zoneBound = false;

    if (kind === 'catch_species') {
      const targetZoneId =
        getReachableZoneSpecies(zone.id, maxLine).length > 0
          ? zone.id
          : zonesWithReachable.length > 0
            ? zonesWithReachable[seedZone % zonesWithReachable.length]
            : null;
      if (!targetZoneId) {
        kind = 'dive_pearls';
      } else {
        zone = ZONE_MAP[targetZoneId];
        effectiveMaxDepth = Math.min(zone.maxDepthMeters, maxLine);
        const pool = getReachableZoneSpecies(zone.id, maxLine);
        const species = pool[seedVal % pool.length];
        targetId = species.id;
        target = 2 + (seedVal % 2);
        title = `Catch ${species.name}`;
        description = `Land ${target} ${species.name} on dives.`;
        zoneBound = true;
      }
    }

    if (kind === 'catch_rarity') {
      let rareReachable = false;
      let uncommonReachable = false;
      for (const uzId of zonesWithReachable) {
        for (const sp of getReachableZoneSpecies(uzId, maxLine)) {
          if (sp.rarity === 'rare') rareReachable = true;
          else if (sp.rarity === 'uncommon') uncommonReachable = true;
        }
      }
      if (rareReachable || uncommonReachable) {
        if (rareReachable && (!uncommonReachable || seedVal % 2 === 0)) {
          targetId = 'rare';
          target = 1 + (seedVal % 2);
          title = 'Rare Catch';
          description = `Land ${target} Rare or better fish on dives.`;
        } else {
          targetId = 'uncommon';
          target = 2 + (seedVal % 2);
          title = 'Uncommon Catch';
          description = `Land ${target} Uncommon or better fish on dives.`;
        }
      } else {
        kind = zonesWithReachable.length > 0 ? 'zone_haul' : 'dive_pearls';
      }
    }

    if (kind === 'zone_haul') {
      const targetZoneId =
        getReachableZoneSpecies(zone.id, maxLine).length > 0
          ? zone.id
          : zonesWithReachable.length > 0
            ? zonesWithReachable[seedZone % zonesWithReachable.length]
            : null;
      if (!targetZoneId) {
        kind = 'dive_pearls';
      } else {
        zone = ZONE_MAP[targetZoneId];
        effectiveMaxDepth = Math.min(zone.maxDepthMeters, maxLine);
        targetId = zone.id;
        target = 3 + (seedVal % 3);
        title = `${zone.name} Haul`;
        description = `Land ${target} fish in ${zone.name}.`;
        zoneBound = true;
      }
    }

    if (kind === 'reach_depth') {
      const rawTarget = Math.max(8, Math.round(effectiveMaxDepth * (0.68 + 0.14 * ((seedVal % 100) / 100))));
      target = Math.min(effectiveMaxDepth, rawTarget);
      targetId = zone.id;
      title = `${zone.name} Descent`;
      description = `Reach ${target}m deep in ${zone.name}.`;
      zoneBound = true;
    } else if (kind === 'dive_pearls') {
      target = Math.max(12, Math.round(14 * globalMult));
      title = 'Pearl Run';
      description = `Collect ${target} pearls on dives.`;
    } else if (kind === 'trigger_pool') {
      target = 1 + (seedVal % 2);
      title = 'Pool Hunter';
      description = `Trigger ${target} dive pool${target === 1 ? '' : 's'} on dives.`;
    }

    const mult = zoneBound ? zone.pearlMultiplier : globalMult;
    const rewardPearls = Math.max(10, Math.round((25 + (seedVal % 28)) * mult));
    const rewardXp = Math.max(10, Math.round((25 + (Math.floor(seedVal / 29) % 20)) * mult));

    let rewardBait: number | undefined;
    let rewardFood: number | undefined;
    let rewardLure: LureId | undefined;
    const bonusRoll = seedBonus % 3;
    if (bonusRoll === 0) {
      rewardBait = 1 + (Math.floor(seedBonus / 3) % 2);
    } else if (bonusRoll === 1) {
      rewardFood = 2;
    } else if (save.skillRank >= 1) {
      const unlockedLures = LURE_LIST.filter((l) => l.requiredRank <= save.skillRank);
      if (unlockedLures.length > 0) {
        rewardLure = unlockedLures[Math.floor(seedBonus / 3) % unlockedLures.length].id;
      }
    } else {
      rewardBait = 1 + (Math.floor(seedBonus / 3) % 2);
    }

    const candidate: OrderSlot = {
      id: 'ord_' + seq,
      kind,
      title,
      description,
      ...(targetId !== undefined ? { targetId } : {}),
      target,
      progress: 0,
      rewardPearls,
      rewardXp,
      ...(rewardBait !== undefined ? { rewardBait } : {}),
      ...(rewardFood !== undefined ? { rewardFood } : {}),
      ...(rewardLure !== undefined ? { rewardLure } : {})
    };
    lastCandidate = candidate;
    if (!avoidKeys.has(orderKey(candidate))) return candidate;
  }
  return lastCandidate as OrderSlot;
}

/** Fill empty Harbor Order slots, avoiding duplicate IDs and kind + target pairs. Returns true if changed. */
export function ensureOrders(save: SaveState): boolean {
  if (!Array.isArray(save.orders)) save.orders = [];
  if (!Number.isFinite(save.orderSeq) || save.orderSeq < 0) save.orderSeq = 0;
  let changed = false;
  const avoid = new Set(save.orders.map((o) => orderKey(o)));
  const seenIds = new Set(save.orders.map((o) => o.id));
  while (save.orders.length < ORDER_SLOTS) {
    const seq = nextFreeOrderSeq(save, seenIds);
    const order = generateOrder(save, seq, avoid);
    save.orderSeq = seq + 1;
    seenIds.add(order.id);
    save.orders.push(order);
    avoid.add(orderKey(order));
    changed = true;
  }
  return changed;
}

export function isOrderComplete(order: OrderSlot): boolean {
  return order.progress >= order.target;
}

export function countClaimableOrders(save: Pick<SaveState, 'orders'>): number {
  return (save.orders ?? []).filter(isOrderComplete).length;
}

/** Zones highlighted by incomplete orders (zone hauls, depth descents, species targets). */
export function getOrderHighlightZones(save: Pick<SaveState, 'orders'>): Set<ZoneId> {
  const zones = new Set<ZoneId>();
  for (const order of save.orders ?? []) {
    if (isOrderComplete(order)) continue;
    if (order.kind === 'zone_haul' || order.kind === 'reach_depth') {
      const id = order.targetId as ZoneId | undefined;
      if (id && Object.hasOwn(ZONE_MAP, id)) zones.add(id);
    } else if (order.kind === 'catch_species') {
      const zone = order.targetId ? SPECIES_MAP[order.targetId]?.zone : undefined;
      if (zone) zones.add(zone);
    }
  }
  return zones;
}

/** Apply a finished dive to incomplete orders. Returns the orders newly completed by it. */
export function updateOrdersFromDive(save: SaveState, result: DiveResult): OrderSlot[] {
  const completed: OrderSlot[] = [];
  if (result.snapped) return completed;
  for (const order of save.orders ?? []) {
    if (isOrderComplete(order)) continue;
    let delta = 0;
    switch (order.kind) {
      case 'catch_species':
        delta = result.catches.filter((c) => c.speciesId === order.targetId).length;
        break;
      case 'catch_rarity':
        delta = result.catches.filter((c) => {
          const rarity = SPECIES_MAP[c.speciesId]?.rarity;
          if (!rarity) return false;
          if (order.targetId === 'uncommon') return rarity === 'uncommon' || rarity === 'rare' || rarity === 'mythic';
          if (order.targetId === 'rare') return rarity === 'rare' || rarity === 'mythic';
          return rarity === order.targetId;
        }).length;
        break;
      case 'zone_haul':
        if (!result.endless && result.zoneId === order.targetId) delta = result.catches.length;
        break;
      case 'reach_depth':
        if (!result.endless && result.zoneId === order.targetId && result.maxDepth >= order.target) {
          delta = order.target - order.progress;
        }
        break;
      case 'dive_pearls':
        delta = Math.max(0, result.pearlsCollected + result.bonusPearls);
        break;
      case 'trigger_pool':
        delta = Math.max(0, result.poolsTriggered ?? 0);
        break;
      default:
        break;
    }
    if (delta > 0) {
      order.progress = Math.min(order.target, order.progress + delta);
      if (order.progress >= order.target) completed.push(order);
    }
  }
  return completed;
}

export function getOrderPearlPayout(
  save: Pick<SaveState, 'equippedBobber' | 'ownedBobbers'>,
  order: OrderSlot
): number {
  return Math.round(order.rewardPearls * getEquippedBobberDef(save).orderPearlMult);
}

/** Claim a completed order, pay its rewards and replace it with a fresh one. */
export function claimOrder(
  save: SaveState,
  orderId: string
): { order: OrderSlot; pearls: number; xp: number } | null {
  const idx = save.orders.findIndex((o) => o.id === orderId);
  if (idx < 0) return null;
  const order = save.orders[idx];
  if (!isOrderComplete(order)) return null;

  const pearls = getOrderPearlPayout(save, order);
  save.pearls += pearls;
  save.totalPearlsEarned += pearls;
  if (order.rewardBait) save.bait = Math.min(MAX_BAIT_STOCK, save.bait + order.rewardBait);
  if (order.rewardFood) save.food = Math.min(MAX_FOOD_STOCK, save.food + order.rewardFood);
  if (order.rewardLure) save.lures[order.rewardLure] = (save.lures[order.rewardLure] ?? 0) + 1;
  save.stats.ordersCompleted = (save.stats.ordersCompleted ?? 0) + 1;

  const avoidKeys = new Set<string>();
  for (let i = 0; i < save.orders.length; i++) {
    if (i === idx) continue;
    avoidKeys.add(orderKey(save.orders[i]));
  }
  avoidKeys.add(orderKey(order));
  const seq = nextFreeOrderSeq(save);
  save.orders[idx] = generateOrder(save, seq, avoidKeys);
  save.orderSeq = seq + 1;

  return { order, pearls, xp: order.rewardXp };
}

/** Reroll an incomplete order for pearls. Returns the replacement, or null if refused. */
export function rerollOrder(save: SaveState, orderId: string): OrderSlot | null {
  const idx = save.orders.findIndex((o) => o.id === orderId);
  if (idx < 0) return null;
  const old = save.orders[idx];
  if (isOrderComplete(old)) return null;
  if (save.pearls < ORDER_REROLL_COST) return null;
  save.pearls -= ORDER_REROLL_COST;

  const avoidKeys = new Set<string>();
  for (const o of save.orders) avoidKeys.add(orderKey(o));
  const seq = nextFreeOrderSeq(save);
  const next = generateOrder(save, seq, avoidKeys);
  save.orderSeq = seq + 1;
  save.orders[idx] = next;
  return next;
}
