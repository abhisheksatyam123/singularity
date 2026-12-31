// Protects new-game rival preferences, URL query parsing and livestock/wildlife HUD wiring.
// Covers newGamePrefs.js, livestockUi.js, buildingPanel.js and wildlifeInspector.js.
import { expect, test, describe } from 'bun:test';
import {
  DEFAULT_RIVALS,
  NEW_GAME_RIVALS_KEY,
  SINGULARITY_SCENARIO_ID,
  carryOverNewGameSettings,
  loadNewGameRivals,
  parseNewGameRivals,
  parseRivalQuery,
  saveNewGameRivals,
} from '../js/ui/prefs/newGamePrefs.js';
import {
  AGRICULTURE_TECH_ID,
  ageGateStatus,
  allowedFarmTilesNear,
  breedingCardModel,
  decorateAnimalInspectorModel,
  dogAlertMessage,
  farmTileCheck,
  formatLivestockNeed,
  hasAnyLivestockTech,
  livestockReasonMessage,
  livestockUnlockedByTech,
  techLockMessage,
  unitLivestockShortfall,
  visibleLivestockKinds,
} from '../js/ui/hud/livestockUi.js';
import { buildingPanelModel } from '../js/ui/hud/buildingPanel.js';
import { wildlifeInspectorModel } from '../js/ui/hud/wildlifeInspector.js';
import { createRtsSelectController, tameableAtPoint } from '../js/ui/tools/rtsSelectTool.js';
import { Game } from '../js/simulation/core/game.js';

describe('New game rival preferences and URL parsing', () => {
  test('defaults to None rivals and normal difficulty and rejects invalid values', () => {
    expect(parseNewGameRivals(null)).toEqual(DEFAULT_RIVALS);
    expect(parseNewGameRivals('not-json')).toEqual(DEFAULT_RIVALS);
    expect(parseNewGameRivals('{"rivals":9,"rivalDifficulty":"ultra"}')).toEqual({ rivals: 0, rivalDifficulty: 'normal' });
    expect(parseNewGameRivals('{"rivals":2,"rivalDifficulty":"hard"}')).toEqual({ rivals: 2, rivalDifficulty: 'hard' });
  });

  test('parseRivalQuery only emits valid explicit query parameters', () => {
    expect(parseRivalQuery(new URLSearchParams(''))).toEqual({});
    expect(parseRivalQuery(new URLSearchParams('rivals=3&difficulty=hard'))).toEqual({ rivals: 3, rivalDifficulty: 'hard' });
    expect(parseRivalQuery(new URLSearchParams('rivals=0&difficulty=easy'))).toEqual({ rivals: 0, rivalDifficulty: 'easy' });
    expect(parseRivalQuery(new URLSearchParams('rivals=5&difficulty=boss'))).toEqual({});
  });

  test('saveNewGameRivals / loadNewGameRivals and carryOverNewGameSettings respect campaign scope', () => {
    const store = new Map();
    const prev = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
    try {
      expect(loadNewGameRivals()).toEqual({ rivals: 0, rivalDifficulty: 'normal' });
      saveNewGameRivals({ rivals: 2, rivalDifficulty: 'easy' });
      expect(JSON.parse(store.get(NEW_GAME_RIVALS_KEY))).toEqual({ rivals: 2, rivalDifficulty: 'easy' });
      expect(loadNewGameRivals()).toEqual({ rivals: 2, rivalDifficulty: 'easy' });

      const camp = carryOverNewGameSettings({ scenario: SINGULARITY_SCENARIO_ID, seed: 7 }, {});
      expect(camp.rivals).toBe(2);
      expect(camp.rivalDifficulty).toBe('easy');

      const explicit = carryOverNewGameSettings({ scenario: SINGULARITY_SCENARIO_ID, rivals: 0 }, {});
      expect(explicit.rivals).toBe(0);

      const other = { scenario: 'other_scenario', seed: 7 };
      expect(carryOverNewGameSettings(other, {})).toBe(other);
    } finally {
      globalThis.localStorage = prev;
    }
  });
});

