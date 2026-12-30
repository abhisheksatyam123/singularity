/**
 * Imperial Storage Capacity & Deposit Clamping.
 *
 * Pure simulation module (zero DOM, zero renderer imports).
 * Each completed storage-capable building adds per-resource capacity to the faction's
 * imperial stockpile. Deposits clamp at capacity (surplus stays carried or in a recoverable basket),
 * forcing the player to build Storage Pits / Granaries / Depots to grow the empire.
 * Science and Compute are knowledge, uncapped by design.
 */

import { CIV_BUILDINGS, CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import { getCivFaction } from '../units/civUnits.js';

const UNCAPPED = new Set(['science', 'compute']);

/** Static per-resource capacity granted by each storage-capable building type. */
export const STORAGE_CAPACITY_BY_BUILDING = Object.freeze(
  Object.fromEntries(
    CIV_BUILDINGS
      .filter((b) => b.storageCapacity)
      .map((b) => [b.id, Object.freeze({ ...b.storageCapacity })]),
  ),
);

/** Compute a faction's total imperial per-resource storage capacity from completed buildings. */
export function getFactionStorageCapacity(state, factionId) {
  const caps = {};
  for (const b of state?.civBuildings || []) {
    if (!b || b.factionId !== factionId || !b.completed || b.hp <= 0) continue;
    const cap = STORAGE_CAPACITY_BY_BUILDING[b.typeId] || CIV_BUILDING_BY_ID[b.typeId]?.storageCapacity;
    if (!cap) continue;
    for (const [res, amt] of Object.entries(cap)) {
      caps[res] = (Number(caps[res]) || 0) + (Number(amt) || 0);
    }
  }
  return caps;
}

/** Whole stockpile slots still available, before reserving space for incoming baskets. */
export function getStorageRoom(state, factionId) {
  const room = getFactionStorageCapacity(state, factionId);
  const stock = getCivFaction(state, factionId)?.stockpile;
  for (const type of Object.keys(room)) {
    room[type] = Math.max(0, Math.floor(room[type] - (Number(stock?.[type]) || 0)));
  }
  for (const type of UNCAPPED) room[type] = Infinity;
  return room;
}

/** Capacity for one resource (Infinity for uncapped knowledge resources). */
export function getResourceCapacity(state, factionId, resourceType) {
  if (UNCAPPED.has(resourceType)) return Infinity;
  const caps = getFactionStorageCapacity(state, factionId);
  return Number(caps[resourceType]) || 0;
}

/**
 * Try to deposit gathered resources into the faction stockpile, clamped by storage capacity.
 * Returns the amount actually accepted (0..requested). Never drops already-stored goods.
 */
export function depositResources(state, factionId, resourceType, requested) {
  const req = Math.max(0, Math.floor(Number(requested) || 0));
  if (req <= 0) return 0;
  const faction = getCivFaction(state, factionId);
  if (!faction) return 0;
  if (!faction.stockpile || typeof faction.stockpile !== 'object') {
    faction.stockpile = { wood: 0, food: 0, stone: 0, gold: 0, iron: 0, oil: 0, science: 0, compute: 0 };
  }
  const cap = getResourceCapacity(state, factionId, resourceType);
  const current = Number(faction.stockpile[resourceType]) || 0;
  const room = Math.max(0, cap - current);
  const accepted = Math.min(req, room);
  if (accepted > 0) faction.stockpile[resourceType] = current + accepted;
  return accepted;
}

/** True when a resource cannot accept any more deposits (at/over capacity). */
export function isStorageFull(state, factionId, resourceType) {
  const cap = getResourceCapacity(state, factionId, resourceType);
  if (!Number.isFinite(cap)) return false;
  const faction = getCivFaction(state, factionId);
  return (Number(faction?.stockpile?.[resourceType]) || 0) >= cap;
}

/** Human-readable storage summary for the selected building / HUD (e.g. "Wood 120/500"). */
export function getFactionStorageSummary(state, factionId) {
  const caps = getFactionStorageCapacity(state, factionId);
  const faction = getCivFaction(state, factionId);
  const stock = faction?.stockpile || {};
  return Object.fromEntries(
    Object.keys(caps).map((res) => [res, { have: Number(stock[res]) || 0, cap: Number(caps[res]) || 0 }]),
  );
}

// --- Dynamic Integer-Percent Barter Curve (inspired by 0 A.D. Barter.js) ---

export const BARTER_BATCH_SIZE = 5;
export const BARTER_SPREAD_PCT = 10;
export const BARTER_STEP_PCT = 2;
export const BARTER_MIN_PCT = 40;
export const BARTER_MAX_PCT = 200;
const BARTER_RESOURCES = Object.freeze(['food', 'wood', 'stone', 'iron', 'oil', 'gold']);

/** Lazily initialize JSON-serializable integer-percent barter prices on `state.civBarterPrices`. */
export function getBarterPriceState(state) {
  if (!state || typeof state !== 'object') return {};
  if (!state.civBarterPrices || typeof state.civBarterPrices !== 'object') {
    state.civBarterPrices = { food: 100, wood: 100, stone: 100, iron: 100, oil: 100, gold: 100 };
  }
  return state.civBarterPrices;
}

/**
 * Quote a barter exchange using integer-percent supply/demand pricing.
 * Selling pushes a resource's price down (`-BARTER_STEP_PCT`); buying pushes it up (`+BARTER_STEP_PCT`).
 * @param {object} state
 * @param {string} sellRes
 * @param {string} buyRes
 * @param {number} [amount=BARTER_BATCH_SIZE]
 * @returns {{ ok: boolean, give: number, receive: number, sellPct: number, buyPct: number }}
 */
export function barterExchangeRate(state, sellRes, buyRes, amount = BARTER_BATCH_SIZE) {
  const give = Math.max(0, Math.floor(Number(amount) || 0));
  if (give <= 0 || !sellRes || !buyRes || sellRes === buyRes) {
    return { ok: false, give: 0, receive: 0, sellPct: 100, buyPct: 100 };
  }
  const prices = getBarterPriceState(state);
  const baseSell = Math.max(BARTER_MIN_PCT, Math.min(BARTER_MAX_PCT, Number(prices[sellRes]) || 100));
  const baseBuy = Math.max(BARTER_MIN_PCT, Math.min(BARTER_MAX_PCT, Number(prices[buyRes]) || 100));
  const sellPct = Math.max(10, baseSell - BARTER_SPREAD_PCT);
  const buyPct = Math.min(300, baseBuy + BARTER_SPREAD_PCT);
  const receive = Math.max(1, Math.floor((give * sellPct) / buyPct));
  return { ok: true, give, receive, sellPct, buyPct };
}

/**
 * Execute an atomic market barter trade with storage-capacity clamping and price drift.
 * Pure & deterministic.
 */
export function executeBarterTrade(state, factionId, sellRes, buyRes, amount = BARTER_BATCH_SIZE) {
  const quote = barterExchangeRate(state, sellRes, buyRes, amount);
  if (!quote.ok) return { ok: false, reason: 'invalid_trade' };
  const faction = getCivFaction(state, factionId);
  if (!faction) return { ok: false, reason: 'unknown_faction' };
  if (!faction.stockpile || typeof faction.stockpile !== 'object') {
    return { ok: false, reason: 'no_stockpile' };
  }
  const have = Number(faction.stockpile[sellRes]) || 0;
  if (have < quote.give) return { ok: false, reason: 'insufficient_resource', have, need: quote.give };
  const accepted = depositResources(state, factionId, buyRes, quote.receive);
  if (accepted <= 0) return { ok: false, reason: 'storage_full' };
  faction.stockpile[sellRes] = have - quote.give;

  const prices = getBarterPriceState(state);
  prices[sellRes] = Math.max(BARTER_MIN_PCT, (Number(prices[sellRes]) || 100) - BARTER_STEP_PCT);
  prices[buyRes] = Math.min(BARTER_MAX_PCT, (Number(prices[buyRes]) || 100) + BARTER_STEP_PCT);
  return { ok: true, give: quote.give, receive: accepted, sellPct: quote.sellPct, buyPct: quote.buyPct };
}

/** Gently drift barter prices 1% back toward 100 every `intervalTicks`. */
export function tickBarterPrices(state, intervalTicks = 120) {
  if (!state?.civBarterPrices) return false;
  const interval = Math.max(1, Number(intervalTicks) || 120);
  if ((Number(state.tick) || 0) % interval !== 0) return false;
  const prices = state.civBarterPrices;
  let changed = false;
  for (let i = 0; i < BARTER_RESOURCES.length; i++) {
    const res = BARTER_RESOURCES[i];
    const p = Number(prices[res]);
    if (!Number.isFinite(p) || p === 100) continue;
    prices[res] = p < 100 ? p + 1 : p - 1;
    changed = true;
  }
  return changed;
}
