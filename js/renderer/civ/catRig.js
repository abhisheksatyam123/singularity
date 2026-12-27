/**
 * Articulated big-cat rig: a skeleton pose is rasterised to pixels, shaded and outlined. Pure and deterministic.
 * Body space: x = 0 is the canvas centre (+x faces right), y = 0 is the row of a grounded paw (+y is up).
 * The poses themselves are in the second half of this file: catPose(clip, frame, metrics).
 */
const RAD = Math.PI / 180;

/* ---- raster helpers: a mask holds 0 or a value per pixel ---- */
class Canvas {
  constructor(w, h) { this.w = w; this.h = h; this.px = new Array(w * h).fill('.'); }
  col(x) { return Math.floor(x + this.w / 2); }
  row(y) { return this.h - 1 - Math.round(y); }
  at(c, r) { return c >= 0 && r >= 0 && c < this.w && r < this.h ? this.px[r * this.w + c] : '.'; }
  set(c, r, ch) { if (ch !== '.' && c >= 0 && r >= 0 && c < this.w && r < this.h) this.px[r * this.w + c] = ch; }
  /** Set by body-space position. */
  dot(x, y, ch) { this.set(this.col(x), this.row(y), ch); }
  mask() { return new Float32Array(this.w * this.h); }
  /** Add a tapered capsule; the mask keeps the position along it (tag + 0..1) of the closest capsule. */
  capsule(m, a, ra, b, rb, tag = 1) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy || 1e-6;
    for (let r = 0; r < this.h; r++) for (let c = 0; c < this.w; c++) {
      const x = c + 0.5 - this.w / 2 - a[0], y = this.h - 1 - r - a[1];
      const t = Math.max(0, Math.min(1, (x * dx + y * dy) / len2));
      const d = Math.hypot(x - dx * t, y - dy * t), rad = ra + (rb - ra) * t;
      if (d <= rad) m[r * this.w + c] = tag + t * 0.999;
    }
  }
  /** Paint a mask; colour(c, r, tag, edges) where edges = run position in the row and the column. */
  paint(m, colour) {
    const { w, h } = this, on = (c, r) => c >= 0 && r >= 0 && c < w && r < h && m[r * w + c] > 0;
    for (let c = 0; c < w; c++) for (let r = 0; r < h; r++) {
      if (!on(c, r)) continue;
      let top = 0, bottom = 0, left = 0, right = 0;
      while (on(c, r - top - 1)) top++;
      while (on(c, r + bottom + 1)) bottom++;
      while (on(c - left - 1, r)) left++;
      while (on(c + right + 1, r)) right++;
      this.set(c, r, colour({ c, r, tag: m[r * w + c], top, bottom, left, right }));
    }
  }
  stamp(rows, x, y, ax, ay) {
    const c0 = this.col(x) - ax, r0 = this.row(y) - ay;
    rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) this.set(c0 + i, r0 + j, row[i]); });
  }
  /** Rows with a 1 px outline 'o' around every shape: (w + 2) x (h + 2). */
  outlined() {
    const out = [];
    for (let r = -1; r <= this.h; r++) {
      let line = '';
      for (let c = -1; c <= this.w; c++) {
        const ch = this.at(c, r);
        line += ch !== '.' ? ch : [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => this.at(c + i, r + j) !== '.') ? 'o' : '.';
      }
      out.push(line);
    }
    return out;
  }
}

/** Middle joint of a two-bone limb from a to b; side +1 bends to the right of travel, -1 to the left. */
function joint(a, b, la, lb, side) {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.max(0.01, Math.hypot(dx, dy));
  if (d >= la + lb) return [a[0] + dx * la / (la + lb), a[1] + dy * la / (la + lb)];
  const k = (la * la - lb * lb + d * d) / (2 * d), h = Math.sqrt(Math.max(0, la * la - k * k)) * side;
  return [a[0] + (dx * k - dy * h) / d, a[1] + (dy * k + dx * h) / d];
}

const mix = (a, b, t) => a + (b - a) * t;

/** Point and radius on the back line: hip (0) to shoulder (1), lifted by `arch` in the middle. */
function spineAt(p, s, u) {
  const bow = 4 * u * (1 - u) * p.arch;
  const r = u < 0.5 ? mix(s.rump, s.loin, u * 2) : mix(s.loin, s.chest + (p.breath || 0), u * 2 - 1);
  return { x: mix(p.hip[0], p.sho[0], u), y: mix(p.hip[1], p.sho[1], u) + bow, r };
}