describe('Livestock UI helpers', () => {
  test('techLockMessage and livestockReasonMessage produce short plain English', () => {
    expect(techLockMessage('horse_taming')).toBe('Research Horse Taming first');
    expect(techLockMessage('fire_hearths')).toBe('Research Fire Hearths first');
    expect(techLockMessage('domestication_and_plow')).toBe('Research Agriculture & Oxen first');
    expect(livestockReasonMessage({ ok: false, reason: 'tech_locked', techId: 'horse_taming' })).toBe('Research Horse Taming first');
    expect(livestockReasonMessage({ ok: false, reason: 'missing_livestock', kind: 'horse', required: 2, have: 0 })).toBe('Need 2 horses (have 0)');
    expect(livestockReasonMessage({ ok: false, reason: 'missing_livestock', kind: 'ox', required: 1, have: 0 })).toBe('Need 1 ox (have 0)');
    expect(livestockReasonMessage({ ok: false, reason: 'missing_livestock', kind: 'horse', required: 1, have: 0, forBreed: true })).toBe('Tame a horse first');
    expect(livestockReasonMessage({ ok: false, reason: 'insufficient_resources', cost: { food: 90 } })).toBe('Need more food');
    expect(formatLivestockNeed({ horse: 2 })).toBe('2 horses');
    expect(dogAlertMessage('wolf')).toBe('Dogs drove off a wolf near camp.');
  });

  test('HUD livestock visibility waits for first related tech', () => {
    const empty = { id: 1, unlockedTechs: [], livestock: { dog: 0, ox: 0, horse: 0 } };
    expect(hasAnyLivestockTech(empty)).toBe(false);
    expect(visibleLivestockKinds(empty)).toEqual([]);

    const dogTech = { id: 1, unlockedTechs: ['fire_hearths'], livestock: { dog: 0, ox: 0, horse: 0 } };
    expect(hasAnyLivestockTech(dogTech)).toBe(true);
    expect(visibleLivestockKinds(dogTech)).toEqual(['dog']);

    const allTech = { id: 1, unlockedTechs: ['fire_hearths', 'domestication_and_plow', 'horse_taming'], livestock: { dog: 1, ox: 2, horse: 3 } };
    expect(visibleLivestockKinds(allTech)).toEqual(['dog', 'ox', 'horse']);
  });

  test('livestockUnlockedByTech maps the three species technologies', () => {
    expect(livestockUnlockedByTech('fire_hearths').map((d) => d.id)).toEqual(['dog']);
    expect(livestockUnlockedByTech('domestication_and_plow').map((d) => d.id)).toEqual(['ox']);
    expect(livestockUnlockedByTech('horse_taming').map((d) => d.id)).toEqual(['horse']);
    expect(livestockUnlockedByTech('flint_tools')).toEqual([]);
  });

  test('breedingCardModel distinguishes locked, missing wild animal, solo 2x time, food short, and ready', () => {
    const locked = breedingCardModel({ unlockedTechs: [], livestock: { horse: 0 } }, 'horse', { food: 200 });
    expect(locked.lockKind).toBe('tech');
    expect(locked.reason).toBe('Research Horse Taming first');

    const none = breedingCardModel({ unlockedTechs: ['horse_taming'], livestock: { horse: 0 } }, 'horse', { food: 200 });
    expect(none.lockKind).toBe('livestock');
    expect(none.reason).toBe('Tame a horse first');

    const solo = breedingCardModel({ unlockedTechs: ['horse_taming'], livestock: { horse: 1 } }, 'horse', { food: 200 });
    expect(solo.canBreed).toBe(true);
    expect(solo.solo).toBe(true);
    expect(solo.ticks).toBe(800);

    const short = breedingCardModel({ unlockedTechs: ['horse_taming'], livestock: { horse: 2 } }, 'horse', { food: 20 });
    expect(short.lockKind).toBe('need');
    expect(short.reason).toBe('Need 90 food');

    const ready = breedingCardModel({ unlockedTechs: ['horse_taming'], livestock: { horse: 2 } }, 'horse', { food: 200 });
    expect(ready.canBreed).toBe(true);
    expect(ready.solo).toBe(false);
    expect(ready.ticks).toBe(400);
  });


  test('ageGateStatus reflects Stone Age, later age discoveries, and hides on old saves without techLocks', () => {
    const stone = { history10k: { enabled: true, techLocks: true } };
    expect(ageGateStatus(stone, { eraIndex: 0, unlockedTechs: [] }).text).toBe('Bronze Age: 0 of 1 (Bronze Metallurgy)');
    expect(ageGateStatus(stone, { eraIndex: 0, unlockedTechs: ['bronze_metallurgy'] }).text).toBe('Bronze Age ready');

    const bronze = { history10k: { enabled: true, techLocks: true } };
    expect(ageGateStatus(bronze, { eraIndex: 1, unlockedTechs: ['irrigation_canals'] }).text).toBe('Iron & Classical Age: 1 of 3 Bronze Age discoveries');
    expect(ageGateStatus(bronze, { eraIndex: 1, unlockedTechs: ['irrigation_canals', 'masonry_walls', 'archery_fletching'] }).text).toBe('Iron & Classical Age ready');

    // Old save without techLocks after Stone Age -> hidden
    const oldSave = { history10k: { enabled: true } };
    expect(ageGateStatus(oldSave, { eraIndex: 1, unlockedTechs: [] })).toBeNull();
    // Final era -> hidden
    expect(ageGateStatus(bronze, { eraIndex: 7, unlockedTechs: [] })).toBeNull();
  });

  test('unitLivestockShortfall identifies mounted unit needs', () => {
    expect(unitLivestockShortfall({ livestock: { horse: 1 } }, 'war_chariot')).toEqual([{ kind: 'horse', required: 2, have: 1 }]);
    expect(unitLivestockShortfall({ livestock: { horse: 2 } }, 'war_chariot')).toBeNull();
    expect(unitLivestockShortfall({ livestock: { ox: 0 } }, 'bullock_cart')).toEqual([{ kind: 'ox', required: 1, have: 0 }]);
    expect(unitLivestockShortfall({ livestock: { horse: 0 } }, 'villager')).toBeNull();
  });
});

