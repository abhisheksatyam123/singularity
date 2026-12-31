/**
 * Pure deterministic Petra-inspired attack/defense tactics FSM for a faction.
 *
 * Zero DOM, zero renderer/UI imports, zero Math.random, integer-safe ticks/counts,
 * and zero external state mutation unless `opts.mutate === true` is passed explicitly.
 *
 * States:
 *   GATHERING -> STAGING -> ATTACKING -> RETREATING -> GATHERING
 *
 * Standalone module ready to plug into `civRivalAi.js` / `campaignRival.js`.
 */

import { hypot } from '../../core/detMath.js';
export const AI_TACTIC_STATES = Object.freeze({
  GATHERING: 'GATHERING',
  STAGING: 'STAGING',
  ATTACKING: 'ATTACKING',
  RETREATING: 'RETREATING',
});

export const AI_TACTIC_ACTIONS = Object.freeze({
  GATHER: 'gather',
  STAGE: 'stage',
  ATTACK: 'attack',
  RETREAT: 'retreat',
  DEFEND: 'defend',
});

export const AI_TACTIC_DEFAULTS = Object.freeze({
  minArmy: 6,
  retreatRatio: 0.45,
  maxStagingTicks: 180,
  retreatCooldownTicks: 240,
  readinessMultiplier: 1.15,
  safeArrivalDist: 4,
  highThreatRatio: 0.75,
  economyTargetBonus: 1.5,
  unfortifiedBonus: 1.35,
  fortificationPenalty: 0.55,
  distanceWeight: 1.0,
  weaknessWeight: 1.0,
  distanceScale: 0.08,
  threatScale: 0.02,
});

const VALID_STATES = new Set(Object.values(AI_TACTIC_STATES));

const FORTIFIED_TYPES = new Set([
  'castle',
  'watchtower',
  'watch_tower',
  'gatehouse',
  'wall_gate',
  'stone_wall',
  'mudbrick_wall',
  'palisade_wall',
  'palisade_gate',
  'air_defense_turret',
  'missile_silo',
]);

const ECONOMIC_TYPES = new Set([
  'civic_center',
  'granary',
  'granary_silo',
  'market',
  'lumber_camp',
  'storage_pit',
  'storage_depot',
  'quarry_camp',
  'animal_pen',
  'watermill',
  'blacksmith',
  'bronze_smithy',
  'pottery_kiln',
  'irrigation_sluice',
  'villager',
]);

const DEFAULT_ACTION_BY_STATE = Object.freeze({
  [AI_TACTIC_STATES.GATHERING]: AI_TACTIC_ACTIONS.GATHER,
  [AI_TACTIC_STATES.STAGING]: AI_TACTIC_ACTIONS.STAGE,
  [AI_TACTIC_STATES.ATTACKING]: AI_TACTIC_ACTIONS.ATTACK,
  [AI_TACTIC_STATES.RETREATING]: AI_TACTIC_ACTIONS.RETREAT,
});

const hasOwn = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);

