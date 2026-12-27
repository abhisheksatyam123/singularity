// The chieftain: the hero, drawn natively at about 58 px on a bigger canvas.
// Horned fur hood, square beard, bear cape over broad shoulders, war staff with
// a stone head between two tusks. Everything he wears is drawn at his own size.
// Team colour: brow band, loincloth, arm bands, and a wide painted strip on the cape.
import { art, recolour } from './art.js';
import { defineCharacter } from './character.js';

// ---------------------------------------------------------------- Heads

// Hood and horns, brow band with a bone plate, face, and the beard, which
// reaches down over the chest. The neck is column 13, row 17.
const HEADS = {
  S: art(`
    ....w.................w....
    ...ww.................wH...
    ..www....kgggggkk.....wwH..
    ..wwH...kgggggggkk....wwH..
    ..wwwH.kggggggggkkk..wwwH..
    ..wwwwHkggkggggkgkkkwwwwH..
    ...wwwwggggggggggkkwwwwH...
    ....HHHuTTTTTTTTTTtHHHH....
    ......kuTTTTwwHTTTttd......
    ......mgkkgkkgkkgkkkh......
    ......mhllllllllllshh......
    ......mhhhhllllhhhhsh......
    ......mhllewlllewlshh......
    ......mhllllwwsllssbh......
    ......mmjjllwssbssjhh......
    ......mmrrmrrmmrmmmhh......
    ......mrmmmbbbbmmmhhh......
    ......mrmrmmmmmmmhmhh......
    .......mrmmrmmmrmmhh.......
    .......mrmrmmrmmhmhh.......
    ........mrmmrmmmmhh........
    ........mmrmmmmhmhh........
    .........mmrmmmmhh.........
    ..........mmmmhhh..........
    ............mh.............`),
  SW: art(`
    ...w..................w....
    ..ww..................wH...
    ..wwH....kggggkk......wwH..
    ..wwH...kggggggkkk....wwH..
    ..wwwH.kgggggggggkk..wwwH..
    ...wwwHkgggkggggkkkkwwwwH..
    ....wwwggggggkgggkkwwwwH...
    .....HuTTTTTTTTTTTtHHHH....
    ......uTTTwwHTTTTTttkd.....
    ......gkkgkkgkkgkkkhkd.....
    .......lllllllllshhmk......
    .......hhhllhhhlshhmk......
    .......lewlllewlshhhm......
    .......lllwwllllsbhmh......
    ......jllwwlljjssbmhh......
    ......mrrmmrrmmmmmmhh......
    ......mrmbbbmmmmmmhhh......
    ......mrmmmmmrmmmhhhh......
    ......mmrmmrmmmmhmhh.......
    .......mrmmmrmmmmhhh.......
    .......mmrmmmmmhmhh........
    ........mrmmrmmmhhh........
    ........mmmrmmmhhh.........
    .........mmmmmhhh..........
    ...........mmh.............`),
  W: art(`
    .........w.................
    ........ww......w..........
    .......wwH......wH.........
    .......wwHkgggk.wwH........
    .......wwwHggggkwwHk.......
    .......wwwwHgggwwwHkk......
    ......kgwwwwwwwwwHkkkk.....
    ......kggHwwwwwHHgkkkd.....
    .....uTTTTTHHHTTTTTttd.....
    .....uTTTTTTTTTTTTtttd.....
    .....gkkgkkgkkhhmkkkd......
    ......lllllsshhhmmkkd......
    ......hhhllssjhhhmmkd......
    ......lewlllsjbhhhmmk......
    .....wwllllssbbhhhmmh......
    .....wwljjlssbmhhhmmh......
    ......mrrmmrmmmmhhmhh......
    .....mbbbmmmmmmmmhhh.......
    .....mrmmrmmmrmmhhhh.......
    .....mrmmmmrmmmmhhh........
    ......mrmmrmmmmhhh.........
    ......mmrmmmmmhhh..........
    .......mrmmmmhhh...........
    .......mmmmhhh.............
    .........mh................`),
  NW: art(`
    ....w................w.....
    ...ww................wH....
    ..wwH....kggggkk.....wwH...
    ..wwH...kggggggkkk...wwH...
    ..wwwH.kggggggggkkk.wwwH...
    ..wwwwHkgggkgggggkkkwwwH...
    ...wwwwwggggggkggkkwwwH....
    ....HHHgggkggggggkkHHH.....
    ......uTTTTTTTTTTTTtk......
    ......uTTTTTTTTTTTTtkd.....
    ......kggkggggkggkkkkd.....
    .....shmkggkggggkggkkh.....
    .....lshmmgkhggkhgkhhh.....
    .....jlhmmhmmhhmmhhmhh.....
    .....mshmrmmhmmhhmhhhh.....
    .....mmhmmrmhmrmhhmhhh.....
    .....mmmhmmmhhmmhhmhh......
    ......mm.mmrmhmmhhhhh......
    .........mmmhhmmhmhh.......
    ..........mmhmmhhhh........
    ............mhhh...........`),
  N: art(`
    ....w.................w....
    ...ww.................wH...
    ..www....kgggggkk.....wwH..
    ..wwH...kgggggggkk....wwH..
    ..wwwH.kggggggggkkk..wwwH..
    ..wwwwHkgggkggggkgkkwwwwH..
    ...wwwwgggggggkgggkwwwwH...
    ....HHHgggkgggggggkHHHH....
    ......uTTTTTTTTTTTTtt......
    ......uTTTTTTTTTTTTttd.....
    ......kggkggggkggkkkkd.....
    ......mkggkgkggkggkkkh.....
    ......mmhkggkhkgkhkhhh.....
    ......mrmhmmhhmmhhmhhh.....
    ......mmrmhmmhmmhhmmhh.....
    ......mrmmhmrmhmmhhmhh.....
    ......mmrmhmmmhmmhhhhh.....
    .......mmmhmrmhhmhhmh......
    ........mmhhmmhmmhhh.......
    ..........mhmmhhhh.........
    ............mhh............`),
};