function drawLeg(cv, s, p, leg, hind, near, body = null) {
  if (!leg) return;
  const [fx, fy, lean = 0, o = {}] = leg;
  const k = s.leg, root = o.root || [(hind ? p.hip[0] : p.sho[0]) + (near ? 0 : 1.4), (hind ? p.hip[1] : p.sho[1]) - (hind ? 0.2 : 0.8)];
  const foot = [Math.round(fx), fy], ankle = [foot[0] + lean, fy + (hind ? 2.5 : 1.6) * k * (o.up ? -1 : o.flat ? 0.35 : 1)];
  const mid = o.slack ? [mix(root[0], ankle[0], 0.5), mix(root[1], ankle[1], 0.5)] : joint(root, ankle, (hind ? 3.5 : 3.4) * k, (hind ? 3.4 : 3.3) * k, hind ? 1 : -1);
  const m = cv.mask(), big = hind ? s.thigh : s.upper;
  cv.capsule(m, root, big, mid, mix(big, s.shin, 0.55), 1);
  cv.capsule(m, mid, mix(big, s.shin, 0.7), ankle, s.shin, 2);
  cv.capsule(m, ankle, s.shin, [foot[0], fy + 0.2], s.shin, 3);
  const limb = near ? s.near : s.far, stripes = [];
  // Rows below the paw belong to nothing: a paw is flat on the ground.
  for (let r = cv.row(fy) + 1; r < cv.h; r++) for (let c = 0; c < cv.w; c++) if (!o.flat && !o.up) m[r * cv.w + c] = m[r * cv.w + c] >= 3 ? 0 : m[r * cv.w + c];
  cv.paint(m, (q) => {
    if (o.edge && q.left === 0 && q.tag > 1.35) return s.far[0];
    if (q.right === 0 && q.left > 0) return limb[1];
    if (near && hind && q.tag < 2 && q.right === 1 && q.left > 3) return limb[1];
    return limb[0];
  });
  if (s.stripe && !o.flat && !o.edge) stripes.push([root, mid, 0.75, big]);
  if (s.stripe && near && !o.flat && !o.edge) stripes.push([mid, ankle, 0.5, s.shin]);
  for (const [a, b, t, rad] of stripes) { // bars across the back half of the limb, at fixed places along the bone
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, x = a[0] + dx * t, y = a[1] + dy * t;
    for (let i = 0; i <= 6; i++) {
      const e = mix(-0.2, rad, i / 6), px = x + dy / d * e * 1, py = y - dx / d * e, c = cv.col(px), r = cv.row(py);
      if (c >= 0 && r >= 0 && c < cv.w && r < cv.h && m[r * cv.w + c] > 0 && !body?.[r * cv.w + c]) cv.set(c, r, near ? s.stripe : s.farStripe);
    }
  }
  const paw = near ? s.paw : s.farPaw;
  for (const dx of o.curl ? [-0.5, 0.5] : [-0.5, 0.5, 1.5]) cv.dot(foot[0] + dx, fy, dx < 0 ? limb[0] : paw);
  if (s.bigPaw && !o.curl) cv.dot(foot[0] + 1.5, fy + 1, limb[0]);
  if (o.claws) { cv.dot(foot[0] + 2.5, fy, 'W'); cv.dot(foot[0] + 1.5, fy - 1, 'W'); cv.dot(foot[0] + 2.5, fy + 1, paw); cv.dot(foot[0] + 3.5, fy + 1, 'W'); }
}

function drawTail(cv, s, p) {
  const n = p.tail.length, seg = s.tail / n, pts = [p.tailRoot || [p.hip[0] - s.rump * 0.75, p.hip[1] + s.rump * 0.45]];
  p.tail.forEach((deg, i) => pts.push([pts[i][0] + Math.cos(deg * RAD) * seg, Math.max(0, pts[i][1] + Math.sin(deg * RAD) * seg)]));
  const m = cv.mask();
  for (let i = 0; i < n; i++) cv.capsule(m, pts[i], s.tailR, pts[i + 1], s.tailR, i + 1);
  cv.paint(m, (q) => {
    const along = (q.tag - 1) / n;
    if (!s.stripe && p.tailFront) return along > 0.8 ? 'm' : s.far[0]; // a shade darker, to show against the belly
    if (!s.stripe) return along > 0.8 ? 'm' : q.bottom === 0 && q.top > 0 ? s.near[1] : s.near[0];
    return along > 0.88 || Math.floor(along * s.tail) % 3 === 2 ? s.stripe : q.bottom === 0 && q.top > 0 ? s.near[1] : s.near[0];
  });
  if (s.tuft) {
    const t = cv.mask(), end = pts[n], from = pts[n - 1];
    cv.capsule(t, [mix(from[0], end[0], 0.5), mix(from[1], end[1], 0.5)], 0.8, end, s.tuft);
    cv.paint(t, (q) => (q.bottom === 0 || q.right === 0 ? 'n' : 'm'));
  }
}

