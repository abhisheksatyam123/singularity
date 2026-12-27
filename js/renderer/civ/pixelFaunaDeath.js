/**
 * Species-specific 4-frame `death` falls and still `dead` poses for bear, fox, rabbit, heron, duck and bird.
 * Data-only, pure and deterministic: shares exact palette tokens and live body/limb helpers from pixelFauna.js.
 * Every non-bird frame is 1 px outlined ('o') and bottom-centre anchored; `bird` has no outline (11x8).
 */

/* ============================================================================
 * BEAR (32x20 before outline -> 34x22 outlined, matches idle/graze/walk)
 * Heavy collapse: stagger & foreknees buckle -> chest slams down -> rolls onto side -> settles flat -> still dead.
 * ========================================================================== */
const BEAR_SIDE = [
  '...............jjjjjj.....',
  '.....jjjjjj..jjjhhhhjj....',
  '...jjhhhhhhjjhhhhhhhhhh...',
  '..jhhhhhhhhhLhhhhhhhhhhhA.',
  '.jhhhhLhhhhhhhhhhhLhhhhhA.',
  'DAhhhhhhhLhhhhhhhhhhhhhhAA',
  'DAhhhhAhhhhhAhhhhhAhhhhAAA',
  '.AAAAAAAAAAAAAAAAAAAAAAA..',
  '..DDDDDDDDDDDDDDDDDDDDD...',
];
const BEAR_SIDE_FLAT = [
  '...............jjjjj......',
  '....jjjjjjjjjjjhhhhhhj....',
  '..jjhhhhhhhhhhhhhhLhhhhh..',
  '.jhhhhLhhhhhLhhhhhhhhhhhA.',
  'DAhhhhhhhLhhhhhhhhhhLhhhAA',
  'DAhhhhAhhhhhAhhhhhAhhhhAAA',
  '.AAAAAAAAAAAAAAAAAAAAAAA..',
  '..DDDDDDDDDDDDDDDDDDDDD...',
];
// Head profiles with closed eye ('A') and slack/open jaw; dead relaxes jaw flat with tongue tip ('x').
const BEAR_HEAD_STAGGER = [
  '.hh..hh...',
  '.hKjjhK...',
  '.jjhhhh...',
  'jjhhhAhh..', // eye squeezed shut
  'jhhhhCJJn.',
  'hhhhhJKkk.',
  'AhhhhJxxk.', // jaw ajar, roaring/gasping
  'AAhhhAkk..',
  '.DAAAA....',
];
const BEAR_HEAD_DROP = [
  '..hh..hh.',
  '.jhKhjhK.',
  'jjhhhhhh.',
  'AhhhAAhh.', // eye shut, brow heavy
  'AhhhhhCJJ',
  'AAhhhJJJn',
  '.AAhhKxxn',
  '..DAAAkk.',
];
const BEAR_HEAD_SIDE = [
  '.hh.hh...',
  'jhKjhK...',
  'jhhhhhh..',
  'hhhhAAh..', // shut eye
  'hhhhhCJJ.',
  'AhhhJJJnn',
  'AAhhAKJJn',
  '.DDAAAkk.',
];
const BEAR_HEAD_DEAD = [
  '.hh.hh...',
  'jhKjhK...',
  'jhhhhhh..',
  'hhhhAAh..', // shut eye
  'hhhhhCJJ.',
  'AhhhJJJnn',
  'AAhhAKJJn',
  '.DDAAAkxx', // tongue out on the ground
];

