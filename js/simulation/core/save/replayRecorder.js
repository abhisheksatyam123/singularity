/**
 * 0 A.D.-style deterministic command replay recorder, serializer, and playback cursor.
 *
 * Records compact `{ t, f, c, a }` command entries (`tick`, `factionId`, `cmd`, `args`),
 * match metadata header (`version`, `seed`, `map`, `settings`), and optional periodic
 * state checksum checkpoints for desync / bug reproduction.
 *
 * Pure simulation module: zero DOM, zero clock, zero Math.random.
 */

export const REPLAY_FORMAT_VERSION = 1;
export const DEFAULT_CHECKSUM_INTERVAL = 300;
export const DEFAULT_MAX_COMMANDS = 100000;

let activeReplayRecorder = null;

/**
 * Attach a replay recorder as the active global recorder (used by commandBus glue).
 * Pass `null`/`undefined` to clear. Returns the attached recorder or `null`.
 * @param {object|null|undefined} recorder
 */
export function attachReplayRecorder(recorder) {
  if (!recorder || typeof recorder !== 'object' || !Array.isArray(recorder.commands)) {
    activeReplayRecorder = null;
    return null;
  }
  activeReplayRecorder = recorder;
  return activeReplayRecorder;
}

/**
 * Detach and return the currently active replay recorder (or `null`).
 */
export function detachReplayRecorder() {
  const prev = activeReplayRecorder;
  activeReplayRecorder = null;
  return prev;
}

/**
 * Return the currently active replay recorder (or `null`).
 */
export function getActiveReplayRecorder() {
  return activeReplayRecorder;
}

function cloneArgs(args) {
  if (args === undefined || args === null) return null;
  if (typeof args !== 'object') return args;
  return JSON.parse(JSON.stringify(args));
}

/**
 * Create a new replay recorder.
 *
 * @param {{
 *   version?: number,
 *   seed?: number,
 *   map?: { width?: number, height?: number, presetId?: string|null }|null,
 *   settings?: Record<string, any>|null,
 *   checksumInterval?: number,
 *   maxCommands?: number,
 * }} [opts]
 */
export function createReplayRecorder(opts = {}) {
  const mapInfo = opts.map && typeof opts.map === 'object'
    ? {
      width: Number.isInteger(opts.map.width) ? opts.map.width : 0,
      height: Number.isInteger(opts.map.height) ? opts.map.height : 0,
      presetId: typeof opts.map.presetId === 'string' ? opts.map.presetId : null,
    }
    : null;
  return {
    header: {
      version: Number.isInteger(opts.version) ? opts.version : REPLAY_FORMAT_VERSION,
      seed: Number.isFinite(opts.seed) ? (opts.seed | 0) : 0,
      map: mapInfo,
      settings: opts.settings && typeof opts.settings === 'object' ? cloneArgs(opts.settings) : {},
      checksumInterval: Number.isInteger(opts.checksumInterval) && opts.checksumInterval > 0
        ? opts.checksumInterval
        : DEFAULT_CHECKSUM_INTERVAL,
    },
    commands: [],
    checksums: [],
    maxCommands: Number.isInteger(opts.maxCommands) && opts.maxCommands > 0
      ? opts.maxCommands
      : DEFAULT_MAX_COMMANDS,
    truncated: false,
  };
}

/**
 * Append one deterministic player/AI command entry `{ t, f, c, a }`.
 *
 * @param {object|null|undefined} recorder
 * @param {number} tick
 * @param {number|string|null} factionId
 * @param {string} cmd
 * @param {any} [args=null]
 * @returns {boolean}
 */
export function recordReplayCommand(recorder, tick, factionId, cmd, args = null) {
  if (!recorder || !Array.isArray(recorder.commands) || typeof cmd !== 'string' || !cmd) {
    return false;
  }
  if (recorder.commands.length >= (recorder.maxCommands || DEFAULT_MAX_COMMANDS)) {
    recorder.truncated = true;
    return false;
  }
  recorder.commands.push({
    t: Math.max(0, tick | 0),
    f: factionId ?? null,
    c: cmd,
    a: cloneArgs(args),
  });
  return true;
}

