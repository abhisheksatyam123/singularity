// Protects TileClass bitset queries, non-overlapping civ bootstrap resource placement and skip-when-idle fast paths.
// Covers tileClass.js, civBootstrap.js and civNaval.js.
import { describe, expect, test } from 'bun:test';
import { TileClass, createTileClassSet } from '../js/simulation/civ/world/tileClass.js';
import { bootstrapCivRtsWorld, pickFairResourceRingSpots } from '../js/simulation/civ/world/civBootstrap.js';
import {
  TRANSPORT_EJECT_HEALTH_PCT,
  embarkUnitIntoTransport,
  tickCivNaval,
  updateSubmarineStealth,
} from '../js/simulation/civ/combat/civNaval.js';
import { tickCivWonders, getFactionWonderBonuses } from '../js/simulation/civ/economy/civWonders.js';
import { tickCivGathering } from '../js/simulation/civ/economy/civGathering.js';
import { getCivPassabilityVersion } from '../js/simulation/civ/units/civPathfinder.js';
import { terraform } from '../js/simulation/world/cmdTerraform.js';
import { planRaids } from '../js/simulation/civ/economy/civRaids.js';
import { tickNewAnimal } from '../js/simulation/civ/economy/civNewWildlife.js';
import {
  multiBuilderRate,
  combinedBuilderRate,
  snapshotBuildCost,
  markFoundationUncommitted,
  isFoundationCommitted,
  commitFoundation,
  cancelCivBuilding,
  getGateMode,
  setGateMode,
  setBuildingGateMode,
  shouldAllowGatePassage,
  spawnTreasure,
  collectTreasurePickup,
  collectNearbyLoot,
  awardKillLoot,
} from '../js/simulation/civ/economy/civFoundations.js';
import {
  multiBuilderRate as cbMultiBuilderRate,
  jobBuilderMultiplier,
} from '../js/simulation/civ/economy/campaignBuilders.js';
import {
  createReplayRecorder,
  recordReplayCommand,
  recordReplayChecksum,
  serializeReplay,
  deserializeReplay,
  createReplayPlayer,
} from '../js/simulation/core/save/replayRecorder.js';
import {
  BattleDetection,
  MusicController,
  MUSIC_STATES,
  resetFailedMusicUrls,
} from '../js/audio/music.js';
import { createPerfOverlay } from '../js/ui/overlays/perfOverlay.js';
import {
  applyCivSkirmishPreset,
  normalizeSkirmishSettings,
} from '../js/simulation/civ/battle/civSkirmishPresets.js';
import {
  recordDeadUnitCorpse,
  collectDetachedCorpses,
  clearUnitCorpses,
} from '../js/renderer/civ/civUnitSprites.js';
import { createPalisadeWallTool } from '../js/ui/tools/city/palisadeWall.js';

function makeGrassMap(w = 64, h = 64) {
  const tiles = new Array(w * h);
  for (let i = 0; i < tiles.length; i++) tiles[i] = { terrain: 'grass', height: 1 };
  return { width: w, height: h, tiles };
}

