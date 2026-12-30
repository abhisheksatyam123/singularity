/**
 * Pure deterministic explicit OrderQueue FSM (0 A.D. CCmpUnitAI-inspired).
 *
 * Replaces ad-hoc unit action flags with a structured FIFO queue supporting:
 *  - Replace vs shift-queueing (`opts.shift`) with configurable `maxLen` cap
 *  - Urgent order interruption (`interruptOrder`) that resumes the prior order
 *  - Looping `patrol` waypoint advancement inside `advanceOrder`
 *  - Plain JSON-safe serialization/deserialization
 *
 * Zero DOM, zero `performance.now`, zero renderer/UI imports.
 */

export const ORDER_TYPES = Object.freeze({
  MOVE: 'move',
  ATTACK: 'attack',
  ATTACK_MOVE: 'attack_move',
  GATHER: 'gather',
  BUILD: 'build',
  REPAIR: 'repair',
  PATROL: 'patrol',
  GUARD: 'guard',
  GARRISON: 'garrison',
  HOLD: 'hold',
  STOP: 'stop',
});

const ORDER_TYPE_SET = new Set(Object.values(ORDER_TYPES));
const DEFAULT_MAX_QUEUE_LEN = 32;

function cloneWaypoints(waypoints) {
  if (!Array.isArray(waypoints)) return null;
  const out = new Array(waypoints.length);
  for (let i = 0; i < waypoints.length; i++) {
    const wp = waypoints[i];
    if (Array.isArray(wp)) {
      out[i] = [Number(wp[0]) || 0, Number(wp[1]) || 0];
    } else if (wp && typeof wp === 'object') {
      out[i] = { x: Number(wp.x) || 0, y: Number(wp.y) || 0 };
    } else {
      out[i] = null;
    }
  }
  return out;
}

function normalizeOrder(order) {
  if (!order || typeof order !== 'object' || !ORDER_TYPE_SET.has(order.type)) {
    return null;
  }
  const out = { type: order.type };
  if (Number.isFinite(order.x)) out.x = Number(order.x);
  if (Number.isFinite(order.y)) out.y = Number(order.y);
  if (order.targetUnitId !== undefined) out.targetUnitId = order.targetUnitId;
  if (order.targetBuildingId !== undefined) out.targetBuildingId = order.targetBuildingId;
  if (order.targetResourceId !== undefined) out.targetResourceId = order.targetResourceId;
  if (order.targetId !== undefined) out.targetId = order.targetId;
  if (order.resourceType !== undefined) out.resourceType = order.resourceType;
  if (order.radius !== undefined && Number.isFinite(order.radius)) out.radius = Number(order.radius);
  if (order.type === ORDER_TYPES.PATROL || Array.isArray(order.waypoints)) {
    out.waypoints = cloneWaypoints(order.waypoints) || [];
    const idx = out.waypoints.length > 0
      ? Math.max(0, Math.min(out.waypoints.length - 1, Math.floor(Number(order.patrolIndex) || 0)))
      : 0;
    out.patrolIndex = idx;
    out.loop = order.loop !== false;
    if (out.waypoints.length > 0 && (out.x === undefined || out.y === undefined)) {
      const wp = out.waypoints[idx];
      if (Array.isArray(wp)) {
        out.x = wp[0];
        out.y = wp[1];
      } else if (wp && typeof wp === 'object') {
        out.x = wp.x;
        out.y = wp.y;
      }
    }
  }
  if (order.meta && typeof order.meta === 'object') {
    out.meta = { ...order.meta };
  }
  return out;
}

/**
 * Ensure `unit.orderQueue` exists as an array and return it.
 * @param {object} unit
 * @returns {Array<object>}
 */
export function ensureOrderQueue(unit) {
  if (!unit || typeof unit !== 'object') return [];
  if (!Array.isArray(unit.orderQueue)) {
    unit.orderQueue = [];
  }
  return unit.orderQueue;
}

/**
 * Enqueue an order on `unit`.
 *  - When `opts.shift` is true, appends up to `opts.maxLen` (default 32).
 *  - Otherwise clears the existing queue and sets `order` as the sole order.
 *
 * @param {object} unit
 * @param {object} order
 * @param {{ shift?: boolean, maxLen?: number }} [opts]
 * @returns {boolean} true if accepted, false if invalid or queue at `maxLen`
 */