function drawBody(cv, s, p) {
  const m = cv.mask(), N = 14;
  for (let i = 0; i < N; i++) {
    const a = spineAt(p, s, i / N), b = spineAt(p, s, (i + 1) / N);
    cv.capsule(m, [a.x, a.y], a.r, [b.x, b.y], b.r, 1 + i);
  }
  const sho = spineAt(p, s, 1);
  if (p.blade) cv.capsule(m, [sho.x + 0.2 + p.bladeX, sho.y + sho.r - 1.2], 1.2 + p.blade, [sho.x - 2.4 + p.bladeX, sho.y + sho.r - 1.3], 1.2 + p.blade, N);
  if (p.head) cv.capsule(m, [sho.x + 0.6, sho.y + 0.5], s.neck + 0.5, [p.head[0] - 1.2, p.head[1] - 0.4], s.neck, N + 1);
  cv.paint(m, (q) => {
    if (p.onBack) [q.top, q.bottom] = [q.bottom, q.top];
    const u = (q.tag - 1) / N, tall = q.top + q.bottom + 1;
    if (p.onBack && q.bottom < 2) return q.bottom ? 'c' : 'w';
    if (q.bottom === 0 && tall > 3) return u > 0.12 && u < 0.92 ? s.belly : u >= 0.92 ? s.throat : s.coat[2];
    if (q.bottom === 1 && tall > 5) return u > 0.2 && u < 1 ? s.belly2 : s.coat[2];
    if (q.bottom === 2 && tall > 6) return s.coat[2];
    if (q.top === 0) return s.coat[0];
    return q.top === 1 && u > 0.6 && u < 1 ? s.coat[0] : s.coat[1];
  });
  return m;
}

/** Stripes hang from fixed places on the spine and run on over thigh and shoulder, so they never slide on the body. */
function drawStripes(cv, s, p, m) {
  for (const [u, len, slant = 0] of s.stripes || []) {
    const a = spineAt(p, s, u), e = 0.02, b = spineAt(p, s, Math.min(1, u + e)), c = spineAt(p, s, Math.max(0, u - e));
    const d = Math.hypot(b.x - c.x, b.y - c.y) || 1, nx = -(b.y - c.y) / d, ny = (b.x - c.x) / d;
    const steps = Math.ceil(a.r * 6);
    for (let i = 0; i <= steps * len; i++) {
      const k = a.r + 0.6 - 2 * a.r * i / steps, col = cv.col(a.x + nx * k + slant * i / steps), row = cv.row(a.y + ny * k);
      if (col >= 0 && row >= 0 && col < cv.w && row < cv.h && m[row * cv.w + col] > 0) cv.set(col, row, s.stripe);
    }
  }
}

/** One finished frame. `s` is the species style, `p` a pose of catPose(), [w, h] the canvas without outline. */
export function renderCat(p, s, [w, h]) {
  const cv = new Canvas(w, h);
  if (!p.tailFront) drawTail(cv, s, p);
  drawLeg(cv, s, p, p.legs[0], true, false);
  drawLeg(cv, s, p, p.legs[2], false, false);
  if (s.maneBack) s.maneBack(cv, p);
  const body = drawBody(cv, s, p);
  drawLeg(cv, s, p, p.legs[1], true, true, body);
  if (s.mane && !p.legsOverMane) { drawLeg(cv, s, p, p.legs[3], false, true); s.mane(cv, p); } else { s.mane?.(cv, p); drawLeg(cv, s, p, p.legs[3], false, true, body); }
  drawStripes(cv, s, p, body);
  if (p.tailFront) drawTail(cv, s, p);
  cv.stamp(s.faces[p.face] || s.faces.up, p.head[0], p.head[1], s.faceAt[0], s.faceAt[1]);
  if (p.meat) for (const [dx, dy, ch] of p.meat) cv.dot(p.head[0] + dx, p.head[1] + dy, ch);
  if (p.blood) for (const [bx, by, ch = 'B'] of p.blood) cv.dot(bx, by, ch);
  return cv.outlined();
}

/* ================================ poses ================================
 * Metrics m: hx, sx = resting x of hip and shoulder; hy, sy = their height; k = leg scale; step = half a walking
 * stride; head = [dx, dy] of the head from the shoulder; tail = resting tail angles in degrees (180 = straight back).
 * A leg is [paw x, paw y, ankle lean, options]; legs are ordered far hind, near hind, far fore, near fore.
 */