describe('TileClass bitset & fair bootstrap', () => {
  test('128x128 uses 2 KB per class and supports add/remove/radius queries', () => {
    const tc = new TileClass(128, 128);
    expect(tc.byteLength).toBe(2048);
    expect(tc.has(10, 10)).toBe(false);
    tc.add(10, 10);
    tc.add(11, 10);
    tc.add(100, 100);
    expect(tc.has(10, 10)).toBe(true);
    expect(tc.has(-1, 5)).toBe(false);
    expect(tc.countMembersInRadius(10, 10, 2)).toBe(2);
    expect(tc.hasInRadius(10, 10, 2)).toBe(true);
    expect(tc.hasInRadius(50, 50, 5)).toBe(false);
    tc.remove(11, 10);
    expect(tc.countMembersInRadius(10, 10, 2)).toBe(1);

    const set = createTileClassSet(32, 32);
    expect(set.water).toBeInstanceOf(TileClass);
    expect(set.courtyard).toBeInstanceOf(TileClass);
    set.courtyard.addRect(2, 2, 4, 4);
    expect(set.courtyard.has(3, 3)).toBe(true);
    expect(set.courtyard.has(5, 5)).toBe(false);
  });

  test('bootstrapCivRtsWorld places zero overlapping resource nodes', () => {
    const map = makeGrassMap(72, 72);
    const state = { map, seed: 42, tick: 0, settings: { civRtsMode: true } };
    const res = bootstrapCivRtsWorld(state);
    expect(res.playerFactionId).toBe(1);
    const seen = new Set();
    for (const r of state.civResources) {
      const k = r.x + ',' + r.y;
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
    const used = new TileClass(map.width, map.height);
    const spotsA = pickFairResourceRingSpots(map, 20, 20, 6, 5, 8, 0.3, used, null, true);
    const spotsB = pickFairResourceRingSpots(map, 20, 20, 6, 5, 8, 0.3, used, null, true);
    expect(spotsA.length).toBe(6);
    expect(spotsB.length).toBe(6);
    const allKeys = new Set([...spotsA, ...spotsB].map((s) => s.x + ',' + s.y));
    expect(allKeys.size).toBe(12);
  });
});

describe('Skip-when-idle fast paths (naval, wonders, raids, wildlife)', () => {
  test('civNaval skips land-only work, enforces EjectHealth, and tracks submarine reveal', () => {
    const landState = {
      tick: 5,
      map: makeGrassMap(32, 32),
      civFactions: [{ id: 1 }, { id: 2 }],
      civUnits: [
        { id: 1, factionId: 1, typeId: 'spearman', x: 5, y: 5, hp: 50, maxHp: 50, action: 'idle' },
      ],
      civBuildings: [],
    };
    tickCivNaval(landState);
    updateSubmarineStealth(landState);

    const ship = { id: 10, factionId: 1, typeId: 'transport_ship', x: 10, y: 10, hp: 10, maxHp: 100, action: 'idle', passengers: [] };
    const soldier = { id: 11, factionId: 1, typeId: 'spearman', x: 11, y: 10, hp: 50, maxHp: 50, action: 'idle' };
    const navState = {
      tick: 10,
      map: makeGrassMap(32, 32),
      civFactions: [{ id: 1 }, { id: 2 }],
      civUnits: [ship, soldier],
      civBuildings: [],
    };
    expect(TRANSPORT_EJECT_HEALTH_PCT).toBe(0.25);
    const blocked = embarkUnitIntoTransport(navState, 11, 10);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('transport_damaged');

    ship.hp = 80;
    const boarded = embarkUnitIntoTransport(navState, 11, 10);
    expect(boarded.ok).toBe(true);
    ship.x = 12;
    tickCivNaval(navState);
    expect(soldier.x).toBe(12);
    expect(soldier.action).toBe('riding');

    const sub = { id: 20, factionId: 1, typeId: 'submarine', x: 15, y: 15, hp: 100, action: 'idle' };
    const det = { id: 21, factionId: 2, typeId: 'destroyer', x: 16, y: 15, hp: 100, action: 'idle' };
    const subState = {
      tick: 20,
      civFactions: [{ id: 1 }, { id: 2 }],
      civDiplomacy: { '1:2': 'war' },
      civUnits: [sub, det],
      civBuildings: [],
    };
    updateSubmarineStealth(subState);
    expect(sub.isSubmerged).toBe(true);
    expect(sub.revealedToFactions).toContain(2);
    const prevRef = sub.revealedToFactions;
    updateSubmarineStealth(subState);
    // Unchanged reveal list keeps the exact array reference (zero alloc).
    expect(sub.revealedToFactions).toBe(prevRef);
  });

  test('civWonders early-exits when no completed wonder exists and clears stale points', () => {
    const state = {
      tick: 1,
      map: makeGrassMap(32, 32),
      civFactions: [{ id: 1, name: 'Blue', wonderPoints: 2, stockpile: {} }],
      civBuildings: [{ id: 1, factionId: 1, typeId: 'mud_hut', completed: true, hp: 100 }],
      civUnits: [{ id: 1, factionId: 1, typeId: 'villager', hp: 50, action: 'idle' }],
    };
    const res = tickCivWonders(state, 1);
    expect(res.spawnedUnits.length).toBe(0);
    expect(res.wonderPointsByFaction['1']).toBe(0);
    expect(state.civFactions[0].wonderPoints).toBe(0);
  });

  test('civRaids and civNewWildlife handle idle worlds cleanly', () => {
    const state = {
      tick: 20,
      history10k: { enabled: true },
      map: makeGrassMap(32, 32),
      civUnits: [{ id: 1, factionId: 1, typeId: 'villager', role: 'civilian', x: 10, y: 10, hp: 40, action: 'idle' }],
      civGame: [],
      civResources: [],
    };
    planRaids(state);
    expect(state.civRaid.id).toBe(0);

    const hyena = {
      id: 99,
      species: 'hyena',
      x: 5,
      y: 5,
      hp: 40,
      maxHp: 40,
      state: 'rest',
      stateTicks: 0,
      timer: 5,
      wary: 0,
      rng: 12345,
      targetX: 5,
      targetY: 5,
    };
    state.civGame.push(hyena);
    expect(tickNewAnimal(state, hyena)).toBe(true);
    state.civResources.push({ id: 5, type: 'food', kind: 'carcass', x: 8, y: 5, amount: 50 });
    state.tick = 21;
    expect(tickNewAnimal(state, hyena)).toBe(true);
    expect(hyena.state).toBe('stalk');
  });
});

describe('Foundations, multi-builder curve, gate modes, and treasure/loot', () => {
  test('N^0.7/N multi-builder curve matches 0 A.D. Foundation.js', () => {
    expect(multiBuilderRate(0)).toBe(0);
    expect(multiBuilderRate(1)).toBe(1);
    expect(cbMultiBuilderRate).toBe(multiBuilderRate);
    expect(combinedBuilderRate(10)).toBeCloseTo(Math.pow(10, 0.7), 6);
    expect(multiBuilderRate(10)).toBeCloseTo(Math.pow(10, 0.7) / 10, 6);
    expect(combinedBuilderRate(4)).toBeCloseTo(Math.pow(4, 0.7), 6);
    expect(jobBuilderMultiplier({ civUnits: [] }, { id: 1, tiles: [] })).toBe(0);
  });

  test('uncommitted foundations, commit blocker check, and cancel refund', () => {
    const state = {
      civFactions: [{ id: 1, stockpile: { wood: 100, stone: 50 }, popCap: 0 }],
      civBuildings: [],
      civUnits: [
        { id: 1, factionId: 1, typeId: 'villager', x: 5.5, y: 5.5, hp: 40, action: 'build', targetBuildingId: 10 },
      ],
      civTerritoryDirty: false,
      civPathVersion: 0,
    };
    const cost = { wood: 80, stone: 40 };
    const snap = snapshotBuildCost(cost);
    cost.wood = 999; // mutate original
    expect(snap.wood).toBe(80);

    const b = { id: 10, factionId: 1, typeId: 'barracks', x: 5, y: 5, w: 2, h: 2, hp: 50, maxHp: 200, completed: false, buildProgress: 0, buildWork: 100 };
    markFoundationUncommitted(b, snap);
    state.civBuildings.push(b);
    expect(isFoundationCommitted(b)).toBe(false);

    // Blocked while unit stands inside footprint.
    const failCommit = commitFoundation(state, b, { checkUnits: true });
    expect(failCommit.ok).toBe(false);
    expect(failCommit.blockingUnitIds).toEqual([1]);

    // Cancel uncommitted -> 100% refund + releases builder.
    const cancel1 = cancelCivBuilding(state, 10);
    expect(cancel1.ok).toBe(true);
    expect(cancel1.uncommitted).toBe(true);
    expect(cancel1.refunded).toEqual({ wood: 80, stone: 40 });
    expect(state.civFactions[0].stockpile.wood).toBe(180);
    expect(state.civUnits[0].targetBuildingId).toBeNull();
    expect(state.civUnits[0].action).toBe('idle');
    expect(state.civTerritoryDirty).toBe(true);
    expect(getCivPassabilityVersion(state)).toBe(1);

    // Committed at 50% progress -> 50% refund.
    const b2 = { id: 11, factionId: 1, typeId: 'barracks', x: 8, y: 8, w: 2, h: 2, hp: 100, maxHp: 200, completed: false, committed: true, buildCost: { wood: 100 }, buildProgress: 50, buildWork: 100 };
    state.civBuildings.push(b2);
    const cancel2 = cancelCivBuilding(state, 11);
    expect(cancel2.ok).toBe(true);
    expect(cancel2.uncommitted).toBe(false);
    expect(cancel2.refunded).toEqual({ wood: 50 });

    // Completed building cannot be cancelled.
    const b3 = { id: 12, factionId: 1, typeId: 'mud_hut', x: 2, y: 2, w: 2, h: 2, hp: 100, completed: true };
    state.civBuildings.push(b3);
    expect(cancelCivBuilding(state, 12).reason).toBe('already_completed');
  });

  test('gate lock/open/auto modes and safe closing check', () => {
    const gate = { id: 7, typeId: 'palisade_gate', factionId: 1, x: 5, y: 5, w: 3, h: 1, hp: 100, completed: true };
    const hostile = (a, b) => a !== b;
    expect(getGateMode(gate)).toBe('auto');
    expect(shouldAllowGatePassage(gate, 1, 6, 5, hostile)).toBe(true);
    expect(shouldAllowGatePassage(gate, 2, 6, 5, hostile)).toBe(false);

    expect(setGateMode(gate, 'locked', { blockingUnits: true }).reason).toBe('blocked');
    expect(setGateMode(gate, 'locked').ok).toBe(true);
    expect(shouldAllowGatePassage(gate, 1, 6, 5, hostile)).toBe(false);

    expect(setGateMode(gate, 'open').ok).toBe(true);
    expect(shouldAllowGatePassage(gate, 2, 6, 5, hostile)).toBe(false);
    expect(shouldAllowGatePassage(gate, 2, 6, 5, () => false)).toBe(true);
    expect(shouldAllowGatePassage(gate, 2, 6, 5)).toBe(true);
    // Wings are never passable.
    expect(shouldAllowGatePassage(gate, 1, 5, 5, hostile)).toBe(false);
  });

  test('treasure pickups and kill loot award once cleanly', () => {
    const state = { civFactions: [{ id: 1, stockpile: { gold: 10, food: 0 } }] };
    const unit = { id: 1, factionId: 1, x: 5, y: 5, hp: 40, action: 'idle' };
    const tr = spawnTreasure(state, { x: 5.5, y: 5.2, resources: { gold: 50, food: 25 } });
    const first = collectTreasurePickup(state, unit, tr);
    expect(first.ok).toBe(true);
    expect(first.awarded).toEqual({ gold: 50, food: 25 });
    expect(collectTreasurePickup(state, unit, tr).reason).toBe('already_taken');

    spawnTreasure(state, { x: 6, y: 5, resources: { wood: 30 }, collectRadius: 2 });
    const nearby = collectNearbyLoot(state, unit);
    expect(nearby.count).toBe(1);
    expect(nearby.awarded).toEqual({ wood: 30 });

    const bounty = awardKillLoot(state, 1, { gold: 15 });
    expect(bounty).toEqual({ gold: 15 });
    expect(state.civFactions[0].stockpile.gold).toBe(75);
  });
});

describe('Replay recorder, serializer & player cursor', () => {
  test('roundtrips commands + checksums deterministically and isolates arg mutations', () => {
    const rec = createReplayRecorder({ seed: 777, map: { width: 64, height: 64, presetId: 'highland_crossroads' }, checksumInterval: 60 });
    const args = { x: 10, y: 12 };
    expect(recordReplayCommand(rec, 5, 1, 'move', args)).toBe(true);
    args.x = 999;
    recordReplayCommand(rec, 12, 2, 'train', { unit: 'spearman' });
    recordReplayChecksum(rec, 60, 0xdeadbeef);

    const json = serializeReplay(rec);
    const loaded = deserializeReplay(json);
    expect(loaded.header.seed).toBe(777);
    expect(loaded.commands[0].a.x).toBe(10);

    const player = createReplayPlayer(loaded);
    const buf = [];
    expect(player.nextTick()).toBe(5);
    expect(player.drainTick(4, buf).length).toBe(0);
    expect(player.drainTick(5, buf).length).toBe(1);
    expect(buf[0].c).toBe('move');
    expect(player.drainTick(20, buf).length).toBe(1);
    expect(player.isDone()).toBe(true);
    expect(player.getCheckpoint(60)).toBe(0xdeadbeef >>> 0);
    player.reset();
    expect(player.remaining()).toBe(2);
    expect(() => deserializeReplay('{"header":{}}')).toThrow();
  });
});

describe('BattleDetection hysteresis & MusicController', () => {
  test('hysteresis prevents flicker on single-hit damage and reads _civAttackAlerts', () => {
    const det = new BattleDetection({ recordLength: 8, damageRateThreshold: 10, battleThreshold: 3, peaceThreshold: 1 });
    det.recordDamage(90);
    det.step(1);
    expect(det.state).toBe('PEACE');
    det.step(1);
    expect(det.state).toBe('PEACE');
    det.step(1);
    expect(det.state).toBe('BATTLE');
    // Cool down after the 8-second rolling window empties (alertness drops from 6 -> 1)
    for (let i = 0; i < 12; i++) det.step(1);
    expect(det.state).toBe('PEACE');

    const st = { civWarStats: { byFaction: { 1: { damageDealt: 10, damageTaken: 0, kills: 0, deaths: 0 } } }, _civAttackAlerts: { seq: 1 } };
    det.syncFromState(st, 1);
    st.civWarStats.byFaction[1].damageDealt = 250;
    st._civAttackAlerts.seq = 2;
    det.syncFromState(st, 1);
    expect(det.pendingDamage).toBeGreaterThan(200);
  });

  test('MusicController safely no-ops with empty tracks and skips repeated failed URLs', async () => {
    resetFailedMusicUrls();
    const mc = new MusicController();
    expect(mc.setState(MUSIC_STATES.PEACE)).toBe(true);
    expect(mc.getState()).toBe('peace');
    expect(mc.currentUrl).toBeNull();

    let fetches = 0;
    const mockCtx = {
      state: 'running',
      currentTime: 0,
      destination: {},
      createGain: () => ({ gain: { value: 1, setValueAtTime() {}, setTargetAtTime() {} }, connect() {}, disconnect() {} }),
      decodeAudioData: async () => ({}),
      createBufferSource: () => ({ buffer: null, loop: false, connect() {}, start() {}, stop() {}, disconnect() {} }),
    };
    const mc2 = new MusicController({
      tracks: { battle: ['missing-track-test.ogg'] },
      audioCtx: mockCtx,
      fetcher: async () => { fetches++; return { ok: false, status: 404 }; },
    });
    mc2.setState(MUSIC_STATES.BATTLE);
    await new Promise((r) => setTimeout(r, 10));
    mc2.setState(MUSIC_STATES.OFF);
    mc2.setState(MUSIC_STATES.BATTLE);
    await new Promise((r) => setTimeout(r, 10));
    expect(fetches).toBe(1);
    mc2.dispose();
  });
});

describe('Perf overlay, skirmish settings, corpse pooling & wall memo key', () => {
  test('perfOverlay computes ring-buffer FPS/simMs and stays headless-safe', () => {
    const ov = createPerfOverlay({ updateMs: 250 });
    expect(ov.isVisible()).toBe(false);
    ov.recordFrame(16.6, 2.5, { civUnits: [1, 2], civBuildings: [1], civGame: [1, 2, 3] }, 4, 0);
    ov.recordFrame(16.6, 3.5, { civUnits: [1, 2], civBuildings: [1], civGame: [1, 2, 3] }, 4, 100);
    const m = ov.getMetrics();
    expect(m.fps).toBe(60);
    expect(m.simMs).toBe(3);
    ov.toggle();
    expect(ov.isVisible()).toBe(true);
    ov.recordFrame(20, 4, { civUnits: [1, 2, 3], civBuildings: [1], civGame: [] }, 2, 300);
    expect(ov.getMetrics().units).toBe(3);
    ov.destroy();
  });

  test('skirmish preset accepts optional matchSettings overrides cleanly', () => {
    const norm = normalizeSkirmishSettings({ seed: 123, resourceMult: 2, popCap: 150, victoryMode: 'wonder' });
    expect(norm.seed).toBe(123);
    expect(norm.resourceMult).toBe(2);
    expect(norm.popCap).toBe(150);
    const state = { map: makeGrassMap(64, 64) };
    const r = applyCivSkirmishPreset(state, 'highland_crossroads', { seed: 99, popCap: 120, victoryMode: 'regicide' });
    expect(r.ok).toBe(true);
    expect(state.seed).toBe(99);
    expect(state.civRts.matchSettings.victoryMode).toBe('regicide');
    expect(state.civFactions[0].popCapOverride).toBe(120);
  });

  test('collectDetachedCorpses reuses pooled array/entries and adds naval sink tilt', () => {
    clearUnitCorpses();
    const state = { civUnits: [] };
    recordDeadUnitCorpse({ id: 101, typeId: 'spearman', x: 5, y: 5, factionId: 1 }, '#2563eb', 1, 1000, state);
    recordDeadUnitCorpse({ id: 102, typeId: 'galley', x: 8, y: 8, factionId: 1 }, '#2563eb', 1, 1000, state);

    const a = collectDetachedCorpses(state, 2000, 10);
    expect(a.length).toBe(2);
    expect(a[0].sinkTiltRad).toBe(0);
    expect(a[1].sinkTiltRad).toBeGreaterThan(0);
    expect(a[1].sinkOffset).toBeGreaterThan(0);
    a[0].sel.light = { test: true };

    const entry0Ref = a[0];
    const b = collectDetachedCorpses(state, 2200, 12);
    expect(b).toBe(a);
    expect(b[0]).toBe(entry0Ref);
    expect(b[0].sel.light).toBeUndefined();
    clearUnitCorpses();
  });

  test('palisadeWall tool builds plan cleanly with coordinate memo key', () => {
    const app = {
      game: {
        state: { civFactions: [{ id: 1, stockpile: { wood: 200 } }], civBuildings: [] },
        inBounds: () => true,
        civBuild: () => ({ ok: true }),
      },
      renderer: { overlay: {} },
      ui: {},
    };
    const tool = createPalisadeWallTool(app);
    tool.down({ x: 2, y: 2 });
    tool.move({ x: 5, y: 2 });
    const p1 = tool.plan();
    const p2 = tool.plan();
    expect(p1).toBe(p2);
    expect(p1.count).toBe(4);
  });
});

describe('Wave A/B regression tests (B3, B9, gateMode, memoization, terraform)', () => {
  test('civGathering commits uncommitted foundation on arrival and scales multi-builder rate by N^0.7', () => {
    const runBuild = (builderCount) => {
      const map = makeGrassMap(32, 32);
      const b = {
        id: 100,
        factionId: 1,
        typeId: 'mud_hut',
        x: 10,
        y: 10,
        w: 2,
        h: 2,
        hp: 30,
        maxHp: 200,
        completed: false,
        committed: false,
        buildCost: { wood: 100 },
        buildProgress: 0,
        buildWork: 100,
      };
      const units = [];
      for (let i = 0; i < builderCount; i++) {
        units.push({
          id: i + 1,
          factionId: 1,
          typeId: 'villager',
          role: 'civilian',
          x: 10.5 + i * 0.2,
          y: 10.5,
          hp: 40,
          maxHp: 40,
          action: 'walk',
          targetBuildingId: 100,
          playerOrdered: true,
        });
      }
      const state = {
        tick: 1,
        map,
        settings: { civRtsMode: true },
        civFactions: [{ id: 1, name: 'Blue', eraIndex: 0, stockpile: { wood: 0, food: 100 }, unlockedTechs: [], popCap: 10 }],
        civBuildings: [b],
        civUnits: units,
        civResources: [],
        civGame: [],
      };
      const verBefore = getCivPassabilityVersion(state);
      tickCivGathering(state);
      return { b, state, verBefore, verAfter: getCivPassabilityVersion(state) };
    };

    const one = runBuild(1);
    expect(one.b.committed).toBe(true);
    expect(one.verAfter).toBeGreaterThan(one.verBefore);
    expect(one.b.buildProgress).toBeGreaterThan(0);

    const two = runBuild(2);
    expect(two.b.committed).toBe(true);
    // 2 builders combined rate = 2^0.7 (~1.6245x of 1 builder), strictly less than 2x linear.
    expect(two.b.buildProgress).toBeCloseTo(one.b.buildProgress * Math.pow(2, 0.7), 5);
    expect(two.b.buildProgress).toBeLessThan(one.b.buildProgress * 2);

    // Once committed & progressed, cancelling refunds strictly less than 100%.
    const cancel = cancelCivBuilding(two.state, 100);
    expect(cancel.ok).toBe(true);
    expect(cancel.uncommitted).toBe(false);
    expect(cancel.refunded.wood).toBeLessThan(100);
  });

  test('cancelCivBuilding guards double-refund, paid:false free sites, and bumps passabilityVer', () => {
    const state = {
      civFactions: [{ id: 1, stockpile: { wood: 0 }, popCap: 0 }],
      civBuildings: [
        { id: 50, factionId: 1, typeId: 'mud_hut', x: 4, y: 4, w: 2, h: 2, hp: 50, maxHp: 200, completed: false, committed: false, buildCost: { wood: 80 }, buildProgress: 0, buildWork: 60 },
        { id: 51, factionId: 1, typeId: 'mud_hut', x: 8, y: 8, w: 2, h: 2, hp: 50, maxHp: 200, completed: false, committed: false, paid: false, buildProgress: 0, buildWork: 60 },
      ],
      civUnits: [
        { id: 9, factionId: 1, typeId: 'villager', action: 'walk', targetBuildingId: 50, gatherPath: [1, 2], waypoints: [3, 4] },
      ],
    };
    const ver0 = getCivPassabilityVersion(state);
    const ref50 = state.civBuildings[0];
    const r1 = cancelCivBuilding(state, 50);
    expect(r1.ok).toBe(true);
    expect(r1.refunded).toEqual({ wood: 80 });
    expect(getCivPassabilityVersion(state)).toBeGreaterThan(ver0);
    expect(state.civUnits[0].action).toBe('idle');
    expect(state.civUnits[0].gatherPath).toBeNull();
    expect(state.civUnits[0].waypoints).toBeNull();

    // Double-cancel guard (even if stale building ref were re-inserted).
    state.civBuildings.push(ref50);
    expect(cancelCivBuilding(state, 50).reason).toBe('already_cancelled');
    expect(state.civFactions[0].stockpile.wood).toBe(80);

    // Free/scenario-placed site (`paid: false`) never mints resources.
    const rFree = cancelCivBuilding(state, 51);
    expect(rFree.ok).toBe(true);
    expect(rFree.refunded).toEqual({});
    expect(state.civFactions[0].stockpile.wood).toBe(80);
  });

  test('setBuildingGateMode validates mode/owner/type and invalidates path cache', () => {
    const state = {
      civBuildings: [
        { id: 70, factionId: 1, typeId: 'palisade_gate', x: 5, y: 5, w: 3, h: 1, hp: 100, completed: true },
        { id: 71, factionId: 1, typeId: 'mud_hut', x: 1, y: 1, w: 2, h: 2, hp: 100, completed: true },
      ],
    };
    const ver0 = getCivPassabilityVersion(state);
    expect(setBuildingGateMode(state, 71, 'locked').reason).toBe('not_a_gate');
    expect(setBuildingGateMode(state, 70, 'locked', { factionId: 2 }).reason).toBe('not_owner');
    expect(setBuildingGateMode(state, 70, 'bogus').reason).toBe('invalid_mode');
    expect(setBuildingGateMode(state, 70, 'locked', { blockingUnits: true }).reason).toBe('blocked');
    const ok = setBuildingGateMode(state, 70, 'locked', { factionId: 1 });
    expect(ok).toEqual({ ok: true, buildingId: 70, mode: 'locked' });
    expect(getGateMode(state.civBuildings[0])).toBe('locked');
    expect(getCivPassabilityVersion(state)).toBeGreaterThan(ver0);
  });

  test('getFactionWonderBonuses memoizes result per unchanged wonder state and invalidates on change', () => {
    const state = {
      tick: 1,
      civFactions: [{ id: 1, name: 'Blue', wonderPoints: 0, stockpile: {} }],
      civBuildings: [
        { id: 1, factionId: 1, typeId: 'wonder_pyramids', completed: true, hp: 500, isWonder: true, wonderPoints: 2 },
      ],
      civUnits: [],
    };
    const b1 = getFactionWonderBonuses(state, 1);
    const b2 = getFactionWonderBonuses(state, 1);
    expect(b2).toBe(b1);
    expect(b1.foodGatherMult).toBe(1.2);
    expect(b1.wonderPoints).toBe(1);

    // Destroy wonder -> cache invalidates cleanly.
    state.civBuildings[0].hp = 0;
    const b3 = getFactionWonderBonuses(state, 1);
    expect(b3).not.toBe(b1);
    expect(b3.foodGatherMult).toBe(1.0);
    expect(b3.wonderPoints).toBe(0);
  });

  test('terraform clears map._hasWater when tile terrain changes', () => {
    const map = makeGrassMap(16, 16);
    Object.defineProperty(map, '_hasWater', { value: false, writable: true, configurable: true, enumerable: false });
    const state = {
      editor: true,
      map,
      towns: [],
      company: { cash: 100000 },
      settings: {},
    };
    const res = terraform({ state }, 'plant', { x0: 4, y0: 4, x1: 4, y1: 4 }, {});
    expect(res.ok).toBe(true);
    expect(map._hasWater).toBeUndefined();
  });
});
