// Verifies 500ms stationary hold-to-deselect gesture arbitration in js/input/input.js across touch, pen, mouse and Select mode.
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { setupInput } from '../js/input/input.js';

const KEYS = ['setTimeout', 'clearTimeout', 'window', 'document', 'requestAnimationFrame'];
const noop = () => {};
let timers, saved;
const fire = () => { for (const [id, t] of [...timers]) if (timers.delete(id)) t.fn(); };

beforeEach(() => {
  let id = 1;
  timers = new Map();
  saved = KEYS.map((k) => [k, Object.hasOwn(globalThis, k), globalThis[k]]);
  Object.assign(globalThis, {
    setTimeout: (fn, ms) => (timers.set(id, { fn, ms }), id++),
    clearTimeout: (t) => timers.delete(t), requestAnimationFrame: () => 1,
  });
});

afterEach(() => {
  timers.clear();
  for (const [k, had, val] of saved) had ? (globalThis[k] = val) : delete globalThis[k];
});

function harness(o = {}) {
  const cMap = new Map(), wMap = new Map(), cap = new Set();
  const on = (m) => (t, fn) => (m.get(t) || m.set(t, []).get(t)).push(fn);
  const emit = (m, t, e = {}) => (m.get(t) || []).forEach((fn) => fn(e));
  Object.assign(globalThis, { window: { addEventListener: on(wMap), removeEventListener: noop }, document: { body: {}, querySelector: () => null } });
  let inBounds = o.inBounds ?? true;
  const sel = { selectedUnitIds: [], selectedBuildingId: 7, selectedTreeTile: null, selectedResourceId: null, selectedAnimalId: null, ...o.sel };
  const calls = { deselect: [], up: [], tap: [], pan: [], inspect: [], setMode: [] };
  const ok = o.deselectResult ?? true;
  const rts = {
    touchSelectMode: !!o.touchSelectMode, selectedUnitIds: sel.selectedUnitIds, isActive: () => o.active ?? true,
    getSelection: () => ({ ...sel, selectedUnitIds: sel.selectedUnitIds.slice() }),
    setTouchSelectMode: (v) => { rts.touchSelectMode = !!v; calls.setMode.push(!!v); },
    handlePointerDown: () => true, handlePointerMove: () => true, handleRightClick: () => true,
    handlePointerUp: (p) => (calls.up.push(p), true), handleTap: (p) => (calls.tap.push(p), true),
    cancel: noop, cancelGesture: noop,
    ...(o.hasDeselect !== false && {
      deselectOnGround: (p) => {
        calls.deselect.push({ ...p });
        if (ok) { sel.selectedBuildingId = sel.selectedResourceId = sel.selectedTreeTile = null; rts.touchSelectMode = false; }
        return ok;
      },
    }),
  };
  const app = {
    tool: o.tool ?? null, rtsController: rts, follow: noop, wm: { close: noop, closeTop: () => false }, toasts: { setCursor: noop },
    splineBuildTool: o.splineArmed ? { isArmed: () => true, onClick: noop, onPointerMove: noop, onRightClick: noop } : null,
    inspectTile: (x, y) => calls.inspect.push({ x, y }),
    game: { state: { settings: { civRtsMode: true }, map: { width: 100, height: 100 } }, inBounds: () => inBounds, tile: () => ({ building: null }) },
    renderer: {
      overlay: { hover: null }, labelHits: [], pickVehicle: () => null,
      pickTile: (x, y) => ({ x: Math.floor(x / 10), y: Math.floor(y / 10) }),
      camera: { zoom: 1, zoomAt: noop, pan: (dx, dy) => calls.pan.push({ dx, dy }) },
    },
  };
  const canvas = {
    addEventListener: on(cMap), focus: noop, getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: (id) => cap.add(id), hasPointerCapture: (id) => cap.has(id),
    releasePointerCapture: (id) => { cap.delete(id); if (o.syncLostCapture) emit(cMap, 'lostpointercapture', { pointerId: id }); },
  };
  const ctrl = setupInput(app, canvas, {});
  const ev = (x, y, e) => ({ clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true, preventDefault: noop, ...e });
  return {
    app, ctrl, sel, calls, setInBounds: (v) => { inBounds = v; },
    down: (x, y, e) => emit(cMap, 'pointerdown', ev(x, y, e)),
    move: (x, y, e) => emit(cMap, 'pointermove', ev(x, y, e)),
    up: (x, y, e) => emit(cMap, 'pointerup', ev(x, y, e)),
    cancel: (e) => emit(cMap, 'pointercancel', ev(0, 0, e)),
    lostCapture: (pointerId = 1) => emit(cMap, 'lostpointercapture', { pointerId }),
    wheel: () => emit(cMap, 'wheel', { clientX: 50, clientY: 50, deltaX: 0, deltaY: 100, deltaMode: 0, preventDefault: noop }),
    key: (k) => emit(wMap, 'keydown', { key: k, target: null, preventDefault: noop }),
    blur: () => emit(wMap, 'blur', {}),
  };
}

