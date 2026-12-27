/** Right-facing wildlife. Stamps are unoutlined; ink the merged silhouette after posing the joints. */
const hunter = { idle: 4, walk: 8, run: 8, stalk: 6, attack: 6, eat: 4, death: 4 };
const herd = { idle: 4, graze: 4, walk: 8, run: 8, alert: 2, death: 4 };
const heavy = { idle: 4, graze: 4, walk: 8, run: 8, attack: 6, death: 4 };
export const NEW_ANIMAL_CLIPS = Object.freeze({
  wolf: hunter, dog: { idle: 4, walk: 8, run: 8, sit: 2, play: 6, death: 4 },
  sheep: herd, horse: herd, ox: heavy, mammoth: heavy, bison: heavy,
  fish: { idle: 4, swim: 6, jump: 6, death: 4 },
  crocodile: { idle: 4, walk: 8, run: 8, stalk: 6, attack: 6, death: 4 },
  vulture: { idle: 4, walk: 6, eat: 4, fly: 6, death: 4 }, hyena: hunter,
  snake: { idle: 4, slither: 6, attack: 6, death: 4 },
  monkey: { idle: 4, walk: 8, run: 8, climb: 4, steal: 4, death: 4 },
});
export const NEW_ANIMAL_KINDS = Object.freeze(Object.keys(NEW_ANIMAL_CLIPS));

// Coat ramp from shadow to sunlight, plus common ivory, eye, gold, mouth and blood.
function coat(d, b, l, h) {
  return { d, b, l, h, o: '#2b1d16', e: '#120d0c', w: '#f0dfbd', W: '#fbf6ea',
    y: '#e8c452', p: '#e39aa0', r: '#8f2424', R: '#c93b3b' };
}
export const NEW_ANIMAL_PALETTES = {
  wolf: coat('#54433a', '#75645a', '#9a8b7e', '#c2b5a5'),
  dog: coat('#74411f', '#a5622f', '#c98545', '#dbb283'),
  sheep: coat('#3b2a22', '#9a8b7e', '#e6dccb', '#fbf6ea'),
  horse: coat('#3a2114', '#74411f', '#a5622f', '#c98545'),
  ox: coat('#3b2a22', '#5c3820', '#80532f', '#a67343'),
  mammoth: coat('#3a2114', '#5c3820', '#80532f', '#a67343'),
  bison: coat('#241a18', '#3b2a22', '#5b4334', '#7d5f48'),
  fish: coat('#28437a', '#3a6bb4', '#64a0dc', '#a9d3f0'),
  crocodile: coat('#2b4522', '#3f5f2a', '#7d9e47', '#a6c062'),
  vulture: coat('#241a18', '#3a2c26', '#54433a', '#75645a'),
  hyena: coat('#4d3520', '#a37c4e', '#c89a62', '#e2c08a'),
  snake: coat('#2b4522', '#6b6a32', '#9c9148', '#cdbd70'),
  monkey: coat('#5c3820', '#80532f', '#a67343', '#e2c08a'),
};

function canvas(width, height) {
  const grid = Array.from({ length: height }, () => Array(width).fill('.'));
  function dot(x, y, c) {
    if (grid[y] && x >= 0 && x < width && c !== '.') grid[y][x] = c;
  }
  function stamp(x, y, art) {
    art.split('/').forEach((row, j) => [...row].forEach((c, i) => dot(x + i, y + j, c)));
  }
  function line(x, y, u, v, c, size = 1) {
    const n = Math.max(1, Math.abs(u - x), Math.abs(v - y));
    for (let t = 0; t <= n; t++) {
      const a = Math.round(x + (u - x) * t / n), b = Math.round(y + (v - y) * t / n);
      for (let i = 0; i < size; i++) dot(a + i, b, c);
    }
  }
  return { grid, dot, stamp, line };
}

