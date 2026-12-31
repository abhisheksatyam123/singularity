// Protects deterministic LAN match seeding/reload, rules checksum inclusion and no-AI-takeover for human seats.
// Covers lanMatch.js, stateChecksum.js, commandBus.js and lanOwnership.js.
import { describe, expect, test } from 'bun:test';
import { createLanMatch, defaultLanMapSize } from '../js/simulation/civ/battle/lanMatch.js';
import { Game } from '../js/simulation/core/game.js';
import { stateChecksum } from '../js/simulation/core/save/stateChecksum.js';
import { COMMAND_ALLOWLIST } from '../js/simulation/core/commandBus.js';
import { LAN_COMMAND_RULES } from '../js/simulation/core/lanOwnership.js';
import { applyBuildingCaptureDamage } from '../js/simulation/civ/combat/civCombat.js';
import { spawnCivUnit, trainCivUnit, placeCivBuilding, cancelCivUnitTraining } from '../js/simulation/civ/units/civUnits.js';

const match = (n = 2, more = {}) => createLanMatch({ seats: Array.from({ length: n }, (_, i) => ({ factionId: i + 1, name: 'P' + (i + 1) })), seed: 7, ...more });
const units = (g, fid) => g.state.civUnits.filter((u) => u.factionId === fid && u.action !== 'dead');
const building = (g, fid, type = 'civic_center') => g.state.civBuildings.find((b) => b.factionId === fid && b.typeId === type);
const as = (g, factionId, cmd, ...args) => g.executeCommand(cmd, args, { peerId: 'p' + factionId, factionId });
const clone = (v) => JSON.parse(JSON.stringify(v));

describe('start', () => {
  for (const n of [2, 3, 4, 8]) test(n + ' equal towns', () => {
    const g = match(n), s = g.state;
    expect(s.map.width).toBe(defaultLanMapSize(n));
    expect(s.civFactions.every((f) => f.isPlayer)).toBe(true);
    const towns = s.civFactions.map((f) => {
      const near = {};
      for (const r of s.civResources) if (Math.hypot(r.x - f.capitalX - 1, r.y - f.capitalY - 1) < 18) near[r.type] = (near[r.type] || 0) + 1;
      return { near, units: units(g, f.id).map((u) => u.typeId), buildings: s.civBuildings.filter((b) => b.factionId === f.id).map((b) => b.typeId), stock: f.stockpile, popCap: f.popCap };
    });
    for (const t of towns) expect(t).toEqual(towns[0]);
    for (const a of s.civFactions) for (const b of s.civFactions) if (a.id < b.id) expect(Math.hypot(a.capitalX - b.capitalX, a.capitalY - b.capitalY)).toBeGreaterThan(36);
    expect(new Set(s.civResources.map((r) => Math.floor(r.x) + ',' + Math.floor(r.y))).size).toBe(s.civResources.length);
  });

  test('same seed gives the same game, also after a reload; the rules are saved and part of the checksum', () => {
    const a = match(3), b = match(3);
    for (let i = 0; i < 300; i++) { a.step(); b.step(); }
    const c = Game.deserialize(b.serialize());
    expect(c.state.civLan).toEqual(a.state.civLan);
    for (let i = 0; i < 700; i++) { a.step(); b.step(); c.step(); }
    expect(stateChecksum(b.state)).toBe(stateChecksum(a.state));
    expect(stateChecksum(c.state)).toBe(stateChecksum(a.state));
    c.state.civLan.unitsPerSeat = 800;
    expect(stateChecksum(c.state)).not.toBe(stateChecksum(a.state));
  });

  test('nobody plays for a human: without orders no faction builds, trains or researches', () => {
    const g = match(4);
    for (let i = 0; i < 3000; i++) g.step();
    for (const f of g.state.civFactions) {
      expect(units(g, f.id).length).toBe(5);
      expect(g.state.civBuildings.filter((b) => b.factionId === f.id).length).toBe(g.state.civBuildings.length / 4);
      expect(f.activeResearch ?? null).toBeNull();
    }
  });

  test('wrong settings are refused', () => {
    expect(() => match(1)).toThrow();
    expect(() => match(9)).toThrow();
    expect(() => match(2, { unitsPerSeat: 600 })).toThrow();
    expect(() => createLanMatch({ seats: [{ factionId: 1 }, { factionId: 1 }] })).toThrow();
  });
});

