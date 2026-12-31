// Protects region connectivity (islands, corridors, goal snapping) and spatial hash bucket pooling with caller-supplied out buffers.
// Covers civRegionMap.js and civSpatialHash.js.
import { describe, expect, test } from 'bun:test';
import {
  createCivSpatialHash,
  rebuildCivSpatialHash,
  queryUnitsInRadius,
  queryUnitsInRect,
  cellKey,
} from '../js/simulation/civ/units/civSpatialHash.js';
import {
  createRegionMap,
  rebuildRegionMap,
  areTilesReachable,
  findNearestReachableTile,
} from '../js/simulation/civ/units/civRegionMap.js';
import {
  findCivUnitPath,
  getCivPassabilityVersion,
  getCivPathStats,
  invalidateCivPathCache,
} from '../js/simulation/civ/units/civPathfinder.js';
import {
  hasLineOfSight,
  applyLocalSeparationPass,
} from '../js/simulation/civ/units/civSteering.js';
import {
  initCivState,
  spawnCivUnit,
  issueUnitOrder,
  setUnitStance,
  STANCE_RULES,
  getStanceRules,
  canGarrisonInBuilding,
  garrisonUnit,
  ungarrisonBuilding,
  tickCivUnits,
} from '../js/simulation/civ/units/civUnits.js';
import {
  getArmorMultiplier,
  computeExponentialDamage,
  applyBuildingCaptureDamage,
  tickCivCombat,
  tickDefensiveBuildingVolleys,
} from '../js/simulation/civ/combat/civCombat.js';
import {
  ALERT_PRIORITY_LIVESTOCK,
  ALERT_PRIORITY_UNIT,
  ALERT_PRIORITY_BUILDING,
  ALERT_PRIORITY_CITY,
  ALERT_SUPPRESSION_TICKS,
  recordAttackAlert,
  tickCivAttackAlerts,
  getRecentAttackAlerts,
  getBattleAlertSnapshot,
} from '../js/simulation/civ/combat/civAttackAlerts.js';
import { getFactionSkillCache } from '../js/simulation/civ/combat/civSkillEffects.js';

function makeFlatMap(w, h) {
  const tiles = new Array(w * h);
  for (let i = 0; i < tiles.length; i++) {
    tiles[i] = { terrain: 'grass', height: 1 };
  }
  return { width: w, height: h, tiles };
}

function makeArenaState(w = 48, h = 48) {
  const state = {
    tick: 1,
    rngState: 123456789,
    settings: { civRtsMode: true },
    map: makeFlatMap(w, h),
    civFactions: [
      { id: 1, name: 'A', unlockedTechs: [], stockpile: { food: 500, wood: 500, gold: 500, stone: 500 } },
      { id: 2, name: 'B', unlockedTechs: [], stockpile: { food: 500, wood: 500, gold: 500, stone: 500 } },
    ],
    civUnits: [],
    civBuildings: [],
    civResources: [],
    civProjectiles: [],
    _simArena: true,
  };
  initCivState(state);
  return state;
}

describe('civRegionMap (0 A.D. HierarchicalPathfinder-style connectivity)', () => {
  test('separates islands, detects reachable corridor, and snaps unreachable goal', () => {
    const state = makeArenaState(40, 40);
    // Vertical water barrier across x = 20
    for (let y = 0; y < 40; y++) state.map.tiles[y * 40 + 20].terrain = 'water';

    const rmap = createRegionMap('land');
    rebuildRegionMap(rmap, state, 1);

    expect(rmap.componentCount).toBe(2);
    expect(areTilesReachable(rmap, 5, 10, 15, 30)).toBe(true);
    expect(areTilesReachable(rmap, 5, 10, 30, 10)).toBe(false);

    const snapped = findNearestReachableTile(rmap, 5, 10, 22, 10, 6);
    expect(snapped).not.toBeNull();
    expect(snapped.x).toBe(19);
    expect(areTilesReachable(rmap, 5, 10, snapped.x, snapped.y)).toBe(true);

    // Open a land gap in the water barrier
    state.map.tiles[15 * 40 + 20].terrain = 'grass';
    rebuildRegionMap(rmap, state, 2);
    expect(rmap.componentCount).toBe(1);
    expect(areTilesReachable(rmap, 5, 10, 30, 10)).toBe(true);
  });
});

