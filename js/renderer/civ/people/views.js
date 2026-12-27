// Hand-placed art for the front (S), three-quarter back (NW) and back (N) views,
// plus the loads a villager hauls.
import { art } from './art.js';

// ---------------------------------------------------------------- Heads

export const VIEW_HEADS = {
  villager: {
    // Face to the viewer: even band, both eyes, nose light in the middle.
    S: art(`
      ..mmmmhh..
      .mrrmmmhh.
      mmrmmmmmhh
      uuTTTTTTtt
      hllwlllssh
      hlmmllmmsh
      hlewllewsh
      hllllsssbh
      .slllssbb.
      .bsmmmmsb.
      ..bssssb..`),
    // Back of the head with an ear, and the knot of the headband.
    NW: art(`
      ..mmmmmh..
      .mrrmmmhh.
      mrrmmmmhhh
      uTTTTTTTtt
      mmmmmTtmhh
      mlsmmmTthh
      mbsmmmthhh
      .mmmmmmhhh
      .mmmmmhhh.
      ..mmmhhh..
      ...bssr...`),
    N: art(`
      ..mmmmhh..
      .mrrmmmhh.
      mrrmmmmhhh
      TTTTuTTTtt
      mmmmTtmmhh
      mrmTtTtmhh
      mrmmmmthhh
      mmmmmmhhhh
      .mmmmmhhh.
      ..mmmhhh..
      ...bssr...`),
  },
  clubman: {
    S: art(`
      ..mmmmhh..
      .mrrmmmhh.
      mmmmmmmhhh
      hhllllsshh
      hhhhllhhhh
      hlewllewsh
      hjllwlsjbh
      hjjlwsjjbh
      hhmmrrmmhh
      .hhmmmmhh.
      ..hhmmhh..`),
    NW: art(`
      ..mmmmmh..
      .mrrmmmhh.
      mrrmmmmhhh
      mrmmmmmhhh
      mmmmrmmmhh
      mlsmmrmhhh
      hbsmmmmhhh
      hhmmmhmmhh
      .hmmmmhhh.
      .hhmmhhhh.
      ..hhhhhh..`),
    N: art(`
      ..mmmmhh..
      .mrrmmmhh.
      mrrmmmmhhh
      mrmmmmmhhh
      mmmrmmmmhh
      mmmrmmhmhh
      mrmmmmhmhh
      mmmmhmmhhh
      .mmmhmhhh.
      .mhmmhhhh.
      ..hhmhhh..`),
  },
};

// ---------------------------------------------------------------- Costume

// Villager: from the front the fur hangs from his left shoulder (screen right);
// from behind the strap is on the screen left and the bare shoulder blade on the right.
export const VIEW_TUNIC = {
  S: art(`
    ....sssbbkHH...
    ..lllssbbbkHGG.
    .lllllsssskwHGg
    .llllllsskwwHGg
    .llllllskHwwHGg
    .bslllskHwwHGGg
    ..bssskHwwHGGgk
    ..bsskHwwHGGGgk
    ..bskHHHHGGGGgk
    ..kkGGGGGGGggkk
    ..kGGGGGgggkkk.`),
  NW: art(`
    ...GHHkssb...
    ..GGHwwkssb..
    .GGGGHwwkssb.
    .gGGGHwwkssb.
    .gGGGGHwwksb.
    .ggGGGGHwwkb.
    .ggGGGGGHwwk.
    .gggGGGGGHHk.
    ..ggGGGGGGgk.
    ..kggGGGGggk.
    ..kkgggggkk..`),
  N: art(`
    ...GHHkssb.....
    ..GGHwwkssbbb..
    .GGGGHwwkssbbb.
    .gGGGGHwwkssbb.
    .gGGGGGHwwkssb.
    .ggGGGGGHwwksb.
    .ggGGGGGGHwwkb.
    .gggGGGGGGHwwk.
    ..ggGGGGGGGHHk.
    ..kggGGGGGGGgk.
    ..kkggggggkkk..`),
};