// Body origin and stamp, head origin and stamp, rear/front leg sockets and shin thickness.
const beasts = {
  wolf: [22, 14, 6, 5, '.hllllblhl/llbbbblhhl/lbblllhhw/lblhhwww/.bwwwww',
    14, 1, '.d..d/.ll.bl/blhlhl/blhleh/lhhwlle/.wwwwo/..ww', 7, 14, 1],
  dog: [19, 13, 4, 5, '.hlllllh/hllbbblhl/llbblllhw/lbhhhwww/.bwww',
    11, 2, '.dd.hh/dlllhh/dbhleh/dbhhwwe/.Rwwww/.RRR/..y', 5, 11, 1],
  sheep: [19, 14, 2, 3, '..hhh.hhh/.hhhhhhhhhh/hhhhlhhhlhhh/hhlhhhhhhhhl/lhhhhlhhhlhl/.lhhlhhlhhl/.blllllllb/...bb..bb',
    12, 3, '.hhh/hhlldd/ddbddd/.ddWed/.bdddb/..ddde/...dd', 4, 11, 1],
  horse: [27, 20, 5, 8, '..hhh......hl/.hlllhhhhhhlll/hlllllllhhhlll/lllblllllllllb/llbblbbbblllb/.lb.bbbbbblb/..b.......b',
    19, 1, '.d..l/.dl.ld/ddlllh/llhlwll/llblewl/lbb.lhw/bb...bb/.....dd', 6, 16, 1],
  ox: [27, 18, 4, 5, '.........hhhh/...hhhhhhllllh/.hhllllllblllll/hlllllblblllllb/llblbbblbllblbb/lbbblbbbbbbbbbb/bbbblbbbbbbdbbd/.bb.bbbdddbbbd/..b.......bbd',
    17, 4, 'w.......w/w....h..w/.wwhhlww/..lllll/.lbblbl/.blbelb/..bbbbbb/..dbbhhh/...dbded/....bb', 5, 14, 2],
  mammoth: [37, 28, 4, 5, '........hhhhhh/.....hhhllllllhh/...hhllllhllllllhh/..hlllllhlllllhlllh/.hllhlllllllhlllllll/hllhllllblhllllblllll/llllllblbllllbllbllll/lllblbllbllblbllblllb/llbllbblblblbblbbllbb/lbblbbblblbbblbbblbbb/lbblbbbbbbbbbbbbbbbbb/bbbblbbdbbbdbbbdbbbbd/bbdbbbbdbbbbdbbdbdbbd/bddbdbbddbdddbddbddbd/bd.dbd.dbdd.dbd.dbd.d/d...d...d....d...d',
    20, 3, '....hhhh/...hllllh/..hllllllh/.hlllhllll/.lblhllllll/lbbblllhlll/lbddbllblel/lbddbllbbel/bbdblblbbbl/.bbblbbdbbb/.dblbbbdbbb/..dbbbdbbb/...dbd.db', 6, 18, 3],
  bison: [28, 19, 4, 2, '.........hhhh/.......hhllllh/......hlllllllh/....hhllhlllhllh/.hhhllhlbllbllllh/hllllllblbllbblll/llllllbblbbblbblb/lbllbbblbbbbbbbbb/lbbbbbbdbbbdbbbbd/bbbbbbbdbbdbbdbbd/.bb.bbd.bdbdddbdd/..b..d..ddbd.ddd/.........dd...d',
    17, 5, '...hh/..hlllh/.wllhllw/.bwwblww/bbbblblb/bdbbbelb/bbbdbbblb/.bd.dbddd/.dd.ddbbd/..d..dd/.....d', 5, 14, 2],
  hyena: [21, 14, 4, 4, '........dd/.....ddlhll/...dhllldhhl/.hhllldlllll/hldlllldlllb/lllldlllhhb/.bdlhhhhb/..b',
    13, 2, '.dd.dd/.lp.ll/blhlhl/blhlel/.blhddd/..hbdde/...bb', 5, 12, 1],
  monkey: [17, 15, 6, 6, '..hhl/.hlllh/hlllhl/llblhh/lbbbhh/.bbbh/..bb',
    9, 2, '..ll/.hllhl/llhhhh/lphWeh/.bhhhhh/..hwdd/...hh', 7, 10, 1],
};

