/** One authoritative Stone Age battle per room. Clients never submit state or choose factions. */
import { randomInt, randomUUID } from 'node:crypto';
import { Game } from '../js/simulation/core/game.js';
import { DUEL_BATTLE, DUEL_GAME, DUEL_TPS, validateDuelOrder } from '../js/net/duelProtocol.js';

const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const GRACE = 60_000;
export function duelOrder(game, side, ids, order) {
  const cmd = validateDuelOrder(game.state, side, ids, order);
  return cmd ? game.civOrder(ids, cmd) > 0 : false;
}

function status(room) {
  if (room.game?.state.civRts.battleLab.endTick != null) return 'finished';
  if (room.players.some(p => !p.ws || p.away)) return 'paused';
  if (!room.players[1]) return 'waiting';
  return room.game ? 'playing' : 'ready';
}

function broadcast(room) {
  const phase = status(room);
  const msg = { type: 'state', phase, ready: room.players.map(p => p.ready) };
  if (room.game) {
    const s = room.game.state;
    // Complete frames: losing intermediate pictures never loses an order or a kill.
    Object.assign(msg, { tick: s.tick, lab: s.civRts.battleLab, units: s.civUnits,
      buildings: s.civBuildings, projectiles: s.civProjectiles, events: s.civFloatingEvents,
      effects: s.civRts.vfxEvents, sounds: s.civSfxQueue?.splice(0) });
  }
  const text = JSON.stringify(msg);
  for (const p of room.players) {
    if (p.ws && (phase !== 'playing' || p.ws.getBufferedAmount() < 65536)) p.ws.send(text, true);
  }
}

export function createDuelHub() {
  const rooms = new Map();
  function end(room, reason) {
    rooms.delete(room.code);
    for (const p of room.players) {
      if (!p.ws) continue;
      p.ws.data.player = null;
      p.ws.send(JSON.stringify({ type: 'ended', reason }));
      p.ws.close(1000);
    }
  }
  function enter(ws, msg, now) {
    const fail = reason => ws.send(JSON.stringify({ type: 'error', reason }));
    let room = rooms.get(msg.code);
    if (msg.type === 'create') {
      if (rooms.size >= 6) return fail('All rooms are busy. Try again later.');
      let code;
      do { code = Array.from({ length: 6 }, () => CODE[randomInt(CODE.length)]).join(''); } while (rooms.has(code));
      room = { code, players: [], created: now, game: null };
      rooms.set(code, room);
    } else if (!room) return fail('Room not found or expired. Check the code.');
    let p;
    if (msg.type === 'resume') {
      p = room.players.find(player => player.token === msg.token);
      if (!p) return fail('This seat is no longer available.');
      if (p.ws) {
        p.ws.data.player = null;
        p.ws.close(4001, 'Reconnected elsewhere');
      }
    } else {
      if (room.players.length >= 2) return fail('Both seats are taken.');
      p = { room, side: room.players.length + 1, token: randomUUID(), ready: false };
      room.players.push(p);
    }
    p.ws = ws;
    // On a reload the renderer may take a few seconds to become usable again.
    p.away = msg.type === 'resume';
    if (p.away) p.awaySince = now;
    p.lastSeen = now;
    ws.data.player = p;
    ws.send(JSON.stringify({ type: 'seat', side: p.side, code: room.code, token: p.token }));
    broadcast(room);
  }
  function message(ws, msg, now = Date.now()) {
    if (!msg || typeof msg !== 'object') return;
    const p = ws.data.player;
    if (!p) {
      if (['create', 'join', 'resume'].includes(msg.type)) enter(ws, msg, now);
      return;
    }
    const room = p.room;
    p.lastSeen = now;
    if (msg.type === 'leave') return end(room, 'Player left the room.');
    if (msg.type === 'presence') {
      if (p.away === !!msg.away) {
        if (status(room) !== 'playing') ws.send(JSON.stringify({ type: 'pong' }));
        return;
      }
      p.away = !!msg.away;
      if (p.away) p.awaySince = now;
      broadcast(room);
    } else if (msg.type === 'ready' && !room.game) {
      p.ready = true;
      if (room.players.length === 2 && room.players.every(q => q.ready)) {
        room.game = Game.create(DUEL_GAME);
        room.game.civSpawnBattleLab(DUEL_BATTLE);
      }
      broadcast(room);
    } else if (msg.type === 'order' && status(room) === 'playing') {
      if (!duelOrder(room.game, p.side, msg.ids, msg.order)) ws.send(JSON.stringify({ type: 'rejected' }));
    }
  }
  function close(ws, now = Date.now()) {
    const p = ws.data.player;
    if (!p) return;
    ws.data.player = null;
    p.ws = null;
    if (!p.away) p.awaySince = now;
    p.away = true;
    broadcast(p.room);
  }
  function tick(now = Date.now()) {
    for (const room of rooms.values()) {
      for (const p of room.players) {
        if (p.ws && !p.away && now - p.lastSeen > 8000) {
          const ws = p.ws;
          close(ws, now);
          ws.close();
        }
      }
      if (room.players.some(p => p.away && now - p.awaySince >= GRACE) || now - room.created >= 30 * 60_000) {
        end(room, 'Room expired. Create a new room to play again.');
        continue;
      }
      if (status(room) !== 'playing') continue;
      const g = room.game;
      g.step();
      if (g.state.tick % (DUEL_TPS / 20) === 0 || status(room) === 'finished') broadcast(room);
    }
  }
  return { message, close, tick };
}
