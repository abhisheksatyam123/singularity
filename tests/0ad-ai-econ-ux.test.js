// Protects dirty-only territory caching, compact LOS grid, barter curve, resource spatial search, snapshot territory sync and AI escrow.
// Covers civTerritory.js, civRivalAi.js, snapshot.js and terrainGpu.js hooks.
import { describe, expect, test } from 'bun:test';

import {
  ensureCivTerritory,
  getTerritoryMeta,
  getTerritoryStats,
  getTileOwner,
  getTerritoryBorderSegments,
  isTileConnected,
  rebuildCivTerritory,
  tickTerritoryDecay,
} from '../js/simulation/civ/world/civTerritory.js';
import {
  LOS_EXPLORED,
  LOS_HIDDEN,
  LOS_VISIBLE,
  buildLosTextureBytes,
  buildSharedLosMask,
  calcFactionLosMask,
  clearLosDirtyRegions,
  getAlliedFactionIds,
  getLosDirtyRects,
  getTileVisibility,
  getTileVisibilityByMask,
  revealFogRadius,
  updateCivLos,
} from '../js/simulation/civ/world/civLos.js';
import { evaluateCivVictory } from '../js/simulation/civ/ai/civVictory.js';
import { stateChecksum } from '../js/simulation/core/save/stateChecksum.js';
import { findNearestDropoff, findNearestResource, tickCivGathering } from '../js/simulation/civ/economy/civGathering.js';
import { allocateAiEscrow, isRivalAiTickDue, tickCivRivalAi } from '../js/simulation/civ/ai/civRivalAi.js';
import {
  barterExchangeRate,
  executeBarterTrade,
  getBarterPriceState,
  tickBarterPrices,
} from '../js/simulation/civ/economy/civStorage.js';
import { createTileDiff } from '../js/simworker/tileDiff.js';
import { createSnapshotApplier, createSnapshotPacker } from '../js/simworker/snapshot.js';
import { TERRAIN_WGSL, syncTerrainLosFromState } from '../js/gpu2d/terrainGpu.js';
import { WGSL_LOS_MIX_SNIPPET } from '../js/gpu2d/shaders.js';
import { computeVictoryPaths } from '../js/ui/hud/civ/viewModels.js';
import { batchTrainUnits } from '../js/ui/hud/civ/selection/buildingInspector.js';
import { RTS_STANCES } from '../js/ui/tools/rtsSelectTool.js';
import fs from 'node:fs';
import {
  clearMinimapFlares,
  getMinimapFlares,
  pushMinimapFlare,
} from '../js/ui/windows/civ/civMinimap.js';
import {
  collectRangeRings,
  setRangeOverlayToggles,
} from '../js/ui/overlays/rangeOverlay.js';

function makeMap(w = 24, h = 24, waterIdx = -1) {
  const tiles = new Array(w * h);
  for (let i = 0; i < tiles.length; i++) {
    tiles[i] = { terrain: i === waterIdx ? 'water' : 'grass', height: i === waterIdx ? 0 : 1 };
  }
  return { width: w, height: h, tiles };
}

