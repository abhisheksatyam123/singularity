// Hand-placed pixel art for the SW and W views, shared hands, boots and effects.
// One character per pixel; '.' is empty.

// The shared palette. A character may add colours of its own to it.
export const INK = {
  o: '#2b1d16', e: '#120d0c', h: '#3a2114', m: '#5c3820', r: '#80532f',
  b: '#a67343', s: '#c89a62', l: '#e2c08a', w: '#f0dfbd', d: '#3b2a22',
  k: '#5b4334', g: '#7d5f48', a: '#dbb283', T: '#3a6bb4', t: '#28437a',
  u: '#64a0dc', G: '#968d78', H: '#c6bca4', S: '#54433a', j: '#c98545',
  J: '#a5622f',
  // Blood, only in the last death frames and the body. Gold, only in the gold load.
  R: '#6b2a20', y: '#e8c65a',
};
// Team colour: T, t and u appear only on the headband, belt and armband.
export const TEAM_CHARACTERS = ['T', 't', 'u'];

export const art = (text) => text.trim().split('\n').map((row) => row.trim());

// The same art with some characters replaced, e.g. { k: 's' } for bare feet.
// Works on rows and on any nesting of objects around them.
export function recolour(tree, swap) {
  if (typeof tree === 'string') return [...tree].map((c) => swap[c] ?? c).join('');
  if (Array.isArray(tree)) return tree.map((branch) => recolour(branch, swap));
  return Object.fromEntries(Object.entries(tree).map(([name, branch]) => [name, recolour(branch, swap)]));
}

// ---------------------------------------------------------------- Heads

export const HEADS = {
  villager: {
    SW: art(`
      ..mmmmhh
      .mrrmmhhh
      mmmmmhhhh
      uuTTTTTtt
      .llwllshh
      .mlsmmhhsh
      .ewlewblsh
      .slwllsbmh
      .slmmssb
      ..slssrs
      ..mmrbss`),
    W: art(`
      ..mmmmhh
      .mrrmmhhh
      mmmmmhhhh
      uuTTTTTtt
      .llslshhh
      .mmmbhslh
      .ewsshlbh
      .wllsbbhh
      ..lmrbbh
      .llsbrss
      ..mmrbss`),
  },
  clubman: {
    SW: art(`
      ...mmmmhh
      .mrrmmhhhh
      mmmmmhhhhh
      hhllllsshh
      .hhllhhssh
      .ewllewslh
      .jlwwsjbsh
      .jllssjbhh
      .hmrrmhhh
      .hhmmhhh
      ..hhhhbb`),
    W: art(`
      ...mmmhhh
      .mrrmmhhhh
      mmmmmhhhhh
      hhlllsshhh
      .hhsssblsh
      .ewlssslbh
      .wwljjsbhh
      .lljjsbhhh
      .hmrhhhhh
      .hhmhhhh
      ..hhhhbb`),
  },
};

// ---------------------------------------------------------------- Costume

// Villager torso: bare chest, dark hem, cream fur running diagonally to the waist.
export const TUNIC = {
  SW: art(`
    ....ssbbr
    ..llssbbbkHHG
    .lllllssskwHG
    .llllsskHwwHG
    .lllsskHwwHGg
    .bssskHwwHGgg
    ..bskHwwHGGgk
    ..bkHwwHGGGgk
    ..kHHHHGGGggk
    ..kGGGGGgggkk
    ..kGGggggkkk`),
  W: art(`
    ...ssbbr
    .llssbbkHHG
    lllllskHwwG
    llllskHwwHG
    lllskHwwHGg
    bsskHwwHGgg
    .bkHwwHGGgk
    .kHwwHGGggk
    .kHHHHGGggk
    .kGGGGGggkk
    .kGGgggkkk`),
};

// The same tunic with the back showing, for strikes that pull the near arm away.
export const TUNIC_BACK = {
  SW: art(`
    ....ssbbrkgg
    ..llssbbbkHGGg
    .lllllssskwHGGg
    .llllsskHwwHGGgg
    .lllsskHwwHGGGgg
    .bssskHwwHGGGggk
    ..bskHwwHHGGgggk
    ..bkHwwHHGGgggk
    ..kHHHHHGGGgggk
    ..kGGGGGGgggkk
    ..kGGGggggkkk`),
  W: art(`
    ...ssbbrkgg
    .llssbbkHHGg
    lllllskHwwHGg
    llllskHwwHGGgg
    lllskHwwHGGGgg
    bsskHwwHHGGggk
    .bkHwwHHGGgggk
    .kHwwHHGGgggk
    .kHHHHGGGgggk
    .kGGGGGgggkk
    .kGGGgggkkk`),
};

