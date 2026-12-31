// Protects deterministic modifier evaluation order (ADD/MULT/OVERRIDE), stacking/expiry, XP promotions and JSON round-trip.
// Covers civModifiers.js.
import { describe, expect, test } from 'bun:test';
import {
  MOD_STAT,
  MOD_OP,
  MOD_STACK,
  PROMOTION_TIERS,
  createModifierStore,
  addModifier,
  removeModifier,
  removeModifiersBySource,
  pruneExpiredModifiers,
  evaluateStat,
  awardUnitXp,
  applyPromotionModifiers,
  serializeModifierStore,
  deserializeModifierStore,
} from '../js/simulation/civ/combat/civModifiers.js';
import {
  ORDER_TYPES,
  ensureOrderQueue,
  enqueueOrder,
  interruptOrder,
  peekOrder,
  advanceOrder,
  clearOrders,
  getOrderQueueLength,
  serializeOrderQueue,
  deserializeOrderQueue,
} from '../js/simulation/civ/units/orderQueue.js';
import {
  updateCivLos,
  isUnitVisibleToFaction,
  canTargetUnitByLos,
  getGhostBuildingsForFaction,
} from '../js/simulation/civ/world/civLos.js';
import { tickCivCombat } from '../js/simulation/civ/combat/civCombat.js';
import { initCivState, spawnCivUnit, placeCivBuilding } from '../js/simulation/civ/units/civUnits.js';
import { setDiplomacyState } from '../js/simulation/civ/ai/civDiplomacy.js';

function makeFlatMap(w, h) {
  return {
    width: w,
    height: h,
    tiles: Array.from({ length: w * h }, () => ({ terrain: 'grass', height: 0, water: false })),
  };
}

function makeFoWState(w = 32, h = 32, fogOfWar = true) {
  const state = {
    tick: 1,
    rngState: 99,
    settings: { fogOfWar },
    map: makeFlatMap(w, h),
  };
  initCivState(state);
  state.civFactions.push(
    { id: 1, name: 'Alpha', unlockedTechs: [], techVersion: 0 },
    { id: 2, name: 'Beta', unlockedTechs: [], techVersion: 0 },
  );
  setDiplomacyState(state, 1, 2, 'war');
  return state;
}

