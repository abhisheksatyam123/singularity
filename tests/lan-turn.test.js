/** Two to eight browsers in one LAN match, over connections in memory with delays, on a clock of the test. */
import { describe, expect, test } from 'bun:test';
import { createFakeRtcWorld } from './fixtures/rtc-fake.js';
import { computeStateDigest } from './fixtures/lan-replay-core.js';
import { createRtcRoomClient } from '../js/net/rtcRoomClient.js';
import { createMultiplayerSession } from '../js/net/mpSession.js';
import { createTurnGate } from '../js/net/turnGate.js';
import { createLanMatch } from '../js/simulation/civ/battle/lanMatch.js';
import { Game } from '../js/simulation/core/game.js';

const FRAME_MS = 16;

/** A lobby of `n` browsers with a started match. `delay(from, to)` in ms, `speed(i)` = share of real time a browser can compute. */
async function party(n, { delay = () => 5, power = () => 1, tamper = null } = {}) {
  const clock = { now: 0 }, mail = [], lastAt = new Map(), owner = new Map();
  let sent = 0; // messages at the same time arrive in the order they were sent
  let current = 0; // browser that is acting: owner of the channels it opens and of what it sends
  const act = (i, fn) => { const was = current; current = i; try { return fn(); } finally { current = was; } };
  const world = createFakeRtcWorld({
    carry(channel, deliver) {
      const to = owner.get(channel) ?? 0, from = current; // unknown only for the greeting, before the pairing below is noted
      const at = Math.max(clock.now + delay(from, to, clock.now), lastAt.get(channel) || 0);
      lastAt.set(channel, at);
      mail.push({ at, n: ++sent, run: () => act(to, deliver) });
    },
  });
  const flush = () => { mail.sort((a, b) => a.at - b.at || a.n - b.n); while (mail.length && mail[0].at <= clock.now) { mail.shift().run(); mail.sort((a, b) => a.at - b.at || a.n - b.n); } };
  const settle = async () => { for (let i = 0; i < 40; i++) { await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); clock.now += 20; flush(); } };

  const players = Array.from({ length: n }, (_, i) => {
    const client = createRtcRoomClient({ role: i ? 'guest' : 'host', PeerConnection: world.FakePC, now: () => clock.now, speedCooldownMs: 0 });
    const app = { game: null, speed: 1, GameClass: Game, setGame(g) { this.game = g; }, toast() {} };
    const mp = createMultiplayerSession(app, { netClient: client, now: () => clock.now });
    app.mp = mp;
    return { i, app, mp, client, acc: 0, results: [] };
  });
  const [host, ...guests] = players;
  await host.mp.createRoom({ name: 'P1', config: { gameMode: 'lan_rts', unitsPerSeat: 500, mapSize: 112, playMode: 'competitive' } });
  for (const g of guests) {
    const joined = g.mp.ensureConnected();
    const { code } = await host.client.pairing.createInvite();
    const { replyCode } = await g.client.pairing.acceptInvite(code);
    await host.client.pairing.acceptReply(replyCode);
    const hostPc = world.created.at(-2), guestPc = world.created.at(-1);
    for (const ch of hostPc.channels.values()) owner.set(ch, g.i); // sent by the host, read by the guest
    for (const ch of guestPc.channels.values()) owner.set(ch, 0);
    await settle();
    await joined;
    await g.mp.joinRoom('', { name: 'P' + (g.i + 1) });
    await settle();
  }
  const peers = players.map((p) => p.client.getState().peerId);
  const match = createLanMatch({ seats: players.map((p) => ({ factionId: p.i + 1, name: 'P' + (p.i + 1) })), unitsPerSeat: 500, mapSize: 112, seed: 3 });
  host.mp.startGame(match.serialize({ pack: true }), {}, { tick: 0, seats: Object.fromEntries(peers.map((id, i) => [id, i + 1])) });
  await settle();
  if (tamper) tamper(players);

  /** One frame of a browser, as js/ui/core/loop.js does it. */
  const frame = (p) => act(p.i, () => {
    const { app, mp } = p;
    p.acc = Math.min(p.acc + (FRAME_MS / 1000) * 40 * app.speed * mp.getPace(), Math.max(1, 8 * power(p.i)));
    p.room = Math.min((p.room || 0) + (FRAME_MS / 1000) * 40 * 3 * power(p.i), 8);
    while (p.acc >= 1 && p.room >= 1) {
      if (app.game.state.tick >= mp.getMaxTick()) { p.acc = 0; break; }
      mp.onBeforeStep(app.game.state.tick);
      app.game.step();
      p.acc--; p.room--;
    }
  });
  const run = (ms, each = () => {}) => { for (const end = clock.now + ms; clock.now < end;) { clock.now += FRAME_MS; flush(); each(clock.now); for (const p of players) if (!p.gone) frame(p); } };
  /** Let everybody reach the same tick, then compare bit by bit. */
  const compare = () => {
    const active = players.filter((p) => !p.gone);
    host.mp.requestSpeed(0);
    run(3000);
    const speeds = active.map((p) => p.app.speed);
    for (const p of active) p.app.speed = 1; // only to run what is sealed already; the host seals nothing new
    const top = Math.max(...active.map((p) => p.app.game.state.tick));
    for (const p of active) act(p.i, () => { while (p.app.game.state.tick < top) { expect(p.app.game.state.tick).toBeLessThan(p.mp.getMaxTick()); p.mp.onBeforeStep(p.app.game.state.tick); p.app.game.step(); } });
    active.forEach((p, i) => { p.app.speed = speeds[i]; });
    const all = active.map((p) => JSON.stringify(computeStateDigest(p.app.game.state)));
    for (const d of all) expect(d).toBe(all[0]);
    return top;
  };
  const units = (p) => p.app.game.state.civUnits.filter((u) => u.factionId === p.i + 1 && u.action !== 'dead').map((u) => u.id);
  const order = (p, cmd, ...args) => act(p.i, () => p.app.game[cmd](...args));
  return { clock, players, host, guests, run, compare, units, order, act, settle, world };
}