// The mouth wide open, for battle cries: three rows over the moustache.
const CRY = {
  S: { at: [9, 15], rows: ['mreeeeemm', 'mewwwwehm', 'mreJJJemh', '.mreeeemh'] },
  SW: { at: [7, 15], rows: ['reeeeemm', 'ewwwwemm', 'reJJJemm', '.meeeemm'] },
  W: { at: [5, 16], rows: ['.eeeemm', 'ewwwemm', 'eJJemmm', '.eeemmm'] },
};

// ---------------------------------------------------------------- Chest

// Bare chest with a necklace of fangs, and the deep belly of a big man.
const CHEST = {
  S: art(`
    ........ssssbb.........
    ....llssssssssbbbbb....
    ..lllllssssssssllsbbb..
    .llllllllssssllllsssbb.
    .lllllllllsbllllllssbb.
    .bllllllllsbllllllssbb.
    .bbsllllllsblllllssbbr.
    ..bbsssssssbbsssssbbr..
    ...bbbsllllsllllsbbb...
    ...sllssssssssssssbb...
    ...slllllssbllllssbb...
    ...bslllllsbllllssbr...
    ....bssssssbssssbbr....`),
  SW: art(`
    .......ssssbb.........
    ...llssssssssbbbbb....
    .lllllssssssssllsbbb..
    llllllllssssllllsssbb.
    llllllllsblllllllssbb.
    blllllllsblllllllssbb.
    bbslllllsbllllllssbbr.
    .bbsssssbbssssssbbbr..
    ..bbsllllsllllssbbb...
    ..sllssssssssssssbb...
    ..slllllssbllllssbb...
    ..bsllllssblllsssbr...
    ...bsssssbsssssbbr....`),
  W: art(`
    .....sssbb........
    ..lsssssssbbbb....
    .lllllsssssllsbb..
    llllllllsslllssbb.
    lllllllssbllllsbb.
    blllllssbbllllsbb.
    bbslllssbblllssbr.
    .bbsssssbbssssbbr.
    .bslllllssllssbb..
    .lllllssssssssbb..
    .llllllssbllssbb..
    .bslllllssllssbr..
    ..bssssssssssbr...`),
  NW: art(`
    .......ssbb.........
    ...llssssssbbbb.....
    ..llllssssssllsbb...
    .llllllsbssllllsbb..
    .lllllssbsslllssbb..
    .lllllssbssllllsbb..
    .bslllssbsslllssbr..
    ..bbsssbbssssssbb...
    ...bslssbssllssb....
    ...slllsbslllsbb....
    ...slllsbslllsbb....
    ...bsslsbssllsbr....
    ....bsssbssssbr.....`),
  N: art(`
    ........ssssbb.........
    ....llssssssssbbbbb....
    ..llllssssssssllssbbb..
    .llllllssbbssllllssbbb.
    .llllllssbbsslllllssbb.
    .lllllsssbbssllllsssbb.
    .bsllllssbbssllllssbbr.
    ..bbsssssbbsssssssbbr..
    ...bbslllsbsllllsbbb...
    ...sllllssbssllllsbb...
    ...slllllsbslllllsbb...
    ...bslllssbssllllsbr...
    ....bsssssbssssssbr....`),
};
const FANGS = {
  S: art(`
    k...............k
    .kk..........kkk.
    ..wkkwwkkwwkkwk..
    ..H..wH.wH.wH.H..
    .....H..wH..H....
    ........H........`),
  SW: art(`
    k.............k
    kk.........kkk.
    .wkkwwkkwwkkw..
    .H..wH.wH.w.H..
    ....H..wH.H....
    .......H.......`),
  W: art(`
    k........k
    kkwkkwkkk.
    wH.wH.wH..
    H..wH.H...
    ...H......`),
};