const swing = [0, 1, 2, 1, 0, -1, -2, -1];
function beast(kind, clip, f) {
  const [width, height, bx, by, body, hx, hy, head, rear, front, size] = beasts[kind];
  const art = canvas(width, height), { line, stamp, dot } = art;
  const run = clip === 'run', moving = run || clip === 'walk' || clip === 'stalk';
  const wave = [0, 1, 0, -1][f % 4], ground = height - 2;
  const strike = clip === 'attack' ? [1, 0, 2, 3, 2, 1][f] : 0;
  const feed = clip === 'graze' || clip === 'eat';
  const play = clip === 'play' ? [1, 2, 1, 0, -1, 0][f] : 0;
  const crouch = clip === 'stalk' ? 2 : play;
  const lift = run && f % 4 === 2 ? 1 : 0;
  const y = by + crouch - lift + (moving && f % 4 === 0 ? 1 : 0);
  const x = hx - (strike === 0 && clip === 'attack' ? 1 : 0);
  const headY = feed && kind !== 'mammoth' ? ground - head.split('/').length + (f % 2)
    : Math.max(1, hy + crouch - lift + strike + (clip === 'alert' ? -1 : wave > 0 ? 1 : 0));
  const tail = y + 2;
  if (kind === 'wolf') {
    line(7, tail, 2, tail + 2 + wave, 'b', 2);
    line(7, tail - 1, 2, tail + 1 + wave, 'l', 2);
    stamp(1, tail + 1 + wave, '.l/hh');
  } else if (kind === 'dog' || kind === 'monkey') {
    const top = tail - 5 + wave;
    line(bx, tail, 1, tail - 1, 'b', 2);
    line(1, tail - 1, 1, top, 'l');
    stamp(2, top - 1, 'hh/..l/.bb');
  } else if (kind === 'sheep') stamp(1, tail + (f % 2), 'hh/ll');
  else if (kind === 'hyena') line(5, tail + 2, 1, tail + 4 + wave, 'd', 2);
  else {
    const end = Math.min(ground - 1, tail + 5 + wave);
    line(bx + 2, tail, 2, tail + 1, 'd', kind === 'horse' ? 3 : 1);
    line(2, tail + 1, 1, end, 'd', kind === 'horse' ? 3 : 1);
    stamp(1, end, 'db/d');
  }
  // Far legs pass behind the near pair; gallop brings the feet together under the belly.
  for (let i = 0; i < 4; i++) {
    const fore = i % 2, far = i < 2;
    const root = (fore ? front : rear) + (far ? 2 : 0);
    const phase = (f + (far ? 4 : 0) + (fore ? 4 : 0)) % 8;
    if (kind === 'monkey' && fore && (clip === 'steal' || clip === 'climb')) continue;
    const step = moving ? swing[phase] * (run && size < 3 ? 2 : 1) : 0;
    const foot = root + step + (fore ? strike : -Math.max(0, play));
    const sole = ground - lift - (moving && phase > 4 ? 1 : 0);
    const knee = root + Math.round(step / 2) + (fore ? 0 : 1);
    const bend = sole - (height > 16 ? 3 : 1);
    const c = far || kind === 'sheep' ? 'd' : 'b';
    line(root, y + 3, knee, bend, c, size);
    line(knee, bend, foot, sole, c, size);
    line(foot, sole, foot + 1, sole, 'd', size);
  }
  if (kind === 'horse') {
    line(14, y, 19, headY + 2, 'd', 4);
    line(15, y + 2, 20, headY + 3, 'l', 4);
    line(16, y + 4, 20, headY + 4, 'b', 3);
    for (let i = 0; i < 4; i++) stamp(17 - i, headY + 2 + i, 'dd/d');
  } else if (kind !== 'mammoth') {
    line(front, y + 2, x + 1, headY + 3, kind === 'sheep' ? 'l' : 'b', 3);
  }
  stamp(bx, y, body);
  if (clip === 'sit') stamp(4, 8, '.ll/lllb/lllb/bbbbbb/ddddddd');
  stamp(x, headY, head);
  if (clip === 'alert' && f) dot(x + 1, headY - 1, 'd');
  if (strike >= 2 && (kind === 'wolf' || kind === 'hyena')) stamp(x + 3, headY + 5, 'Wee/p.W/bbb');
  if (kind === 'mammoth') {
    const tip = feed ? ground : ground - 3 - wave - strike * 2;
    line(28, headY + 9, 30, tip, 'b', 3);
    line(30, headY + 9, 32, tip, 'l');
    stamp(31, tip - 1, '...l/bblb');
    stamp(27, headY + 11, '.w......W/.ww....W/..wwwww/W.......W/WW.....WW/.WW...WW/..WWWWW');
  }
  if (kind === 'monkey') {
    if (clip === 'climb') line(10, y + 1, 12, 4 - 3 * (f % 2), 'd', 2);
    const reach = clip === 'climb' ? 1 + 2 * (f % 2) : clip === 'steal' ? 9 - f : 12 - lift;
    line(10, y + 1, 14, reach, 'b', 2);
    stamp(14, reach, 'hh');
    if (clip === 'steal') stamp(13, reach + 1, 'yy/by');
  }
  return art;
}