describe('0 A.D. T2: dirty-only territory, O(1) victory, viewModels & checksum', () => {
  test('ensureCivTerritory skips clean ticks and caches counts + checksum', () => {
    const state = {
      tick: 1,
      map: makeMap(20, 20, 0),
      civFactions: [{ id: 1, name: 'A', isPlayer: true, eraIndex: 0 }, { id: 2, name: 'B', isPlayer: false, eraIndex: 0 }],
      civBuildings: [
        { id: 1, factionId: 1, typeId: 'civic_center', x: 4, y: 4, w: 2, h: 2, completed: true, hp: 500, territoryRadius: 4 },
        { id: 2, factionId: 2, typeId: 'civic_center', x: 14, y: 14, w: 2, h: 2, completed: true, hp: 500, territoryRadius: 4 },
      ],
      civUnits: [],
      civTerritoryDirty: true,
    };

    ensureCivTerritory(state);
    const meta1 = getTerritoryMeta(state);
    expect(meta1).not.toBeNull();
    const v1 = meta1.version;
    expect(state.civTerritoryDirty).toBe(false);

    // Calling again while clean must be a complete no-op.
    ensureCivTerritory(state);
    expect(getTerritoryMeta(state).version).toBe(v1);

    // Dirty flag triggers rebuild and bumps version.
    state.civTerritoryDirty = true;
    ensureCivTerritory(state);
    expect(getTerritoryMeta(state).version).toBe(v1 + 1);

    // Counts & landTotal match brute-force scan.
    const stats = getTerritoryStats(state);
    expect(stats.totalClaimable).toBe(399);
    let f1 = 0;
    let f2 = 0;
    for (const o of state.civTerritory) {
      if (o === 1) f1++;
      else if (o === 2) f2++;
    }
    expect(stats.countsByFaction.get(1)).toBe(f1);
    expect(stats.countsByFaction.get(2)).toBe(f2);
    expect(evaluateCivVictory(state).byFaction['1'].territoryPct).toBeGreaterThan(0);

    // stateChecksum matches identically with and without cached _civTerritoryMeta (save/reload safety).
    const csCached = stateChecksum(state);
    const savedClone = JSON.parse(JSON.stringify(state));
    const csReloaded = stateChecksum(savedClone);
    expect(csReloaded).toBe(csCached);

    // Changing territory alters checksum.
    savedClone.civTerritory[50] = 2;
    expect(stateChecksum(savedClone)).not.toBe(csCached);
  });

  test('TypedArray territory works in getTileOwner, border segments, and viewModels fallback', () => {
    const map = makeMap(10, 10);
    const terr = new Int32Array(100);
    for (let i = 0; i < 40; i++) terr[i] = 1;
    const state = { map, civTerritory: terr, civVictory: {}, civFactions: [{ id: 1, isPlayer: true }] };
    expect(getTileOwner(state, 2, 1)).toBe(1);
    expect(getTileOwner(state, 2, 8)).toBe(0);
    expect(getTerritoryBorderSegments(state).length).toBeGreaterThan(0);

    // Previously read state.civTerritory.owners and silently returned 0%.
    const paths = computeVictoryPaths(state, state.civFactions[0]);
    const list = Array.isArray(paths) ? paths : (paths?.paths || []);
    const terrPath = list.find((o) => String(o?.id || o?.label || o?.title || '').toLowerCase().includes('territory'));
    expect(terrPath).toBeTruthy();
    expect(terrPath.pct).toBeGreaterThan(0);
  });

  test('opt-in tickTerritoryDecay damages disconnected non-root outposts only', () => {
    const state = {
      tick: 60,
      settings: { territoryDecay: true },
      map: makeMap(30, 30),
      civFactions: [{ id: 1, isPlayer: true, eraIndex: 0 }],
      civBuildings: [
        { id: 1, factionId: 1, typeId: 'civic_center', x: 3, y: 3, w: 2, h: 2, completed: true, hp: 500, territoryRadius: 4 },
        { id: 2, factionId: 1, typeId: 'watchtower', x: 25, y: 25, w: 1, h: 1, completed: true, hp: 100, territoryRadius: 2 },
      ],
      civTerritoryDirty: true,
    };
    rebuildCivTerritory(state, { computeConnected: true });
    expect(isTileConnected(state, 4, 4)).toBe(true);
    expect(isTileConnected(state, 25, 25)).toBe(false);

    const decayed = tickTerritoryDecay(state, { decayPerPulse: 7 });
    expect(decayed).toBe(1);
    expect(state.civBuildings[0].hp).toBe(500);
    expect(state.civBuildings[1].hp).toBe(93);
  });
});

