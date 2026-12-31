// Protects Stone Workshop/Armory and Mud Hut registration, hauling/crafting loops and delegated commander automation.
// Covers civUnits.js, civWeapons.js, civArmory.js, civGathering.js and civStorage.js.
import { expect, test } from 'bun:test';
import { CIV_BUILDING_BY_ID, CIV_UNIT_BY_ID } from '../js/config/civ/civUnits.js';
import { CIV_WEAPONS, resolveEquippedUnitStats } from '../js/config/civ/civWeapons.js';
import {
  ensureFactionArmory,
  equipUnitFromArmory,
  queueArmoryCraft,
  tickCivArmory,
} from '../js/simulation/civ/economy/civArmory.js';
import { tickCivGathering } from '../js/simulation/civ/economy/civGathering.js';
import { depositResources, getFactionStorageCapacity, isStorageFull } from '../js/simulation/civ/economy/civStorage.js';
import { cancelArmoryCraft, clearArmoryQueue } from '../js/simulation/civ/economy/civArmory.js';
import { ensureFactionCommanders, setFactionCommanderMode, tickCivCommanders } from '../js/simulation/civ/ai/civCommanders.js';
import { placeCivBuilding, spawnCivUnit, tickCivUnits, trainCivUnit } from '../js/simulation/civ/units/civUnits.js';

function makeCampaignState() {
  return {
    tick: 0,
    width: 64,
    height: 64,
    map: { width: 64, height: 64, tiles: Array.from({ length: 64 * 64 }, () => ({ terrain: 'grass' })) },
    settings: { civRtsMode: true, history10k: true },
    history10k: { enabled: true, eraIndex: 0, unlockedTechs: [] },
    civFactions: [
      {
        id: 1,
        name: 'Player',
        isPlayer: true,
        eraIndex: 0,
        unlockedTechs: [],
        stockpile: { wood: 300, food: 300, stone: 150, iron: 0, gold: 0, oil: 0, science: 0, compute: 0 },
      },
    ],
    civBuildings: [],
    civUnits: [],
    civResources: [
      { id: 1, type: 'wood', x: 24, y: 20, amount: 400, maxAmount: 400 },
      { id: 2, type: 'stone', x: 26, y: 20, amount: 400, maxAmount: 400 },
      { id: 3, type: 'food', x: 24, y: 22, amount: 400, maxAmount: 400 },
    ],
  };
}

test('Stone Workshop & Armory, Mud Hut villager production, and all gear BOMs are registered', () => {
  expect(CIV_BUILDING_BY_ID.armory_workshop).toBeTruthy();
  expect(CIV_BUILDING_BY_ID.armory_workshop.eraId).toBe('stone_age');
  expect(CIV_BUILDING_BY_ID.armory_workshop.dropoffResources).toContain('wood');
  expect(CIV_BUILDING_BY_ID.armory_workshop.dropoffResources).toContain('stone');
  expect(CIV_BUILDING_BY_ID.mud_hut.trainsUnits).toContain('villager');

  expect(CIV_WEAPONS.length).toBeGreaterThanOrEqual(56);
  const basket = CIV_WEAPONS.find((w) => w.id === 'tool_woven_basket');
  expect(basket).toBeTruthy();
  expect(basket.stats.carryCapBonus).toBeGreaterThan(0);
  expect(basket.craftRecipe.buildings).toContain('armory_workshop');

  for (const item of CIV_WEAPONS) {
    expect(Object.keys(item.craftRecipe.inputs).length, item.id + ' missing raw inputs').toBeGreaterThan(0);
    expect(item.craftRecipe.buildings.length, item.id + ' missing crafting building').toBeGreaterThan(0);
    expect(item.craftRecipe.craftTicks).toBeGreaterThan(0);
  }
});

