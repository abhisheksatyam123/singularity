// Protects RoomHub scripted transcript parity, pure roomOrder rules and live two-client WebSocket error handling.
// Covers server/rooms.js, netClient.js and roomOrder.js.
import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { RoomHub } from '../server/rooms.js';
import { NetClient } from '../js/net/netClient.js';
import {
  MAX_CMD_LOG,
  MAX_PLAYERS_PER_ROOM,
  MAX_SNAPSHOT_LAG_TICKS,
  canJoinRoom,
  createRoomState,
  findReconnectSeat,
  getAssignments,
  handleRoomAction,
  joinRoom,
  leaveRoom,
  needsFreshSnapshot,
  sanitizeColour,
  sanitizeConfig,
  sanitizeName,
} from '../js/net/roomOrder.js';

function runScriptedTranscript() {
  let t = 10000;
  const hub = new RoomHub({ now: () => t, speedCooldownMs: 300 });
  const sent = [];
  const tokenIds = new Map();
  const codeIds = new Map();

  const normToken = (tok) => {
    if (!tok) return tok;
    if (!tokenIds.has(tok)) tokenIds.set(tok, '<TOK_' + (tokenIds.size + 1) + '>');
    return tokenIds.get(tok);
  };
  const normCode = (code) => {
    if (!code) return code;
    if (!codeIds.has(code)) codeIds.set(code, '<CODE_' + (codeIds.size + 1) + '>');
    return codeIds.get(code);
  };
  const normalize = (obj) => JSON.parse(JSON.stringify(obj, (k, v) => {
    if (k === 'reconnectToken' && typeof v === 'string') return normToken(v);
    if (k === 'code' && typeof v === 'string' && /^[A-Z0-9]{6}$/.test(v)) return normCode(v);
    return v;
  }));

  function makePeer(id) {
    let onMsg = null;
    let onClose = null;
    const p = {
      id,
      rawTokens: [],
      send(raw) {
        const msg = JSON.parse(raw);
        if (msg.reconnectToken) p.rawTokens.push(msg.reconnectToken);
        sent.push({ to: id, msg: normalize(msg) });
      },
      onMessage(fn) { onMsg = fn; },
      onClose(fn) { onClose = fn; },
      emit(msg) { onMsg?.(typeof msg === 'string' ? msg : JSON.stringify(msg)); },
      disconnect() { onClose?.(); },
    };
    hub.addPeer(p);
    return p;
  }

  const host = makePeer('p_host');
  const g1 = makePeer('p_g1');
  const g2 = makePeer('p_g2');

  // 1. Create room (competitive)
  t += 100;
  host.emit({ type: 'room_create', name: '  Alice  ', colour: '#112233', config: { playMode: 'competitive', seed: 42, mapSize: 160 } });
  const normRoomCode = sent.find((e) => e.to === 'p_host' && e.msg.type === 'room_joined').msg.code;
  const realCode = [...codeIds.entries()].find(([, v]) => v === normRoomCode)[0];
  const hostToken = host.rawTokens[0];

  // 2. Join & invalid join
  t += 50;
  g1.emit({ type: 'room_join', code: 'ZZZZZZ', name: 'Bad' });
  g1.emit({ type: 'room_join', code: realCode, name: 'Bob', colour: 'invalid-col' });
  g2.emit({ type: 'room_join', code: realCode, name: 'Spec' });

  // 3. Player update & command before start
  t += 50;
  g1.emit({ type: 'player_update', name: 'Bobby', colour: '#445566', ready: true });
  g1.emit({ type: 'cmd_submit', cmd: 'borrow', args: [100] });

  // 4. Room config auth & clamping
  t += 50;
  g1.emit({ type: 'room_config', config: { victoryMode: 'net_worth' } });
  host.emit({ type: 'room_config', config: { victoryMode: 'age6', victoryTarget: 99, mapSize: 999, startYear: 1975 } });

  // 5. Game start auth & missing snapshot & valid start
  t += 50;
  g1.emit({ type: 'game_start_snapshot', snapshot: { s: 0 }, tick: 0 });
  host.emit({ type: 'game_start_snapshot', tick: 0 });
  host.emit({
    type: 'game_start_snapshot',
    snapshot: { s: 1 },
    tick: 10,
    assignments: { p_host: null, p_g1: 2, p_g2: null },
  });

  // 6. Commands: valid host, valid guest1, invalid, unknown, host-only, wrong company, spectator
  t += 100;
  host.emit({ type: 'cmd_submit', cmd: 'borrow', args: [500] });
  g1.emit({ type: 'cmd_submit', cmd: 'borrow', args: [250], companyId: 2 });
  g1.emit({ type: 'cmd_submit', cmd: '' });
  g1.emit({ type: 'cmd_submit', cmd: 'not_a_cmd' });
  g1.emit({ type: 'cmd_submit', cmd: 'setSetting', args: ['x', 1] });
  host.emit({ type: 'cmd_submit', cmd: 'setSetting', args: ['x', 1] });
  g1.emit({ type: 'cmd_submit', cmd: 'borrow', args: [1], companyId: 99 });
  host.emit({ type: 'cmd_submit', cmd: 'borrow', args: [1], companyId: 2 });
  g2.emit({ type: 'cmd_submit', cmd: 'borrow', args: [1] });

  // 7. Speed changes: guest forbidden, host valid, invalid, cooldown, after cooldown
  t += 50;
  g1.emit({ type: 'speed_req', speed: 2 });
  host.emit({ type: 'speed_req', speed: 99 });
  host.emit({ type: 'speed_req', speed: 2 });
  t += 100;
  host.emit({ type: 'speed_req', speed: 4 });
  t += 250;
  host.emit({ type: 'speed_req', speed: 4 });

  // 8. tick_sync from host (advances tick) and guest (no advance, no speed)
  t += 50;
  host.emit({ type: 'tick_sync', tick: 120, checksum: 12345, seq: 3, speed: 2 });
  g1.emit({ type: 'tick_sync', tick: 999, checksum: 54321, seq: 3, speed: 8 });
  host.emit({ type: 'tick_sync', tick: 80, checksum: 11111 });

  // 9. Chat & map_ping
  t += 20;
  g1.emit({ type: 'chat_send', text: '   ' });
  g1.emit({ type: 'chat_send', text: ' hello world ' });
  g1.emit({ type: 'map_ping', x: 'bad', y: 1 });
  g1.emit({ type: 'map_ping', x: 10, y: 20, text: ' look here ' });

  // 10. Snapshot request (cached) + forceFresh + push auth + targeted push + broadcast push
  t += 20;
  g1.emit({ type: 'snapshot_req' });
  g1.emit({ type: 'snapshot_req', forceFresh: true });
  g1.emit({ type: 'snapshot_push', snapshot: { s: 2 }, seq: 3, tick: 120 });
  host.emit({ type: 'snapshot_push', seq: 3, tick: 120 });
  host.emit({ type: 'snapshot_push', targetPeerId: 'p_g1', snapshot: { s: 2 }, seq: 3, tick: 120 });
  host.emit({ type: 'snapshot_push', snapshot: { s: 3 }, seq: 3, tick: 130 });

  // 11. Late join while snapshot fresh
  const g3 = makePeer('p_g3');
  t += 20;
  g3.emit({ type: 'room_join', code: realCode, name: 'LateFresh' });

  // 12. Late join while snapshot stale (> MAX_SNAPSHOT_LAG_TICKS = 200)
  t += 20;
  host.emit({ type: 'tick_sync', tick: 500, checksum: 77777 });
  const g4 = makePeer('p_g4');
  g4.emit({ type: 'room_join', code: realCode, name: 'LateStale' });

  // 13. Log overflow past MAX_CMD_LOG (5000)
  const preOverflowIdx = sent.length;
  for (let i = 0; i < 5005; i++) {
    host.emit({ type: 'cmd_submit', cmd: 'borrow', args: [i] });
  }
  const overflowSlice = sent.slice(preOverflowIdx);
  const overflowSummary = {
    count: overflowSlice.length,
    first: overflowSlice[0],
    last: overflowSlice[overflowSlice.length - 1],
  };
  sent.length = preOverflowIdx;
  sent.push({ to: '__summary__', msg: overflowSummary });

  // snapshot_req after rollover: oldestSeq > snapshotSeq + 1 => asks host for fresh snapshot
  g1.emit({ type: 'snapshot_req' });

  // 14. Host disconnects unexpectedly (competitive preserves seat, host migrates to g1)
  t += 50;
  host.disconnect();

  // 15. Original host reconnects with reconnectToken on a new peerId
  t += 50;
  const host2 = makePeer('p_host_rejoin');
  host2.emit({ type: 'room_join', code: realCode, reconnectToken: hostToken, name: 'Alice2' });

  // 16. Fill remaining seats to MAX_PLAYERS (8) and verify ROOM_FULL
  for (let i = 5; i <= 8; i++) {
    makePeer('p_g' + i).emit({ type: 'room_join', code: realCode, name: 'P' + i });
  }
  makePeer('p_extra').emit({ type: 'room_join', code: realCode, name: 'TooMany' });

  // 17. Co-op room checks (shared company null, wrong company rejected)
  const coopHost = makePeer('c_host');
  const coopGuest = makePeer('c_guest');
  t += 100;
  coopHost.emit({ type: 'room_create', name: 'CoopHost', config: { playMode: 'coop' } });
  const normCoopCode = sent.filter((e) => e.to === 'c_host' && e.msg.type === 'room_joined')[0].msg.code;
  const realCoopCode = [...codeIds.entries()].find(([, v]) => v === normCoopCode)[0];
  coopGuest.emit({ type: 'room_join', code: realCoopCode, name: 'CoopGuest' });
  coopHost.emit({ type: 'game_start_snapshot', snapshot: { c: 1 }, tick: 0 });
  coopGuest.emit({ type: 'cmd_submit', cmd: 'borrow', args: [10] });
  coopGuest.emit({ type: 'cmd_submit', cmd: 'borrow', args: [10], companyId: 2 });

  // 18. Explicit leave deletes empty room
  coopHost.emit({ type: 'room_leave' });
  coopGuest.emit({ type: 'room_leave' });

  return {
    sent,
    summary: normalize(hub.getRoomSummary(realCode)),
    coopSummary: hub.getRoomSummary(realCoopCode),
  };
}

