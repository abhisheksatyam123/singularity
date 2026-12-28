/**
 * Palisade walls and gates as native pixel art, drawn post by post on the world's art-pixel grid. A villager is 21 art
 * pixels tall: walls stand a little over that, the gate tower twice as high with room to walk under it.
 *
 * Light falls from the upper left, so a run along map x shows its lit south-west face and one along map y its shaded
 * south-east face. Building sites grow in STAGES pictures: trench, posts going up one after another, rails and ropes.
 * Pictures are { w, h, ax, ay, data }: RGBA bytes and the pixel that stands on the tile centre. Render-only, no DOM.
 */
import { LINK } from '../../config/civ/palisade.js';

/** Art pixels for one tile along map x; map y mirrors dx. (TILE_W / 2 and TILE_H / 2 over ART_PIXEL_UNITS.) */
const TILE = Object.freeze({ dx: 25.6, dy: 12.8 });
const POSTS = 7; // to a tile
const WALL_H = 25;
export const STAGES = 8;

const OUT = '#2b1d16';
const WOOD = [
  ['#b07f4e', '#8b5f39', '#644228', '#3d281b'],
  ['#a0713f', '#7c5231', '#593a23', '#372418'],
  ['#ad8a68', '#86674c', '#604834', '#3b2b20'],
  ['#bb8a55', '#936640', '#6a462b', '#3d281b'],
];
const CUT = ['#ecd09a', '#cda56c', '#94693f'];
const ROPE = ['#dcc088', '#a88652', '#65492c'];
const EARTH = ['#9a7850', '#7d5f3d', '#5f4529', '#432f1d'];
const STONE = ['#b3a992', '#8f866f', '#625a49'];
const GRASS = ['#6e9238', '#4a6c2a'];
const SHADOW = 'rgba';

const rnd = (n) => { const h = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const shade = (hex, k) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('');

class Picture {
  constructor(w, h, ax, ay) { Object.assign(this, { w, h, ax, ay, data: new Uint8ClampedArray(w * h * 4) }); }

  /** One pixel, relative to the tile centre. SHADOW darkens the ground and never paints over art. */
  dot(x, y, colour) {
    const px = Math.round(x) + this.ax, py = Math.round(y) + this.ay;
    if (px < 0 || py < 0 || px >= this.w || py >= this.h) return;
    const i = (py * this.w + px) * 4;
    if (colour === SHADOW) { if (!this.data[i + 3]) this.data.set([24, 18, 10, 82], i); return; }
    this.data.set([parseInt(colour.slice(1, 3), 16), parseInt(colour.slice(3, 5), 16), parseInt(colour.slice(5, 7), 16), 255], i);
  }

  /** An upright round post with a sharpened tip; (x, y) is its foot, `lit` 1 in the light and less in shade. */
  post(x, y, h, { width = 5, seed = 0, lit = 1, tip = true } = {}) {
    const [hi, mid, low, edge] = WOOD[Math.floor(rnd(seed) * WOOD.length)].map((c) => shade(c, lit));
    const cut = CUT.map((c) => shade(c, lit)), half = (width - 1) / 2, taper = tip ? Math.ceil(half) + 1 : 0;
    const x0 = Math.round(x) - Math.floor(half), base = Math.round(y);
    for (let r = 0; r < h; r++) {
      const reach = tip ? Math.min(half, (r + 0.5) * half / taper) : half;
      for (let c = 0; c < width; c++) {
        const off = c - half;
        if (Math.abs(off) > reach + 0.01 || (r === h - 1 && Math.abs(off) === half)) continue;
        const rim = Math.abs(off) > reach - 0.9, t = width < 2 ? 0 : c / (width - 1);
        let colour = t < 0.42 ? hi : t < 0.7 ? mid : low;
        if (r < taper) colour = rim && off > 0 ? cut[2] : off <= 0 ? cut[0] : cut[1];
        else if (rim) colour = off < 0 ? shade(low, 0.92) : edge;
        else {
          const grain = rnd(seed * 31 + c * 7 + (r >> 2) * 131);
          if (grain > 0.86) colour = low; else if (grain < 0.08) colour = hi;
          if (r > h - 4) colour = low; // damp foot
          if (tip && r === taper) colour = shade(mid, 0.8);
        }
        this.dot(x0 + c, base - h + 1 + r, colour);
      }
    }
    if (!tip) for (let c = 1; c < width - 1; c++) { this.dot(x0 + c, base - h + 1, cut[0]); this.dot(x0 + c, base - h + 2, cut[1]); }
  }

  /** A beam from a to b, `thick` pixels high, lighter on top. */
  beam(a, b, thick, { lit = 1, seed = 1 } = {}) {
    const [hi, mid, low, edge] = WOOD[seed % WOOD.length].map((c) => shade(c, lit)), n = Math.max(1, Math.round(Math.abs(b.x - a.x)));
    for (let i = 0; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n, y = Math.round(a.y + ((b.y - a.y) * i) / n);
      for (let t = 0; t < thick; t++) this.dot(x, y + t, t === thick - 1 ? edge : t === 0 ? hi : rnd(i * 13 + t * 5 + seed) > 0.8 ? low : mid);
    }
  }

  /** Turns of rope round a post: light, shade, light, shade. */
  rope(x, y, width, turns, lit = 1) {
    for (let r = 0; r < turns; r++) for (let c = 0; c < width; c++) this.dot(x + c, y + r + (c > width / 2 ? 1 : 0), shade(ROPE[c === width - 1 ? 2 : r & 1], lit));
  }

  /** Every pixel of a flat iso patch `high` above the ground; `colour(a, q)` in tiles along and across, or null. */
  patch(axis, a0, a1, q0, q1, high, colour) {
    const rx = Math.ceil(TILE.dx * (Math.max(Math.abs(a0), Math.abs(a1)) + Math.max(Math.abs(q0), Math.abs(q1))));
    const ry = Math.ceil(TILE.dy * (Math.max(Math.abs(a0), Math.abs(a1)) + Math.max(Math.abs(q0), Math.abs(q1))));
    for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) {
      const u = x / TILE.dx, v = y / TILE.dy, a = axis === 'y' ? (v - u) / 2 : (v + u) / 2, q = axis === 'y' ? (v + u) / 2 : (v - u) / 2;
      if (a < a0 || a > a1 || q < q0 || q > q1) continue;
      const c = colour(a, q);
      if (c) this.dot(x, y - high, c);
    }
  }

  castShadow(x, y, length, width) {
    for (let i = 1; i < length; i++) for (let w = 0; w < width; w++) for (let t = 0; t < 2; t++) this.dot(x + i + w, Math.floor(y + i * 0.42) + 1 + t, SHADOW);
  }
}

