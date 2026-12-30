/**
 * Minimal 4-Hz zero-alloc FPS / sim-ms / entity-count HUD overlay (0 A.D. OverlayCounterFPS style).
 *
 * - Hidden by default; zero DOM writes while hidden or between 250 ms refresh windows.
 * - Reuses a pre-allocated `Float32Array(60)` ring buffer and one `metrics` object.
 * - Updates individual `<span>` `textContent` nodes (no `innerHTML`, no GC churn).
 * - Safe headless no-op when `document` is unavailable.
 */

const DEFAULT_UPDATE_MS = 250;
const RING_SIZE = 60;

export function createPerfOverlay(opts = {}) {
  const hotkey = typeof opts.hotkey === 'string' && opts.hotkey ? opts.hotkey : 'F11';
  const updateMs = Number.isFinite(opts.updateMs) && opts.updateMs >= 50 ? opts.updateMs : DEFAULT_UPDATE_MS;

  const frameRing = new Float32Array(RING_SIZE);
  const simRing = new Float32Array(RING_SIZE);
  let ringIdx = 0;
  let ringCount = 0;
  let lastPaintMs = -Infinity;
  let visible = Boolean(opts.startVisible);

  const metrics = {
    fps: 0,
    frameMs: 0,
    simMs: 0,
    units: 0,
    buildings: 0,
    corpses: 0,
    animals: 0,
    heapMb: -1,
  };

  let root = null;
  let nFps = null;
  let nFrame = null;
  let nSim = null;
  let nEnt = null;
  let nHeap = null;
  let keyTarget = null;
  let keyHandler = null;

  function ensureDom() {
    if (root || typeof document === 'undefined' || !document.createElement) return root;
    const el = document.createElement('div');
    el.setAttribute('data-perf-overlay', '1');
    el.style.cssText = 'position:fixed;top:8px;left:8px;z-index:9999;pointer-events:none;'
      + 'font:11px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;'
      + 'color:#e2e8f0;background:rgba(15,23,42,0.78);border:1px solid rgba(148,163,184,0.35);'
      + 'border-radius:4px;padding:4px 7px;white-space:pre;display:none;';

    const makeRow = (label) => {
      const row = document.createElement('div');
      const k = document.createElement('span');
      k.style.color = '#94a3b8';
      k.textContent = label;
      const v = document.createElement('span');
      v.textContent = '-';
      row.appendChild(k);
      row.appendChild(v);
      el.appendChild(row);
      return v;
    };

    nFps = makeRow('FPS: ');
    nFrame = makeRow('FRM: ');
    nSim = makeRow('SIM: ');
    nEnt = makeRow('ENT: ');
    nHeap = makeRow('MEM: ');

    const parent = opts.parent || document.body;
    if (parent && typeof parent.appendChild === 'function') parent.appendChild(el);
    root = el;
    if (visible) root.style.display = 'block';
    return root;
  }

  function recomputeAverages() {
    if (ringCount === 0) {
      metrics.fps = 0;
      metrics.frameMs = 0;
      metrics.simMs = 0;
      return;
    }
    let fSum = 0;
    let sSum = 0;
    for (let i = 0; i < ringCount; i++) {
      fSum += frameRing[i];
      sSum += simRing[i];
    }
    const avgFrame = fSum / ringCount;
    metrics.frameMs = Math.round(avgFrame * 10) / 10;
    metrics.fps = avgFrame > 0.001 ? Math.round(1000 / avgFrame) : 0;
    metrics.simMs = Math.round((sSum / ringCount) * 100) / 100;
  }

  function paint() {
    if (!visible) return;
    const el = ensureDom();
    if (!el) return;
    recomputeAverages();
    nFps.textContent = String(metrics.fps);
    nFrame.textContent = metrics.frameMs.toFixed(1) + ' ms';
    nSim.textContent = metrics.simMs.toFixed(2) + ' ms';
    nEnt.textContent = metrics.units + 'u ' + metrics.buildings + 'b ' + metrics.animals + 'a ' + metrics.corpses + 'c';
    nHeap.textContent = metrics.heapMb >= 0 ? metrics.heapMb.toFixed(1) + ' MB' : 'n/a';
  }

  function recordFrame(frameMs, simMs = 0, state = null, corpseCount = 0, nowMs = undefined) {
    const f = Number.isFinite(frameMs) && frameMs >= 0 ? frameMs : 0;
    const s = Number.isFinite(simMs) && simMs >= 0 ? simMs : 0;
    frameRing[ringIdx] = f;
    simRing[ringIdx] = s;
    ringIdx = (ringIdx + 1) % RING_SIZE;
    if (ringCount < RING_SIZE) ringCount++;

    if (!visible) return;
    const now = Number.isFinite(nowMs)
      ? nowMs
      : (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
    if (lastPaintMs !== -Infinity && now - lastPaintMs < updateMs) return;
    lastPaintMs = now;

    if (state && typeof state === 'object') {
      metrics.units = Array.isArray(state.civUnits) ? state.civUnits.length : 0;
      metrics.buildings = Array.isArray(state.civBuildings) ? state.civBuildings.length : 0;
      metrics.animals = Array.isArray(state.civGame) ? state.civGame.length : 0;
    }
    metrics.corpses = Number.isFinite(corpseCount) && corpseCount > 0 ? corpseCount | 0 : 0;

    const mem = typeof performance !== 'undefined' ? performance.memory : null;
    metrics.heapMb = mem && Number.isFinite(mem.usedJSHeapSize)
      ? mem.usedJSHeapSize / (1024 * 1024)
      : -1;

    paint();
  }

  function show() {
    visible = true;
    const el = ensureDom();
    if (el) el.style.display = 'block';
    lastPaintMs = -Infinity;
    paint();
  }

  function hide() {
    visible = false;
    if (root) root.style.display = 'none';
  }

  function toggle() {
    if (visible) hide();
    else show();
    return visible;
  }

  function attachHotkey(target) {
    if (!target || typeof target.addEventListener !== 'function') return;
    detachHotkey();
    keyTarget = target;
    keyHandler = (e) => {
      if (e && e.key === hotkey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        toggle();
      }
    };
    target.addEventListener('keydown', keyHandler);
  }

  function detachHotkey() {
    if (keyTarget && keyHandler && typeof keyTarget.removeEventListener === 'function') {
      keyTarget.removeEventListener('keydown', keyHandler);
    }
    keyTarget = null;
    keyHandler = null;
  }

  function destroy() {
    detachHotkey();
    if (root && root.parentNode && typeof root.parentNode.removeChild === 'function') {
      root.parentNode.removeChild(root);
    }
    root = null;
    nFps = nFrame = nSim = nEnt = nHeap = null;
  }

  function getMetrics() {
    recomputeAverages();
    return metrics;
  }

  return {
    recordFrame,
    update: recordFrame,
    show,
    hide,
    toggle,
    isVisible: () => visible,
    getMetrics,
    attachHotkey,
    detachHotkey,
    destroy,
  };
}