function buildBearDeath(clip, f, h) {
  const { blankGrid, stamp, put, bearLimb, tilt, BEAR_BODY, outlined } = h;
  const g = blankGrid(32, 20);
  if (clip === 'dead') {
    bearLimb(g, true, [[10, 16], [6, 17], [3, 18]], { size: 3 });
    bearLimb(g, true, [[23, 16], [26, 18], [29, 19]], { size: 3 });
    stamp(g, BEAR_SIDE_FLAT, 0, 11);
    bearLimb(g, false, [[8, 17], [4, 18], [1, 19]], { size: 3 });
    bearLimb(g, false, [[20, 17], [24, 18], [27, 19]], { size: 3 });
    stamp(g, BEAR_HEAD_DEAD, 23, 12);
    return outlined(g);
  }
  if (f === 0) { // staggers forward, foreknees buckle, heavy head drops
    bearLimb(g, true, [[10, 13], [11, 16], [10, 19]]);
    bearLimb(g, true, [[24, 14], [27, 17], [26, 19]]);
    stamp(g, BEAR_BODY, 0, 3, tilt(2));
    bearLimb(g, false, [[4, 13], [3, 16], [4, 19]]);
    bearLimb(g, false, [[18, 14], [21, 17], [19, 19]]);
    stamp(g, BEAR_HEAD_STAGGER, 22, 8);
    return outlined(g);
  }
  if (f === 1) { // forequarters hit the ground, rump still raised behind
    bearLimb(g, true, [[9, 13], [7, 16], [5, 19]]);
    bearLimb(g, true, [[23, 16], [26, 18], [29, 19]], { size: 3 });
    stamp(g, BEAR_BODY, 0, 5, (x) => Math.round((x - 6) * 0.14));
    bearLimb(g, false, [[4, 13], [2, 16], [3, 19]]);
    bearLimb(g, false, [[18, 16], [21, 18], [23, 19]], { size: 3 });
    stamp(g, BEAR_HEAD_DROP, 23, 11);
    put(g, 2, 14, 'D');
    return outlined(g);
  }
  if (f === 2) { // rolls onto flank, thick legs kick outward
    bearLimb(g, true, [[11, 14], [7, 16], [4, 18]], { size: 3 });
    bearLimb(g, true, [[23, 15], [27, 17], [29, 19]], { size: 3 });
    stamp(g, BEAR_SIDE, 0, 9);
    bearLimb(g, false, [[8, 16], [5, 17], [2, 18]], { size: 3 });
    bearLimb(g, false, [[19, 16], [23, 18], [26, 19]], { size: 3 });
    stamp(g, BEAR_HEAD_SIDE, 22, 11);
    return outlined(g);
  }
  // f === 3: shoulder hump settles lower, limbs drop limp flat
  bearLimb(g, true, [[10, 16], [6, 17], [3, 19]], { size: 3 });
  bearLimb(g, true, [[23, 16], [26, 18], [29, 19]], { size: 3 });
  stamp(g, BEAR_SIDE_FLAT, 0, 11);
  bearLimb(g, false, [[8, 17], [4, 18], [1, 19]], { size: 3 });
  bearLimb(g, false, [[20, 17], [24, 18], [26, 19]], { size: 3 });
  stamp(g, BEAR_HEAD_SIDE, 23, 12);
  return outlined(g);
}

/* ============================================================================
 * FOX (23x13 before outline -> 25x15 outlined, matches idle/walk/graze/stalk/eat)
 * Agile collapse: hunch & pin ears -> chest plunges -> crumples to side -> tail flops flat -> still dead.
 * ========================================================================== */
const FOX_SIDE = [
  '.Ffffffffff.',
  'fffrrrrrrffW',
  'frrrrrrrrrWW',
  'mrrmmmmrrWW.',
];
const FOX_SIDE_FLAT = [
  '.Ffffffffff.',
  'fffrrrrrrffW',
  'mrrmmmmrrWW.',
];
const FOX_HEAD_WINCE = [
  'D..D....',
  '.fr.fr..',
  '.Fffffr.',
  'ffffmfrn', // eye shut
  '.WWWWW..',
];
const FOX_HEAD_FLAT = [
  'D.D.....', // ears swept down backward
  'Fffffr..',
  'fffmfrn.', // eye shut
  '.WWWW...',
];
const FOX_HEAD_DEAD = [
  'D.D.....', // ears laid limp flat
  'Fffffr..',
  'fffmfrn.', // eye shut
  '.WWWWxx.', // tongue out on ground
];
const FOX_TAIL_DROP = [
  '...ffff',
  '.ffrrrr',
  'ffrrm..',
  'WWmm...',
  'WWWX...',
  '.WX....',
];
const FOX_TAIL_FLAT = [
  '..ffffff',
  'WWfrrrrr',
  'WWfrrrrm',
  '.WXmmmm.',
];