const town = (p) => p.app.game.state.civBuildings.find((b) => b.factionId === p.i + 1 && b.typeId === 'civic_center').id;

describe('LAN match', () => {
  for (const n of [2, 3, 8]) test(n + ' players, different delays, orders at the same moment: all games stay equal bit by bit', async () => {
    const t = await party(n, { delay: (from, to, now) => 3 + ((from * 7 + to * 13) % 40) + ((now * 7919) % 23) });
    expect(t.players.map((p) => p.app.localFactionId)).toEqual(t.players.map((p) => p.i + 1));
    let k = 0;
    t.run(15000, (now) => {
      if (Math.floor(now / 480) === Math.floor((now - FRAME_MS) / 480)) return;
      k++;
      for (const p of t.players) { // everybody in the same frame
        const u = t.units(p);
        if (k % 5 === 1) t.order(p, 'civTrain', town(p), 'villager');
        else t.order(p, 'civOrder', u.slice(k % 3), { type: k % 4 ? 'move' : 'attack_move', x: 20 + ((k * 17 + p.i * 31) % 70), y: 20 + ((k * 29 + p.i * 11) % 70) });
      }
    });
    for (const p of t.players) expect(p.mp.getStopReason()).toBe('');
    expect(t.host.app.game.state.tick).toBeGreaterThan(550);
    expect(t.compare()).toBeGreaterThan(550);
    expect(t.host.app.game.state.civUnits.length).toBeGreaterThan(5 * n);
  }, 30000);

  test('an order runs about 0.1 s later for the host, plus the way there and back for a guest', async () => {
    const t = await party(2, { delay: () => 10 });
    t.run(1000);
    for (const [p, max] of [[t.host, 150], [t.guests[0], 200]]) {
      const id = t.units(p)[0], at = t.clock.now;
      t.order(p, 'civSetStance', [id], 'stand_ground');
      let done = null;
      t.run(500, (now) => { if (done === null && p.app.game.state.civUnits.find((u) => u.id === id).stance === 'stand_ground') done = now - at; });
      expect(done).toBeLessThan(max);
      expect(done).toBeGreaterThan(60);
    }
  });

  test('pause and speed: orders given while paused are kept and run afterwards', async () => {
    const t = await party(3);
    t.run(1000);
    t.act(1, () => t.guests[0].mp.requestSpeed(0)); // only the host may
    t.run(500);
    expect(t.host.app.speed).toBe(1);
    t.host.mp.requestSpeed(0);
    t.run(1000);
    const still = t.host.app.game.state.tick;
    const id = t.units(t.guests[1])[0];
    t.order(t.guests[1], 'civSetStance', [id], 'defensive');
    t.run(2000);
    expect(t.host.app.game.state.tick).toBe(still);
    t.host.mp.requestSpeed(4);
    t.run(3000);
    expect(t.host.app.game.state.tick - still).toBeGreaterThan(350);
    expect(t.host.app.game.state.civUnits.find((u) => u.id === id).stance).toBe('defensive');
    t.compare();
  });

  test('the host waits for a slow browser instead of leaving it behind', async () => {
    const t = await party(3, { power: (i) => (i === 2 ? 0.15 : 1) }); // computes 18 ticks a second instead of 40
    t.run(40000);
    const behind = t.host.app.game.state.tick - t.guests[1].app.game.state.tick;
    expect(behind).toBeLessThan(400);
    expect(t.host.mp.getStopReason()).toBe('');
    expect(t.host.mp.getWaitingFor()).toBe('P3');
  });

  test('nobody can order for another faction', async () => {
    const t = await party(2);
    t.run(500);
    const [host, guest] = t.players, theirs = t.units(host);
    expect(t.order(guest, 'civOrder', theirs, { type: 'stop' }).ok).toBe(false);
    // a changed client sends it all the same, with a faction of its choice
    t.act(1, () => guest.client.submitCommand('civSetStance', [theirs, 'defensive']));
    t.run(1000);
    expect(host.app.game.state.civUnits.filter((u) => theirs.includes(u.id)).some((u) => u.stance === 'defensive')).toBe(false);
    t.compare();
  });

  test('an order that throws does not swallow the orders of the same tick', async () => {
    const t = await party(2), log = console.error;
    t.run(500);
    for (const p of t.players) { const g = p.app.game, run = g.executeCommand; g.executeCommand = function (cmd, ...rest) { if (cmd === 'civResearch') throw new Error('broken'); return run.call(this, cmd, ...rest); }; }
    console.error = () => {};
    try {
      const id = t.units(t.host)[0];
      t.order(t.host, 'civResearch', 'x');
      t.order(t.host, 'civSetStance', [id], 'defensive');
      t.run(1000);
      for (const p of t.players) expect(p.app.game.state.civUnits.find((u) => u.id === id).stance).toBe('defensive');
    } finally { console.error = log; }
    t.compare();
  });

  test('a changed game is found within about two seconds and stops the match everywhere', async () => {
    const t = await party(3);
    t.run(1000);
    t.guests[0].app.game.state.civFactions[1].stockpile.gold += 100;
    t.run(3000);
    for (const p of t.players) expect(p.mp.getMaxTick() <= p.app.game.state.tick || p.mp.getStopReason() !== '').toBe(true);
    expect(t.host.mp.getStopReason()).toMatch(/differ at tick \d+/);
    expect(t.order(t.host, 'civOrder', t.units(t.host), { type: 'stop' })).toMatchObject({ ok: false });
  });

  test('a guest leaves: the others play on; the host leaves: the match stops with a message', async () => {
    const t = await party(3);
    t.run(1000);
    const [host, a, b] = t.players;
    t.act(1, () => a.client.disconnect());
    a.gone = true;
    t.run(3000);
    expect(host.app.game.state.tick).toBeGreaterThan(130);
    expect(host.app.game.state.civUnits.filter((u) => u.factionId === 2).length).toBe(5);
    for (const p of [host, b]) { expect(p.app.game.state.civFactions[1].defeatedTick).toBeGreaterThan(0); expect(p.app.game.state.civVictory ?? null).toBeNull(); }
    t.compare();
    t.act(0, () => host.client.disconnect());
    host.gone = true;
    t.run(500);
    expect(b.mp.getStopReason()).toMatch(/host/i);
  });

  test('a new match is not stopped by checksums of the one before, and a stop reaches everybody', async () => {
    const t = await party(3, { delay: () => 5 });
    t.run(1500);
    const { epoch, seats } = t.host.client.getState();
    t.act(0, () => t.host.mp.startGame(createLanMatch({ seats: [1, 2, 3].map((factionId) => ({ factionId })), seed: 9 }).serialize({ pack: true }), {}, { tick: 0, seats }));
    t.act(1, () => t.guests[0].client.sendTickSync({ epoch, tick: 40, checksum: 1 })); // still from the old match
    await t.settle();
    t.run(3000);
    for (const p of t.players) expect(p.mp.getStopReason()).toBe('');
    expect(t.compare()).toBeGreaterThan(80);
    t.host.mp.requestSpeed(1);
    t.act(1, () => t.guests[0].client.sendTickSync({ epoch: epoch + 1, tick: t.host.app.game.state.tick - t.host.app.game.state.tick % 40, checksum: 1 }));
    t.run(2000);
    for (const p of t.players) expect(p.mp.getStopReason()).toMatch(/differ at tick/);
  });

  test('leaving while the match loads: no game starts behind his back; a lost host is reported', async () => {
    for (const who of ['guest', 'host']) {
      const t = await party(2), g = t.guests[0];
      const { seats } = t.host.client.getState();
      let loaded;
      g.app.loadSnapshot = async (raw) => { await new Promise((r) => { loaded = r; }); const game = Game.deserialize(raw); g.app.setGame(game); return game; };
      t.act(0, () => t.host.mp.startGame(createLanMatch({ seats: [{ factionId: 1 }, { factionId: 2 }], seed: 9 }).serialize({ pack: true }), {}, { tick: 0, seats }));
      await t.settle();
      if (who === 'guest') t.act(1, () => g.mp.leaveRoom()); else t.act(0, () => t.host.mp.leaveRoom());
      await t.settle();
      loaded();
      await t.settle();
      expect(g.mp.isActiveGame()).toBe(who === 'host');
      expect(g.mp.getStopReason()).toMatch(who === 'host' ? /host is lost/ : /^$/);
    }
  });

  test('a guest who leaves before the start is out from the first ticks', async () => {
    const t = await party(3), [host, a, b] = t.players;
    const { seats } = host.client.getState();
    a.app.loadSnapshot = () => new Promise(() => {});
    t.act(0, () => host.mp.startGame(createLanMatch({ seats: [1, 2, 3].map((factionId) => ({ factionId })), seed: 9 }).serialize({ pack: true }), {}, { tick: 0, seats }));
    await t.settle();
    t.act(1, () => a.client.disconnect());
    a.gone = true;
    await t.settle();
    t.run(1500);
    for (const p of [host, b]) { expect(p.mp.getStopReason()).toBe(''); expect(p.app.game.state.civFactions[1].defeatedTick).toBeLessThan(10); }
    t.compare();
  });

  test('before everybody is ready an order is refused, not lost', async () => {
    const t = await party(2), g = t.guests[0];
    const { seats } = t.host.client.getState();
    g.app.loadSnapshot = () => new Promise(() => {});
    t.act(0, () => t.host.mp.startGame(createLanMatch({ seats: [{ factionId: 1 }, { factionId: 2 }], seed: 9 }).serialize({ pack: true }), {}, { tick: 0, seats }));
    await t.settle();
    expect(t.host.mp.getWaitingFor()).toBe('all players');
    expect(t.order(t.host, 'civSetStance', t.units(t.host), 'defensive')).toMatchObject({ ok: false, reason: 'not_started' });
  });

  test('an order too large to send stops nobody', async () => {
    const t = await party(3);
    t.run(500);
    t.act(1, () => t.guests[0].client.submitCommand('civSetStance', ['x'.repeat(65440), 'defensive']));
    t.run(1000);
    for (const p of t.players) expect(p.mp.getStopReason()).toBe('');
    t.compare();
  });

  test('a guest leaves: the host stays the host and hears nothing about a new one', async () => {
    const t = await party(3);
    t.run(500);
    t.act(1, () => t.guests[0].client.disconnect());
    t.guests[0].gone = true;
    t.run(500);
    expect(t.host.mp.getChatLog().map((m) => m.text).join()).not.toMatch(/now the host/);
  });

  test('different start states are refused', async () => {
    const t = await party(2);
    expect(t.host.client.getState().started).toBe(true);
    const hostState = t.host.client.getState();
    t.act(0, () => t.host.mp.startGame(createLanMatch({ seats: [{ factionId: 1 }, { factionId: 2 }], seed: 9 }).serialize(), {}, { seats: hostState.seats }));
    const other = createLanMatch({ seats: [{ factionId: 1 }, { factionId: 2 }], seed: 10 });
    const real = t.guests[0].app.setGame;
    t.guests[0].app.setGame = function (g) { real.call(this, g); this.game = other; };
    await t.settle();
    expect(t.host.mp.getStopReason()).toMatch(/checksum/i);
  });
});

describe('turn gate', () => {
  test('releases sealed ticks only, ignores repeats and other matches, reports gaps and late orders', () => {
    const g = createTurnGate({ epoch: 2, tick: 10 });
    expect(g.limit()).toBe(10);
    expect(g.order({ epoch: 2, seq: 1, execTick: 13 })).toBeNull();
    expect(g.order({ epoch: 2, seq: 1, execTick: 13 })).toBeNull();
    expect(g.order({ epoch: 1, seq: 9, execTick: 1 })).toBeNull();
    expect(g.seal({ epoch: 2, seq: 1, throughTick: 13 })).toBeNull();
    expect(g.limit()).toBe(14);
    expect(g.take(12)).toEqual([]);
    expect(g.take(13).map((o) => o.seq)).toEqual([1]);
    expect(g.order({ epoch: 2, seq: 2, execTick: 13 })).toMatch(/after its tick/);
    expect(g.order({ epoch: 2, seq: 4, execTick: 20 })).toMatch(/missing/);
    expect(g.seal({ epoch: 2, seq: 3, throughTick: 20 })).toMatch(/missing/);
  });
});
