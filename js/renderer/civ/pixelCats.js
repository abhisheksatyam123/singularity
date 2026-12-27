/**
 * Native pixel art for the campaign's big cats (lion, lioness, cub, tiger, tigress): species shapes, coats and faces.
 * The skeleton, its poses and the rasteriser are in catRig.js. Pure and deterministic: no DOM, no random.
 * Every hex in CAT_PALETTE occurs in PALETTE or RAMPS of js/renderer/civ/pixelSprites.js.
 */
import { catPose, renderCat } from './catRig.js';

export const CAT_PALETTE = Object.freeze({
  o: '#2b1d16', // outline (PALETTE.o)
  e: '#1a1210', // eye, nose tip, darkest tiger stripe (PALETTE.e)
  k: '#241a18', // dark stripe / deep crease (RAMPS neutral)
  D: '#3b2a22', // dark espresso / far stripe (PALETTE.D)
  // lion mane & deep browns
  n: '#3a2114', // darkest mane shadow / tail tuft (RAMPS wood)
  m: '#5c3820', // mane mid-dark chestnut (RAMPS wood)
  M: '#7a5836', // mane warm brown / shadow (PALETTE.K)
  // lion tawny golden coat
  d: '#80532f', // shaded tawny / far leg / cub spot (RAMPS wood)
  t: '#a67343', // mid tawny body (RAMPS wood)
  l: '#c89a62', // light tawny sunlit coat (RAMPS wood)
  h: '#e2c08a', // bright tawny highlight (RAMPS wood)
  g: '#e8c65a', // warm golden glint (RAMPS gold)
  // cream & white accents
  c: '#d8c08c', // pale sand / muzzle (PALETTE.a)
  w: '#f0dfbd', // warm cream belly / chin / cub paws (PALETTE.w)
  W: '#fbf6ea', // crisp white tiger belly / ruff / fangs (RAMPS neutral)
  // tiger orange coat
  r: '#74411f', // shaded russet orange / far leg (PALETTE.d)
  a: '#a5622f', // deep burnt orange (PALETTE.b)
  T: '#c98545', // bright tiger orange (PALETTE.l)
  O: '#e0a03c', // warm amber highlight (PALETTE.i)
  // nose & open mouth interior
  p: '#b98a78', // dusty pink nose leather (PALETTE.P)
  x: '#b8443a', // mouth interior on attack only (PALETTE.r)
  B: '#6b2a20', // muted dark blood patch on late death/dead (PALETTE.m)
});

export const CAT_KINDS = Object.freeze(['lion', 'lioness', 'cub', 'tiger', 'tigress']);

const ADULT = { idle: 4, walk: 8, run: 8, stalk: 6, attack: 6, eat: 4, sit: 2, sleep: 2, pet: 2, death: 4 };
const CUB = { idle: 4, walk: 8, run: 8, play: 6, eat: 4, sit: 2, sleep: 2, pet: 2, death: 4 };
const names = (clips) => Object.entries(clips).flatMap(([clip, n]) => Array.from({ length: n }, (_, i) => clip + i));
/** Every canonical pose of any cat; catRows() returns null where a kind lacks the clip. */
export const CAT_POSES = Object.freeze([...new Set([...names(ADULT), ...names(CUB), 'dead'])]);

