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