const along = (axis, a, q = 0) => (axis === 'y'
  ? { x: (q - a) * TILE.dx, y: (a + q) * TILE.dy }
  : { x: (a - q) * TILE.dx, y: (a + q) * TILE.dy });

/** Loose earth, stones and grass where posts go into the ground. */
function footing(pic, x, y, seed, front) {
  for (let k = -3; k <= 3; k++) {
    const r = rnd(seed * 17 + k * 5), deep = 1 + (r > 0.45);
    for (let t = 0; t < deep + 1; t++) if (front || t === 0) pic.dot(x + k, y + t, EARTH[t === 0 ? 1 : t === deep ? 3 : 2]);
  }
  if (!front) return;
  const pick = rnd(seed * 71 + 3);
  if (pick < 0.3) { pic.dot(x - 1, y + 1, STONE[0]); pic.dot(x, y + 1, STONE[1]); pic.dot(x - 1, y + 2, STONE[1]); pic.dot(x, y + 2, STONE[2]); }
  else if (pick > 0.66) { pic.dot(x + 1, y, GRASS[0]); pic.dot(x + 1, y + 1, GRASS[1]); pic.dot(x + 3, y + 1, GRASS[0]); pic.dot(x + 2, y + 2, GRASS[1]); }
}

/** The dug line before posts stand in it. */
function trench(pic, x, y0, seed, axis) {
  for (let k = -3; k <= 3; k++) {
    const y = Math.round(y0 + k * (axis === 'y' ? -0.5 : 0.5));
    pic.dot(x + k, y - 2, EARTH[rnd(seed + k) > 0.5 ? 0 : 1]);
    for (let t = -1; t <= 1; t++) pic.dot(x + k, y + t, t < 1 ? OUT : EARTH[3]);
    pic.dot(x + k, y + 2, EARTH[rnd(seed + k * 3) > 0.4 ? 0 : 1]);
    if (rnd(seed + k * 7) > 0.4) pic.dot(x + k, y + 3, EARTH[1]);
  }
}

