// Protects the non-enumerable unit/building registry cache, deserialization recovery and deterministic grantFactionTech behaviour.
// Covers civRegistry.js and techGates.js.
import { describe, expect, test } from 'bun:test';
import {
  getCivRegistry,
  invalidateCivRegistry,
  getUnitByIdFast,
  getUnitsByFactionFast,
  getUnitsByKindFast,
  getBuildingByIdFast,
  getBuildingsByFactionFast,
} from '../js/simulation/civ/units/civRegistry.js';
import {
  grantFactionTech,
  factionHasTech,
  getFactionTechGateMods,
} from '../js/simulation/civ/progression/techGates.js';
import {
  REGION_CHUNK_SIZE,
  createRegionMap,
  rebuildRegionMap,
  ensureRegionMap,
  markRegionChunkDirty,
  updateDirtyRegionChunks,
  areTilesReachable,
} from '../js/simulation/civ/units/civRegionMap.js';
import {
  getHighGroundMultiplier,
  tickCivCombat,
} from '../js/simulation/civ/combat/civCombat.js';
import { initCivState, spawnCivUnit, placeCivBuilding, getCivUnit, getCivBuilding } from '../js/simulation/civ/units/civUnits.js';
import { setDiplomacyState } from '../js/simulation/civ/ai/civDiplomacy.js';
import { stateChecksum } from '../js/simulation/core/save/stateChecksum.js';

function makeFlatMap(w, h, terrainHeight = 0) {
  const tiles = new Array(w * h);
  for (let i = 0; i < tiles.length; i++) {
    tiles[i] = { terrain: 'grass', height: terrainHeight, water: false };
  }
  return { width: w, height: h, tiles };
}

function makeCombatState(w = 32, h = 32, height = 0) {
  const state = {
    tick: 1,
    rngState: 12345,
    map: makeFlatMap(w, h, height),
  };
  initCivState(state);
  state.civFactions.push(
    { id: 1, name: 'Alpha', unlockedTechs: [], techVersion: 0, stockpile: { food: 100, wood: 100, gold: 100, stone: 100, iron: 100, science: 0 } },
    { id: 2, name: 'Beta', unlockedTechs: [], techVersion: 0, stockpile: { food: 100, wood: 100, gold: 100, stone: 100, iron: 100, science: 0 } },
  );
  setDiplomacyState(state, 1, 2, 'war');
  return state;
}