/** Walk cycle of one leg: [stride, lift, ankle lean]. Frames 0-4 carry weight and move back at an even speed. */
const HIND = [[1, 0, -1.5], [0.5, 0, -1.3], [0, 0, -1], [-0.5, 0, -0.4], [-1, 0, 0.8], [-0.6, 1.4, 1.5], [0.2, 2, 0.8], [0.85, 1, -0.8]];
const FORE = [[1, 0, -0.6], [0.5, 0, -0.2], [0, 0, 0], [-0.5, 0, 0.3], [-1, 0, 1], [-0.6, 1.6, 1.7], [0.2, 2.4, 1.5], [0.85, 1.2, 0.2]];
/** Slow creep of one leg over 6 frames: long ground contact, one low quick step. */
const CREEP_H = [[1, 0, -1.6], [0.5, 0, -1.5], [0, 0, -1.4], [-0.5, 0, -1], [-1, 0, -0.2], [0.1, 1, 0.6]];
const CREEP_F = [[1, 0, -0.4], [0.5, 0, 0], [0, 0, 0.2], [-0.5, 0, 0.5], [-1, 0, 0.9], [0.1, 1.2, 1.2]];
const wave = (base, amp, phase) => base.map((a, i) => a + amp * (0.4 + i * 0.3) * Math.sin(phase - i * 0.8));
const cycle = (table, i, step, k, x) => { const [f, lift, lean] = table[((i % table.length) + table.length) % table.length]; return [x + f * step, lift * k, lean * k, lift > 1.3 ? { curl: true } : {}]; };

function stand(m, o = {}) {
  const dh = o.dh || 0, ds = o.ds || 0, dx = o.dx || 0;
  const hip = [m.hx + dx, m.hy + dh], sho = [m.sx + dx, m.sy + ds], h = o.head || [0, 0];
  return {
    hip, sho, arch: o.arch ?? 0, face: o.face || 'up', head: [sho[0] + m.head[0] + h[0], sho[1] + m.head[1] + h[1]],
    tail: o.tail || m.tail, lag: o.lag || 0, breath: o.breath || 0, blade: o.blade || 0, bladeX: o.bladeX || 0,
    legs: o.legs || [[m.hx + m.far, 0, -1 * m.k], [m.hx - 1, 0, -1.2 * m.k], [m.sx + m.far, 0, 0], [m.sx - 1, 0, 0]],
  };
}

