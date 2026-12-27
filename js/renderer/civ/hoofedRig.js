/**
 * Pixel-grid tools for the hoofed animals (pixelHoofed.js): hand-drawn parts are stamped on a small grid, jointed legs
 * are drawn between them, then the 1 px outline is added. Pure and deterministic: no DOM, no Math.random.
 * Coordinates are local to the animal: x = 0 is the anchor column, y = 0 the row the hooves stand on, up is negative.
 */

/** Every colour exists in PALETTE or RAMPS of pixelSprites.js. */
export const HOOFED_PALETTE = Object.freeze({
  o: '#2b1d16', // 1 px dark outline (PALETTE.o)
  e: '#1a1210', // eye / nose tip / hoof (PALETTE.e)
  n: '#241a18', // dark hoof / horn / stripe (RAMPS neutral)
  // deer & fawn warm russet ramp
  h: '#e2c08a', // sunlit back highlight (RAMPS wood)
  l: '#c98545', // sunlit russet coat (PALETTE.l)
  b: '#a5622f', // mid russet coat (PALETTE.b)
  d: '#74411f', // shaded russet / far leg (PALETTE.d)
  r: '#5c3820', // deep russet shadow (RAMPS wood)
  // cream, white & antler
  W: '#fbf6ea', // crisp white tail flag / rump (RAMPS neutral)
  w: '#f0dfbd', // warm cream belly / spots (PALETTE.w)
  c: '#f6ecc8', // soft cream highlight (PALETTE.c)
  a: '#d8c08c', // antler / pale buff (PALETTE.a)
  A: '#c2b5a5', // antler shadow (RAMPS neutral)
  // gazelle tawny-sand ramp
  C: '#dbb283', // sunlit tawny back (PALETTE.C)
  j: '#c89a62', // warm light tawny (RAMPS wood)
  J: '#a37c4e', // mid tawny coat (PALETTE.J)
  K: '#7a5836', // shaded tawny / far leg (PALETTE.K)
  k: '#4d3520', // dark flank stripe / horn (PALETTE.k)
  // boar & piglet earth-brown ramp
  u: '#a67343', // warm russet highlight (RAMPS wood)
  L: '#7d5f48', // sunlit boar ridge (PALETTE.L)
  B: '#5b4334', // mid boar coat (PALETTE.B)
  D: '#3b2a22', // dark boar coat / bristles (PALETTE.D)
  N: '#3a2c26', // dark slate-brown (RAMPS neutral)
  H: '#54433a', // charcoal-brown mid (RAMPS neutral)
  S: '#75645a', // dusty bristle highlight (RAMPS neutral)
  P: '#b98a78', // rosy snout (PALETTE.P)
  p: '#e39aa0', // bright snout / inner ear (PALETTE.p)
  T: '#f3ead2', // ivory tusk (PALETTE.T)
  m: '#6b2a20', // mouth / accent (PALETTE.m)
});

/** Half width and height of the drawing grid; frames are cropped to their clip afterwards. */
const HALF = 26;
const TOP = 34;

export function newGrid() {
  return Array.from({ length: TOP + 2 }, () => new Array(HALF * 2 + 1).fill('.'));
}

export function put(g, x, y, ch) {
  const row = g[y + TOP];
  if (row && row[x + HALF] !== undefined) row[x + HALF] = ch;
}

export function get(g, x, y) { return g[y + TOP]?.[x + HALF] || '.'; }

/**
 * Draw a hand-drawn part with its upper left corner at x, y; '.' is see-through.
 * lean(x) moves each column down by whole pixels (a body tilting without blur).
 */
export function stamp(g, rows, x, y, { lean = null } = {}) {
  const cells = [];
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] !== '.') cells.push([x + i, y + j + (lean ? lean(x + i) : 0), row[i]]);
  });
  for (const [cx, cy, ch] of cells) put(g, cx, cy, ch);
}

/** Whole pixels of a line, both ends included. */
export function linePts(x0, y0, x1, y1) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  if (!n) return [[x0, y0]];
  return Array.from({ length: n + 1 }, (_, i) => [Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n)]);
}

/**
 * One leg. shape is either a list of numbers (sideways offset of each row, from the hip down) or a list of
 * [x, y] joints. look: { up, lo, hoof, wide } where wide is how many pixels from the hip are two pixels thick.
 */
export function drawLeg(g, hipX, topY, shape, look) {
  const pts = [];
  if (typeof shape[0] === 'number') {
    shape.forEach((dx, i) => pts.push([hipX + dx, topY + i]));
  } else {
    for (let i = 1; i < shape.length; i++) {
      const seg = linePts(...shape[i - 1], ...shape[i]);
      pts.push(...(i > 1 ? seg.slice(1) : seg));
    }
  }
  const last = pts.length - 1;
  pts.forEach(([x, y], i) => {
    const ch = i === last ? look.hoof : i < look.wide ? look.up : look.lo;
    if (i < look.wide && i !== last) {
      const flat = i > 0 && pts[i - 1][1] === y;
      put(g, flat ? x : x - 1, flat ? y - 1 : y, look.edge || look.up);
    }
    if (look.thick && i >= look.wide) put(g, x - 1, y, i === last ? look.hoof : look.edge || look.lo);
    put(g, x, y, ch);
  });
}

/** Add the 1 px dark outline around every drawn pixel (sides only, not corners) and close pinholes between legs. */
export function outline(g) {
  const out = g.map((r) => [...r]);
  g.forEach((row, y) => row.forEach((ch, x) => {
    if (ch !== '.') return;
    if ([g[y - 1]?.[x], g[y + 1]?.[x], row[x - 1], row[x + 1]].some((n) => n && n !== '.')) out[y][x] = 'o';
  }));
  closePinholes(out);
  return out;
}

/** Up to three see-through pixels enclosed by the drawing only flicker at game size: make them outline. */
function closePinholes(g) {
  const seen = new Set();
  g.forEach((row, y0) => row.forEach((ch0, x0) => {
    if (ch0 !== '.' || seen.has(y0 * 1000 + x0)) return;
    const area = [[x0, y0]];
    seen.add(y0 * 1000 + x0);
    for (let i = 0; i < area.length; i++) {
      const [x, y] = area[i];
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (g[ny]?.[nx] !== '.' || seen.has(ny * 1000 + nx)) continue;
        seen.add(ny * 1000 + nx);
        area.push([nx, ny]);
      }
    }
    if (area.length <= 3 && !area.some(([, y]) => y === g.length - 1)) for (const [x, y] of area) g[y][x] = 'o';
  }));
}

/** Cut frames to one shared canvas: same width on both sides of the anchor, ground outline on the last row. */
export function cropClip(grids) {
  let half = 0;
  let top = TOP;
  for (const g of grids) g.forEach((row, y) => row.forEach((ch, x) => {
    if (ch === '.') return;
    half = Math.max(half, Math.abs(x - HALF));
    top = Math.min(top, y);
  }));
  return grids.map((g) => g.slice(top).map((r) => r.slice(HALF - half, HALF + half + 1).join('')));
}
