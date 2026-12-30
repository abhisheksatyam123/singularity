/**
 * 0 A.D.-inspired dynamic BattleDetection hysteresis + MusicController.
 *
 * - `BattleDetection`: 1-Hz rolling `Float32Array(8)` damage ring buffer with hysteresis
 *   (`PEACE` <-> `BATTLE`), avoiding rapid music flicker on single-hit raids. Can also
 *   read delta counts from `state._civAttackAlerts` when present.
 * - `MusicController`: lazy-streaming track player wired to the shared `sfx.js` /
 *   `soundEngine.js` Web Audio root destination with smooth crossfade and a permanent
 *   `failedUrls` skip set. Ships with empty default playlists so no 404 requests are fired
 *   until music files are explicitly registered.
 *
 * Safe headless no-op in Node / test environments. Never throws.
 */
import { getAudioContext, getMasterGain, isMuted } from './sfx.js';

export const MUSIC_STATES = Object.freeze({
  OFF: 'off',
  MENU: 'menu',
  PEACE: 'peace',
  BATTLE: 'battle',
  VICTORY: 'victory',
  DEFEAT: 'defeat',
});

export const DEFAULT_MUSIC_TRACKS = Object.freeze({
  [MUSIC_STATES.MENU]: Object.freeze([]),
  [MUSIC_STATES.PEACE]: Object.freeze([]),
  [MUSIC_STATES.BATTLE]: Object.freeze([]),
  [MUSIC_STATES.VICTORY]: Object.freeze([]),
  [MUSIC_STATES.DEFEAT]: Object.freeze([]),
});

const failedMusicUrls = new Set();

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function rampTarget(param, val, t, tc) {
  if (!param) return;
  try {
    if (typeof param.setTargetAtTime === 'function') param.setTargetAtTime(val, t, tc);
    else if (typeof param.linearRampToValueAtTime === 'function') param.linearRampToValueAtTime(val, t + tc);
    else param.value = val;
  } catch { /* ignore */ }
}

/**
 * Lightweight 0 A.D. `BattleDetection.js` hysteresis state machine using a
 * pre-allocated `Float32Array(8)` ring buffer updated at ~1 Hz.
 */
export class BattleDetection {
  constructor(opts = {}) {
    const len = Number.isInteger(opts.recordLength) && opts.recordLength > 0 ? opts.recordLength : 8;
    this.record = new Float32Array(len);
    this.head = 0;
    this.intervalSec = Number.isFinite(opts.intervalSec) && opts.intervalSec > 0 ? opts.intervalSec : 1.0;
    this.damageRateThreshold = Number.isFinite(opts.damageRateThreshold) && opts.damageRateThreshold > 0
      ? opts.damageRateThreshold
      : 10;
    this.battleThreshold = Number.isFinite(opts.battleThreshold) ? opts.battleThreshold : 3;
    this.peaceThreshold = Number.isFinite(opts.peaceThreshold) ? opts.peaceThreshold : 1;
    this.alertnessMax = Number.isFinite(opts.alertnessMax) && opts.alertnessMax > 0 ? opts.alertnessMax : 6;
    this.pendingDamage = 0;
    this.elapsedSec = 0;
    this.alertness = 0;
    this.state = 'PEACE';
    this._lastWarTotal = null;
    this._lastAlertCount = null;
  }

  recordDamage(amount) {
    const v = Number(amount);
    if (Number.isFinite(v) && v > 0) this.pendingDamage += v;
  }

  syncFromState(state, playerFactionId = 1) {
    if (!state || typeof state !== 'object') return;
    const stats = state.civWarStats;
    const byFaction = stats && typeof stats === 'object' ? stats.byFaction : null;
    const entry = byFaction ? (byFaction[playerFactionId] || byFaction[String(playerFactionId)]) : null;
    if (entry && typeof entry === 'object') {
      const total = (Number(entry.damageDealt) || 0)
        + (Number(entry.damageTaken) || 0)
        + (Number(entry.kills) || 0) * 25
        + (Number(entry.deaths) || 0) * 25;
      if (this._lastWarTotal !== null && total > this._lastWarTotal) {
        this.pendingDamage += total - this._lastWarTotal;
      }
      this._lastWarTotal = total;
    }

    const alerts = state._civAttackAlerts;
    if (alerts) {
      const count = Number.isFinite(alerts.count) ? alerts.count
        : Number.isFinite(alerts.seq) ? alerts.seq
          : Array.isArray(alerts) ? alerts.length : null;
      if (count !== null) {
        if (this._lastAlertCount !== null && count > this._lastAlertCount) {
          this.pendingDamage += (count - this._lastAlertCount) * this.damageRateThreshold * 2;
        }
        this._lastAlertCount = count;
      }
    }
  }