const CLIPS = {
  idle(i, m) {
    const flick = [0, 10, 26, -14][i];
    return stand(m, {
      breath: [0, 0.35, 0.5, 0.2][i], ds: [0, 0.1, 0.2, 0][i], face: ['up', 'up', 'ear', 'blink'][i], head: [0, [0, 0.6, 0.6, 0][i]],
      tail: m.tail.map((a, j) => a - flick * (j - 1) * 0.7), lag: [0, 0.3, 0.6, 0.2][i],
    });
  },
  walk(i, m) {
    // Four beats: near hind, near fore, far hind, far fore, two frames apart.
    const legs = [cycle(HIND, i + 4, m.step, m.k, m.hx + 1), cycle(HIND, i, m.step, m.k, m.hx), cycle(FORE, i + 2, m.step, m.k, m.sx + 1), cycle(FORE, i + 6, m.step, m.k, m.sx)];
    const beat = Math.cos(i / 8 * Math.PI * 4), near = Math.cos((i - 4) / 8 * Math.PI * 2);
    const p = stand(m, {
      dh: -0.25 + 0.3 * beat * m.bob, ds: -0.2 - 0.3 * beat * m.bob, head: [0.5 + 0.3 * beat, -0.5 - 0.3 * beat * m.bob],
      blade: Math.max(0, near) * 0.7, bladeX: -near * 0.8, tail: wave(m.tail, 16, i / 8 * Math.PI * 2), lag: 1.8 * Math.sin(i / 8 * Math.PI * 4 - 0.8), legs,
    });
    return p;
  },
  run(i, m) {
    const k = m.k, g = m.reach, L = m.leap;
    // hip x/y, shoulder x/y, arch, head dx/dy, lift, tail angles, legs relative to the resting hip or shoulder, mane lag
    const f = [
      { h: [1.6, -0.6], s: [-1.6, -0.2], a: 2, n: [0.4, -1.6], t: [200, 190, 175, 160], l: [[6.6, 1.6, -1.6], [4, 1, -1.6], [-1.8, 1.4, 1.6, 1], [-4.4, 2.2, 1.8, 1]], lag: 1.2 },
      { h: [1.2, -0.8], s: [-0.8, 0.4], a: 1.5, n: [0.4, -1.4], t: [205, 200, 180, 160], l: [[6.8, 0, -1.6], [3.6, 0, -1.6], [2.4, 3.4, 1.4, 1], [-1, 2.4, 1.8, 1]], lag: 0.4 },
      { h: [0.4, -0.8], s: [0.4, 1.4], a: 0.5, n: [0.8, -1.2], t: [215, 200, 180, 170], l: [[2.2, 0, -0.8], [-1, 0, -0.4], [6.4, 4.6, 0], [3.4, 3, 1]], lag: -0.8 },
      { h: [-0.6, -0.2], s: [1.4, 1.6], a: -0.5, n: [1.2, -1.6], t: [200, 185, 175, 170], l: [[-3, 0, 1.6], [-6, 0, 1.8], [8.4, 5, -1], [6, 3, -0.8]], lag: -1.8 },
      { h: [-1.4, L + 0.4], s: [1.8, L - 0.2], a: -0.5, n: [1.4, -1.8], t: [180, 172, 170, 176], l: [[-5.6, L + 0.6, 1.8, 1], [-8.4, L + 2.2, 1.8, 1], [8.8, L + 2.2, -1.2], [6.6, L + 0.2, -1.2]], lag: -2 },
      { h: [-0.8, 1.6], s: [1.2, -0.2], a: 0.2, n: [1.2, -1.4], t: [165, 165, 180, 195], l: [[-2.8, 2.6, 1.8, 1], [-5.8, 4, 1.8, 1], [7, 1, -0.8], [3.8, 0, -0.6]], lag: -0.6 },
      { h: [0.4, 1.4], s: [0.2, -0.8], a: 1, n: [0.8, -1.4], t: [160, 170, 185, 205], l: [[2.4, 2, 1.4, 1], [-0.8, 3.2, 1.6, 1], [2.8, 0, -0.1], [-0.6, 0, 0.2]], lag: 1 },
      { h: [1.4, 0.6], s: [-1, -0.6], a: 1.8, n: [0.4, -1.4], t: [180, 180, 180, 185], l: [[5.4, 1.6, -0.6], [2.4, 2.4, 0, 1], [-1, 0, 0.8], [-4, 0, 1.2]], lag: 1.8 },
    ][i];
    const p = stand(m, { arch: f.a * k * g, face: i > 1 && i < 6 ? 'low' : 'up', tail: f.t, lag: f.lag, head: [f.n[0], f.n[1] * k] });
    p.hip = [m.hx + f.h[0] * g, m.hy + f.h[1] * k]; p.sho = [m.sx + f.s[0] * g, m.sy + f.s[1] * k];
    if (i === 0) { p.hip[1] += 1; p.sho[1] += 1; }
    p.head = [p.sho[0] + m.head[0] + f.n[0], p.sho[1] + m.head[1] + f.n[1] * k];
    p.legs = f.l.map(([x, y, lean, curl], j) => [(j < 2 ? m.hx : m.sx) + x * g * (i === 0 || i === 7 ? 0.9 : 1), Math.round(y * k), lean * k, curl ? { curl: true } : {}]);
    return p;
  },
  stalk(i, m) {
    const s = m.step * 0.75, k = m.k;
    const legs = [cycle(CREEP_H, i + 3, s, k, m.hx + 1.5), cycle(CREEP_H, i, s, k, m.hx + 0.5), cycle(CREEP_F, i + 1, s, k, m.sx + 2), cycle(CREEP_F, i + 4, s, k, m.sx + 1)];
    const near = Math.cos((i + 2) / 6 * Math.PI * 2);
    return stand(m, {
      dh: -1.8 * k, ds: -2.5 * k, head: [1.6, m.low - m.head[1]], face: 'low', blade: 0.5 + 0.6 * Math.max(0, near), bladeX: -near * 0.7,
      tail: [205, 200, 185, 175].map((a, j) => a + [0, 6, 14, 6, -8, -14][i] * (j - 1) * 0.7), lag: 0.3, legs,
    });
  },
  attack(i, m) {
    const k = m.k, g = m.reach, claws = { claws: true };
    const f = [
      { h: [-0.4, -1.8], s: [-0.4, -3.8], a: 0.2, n: [1.2, 0.4], face: 'low', t: [175, 165, 150, 120], l: [[3, 0, -1.6], [1, 0, -1.6], [2.6, 0, 0.2], [0.4, 0, 0.4]], lag: 0.4 },
      { h: [-0.6, -0.8], s: [-0.4, 2.4], a: 0.4, n: [-0.4, 0], face: 'roar', t: [220, 200, 180, 160], l: [[-0.6, 0, 0.4], [-2.6, 0, 0.8], [6.2, 8, -0.8, 2], [4, 5, 0.4]], lag: -1 },
      { h: [-1.2, 1.6], s: [1, 3.4], a: -0.4, n: [0.4, -0.8], face: 'roar', t: [190, 175, 165, 165], l: [[-5.4, 2, 1.6, 1], [-7, 2.4, 1.6, 1], [6.6, 9.6, -1.2, 2], [7.8, 5, -1.2, 2]], lag: -1.8 },
      { h: [0, 1.8], s: [1.4, 1], a: 0.6, n: [0.6, -1.2], face: 'roar', t: [165, 150, 150, 160], l: [[0.4, 2.6, 1, 1], [-1.6, 3, 1.4, 1], [8.4, 4.4, -1, 2], [6.6, 1.2, -1.2, 2]], lag: 0.8 },
      { h: [0.6, -0.4], s: [0.8, -2.2], a: 1.2, n: [0.8, -1.4], face: 'low', t: [160, 150, 170, 190], l: [[3.6, 0, -1.4], [1.6, 0, -1.4], [5.8, 0, -0.8], [2.8, 0, -0.6]], lag: 1.6 },
      { h: [0.2, -0.4], s: [0.2, -0.6], a: 0.4, n: [0.4, -0.6], face: 'low', t: [200, 200, 170, 140], l: [[2.6, 0, -1.2], [-0.4, 0, -1.2], [2.8, 0, -0.2], [0.4, 0, 0]], lag: 0.4 },
    ][i];
    const p = stand(m, { arch: f.a * k, face: f.face, tail: f.t, lag: f.lag });
    p.hip = [m.hx + f.h[0], m.hy + f.h[1] * k]; p.sho = [m.sx + f.s[0], m.sy + f.s[1] * k];
    p.head = [p.sho[0] + m.head[0] + f.n[0], p.sho[1] + m.head[1] + f.n[1] * k];
    p.legs = f.l.map(([x, y, lean, o], j) => [(j < 2 ? m.hx : m.sx) + x * (Math.abs(x) > 4 ? g : 1), Math.round(y * k), lean * k, o === 2 ? claws : o ? { curl: true } : {}]);
    p.legsOverMane = i > 0 && i < 4;
    return p;
  },
  eat(i, m) {
    const k = m.k, up = [0, 1.6, 0, 2.6][i];
    const p = stand(m, {
      dh: [0, 0.2, 0, 0][i], ds: (-2 + [0, 0.5, -0.2, 0.7][i]) * k * (m.dip ?? 1), face: ['down', 'down', 'down', 'chew'][i], lag: [0.6, -0.4, 0.8, 0][i],
      tail: m.tail.map((a, j) => a + [0, -12, 6, 14][i] * j * 0.6), blade: 0.6, legs: [[m.hx + 2.4, 0, -1.2 * k], [m.hx - 1, 0, -1.3 * k], [m.sx + 3.4, 0, -0.4], [m.sx - 0.6, 0, 0.2]],
    });
    p.head = [m.sx + m.head[0] + [1.4, 0.4, 2, 1][i], m.eat + up];
    p.meat = m.meat.slice(0, i === 1 ? 4 : 2);
    return p;
  },
  /** Cub only: crouch and wiggle, pounce, land on the front paws, roll over the back, bat the air, scramble up. */
  play(i, m) {
    const k = m.k, up = { up: true }, flat = { flat: true }, r = m.rump;
    const f = [
      { h: [-0.4, m.hy + 0.5], s: [0, 2.2], a: 0.3, n: [1, -1.4], face: 'up', t: [120, 100, 80], l: [[1.6, 0, -0.8], [-0.4, 0, -0.8], [2.6, 0, 0], [0.8, 0, 0]] },
      { h: [-0.6, m.hy + 1.4], s: [0.6, m.sy + 3], a: 0.4, n: [0.2, -0.6], face: 'play', t: [200, 180, 150], l: [[-0.6, 2, 0.8, { curl: true }], [-3.4, 2, 0.8, { curl: true }], [4.6, 6, -0.4], [4, 2, -0.4]] },
      { h: [0, m.hy + 2], s: [0.8, m.sy - 1.2], a: 0.6, n: [0.4, -1.4], face: 'down', t: [140, 110, 90], l: [[0.4, 3, 0.8, { curl: true }], [-1.2, 2, 0.8, { curl: true }], [3, 0, -0.4], [1.4, 0, -0.2]] },
      { h: [-0.4, r + 0.2], s: [-0.2, r], a: -0.2, n: [0.2, -1.2], face: 'roll', back: true, t: [160, 150, 140], l: [[2.2, 6, -0.6, up], [-1.6, 5, 0.6, up], [2.6, 6, -0.6, up], [0, 5, 0.2, up]] },
      { h: [-0.4, r], s: [-0.2, r + 0.1], a: 0, n: [0.4, -1.2], face: 'roll', back: true, t: [190, 170, 130], l: [[0.6, 5, 0, up], [-2.4, 6, 0.8, up], [3.6, 5, -0.8, up], [0.4, 6, 0, up]] },
      { h: [-0.2, r + 0.4], s: [-0.2, m.sy - 0.6], a: 0.4, n: [0.2, -0.2], face: 'blink', t: [180, 150, 120], l: [[2.8, 0, -1.2, flat], [1.6, 0, -1.2, flat], [2.2, 0, 0], [0, 0, 0]] },
    ][i];
    const hip = [m.hx + f.h[0], f.h[1]], sho = [m.sx + f.s[0], f.s[1]];
    return {
      hip, sho, arch: f.a, face: f.face, onBack: f.back, tail: f.t, lag: 0, breath: 0, blade: 0, bladeX: 0,
      head: [sho[0] + m.head[0] + f.n[0], Math.max(2, sho[1] + m.head[1] + f.n[1] - (f.back ? m.head[1] : 0))],
      legs: f.l.map(([x, y, lean, o], j) => [(j < 2 ? m.hx : m.sx) + x, y, lean * k * 1.6, o || {}]),
    };
  },
  pet(i, m) {
    return stand(m, { arch: [0.5, 1][i], head: [0.3, [0.4, 1.2][i]], face: 'blink', tail: [[130, 105, 85, 40], [125, 95, 70, 10]][i], breath: [0, 0.3][i], lag: [0, 0.6][i] });
  },
  sit(i, m) {
    const k = m.k, r = m.rump, hip = [-4 * k, r + 0.2], sho = [2.2 * k, m.sitY + [0, 0.3][i]];
    return {
      hip, sho, arch: 0.8 * k, breath: [0, 0.3][i], face: ['up', 'blink'][i], head: [sho[0] + m.head[0] * 0.7, sho[1] + m.head[1] + 0.6 + [0, 0.5][i]], lag: [0, 0.4][i], maneUp: 1.8,
      tail: [[200, 185, 180, 165], [200, 185, 165, 130]][i], tailRoot: [hip[0] - r + 0.6, 1.4],
      legs: [[hip[0] + 4.6 * k, 0, -2.4 * k, { flat: true }], [hip[0] + 3 * k, 0, -2.6 * k, { flat: true }], [sho[0] + 3.4, 0, 0], [sho[0] + 0.8, 0, 0, { edge: true }]], blade: 0, bladeX: 0,
    };
  },
  /** Curled up: round back, chin on the paws, tail wrapped along the belly. */
  sleep(i, m) {
    const r = m.rump, k = m.k, hip = [m.hx + 2.2 * k, r + 0.1], sho = [m.sx - 1.4 * k, r + 0.2], b = [0, 0.8][i];
    return {
      hip, sho, arch: 1.5 * k + b, breath: 0, face: 'sleep', head: [sho[0] + m.head[0] - 0.2, m.rest], lag: b * 0.5, blade: 0, bladeX: 0,
      tailFront: true, tailRoot: [hip[0] - r + 0.4, 2.2 * Math.min(1, k)], tail: [[330, 0, 0, 8], [330, 0, 0, 40]][i],
      legs: [null, [hip[0] + 4.6 * k, 0, -2.4 * k, { flat: true }], null, [sho[0] + m.head[0] + 0.6, 0, -2 * k, { flat: true, root: [sho[0] - 0.5, r - 1.4] }]],
    };
  },
  death(i, m) {
    const k = m.k, r = m.rump;
    if (m.cub) {
      const limp = { flat: true, slack: true };
      const cf = [
        { hip: [m.hx - 0.2, 3.9], sho: [m.sx - 0.2, 3.4], arch: 0.2, head: [m.sx + 2.6, 5.4], face: 'slump', tail: [205, 220, 235], lag: 0.3,
          legs: [[m.hx + 2.4, 0, -0.6], [m.hx - 0.8, 0, -0.5], [m.sx + 2.2, 0, -0.3], [m.sx - 0.6, 0, 0.3]] },
        { hip: [m.hx - 0.2, 3.6], sho: [m.sx - 0.2, 2.5], arch: 0.5, head: [m.sx + 2.8, 3.6], face: 'sleep', tail: [215, 225, 210], lag: 0.7,
          legs: [[m.hx + 2.4, 0, -0.9], [m.hx - 0.4, 0, -0.8], [m.sx + 1.6, 0, -1.1, { flat: true }], [m.sx - 0.8, 0, -0.9, { flat: true }]] },
        { hip: [m.hx, 2.9], sho: [m.sx - 0.1, 2.3], arch: 0.1, head: [m.sx + 3.0, 2.4], face: 'sleep', tail: [220, 210, 195], lag: 0.9,
          blood: [[0.5, 0], [1.5, 0]],
          legs: [[m.hx + 3.4, 0, -1.0, limp], [m.hx + 1.0, 0, -1.0, limp], [m.sx + 0.8, 0, -1.0, limp], [m.sx - 1.2, 0, -0.9, limp]] },
        { hip: [m.hx, r + 2.0], sho: [m.sx, r + 1.9], arch: -0.2, head: [m.sx + 3.2, m.rest + 0.8], face: 'dead', tail: [200, 175, 150], lag: 1,
          blood: [[-0.5, 0], [0.5, 0], [1.5, 0], [2.5, 0], [0.5, 1]],
          legs: [[m.hx + 4.6, 1, -1.0, limp], [m.hx + 2.8, 0, -1.0, limp], null, [m.sx + 0.6, 1, -0.8, { ...limp, root: [m.sx - 1.5, r] }]] },
      ][i];
      return { ...cf, breath: 0, blade: 0, bladeX: 0 };
    }
    if (i > 2) return CLIPS.dead(0, m, true);
    const f = [
      { h: [-0.4, -0.8], s: [-0.4, -1.4], n: [-0.2, -3], face: 'low', t: [215, 230, 230, 210], l: [[3.4, 0, -1.4], [-1.4, 0, -1], [3.4, 0, -0.6], [-1.6, 0, 0.8]] },
      { h: [0, -1.6], s: [0, -m.sy / k + r / k + 2], n: [0.2, -m.head[1] / k + 1], face: 'blink', t: [200, 190, 200, 215], l: [[3.6, 0, -1.8], [0, 0, -1.8], [4.6, 0, -1.4], [2.4, 0, -1.4]] },
      { h: [0, -m.hy / k + r / k + 1.8], s: [0, -m.sy / k + r / k + 1.2], n: [0.4, -m.head[1] / k + 0.2], face: 'dead', t: [215, 200, 190, 185], l: [[6, 1, -1.6, 4], [3.6, 0, -1.6, 4], [7, 1, -1.6, 4], [4, 0, -1.6, 4]] },
    ][i];
    const p = stand(m, { dh: f.h[1] * k, ds: f.s[1] * k, dx: f.h[0], face: f.face, tail: f.t, head: [f.n[0], f.n[1] * k], lag: i });
    p.legs = f.l.map(([x, y, lean, o], j) => [(j < 2 ? m.hx : m.sx) + x, y, lean * k, o ? { flat: true, slack: o === 4 } : {}]);
    if (i === 2) p.blood = [[m.sx - 2.5, 0], [m.sx - 1.5, 0], [m.sx - 0.5, 0]];
    return p;
  },
  /** Lying on the side: slack legs stretched to the viewer, head on the ground. */
  dead(i, m, settling = false) {
    const r = m.rump, k = m.k, up = settling ? 1 : 0, hip = [m.hx, r + 1.7], sho = [m.sx, r + 1.5 + up * 0.3], limp = { flat: true, slack: true };
    return {
      hip, sho, arch: -0.4, breath: 0, face: 'dead', head: [sho[0] + m.head[0] + 0.8, m.rest - 0.4 + up], lag: 1, blade: 0, bladeX: 0,
      tail: settling ? [225, 205, 180, 160] : [235, 210, 180, 180],
      blood: m.cub
        ? [[-0.5, 0], [0.5, 0], [1.5, 0], [2.5, 0], [0.5, 1]]
        : [[sho[0] - 4.5, 0], [sho[0] - 3.5, 0], [sho[0] - 2.5, 0], [sho[0] - 1.5, 0], [sho[0] - 0.5, 0], [sho[0] + 0.5, 0], [sho[0] - 2.5, 1], [sho[0] - 1.5, 1]],
      legs: [[hip[0] + 7 * k, 1 + up, -1.8 * k, limp], [hip[0] + 4.2 * k, 0, -1.6 * k, limp], null, [sho[0] + 0.6 * k, 0, -1.4 * k, { ...limp, root: [sho[0] - 2.6 * k, r] }]],
    };
  },
};

/** Skeleton of frame i of a clip, or null for a clip this rig does not know. */
export function catPose(clip, i, m) { return CLIPS[clip]?.(i, m) || null; }
