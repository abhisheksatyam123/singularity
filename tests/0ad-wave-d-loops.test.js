// Protects ghost building rendering under fog of war and viewer LOS mask resolution.
// Covers civWorldLayer.js and viewerFaction.js.
import { setViewerFaction } from '../js/renderer/civ/viewerFaction.js';
import { describe, expect, test } from 'bun:test';

import {
  collectSelectedRangeEntityIds,
  drawCivRtsWorld,
  drawGhostBuildings,
} from '../js/renderer/civ/civWorldLayer.js';
import {
  resolveViewerLosMask,
  syncRendererTerrainLos,
} from '../js/gpu2d/Gpu2DRenderer.js';
import { CitySoundscape } from '../js/ui/core/soundscape.js';

function makeFakeCanvasCtx() {
  const ops = [];
  const alphas = [];
  return {
    ops,
    alphas,
    _alpha: 1,
    get globalAlpha() { return this._alpha; },
    set globalAlpha(v) { this._alpha = v; alphas.push(v); },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'left',
    save() { ops.push('save'); },
    restore() { ops.push('restore'); },
    beginPath() { ops.push('beginPath'); },
    closePath() { ops.push('closePath'); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    fill() { ops.push('fill'); },
    stroke() { ops.push('stroke'); },
    strokeRect() { ops.push('strokeRect'); },
    fillRect() { ops.push('fillRect'); },
    ellipse() { ops.push('ellipse'); },
    fillText(txt, x, y) { ops.push(['fillText', txt, x, y]); },
    setLineDash(d) { ops.push(['setLineDash', d]); },
    measureText(s) { return { width: String(s).length * 6 }; },
  };
}

function makeFakeAudioParam() {
  return {
    value: 0,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) { this.value = v; },
    setTargetAtTime(v) { this.value = v; },
    cancelScheduledValues() {},
  };
}

function makeFakeAudioCtx() {
  const makeNode = () => ({
    gain: makeFakeAudioParam(),
    frequency: makeFakeAudioParam(),
    Q: makeFakeAudioParam(),
    type: 'lowpass',
    buffer: null,
    loop: false,
    connect() { return this; },
    disconnect() {},
    start() {},
    stop() {},
  });
  return {
    state: 'running',
    currentTime: 1,
    sampleRate: 44100,
    destination: makeNode(),
    createGain: makeNode,
    createBiquadFilter: makeNode,
    createOscillator: makeNode,
    createBufferSource: makeNode,
    createBuffer(_ch, len) {
      return { getChannelData: () => new Float32Array(len) };
    },
    suspend() { return Promise.resolve(); },
    resume() { return Promise.resolve(); },
    close() { this.state = 'closed'; return Promise.resolve(); },
  };
}

