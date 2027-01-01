/**
 * Raster canvas, outline/pinhole cleanup, and 3D-spin stamp helpers for pixel-art machines.
 * Imported by pixelMachines*.js; reuses scratch flood-fill buffers across frames to avoid allocations.
 */
const EMPTY = 46, OUTLINE = 111; // '.', 'o'

// Scratch memory of the flood fill, grown to the biggest canvas once and reused by every frame.
let seen = new Uint8Array(0), stack = new Int32Array(0);
const decoder = new TextDecoder();

/** Outline the drawing, close its pinholes and enclosed pockets, and return it as strings. Changes `buf`. */
function finishRows(buf, width, height) {
  let minX = width, maxX = -1, minY = height, maxY = -1;
  for (let y = 0; y < height; y++) {
    const off = y * width;
    let l = 0;
    while (l < width && buf[off + l] === EMPTY) l++;
    if (l === width) continue;
    let r = width - 1;
    while (buf[off + r] === EMPTY) r--;
    if (l < minX) minX = l;
    if (r > maxX) maxX = r;
    if (minY === height) minY = y;
    maxY = y;
  }
  const blank = '.'.repeat(width), out = new Array(height).fill(blank);
  if (maxX < minX) return out;
  // Everything below works inside the drawing's bounding box, one pixel wider.
  const ax = Math.max(0, minX - 1), bx = Math.min(width - 1, maxX + 1);
  const ay = Math.max(0, minY - 1), by = Math.min(height - 1, maxY + 1);
  // Outline: an empty pixel beside a drawn one. 'o' written here must not count as drawn, hence the 1 marker.
  for (let y = ay; y <= by; y++) {
    const off = y * width;
    for (let x = ax; x <= bx; x++) {
      const i = off + x;
      if (buf[i] !== EMPTY) continue;
      if ((x > 0 && buf[i - 1] > EMPTY) || (x < width - 1 && buf[i + 1] > EMPTY) ||
          (y > 0 && buf[i - width] > EMPTY) || (y < height - 1 && buf[i + width] > EMPTY)) buf[i] = 1;
    }
  }
  for (let y = ay; y <= by; y++) for (let i = y * width + ax, end = y * width + bx; i <= end; i++) if (buf[i] === 1) buf[i] = OUTLINE;
  const x0 = Math.max(1, ax), x1 = Math.min(width - 2, bx);
  const y0 = Math.max(1, ay), y1 = Math.min(height - 2, by);
  // (a) single pixels pinched between two diagonal steps of the outline
  for (let k = 0; k < 2; k++) {
    let changed = false;
    for (let y = y0; y <= y1; y++) {
      for (let i = y * width + x0, end = y * width + x1; i <= end; i++) {
        if (buf[i] === EMPTY && buf[i - width] !== EMPTY && buf[i + width] !== EMPTY && buf[i - 1] !== EMPTY && buf[i + 1] !== EMPTY) { buf[i] = OUTLINE; changed = true; }
      }
    }
    if (!changed) break;
  }
  fillPockets(buf, width, x0, x1, y0, y1);
  for (let y = ay; y <= by; y++) out[y] = decoder.decode(buf.subarray(y * width, (y + 1) * width));
  return out;
}

// (b) any pocket of background fully enclosed by the silhouette: flood the outside from the box border
// one horizontal run at a time, then paint whatever was not reached.
function fillPockets(buf, width, x0, x1, y0, y1) {
  if (seen.length < buf.length) { seen = new Uint8Array(buf.length); stack = new Int32Array(buf.length); }
  seen.fill(0, y0 * width, (y1 + 1) * width);
  let top = 0;
  const flood = start => {
    if (seen[start] || buf[start] !== EMPTY) return;
    stack[0] = start; top = 1; seen[start] = 1;
    while (top) {
      const at = stack[--top], y = (at / width) | 0, off = y * width;
      let l = at, r = at;
      while (l > off + x0 && buf[l - 1] === EMPTY) seen[--l] = 1;
      while (r < off + x1 && buf[r + 1] === EMPTY) seen[++r] = 1;
      for (const step of [-width, width]) {
        if (step < 0 ? y <= y0 : y >= y1) continue;
        let open = false;
        for (let i = l + step; i <= r + step; i++) {
          if (buf[i] !== EMPTY || seen[i]) { open = false; continue; }
          if (!open) { stack[top++] = i; seen[i] = 1; open = true; } // one seed per run
        }
      }
    }
  };
  for (let x = x0; x <= x1; x++) { flood(y0 * width + x); flood(y1 * width + x); }
  for (let y = y0; y <= y1; y++) { flood(y * width + x0); flood(y * width + x1); }
  for (let y = y0; y <= y1; y++) for (let i = y * width + x0, end = y * width + x1; i <= end; i++) if (buf[i] === EMPTY && !seen[i]) buf[i] = OUTLINE;
}

