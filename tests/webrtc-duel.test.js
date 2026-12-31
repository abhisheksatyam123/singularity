// Protects binary snapshot wire chunking, signal code/URL round-tripping and mock WebRTC DataChannel order/snapshot exchange.
// Covers webrtcDuel.js, duelProtocol.js, snapshot.js and snapshotWire.js.
import { test, expect } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { createSnapshotApplier, createSnapshotPacker } from '../js/simworker/snapshot.js';
import { DUEL_BATTLE, DUEL_GAME, parseDuelRoomCode, validateDuelOrder } from '../js/net/duelProtocol.js';
import { createChunkAssembler, decodeSnapshot, encodeSnapshot, splitChunks } from '../js/net/snapshotWire.js';
import { createDuelPeer, packSignal, unpackSignal } from '../js/net/webrtcDuel.js';
import { createSignalHub } from '../server/signal.js';
import { createSimHost } from '../js/simworker/host.js';

test('binary snapshot wire codec + chunking keeps Guest mirror identical to Host through battle', () => {
  const host = Game.create(DUEL_GAME);
  host.civSpawnBattleLab(DUEL_BATTLE);
  const guest = Game.create(DUEL_GAME);
  guest.civSpawnBattleLab(DUEL_BATTLE);

  const packer = createSnapshotPacker(host.state);
  const applier = createSnapshotApplier(guest.state);
  const asm = createChunkAssembler();

  const blueIds = host.state.civUnits.filter((u) => u.factionId === 1).map((u) => u.id);
  const redIds = host.state.civUnits.filter((u) => u.factionId === 2).map((u) => u.id);
  host.civOrder(blueIds, validateDuelOrder(host.state, 1, blueIds, { type: 'attack_move', x: 64, y: 56 }));
  host.civOrder(redIds, validateDuelOrder(host.state, 2, redIds, { type: 'attack_move', x: 48, y: 56 }));

  let maxSteadyBytes = 0;
  for (let frame = 1; frame <= 100; frame++) {
    for (let t = 0; t < 2; t++) host.step();
    const { message } = packer.pack();
    const wire = encodeSnapshot(message);
    if (frame > 1 && wire.byteLength > maxSteadyBytes) maxSteadyBytes = wire.byteLength;
    // Force multi-chunk splitting with tiny 900-byte payload
    const chunks = splitChunks(wire, frame, 900);
    let assembled = null;
    for (const c of chunks) assembled = asm.push(c);
    expect(assembled).not.toBeNull();
    const decoded = decodeSnapshot(assembled);
    applier.receive(decoded);
    applier.commit();
  }

  expect(maxSteadyBytes).toBeLessThan(20000);
  expect(guest.state.tick).toBe(host.state.tick);
  expect(guest.state.civRts.battleLab.alive).toEqual(host.state.civRts.battleLab.alive);
  expect(guest.state.civUnits.length).toBe(host.state.civUnits.length);
  for (let i = 0; i < host.state.civUnits.length; i++) {
    const hu = host.state.civUnits[i], gu = guest.state.civUnits[i];
    expect(gu.id).toBe(hu.id);
    expect(gu.x).toBeCloseTo(hu.x, 6);
    expect(gu.y).toBeCloseTo(hu.y, 6);
    expect(gu.hp).toBe(hu.hp);
    expect(gu.action).toBe(hu.action);
  }
});

test('packSignal / unpackSignal round-trips compressed codes and invite URLs', async () => {
  const sdp = 'v=0\r\no=- 123456 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\na=candidate:1 1 udp 2122260223 192.168.1.14 54321 typ host\r\n';
  const offerCode = await packSignal('offer', sdp);
  expect(offerCode.startsWith('S1O-') || offerCode.startsWith('S0O-')).toBe(true);
  const fromUrl = await unpackSignal('https://192.168.1.14:8449/?duel&offer=' + offerCode);
  expect(fromUrl).toEqual({ type: 'offer', sdp });
  const ansCode = await packSignal('answer', sdp);
  expect(await unpackSignal(ansCode)).toEqual({ type: 'answer', sdp });
  await expect(unpackSignal('not-a-code')).rejects.toThrow();
});

