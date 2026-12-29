/**
 * 0 A.D.-inspired Web Audio sample engine.
 *
 * Features:
 *  - Three balanced sub-buses (`ui`, `action`, `ambient`) -> master GainNode -> DynamicsCompressor limiter
 *  - Lazy fetch + decodeAudioData cache with graceful permanent skip on unsupported codecs (e.g. OGG on older Safari)
 *  - Non-repeating shuffle (`RandOrder`) + per-play pitch & gain jitter (`RandPitch` / `RandGain`)
 *  - Density culling (`thresholdMs`), per-group concurrency cap (`maxConcurrent`), and priority voice stealing
 *  - Distance attenuation + zoom-aware stereo pan + air-absorption low-pass filter (far sounds sound warmer & deeper)
 *  - Smooth fade-in, optional duration trim & tail fade-out for crisp RTS pacing
 *  - Gentle ambient bus ducking on dramatic cues (era-up gong, war horn, lion roar, building complete)
 *  - Crossfading ambient loop bed manager (lazy start when > 0.004, auto-stop when faded silent)
 *
 * Safe headless no-op when AudioContext / fetch are unavailable. Never throws.
 */

import { computeSpatial, getAudioCamera } from './spatial.js';
import { getAudioContext, getMasterGain, isMuted } from './sfx.js';
import { BUS_GAINS, CORE_PRELOAD_GROUPS, SOUND_GROUPS } from './soundGroups.js';

/** Hard cap on simultaneous one-shot sample voices (ambient beds have their own small pool). */
export const MAX_SAMPLE_VOICES = 20;
const BED_STOP_THRESHOLD = 0.004;
const BED_CROSSFADE_TC = 0.45;
const AIR_FILTER_MIN_HZ = 1400;
const AIR_FILTER_MAX_HZ = 20000;

/** Per-AudioContext state container (cleanly GC'd when a context closes). */
const engineMap = new WeakMap();
/** Globally failed URLs (decode errors / 404s) so we never spam network or console. */
const failedUrls = new Set();
/** Raw ArrayBuffer cache shared across AudioContexts (avoids duplicate fetches). */
const rawCache = new Map();
/** In-flight raw fetch promises. */
const rawPending = new Map();
/** Ambient bus gain override (0..1, synced from tt.ambientVol). */
let ambientBusLevel = 0.75;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function randRange(pair, fallback = 1) {
  if (!Array.isArray(pair) || pair.length < 2) return fallback;
  const lo = Number(pair[0]);
  const hi = Number(pair[1]);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return fallback;
  return lo === hi ? lo : lo + Math.random() * (hi - lo);
}

function setParam(param, val, t) {
  if (!param) return;
  try {
    if (typeof param.setValueAtTime === 'function') param.setValueAtTime(val, t);
    else param.value = val;
  } catch { /* ignore */ }
}

function rampLin(param, val, t) {
  if (!param) return;
  try {
    if (typeof param.linearRampToValueAtTime === 'function') param.linearRampToValueAtTime(val, t);
    else param.value = val;
  } catch { /* ignore */ }
}

function rampTarget(param, val, t, tc) {
  if (!param) return;
  try {
    if (typeof param.setTargetAtTime === 'function') param.setTargetAtTime(val, t, tc);
    else if (typeof param.linearRampToValueAtTime === 'function') param.linearRampToValueAtTime(val, t + tc);
    else param.value = val;
  } catch { /* ignore */ }
}

function safeDisconnect(node) {
  if (node && typeof node.disconnect === 'function') {
    try { node.disconnect(); } catch { /* ignore */ }
  }
}

/** Resolve the output node to feed buses into (shared master gain when using sfx.js context). */
function resolveRootDest(ctx) {
  const sharedCtx = getAudioContext();
  const sharedMaster = getMasterGain();
  if (sharedCtx && ctx === sharedCtx && sharedMaster) return sharedMaster;
  return ctx.destination || null;
}