describe('0 A.D. T2: compact 2-bit-per-player LOS grid & GPU hooks', () => {
  test('visibility transitions, allied OR mask, revealFogRadius, dirty rects, and texture packing', () => {
    const state = {
      tick: 0,
      settings: { fogOfWar: true },
      map: makeMap(32, 32),
      civFactions: [{ id: 1 }, { id: 2 }, { id: 3 }],
      civDiplomacy: { '1:2': { factionA: 1, factionB: 2, state: 'alliance' } },
      civUnits: [
        { id: 10, factionId: 1, typeId: 'scout', x: 4, y: 4, hp: 50, visionRadius: 3 },
        { id: 20, factionId: 2, typeId: 'scout', x: 24, y: 24, hp: 50, visionRadius: 3 },
      ],
      civBuildings: [],
    };
    const los = updateCivLos(state, { force: true });
    expect(getTileVisibility(los, 4, 4, 1)).toBe(LOS_VISIBLE);
    expect(getTileVisibility(los, 24, 24, 1)).toBe(LOS_HIDDEN);
    expect(getTileVisibility(los, 24, 24, 2)).toBe(LOS_VISIBLE);

    // Allied shared vision OR mask sees both faction 1 and faction 2 tiles.
    const allies = getAlliedFactionIds(state, 1);
    expect(allies).toEqual([1, 2]);
    const sharedMask = buildSharedLosMask(allies);
    expect(getTileVisibilityByMask(los, 4, 4, sharedMask)).toBe(LOS_VISIBLE);
    expect(getTileVisibilityByMask(los, 24, 24, sharedMask)).toBe(LOS_VISIBLE);
    expect(getTileVisibilityByMask(los, 14, 14, sharedMask)).toBe(LOS_HIDDEN);

    // Moving unit away demotes old tile to EXPLORED (1).
    clearLosDirtyRegions(los);
    state.tick = 10;
    state.civUnits[0].x = 12;
    state.civUnits[0].y = 12;
    updateCivLos(state, { intervalTicks: 10 });
    expect(getTileVisibility(los, 4, 4, 1)).toBe(LOS_EXPLORED);
    expect(getTileVisibility(los, 12, 12, 1)).toBe(LOS_VISIBLE);
    expect(getLosDirtyRects(los).length).toBeGreaterThan(0);

    // revealFogRadius temporarily reveals distant tile then expires.
    revealFogRadius(state, 1, 28, 4, 2, 20);
    state.tick = 20;
    updateCivLos(state, { force: true });
    expect(getTileVisibility(los, 28, 4, 1)).toBe(LOS_VISIBLE);
    state.tick = 45;
    updateCivLos(state, { force: true });
    expect(getTileVisibility(los, 28, 4, 1)).toBe(LOS_EXPLORED);

    // buildLosTextureBytes packs 0/140/255 and reuses caller buffer.
    const reusable = new Uint8Array(32 * 32);
    const out = buildLosTextureBytes(los, calcFactionLosMask(1), reusable);
    expect(out).toBe(reusable);
    expect(out[12 * 32 + 12]).toBe(255);
    expect(out[4 * 32 + 4]).toBe(140);
    expect(out[31 * 32 + 31]).toBe(0);
  });

  test('TERRAIN_WGSL includes optional losTex binding gated behind u.dither.w', () => {
    expect(TERRAIN_WGSL).toContain('@binding(4) var losTex: texture_2d<f32>');
    expect(TERRAIN_WGSL).toContain('u.dither.w > 0.5');
    expect(WGSL_LOS_MIX_SNIPPET).toContain('applyLosTint');
  });
});