export const VIEW_BRAWN = {
  S: art(`
    ..bbsslllssssbbr.
    .bbslllllllsssbbr
    .bslllllllllssbbr
    .bssllsslllssbbrr
    ..bbssssbsssbbbr.
    ..bbsslllllssbbr.
    ...bbsssbsssbbr..
    ...rbbbbbbbbbrr..`),
  NW: art(`
    ..bbsslllssbbr
    .bbsllllssssbbr
    .bsslllsbsssbbr
    .bssslssbsssbrr
    ..bbsslsbssbbr
    ..bbssssbssbbr
    ...bbsssbssbr
    ...rbbbbbbbrr`),
  N: art(`
    ..bbssssbssssbbr.
    .bbsllllbsllssbbr
    .bsslllsbslsssbbr
    .bssslssbssssbbrr
    ..bbssssbssssbbr.
    ..bbsslsbslssbbr.
    ...bbsssbsssbbr..
    ...rbbbbbbbbbrr..`),
};

// Clubman mantle: open over the chest in front, a full pelt with a tail behind.
export const VIEW_MANTLE = {
  S: art(`
    ...ggggggggggkkkk...
    .ggggggggggggggkkkk.
    gggggggggggggkkkkkkk
    ggggggkkggggkkkkkkkk
    ggggkkkk....gkkkkkkk
    kggkkkk......kkkkkdd
    kkkkkd........kkkddd
    .kkd...........ddd..`),
  NW: art(`
    ...gggggggkkkk....
    .gggggggggggkkkk..
    gggggggggggggkkkkk
    ggggkggggggggkkkkk
    gggkkkgggkggggkkkk
    ggkkkkggkkkgggkkkk
    kgkkkkkkkkkkgkkkdd
    kkkkkkkgkkkkkkkkdd
    .kkkdkkkkkkkkdkkd.
    ..dd.kkkkkkkd.dd..
    .......dkkkd......
    .........kd.......`),
  N: art(`
    ....gggggggggkkk....
    ..gggggggggggggkkk..
    .ggggggggggggggkkkk.
    ggggggggkkggggggkkkk
    ggggkggggkkgggkgkkkk
    gggkkkgggkkggkkkkkkk
    kgkkkkkggkkgkkkkkkdd
    kkkkkkkkgkkkkkkkkkdd
    .kkkddkkkkkkkkddkkd.
    ..dd..kkkkkkkk..dd..
    .......dkkkkd.......
    .........kkd........`),
};

// Belt and kilt. Only the front view has the hanging sash.
export const VIEW_KILT = {
  S: art(`
    ..kkggggggkk.
    .TTTTuuTTTTtt
    .gggkTTtkggkm
    .ggrgTTtgggkm
    .ggbrTTtgkkkm
    .kgrgkTtgrkkk
    ..kkgkkgkkgm.
    ....kk..kk...`),
  NW: art(`
    ..kkggggggkk.
    .TTTTTTTTTttt
    .ggggggkkgkkm
    .grrggkkggkkm
    .gbrggkggrkkm
    .kgrggkkggkkk
    ..kkggkkkkgm.
    ....kk..kk...`),
  N: art(`
    ..kkggggggkk.
    .TTTTTTTTTttt
    .ggggkkgggkkm
    .ggrggkkggrkm
    .ggrbgkkgbrkm
    .kggrgkkgrgkk
    ..kkggkkggkm.
    ....kk..kk...`),
};

// Mantle flap over a shoulder, seen from the front or from behind.
export const VIEW_FLAP = art(`
  ..ggggkk
  .ggggkkkk
  gggggkkkkk
  gggkkkkkdd
  .kkkdkkkd
  ..kd..d`);

// ---------------------------------------------------------------- Boots