describe('civModifiers (numeric-enum pipeline, stacking, expiry, promotions, serialization)', () => {
  test('evaluates ADD then MULT then last OVERRIDE deterministically', () => {
    const store = createModifierStore();
    addModifier(store, { id: 'a1', stat: MOD_STAT.ATTACK, op: MOD_OP.ADD, value: 4, source: 'tech' });
    addModifier(store, { id: 'm1', stat: MOD_STAT.ATTACK, op: MOD_OP.MULT, value: 1.5, source: 'aura' });
    addModifier(store, { id: 'm2', stat: MOD_STAT.ATTACK, op: MOD_OP.MULT, value: 2, source: 'buff' });

    // (10 + 4) * 1.5 * 2 = 42
    expect(evaluateStat(store, MOD_STAT.ATTACK, 10, 5)).toBeCloseTo(42, 6);
    // Unmodified stat unchanged
    expect(evaluateStat(store, MOD_STAT.ARMOR, 3, 5)).toBe(3);

    // OVERRIDE takes precedence and last override wins
    addModifier(store, { id: 'ov1', stat: MOD_STAT.ATTACK, op: MOD_OP.OVERRIDE, value: 99, source: 'debug' });
    addModifier(store, { id: 'ov2', stat: MOD_STAT.ATTACK, op: MOD_OP.OVERRIDE, value: 77, source: 'script' });
    expect(evaluateStat(store, MOD_STAT.ATTACK, 10, 5)).toBe(77);

    // Removing last override falls back to previous override, then formula
    expect(removeModifier(store, 'ov2')).toBe(true);
    expect(removeModifier(store, 'nonexistent')).toBe(false);
    expect(evaluateStat(store, MOD_STAT.ATTACK, 10, 5)).toBe(99);
    removeModifiersBySource(store, 'debug');
    expect(evaluateStat(store, MOD_STAT.ATTACK, 10, 5)).toBeCloseTo(42, 6);
  });

  test('supports idempotent id updates, STACK/REPLACE/MAX, and expiry pruning', () => {
    const store = createModifierStore();

    // Idempotent by id
    addModifier(store, { id: 'same', stat: MOD_STAT.SPEED, op: MOD_OP.ADD, value: 1, source: 'boot' });
    addModifier(store, { id: 'same', stat: MOD_STAT.SPEED, op: MOD_OP.ADD, value: 2.5, source: 'boot' });
    expect(store.entries.length).toBe(1);
    expect(evaluateStat(store, MOD_STAT.SPEED, 5)).toBeCloseTo(7.5, 6);

    // REPLACE by source + stat
    addModifier(store, { stat: MOD_STAT.ARMOR, op: MOD_OP.ADD, value: 2, source: 'stance', stack: MOD_STACK.REPLACE });
    addModifier(store, { stat: MOD_STAT.ARMOR, op: MOD_OP.ADD, value: 5, source: 'stance', stack: MOD_STACK.REPLACE });
    expect(evaluateStat(store, MOD_STAT.ARMOR, 1)).toBe(6);

    // MAX by source + stat
    addModifier(store, { stat: MOD_STAT.RANGE, op: MOD_OP.ADD, value: 3, source: 'hill', stack: MOD_STACK.MAX });
    addModifier(store, { stat: MOD_STAT.RANGE, op: MOD_OP.ADD, value: 1, source: 'hill', stack: MOD_STACK.MAX });
    expect(evaluateStat(store, MOD_STAT.RANGE, 4)).toBe(7);
    addModifier(store, { stat: MOD_STAT.RANGE, op: MOD_OP.ADD, value: 5, source: 'hill', stack: MOD_STACK.MAX });
    expect(evaluateStat(store, MOD_STAT.RANGE, 4)).toBe(9);

    // STACK by default
    addModifier(store, { stat: MOD_STAT.GATHER_RATE, op: MOD_OP.ADD, value: 1, source: 'aura', stack: MOD_STACK.STACK });
    addModifier(store, { stat: MOD_STAT.GATHER_RATE, op: MOD_OP.ADD, value: 2, source: 'aura', stack: MOD_STACK.STACK });
    expect(evaluateStat(store, MOD_STAT.GATHER_RATE, 10)).toBe(13);

    // Expiry pruning
    addModifier(store, { stat: MOD_STAT.VISION, op: MOD_OP.ADD, value: 4, source: 'flare', expiresTick: 20 });
    expect(evaluateStat(store, MOD_STAT.VISION, 6, 19)).toBe(10);
    expect(evaluateStat(store, MOD_STAT.VISION, 6, 20)).toBe(6);
    expect(pruneExpiredModifiers(store, 20)).toBe(1);
    expect(pruneExpiredModifiers(store, 20)).toBe(0);
  });

  test('awardUnitXp promotes deterministically and applyPromotionModifiers + serialization round-trip cleanly', () => {
    const unit = { id: 1, xp: 0, rank: 0 };
    expect(PROMOTION_TIERS.length).toBe(4);
    expect(awardUnitXp(unit, 50)).toEqual({ promoted: false, rank: 0, xp: 50 });
    expect(awardUnitXp(unit, 55.9)).toEqual({ promoted: true, rank: 1, xp: 105 });
    expect(awardUnitXp(unit, 250)).toEqual({ promoted: true, rank: 2, xp: 355 });
    expect(awardUnitXp(unit, 300)).toEqual({ promoted: true, rank: 3, xp: 655 });
    expect(awardUnitXp(unit, -10)).toEqual({ promoted: false, rank: 3, xp: 655 });

    const store = createModifierStore();
    expect(applyPromotionModifiers(store, unit)).toBe(3);
    expect(evaluateStat(store, MOD_STAT.ATTACK, 10)).toBeCloseTo(14.5, 6);
    expect(evaluateStat(store, MOD_STAT.MAX_HP, 100)).toBeCloseTo(145, 6);
    expect(evaluateStat(store, MOD_STAT.ARMOR, 2)).toBe(5);

    const json = JSON.stringify(serializeModifierStore(store));
    const restored = deserializeModifierStore(JSON.parse(json));
    expect(evaluateStat(restored, MOD_STAT.ATTACK, 10)).toBeCloseTo(14.5, 6);
    expect(evaluateStat(restored, MOD_STAT.ARMOR, 2)).toBe(5);
    const nextId = addModifier(restored, { stat: MOD_STAT.BUILD_RATE, op: MOD_OP.MULT, value: 1.2, source: 'mason' });
    expect(typeof nextId).toBe('number');
    expect(nextId).toBeGreaterThan(3);
  });
});