function buildFoxDeath(clip, f, h) {
  const { blankGrid, stamp, put, foxLeg, FOX_BODY, FOX_LOW, FOX_TAILS, outlined } = h;
  const g = blankGrid(23, 13);
  if (clip === 'dead') {
    foxLeg(g, true, [[9, 10], [7, 11], [5, 12]]);
    foxLeg(g, true, [[16, 10], [18, 11], [20, 12]]);
    stamp(g, FOX_TAIL_FLAT, 0, 9);
    stamp(g, FOX_SIDE_FLAT, 6, 9);
    foxLeg(g, false, [[8, 11], [6, 12], [4, 12]]);
    foxLeg(g, false, [[14, 11], [16, 12], [18, 12]]);
    stamp(g, FOX_HEAD_DEAD, 15, 9);
    return outlined(g);
  }
  if (f === 0) { // startled hunch, forelegs give way, ears pin back
    foxLeg(g, true, [[9, 9], [8, 11], [9, 12]]);
    foxLeg(g, true, [[16, 9], [18, 11], [18, 12]]);
    stamp(g, FOX_TAILS.low, 0, 6);
    stamp(g, FOX_BODY, 6, 5, (x) => (x > 6 ? 1 : 0));
    foxLeg(g, false, [[7, 9], [6, 11], [7, 12]]);
    foxLeg(g, false, [[14, 10], [16, 11], [15, 12]]);
    stamp(g, FOX_HEAD_WINCE, 15, 4);
    return outlined(g);
  }
  if (f === 1) { // chest drops low, rump high, brush sweeps downward, clean untangled legs
    foxLeg(g, true, [[9, 9], [7, 10], [6, 12]]);
    foxLeg(g, true, [[15, 10], [17, 11], [19, 12]]);
    stamp(g, FOX_TAIL_DROP, 0, 7);
    stamp(g, FOX_LOW, 6, 7, (x) => (x > 6 ? 1 : 0));
    foxLeg(g, false, [[7, 9], [5, 11], [4, 12]]);
    foxLeg(g, false, [[13, 10], [14, 12], [16, 12]]);
    stamp(g, FOX_HEAD_FLAT, 15, 6);
    return outlined(g);
  }
  if (f === 2) { // crumples onto flank, tail drags low
    foxLeg(g, true, [[9, 10], [7, 11], [6, 12]]);
    foxLeg(g, true, [[16, 10], [18, 11], [20, 12]]);
    stamp(g, FOX_TAILS.flat, 0, 9);
    stamp(g, FOX_SIDE, 6, 8);
    foxLeg(g, false, [[8, 11], [6, 11], [5, 12]]);
    foxLeg(g, false, [[14, 11], [17, 12], [19, 12]]);
    stamp(g, FOX_HEAD_FLAT, 15, 8);
    put(g, 19, 12, 'D');
    return outlined(g);
  }
  // f === 3: body flattens, brush flops full and limp on the ground
  foxLeg(g, true, [[9, 10], [7, 11], [5, 12]]);
  foxLeg(g, true, [[16, 10], [18, 11], [20, 12]]);
  stamp(g, FOX_TAIL_FLAT, 0, 9);
  stamp(g, FOX_SIDE_FLAT, 6, 9);
  foxLeg(g, false, [[8, 11], [6, 12], [4, 12]]);
  foxLeg(g, false, [[14, 11], [16, 12], [18, 12]]);
  stamp(g, FOX_HEAD_FLAT, 15, 9);
  return outlined(g);
}

/* ============================================================================
 * RABBIT (17x12 before outline -> 19x14 outlined, matches idle/graze/walk)
 * Delicate collapse: startle recoil -> tumbles nose-down -> falls to side, long ears flop clearly -> still dead.
 * ========================================================================== */
