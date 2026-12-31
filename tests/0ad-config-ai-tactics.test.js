// Protects civ config normalization, check-civ-config.js --strict passing, matching techReq/techRequired fields and battle-lab unit separation.
// Covers js/config/civ/civUnits.js and tools/checks/check-civ-config.js.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import {
  CIV_BUILDINGS,
  CIV_UNIT_TYPES,
  CIV_UNIT_BY_ID,
  CIV_BATTLE_LAB_UNITS,
} from '../js/config/civ/civUnits.js';
import { campaignTechById } from '../js/config/civ/campaignResearch.js';
import {
  AI_TACTIC_STATES,
  AI_TACTIC_ACTIONS,
  createAiTacticsState,
  stepAiTactics,
  scoreAiAttackTarget,
  selectAiAttackTarget,
  serializeAiTactics,
  deserializeAiTactics,
} from '../js/simulation/civ/ai/aiTactics.js';

describe('civ config normalization', () => {
  test('check-civ-config.js --strict passes with 0 errors and 0 warnings', () => {
    const res = spawnSync(process.execPath, ['tools/checks/check-civ-config.js', '--strict'], {
      encoding: 'utf8',
    });
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(res.stdout).toContain('summary: 0 error(s), 0 warning(s), 1 campaign-only ref(s)');
    expect(res.stdout).toContain("building:animal_pen.techReq -> 'domestication_and_plow'");
  });

  test('all buildings expose matching own techReq and techRequired properties', () => {
    expect(CIV_BUILDINGS.length).toBeGreaterThan(0);
    for (const b of CIV_BUILDINGS) {
      expect(Object.prototype.hasOwnProperty.call(b, 'techReq'), b.id + ' techReq').toBe(true);
      expect(Object.prototype.hasOwnProperty.call(b, 'techRequired'), b.id + ' techRequired').toBe(true);
      expect(b.techReq, b.id + ' parity').toBe(b.techRequired);
    }
    const animalPen = CIV_BUILDINGS.find((b) => b.id === 'animal_pen');
    expect(animalPen.techReq).toBe('domestication_and_plow');
    expect(animalPen.techRequired).toBe('domestication_and_plow');
    expect(campaignTechById.has('domestication_and_plow')).toBe(true);
  });

  test('battle-lab units stay in CIV_UNIT_BY_ID and outside CIV_UNIT_TYPES', () => {
    const campaignIds = new Set(CIV_UNIT_TYPES.map((u) => u.id));
    const expectedIds = ['stone_age_archer', 'oldman', 'shaman', 'chieftain'];
    expect(CIV_BATTLE_LAB_UNITS.map((u) => u.id)).toEqual(expectedIds);
    for (const entry of CIV_BATTLE_LAB_UNITS) {
      expect(entry.battleLabOnly).toBe(true);
      expect(campaignIds.has(entry.id)).toBe(false);
      expect(CIV_UNIT_BY_ID[entry.id]).toBe(entry);
    }
  });
});

