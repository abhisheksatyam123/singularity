// Protects livestock config/tech DAG, deterministic wild animal seeding and taming rules including death/re-order failure handling.
// Covers livestock.js, campaignResearch.js and civLivestock.js.
import { expect, test } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { LIVESTOCK, UNIT_LIVESTOCK, livestockNeed } from '../js/config/civ/livestock.js';
import { campaignTechs, campaignTechById } from '../js/config/civ/campaignResearch.js';
import { CIV_BUILDING_BY_ID, CIV_UNIT_BY_ID } from '../js/config/civ/civUnits.js';
import {
  livestockCount,
  canTameAnimal,
  orderTameAnimal,
  breedLivestock,
  cancelBreedLivestock,
  livestockFarmMult,
  tickCivLivestock,
} from '../js/simulation/civ/economy/civLivestock.js';
import {
  spawnCivUnit,
  getCivFaction,
  placeCivBuilding,
  trainCivUnit,
  cancelCivUnitTraining,
  issueUnitOrder,
} from '../js/simulation/civ/units/civUnits.js';
import { tickCivRts } from '../js/simulation/civ/world/civTick.js';
import { tickAgricultureAndPopulation } from '../js/simulation/world/wildernessMap.js';
import { migrate } from '../js/simulation/core/save/saveMigrate.js';
import { stateChecksum } from '../js/simulation/core/save/stateChecksum.js';

function createCampaign(seed = 1) {
  const g = Game.create({ scenario: 'human_history_10k', seed });
  const s = g.state;
  const f = getCivFaction(s, 1);
  // Keep ambient raids from interfering with unit counts in focused unit tests.
  s.civRaid = { at: Infinity, id: 0, alert: 0 };
  return { g, s, f };
}

function advance(s, ticks) {
  for (let i = 0; i < ticks; i++) {
    s.tick++;
    tickCivRts(s);
  }
}

function findAnimal(s, species) {
  return (s.civGame || []).find((a) => a && a.species === species && a.state !== 'dead' && a.hp > 0);
}

function findVillager(s, factionId = 1) {
  return (s.civUnits || []).find((u) => u && u.factionId === factionId && u.typeId === 'villager' && u.hp > 0 && u.action !== 'dead');
}

test('config: LIVESTOCK, UNIT_LIVESTOCK, horse_taming DAG, and animal_pen building', () => {
  expect(Object.keys(LIVESTOCK).sort()).toEqual(['dog', 'horse', 'ox']);
  expect(LIVESTOCK.dog.tech).toBe('fire_hearths');
  expect(LIVESTOCK.ox.tech).toBe('domestication_and_plow');
  expect(LIVESTOCK.horse.tech).toBe('horse_taming');

  const expectedMounted = [
    'war_chariot', 'bullock_cart', 'cavalry', 'horse_archer', 'knight',
    'hussar', 'paladin', 'dragoon', 'mounted_rifleman', 'supply_wagon', 'trade_cart',
  ];
  for (const id of expectedMounted) {
    expect(CIV_UNIT_BY_ID[id], 'missing unit ' + id).toBeDefined();
    expect(livestockNeed(id), 'missing UNIT_LIVESTOCK for ' + id).toBeTruthy();
  }
  expect(livestockNeed('bullock_cart')).toEqual({ ox: 1 });
  expect(livestockNeed('war_chariot')).toEqual({ horse: 2 });
  // Camels and elephants remain unchanged
  expect(livestockNeed('camel_rider')).toBeNull();
  expect(livestockNeed('camel_archer')).toBeNull();
  expect(livestockNeed('war_elephant')).toBeNull();
  expect(livestockNeed('spearman')).toBeNull();
  expect(UNIT_LIVESTOCK.cavalry).toEqual({ horse: 1 });

  // Animal pen definition
  const pen = CIV_BUILDING_BY_ID.animal_pen;
  expect(pen).toBeDefined();
  expect(pen.eraId).toBe('stone_age');
  expect(pen.techReq).toBe('domestication_and_plow');

  // Tech graph: horse_taming is Stone Age, prereq domestication_and_plow, prereq of wheel_and_chariotry, no cycle
  const ht = campaignTechById.get('horse_taming');
  expect(ht).toBeDefined();
  expect(ht.eraId).toBe('stone_age');
  expect(ht.prereqs).toContain('domestication_and_plow');
  expect(campaignTechById.get('wheel_and_chariotry').prereqs).toContain('horse_taming');

  // Topological sort cycle check + reachability of bronze_metallurgy
  const byId = campaignTechById;
  const indeg = new Map(campaignTechs.map((t) => [t.id, t.prereqs.length]));
  const adj = new Map(campaignTechs.map((t) => [t.id, []]));
  for (const t of campaignTechs) {
    for (const p of t.prereqs) {
      expect(byId.has(p)).toBe(true);
      adj.get(p).push(t.id);
    }
  }
  const q = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id);
  let visited = 0;
  const reachable = new Set();
  while (q.length) {
    const id = q.shift();
    visited++;
    reachable.add(id);
    for (const nxt of adj.get(id)) {
      indeg.set(nxt, indeg.get(nxt) - 1);
      if (indeg.get(nxt) === 0) q.push(nxt);
    }
  }
  expect(visited).toBe(campaignTechs.length);
  expect(reachable.has('bronze_metallurgy')).toBe(true);
});