const RABBIT_DEATH = [
  [ // 0 startled recoil, ears sweeping back, forepaws lift
    '.................',
    '.................',
    '.................',
    '.....SS..........',
    '......SS.Hp......',
    '.......SSHHp.....',
    '....HHHHsHHeH....',
    '...HHSSSSsHHHp...',
    '..WHSSSSSSSXX....',
    '..WSSSssSSSX.....',
    '...SSsssSS..H....',
    '...SSSS..........',
  ],
  [ // 1 pitches nose-down, long ears trailing above back, hind foot kicks back
    '.................',
    '.................',
    '.................',
    '.................',
    '.....SSS.Hp......',
    '.......SSHHp.....',
    '...HHHHSSHHsH....',
    '..WHSSSSSSHHHp...',
    '..WSSSSSSSXX.....',
    '...SSssSSSS......',
    '..SSsss..SS.HH...',
    '.SS..............',
  ],
  [ // 2 drops onto side: clear cottontail left, long ears clearly separated above neck, hind leg kicked back
    '.................',
    '.................',
    '.................',
    '.................',
    '.................',
    '.......SS..Hp....',
    '........SS.HHp...',
    '...HHHHH..HHsH...',
    '..WHSSSSSSHHHp...',
    '..WSSSSSSsSSXX...',
    '.WSSssSSSSS.HH...',
    '.SS...s...sHH....',
  ],
  [ // 3 flattens fully on side: long ears flopped back clear of rump, white cottontail, relaxed hind leg
    '.................',
    '.................',
    '.................',
    '.................',
    '.................',
    '.................',
    '......SS..Hp.....',
    '.......SS.HHp....',
    '...HHHHH.HHsH....',
    '..WHSSSSSSHHHp...',
    '.WWSSSSsSSSSXX...',
    '.WSSssSS..sHHH...',
  ],
];
const RABBIT_DEAD = [ // still dead: stretched limp flat, pink tongue ('p') out, clear long ears and cottontail
  '.................',
  '.................',
  '.................',
  '.................',
  '.................',
  '.................',
  '.....SSS..Hp.....',
  '.......SS.HHp....',
  '...HHHHH.HHsH....',
  '..WHSSSSSSHHHp...',
  '.WWSSSSsSSSSXXp..',
  '.WSSssSS..sHHH...',
];

function buildRabbitDeath(clip, f, h) {
  const rows = clip === 'dead' ? RABBIT_DEAD : RABBIT_DEATH[f];
  return h.outlined(rows.map((r) => [...r]));
}

/* ============================================================================
 * DUCK (18x11 before outline -> 20x13 outlined, shared width across death0..3)
 * Mallard drake facing RIGHT: curled tail left, grey flank + blue speculum wing, white collar, teal head + bill right.
 * ========================================================================== */
const DUCK_SIDE = [
  'gXHHHHHbb..',
  '.gHSzvSbbb.',
  '.gHSSSSSbbd',
  '..XXXXXddd.',
];
const DUCK_SIDE_FLAT = [
  '.gHHHHHbb..',
  'gXHSzvSbbb.',
  '.gHSSSSddd.',
];
const DUCK_WING_FLARE = [
  '.QQss...',
  'QWzzSH..',
  '.WvSSH..',
  '..SSSH..',
];
const DUCK_WING_DRAPE = [
  '.gQQsS..',
  'QWzzSH..',
  '.sSSH...',
];
const DUCK_HEAD_BACK = [
  '.TMM...',
  'NTNeyy.', // eye shut ('N'), bill angled up
  '.NTiii.',
  '.WWW...',
];
const DUCK_HEAD_PLUNGE = [
  'WMMT...',
  'NNTNM..', // eye shut
  '.NTNyy.',
  '..TTii.',
  '...iii.',
];
const DUCK_HEAD_FLAT = [
  'WMMT...',
  'WNTTNyy', // eye shut, yellow bill flat right
  '.NNTiii',
];
const DUCK_HEAD_DEAD = [
  'WMMT...',
  'WNTTNyy', // eye shut
  '.NNTiix', // bill slightly slack/ajar
];