describe('orderQueue FSM', () => {
  test('replace vs shift-queueing, maxLen cap, interrupt-and-resume, patrol looping, and serialization', () => {
    const unit = { id: 7 };
    expect(ensureOrderQueue(unit)).toEqual([]);
    expect(peekOrder(unit)).toBeNull();
    expect(getOrderQueueLength(unit)).toBe(0);

    // Replace mode (default)
    expect(enqueueOrder(unit, { type: ORDER_TYPES.MOVE, x: 1, y: 2 })).toBe(true);
    expect(enqueueOrder(unit, { type: ORDER_TYPES.ATTACK, targetUnitId: 99 })).toBe(true);
    expect(getOrderQueueLength(unit)).toBe(1);
    expect(peekOrder(unit).type).toBe(ORDER_TYPES.ATTACK);

    // Invalid order rejected
    expect(enqueueOrder(unit, { type: 'bogus_order' })).toBe(false);

    // Shift-queue with maxLen cap
    expect(enqueueOrder(unit, { type: ORDER_TYPES.MOVE, x: 5, y: 5 }, { shift: true, maxLen: 3 })).toBe(true);
    expect(enqueueOrder(unit, { type: ORDER_TYPES.GATHER, targetResourceId: 12 }, { shift: true, maxLen: 3 })).toBe(true);
    expect(enqueueOrder(unit, { type: ORDER_TYPES.HOLD }, { shift: true, maxLen: 3 })).toBe(false);
    expect(getOrderQueueLength(unit)).toBe(3);

    // Interrupt pushes urgent order to front and resumes prior order on advance
    expect(interruptOrder(unit, { type: ORDER_TYPES.GARRISON, targetBuildingId: 4 })).toBe(true);
    expect(peekOrder(unit).type).toBe(ORDER_TYPES.GARRISON);
    expect(advanceOrder(unit).type).toBe(ORDER_TYPES.ATTACK);
    expect(advanceOrder(unit).type).toBe(ORDER_TYPES.MOVE);
    expect(advanceOrder(unit).type).toBe(ORDER_TYPES.GATHER);
    expect(advanceOrder(unit)).toBeNull();

    // Patrol looping
    enqueueOrder(unit, {
      type: ORDER_TYPES.PATROL,
      waypoints: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }],
    });
    expect(peekOrder(unit).patrolIndex).toBe(0);
    expect(peekOrder(unit).x).toBe(0);
    expect(advanceOrder(unit).x).toBe(10);
    expect(peekOrder(unit).patrolIndex).toBe(1);
    expect(advanceOrder(unit).y).toBe(10);
    expect(peekOrder(unit).patrolIndex).toBe(2);
    expect(advanceOrder(unit).x).toBe(0);
    expect(peekOrder(unit).patrolIndex).toBe(0);

    // Serialization round-trip
    const raw = JSON.stringify(serializeOrderQueue(unit));
    const copy = { id: 8, orderQueue: deserializeOrderQueue(JSON.parse(raw)) };
    expect(copy.orderQueue).toEqual(unit.orderQueue);
    clearOrders(unit);
    expect(getOrderQueueLength(unit)).toBe(0);
    expect(getOrderQueueLength(copy)).toBe(1);
  });
});