/** Lazily create / fetch the per-AudioContext engine state and 3 sub-buses. */
function getEngine(ctx) {
  if (!ctx || typeof ctx.createGain !== 'function') return null;
  let eng = engineMap.get(ctx);
  if (eng) return eng;

  const root = resolveRootDest(ctx);
  const uiBus = ctx.createGain();
  const actionBus = ctx.createGain();
  const ambientBus = ctx.createGain();
  const ambientDuck = ctx.createGain();

  const t = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
  setParam(uiBus.gain, BUS_GAINS.ui, t);
  setParam(actionBus.gain, BUS_GAINS.action, t);
  setParam(ambientBus.gain, BUS_GAINS.ambient * ambientBusLevel, t);
  setParam(ambientDuck.gain, 1, t);

  ambientBus.connect(ambientDuck);
  if (root) {
    uiBus.connect(root);
    actionBus.connect(root);
    ambientDuck.connect(root);
  }

  eng = {
    ctx,
    buses: { ui: uiBus, action: actionBus, ambient: ambientBus },
    ambientDuck,
    duckUntil: 0,
    /** @type {Map<string, AudioBuffer>} */
    buffers: new Map(),
    /** @type {Map<string, Promise<AudioBuffer|null>>} */
    decoding: new Map(),
    /** @type {Map<string, number>} last played index per group for non-repeat shuffle */
    lastVariant: new Map(),
    /** @type {Map<string, number>} last trigger timestamp ms per group */
    lastPlayedAt: new Map(),
    /** @type {Set<{id:string, priority:number, gainVal:number, src:any, nodes:any[], stopAt:number, killed:boolean}>} */
    voices: new Set(),
    /** @type {Map<string, {src:any, gain:any, pan:any, filter:any, target:number, stopTimer:any, starting:boolean}>} */
    beds: new Map(),
    /** @type {Set<string>} */
    preloaded: new Set(),
  };
  engineMap.set(ctx, eng);
  return eng;
}

/** Update the ambient bus volume scalar (0..1), synced smoothly with tt.ambientVol. */
export function setSampleAmbientLevel(level, audioCtx = null) {
  const n = Number(level);
  ambientBusLevel = Number.isFinite(n) ? clamp(n, 0, 1) : 0.75;
  const ctx = audioCtx || getAudioContext();
  if (!ctx || ctx.state === 'closed') return;
  const eng = engineMap.get(ctx);
  if (!eng) return;
  const t = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
  const target = isMuted() ? 0 : BUS_GAINS.ambient * ambientBusLevel;
  rampTarget(eng.buses.ambient.gain, target, t, 0.12);
}

/** Fetch raw bytes once (browser only unless injected fetch exists). */
function fetchRawBytes(url) {
  if (failedUrls.has(url)) return Promise.resolve(null);
  if (rawCache.has(url)) return Promise.resolve(rawCache.get(url));
  if (rawPending.has(url)) return rawPending.get(url);
  if (typeof fetch !== 'function') return Promise.resolve(null);

  const p = fetch(url)
    .then((res) => {
      if (!res || !res.ok) {
        failedUrls.add(url);
        return null;
      }
      return res.arrayBuffer();
    })
    .then((ab) => {
      rawPending.delete(url);
      if (!ab || ab.byteLength < 64) {
        failedUrls.add(url);
        return null;
      }
      rawCache.set(url, ab);
      return ab;
    })
    .catch(() => {
      rawPending.delete(url);
      failedUrls.add(url);
      return null;
    });
  rawPending.set(url, p);
  return p;
}

/** Ensure an AudioBuffer for `url` is loaded and decoded for `ctx`. Returns buffer if ready, else kicks off async load and returns null. */
function getOrLoadBuffer(eng, url) {
  if (failedUrls.has(url)) return null;
  if (eng.buffers.has(url)) return eng.buffers.get(url);
  if (eng.decoding.has(url)) return null;
  if (typeof eng.ctx.decodeAudioData !== 'function') return null;

  const p = fetchRawBytes(url)
    .then((ab) => {
      if (!ab || eng.ctx.state === 'closed') return null;
      // Slice a copy so decodeAudioData detaching the buffer never breaks other contexts.
      const copy = ab.slice(0);
      return new Promise((resolve) => {
        try {
          const res = eng.ctx.decodeAudioData(
            copy,
            (buf) => resolve(buf || null),
            () => resolve(null),
          );
          if (res && typeof res.then === 'function') {
            res.then((buf) => resolve(buf || null), () => resolve(null));
          }
        } catch {
          resolve(null);
        }
      });
    })
    .then((buf) => {
      eng.decoding.delete(url);
      if (buf) eng.buffers.set(url, buf);
      else failedUrls.add(url);
      return buf;
    });

  eng.decoding.set(url, p);
  return null;
}