/** Posts waiting beside the trench. */
function pile(pic, x, y, count) {
  for (let i = 0; i < count; i++) {
    const px = x + (i % 3) * 2 - (i > 2 ? -1 : 0), py = y + (i % 3) * 3 - (i > 2 ? 3 : 0);
    pic.beam({ x: px, y: py }, { x: px + 15, y: py - 4 }, 4, { seed: i });
    for (let t = 0; t < 3; t++) pic.dot(px - 1, py + t, CUT[t === 1 ? 0 : 1]);
  }
}

/**
 * A line of posts: `spots` = [{ x, y, axis, seed, big }], all on one tile. Draws shadows, posts, rails and footing.
 * `up` = share of the posts that stand, `tied` = rails and ropes are on.
 */
function fence(pic, spots, arms, up = 1, tied = true) {
  const order = [...spots].sort((a, b) => a.x - b.x || a.y - b.y), standing = new Set(order.slice(0, Math.round(order.length * up)));
  for (const s of spots) if (standing.has(s)) pic.castShadow(s.x, s.y, 13, 5);
  const drawn = [...spots].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const s of drawn) if (!standing.has(s)) trench(pic, s.x, s.y, s.seed, s.axis);
  // A second row of posts closes the gaps behind the first: only its dark tips show.
  for (const s of drawn) if (standing.has(s) && !s.big) pic.post(s.x + 2, s.y - 2, WALL_H + 1 + Math.round(rnd(s.seed + 9) * 3), { width: 5, seed: s.seed + 50, lit: 0.62 });
  for (const s of drawn) {
    if (!standing.has(s)) continue;
    footing(pic, s.x, s.y, s.seed, false);
    pic.post(s.x, s.y, s.big ? WALL_H + 5 : WALL_H - 1 + Math.round(rnd(s.seed + 4) * 3), { width: s.big ? 7 : 5, seed: s.seed, lit: s.axis === 'y' ? 0.8 : 1 });
  }
  if (tied) {
    for (const { a, b, axis } of arms) {
      const lit = axis === 'y' ? 0.82 : 1.04;
      for (const high of [17, 8]) pic.beam({ x: a.x, y: a.y - high }, { x: b.x, y: b.y - high }, 3, { lit, seed: high });
      for (const s of drawn) if (!s.big && s.axis === axis && (s.k & 1) === 0) for (const high of [18, 9]) pic.rope(s.x - 2, s.y - high, 4, 4, lit);
    }
    for (const s of drawn) if (s.big) for (const high of [20, 11]) pic.rope(s.x - 3, s.y - high, 7, 4);
  }
  for (const s of drawn) if (standing.has(s)) footing(pic, s.x, s.y, s.seed, true);
}

const ARMS = [[LINK.N, 'y', -1], [LINK.W, 'x', -1], [LINK.E, 'x', 1], [LINK.S, 'y', 1]];

/**
 * One tile of wall. `mask` = LINK bits of the sides it joins, `stage` 0..STAGES-1 while it is built, STAGES when done.
 * `seed` picks one of a few arrangements, so a long wall does not repeat itself.
 */
export function wallPicture(mask, stage = STAGES, seed = 0) {
  const pic = new Picture(72, 68, 32, 46);
  const single = !mask, sides = mask || (LINK.E | LINK.W), spots = [], arms = [];
  const straight = sides === (LINK.E | LINK.W) || sides === (LINK.N | LINK.S);
  for (const [bit, axis, dir] of ARMS) {
    if (!(sides & bit)) continue;
    const reach = single ? 2 : 3;
    for (let k = 1; k <= reach; k++) spots.push({ ...along(axis, (dir * k) / POSTS), axis, k, seed: seed * 97 + bit * 11 + k });
    arms.push({ a: along(axis, 0), b: along(axis, dir * (single ? 0.36 : 0.5)), axis });
  }
  spots.push({ x: 0, y: 0, axis: sides & (LINK.E | LINK.W) ? 'x' : 'y', k: 0, seed: seed * 97 + 5, big: !straight });
  const p = Math.min(1, stage / (STAGES - 2));
  fence(pic, spots, arms, stage >= STAGES ? 1 : p, stage >= STAGES - 1);
  if (stage < STAGES - 2) pile(pic, -4, 13, Math.max(1, Math.round((1 - p) * 5)));
  return pic;
}