describe('end', () => {
  const wipe = (g, fid) => {
    for (const u of units(g, fid)) u.hp = 0;
    for (const b of g.state.civBuildings) if (b.factionId === fid) b.hp = 0;
  };
  test('a defeated faction drops out, the others play on, the last one wins', () => {
    const g = match(3);
    g.step();
    wipe(g, 1);
    for (let i = 0; i < 5; i++) g.step();
    const f1 = g.state.civFactions.find((f) => f.id === 1);
    expect(f1.defeatedTick).toBeGreaterThan(0);
    expect(g.state.civVictory ?? null).toBeNull();
    expect(as(g, 1, 'civResearch', 'x').error).toMatch(/defeated/);
    wipe(g, 3);
    for (let i = 0; i < 5; i++) g.step();
    expect(g.state.civVictory).toMatchObject({ winnerFactionId: 2, victoryType: 'conquest' });
  });
});

test('who gives up is out although his town stands; the last one left wins', () => {
  const g = match(3);
  g.step();
  expect(as(g, 1, 'civResign').ok).toBe(true);
  for (let i = 0; i < 5; i++) g.step();
  expect(g.state.civVictory ?? null).toBeNull();
  expect(as(g, 1, 'civSetStance', units(g, 1).map((u) => u.id), 'defensive').error).toMatch(/defeated/);
  expect(as(g, 3, 'civResign').ok).toBe(true);
  for (let i = 0; i < 5; i++) g.step();
  expect(g.state.civVictory).toMatchObject({ winnerFactionId: 2, victoryType: 'conquest' });
  expect(building(g, 1)).toBeTruthy();
});

describe('ownership', () => {
  /** For every allowed command: arguments of faction `me`, and those naming something of faction `foe`. */
  const cases = (g, me, foe) => {
    const u = units(g, me).map((x) => x.id), e = units(g, foe).map((x) => x.id), b = building(g, me).id, eb = building(g, foe).id;
    const spot = { x: Math.round(building(g, me).x) + 9, y: Math.round(building(g, me).y) + 9 };
    const byBuilding = (...rest) => ({ own: [b, ...rest], bad: [[eb, ...rest], [undefined, ...rest], [999999, ...rest]] });
    const byUnits = (...rest) => ({ own: [u, ...rest], bad: [[e, ...rest], [[...u, e[0]], ...rest], [undefined, ...rest], [[], ...rest]] });
    const byFaction = (...before) => ({ own: before, bad: [[...before, foe]] });
    return {
      civBuild: { own: ['mud_hut', spot.x, spot.y, { builderIds: u }], bad: [
        ['mud_hut', spot.x, spot.y, { builderIds: e }], ['mud_hut', spot.x, spot.y, { builderIds: [u[0], e[0]] }],
        ['mud_hut', spot.x, spot.y], ['mud_hut', spot.x, spot.y, { builderIds: u, factionId: foe }]] },
      civCancelBuilding: byBuilding(), civTrain: byBuilding('villager'), civCancelTrain: byBuilding(0), civSetAutoQueue: byBuilding('villager'),
      civSetGateMode: byBuilding('open'), civUngarrison: byBuilding(), civSetRally: byBuilding(20, 20), civSetRallyPoint: byBuilding(20, 20),
      civOrder: byUnits({ type: 'move', x: 30, y: 30 }), civSetStance: byUnits('defensive'), civSetFormation: byUnits('line'), civEquipUnits: byUnits(),
      civTameAnimal: { own: [u, 1], bad: [[e, 1], [u, 1, foe]] },
      civBarterTrade: byFaction('wood', 'food', 50), civCultivateFarm: byFaction(spot.x, spot.y),
      civBreedLivestock: byBuilding('sheep'), civCancelBreed: byBuilding(0), civCraftGear: byBuilding('x', 1), civCancelCraft: byBuilding('x'), civClearCraftQueue: byBuilding(),
      civSetArmoryTarget: byFaction('x', 1), civResearch: byFaction('x'), civAdvanceEra: byFaction(), civResign: byFaction(),
      civSpyAction: { own: [u[0], 'x', eb], bad: [[e[0], 'x', b], [{ spyId: e[0] }]] },
      civEmbarkUnit: { own: [u[0], u[1]], bad: [[u[0], e[0]], [e[0], u[0]]] },
      civDisembarkTransport: { own: [u[0], 1, 1], bad: [[e[0], 1, 1], [{ transportId: e[0] }]] },
      civLaunchMissile: { own: [b, 1, 1], bad: [[eb, 1, 1], [{ siloId: eb }]] },
      civCarrierSortie: { own: [u[0], 1, 1], bad: [[e[0], 1, 1], [{ carrierId: e[0] }]] },
    };
  };
  const REFUSED = /Foreign|Forged|Missing|Unknown|No living unit|Invalid|Select villagers/;

  test('every allowed command: own things pass the gate, those of others change nothing', () => {
    const g = match(2);
    g.step();
    expect(Object.keys(cases(g, 2, 1)).sort()).toEqual(Object.keys(LAN_COMMAND_RULES).sort());
    for (const cmd of Object.keys(LAN_COMMAND_RULES)) {
      const { own, bad } = cases(g, 2, 1)[cmd];
      for (const args of bad) {
        const before = stateChecksum(g.state), r = as(g, 2, cmd, ...clone(args.map((a) => a ?? null)));
        expect([cmd, r.ok]).toEqual([cmd, false]);
        expect(r.error).toMatch(REFUSED);
        expect(stateChecksum(g.state)).toBe(before);
      }
      const r = Game.deserialize(g.serialize()).executeCommand(cmd, clone(own), { factionId: 2 });
      if (r && r.error) expect([cmd, r.error]).not.toEqual([cmd, expect.stringMatching(REFUSED)]);
    }
  });

  test('no faction, an unknown one and every other command are refused', () => {
    const g = match(2), u = units(g, 1).map((x) => x.id);
    for (const factionId of [undefined, null, 0, 3, '1']) expect(g.executeCommand('civOrder', [u, { type: 'move', x: 9, y: 9 }], { factionId }).ok).toBe(false);
    for (const cmd of COMMAND_ALLOWLIST) if (!(cmd in LAN_COMMAND_RULES)) expect([cmd, as(g, 1, cmd).ok]).toEqual([cmd, false]);
  });

  test('a soldier who died on the way does not cancel the order; the local selection is never used', () => {
    const g = match(2), [a, b, ...rest] = units(g, 1);
    a.action = 'dead'; a.hp = 0;
    expect(as(g, 1, 'civOrder', [a.id, b.id], { type: 'move', x: 40, y: 40 })).toBe(1);
    g.state.civSelectedUnitIds = rest.map((u) => u.id);
    expect(as(g, 1, 'civSetStance', null, 'defensive').ok).toBe(false);
  });

  test('enemies may be attacked', () => {
    const g = match(2);
    expect(as(g, 1, 'civOrder', units(g, 1).map((u) => u.id), { type: 'attack', unitId: units(g, 2)[0].id })).toBe(5);
  });
});