function buildDuckDeath(clip, f, h) {
  const { blankGrid, stamp, put, limb, DUCK_BODY, outlined } = h;
  const g = blankGrid(18, 11);
  if (clip === 'dead') {
    limb(g, [[4, 9], [2, 10]], 'u');
    put(g, 1, 10, 'u');
    stamp(g, DUCK_SIDE_FLAT, 2, 8);
    stamp(g, DUCK_WING_DRAPE, 3, 7);
    limb(g, [[3, 9], [1, 10]], 'i');
    put(g, 0, 10, 'y');
    stamp(g, DUCK_HEAD_DEAD, 11, 8);
    return outlined(g);
  }
  if (f === 0) { // staggers back off balance, blue-speculum wing flares high, orange feet splay
    limb(g, [[8, 7], [9, 9], [10, 10]], 'u');
    put(g, 11, 10, 'u');
    stamp(g, DUCK_BODY, 2, 4, (x) => (x < 4 ? 1 : 0));
    stamp(g, DUCK_WING_FLARE, 3, 2);
    limb(g, [[5, 7], [4, 9], [3, 10]], 'i');
    put(g, 2, 10, 'y');
    stamp(g, DUCK_HEAD_BACK, 7, 1);
    return outlined(g);
  }
  if (f === 1) { // plunges forward breast-down, tail up, one webbed foot kicked up behind
    limb(g, [[4, 7], [2, 6], [1, 5]], 'u');
    put(g, 0, 5, 'y');
    stamp(g, DUCK_BODY, 2, 6, (x) => (x < 4 ? -1 : x > 7 ? 1 : 0));
    stamp(g, DUCK_WING_FLARE, 3, 4);
    limb(g, [[6, 8], [5, 10], [4, 10]], 'i');
    put(g, 3, 10, 'y');
    stamp(g, DUCK_HEAD_PLUNGE, 11, 6);
    return outlined(g);
  }
  if (f === 2) { // rolls onto side, draped wing displays speculum, webbed feet kicked behind
    limb(g, [[4, 8], [2, 8], [1, 7]], 'u');
    put(g, 0, 7, 'u');
    stamp(g, DUCK_SIDE, 2, 7);
    stamp(g, DUCK_WING_DRAPE, 3, 6);
    limb(g, [[4, 9], [2, 9], [1, 10]], 'i');
    put(g, 0, 10, 'y');
    stamp(g, DUCK_HEAD_FLAT, 11, 8);
    return outlined(g);
  }
  // f === 3: body settles flat, webbed feet drop limp to ground line, teal head flat right
  limb(g, [[4, 9], [2, 10]], 'u');
  put(g, 1, 10, 'u');
  stamp(g, DUCK_SIDE_FLAT, 2, 8);
  stamp(g, DUCK_WING_DRAPE, 3, 7);
  limb(g, [[3, 9], [1, 10]], 'i');
  put(g, 0, 10, 'y');
  stamp(g, DUCK_HEAD_FLAT, 11, 8);
  return outlined(g);
}

/* ============================================================================
 * HERON (24x19 before outline -> 26x21 outlined, shared width across death0..3)
 * Tall dramatic wading-bird fall: knees buckle & wings flare -> plunges down -> hits ground, long neck stretched
 * -> wing settles & legs drop -> still dead with unmistakably long limp white neck, slate wing and amber stilts.
 * ========================================================================== */
const HERON_SIDE = [
  '..tqqqqqq..',
  '.ttqqqqqWW.',
  'GGttqqqtWW.',
  'VVvGGttqW..',
];
const HERON_SIDE_FLAT = [
  '.ttqqqqqq..',
  'GGttqqqtWW.',
  'VVvGGttqW..',
];
const HERON_WING_FLARE = [
  'VVv.....',
  '.VVvG...',
  '..vvGGt.',
  '...GGGtq',
];
const HERON_WING_WIDE = [
  'VV.......',
  'VVvv.....',
  '.VVvGG...',
  '..vvGGt..',
  '...GGGtq.',
  '....GGtqq',
];
const HERON_WING_FOLD = [
  'VVvGG...',
  '.vvGGtq.',
  '..GGGtqq',
];
const HERON_HEAD_WINCE = [
  '..VVVv.....',
  'VV.WWQiyyyy', // eye shut ('Q')
  '...WWW.....',
];
const HERON_HEAD_PLUNGE = [
  '.VVv..',
  'VWWQ..', // eye shut
  'V.WWi.',
  '...iy.',
  '...yy.',
];
const HERON_HEAD_FLAT = [
  'VVv.......',
  'VWWQiyyyy.', // eye shut, yellow bill flat
  '..WW......',
];
const HERON_HEAD_DEAD = [
  'VVv.......',
  'VWWQiyyyy.', // eye shut, bill resting flat on ground
  '..Wqx.....',
];