test('new human_history_10k campaigns deterministically have wild wolf, horse, and ox', () => {
  for (const seed of [1, 7, 42, 100, 1234]) {
    const { s } = createCampaign(seed);
    expect(findAnimal(s, 'wolf'), 'missing wolf on seed ' + seed).toBeTruthy();
    expect(findAnimal(s, 'horse'), 'missing horse on seed ' + seed).toBeTruthy();
    expect(findAnimal(s, 'ox'), 'missing ox on seed ' + seed).toBeTruthy();
  }
});

test('taming requires tech, converts wild wolf to dog, and fails cleanly on death or re-order', () => {
  const { s, f } = createCampaign(1);
  const v = findVillager(s, 1);
  const wolf = findAnimal(s, 'wolf');
  const horse = findAnimal(s, 'horse');
  const ox = findAnimal(s, 'ox');

  // Without tech, taming is blocked
  expect(canTameAnimal(s, 1, wolf.id)).toMatchObject({ ok: false, reason: 'tech_locked', techId: 'fire_hearths' });
  expect(canTameAnimal(s, 1, ox.id)).toMatchObject({ ok: false, reason: 'tech_locked', techId: 'domestication_and_plow' });
  expect(canTameAnimal(s, 1, horse.id)).toMatchObject({ ok: false, reason: 'tech_locked', techId: 'horse_taming' });
  expect(livestockCount(f, 'dog')).toBe(0);

  // Unlock fire_hearths and place wolf right next to villager for deterministic taming
  f.unlockedTechs.push('fire_hearths');
  wolf.x = v.x + 0.5;
  wolf.y = v.y + 0.5;
  wolf.hp = wolf.maxHp;
  wolf.state = 'graze';
  wolf.wary = 0;

  // Test clean failure when animal dies mid-tame
  const res1 = orderTameAnimal(s, 1, [v.id], wolf.id);
  expect(res1.ok).toBe(true);
  tickCivLivestock(s);
  expect(v.tameProgress).toBe(1);
  wolf.hp = 0;
  wolf.state = 'dead';
  tickCivLivestock(s);
  expect(v.action).toBe('idle');
  expect(v.tameAnimalId).toBeNull();
  expect(livestockCount(f, 'dog')).toBe(0);

  // Revive wolf and tame to completion -> converts wolf to owned dog
  wolf.hp = 65;
  wolf.state = 'graze';
  const res2 = orderTameAnimal(s, 1, [v.id], wolf.id);
  expect(res2.ok).toBe(true);
  for (let i = 0; i < LIVESTOCK.dog.tameTicks; i++) tickCivLivestock(s);
  expect(wolf.species).toBe('dog');
  expect(wolf.ownerFactionId).toBe(1);
  expect(wolf.tamed).toBe(true);
  expect(livestockCount(f, 'dog')).toBe(1);
  expect(v.action).toBe('idle');
  expect(canTameAnimal(s, 1, wolf.id)).toMatchObject({ ok: false, reason: 'already_owned' });

  // Test clean failure when villager dies mid-tame
  f.unlockedTechs.push('horse_taming');
  const v2 = (s.civUnits || []).find((u) => u && u.id !== v.id && u.factionId === 1 && u.typeId === 'villager' && u.hp > 0);
  horse.x = v2.x + 0.5;
  horse.y = v2.y + 0.5;
  expect(orderTameAnimal(s, 1, [v2.id], horse.id).ok).toBe(true);
  tickCivLivestock(s);
  v2.hp = 0;
  v2.action = 'dead';
  tickCivLivestock(s);
  expect(v2.tameAnimalId).toBeNull();
  expect(horse.ownerFactionId ?? null).toBeNull();
  expect(livestockCount(f, 'horse')).toBe(0);

  // Re-ordering villager cancels taming cleanly
  expect(orderTameAnimal(s, 1, [v.id], horse.id).ok).toBe(true);
  expect(v.action).toBe('tame');
  issueUnitOrder(s, [v.id], { type: 'stop' });
  expect(v.tameAnimalId).toBeNull();
  expect(v.tameProgress).toBe(0);
});