// Three-quarter projection, also used by the headlight anchors.
export const MACHINE_DX = -0.77, MACHINE_DY = 0.33;

// Screen-space, one fine pixel per sample. Local origin at the axle / hip line.
export function rig(width, height, pose, f) {
  // One byte (the ASCII code of the colour character) per art pixel, row after row.
  const buf = new Uint8Array(width * height).fill(EMPTY);
  const originX = width / 2, originY = height - 2;
  const dx = MACHINE_DX, dy = MACHINE_DY;
  function point(a, b, z) {
    return [Math.round(a * dx + b * dy * 2), Math.round(a * dy - b * dx / 2 - z)];
  }
  function dot(x, y, c) {
    const row = originY + Math.round(y), column = originX + Math.round(x);
    if (row >= 0 && row < height && column >= 0 && column < width) buf[row * width + column] = c.charCodeAt(0); // debris may leave the canvas
  }
  function line(x, y, u, v, c, thickness = 1) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x - u), Math.abs(y - v)))), code = c.charCodeAt(0);
    const du = u - x, dv = v - y;
    for (let i = 0; i <= n; i++) {
      const column = originX + Math.round(x + du * i / n);
      if (column < 0 || column >= width) continue;
      const base = y + dv * i / n;
      for (let j = 0; j < thickness; j++) {
        const row = originY + Math.round(base + j);
        if (row >= 0 && row < height) buf[row * width + column] = code;
      }
    }
  }
  function oval(x, y, w, h, c) {
    for (let i = -h; i <= h; i++) {
      const d = Math.round(w * Math.sqrt(1 - i * i / (h * h)));
      line(x - d, y + i, x + d, y + i, c);
    }
  }
  function stamp(x, y, text, flip = false) {
    text.split('/').forEach((row, j) => {
      for (let i = 0; i < row.length; i++) if (row[i] !== '.') dot(x + (flip ? -i : i), y + j, row[i]);
    });
  }
  const walk = pose === 'walk', death = pose === 'death' ? f : 0, shot = pose === 'attack' ? f : 0;
  function burn(x, y) {
    if (!death) return;
    for (let i = 0; i <= death; i++) {
      const u = x + 2 * i + (i % 2 ? -3 : 1), v = y - 4 * i;
      oval(u, v, 4 + (i % 3), 4, 'S'); oval(u - 1, v - 1, 4, 3, 'I');
      oval(u - 2, v - 2, 2, 1, 'G');
    }
    for (const j of [-5, 3, -1]) {
      const h = 4 + (death * 3 + j + 5) % 9;
      for (let i = 0; i < h; i++) {
        const u = x + j + Math.round(i * .35), r = Math.floor((h - i) * .35);
        line(u - r, y - i, u + r, y - i, i < h / 3 ? 'U' : i < h * .7 ? 'O' : 'J');
      }
      dot(x + j * 2 + death, y - h - 4, 'y');
    }
  }
  function flash(x, y, energy = false, scale = 1) {
    if (shot === 3) {
      for (let i = 0; i < 7; i++) {
        const a = i * 1.8, d = (i % 2 ? 7 : 4) * scale;
        line(x, y, x + Math.cos(a) * d, y + Math.sin(a) * d, energy ? 'u' : 'O', 2);
      }
      oval(x, y, Math.max(2, Math.round(4 * scale)), Math.max(2, Math.round(3 * scale)), energy ? 'u' : 'y');
      oval(x, y, Math.max(1, Math.round(2 * scale)), Math.max(1, Math.round(2 * scale)), 'V');
      line(x, y, x + dx * 12 * scale, y + dy * 12 * scale, energy ? 'V' : 'U', 2);
    } else if (shot === 4) {
      const u = x + dx * 2, v = y - 1;
      oval(u + dx, v - 2, 3, 2, 'G'); oval(u, v, 3, 2, 'H'); oval(u - dx, v - 1, 2, 1, 'v');
    } else if (shot > 4) {
      const u = x + dx * 5, v = y - (shot - 3) * 4;
      oval(u + 3, v - 2, 3, 2, 'G'); oval(u, v, 3, 2, 'H'); oval(u - 2, v, 2, 1, 'v');
    }
  }
  function put(x, y, c) { if (y >= 0 && y < height && x >= 0 && x < width && c && c !== '.') buf[y * width + x] = c.charCodeAt(0); }
  function lowest() {
    for (let i = buf.length - 1; i >= 0; i--) if (buf[i] !== EMPTY) return (i / width) | 0;
    return -1;
  }
  // Shift the whole drawing so the lowest pixel sits on the bottom row (used by aircraft).
  function settle() {
    const low = lowest();
    if (low < 0 || low === height - 1) return;
    const shift = (height - 1) - low;
    buf.copyWithin(shift * width, 0, (low + 1) * width);
    buf.fill(EMPTY, 0, shift * width);
  }
  function rows() { return finishRows(buf, width, height); }
  return { point, dot, line, oval, stamp, rows, buf, lowest, put, settle, walk, shot, death, f, dx, dy, flash, burn, pose, w: width, h: height };
}