/* ---- faces: hand-drawn, facing right, same skull position in every one ---- */
const LIONESS_FACES = {
  up: ['.tl..t...', '.tdlhhh..', '.lhhhhhh.', 'llhhhehh.', 'lllhhhhhp', '.lltccwwd', '..ttwwww.'],
  ear: ['.....t...', 'tldlhhh..', '.lhhhhhh.', 'llhhhehh.', 'lllhhhhhp', '.lltccwwd', '..ttwwww.'],
  blink: ['.tl..t...', '.tdlhhh..', '.lhhhhhh.', 'llhhddhh.', 'lllhhhhhp', '.lltccwwd', '..ttwwww.'],
  low: ['.........', 'tll.thh..', '.ddhhhhh.', 'llhhhehh.', 'lllhhhhhp', '.lltccwwd', '..ttwwww.'],
  roar: ['.........', 'tll.thh..', '.ddhhhhh.', 'llhhhehhp', 'lllhhhhww', '.lltxxxW.', '.llltxxW.', '..lttwww.'],
  down: ['..tl..t..', '..tdlhh..', '.lhhhhhh.', 'llhhhhhh.', 'lllhhhehh', '.llthhhhh', '..ltcchhp', '...ttwwwd'],
  chew: ['.tl..t...', '.tdlhhh..', '.lhhhhhh.', 'llhhddhh.', 'lllhhhhhp', '.lltccwww', '..ttdwww.'],
  sleep: ['.........', '.tl..t...', '.tdlhhh..', 'llhhhhhh.', 'lllhddhhp', '.lltccwwd', '..ttwwww.'],
};