function buildHeronDeath(clip, f, h) {
  const { blankGrid, stamp, put, limb, heronNeck, partLegs, HERON_BODY, outlined } = h;
  const g = blankGrid(24, 19);
  const foot = (far, joints) => {
    const c = far ? 'u' : 'i';
    limb(g, joints, c);
    const [fx, fy] = joints[joints.length - 1];
    put(g, fx - 1, fy, far ? 'u' : 'y');
  };
  if (clip === 'dead') {
    foot(true, [[6, 17], [3, 17], [1, 18]]);
    foot(false, [[7, 18], [4, 18], [2, 18]]);
    partLegs(g, 'u', 'iy');
    stamp(g, HERON_SIDE_FLAT, 4, 16);
    stamp(g, HERON_WING_FOLD, 3, 15);
    heronNeck(g, [[12, 17], [15, 18], [18, 18]]); // long graceful outstretched white neck
    stamp(g, HERON_HEAD_DEAD, 14, 16);
    return outlined(g);
  }
  if (f === 0) { // stilt knees buckle backwards, slate wings flare for balance, neck recoils
    foot(true, [[7, 12], [5, 15], [6, 18]]);
    foot(false, [[11, 12], [9, 15], [10, 18]]);
    partLegs(g, 'u', 'iy');
    stamp(g, HERON_WING_WIDE, 3, 3);
    stamp(g, HERON_BODY, 4, 8, (x) => Math.round((x - 3) * 0.18));
    heronNeck(g, [[12, 11], [15, 9], [14, 6], [11, 4]]);
    stamp(g, HERON_HEAD_WINCE, 8, 2);
    return outlined(g);
  }
  if (f === 1) { // drops low onto folded legs, neck whips forward and downward toward ground
    foot(true, [[8, 14], [4, 16], [5, 18]]);
    foot(false, [[10, 14], [6, 17], [8, 18]]);
    partLegs(g, 'u', 'iy');
    stamp(g, HERON_WING_FLARE, 3, 7);
    stamp(g, HERON_BODY, 5, 10, (x) => Math.round((x - 2) * 0.28));
    heronNeck(g, [[13, 13], [17, 12], [18, 14]]);
    stamp(g, HERON_HEAD_PLUNGE, 16, 13);
    return outlined(g);
  }
  if (f === 2) { // slams onto ground, wing draped wide, far leg kicked high behind, long neck stretched forward
    foot(true, [[6, 15], [3, 14], [1, 13]]);
    foot(false, [[7, 17], [4, 17], [1, 18]]);
    partLegs(g, 'u', 'iy');
    stamp(g, HERON_SIDE, 4, 14);
    stamp(g, HERON_WING_FLARE, 3, 12);
    heronNeck(g, [[12, 16], [15, 17], [17, 17]]);
    stamp(g, HERON_HEAD_FLAT, 14, 15);
    return outlined(g);
  }
  // f === 3: wing settles folded, neck slumps flat on the ground, legs drop limp
  foot(true, [[6, 17], [3, 17], [1, 18]]);
  foot(false, [[7, 18], [4, 18], [2, 18]]);
  partLegs(g, 'u', 'iy');
  stamp(g, HERON_SIDE_FLAT, 4, 16);
  stamp(g, HERON_WING_FOLD, 3, 15);
  heronNeck(g, [[12, 17], [15, 18], [18, 18]]);
  stamp(g, HERON_HEAD_FLAT, 14, 16);
  return outlined(g);
}

/* ============================================================================
 * BIRD (11x8, no outline, drawn centred): small gull with a dark hood.
 * Aerial stall -> tumbling dive -> rolled belly-up drop -> impact bounce -> still dead flat.
 * ========================================================================== */
const BIRD_DEATH = [
  [ // 0 mid-air stall: near wing jerks up, head pitches steeply down
    '....WW.....',
    '...WWWt.W..',
    '..tWWtWW...',
    '...tqqqG...',
    '..ttqWWQQ..',
    '....q..Qi..',
    '........i..',
    '...........',
  ],
  [ // 1 tumbling nose-first: wings swept tight back diagonally
    '..WW.......',
    '.tWWW......',
    '..tWWq.....',
    '...tqqq....',
    '...tWWQQ...',
    '....tQQi...',
    '.....Q.i...',
    '...........',
  ],
  [ // 2 rolled tumble: belly up, one wing flung up-left, other crumpled down-right
    '...........',
    '.WW........',
    '..WWt......',
    '...tWWqQQ..',
    '..tqqWWWWi.',
    '...GG.tWW..',
    '.......WW..',
    '...........',
  ],
  [ // 3 impact crumple: wing flicked slightly up from bounce, head resting low
    '...........',
    '...........',
    '...........',
    '..WW.......',
    '..tWWt.G...',
    '.tWWWWqQQ..',
    'ttqWWWQQQi.',
    '..q..t.G...',
  ],
];
const BIRD_DEAD = [ // still dead: limp flat gull, wing folded along back, beak resting down
  '...........',
  '...........',
  '...........',
  '...........',
  '...........',
  '..WWtqqG...',
  '.ttWWWWQQi.',
  '..t..q.G.i.',
];