  step(dtSec = 1) {
    const dt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
    this.elapsedSec += dt;
    while (this.elapsedSec >= this.intervalSec) {
      this.elapsedSec -= this.intervalSec;
      this.record[this.head] = this.pendingDamage;
      this.head = (this.head + 1) % this.record.length;
      this.pendingDamage = 0;

      let sum = 0;
      for (let i = 0; i < this.record.length; i++) sum += this.record[i];
      const rate = sum / (this.record.length * this.intervalSec);

      if (rate > this.damageRateThreshold) {
        this.alertness = Math.min(this.alertnessMax, this.alertness + 1);
      } else if (this.alertness > 0) {
        this.alertness = Math.max(0, this.alertness - 1);
      }

      if (this.alertness >= this.battleThreshold) this.state = 'BATTLE';
      else if (this.alertness <= this.peaceThreshold) this.state = 'PEACE';
    }
    return this.state;
  }

  reset() {
    this.record.fill(0);
    this.head = 0;
    this.pendingDamage = 0;
    this.elapsedSec = 0;
    this.alertness = 0;
    this.state = 'PEACE';
    this._lastWarTotal = null;
    this._lastAlertCount = null;
  }
}

/**
 * Dynamic music state controller reusing the shared Web Audio destination from `sfx.js`.
 * Smoothly crossfades via a dedicated `musicGain` node and never throws or spams 404s
 * when no tracks are registered.
 */
export class MusicController {
  constructor(opts = {}) {
    this.tracks = {
      [MUSIC_STATES.MENU]: [...(opts.tracks?.[MUSIC_STATES.MENU] || DEFAULT_MUSIC_TRACKS[MUSIC_STATES.MENU])],
      [MUSIC_STATES.PEACE]: [...(opts.tracks?.[MUSIC_STATES.PEACE] || DEFAULT_MUSIC_TRACKS[MUSIC_STATES.PEACE])],
      [MUSIC_STATES.BATTLE]: [...(opts.tracks?.[MUSIC_STATES.BATTLE] || DEFAULT_MUSIC_TRACKS[MUSIC_STATES.BATTLE])],
      [MUSIC_STATES.VICTORY]: [...(opts.tracks?.[MUSIC_STATES.VICTORY] || DEFAULT_MUSIC_TRACKS[MUSIC_STATES.VICTORY])],
      [MUSIC_STATES.DEFEAT]: [...(opts.tracks?.[MUSIC_STATES.DEFEAT] || DEFAULT_MUSIC_TRACKS[MUSIC_STATES.DEFEAT])],
    };
    this.volume = Number.isFinite(opts.volume) ? clamp(opts.volume, 0, 1) : 0.28;
    this.fadeSec = Number.isFinite(opts.fadeSec) && opts.fadeSec > 0 ? opts.fadeSec : 0.6;
    this.audioCtx = opts.audioCtx || null;
    this.detector = opts.detector || new BattleDetection();
    this._fetcher = typeof opts.fetcher === 'function' ? opts.fetcher : null;
    this.enabled = true;
    this.locked = false;
    this.currentState = MUSIC_STATES.OFF;
    this.currentUrl = null;
    this._gainNode = null;
    this._sourceNode = null;
    this._buffers = new Map();
    this._trackIdx = Object.create(null);
    this._lastUpdateMs = -Infinity;
    this._loadToken = 0;
  }

  getState() {
    return this.currentState;
  }

  setTracks(state, urls) {
    if (!Object.prototype.hasOwnProperty.call(this.tracks, state) || !Array.isArray(urls)) return;
    this.tracks[state] = urls.filter((u) => typeof u === 'string' && u.length > 0);
    this._trackIdx[state] = 0;
  }