const LION_FACES = {
  up: ['..tl......', '..ldhhh...', '..lhhhhh..', '..llhhheh.', '..lllhhhhp', '..lltccwwd', '...ltcwww.', '...mttww..', '....mMM...'],
  ear: ['..........', '.tldhhh...', '..lhhhhh..', '..llhhheh.', '..lllhhhhp', '..lltccwwd', '...ltcwww.', '...mttww..', '....mMM...'],
  blink: ['..tl......', '..ldhhh...', '..lhhhhh..', '..llhhddh.', '..lllhhhhp', '..lltccwwd', '...ltcwww.', '...mttww..', '....mMM...'],
  low: ['..........', '.tllhhh...', '..ddhhhh..', '..llhhheh.', '..lllhhhhp', '..lltccwwd', '...ltcwww.', '...mttww..', '....mMM...'],
  roar: ['..........', '.tllhhh...', '..ddhhhh..', '..llhhhehp', '..lllhhhhw', '..llttxxW.', '..lltxxx..', '...ltxxxW.', '...mttwww.', '....mMMm..'],
  down: ['..........', '...tlhh...', '...ldhhh..', '..llhhhhh.', '..lllhhheh', '...llthhhh', '...lltchhp', '....ttwwwd', '.....mMM..'],
  chew: ['..tl......', '..ldhhh...', '..lhhhhh..', '..llhhddh.', '..lllhhhhp', '..lltccwww', '...ltcdww.', '...mttww..', '....mMM...'],
  sleep: ['..........', '..tlhh....', '..ldhhhh..', '..llhhhhh.', '..lllhddhp', '..lltccwwd', '...ltcwww.'],
};
const TIGER_FACES = {
  up: ['.kO.k.....', '.kWOOk....', '.OkOkOWW..', 'WkOOOOeO..', 'WWOkOOOOOp', 'OWkWWOWWWd', '.WWkWWWWW.', '..cWWWWW..'],
  ear: ['....k.....', 'kOWOOk....', '.OkOkOWW..', 'WkOOOOeO..', 'WWOkOOOOOp', 'OWkWWOWWWd', '.WWkWWWWW.', '..cWWWWW..'],
  blink: ['.kO.k.....', '.kWOOk....', '.OkOkOWW..', 'WkOOOkkO..', 'WWOkOOOOOp', 'OWkWWOWWWd', '.WWkWWWWW.', '..cWWWWW..'],
  low: ['..........', 'kO.OOk....', '.kkOkOWW..', 'WkOOOOeO..', 'WWOkOOOOOp', 'OWkWWOWWWd', '.WWkWWWWW.', '..cWWWWW..'],
  roar: ['..........', 'kO.OOk....', '.kkOkOWW..', 'WkOOOOeOp.', 'WWOkOOOOWW', 'OWkWWxxxW.', '.WWkxxxx..', '..WWWxxxW.', '...cWWWWW.'],
  down: ['..kO.k....', '..kWOk....', '.OkOkOOO..', 'WkOOOkWW..', 'WWOkOOOeO.', '.WWkOOOOO.', '..WWkWOOOp', '...cWWWWWd', '....cWWW..'],
  chew: ['.kO.k.....', '.kWOOk....', '.OkOkOWW..', 'WkOOOkkO..', 'WWOkOOOOOp', 'OWkWWOWWWW', '.WWkWdWWW.', '..cWWWWW..'],
  sleep: ['..........', '.kO.k.....', '.kWOkOO...', 'WkOOOOWW..', 'WWOkOkkOOp', 'OWkWWOWWWd', '.WWkWWWWW.'],
};
const TIGRESS_FACES = {
  up: ['.kO.k....', '.kWOOk...', '.OkOkWW..', 'WkOOOeO..', 'WWOkOOOOp', 'OWkWWWWd.', '..cWWWW..'],
  ear: ['....k....', 'kOWOOk...', '.OkOkWW..', 'WkOOOeO..', 'WWOkOOOOp', 'OWkWWWWd.', '..cWWWW..'],
  blink: ['.kO.k....', '.kWOOk...', '.OkOkWW..', 'WkOOkkO..', 'WWOkOOOOp', 'OWkWWWWd.', '..cWWWW..'],
  low: ['.........', 'kO.OOk...', '.kkOkWW..', 'WkOOOeO..', 'WWOkOOOOp', 'OWkWWWWd.', '..cWWWW..'],
  roar: ['.........', 'kO.OOk...', '.kkOkWW..', 'WkOOOeO.p', 'WWOkOOOOW', 'OWkWxxWx.', '.WWkWxxx.', '..cWWWWW.'],
  down: ['..kO.k...', '..kWOk...', '.OkOkOO..', 'WkOOOWW..', 'WWOkOOeO.', '.WWkOOOO.', '..WWWOOOp', '...cWWWd.'],
  chew: ['.kO.k....', '.kWOOk...', '.OkOkWW..', 'WkOOkkO..', 'WWOkOOOOp', 'OWkWWWWW.', '..cWdWW..'],
  sleep: ['.........', '.kO.k....', '.kWOkOO..', 'WkOOOWW..', 'WWOkkkOOp', 'OWkWWWWd.', '..cWWWW..'],
};
const CUB_FACES = {
  up: ['tl..t..', 'ldhhld.', 'lhhhhh.', 'lhhhehh', 'llhhccp', '.lcwwd.'],
  ear: ['....t..', 'ldhhld.', 'lhhhhh.', 'lhhhehh', 'llhhccp', '.lcwwd.'],
  blink: ['tl..t..', 'ldhhld.', 'lhhhhh.', 'lhhddhh', 'llhhccp', '.lcwwd.'],
  play: ['.......', 'tdhhtl.', 'lhhhhh.', 'lhhhehp', 'llhhcww', '.lcxxx.', '..lww..'],
  down: ['.tl.t..', '.ldhld.', 'lhhhhh.', 'lhhhhh.', 'llhhheh', '.llhccp', '..cwwd.'],
  chew: ['tl..t..', 'ldhhld.', 'lhhhhh.', 'lhhddhh', 'llhhccp', '.lcwww.', '..ldw..'],
  sleep: ['.......', 'tl..t..', 'ldhhld.', 'lhhhhh.', 'lhddhcp', '.lcwwd.'],
  roll: ['..www..', '.lcwwd.', 'llhhccp', 'lhhheh.', 'lhhhhh.', '.tl.tl.'],
  slump: ['.......', 'tll.tl.', 'ldhhhh.', 'lhhddhh', 'llhhccp', '.lcwwd.'],
};
/** A dead cat: eye shut, tongue out. */
for (const f of [LION_FACES, LIONESS_FACES, TIGER_FACES, TIGRESS_FACES, CUB_FACES]) {
  f.dead = f.sleep.map((row, y) => (y === f.sleep.length - 1 ? row.replace(/\.*$/, 'xx') : row));
}

const TAWNY = {
  coat: ['h', 'l', 't'], belly: 'c', belly2: 't', throat: 'c', near: ['l', 't'], far: ['d', 'm'], paw: 'h', farPaw: 't',
  tuft: 1.25, tailR: 0.72, faceAt: [3, 3],
};