describe('civRegistry (persistent non-enumerable unit & building index)', () => {
  test('attaches non-enumerably, supports warm reads, invalidation, and faction/kind lookups', () => {
    const state = makeCombatState();
    const u1 = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 4, y: 4 });
    const u2 = spawnCivUnit(state, { factionId: 1, typeId: 'spearman', x: 5, y: 4 });
    const u3 = spawnCivUnit(state, { factionId: 2, typeId: 'archer', x: 10, y: 4 });
    const b1 = placeCivBuilding(state, { factionId: 1, typeId: 'watchtower', x: 2, y: 2, completed: true });

    const reg = getCivRegistry(state);
    expect(reg).not.toBeNull();
    expect(Object.keys(state)).not.toContain('_civRegistry');
    expect(reg.unitCount).toBe(3);
    expect(reg.buildingCount).toBe(1);
    expect(reg.dirty).toBe(false);
    expect(reg.tick).toBe(1);

    expect(getUnitByIdFast(state, u1.id)).toBe(u1);
    expect(getUnitByIdFast(state, 999999)).toBeNull();
    expect(getCivUnit(state, u2.id)).toBe(u2);
    expect(getBuildingByIdFast(state, b1.id)).toBe(b1);
    expect(getCivBuilding(state, b1.id)).toBe(b1);

    expect(getUnitsByFactionFast(state, 1)).toEqual([u1, u2]);
    expect(getUnitsByFactionFast(state, 2)).toEqual([u3]);
    expect(getUnitsByKindFast(state, 'archer')).toEqual([u1, u3]);
    expect(getBuildingsByFactionFast(state, 1)).toEqual([b1]);

    // Missing faction/kind return shared frozen empty array (zero alloc)
    const emptyA = getUnitsByFactionFast(state, 999);
    const emptyB = getUnitsByFactionFast(state, 888);
    expect(emptyA).toBe(emptyB);
    expect(emptyA.length).toBe(0);

    // Warm read does not rebuild even when state.tick advances
    state.tick = 42;
    const regWarm = getCivRegistry(state);
    expect(regWarm).toBe(reg);
    expect(regWarm.tick).toBe(1);

    // Explicit invalidation forces rebuild
    invalidateCivRegistry(state);
    expect(reg.dirty).toBe(true);
    const regAfter = getCivRegistry(state);
    expect(regAfter.dirty).toBe(false);
    expect(regAfter.tick).toBe(42);
  });

  test('recovers automatically from array replacement (deserialization) and first/last ID drift', () => {
    const state = {
      tick: 5,
      civUnits: [
        { id: 1, factionId: 1, typeId: 'spearman' },
        { id: 2, factionId: 1, typeId: 'archer' },
      ],
      civBuildings: [{ id: 10, factionId: 1, typeId: 'house' }],
    };
    expect(getUnitByIdFast(state, 1)?.typeId).toBe('spearman');
    expect(getBuildingByIdFast(state, 10)?.typeId).toBe('house');

    // Replace array (simulating reload/clone) with same length but different IDs
    state.tick = 6;
    state.civUnits = [
      { id: 101, factionId: 2, typeId: 'archer' },
      { id: 102, factionId: 2, typeId: 'cavalry' },
    ];
    expect(getUnitByIdFast(state, 1)).toBeNull();
    expect(getUnitByIdFast(state, 101)?.factionId).toBe(2);
    expect(getUnitsByFactionFast(state, 2).length).toBe(2);
    expect(getUnitsByFactionFast(state, 1).length).toBe(0);

    // In-place last element swap with same array reference and length
    state.civUnits[1] = { id: 202, factionId: 1, typeId: 'spearman' };
    expect(getUnitByIdFast(state, 102)).toBeNull();
    expect(getUnitByIdFast(state, 202)?.typeId).toBe('spearman');
    expect(getUnitsByFactionFast(state, 1).map((u) => u.id)).toEqual([202]);

    // First-match wins for duplicate IDs
    state.civUnits = [
      { id: 7, factionId: 1, typeId: 'first' },
      { id: 7, factionId: 2, typeId: 'second' },
    ];
    expect(getUnitByIdFast(state, 7)?.typeId).toBe('first');
  });
});

describe('grantFactionTech', () => {
  test('creates unlockedTechs when missing, bumps techVersion, stays idempotent, and invalidates techGates cache', () => {
    const state = {
      civFactions: [
        { id: 1 },
        { id: 2, unlockedTechs: new Set(), techVersion: 3 },
      ],
    };

    // Unknown faction / missing techId
    expect(grantFactionTech(state, 999, 'bronze_working')).toBe(false);
    expect(grantFactionTech(state, 1, '')).toBe(false);

    // Initial grant creates array and bumps techVersion
    expect(grantFactionTech(state, 1, 'black_powder')).toBe(true);
    expect(state.civFactions[0].unlockedTechs).toEqual(['black_powder']);
    expect(state.civFactions[0].techVersion).toBe(1);
    expect(factionHasTech(state.civFactions[0], 'black_powder')).toBe(true);

    // Idempotent duplicate grant does not bump techVersion
    expect(grantFactionTech(state, 1, 'black_powder')).toBe(false);
    expect(state.civFactions[0].unlockedTechs.length).toBe(1);
    expect(state.civFactions[0].techVersion).toBe(1);

    // Cache reflects newly granted tech immediately
    const mods = getFactionTechGateMods(state.civFactions[0]);
    expect(mods.hasAny).toBe(true);
    expect(grantFactionTech(state, 1, 'hydraulic_concrete')).toBe(true);
    expect(state.civFactions[0].techVersion).toBe(2);
    expect(getFactionTechGateMods(state.civFactions[0]).globalBuildingArmor).toBeGreaterThan(mods.globalBuildingArmor);

    // Set-backed unlockedTechs supported too
    expect(grantFactionTech(state, 2, 'bronze_working')).toBe(true);
    expect(state.civFactions[1].unlockedTechs instanceof Set).toBe(true);
    expect(state.civFactions[1].unlockedTechs.has('bronze_working')).toBe(true);
    expect(state.civFactions[1].techVersion).toBe(4);
    expect(grantFactionTech(state, 2, 'bronze_working')).toBe(false);
    expect(state.civFactions[1].techVersion).toBe(4);
  });
});