// ---------------------------------------------------------------- Belt, pelt and loincloth

const PELT = {
  S: art(`
    ...bbbbbbwwwbbbbbrr...
    ...rbbJbbwHwbbJbrrm...
    ..kgggkuTTTTTtgkkkkd..
    ..gggggkTTTTTtkgkkkkd.
    .kgggkguTTTTTtggkkkkd.
    .gggggguTTTTTtgkgkkkd.
    .ggkgggkTTTTTtkggkkkd.
    .gggggkuTTTTTtgkkkkdd.
    .kgkggguTTTTTtggkkkkd.
    .kkgkkgkTTTTTtkkkdkdd.
    ..k.kk.uTTTTTt.kd.kd..
    .......uTTTTTt........
    .......uTTTTTt........
    .......TTTTttt........
    .......w.wH.wH........`),
  SW: art(`
    ...bbbbwwwbbbbbbbrr...
    ...rbJbwHwbbJbbbrrm...
    ..kggkuTTTTTtggkkkkd..
    ..ggggkTTTTTtkggkkkkd.
    .kgkgguTTTTTtgggkkkkd.
    .gggggkTTTTTtgkgkkkkd.
    .ggkgguTTTTTtkggkkkkd.
    .gggggkTTTTTtggkkkkdd.
    .kgkgguTTTTTtgggkkkkd.
    .kkgkkkTTTTTtkkkkdkdd.
    ..k.k.uTTTTTt.kkd.kd..
    ......uTTTTTt.........
    ......uTTTTTt.........
    ......TTTTttt.........
    ......w.wH.wH.........`),
  W: art(`
    ..bwwbbbbbbbbrr...
    ..bwHbbJbbbbrrm...
    .uTTTtggggkkkkd...
    .uTTTtgggggkkkkd..
    .uTTTtgkggggkkkd..
    .uTTTtggggkgkkkd..
    .uTTTtgggggggkkd..
    .uTTTtgkggggkkkd..
    .uTTTtggggkgkkdd..
    .uTTTtkkgkkkkdkd..
    .uTTTt.kk.kkd.d...
    .uTTTt............
    .uTTTt............
    .TTTtt............
    .w.wH.............`),
};
PELT.NW = art(`
    ...bbbbbbbbbbbrr....
    ...rbbJbbbbJbrrm....
    ..kggggggggkkkkkd...
    ..gggkgggggggkkkkd..
    .kggggggkggggkkkkd..
    .gggggggggggkgkkkd..
    .ggkgggggkggggkkkd..
    .gggggkgggggggkkdd..
    .kgkggggggkggkkkkd..
    .kkgkkgkkggkkkdkdd..
    ..k.kk.kk.kk.kd.d...`);
PELT.N = art(`
    ...bbbbbbbbbbbbbrr....
    ...rbbJbbbbbbJbrrm....
    ..kggggggggggkkkkkd...
    ..gggkggggggggkkkkkd..
    .kggggggkgggggkkkkkd..
    .gggggggggggkggkkkkd..
    .ggkgggggkgggggkkkkd..
    .gggggkggggggggkkkdd..
    .kgkggggggkgggkkkkkd..
    .kkgkkgkkggkkgkkdkdd..
    ..k.kk.kk.kk.kk.kd....`);

// ---------------------------------------------------------------- Mantle and cape