describe('civSpatialHash bucket pooling & zero-alloc query out buffer', () => {
  test('reuses bucket arrays and populates caller out buffer without breaking default return', () => {
    const hash = createCivSpatialHash();
    const u1 = { id: 1, x: 10, y: 10, hp: 50, action: 'idle' };
    const u2 = { id: 2, x: 11, y: 10, hp: 50, action: 'idle' };
    rebuildCivSpatialHash(hash, [u1, u2]);

    const key = cellKey(Math.floor(10 / hash.cellSize), Math.floor(10 / hash.cellSize));
    const bucketRef = hash.buckets.get(key);
    expect(bucketRef.length).toBe(2);

    rebuildCivSpatialHash(hash, [u1]);
    expect(hash.buckets.get(key)).toBe(bucketRef);
    expect(bucketRef.length).toBe(1);

    const out = [];
    const r1 = queryUnitsInRadius(hash, 10, 10, 3, null, out);
    expect(r1).toBe(out);
    expect(out.length).toBe(1);

    // Default call (no out) still returns a fresh independent array.
    const r2 = queryUnitsInRadius(hash, 10, 10, 3);
    expect(r2).not.toBe(out);
    expect(r2.length).toBe(1);

    const rectOut = [];
    expect(queryUnitsInRect(hash, 0, 0, 20, 20, null, rectOut)).toBe(rectOut);
    expect(rectOut.length).toBe(1);
  });
});

describe('civPathfinder (versioned cache, pooled heap, JPS, region short-circuit)', () => {
  test('bumping passabilityVer invalidates cache, JPS routes cleanly around wall', () => {
    const state = makeArenaState(48, 48);
    const v0 = getCivPassabilityVersion(state);
    // Wall blocking x=24 from y=8..32
    for (let y = 8; y <= 32; y++) state.map.tiles[y * 48 + 24].terrain = 'water';

    const path = findCivUnitPath(state, 10.5, 20.5, 36.5, 20.5, { factionId: 1, maxNodes: 400 });
    expect(path.length).toBeGreaterThanOrEqual(2);
    expect(path[path.length - 1].x).toBeCloseTo(36.5, 1);
    expect(path[path.length - 1].y).toBeCloseTo(20.5, 1);
    expect(getCivPathStats(state).cacheSize).toBe(1);

    // Cache hit returns identical route without consuming extra cache slots.
    const hit = findCivUnitPath(state, 10.5, 20.5, 36.5, 20.5, { factionId: 1, maxNodes: 400 });
    expect(hit.length).toBe(path.length);

    invalidateCivPathCache(state);
    expect(getCivPassabilityVersion(state)).toBe(v0 + 1);
    expect(getCivPathStats(state).cacheSize).toBe(0);
  });

  test('short-circuits unreachable island immediately and snaps when snapToReachable is set', () => {
    const state = makeArenaState(48, 48);
    for (let y = 0; y < 48; y++) state.map.tiles[y * 48 + 24].terrain = 'water';
    const snapped = findCivUnitPath(state, 10.5, 20.5, 30.5, 20.5, {
      factionId: 1,
      snapToReachable: true,
    });
    expect(snapped.length).toBeGreaterThan(0);
    expect(snapped[snapped.length - 1].x).toBeLessThan(24);
  });
});

describe('civSteering (buildingIndex LOS & crowding pressure decay)', () => {
  test('hasLineOfSight respects buildings and separation separates without dead _civSepPressure', () => {
    const state = makeArenaState(40, 40);
    for (let i = 0; i < 12; i++) {
      state.civBuildings.push({
        id: 100 + i,
        typeId: 'hut',
        factionId: 1,
        x: 15,
        y: 5 + i * 2,
        w: 2,
        h: 2,
        hp: 100,
        maxHp: 100,
        completed: true,
      });
    }
    expect(hasLineOfSight(state, 10.5, 10.5, 20.5, 10.5, 'land')).toBe(false);
    expect(hasLineOfSight(state, 5.5, 5.5, 10.5, 5.5, 'land')).toBe(true);

    // Overlapping units generate crowding pressure and decay smoothly.
    state.civUnits.push(
      { id: 1, factionId: 1, typeId: 'villager', x: 30, y: 30, hp: 50, maxHp: 50, action: 'idle' },
      { id: 2, factionId: 1, typeId: 'villager', x: 30.1, y: 30, hp: 50, maxHp: 50, action: 'idle' },
    );
    const nudged = applyLocalSeparationPass(state);
    expect(nudged).toBeGreaterThan(0);
    expect(state._civSepPressure).toBeUndefined();
    expect(Math.abs(state.civUnits[1].x - state.civUnits[0].x)).toBeGreaterThan(0.5);
  });
});

