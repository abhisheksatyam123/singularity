#!/usr/bin/env bun
/**
 * The campaign in the simulation worker against the same campaign on this thread: after every stretch of play the whole
 * mirror (units, buildings, animals, trees, tiles, stock, research, ...) must equal it. Player commands go through both.
 *
 *   bun tests/campaign-worker.test.mjs
 */
import { Game } from '../js/simulation/core/game.js';
import { createSimWorkerClient } from '../js/simworker/client.js';

const WORKER = new URL('../js/simworker/worker.js', import.meta.url).href;
let failures = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failures++; };

/** First few paths at which two plain values differ. */
function diffs(a, b, at = '', out = []) {
  if (out.length > 5 || Object.is(a, b)) return out;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') { out.push(at + ': alone ' + JSON.stringify(a)?.slice(0, 80) + ', mirror ' + JSON.stringify(b)?.slice(0, 80)); return out; }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diffs(a[k], b[k], at + '.' + k, out);
  return out;
}
// Caches, sounds already played and the player's own selection are not part of the comparison.
const SKIP = new Set(['civSfxQueue', 'civTerritoryDirty', 'civSelectedUnitIds']);
const plain = (state) => { const o = JSON.parse(JSON.stringify(state)); for (const k of Object.keys(o)) if (k[0] === '_' || SKIP.has(k)) delete o[k]; for (const u of o.civUnits) delete u.selected; if (o.civRts) { delete o.civRts.controlGroups; delete o.civRts.territoryDirty; } return o; };

async function connect(save, extra = {}) {
  const game = Game.deserialize(save), errors = [], notices = [], inbox = [];
  const client = createSimWorkerClient({ game, init: { save, manual: true }, createWorker: () => new Worker(WORKER, { type: 'module' }), onError: (e) => errors.push(e.message), onNotice: (t) => notices.push(t), ...extra });
  let wake = null;
  client.worker.addEventListener('message', (e) => { inbox.push(e.data.type); wake?.(); });
  const until = async (type) => { for (let n = 0; n < 1200; n++) { const i = inbox.indexOf(type); if (i >= 0) { inbox.splice(0, i + 1); return; } if (errors.length) throw new Error(errors.join('; ')); await new Promise((r) => { wake = r; setTimeout(r, 50); }); } throw new Error('no ' + type); };
  const step = async (n) => { client.worker.postMessage({ type: 'step', n }); await until('stepped'); client.sync(0); };
  /** Everything the worker still holds back (its clock-driven extras). */
  const settle = async () => { await new Promise((r) => setTimeout(r, 130)); client.worker.postMessage({ type: 'step', n: 0 }); await until('stepped'); await new Promise((r) => setTimeout(r, 20)); client.sync(0); };
  await until('ready');
  return { game, client, errors, notices, step, settle };
}

const save = (() => { const g = Game.create({ scenario: 'human_history_10k', seed: 1, rivals: 1 }); for (let i = 0; i < 60; i++) g.step(); return g.serialize(); })();

{
  const alone = Game.deserialize(save), w = await connect(save);
  const both = (what, act) => { const r = [act(alone), act(w.game)].map((x) => (x && typeof x === 'object' ? x.ok : x)); check(Boolean(r[0]) === Boolean(r[1]), what + ': ' + r.join(' / ')); };
  const own = (g, type = 'villager') => g.state.civUnits.filter((u) => u.factionId === 1 && u.typeId === type && u.action !== 'dead').map((u) => u.id);
  const home = alone.state.civBuildings.find((b) => b.factionId === 1);
  let tick = 0;
  const play = async (n) => { for (let i = 0; i < n; i++) alone.step(); await w.step(n); tick += n; await w.settle();
    const d = diffs(plain(alone.state), plain(w.game.state)); check(!d.length, 'mirror equals the game after ' + tick + ' ticks' + (d.length ? '\n       ' + d.join('\n       ') : '')); };

  await play(1);
  await play(400);
  const tree = alone.state.civResources.find((r) => r.type === 'wood') || alone.state.civResources[0];
  both('gather', (g) => g.civOrder(own(g).slice(0, 3), { type: 'gather', resourceId: tree.id }));
  let site = null;
  for (let r = 3; r < 14 && !site; r++) for (let a = 0; a < 12 && !site; a++) { const x = home.x + Math.round(r * Math.cos(a / 2)), y = home.y + Math.round(r * Math.sin(a / 2)); if (alone.civBuild('mud_hut', x, y, { dryRun: true, factionId: 1 }).ok) site = [x, y]; }
  both('build a hut at ' + site, (g) => g.civBuild('mud_hut', site[0], site[1], { builderIds: own(g).slice(0, 2) }));
  await play(300);
  both('move', (g) => g.civOrder(own(g).slice(2, 5), { type: 'move', x: home.x + 6, y: home.y + 6 }));
  both('train', (g) => g.civTrain(home.id, 'villager'));
  both('footpath', (g) => g.buildRoadPath([{ x: home.x - 6, y: home.y - 5 }, { x: home.x - 6, y: home.y - 4 }, { x: home.x - 6, y: home.y - 3 }]));
  both('setting', (g) => { g.setSetting('dayCycleTicks', 9600); return true; });
  await play(1200);
  await play(4000);
  check(w.notices.length === 0, 'no refused commands ' + w.notices.join('; '));
  check(!w.errors.length, 'no errors');
  const kept = await w.game.serializeAsync();
  const withoutSounds = (text) => { const s = JSON.parse(text); delete s.civSfxQueue; return JSON.stringify(s); }; // the packer drains the sound cues
  check(withoutSounds(kept) === withoutSounds(alone.serialize()), 'the save made by the worker is the save of the game');
  w.client.dispose();
}
{
  let crashed = null;
  const w = await connect(save, { onCrash: (e) => { crashed = e.message; } });
  await w.step(50); await w.settle();
  w.client.worker.onerror({ message: 'boom' });
  const units = w.game.state.civUnits.length, next = Game.deserialize(w.game.serialize());
  for (let i = 0; i < 200; i++) next.step();
  check(crashed?.includes('boom') && w.client.active === false && next.state.tick === w.game.state.tick + 200 && units > 0, 'after a crash the campaign goes on from the mirror');
}
if (failures) { console.log(failures + ' FAILED'); process.exit(1); }
process.exit(0);