describe('unit limit', () => {
  const fill = (g, fid, n) => { while (units(g, fid).length < n && spawnCivUnit(g.state, { factionId: fid, typeId: 'clubman', x: 30, y: 30 })); };
  test('per player and in total, alive and queued; a cancelled or dead unit frees its place', () => {
    const g = match(2), s = g.state, cc = building(g, 1).id;
    fill(g, 1, 498);
    for (let i = 0; i < 5; i++) placeCivBuilding(s, { factionId: 1, typeId: 'arcology', x: 5 + i * 8, y: 5, completed: true }); // housing
    s.civFactions[0].stockpile.food = 1e5;
    expect(trainCivUnit(s, cc, 'villager').ok).toBe(true);
    expect(trainCivUnit(s, cc, 'villager').ok).toBe(true);
    expect(trainCivUnit(s, cc, 'villager')).toMatchObject({ ok: false, reason: 'faction_cap' });
    cancelCivUnitTraining(s, cc, -1);
    expect(trainCivUnit(s, cc, 'villager').ok).toBe(true);
    fill(g, 1, 600);
    expect(units(g, 1).length).toBe(500);
    fill(g, 2, 600);
    expect(units(g, 2).length).toBe(500); // the full neighbour takes nothing away
    for (let i = 0; i < 2000; i++) g.step();
    expect(units(g, 1).length).toBeLessThanOrEqual(500);
  }, 20000);
  test('800 when chosen', () => {
    const g = match(2, { unitsPerSeat: 800 });
    fill(g, 1, 900);
    expect(units(g, 1).length).toBe(800);
  });
});