describe('0 A.D. T2: economy indexing, staggered AI & escrow, barter curve', () => {
  test('spatial findNearestResource matches brute-force with deterministic id tie-break', () => {
    const resources = [];
    for (let i = 0; i < 64; i++) {
      resources.push({ id: i + 1, type: 'food', x: (i % 8) * 6 + 2, y: Math.floor(i / 8) * 6 + 2, amount: 50 });
    }
    // Exact tie at (10, 10) vs (14, 10) from origin (12, 10); lower id wins.
    resources.push({ id: 200, type: 'gold', x: 14, y: 10, amount: 100 });
    resources.push({ id: 150, type: 'gold', x: 10, y: 10, amount: 100 });
    const state = {
      tick: 5,
      map: makeMap(64, 64),
      civResources: resources,
      civBuildings: [
        { id: 1, factionId: 1, typeId: 'civic_center', x: 2, y: 2, w: 2, h: 2, completed: true, hp: 500 },
      ],
      civUnits: [],
      civFactions: [{ id: 1, isPlayer: true, stockpile: {} }],
    };
    const bestGold = findNearestResource(state, 12, 10, 'gold', 20, 1);
    expect(bestGold?.id).toBe(150);
    const drop = findNearestDropoff(state, 1, 5, 5, 'food');
    expect(drop?.id).toBe(1);
    tickCivGathering(state);
    expect(state._civEconCache).toBeDefined();
    const mc = state._civEconCache.multCache;
    tickCivGathering(state);
    expect(state._civEconCache.multCache).toBe(mc);
  });

  test('staggered rival scheduling and 4-bucket Petra escrow', () => {
    const f2 = { id: 2 };
    const f3 = { id: 3 };
    const f2Ticks = [];
    const f3Ticks = [];
    for (let t = 0; t < 20; t++) {
      if (isRivalAiTickDue(f2, t, 1)) f2Ticks.push(t);
      if (isRivalAiTickDue(f3, t, 2)) f3Ticks.push(t);
    }
    expect(f2Ticks.length).toBe(1);
    expect(f3Ticks.length).toBe(1);
    expect(f2Ticks[0]).not.toBe(f3Ticks[0]);

    const alloc = allocateAiEscrow(
      { food: 300, wood: 200, gold: 100 },
      {
        econ: { priority: 4, firstCost: { food: 50, wood: 50 }, nextCost: { food: 50, wood: 50 } },
        military: { priority: 2, firstCost: { food: 50, gold: 40 }, nextCost: { food: 50, gold: 40 } },
        tech: { priority: 3, firstCost: { food: 60, wood: 60, gold: 40 }, nextCost: {} },
        wonder: { priority: 0, firstCost: { gold: 500 }, nextCost: {} },
      },
    );
    // Cap on econ food = 50 + 0.6 * 50 = 80
    expect(alloc.econ.food).toBeLessThanOrEqual(80);
    expect(alloc.wonder.gold).toBeUndefined();
    expect(alloc.tech.food).toBeGreaterThan(0);
  });

  test('dynamic integer-percent barter curve shifts and recovers toward 100', () => {
    const state = {
      tick: 0,
      civFactions: [{ id: 1, isPlayer: true, stockpile: { wood: 50, food: 0, stone: 0, gold: 0, iron: 0, oil: 0 } }],
      civBuildings: [{ id: 1, factionId: 1, typeId: 'civic_center', completed: true, hp: 500 }],
    };
    const q1 = barterExchangeRate(state, 'wood', 'food', 10);
    expect(q1.ok).toBe(true);
    const res = executeBarterTrade(state, 1, 'wood', 'food', 10);
    expect(res.ok).toBe(true);
    expect(getBarterPriceState(state).wood).toBe(98);
    expect(getBarterPriceState(state).food).toBe(102);

    state.tick = 120;
    expect(tickBarterPrices(state, 120)).toBe(true);
    expect(getBarterPriceState(state).wood).toBe(99);
    expect(getBarterPriceState(state).food).toBe(101);
  });
});