// Thick fur over both shoulders, open over the chest.
const MANTLE = {
  S: art(`
    ......gggggkkkkkkggkkkkk......
    ...ggggggggggkkkgggggkkkkkk...
    ..gggggggggggggggggggggkkkkk..
    .ggGggggggggk....kgggggggkkkk.
    ggGgggggkgggk......kggggggkkkk
    ggggggkgggkk........kgkgggkkkk
    gggkggggkkk..........kggkkkkkd
    kggggkkgkk............kkgkkkkd
    kkgkkkkkk..............kkkkkdd
    .kkkdkkk................kkddd.
    ..kd.kd..................d.d..`),
  SW: art(`
    ......gggggkkkkkggkkkkk......
    ...gggggggggkkkgggggkkkkkk...
    ..ggggggggggggggggggggkkkkk..
    .ggGgggggggk...kggggggggkkkk.
    ggGggggkgggk.....kggggggkkkkk
    gggggkgggkk.......kgkgggkkkkk
    ggkggggkkk.........kggkkkkkkd
    kgggkkgkk...........kkgkkkkkd
    kkgkkkkk.............kkkkkddd
    .kkkdkk...............kkdddd.
    ..kd.k.................d.dd..`),
  W: art(`
    ....ggggkkkgggkkkk....
    ..gggggggggggggkkkkk..
    .gGgggggggggggggkkkkk.
    ggggggk..kgggggggkkkkk
    gggkgk....kggggggkkkkk
    ggggk.....kgkgggkkkkkd
    kgkk.......kggkkkkkkkd
    kkk........kkgkkkkkkdd
    .k..........kkkkkkkdd.
    ............kkdkkkdd..
    .............d.dd.d...`),
};
const PAD = {
  front: art(`
    ...gggggkk...
    .ggGgggggkkk.
    .gGggggkggkkk
    ggggkgggggkkk
    gggggggkgkkkd
    kgkgggkgkkkkd
    kkggkkkkkkkdd
    .kkkkdkkkkdd.
    ..kd..kkd.d..`),
};

// The cape is built row by row: shoulders, then a bell that ends in tufts.
// lit is the share of light fur, strip the painted part [from, to] around the spine.
function capeRows({ length, top, bottom, light = 0.45, strip = 0, tilt = 0 }) {
  const wide = Math.max(top, bottom) + Math.abs(tilt) * 2;
  const rows = [];
  for (let j = 0; j < length; j++) {
    const t = j / (length - 1);
    const width = Math.round(top + (bottom - top) * t ** 0.7);
    const start = Math.round((wide - width) / 2 + tilt * t);
    const row = Array(wide).fill('.');
    for (let i = 0; i < width; i++) {
      const place = (i + 0.5) / width;
      // Tufts: every seventh row the fur darkens in short, staggered notches.
      const tuft = (j % 7 === 6 && (i + (j % 14 === 6 ? 0 : 3)) % 6 < 3) || (j % 7 === 0 && j > 0 && (i + (j % 14 === 7 ? 0 : 3)) % 6 === 1);
      let colour = place < light ? 'g' : place < 0.78 ? 'k' : 'd';
      if (tuft) colour = colour === 'g' ? 'k' : 'd';
      row[start + i] = colour;
    }
    // Ragged edge: the last two rows break up into tufts.
    if (j >= length - 2) for (let i = 0; i < wide; i++) if ((i + (j === length - 1 ? 0 : 1)) % 5 < (j === length - 1 ? 3 : 1)) row[i] = '.';
    if (strip) {
      const middle = Math.round(wide / 2 + tilt * t);
      const from = middle - Math.floor(strip / 2);
      if (j > 6 && j < length - 9) for (let i = 0; i < strip; i++) row[from + i] = i === 0 ? 'u' : i > strip - 3 ? 't' : 'T';
      // Bone toggles hold it at both ends.
      if (j === 6 || j === length - 9) for (let i = 0; i < strip; i++) row[from + i] = i % 2 ? 'H' : 'w';
    }
    rows.push(row.join(''));
  }
  return rows;
}
const BEHIND = {
  S: capeRows({ length: 33, top: 24, bottom: 36, light: 0.1 }),
  SW: capeRows({ length: 33, top: 22, bottom: 30, light: 0.1, tilt: 4 }),
  W: capeRows({ length: 33, top: 14, bottom: 20, light: 0.2, tilt: 5 }),
};
const CAPE = {
  NW: capeRows({ length: 34, top: 26, bottom: 30, strip: 5, tilt: 2 }),
  N: capeRows({ length: 34, top: 28, bottom: 32, strip: 5 }),
};
// Fur collar over the top of the cape.
const COLLAR = {
  NW: art(`
    ......ggggggggkkkk......
    ...ggGgggggggggkkkkkk...
    ..gGggggkggggggggkkkkk..
    .ggggggggggkgggggkkkkkd.
    .gkgggkggggggggkggkkkkd.
    ..kkgkkkgkkkgkkkkkkkdd..
    ....k..kk..kk..kd.dd....`),
  N: art(`
    .......ggggggggggkkkk.......
    ....ggGgggggggggggkkkkkk....
    ..ggGgggggkggggggggggkkkkk..
    .gggggggggggggkggggggkkkkkd.
    .gkgggkggggggggggkgggkkkkkd.
    ..kkgkkkgkkkgkkkgkkkkkkkdd..
    ....k..kk..kk..kk..kd.dd....`),
};