test('breeding at completed animal_pen supports solo (2x) and pair (1x) with no cap', () => {
  const { s, f } = createCampaign(1);
  f.unlockedTechs.push('domestication_and_plow', 'horse_taming');
  f.stockpile.food = 1000;
  const cc = s.civBuildings[0];
  const pen = placeCivBuilding(s, { factionId: 1, typeId: 'animal_pen', x: cc.x + 4, y: cc.y, completed: false });

  // Incomplete pen rejected
  f.livestock = { dog: 0, ox: 0, horse: 1 };
  expect(breedLivestock(s, pen.id, 'horse')).toMatchObject({ ok: false, reason: 'invalid_building' });
  pen.completed = true;
  pen.buildProgress = pen.buildWork;

  // 0 owned rejected
  expect(breedLivestock(s, pen.id, 'ox')).toMatchObject({ ok: false, reason: 'missing_livestock', kind: 'ox', required: 1, have: 0 });

  // 1 owned breeds in 2x time
  const solo = breedLivestock(s, pen.id, 'horse');
  expect(solo.ok).toBe(true);
  expect(solo.solo).toBe(true);
  expect(solo.totalTicks).toBe(LIVESTOCK.horse.breedTicks * LIVESTOCK.horse.soloBreedMult);
  expect(f.stockpile.food).toBe(1000 - LIVESTOCK.horse.breedCost.food);

  // Cancel refunds food
  expect(cancelBreedLivestock(s, pen.id).ok).toBe(true);
  expect(f.stockpile.food).toBe(1000);

  // 2 owned breeds in normal 1x time, and no ownership cap
  f.livestock.horse = 25;
  const pair = breedLivestock(s, pen.id, 'horse');
  expect(pair.ok).toBe(true);
  expect(pair.solo).toBe(false);
  expect(pair.totalTicks).toBe(LIVESTOCK.horse.breedTicks);
  advance(s, pair.totalTicks);
  expect(livestockCount(f, 'horse')).toBe(26);
});

test('campaign mounted units consume and refund livestock; skirmish keeps old behavior', () => {
  const { s, f } = createCampaign(1);
  f.unlockedTechs.push('domestication_and_plow', 'horse_taming', 'wheel_and_chariotry');
  f.eraIndex = 1;
  f.stockpile = { wood: 1000, food: 1000, stone: 1000, gold: 1000, iron: 1000, oil: 0, science: 0, compute: 0 };
  f.livestock = { dog: 0, ox: 0, horse: 1 };

  const cc = s.civBuildings[0];
  const stable = placeCivBuilding(s, { factionId: 1, typeId: 'chariot_stable', x: cc.x + 5, y: cc.y, completed: true });
  placeCivBuilding(s, { factionId: 1, typeId: 'mud_hut', x: cc.x - 4, y: cc.y, completed: true });

  // War chariot needs 2 horses, we only have 1
  expect(trainCivUnit(s, stable.id, 'war_chariot')).toMatchObject({
    ok: false,
    reason: 'missing_livestock',
    kind: 'horse',
    required: 2,
    have: 1,
  });

  // With 2 horses, queuing consumes them and cancel refunds them
  f.livestock.horse = 2;
  const q = trainCivUnit(s, stable.id, 'war_chariot');
  expect(q.ok).toBe(true);
  expect(livestockCount(f, 'horse')).toBe(0);
  expect(q.entry.livestockUsed).toEqual({ horse: 2 });

  const c = cancelCivUnitTraining(s, stable.id, 0);
  expect(c.ok).toBe(true);
  expect(livestockCount(f, 'horse')).toBe(2);

  // Campaign rival also must have horses
  s.civFactions.push({
    id: 2, name: 'Rival', eraIndex: 1,
    unlockedTechs: ['domestication_and_plow', 'horse_taming', 'wheel_and_chariotry'],
    stockpile: { wood: 1000, food: 1000, stone: 1000, gold: 1000, iron: 1000, oil: 0, science: 0, compute: 0 },
    livestock: { dog: 0, ox: 0, horse: 0 },
  });
  const rivalStable = placeCivBuilding(s, { factionId: 2, typeId: 'chariot_stable', x: cc.x + 12, y: cc.y, completed: true });
  placeCivBuilding(s, { factionId: 2, typeId: 'mud_hut', x: cc.x + 15, y: cc.y, completed: true });
  spawnCivUnit(s, { factionId: 2, typeId: 'villager', x: cc.x + 14, y: cc.y + 4 }); // rivals enlist villagers too
  expect(trainCivUnit(s, rivalStable.id, 'war_chariot')).toMatchObject({
    ok: false,
    reason: 'missing_livestock',
    kind: 'horse',
    required: 2,
    have: 0,
  });

  // Skirmish keeps old behavior (does not require horses)
  s.civRts = { activeSkirmishPreset: 'test' };
  f.livestock.horse = 0;
  expect(trainCivUnit(s, stable.id, 'war_chariot').ok).toBe(true);
});

