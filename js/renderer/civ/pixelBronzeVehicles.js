// Bronze transport and war rigs. Same fine grid, team inks and ground pivot as
// pixelPeople. Single SW view; east/west mirroring is handled externally.
import { INK, art, recolour } from './people/art.js';
import { crewVest } from './mountedCrew.js';
import { mountLight } from './mountedLights.js';

const types = ['war_chariot', 'bullock_cart', 'galley', 'transport_ship'];
export const isBronzeVehicle = type => types.includes(type);
export const vehiclePalette = INK;

export function vehicleKey(unit, sel) {
  const { typeId, equipment } = unit;
  const weapon = typeId === 'war_chariot' ? 'wpn_chariot_lance' : typeId === 'galley' ? 'wpn_bronze_ram' : null;
  const armed = weapon && (!equipment || equipment.weapon === weapon);
  const vest = crewVest(typeId, equipment);
  const pose = ['walk', 'attack', 'death'].includes(sel.pose) ? sel.pose : 'idle';
  const count = pose === 'walk' ? 8 : pose === 'idle' ? 4 : 6;
  const index = Number.isFinite(sel.phase) && pose !== 'death' ? Math.floor(sel.phase * count) : sel.frame;
  return ['vehicle', typeId, pose, Math.max(0, Math.min(count - 1, index | 0)), armed ? 1 : 0].join(':') + (vest ? ':' + vest : '');
}

const horse = art(`
  ..........br..mh
  ..........rrmmhh
  ........brbbbrrhh
  ......bsbbrrrbrmhh
  .....brerbbbrbbrmhh
  ....rrrbbmbrrrbbrmhh
  ..brbbrrmrrrbbrrrmhh
  .ssrrbTmhrbbbbbrrmhhh
  .sbbrTTmmrbbbbbrmrmhh
  .mkmmhh..bbbsbbbrmrmh
  ..mmm....bbsbbbrbrmmhh
  .........brbbrbrrrmrhh
  .........brrbmrmrrrmmh
  .........Trmrbbrrrrrmh
  .........uTTrbbbbrrrmh
  ..........uuTTTTTTTtth`);
const ox = art(`
  .....www...........w
  ......wwww.......wwH
  .......wHHwwwwwwwHG
  .......slllHGGGGgg
  .....sswwHHHHGggggmm
  ....llwwwwHHGmmkkmm
  ....lwewwHGGgskggk
  ...sssswwwHGGgggggg
  ..sssbrrHGGkkkggggg
  ..gkeggbGkkGGGGGGggg
  ..kkgggggkHHHHHGGGgg
  ....ggggHHHHHHHHGGgg
  .......kkgGGGHHHHGgk
  .........gggggGggkkk`);
const rider = art(`
  ....yyjjJ
  ...yjyyjjJ
  ..yyjyjjjjm
  ..uTTTTTTtt
  ..lssshhjjm
  .slerrshhm
  .bllsssbhm
  ..rsbbbrh
  ...rrbrr
  ..uTTTTTtt
  .yuTtttJJJm
  .yjJjJyjJjm
  .jJyjJjyJjm
  .jJjJyjJjjm
  .hmmmyymhh`);
// The driver in clothes from his inventory: the same man, with cloth where the standard dress has bronze scales.
const dressedRider = (colours) => [...rider.slice(0, 10), ...recolour(rider.slice(10), colours)];
const RIDERS = {
  '': rider,
  linen: dressedRider({ y: 'w', u: 'w', T: 'H', t: 'H', j: 'w', J: 'H', m: 'G', h: 'G' }),
  padded: dressedRider({ y: 'w', j: 'u', J: 'T', m: 't' }),
};

// Discrete pixel primitives: one frame is generated on first use, never per draw.
function picture() {
  const grid = Array.from({ length: 72 }, () => Array(104).fill('.'));
  function dot(x, y, colour) {
    const row = grid[Math.round(y)];
    if (row && x > 0 && x < 103) row[Math.round(x)] = colour;
  }
  function line(x, y, u, v, colour, width = 1) {
    const n = Math.max(1, Math.abs(u - x), Math.abs(v - y));
    for (let i = 0; i <= n; i++) for (let j = 0; j < width; j++) dot(x + (u - x) * i / n, y + (v - y) * i / n + j, colour);
  }
  function oval(x, y, w, h, colour) {
    for (let j = -h; j <= h; j++) {
      const dx = Math.round(w * Math.sqrt(1 - (j / h) ** 2));
      line(x - dx, y + j, x + dx, y + j, colour);
    }
  }
  function stamp(x, y, rows) {
    rows.forEach((row, j) => [...row].forEach((c, i) => { if (c !== '.') dot(x + i, y + j, c); }));
  }
  return { dot, line, oval, stamp, grid };
}

