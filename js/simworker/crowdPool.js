/**
 * Helper threads of the simulation worker for js/simulation/civ/units/crowdKernel.js. They share its arrays, so nothing is
 * copied; the simulation takes part in the work and waits for the rest inside the tick. Needs a cross-origin isolated page
 * (server.js sends the headers); without it, or when a helper fails, the simulation does the same work alone.
 */
import { crowdBytes, installCrowdPool, shareWork, viewCrowdMemory } from '../simulation/civ/units/crowdKernel.js';

/**
 * The page and the simulation keep a core each, the browser's GPU process two. In a two-minute battle of 10,000 units on a
 * 12-thread laptop 3 helpers beat 7 (21.4 to 20.2 ticks/s, 47 to 43 FPS): more threads only made the chip hot and slow.
 */
export const helperCount = (cores) => Math.max(0, Math.min(3, (cores || 0) - 4));
/** No job takes anywhere near this long: a helper is gone. */
const STUCK_MS = 2000;

const spawnHelper = () => new Worker(new URL('./crowdHelper.js', import.meta.url), { type: 'module' });

/**
 * @param {{helpers?:number, createWorker?:()=>Worker}} [o]
 * @returns {{helpers:()=>number, dispose:()=>void}}
 */
export function startCrowdPool(o = {}) {
  const wanted = o.helpers ?? helperCount(globalThis.navigator?.hardwareConcurrency);
  const isolated = globalThis.crossOriginIsolated !== false && typeof SharedArrayBuffer === 'function' && typeof Worker === 'function';
  if (!isolated || wanted < 1) return { helpers: () => 0, dispose() {} };

  const workers = [];
  let up = 0, live = true;
  const buffer = new SharedArrayBuffer(crowdBytes()), mem = viewCrowdMemory(buffer), { ctl } = mem;

  function dispose() {
    if (!live) return;
    live = false;
    up = 0;
    for (const w of workers) w.terminate();
    installCrowdPool(null, null);
  }

  /** One job over units 0..n-1, on every thread. */
  function run(job, n) {
    ctl[3] = n;
    ctl[4] = job;
    ctl[5] = workers.length;
    Atomics.store(ctl, 2, 0);
    Atomics.store(ctl, 1, 0);
    Atomics.add(ctl, 0, 1);
    Atomics.notify(ctl, 0);
    shareWork(mem);
    for (let done = Atomics.load(ctl, 2); done < workers.length; done = Atomics.load(ctl, 2)) {
      if (Atomics.wait(ctl, 2, done, STUCK_MS) !== 'timed-out') continue;
      // Every piece is computed from input that no thread changes, so the whole job can be done again.
      for (const w of workers) w.terminate();
      workers.length = 0;
      ctl[5] = 0;
      Atomics.store(ctl, 1, 0);
      shareWork(mem);
      return;
    }
  }

  try {
    for (let i = 0; i < wanted; i++) {
      const w = (o.createWorker || spawnHelper)();
      workers.push(w);
      w.onmessage = () => { if (live && ++up === wanted) installCrowdPool(mem, run); };
      w.onerror = (e) => { e?.preventDefault?.(); dispose(); };
      w.postMessage(buffer);
    }
  } catch { dispose(); }
  return { helpers: () => (up === wanted ? workers.length : 0), dispose };
}
