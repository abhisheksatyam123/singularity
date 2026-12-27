// A picture under construction: parts are painted back to front, then outlined.
import { GROUND, at, canvasSize } from './geometry.js';

// inner is the colour of the line that separates two overlapping parts.
export function createCanvas(inner, size = canvasSize()) {
  const { width: WIDTH, height: HEIGHT, originX: ORIGIN_X, originY: ORIGIN_Y } = size;
  const grid = Array.from({ length: HEIGHT }, () => Array(WIDTH).fill('.'));
  const owner = Array.from({ length: HEIGHT }, () => Array(WIDTH).fill(''));

  // Copies cells into the picture. Where they overlap a part named in `over`,
  // a one-pixel contour separates the two shapes.
  function paint(name, cells, { over = [], contour = inner, keep = () => true } = {}) {
    const taken = new Set(cells.map(([x, y]) => at(x, y)));
    for (const [x, y] of cells) {
      for (const [i, j] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
        const X = x + i;
        const Y = y + j;
        if (taken.has(at(X, Y))) continue;
        if (!over.includes(owner[Y + ORIGIN_Y]?.[X + ORIGIN_X])) continue;
        if (Y > GROUND || !keep(X, Y)) continue;
        grid[Y + ORIGIN_Y][X + ORIGIN_X] = contour;
      }
    }
    for (const [x, y, colour] of cells) {
      // Whatever reaches below the sole line is in the ground.
      if (y > GROUND) continue;
      if (grid[y + ORIGIN_Y]?.[x + ORIGIN_X] === undefined) continue;
      grid[y + ORIGIN_Y][x + ORIGIN_X] = colour;
      owner[y + ORIGIN_Y][x + ORIGIN_X] = name;
    }
  }

  // Character art to cells. slide(row) shifts single rows, to lean a torso.
  function cellsOf(x, y, rows, slide = () => 0) {
    const cells = [];
    rows.forEach((row, j) => {
      [...row].forEach((colour, i) => {
        if (colour !== '.') cells.push([Math.round(x) + i + slide(j), Math.round(y) + j, colour]);
      });
    });
    return cells;
  }

  // One tapered bone in three flat tones, lit from the upper left.
  // band recolours a stretch of it, so straps follow the limb.
  function bone(from, to, r, R, tones, band) {
    const cells = [];
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const square = dx * dx + dy * dy || 1;
    for (let x = Math.floor(Math.min(from[0], to[0]) - r - 2); x <= Math.max(from[0], to[0]) + r + 2; x++) {
      for (let y = Math.floor(Math.min(from[1], to[1]) - r - 2); y <= Math.max(from[1], to[1]) + r + 2; y++) {
        const raw = ((x - from[0]) * dx + (y - from[1]) * dy) / square;
        const t = Math.max(0, Math.min(1, raw));
        const u = x - from[0] - t * dx;
        const v = y - from[1] - t * dy;
        const radius = r + (R - r) * t + 0.5 * Math.sin(t * Math.PI);
        if (u * u + v * v > radius * radius) continue;
        const shade = (u + 0.68 * v) / radius;
        const strapped = band && raw >= band.from && raw <= band.to;
        const ramp = strapped ? band.tones : tones;
        cells.push([x, y, ramp[shade < -0.05 ? 0 : shade < 0.55 ? 1 : 2]]);
      }
    }
    return cells;
  }

  // Later cells win, so two bones become one shape without an inner line.
  function join(...lists) {
    const merged = new Map();
    for (const cell of lists.flat()) merged.set(at(cell[0], cell[1]), cell);
    return [...merged.values()];
  }

  // Art mapped onto two screen vectors: one per column, one per row.
  // anchor is the [column, row] that lands on point. Used for falling bodies.
  function turned(rows, anchor, point, column, row) {
    const cells = [];
    const det = column[0] * row[1] - column[1] * row[0];
    const far = Math.ceil(Math.hypot(rows.length, Math.max(...rows.map((line) => line.length)))) + 20;
    for (let y = -far; y <= far; y++) {
      for (let x = -far; x <= far; x++) {
        const px = Math.round(point[0]) + x;
        const py = Math.round(point[1]) + y;
        const dx = px - point[0];
        const dy = py - point[1];
        const i = Math.round((dx * row[1] - dy * row[0]) / det + anchor[0]);
        const j = Math.round((dy * column[0] - dx * column[1]) / det + anchor[1]);
        const colour = rows[j]?.[i] ?? '.';
        if (colour !== '.') cells.push([px, py, colour]);
      }
    }
    return cells;
  }

  let picture = null;

  // Closed outline around everything solid. Effects may be added afterwards.
  function outline() {
    const solid = (x, y) => (grid[y]?.[x] ?? '.') !== '.';
    picture = grid.map((row, y) =>
      row.map((colour, x) => {
        if (colour !== '.') return colour;
        return solid(x, y + 1) || solid(x + 1, y) || solid(x - 1, y) || solid(x, y - 1) ? 'o' : '.';
      }),
    );
  }

  // Effects have no outline and only fill empty pixels of the finished picture.
  function effect(x, y, colour) {
    if (picture[y]?.[x] === '.') picture[y][x] = colour;
  }
  function burst(x, y, rows) {
    for (const [i, j, colour] of cellsOf(x, y, rows)) effect(i + ORIGIN_X, j + ORIGIN_Y, colour);
  }

  // A short crescent on the path a weapon head has just left.
  // spin 1: the head came from the clockwise side, -1: from the other.
  function smear(pivot, head, big, spin = 1) {
    const [sx, sy] = pivot;
    const [hx, hy] = head;
    const reach = Math.hypot(hx - sx, hy - sy);
    // A tighter circle than the real swing, so the curve shows in a few pixels.
    const radius = big ? 15 : 13;
    const cx = hx + ((sx - hx) * radius) / reach;
    const cy = hy + ((sy - hy) * radius) / reach;
    const start = Math.atan2(hx - cx, cy - hy);
    const [from, to] = big ? [0.1, 1.3] : [0.05, 1.3];
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const px = x - ORIGIN_X - cx;
        const py = y - ORIGIN_Y - cy;
        const angle = Math.atan2(Math.sin(spin * (Math.atan2(px, -py) - start)), Math.cos(Math.atan2(px, -py) - start));
        const turn = (angle - from) / (to - from);
        if (turn < 0 || turn > 1) continue;
        const depth = radius + 2 - Math.hypot(px, py);
        const thick = 3.6 * Math.sqrt(1 - turn);
        if (depth < 0 || depth > thick) continue;
        effect(x, y, depth < thick * 0.5 ? 'w' : 'a');
      }
    }
  }

  // Speed marks of a thrust: two flat wedges beside the shaft, just behind the head.
  // sin, cos: direction of the tool. far: length of the marks. apart: distance from the shaft.
  function streak(head, { sin, cos }, { near = 7, far = 17, apart = 3 } = {}) {
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const px = x - ORIGIN_X - head[0];
        const py = y - ORIGIN_Y - head[1];
        const back = -(px * sin - py * cos);
        const across = px * cos + py * sin;
        if (back < near || back > far) continue;
        const thick = 2.2 * Math.sqrt((far - back) / (far - near));
        const off = Math.abs(across) - apart;
        // Pale on the lit side, tan on the other.
        if (off >= 0 && off < thick) effect(x, y, across * (cos - sin) < 0 ? 'w' : 'a');
      }
    }
  }

  const finish = () => picture.map((row) => row.join(''));
  return { paint, cellsOf, turned, bone, join, outline, burst, smear, streak, finish };
}

// Keeps contours away from a shoulder, where the arm grows out of the torso.
export const awayFrom = ([X, Y], distance) => (x, y) => Math.hypot(x - X, y - Y) > distance;
