// Protects wildlife inspector view-model shape for null, deer and predator selections including stats, hunger and pride size.
// Covers wildlifeInspector.js, rtsSelectTool.js, wildlifeClips.js and pixelSprites.js.
import { test, expect } from 'bun:test';
import { wildlifeInspectorModel, wildlifePortraitKey, wildlifePortraitSrc, clearWildlifePortraitCache } from '../js/ui/hud/wildlifeInspector.js';
import { createRtsSelectController } from '../js/ui/tools/rtsSelectTool.js';
import { WILDLIFE_CLIPS } from '../js/renderer/civ/wildlifeClips.js';
import { pixelRows } from '../js/renderer/civ/pixelSprites.js';

const animal = (id, species, x, extra = {}) => ({
  id, species, x, y: 4, hp: 30, maxHp: 30, state: 'graze', herdId: 1, stamina: 200, ...extra,
});

test('model is null without a living selected animal', () => {
  const state = { civGame: [animal(1, 'deer', 2), animal(2, 'deer', 3, { state: 'dead', hp: 0 })] };
  expect(wildlifeInspectorModel(null, { selectedAnimalId: 1 })).toBeNull();
  expect(wildlifeInspectorModel(state, null)).toBeNull();
  expect(wildlifeInspectorModel(state, {})).toBeNull();
  expect(wildlifeInspectorModel(state, { selectedAnimalId: 2 })).toBeNull();
  expect(wildlifeInspectorModel(state, { selectedAnimalId: 99 })).toBeNull();
});

test('deer model: species, sex role, hp, live stats, food, task and deselect action', () => {
  const stag = animal(5, 'deer', 3, { antlers: true, herdId: 2, stamina: 120, hp: 27, maxHp: 31, state: 'graze' });
  const doe = animal(8, 'deer', 5, { antlers: false, herdId: 2 });
  const fawn = animal(9, 'fawn', 6, { herdId: 2 });
  const state = { civGame: [stag, doe, fawn] };
  const sel = { selectedAnimalId: 5 };
  const m = wildlifeInspectorModel(state, sel);
  expect(m.kind).toBe('animal');
  expect(m.name).toBe('Deer');
  expect(m.roleLabel).toBe('Stag · Grazer');
  expect(m.hp).toBe(27);
  expect(m.maxHp).toBe(31);
  expect(m.task).toBe('Grazing');
  expect(m.carry).toBe('');
  expect(m.portraitAnimal).toBe(stag);
  expect(m.actions).toEqual([['deselect', 'Deselect']]);
  expect(m.stats.length).toBeLessThanOrEqual(3);
  expect(m.stats).toEqual([['Stamina', '120/240'], ['Herd', '3'], ['Food', '150']]);
  const labels = m.stats.map((s) => s[0]);
  expect(labels.includes('Health')).toBe(false);
  expect(labels.includes('Species')).toBe(false);
  expect(labels.includes('Behaviour')).toBe(false);

  // Live updates: same selection, changed animal fields are reflected immediately.
  stag.hp = 11;
  stag.state = 'flee';
  stag.stamina = 0;
  doe.state = 'dead'; doe.hp = 0;
  const live = wildlifeInspectorModel(state, sel);
  expect(live.hp).toBe(11);
  expect(live.task).toBe('Fleeing');
  expect(live.stats).toEqual([['Stamina', '0/240'], ['Herd', '2'], ['Food', '150']]);

  // Doe role + juvenile food marker.
  expect(wildlifeInspectorModel(state, { selectedAnimalId: 8 })).toBeNull();
  const fawnM = wildlifeInspectorModel(state, { selectedAnimalId: 9 });
  expect(fawnM.roleLabel).toBe('Grazer');
  expect(fawnM.carry).toBe('');
  expect(fawnM.stats.find((s) => s[0] === 'Food')).toEqual(['Food', '—']);

  stag.antlers = false;
  expect(wildlifeInspectorModel(state, sel).roleLabel).toBe('Doe · Grazer');
});

