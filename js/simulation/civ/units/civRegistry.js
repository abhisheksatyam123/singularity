/**
 * Persistent non-enumerable unit & building registry index for O(1) lookups.
 *
 * Pure simulation module: zero DOM, zero `performance.now`, zero renderer/UI imports.
 * Never serialized: attached as non-enumerable `state._civRegistry` and auto-synced
 * deterministically whenever `civUnits`/`civBuildings` references, lengths, first/last
 * IDs, or the explicit `dirty` flag change. Warm reads perform zero allocations.
 */

const EMPTY_LIST = Object.freeze([]);

function createRegistry() {
  return {
    byId: new Map(),
    byFaction: new Map(),
    byKind: new Map(),
    buildingsById: new Map(),
    buildingsByFaction: new Map(),
    dirty: true,
    unitCount: -1,
    buildingCount: -1,
    tick: 0,
    _firstUnitId: undefined,
    _lastUnitId: undefined,
    _firstBuildingId: undefined,
    _lastBuildingId: undefined,
    _unitsRef: null,
    _buildingsRef: null,
    _listPool: [],
  };
}

function recycleListMap(map, pool) {
  for (const list of map.values()) {
    list.length = 0;
    pool.push(list);
  }
  map.clear();
}

function pushListMap(map, key, item, pool) {
  let list = map.get(key);
  if (!list) {
    list = pool.length > 0 ? pool.pop() : [];
    map.set(key, list);
  }
  list.push(item);
}

function indexUnit(reg, u) {
  if (!reg.byId.has(u.id)) reg.byId.set(u.id, u); // first match, even in imported saves
  pushListMap(reg.byFaction, u.factionId, u, reg._listPool);
  pushListMap(reg.byKind, u.typeId, u, reg._listPool);
}

/** Called immediately after spawning. Never revive a dirty registry or skip an earlier list edit. */
export function noteUnitSpawn(state, unit) {
  const reg = state._civRegistry, units = state.civUnits;
  if (!reg || reg.dirty || reg._unitsRef !== units || reg.unitCount !== units.length - 1) return;
  const n = reg.unitCount;
  if (n && (units[0]?.id !== reg._firstUnitId || units[n - 1]?.id !== reg._lastUnitId)) return;
  indexUnit(reg, unit);
  if (!n) reg._firstUnitId = unit.id;
  reg._lastUnitId = unit.id;
  reg.unitCount++;
  reg.tick = Number.isFinite(state.tick) ? state.tick : 0;
}

function rebuildRegistry(reg, state, units, buildings, uLen, bLen, firstU, lastU, firstB, lastB) {
  const pool = reg._listPool;
  reg.byId.clear();
  recycleListMap(reg.byFaction, pool);
  recycleListMap(reg.byKind, pool);
  reg.buildingsById.clear();
  recycleListMap(reg.buildingsByFaction, pool);

  for (let i = 0; i < uLen; i++) {
    const u = units[i];
    if (!u) continue;
    indexUnit(reg, u);
  }

  for (let i = 0; i < bLen; i++) {
    const b = buildings[i];
    if (!b) continue;
    // First-match wins in buildingsById to match linear-scan semantics of getCivBuilding.
    if (!reg.buildingsById.has(b.id)) reg.buildingsById.set(b.id, b);
    pushListMap(reg.buildingsByFaction, b.factionId, b, pool);
  }

  reg.unitCount = uLen;
  reg.buildingCount = bLen;
  reg.tick = Number.isFinite(state.tick) ? state.tick : 0;
  reg._firstUnitId = firstU;
  reg._lastUnitId = lastU;
  reg._firstBuildingId = firstB;
  reg._lastBuildingId = lastB;
  reg._unitsRef = units;
  reg._buildingsRef = buildings;
  reg.dirty = false;
}

/**
 * Mark `state._civRegistry` dirty so the next read rebuilds all index maps.
 * Safe no-op when `state` has no registry attached yet.
 * @param {object} state
 */