// Rotate the drawing of rig `source` about (px, py) into a buffer `pad` pixels wider on every side
// (nearest-neighbour, forward splat so 1 px lines stay connected), close the holes the rotation left
// (`passes` times) and report the bounding box. The buffer is shared: use it before the next call.
let spun = new Uint8Array(0);
export function spin(source, angle, px, py, pad = 0, passes = 1) {
  const { buf, w, h } = source;
  const bw = w + pad * 2, bh = h + pad * 2, size = bw * bh;
  if (spun.length < size) spun = new Uint8Array(size);
  const out = spun;
  out.fill(EMPTY, 0, size);
  const ca = Math.cos(angle), sa = Math.sin(angle);
  let minX = bw, maxX = -1, minY = bh, maxY = -1;
  for (let y = 0; y < h; y++) {
    const ly = y - py;
    for (let x = 0, i = y * w; x < w; x++, i++) {
      const c = buf[i];
      if (c === EMPTY) continue;
      const lx = x - px;
      const nx = Math.round(px + lx * ca - ly * sa) + pad, ny = Math.round(py + lx * sa + ly * ca) + pad;
      if (nx < 0 || nx >= bw || ny < 0 || ny >= bh) continue;
      out[ny * bw + nx] = c;
      if (nx < minX) minX = nx;
      if (nx > maxX) maxX = nx;
      if (ny < minY) minY = ny;
      if (ny > maxY) maxY = ny;
    }
  }
  // A hole has drawn pixels on all four sides, so it can only lie strictly inside the box.
  for (let k = 0; k < passes; k++) for (let y = Math.max(1, minY + 1); y <= Math.min(bh - 2, maxY - 1); y++) {
    for (let x = Math.max(1, minX + 1); x <= Math.min(bw - 2, maxX - 1); x++) {
      const i = y * bw + x;
      if (out[i] !== EMPTY) continue;
      if (out[i - bw] !== EMPTY && out[i + bw] !== EMPTY && out[i - 1] !== EMPTY && out[i + 1] !== EMPTY) out[i] = out[i - bw];
    }
  }
  return { buf: out, w: bw, h: bh, minX, maxX, minY, maxY };
}

/** Copy the box of a spun drawing onto rig `p`, moved by (sx, sy). */
export function stampSpun(p, turned, sx, sy) {
  const { buf, w, minX, maxX, minY, maxY } = turned;
  for (let y = minY; y <= maxY; y++) {
    const ty = y + sy;
    if (ty < 0 || ty >= p.h) continue;
    for (let x = minX, i = y * w + minX; x <= maxX; x++, i++) {
      const tx = x + sx;
      if (buf[i] !== EMPTY && tx >= 0 && tx < p.w) p.buf[ty * p.w + tx] = buf[i];
    }
  }
}