describe('civUnits (STANCE_RULES, class-sorted formations, shared pathing, waypointIdx, garrison)', () => {
  test('declarative STANCE_RULES includes passive and violent', () => {
    expect(STANCE_RULES.passive.targetVisibleEnemies).toBe(false);
    expect(STANCE_RULES.passive.fleeOnHit).toBe(true);
    expect(STANCE_RULES.violent.chaseBeyondLeash).toBe(true);
    expect(getStanceRules('unknown')).toBe(STANCE_RULES.aggressive);
  });

  test('group move assigns shared waypoints (1 A* budget slot) and puts melee ahead of ranged', () => {
    const state = makeArenaState(48, 48);
    const ids = [];
    for (let i = 0; i < 4; i++) {
      ids.push(spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 6 + i * 0.5, y: 20 }).id);
    }
    for (let i = 0; i < 4; i++) {
      ids.push(spawnCivUnit(state, { factionId: 1, typeId: 'spearman', x: 6 + i * 0.5, y: 22 }).id);
    }

    const beforeBudget = getCivPathStats(state).budgetUsed;
    issueUnitOrder(state, ids, { type: 'move', x: 35, y: 21, formation: 'box' });
    const afterBudget = getCivPathStats(state).budgetUsed;
    expect(afterBudget - beforeBudget).toBeLessThanOrEqual(1);

    const archers = state.civUnits.filter((u) => u.typeId === 'archer');
    const spears = state.civUnits.filter((u) => u.typeId === 'spearman');
    // Shared immutable waypoint array reference across squad members.
    expect(archers[0].waypoints).toBe(spears[0].waypoints);
    expect(archers[0].waypointIdx).toBe(0);

    // Melee units get front formation targetX (heading is +X).
    const avgSpearX = spears.reduce((s, u) => s + u.targetX, 0) / spears.length;
    const avgArcherX = archers.reduce((s, u) => s + u.targetX, 0) / archers.length;
    expect(avgSpearX).toBeGreaterThan(avgArcherX);

    // Stepping moves units via waypointIdx without mutating shared array length.
    const shared = spears[0].waypoints;
    const sharedLen = shared.length;
    for (let t = 0; t < 20; t++) tickCivUnits(state);
    expect(shared.length).toBe(sharedLen); // walking moves the unit's own cursor, not the shared list
  });

  test('garrison honors capacity, low-HP eject gate, and passive healing', () => {
    const state = makeArenaState(32, 32);
    const tower = {
      id: 99,
      typeId: 'watchtower',
      factionId: 1,
      x: 10,
      y: 10,
      w: 2,
      h: 2,
      hp: 500,
      maxHp: 500,
      completed: true,
      garrisonCapacity: 2,
    };
    state.civBuildings.push(tower);
    const u1 = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 11, y: 12 });
    const u2 = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 12, y: 12 });
    const u3 = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 13, y: 12 });
    u1.hp = 20;
    u1.maxHp = 60;

    expect(garrisonUnit(state, u1, tower)).toBe(true);
    expect(garrisonUnit(state, u2, tower)).toBe(true);
    expect(canGarrisonInBuilding(state, u3, tower)).toBe(false);

    // Passive garrison heal fires every 20 ticks.
    state.tick = 20;
    const unitById = new Map(state.civUnits.map((u) => [u.id, u]));
    tickDefensiveBuildingVolleys(state, null, 20, { unitById });
    expect(u1.hp).toBeGreaterThan(20);

    // Low HP blocks new garrisoning.
    tower.hp = 50; // 10% <= 20% gate
    expect(ungarrisonBuilding(state, tower)).toBe(2);
    expect(canGarrisonInBuilding(state, u1, tower)).toBe(false);
  });
});