describe('Wave D T2: live loop hooks (ghost buildings, GPU LOS, music bridge, range hook)', () => {
  test('drawGhostBuildings is a no-op when FoW is off or ghostBuildings missing', () => {
    const ctx = makeFakeCanvasCtx();
    const cam = { zoom: 1, viewW: 800, viewH: 600, worldToScreen: (wx, wy) => ({ x: wx, y: wy }) };
    const snap = { id: 9, typeId: 'barracks', factionId: 2, x: 4, y: 5, w: 2, h: 2, hp: 200, maxHp: 300, completed: true, seenTick: 10 };

    expect(drawGhostBuildings(null, cam, { settings: { fogOfWar: true } }, 1)).toBe(0);
    expect(drawGhostBuildings(ctx, null, { settings: { fogOfWar: true } }, 1)).toBe(0);
    expect(drawGhostBuildings(ctx, cam, { settings: { fogOfWar: false }, _civLos: { ghostBuildings: { 1: { 9: snap } } } }, 1)).toBe(0);
    expect(drawGhostBuildings(ctx, cam, { settings: { fogOfWar: true }, _civLos: {} }, 1)).toBe(0);
    expect(ctx.ops.length).toBe(0);
  });

  test('drawGhostBuildings renders both Map and plain-object ghostBuildings with translucent alpha', () => {
    const cam = { zoom: 1, viewW: 800, viewH: 600, worldToScreen: (wx, wy) => ({ x: wx + 400, y: wy + 300 }) };
    const snapA = { id: 1, typeId: 'watch_tower', factionId: 2, x: 2, y: 3, w: 1, h: 1, hp: 100, maxHp: 150, completed: true, seenTick: 20 };
    const snapB = { id: 2, typeId: 'barracks', factionId: 2, x: 6, y: 4, w: 2, h: 2, hp: 250, maxHp: 300, completed: false, seenTick: 25 };

    // Map<factionId, Map<buildingId, snap>> shape
    const mapGhosts = new Map([[1, new Map([[1, snapA], [2, snapB]])]]);
    const ctx1 = makeFakeCanvasCtx();
    const n1 = drawGhostBuildings(ctx1, cam, { settings: { fogOfWar: true }, _civLos: { ghostBuildings: mapGhosts } }, 1, { alpha: 0.4 });
    expect(n1).toBe(2);
    expect(ctx1.alphas).toContain(0.4);
    expect(ctx1.ops.some((op) => Array.isArray(op) && op[0] === 'fillText' && op[1] === 'watch_tower')).toBe(true);
    expect(ctx1.ops.at(-1)).toBe('restore');

    // Plain-object fallback shape
    const objGhosts = { 1: { 1: snapA } };
    const ctx2 = makeFakeCanvasCtx();
    const n2 = drawGhostBuildings(ctx2, cam, { settings: { fogOfWar: true }, _civLos: { ghostBuildings: objGhosts } }, 1);
    expect(n2).toBe(1);
    expect(ctx2.alphas[0]).toBeGreaterThan(0);
    expect(ctx2.alphas[0]).toBeLessThan(0.6);

    // Other faction's ghosts are ignored
    expect(drawGhostBuildings(makeFakeCanvasCtx(), cam, { settings: { fogOfWar: true }, _civLos: { ghostBuildings: mapGhosts } }, 2)).toBe(0);
  });

  test('resolveViewerLosMask and syncRendererTerrainLos respect FoW toggle and pass mask', () => {
    expect(resolveViewerLosMask({})).toBe(1);
    setViewerFaction(3);
    expect(resolveViewerLosMask({})).toBe(4);
    setViewerFaction(null);
    expect(resolveViewerLosMask({}, 6)).toBe(6);

    const calls = [];
    const fakeSync = (pass, state, mask) => { calls.push({ pass, state, mask }); return true; };

    // Null pass / FoW off -> skips syncFn completely
    const disabledPass = { losEnabled: false, setLosEnabled(v) { this.losEnabled = v; } };
    expect(syncRendererTerrainLos(null, { settings: { fogOfWar: true } }, 0, fakeSync)).toBe(false);
    expect(syncRendererTerrainLos(disabledPass, { settings: { fogOfWar: false } }, 0, fakeSync)).toBe(false);
    expect(calls.length).toBe(0);

    // Previously enabled pass gets disabled cleanly when FoW turns off
    const prevOnPass = { losEnabled: true, setLosEnabled(v) { this.losEnabled = v; } };
    expect(syncRendererTerrainLos(prevOnPass, { settings: { fogOfWar: false } }, 0, fakeSync)).toBe(false);
    expect(prevOnPass.losEnabled).toBe(false);
    expect(calls.length).toBe(0);

    // FoW on -> calls syncFn with resolved viewer mask
    const activeState = { settings: { fogOfWar: true }, _civLos: { grid: new Uint8Array(4), width: 2, height: 2 } };
    setViewerFaction(2);
    expect(syncRendererTerrainLos(disabledPass, activeState, 0, fakeSync)).toBe(true);
    setViewerFaction(null);
    expect(calls.length).toBe(1);
    expect(calls[0].mask).toBe(2);
  });

  test('CitySoundscape music bridge stays inactive headless/muted and calls updateMusic when live', () => {
    // Headless / no AudioContext: update({ state }) is a safe no-op and never throws or creates bridge.
    const headless = new CitySoundscape({ muted: false });
    expect(() => headless.update({ state: { tick: 5, civUnits: [] }, nowMs: 1000 })).not.toThrow();
    expect(headless._civAmbience.getMusicBridge()).toBeNull();
    headless.destroy();

    // With fake AudioContext: muted keeps bridge inactive.
    const fakeCtx = makeFakeAudioCtx();
    const muted = new CitySoundscape({ muted: true });
    muted._ctx = fakeCtx;
    muted._unlocked = true;
    muted.update({ state: { tick: 5, civUnits: [] }, nowMs: 1000 });
    expect(muted._civAmbience.getMusicBridge()).toBeNull();
    muted.destroy();

    // Unmuted with live AudioContext: lazily attaches bridge and calls updateMusic(state, nowMs, opts).
    const live = new CitySoundscape({ muted: false });
    live._ctx = fakeCtx;
    live._unlocked = true;
    const musicCalls = [];
    const origUpdateMusic = live._civAmbience.updateMusic.bind(live._civAmbience);
    live._civAmbience.updateMusic = (st, nowMs, opts) => {
      musicCalls.push({ st, nowMs, opts });
      return origUpdateMusic(st, nowMs, opts);
    };

    // Caller without state does not trigger updateMusic.
    live.update({ zoom: 1.5 });
    expect(musicCalls.length).toBe(0);
    expect(live._civAmbience.getMusicBridge()).toBeNull();

    // Caller with state lazily attaches createCivMusicBridge and invokes updateMusic.
    const simState = { tick: 10, settings: { civRtsMode: true }, civUnits: [], civBuildings: [] };
    live.update({ state: simState, nowMs: 2500, playerFactionId: 1 });
    expect(live._civAmbience.getMusicBridge()).not.toBeNull();
    expect(musicCalls.length).toBe(1);
    expect(musicCalls[0].st).toBe(simState);
    expect(musicCalls[0].nowMs).toBe(2500);
    live.destroy();
  });

  test('onDrawSelectionRanges hook respects empty selection and showRangeRings: false', () => {
    const baseState = {
      settings: { civRtsMode: true, fogOfWar: false },
      tick: 1,
      map: { width: 8, height: 8, tiles: Array.from({ length: 64 }, () => ({ terrain: 'grass', height: 0 })) },
      civFactions: [{ id: 1, isPlayer: true, color: '#2563eb' }],
      civBuildings: [],
      civUnits: [{ id: 7, factionId: 1, typeId: 'archer', x: 2, y: 2, hp: 40, maxHp: 40, selected: true }],
      civSelectedUnitIds: [7],
    };

    expect(collectSelectedRangeEntityIds(baseState, { showRangeRings: false })).toEqual([]);
    expect(collectSelectedRangeEntityIds({ ...baseState, civSelectedUnitIds: [] }, {})).toEqual([]);
    expect(collectSelectedRangeEntityIds(baseState, { selectedBuildingId: 50 })).toEqual([50, 7]);

    const cam = { x: 0, y: 0, zoom: 1, viewW: 800, viewH: 600, worldToScreen: (wx, wy) => ({ x: wx + 400, y: wy + 300 }) };
    const calls = [];
    const onDrawSelectionRanges = (_ctx, _cam, _state, ids) => { calls.push(ids); };

    // showRangeRings: false -> callback skipped
    drawCivRtsWorld(makeFakeCanvasCtx(), baseState, cam, { width: 800, height: 600 }, { showRangeRings: false, onDrawSelectionRanges });
    expect(calls.length).toBe(0);

    // empty selection -> callback skipped
    drawCivRtsWorld(makeFakeCanvasCtx(), { ...baseState, civSelectedUnitIds: [], civUnits: [] }, cam, { width: 800, height: 600 }, { onDrawSelectionRanges });
    expect(calls.length).toBe(0);

    // active selection -> callback invoked with IDs
    drawCivRtsWorld(makeFakeCanvasCtx(), baseState, cam, { width: 800, height: 600 }, { onDrawSelectionRanges });
    expect(calls.length).toBe(1);
    expect(calls[0]).toEqual([7]);
  });
});