// Placed by the middle of the sole, like the boots of the side views.
export const VIEW_BOOTS = {
  S: {
    flat: art(`
      ..kgGk
      ..ggkk
      ..kkdd
      .llssb
      .rmmmm`),
    lift: art(`
      ..kgGk
      ..ggkk
      ..kkdd
      ..lssb
      ..lsb.
      ..rm..`),
  },
  NW: {
    flat: art(`
      ..kgGk
      ..ggkk
      ..kkdd
      .sskdd
      .mmmmm`),
    lift: art(`
      ...kgGk
      ...ggkk
      ..kkkdd
      ..sbrm.
      ..mmm..`),
  },
  N: {
    flat: art(`
      ..kgGk
      ..ggkk
      ..kkdd
      ..gkkd
      ..mmmm`),
    lift: art(`
      ..kgGk
      ..ggkk
      ..kkdd
      ..mrrm
      ..mbbm
      ...mm.`),
  },
};

// Boot of a lying figure: sole to the left, toes up.
export const FALLEN_BOOT = art(`
  .ls....
  .lss...
  rsskkGk
  rmskggg
  .mddkkk`);

// ---------------------------------------------------------------- Loads

export const LOAD_NAMES = ['wood', 'food', 'stone', 'gold'];

const HIDE = art(`
  ...ggggkk...
  .gGGgkggggk.
  gGGggkgggggk
  gGgggkkggggk
  ggggkkkgggkk
  .gggkggkkkk.
  ..kkkkkkkk..`);

// Loads as side view, and as end view where the shape differs along its length.
export const LOADS = {
  hide: { side: HIDE, end: HIDE },
  wood: {
    side: art(`
      .srrrrkrrrrrkrrm
      lsbbbbkbbbbbkbbm
      .smmmmkmmmmmkmmh
      srrrrrkrrrrrkrrm
      lsbbbbkbbbbbkbbm
      .smmmmkmmmmmkmmh`),
    end: art(`
      ....mrrm....
      ...mlssbm...
      ...rslsbm...
      .mrrmssmrrm.
      mlssbmmlssbm
      rslsbmrslsbm
      .mbbm..mbbm.`),
  },
  food: { side: null, end: null },
  stone: { side: null, end: null },
  gold: { side: null, end: null },
};
// A basket of meat and roots, and a hide sling filled with rock or gold.
LOADS.food.side = art(`
  ...jj...lw..
  .jjJJjjlwl..
  jjJJJrjJlJj.
  JrrJJJrJJJr.
  bsbsbsbsbsbr
  sbsbsbsbsbrr
  .bsbsbsbsbr.
  ..rrrrrrrr..`);
LOADS.food.end = LOADS.food.side;
LOADS.stone.side = art(`
  ...HHG......
  ..HHGGgHHG..
  .HHGGgHHGGg.
  HHGGgSGGGgSS
  gGGgSkkggSkk
  ggggggggkkkk
  .gggggkkkkk.
  ...kkkkkk...`);
LOADS.stone.end = LOADS.stone.side;
LOADS.gold.side = art(`
  ...wyj......
  ..wyyjJwyj..
  .wyyjJwyyjJ.
  wyyjJyyyjJJJ
  gyjJJkkyJJkk
  ggggggggkkkk
  .gggggkkkkk.
  ...kkkkkk...`);
LOADS.gold.end = LOADS.gold.side;

// ---------------------------------------------------------------- Effects

export const ROCK_CHIPS = art(`
  H...G..
  .H.HG.G
  ..HHGG.
  GHHGGS.
  ..GS..G`);
export const SOIL = art(`
  ..b..r.
  .bb.rr.
  bbbrrrr`);
export const SPARK = art(`
  l..l.
  .ll..
  llbb.
  .bb.b`);
// Blood on the ground beside a body.
export const BLOOD = art(`
  ..RRRR...
  RRRRRRRR.
  .RRRRRRRR
  ...RRR...`);