function buildBirdDeath(clip, f) {
  return (clip === 'dead' ? BIRD_DEAD : BIRD_DEATH[f]).slice();
}

const DEATH_BUILDERS = {
  bear: buildBearDeath,
  fox: buildFoxDeath,
  rabbit: buildRabbitDeath,
  duck: buildDuckDeath,
  heron: buildHeronDeath,
  bird: buildBirdDeath,
};

/** Build a `death` (frame 0..3) or still `dead` frame for one of the 6 fauna species. */
export function buildFaunaDeath(kind, clip, f, helpers) {
  const rows = DEATH_BUILDERS[kind](clip, f, helpers);
  const key = clip === 'dead' ? 'dead' : f;
  const spots = BLOOD_SPOTS[kind]?.[key];
  return spots ? withBlood(rows, spots) : rows;
}

/**
 * Stamp subtle muted dark-red blood pixels (`m` = #7c2a22, `x` = #b8443a) onto outlined rows.
 * Only called on late death frames (death2, death3) and still `dead`; scales with species size.
 */
function withBlood(rows, spots) {
  const grid = rows.map((r) => [...r]);
  for (const [x, y, ch] of spots) {
    if (y >= 0 && y < grid.length && x >= 0 && x < grid[0].length) grid[y][x] = ch;
  }
  return grid.map((r) => r.join(''));
}

const BLOOD_SPOTS = {
  // bear (34x22 outlined): small ground pool under shoulder/jaw
  bear: {
    2: [[22, 18, 'm'], [23, 21, 'm'], [24, 21, 'x'], [25, 21, 'm']],
    3: [[20, 21, 'm'], [21, 21, 'x'], [22, 21, 'm'], [23, 21, 'm'], [24, 21, 'x'], [25, 21, 'm'], [28, 20, 'm']],
    dead: [[19, 21, 'm'], [20, 21, 'm'], [21, 21, 'x'], [22, 21, 'm'], [23, 21, 'x'], [24, 21, 'm'], [25, 21, 'm'], [27, 21, 'm'], [28, 21, 'x']],
  },
  // fox (25x15 outlined): small dark spot along ground under chest/muzzle
  fox: {
    2: [[14, 14, 'm'], [15, 14, 'x'], [18, 14, 'm']],
    3: [[14, 14, 'm'], [15, 14, 'm'], [16, 14, 'x'], [22, 14, 'm']],
    dead: [[13, 14, 'm'], [14, 14, 'x'], [15, 14, 'm'], [16, 14, 'm'], [22, 14, 'm'], [23, 14, 'x']],
  },
  // rabbit (19x14 outlined): tiny spot on ground under chest/nose
  rabbit: {
    2: [[13, 13, 'm'], [15, 13, 'm']],
    3: [[13, 13, 'm'], [14, 13, 'x'], [16, 13, 'm']],
    dead: [[13, 13, 'm'], [14, 13, 'x'], [15, 13, 'm'], [16, 13, 'm']],
  },
  // duck (20x13 outlined): tiny spot under chest/bill
  duck: {
    2: [[12, 12, 'm'], [14, 12, 'm']],
    3: [[12, 12, 'm'], [13, 12, 'x'], [17, 12, 'm']],
    dead: [[12, 12, 'm'], [13, 12, 'x'], [16, 12, 'm'], [17, 12, 'x']],
  },
  // heron (26x21 outlined): slender trickle under breast/neck/bill
  heron: {
    2: [[12, 20, 'm'], [13, 20, 'x'], [18, 19, 'm']],
    3: [[12, 20, 'm'], [13, 20, 'x'], [14, 20, 'm'], [20, 20, 'm']],
    dead: [[12, 20, 'm'], [13, 20, 'x'], [14, 20, 'm'], [15, 20, 'm'], [20, 20, 'm'], [21, 20, 'x']],
  },
  // bird (11x8, no outline): 1-2 tiny flecks near chest/beak
  bird: {
    2: [[6, 5, 'm']],
    3: [[5, 7, 'm'], [8, 7, 'x']],
    dead: [[5, 7, 'm'], [6, 7, 'x'], [9, 7, 'm']],
  },
};