/** Pick a variant URL with 0 A.D. non-repeating shuffle, preferring already-decoded buffers when warming up. */
function pickVariant(eng, id, files) {
  if (!Array.isArray(files) || files.length === 0) return { url: null, buf: null };
  // Kick off background decode for all variants so the next call has full variety.
  const ready = [];
  for (let i = 0; i < files.length; i++) {
    const b = getOrLoadBuffer(eng, files[i]);
    if (b) ready.push({ idx: i, url: files[i], buf: b });
  }
  if (ready.length === 0) return { url: files[0], buf: null };
  if (ready.length === 1) {
    eng.lastVariant.set(id, ready[0].idx);
    return ready[0];
  }
  const prev = eng.lastVariant.get(id);
  const candidates = ready.filter((r) => r.idx !== prev);
  const pool = candidates.length > 0 ? candidates : ready;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  eng.lastVariant.set(id, pick.idx);
  return pick;
}

/** Prune expired voices and return count for a specific group id. */
function pruneVoices(eng, tNow) {
  for (const v of eng.voices) {
    if (v.killed || v.stopAt <= tNow) {
      eng.voices.delete(v);
    }
  }
}

function stopVoice(eng, v) {
  if (!v || v.killed) return;
  v.killed = true;
  eng.voices.delete(v);
  try { if (typeof v.src.stop === 'function') v.src.stop(); } catch { /* ignore */ }
  safeDisconnect(v.src);
  for (let i = 0; i < v.nodes.length; i++) safeDisconnect(v.nodes[i]);
}

/** Map spatial gain + zoom into an air-absorption low-pass cutoff Hz (far sounds feel warm & distant). */
function computeAirCutoffHz(sp, cam) {
  const g = sp ? clamp(sp.gain, 0, 1) : 1;
  const z = cam && Number.isFinite(cam.zoom) ? clamp(cam.zoom, 0.35, 3) : 1;
  const zoomOpen = clamp((z - 0.35) / 1.4, 0, 1);
  // Close & zoomed in -> full crisp 20 kHz; far edge / zoomed out -> ~1.4–5 kHz warmth.
  const clarity = clamp(Math.pow(g, 0.65) * (0.52 + 0.48 * zoomOpen), 0, 1);
  return AIR_FILTER_MIN_HZ + (AIR_FILTER_MAX_HZ - AIR_FILTER_MIN_HZ) * clarity;
}

/** Gently duck the ambient bus briefly so dramatic cues read cleanly without cranking volume. */
function triggerAmbientDuck(eng, depth, holdSec = 0.7) {
  if (!eng || !eng.ambientDuck || !(depth > 0)) return;
  const t = Number.isFinite(eng.ctx.currentTime) ? eng.ctx.currentTime : 0;
  const clamped = clamp(depth, 0, 0.6);
  const floor = 1 - clamped;
  const duckParam = eng.ambientDuck.gain;
  try {
    if (typeof duckParam.cancelScheduledValues === 'function') duckParam.cancelScheduledValues(t);
    rampTarget(duckParam, floor, t, 0.08);
    if (typeof duckParam.setTargetAtTime === 'function') {
      duckParam.setTargetAtTime(1, t + holdSec, 0.42);
    }
  } catch { /* ignore */ }
}

/**
 * Preload a small set of core high-frequency SoundGroups after the first user gesture.
 * Non-blocking and safe to call repeatedly.
 */
export function preloadCoreSoundGroups(ids = CORE_PRELOAD_GROUPS, audioCtx = null) {
  const ctx = audioCtx || getAudioContext();
  if (!ctx || ctx.state === 'closed') return;
  const eng = getEngine(ctx);
  if (!eng) return;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (eng.preloaded.has(id)) continue;
    const def = SOUND_GROUPS[id];
    if (!def || !Array.isArray(def.files)) continue;
    eng.preloaded.add(id);
    for (let j = 0; j < def.files.length; j++) {
      getOrLoadBuffer(eng, def.files[j]);
    }
  }
}

/** Test / headless helper: inject a pre-decoded AudioBuffer for a group URL into a context. */
export function registerDecodedBuffer(audioCtx, url, buffer) {
  const eng = getEngine(audioCtx);
  if (!eng || !url || !buffer) return;
  eng.buffers.set(url, buffer);
  failedUrls.delete(url);
}

/** Check whether a SoundGroup id exists in the catalog. */
export function hasSoundGroup(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(SOUND_GROUPS, id);
}