// ---------------------------------------------------------------- Boots and hands

const NEAR_BOOTS = {
  flat: art(`
    ...gGGgk.
    ...ggGgk.
    ...kgkkd.
    ...rrrmh.
    ...rrrmh.
    ..brrrmh.
    .bbrrmmh.
    mmmmmhhh.`),
  heel: art(`
    ...gGGgk.
    ...ggGgk.
    ...kgkkd.
    ...rrrmh.
    .b.rrrmh.
    bbrrrrmh.
    mbbrrmmh.
    .mmmmmhh.`),
  toe: art(`
    ....gGGgk
    ....ggGgk
    ....kgkkd
    ....rrrmh
    ...rrrmh.
    ..brrrm..
    .bbrrm...
    mmmmh....`),
  hang: art(`
    ...gGGgk.
    ...ggGgk.
    ...kgkkd.
    ...rrrmh.
    ...rrrmh.
    ...brrm..
    ...brm...
    ....m....`),
};
const FAR_BOOTS = recolour(NEAR_BOOTS, { G: 'g', g: 'k', k: 'd', r: 'm', b: 'r', m: 'h' });
const BOOTS = {
  side: Object.fromEntries(Object.keys(NEAR_BOOTS).map((boot) => [boot, { near: NEAR_BOOTS[boot], far: FAR_BOOTS[boot] }])),
  view: {
    S: {
      flat: art(`
        ...gGGgk.
        ...ggGgk.
        ...kgkkd.
        ...brrmh.
        ...brrmh.
        ..bbrrmh.
        ..bbrrmh.
        ..mmmmhh.`),
      lift: art(`
        ...gGGgk.
        ...ggGgk.
        ...kgkkd.
        ...brrmh.
        ..bbrrmh.
        ..bbrrmh.
        ...mmmh..
        ....hh...`),
    },
    NW: {
      flat: art(`
        ...gGGgk.
        ...ggGgk.
        ...kgkkd.
        ...rrrmh.
        ...rrrmh.
        ..brrrmh.
        ..brrmmh.
        ..mmmhhh.`),
      lift: art(`
        ....gGGgk
        ....ggGgk
        ....kgkkd
        ....rrrmh
        ...rrrmh.
        ..mrrmh..
        ..mhhh...`),
    },
    N: {
      flat: art(`
        ...gGGgk.
        ...ggGgk.
        ...kgkkd.
        ...rrrmh.
        ...rrrmh.
        ...rrrmh.
        ..rrrmmh.
        ..mmmhhh.`),
      lift: art(`
        ...gGGgk.
        ...ggGgk.
        ...kgkkd.
        ...rrrmh.
        ...mhhhd.
        ...mhhhd.
        ....hhd..`),
    },
  },
  lying: art(`
    .bb.......
    .bbb......
    .bbrr.....
    mbrrrrgGgg
    mrrrrrggGg
    mrrrrmkggk
    hmmmmmkkkd
    .hhhhhddkd`),
  left: -6,
  lyingAnchor: [8, 5],
  ankles: { flat: [-1, -5], heel: [-1, -5.4], toe: [0, -6], hang: [-1, -6], lift: [-1, -6] },
};
const FIST = art(`
  .llss.
  llsssb
  lsrsrb
  lssrsb
  .sbbr.`);

// ---------------------------------------------------------------- War staff

// A shaft as thick as a wrist; a block of stone lashed between two tusks.
function warStaff(across, along, lit) {
  const side = Math.abs(across);
  const light = across * lit;
  if (along > 21 && along <= 32) {
    const t = (along - 21) / 11;
    const middle = 3.4 + 3.6 * Math.sin(t * Math.PI * 0.62);
    if (Math.abs(side - middle) <= 1.75 * (1 - t) ** 0.6 + 0.35) return light < 0 ? (side > middle + 0.4 ? 'w' : 'w') : side > middle ? 'G' : 'H';
  }
  if (along > 15.5 && along <= 24) {
    const width = along > 22.6 ? 3 : along < 16.6 ? 3.6 : 4.8;
    if (side <= width) {
      if (along > 18.6 && along < 20.6) return light < 2.6 ? 'k' : 'd';
      return light < -2.2 ? 'H' : light < 2.2 ? 'G' : 'g';
    }
  }
  if (along > 11 && along <= 15.5) return side <= 2.1 ? (light < -0.7 ? 'u' : light < 0.9 ? 'T' : 't') : null;
  if (side <= 1.55 && along >= -30 && along <= 15.5) {
    if (along > -3.5 && along < 5) return light < -0.5 ? 'g' : light < 0.6 ? 'k' : 'd';
    return light < -0.5 ? 'b' : light < 0.6 ? 'r' : 'm';
  }
  return null;
}

