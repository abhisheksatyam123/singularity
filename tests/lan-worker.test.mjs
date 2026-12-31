#!/usr/bin/env bun
/**
 * A LAN match in simulation workers: a browser that uses one must stay bit for bit equal to a browser that steps on its
 * main thread, with the same orders at the same ticks, and must stop at the seal.
 *
 *   bun tests/lan-worker.test.mjs
 */
import { Game } from '../js/simulation/core/game.js';
import { createLanMatch } from '../js/simulation/civ/battle/lanMatch.js';
import { createSimWorkerClient } from '../js/simworker/client.js';

const WORKER = new URL('../js/simworker/worker.js', import.meta.url).href;
const CHECK = 40;
let failures = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failures++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const save = createLanMatch({ seats: [{ factionId: 1 }, { factionId: 2 }, { factionId: 3 }], unitsPerSeat: 500, mapSize: 112, seed: 3 }).serialize({ pack: true });

const probe = Game.deserialize(save);
const own = (f) => probe.state.civUnits.filter((u) => u.factionId === f).map((u) => u.id);
const town = (f) => probe.state.civBuildings.find((b) => b.factionId === f && b.typeId === 'civic_center').id;
const orders = [];
const order = (execTick, f, cmd, ...args) => orders.push({ seq: orders.length + 1, execTick, cmd, args, companyId: null, peerId: 'p' + f, factionId: f });
for (let k = 0; k < 24; k++) for (const f of [1, 2, 3]) {
  if (k % 5 === 1) order(5 + k * 20, f, 'civTrain', town(f), 'villager');
  else order(5 + k * 20, f, 'civOrder', own(f), { type: k % 4 ? 'move' : 'attack_move', x: 20 + ((k * 17 + f * 31) % 70), y: 20 + ((k * 29 + f * 11) % 70) });
}
order(490, 1, 'civOrder', own(2), { type: 'move', x: 30, y: 30 }); // not his units: refused on every side

/** The match as the main thread runs it (mpSession.js). */
const alone = Game.deserialize(save), sums = new Map(), refused = [];
for (let at = 0; alone.state.tick < 600;) {
  const { tick } = alone.state;
  if (tick % CHECK === 0) sums.set(tick, alone.stateChecksum());
  while (at < orders.length && orders[at].execTick <= tick) {
    const o = orders[at++], res = alone.executeCommand(o.cmd, o.args, o);
    if (res?.ok === false) refused.push(o.seq);
  }
  alone.step();
}

const game = Game.deserialize(save), turns = [], results = [], errors = [];
let ready = null;
const started = new Promise((r) => { ready = r; });
const client = createSimWorkerClient({
  game, init: { save: game.serialize(), lan: { checkEvery: CHECK } }, createWorker: () => new Worker(WORKER, { type: 'module' }),
  onReady: ready, onError: (e) => errors.push(e.message), onTurn: (m) => turns.push(m), onOrders: (r) => results.push(...r),
});
check(client.lan && client.active, 'the client is a LAN client');
await started;
client.sync(4);
await wait(300); client.sync(4);
check(game.state.tick === 0 && turns.length === 0, 'nothing runs before the first seal');

// Seals and orders arrive in pieces, as from the network: always before the ticks they are for.
let sent = 0;
for (let limit = 4; limit <= 600; limit += 4) {
  const due = [];
  while (sent < orders.length && orders[sent].execTick < limit + 4) due.push(orders[sent++]);
  client.turn(due, limit);
  if (limit % 40 === 0) { await wait(5); client.sync(4); }
  if (limit === 200) {
    for (let n = 0; n < 400 && game.state.tick < 200; n++) { await wait(10); client.sync(4); }
    await wait(200); client.sync(4);
    check(game.state.tick === 200, 'the worker stops at the seal: tick ' + game.state.tick);
  }
}
for (let n = 0; n < 1500 && game.state.tick < 600; n++) { await wait(10); client.sync(4); }
await wait(200); client.sync(4);
check(game.state.tick === 600, 'the worker reached tick 600: ' + game.state.tick);
check(turns.length === 600 && turns.every((t, i) => t.tick === i), 'one report before every tick');
const got = turns.filter((t) => t.checksum !== null);
check(got.length === 15 && got.every((t) => t.checksum === sums.get(t.tick)), got.length + ' checksums equal the main-thread match');
check(results.length === orders.length, 'every order ran once: ' + results.length);
check(refused.length > 0 && JSON.stringify(results.filter((r) => !r.ok).map((r) => r.seq)) === JSON.stringify(refused), 'the same orders were refused: ' + refused);

const strip = (text) => { const s = JSON.parse(text); delete s.civSfxQueue; return JSON.stringify(s); }; // the packer drains the sound cues
check(strip(await game.serializeAsync()) === strip(alone.serialize()), 'the whole state is equal bit for bit at tick 600');
const place = (g) => JSON.stringify(g.state.civUnits.map((u) => [u.id, u.x, u.y, u.hp, u.action]));
check(place(game) === place(alone), 'the page shows the same units');
check(!errors.length, 'no errors ' + errors.join('; '));
client.dispose();
check(!client.active, 'disposed');
if (failures) { console.log(failures + ' FAILED'); process.exit(1); }
process.exit(0);