/**
 * Play a 0 A.D.-style SoundGroup if decoded and permitted by spatial culling, thresholds, and voice budget.
 * Returns `{ played: false, reason }` whenever the caller should fall back to procedural synthesis
 * (or skip silently if rate-limited / culled).
 *
 * @param {string} id
 * @param {{
 *   audioCtx?: AudioContext|null,
 *   spatial?: {wx?:number, wy?:number, x?:number, y?:number, h?:number, minGain?:number, margin?:number}|null,
 *   volume?: number,
 *   pitch?: number,
 *   minIntervalMs?: number,
 *   now?: number,
 * }} [opts]
 * @returns {{ played: boolean, reason?: string, culled?: boolean, group?: string, url?: string, gain?: number, pan?: number, cutoffHz?: number }}
 */
export function playSoundGroup(id, opts = null) {
  const def = hasSoundGroup(id) ? SOUND_GROUPS[id] : null;
  if (!def || def.loop) return { played: false, reason: 'no_group' };

  const options = opts && typeof opts === 'object' ? opts : {};
  const ctx = options.audioCtx || getAudioContext();
  if (!ctx || ctx.state === 'closed') return { played: false, reason: 'no_ctx' };
  if (typeof ctx.state === 'string' && ctx.state !== 'running') return { played: false, reason: 'suspended' };
  if (isMuted() && !options.ignoreMute) return { played: false, culled: true, reason: 'muted' };

  const eng = getEngine(ctx);
  if (!eng) return { played: false, reason: 'no_engine' };

  const isUi = def.bus === 'ui';
  const cam = isUi ? null : getAudioCamera();
  const spatialInput = options.spatial !== undefined
    ? options.spatial
    : (options.wx !== undefined || options.x !== undefined ? options : null);

  let sp = null;
  if (!isUi && spatialInput && cam) {
    sp = computeSpatial(spatialInput, cam);
    if (!sp.audible || !(sp.gain > 0)) {
      return { played: false, culled: true, reason: 'offscreen' };
    }
  }

  // Trigger background decode even if this call falls back to synth.
  const picked = pickVariant(eng, id, def.files);
  if (!picked.buf) return { played: false, reason: 'loading' };

  const tMs = Number.isFinite(options.now) ? options.now : nowMs();
  const minGap = Number.isFinite(Number(options.minIntervalMs))
    ? Math.max(0, Number(options.minIntervalMs))
    : (Number(def.thresholdMs) || 0);
  const last = eng.lastPlayedAt.get(id);
  if (minGap > 0 && last !== undefined && tMs - last < minGap) {
    return { played: false, culled: true, reason: 'threshold' };
  }

  const tCtx = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
  pruneVoices(eng, tCtx);

  const priority = Number(def.priority) || 50;
  const maxConc = Math.max(1, Number(def.maxConcurrent) || 2);
  let sameCount = 0;
  let lowestSame = null;
  for (const v of eng.voices) {
    if (v.id === id) {
      sameCount++;
      if (!lowestSame || v.gainVal < lowestSame.gainVal) lowestSame = v;
    }
  }
  if (sameCount >= maxConc) {
    if (options.minIntervalMs === 0 && lowestSame) {
      // Explicit player tap feedback always replaces an older ambient strike.
      stopVoice(eng, lowestSame);
    } else {
      return { played: false, culled: true, reason: 'group_cap' };
    }
  }

  if (eng.voices.size >= MAX_SAMPLE_VOICES) {
    let victim = null;
    for (const v of eng.voices) {
      if (!victim || v.priority < victim.priority || (v.priority === victim.priority && v.gainVal < victim.gainVal)) {
        victim = v;
      }
    }
    if (victim && victim.priority < priority) {
      stopVoice(eng, victim);
    } else {
      return { played: false, culled: true, reason: 'voice_cap' };
    }
  }

  if (typeof ctx.createBufferSource !== 'function') return { played: false, reason: 'no_source' };

  const userVol = options.volume !== undefined && Number.isFinite(Number(options.volume))
    ? clamp(Number(options.volume), 0, 2)
    : 1;
  const userPitch = options.pitch !== undefined && Number.isFinite(Number(options.pitch))
    ? clamp(Number(options.pitch), 0.5, 2)
    : 1;

  const rate = clamp(randRange(def.pitch, 1) * userPitch, 0.5, 2.2);
  const spatialGain = sp ? sp.gain : 1;
  const peakGain = clamp(randRange(def.gain, 0.35) * userVol * spatialGain, 0, 1.2);
  if (peakGain < 0.01) return { played: false, culled: true, reason: 'quiet' };

  const rawDur = Number(picked.buf.duration) > 0 ? Number(picked.buf.duration) / rate : 1.0;
  const maxDur = Number(def.maxDurSec) > 0 ? Math.min(rawDur, Number(def.maxDurSec)) : rawDur;
  const dur = Math.max(0.05, maxDur);
  const fadeIn = Math.min(Number(def.fadeInSec) || 0.008, dur * 0.25);
  const fadeOut = Math.min(Number(def.fadeOutSec) || 0.12, dur * 0.45);

  const src = ctx.createBufferSource();
  src.buffer = picked.buf;
  if (src.playbackRate) setParam(src.playbackRate, rate, tCtx);

  const env = ctx.createGain();
  setParam(env.gain, 0.0001, tCtx);
  rampLin(env.gain, peakGain, tCtx + fadeIn);
  const fadeStart = Math.max(tCtx + fadeIn + 0.01, tCtx + dur - fadeOut);
  setParam(env.gain, peakGain, fadeStart);
  rampLin(env.gain, 0.0001, tCtx + dur);

  const nodes = [env];
  let tail = src;

  let cutoffHz = AIR_FILTER_MAX_HZ;
  if (def.airFilter && sp && typeof ctx.createBiquadFilter === 'function') {
    cutoffHz = computeAirCutoffHz(sp, cam);
    if (cutoffHz < AIR_FILTER_MAX_HZ - 500) {
      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      setParam(lpf.frequency, cutoffHz, tCtx);
      if (lpf.Q) setParam(lpf.Q, 0.65, tCtx);
      tail.connect(lpf);
      tail = lpf;
      nodes.push(lpf);
    }
  }

  tail.connect(env);
  let outNode = env;
  let panVal = 0;

  if (!isUi && sp && typeof ctx.createStereoPanner === 'function') {
    const z = cam && Number.isFinite(cam.zoom) ? clamp(cam.zoom, 0.35, 3) : 1;
    const width = 0.45 + 0.55 * clamp((z - 0.6) / 1.0, 0, 1);
    panVal = clamp(sp.pan * width, -0.82, 0.82);
    const panner = ctx.createStereoPanner();
    setParam(panner.pan, panVal, tCtx);
    env.connect(panner);
    outNode = panner;
    nodes.push(panner);
  }

  const busNode = eng.buses[def.bus] || eng.buses.action;
  outNode.connect(busNode);

  const voice = {
    id, priority, gainVal: peakGain, src, nodes, stopAt: tCtx + dur + 0.04, killed: false,
  };
  eng.voices.add(voice);
  eng.lastPlayedAt.set(id, tMs);

  src.onended = () => {
    if (voice.killed) return;
    voice.killed = true;
    eng.voices.delete(voice);
    safeDisconnect(src);
    for (let i = 0; i < nodes.length; i++) safeDisconnect(nodes[i]);
  };

  if (typeof src.start === 'function') src.start(tCtx);
  if (typeof src.stop === 'function') src.stop(tCtx + dur + 0.03);

  if (def.duck && spatialGain > 0.3) {
    triggerAmbientDuck(eng, def.duck * spatialGain, Math.min(dur * 0.55, 1.2));
  }

  return { played: true, group: id, url: picked.url, gain: peakGain, pan: panVal, cutoffHz };
}

