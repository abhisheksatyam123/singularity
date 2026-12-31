// Protects per-building roster/orders, build progress states and independent training, crafting and research progress display.
// Covers civUnits.js, civRtsEras.js and buildingPanel.js.
import { expect, test } from 'bun:test';
import { CIV_BUILDINGS } from '../js/config/civ/civUnits.js';
import { CIV_TECHS } from '../js/config/civ/civRtsEras.js';
import { buildingPanelModel } from '../js/ui/hud/buildingPanel.js';

function fixture(typeId) {
  const faction = { id: 1, eraIndex: 0, unlockedTechs: [], stockpile: { food: 100, wood: 80, stone: 30 } };
  const building = { typeId, id: 10, factionId: 1, completed: true, hp: 175 };
  const state = { civFactions: [faction], civBuildings: [building], civUnits: [] };
  return { building, faction, state, panel: () => buildingPanelModel(state, building, faction.eraIndex) };
}

test('each building exposes only its own roster, production and site orders', () => {
  for (const def of CIV_BUILDINGS) {
    const { building, faction, panel } = fixture(def.id);
    faction.eraIndex = 7;
    faction.unlockedTechs = CIV_TECHS.map(t => t.id);
    const model = panel();
    expect(model.name).toBe(def.name);
    expect(model.tasks.length).toBeGreaterThan(0);
    for (const recipe of model.recipes) expect(recipe.craftRecipe.buildings).toContain(def.id);
    for (const unit of model.roster.all) expect(def.trainsUnits).toContain(unit.id);
    expect(model.acts.some(([id]) => id === 'rally')).toBe(!!model.roster.all.length);
    building.completed = false;
    const site = panel();
    expect(site.acts.map(([id]) => id)).toContain('help_build');
    expect(site.roster.all.length + site.recipes.length + site.goods.length).toBe(0);
  }
});

test('construction uses the instance work and distinguishes walking and building', () => {
  const { state, building, panel } = fixture('civic_center');
  Object.assign(building, { completed: false, buildWork: 250, buildProgress: 80 });
  expect(panel().tasks[0].slice(1)).toEqual(['Construction', 'Needs builder', 32]);
  state.civUnits.push({ targetBuildingId: 10, factionId: 1, action: 'walk' });
  expect(panel().tasks[0][2]).toBe('Builder on the way');
  state.civUnits[0].action = 'build';
  expect(panel().tasks[0][2]).toBe('Building');
});

test('training, crafting and research show independent progress, not a stale ready state', () => {
  const { building, faction, panel } = fixture('civic_center');
  building.trainQueue = [{ typeId: 'villager', totalTicks: 40, remainingTicks: 10 }];
  building.craftJob = { itemId: 'wpn_wooden_club', totalTicks: 60, remainingTicks: 30 };
  faction.activeResearch = { techId: 'flint_tools', progress: 20, required: 100 };
  expect(panel().tasks.map(t => [t[1], t[3]])).toEqual([['Training', 75], ['Crafting', 50], ['Research', 20]]);
  const hut = fixture('mud_hut');
  hut.faction.activeResearch = faction.activeResearch;
  expect(hut.panel().tasks[0][1]).toBe('Idle');
  expect(hut.panel().roster.all.map(u => u.id)).toEqual(['villager']);
});

test('Barracks distinguishes recruit travel and hides manufacturing with a Workshop', () => {
  const { state, building, panel } = fixture('barracks');
  state.civBuildings.push({ typeId: 'armory_workshop', completed: true, hp: 300, factionId: 1 });
  building.trainQueue = [{ typeId: 'clubman', recruitUnitId: 3, totalTicks: 60, remainingTicks: 48 }];
  expect(panel().recipes).toEqual([]);
  expect(panel().tasks[0][1]).toBe('Recruit en route');
  building.trainQueue[0].arrived = true;
  expect(panel().tasks[0].slice(1, 4)).toEqual(['Training', 'Clubman', 20]);
});

test('Workshop reports missing ingredients, paid job, and completed state separately', () => {
  const { faction, building, panel } = fixture('armory_workshop');
  faction.stockpile.wood = 0;
  building.craftQueue = ['wpn_wooden_club'];
  expect(panel().tasks[0][1]).toBe('Needs wood');
  building.craftJob = { itemId: building.craftQueue.shift(), totalTicks: 60, remainingTicks: 6 };
  expect(panel().tasks[0].slice(1)).toEqual(['Crafting', 'Hardwood War Club', 90]);
  building.craftJob = null;
  expect(panel().tasks[0][1]).toBe('Idle');
});

test('granary shows only food, distinguishes local bonus from settlement capacity', () => {
  const { state, panel, faction } = fixture('granary');
  state.civBuildings.push({ typeId: 'civic_center', completed: true, hp: 300, factionId: 1 });
  faction.stockpile.food = 900;
  expect(panel().goods).toEqual(['food']);
  expect(panel().stats).toContainEqual(['food', '+600']);
  expect(panel().storage.food).toEqual({ have: 900, cap: 900 });
  expect(panel().tasks[0][1]).toBe('Storage full');
});
