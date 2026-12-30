/**
 * Zero-alloc battle & attack-alert ring buffer with 0 A.D. AttackDetection-style
 * spatial/temporal suppression and priority upgrade.
 *
 * Stores recent alerts in compact typed arrays (8 slots per faction by default) so
 * combat hits never spam UI flares, minimap pings, or dynamic music triggers.
 * Also exposes a lightweight 1-Hz battle intensity ring (`Float32Array(8)`) for
 * smooth dynamic music/SFX reactivity.
 *
 * Pure simulation module: zero DOM, zero `performance.now`, zero UI/audio/renderer imports.
 */

export const ALERT_SLOT_COUNT = 8;
export const ALERT_SUPPRESSION_TICKS = 100; // ~5 seconds at 20 Hz
export const ALERT_SUPPRESSION_RADIUS = 10;
export const ALERT_TRANSFER_RADIUS = 5;
export const BATTLE_INTENSITY_BUCKETS = 8;
const SUPPRESSION_R2 = ALERT_SUPPRESSION_RADIUS * ALERT_SUPPRESSION_RADIUS;
const TRANSFER_R2 = ALERT_TRANSFER_RADIUS * ALERT_TRANSFER_RADIUS;

export const ALERT_PRIORITY_LIVESTOCK = 1;
export const ALERT_PRIORITY_UNIT = 2;
export const ALERT_PRIORITY_BUILDING = 3;
export const ALERT_PRIORITY_CITY = 4;
export const MAX_ALERT_FLARES = 8;

function flareKindForPriority(prio) {
  if (prio >= ALERT_PRIORITY_CITY) return 'city';
  if (prio >= ALERT_PRIORITY_BUILDING) return 'building';
  if (prio >= ALERT_PRIORITY_UNIT) return 'unit';
  return 'livestock';
}

function upsertAlertFlare(state, defenderFactionId, x, y, priority, nowTick, targetId, isUpgrade) {
  if (!Array.isArray(state.civAlertFlares)) state.civAlertFlares = [];
  const flares = state.civAlertFlares;
  // Prune expired flares first.
  for (let i = flares.length - 1; i >= 0; i--) {
    const fl = flares[i];
    if (!fl || nowTick >= fl.expiresTick) flares.splice(i, 1);
  }
  const expiresTick = nowTick + ALERT_SUPPRESSION_TICKS;
  const kind = flareKindForPriority(priority);
  if (isUpgrade) {
    for (let i = 0; i < flares.length; i++) {
      const fl = flares[i];
      if (fl.factionId === defenderFactionId) {
        const dx = fl.x - x;
        const dy = fl.y - y;
        if (dx * dx + dy * dy < SUPPRESSION_R2) {
          fl.x = x;
          fl.y = y;
          fl.kind = kind;
          fl.priority = priority;
          fl.tick = nowTick;
          fl.expiresTick = expiresTick;
          fl.targetId = targetId | 0;
          return;
        }
      }
    }
  }
  const id = ((state._civAttackAlerts.nextFlareId = ((state._civAttackAlerts.nextFlareId || 0) + 1) | 0));
  if (flares.length >= MAX_ALERT_FLARES) {
    // Evict lowest-priority (tie: oldest) flare.
    let evict = 0;
    for (let i = 1; i < flares.length; i++) {
      if (flares[i].priority < flares[evict].priority ||
          (flares[i].priority === flares[evict].priority && flares[i].tick < flares[evict].tick)) {
        evict = i;
      }
    }
    flares.splice(evict, 1);
  }
  flares.push({
    id,
    factionId: defenderFactionId,
    x,
    y,
    kind,
    tick: nowTick,
    expiresTick,
    priority,
  });
}

/**
 * Create a zero-alloc per-faction alert ring buffer.
 */
function createFactionAlertRing() {
  return {
    xs: new Float32Array(ALERT_SLOT_COUNT),
    ys: new Float32Array(ALERT_SLOT_COUNT),
    ticks: new Int32Array(ALERT_SLOT_COUNT),
    priorities: new Uint8Array(ALERT_SLOT_COUNT),
    targetIds: new Int32Array(ALERT_SLOT_COUNT),
    damage: new Float32Array(ALERT_SLOT_COUNT),
    writeIdx: 0,
    totalEmitted: 0,
    totalSuppressed: 0,
  };
}