describe('RoomHub scripted transcript parity', () => {
  test('matches baseline transcript recorded before roomOrder extraction', () => {
    const actual = runScriptedTranscript();
    expect(actual.sent.length).toBe(149);
    expect(actual.summary.playerCount).toBe(MAX_PLAYERS_PER_ROOM);
    expect(actual.coopSummary).toBeNull();
    const errCodes = actual.sent.filter((e) => e.msg?.type === 'error').map((e) => e.msg.code);
    expect(errCodes).toEqual([
      'ROOM_NOT_FOUND',
      'GAME_NOT_STARTED',
      'NOT_HOST',
      'NOT_HOST',
      'MISSING_SNAPSHOT',
      'INVALID_CMD',
      'UNKNOWN_CMD',
      'HOST_ONLY_CMD',
      'UNAUTHORIZED_COMPANY',
      'UNAUTHORIZED_COMPANY',
      'SPECTATOR_CANNOT_ACT',
      'HOST_ONLY_SPEED',
      'INVALID_SPEED',
      'SPEED_COOLDOWN',
      'INVALID_MAP_PING',
      'NOT_HOST',
      'MISSING_SNAPSHOT',
      'ROOM_FULL',
      'ROOM_FULL',
      'UNAUTHORIZED_COMPANY',
    ]);
    // Recorded with server/rooms.js of 9581274e, before the rules moved to roomOrder.js. Change it only with the protocol.
    expect(createHash('sha256').update(JSON.stringify(actual)).digest('hex')).toBe('7844e864c95180291de6a252241a87bbfdfae81b9c7543858166dfdbdd9b00ae');
  });
});