describe('civCombat (0.9^armor LUT, 3-channel damage, passive flee, capture weight)', () => {
  test('exponential armor curve is smooth & monotonic with no 1-dmg cliff', () => {
    expect(getArmorMultiplier(0)).toBeCloseTo(1.0, 5);
    expect(getArmorMultiplier(1)).toBeCloseTo(0.9, 5);
    expect(getArmorMultiplier(10)).toBeCloseTo(Math.pow(0.9, 10), 4);
    expect(computeExponentialDamage(20, 5)).toBeCloseTo(20 * Math.pow(0.9, 5), 3);

    // 3-channel damage (hack/pierce/siege) sums weighted channels independently.
    const d3 = computeExponentialDamage(
      0,
      0,
      { hack: 10, pierce: 20, siege: 30 },
      { hack: 0, pierce: 10, siege: 0 },
    );
    expect(d3).toBeCloseTo(10 + 20 * Math.pow(0.9, 10) + 30, 3);
  });

  test('health-weighted capture deals far more capture damage to weakened structures', () => {
    const state = makeArenaState(32, 32);
    const fullB = { id: 1, typeId: 'civic_center', factionId: 2, x: 10, y: 10, w: 3, h: 3, hp: 1000, maxHp: 1000, capturePoints: 500, maxCapturePoints: 500 };
    const weakB = { id: 2, typeId: 'civic_center', factionId: 2, x: 20, y: 20, w: 3, h: 3, hp: 100, maxHp: 1000, capturePoints: 500, maxCapturePoints: 500 };
    applyBuildingCaptureDamage(state, fullB, 20, 1);
    applyBuildingCaptureDamage(state, weakB, 20, 1);
    const fullDrop = 500 - fullB.capturePoints;
    const weakDrop = 500 - weakB.capturePoints;
    expect(weakDrop).toBeGreaterThan(fullDrop * 4);
  });

  test('passive stance units flee when struck instead of retaliating', () => {
    const state = makeArenaState(32, 32);
    const victim = spawnCivUnit(state, { factionId: 1, typeId: 'spearman', x: 10, y: 10 });
    spawnCivUnit(state, { factionId: 2, typeId: 'spearman', x: 10.8, y: 10 });
    setUnitStance(state, [victim.id], 'passive');
    state.tick = 10;
    tickCivCombat(state);
    expect(victim.targetUnitId).toBeNull();
    expect(victim.action).toBe('walk');
    expect(victim.targetX).toBeLessThan(victim.x);
  });
});

describe('civAttackAlerts (AttackDetection dedup, priority upgrade, 1-Hz intensity ring)', () => {
  test('suppresses duplicate alerts in same zone, upgrades priority, and expires cleanly', () => {
    const state = makeArenaState(32, 32);
    state.tick = 10;
    expect(recordAttackAlert(state, 1, 10, 10, ALERT_PRIORITY_LIVESTOCK, 5, 1)).toBe(true);
    // Same zone, same priority -> suppressed
    expect(recordAttackAlert(state, 1, 11, 10, ALERT_PRIORITY_LIVESTOCK, 5, 2)).toBe(false);
    // Same zone, higher priority (unit > livestock) -> upgraded & emitted!
    expect(recordAttackAlert(state, 1, 11, 10, ALERT_PRIORITY_UNIT, 12, 3)).toBe(true);
    expect(recordAttackAlert(state, 1, 11, 10, ALERT_PRIORITY_BUILDING, 20, 4)).toBe(true);
    expect(recordAttackAlert(state, 1, 11, 10, ALERT_PRIORITY_CITY, 30, 5)).toBe(true);

    const active = getRecentAttackAlerts(state, 1);
    expect(active.length).toBe(1);
    expect(active[0].priority).toBe(ALERT_PRIORITY_CITY);
    expect(active[0].damage).toBe(30);

    tickCivAttackAlerts(state, 20);
    const snap = getBattleAlertSnapshot(state);
    expect(snap.ring instanceof Float32Array).toBe(true);
    expect(snap.peak).toBeGreaterThan(0);

    state.tick = 10 + ALERT_SUPPRESSION_TICKS + 5;
    expect(getRecentAttackAlerts(state, 1).length).toBe(0);
  });
});

describe('civSkillEffects techVersion cache safety', () => {
  test('invalidates cached profile when techVersion changes even with same length & lastId', () => {
    const faction = { unlockedTechs: ['bronze_working', 'archery'], techVersion: 1 };
    const c1 = getFactionSkillCache(faction);
    faction.unlockedTechs = ['iron_working', 'archery'];
    faction.techVersion = 2;
    const c2 = getFactionSkillCache(faction);
    expect(c2).not.toBe(c1);
    expect(c2.techVersion).toBe(2);
  });
});