// Clubman torso below the mantle: chest, ribs and a dark lower edge.
export const BRAWN = art(`
  ..bbssllssssbbbr
  .bbsllllllsssbbrr
  .bslllllllsssbbrr
  .bsslllssssssbbrr
  ..bbsssbblsssbbr
  ..bbssllllssbbr
  ...bbssssssbbrr
  ...rbbbbbbbbrr`);

// Fur mantle: lit crown, dark lower half, three clear tufts.
export const MANTLE = {
  SW: art(`
    ....ggggggggkkkk
    ..ggggggggggggkkkk
    .ggggggggggggkkkkkk
    ggggggkggggggkkkkkkk
    gggggkkkgggkkkkkkkkk
    kgggkkkkkgkkkkkkkkdd
    kkkkkddkkkkkddkkkddd
    .kkdd..dkkdd..dddd.`),
  W: art(`
    ..ggggggkkkk
    ggggggggggkkkk
    gggggggggkkkkkk
    ggggkggggkkkkkkk
    gggkkkggkkkkkkkk
    kgkkkkkkkkkkkkdd
    kkkddkkkkddkkddd
    .kdd..dkdd..ddd`),
};

// Mantle flap that covers the near shoulder.
export const FLAP = art(`
  ..ggggkk
  .ggggkkkk
  ggggkkkkkk
  gggkkkkkdd
  kkkkdkkkdd
  .kd...dd`);

// Blue belt and hide kilt.
export const KILT = art(`
  ..kkggggggkk
  .TTTuuTTTTTtt
  .gggkkktTTtkm
  .ggrrrggTTtkm
  .ggbrgkkTTkkm
  .kgrggkmmtTkk
  ..kkgkkhmgkkm
  ....kk..hk`);

// ---------------------------------------------------------------- Hands and feet

export const FIST = art(`
  .lls
  llssb
  lrsrb
  .bbr`);

// The villager's empty hand is slighter, so it does not fill the hip.
export const SMALL_FIST = art(`
  llsb
  lsrb
  .bb.`);

// Boots are placed by the middle of the sole.
export const BOOTS = {
  flat: {
    near: art(`
      ..kgGk
      ..ggkk
      ..kkdd
      .llssb
      rrmmmm`),
    far: art(`
      ..kgGk
      ..ggkk
      ..kkdd
      .ssbbr
      mmmmmm`),
  },
  // Heel lands first, toes one pixel up.
  heel: {
    near: art(`
      ..kgGk
      ..ggkk
      l.kkdd
      rllssb
      .mmmmm`),
    far: art(`
      ..kgGk
      ..ggkk
      s.kkdd
      msbbbr
      .mmmmm`),
  },
  // Heel is up and the toes point at the ground.
  toe: {
    near: art(`
      ...kgGk
      ...ggkk
      ..lkkdd
      .llsbm
      rrmmm`),
    far: art(`
      ...kgGk
      ...ggkk
      ..skkdd
      .ssbrm
      mmmmm`),
  },
  // Swinging foot, toes hanging down.
  hang: {
    near: art(`
      ..kgGk
      ..ggkk
      ..kkdd
      ..lssb
      ..lsb
      ..rm`),
    far: art(`
      ..kgGk
      ..ggkk
      ..kkdd
      ..sbbr
      ..sbr
      ..mm`),
  },
};
// Ankle position relative to the sole, per boot.
export const ANKLES = { flat: [-0.5, -2], heel: [-0.5, -2.4], toe: [0.5, -3], hang: [-0.5, -4] };

// ---------------------------------------------------------------- Effects

// Flat two-tone bursts, drawn without an outline.
export const CHIPS = art(`
  l...l..
  ll.ll.l
  .llllb.
  lllbbb.
  ..lbb..
  .l..b..`);
export const DUST = art(`
  ....w.....
  .w.wwa..w.
  wwwwaaawwa
  .aaaa.aaa.`);
