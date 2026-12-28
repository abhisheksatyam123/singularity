/** Natural terrain only, before settlements. Cardinal connectivity matches A*:
 * two diamonds meeting at a corner do not make a walking route. */
export function cleanCampaignShore(map, water) {
  const { width: w, height: h, tiles } = map;
  const seen = new Uint8Array(tiles.length);
  const queue = new Int32Array(tiles.length);
  const limit = water ? 5 : 16;
  const matches = i => (tiles[i].terrain === 'water') === water;
  let tail = 0;
  function visit(i) {
    if (!seen[i] && matches(i)) {
      seen[i] = 1;
      queue[tail++] = i;
    }
  }
  let changed = 0;
  for (let start = 0; start < tiles.length; start++) {
    if (seen[start] || !matches(start)) continue;
    tail = 0;
    visit(start);
    let edge = false;
    for (let head = 0; head < tail; head++) {
      const i = queue[head], x = i % w;
      if (!x || x === w - 1 || i < w || i >= w * (h - 1)) edge = true;
      if (x) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (i >= w) visit(i - w);
      if (i < w * (h - 1)) visit(i + w);
    }
    // Leave sea inlets at map edges alone. Never erase the entire map.
    if (tail > limit || tail === tiles.length || (water && edge)) continue;
    for (let j = 0; j < tail; j++) {
      const tile = tiles[queue[j]];
      tile.terrain = water ? 'grass' : 'water';
      tile.height = water ? 1 : 0;
    }
    changed += tail;
  }
  return changed;
}