describe('0 A.D. T2: tileDiff, snapshot TypedArray territory & UX QoL', () => {
  test('tileDiff detects primitive, flat-nested, deep-nested, and forget() resets', () => {
    const map = {
      tiles: [
        { terrain: 'grass', height: 1, farmland: { owner: 1, fertility: 70 } },
        { terrain: 'water', height: 0, signal: { type: 'block', dir: 2 } },
      ],
    };
    const diff = createTileDiff(map);
    expect(diff.changes(map)).toEqual([]);

    map.tiles[0].farmland.fertility = 80;
    const c1 = diff.changes(map);
    expect(c1.length).toBe(2);
    expect(c1[0]).toBe(0);
    expect(diff.changes(map)).toEqual([]);

    map.tiles[1].height = 2;
    const c2 = diff.changes(map);
    expect(c2[0]).toBe(1);

    diff.forget();
    expect(diff.changes(map).length).toBe(4);
  });

  test('snapshot sends territory as a buffer and the mirror holds a plain array, as the sim does', () => {
    const state = {
      tick: 1,
      civUnits: [],
      civProjectiles: [],
      civBuildings: [],
      civFactions: [],
      civResources: [],
      civGame: [],
      civTerritory: [0, 1, 1, 2, 0, 2],
      civTerritoryDirty: false,
      civSfxQueue: [],
    };
    const packer = createSnapshotPacker(state);
    const mirror = {};
    const applier = createSnapshotApplier(mirror);
    const pkt1 = packer.pack();
    expect(pkt1.message.reliable.territory).toBeInstanceOf(ArrayBuffer);
    applier.receive(pkt1.message);
    applier.commit();
    // A typed array would be saved as an object, and loading would then drop the territory.
    expect(JSON.parse(JSON.stringify(mirror.civTerritory))).toEqual([0, 1, 1, 2, 0, 2]);

    // Unchanged territory sends null.
    const pkt2 = packer.pack();
    expect(pkt2.message.reliable.territory).toBeNull();
  });

  test('batchTrainUnits, tickAutoQueue, minimap flares & range rings', () => {
    let left = 3;
    const fakeGame = {
      civTrain: () => (left-- > 0 ? { ok: true } : { ok: false, reason: 'pop_cap' }),
    };
    const batch = batchTrainUnits(fakeGame, 1, 'villager', 5);
    expect(batch.queued).toBe(3);

    const state = {
      civBuildings: [
        { id: 1, completed: true, hp: 100, autoQueueTypeId: 'villager', trainQueue: [] },
        { id: 2, completed: true, hp: 100, autoQueueTypeId: 'villager', trainQueue: [{ typeId: 'villager' }] },
      ],
      civUnits: [
        { id: 7, typeId: 'archer', x: 5, y: 5, hp: 40, attackRange: 6, visionRadius: 7 },
      ],
    };
    // Duplicate tickAutoQueue removed from buildingInspector.js (lives solely in civTick.js).
    expect(RTS_STANCES).toContain('passive');
    expect(RTS_STANCES).toContain('violent');

    clearMinimapFlares();
    for (let i = 0; i < 12; i++) pushMinimapFlare(i, i, '#ef4444', 5000, 1000);
    const fl = getMinimapFlares(2000);
    expect(fl.length).toBe(8);
    expect(fl[0].x).toBe(4);
    expect(getMinimapFlares(9000).length).toBe(0);

    setRangeOverlayToggles({ attack: true, sight: true, aura: false, dropoff: false });
    const rings = collectRangeRings(state, { selectedUnitIds: [7] });
    expect(rings.map((r) => r.kind).sort()).toEqual(['attack', 'sight']);
  });
});