describe('Building panel and animal inspector integration', () => {
  test('animal_pen panel exposes 3 breeding cards, breedQueue progress, and civic_center exposes Farm', () => {
    const faction = { id: 1, eraIndex: 0, unlockedTechs: ['domestication_and_plow'], stockpile: { food: 200, wood: 100 }, livestock: { dog: 0, ox: 2, horse: 0 } };
    const pen = { id: 10, typeId: 'animal_pen', factionId: 1, completed: true, hp: 260, breedQueue: [{ kind: 'ox', totalTicks: 360, remainingTicks: 180 }] };
    const cc = { id: 1, typeId: 'civic_center', factionId: 1, completed: true, hp: 500 };
    const state = { civFactions: [faction], civBuildings: [cc, pen], civUnits: [] };

    const penModel = buildingPanelModel(state, pen, 0);
    expect(penModel.breeding.map((b) => b.kind)).toEqual(['dog', 'ox', 'horse']);
    expect(penModel.tasks[0][1]).toBe('Breeding');
    expect(penModel.tasks[0][2]).toBe('Ox');
    expect(penModel.tasks[0][3]).toBe(50);
    expect(penModel.breedQueue.length).toBe(1);

    const ccModel = buildingPanelModel(state, cc, 0);
    expect(ccModel.acts.some(([id]) => id === 'farm')).toBe(true);
  });

  test('decorateAnimalInspectorModel adds tame action, lock text, and live taming progress', () => {
    const horse = { id: 99, species: 'horse', x: 10, y: 10, hp: 50, maxHp: 50, state: 'graze', ownerFactionId: null };
    const faction = { id: 1, unlockedTechs: [], livestock: { dog: 0, ox: 0, horse: 0 } };
    const state = { civFactions: [faction], civGame: [horse], civUnits: [] };
    const base = wildlifeInspectorModel(state, { selectedAnimalId: 99 });

    const locked = decorateAnimalInspectorModel(state, base, 1);
    expect(locked.tameInfo.canTame).toBe(false);
    expect(locked.tameInfo.reason).toBe('Research Horse Taming first');
    expect(locked.carry).toBe('Research Horse Taming first');

    faction.unlockedTechs.push('horse_taming');
    const unlocked = decorateAnimalInspectorModel(state, base, 1);
    expect(unlocked.tameInfo.canTame).toBe(true);
    expect(unlocked.acts[0][0]).toBe('tame_animal');

    state.civUnits.push({ id: 5, factionId: 1, typeId: 'villager', action: 'tame', tameAnimalId: 99, tameProgress: 120, hp: 40 });
    const taming = decorateAnimalInspectorModel(state, base, 1);
    expect(taming.task).toBe('Being tamed 50%');
    expect(taming.taskProgress).toBe(50);
  });
});