const STRIPED = {
  coat: ['O', 'T', 'a'], belly: 'W', belly2: 'c', throat: 'W', near: ['T', 'a'], far: ['r', 'm'], paw: 'W', farPaw: 'a',
  stripe: 'k', farStripe: 'D', stripes: [[0.02, 0.7, -0.8], [0.26, 0.8], [0.5, 0.5, 0.4], [0.74, 0.7, 0.6], [0.98, 0.6, 0.8]], tailR: 0.9, faceAt: [3, 3],
};

/** The lion's mane: a thick collar around face, neck and chest. Its free lower edge swings with p.lag. */
function lionMane(cv, p) {
  const [x, y] = p.head, swing = (p.lag || 0) * 0.6, [sx, sy] = p.sho, m = cv.mask();
  const fall = Math.max(2.4, Math.min(y - 2.6, sy - 1.6)) + (p.maneUp || 0);
  cv.capsule(m, [x - 0.6, y + 1], 3.9, [x - 2.4, y - 0.4], 4.3);
  cv.capsule(m, [x - 2.4, y - 0.4], 4.3, [(x + sx) / 2 + 0.4 + swing * 0.4, (y + sy) / 2], 3.8);
  cv.capsule(m, [(x + sx) / 2 + 0.6, (y + sy) / 2], 3.4, [sx + 2.2 + swing, fall], 2.6);
  const c0 = cv.col(x), r0 = cv.row(y), sway = Math.round(swing);
  const on = (c, r) => c >= 0 && r >= 0 && c < cv.w && r < cv.h && m[r * cv.w + c] > 0;
  const cut = [];
  for (let r = 0; r < cv.h; r++) for (let c = 0; c < cv.w; c++) { // ragged locks along the back and the lower edge
    if (on(c, r) && (!on(c - 1, r) || !on(c, r + 1)) && (c - c0 + 2 * (r - r0) + sway + 60) % 3 === 0) cut.push(r * cv.w + c);
  }
  for (const i of cut) m[i] = 0;
  cv.paint(m, (q) => {
    const dc = q.c - c0, dr = q.r - r0, d = Math.hypot(dc - 1, dr * 1.05), lock = (dc * 2 + dr * 3 + sway + 90) % 7;
    if (q.left === 0 || q.bottom === 0) return 'n';
    if (d < 4.2) return lock === 0 ? 'm' : 'M';
    if (d < 6.4) return lock < 2 ? 'M' : 'm';
    return lock < 2 ? 'm' : 'n';
  });
}