/* ---- the gate ---- */
const OPEN = 0.8; // tiles from the middle to the gate posts
const DEPTH = 0.2; // half the depth of the tower
const DECK_H = 35, LEAF_H = 28;
const FACE = 5; // thickness of the deck

function towerPosts(pic, axis, side, up) {
  const lit = axis === 'y' ? 0.84 : 1;
  for (const q of [-DEPTH, DEPTH]) {
    const s = along(axis, side * OPEN, q);
    pic.castShadow(s.x, s.y, 20, 7);
    if (!up) { trench(pic, s.x, s.y, q > 0 ? 3 : 8, axis); continue; }
    footing(pic, s.x, s.y, 40 + side + (q > 0 ? 7 : 0), false);
    pic.post(s.x, s.y, DECK_H - FACE, { width: 7, seed: 60 + side * 3 + (q > 0 ? 1 : 0), lit: q > 0 ? lit : lit * 0.72, tip: false });
    pic.rope(s.x - 3, s.y - DECK_H + FACE + 2, 7, 4, q > 0 ? lit : 0.7);
    footing(pic, s.x, s.y, 40 + side + (q > 0 ? 7 : 0), true);
  }
}

function wing(pic, axis, side, up, tied) {
  const spots = [];
  for (let k = 0; k <= 3; k++) spots.push({ ...along(axis, side * (1 + k / POSTS)), axis, k, seed: 200 + side * 20 + k });
  fence(pic, spots, [{ a: along(axis, side * 0.9), b: along(axis, side * 1.5), axis }], up, tied);
}

/** A door leaf of upright planks from one foot point to another. */
function leaf(pic, a, b, lit, seed) {
  const n = Math.max(1, Math.round(Math.abs(b.x - a.x))), [, , , edge] = WOOD[0];
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = a.x + (b.x - a.x) * t, y = Math.round(a.y + (b.y - a.y) * t), plank = Math.floor(i / 4);
    const [hi, mid, low] = WOOD[(plank + seed) % WOOD.length].map((c) => shade(c, lit)), top = LEAF_H + (rnd(seed * 9 + plank) > 0.5 ? 1 : 0);
    for (let r = 1; r < top; r++) {
      const seam = i % 4 === 3 || i === n, brace = Math.abs(r - 6 - t * 15) < 1.6, bar = (r > 4 && r < 8) || (r > 20 && r < 24);
      let colour = seam ? shade(edge, lit) : i % 4 === 0 ? hi : i % 4 === 1 ? mid : rnd(plank * 77 + r * 3 + seed) > 0.8 ? low : mid;
      if (brace || bar) colour = shade(r === 7 || r === 23 || Math.abs(r - 6 - t * 15) < 0.6 ? '#c9975f' : '#8f653d', lit);
      if ((r === 4 || r === 20) && !brace) colour = shade(edge, lit);
      if (r === top - 1) colour = shade(CUT[1], lit);
      pic.dot(x, y - r, colour);
    }
  }
}

/** The platform over the way through, with a breastwork all round. */
function deck(pic, axis) {
  const lit = axis === 'y' ? 0.82 : 1, dark = axis === 'y' ? 1 : 0.74, end = OPEN + 0.14, wide = DEPTH + 0.1;
  const corner = (a, q, high) => { const s = along(axis, a, q); return { x: s.x, y: s.y - high }; };
  const stakes = (a0, q0, a1, q1, n, light) => {
    for (let i = 0; i <= n; i++) {
      const s = along(axis, a0 + ((a1 - a0) * i) / n, q0 + ((q1 - q0) * i) / n), big = i === 0 || i === n;
      pic.post(s.x, s.y - DECK_H + 1, big ? 13 : 8 + (rnd(i * 5 + n) > 0.5 ? 1 : 0), { width: big ? 5 : 4, seed: 300 + i + n, lit: light });
    }
  };
  stakes(-end, -wide, end, -wide, 13, lit * 0.68);
  stakes(-end, -wide, -end, wide, 4, 0.68);
  pic.patch(axis, -end, end, -wide, wide, DECK_H, (a) => { // planks laid across, seen from above
    const at = (a + end) * 7.4, plank = Math.floor(at);
    return at - plank < 0.34 ? '#6a462b' : ['#c4935c', '#b98652', '#cb9f6b'][plank % 3];
  });
  pic.beam(corner(-end, wide, DECK_H), corner(end, wide, DECK_H), FACE, { lit, seed: 0 }); // long face
  pic.beam(corner(end, -wide, DECK_H), corner(end, wide, DECK_H), FACE, { lit: dark, seed: 0 }); // end face
  stakes(end, -wide, end, wide, 4, dark);
  stakes(-end, wide, end, wide, 13, lit);
  pic.beam(corner(-end, wide, DECK_H + 5), corner(end, wide, DECK_H + 5), 2, { lit: lit * 1.05, seed: 3 });
  for (const a of [-0.55, 0, 0.55]) { const c = corner(a, wide, DECK_H); pic.rope(c.x - 1, c.y, 3, FACE - 1, lit); }
}