test('full connected loop: Mud Hut produces Villager -> Villager hauls raw Wood/Stone to Workshop -> Workshop crafts Tools/Baskets/Weapons/Clothes -> Villager trains at Barracks -> equips at Workshop', () => {
  const s = makeCampaignState();
  const f = s.civFactions[0];
  placeCivBuilding(s, { factionId: 1, typeId: 'civic_center', x: 14, y: 16, completed: true });
  const hut = placeCivBuilding(s, { factionId: 1, typeId: 'mud_hut', x: 18, y: 16, completed: true });
  const ws = placeCivBuilding(s, { factionId: 1, typeId: 'armory_workshop', x: 20, y: 16, completed: true });
  const brk = placeCivBuilding(s, { factionId: 1, typeId: 'barracks', x: 24, y: 16, completed: true });
  setFactionCommanderMode(s, 1, 'quartermaster', 'manual');

  // 1. With 0 villagers, Barracks refuses training — people must come from Huts first!
  expect(trainCivUnit(s, brk.id, 'clubman').reason).toBe('no_villager_recruit');

  // 2. Produce 2 Villagers from the Mud Hut
  expect(trainCivUnit(s, hut.id, 'villager').ok).toBe(true);
  expect(trainCivUnit(s, hut.id, 'villager').ok).toBe(true);
  for (let i = 0; i < 500; i++) {
    s.tick++;
    tickCivUnits(s);
    if (s.civUnits.filter((u) => u.typeId === 'villager').length >= 2) break;
  }
  const villagers = s.civUnits.filter((u) => u.typeId === 'villager');
  expect(villagers.length).toBe(2);

  // 3. Villager #0 physically hauls Wood directly to the Stone Workshop & Armory
  const hauler = villagers[0];
  hauler.x = ws.x + 1;
  hauler.y = ws.y + 1;
  hauler.carryType = 'wood';
  hauler.carryAmt = 10;
  hauler.action = 'haul';
  hauler.targetBuildingId = null;
  hauler.supplyWorkshopId = ws.id;
  ws.workshopInput ??= { wood: 0, stone: 0, food: 0, iron: 0 };
  tickCivGathering(s);
  expect(ws.workshopInput.wood).toBeGreaterThanOrEqual(10);

  // 4. Barracks enlists Villager #1 (who walks to Barracks and trains into an UNARMED Clubman!)
  const tr = trainCivUnit(s, brk.id, 'clubman');
  expect(tr.ok).toBe(true);
  expect(tr.recruitUnitId).not.toBeNull();
  for (let i = 0; i < 500; i++) {
    s.tick++;
    tickCivUnits(s);
    if (s.civUnits.some((u) => u.typeId === 'clubman')) break;
  }
  const clubman = s.civUnits.find((u) => u.typeId === 'clubman');
  expect(Boolean(clubman)).toBe(true);
  // Total headcount stayed 2 (1 villager converted into 1 clubman — not cloned out of thin air!)
  expect(s.civUnits.filter((u) => u.action !== 'dead').length).toBe(2);
  expect(clubman.equipment.weapon).toBeNull();
  expect(clubman.unarmed).toBe(true);

  const unarmedStats = resolveEquippedUnitStats(clubman, CIV_UNIT_BY_ID.clubman);
  expect(unarmedStats.armed).toBe(false);
  expect(unarmedStats.attack).toBe(3);

  // 5. Workshop & Armory crafts Hardwood War Club + Cured Hide Tunic from raw materials
  //    and the unarmed Clubman autonomously walks to the Workshop to equip both!
  const woodBefore = f.stockpile.wood;
  expect(queueArmoryCraft(s, ws.id, 'wpn_wooden_club', 1).ok).toBe(true);
  expect(queueArmoryCraft(s, ws.id, 'clo_cured_hide_tunic', 1).ok).toBe(true);
  for (let i = 0; i < 600; i++) {
    s.tick++;
    tickCivUnits(s);
    tickCivArmory(s);
  }
  expect(f.stockpile.wood).toBeLessThan(woodBefore);
  expect(clubman.equipment.weapon).toBe('wpn_wooden_club');
  expect(clubman.equipment.clothes).toBe('clo_cured_hide_tunic');
  expect(clubman.unarmed).toBe(false);

  const armedStats = resolveEquippedUnitStats(clubman, CIV_UNIT_BY_ID.clubman);
  expect(armedStats.attack).toBeGreaterThan(unarmedStats.attack);
  expect(armedStats.armor).toBeGreaterThan(unarmedStats.armor);

  // 6. Research flint_tools + woven_baskets -> Villager equips Flint Blades + Woven Basket (+carry cap!)
  //    and Clubman upgrades to Flint Club + Woven Shield (returning old Wooden Club to Armory stock!)
  f.unlockedTechs.push('flint_tools', 'woven_baskets');
  const armory = ensureFactionArmory(f);
  armory.stock.tool_flint_scrapers = 1;
  armory.stock.tool_woven_basket = 1;
  armory.stock.wpn_flint_club = 1;
  armory.stock.arm_woven_hide = 1;

  const remainingVillager = s.civUnits.find((u) => u.typeId === 'villager');
  equipUnitFromArmory(remainingVillager, f);
  expect(remainingVillager.equipment.tool).toBe('tool_flint_scrapers');
  expect(remainingVillager.equipment.basket).toBe('tool_woven_basket');
  const vStats = resolveEquippedUnitStats(remainingVillager, CIV_UNIT_BY_ID.villager);
  expect(vStats.carryCapBonus).toBe(8);
  expect(vStats.gatherMult).toBeGreaterThan(1.1);

  equipUnitFromArmory(clubman, f);
  expect(clubman.equipment.weapon).toBe('wpn_flint_club');
  expect(clubman.equipment.armor).toBe('arm_woven_hide');
  expect(armory.stock.wpn_wooden_club).toBe(1);
});