describe('roomOrder.js pure rules (no server, no sockets)', () => {
  test('sanitizers clamp names, colours, and config predictably', () => {
    expect(sanitizeName('   ')).toBe('Player');
    expect(sanitizeName('  Commander  ', 'Host')).toBe('Commander');
    expect(sanitizeColour('nope', 1)).toBe('#d9482b');
    expect(sanitizeColour('#abcdef', 0)).toBe('#abcdef');
    const cfg = sanitizeConfig({ playMode: 'competitive', victoryTarget: 10, mapSize: 9999, startYear: 1200 });
    expect(cfg.playMode).toBe('competitive');
    expect(cfg.hostOnlySpeed).toBe(true);
    expect(cfg.victoryTarget).toBe(100_000);
    expect(cfg.mapSize).toBe(112);
    expect(cfg.startYear).toBe(1950);
  });

  test('create, join, start, command ordering, spectator, log rollover, snapshot, leave, reconnect', () => {
    const created = createRoomState({
      code: 'ABC234',
      hostId: 'h1',
      name: 'Host',
      config: { playMode: 'competitive', seed: 7 },
      reconnectToken: 'tok_h1',
      now: 1000,
    });
    const room = created.room;
    expect(created.messages.map((m) => [m.to, m.payload.type])).toEqual([
      ['h1', 'room_joined'],
      ['all', 'lobby_state'],
    ]);

    expect(canJoinRoom(room, 'g1', null)).toBe(true);
    const j1 = joinRoom(room, { peerId: 'g1', name: 'Guest', newToken: 'tok_g1', now: 1010 });
    const j2 = joinRoom(room, { peerId: 'sp', name: 'Spec', newToken: 'tok_sp', now: 1020 });
    expect(j1.ok).toBe(true);
    expect(j2.ok).toBe(true);

    const started = handleRoomAction(room, 'h1', {
      type: 'game_start_snapshot',
      snapshot: { v: 1 },
      tick: 5,
      assignments: { h1: null, g1: 2, sp: null },
    }, { now: 1050 });
    expect(started.messages[0].to).toBe('all');
    expect(started.messages[0].payload.type).toBe('game_started');
    expect(getAssignments(room)).toEqual({ h1: null, g1: 2, sp: null });

    // Spectator blocked, guest wrong company blocked, valid guest command stamped with seq/execTick.
    const spCmd = handleRoomAction(room, 'sp', { type: 'cmd_submit', cmd: 'borrow', args: [1] }, { now: 1100 });
    expect(spCmd.messages[0].payload.code).toBe('SPECTATOR_CANNOT_ACT');

    const badCo = handleRoomAction(room, 'g1', { type: 'cmd_submit', cmd: 'borrow', args: [1], companyId: 5 }, { now: 1100 });
    expect(badCo.messages[0].payload.code).toBe('UNAUTHORIZED_COMPANY');

    const okCmd = handleRoomAction(room, 'g1', { type: 'cmd_submit', cmd: 'borrow', args: [123], companyId: 2 }, { now: 1100 });
    expect(okCmd.messages[0]).toEqual({
      to: 'all',
      payload: {
        type: 'cmd_exec',
        seq: 1,
        execTick: 23, // 5 + floor((50/1000)*40*1)=2 => 7 + leadTicks(16) = 23
        peerId: 'g1',
        companyId: 2,
        cmd: 'borrow',
        args: [123],
      },
    });

    // tick_sync excludes sender and advances host tick.
    const ts = handleRoomAction(room, 'h1', { type: 'tick_sync', tick: 100, checksum: 42, speed: 2 }, { now: 1200 });
    expect(ts.messages[0].to).toBe('others');
    expect(ts.messages[0].exclude).toBe('h1');
    expect(ts.messages[0].payload.speed).toBe(2);
    expect(room.authoritativeTick).toBe(100);

    // speed_req respects cooldown and returns speedReqAt.
    const sp1 = handleRoomAction(room, 'h1', { type: 'speed_req', speed: 1 }, { now: 1500, speedCooldownMs: 300, lastSpeedReqAt: -Infinity });
    expect(sp1.speedReqAt).toBe(1500);
    const sp2 = handleRoomAction(room, 'h1', { type: 'speed_req', speed: 3 }, { now: 1600, speedCooldownMs: 300, lastSpeedReqAt: sp1.speedReqAt });
    expect(sp2.messages[0].payload.code).toBe('SPEED_COOLDOWN');
    expect(sp2.speedReqAt).toBeUndefined();

    // Snapshot lag & rollover detection.
    room.authoritativeTick = 100 + MAX_SNAPSHOT_LAG_TICKS + 1;
    expect(needsFreshSnapshot(room)).toBe(true);
    const req = handleRoomAction(room, 'g1', { type: 'snapshot_req' }, { now: 1700, hostConnected: true });
    expect(req.messages[0]).toEqual({ to: 'h1', payload: { type: 'snapshot_req', targetPeerId: 'g1' } });

    const push = handleRoomAction(room, 'h1', { type: 'snapshot_push', snapshot: { v: 2 }, seq: 1, tick: 301 }, { now: 1750 });
    expect(push.messages[0].to).toBe('others');
    expect(push.messages[0].exclude).toBe('h1');
    expect(needsFreshSnapshot(room)).toBe(false);

    for (let i = 0; i < MAX_CMD_LOG + 2; i++) {
      handleRoomAction(room, 'h1', { type: 'cmd_submit', cmd: 'borrow', args: [i] }, { now: 1800 });
    }
    expect(room.cmdLog.length).toBe(MAX_CMD_LOG);
    expect(needsFreshSnapshot(room)).toBe(true);

    // Unexpected disconnect preserves competitive seat and migrates host.
    const left = leaveRoom(room, 'g1', { explicit: false, now: 1900 });
    expect(left.empty).toBe(false);
    expect(room.players.get('g1').connected).toBe(false);
    expect(findReconnectSeat(room, 'tok_g1')?.oldPeerId).toBe('g1');

    const hostLeft = leaveRoom(room, 'h1', { explicit: false, now: 1910 });
    expect(hostLeft.empty).toBe(false);
    expect(room.hostId).toBe('sp');

    // Reconnect reclaims seat onto new peerId.
    const rej = joinRoom(room, { peerId: 'g1_new', reconnectToken: 'tok_g1', now: 1920, hostConnected: true });
    expect(rej.ok).toBe(true);
    expect(room.players.has('g1')).toBe(false);
    expect(room.players.get('g1_new').companyId).toBe(2);
    expect(room.players.get('g1_new').connected).toBe(true);
  });
});

