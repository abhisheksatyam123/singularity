// Protects tactical state machine wiring (GATHERING/STAGING/ATTACKING/RETREATING), target priority, home defense and JSON save/reload.
// Covers civRivalAi.js and campaignRival.js.
import { describe, expect, test } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { initCivState } from '../js/simulation/civ/units/civUnits.js';
import {
  isRivalAiTickDue,
  tickCivRivalAi,
  runCivAiFaction,
  spawnCampaignRival,
  CAMPAIGN_AI_DIFFICULTY,
} from '../js/simulation/civ/ai/civRivalAi.js';
import { AI_TACTIC_STATES } from '../js/simulation/civ/ai/aiTactics.js';

function makeSkirmishState(seed = 4242) {
  const width = 96;
  const height = 96;
  const tiles = new Array(width * height).fill('grass');
  const state = {
    seed,
    tick: 0,
    mode: 'skirmish',
    gameMode: 'skirmish',
    map: { width, height, tiles },
    civFactions: [
      {
        id: 1,
        name: 'Player',
        isPlayer: true,
        eraIndex: 0,
        capitalX: 60,
        capitalY: 60,
        unlockedTechs: [],
        stockpile: { wood: 100, food: 100, stone: 60, gold: 100, iron: 0, oil: 0, science: 0, compute: 0 },
      },
      {
        id: 2,
        name: 'Rival',
        isPlayer: false,
        eraIndex: 0,
        capitalX: 16,
        capitalY: 16,
        unlockedTechs: [],
        stockpile: { wood: 0, food: 0, stone: 0, gold: 0, iron: 0, oil: 0, science: 0, compute: 0 },
      },
    ],
    civBuildings: [
      { id: 10, factionId: 1, typeId: 'civic_center', x: 60, y: 60, w: 3, h: 3, hp: 1000, maxHp: 1000, completed: true },
      { id: 11, factionId: 2, typeId: 'civic_center', x: 16, y: 16, w: 3, h: 3, hp: 1000, maxHp: 1000, completed: true, garrisonIds: [], garrisonCapacity: 6 },
    ],
    civUnits: [],
    civResources: [],
    civDiplomacy: { stances: { '1:2': 'war' } },
  };
  initCivState(state);
  return state;
}

function addUnit(state, overrides) {
  const id = state.civUnits.reduce((m, u) => Math.max(m, Number(u.id) || 0), 100) + 1;
  const u = {
    id,
    factionId: 2,
    typeId: 'clubman',
    role: 'infantry',
    x: 18,
    y: 18,
    hp: 60,
    maxHp: 60,
    attack: 8,
    action: 'idle',
    insideBuildingId: null,
    embarkedIn: null,
    ...overrides,
  };
  state.civUnits.push(u);
  return u;
}

function nextDueTick(faction, afterTick) {
  for (let t = afterTick + 1; t < afterTick + 60; t++) {
    if (isRivalAiTickDue(faction, t, 1)) return t;
  }
  throw new Error('Could not find due AI tick');
}

function makeCampaignState(seed = 9001) {
  const g = Game.create({ scenario: 'human_history_10k', seed });
  const spawned = spawnCampaignRival(g.state, { difficulty: 'normal', strategy: 'economy' });
  expect(spawned.ok).toBe(true);
  // Make sure player is at war with rival and has a clear flat area around rival capital.
  const rival = spawned.faction;
  g.state.civDiplomacy = g.state.civDiplomacy || { stances: {} };
  g.state.civDiplomacy.stances = g.state.civDiplomacy.stances || {};
  g.state.civDiplomacy.stances['1:' + rival.id] = 'war';
  g.state.civDiplomacy.stances[rival.id + ':1'] = 'war';
  return { state: g.state, rival, player: g.state.civFactions.find((f) => f.isPlayer) };
}