describe('found in review', () => {
  const rich = (g) => { for (const f of g.state.civFactions) for (const k of Object.keys(f.stockpile)) f.stockpile[k] = 1e5; };

  test('no wildlife appears, not even after the deer of other modes would return', () => {
    const g = match(2);
    for (let i = 0; i < 2000; i++) g.step();
    expect(g.state.civGame || []).toEqual([]);
  });

  test('a building trains its own units only, and only those of the reached age', () => {
    const g = match(2), cc = building(g, 1).id, hut = building(g, 1, 'mud_hut').id;
    rich(g);
    for (const [at, type] of [[cc, 'battle_tank'], [cc, 'spy'], [hut, 'clubman'], [hut, 'galley']]) expect(as(g, 1, 'civTrain', at, type)).toMatchObject({ ok: false, reason: 'wrong_building' });
    expect(as(g, 1, 'civTrain', cc, 'merchant_truck').ok).toBe(false);
    const barracks = placeCivBuilding(g.state, { factionId: 1, typeId: 'barracks', x: 8, y: 8, completed: true }).id;
    expect(as(g, 1, 'civTrain', barracks, 'rifleman')).toMatchObject({ ok: false, reason: 'era_locked' });
    expect(as(g, 1, 'civTrain', barracks, 'clubman').ok).toBe(true);
    expect(as(g, 1, 'civTrain', cc, 'villager').ok).toBe(true);
  });

  test('a building order that names no villager is refused; the local selection stays out of it', () => {
    const g = match(2), s = g.state;
    rich(g);
    const soldier = spawnCivUnit(s, { factionId: 1, typeId: 'clubman', x: 25, y: 25 });
    g.civSetSelection([units(g, 1)[0].id], 1);
    const before = s.civBuildings.length;
    expect(as(g, 1, 'civBuild', 'mud_hut', 60, 60, { builderIds: [soldier.id] }).ok).toBe(false);
    expect(s.civBuildings.length).toBe(before);
  });

  test('a defeated faction gets no more units', () => {
    const g = match(3), s = g.state;
    const barracks = placeCivBuilding(s, { factionId: 2, typeId: 'barracks', x: 8, y: 8, completed: true });
    rich(g);
    expect(trainCivUnit(s, barracks.id, 'clubman').ok).toBe(true);
    barracks.trainQueue[0].remainingTicks = 3;
    for (const u of units(g, 2)) { u.hp = 0; u.action = 'dead'; }
    placeCivBuilding(s, { factionId: 2, typeId: 'civic_center', x: 14, y: 8, completed: false }); // nobody is left to finish it
    s.civBuildings = s.civBuildings.filter((b) => !(b.factionId === 2 && b.typeId === 'civic_center' && b.completed));
    for (let i = 0; i < 60; i++) g.step();
    expect(s.civFactions[1].defeatedTick).toBeGreaterThan(0);
    expect(units(g, 2)).toEqual([]);
  });

  test('bribing keeps to the unit limit and leaves units inside a building alone', () => {
    const g = match(2), s = g.state, target = units(g, 2)[0];
    rich(g);
    const spy = spawnCivUnit(s, { factionId: 1, typeId: 'spy', x: target.x, y: target.y });
    while (units(g, 1).length < 500 && spawnCivUnit(s, { factionId: 1, typeId: 'clubman', x: 30, y: 30 }));
    expect(as(g, 1, 'civSpyAction', spy.id, 'bribe', target.id)).toMatchObject({ ok: false, reason: 'faction_cap' });
    units(g, 1).at(-1).action = 'dead';
    target.insideBuildingId = building(g, 2).id;
    expect(as(g, 1, 'civSpyAction', spy.id, 'bribe', target.id)).toMatchObject({ ok: false, reason: 'target_garrisoned' });
    target.insideBuildingId = null;
    expect(as(g, 1, 'civSpyAction', spy.id, 'bribe', target.id).ok).toBe(true);
    expect(units(g, 1).length).toBe(500);
  });

  test('a captured town starts with empty queues', () => {
    const g = match(2), s = g.state, cc = building(g, 2);
    rich(g);
    cc.autoQueueTypeId = 'villager'; cc.craftQueue = ['x'];
    trainCivUnit(s, cc.id, 'villager');
    applyBuildingCaptureDamage(s, cc, 1e9, 1);
    expect([cc.factionId, cc.trainQueue.length, cc.craftQueue.length, cc.autoQueueTypeId]).toEqual([1, 0, 0, null]);
  });

  test('no field on a building', () => {
    const g = match(2), cc = building(g, 2);
    expect(as(g, 1, 'civCultivateFarm', cc.x + 1, cc.y + 1).ok).toBe(false);
    expect(as(g, 1, 'civCultivateFarm', cc.x + 12, cc.y + 12).ok).toBe(true);
  });
});
