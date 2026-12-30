/**
 * Pure deterministic numeric-enum modifier pipeline & promotion XP helpers.
 *
 * Inspired by 0 A.D. CCmpModifiersManager without XML or string-path lookups:
 *  - Numeric enums (`MOD_STAT`, `MOD_OP`, `MOD_STACK`) avoid string churn in hot paths.
 *  - Deterministic evaluation order: `(base + sum(ADD)) * prod(MULT)`, then last `OVERRIDE` if any.
 *  - Stacking modes (`STACK`, `REPLACE`, `MAX`) keyed by `(source, stat)`.
 *  - Plain JSON serialization helpers for save/reload and multiplayer determinism.
 *
 * Zero DOM, zero `performance.now`, zero renderer/UI imports.
 */

export const MOD_STAT = Object.freeze({
  ATTACK: 0,
  ARMOR: 1,
  SPEED: 2,
  RANGE: 3,
  MAX_HP: 4,
  GATHER_RATE: 5,
  VISION: 6,
  BUILD_RATE: 7,
});

export const MOD_OP = Object.freeze({
  ADD: 0,
  MULT: 1,
  OVERRIDE: 2,
});

export const MOD_STACK = Object.freeze({
  STACK: 0,
  REPLACE: 1,
  MAX: 2,
});

export const PROMOTION_TIERS = Object.freeze([
  Object.freeze({ rank: 0, label: 'Recruit', xp: 0, attackMult: 1.0, maxHpMult: 1.0, armorAdd: 0 }),
  Object.freeze({ rank: 1, label: 'Veteran', xp: 100, attackMult: 1.15, maxHpMult: 1.15, armorAdd: 1 }),
  Object.freeze({ rank: 2, label: 'Elite', xp: 300, attackMult: 1.3, maxHpMult: 1.3, armorAdd: 2 }),
  Object.freeze({ rank: 3, label: 'Champion', xp: 600, attackMult: 1.45, maxHpMult: 1.45, armorAdd: 3 }),
]);

const PROMOTION_SOURCE = 'promotion';

/**
 * Create a new empty modifier store.
 * @returns {{ nextId: number, entries: Array<object> }}
 */
export function createModifierStore() {
  return {
    nextId: 1,
    entries: [],
  };
}

/**
 * Add (or idempotently update by `id`) a modifier entry in `store`.
 * Supports `stack`: `MOD_STACK.STACK`, `MOD_STACK.REPLACE`, or `MOD_STACK.MAX` keyed by `(source, stat)`.
 *
 * @param {{ nextId: number, entries: Array<object> }} store
 * @param {{ id?: string|number, stat: number, op?: number, value: number, source?: string, stack?: number, expiresTick?: number|null }} mod
 * @returns {string|number|null} assigned/updated modifier id, or `null` on invalid input
 */
export function addModifier(store, mod) {
  if (!store || !Array.isArray(store.entries) || !mod || typeof mod !== 'object') return null;
  if (!Number.isInteger(mod.stat)) return null;
  const value = Number(mod.value);
  if (!Number.isFinite(value)) return null;

  const op = Number.isInteger(mod.op) ? mod.op : MOD_OP.ADD;
  const stack = Number.isInteger(mod.stack) ? mod.stack : MOD_STACK.STACK;
  const source = mod.source != null ? String(mod.source) : '';
  const expiresTick = Number.isFinite(mod.expiresTick) ? Number(mod.expiresTick) : null;
  const entries = store.entries;

  // Idempotent update when an explicit `id` already exists.
  if (mod.id != null) {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e && e.id === mod.id) {
        e.stat = mod.stat;
        e.op = op;
        e.value = value;
        e.source = source;
        e.stack = stack;
        e.expiresTick = expiresTick;
        return e.id;
      }
    }
  }

  if (stack === MOD_STACK.REPLACE) {
    let write = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e && e.source === source && e.stat === mod.stat) continue;
      entries[write++] = e;
    }
    entries.length = write;
  } else if (stack === MOD_STACK.MAX) {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e && e.source === source && e.stat === mod.stat) {
        if (value > e.value) {
          e.value = value;
          e.op = op;
          e.expiresTick = expiresTick;
        } else if (value === e.value) {
          if (expiresTick === null || (e.expiresTick !== null && expiresTick > e.expiresTick)) {
            e.expiresTick = expiresTick;
          }
        }
        return e.id;
      }
    }
  }

  const id = mod.id != null ? mod.id : store.nextId++;
  entries.push({
    id,
    stat: mod.stat,
    op,
    value,
    source,
    stack,
    expiresTick,
  });
  return id;
}

