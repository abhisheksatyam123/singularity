/**
 * Economy Web Worker (`ROLE_ECON`) running staggered 24-tick economy phases with snapshot caching.
 * Keep `handleEconMessage`: `bindWorkerLoop` registers the worker message handler as a side effect.
 */
import { ROLE_ECON } from './poolProtocol.js';
import { runEconStaggerPhase } from './simKernels.js';
import { createWorkerCache, resolveEconPhase, bindWorkerLoop } from './workerRuntime.js';

const staticCache = createWorkerCache(16);

/**
 * Pure message handler for `econWorker` (exported for deterministic testing).
 * @param {object} msg
 * @param {object|Map<string, {signature:number, snapshot:object}>} [cache=staticCache]
 * @returns {{response:object, transferList:ArrayBuffer[]}}
 */
export const handleEconMessage = bindWorkerLoop({
  role: ROLE_ECON,
  cache: staticCache,
  handlers: ({ msg, kind, signature, cacheKey, payload, cacheGet, cacheSet }) => {
    let snapshot = payload && payload.snapshot !== undefined ? payload.snapshot : payload;
    let cacheHit = Boolean(msg.cacheHit);
    const sig = signature >>> 0;
    const cached = cacheGet(cacheKey);
    const omittedStatic = !snapshot || Boolean(payload && payload.useCache);

    if (msg.cacheHit === true || omittedStatic) {
      if (cached && cached.signature === sig) {
        snapshot = cached.snapshot;
        cacheHit = true;
      } else if (msg.cacheHit === true || Boolean(payload && payload.useCache) || (!snapshot && sig > 0)) {
        return { error: 'CACHE_MISS' };
      }
    } else if (snapshot && sig) {
      cacheSet(cacheKey, { signature: sig, snapshot });
    }

    const phase = resolveEconPhase(kind, payload);
    const result = runEconStaggerPhase(phase, snapshot);
    return { result, signature, cacheHit };
  },
});