function fish(clip, f) {
  const leap = clip === 'jump' ? [1, 4, 6, 6, 4, 1][f] : 0;
  const art = canvas(14, leap ? 15 : 9), y = art.grid.length - 7 - leap;
  const flick = clip === 'idle' ? [0, 1, 0, -1][f] : [-1, 0, 1, 1, 0, -1][f];
  art.stamp(1, y + flick, 'b/bl/.ll/bl/b');
  art.stamp(4, y - 1, '..bb/.blllb/lhhhhhl/WWhlhWehh/.WWbWWW/...b');
  if (clip === 'swim') art.stamp(6, y + 2, f < 3 ? 'lb/b' : 'bl/.b');
  if (leap) {
    const tilt = f < 3 ? 1 : -1;
    const copy = art.grid.map(row => row.slice());
    art.grid.forEach((row, j) => row.forEach((_, i) => {
      row[i] = copy[j + Math.round((i - 6) / 4) * tilt]?.[i] || '.';
    }));
  }
  return art;
}

function crocodile(clip, f) {
  const art = canvas(30, 11), { line, stamp } = art;
  const wave = swing[f], y = clip === 'stalk' ? 6 : 5;
  line(1, y - 1 + wave, 10, y + 2, 'b', 2);
  line(2, y - 2 + wave, 10, y, 'l', 2);
  stamp(7, y - 2, '....l..l..l/..llhllhllhl/.lbblbblbblblhl/bblbblbblbbllbb/bbbbbbbbbbbbbbb/..hhhhhhhhhhh');
  for (const x of [10, 18]) {
    const step = clip === 'walk' || clip === 'run' ? (x === 10 ? wave : -wave) : 0;
    line(x, y + 1, x - 1 + step, 9, 'b', 2);
    stamp(x + step - 1, 9, 'ddd');
  }
  const gape = clip === 'attack' ? [1, 2, 3, 2, 0, 0][f] : 0;
  line(20, y, 27, y - gape, 'l', 2);
  line(20, y + 1, 27, y + 1 - gape, 'b', 2);
  stamp(19, y - 2, '.hl/lleyh/bbbbl');
  stamp(20, y + 2, 'bwwwwwww');
  if (gape) stamp(23, y + 2 - gape, 'W.W.W');
  return art;
}