/**
 * Lazily attach the non-enumerable attack-alert store to `state`.
 * @param {object} state
 */
export function ensureAttackAlerts(state) {
  if (!state || typeof state !== 'object') return null;
  let store = state._civAttackAlerts;
  if (!store || !(store.byFaction instanceof Map)) {
    store = {
      byFaction: new Map(),
      /** 1-Hz battle intensity ring buffer (zero-alloc Float32Array(8)). */
      intensityRing: new Float32Array(BATTLE_INTENSITY_BUCKETS),
      intensityIdx: 0,
      intensityAccum: 0,
      lastBucketTick: -1,
      /** Global latest emitted event tick (fast check for UI/music). */
      lastAlertTick: -1,
      nextFlareId: 0,
    };
    Object.defineProperty(state, '_civAttackAlerts', {
      value: store,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  return store;
}

/**
 * Classify alert priority for a hit target (matches 0 A.D. AttackDetection priority upgrade).
 * @param {string} kind 'livestock' | 'unit' | 'building' | 'city'
 * @returns {number}
 */
export function alertPriorityForKind(kind) {
  if (kind === 'city' || kind === 'civic_center') return ALERT_PRIORITY_CITY;
  if (kind === 'building') return ALERT_PRIORITY_BUILDING;
  if (kind === 'livestock' || kind === 'animal') return ALERT_PRIORITY_LIVESTOCK;
  return ALERT_PRIORITY_UNIT;
}

/**
 * Record an attack on `defenderFactionId` at `(x, y)` with spatial/temporal suppression.
 * Returns `true` if a new or priority-upgraded alert should be surfaced to UI/audio,
 * `false` if suppressed inside an active alert zone.
 *
 * @param {object} state
 * @param {number|string} defenderFactionId
 * @param {number} x
 * @param {number} y
 * @param {number} [priority=ALERT_PRIORITY_UNIT]
 * @param {number} [dmg=1]
 * @param {number} [targetId=0]
 * @returns {boolean}
 */
export function recordAttackAlert(
  state,
  defenderFactionId,
  x,
  y,
  priority = ALERT_PRIORITY_UNIT,
  dmg = 1,
  targetId = 0,
) {
  if (!state || defenderFactionId == null || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  const store = ensureAttackAlerts(state);
  if (!store) return false;

  const nowTick = Number.isFinite(state.tick) ? (state.tick | 0) : 0;
  const safeDmg = Number.isFinite(dmg) && dmg > 0 ? dmg : 0;
  store.intensityAccum += safeDmg;

  let ring = store.byFaction.get(defenderFactionId);
  if (!ring) {
    ring = createFactionAlertRing();
    ring.ticks.fill(-ALERT_SUPPRESSION_TICKS - 1);
    store.byFaction.set(defenderFactionId, ring);
  }

  const { xs, ys, ticks, priorities, targetIds, damage } = ring;
  const prio = Math.max(1, Math.min(255, priority | 0));
  let upgradedIdx = -1;

  for (let i = 0; i < ALERT_SLOT_COUNT; i++) {
    const age = nowTick - ticks[i];
    if (age < 0 || age >= ALERT_SUPPRESSION_TICKS) continue;
    const dx = x - xs[i];
    const dy = y - ys[i];
    const d2 = dx * dx + dy * dy;
    if (d2 >= SUPPRESSION_R2) continue;

    const oldPrio = priorities[i];
    if (prio > oldPrio) {
      // Priority upgrade (e.g. livestock -> villager/building/city): replace & re-surface.
      upgradedIdx = i;
      break;
    }
    if (prio === oldPrio && d2 < TRANSFER_R2) {
      // Refresh coordinates/tick within transfer range without spamming a new alert.
      xs[i] = x;
      ys[i] = y;
      ticks[i] = nowTick;
      targetIds[i] = targetId | 0;
      damage[i] += safeDmg;
      ring.totalSuppressed++;
      return false;
    }
    // Lower priority or within wider suppression zone: suppress silently.
    damage[i] += safeDmg;
    ring.totalSuppressed++;
    return false;
  }

  const idx = upgradedIdx >= 0 ? upgradedIdx : ring.writeIdx;
  xs[idx] = x;
  ys[idx] = y;
  ticks[idx] = nowTick;
  priorities[idx] = prio;
  targetIds[idx] = targetId | 0;
  damage[idx] = safeDmg;
  if (upgradedIdx < 0) {
    ring.writeIdx = (ring.writeIdx + 1) % ALERT_SLOT_COUNT;
  }
  ring.totalEmitted++;
  store.lastAlertTick = nowTick;
  upsertAlertFlare(state, defenderFactionId, x, y, prio, nowTick, targetId, upgradedIdx >= 0);
  return true;
}

/**
 * Advance the 1-Hz battle intensity ring buffer (call once per tick or every 20 ticks).
 * Safe to call every tick: updates the ring once every 20 sim ticks (~1 Hz).
 * @param {object} state
 * @param {number} [intervalTicks=20]
 */
export function tickCivAttackAlerts(state, intervalTicks = 20) {
  const nowTick = Number.isFinite(state?.tick) ? (state.tick | 0) : 0;
  const flares = state?.civAlertFlares;
  if (Array.isArray(flares) && flares.length > 0) {
    for (let i = flares.length - 1; i >= 0; i--) {
      const fl = flares[i];
      if (!fl || nowTick >= fl.expiresTick) flares.splice(i, 1);
    }
  }
  const store = state?._civAttackAlerts;
  if (!store) return;
  if (store.lastBucketTick >= 0 && nowTick - store.lastBucketTick < intervalTicks) return;
  store.lastBucketTick = nowTick;
  store.intensityRing[store.intensityIdx] = store.intensityAccum;
  store.intensityIdx = (store.intensityIdx + 1) % BATTLE_INTENSITY_BUCKETS;
  store.intensityAccum = 0;
}

/**
 * Read active (non-expired) alerts for a faction into `out` (returns fresh array if omitted).
 * @param {object} state
 * @param {number|string} factionId
 * @param {number} [maxAgeTicks=ALERT_SUPPRESSION_TICKS]
 * @param {object[]|null} [out=null]
 * @returns {Array<{ x: number, y: number, tick: number, priority: number, targetId: number, damage: number }>}
 */
export function getRecentAttackAlerts(state, factionId, maxAgeTicks = ALERT_SUPPRESSION_TICKS, out = null) {
  const results = out || [];
  results.length = 0;
  const ring = state?._civAttackAlerts?.byFaction?.get(factionId);
  if (!ring) return results;
  const nowTick = Number.isFinite(state.tick) ? (state.tick | 0) : 0;
  for (let i = 0; i < ALERT_SLOT_COUNT; i++) {
    const t = ring.ticks[i];
    if (t < 0) continue;
    const age = nowTick - t;
    if (age < 0 || age >= maxAgeTicks) continue;
    results.push({
      x: ring.xs[i],
      y: ring.ys[i],
      tick: t,
      priority: ring.priorities[i],
      targetId: ring.targetIds[i],
      damage: ring.damage[i],
    });
  }
  results.sort((a, b) => b.priority - a.priority || b.tick - a.tick);
  return results;
}

/**
 * Return a compact read-only snapshot of the 1-Hz battle intensity ring for dynamic music/HUD.
 * @param {object} state
 * @returns {{ intensity: number, peak: number, lastAlertTick: number, ring: Float32Array|null }}
 */
export function getBattleAlertSnapshot(state) {
  const store = state?._civAttackAlerts;
  if (!store) return { intensity: 0, peak: 0, lastAlertTick: -1, ring: null };
  const ring = store.intensityRing;
  let sum = store.intensityAccum;
  let peak = store.intensityAccum;
  for (let i = 0; i < BATTLE_INTENSITY_BUCKETS; i++) {
    const v = ring[i];
    sum += v;
    if (v > peak) peak = v;
  }
  return {
    intensity: sum / BATTLE_INTENSITY_BUCKETS,
    peak,
    lastAlertTick: store.lastAlertTick,
    ring,
  };
}