describe('civRivalAi.js wired with aiTactics', () => {
  test('persists plain JSON tactics and transitions GATHERING -> STAGING -> ATTACKING -> RETREATING', () => {
    const state = makeSkirmishState();
    const rival = state.civFactions[1];
    // Add 3 military units (< minArmy 4): stays GATHERING.
    addUnit(state, { x: 18, y: 18 });
    addUnit(state, { x: 19, y: 18 });
    addUnit(state, { x: 20, y: 18 });

    state.tick = nextDueTick(rival, 0);
    tickCivRivalAi(state);

    expect(rival.tactics).toBeDefined();
    expect(JSON.parse(JSON.stringify(rival.tactics))).toEqual(rival.tactics);
    expect(rival.tactics.state).toBe(AI_TACTIC_STATES.GATHERING);

    // Add 1 more (total 4 == minArmy): enters STAGING.
    addUnit(state, { x: 18, y: 19 });
    state.tick = nextDueTick(rival, state.tick);
    tickCivRivalAi(state);
    expect(rival.tactics.state).toBe(AI_TACTIC_STATES.STAGING);

    // Add 1 more (total 5 >= ceil(4 * 1.15)): launches ATTACKING!
    addUnit(state, { x: 19, y: 19 });
    state.tick = nextDueTick(rival, state.tick);
    tickCivRivalAi(state);
    expect(rival.tactics.state).toBe(AI_TACTIC_STATES.ATTACKING);
    expect(rival.tactics.waveCount).toBe(1);
    const attacking = state.civUnits.filter((u) => u.factionId === 2 && u.role !== 'civilian');
    expect(attacking.some((u) => u.targetX != null && u.targetY != null)).toBe(true);

    // Simulate attackers marching far and suffering heavy losses (2 left <= floor(5 * 0.45) = 2): RETREATING.
    const survivors = state.civUnits.filter((u) => u.factionId === 2).slice(0, 2);
    for (const u of survivors) { u.x = 50; u.y = 50; }
    state.civUnits = state.civUnits.filter((u) => u.factionId !== 2 || survivors.includes(u));

    state.tick = nextDueTick(rival, state.tick);
    tickCivRivalAi(state);
    expect(rival.tactics.state).toBe(AI_TACTIC_STATES.RETREATING);
    expect(survivors[0].targetX).toBeLessThan(30);
    expect(survivors[0].targetY).toBeLessThan(30);
  });

  test('prioritizes close unfortified economic building over distant fortified castle', () => {
    const state = makeSkirmishState();
    const rival = state.civFactions[1];
    // Replace player's buildings with a far fortified castle and a close unfortified granary.
    state.civBuildings = state.civBuildings.filter((b) => b.factionId !== 1);
    state.civBuildings.push(
      { id: 20, factionId: 1, typeId: 'castle', x: 75, y: 75, w: 3, h: 3, hp: 1800, maxHp: 1800, completed: true, attack: 16 },
      { id: 21, factionId: 1, typeId: 'granary', x: 30, y: 20, w: 2, h: 2, hp: 260, maxHp: 260, completed: true, attack: 0 },
    );

    // 5 ready soldiers launch ATTACKING immediately on the second due tick.
    for (let i = 0; i < 5; i++) addUnit(state, { x: 18 + i, y: 18 });

    state.tick = nextDueTick(rival, 0);
    tickCivRivalAi(state);
    state.tick = nextDueTick(rival, state.tick);
    tickCivRivalAi(state);

    expect(rival.tactics.state).toBe(AI_TACTIC_STATES.ATTACKING);
    expect(rival.tactics.targetX).toBeCloseTo(31, 1);
    expect(rival.tactics.targetY).toBeCloseTo(21, 1);
    const soldiers = state.civUnits.filter((u) => u.factionId === 2 && u.role !== 'civilian');
    expect(Math.hypot(soldiers[0].targetX - 31, soldiers[0].targetY - 21)).toBeLessThan(2);
  });

  test('responds to home threat by pulling defenders and garrisoning nearby villagers, then ungarrisons when safe', () => {
    const state = makeSkirmishState();
    const rival = state.civFactions[1];
    const cc = state.civBuildings.find((b) => b.factionId === 2);
    const vil = addUnit(state, { typeId: 'villager', role: 'civilian', x: 17, y: 17, hp: 40, maxHp: 40, attack: 0 });
    const guard = addUnit(state, { typeId: 'clubman', role: 'infantry', x: 20, y: 18, hp: 60, maxHp: 60, attack: 8 });
    const intruder = addUnit(state, { factionId: 1, typeId: 'clubman', role: 'infantry', x: 24, y: 18, hp: 60, maxHp: 60, attack: 10 });

    state.tick = nextDueTick(rival, 0);
    tickCivRivalAi(state);

    expect(rival.tactics.alertX).toBe(24);
    expect(rival.tactics.alertY).toBe(18);
    expect(guard.targetX).toBe(24);
    expect(guard.targetY).toBe(18);
    expect(vil.insideBuildingId).toBe(cc.id);
    expect(cc.garrisonIds).toContain(vil.id);

    // Clear threat -> next AI tick ungarrisons villager.
    state.civUnits = state.civUnits.filter((u) => u.id !== intruder.id);
    state.tick = nextDueTick(rival, state.tick);
    tickCivRivalAi(state);
    expect(vil.insideBuildingId).toBeNull();
    expect(cc.garrisonIds.length).toBe(0);
  });

  test('save/reload preserves tactics state and produces identical next step', () => {
    const s1 = makeSkirmishState(777);
    const r1 = s1.civFactions[1];
    for (let i = 0; i < 4; i++) addUnit(s1, { x: 18 + i, y: 18 });

    s1.tick = nextDueTick(r1, 0);
    tickCivRivalAi(s1);
    expect(r1.tactics.state).toBe(AI_TACTIC_STATES.STAGING);

    const s2 = JSON.parse(JSON.stringify(s1));
    const r2 = s2.civFactions[1];
    expect(r2.tactics).toEqual(r1.tactics);

    const nextTick = nextDueTick(r1, s1.tick);
    s1.tick = nextTick;
    s2.tick = nextTick;
    tickCivRivalAi(s1);
    tickCivRivalAi(s2);

    expect(r2.tactics).toEqual(r1.tactics);
    expect(s2.civUnits.map((u) => [u.id, u.action, u.targetX, u.targetY]))
      .toEqual(s1.civUnits.map((u) => [u.id, u.action, u.targetX, u.targetY]));
  });
});