// ---------------------------------------------------------------- Effects

// Flat dust and stones thrown up by the slam, to both sides of the blow.
const SHOCK = {
  5: art(`
    ..........HG...................GH..........
    ....G.....GS.....w.......w.....SG.....G....
    ...HGS.........www.......www.........HGS...
    ....S..w....wwwwwa.......awwwww....w..S....
    .....wwwwwwwwwwaaa.......aaawwwwwwwwww.....
    ..wwwwwwaaaaaaaaaa.......aaaaaaaaaawwwwww..
    wwaaaaaaaaaaaa...............aaaaaaaaaaaaww`),
  6: art(`
    ......www.............................www......
    ...wwwwwwaa.........................aawwwwww...
    .wwwwaaaaaa...w.................w...aaaaaawwww.
    wwaaaaa.....www.................www.....aaaaaww`),
  7: art(`
    ...ww.....................................ww...
    .wwwa.......w.....................w.......awww.
    aaaa......aaa.....................aaa......aaaa`),
};
function drawShock({ canvas, pose }) {
  if (pose.clip !== 'ground_slam' || pose.frame < 5) return;
  const rows = SHOCK[pose.frame];
  const wide = Math.max(...rows.map((row) => row.length));
  const middle = pose.frame === 5 ? pose.landing[0] : pose.landing[0] * 0.7;
  const ground = Math.min(41, Math.round(pose.landing[1]) + 1);
  canvas.burst(middle - (wide - 1) / 2, ground - rows.length + 1, rows);
}

function drawCry({ canvas, pose, headLeft, headTop, dir }) {
  const cry = CRY[dir];
  if (pose.plan.cry && cry) canvas.paint('head', canvas.cellsOf(headLeft + cry.at[0], headTop + cry.at[1], cry.rows));
}

// ---------------------------------------------------------------- Clips

// The pointing hand of an order: a finger along the forearm.
function drawFinger({ canvas, pose }) {
  if (!pose.plan.points) return;
  const { elbow, wrist } = pose.left;
  const length = Math.hypot(wrist[0] - elbow[0], wrist[1] - elbow[1]) || 1;
  const along = [(wrist[0] - elbow[0]) / length, (wrist[1] - elbow[1]) / length];
  const from = [wrist[0] + along[0] * 4, wrist[1] + along[1] * 4];
  canvas.paint('fist', canvas.bone(from, [from[0] + along[0] * 3.6, from[1] + along[1] * 3.6], 0.9, 0.7, 'lss'));
}

const FEET = [[6, 10], [-7, -10]];
const PLANTED = [9, 17, 30.2];
const UP = [0, 0, 1];
const still = (pose) => ({ swings: false, rh: PLANTED, aim: UP, ...pose });
const OVER_NEAR_SHOULDER = { straight: true, twist: 30, rh: [-6, -8, 34], aim: [-0.75, -0.35, 0.6] };