describe('Live two-client WebSocket session against RoomHub', () => {
  test('two NetClients create, join, start, exchange ordered cmd_exec & tick_sync', async () => {
    const hub = new RoomHub();
    const server = Bun.serve({
      port: 0,
      fetch(req, srv) {
        const url = new URL(req.url);
        if (url.pathname === '/ws' && srv.upgrade(req, { data: { peer: null } })) return;
        return new Response('not found', { status: 404 });
      },
      websocket: {
        open(ws) {
          let onMsg = null;
          let onClose = null;
          const peer = {
            id: 'ws_' + Math.random().toString(36).slice(2, 10),
            send(data) { ws.send(data); },
            onMessage(fn) { onMsg = fn; },
            onClose(fn) { onClose = fn; },
            _emitMsg(msg) { onMsg?.(msg); },
            _emitClose() { onClose?.(); },
          };
          ws.data.peer = peer;
          hub.addPeer(peer);
        },
        message(ws, msg) { ws.data.peer?._emitMsg(typeof msg === 'string' ? msg : msg.toString()); },
        close(ws) { ws.data.peer?._emitClose(); },
      },
    });

    const host = new NetClient();
    const guest = new NetClient();
    const waitEvent = (client, type) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout waiting for ' + type)), 3000);
      const unsub = client.on(type, (msg) => {
        clearTimeout(timer);
        unsub();
        resolve(msg);
      });
    });

    try {
      const wsUrl = 'ws://127.0.0.1:' + server.port + '/ws';
      await Promise.all([host.connect(wsUrl), guest.connect(wsUrl)]);

      const createdP = waitEvent(host, 'room_joined');
      expect(host.createRoom({ name: 'Host', playMode: 'competitive' })).toBe(true);
      const created = await createdP;

      const joinedP = waitEvent(guest, 'room_joined');
      expect(guest.joinRoom(created.code, { name: 'Guest' })).toBe(true);
      const joined = await joinedP;

      const hostStartP = waitEvent(host, 'game_started');
      const guestStartP = waitEvent(guest, 'game_started');
      expect(host.startGame({ seed: 1 }, { [created.peerId]: null, [joined.peerId]: 2 }, 0)).toBe(true);
      await Promise.all([hostStartP, guestStartP]);

      const hostCmdP = waitEvent(host, 'cmd_exec');
      const guestCmdP = waitEvent(guest, 'cmd_exec');
      expect(guest.submitCommand('borrow', [200], 2)).toBe(true);
      const [hc, gc] = await Promise.all([hostCmdP, guestCmdP]);
      expect(hc).toEqual(gc);
      expect(hc.seq).toBe(1);
      expect(hc.companyId).toBe(2);

      const guestSyncP = waitEvent(guest, 'tick_sync');
      expect(host.sendTickSync({ tick: 40, checksum: 999, seq: 1, speed: 1 })).toBe(true);
      const sync = await guestSyncP;
      expect(sync.tick).toBe(40);
      expect(sync.checksum).toBe(999);
      expect(sync.isHost).toBe(true);
    } finally {
      host.disconnect();
      guest.disconnect();
      server.stop(true);
    }
  });
});

test('numbers in messages may be anything: an error for the sender, never an exception', () => {
  const { room } = createRoomState({ code: 'ABCDEF', hostId: 'h', name: 'H', config: { playMode: 'coop' }, reconnectToken: null, now: 0 });
  const odd = JSON.parse('{"toString":1}');
  for (const msg of [{ type: 'map_ping', x: odd, y: 1 }, { type: 'speed_req', speed: odd }]) {
    expect(handleRoomAction(room, 'h', msg, { now: 1 }).messages[0].payload.type).toBe('error');
  }
});