test('createDuelPeer exchanges JSON orders and binary snapshots over mock WebRTC DataChannel', async () => {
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

  const hostGot = [], guestGot = [];
  let guestSnap = null;
  const hostPeer = createDuelPeer({ PeerConnection: MockPC, onJson: (m) => hostGot.push(m) });
  const guestPeer = createDuelPeer({ PeerConnection: MockPC, onJson: (m) => guestGot.push(m), onSnapshot: (m) => { guestSnap = m; } });

  const { code: offerCode } = await hostPeer.createOffer();
  const { code: answerCode } = await guestPeer.acceptOffer(offerCode);
  await hostPeer.acceptAnswer(answerCode);

  guestPeer.sendJson({ type: 'order', ids: [10], order: { type: 'stop' } });
  hostPeer.sendJson({ type: 'state', phase: 'playing', ready: [true, true] });
  expect(hostGot).toEqual([{ type: 'order', ids: [10], order: { type: 'stop' } }]);
  expect(guestGot).toEqual([{ type: 'state', phase: 'playing', ready: [true, true] }]);

  const g = Game.create(DUEL_GAME);
  g.civSpawnBattleLab(DUEL_BATTLE);
  const { message } = createSnapshotPacker(g.state).pack();
  hostPeer.sendSnapshot(message);
  expect(guestSnap.seq).toBe(1);
  expect(guestSnap.frame.units.n).toBe(20);
});

test('stateless signaling hub pairs one host and one guest then drops the room', () => {
  const hub = createSignalHub();
  const mk = () => ({ data: {}, msgs: [], send(t) { this.msgs.push(JSON.parse(t)); }, close() { this.closed = true; } });
  const h = mk(), g = mk(), extra = mk();
  hub.message(h, { type: 'create', offer: 'S1O-abc' }, 0);
  const code = h.msgs[0].code;
  expect(code).toMatch(/^[A-Z0-9]{4}$/);
  hub.message(g, { type: 'join', code }, 10);
  expect(g.msgs[0]).toEqual({ type: 'offer', code, offer: 'S1O-abc' });
  hub.message(extra, { type: 'join', code }, 15);
  expect(extra.msgs[0].type).toBe('error');
  hub.message(g, { type: 'answer', answer: 'S1A-xyz' }, 20);
  expect(h.msgs[1]).toEqual({ type: 'answer', answer: 'S1A-xyz' });
  expect(hub.size).toBe(0);
});

test('simworker host supports humanOnly battle and manual stepping without auto attack-move', () => {
  const posted = [];
  const host = createSimHost({ post: (m) => posted.push(m) });
  host.handle({ type: 'init', scenario: DUEL_GAME.scenario, seed: DUEL_GAME.seed, rivals: 0, battle: DUEL_BATTLE.id, swap: false, humanOnly: true, manual: true, epoch: 0 });
  const ready = posted.find((m) => m.type === 'ready');
  expect(ready.units).toBe(20);
  host.handle({ type: 'step', n: 220 });
  const dump = (() => { host.handle({ type: 'dump' }); return posted.at(-1).state; })();
  expect(dump.civUnits.every((u) => u.action === 'idle')).toBe(true);
});

test('parseDuelRoomCode accepts 4-6 char codes and short invite URLs', () => {
  expect(parseDuelRoomCode('ab3k')).toBe('AB3K');
  expect(parseDuelRoomCode('https://192.168.1.14:8449/?d=ab3k')).toBe('AB3K');
  expect(parseDuelRoomCode('https://192.168.1.14:8449/d/ab3k')).toBe('AB3K');
  expect(parseDuelRoomCode('https://192.168.1.14:8451/?duel=KS8XSS')).toBe('KS8XSS');
  expect(parseDuelRoomCode('/d/W9P2')).toBe('W9P2');
  expect(parseDuelRoomCode('S1O-abcdef')).toBeNull();
  expect(parseDuelRoomCode('')).toBeNull();
});