function snake(clip, f) {
  const art = canvas(16, 10), { stamp, line } = art;
  const strike = clip === 'attack' ? [1, 0, 2, 4, 2, 1][f] : 0;
  const slide = clip === 'slither';
  for (let i = 1; i <= 10; i++) {
    const y = slide ? 6 + Math.sign(swing[(i + f) % 8]) : 7;
    stamp(i, y, i % 3 ? 'l/b' : 'd/h');
  }
  if (!slide) stamp(2, 5, '.lhldlh/bdbbdbbb');
  const x = slide ? 10 : 6 + strike, y = slide ? 3 : 1 + Math.floor(strike / 2) + f % 2;
  line(9, 7, x, y + 1, 'b', 2);
  line(10, 7, x + 2, y + 1, 'h');
  stamp(x, y, '.lll/ldyel/.bhhh');
  if (x < 9 && f % 2 === 0) stamp(x + 5, y + 2, 'pp');
  return art;
}

function vulture(clip, f) {
  const art = canvas(22, 16), { stamp, line } = art;
  const fly = clip === 'fly', y = fly ? 7 : 6;
  const bob = f % 2;
  if (!fly) {
    for (const x of [8, 11]) {
      const step = clip === 'walk' ? Math.sign(swing[f]) * (x === 8 ? 1 : -1) : 0;
      line(x, 10, x + step, 14, 'y');
      stamp(x + step, 14, 'yy');
    }
  }
  stamp(2, y, '......hhlll/....hllllllb/...lllllblbb/..llblbbbbbd/.lblbbdbddd/bdbddddd');
  const neck = clip === 'eat' ? 9 + bob : fly ? 6 : 2 + bob;
  line(12, y + 2, 15, neck + 1, 'p', 2);
  stamp(11, y - 1, 'WW.W/WwWWw/.www');
  stamp(14, neck, '.ppp/ppWeyy/.pp..yy/......y');
  if (fly) {
    const tip = [4, 1, 3, 8, 13, 9][f];
    for (let i = 0; i < 8; i++) {
      const end = tip + Math.round(i * (8 - tip) / 9);
      line(i + 4, 8, i + 1, end, i % 2 ? 'l' : 'b', 2);
      line(i + 4, 8, i + 3, end, 'h');
    }
  }
  return art;
}

// Fold the legs under the torso, then drop the muzzle to the ground. Keep a dark rim around the pool.
function fall({ grid }, frame) {
  const h = grid.length, w = grid[0].length, body = canvas(w, h);
  const floor = h - 2, bend = Math.floor(h * 0.7);
  grid.forEach((row, y) => row.forEach((c, x) => {
    const drop = (floor - Math.max(bend, y)) * 0.3 + (floor - y) * (0.065 + 0.105 * x / w);
    const j = Math.min(floor, y + Math.round(drop * Math.min(3, frame)));
    body.dot(x, j, c);
  }));
  const center = Math.floor(w * 0.65);
  body.line(center - frame, floor, center + frame, floor, 'r');
  body.stamp(center, floor - 1, 'Rr');
  return body;
}

const special = { fish, crocodile, vulture, snake };
export function newAnimalRows(kind, pose) {
  if (!NEW_ANIMAL_KINDS.includes(kind)) return null;
  const match = /^([a-z]+)([0-9])$/.exec(pose);
  const clip = pose === 'dead' ? 'dead' : match?.[1], frame = pose === 'dead' ? 4 : Number(match?.[2]);
  if (pose !== 'dead' && !(frame < NEW_ANIMAL_CLIPS[kind][clip])) return null;
  const dying = clip === 'death' || clip === 'dead';
  const motion = dying ? 'idle' : clip, f = dying ? 0 : frame;
  const art = special[kind] ? special[kind](motion, f) : beast(kind, motion, f);
  const { grid } = dying ? fall(art, frame) : art;
  const solid = (x, y) => grid[y]?.[x] && grid[y][x] !== '.';
  const rows = grid.map((row, y) => row.map((c, x) => {
    if (c !== '.') return c;
    return solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1) ? 'o' : '.';
  }).join(''));
  return rows.slice(rows.findIndex(row => row.includes('o')));
}
