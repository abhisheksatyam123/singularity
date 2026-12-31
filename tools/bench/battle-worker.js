/** Benchmark only: the game's own simulation worker, plus reinforcements and timings of each tick (tools/bench/bench-battle.mjs). */
import { Game } from '/js/simulation/core/game.js';
import { spawnCivUnit, issueUnitOrder } from '/js/simulation/civ/units/civUnits.js';
import { createSimHost } from '/js/simworker/host.js';

let specs = null;
const load = Game.deserialize;
Game.deserialize = function (save) {
  const game = load.call(this, save), s = game.state, step = game.step;
  let out = { step: [], replenish: [], replacements: 0, count: 0 };
  game.step = function (...args) {
    const t = performance.now(), result = step.apply(this, args), end = performance.now();
    for (let i = 0, n = s.civUnits.length; i < n; i++) {
      const dead = s.civUnits[i], spec = dead.action === 'dead' && specs.get(dead.id);
      if (!spec) continue;
      specs.delete(dead.id);
      const u = spawnCivUnit(s, spec);
      if (!u) throw Error('reinforcement failed');
      specs.set(u.id, spec);
      issueUnitOrder(s, [u.id], spec.order);
      out.replacements++;
    }
    out.step.push(end - t); out.replenish.push(performance.now() - end); out.count++;
    if (out.count === 5) { self.postMessage({ type: 'bench', ...out }); out = { step: [], replenish: [], replacements: 0, count: 0 }; }
    return result;
  };
  return game;
};
const host = createSimHost({ post: (msg, transfer) => self.postMessage(msg, transfer || []) });
self.onmessage = (e) => { if (e.data.type === 'specs') specs = e.data.specs; else host.handle(e.data); };
