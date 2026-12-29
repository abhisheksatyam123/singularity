/**
 * Which map tiles changed since the last look. The simulation writes tiles in many places and marks only some of them,
 * so all are compared; that is a few milliseconds of the worker's time, not of the page's.
 */
const plain = (v) => v === null || typeof v !== 'object';

/** @param {{tiles:object[]}} map */
export function createTileDiff(map) {
  let keys = [], values = [];

  function remember(i, tile) {
    keys[i] = Object.keys(tile);
    values[i] = keys[i].map((k) => (plain(tile[k]) ? tile[k] : JSON.stringify(tile[k])));
  }
  function same(i, tile) {
    const had = keys[i], v = values[i];
    if (!had) return false;
    let n = 0;
    for (const k in tile) {
      if (had[n] !== k) return false;
      const x = tile[k];
      if (!(plain(x) ? Object.is(x, v[n]) : JSON.stringify(x) === v[n])) return false;
      n++;
    }
    return n === had.length;
  }

  map.tiles.forEach((t, i) => remember(i, t));
  return {
    /** [index, tile, index, tile, ...] */
    changes({ tiles }) {
      const out = [];
      for (let i = 0; i < tiles.length; i++) {
        if (same(i, tiles[i])) continue;
        remember(i, tiles[i]);
        out.push(i, tiles[i]);
      }
      return out;
    },
    /** Send every tile next time. */
    forget() { keys = []; values = []; },
  };
}