/**
 * Record a periodic checksum checkpoint `{ t, h }` for desync verification during playback.
 * @param {object|null|undefined} recorder
 * @param {number} tick
 * @param {number|string} checksum
 * @returns {boolean}
 */
export function recordReplayChecksum(recorder, tick, checksum) {
  if (!recorder || !Array.isArray(recorder.checksums)) return false;
  const t = Math.max(0, tick | 0);
  const h = typeof checksum === 'number' ? (checksum >>> 0) : String(checksum);
  recorder.checksums.push({ t, h });
  return true;
}

/**
 * Serialize a replay recorder (or loaded replay object) to compact JSON.
 * @param {object} replay
 * @returns {string}
 */
export function serializeReplay(replay) {
  if (!replay || typeof replay !== 'object' || !replay.header || !Array.isArray(replay.commands)) {
    throw new Error('Invalid replay object');
  }
  const payload = {
    header: replay.header,
    commands: replay.commands,
    checksums: Array.isArray(replay.checksums) ? replay.checksums : [],
  };
  if (replay.truncated) payload.truncated = true;
  return JSON.stringify(payload);
}

/**
 * Parse and validate a serialized replay JSON string.
 * @param {string} json
 * @returns {{ header: object, commands: object[], checksums: object[], truncated: boolean }}
 */
export function deserializeReplay(json) {
  if (typeof json !== 'string' || json.length === 0) {
    throw new Error('Replay JSON must be a non-empty string');
  }
  const parsed = JSON.parse(json);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid replay payload');
  }
  const header = parsed.header;
  if (!header || typeof header !== 'object' || !Number.isInteger(header.version)) {
    throw new Error('Invalid replay header');
  }
  if (header.version > REPLAY_FORMAT_VERSION) {
    throw new Error(`Unsupported replay version ${header.version}`);
  }
  if (!Array.isArray(parsed.commands)) {
    throw new Error('Invalid replay commands array');
  }
  const commands = [];
  for (let i = 0; i < parsed.commands.length; i++) {
    const e = parsed.commands[i];
    if (!e || typeof e !== 'object' || typeof e.c !== 'string' || !Number.isInteger(e.t) || e.t < 0) {
      throw new Error(`Invalid replay command at index ${i}`);
    }
    commands.push({ t: e.t, f: e.f ?? null, c: e.c, a: e.a ?? null });
  }
  const checksums = [];
  if (Array.isArray(parsed.checksums)) {
    for (let i = 0; i < parsed.checksums.length; i++) {
      const cp = parsed.checksums[i];
      if (!cp || typeof cp !== 'object' || !Number.isInteger(cp.t) || cp.t < 0) continue;
      checksums.push({ t: cp.t, h: cp.h });
    }
  }
  return {
    header: {
      version: header.version,
      seed: Number.isFinite(header.seed) ? (header.seed | 0) : 0,
      map: header.map && typeof header.map === 'object' ? { ...header.map } : null,
      settings: header.settings && typeof header.settings === 'object' ? cloneArgs(header.settings) : {},
      checksumInterval: Number.isInteger(header.checksumInterval) && header.checksumInterval > 0
        ? header.checksumInterval
        : DEFAULT_CHECKSUM_INTERVAL,
    },
    commands,
    checksums,
    truncated: Boolean(parsed.truncated),
  };
}

/**
 * Alias for `deserializeReplay(json)`: parse and validate a serialized replay JSON string.
 * @param {string} json
 */
export function parseReplay(json) {
  return deserializeReplay(json);
}

function normalizeChecksum(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value >>> 0;
  if (typeof value === 'string') return value;
  return value ?? null;
}