function cart(pic, oxen, armed, pose, f, vest) {
  const { line, oval, stamp } = pic;
  const walk = pose === 'walk', strike = pose === 'attack', fall = pose === 'death' ? f : 0;
  const step = walk ? Math.PI * f / 4 : 0;
  const bounce = walk ? Math.round(Math.cos(step * 2)) : (f === 2 ? 1 : 0);
  const y = 41 + bounce + 3 * fall;
  const fur = oxen ? 'H' : 'b', shade = oxen ? 'G' : 'r';
  for (let j = 0; j < 4; j++) {
    const x = [25, 44, 21, 40][j], a = step + [0, 2, 4, 6][j] * Math.PI / 4;
    const stride = walk ? Math.round(Math.cos(a) * (oxen ? 4 : 7)) : 0;
    const foot = x + stride + (j % 2 ? 1 : -1) * (fall + 1);
    const floor = (j < 2 ? 65 : 69) - (walk ? Math.max(0, Math.round(Math.sin(a) * 5)) : 0);
    const knee = x + Math.round(stride / 2) + (j % 2 ? 3 : -2);
    for (let k = -1; k <= 2; k++) {
      const tone = j < 2 ? 'k' : k < 0 ? fur : shade;
      line(x + k, y + 4, knee + k, y + 14 - fall, tone);
      line(knee + k, y + 14 - fall, foot + k, floor - 1, tone);
    }
    line(foot - 2, floor - 1, foot + 1, floor - 1, 'd', 2);
  }
  line(46, y, 54, y + 7, 'h', 3);line(54, y + 7, 52 + bounce * 2, y + 15, 'm', 3);
  oval(33, y + 3, 17, 8, shade);oval(33, y, 16, 6, fur);oval(39, y - 2, 6, 2, oxen ? 'w' : 's');
  stamp(6, y - (oxen ? 10 : 15) + (strike && f === 3 ? -2 : 0), oxen ? ox : horse);
  for (let i = 0; i < 6; i++) line(22 + i, y - 5, 26 + i, y + 10, 'huTTth'[i]);
  line(22, y + 5, 76, 54 + fall, 'h', 4);line(22, y + 6, 76, 55 + fall, 's');
  const seat = 46 + bounce + 2 * fall;
  if (oxen) {
    for (const [x, dy] of [[71, -9], [81, -6], [65, -3]]) {
      oval(x, seat + dy, 7, 9, 'm');oval(x, seat + dy - 1, 6, 8, 's');oval(x - 1, seat + dy - 4, 4, 4, 'l');
      line(x - 5, seat + dy, x + 5, seat + dy, 'r', 2);
    }
  } else {
    const hand = seat - (strike ? [6, 9, 12, 11, 7, 5][f] : 7);
    stamp(65 + fall, seat - 17 + fall, RIDERS[vest]);
    line(67, seat - 6, 56, seat - 2, 's', 3);line(56, seat - 2, 13, y - 6, 'h');
    line(74, seat - 5, 64, hand, 'b', 4);line(74, seat - 5, 64, hand, 'l');
    if (armed) {
      const tip = hand - (strike ? [6, 9, 10, 2, -1, 3][f] : 10);
      line(36, tip, 85, hand + Math.round((hand - tip) * 0.75), 'm', 3);
      line(36, tip, 85, hand + Math.round((hand - tip) * 0.75), 's');
      oval(36, tip + 1, 6, 2, 'j');line(29, tip, 39, tip, 'y');line(39, tip - 1, 42, tip, 'T', 4);
    }
    oval(65, hand, 2, 2, 's');
  }
  for (let i = 0; i < 14; i++) line(58 + (i >> 2), seat + i, 89 - (i >> 2), seat + i, 'hyjuTTTthbrmhh'[i]);
  const x = 74 + fall * 2, center = 59 + Math.min(fall, 2);
  oval(x, center, 11, 11, 'h');oval(x, center, 10, 10, 'j');oval(x, center, 8, 8, 'k');
  for (let n = 0; n < 6; n++) {
    const a = n * Math.PI / 3 + (walk ? f * Math.PI / 24 : 0);
    line(x, center, x + Math.round(8 * Math.cos(a)), center + Math.round(8 * Math.sin(a)), 's', 2);
  }
  oval(x, center, 4, 4, 'h');oval(x, center, 3, 3, armed ? 'y' : 'b');oval(x, center, 1, 1, 'm');
}