describe('RTS taming menu and farm cultivation mode', () => {
  test('tameableAtPoint matches wild wolf/horse/ox and ignores deer/lion', () => {
    const animals = [
      { id: 1, species: 'deer', x: 10, y: 10, hp: 20, state: 'graze' },
      { id: 2, species: 'horse', x: 20, y: 20, hp: 50, state: 'graze', ownerFactionId: null },
      { id: 3, species: 'lion', x: 30, y: 30, hp: 80, state: 'graze' },
    ];
    const st = { civGame: animals };
    expect(tameableAtPoint(st, null, { x: 0, y: 0 }, { x: 10, y: 10 })).toBeNull();
    expect(tameableAtPoint(st, null, { x: 0, y: 0 }, { x: 30, y: 30 })).toBeNull();
    expect(tameableAtPoint(st, null, { x: 0, y: 0 }, { x: 20, y: 20 })?.id).toBe(2);
  });

  test('farmTileCheck enforces agriculture tech and terrain rules', () => {
    const g = Game.create({ scenario: 'human_history_10k', seed: 1 });
    const st = g.state;
    const fac = st.civFactions.find((f) => f.id === 1);
    const cc = st.civBuildings.find((b) => b.factionId === 1 && b.typeId === 'civic_center');
    const tx = Math.floor(cc.x) + 3;
    const ty = Math.floor(cc.y);
    const tile = st.map.tiles[ty * st.map.width + tx];
    tile.terrain = 'grass';
    tile.wilderness = false;
    tile.trees = 0;
    tile.farmland = null;
    tile.building = null;
    tile.water = false;

    const locked = farmTileCheck(st, tx, ty, 1);
    expect(locked.ok).toBe(false);
    expect(locked.message).toBe('Research Agriculture & Oxen first');

    fac.unlockedTechs.push(AGRICULTURE_TECH_ID);
    expect(farmTileCheck(st, tx, ty, 1).ok).toBe(true);
    expect(allowedFarmTilesNear(st, cc.x + 1, cc.y + 1, 5, 1).length).toBeGreaterThan(0);

    const renderer = {
      camera: { zoom: 1, worldToScreen: (x, y) => ({ x, y }) },
      pickTile: () => ({ x: tx, y: ty }),
      tileCenterScreen: (x, y) => ({ x: x * 10, y: y * 10 }),
      overlay: {},
    };
    const rts = createRtsSelectController({ game: g, renderer, onSelectionChange: () => {} });
    rts.setGame(g);
    const v = st.civUnits.find((u) => u.factionId === 1 && u.typeId === 'villager');
    rts.selectUnits([v.id]);

    const armed = rts.armFarm(true);
    expect(armed.ok).toBe(true);
    expect(rts.farmArmed).toBe(true);

    // Tap the cleared tile via handleTap -> cultivates and orders villager to farm it
    const orders = [];
    const origOrder = g.civOrder.bind(g);
    g.civOrder = (ids, o) => { orders.push({ ids, o }); return origOrder(ids, o); };
    rts.handleTap({ x: tx * 10, y: ty * 10 }, { pointerType: 'touch' });
    expect(st.map.tiles[ty * st.map.width + tx].farmland).toBeTruthy();
    expect(orders.length).toBe(1);
    expect(orders[0].o.type).toBe('gather');
    expect(rts.getSelection().lastFarmFeedback.ok).toBe(true);
  });

  test('tapping wild horse with villager selected opens animalOrderMenu with tame & hunt', () => {
    const g = Game.create({ scenario: 'human_history_10k', seed: 1 });
    const st = g.state;
    const fac = st.civFactions.find((f) => f.id === 1);
    const v = st.civUnits.find((u) => u.factionId === 1 && u.typeId === 'villager');
    const horse = { id: 9001, species: 'horse', x: 25, y: 25, hp: 50, maxHp: 50, state: 'graze', ownerFactionId: null };
    st.civGame.push(horse);
    const renderer = {
      camera: { zoom: 1, worldToScreen: (x, y) => ({ x, y }) },
      pickTile: () => ({ x: 25, y: 25 }),
      tileCenterScreen: (x, y) => ({ x: x * 10, y: y * 10 }),
      overlay: {},
    };
    const rts = createRtsSelectController({ game: g, renderer, onSelectionChange: () => {} });
    rts.setGame(g);
    rts.selectUnits([v.id]);

    // Locked first
    rts.handleTap({ x: 250, y: 250 }, { pointerType: 'touch' });
    const m1 = rts.getSelection().animalOrderMenu;
    expect(m1).toBeTruthy();
    expect(m1.animalId).toBe(9001);
    expect(m1.canTame).toBe(false);
    expect(m1.techId).toBe('horse_taming');
    expect(m1.canHunt).toBe(true);

    // Unlocked after researching horse_taming
    fac.unlockedTechs.push('horse_taming');
    rts.handleTap({ x: 250, y: 250 }, { pointerType: 'touch' });
    const m2 = rts.getSelection().animalOrderMenu;
    expect(m2.canTame).toBe(true);
  });
});