describe('0 A.D. Wave A/B regressions (B1, B2, B4, B9, B10, checksum, LOS bridge)', () => {
  test('B1: snapshot.js detects in-place civTerritory rebuild via _civTerritoryMeta.version', () => {
    const state = {
      tick: 1,
      map: makeMap(16, 16),
      civUnits: [],
      civProjectiles: [],
      civBuildings: [
        { id: 1, factionId: 1, typeId: 'civic_center', x: 3, y: 3, w: 2, h: 2, completed: true, hp: 500, territoryRadius: 3 },
      ],
      civFactions: [{ id: 1, name: 'A', isPlayer: true, eraIndex: 0 }],
      civResources: [],
      civGame: [],
      civTerritoryDirty: true,
      civSfxQueue: [],
    };
    ensureCivTerritory(state);
    const refBefore = state.civTerritory;
    const packer = createSnapshotPacker(state);
    const mirror = {};
    const applier = createSnapshotApplier(mirror);

    const p1 = packer.pack();
    expect(p1.message.reliable.territory).toBeInstanceOf(ArrayBuffer);
    applier.receive(p1.message);
    applier.commit();

    // Clean tick: skips sending.
    const p2 = packer.pack();
    expect(p2.message.reliable.territory).toBeNull();
    applier.receive(p2.message);
    applier.commit();

    // Flip building ownership WITHOUT setting civTerritoryDirty manually;
    // ensureCivTerritory detects signature change & rebuilds IN-PLACE (same array ref!).
    state.civBuildings[0].factionId = 2;
    state.civFactions.push({ id: 2, name: 'B', isPlayer: false, eraIndex: 0 });
    ensureCivTerritory(state);
    expect(state.civTerritory).toBe(refBefore);

    const p3 = packer.pack();
    expect(p3.message.reliable.territory).toBeInstanceOf(ArrayBuffer);
    applier.receive(p3.message);
    applier.commit();
    expect(mirror.civTerritory[3 * 16 + 3]).toBe(2);
  });

  test('B2: civMinimap reads serializable civAlertFlares and falls back to live _civAttackAlerts', () => {
    const src = fs.readFileSync('js/ui/windows/civ/civMinimap.js', 'utf8');
    expect(src).toContain('state?.civAlertFlares');
    expect(src).toContain('state?._civAttackAlerts?.byFaction?.get?.(viewerFactionId())');
    expect(src).not.toContain('const simAlerts = state?._civAttackAlerts;\n    if (Array.isArray(simAlerts)');
  });

  test('B2/snapshot: VALUE_KEYS includes civAlertFlares so flares cross worker boundary', () => {
    const state = {
      tick: 50,
      civUnits: [],
      civProjectiles: [],
      civBuildings: [],
      civFactions: [],
      civResources: [],
      civGame: [],
      civSfxQueue: [],
      civAlertFlares: [{ id: 1, factionId: 1, x: 10, y: 12, kind: 'combat', tick: 50, expiresTick: 170, priority: 2 }],
    };
    const packer = createSnapshotPacker(state);
    const mirror = {};
    const applier = createSnapshotApplier(mirror);
    const pkt = packer.pack();
    applier.receive(pkt.message);
    applier.commit();
    expect(mirror.civAlertFlares).toEqual(state.civAlertFlares);
  });

  test('B4: buildingInspector never mutates bld.autoQueueTypeId directly', () => {
    const src = fs.readFileSync('js/ui/hud/civ/selection/buildingInspector.js', 'utf8');
    expect(src).not.toContain('bld.autoQueueTypeId = next');
    expect(src).not.toContain('export function tickAutoQueue');
    expect(src).toContain('ctx.game.civSetAutoQueue(bld.id, next)');
  });

  test('B10: civRivalAi consults escrow reserves to avoid starving tech/econ once squad exists', () => {
    const state = {
      tick: 14, // (14 + 2*3) % 20 === 0 for faction 2
      map: makeMap(32, 32),
      civFactions: [
        { id: 1, name: 'P', isPlayer: true, eraIndex: 0, stockpile: { food: 100, wood: 100, gold: 100 } },
        { id: 2, name: 'AI', isPlayer: false, eraIndex: 0, activeResearch: null, unlockedTechs: [], stockpile: { food: 55, wood: 45, stone: 0, gold: 25, iron: 0, oil: 0, science: 0 } },
      ],
      civBuildings: [
        { id: 1, factionId: 1, typeId: 'civic_center', x: 2, y: 2, w: 2, h: 2, completed: true, hp: 500 },
        { id: 2, factionId: 2, typeId: 'civic_center', x: 20, y: 20, w: 2, h: 2, completed: true, hp: 500 },
        { id: 3, factionId: 2, typeId: 'barracks', x: 23, y: 20, w: 2, h: 2, completed: true, hp: 300, trainQueue: [] },
      ],
      civUnits: [
        { id: 10, factionId: 2, role: 'infantry', typeId: 'clubman', x: 21, y: 21, hp: 40, action: 'idle' },
        { id: 11, factionId: 2, role: 'infantry', typeId: 'clubman', x: 21, y: 22, hp: 40, action: 'idle' },
        { id: 12, factionId: 2, role: 'infantry', typeId: 'clubman', x: 22, y: 21, hp: 40, action: 'idle' },
        { id: 13, factionId: 2, role: 'infantry', typeId: 'clubman', x: 22, y: 22, hp: 40, action: 'idle' },
      ],
      civResources: [],
      civProjectiles: [],
      civDiplomacy: {},
    };
    tickCivRivalAi(state);
    // With 4 soldiers already present and no active research, escrow protects tech/econ reserves;
    // low stockpile must NOT queue extra units that wipe out reserves.
    expect(state._civAiTurnCache.lastEscrow.tech.food).toBeGreaterThan(0);
    expect(state.civBuildings[2].trainQueue.length).toBe(0);
  });

  test('stateChecksum folds civBarterPrices (non-default only), autoQueueTypeId, tradePact, and civStats', () => {
    const base = {
      tick: 10,
      civBuildings: [{ id: 1, factionId: 1, typeId: 'barracks', x: 1, y: 1, hp: 100, completed: true }],
      civDiplomacy: { '1:2': { factionA: 1, factionB: 2, state: 'peace', sinceTick: 0, tradePact: false } },
      civBarterPrices: { food: 100, wood: 100, stone: 100, iron: 100, oil: 100, gold: 100 },
      civStats: { tradeGoldEarned: 0, transitDeliveries: 0 },
    };
    const hBase = stateChecksum(base);
    // Undefined barterPrices matches all-100 defaults.
    expect(stateChecksum({ ...base, civBarterPrices: undefined })).toBe(hBase);

    expect(stateChecksum({ ...base, civBarterPrices: { ...base.civBarterPrices, wood: 94 } })).not.toBe(hBase);
    expect(stateChecksum({ ...base, civBuildings: [{ ...base.civBuildings[0], autoQueueTypeId: 'clubman' }] })).not.toBe(hBase);
    expect(stateChecksum({ ...base, civDiplomacy: { '1:2': { ...base.civDiplomacy['1:2'], tradePact: true } } })).not.toBe(hBase);
    expect(stateChecksum({ ...base, civStats: { tradeGoldEarned: 25, transitDeliveries: 0 } })).not.toBe(hBase);
  });

  test('syncTerrainLosFromState is a complete no-op when fogOfWar is off, uploads & clears when on', () => {
    let enabled = null;
    let uploaded = 0;
    const fakePass = {
      losEnabled: false,
      losW: 0,
      losH: 0,
      setLosEnabled(v) { enabled = v; this.losEnabled = v; },
      syncLos(_bytes, w, h) { uploaded++; this.losW = w; this.losH = h; this.losEnabled = true; return true; },
    };
    const stateOff = { tick: 0, settings: { fogOfWar: false }, map: makeMap(16, 16), civUnits: [], civBuildings: [] };
    expect(syncTerrainLosFromState(fakePass, stateOff)).toBe(false);
    expect(enabled).toBe(false);
    expect(uploaded).toBe(0);

    const stateOn = {
      tick: 0,
      settings: { fogOfWar: true },
      map: makeMap(16, 16),
      civUnits: [{ id: 1, factionId: 1, typeId: 'scout', x: 4, y: 4, hp: 50, visionRadius: 3 }],
      civBuildings: [],
    };
    updateCivLos(stateOn, { force: true });
    expect(syncTerrainLosFromState(fakePass, stateOn)).toBe(true);
    expect(uploaded).toBe(1);
    expect(stateOn._civLos.dirtyCount).toBe(0);
    // Clean second call skips upload.
    expect(syncTerrainLosFromState(fakePass, stateOn)).toBe(false);
    expect(uploaded).toBe(1);
  });
});