describe('civRegionMap dirty-chunk incremental rebuild', () => {
  test('matches full rebuildRegionMap bit-for-bit on wall placement and removal', () => {
    const w = REGION_CHUNK_SIZE * 4; // 64x64 => 4x4 = 16 chunks
    const h = REGION_CHUNK_SIZE * 4;
    const state = {
      map: makeFlatMap(w, h),
      civBuildings: [],
    };

    const inc = ensureRegionMap(state, 'land', 1);
    const full = createRegionMap('land');
    rebuildRegionMap(full, state, 1);
    expect(inc.componentCount).toBe(1);
    expect(inc.globalRegion).toEqual(full.globalRegion);

    // Place a vertical wall across chunk (0,0) and (0,1) sealing off the corner (0..4, 0..4)
    const wallA = { id: 1, typeId: 'wall', x: 5, y: 0, w: 1, h: 6, hp: 200, committed: true };
    const wallB = { id: 2, typeId: 'wall', x: 0, y: 5, w: 6, h: 1, hp: 200, committed: true };
    state.civBuildings.push(wallA, wallB);

    for (let y = 0; y < 6; y++) markRegionChunkDirty(state, 5, y);
    for (let x = 0; x < 6; x++) markRegionChunkDirty(state, x, 5);
    expect(inc.dirtyChunks.size).toBe(1); // 1/16 = 6.25% <= 25%

    updateDirtyRegionChunks(inc, state, 2);
    rebuildRegionMap(full, state, 2);

    expect(inc.componentCount).toBe(2);
    expect(inc.blocked).toEqual(full.blocked);
    expect(inc.terrainWalkable).toEqual(full.terrainWalkable);
    expect(inc.localRegion).toEqual(full.localRegion);
    expect(inc.globalRegion).toEqual(full.globalRegion);
    expect(areTilesReachable(inc, 1, 1, 20, 20)).toBe(false);

    // Remove the walls and incrementally rebuild the dirty chunk back to 1 component
    state.civBuildings.length = 0;
    markRegionChunkDirty(inc, 5, 0);
    updateDirtyRegionChunks(inc, state, 3);
    rebuildRegionMap(full, state, 3);

    expect(inc.componentCount).toBe(1);
    expect(inc.blocked).toEqual(full.blocked);
    expect(inc.localRegion).toEqual(full.localRegion);
    expect(inc.globalRegion).toEqual(full.globalRegion);
    expect(areTilesReachable(inc, 1, 1, 20, 20)).toBe(true);
  });

  test('stitches cross-boundary wall and falls back cleanly when >25% dirty or empty', () => {
    const w = REGION_CHUNK_SIZE * 4;
    const h = REGION_CHUNK_SIZE * 4;
    const state = {
      map: makeFlatMap(w, h),
      civBuildings: [],
    };
    const inc = createRegionMap('land');
    const full = createRegionMap('land');
    rebuildRegionMap(inc, state, 1);

    // Wall straddling chunk border between x=15 (chunk 0) and x=16 (chunk 1)
    state.civBuildings.push({ id: 3, typeId: 'wall', x: 15, y: 0, w: 2, h: 10, hp: 200, committed: true });
    state.civBuildings.push({ id: 4, typeId: 'wall', x: 0, y: 10, w: 17, h: 1, hp: 200, committed: true });
    markRegionChunkDirty(inc, 15, 0);
    markRegionChunkDirty(inc, 16, 0);
    expect(inc.dirtyChunks.size).toBe(2); // 2/16 = 12.5% <= 25%

    updateDirtyRegionChunks(inc, state, 2);
    rebuildRegionMap(full, state, 2);
    expect(inc.componentCount).toBe(2);
    expect(inc.globalRegion).toEqual(full.globalRegion);

    // >25% dirty triggers full rebuild fallback cleanly (5/16 > 25%)
    state.civBuildings.length = 0;
    for (let cx = 0; cx < 4; cx++) markRegionChunkDirty(inc, cx * REGION_CHUNK_SIZE, 0);
    markRegionChunkDirty(inc, 0, REGION_CHUNK_SIZE);
    expect(inc.dirtyChunks.size).toBe(5);
    updateDirtyRegionChunks(inc, state, 3);
    expect(inc.dirtyChunks.size).toBe(0);
    expect(inc.componentCount).toBe(1);

    // No dirty chunks marked falls back cleanly to full rebuild
    state.civBuildings.push({ id: 5, typeId: 'wall', x: 30, y: 30, w: 3, h: 3, hp: 100, committed: true });
    updateDirtyRegionChunks(inc, state, 4);
    rebuildRegionMap(full, state, 4);
    expect(inc.globalRegion).toEqual(full.globalRegion);
  });
});