describe('aiTactics FSM', () => {
  test('module stays pure without DOM globals or Math.random', () => {
    const raw = readFileSync('js/simulation/civ/ai/aiTactics.js', 'utf8');
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(/\bMath\.random\b/.test(code)).toBe(false);
    expect(/\b(document|window|localStorage|requestAnimationFrame)\b/.test(code)).toBe(false);
  });

  test('transitions GATHERING -> STAGING -> ATTACKING -> RETREATING -> GATHERING', () => {
    let tactics = createAiTacticsState({ tick: 0, rallyX: 10, rallyY: 12 });
    const initialRef = tactics;

    // Below minArmy stays in GATHERING and does not mutate input state.
    const d0 = stepAiTactics(tactics, {
      tick: 10,
      armyCount: 5,
      minArmy: 6,
      targetX: 80,
      targetY: 75,
    });
    expect(d0.state).toBe(AI_TACTIC_STATES.GATHERING);
    expect(d0.prevState).toBe(AI_TACTIC_STATES.GATHERING);
    expect(d0.action).toBe(AI_TACTIC_ACTIONS.GATHER);
    expect(initialRef.lastTick).toBe(0);
    tactics = d0.nextState;

    // Reaching minArmy with target enters STAGING.
    const d1 = stepAiTactics(tactics, {
      tick: 20,
      armyCount: 6,
      minArmy: 6,
      rallyX: 10,
      rallyY: 12,
      targetX: 80,
      targetY: 75,
      maxStagingTicks: 100,
    });
    expect(d1.state).toBe(AI_TACTIC_STATES.STAGING);
    expect(d1.prevState).toBe(AI_TACTIC_STATES.GATHERING);
    expect(d1.action).toBe(AI_TACTIC_ACTIONS.STAGE);
    expect(d1.targetX).toBe(10);
    expect(d1.targetY).toBe(12);
    expect(d1.enteredAtTick).toBe(20);
    tactics = d1.nextState;

    // Readiness threshold ceil(6 * 1.15) = 7 launches ATTACKING immediately.
    const d2 = stepAiTactics(tactics, {
      tick: 35,
      armyCount: 7,
      minArmy: 6,
      maxStagingTicks: 100,
    });
    expect(d2.state).toBe(AI_TACTIC_STATES.ATTACKING);
    expect(d2.prevState).toBe(AI_TACTIC_STATES.STAGING);
    expect(d2.action).toBe(AI_TACTIC_ACTIONS.ATTACK);
    expect(d2.targetX).toBe(80);
    expect(d2.targetY).toBe(75);
    expect(d2.enteredAtTick).toBe(35);
    expect(d2.nextState.peakArmy).toBe(7);
    expect(d2.nextState.waveCount).toBe(1);
    tactics = d2.nextState;

    // Peak grows as reinforcements arrive.
    const d3 = stepAiTactics(tactics, { tick: 50, armyCount: 10, retreatRatio: 0.4 });
    expect(d3.state).toBe(AI_TACTIC_STATES.ATTACKING);
    expect(d3.prevState).toBe(AI_TACTIC_STATES.ATTACKING);
    expect(d3.enteredAtTick).toBe(35);
    expect(d3.nextState.peakArmy).toBe(10);
    tactics = d3.nextState;

    // Falling to floor(10 * 0.4) = 4 triggers RETREATING toward rally.
    const d4 = stepAiTactics(tactics, { tick: 70, armyCount: 4, retreatRatio: 0.4 });
    expect(d4.state).toBe(AI_TACTIC_STATES.RETREATING);
    expect(d4.prevState).toBe(AI_TACTIC_STATES.ATTACKING);
    expect(d4.action).toBe(AI_TACTIC_ACTIONS.RETREAT);
    expect(d4.targetX).toBe(10);
    expect(d4.targetY).toBe(12);
    expect(d4.enteredAtTick).toBe(70);
    tactics = d4.nextState;

    // Before cooldown and away from rally stays RETREATING.
    const d5 = stepAiTactics(tactics, {
      tick: 120,
      armyCount: 4,
      retreatCooldownTicks: 200,
      armyX: 50,
      armyY: 50,
    });
    expect(d5.state).toBe(AI_TACTIC_STATES.RETREATING);
    tactics = d5.nextState;

    // After cooldown elapses returns to GATHERING.
    const d6 = stepAiTactics(tactics, {
      tick: 270,
      armyCount: 4,
      retreatCooldownTicks: 200,
    });
    expect(d6.state).toBe(AI_TACTIC_STATES.GATHERING);
    expect(d6.prevState).toBe(AI_TACTIC_STATES.RETREATING);
    expect(d6.action).toBe(AI_TACTIC_ACTIONS.GATHER);
    expect(d6.enteredAtTick).toBe(270);
  });

  test('STAGING launches on maxStagingTicks timeout and RETREATING ends on safe arrival', () => {
    let t = createAiTacticsState({
      state: AI_TACTIC_STATES.STAGING,
      enteredAtTick: 100,
      rallyX: 5,
      rallyY: 5,
      targetX: 60,
      targetY: 60,
      peakArmy: 6,
    });
    const wait = stepAiTactics(t, { tick: 150, armyCount: 6, minArmy: 6, maxStagingTicks: 100 });
    expect(wait.state).toBe(AI_TACTIC_STATES.STAGING);

    const launch = stepAiTactics(wait.nextState, { tick: 200, armyCount: 6, minArmy: 6, maxStagingTicks: 100 });
    expect(launch.state).toBe(AI_TACTIC_STATES.ATTACKING);

    // Cleared target returns straight to GATHERING.
    const cleared = stepAiTactics(launch.nextState, { tick: 210, armyCount: 6, targetX: null, targetY: null });
    expect(cleared.state).toBe(AI_TACTIC_STATES.GATHERING);

    // Safe arrival ends RETREATING even before cooldown expires.
    const retreating = createAiTacticsState({
      state: AI_TACTIC_STATES.RETREATING,
      enteredAtTick: 300,
      rallyX: 10,
      rallyY: 10,
    });
    const arrived = stepAiTactics(retreating, {
      tick: 310,
      armyCount: 2,
      armyX: 12,
      armyY: 11,
      safeArrivalDist: 4,
      retreatCooldownTicks: 500,
    });
    expect(arrived.state).toBe(AI_TACTIC_STATES.GATHERING);
    expect(arrived.prevState).toBe(AI_TACTIC_STATES.RETREATING);
  });

  test('STAGING collapses to GATHERING if army drops below threshold', () => {
    const t = createAiTacticsState({
      state: AI_TACTIC_STATES.STAGING,
      enteredAtTick: 10,
      rallyX: 4,
      rallyY: 4,
      targetX: 30,
      targetY: 30,
      peakArmy: 6,
    });
    const d = stepAiTactics(t, { tick: 20, armyCount: 1, minArmy: 6, retreatRatio: 0.45 });
    expect(d.state).toBe(AI_TACTIC_STATES.GATHERING);
    expect(d.prevState).toBe(AI_TACTIC_STATES.STAGING);
  });

  test('villagers do not hide for good from a few soldiers camping by the town, also across a save', () => {
    let t = createAiTacticsState({ tick: 0 });
    const hidden = [];
    for (let tick = 0; tick < 7200; tick += 100) {
      const d = stepAiTactics(t, { tick, armyCount: 0, minArmy: 1, underAttack: true, alertX: 5, alertY: 5, enemyStrength: 3 });
      expect(d.shouldReleaseVillagers).toBe(!d.shouldGarrisonVillagers);
      hidden.push(d.shouldGarrisonVillagers);
      t = JSON.parse(JSON.stringify(serializeAiTactics(d.nextState)));
    }
    expect(hidden.slice(0, 12).every(Boolean)).toBe(true); // safe at first
    expect(hidden.slice(12, 36).some(Boolean)).toBe(false); // then they work
    expect(hidden[36]).toBe(true);
    const later = stepAiTactics(t, { tick: 9000, armyCount: 0, minArmy: 1, underAttack: true, alertX: 5, alertY: 5, enemyStrength: 3 });
    expect(later.shouldGarrisonVillagers).toBe(true); // a new attack
  });

  test('underAttack tracks alert coords and flags garrison/defender pull', () => {
    const small = createAiTacticsState({ tick: 0, rallyX: 8, rallyY: 8 });
    const dSmall = stepAiTactics(small, {
      tick: 40,
      armyCount: 3,
      minArmy: 6,
      underAttack: true,
      alertX: 14,
      alertY: 19,
      enemyStrength: 5,
      targetX: 80,
      targetY: 80,
    });
    expect(dSmall.shouldPullDefenders).toBe(true);
    expect(dSmall.shouldGarrisonVillagers).toBe(true);
    expect(dSmall.action).toBe(AI_TACTIC_ACTIONS.DEFEND);
    expect(dSmall.targetX).toBe(14);
    expect(dSmall.targetY).toBe(19);
    expect(dSmall.nextState.alertX).toBe(14);
    expect(dSmall.nextState.alertY).toBe(19);
    expect(dSmall.nextState.lastAlertTick).toBe(40);

    // Large army facing minor raid while attacking keeps attacking but pulls defenders.
    const big = createAiTacticsState({
      state: AI_TACTIC_STATES.ATTACKING,
      enteredAtTick: 10,
      peakArmy: 12,
      targetX: 90,
      targetY: 90,
    });
    const dMinor = stepAiTactics(big, {
      tick: 50,
      armyCount: 12,
      minArmy: 6,
      underAttack: true,
      alertX: 5,
      alertY: 5,
      enemyStrength: 2,
    });
    expect(dMinor.shouldPullDefenders).toBe(true);
    expect(dMinor.shouldGarrisonVillagers).toBe(false);
    expect(dMinor.action).toBe(AI_TACTIC_ACTIONS.ATTACK);
    expect(dMinor.targetX).toBe(90);
    expect(dMinor.targetY).toBe(90);
  });

  test('supports explicit mutate option without mutating by default', () => {
    const t = createAiTacticsState({ tick: 0, rallyX: 5, rallyY: 5, targetX: 40, targetY: 40 });
    const pure = stepAiTactics(t, { tick: 15, armyCount: 6, minArmy: 6 });
    expect(t.state).toBe(AI_TACTIC_STATES.GATHERING);
    expect(pure.state).toBe(AI_TACTIC_STATES.STAGING);

    const mutated = stepAiTactics(t, { tick: 15, armyCount: 6, minArmy: 6 }, { mutate: true });
    expect(t.state).toBe(AI_TACTIC_STATES.STAGING);
    expect(t.enteredAtTick).toBe(mutated.enteredAtTick);
  });

  test('selectAiAttackTarget deterministically favors close, weak, unfortified economic hubs', () => {
    const castle = { id: 'castle_far', x: 90, y: 90, category: 'defense', type: 'castle', hp: 1800, defense: 10, strength: 25, fortified: true };
    const barracks = { id: 'barracks_mid', x: 35, y: 30, category: 'military', type: 'barracks', hp: 600, defense: 2, strength: 10, fortified: false };
    const granary = { id: 'granary_near', x: 25, y: 20, category: 'economy', type: 'granary', hp: 250, defense: 0, strength: 0, fortified: false };

    expect(scoreAiAttackTarget(granary, 0, 0)).toBeGreaterThan(scoreAiAttackTarget(barracks, 0, 0));
    expect(scoreAiAttackTarget(barracks, 0, 0)).toBeGreaterThan(scoreAiAttackTarget(castle, 0, 0));

    const orderA = selectAiAttackTarget([castle, barracks, granary], 0, 0);
    const orderB = selectAiAttackTarget([granary, castle, barracks], 0, 0);
    expect(orderA.id).toBe('granary_near');
    expect(orderB.id).toBe('granary_near');

    // Deterministic tie-breaking by id when score and distance are equal.
    const tieA = { id: 't_alpha', x: 10, y: 0, category: 'economy', hp: 100 };
    const tieB = { id: 't_beta', x: 10, y: 0, category: 'economy', hp: 100 };
    expect(selectAiAttackTarget([tieB, tieA], 0, 0).id).toBe('t_alpha');
    expect(selectAiAttackTarget([tieA, tieB], 0, 0).id).toBe('t_alpha');

    expect(selectAiAttackTarget([], 0, 0)).toBe(null);
    expect(selectAiAttackTarget([{ id: 'bad', x: NaN, y: 5 }], 0, 0)).toBe(null);
  });

  test('serializeAiTactics and deserializeAiTactics round-trip deterministically', () => {
    const start = createAiTacticsState({
      state: AI_TACTIC_STATES.ATTACKING,
      prevState: AI_TACTIC_STATES.STAGING,
      enteredAtTick: 120,
      lastTick: 145,
      peakArmy: 14,
      waveCount: 2,
      rallyX: 11,
      rallyY: 13,
      targetX: 77,
      targetY: 88,
      alertX: 9,
      alertY: 6,
      lastAlertTick: 99,
      lastRetreatTick: 40,
    });
    const raw = JSON.stringify(serializeAiTactics(start));
    const restored = deserializeAiTactics(JSON.parse(raw));
    expect(restored).toEqual(start);

    // Corrupt/null inputs fall back cleanly.
    expect(deserializeAiTactics(null)).toEqual(createAiTacticsState());
    expect(deserializeAiTactics({ state: 'INVALID', tick: -5 }).state).toBe(AI_TACTIC_STATES.GATHERING);
  });
});