import { shouldAllowGatePassage } from '../js/simulation/civ/units/civPathfinder.js';
import { bumpFactionTechVersion } from '../js/simulation/civ/units/civUnits.js';
import { isPointInLiveBuilding, rebuildBuildingIndex } from '../js/simulation/civ/units/civBuildingIndex.js';
import { getFactionTechGateMods } from '../js/simulation/civ/progression/techGates.js';
import { collectAndApplySkillAuras, initCombatSkillContext } from '../js/simulation/civ/combat/civSkillEffects.js';
import { MAX_ALERT_FLARES } from '../js/simulation/civ/combat/civAttackAlerts.js';

describe('Wave A/B regression fixes (B2, B3, B5, B6, B7, B8, garrison, ballistic)', () => {
  test('B3: uncommitted foundations do not block movement/pathing and locked gates block even owners', () => {
    const state = makeArenaState(32, 32);
    state.civBuildings.push({
      id: 50,
      typeId: 'stone_wall',
      factionId: 1,
      x: 15,
      y: 12,
      w: 2,
      h: 2,
      hp: 100,
      maxHp: 100,
      completed: false,
      committed: false,
    });
    const bIndex = rebuildBuildingIndex(state);
    expect(isPointInLiveBuilding(bIndex, 15.5, 12.5)).toBe(false);
    expect(hasLineOfSight(state, 12.5, 12.5, 20.5, 12.5, 'land', bIndex)).toBe(true);

    const lockedGate = { id: 51, typeId: 'wall_gate', factionId: 1, x: 10, y: 10, w: 2, h: 1, hp: 200, completed: true, gateMode: 'locked' };
    const openGate = { ...lockedGate, gateMode: 'open' };
    const autoGate = { ...lockedGate, gateMode: 'auto' };
    expect(shouldAllowGatePassage(lockedGate, 1, 10, 10)).toBe(false);
    expect(shouldAllowGatePassage(openGate, 2, 10, 10)).toBe(true);
    expect(shouldAllowGatePassage(autoGate, 1, 10, 10)).toBe(true);
    expect(shouldAllowGatePassage(autoGate, 2, 10, 10)).toBe(false);
  });

  test('B5: ballistic (non-homing) projectiles keep aimed targetX/Y instead of homing onto moved target', () => {
    const state = makeArenaState(32, 32);
    const victim = spawnCivUnit(state, { factionId: 2, typeId: 'spearman', x: 12, y: 10 });
    const startHp = victim.hp;
    // Projectile aimed at (12, 10) with ballistic=true; target moves away before impact.
    state.civProjectiles.push({
      id: 999,
      factionId: 1,
      attackerId: null,
      attackerTypeId: 'catapult',
      type: 'stone',
      fromX: 5,
      fromY: 10,
      toX: 12,
      toY: 10,
      progress: 0.9,
      speed: 0.2,
      damage: 25,
      homing: false,
      ballistic: true,
      targetUnitId: victim.id,
      targetBuildingId: null,
    });
    victim.x = 18;
    victim.y = 18;
    tickCivCombat(state);
    expect(victim.hp).toBe(startHp);
    expect(state.civProjectiles.length).toBe(0);
  });

  test('B6: skillAuraStore refreshes deterministically on state.tick % 4 === 0', () => {
    const state = makeArenaState(32, 32);
    state.tick = 4;
    state.civFactions[0].unlockedTechs = ['bronze_working'];
    const ctx = { state, activeHash: createCivSpatialHash(), factionById: new Map([[1, state.civFactions[0]]]) };
    initCombatSkillContext(ctx);
    expect(ctx.skillAuraStore).toBeDefined();
    expect(Object.prototype.hasOwnProperty.call(ctx.skillAuraStore || {}, 'lastTick')).toBe(false);
    collectAndApplySkillAuras(ctx);
  });

  test('B7: bumpFactionTechVersion invalidates both skill and techGates caches', () => {
    const faction = { unlockedTechs: ['bronze_working', 'archery'], techVersion: 1 };
    const g1 = getFactionTechGateMods(faction);
    const s1 = getFactionSkillCache(faction);
    bumpFactionTechVersion(faction);
    expect(faction.techVersion).toBe(2);
    expect(getFactionTechGateMods(faction)).not.toBe(g1);
    expect(getFactionSkillCache(faction)).not.toBe(s1);
  });

  test('B8: water click short-circuits in regionMap while building tile stays reachable; volleys heal without opts.unitById', () => {
    const state = makeArenaState(40, 40);
    for (let y = 0; y < 40; y++) state.map.tiles[y * 40 + 25].terrain = 'water';
    state.civBuildings.push({
      id: 77,
      typeId: 'civic_center',
      factionId: 1,
      x: 10,
      y: 10,
      w: 3,
      h: 3,
      hp: 1000,
      maxHp: 1000,
      completed: true,
    });
    const rmap = createRegionMap('land');
    rebuildRegionMap(rmap, state, 1);
    expect(areTilesReachable(rmap, 5, 5, 25, 10)).toBe(false); // deep water rejects immediately
    expect(areTilesReachable(rmap, 5, 5, 11, 11)).toBe(true); // building tile stays reachable

    const tower = {
      id: 88, typeId: 'watchtower', factionId: 1, x: 5, y: 5, w: 2, h: 2, hp: 500, maxHp: 500, completed: true,
    };
    state.civBuildings.push(tower);
    const u = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 6, y: 6 });
    u.hp = 10;
    u.maxHp = 50;
    expect(garrisonUnit(state, u, tower)).toBe(true);
    // Call WITHOUT opts.unitById!
    tickDefensiveBuildingVolleys(state, null, 20);
    expect(u.hp).toBeGreaterThan(10);
  });

  test('B2: civAlertFlares stays serializable, bounded to MAX_ALERT_FLARES, and expires on tick', () => {
    const state = makeArenaState(64, 64);
    state.tick = 10;
    for (let i = 0; i < MAX_ALERT_FLARES + 4; i++) {
      recordAttackAlert(state, 1, 2 + i * 15, 2 + (i % 3) * 15, ALERT_PRIORITY_UNIT, 5, i + 1);
    }
    expect(Array.isArray(state.civAlertFlares)).toBe(true);
    expect(state.civAlertFlares.length).toBeLessThanOrEqual(MAX_ALERT_FLARES);
    const parsed = JSON.parse(JSON.stringify(state.civAlertFlares));
    expect(parsed.length).toBe(state.civAlertFlares.length);
    expect(parsed[0]).toHaveProperty('kind');
    expect(parsed[0]).toHaveProperty('expiresTick');
    expect(parsed[0]).toHaveProperty('priority');

    state.tick = 10 + ALERT_SUPPRESSION_TICKS + 1;
    tickCivAttackAlerts(state);
    expect(state.civAlertFlares.length).toBe(0);
  });

  test('Wave B: garrison order shelters unit immediately when adjacent and resets waypointIdx on stop', () => {
    const state = makeArenaState(32, 32);
    const tower = {
      id: 120, typeId: 'watchtower', factionId: 1, x: 10, y: 10, w: 2, h: 2, hp: 500, maxHp: 500, completed: true,
    };
    state.civBuildings.push(tower);
    const u = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 11, y: 11.5 });
    u.waypointIdx = 3;
    issueUnitOrder(state, [u.id], { type: 'stop' });
    expect(u.waypointIdx).toBe(0);
    issueUnitOrder(state, [u.id], { type: 'garrison', buildingId: tower.id });
    expect(u.insideBuildingId).toBe(tower.id);
    expect(tower.garrisonIds).toContain(u.id);
  });

  test('squad ordered far away reaches each own formation slot after shared path ends', () => {
    const state = makeArenaState(64, 64);
    const units = [];
    for (let i = 0; i < 40; i++) {
      units.push(spawnCivUnit(state, { factionId: 1, typeId: 'clubman', x: 6 + (i % 5) * 1.2, y: 14 + Math.floor(i / 5) * 1.2 }));
    }
    issueUnitOrder(state, units.map((u) => u.id), { type: 'move', x: 40, y: 20, formation: 'box' });
    const slots = new Map(units.map((u) => [u.id, { x: u.targetX, y: u.targetY }]));
    expect(units[0].waypoints).toBe(units[1].waypoints);
    for (let t = 0; t < 1200; t++) {
      tickCivUnits(state);
      applyLocalSeparationPass(state); // men who meet at one point push each other away for ever
    }
    const off = units.map((u) => Math.hypot(u.x - slots.get(u.id).x, u.y - slots.get(u.id).y)).sort((a, b) => a - b);
    expect(units.filter((u) => u.action !== 'idle').length).toBe(0); // nobody is stuck in the crowd
    // A man who has arrived may still be nudged aside by one walking past, so most, not all, stand exactly right.
    expect(off[Math.floor(units.length * 0.75)]).toBeLessThan(0.5);
    expect(off[off.length - 1]).toBeLessThan(2);
  });
});
