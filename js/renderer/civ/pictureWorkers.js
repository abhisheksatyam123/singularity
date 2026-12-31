/**
 * Unit pictures drawn on other threads. The main thread asks for a key and keeps showing the unit's earlier pose until
 * the art codes arrive; the GPU then paints them (gpu2d/spritePainter.js).
 */

/** Threads left to the page, the simulation and the browser's own GPU work. */
// Every worker loads the complete procedural art modules in its own JS heap.
const RESERVED = 3, MOST = 2;
/** Pictures one worker holds at a time: few enough that an urgent one is never far from its turn. */
const BATCH = 6;

const spawn = () => new Worker(new URL('./pictureWorker.js', import.meta.url), { type: 'module' });
export const pictureThreads = () => Math.max(1, Math.min(MOST, (globalThis.navigator?.hardwareConcurrency || 4) - RESERVED));

/**
 * @param {{ onPicture:(key:string, frame:object)=>void, onFail?:()=>void, threads?:number, createWorker?:()=>Worker }} o
 *   onFail: the workers cannot be used (any more); the caller draws for itself again
 */
export function createPictureWorkers({ onPicture, onFail = () => {}, threads = pictureThreads(), createWorker = spawn }) {
  const waiting = new Set(), urgent = new Set(), sent = new Set(), refused = new Set();
  let crew = [], alive = true;

  function stop() {
    if (!alive) return;
    alive = false;
    for (const m of crew) m.worker.terminate();
    crew = [];
    for (const s of [waiting, urgent, sent]) s.clear();
  }
  function fail(why) {
    if (!alive) return;
    stop();
    console.warn('[pictures] drawing on the main thread: ' + why);
    onFail();
  }
  function feed(m) {
    if (m.busy) return;
    const keys = [];
    for (const list of [urgent, waiting]) for (const key of list) {
      if (keys.length >= BATCH) break;
      list.delete(key);
      sent.add(key);
      keys.push(key);
    }
    if (keys.length) { m.busy = true; m.worker.postMessage(keys); }
  }
  function hire() {
    const m = { worker: createWorker(), busy: false };
    m.worker.onmessage = (e) => {
      m.busy = false;
      for (const { key, frame } of e.data) {
        sent.delete(key);
        if (frame) onPicture(key, frame);
        else refused.add(key); // no such picture, or it broke: the draw call meets the same and reports it
      }
      feed(m);
    };
    m.worker.onerror = (e) => { e?.preventDefault?.(); fail(e?.message || 'worker error'); };
    m.worker.onmessageerror = () => fail('unreadable message');
    crew.push(m);
  }

  try { for (let i = 0; i < threads; i++) hire(); } catch (err) { fail(String(err?.message || err)); }

  return {
    get active() { return alive; },
    get pending() { return waiting.size + urgent.size + sent.size; },
    /** False: this key will not come from a worker. */
    request(key, now = false) {
      if (!alive || refused.has(key)) return false;
      if (sent.has(key)) return true;
      if (now) { waiting.delete(key); urgent.add(key); } else if (!urgent.has(key)) waiting.add(key);
      return true;
    },
    /** Nobody shows this pose any more. */
    cancel(key) { waiting.delete(key); urgent.delete(key); },
    /** Hand waiting keys to idle workers; once per screen frame is enough. */
    feed() { for (const m of crew) feed(m); },
    stop,
  };
}