test('passive effects: dogs drive off predators near home, oxen improve farming', () => {
  const { s, f } = createCampaign(1);
  const cc = s.civBuildings[0];
  const anchorX = cc.x + (cc.w || 2) * 0.5;
  const anchorY = cc.y + (cc.h || 2) * 0.5;

  // Dog effect: drives off a predator within guard radius and records dogAlert
  f.livestock = { dog: 1, ox: 0, horse: 0 };
  const wolf = findAnimal(s, 'wolf');
  wolf.x = anchorX + 3;
  wolf.y = anchorY;
  wolf.ownerFactionId = null;
  wolf.state = 'stalk';
  const startDist = Math.hypot(wolf.x - anchorX, wolf.y - anchorY);
  tickCivLivestock(s);
  expect(wolf.state).toBe('flee');
  expect(Math.hypot(wolf.x - anchorX, wolf.y - anchorY)).toBeGreaterThan(startDist);
  expect(f.dogAlert?.species).toBe('wolf');

  // Ox effect: farmland produces more food with oxen than without
  const tile = s.map.tiles.find((t) => t && t.terrain !== 'water' && t.terrain !== 'deep_water' && !t.water);
  tile.farmland = { fertility: 70, outputFoodPerMonth: 20, plantedTick: 0 };
  f.livestock.ox = 0;
  const base = tickAgricultureAndPopulation(s);
  f.livestock.ox = 4;
  expect(livestockFarmMult(f)).toBeGreaterThan(1);
  const boosted = tickAgricultureAndPopulation(s);
  expect(boosted.foodProduced).toBeGreaterThan(base.foodProduced);
});

test('save/reload migration and checksum cover all new state; old saves load with zero animals', () => {
  const { s, f } = createCampaign(1);
  f.unlockedTechs.push('fire_hearths', 'domestication_and_plow', 'horse_taming');
  f.stockpile.food = 500;
  const cc = s.civBuildings[0];
  const pen = placeCivBuilding(s, { factionId: 1, typeId: 'animal_pen', x: cc.x + 4, y: cc.y, completed: true });
  f.livestock = { dog: 1, ox: 2, horse: 3 };
  breedLivestock(s, pen.id, 'horse');

  const h1 = stateChecksum(s);
  const reloaded = migrate(JSON.parse(JSON.stringify(s)));
  expect(stateChecksum(reloaded)).toBe(h1);
  expect(reloaded.civFactions[0].livestock).toEqual({ dog: 1, ox: 2, horse: 3 });

  // Changing livestock count changes checksum
  reloaded.civFactions[0].livestock.horse = 4;
  expect(stateChecksum(reloaded)).not.toBe(h1);

  // Old save without livestock fields migrates to zeros
  const old = JSON.parse(JSON.stringify(s));
  delete old.civFactions[0].livestock;
  for (const a of old.civGame) { delete a.ownerFactionId; delete a.tamed; }
  const migratedOld = migrate(old);
  expect(migratedOld.civFactions[0].livestock).toEqual({ dog: 0, ox: 0, horse: 0 });
  expect(migratedOld.civGame.every((a) => !('ownerFactionId' in a) && !('tamed' in a))).toBe(true);
});

