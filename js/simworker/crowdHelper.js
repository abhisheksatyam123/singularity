/** One helper thread of crowdPool.js: sleeps until the simulation posts a job in the shared control words, then shares it. */
import { shareWork, viewCrowdMemory } from '../simulation/civ/units/crowdKernel.js';

self.onmessage = ({ data }) => {
  const mem = viewCrowdMemory(data), { ctl } = mem;
  let generation = Atomics.load(ctl, 0);
  self.postMessage('up');
  for (;;) {
    Atomics.wait(ctl, 0, generation);
    const now = Atomics.load(ctl, 0);
    if (now === generation) continue;
    generation = now;
    shareWork(mem);
    if (Atomics.add(ctl, 2, 1) + 1 === ctl[5]) Atomics.notify(ctl, 2);
  }
};