/**
 * Remove a modifier entry by its `id`.
 * @param {{ entries: Array<object> }} store
 * @param {string|number} id
 * @returns {boolean} true if an entry was removed
 */
export function removeModifier(store, id) {
  if (!store || !Array.isArray(store.entries) || id == null) return false;
  const entries = store.entries;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i] && entries[i].id === id) {
      entries.splice(i, 1);
      return true;
    }
  }
  return false;
}

/**
 * Remove all modifiers belonging to `source`.
 * @param {{ entries: Array<object> }} store
 * @param {string} source
 * @returns {number} number of removed entries
 */
export function removeModifiersBySource(store, source) {
  if (!store || !Array.isArray(store.entries)) return 0;
  const key = source != null ? String(source) : '';
  const entries = store.entries;
  let write = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e && e.source === key) continue;
    entries[write++] = e;
  }
  const removed = entries.length - write;
  entries.length = write;
  return removed;
}

/**
 * Prune all modifiers whose `expiresTick <= currentTick`.
 * @param {{ entries: Array<object> }} store
 * @param {number} currentTick
 * @returns {number} number of pruned entries
 */
export function pruneExpiredModifiers(store, currentTick) {
  if (!store || !Array.isArray(store.entries) || !Number.isFinite(currentTick)) return 0;
  const entries = store.entries;
  let write = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!e) continue;
    if (e.expiresTick != null && e.expiresTick <= currentTick) continue;
    entries[write++] = e;
  }
  const removed = entries.length - write;
  entries.length = write;
  return removed;
}

/**
 * Evaluate a stat value deterministically:
 *  `(baseValue + sum(ADD)) * prod(MULT)`, then last `OVERRIDE` if any.
 *
 * @param {{ entries: Array<object> }|null|undefined} store
 * @param {number} stat
 * @param {number} baseValue
 * @param {number} [currentTick]
 * @returns {number}
 */
export function evaluateStat(store, stat, baseValue, currentTick) {
  const base = Number(baseValue) || 0;
  if (!store || !Array.isArray(store.entries) || store.entries.length === 0) return base;
  const checkTick = Number.isFinite(currentTick);
  let addSum = 0;
  let multProd = 1;
  let hasOverride = false;
  let overrideVal = 0;

  const entries = store.entries;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!e || e.stat !== stat) continue;
    if (checkTick && e.expiresTick != null && e.expiresTick <= currentTick) continue;
    if (e.op === MOD_OP.ADD) {
      addSum += e.value;
    } else if (e.op === MOD_OP.MULT) {
      multProd *= e.value;
    } else if (e.op === MOD_OP.OVERRIDE) {
      overrideVal = e.value;
      hasOverride = true;
    }
  }

  return hasOverride ? overrideVal : (base + addSum) * multProd;
}

function rankForXp(xp) {
  let rank = 0;
  for (let i = PROMOTION_TIERS.length - 1; i >= 0; i--) {
    if (xp >= PROMOTION_TIERS[i].xp) {
      rank = PROMOTION_TIERS[i].rank;
      break;
    }
  }
  return rank;
}

/**
 * Deterministically award integer XP to `unit` and update `unit.rank` when a threshold is crossed.
 * @param {object} unit
 * @param {number} xpAmount
 * @returns {{ promoted: boolean, rank: number, xp: number }}
 */
export function awardUnitXp(unit, xpAmount) {
  if (!unit || typeof unit !== 'object') {
    return { promoted: false, rank: 0, xp: 0 };
  }
  const prevXp = Math.max(0, Math.floor(Number(unit.xp) || 0));
  const prevRank = Math.max(0, Math.min(PROMOTION_TIERS.length - 1, Math.floor(Number(unit.rank) || rankForXp(prevXp))));
  const gain = Math.max(0, Math.floor(Number(xpAmount) || 0));
  const nextXp = prevXp + gain;
  const nextRank = Math.max(prevRank, rankForXp(nextXp));
  unit.xp = nextXp;
  unit.rank = nextRank;
  return { promoted: nextRank > prevRank, rank: nextRank, xp: nextXp };
}