describe('getHighGroundMultiplier', () => {
  test('returns 1 on flat/missing maps, grants uphill bonus, downhill penalty, and clamps to [0.85, 1.25]', () => {
    expect(getHighGroundMultiplier(null, 0, 0, 1, 1)).toBe(1);
    const flat = { map: makeFlatMap(8, 8, 2) };
    expect(getHighGroundMultiplier(flat, 1, 1, 5, 5)).toBe(1);

    const hilly = { map: makeFlatMap(8, 8, 0) };
    hilly.map.tiles[1 * 8 + 1].height = 4;
    hilly.map.tiles[1 * 8 + 2].height = 1;
    // Uphill: diff = +3 -> 1.15
    expect(getHighGroundMultiplier(hilly, 1.5, 1.5, 2.5, 1.5)).toBeCloseTo(1.15, 6);
    // Downhill: diff = -3 -> 0.85
    expect(getHighGroundMultiplier(hilly, 2.5, 1.5, 1.5, 1.5)).toBeCloseTo(0.85, 6);

    // Clamped extremes
    hilly.map.tiles[1 * 8 + 3].height = 20;
    expect(getHighGroundMultiplier(hilly, 3.5, 1.5, 2.5, 1.5)).toBe(1.25);
    expect(getHighGroundMultiplier(hilly, 2.5, 1.5, 3.5, 1.5)).toBe(0.85);

    // Elevation fallback when height is absent
    const elevState = {
      map: {
        width: 4,
        height: 4,
        tiles: Array.from({ length: 16 }, () => ({ terrain: 'grass' })),
      },
    };
    elevState.map.tiles[0].elevation = 6;
    elevState.map.tiles[1].elevation = 2;
    expect(getHighGroundMultiplier(elevState, 0.2, 0.2, 1.2, 0.2)).toBeCloseTo(1.2, 6);
    // Out of bounds
    expect(getHighGroundMultiplier(elevState, -1, 0, 1, 0)).toBe(1);
  });

  test('applies uphill bonus in live tickCivCombat damage', () => {
    const setupDuel = (srcH, dstH) => {
      const s = makeCombatState(16, 16, 0);
      s.map.tiles[4 * 16 + 4].height = srcH;
      s.map.tiles[4 * 16 + 5].height = dstH;
      const a = spawnCivUnit(s, { factionId: 1, typeId: 'spearman', x: 4.5, y: 4.5 });
      const b = spawnCivUnit(s, { factionId: 2, typeId: 'spearman', x: 5.3, y: 4.5 });
      a.attackCooldown = 0;
      b.attackCooldown = 999; // only A strikes
      const beforeHp = b.hp;
      tickCivCombat(s);
      return beforeHp - b.hp;
    };
    const flatDmg = setupDuel(0, 0);
    const uphillDmg = setupDuel(5, 0);
    const downhillDmg = setupDuel(0, 5);
    expect(uphillDmg).toBeGreaterThan(flatDmg);
    expect(downhillDmg).toBeLessThan(flatDmg);
  });
});