describe('500ms hold-to-deselect on ground', () => {
  test('touch, mouse and pen deselect building/resource/tree and consume release', () => {
    const cases = [
      [{ pointerType: 'touch', pointerId: 10 }, { selectedBuildingId: 7 }, 'tap'],
      [{ pointerType: 'touch', pointerId: 11 }, { selectedBuildingId: null, selectedResourceId: 12 }, 'tap'],
      [{ pointerType: 'touch', pointerId: 12 }, { selectedBuildingId: null, selectedTreeTile: { x: 3, y: 4 } }, 'tap'],
      [{ pointerType: 'mouse', pointerId: 1 }, { selectedBuildingId: 7 }, 'up'],
      [{ pointerType: 'pen', pointerId: 2 }, { selectedBuildingId: 7 }, 'up'],
    ];
    for (const [ptr, sel, out] of cases) {
      const h = harness({ sel, syncLostCapture: ptr.pointerType === 'touch' });
      h.down(80, 90, ptr); expect([...timers.values()].map((t) => t.ms)).toEqual([500]);
      fire(); expect(h.calls.deselect).toEqual([{ x: 80, y: 90 }]);
      h.move(200, 200, ptr); h.up(200, 200, ptr);
      expect(h.calls[out]).toEqual([]); expect(h.calls.inspect).toEqual([]);
      h.sel.selectedBuildingId = 9; h.down(80, 90, ptr); h.up(80, 90, ptr);
      expect(timers.size).toBe(0); expect(h.calls[out].length).toBe(1);
    }
  });

  test('quick release cancels timer; false deselect leaves release unconsumed', () => {
    const h = harness({ deselectResult: false });
    for (const [ptr, out] of [[{ pointerType: 'touch' }, 'tap'], [{ pointerType: 'mouse' }, 'up']]) {
      h.down(50, 60, ptr); h.up(50, 60, ptr); expect(timers.size).toBe(0);
      h.down(50, 60, ptr); fire(); h.up(50, 60, ptr); expect(h.calls[out].length).toBe(2);
    }
    expect(h.calls.deselect.length).toBe(2);
  });

  test('skips timer for unrelated selections, modes, tools, buttons and out-of-bounds', () => {
    const blocked = [
      { sel: { selectedBuildingId: null } }, { sel: { selectedBuildingId: null, selectedUnitIds: [1] } },
      { sel: { selectedUnitIds: [1] } }, { sel: { selectedBuildingId: null, selectedAnimalId: 5 } },
      { sel: { pendingBuildTypeId: 'house' } }, { sel: { farmArmed: true } }, { sel: { attackMoveArmed: true } },
      { sel: { moveArmed: true } }, { sel: { gatherArmed: true } }, { sel: { rallyArmed: true } },
      { tool: { down: noop, move: noop, up: noop, cancel: noop } },
      { splineArmed: true }, { active: false }, { inBounds: false }, { hasDeselect: false },
    ];
    for (const cfg of blocked) {
      const h = harness(cfg);
      for (const ptr of [{ pointerType: 'touch' }, { pointerType: 'mouse' }]) {
        h.down(100, 100, ptr); expect(timers.size).toBe(0); h.up(100, 100, ptr);
      }
    }
    const h = harness();
    for (const ptr of [{ button: 2 }, { button: 1 }, { pointerType: 'touch', isPrimary: false }, { isPrimary: false }]) {
      h.down(100, 100, ptr); expect(timers.size).toBe(0);
    }
  });

  test('jitter survives; movement, cancel, capture loss, blur, wheel, WASD and state change abort', () => {
    for (const [ptr, ok, stop] of [[{ pointerType: 'touch' }, 10, 14], [{ pointerType: 'mouse' }, 3, 4]]) {
      const h = harness();
      h.down(100, 100, ptr); h.move(100 + ok, 100, ptr); expect(timers.size).toBe(1);
      h.move(100 + stop, 100, ptr); expect(timers.size).toBe(0); h.up(100 + stop, 100, ptr);
    }
    const aborts = [
      (x) => x.down(150, 100, { pointerType: 'touch', pointerId: 2 }), (x) => x.cancel({ pointerType: 'touch' }),
      (x) => x.lostCapture(1), (x) => x.blur(), (x) => x.wheel(), (x) => { x.key('d'); x.ctrl.update(0.1); },
      (x) => { x.sel.farmArmed = true; fire(); }, (x) => { x.setInBounds(false); fire(); },
    ];
    for (const abort of aborts) {
      const h = harness();
      h.down(100, 100, { pointerType: 'touch' }); expect(timers.size).toBe(1);
      abort(h); expect(timers.size).toBe(0); expect(h.calls.deselect).toEqual([]);
    }
  });

  test('pinch after consumed hold and touch Select mode drag/tap/hold behave cleanly', () => {
    const p = harness();
    p.down(100, 100, { pointerType: 'touch', pointerId: 1 }); fire();
    p.down(200, 100, { pointerType: 'touch', pointerId: 2 }); p.move(220, 100, { pointerType: 'touch', pointerId: 2 });
    expect(p.calls.pan.length).toBeGreaterThan(0);
    p.up(220, 100, { pointerType: 'touch', pointerId: 2 }); p.up(100, 100, { pointerType: 'touch', pointerId: 1 });
    expect(p.calls.tap).toEqual([]);

    const u = harness({ touchSelectMode: true, sel: { selectedBuildingId: null, selectedUnitIds: [1] } });
    u.down(100, 100, { pointerType: 'touch' }); expect(timers.size).toBe(0);
    u.move(140, 140, { pointerType: 'touch' }); u.up(140, 140, { pointerType: 'touch' });
    expect(u.calls.setMode).toEqual([false]);

    const b = harness({ touchSelectMode: true });
    b.down(100, 100, { pointerType: 'touch', pointerId: 1 }); b.up(100, 100, { pointerType: 'touch', pointerId: 1 });
    expect(b.calls.up.length).toBe(1);
    b.down(100, 100, { pointerType: 'touch', pointerId: 2 }); fire();
    expect(b.calls.deselect).toEqual([{ x: 100, y: 100 }]); expect(b.app.rtsController.touchSelectMode).toBe(false);
    b.up(100, 100, { pointerType: 'touch', pointerId: 2 }); expect(b.calls.up.length).toBe(1);
  });
});
