// Protects duel seat ownership, forged/invalid order rejection, shared clock, pause, resume, snapshot and timeout rules.
// Covers duel.js, duelProtocol.js and rtsSelectTool.js.
import { test, expect } from 'bun:test';
import { createDuelHub, duelOrder } from '../server/duel.js';
import { createRtsSelectController } from '../js/ui/tools/rtsSelectTool.js';
import { DUEL_BATTLE, DUEL_GAME } from '../js/net/duelProtocol.js';
import { Game } from '../js/simulation/core/game.js';

function peer() {
  return { data: {}, send(text) { this.msg = JSON.parse(text); if (this.msg.type === 'seat') this.seat = this.msg; }, close() { this.closed = true; }, getBufferedAmount: () => 0 };
}

test('each seat selects only its own army; invalid targets and forged orders fail', () => {
  const game = Game.create(DUEL_GAME);
  game.civSpawnBattleLab(DUEL_BATTLE);
  const s = game.state;
  const a = s.civUnits[0], b = s.civUnits.at(-1);
  const red = createRtsSelectController({ game, renderer: { overlay: {}, pickTile: (x, y) => ({ x, y }) }, playerFactionId: 2 });
  red.selectUnits([a.id, b.id]);
  expect(red.selectedUnitIds).toEqual([b.id]);
  expect(red.setAttackMoveArmed()).toBe(true);
  red.handleTap({ x: 56, y: 56 });
  expect(b.action).toBe('walk');
  expect(a.action).toBe('idle');
  expect(duelOrder(game, 1, [a.id, b.id], { type: 'stop' })).toBe(false);
  expect(duelOrder(game, 2, [b.id], { type: 'attack', unitId: b.id })).toBe(false);
  expect(duelOrder(game, 2, [b.id], { type: 'move', x: 2000, y: 0 })).toBe(false);
  expect(duelOrder(game, 2, [b.id], { type: 'build' })).toBe(false);
  expect(duelOrder(game, 2, [b.id], { type: 'attack', unitId: a.id })).toBe(true);
});

test('two seats, shared clock, pause, authenticated resume, full snapshot and timeout', () => {
  const hub = createDuelHub(), a = peer(), b = peer(), c = peer();
  hub.message(a, { type: 'create' }, 0);
  const { code } = a.seat;
  expect(a.msg.phase).toBe('waiting');
  for (const ws of [b, c]) hub.message(ws, { type: 'join', code }, 0);
  expect(c.msg.type).toBe('error');
  hub.message(b, { type: 'ready' }, 0);
  expect(a.msg.phase).toBe('ready');
  hub.message(a, { type: 'ready' }, 0);
  expect(a.msg.phase).toBe('playing');
  for (let i = 1; i <= 204; i++) hub.tick(25 * i);
  expect(a.msg.units.every(u => u.action === 'idle')).toBe(true);
  const id = a.msg.units[0].id;
  const order = { type: 'order', ids: [id], order: { type: 'move', x: 54, y: 53 } };
  hub.message(b, order, 5100);
  expect(b.msg.type).toBe('rejected');
  hub.message(a, order, 5100);
  hub.tick(5125); hub.tick(5150);
  expect(a.msg.units[0].action).toBe('walk');
  expect(a.msg).toEqual(b.msg);
  hub.close(b, 5200);
  hub.tick(5300);
  expect(a.msg.phase).toBe('paused');
  hub.message(c, { type: 'resume', code, token: a.seat.token + 'x' }, 5400);
  expect(c.msg.type).toBe('error');
  hub.message(c, { type: 'resume', code, token: b.seat.token }, 5500);
  expect(c.seat.side).toBe(2);
  expect(c.msg.tick).toBe(206);
  expect(c.msg.phase).toBe('paused');
  hub.message(c, { type: 'presence', away: false }, 5510);
  expect(c.msg.phase).toBe('playing');
  expect(c.msg).toEqual(a.msg);
  hub.message(c, { type: 'presence', away: true }, 5550);
  expect(a.msg.phase).toBe('paused');
  hub.tick(66000);
  expect(a.closed).toBe(true);
});