function lookupExpectedChecksum(expectedByTick, tick) {
  if (!expectedByTick) return { found: false, value: null };
  if (expectedByTick instanceof Map) {
    return expectedByTick.has(tick)
      ? { found: true, value: expectedByTick.get(tick) }
      : { found: false, value: null };
  }
  if (Array.isArray(expectedByTick)) {
    for (let i = 0; i < expectedByTick.length; i++) {
      const e = expectedByTick[i];
      if (Array.isArray(e) && (e[0] | 0) === tick) return { found: true, value: e[1] };
      if (e && typeof e === 'object' && Number.isInteger(e.t) && e.t === tick) {
        return { found: true, value: e.h };
      }
    }
    return { found: false, value: null };
  }
  if (typeof expectedByTick === 'object') {
    if (Object.prototype.hasOwnProperty.call(expectedByTick, tick)) {
      return { found: true, value: expectedByTick[tick] };
    }
    const key = String(tick);
    if (Object.prototype.hasOwnProperty.call(expectedByTick, key)) {
      return { found: true, value: expectedByTick[key] };
    }
  }
  return { found: false, value: null };
}

/**
 * Verify a replay's recorded checksum checkpoints against expected checksums keyed by tick.
 * Accepts a `Map`, plain object `{ [tick]: checksum }`, or array of `{ t, h }` / `[tick, checksum]`.
 *
 * @param {{ checksums?: Array<{ t: number, h: number|string }> }} replay
 * @param {Map<number, number|string>|Record<string, number|string>|Array<any>} expectedByTick
 * @returns {{ ok: boolean, checked: number, matched: number, missing: number, mismatches: Array<{ tick: number, recorded: any, expected: any }> }}
 */
export function verifyReplayChecksums(replay, expectedByTick) {
  const checksums = Array.isArray(replay?.checksums) ? replay.checksums : [];
  let checked = 0;
  let matched = 0;
  let missing = 0;
  const mismatches = [];

  for (let i = 0; i < checksums.length; i++) {
    const cp = checksums[i];
    if (!cp || !Number.isInteger(cp.t)) continue;
    const hit = lookupExpectedChecksum(expectedByTick, cp.t);
    if (!hit.found) {
      missing++;
      continue;
    }
    checked++;
    const recorded = normalizeChecksum(cp.h);
    const expected = normalizeChecksum(hit.value);
    if (recorded === expected) matched++;
    else mismatches.push({ tick: cp.t, recorded, expected });
  }

  return {
    ok: mismatches.length === 0,
    checked,
    matched,
    missing,
    mismatches,
  };
}

/**
 * Create a deterministic playback cursor over a replay's commands and checkpoints.
 * @param {{ header: object, commands: object[], checksums?: object[] }} replay
 */
export function createReplayPlayer(replay) {
  if (!replay || !Array.isArray(replay.commands)) {
    throw new Error('Invalid replay passed to createReplayPlayer');
  }
  const commands = replay.commands;
  const checkpoints = new Map();
  if (Array.isArray(replay.checksums)) {
    for (let i = 0; i < replay.checksums.length; i++) {
      const cp = replay.checksums[i];
      if (cp && Number.isInteger(cp.t)) checkpoints.set(cp.t, cp.h);
    }
  }
  let cursor = 0;

  return {
    header: replay.header,
    isDone() { return cursor >= commands.length; },
    remaining() { return commands.length - cursor; },
    peek() { return cursor < commands.length ? commands[cursor] : null; },
    nextTick() { return cursor < commands.length ? commands[cursor].t : Infinity; },
    drainTick(tick, out = []) {
      out.length = 0;
      const limit = tick | 0;
      while (cursor < commands.length && commands[cursor].t <= limit) {
        out.push(commands[cursor++]);
      }
      return out;
    },
    getCheckpoint(tick) {
      const key = tick | 0;
      return checkpoints.has(key) ? checkpoints.get(key) : null;
    },
    reset() { cursor = 0; },
  };
}