// ---- Taming is a journey: with a load, round water, to an unreachable animal. ----

/** Flat dry ground around a villager with a wild dog `dx` tiles to the east. */
function tameScene(dx = 6) {
  const { g, s, f } = createCampaign(7);
  f.unlockedTechs.push('fire_hearths');
  const u = findVillager(s);
  const x0 = 24, y0 = 24;
  const tile = (x, y) => s.map.tiles[y * s.map.width + x];
  for (let y = y0 - 8; y <= y0 + 8; y++) for (let x = x0 - 8; x <= x0 + dx + 8; x++) Object.assign(tile(x, y), { terrain: 'grass', height: 1, building: null });
  s.civResources = s.civResources.filter((r) => Math.abs(r.x - x0) > 16 || Math.abs(r.y - y0) > 16);
  s.civBuildings = s.civBuildings.filter((b) => Math.abs(b.x - x0) > 16 || Math.abs(b.y - y0) > 16);
  s.civUnits = [u];
  Object.assign(u, { x: x0 + 0.5, y: y0 + 0.5, action: 'idle', playerOrdered: false, insideBuildingId: null, targetResourceId: null, targetBuildingId: null });
  const dog = findAnimal(s, 'dog');
  s.civGame = [dog];
  /** The animal stays put; its own AI is not what is tested. */
  const hold = () => Object.assign(dog, { x: x0 + 0.5 + dx, y: y0 + 0.5, vx: 0, vy: 0, state: 'rest', ownerFactionId: dog.ownerFactionId ?? null });
  hold();
  const run = (ticks, until) => {
    for (let i = 0; i < ticks; i++) {
      s.tick++;
      if (dog.ownerFactionId == null) hold();
      tickCivRts(s);
      if (until?.()) return true;
    }
    return false;
  };
  return { g, s, f, u, dog, x0, y0, tile, run };
}

test('a loaded villager tames first and delivers the load afterwards', () => {
  const { s, f, u, dog, run } = tameScene();
  s.tick = 24 * 40; // by day
  Object.assign(u, { carryType: 'wood', carryAmt: 6 });
  const wood = f.stockpile.wood;
  expect(orderTameAnimal(s, 1, [u.id], dog.id).ok).toBe(true);
  run(5);
  expect([u.action, u.tameAnimalId, u.carryAmt]).toEqual(['tame', dog.id, 6]);
  expect(run(900, () => dog.ownerFactionId === 1)).toBe(true);
  expect(u.carryAmt).toBe(6);
  expect(run(4000, () => u.carryAmt === 0)).toBe(true);
  expect(f.stockpile.wood).toBeGreaterThanOrEqual(wood + 6);
});

test('an animal behind water is reached by the way round', () => {
  const { s, u, dog, x0, y0, tile, run } = tameScene(8);
  for (let y = y0 - 5; y <= y0 + 5; y++) tile(x0 + 4, y).terrain = 'water';
  expect(orderTameAnimal(s, 1, [u.id], dog.id).ok).toBe(true);
  expect(run(2400, () => dog.ownerFactionId === 1)).toBe(true);
});

test('an animal on an island frees the villager and says why', () => {
  const { s, u, dog, x0, y0, tile, run } = tameScene(8);
  for (let y = y0 - 2; y <= y0 + 2; y++) for (let x = x0 + 6; x <= x0 + 10; x++) if (y !== y0 || x !== x0 + 8) tile(x, y).terrain = 'water';
  expect(orderTameAnimal(s, 1, [u.id], dog.id).ok).toBe(true);
  expect(run(2600, () => u.tameAnimalId == null)).toBe(true);
  expect(u.action).not.toBe('tame');
  expect(dog.ownerFactionId ?? null).toBeNull();
  expect(s.civFloatingEvents.some((e) => e.text === 'Cannot reach the dog')).toBe(true);
});

test('a loaded villager keeps an order to fetch gear', () => {
  const { s, u, run } = tameScene();
  placeCivBuilding(s, { factionId: 1, typeId: 'armory_workshop', x: 28, y: 22, completed: true });
  Object.assign(u, { carryType: 'wood', carryAmt: 6, action: 'equip', equipBuildingId: s.civBuildings.at(-1).id, targetX: 29, targetY: 23 });
  run(3);
  expect(['equip', 'idle']).toContain(u.action);
  expect(u.carryAmt).toBe(6);
});