describe('civLos ghostBuildings, visibility, and combat LOS guard', () => {
  test('records enemy building ghosts, keeps them in shroud, and clears once destroyed & re-seen', () => {
    const state = makeFoWState(32, 32, true);
    const scout = spawnCivUnit(state, { factionId: 1, typeId: 'spearman', x: 10, y: 10 });
    const enemyBld = placeCivBuilding(state, { factionId: 2, typeId: 'house', x: 12, y: 10, completed: true });

    // Tick 1: scout sees enemy building directly (visible, so NOT returned as a shroud ghost)
    updateCivLos(state, { force: true });
    expect(getGhostBuildingsForFaction(state, 1)).toEqual([]);
    expect(state._civLos.ghostBuildings.get(1)?.has(enemyBld.id)).toBe(true);

    // Move scout far away & destroy enemy building off-screen
    scout.x = 28;
    scout.y = 28;
    enemyBld.hp = 0;
    state.tick = 20;
    updateCivLos(state, { force: true });

    // Ghost persists in explored shroud
    const ghosts = getGhostBuildingsForFaction(state, 1);
    expect(ghosts.length).toBe(1);
    expect(ghosts[0].id).toBe(enemyBld.id);
    expect(ghosts[0].typeId).toBe('house');
    expect(ghosts[0].seenTick).toBe(1);

    // Move scout back to re-see the empty tile -> ghost is cleared
    scout.x = 10;
    scout.y = 10;
    state.tick = 40;
    updateCivLos(state, { force: true });
    expect(getGhostBuildingsForFaction(state, 1)).toEqual([]);
    expect(state._civLos.ghostBuildings.get(1)?.has(enemyBld.id)).toBe(false);
  });

  test('isUnitVisibleToFaction and canTargetUnitByLos respect FoW and pass through when FoW is off', () => {
    const state = makeFoWState(32, 32, true);
    spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 4, y: 4 });
    const farEnemy = spawnCivUnit(state, { factionId: 2, typeId: 'spearman', x: 25, y: 25 });
    const nearEnemy = spawnCivUnit(state, { factionId: 2, typeId: 'spearman', x: 5, y: 4 });

    updateCivLos(state, { force: true });
    expect(isUnitVisibleToFaction(state, 1, nearEnemy)).toBe(true);
    expect(canTargetUnitByLos(state, 1, nearEnemy)).toBe(true);
    expect(isUnitVisibleToFaction(state, 1, farEnemy)).toBe(false);
    expect(canTargetUnitByLos(state, 1, farEnemy)).toBe(false);

    // Allied vision reveals enemy near ally
    state.civFactions.push({ id: 3, name: 'Gamma', unlockedTechs: [], techVersion: 0 });
    setDiplomacyState(state, 1, 3, 'alliance');
    spawnCivUnit(state, { factionId: 3, typeId: 'spearman', x: 24, y: 25 });
    updateCivLos(state, { force: true });
    expect(isUnitVisibleToFaction(state, 1, farEnemy)).toBe(true);

    // Off-mode always returns true and empty ghosts
    state.settings.fogOfWar = false;
    farEnemy.x = 30;
    farEnemy.y = 30;
    expect(isUnitVisibleToFaction(state, 1, farEnemy)).toBe(true);
    expect(canTargetUnitByLos(state, 1, farEnemy)).toBe(true);
    expect(getGhostBuildingsForFaction(state, 1)).toEqual([]);
  });

  test('civCombat opt-in enforceLosTargeting skips shrouded enemies without changing default behavior', () => {
    const run = (enforceLosTargeting) => {
      const state = makeFoWState(32, 32, true);
      const shooter = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 5, y: 5 });
      shooter.attackCooldown = 0;
      shooter.stance = 'stand_ground';
      const hiddenEnemy = spawnCivUnit(state, { factionId: 2, typeId: 'spearman', x: 8, y: 5 });
      hiddenEnemy.attackCooldown = 999;
      hiddenEnemy.stance = 'stand_ground';

      // Create LOS grid where faction 1 has NOT seen tile (8, 5)
      updateCivLos(state, { force: true });
      const los = state._civLos;
      const idx = 5 * los.width + 8;
      // Clear faction 1 (slot 0) bits at enemy tile so it is hidden in fog
      los.grid[idx] &= ~0x3;

      tickCivCombat(state, null, { enforceLosTargeting });
      return state.civProjectiles.length;
    };

    // Default off -> shoots normally
    expect(run(false)).toBe(1);
    // Opt-in on -> refuses to target hidden enemy in fog
    expect(run(true)).toBe(0);
  });
});
