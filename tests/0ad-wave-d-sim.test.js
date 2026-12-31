// Protects deterministic modifier evaluation order (ADD/MULT/OVERRIDE), stacking/expiry, XP promotions and JSON round-trip.
// Covers civModifiers.js.
import { describe, expect, test } from 'bun:test';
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