export function invalidateCivRegistry(state) {
  const reg = state?._civRegistry;
  if (reg && typeof reg === 'object') {
    reg.dirty = true;
  }
}

/**
 * Retrieve (and lazily attach / auto-sync) the persistent non-enumerable `state._civRegistry`.
 * Zero allocations on warm read when `civUnits`/`civBuildings` fingerprint is unchanged.
 * @param {object} state
 * @returns {object|null}
 */
export function getCivRegistry(state) {
  if (!state || typeof state !== 'object') return null;

  let reg = state._civRegistry;
  if (!reg || typeof reg !== 'object') {
    reg = createRegistry();
    Object.defineProperty(state, '_civRegistry', {
      value: reg,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }

  const units = Array.isArray(state.civUnits) ? state.civUnits : EMPTY_LIST;
  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : EMPTY_LIST;
  const uLen = units.length;
  const bLen = buildings.length;
  const firstU = uLen > 0 ? (units[0] ? units[0].id : undefined) : undefined;
  const lastU = uLen > 0 ? (units[uLen - 1] ? units[uLen - 1].id : undefined) : undefined;
  const firstB = bLen > 0 ? (buildings[0] ? buildings[0].id : undefined) : undefined;
  const lastB = bLen > 0 ? (buildings[bLen - 1] ? buildings[bLen - 1].id : undefined) : undefined;

  if (
    !reg.dirty &&
    reg._unitsRef === units &&
    reg._buildingsRef === buildings &&
    reg.unitCount === uLen &&
    reg.buildingCount === bLen &&
    reg._firstUnitId === firstU &&
    reg._lastUnitId === lastU &&
    reg._firstBuildingId === firstB &&
    reg._lastBuildingId === lastB
  ) {
    return reg;
  }

  rebuildRegistry(reg, state, units, buildings, uLen, bLen, firstU, lastU, firstB, lastB);
  return reg;
}

/**
 * O(1) unit lookup by ID via `state._civRegistry`.
 * @param {object} state
 * @param {number|string} id
 * @returns {object|null}
 */
export function getUnitByIdFast(state, id) {
  const reg = getCivRegistry(state);
  if (!reg) return null;
  return reg.byId.get(id) ?? null;
}

/**
 * O(1) faction unit list lookup via `state._civRegistry`.
 * Zero allocations; returns a shared frozen empty array when the faction has no units.
 * @param {object} state
 * @param {number|string} factionId
 * @returns {object[]}
 */
export function getUnitsByFactionFast(state, factionId) {
  const reg = getCivRegistry(state);
  if (!reg) return EMPTY_LIST;
  return reg.byFaction.get(factionId) || EMPTY_LIST;
}

/**
 * O(1) unit-type list lookup via `state._civRegistry`.
 * Zero allocations; returns a shared frozen empty array when no units match.
 * @param {object} state
 * @param {string} typeId
 * @returns {object[]}
 */
export function getUnitsByKindFast(state, typeId) {
  const reg = getCivRegistry(state);
  if (!reg) return EMPTY_LIST;
  return reg.byKind.get(typeId) || EMPTY_LIST;
}

/**
 * O(1) building lookup by ID via `state._civRegistry`.
 * @param {object} state
 * @param {number|string} id
 * @returns {object|null}
 */
export function getBuildingByIdFast(state, id) {
  const reg = getCivRegistry(state);
  if (!reg) return null;
  return reg.buildingsById.get(id) ?? null;
}

/**
 * O(1) faction building list lookup via `state._civRegistry`.
 * Zero allocations; returns a shared frozen empty array when the faction has no buildings.
 * @param {object} state
 * @param {number|string} factionId
 * @returns {object[]}
 */
export function getBuildingsByFactionFast(state, factionId) {
  const reg = getCivRegistry(state);
  if (!reg) return EMPTY_LIST;
  return reg.buildingsByFaction.get(factionId) || EMPTY_LIST;
}