defineCharacter({
  kind: 'chieftain',
  size: { width: 144, height: 100 },
  bones: { thigh: 12.2, shin: 12, upper: 9.8, fore: 9 },
  build: {
    half: 10.4, shoulders: 39.6, belt: 30, hip: 25.5, idleHip: 26.2, hips: 4.4, spine: 15, idleFeet: 7.5, walkWider: { S: 3, SW: 2, NW: 2, N: 3 },
    armClear: 6, lyingHalf: 10, heavy: true,
    thigh: [4.4, 3.2], shin: [3.2, 2.6], upper: [4.3, 3.2], fore: [3.4, 2.5],
  },
  heads: HEADS,
  headTop: 19.5,
  headNeck: [13, 17],
  headLeft: { S: -13, SW: -14, W: -13, NW: -13, N: -13 },
  lyingNeck: 2,
  neckline: 5,
  torso: CHEST,
  torsoLeft: { S: -11, SW: -11, W: -8, NW: -9, N: -11 },
  kilt: PELT,
  kiltLeft: { S: -10, SW: -10, W: -8, NW: -9, N: -10 },
  boots: BOOTS,
  fists: { hold: FIST, holdAt: [2.5, 2], free: FIST, past: 2.2, contour: undefined },
  arms: {
    left: { upper: { from: 0.62, to: 0.98, tones: 'TTt' }, fore: { from: 0.36, to: 0.84, tones: 'rmh' } },
    right: { upper: { from: 0.62, to: 0.98, tones: 'TTt' }, fore: { from: 0.36, to: 0.84, tones: 'rmh' } },
  },
  shoulderPiece: { S: PAD.front, SW: PAD.front, W: PAD.front, NW: PAD.front, N: PAD.front },
  shoulderPieceAt: [6, 6],
  layers: [
    { on: 'chest', after: 'start', name: 'cape', rows: BEHIND, left: { S: -18, SW: -16, W: -6 }, top: 1, trail: (pose, row) => (pose.dir === 'S' ? pose.swing : 2 * Math.abs(pose.swing) + pose.lean * 0.3) * (row / 33) },
    { on: 'chest', after: 'torso', name: 'torso', rows: FANGS, left: { S: -8, SW: -9, W: -8 }, top: 4 },
    { on: 'chest', after: 'torso', name: 'torso', rows: MANTLE, left: { S: -15, SW: -15, W: -10 }, top: -1 },
    { on: 'chest', after: 'kilt', name: 'torso', rows: CAPE, left: { NW: -16, N: -16 }, over: ['leg', 'kilt', 'farArm', 'nearArm'], contour: 'o', trail: (pose, row) => pose.swing * 1.4 * (row / 34) },
    { on: 'chest', after: 'kilt', name: 'torso', rows: COLLAR, left: { NW: -12, N: -14 }, top: -1, over: ['torso'], contour: 'd' },
    { on: 'head', after: 'kilt', name: 'head', rows: { NW: HEADS.NW, N: HEADS.N }, lying: false },
  ],
  draw: { afterHead: drawCry, afterArms: drawFinger, effects: drawShock },
  weapon: 'war_staff',
  tools: { war_staff: { shape: warStaff, head: 23, reach: 62, lyingRaise: 4 } },
  rest: { rh: PLANTED, aim: UP, sway: 0, lh: [2, -14.5, 24], walkLeft: [-14, 24], walkSlide: -5 },
  walkBob: [1, 2, 0, 0],
  carry: { S: [0, 0, 0], SW: [0, 0, 0], W: [0, 0, 0], NW: [-4, 1, 0], N: [0, 2, 0] },
  swing: {
    S: { struck: 32, cocked: -15, out: 4, carry: [0, 0, 0] },
    SW: { struck: 0, cocked: 25, out: 0, carry: [0, 0, 0] },
    W: { struck: 0, cocked: 25, out: 0, carry: [0, 0, 0] },
    NW: { struck: -42, cocked: 0, out: 4, carry: [0, 0, 0] },
    N: { struck: 60, cocked: 0, out: 4, carry: [0, 0, 0] },
  },
  dropped: { grip: [-22, 38.6] },
  fallenLift: 3,
  dying: [
    { drop: 1.5, lean: -5, hip: -2, twist: 20, head: -3, feet: FEET, rh: [6, 17, 28], aim: [0.4, 0.3, 0.9], lh: [8, -2, 32] },
    { drop: 8, lean: -1, hip: -3, twist: 5, head: 1, feet: [[4, 9], [-5, -9]], rh: [9, 16, 21], aim: [0.55, 0.35, 0.75], lh: [8, -2, 25] },
    { drop: 13.4, lean: 1, hip: 0, head: 2, feet: [[-8, 7], [-10, -7]], kneel: true, rh: [4, 14, 11], lh: [8, -3, 21], dropped: true },
  ],
  clips: {
    // The staff stands on the ground while he breathes.
    idle: { cycle: 'idle', frames: [{ rh: PLANTED }, { rh: PLANTED }, { rh: PLANTED, lh: [3.4, -15, 24.4] }, { rh: PLANTED }] },
    walk: { cycle: 'walk' },
    // A wide two-handed sweep across the enemy's chest.
    attack: {
      tool: 'war_staff', effect: 'spark', feet: FEET,
      frames: [
        { drop: 3, lean: 1, twist: -10, rh: [12, 9, 31], aim: [0.5, 0.3, 0.85], lh: -11, slide: -7 },
        { drop: 5, lean: -3, hip: -1, twist: -35, rh: [-2, 14, 34], aim: [-0.75, 0.5, 0.5], lh: -11, slide: -8, views: { SW: OVER_NEAR_SHOULDER, W: OVER_NEAR_SHOULDER } },
        { drop: 2, lean: -1, twist: -25, rh: [4, 12, 42], aim: [-0.35, 0.5, 0.8], lh: -11, slide: -9 },
        { drop: 4, lean: 6, hip: 2, twist: 25, rh: [20, 7, 35], aim: [0.9, 0.2, 0.35], lh: -11, slide: -11 },
        { drop: 6, lean: 8, hip: 4, twist: 35, rh: [20, 2, 29], aim: [1, -0.15, 0], lh: -11, slide: -11 },
        { drop: 4, lean: 4, hip: 1, twist: 15, rh: [17, 5, 28], aim: [0.9, -0.1, 0.4], lh: -11, slide: -9 },
      ],
    },
    // Call to arms on the march: the staff pumps up and down over his head.
    rally: {
      cycle: 'walk', tool: 'war_staff', ms: [110, 110, 110, 110, 110, 110, 110, 110],
      frames: [40, 47, 52, 53, 52, 47, 42, 38].map((height, i) => ({
        rh: [9, 15, height], aim: [[0.12, 0.1, 0.05, 0, 0.05, 0.1, 0.12, 0.12][i], 0.12, 1], slide: 4,
        lh: [[5, -13, 24], [7, -12, 28], [8, -13, 33], [7, -14, 35], [7, -14, 34], [7, -13, 30], [6, -13, 26], [5, -13, 23]][i],
        head: i > 1 && i < 6 ? -1 : 0, cry: i > 0 && i < 7,
      })),
    },
    // Standing: he looks up, draws the arm in, points, and holds the order.
    command: {
      tool: 'war_staff', smear: false, effectFrames: [], ms: [180, 130, 130, 110, 260, 220, 150, 160],
      frames: [
        still({ lh: [3, -14, 25] }),
        still({ lean: -1, twist: 6, lh: [9, -10, 31], head: -1 }),
        still({ lean: -2, twist: 14, lh: [6, -11, 38], head: -1, cry: true }),
        still({ lean: 2, twist: -12, lh: [19, -11, 38], cry: true, points: true, views: { S: { lh: [10, -24, 38] }, N: { lh: [10, -25, 39] }, NW: { lh: [17, -17, 40] } } }),
        still({ lean: 4, hip: 1, twist: -20, lh: [23, -9, 39], cry: true, points: true, views: { S: { lean: 2, lh: [11, -26, 39] }, N: { lean: 2, lh: [11, -27, 40] }, NW: { lh: [20, -17, 41] } } }),
        still({ lean: 3, hip: 1, twist: -15, lh: [21, -12, 41], points: true, views: { S: { lean: 1, lh: [10, -25, 43] }, N: { lean: 1, lh: [10, -26, 43] }, NW: { lh: [18, -18, 43] } } }),
        still({ lean: 1, twist: -4, lh: [12, -14, 32] }),
        still({ lh: [5, -14.5, 26] }),
      ],
    },
    // The whole weight of the staff on the ground in front of him.
    ground_slam: {
      tool: 'war_staff', smearAt: 4, cocks: [1, 2, 3], feet: [[7, 11], [-7, -11]], effectFrames: [4, 5, 6, 7],
      ms: [150, 150, 130, 170, 60, 200, 170, 170],
      frames: [
        { drop: 2, lean: 1, rh: [13, 9, 30], aim: [0.35, 0.15, 0.95], lh: -11, slide: -4 },
        { drop: 8, lean: 4, hip: -1, rh: [12, 9, 23], aim: [0.5, 0.2, 0.85], lh: -11, slide: -7 },
        { drop: 3, lean: -2, hip: -1, twist: -15, rh: [6, 11, 42], aim: [-0.2, 0.25, 0.95], lh: -11, slide: -10 },
        { drop: -0.5, lean: -4, hip: -1, twist: -15, rh: [2, 9, 53], aim: [-0.65, 0.2, 0.75], lh: -11, slide: -13, cry: true },
        { drop: 3, lean: 5, hip: 2, twist: 10, rh: [18, 6, 40], aim: [0.8, 0, 0.6], lh: -11, slide: -13, cry: true },
        { drop: 11, lean: 11, hip: 3, twist: 15, rh: [17, 4, 24], aim: [0.8, 0, -0.62], lh: -11, slide: -13, cry: true },
        { drop: 10, lean: 9, hip: 3, twist: 12, rh: [16, 4, 24], aim: [0.8, 0, -0.62], lh: -11, slide: -13 },
        { drop: 5, lean: 4, hip: 1, twist: 5, rh: [14, 7, 25], aim: [0.85, 0.1, 0.4], lh: -11, slide: -8 },
      ],
    },
    hit: {
      tool: 'war_staff', recoil: true, feet: FEET,
      frames: [
        { drop: 2, lean: -6, hip: -2, twist: 15, head: -3, rh: [6, 17, 31], aim: [0.25, 0.3, 0.95], lh: [4, -18, 34] },
        { drop: 6, lean: -2, hip: -2, twist: 5, head: 1, rh: [10, 15, 27], aim: [0.15, 0.15, 1], lh: [9, -5, 28] },
      ],
    },
  },
});