function boat(pic, war, armed, pose, f) {
  const { line, oval, dot } = pic;
  const rowing = pose === 'walk';
  const wave = (rowing ? [0, 1, 2, 1, 0, -1, -2, -1] : [0, 1, 0, -1, 0, 1])[f];
  const sink = pose === 'death' ? 6 * f : 0;
  const y = 49 + wave + sink;
  for (let x = 49; x < 53; x++) line(x, y - 43, x, y, x === 50 ? 's' : 'm');
  for (let j = 0; j < 6; j++) line(52, y - 43 + j, 68 + j, y - 42 + j + wave, j === 0 ? 'u' : 'T');
  line(24, y - 34, 79, y - 34, 'h', 3);line(24, y - 34, 79, y - 34, 's');
  for (let j = 0; j <= 22; j++) {
    const shift = Math.round((4 + wave) * Math.sin(j * Math.PI / 22));
    for (let i = 0; i <= 44; i++) {
      const edge = i < 2 || i > 42 || j === 22;
      const stripe = war && Math.abs(i - 22) < 6;
      const c = stripe ? (j < 15 ? 'T' : 't') : i % 11 === 0 || j > 18 ? 'H' : 'w';
      dot(29 + i - shift, y - 31 + j - Math.round((i - 22) ** 2 / 170), edge ? 's' : c);
    }
  }
  if (!war) for (const x of [35, 49, 63]) {
    oval(x, y - 4, 8, 5, 'r');oval(x, y - 5, 7, 4, 's');line(x, y - 9, x, y - 1, 'k', 2);
  }
  for (let x = 15; x <= 90; x++) {
    const side = Math.abs(52 - x) / 38;
    const top = y - Math.round(12 * side ** 5);
    const base = y + 13 - Math.round(22 * side ** 5);
    for (let j = top; j <= base; j++) dot(x, j, 'hsyTuTthbbrmrrmhh'[j - top] || 'h');
  }
  line(15, y - 10, 7, y - 16, 'r', 4);oval(9, y - 16, 3, 3, 'j');dot(8, y - 16, 'o');
  if (armed) {
    line(8, y + 5, 26, y + 3, 'j', 4);line(5, y + 5, 25, y + 2, 'y');
    const draw = pose === 'attack' ? [0, 2, 5, 0, 0, 0][f] : 0;
    oval(28, y - 9, 3, 4, 's');line(25, y - 11, 31, y - 11, 'T', 2);
    line(17, y - 15, 13, y - 8, 'b', 2);line(13, y - 8, 17, y - 1, 'b', 2);
    line(17, y - 15, 18 + draw, y - 8, 'w');line(17, y - 1, 18 + draw, y - 8, 'w');
    line(16, y - 7, 29, y - 7, 's', 2);
  }
  for (let i = 0; i < (war ? 6 : 4); i++) {
    const u = (war ? 32 : 36) + i * (war ? 8 : 11);
    const x = u + 6 + (rowing ? Math.round(9 * Math.sin(f * Math.PI / 4)) : 0);
    // Oars dip on the power stroke and lift on the return stroke.
    const v = y + 16 - (rowing ? Math.round(3 * Math.cos(f * Math.PI / 4)) : 0);
    oval(u, y + 5, 2, 2, 'h');line(u, y + 5, x, v, 'm', 3);line(u, y + 5, x, v, 'l');
    if (rowing && f >= 3 && f <= 5) line(x - 2, v + 1, x + 3, v + 1, 'w');
  }
}

export function vehicleRows(key) {
  if (typeof key !== 'string') return null;
  const [rig, light] = key.split('#'), rows = plainRows(rig);
  if (!rows || !light) return rows;
  const [, type, pose, frame, ...gear] = rig.split(':');
  const still = pose === 'idle' && frame === '0' ? rows : plainRows(['vehicle', type, 'idle', 0, ...gear].join(':'));
  // Preserve side-view lamp footing share for bronze rigs.
  return mountLight(rows, still, light, type === 'war_chariot' ? 0.93 : 0.74);
}

function plainRows(key) {
  const parts = key.split(':');
  if (parts.length !== 5 && parts.length !== 6) return null;
  const [prefix, type, pose, frame, armed, vest = ''] = parts;
  if (prefix !== 'vehicle' || (parts.length === 6 && !vest)) return null;
  if (!Object.hasOwn(RIDERS, vest)) return null;
  if (!isBronzeVehicle(type) || !['idle', 'walk', 'attack', 'death'].includes(pose)) return null;
  if (!/^[0-7]$/.test(frame) || (armed !== '0' && armed !== '1')) return null;
  const pic = picture(), f = Number(frame);
  if (type === 'war_chariot' || type === 'bullock_cart') cart(pic, type === 'bullock_cart', armed === '1', pose, f, vest);
  else boat(pic, type === 'galley', armed === '1', pose, f);
  // Pitch the carriage or hull in the SW view, keeping the feet grounded.
  const slope = -0.105;
  const rows = Array.from({ length: 88 }, () => Array(104).fill('.'));
  for (let x = 1; x < 103; x++) {
    const lift = Math.max(0, Math.round(Math.abs(slope) * 46 - (x - 52) * slope));
    for (let y = 0; y < 71; y++) {
      const row = rows[16 + y - lift];
      if (row) row[x] = pic.grid[y][x];
    }
  }
  return rows.map((row, y) => row.map((c, x) => {
    if (c !== '.') return c;
    return [row[x - 1], row[x + 1], rows[y - 1]?.[x], rows[y + 1]?.[x]].some(q => q && q !== '.') ? 'o' : '.';
  }).join(''));
}