test('delegated Commanders (Quartermaster, Steward, Marshal) automate Workshop tools/gear & idle units without overriding player orders', () => {
  const s = makeCampaignState();
  const f = s.civFactions[0];
  f.unlockedTechs.push('flint_tools', 'woven_baskets');
  placeCivBuilding(s, { factionId: 1, typeId: 'civic_center', x: 16, y: 16, completed: true });
  placeCivBuilding(s, { factionId: 1, typeId: 'armory_workshop', x: 20, y: 16, completed: true });
  const vIdle = spawnCivUnit(s, { factionId: 1, typeId: 'villager', x: 18, y: 18, withEquipment: true });
  const vPlayer = spawnCivUnit(s, { factionId: 1, typeId: 'villager', x: 19, y: 18, withEquipment: true });
  vPlayer.playerOrdered = true;

  const cmds = ensureFactionCommanders(f);
  expect(cmds.quartermaster.mode).toBe('auto');
  expect(cmds.marshal.mode).toBe('defend');

  expect(setFactionCommanderMode(s, 1, 'steward', 'balanced').ok).toBe(true);
  s.tick = 30;
  tickCivCommanders(s);

  // Quartermaster auto-targets Stone Tools, Woven Baskets, Weapons, Clothes & Armor at the Workshop
  expect((f.armory.targets.tool_flint_scrapers || 0)).toBeGreaterThan(0);
  expect((f.armory.targets.tool_woven_basket || 0)).toBeGreaterThan(0);
  expect((f.armory.targets.wpn_flint_club || 0)).toBeGreaterThan(0);
  expect(vIdle.targetResourceId).not.toBeNull();
  expect(vPlayer.targetResourceId).toBeNull();
});

test('per-resource storage caps clamp deposits; Storage Pit / Granary / Depot expand capacity', () => {
  const s = makeCampaignState();
  const f = s.civFactions[0];
  placeCivBuilding(s, { factionId: 1, typeId: 'civic_center', x: 14, y: 14, completed: true });
  // Starting Civic Center gives generous but finite caps
  const baseCaps = getFactionStorageCapacity(s, 1);
  expect(baseCaps.wood).toBe(500);
  expect(baseCaps.food).toBe(300);

  f.stockpile.wood = 495;
  // Only 5 of 100 fits (cap 500) — the rest stays carried
  expect(depositResources(s, 1, 'wood', 100)).toBe(5);
  expect(f.stockpile.wood).toBe(500);
  expect(isStorageFull(s, 1, 'wood')).toBe(true);

  // Building a Storage Pit physically expands wood/stone/food storage
  placeCivBuilding(s, { factionId: 1, typeId: 'storage_pit', x: 20, y: 16, completed: true });
  const afterPit = getFactionStorageCapacity(s, 1);
  expect(afterPit.wood).toBe(900);
  expect(afterPit.stone).toBe(600);
  expect(depositResources(s, 1, 'wood', 100)).toBe(100);
  expect(f.stockpile.wood).toBe(600);

  // Granary is food specialist storage
  f.stockpile.food = baseCaps.food;
  placeCivBuilding(s, { factionId: 1, typeId: 'granary', x: 22, y: 16, completed: true });
  const afterGranary = getFactionStorageCapacity(s, 1);
  expect(afterGranary.food).toBe(baseCaps.food + 200 + 600);
});

test('Workshop crafting queue can be cancelled item-by-item and cleared entirely', () => {
  const s = makeCampaignState();
  placeCivBuilding(s, { factionId: 1, typeId: 'civic_center', x: 14, y: 14, completed: true });
  const ws = placeCivBuilding(s, { factionId: 1, typeId: 'armory_workshop', x: 19, y: 16, completed: true });
  expect(queueArmoryCraft(s, ws.id, 'wpn_wooden_club', 2).ok).toBe(true);
  expect(queueArmoryCraft(s, ws.id, 'clo_cured_hide_tunic', 1).ok).toBe(true);
  expect(ws.craftQueue.length).toBe(3);

  const one = cancelArmoryCraft(s, ws.id);
  expect(one.ok).toBe(true);
  expect(ws.craftQueue.length).toBe(2);

  const cleared = clearArmoryQueue(s, ws.id);
  expect(cleared.removed).toBe(2);
  expect(ws.craftQueue.length).toBe(0);
});