/**
 * Replace promotion modifiers in `store` to match `unit.rank` (or derived from `unit.xp`).
 * @param {{ nextId: number, entries: Array<object> }} store
 * @param {object} unit
 * @returns {number} applied promotion rank
 */
export function applyPromotionModifiers(store, unit) {
  if (!store || !Array.isArray(store.entries)) return 0;
  removeModifiersBySource(store, PROMOTION_SOURCE);
  if (!unit || typeof unit !== 'object') return 0;
  const xp = Math.max(0, Math.floor(Number(unit.xp) || 0));
  const rank = Math.max(0, Math.min(PROMOTION_TIERS.length - 1, Math.floor(Number(unit.rank) || rankForXp(xp))));
  const tier = PROMOTION_TIERS[rank];
  if (!tier || rank <= 0) return 0;

  if (tier.attackMult !== 1) {
    addModifier(store, {
      stat: MOD_STAT.ATTACK,
      op: MOD_OP.MULT,
      value: tier.attackMult,
      source: PROMOTION_SOURCE,
      stack: MOD_STACK.REPLACE,
    });
  }
  if (tier.maxHpMult !== 1) {
    addModifier(store, {
      stat: MOD_STAT.MAX_HP,
      op: MOD_OP.MULT,
      value: tier.maxHpMult,
      source: PROMOTION_SOURCE,
      stack: MOD_STACK.REPLACE,
    });
  }
  if (tier.armorAdd !== 0) {
    addModifier(store, {
      stat: MOD_STAT.ARMOR,
      op: MOD_OP.ADD,
      value: tier.armorAdd,
      source: PROMOTION_SOURCE,
      stack: MOD_STACK.REPLACE,
    });
  }
  return rank;
}

/**
 * Serialize a modifier store to a plain JSON-safe object.
 * @param {{ nextId: number, entries: Array<object> }|null|undefined} store
 * @returns {{ nextId: number, entries: Array<object> }}
 */
export function serializeModifierStore(store) {
  if (!store || !Array.isArray(store.entries)) {
    return createModifierStore();
  }
  const entries = new Array(store.entries.length);
  for (let i = 0; i < store.entries.length; i++) {
    const e = store.entries[i];
    entries[i] = {
      id: e.id,
      stat: e.stat | 0,
      op: e.op | 0,
      value: Number(e.value) || 0,
      source: e.source != null ? String(e.source) : '',
      stack: e.stack | 0,
      expiresTick: Number.isFinite(e.expiresTick) ? Number(e.expiresTick) : null,
    };
  }
  return {
    nextId: Math.max(1, Math.floor(Number(store.nextId) || (entries.length + 1))),
    entries,
  };
}

/**
 * Deserialize a plain JSON object back into a valid modifier store.
 * @param {object|null|undefined} obj
 * @returns {{ nextId: number, entries: Array<object> }}
 */
export function deserializeModifierStore(obj) {
  const store = createModifierStore();
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.entries)) {
    return store;
  }
  let maxNumId = 0;
  for (let i = 0; i < obj.entries.length; i++) {
    const e = obj.entries[i];
    if (!e || typeof e !== 'object' || !Number.isInteger(e.stat) || !Number.isFinite(Number(e.value))) continue;
    const entry = {
      id: e.id != null ? e.id : store.nextId++,
      stat: e.stat | 0,
      op: Number.isInteger(e.op) ? e.op : MOD_OP.ADD,
      value: Number(e.value),
      source: e.source != null ? String(e.source) : '',
      stack: Number.isInteger(e.stack) ? e.stack : MOD_STACK.STACK,
      expiresTick: Number.isFinite(e.expiresTick) ? Number(e.expiresTick) : null,
    };
    if (typeof entry.id === 'number' && Number.isInteger(entry.id) && entry.id > maxNumId) {
      maxNumId = entry.id;
    }
    store.entries.push(entry);
  }
  const declaredNext = Math.floor(Number(obj.nextId) || 1);
  store.nextId = Math.max(1, declaredNext, maxNumId + 1);
  return store;
}
