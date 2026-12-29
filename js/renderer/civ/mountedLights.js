/**
 * Lights on riders, carts, siege engines and boats. A rider holds his own (people/lights.js). Where no hand is free or
 * nobody sits there, one stands on the rig. Its place is chosen on the standing picture and then followed through the
 * other frames by matching the pixels around it, so it rocks with the saddle or the deck.
 */
import { LAMP } from './people/lights.js';

let riding = null;
/** Style for the people drawn into a rig while `draw` runs, or null. */
export const riderLight = () => riding;
export function withRiderLight(style, draw) {
  riding = style;
  try { return draw(); } finally { riding = null; }
}

const solid = (rows, x, y) => (rows[y]?.[x] ?? '.') !== '.';
/** Share of the way from the front to the rear, for each view N, NW, W, SW, S. */
const REAR = [0.62, 0.68, 0.74, 0.68, 0.38];
const PATCH = 6, SEARCH = 8;

/** A spot with something to stand on, at about the height of a man, near the rear of the rig. */
function footing(rows, rear) {
  const h = rows.length, w = rows[0].length;
  let left = w, right = -1, ground = 0;
  rows.forEach((row, y) => {
    const a = row.search(/[^.]/);
    if (a < 0) return;
    left = Math.min(left, a); right = Math.max(right, row.replace(/\.+$/, '').length - 1); ground = y;
  });
  if (right < left) return null;
  const want = left + (right - left) * rear;
  let best = null;
  for (let x = left + 3; x <= right - 3; x++) {
    let y = 0;
    while (y < h && !(solid(rows, x, y) && solid(rows, x - 1, y + 2) && solid(rows, x + 1, y + 2))) y++;
    const height = ground - y;
    const cost = Math.abs(x - want) + 3 * Math.max(0, 20 - height) + 3 * Math.max(0, height - 42);
    if (y < h && (!best || cost < best.cost)) best = { x, y, cost };
  }
  return best;
}

/** The same spot in another frame. */
function follow(from, to, spot) {
  let best = { x: spot.x, y: spot.y, cost: Infinity };
  for (let dy = -SEARCH; dy <= SEARCH; dy++) for (let dx = -SEARCH; dx <= SEARCH; dx++) {
    let cost = (Math.abs(dx) + Math.abs(dy)) * 1.5;
    for (let j = -PATCH; j <= PATCH && cost < best.cost; j++) for (let i = -PATCH; i <= PATCH; i++) {
      if ((from[spot.y + j]?.[spot.x + i] ?? '.') !== (to[spot.y + dy + j]?.[spot.x + dx + i] ?? '.')) cost++;
    }
    if (cost < best.cost) best = { x: spot.x + dx, y: spot.y + dy, cost };
  }
  return best;
}

const POLES = {
  torch: ['.!!.', '.!!.', '!!!!', '!!!!', 'mhhm', 'mhhm', '.br.', '.br.', '.br.', '.br.', '.br.', '.br.', '.br.'],
  lantern: ['.jj.', 'jjjJ', 'k!!k', 'k!!k', 'k!!k', 'jjjJ', '.kk.', '.kk.', '.kk.', '.kk.', '.kk.'],
};
POLES.lamp = POLES.lantern;

export const hasLamp = (rows) => rows.some((row) => row.includes(LAMP));

/** `rows` with a light standing on the rig; `still` is its picture at rest. rear: where along it, front 0 to rear 1. */
export function mountLight(rows, still, view, style, rear = REAR[view]) {
  const spot = footing(still, rear);
  if (!spot) return rows;
  const { x, y } = rows === still ? spot : follow(still, rows, spot);
  const art = POLES[style], grid = rows.map((row) => [...row]);
  const top = Math.max(1, y - art.length + 2), left = x - 1;
  const put = (i, j, c, over) => { if (grid[j]?.[i] !== undefined && (over || grid[j][i] === '.')) grid[j][i] = c; };
  art.forEach((line, j) => [...line].forEach((c, i) => {
    if (c === '.') return;
    for (const [u, v] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) if ((art[j + v]?.[i + u] ?? '.') === '.') put(left + i + u, top + j + v, 'o', false);
  }));
  art.forEach((line, j) => [...line].forEach((c, i) => { if (c !== '.') put(left + i, top + j, c, true); }));
  return grid.map((row) => row.join(''));
}
