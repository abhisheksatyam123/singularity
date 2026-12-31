// Protects civ music bridge transitions, ambience music hook and replay parsing/checksum verification including the tools/sim/replay.mjs CLI.
// Covers music bridge, CivAmbienceController and replayRecorder.js.
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createCivMusicBridge, MUSIC_STATES } from '../js/audio/music.js';
import { CivAmbienceController } from '../js/audio/civAmbience.js';
import {
  attachReplayRecorder,
  createReplayRecorder,
  detachReplayRecorder,
  getActiveReplayRecorder,
  parseReplay,
  recordReplayChecksum,
  recordReplayCommand,
  serializeReplay,
  verifyReplayChecksums,
} from '../js/simulation/core/save/replayRecorder.js';
import { updateCivLos } from '../js/simulation/civ/world/civLos.js';
import {
  getLosSyncStats,
  resetLosSyncStats,
  syncTerrainLosFromState,
} from '../js/gpu2d/terrainGpu.js';
import { SpriteAtlas } from '../js/gpu2d/spriteAtlas.js';
import { createDuelPeer, MAX_CHECKSUM_RING } from '../js/net/webrtcDuel.js';

function makeMap(width, height) {
  return {
    width,
    height,
    tiles: Array.from({ length: height }, () => Array.from({ length: width }, () => ({ terrain: 'grass' }))),
  };
}

describe('Audio: createCivMusicBridge & CivAmbienceController music hook', () => {
  test('lazy-initializes safely in headless env and transitions PEACE -> BATTLE', () => {
    const bridge = createCivMusicBridge({
      detectorOpts: { recordLength: 4, damageRateThreshold: 5, battleThreshold: 2, peaceThreshold: 1 },
    });
    expect(bridge.initialized).toBe(false);
    expect(bridge.getState()).toBe(MUSIC_STATES.OFF);

    // Muted / paused updates remain safe no-ops and do not initialize Web Audio.
    expect(bridge.update({}, { muted: true, nowMs: 1000 })).toBe(MUSIC_STATES.OFF);
    expect(bridge.initialized).toBe(false);
    expect(bridge.update({}, { paused: true, nowMs: 2000 })).toBe(MUSIC_STATES.OFF);
    expect(bridge.initialized).toBe(false);

    // Active updates lazy-init without throwing in Node/Bun headless context.
    const state = { _civAttackAlerts: { seq: 0 } };
    expect(bridge.update(state, 1000)).toBe(MUSIC_STATES.PEACE);
    expect(bridge.initialized).toBe(true);

    // Repeated combat alerts / damage deltas cross hysteresis threshold into BATTLE.
    state._civAttackAlerts.seq = 3;
    bridge.update(state, { nowMs: 2000, damageDelta: 50 });
    expect(bridge.getState()).toBe(MUSIC_STATES.PEACE);
    state._civAttackAlerts.seq = 6;
    bridge.update(state, { nowMs: 3000, damageDelta: 50 });
    expect(bridge.getState()).toBe(MUSIC_STATES.BATTLE);

    bridge.silence();
    bridge.dispose();
    expect(bridge.initialized).toBe(false);
  });

  test('CivAmbienceController.updateMusic ticks bridge without affecting ambience', () => {
    const amb = new CivAmbienceController();
    const state = { _civAttackAlerts: { count: 0 }, map: makeMap(8, 8), civUnits: [], civBuildings: [] };
    expect(amb.updateMusic(state, 1000)).toBe(MUSIC_STATES.PEACE);
    expect(amb.getMusicBridge()).not.toBeNull();
    // Safe update pass with muted=true silences without throwing.
    amb.update({ state, camera: { x: 0, y: 0, zoom: 1, viewW: 640, viewH: 480 }, muted: true, nowMs: 1500 });
    amb.silence();
  });
});