test('predator model: hunger and pride size, tiger solitary', () => {
  const lion = animal(20, 'lion', 4, { herdId: 7, hp: 120, maxHp: 140, stamina: 100, hunger: 3250, state: 'stalk' });
  const lioness = animal(21, 'lioness', 4, { herdId: 7, stamina: 120 });
  const tiger = animal(22, 'tiger', 9, { herdId: 12, hunger: 0, stamina: 70 });
  const state = { civGame: [lion, lioness, tiger] };
  const m = wildlifeInspectorModel(state, { selectedAnimalId: 20 });
  expect(m.name).toBe('Lion');
  expect(m.roleLabel).toBe('Predator');
  expect(m.task).toBe('Stalking prey');
  expect(m.stats).toEqual([['Stamina', '100/100'], ['Pride', '2'], ['Hunger', '50%']]);
  expect(m.carry).toBe('Food 150');
  const t = wildlifeInspectorModel(state, { selectedAnimalId: 22 });
  expect(t.stats).toEqual([['Stamina', '70/70'], ['Hunger', '0%'], ['Group', 'Solitary']]);
});

test('every animal species has a real pixel portrait sprite', () => {
  for (const species of Object.keys(WILDLIFE_CLIPS)) {
    for (const antlers of species === 'deer' ? [false, true] : [false]) {
      const key = wildlifePortraitKey({ species, antlers });
      const rows = pixelRows(key);
      expect(Array.isArray(rows) && rows.length > 0).toBe(true);
    }
  }
});

test('portrait data URL helper uses a square canvas and caches', () => {
  const made = [];
  const stubCanvas = () => {
    const c = { width: 0, height: 0 };
    c.getContext = () => ({ fillStyle: '', fillRect() {}, drawImage() {}, imageSmoothingEnabled: true });
    c.toDataURL = () => 'data:image/png;base64,stub';
    made.push(c);
    return c;
  };
  const had = globalThis.document;
  globalThis.document = { createElement: () => stubCanvas() };
  try {
    clearWildlifePortraitCache();
    expect(wildlifePortraitSrc({ species: 'deer', antlers: true }, 64)).toBe('data:image/png;base64,stub');
    const countAfterFirst = made.length;
    expect(wildlifePortraitSrc({ species: 'deer', antlers: true }, 64)).toBe('data:image/png;base64,stub');
    expect(made.length).toBe(countAfterFirst);
    const out = made.find((c) => c.width === 64 && c.height === 64);
    expect(!!out).toBe(true);
    expect(wildlifePortraitSrc('lion', 48)).toBe('data:image/png;base64,stub');
  } finally {
    if (had === undefined) delete globalThis.document; else globalThis.document = had;
    clearWildlifePortraitCache();
  }
});

function harness() {
  const orders = [];
  const state = {
    settings: { civRtsMode: true },
    civUnits: [
      { id: 1, typeId: 'villager', factionId: 1, action: 'idle', x: 10, y: 10, hp: 40, maxHp: 40 },
      { id: 2, typeId: 'spearman', factionId: 1, action: 'idle', x: 11, y: 10, hp: 60, maxHp: 60 },
    ],
    civBuildings: [],
    civResources: [],
    civGame: [animal(31, 'deer', 2), animal(32, 'fawn', 4), animal(33, 'tiger', 8), animal(34, 'deer', 14, { state: 'dead', hp: 0 })],
  };
  const overlay = {};
  const renderer = {
    overlay,
    camera: { zoom: 1, worldToScreen: (x, y) => ({ x, y }) },
    tileCenterScreen: (x, y) => ({ x: x * 50, y: y * 50 }),
    pickTile: (sx, sy) => ({ x: sx / 50, y: sy / 50 }),
  };
  const game = {
    state,
    civOrder: (ids, order) => { orders.push({ ids: ids.slice(), order }); return ids.length; },
    civSetSelection: () => {},
    civShowError: () => {},
  };
  const ctl = createRtsSelectController({ game, renderer });
  return { state, overlay, renderer, game, orders, ctl };
}

const click = (ctl, x, y, e = null) => { ctl.handlePointerDown({ x, y }, e); return ctl.handlePointerUp({ x, y }, e); };