function pennant(pic, axis, team) {
  const s = along(axis, -OPEN - 0.14, -DEPTH - 0.1), top = Math.round(s.y) - DECK_H - 21;
  for (let r = 0; r < 21; r++) { pic.dot(s.x, top + r, '#8b5f39'); pic.dot(s.x + 1, top + r, '#3d281b'); }
  for (let c = 0; c < 12; c++) {
    const wave = Math.round(Math.sin(c / 2.4) * 1.2), notch = c > 8 ? c - 8 : 0;
    for (let r = 0; r <= 8; r++) {
      if (notch && Math.abs(r - 4) < notch) continue;
      const rim = r === 0 || r === 8 || c === 11;
      pic.dot(s.x + 2 + c, top + 1 + r + wave, shade(team, rim ? 0.45 : c > 3 && c < 7 ? 0.78 : r < 3 ? 1.2 : 1));
    }
  }
}

/** Trodden earth where everybody passes. */
function track(pic, axis) {
  pic.patch(axis, -OPEN, OPEN, -0.62, 0.62, 0, (a, q) => {
    const n = rnd(Math.round(a * 21) * 91 + Math.round(q * 42) * 17), fade = Math.max(0, Math.abs(q) - 0.36) * 3.6 + Math.max(0, Math.abs(a) - 0.66) * 3;
    return n < fade ? null : n > 0.95 ? STONE[0] : n > 0.6 ? '#a5855b' : n > 0.2 ? '#97774f' : '#856642';
  });
}

export const GATE_PARTS = Object.freeze(['back', 'mid', 'front']);

/**
 * One third of a gate, so that people in the opening are drawn between its posts. All three share one anchor, the
 * middle of the gate. `part`: 'back' the wing and posts farther away, 'mid' doors and deck, 'front' the near ones.
 */
export function gatePicture(axis, part, { open = false, stage = STAGES, team = '#3a6bb4' } = {}) {
  const pic = new Picture(124, 116, 60, 82), done = stage >= STAGES;
  if (part !== 'mid') {
    const side = part === 'back' ? -1 : 1;
    if (part === 'back') track(pic, axis);
    const wings = () => wing(pic, axis, side, done ? 1 : Math.max(0, Math.min(1, (stage - 3) / 3)), stage >= STAGES - 1);
    if (side < 0) { wings(); towerPosts(pic, axis, side, stage >= 1); } else { towerPosts(pic, axis, side, stage >= 2); wings(); }
    if (side > 0 && stage < 5) pile(pic, axis === 'y' ? 4 : -22, 22, 6 - stage);
    return pic;
  }
  if (stage >= 6) {
    const lit = axis === 'y' ? 0.8 : 0.98, w = OPEN + 0.1;
    if (open) { // both leaves are folded back against the inside of the wings: only their edges show
      leaf(pic, along(axis, -w), along(axis, -w + 0.2), lit * 0.9, 1);
      leaf(pic, along(axis, w - 0.2), along(axis, w), lit * 0.75, 2);
    } else {
      leaf(pic, along(axis, -w), along(axis, -0.01), lit, 1);
      if (stage >= 7) leaf(pic, along(axis, 0.01), along(axis, w), lit, 2);
    }
  }
  if (stage >= 4) deck(pic, axis);
  if (done) pennant(pic, axis, team);
  return pic;
}

/** Ground to top in world units, for bars and labels above the picture. */
export const palisadeHeight = (typeId, unitsPerPixel) => (typeId === 'palisade_gate' ? DECK_H + 14 : WALL_H + 4) * unitsPerPixel;
