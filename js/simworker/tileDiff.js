/**
 * Which map tiles changed since the last look.
 * Avoids `Object.keys()` and `JSON.stringify()` on unchanged primitives and flat nested
 * objects (e.g. `farmland`, `signal`, `building`, `turnRules`), falling back to JSON only
 * for deep nested objects. Reuses per-tile key/value arrays on update.
 */
const isPlain = (v) => v === null || typeof v !== 'object';

function isFlatObj(obj) {
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) if (!isPlain(obj[i])) return false;
    return true;
  }
  for (const k in obj) {
    if (!isPlain(obj[k])) return false;
  }
  return true;
}

function snapshotValue(v) {
  if (isPlain(v)) return v;
  if (isFlatObj(v)) {
    if (Array.isArray(v)) {
      return { __tdArr: true, v: v.slice() };
    }
    const keys = [];
    const vals = [];
    for (const k in v) {
      keys.push(k);
      vals.push(v[k]);
    }
    return { __tdFlat: true, keys, vals };
  }
  return { __tdJson: true, s: JSON.stringify(v) };
}

function sameValue(live, snap) {
  if (isPlain(live)) return isPlain(snap) && Object.is(live, snap);
  if (isPlain(snap)) return false;
  if (snap.__tdArr) {
    if (!Array.isArray(live) || live.length !== snap.v.length) return false;
    for (let i = 0; i < live.length; i++) {
      if (!Object.is(live[i], snap.v[i])) return false;
    }
    return true;
  }
  if (snap.__tdFlat) {
    if (typeof live !== 'object' || live === null || Array.isArray(live)) return false;
    const sk = snap.keys;
    const sv = snap.vals;
    let n = 0;
    for (const k in live) {
      if (sk[n] !== k || !Object.is(live[k], sv[n])) return false;
      n++;
    }
    return n === sk.length;
  }
  if (snap.__tdJson) {
    return JSON.stringify(live) === snap.s;
  }
  return false;
}

/** Tiles compared per call. Larger maps take several calls (512 x 512: four, 0.4 s) instead of a long pause each time. */
const TILES_PER_CALL = 65536;

/** @param {{tiles:object[]}} map */
export function createTileDiff(map) {
  let keys = [];
  let values = [];
  let prevLen = 0;
  let next = 0;

  function remember(i, tile) {
    let kArr = keys[i];
    let vArr = values[i];
    if (!kArr) {
      kArr = [];
      vArr = [];
      keys[i] = kArr;
      values[i] = vArr;
    }
    let n = 0;
    for (const k in tile) {
      kArr[n] = k;
      vArr[n] = snapshotValue(tile[k]);
      n++;
    }
    kArr.length = n;
    vArr.length = n;
  }

  function same(i, tile) {
    const had = keys[i];
    const v = values[i];
    if (!had) return false;
    let n = 0;
    for (const k in tile) {
      if (had[n] !== k) return false;
      if (!sameValue(tile[k], v[n])) return false;
      n++;
    }
    return n === had.length;
  }

  if (map && Array.isArray(map.tiles)) {
    prevLen = map.tiles.length;
    for (let i = 0; i < prevLen; i++) remember(i, map.tiles[i]);
  }

  return {
    /** [index, tile, index, tile, ...] */
    changes({ tiles }) {
      const out = [];
      const len = tiles.length;
      if (len < prevLen) {
        keys.length = len;
        values.length = len;
      }
      prevLen = len;
      const all = !keys.length || len <= TILES_PER_CALL, from = all || next >= len ? 0 : next;
      next = all ? 0 : from + TILES_PER_CALL;
      for (let i = from, end = all ? len : Math.min(len, next); i < end; i++) {
        const t = tiles[i];
        if (same(i, t)) continue;
        remember(i, t);
        out.push(i, t);
      }
      return out;
    },
    /** Send every tile next time. */
    forget() {
      keys = [];
      values = [];
      prevLen = 0;
    },
  };
}