describe('campaignRival.js wired with aiTactics', () => {
  test('initializes plain JSON aiState.tactics and never touches player', () => {
    const { state, rival, player } = makeCampaignState(101);
    expect(rival.aiState.tactics).toBeDefined();
    expect(JSON.parse(JSON.stringify(rival.aiState.tactics))).toEqual(rival.aiState.tactics);
    expect(rival.aiState.tactics.state).toBe(AI_TACTIC_STATES.GATHERING);
    expect(player.aiState).toBeUndefined();

    state.tick = 48;
    runCivAiFaction(state, rival, { force: true });
    expect(JSON.parse(JSON.stringify(rival.aiState.tactics))).toEqual(rival.aiState.tactics);
  });

  test('transitions GATHERING -> STAGING -> ATTACKING with prioritized target and preserves homeGuard', () => {
    const { state, rival, player } = makeCampaignState(202);
    const diff = CAMPAIGN_AI_DIFFICULTY.normal;
    const minArmy = diff.minAttackSquadSize + diff.homeGuard; // 8
    const capX = rival.capitalX;
    const capY = rival.capitalY;

    // Place a far fortified castle and a close unfortified granary near the sighted spot.
    const maxW = (state.map?.width || 128) - 10;
    const maxH = (state.map?.height || 128) - 10;
    const sightedX = capX + 22 <= maxW - 14 ? capX + 22 : capX - 22;
    const sightedY = capY + 6 <= maxH - 14 ? capY + 6 : capY - 6;
    state.civBuildings.push(
      { id: 8801, factionId: player.id, typeId: 'castle', x: sightedX + 10, y: sightedY + 8, w: 3, h: 3, hp: 1800, maxHp: 1800, completed: true, attack: 16 },
      { id: 8802, factionId: player.id, typeId: 'granary', x: sightedX, y: sightedY, w: 2, h: 2, hp: 260, maxHp: 260, completed: true, attack: 0 },
    );
    rival.aiState.lastSightedTarget = { x: sightedX + 1, y: sightedY + 1, factionId: player.id, kind: 'building', tick: diff.minFirstAttackTick };

    // Spawn minArmy + 2 idle soldiers (triggers readiness launch on second tick).
    for (let i = 0; i < minArmy + 2; i++) {
      addUnit(state, { factionId: rival.id, x: capX + 2 + (i % 3), y: capY + 2 + Math.floor(i / 3) });
    }

    state.tick = diff.minFirstAttackTick + 24;
    runCivAiFaction(state, rival, { force: true });
    expect(rival.aiState.tactics.state).toBe(AI_TACTIC_STATES.STAGING);

    state.tick += 24;
    runCivAiFaction(state, rival, { force: true });
    expect(rival.aiState.tactics.state).toBe(AI_TACTIC_STATES.ATTACKING);
    expect(rival.aiState.waveState).toBe('attack');
    expect(rival.aiState.tactics.targetX).toBeCloseTo(sightedX + 1, 1);
    expect(rival.aiState.tactics.targetY).toBeCloseTo(sightedY + 1, 1);
    expect(rival.aiState.firstAttackTick).toBe(state.tick);
  });

  test('defends home (garrisons nearby idle villager) and retreats when outnumbered', () => {
    const { state, rival, player } = makeCampaignState(303);
    const capX = rival.capitalX;
    const capY = rival.capitalY;
    const cc = state.civBuildings.find((b) => b.factionId === rival.id && b.typeId === 'civic_center');

    // Make one rival villager idle right next to Civic Center, 1 rival defender, and 1 hostile intruder near home.
    const vil = state.civUnits.find((u) => u.factionId === rival.id && u.typeId === 'villager');
    vil.x = cc.x + 1;
    vil.y = cc.y + 1;
    vil.action = 'idle';
    vil.targetBuildingId = null;
    vil.targetResourceId = null;
    vil.targetDeerId = null;
    const defender = addUnit(state, { factionId: rival.id, x: capX + 2, y: capY + 2, hp: 60, maxHp: 60, attack: 6 });
    const intruder = addUnit(state, { factionId: player.id, x: capX + 5, y: capY + 2, hp: 60, maxHp: 60, attack: 10 });

    state.tick = 100;
    runCivAiFaction(state, rival, { force: true });
    expect(rival.aiState.tactics.alertX).toBe(intruder.x);
    expect(rival.aiState.tactics.alertY).toBe(intruder.y);
    expect(defender.targetX).toBe(intruder.x);
    // The farming pass may reassign the prepared villager first, so check whoever took shelter.
    expect(cc.garrisonIds?.length).toBeGreaterThan(0);
    expect(state.civUnits.find((u) => u.id === cc.garrisonIds[0]).insideBuildingId).toBe(cc.id);

    // Move attacker far away and surround by overwhelming enemy force -> RETREATING.
    state.civUnits = state.civUnits.filter((u) => u.id !== intruder.id);
    defender.x = capX - 30;
    defender.y = capY;
    for (let i = 0; i < 4; i++) {
      addUnit(state, { factionId: player.id, x: defender.x + 1, y: defender.y + i * 0.5, hp: 80, maxHp: 80, attack: 12 });
    }
    // Past the defence time: before it, far units are simply called home.
    state.tick = CAMPAIGN_AI_DIFFICULTY.normal.minFirstAttackTick + 200;
    runCivAiFaction(state, rival, { force: true });
    expect(rival.aiState.waveState).toBe('regroup');
    expect(rival.aiState.tactics.state).toBe(AI_TACTIC_STATES.RETREATING);

    // Save/reload round-trip keeps retreating tactics state identical.
    const reloaded = JSON.parse(JSON.stringify(state));
    const rivalReloaded = reloaded.civFactions.find((f) => f.id === rival.id);
    expect(rivalReloaded.aiState.tactics).toEqual(rival.aiState.tactics);
    state.tick += 24;
    reloaded.tick = state.tick;
    runCivAiFaction(state, rival, { force: true });
    runCivAiFaction(reloaded, rivalReloaded, { force: true });
    expect(rivalReloaded.aiState.tactics).toEqual(rival.aiState.tactics);
  });

  test('a launched wave stays ATTACKING, retreats after heavy losses, identically after reload', () => {
    const { state, rival, player } = makeCampaignState(404);
    const diff = CAMPAIGN_AI_DIFFICULTY.normal;
    const capX = rival.capitalX;
    const capY = rival.capitalY;
    const sx = capX + 32 <= state.map.width - 10 ? capX + 25 : capX - 25;
    state.civBuildings.push({ id: 8802, factionId: player.id, typeId: 'granary', x: sx, y: capY, w: 2, h: 2, hp: 260, maxHp: 260, completed: true });
    rival.aiState.lastSightedTarget = { x: sx + 1, y: capY + 1, factionId: player.id, kind: 'building', tick: 0 };
    for (let i = 0; i < 10; i++) addUnit(state, { factionId: rival.id, x: capX + 2 + (i % 3), y: capY + 2 + Math.floor(i / 3) });

    const step = (s, f, tick) => { s.tick = tick; runCivAiFaction(s, f, { force: true }); };
    let tick = diff.minFirstAttackTick;
    step(state, rival, tick += 24);
    step(state, rival, tick += 24);
    expect(rival.aiState.tactics.state).toBe(AI_TACTIC_STATES.ATTACKING);
    step(state, rival, tick += 24);
    expect(rival.aiState.tactics.state).toBe(AI_TACTIC_STATES.ATTACKING);

    const army = state.civUnits.filter((u) => u.factionId === rival.id && u.role !== 'civilian');
    const survivors = army.slice(0, 2);
    for (const u of survivors) { u.x = sx; u.y = capY + 1; }
    state.civUnits = state.civUnits.filter((u) => !army.includes(u) || survivors.includes(u));

    const reloaded = JSON.parse(JSON.stringify(state));
    const reloadedRival = reloaded.civFactions.find((f) => f.id === rival.id);
    tick += 24;
    step(state, rival, tick);
    step(reloaded, reloadedRival, tick);
    expect(rival.aiState.tactics.state).toBe(AI_TACTIC_STATES.RETREATING);
    expect(rival.aiState.waveState).toBe('regroup');
    expect(Math.abs(survivors[0].targetX - capX)).toBeLessThan(10);
    expect(reloadedRival.aiState.tactics).toEqual(rival.aiState.tactics);
  });
});