  setVolume(level) {
    const v = Number(level);
    this.volume = Number.isFinite(v) ? clamp(v, 0, 1) : 0.28;
    this._applyGain();
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) this.silence();
    else this._applyGain();
  }

  _resolveCtx() {
    const ctx = this.audioCtx || getAudioContext();
    if (!ctx || ctx.state === 'closed' || typeof ctx.createGain !== 'function') return null;
    return ctx;
  }

  _ensureGain(ctx) {
    if (this._gainNode) return this._gainNode;
    const gain = ctx.createGain();
    const t = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
    const target = !this.enabled || isMuted() || this.currentState === MUSIC_STATES.OFF ? 0 : this.volume;
    try {
      if (gain.gain && typeof gain.gain.setValueAtTime === 'function') gain.gain.setValueAtTime(target, t);
      else if (gain.gain) gain.gain.value = target;
    } catch { /* ignore */ }
    const sharedCtx = getAudioContext();
    const sharedMaster = getMasterGain();
    const dest = sharedCtx && ctx === sharedCtx && sharedMaster ? sharedMaster : ctx.destination;
    if (dest && typeof gain.connect === 'function') {
      try { gain.connect(dest); } catch { /* ignore */ }
    }
    this._gainNode = gain;
    return gain;
  }

  _applyGain() {
    const ctx = this._resolveCtx();
    if (!ctx || !this._gainNode) return;
    const t = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
    const target = !this.enabled || isMuted() || this.currentState === MUSIC_STATES.OFF ? 0 : this.volume;
    rampTarget(this._gainNode.gain, target, t, this.fadeSec);
  }

  _pickUrl(state) {
    const list = this.tracks[state];
    if (!Array.isArray(list) || list.length === 0) return null;
    const startIdx = this._trackIdx[state] || 0;
    for (let i = 0; i < list.length; i++) {
      const idx = (startIdx + i) % list.length;
      const url = list[idx];
      if (!failedMusicUrls.has(url)) {
        this._trackIdx[state] = (idx + 1) % list.length;
        return url;
      }
    }
    return null;
  }

  _stopSource() {
    const src = this._sourceNode;
    this._sourceNode = null;
    if (src) {
      try { if (typeof src.stop === 'function') src.stop(); } catch { /* ignore */ }
      try { if (typeof src.disconnect === 'function') src.disconnect(); } catch { /* ignore */ }
    }
  }

  setState(nextState) {
    if (this.locked || nextState === this.currentState) return false;
    if (!Object.values(MUSIC_STATES).includes(nextState)) return false;
    this.currentState = nextState;
    this._loadToken++;
    if (nextState === MUSIC_STATES.OFF || !this.enabled) {
      this.silence();
      return true;
    }
    const url = this._pickUrl(nextState);
    this.currentUrl = url;
    if (!url) {
      this._applyGain();
      return true;
    }
    const token = this._loadToken;
    this._startUrl(url, nextState === MUSIC_STATES.PEACE || nextState === MUSIC_STATES.BATTLE || nextState === MUSIC_STATES.MENU, token);
    return true;
  }

  async _startUrl(url, loop, token) {
    const ctx = this._resolveCtx();
    if (!ctx || typeof ctx.decodeAudioData !== 'function') return;
    let buf = this._buffers.get(url) || null;
    if (!buf) {
      const doFetch = this._fetcher || (typeof fetch === 'function' ? fetch : null);
      if (!doFetch || failedMusicUrls.has(url)) return;
      try {
        const res = await doFetch(url);
        if (!res || !res.ok) {
          failedMusicUrls.add(url);
          return;
        }
        const raw = await res.arrayBuffer();
        buf = await ctx.decodeAudioData(raw);
        if (buf) this._buffers.set(url, buf);
      } catch {
        failedMusicUrls.add(url);
        return;
      }
    }
    if (token !== this._loadToken || !buf || !this.enabled) return;
    try {
      const gain = this._ensureGain(ctx);
      this._stopSource();
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = Boolean(loop);
      src.connect(gain);
      src.start(0);
      this._sourceNode = src;
      this._applyGain();
    } catch { /* ignore */ }
  }

  updateFromBattle(state, opts = {}) {
    if (!this.enabled || opts.paused) return this.currentState;
    const now = Number.isFinite(opts.nowMs)
      ? opts.nowMs
      : (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
    const dtSec = Number.isFinite(opts.dtSec)
      ? opts.dtSec
      : (this._lastUpdateMs === -Infinity ? 0 : (now - this._lastUpdateMs) / 1000);
    if (this._lastUpdateMs !== -Infinity && now - this._lastUpdateMs < 950) {
      return this.currentState;
    }
    this._lastUpdateMs = now;
    this.detector.syncFromState(state, opts.playerFactionId ?? 1);
    const mood = this.detector.step(dtSec > 0 ? dtSec : 1);
    if (this.currentState === MUSIC_STATES.VICTORY || this.currentState === MUSIC_STATES.DEFEAT) {
      return this.currentState;
    }
    this.setState(mood === 'BATTLE' ? MUSIC_STATES.BATTLE : MUSIC_STATES.PEACE);
    return this.currentState;
  }

  silence() {
    this._loadToken++;
    this._stopSource();
    this.currentUrl = null;
    const ctx = this._resolveCtx();
    if (ctx && this._gainNode) {
      const t = Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
      rampTarget(this._gainNode.gain, 0, t, 0.25);
    }
  }

  dispose() {
    this.silence();
    if (this._gainNode && typeof this._gainNode.disconnect === 'function') {
      try { this._gainNode.disconnect(); } catch { /* ignore */ }
    }
    this._gainNode = null;
    this._buffers.clear();
  }
}