const CATS = {
  lion: {
    clips: ADULT, box: [40, 22], wide: [50, 26],
    style: { ...TAWNY, rump: 2.8, loin: 2.4, chest: 3.1, neck: 2.2, thigh: 2.5, upper: 2, shin: 1.25, leg: 1.18, tail: 9.5, tuft: 1.5, faces: LION_FACES, mane: lionMane, bigPaw: true },
    m: { hx: -7, sx: 3, hy: 8.8, sy: 9.2, rump: 2.8, k: 1.18, step: 4, far: 3, bob: 1, reach: 0.95, leap: 2.2, head: [5.8, 4.2], low: 2.2, rest: 3.6, eat: 4.6, sitY: 9.6, tail: [220, 240, 220, 170],
      meat: [[4.5, -5, 'x'], [3.5, -6, 'x'], [4.5, -6, 'r'], [3.5, -5, 'x']] },
  },
  tiger: {
    clips: ADULT, box: [42, 20], wide: [52, 24],
    style: { ...STRIPED, rump: 2.8, loin: 2.4, chest: 3, neck: 2.2, thigh: 2.4, upper: 1.9, shin: 1.15, leg: 1.02, tail: 10, faces: TIGER_FACES, bigPaw: true },
    m: { hx: -7, sx: 4.6, hy: 7.4, sy: 7.6, rump: 2.8, k: 1.02, step: 4, far: 3, bob: 0.8, reach: 1, leap: 2.6, head: [5.2, 3.4], low: 1.8, rest: 3, eat: 4.6, sitY: 8.8, tail: [215, 235, 210, 160],
      meat: [[4.5, -5, 'x'], [3.5, -6, 'x'], [4.5, -6, 'r'], [3.5, -5, 'x']] },
  },
  tigress: {
    clips: ADULT, box: [38, 18], wide: [50, 22],
    style: { ...STRIPED, rump: 2.4, loin: 2, chest: 2.6, neck: 1.8, thigh: 2.1, upper: 1.6, shin: 1.02, leg: 0.95, tail: 9, faces: TIGRESS_FACES },
    m: { hx: -6.4, sx: 4, hy: 6.9, sy: 7.1, rump: 2.4, k: 0.95, step: 4, far: 3, bob: 0.8, reach: 1.05, leap: 3, head: [4.8, 3.4], low: 1.6, rest: 3, eat: 3.8, sitY: 8.2, tail: [215, 235, 210, 160],
      meat: [[4.5, -4, 'x'], [3.5, -5, 'x'], [4.5, -5, 'r'], [3.5, -4, 'x']] },
  },
  cub: {
    clips: CUB, box: [22, 13], wide: [26, 15],
    style: { ...TAWNY, rump: 1.6, loin: 1.45, chest: 1.6, neck: 1.3, thigh: 1.35, upper: 1.15, shin: 0.95, leg: 0.58, tail: 4, tuft: 0.8, paw: 'w', farPaw: 'c', faces: CUB_FACES },
    m: { cub: true, hx: -3, sx: 2, hy: 4.2, sy: 4.4, rump: 1.6, k: 0.58, step: 2, far: 2, dip: 0.6, bob: 1.7, reach: 0.6, leap: 3, head: [2.6, 3], low: 1.4, rest: 2, eat: 2.4, sitY: 4.6, tail: [200, 170, 130],
      meat: [[2.5, -3, 'x'], [1.5, -4, 'x'], [2.5, -4, 'r'], [1.5, -3, 'x']] },
  },
  lioness: {
    clips: ADULT, box: [36, 19], wide: [48, 22],
    style: { ...TAWNY, rump: 2.4, loin: 1.9, chest: 2.5, neck: 1.6, thigh: 2.2, upper: 1.7, shin: 1.02, leg: 0.95, tail: 8.5, faces: LIONESS_FACES },
    m: { hx: -6, sx: 4, hy: 6.9, sy: 7.2, rump: 2.4, k: 0.95, step: 4, far: 3, bob: 1, reach: 1.05, leap: 3, head: [4.8, 3.6], low: 1.8, rest: 3, eat: 3.6, sitY: 8.4, tail: [215, 235, 215, 165],
      meat: [[4.5, -4, 'x'], [3.5, -5, 'x'], [4.5, -5, 'r'], [3.5, -4, 'x']] },
  },
};

/** Names from before the clips had numbers. */
const ALIAS = { idle: 'idle0', sit: 'sit0', sleep: 'sleep0', pet: 'pet0' };

/**
 * One frame of a big cat as equal-length strings, 1 px outline included: side view facing right, grounded paws on the
 * bottom row, body centred. Returns null for an unknown kind or pose.
 */
export function catRows(kind, pose) {
  const cat = Object.hasOwn(CATS, kind) ? CATS[kind] : null;
  if (!cat) return null;
  const name = pose === 'attack' ? (cat.clips.attack ? 'attack3' : 'play1') : Object.hasOwn(ALIAS, pose) ? ALIAS[pose] : pose;
  const [, clip, n] = /^([a-z]+)(\d?)$/.exec(name) || [];
  if (clip !== 'dead' ? !(n !== '' && Object.hasOwn(cat.clips, clip) && Number(n) < cat.clips[clip]) : n !== '') return null;
  const p = catPose(clip, Number(n), cat.m);
  return renderCat(p, cat.style, clip === 'run' || clip === 'attack' ? cat.wide : cat.box);
}
