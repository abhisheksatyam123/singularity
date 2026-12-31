// Protects UI stance option parity with RTS_STANCES, formation/stance dispatch, building inspector cancel orders and range/alert wiring.
// Covers js/ui/hud/civ/data.js, formationStance.js, buildingInspector.js and rtsSelectTool.js.
import { describe, expect, test } from 'bun:test';

import { STANCE_OPTIONS } from '../js/ui/hud/civ/data.js';
import { RTS_STANCES } from '../js/ui/tools/rtsSelectTool.js';
import { createFormationStance } from '../js/ui/hud/civ/selection/formationStance.js';
import { renderBuilding } from '../js/ui/hud/civ/selection/buildingInspector.js';
import { drawSelectionRangeRings, setRangeOverlayToggles } from '../js/ui/overlays/rangeOverlay.js';
import { createCivRtsHud } from '../js/ui/windows/civ/civRtsHud.js';
import { clearMinimapFlares, getMinimapFlares } from '../js/ui/windows/civ/civMinimap.js';

/** Minimal DOM stub sufficient for headless Bun tests. */
function makeElement(tag) {
  const classes = new Set();
  const listeners = new Map();
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    type: '',
    textContent: '',
    title: '',
    disabled: false,
    hidden: false,
    scrollTop: 0,
    dataset: {},
    style: {},
    children: [],
    parentNode: null,
    classList: {
      add(...names) { for (const n of names) if (n) classes.add(n); },
      remove(...names) { for (const n of names) classes.delete(n); },
      toggle(name, force) {
        const shouldHave = force === undefined ? !classes.has(name) : Boolean(force);
        if (shouldHave) classes.add(name);
        else classes.delete(name);
        return shouldHave;
      },
      contains(name) { return classes.has(name); },
    },
    get className() { return Array.from(classes).join(' '); },
    set className(val) {
      classes.clear();
      for (const n of String(val || '').split(/\s+/)) if (n) classes.add(n);
    },
    setAttribute(k, v) { this[k] = String(v); },
    getAttribute(k) { return this[k]; },
    appendChild(child) {
      if (child) {
        child.parentNode = this;
        this.children.push(child);
      }
      return child;
    },
    append(...kids) { for (const k of kids) this.appendChild(k); },
    replaceChildren(...kids) {
      this.children = [];
      for (const k of kids) this.appendChild(k);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    click() {
      if (this.disabled) return;
      const list = listeners.get('click') || [];
      for (const fn of list) fn({ type: 'click', target: this, shiftKey: false });
    },
    findAll(pred, out = []) {
      if (pred(this)) out.push(this);
      for (const ch of this.children) {
        if (ch && typeof ch.findAll === 'function') ch.findAll(pred, out);
      }
      return out;
    },
  };
  return el;
}

function withFakeDocument(fn) {
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: (tag) => makeElement(tag) };
  try {
    return fn();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
}

function makeBuildingView(bld, state = {}, faction = { id: 1, name: 'Blue', stockpile: { food: 100, wood: 100, stone: 100, iron: 100, oil: 100, gold: 100 } }, opts = {}) {
  const selBody = makeElement('div');
  return {
    selBody,
    restoreScroll() {},
    state,
    faction,
    stockpile: faction.stockpile,
    unlockedSet: new Set(),
    eraIdx: 0,
    isCampaignSel: Boolean(opts.isCampaignSel),
    bld,
    allUnits: Array.isArray(state.civUnits) ? state.civUnits : [],
    curTick: Number(state.tick) || 0,
    armCampaignOrder() {},
    orders: { getArmed: () => null },
  };
}

function makeFakeCanvasCtx() {
  const calls = [];
  return {
    calls,
    save() { calls.push('save'); },
    restore() { calls.push('restore'); },
    beginPath() { calls.push('beginPath'); },
    ellipse(...args) { calls.push(['ellipse', ...args]); },
    fill() { calls.push('fill'); },
    stroke() { calls.push('stroke'); },
    setLineDash(d) { calls.push(['setLineDash', d]); },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  };
}