/**
 * Lazy-initialized bridge connecting `BattleDetection` + `MusicController` to civ
 * combat/attack state updates (`state._civAttackAlerts`, `state.civWarStats`, or explicit
 * `damageDelta`). Safe no-op in headless/Node/muted contexts; never throws or triggers
 * autoplay errors.
 *
 * @param {{
 *   controller?: MusicController,
 *   detector?: BattleDetection,
 *   detectorOpts?: object,
 *   tracks?: Record<string, string[]>,
 *   volume?: number,
 *   fadeSec?: number,
 *   playerFactionId?: number,
 *   audioCtx?: any,
 *   fetcher?: typeof fetch,
 *   enabled?: boolean,
 * }} [opts]
 */
export function createCivMusicBridge(opts = {}) {
  let controller = opts.controller || null;
  let detector = opts.detector || (controller ? controller.detector : null);
  let enabled = opts.enabled !== false;
  let volume = opts.volume;
  let pendingState = null;
  const pendingTracks = new Map();
  const defaultFactionId = opts.playerFactionId ?? 1;

  const ensureDetector = () => {
    if (!detector) {
      detector = new BattleDetection(opts.detectorOpts || {});
    }
    return detector;
  };

  const ensureController = () => {
    if (!controller) {
      const det = ensureDetector();
      controller = new MusicController({
        detector: det,
        tracks: opts.tracks,
        volume,
        fadeSec: opts.fadeSec,
        audioCtx: opts.audioCtx,
        fetcher: opts.fetcher,
      });
      if (!enabled) controller.setEnabled(false);
      for (const [st, urls] of pendingTracks.entries()) {
        controller.setTracks(st, urls);
      }
      pendingTracks.clear();
      if (pendingState !== null) {
        controller.setState(pendingState);
        pendingState = null;
      }
    }
    return controller;
  };

  return {
    get initialized() { return controller !== null; },

    getState() {
      return controller ? controller.getState() : (pendingState ?? MUSIC_STATES.OFF);
    },

    getDetector() {
      return ensureDetector();
    },

    getController() {
      return ensureController();
    },

    setTracks(state, urls) {
      try {
        if (controller) controller.setTracks(state, urls);
        else pendingTracks.set(state, urls);
      } catch { /* safe no-op */ }
    },

    setVolume(level) {
      volume = level;
      try {
        if (controller) controller.setVolume(level);
      } catch { /* safe no-op */ }
    },

    setEnabled(next) {
      enabled = Boolean(next);
      try {
        if (controller) controller.setEnabled(enabled);
      } catch { /* safe no-op */ }
    },

    setState(nextState) {
      try {
        if (controller) return controller.setState(nextState);
        if (Object.values(MUSIC_STATES).includes(nextState)) {
          pendingState = nextState;
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },

    recordDamage(amount) {
      try {
        ensureDetector().recordDamage(amount);
      } catch { /* safe no-op */ }
    },

    /**
     * Advance battle detection & music state safely.
     * @param {any} state
     * @param {number|{ nowMs?: number, dtSec?: number, damageDelta?: number, playerFactionId?: number, muted?: boolean, paused?: boolean }} [nowMsOrOpts]
     * @param {{ nowMs?: number, dtSec?: number, damageDelta?: number, playerFactionId?: number, muted?: boolean, paused?: boolean }} [extraOpts]
     * @returns {string} current music state
     */
    update(state, nowMsOrOpts, extraOpts) {
      try {
        const uopts = typeof nowMsOrOpts === 'number'
          ? { ...(extraOpts || {}), nowMs: nowMsOrOpts }
          : { ...(nowMsOrOpts || {}), ...(extraOpts || {}) };
        if (!enabled || uopts.paused || uopts.muted || isMuted()) {
          if (controller) controller.silence();
          return controller ? controller.getState() : MUSIC_STATES.OFF;
        }
        const mc = ensureController();
        if (Number.isFinite(uopts.damageDelta) && uopts.damageDelta > 0) {
          mc.detector.recordDamage(uopts.damageDelta);
        }
        return mc.updateFromBattle(state, {
          nowMs: uopts.nowMs,
          dtSec: uopts.dtSec,
          playerFactionId: uopts.playerFactionId ?? defaultFactionId,
          paused: false,
        });
      } catch {
        return controller ? controller.getState() : MUSIC_STATES.OFF;
      }
    },

    silence() {
      try {
        if (controller) controller.silence();
      } catch { /* safe no-op */ }
    },

    dispose() {
      try {
        if (controller) controller.dispose();
      } catch { /* safe no-op */ }
      controller = null;
      detector = null;
    },
  };
}

/** Test helper: clear globally memoized failed URLs. */
export function resetFailedMusicUrls() {
  failedMusicUrls.clear();
}