function toFinite(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toFiniteOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toInt(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
}

function toNonNegInt(value, fallback = 0) {
  return Math.max(0, toInt(value, fallback));
}

function toIntOrNull(value) {
  const n = toFiniteOrNull(value);
  return n === null ? null : Math.floor(n);
}

function clamp01(value, fallback) {
  const n = toFinite(value, fallback);
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

function validState(value, fallback = AI_TACTIC_STATES.GATHERING) {
  return typeof value === 'string' && VALID_STATES.has(value) ? value : fallback;
}

/** Villagers hide this long in one attack, then work this long, and so on until the enemy is gone. */
const SHELTER_TICKS = 1200;
const SHELTER_WORK_TICKS = 2400;
/** An alert after a longer pause than this is a new attack. */
const SAME_ALERT_TICKS = 300;

/**
 * Create a fresh, deterministic, JSON-serializable tactics state object.
 *
 * @param {object} [opts]
 * @returns {object}
 */
export function createAiTacticsState(opts = {}) {
  const src = opts && typeof opts === 'object' ? opts : {};
  const state = validState(src.state, AI_TACTIC_STATES.GATHERING);
  const prevState = validState(src.prevState, state);
  const tick = toNonNegInt(src.tick ?? src.lastTick, 0);
  const enteredAtTick = toNonNegInt(src.enteredAtTick ?? tick, tick);

  return {
    state,
    prevState,
    enteredAtTick,
    lastTick: tick,
    peakArmy: toNonNegInt(src.peakArmy, 0),
    waveCount: toNonNegInt(src.waveCount, 0),
    rallyX: toFiniteOrNull(src.rallyX),
    rallyY: toFiniteOrNull(src.rallyY),
    targetX: toFiniteOrNull(src.targetX),
    targetY: toFiniteOrNull(src.targetY),
    alertX: toFiniteOrNull(src.alertX),
    alertY: toFiniteOrNull(src.alertY),
    lastAlertTick: toIntOrNull(src.lastAlertTick),
    alertSinceTick: toIntOrNull(src.alertSinceTick),
    lastRetreatTick: toIntOrNull(src.lastRetreatTick),
  };
}

/**
 * Advance the faction attack/defense FSM by one deterministic decision step.
 *
 * Pure by default: does not mutate `tactics`. The returned decision includes
 * `nextState` alongside the requested top-level decision fields. Pass
 * `opts.mutate = true` to explicitly apply the updated fields onto `tactics`.
 *
 * @param {object} tactics
 * @param {object} [snapshot]
 * @param {object} [opts]
 * @returns {{
 *   state: string,
 *   prevState: string,
 *   action: string,
 *   targetX: number|null,
 *   targetY: number|null,
 *   shouldGarrisonVillagers: boolean,
 *   shouldReleaseVillagers: boolean,
 *   shouldPullDefenders: boolean,
 *   enteredAtTick: number,
 *   nextState: object,
 * }}
 */
export function stepAiTactics(tactics, snapshot = {}, opts = {}) {
  const current = createAiTacticsState(tactics);
  const snap = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const cfg = opts && typeof opts === 'object' ? opts : {};

  const tick = toNonNegInt(hasOwn(snap, 'tick') ? snap.tick : current.lastTick, current.lastTick);
  const armyCount = toNonNegInt(snap.armyCount, 0);
  const minArmy = Math.max(1, toInt(snap.minArmy ?? cfg.minArmy, AI_TACTIC_DEFAULTS.minArmy));
  const retreatRatio = clamp01(snap.retreatRatio ?? cfg.retreatRatio, AI_TACTIC_DEFAULTS.retreatRatio);
  const maxStagingTicks = Math.max(0, toInt(snap.maxStagingTicks ?? cfg.maxStagingTicks, AI_TACTIC_DEFAULTS.maxStagingTicks));
  const retreatCooldownTicks = Math.max(
    0,
    toInt(snap.retreatCooldownTicks ?? cfg.retreatCooldownTicks, AI_TACTIC_DEFAULTS.retreatCooldownTicks),
  );
  const readinessMultiplier = Math.max(
    1,
    toFinite(snap.readinessMultiplier ?? cfg.readinessMultiplier, AI_TACTIC_DEFAULTS.readinessMultiplier),
  );
  const highThreatRatio = Math.max(
    0,
    toFinite(snap.highThreatRatio ?? cfg.highThreatRatio, AI_TACTIC_DEFAULTS.highThreatRatio),
  );
  const safeArrivalDist = Math.max(
    0,
    toFinite(snap.safeArrivalDist ?? cfg.safeArrivalDist, AI_TACTIC_DEFAULTS.safeArrivalDist),
  );
  const enemyStrength = Math.max(0, toFinite(snap.enemyStrength, 0));

  const nextRallyX = hasOwn(snap, 'rallyX') ? toFiniteOrNull(snap.rallyX) : current.rallyX;
  const nextRallyY = hasOwn(snap, 'rallyY') ? toFiniteOrNull(snap.rallyY) : current.rallyY;
  const hasRally = nextRallyX !== null && nextRallyY !== null;

  let nextTargetX = current.targetX;
  let nextTargetY = current.targetY;
  let targetCleared = snap.targetCleared === true;

  if (hasOwn(snap, 'targetX') || hasOwn(snap, 'targetY')) {
    const sx = hasOwn(snap, 'targetX') ? toFiniteOrNull(snap.targetX) : current.targetX;
    const sy = hasOwn(snap, 'targetY') ? toFiniteOrNull(snap.targetY) : current.targetY;
    if (sx !== null && sy !== null) {
      nextTargetX = sx;
      nextTargetY = sy;
    } else {
      nextTargetX = null;
      nextTargetY = null;
      targetCleared = true;
    }
  } else if (targetCleared) {
    nextTargetX = null;
    nextTargetY = null;
  }

  const hasTarget = nextTargetX !== null && nextTargetY !== null;

  const underAttack = snap.underAttack === true;
  let nextAlertX = current.alertX;
  let nextAlertY = current.alertY;
  let nextLastAlertTick = current.lastAlertTick;

  if (underAttack) {
    if (hasOwn(snap, 'alertX')) nextAlertX = toFiniteOrNull(snap.alertX);
    if (hasOwn(snap, 'alertY')) nextAlertY = toFiniteOrNull(snap.alertY);
    nextLastAlertTick = tick;
  }
  const sameAlert = underAttack && current.alertSinceTick != null && tick - (current.lastAlertTick ?? tick) <= SAME_ALERT_TICKS;
  const alertSinceTick = !underAttack ? null : sameAlert ? current.alertSinceTick : tick;

  const hasAlert = nextAlertX !== null && nextAlertY !== null;
  const shouldPullDefenders = underAttack;
  const highThreat = underAttack && (
    armyCount === 0
    || armyCount < minArmy
    || (enemyStrength > 0 && enemyStrength >= Math.max(1, armyCount * highThreatRatio))
  );
  // A few soldiers camping by the town must not stop its work for good: shelter and work take turns.
  const shelterOver = underAttack && (tick - alertSinceTick) % (SHELTER_TICKS + SHELTER_WORK_TICKS) >= SHELTER_TICKS;
  const shouldGarrisonVillagers = highThreat && !shelterOver;

  let nextStateName = current.state;
  let enteredAtTick = current.enteredAtTick;
  let peakArmy = current.peakArmy;
  let waveCount = current.waveCount;
  let lastRetreatTick = current.lastRetreatTick;

  const transitionTo = (target) => {
    nextStateName = target;
    enteredAtTick = tick;
  };

  if (current.state === AI_TACTIC_STATES.GATHERING) {
    if (!underAttack && armyCount >= minArmy && (hasTarget || hasRally)) {
      peakArmy = armyCount;
      transitionTo(AI_TACTIC_STATES.STAGING);
    }
  } else if (current.state === AI_TACTIC_STATES.STAGING) {
    peakArmy = Math.max(peakArmy, armyCount);
    const elapsedStaging = hasOwn(snap, 'stagingTicks') && Number.isFinite(Number(snap.stagingTicks))
      ? Math.max(0, toInt(snap.stagingTicks, 0))
      : Math.max(0, tick - enteredAtTick);
    const readinessCount = Math.ceil(minArmy * readinessMultiplier);
    const collapseThreshold = Math.max(1, Math.floor(minArmy * retreatRatio));

    if (armyCount < collapseThreshold) {
      peakArmy = 0;
      transitionTo(AI_TACTIC_STATES.GATHERING);
    } else if (!highThreat && hasTarget && (armyCount >= readinessCount || elapsedStaging >= maxStagingTicks)) {
      peakArmy = Math.max(peakArmy, armyCount);
      waveCount += 1;
      transitionTo(AI_TACTIC_STATES.ATTACKING);
    }
  } else if (current.state === AI_TACTIC_STATES.ATTACKING) {
    peakArmy = Math.max(peakArmy, armyCount);
    const retreatThreshold = Math.floor(Math.max(1, peakArmy) * retreatRatio);

    if (targetCleared || !hasTarget) {
      peakArmy = 0;
      transitionTo(AI_TACTIC_STATES.GATHERING);
    } else if (armyCount <= retreatThreshold) {
      lastRetreatTick = tick;
      transitionTo(AI_TACTIC_STATES.RETREATING);
    }
  } else if (current.state === AI_TACTIC_STATES.RETREATING) {
    const cooldownElapsed = Math.max(0, tick - enteredAtTick) >= retreatCooldownTicks;
    const armyX = toFiniteOrNull(snap.armyX);
    const armyY = toFiniteOrNull(snap.armyY);
    const anchorX = hasRally ? nextRallyX : toFiniteOrNull(snap.homeX);
    const anchorY = hasRally ? nextRallyY : toFiniteOrNull(snap.homeY);
    let safeArrived = snap.safeArrived === true;
    if (!safeArrived && armyX !== null && armyY !== null && anchorX !== null && anchorY !== null) {
      const dx = armyX - anchorX;
      const dy = armyY - anchorY;
      safeArrived = (dx * dx + dy * dy) <= (safeArrivalDist * safeArrivalDist);
    }

    if (cooldownElapsed || safeArrived) {
      peakArmy = 0;
      transitionTo(AI_TACTIC_STATES.GATHERING);
    }
  }

  let action = DEFAULT_ACTION_BY_STATE[nextStateName] || AI_TACTIC_ACTIONS.GATHER;
  let decisionTargetX = hasRally ? nextRallyX : null;
  let decisionTargetY = hasRally ? nextRallyY : null;

  if (nextStateName === AI_TACTIC_STATES.ATTACKING) {
    decisionTargetX = hasTarget ? nextTargetX : (hasRally ? nextRallyX : null);
    decisionTargetY = hasTarget ? nextTargetY : (hasRally ? nextRallyY : null);
  } else if (nextStateName === AI_TACTIC_STATES.STAGING || nextStateName === AI_TACTIC_STATES.RETREATING) {
    decisionTargetX = hasRally ? nextRallyX : toFiniteOrNull(snap.homeX);
    decisionTargetY = hasRally ? nextRallyY : toFiniteOrNull(snap.homeY);
  }

  if (underAttack && (nextStateName !== AI_TACTIC_STATES.ATTACKING || highThreat)) {
    action = AI_TACTIC_ACTIONS.DEFEND;
    if (hasAlert) {
      decisionTargetX = nextAlertX;
      decisionTargetY = nextAlertY;
    }
  }

  const nextState = {
    state: nextStateName,
    prevState: current.state,
    enteredAtTick,
    lastTick: tick,
    peakArmy,
    waveCount,
    rallyX: nextRallyX,
    rallyY: nextRallyY,
    targetX: nextTargetX,
    targetY: nextTargetY,
    alertX: nextAlertX,
    alertY: nextAlertY,
    lastAlertTick: nextLastAlertTick,
    alertSinceTick,
    lastRetreatTick,
  };

  if (cfg.mutate === true && tactics && typeof tactics === 'object') {
    Object.assign(tactics, nextState);
  }

  return {
    state: nextState.state,
    prevState: nextState.prevState,
    action,
    targetX: decisionTargetX,
    targetY: decisionTargetY,
    shouldGarrisonVillagers,
    shouldReleaseVillagers: !underAttack || shelterOver,
    shouldPullDefenders,
    enteredAtTick: nextState.enteredAtTick,
    nextState,
  };
}

/**
 * Deterministically score a single enemy attack target candidate.
 * Higher score = higher attack priority. Prefers closer, weaker/unfortified,
 * and economic hub targets.
 *
 * @param {object} candidate
 * @param {number} homeX
 * @param {number} homeY
 * @param {object} [opts]
 * @returns {number}
 */
export function scoreAiAttackTarget(candidate, homeX, homeY, opts = {}) {
  if (!candidate || typeof candidate !== 'object') return -Infinity;
  const x = toFiniteOrNull(candidate.x);
  const y = toFiniteOrNull(candidate.y);
  if (x === null || y === null) return -Infinity;

  const cfg = opts && typeof opts === 'object' ? opts : {};
  const hx = toFinite(homeX, 0);
  const hy = toFinite(homeY, 0);
  const dx = x - hx;
  const dy = y - hy;
  const dist = hypot(dx, dy);

  const distScale = Math.max(0, toFinite(cfg.distanceScale, AI_TACTIC_DEFAULTS.distanceScale));
  const threatScale = Math.max(0, toFinite(cfg.threatScale, AI_TACTIC_DEFAULTS.threatScale));
  const distanceWeight = Math.max(0, toFinite(cfg.distanceWeight, AI_TACTIC_DEFAULTS.distanceWeight));
  const weaknessWeight = Math.max(0, toFinite(cfg.weaknessWeight, AI_TACTIC_DEFAULTS.weaknessWeight));
  const economyTargetBonus = Math.max(0, toFinite(cfg.economyTargetBonus, AI_TACTIC_DEFAULTS.economyTargetBonus));
  const unfortifiedBonus = Math.max(0, toFinite(cfg.unfortifiedBonus, AI_TACTIC_DEFAULTS.unfortifiedBonus));
  const fortificationPenalty = Math.max(0, toFinite(cfg.fortificationPenalty, AI_TACTIC_DEFAULTS.fortificationPenalty));

  const proximityScore = 100 / (1 + dist * distScale);
  const hp = Math.max(0, toFinite(candidate.hp ?? candidate.maxHp, 100));
  const strength = Math.max(0, toFinite(candidate.strength, 0));
  const defense = Math.max(0, toFinite(candidate.defense, 0));
  const threat = defense + strength + hp * 0.05;
  const weaknessScore = 100 / (1 + threat * threatScale);

  const type = typeof candidate.type === 'string'
    ? candidate.type
    : (typeof candidate.typeId === 'string' ? candidate.typeId : '');
  const category = typeof candidate.category === 'string' ? candidate.category : '';

  const isFortified = candidate.fortified === true
    || candidate.hasTurret === true
    || toFinite(candidate.towerCount, 0) > 0
    || category === 'defense'
    || FORTIFIED_TYPES.has(type);

  const isEconomic = candidate.isEconomic === true
    || category === 'economy'
    || category === 'civic'
    || ECONOMIC_TYPES.has(type);

  const fortMult = isFortified ? fortificationPenalty : unfortifiedBonus;
  const econMult = isEconomic ? economyTargetBonus : 1.0;
  const priority = Math.max(0, toFinite(candidate.priority, 1.0));

  const raw = (proximityScore * distanceWeight + weaknessScore * weaknessWeight) * fortMult * econMult * priority;
  return Math.round(raw * 1000) / 1000;
}

/**
 * Deterministically select the highest-priority attack target from candidates.
 * Returns the winning candidate object (without mutating it) or `null` if none are valid.
 *
 * @param {ReadonlyArray<object>} candidates
 * @param {number} homeX
 * @param {number} homeY
 * @param {object} [opts]
 * @returns {object|null}
 */
export function selectAiAttackTarget(candidates, homeX, homeY, opts = {}) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;

  const hx = toFinite(homeX, 0);
  const hy = toFinite(homeY, 0);
  let best = null;
  let bestScore = -Infinity;
  let bestDistSq = Infinity;
  let bestId = '';

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const score = scoreAiAttackTarget(c, hx, hy, opts);
    if (!Number.isFinite(score)) continue;

    const dx = Number(c.x) - hx;
    const dy = Number(c.y) - hy;
    const distSq = dx * dx + dy * dy;
    const id = c.id != null ? String(c.id) : '';

    const better = best === null
      || score > bestScore
      || (score === bestScore && distSq < bestDistSq)
      || (score === bestScore && distSq === bestDistSq && id < bestId);

    if (better) {
      best = c;
      bestScore = score;
      bestDistSq = distSq;
      bestId = id;
    }
  }

  return best;
}

/**
 * Serialize a tactics state into a plain JSON-safe snapshot for save/load determinism.
 *
 * @param {object} tactics
 * @returns {object}
 */
export function serializeAiTactics(tactics) {
  const s = createAiTacticsState(tactics);
  return {
    version: 1,
    state: s.state,
    prevState: s.prevState,
    enteredAtTick: s.enteredAtTick,
    lastTick: s.lastTick,
    peakArmy: s.peakArmy,
    waveCount: s.waveCount,
    rallyX: s.rallyX,
    rallyY: s.rallyY,
    targetX: s.targetX,
    targetY: s.targetY,
    alertX: s.alertX,
    alertY: s.alertY,
    lastAlertTick: s.lastAlertTick,
    alertSinceTick: s.alertSinceTick,
    lastRetreatTick: s.lastRetreatTick,
  };
}

/**
 * Restore a tactics state from a serialized snapshot. Safe against missing/corrupt fields.
 *
 * @param {object} obj
 * @returns {object}
 */
export function deserializeAiTactics(obj) {
  if (!obj || typeof obj !== 'object') return createAiTacticsState();
  return createAiTacticsState(obj);
}