export function enqueueOrder(unit, order, opts = undefined) {
  if (!unit || typeof unit !== 'object') return false;
  const norm = normalizeOrder(order);
  if (!norm) return false;
  const q = ensureOrderQueue(unit);
  const maxLen = Math.max(1, Math.floor(Number(opts?.maxLen) || DEFAULT_MAX_QUEUE_LEN));
  if (opts?.shift) {
    if (q.length >= maxLen) return false;
    q.push(norm);
    return true;
  }
  q.length = 0;
  q.push(norm);
  return true;
}

/**
 * Push an urgent order ahead of the current order so the unit resumes
 * its previous order once `advanceOrder(unit)` finishes the interruption.
 *
 * @param {object} unit
 * @param {object} order
 * @returns {boolean}
 */
export function interruptOrder(unit, order) {
  if (!unit || typeof unit !== 'object') return false;
  const norm = normalizeOrder(order);
  if (!norm) return false;
  const q = ensureOrderQueue(unit);
  q.unshift(norm);
  return true;
}

/**
 * Return the active (front) order without removing it, or `null` when idle.
 * @param {object} unit
 * @returns {object|null}
 */
export function peekOrder(unit) {
  const q = unit?.orderQueue;
  if (!Array.isArray(q) || q.length === 0) return null;
  return q[0] || null;
}

/**
 * Advance the queue after completing the current order (or patrol leg).
 * Looping `patrol` orders stay at index 0 and wrap `patrolIndex` cleanly.
 *
 * @param {object} unit
 * @returns {object|null} the new active order, or `null` if queue is now empty
 */
export function advanceOrder(unit) {
  const q = unit?.orderQueue;
  if (!Array.isArray(q) || q.length === 0) return null;
  const cur = q[0];
  if (cur && cur.type === ORDER_TYPES.PATROL && Array.isArray(cur.waypoints) && cur.waypoints.length > 0) {
    const nextIdx = (Math.floor(Number(cur.patrolIndex) || 0) + 1) % cur.waypoints.length;
    if (nextIdx === 0 && cur.loop === false) {
      q.shift();
      return q[0] || null;
    }
    cur.patrolIndex = nextIdx;
    const wp = cur.waypoints[nextIdx];
    if (Array.isArray(wp)) {
      cur.x = Number(wp[0]) || 0;
      cur.y = Number(wp[1]) || 0;
    } else if (wp && typeof wp === 'object') {
      cur.x = Number(wp.x) || 0;
      cur.y = Number(wp.y) || 0;
    }
    return cur;
  }
  q.shift();
  return q[0] || null;
}

/**
 * Remove all queued orders from `unit`.
 * @param {object} unit
 */
export function clearOrders(unit) {
  if (unit && Array.isArray(unit.orderQueue)) {
    unit.orderQueue.length = 0;
  }
}

/**
 * Return the number of orders currently queued on `unit`.
 * @param {object} unit
 * @returns {number}
 */
export function getOrderQueueLength(unit) {
  return Array.isArray(unit?.orderQueue) ? unit.orderQueue.length : 0;
}

/**
 * Serialize `unit.orderQueue` to a plain JSON-safe array clone.
 * @param {object} unit
 * @returns {Array<object>}
 */
export function serializeOrderQueue(unit) {
  const q = unit?.orderQueue;
  if (!Array.isArray(q) || q.length === 0) return [];
  const out = [];
  for (let i = 0; i < q.length; i++) {
    const norm = normalizeOrder(q[i]);
    if (norm) out.push(norm);
  }
  return out;
}

/**
 * Deserialize a plain JSON array back into a normalized order queue array.
 * @param {Array<object>|null|undefined} data
 * @returns {Array<object>}
 */
export function deserializeOrderQueue(data) {
  if (!Array.isArray(data) || data.length === 0) return [];
  const out = [];
  for (let i = 0; i < data.length; i++) {
    const norm = normalizeOrder(data[i]);
    if (norm) out.push(norm);
  }
  return out;
}