describe('Replay: active attach API, parseReplay, verifyReplayChecksums & CLI', () => {
  test('attach/get/detach active recorder works cleanly', () => {
    detachReplayRecorder();
    expect(getActiveReplayRecorder()).toBeNull();

    const rec = createReplayRecorder({ seed: 42 });
    expect(attachReplayRecorder(rec)).toBe(rec);
    expect(getActiveReplayRecorder()).toBe(rec);

    expect(detachReplayRecorder()).toBe(rec);
    expect(getActiveReplayRecorder()).toBeNull();

    // Invalid value clears without throwing.
    attachReplayRecorder(rec);
    expect(attachReplayRecorder({})).toBeNull();
    expect(getActiveReplayRecorder()).toBeNull();
  });

  test('serializeReplay / parseReplay / verifyReplayChecksums handle match & mismatch', () => {
    const rec = createReplayRecorder({ seed: 1337, map: { width: 32, height: 32, presetId: 'valley' } });
    recordReplayCommand(rec, 10, 1, 'move', { x: 4, y: 5 });
    recordReplayCommand(rec, 25, 2, 'train', { typeId: 'spearman' });
    recordReplayChecksum(rec, 10, 0x12345678);
    recordReplayChecksum(rec, 25, -1); // normalized to 0xffffffff

    const parsed = parseReplay(serializeReplay(rec));
    expect(parsed.header.seed).toBe(1337);
    expect(parsed.commands.length).toBe(2);

    const okRes = verifyReplayChecksums(parsed, new Map([[10, 0x12345678], [25, 0xffffffff]]));
    expect(okRes).toEqual({ ok: true, checked: 2, matched: 2, missing: 0, mismatches: [] });

    const badRes = verifyReplayChecksums(parsed, { 10: 0xdeadbeef });
    expect(badRes.ok).toBe(false);
    expect(badRes.checked).toBe(1);
    expect(badRes.matched).toBe(0);
    expect(badRes.missing).toBe(1);
    expect(badRes.mismatches).toEqual([{ tick: 10, recorded: 0x12345678, expected: 0xdeadbeef }]);
  });

  test('tools/sim/replay.mjs CLI inspects valid replay, verifies checksums, and exits non-zero on failure', () => {
    const dir = mkdtempSync(join(tmpdir(), 'singularity-replay-'));
    try {
      const rec = createReplayRecorder({ seed: 99, map: { width: 16, height: 16, presetId: 'arena' } });
      recordReplayCommand(rec, 2, 1, 'move', { x: 1, y: 2 });
      recordReplayCommand(rec, 8, 2, 'stop', null);
      recordReplayChecksum(rec, 8, 0xabc12345);
      const validFile = join(dir, 'valid.json');
      const expectedOkFile = join(dir, 'expected-ok.json');
      const expectedBadFile = join(dir, 'expected-bad.json');
      const invalidFile = join(dir, 'invalid.json');
      writeFileSync(validFile, serializeReplay(rec));
      writeFileSync(expectedOkFile, JSON.stringify({ 8: 0xabc12345 }));
      writeFileSync(expectedBadFile, JSON.stringify({ 8: 0x00000001 }));
      writeFileSync(invalidFile, '{"header":{}}');

      const bunBin = process.execPath;
      const runOk = spawnSync(bunBin, ['tools/sim/replay.mjs', validFile, '--verify', '--expected', expectedOkFile], {
        encoding: 'utf8',
      });
      expect(runOk.status).toBe(0);
      expect(runOk.stdout).toContain('seed:      99');
      expect(runOk.stdout).toContain('commands:  2');
      expect(runOk.stdout).toContain('tick span: 2 -> 8');
      expect(runOk.stdout).toContain('verify:    OK');

      const runMismatch = spawnSync(bunBin, ['tools/sim/replay.mjs', validFile, '--verify', '--expected', expectedBadFile], {
        encoding: 'utf8',
      });
      expect(runMismatch.status).not.toBe(0);
      expect(runMismatch.stderr).toContain('mismatch');

      const runBad = spawnSync(bunBin, ['tools/sim/replay.mjs', invalidFile], { encoding: 'utf8' });
      expect(runBad.status).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('GPU LOS: fog-off no-op & getLosSyncStats()', () => {
  test('skips upload when fogOfWar is off and tracks syncCalls / dirtyRectsUploaded / lastTick', () => {
    resetLosSyncStats();
    let enabled = null;
    let uploads = 0;
    const fakePass = {
      losEnabled: false,
      losW: 0,
      losH: 0,
      setLosEnabled(v) { enabled = v; this.losEnabled = v; },
      syncLos(_bytes, w, h) {
        uploads++;
        this.losW = w;
        this.losH = h;
        this.losEnabled = true;
        return true;
      },
    };

    const stateOff = { tick: 12, settings: { fogOfWar: false }, map: makeMap(16, 16), civUnits: [], civBuildings: [] };
    expect(syncTerrainLosFromState(fakePass, stateOff)).toBe(false);
    expect(enabled).toBe(false);
    expect(uploads).toBe(0);
    expect(getLosSyncStats()).toEqual({ syncCalls: 0, dirtyRectsUploaded: 0, lastTick: null });

    const stateOn = {
      tick: 37,
      settings: { fogOfWar: true },
      map: makeMap(16, 16),
      civUnits: [{ id: 1, factionId: 1, typeId: 'scout', x: 3, y: 3, hp: 50, visionRadius: 3 }],
      civBuildings: [],
    };
    updateCivLos(stateOn, { force: true });
    // _civLos must remain non-enumerable.
    expect(Object.keys(stateOn)).not.toContain('_civLos');
    expect(stateOn._civLos).toBeDefined();

    expect(syncTerrainLosFromState(fakePass, stateOn)).toBe(true);
    const stats = getLosSyncStats();
    expect(stats.syncCalls).toBe(1);
    expect(stats.dirtyRectsUploaded).toBeGreaterThanOrEqual(1);
    expect(stats.lastTick).toBe(37);

    // Clean subsequent call performs no extra upload.
    expect(syncTerrainLosFromState(fakePass, stateOn)).toBe(false);
    expect(getLosSyncStats().syncCalls).toBe(1);
  });
});

describe('SpriteAtlas: pressure telemetry via getAtlasStats()', () => {
  test('tracks utilization, highWatermark, and LRU evictions accurately', () => {
    const backend = {
      createAtlasTexture: () => ({ id: 1 }),
      uploadSubTexture: () => {},
      destroyTexture: () => {},
    };
    const atlas = new SpriteAtlas(backend, { atlasSize: 128, cellSize: 64 }); // 2x2 = 4 slots
    expect(atlas.getAtlasStats()).toEqual({
      usedSlots: 0,
      freeSlots: 4,
      maxSlots: 4,
      utilization: 0,
      evictions: 0,
      highWatermark: 0,
      atlasSize: 128,
      cellSize: 64,
    });

    const mkSprite = (n) => ({ width: 32, height: 32, id: n });
    for (let i = 0; i < 4; i++) {
      atlas.beginFrame();
      atlas.acquire('s' + i, mkSprite(i));
    }
    expect(atlas.getAtlasStats()).toEqual({
      usedSlots: 4,
      freeSlots: 0,
      maxSlots: 4,
      utilization: 1,
      evictions: 0,
      highWatermark: 4,
      atlasSize: 128,
      cellSize: 64,
    });

    // 5th distinct sprite forces LRU eviction of s0.
    atlas.beginFrame();
    atlas.acquire('s4', mkSprite(4));
    expect(atlas.getAtlasStats().evictions).toBe(1);
    expect(atlas.getAtlasStats().usedSlots).toBe(4);
    expect(atlas.getAtlasStats().highWatermark).toBe(4);

    // clear() frees slots while preserving cumulative pressure counters.
    atlas.clear();
    expect(atlas.getAtlasStats()).toEqual({
      usedSlots: 0,
      freeSlots: 4,
      maxSlots: 4,
      utilization: 0,
      evictions: 1,
      highWatermark: 4,
      atlasSize: 128,
      cellSize: 64,
    });
  });
});

describe('WebRTC duel: bounded checksum ring & onDesync detection', () => {
  function makePairedMockPC() {
    const channels = [];
    class MockPC {
      constructor() { this.iceGatheringState = 'complete'; this.connectionState = 'connected'; }
      addEventListener() {}
      removeEventListener() {}
      createDataChannel(label) {
        const ch = { label, readyState: 'open', send: (d) => ch.peer?.onmessage?.({ data: d }), close() { this.readyState = 'closed'; } };
        channels.push(ch);
        return ch;
      }
      async createOffer() { return { type: 'offer', sdp: 'v=0\r\no=host\r\n' }; }
      async createAnswer() { return { type: 'answer', sdp: 'v=0\r\no=guest\r\n' }; }
      async setLocalDescription(d) { this.localDescription = d; }
      async setRemoteDescription(d) {
        this.remoteDescription = d;
        if (d.type === 'offer' && channels[0]) {
          const remote = { readyState: 'open', send: (x) => channels[0].onmessage?.({ data: x }), close() { this.readyState = 'closed'; } };
          channels[0].peer = remote;
          this.ondatachannel?.({ channel: remote });
        }
      }
      close() {}
    }
    return MockPC;
  }

  test('matching checksums pass silently, mismatch triggers onDesync, ring stays bounded', async () => {
    const MockPC = makePairedMockPC();
    const hostDesyncs = [];
    const guestDesyncs = [];
    const hostPeer = createDuelPeer({ PeerConnection: MockPC, onDesync: (d) => hostDesyncs.push(d) });
    const guestPeer = createDuelPeer({ PeerConnection: MockPC, onDesync: (d) => guestDesyncs.push(d) });

    const { code: offerCode } = await hostPeer.createOffer();
    const { code: answerCode } = await guestPeer.acceptOffer(offerCode);
    await hostPeer.acceptAnswer(answerCode);

    // Matching checksum at tick 100.
    guestPeer.recordChecksum(100, 0xabcdef01);
    hostPeer.sendChecksum(100, 0xabcdef01);
    expect(guestDesyncs.length).toBe(0);
    expect(guestPeer.desynced).toBe(false);

    // Unknown tick on peer does not false-alarm.
    hostPeer.sendChecksum(105, 0x11111111);
    expect(guestDesyncs.length).toBe(0);

    // Mismatch at tick 120 fires onDesync with local/remote checksums.
    guestPeer.recordChecksum(120, 0x22222222);
    hostPeer.sendChecksum(120, 0x33333333);
    expect(guestPeer.desynced).toBe(true);
    expect(guestDesyncs).toEqual([{ tick: 120, localChecksum: 0x22222222, remoteChecksum: 0x33333333 }]);
    expect(hostDesyncs.length).toBe(0);

    // Ring stays bounded to MAX_CHECKSUM_RING.
    for (let t = 0; t < MAX_CHECKSUM_RING + 20; t++) {
      hostPeer.recordChecksum(t, t + 1);
    }
    expect(hostPeer.checksumRingSize).toBe(MAX_CHECKSUM_RING);

    hostPeer.close();
    guestPeer.close();
    expect(hostPeer.checksumRingSize).toBe(0);
  });
});