describe('ranged overkill tracking in tickCivCombat', () => {
  test('skips doomed nearest enemy in favor of another in-range enemy unless avoidOverkill is false', () => {
    const runVolley = (opts) => {
      const state = makeCombatState(24, 24, 0);
      // 3 archers on faction 1
      for (let i = 0; i < 3; i++) {
        const a = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 6, y: 6 + i * 0.2 });
        a.attackCooldown = 0;
        a.stance = 'stand_ground';
      }
      // Closest enemy is nearly dead (1 HP), second enemy is healthy and still in range
      const low = spawnCivUnit(state, { factionId: 2, typeId: 'spearman', x: 8, y: 6.2 });
      low.hp = 1;
      low.attackCooldown = 999;
      low.stance = 'stand_ground';
      const healthy = spawnCivUnit(state, { factionId: 2, typeId: 'spearman', x: 10, y: 6.2 });
      healthy.hp = 100;
      healthy.attackCooldown = 999;
      healthy.stance = 'stand_ground';

      tickCivCombat(state, null, opts);
      const lowHits = state.civProjectiles.filter((p) => p.targetUnitId === low.id).length;
      const healthyHits = state.civProjectiles.filter((p) => p.targetUnitId === healthy.id).length;
      return { lowHits, healthyHits, total: state.civProjectiles.length };
    };

    const smart = runVolley();
    expect(smart.total).toBe(3);
    expect(smart.lowHits).toBe(1);
    expect(smart.healthyHits).toBe(2);

    const naive = runVolley({ avoidOverkill: false });
    expect(naive.total).toBe(3);
    expect(naive.lowHits).toBe(3);
    expect(naive.healthyHits).toBe(0);
  });

  test('still fires at the sole doomed enemy when no other in-range target exists', () => {
    const state = makeCombatState(24, 24, 0);
    const a1 = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 6, y: 6 });
    const a2 = spawnCivUnit(state, { factionId: 1, typeId: 'archer', x: 6, y: 6.4 });
    a1.attackCooldown = 0;
    a2.attackCooldown = 0;
    const sole = spawnCivUnit(state, { factionId: 2, typeId: 'spearman', x: 8, y: 6.2 });
    sole.hp = 1;
    sole.attackCooldown = 999;
    sole.stance = 'stand_ground';

    tickCivCombat(state);
    expect(state.civProjectiles.length).toBe(2);
    expect(state.civProjectiles.every((p) => p.targetUnitId === sole.id)).toBe(true);
  });
});

describe('stateChecksum sensitivity to civWarStats & civTreasures', () => {
  test('unchanged when absent/empty, sensitive to mutations and order-independent', () => {
    const base = { tick: 10, dayCounter: 1, rngState: 77, nextId: 5 };
    const csBase = stateChecksum(base);

    expect(stateChecksum({ ...base, civWarStats: { byFaction: {} } })).toBe(csBase);
    expect(stateChecksum({ ...base, civTreasures: [] })).toBe(csBase);

    // civWarStats hashing + key-order independence
    const wsA = {
      ...base,
      civWarStats: {
        byFaction: {
          '2': { kills: 1, deaths: 3, damageDealt: 45, damageTaken: 120, healingDone: 0, attritionBlocked: 0, buildingsCaptured: 0, killsByClass: { infantry: 1 } },
          '1': { kills: 3, deaths: 1, damageDealt: 120, damageTaken: 45, healingDone: 10, attritionBlocked: 5, buildingsCaptured: 1, killsByClass: { ranged: 1, infantry: 2 } },
        },
      },
    };
    const wsB = {
      ...base,
      civWarStats: {
        byFaction: {
          '1': { kills: 3, deaths: 1, damageDealt: 120, damageTaken: 45, healingDone: 10, attritionBlocked: 5, buildingsCaptured: 1, killsByClass: { infantry: 2, ranged: 1 } },
          '2': { kills: 1, deaths: 3, damageDealt: 45, damageTaken: 120, healingDone: 0, attritionBlocked: 0, buildingsCaptured: 0, killsByClass: { infantry: 1 } },
        },
      },
    };
    const csWsA = stateChecksum(wsA);
    expect(csWsA).not.toBe(csBase);
    expect(stateChecksum(wsB)).toBe(csWsA);

    wsA.civWarStats.byFaction['1'].kills = 4;
    expect(stateChecksum(wsA)).not.toBe(csWsA);

    // civTreasures hashing
    const trState = {
      ...base,
      civTreasures: [{ id: 1, x: 5.5, y: 8.25, label: 'relic', taken: false, resources: { gold: 50, food: 25 } }],
    };
    const csTr = stateChecksum(trState);
    expect(csTr).not.toBe(csBase);

    trState.civTreasures[0].taken = true;
    expect(stateChecksum(trState)).not.toBe(csTr);
  });
});