/**
 * Update a looping ambient bed on the `ambient` bus.
 * Lazily loads & starts the loop only when `targetWeight > BED_STOP_THRESHOLD`,
 * crossfades smoothly with exponential ramping, and stops cleanly when faded silent.
 *
 * @param {string} id SoundGroup id with `loop: true`
 * @param {number} weight 0..1 normalized bed energy
 * @param {{ pan?: number, cutoffHz?: number, audioCtx?: AudioContext|null }} [opts]
 */
export function setAmbientBed(id, weight, opts = null) {
  const def = hasSoundGroup(id) ? SOUND_GROUPS[id] : null;
  if (!def || !def.loop) return false;

  const options = opts && typeof opts === 'object' ? opts : {};
  const ctx = options.audioCtx || getAudioContext();
  if (!ctx || ctx.state === 'closed') return false;
  const eng = getEngine(ctx);
  if (!eng) return false;

  const tCtx = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
  const w = clamp(Number(weight) || 0, 0, 1);
  const baseGain = Array.isArray(def.gain) ? Number(def.gain[0]) || 0.2 : 0.2;
  const targetGain = isMuted() ? 0 : w * baseGain;
  const pan = clamp(Number(options.pan) || 0, -0.75, 0.75);
  const cutoffHz = Number.isFinite(Number(options.cutoffHz))
    ? clamp(Number(options.cutoffHz), 900, AIR_FILTER_MAX_HZ)
    : AIR_FILTER_MAX_HZ;

  const existing = eng.beds.get(id);
  if (targetGain <= BED_STOP_THRESHOLD) {
    if (!existing) return false;
    existing.target = 0;
    rampTarget(existing.gain.gain, 0, tCtx, BED_CROSSFADE_TC);
    if (!existing.stopTimer) {
      existing.stopTimer = setTimeout(() => {
        const cur = eng.beds.get(id);
        if (!cur || cur !== existing || cur.target > BED_STOP_THRESHOLD) return;
        eng.beds.delete(id);
        try { if (typeof cur.src.stop === 'function') cur.src.stop(); } catch { /* ignore */ }
        safeDisconnect(cur.src);
        safeDisconnect(cur.filter);
        safeDisconnect(cur.gain);
        safeDisconnect(cur.pan);
      }, 2200);
    }
    return false;
  }

  if (existing) {
    if (existing.stopTimer) {
      clearTimeout(existing.stopTimer);
      existing.stopTimer = null;
    }
    existing.target = targetGain;
    rampTarget(existing.gain.gain, targetGain, tCtx, BED_CROSSFADE_TC);
    if (existing.pan) rampTarget(existing.pan.pan, pan, tCtx, 0.35);
    if (existing.filter) rampTarget(existing.filter.frequency, cutoffHz, tCtx, 0.35);
    return true;
  }

  if (typeof ctx.state === 'string' && ctx.state !== 'running') return false;
  if (typeof ctx.createBufferSource !== 'function') return false;

  const url = def.files[0];
  const buf = getOrLoadBuffer(eng, url);
  if (!buf) return false;

  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;

  let filter = null;
  let tail = src;
  if (typeof ctx.createBiquadFilter === 'function') {
    filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    setParam(filter.frequency, cutoffHz, tCtx);
    if (filter.Q) setParam(filter.Q, 0.65, tCtx);
    tail.connect(filter);
    tail = filter;
  }

  const gain = ctx.createGain();
  setParam(gain.gain, 0.0001, tCtx);
  rampTarget(gain.gain, targetGain, tCtx, BED_CROSSFADE_TC);
  tail.connect(gain);

  let panNode = null;
  if (typeof ctx.createStereoPanner === 'function') {
    panNode = ctx.createStereoPanner();
    setParam(panNode.pan, pan, tCtx);
    gain.connect(panNode);
    panNode.connect(eng.buses.ambient);
  } else {
    gain.connect(eng.buses.ambient);
  }

  // Offset start position slightly so identical loops never phase-align when starting together.
  const offset = Number(buf.duration) > 1 ? (Math.random() * Number(buf.duration) * 0.6) : 0;
  if (typeof src.start === 'function') src.start(tCtx, offset);

  eng.beds.set(id, { src, gain, pan: panNode, filter, target: targetGain, stopTimer: null });
  return true;
}

/** Smoothly fade out and stop all active ambient beds (e.g. pause / switch to menu). */
export function silenceAllAmbientBeds(audioCtx = null) {
  const ctx = audioCtx || getAudioContext();
  if (!ctx) return;
  const eng = engineMap.get(ctx);
  if (!eng) return;
  for (const id of Array.from(eng.beds.keys())) {
    setAmbientBed(id, 0, { audioCtx: ctx });
  }
}

/** Inspect active engine counts (useful for diagnostics & tests). */
export function getSoundEngineStats(audioCtx = null) {
  const ctx = audioCtx || getAudioContext();
  if (!ctx) return { voices: 0, beds: 0, decoded: 0, failed: failedUrls.size };
  const eng = engineMap.get(ctx);
  if (!eng) return { voices: 0, beds: 0, decoded: 0, failed: failedUrls.size };
  const tCtx = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
  pruneVoices(eng, tCtx);
  return {
    voices: eng.voices.size,
    beds: eng.beds.size,
    decoded: eng.buffers.size,
    failed: failedUrls.size,
  };
}