test('left-click selects any living animal for inspection without issuing an order', () => {
  const { state, overlay, orders, ctl } = harness();
  click(ctl, 100, 200); // deer id 31 at tile (2,4)
  let sel = ctl.getSelection();
  expect(sel.selectedAnimalId).toBe(31);
  expect(sel.selectedUnitIds).toEqual([]);
  expect(overlay.selectedAnimalId).toBe(31);
  expect(orders.length).toBe(0);
  expect(wildlifeInspectorModel(state, sel).name).toBe('Deer');

  // Fawn (not huntable) is still inspectable.
  click(ctl, 200, 200);
  expect(ctl.getSelection().selectedAnimalId).toBe(32);
  expect(wildlifeInspectorModel(state, ctl.getSelection()).name).toBe('Fawn');

  // Right-clicking without units selected never issues a hunt from the left-click path.
  expect(orders.length).toBe(0);
});

test('right-click hunt still works with units selected and animal click does not break it', () => {
  const { orders, ctl } = harness();
  // Select villagers, right-click the tiger -> hunt order.
  ctl.selectUnits([1]);
  expect(ctl.getSelection().selectedUnitIds).toEqual([1]);
  expect(ctl.handleRightClick({ x: 400, y: 200 })).toBe(true);
  expect(orders.length).toBe(1);
  expect(orders[0].ids).toEqual([1]);
  expect(orders[0].order.type).toBe('hunt');
  expect(orders[0].order.deerId).toBe(33);

  // Left-clicking the deer with the villager selected inspects the deer instead of clearing/ordering.
  click(ctl, 100, 200);
  const sel = ctl.getSelection();
  expect(sel.selectedAnimalId).toBe(31);
  expect(sel.selectedUnitIds).toEqual([]);
  expect(orders.length).toBe(1);
});

test('drag marquee still selects units and clears animal selection', () => {
  const { ctl } = harness();
  click(ctl, 100, 200); // select deer
  expect(ctl.getSelection().selectedAnimalId).toBe(31);
  ctl.handlePointerDown({ x: 450, y: 450 });
  ctl.handlePointerMove({ x: 600, y: 560 });
  expect(ctl.marquee).not.toBeNull();
  ctl.handlePointerUp({ x: 600, y: 560 });
  const sel = ctl.getSelection();
  expect(sel.selectedAnimalId).toBeNull();
  expect(sel.selectedUnitIds.sort((a, b) => a - b)).toEqual([1, 2]);
});

test('selection exclusivity, death validation, clearSelection/deselect and selectAnimal API', () => {
  const { state, overlay, ctl } = harness();
  ctl.selectAnimal(31);
  expect(ctl.getSelection().selectedAnimalId).toBe(31);
  expect(ctl.selectedAnimalId).toBe(31);

  // Selecting a unit clears the animal.
  ctl.selectUnits([1]);
  expect(ctl.getSelection().selectedAnimalId).toBeNull();
  expect(overlay.selectedAnimalId).toBeNull();

  // Selecting an animal clears units.
  ctl.selectAnimal(33);
  expect(ctl.getSelection().selectedUnitIds).toEqual([]);
  expect(ctl.getSelection().selectedAnimalId).toBe(33);

  // Dead / unknown ids are refused.
  expect(ctl.selectAnimal(34)).toBeNull();
  expect(ctl.getSelection().selectedAnimalId).toBeNull();
  ctl.selectAnimal(31);
  expect(ctl.selectAnimal(999)).toBeNull();
  expect(ctl.selectedAnimalId).toBeNull();

  // Animal dying while selected clears it on the next sync (deselect/HUD refresh path).
  ctl.selectAnimal(31);
  const deer = state.civGame.find((a) => a.id === 31);
  deer.state = 'dead'; deer.hp = 0;
  ctl.syncSelection();
  expect(ctl.getSelection().selectedAnimalId).toBeNull();
  expect(overlay.selectedAnimalId).toBeNull();
  expect(wildlifeInspectorModel(state, ctl.getSelection())).toBeNull();

  // clearSelection = the deselect HUD action.
  const ctl2 = harness().ctl;
  ctl2.selectAnimal(31);
  expect(ctl2.getSelection().selectedAnimalId).toBe(31);
  ctl2.clearSelection();
  expect(ctl2.getSelection().selectedAnimalId).toBeNull();
  expect(wildlifeInspectorModel(harness().state, ctl2.getSelection())).toBeNull();
});