describe('0 A.D. T2: UI wiring for stances, building inspector, range overlay, idle military & flares', () => {
  test('STANCE_OPTIONS matches RTS_STANCES IDs exactly', () => {
    expect(STANCE_OPTIONS.map((o) => o.id)).toEqual([...RTS_STANCES]);
    expect(STANCE_OPTIONS.length).toBe(5);
  });

  test('formationStance renders all 5 stances and dispatches civSetStance + garrison order', () => {
    withFakeDocument(() => {
      const dispatched = [];
      const ctx = {
        game: {
          state: {
            civBuildings: [
              { id: 50, factionId: 1, typeId: 'civic_center', x: 10, y: 10, completed: true, hp: 500, garrisonIds: [] },
            ],
          },
          dispatch(cmd, payload) { dispatched.push({ cmd, payload }); },
        },
        rtsController: { activeFormation: 'line', setSelectedStance() {}, setFormation() {} },
        getPlayerFaction: () => ({ id: 1 }),
        invalidateSelection() {},
        refresh() {},
      };
      const appendControls = createFormationStance(ctx);
      const parent = makeElement('div');
      appendControls(parent, [{ id: 7, factionId: 1, typeId: 'archer', stance: 'passive', x: 9, y: 9 }]);

      const stanceBtns = parent.findAll((el) => el.dataset?.stance != null);
      expect(stanceBtns.map((b) => b.dataset.stance)).toEqual([...RTS_STANCES]);
      const passiveBtn = stanceBtns.find((b) => b.dataset.stance === 'passive');
      expect(passiveBtn.classList.contains('active')).toBe(true);

      const violentBtn = stanceBtns.find((b) => b.dataset.stance === 'violent');
      violentBtn.click();
      expect(dispatched[0]).toEqual({
        cmd: 'civSetStance',
        payload: { unitIds: [7], stance: 'violent' },
      });

      const garrisonBtn = parent.findAll((el) => el.dataset?.action === 'garrison')[0];
      expect(garrisonBtn).toBeDefined();
      garrisonBtn.click();
      expect(dispatched[1]).toEqual({
        cmd: 'civOrder',
        payload: { unitIds: [7], order: { type: 'garrison', buildingId: 50 } },
      });
    });
  });

  test('buildingInspector cancel button calls civCancelBuilding without mutating state', () => {
    withFakeDocument(() => {
      const calls = [];
      const bld = { id: 12, factionId: 1, typeId: 'barracks', completed: false, buildProgress: 20, hp: 50, maxHp: 200 };
      const snapshot = JSON.stringify(bld);
      const ctx = {
        game: {
          civCancelBuilding(id) { calls.push(id); return { ok: true }; },
        },
        invalidateSelection() {},
        refresh() {},
      };

      const view = makeBuildingView(bld);
      renderBuilding(ctx, view);
      const cancelBtn = view.selBody.findAll((el) => el.dataset?.action === 'cancel-building')[0];
      expect(cancelBtn).toBeDefined();
      expect(cancelBtn.disabled).toBe(false);
      cancelBtn.click();
      expect(calls).toEqual([12]);
      expect(JSON.stringify(bld)).toBe(snapshot);

      // Enemy incomplete building must not show cancel button.
      const enemyView = makeBuildingView({ ...bld, factionId: 2 });
      renderBuilding(ctx, enemyView);
      expect(enemyView.selBody.findAll((el) => el.dataset?.action === 'cancel-building').length).toBe(0);
    });
  });

  test('buildingInspector gate toggle calls civSetGateMode without mutating bld.gateMode', () => {
    withFakeDocument(() => {
      for (const gateType of ['wall_gate', 'palisade_gate', 'gatehouse']) {
        const calls = [];
        const bld = { id: 20, factionId: 1, typeId: gateType, completed: true, hp: 300, maxHp: 300, gateMode: 'auto' };
        const ctx = {
          game: {
            civSetGateMode(id, mode) { calls.push([id, mode]); return { ok: true, mode }; },
          },
          invalidateSelection() {},
          refresh() {},
        };
        const view = makeBuildingView(bld);
        renderBuilding(ctx, view);
        const modeBtns = view.selBody.findAll((el) => el.dataset?.action === 'set-gate-mode');
        expect(modeBtns.map((b) => b.dataset.gateMode)).toEqual(['auto', 'open', 'locked']);
        expect(modeBtns[0].classList.contains('active')).toBe(true);

        modeBtns[2].click();
        expect(calls).toEqual([[20, 'locked']]);
        expect(bld.gateMode).toBe('auto'); // never mutated directly
      }
    });
  });

  test('buildingInspector market barter invokes civBarterTrade or dispatch without mutating prices/stockpile', () => {
    withFakeDocument(() => {
      const state = { civBarterPrices: { food: 112, wood: 88, stone: 100, iron: 130, oil: 95, gold: 100 } };
      const faction = { id: 1, stockpile: { food: 50, wood: 50, stone: 50, iron: 50, oil: 50, gold: 50 } };
      const pricesSnap = JSON.stringify(state.civBarterPrices);
      const stockSnap = JSON.stringify(faction.stockpile);
      const bld = { id: 30, factionId: 1, typeId: 'market', completed: true, hp: 400, maxHp: 400 };

      // Path A: direct civBarterTrade method
      const directCalls = [];
      const viewA = makeBuildingView(bld, state, faction);
      renderBuilding({
        game: { civBarterTrade(s, b, a) { directCalls.push([s, b, a]); return { ok: true }; } },
        invalidateSelection() {},
        refresh() {},
      }, viewA);
      const sellWoodBtn = viewA.selBody.findAll((el) => el.dataset?.action === 'barter-trade' && el.dataset.sellRes === 'wood')[0];
      expect(sellWoodBtn).toBeDefined();
      sellWoodBtn.click();
      expect(directCalls).toEqual([['wood', 'gold', 5]]);

      // Path B: dispatch fallback
      const dispatchCalls = [];
      const viewB = makeBuildingView(bld, state, faction);
      renderBuilding({
        game: { dispatch(cmd, payload) { dispatchCalls.push({ cmd, payload }); return { ok: true }; } },
        invalidateSelection() {},
        refresh() {},
      }, viewB);
      const buyIronBtn = viewB.selBody.findAll((el) => el.dataset?.action === 'barter-trade' && el.dataset.buyRes === 'iron')[0];
      expect(buyIronBtn).toBeDefined();
      buyIronBtn.click();
      expect(dispatchCalls).toEqual([{
        cmd: 'civBarterTrade',
        payload: { sellRes: 'gold', buyRes: 'iron', amount: 5 },
      }]);

      expect(JSON.stringify(state.civBarterPrices)).toBe(pricesSnap);
      expect(JSON.stringify(faction.stockpile)).toBe(stockSnap);
    });
  });

  test('buildingInspector displays garrisonIds count and invokes civUngarrison', () => {
    withFakeDocument(() => {
      const bld = { id: 40, factionId: 1, typeId: 'civic_center', completed: true, hp: 500, maxHp: 500, garrisonIds: [101, 102], garrisonCapacity: 10 };
      const directCalls = [];
      const view = makeBuildingView(bld);
      renderBuilding({
        game: { civUngarrison(id) { directCalls.push(id); return { ok: true }; } },
        invalidateSelection() {},
        refresh() {},
      }, view);

      const chip = view.selBody.findAll((el) => el.dataset?.control === 'garrison-count')[0];
      expect(chip?.textContent).toBe('Garrison: 2/10');
      const uBtn = view.selBody.findAll((el) => el.dataset?.action === 'ungarrison')[0];
      expect(uBtn).toBeDefined();
      uBtn.click();
      expect(directCalls).toEqual([40]);
      expect(bld.garrisonIds.length).toBe(2); // never mutated directly

      // Dispatch fallback
      const dispCalls = [];
      const view2 = makeBuildingView(bld);
      renderBuilding({
        game: { dispatch(cmd, payload) { dispCalls.push({ cmd, payload }); return { ok: true }; } },
        invalidateSelection() {},
        refresh() {},
      }, view2);
      view2.selBody.findAll((el) => el.dataset?.action === 'ungarrison')[0].click();
      expect(dispCalls).toEqual([{ cmd: 'civUngarrison', payload: { buildingId: 40 } }]);
    });
  });

  test('drawSelectionRangeRings handles empty, unit, building, and missing context safely', () => {
    setRangeOverlayToggles({ attack: true, sight: false, aura: true, dropoff: true });
    const cam = { zoom: 1, worldToScreen: (wx, wy) => ({ x: wx, y: wy }) };
    const state = {
      civUnits: [
        { id: 7, typeId: 'archer', x: 5, y: 5, hp: 40, attackRange: 6 },
        { id: 8, typeId: 'villager', x: 3, y: 3, hp: 20, attackRange: 0 },
      ],
      civBuildings: [
        { id: 100, typeId: 'watch_tower', x: 12, y: 12, w: 1, h: 1, hp: 250, attackRange: 8 },
      ],
    };

    const ctx = makeFakeCanvasCtx();
    expect(drawSelectionRangeRings(null, cam, state, [7])).toBe(0);
    expect(drawSelectionRangeRings(ctx, null, state, [7])).toBe(0);
    expect(drawSelectionRangeRings(ctx, cam, null, [7])).toBe(0);
    expect(drawSelectionRangeRings(ctx, cam, state, [])).toBe(0);
    expect(drawSelectionRangeRings(ctx, cam, state, new Set())).toBe(0);

    // Valid unit
    expect(drawSelectionRangeRings(ctx, cam, state, [7])).toBe(1);
    // Valid building
    expect(drawSelectionRangeRings(ctx, cam, state, [100])).toBe(1);
    // Combined unit + building
    expect(drawSelectionRangeRings(ctx, cam, state, [7, 100])).toBe(2);
    // Unit without attack range
    expect(drawSelectionRangeRings(ctx, cam, state, [8])).toBe(0);
    // Pre-split selection object
    expect(drawSelectionRangeRings(ctx, cam, state, { selectedBuildingId: 100, selectedUnitIds: [7] })).toBe(2);
  });

  test('cycleIdleMilitary cycles deterministically and wraps around; pushAlertFlare records flare', () => {
    const selected = [];
    const focused = [];
    const game = {
      state: {
        settings: { civRtsMode: true },
        civFactions: [{ id: 1, isPlayer: true, eraIndex: 0, unlockedTechs: [], stockpile: {} }],
        civUnits: [
          { id: 30, factionId: 1, typeId: 'swordsman', role: 'melee', action: 'idle', x: 3, y: 4, hp: 80 },
          { id: 10, factionId: 1, typeId: 'archer', role: 'ranged', action: 'idle', x: 1, y: 2, hp: 40 },
          { id: 15, factionId: 1, typeId: 'villager', role: 'civilian', action: 'idle', x: 5, y: 5, hp: 30 },
          { id: 20, factionId: 1, typeId: 'archer', role: 'ranged', action: 'walk', x: 6, y: 6, hp: 40 },
          { id: 25, factionId: 1, typeId: 'archer', role: 'ranged', action: 'idle', x: 7, y: 7, hp: 40, insideBuildingId: 1 },
          { id: 5, factionId: 2, typeId: 'archer', role: 'ranged', action: 'idle', x: 9, y: 9, hp: 40 },
          { id: 2, factionId: 1, typeId: 'archer', role: 'ranged', action: 'idle', x: 2, y: 2, hp: 0 },
        ],
      },
      on() {},
    };

    const hud = createCivRtsHud({
      game,
      renderer: null,
      rtsController: { getSelection: () => ({}), setPendingBuild() {} },
      onSelectUnit: (id) => selected.push(id),
      onFocusTile: (x, y) => focused.push([x, y]),
    });

    expect(hud.cycleIdleMilitary()?.id).toBe(10);
    expect(hud.cycleIdleMilitary()?.id).toBe(30);
    expect(hud.cycleIdleMilitary()?.id).toBe(10); // wraps around
    expect(selected).toEqual([10, 30, 10]);
    expect(focused).toEqual([[1, 2], [3, 4], [1, 2]]);

    // setGame resets cursor
    hud.setGame(game);
    expect(hud.cycleIdleMilitary()?.id).toBe(10);

    // pushAlertFlare delegates to minimap flare ring buffer
    clearMinimapFlares();
    expect(hud.pushAlertFlare(12, 34, '#ef4444', 'attack')).toBe(true);
    const fl = getMinimapFlares();
    expect(fl.length).toBe(1);
    expect(fl[0].x).toBe(12);
    expect(fl[0].y).toBe(34);
    expect(fl[0].color).toBe('#ef4444');
    clearMinimapFlares();

    hud.destroy();
  });
});
