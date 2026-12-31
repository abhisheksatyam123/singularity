// Protects multiplayer order authorization (forged/dead/friendly/OOB rejection) and duel sync checksum stability across mirror differences.
// Covers duelProtocol.js, snapshot.js and snapshotWire.js.
import { describe, expect, test } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { createSnapshotApplier, createSnapshotPacker } from '../js/simworker/snapshot.js';
import { DUEL_BATTLE, DUEL_GAME, validateDuelOrder } from '../js/net/duelProtocol.js';
import { decodeSnapshot, encodeSnapshot } from '../js/net/snapshotWire.js';
import { createDuelPeer, duelSyncChecksum } from '../js/net/webrtcDuel.js';
import { stateChecksum } from '../js/simulation/core/save/stateChecksum.js';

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

describe('MP Audit: duelProtocol order authorization', () => {
  test('rejects forged cross-faction, dead, duplicate, friendly-fire, and OOB orders', () => {
    const game = Game.create(DUEL_GAME);
    game.civSpawnBattleLab(DUEL_BATTLE);
    const s = game.state;
    const blue = s.civUnits.find((u) => u.factionId === 1);
    const red = s.civUnits.find((u) => u.factionId === 2);

    // Cross-faction unit control rejected.
    expect(validateDuelOrder(s, 1, [red.id], { type: 'stop' })).toBeNull();
    expect(validateDuelOrder(s, 2, [blue.id], { type: 'move', x: 50, y: 50 })).toBeNull();

    // Duplicate IDs rejected.
    expect(validateDuelOrder(s, 1, [blue.id, blue.id], { type: 'stop' })).toBeNull();

    // Out-of-bounds coordinates rejected.
    expect(validateDuelOrder(s, 1, [blue.id], { type: 'move', x: -1, y: 5 })).toBeNull();
    expect(validateDuelOrder(s, 1, [blue.id], { type: 'attack_move', x: s.map.width, y: 5 })).toBeNull();

    // Friendly fire attack rejected; enemy target accepted.
    expect(validateDuelOrder(s, 1, [blue.id], { type: 'attack', unitId: blue.id })).toBeNull();
    expect(validateDuelOrder(s, 1, [blue.id], { type: 'attack', unitId: red.id })).toEqual({ type: 'attack', unitId: red.id });

    // Unknown order type rejected.
    expect(validateDuelOrder(s, 1, [blue.id], { type: 'civBuild' })).toBeNull();

    // Dead unit order rejected.
    const savedHp = blue.hp;
    blue.hp = 0;
    expect(validateDuelOrder(s, 1, [blue.id], { type: 'stop' })).toBeNull();
    blue.hp = savedHp;
  });
});

describe('MP Audit: duelSyncChecksum eliminates mirror false positives', () => {
  test('matches across host auth and guest mirror even when non-synced fields diverge', () => {
    const host = Game.create(DUEL_GAME);
    host.civSpawnBattleLab(DUEL_BATTLE);
    const guest = Game.create(DUEL_GAME);
    guest.civSpawnBattleLab(DUEL_BATTLE);

    const packer = createSnapshotPacker(host.state);
    const applier = createSnapshotApplier(guest.state);

    // Mutate non-synced fields on host only (simulating fallback authoritative host vs snapshot mirror).
    host.state.rngState = (host.state.rngState || 0) + 9999;
    host.state.civWarStats = { byFaction: { 1: { kills: 3, deaths: 1, damageDealt: 120, damageTaken: 45 } } };
    host.state.civBarterPrices = { food: 135, wood: 85, stone: 100, iron: 100, oil: 100, gold: 100 };
    host.state.civTreasures = [{ id: 1, x: 5, y: 6, taken: false, label: 'relic', resources: { gold: 50 } }];

    const blueIds = host.state.civUnits.filter((u) => u.factionId === 1).map((u) => u.id);
    host.civOrder(blueIds, { type: 'attack_move', x: 64, y: 56 });
    for (let i = 0; i < 6; i++) host.step();

    const { message } = packer.pack();
    const wire = decodeSnapshot(encodeSnapshot(message));
    applier.receive(wire);
    applier.commit();

    // Full stateChecksum() diverges (would false-positive on fallback host!),
    // while duelSyncChecksum() stays identical across host and guest mirror.
    expect(stateChecksum(host.state)).not.toBe(stateChecksum(guest.state));
    expect(duelSyncChecksum(host.state)).toBe(duelSyncChecksum(guest.state));

    // Real synced mutation (unit HP drift on guest) IS caught by duelSyncChecksum().
    guest.state.civUnits[0].hp -= 1;
    expect(duelSyncChecksum(host.state)).not.toBe(duelSyncChecksum(guest.state));
  });
});

describe('MP Audit: webrtcDuel checksum guards, counters & tick skew', () => {
  test('ignores invalid ticks/NaN checksums, tolerates tick skew, and tracks match/mismatch counters', async () => {
    const MockPC = makePairedMockPC();
    const desyncs = [];
    const hostPeer = createDuelPeer({ PeerConnection: MockPC });
    const guestPeer = createDuelPeer({ PeerConnection: MockPC, onDesync: (d) => desyncs.push(d) });

    const { code: offerCode } = await hostPeer.createOffer();
    const { code: answerCode } = await guestPeer.acceptOffer(offerCode);
    await hostPeer.acceptAnswer(answerCode);

    // Invalid tick / checksum values are rejected cleanly without polluting the ring.
    expect(hostPeer.recordChecksum(-5, 123)).toBe(false);
    expect(hostPeer.recordChecksum(1.5, 123)).toBe(false);
    expect(hostPeer.recordChecksum(10, NaN)).toBe(false);
    expect(hostPeer.checksumRingSize).toBe(0);

    // Tick skew: host sends tick 20 before guest records tick 20 -> no false alarm.
    hostPeer.sendChecksum(20, 0xaaaa1111);
    expect(guestPeer.desynced).toBe(false);
    expect(guestPeer.checksumMatches).toBe(0);
    expect(guestPeer.checksumMismatches).toBe(0);

    // Exact match updates counters and lastVerifiedTick.
    guestPeer.recordChecksum(30, 0xbbbb2222);
    hostPeer.sendChecksum(30, 0xbbbb2222);
    expect(guestPeer.checksumMatches).toBe(1);
    expect(guestPeer.checksumMismatches).toBe(0);
    expect(guestPeer.lastVerifiedTick).toBe(30);

    // Mismatch fires onDesync and increments mismatch counter.
    guestPeer.recordChecksum(40, 0xcccc3333);
    hostPeer.sendChecksum(40, 0xdddd4444);
    expect(guestPeer.desynced).toBe(true);
    expect(guestPeer.checksumMismatches).toBe(1);
    expect(desyncs).toEqual([{ tick: 40, localChecksum: 0xcccc3333, remoteChecksum: 0xdddd4444 }]);

    // Host receives guest checksum against earlier recorded tick (host ring coverage).
    hostPeer.recordChecksum(35, 0x99990000);
    guestPeer.sendChecksum(35, 0x99990000);
    expect(hostPeer.checksumMatches).toBe(1);
    expect(hostPeer.lastVerifiedTick).toBe(35);

    hostPeer.close();
    guestPeer.close();
  });
});
