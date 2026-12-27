/**
 * Hand-placed native pixel-art flora (small and medium plants at varied heights).
 * Pure data module: no DOM, no side effects, no randomisation.
 * Bottom row is the ground line; sprites are centred horizontally with no outer dark outline.
 */

export const FLORA_PALETTE = {
  // lush greens (from pixelSprites PALETTE)
  1: '#2f4a20',
  2: '#4a6c2a',
  3: '#6e9238',
  4: '#a3bf58',
  // forest / pine / tip greens (from pixelSprites RAMPS)
  f: '#1c2f1a',
  p: '#2b4522',
  g: '#3f5f2a',
  G: '#5a7d35',
  h: '#7d9e47',
  l: '#cfdc8c',
  // dry / dune / golden grass (from PALETTE + RAMPS)
  5: '#6b6a32',
  6: '#9c9148',
  7: '#cdbd70',
  d: '#987026',
  y: '#c69a38',
  Y: '#e8c65a',
  t: '#f7e6a0',
  // bark / wood / cattail (from PALETTE + RAMPS)
  k: '#4d3520',
  K: '#7a5836',
  J: '#a37c4e',
  // red / berry / mushroom (from PALETTE + RAMPS)
  m: '#7c2a22',
  r: '#b8443a',
  R: '#d8674a',
  // white / cream (from PALETTE + RAMPS)
  c: '#f6ecc8',
  w: '#e6dccb',
  // purple / lavender (from RAMPS)
  V: '#64408a',
  v: '#9a72c0',
  L: '#d0b0e4',
};

export const PIXEL_FLORA = {
  // 13x18: wetland cattails with 3 staggered brown heads and curving sword leaves
  cattail_tall: [
    '......k......',
    '.....kK......',
    '.....KKk.....',
    '.....KKk.....',
    '.....kKk..k..',
    '......2...K..',
    '......2..KKk.',
    '.k...42..KKk.',
    '.K...22..kKk.',
    'KKk..22...2..',
    'KKk.422...2..',
    'kKk.221.4.2.4',
    '.2.4221.22242',
    '.24221122212.',
    '422121221212.',
    '.21211211211.',
    '..121112111..',
    '..111111111..',
  ],

  // 23x14: wide arching giant fern with slender notched fronds and open gaps
  fern_giant: [
    '...........44..........',
    '..........4l2..........',
    '.....44...42...44......',
    '....4l2..422..4l2......',
    '.4..422..22...22...44..',
    '4l2..224.21.4.22..4l2..',
    '.221.212.2122.21.422...',
    '..21..122212122..221.4.',
    '42.12..1211212..2124l2.',
    '421.21..12112..211.21..',
    '.212.12.11111.121.111..',
    '..111.111121111..111...',
    '....11111111111111.....',
    '........1111111........',
  ],

  // 20x14: wild asymmetrical thorny bramble with arching canes and berry clusters
  bramble_berry: [
    '.......44..44.......',
    '....44.4244224......',
    '...42242222rr24.....',
    '..42r222242rm2244...',
    '..22m2242222222244..',
    '.4222222rr2222r222..',
    '.22r2222mm2222m2214.',
    '422m2112221222221112',
    '22122112121rr211211.',
    '21211211211mm21221..',
    '.12112112111111rm1..',
    '..1111121111111mm...',
    '..1.11..11111..11...',
    '....1...1111........',
  ],

  // 15x13: golden meadow grass with slender arching blades and drooping seed plumes
  grass_golden: [
    '......Yt...t...',
    '.....Yy...Yt...',
    '.t...yd...yd...',
    'Yt..yy...yy...t',
    '.y..y..Y.y...Yt',
    '.yd.y.Yt.y..yd.',
    '..y.ydy..yd.y..',
    '..d.dyd..d..d..',
    '.5d.d5d.5d.55..',
    '.55d55d55d55...',
    '..5d55d55d5....',
    '..555d55555....',
    '...5555555.....',
  ],

  // 13x15: tall tapered purple lupine spires rising over fanned basal leaves
  lupine: [
    '......L......',
    '.....LLv.....',
    '.....LvV.....',
    '.....LvV.....',
    '.....vvV..L..',
    '.L..LvVv.LLv.',
    'LLv.LvVV.LvV.',
    'LvV.vvVV.vVV.',
    'vVV..VVV.vVV.',
    'vV...VV...V..',
    '.2...22..22..',
    '.21.22212221.',
    '1221221212211',
    '.12111121111.',
    '..111111111..',
  ],

  // 11x8: pair of classic red-capped spotted toadstools with crisp gill shadow
  mushroom_red: [
    '..RRRr.....',
    '.RRRrcr....',
    'RcrRRrrm...',
    'RRrRRrcr.Rc',
    '.mmmmmmmRrm',
    '..cccw..mm.',
    '..cccw..cw.',
    '.cccww..cw.',
  ],

  // 15x9: wind-swept coastal dune grass leaning right with varied heights
  dune_grass: [
    '...........t...',
    '..........7t...',
    '.........76...t',
    '....t...76...7t',
    '...7t..76...76.',
    '.t.76..6...66..',
    '76.65.65..65...',
    '66555.55.555...',
    '.5555.55.55....',
  ],

  // 16x20: young broadleaf sapling with airy lobed crown and slender curving trunk
  sapling_leaf: [
    '....4444........',
    '..44424444..44..',
    '.44424422244424.',
    '.44222.22222221.',
    '442222222212211.',
    '.4221222.22111..',
    '..21112122111...',
    '...111121111....',
    '......K111......',
    '......Kk....44..',
    '......Kk...4221.',
    '......Kk..4211..',
    '......KkKk211...',
    '......KkK.......',
    '......Kk........',
    '......Kk........',
    '......Kk........',
    '.......Kk.......',
    '......kKkk......',
    '.....kK..k......',
  ],

  // 15x22: young slender pine sapling with slightly asymmetric tiered boughs
  sapling_pine: [
    '.......h.......',
    '......hgf......',
    '......ggf......',
    '.....hgpff.....',
    '....hggpppf....',
    '.....hgfff.....',
    '....hggpppf....',
    '...hgggppppf...',
    '....gpfffff....',
    '...hggpppppf...',
    '..hgggppppppf..',
    '.hggppffffppff.',
    '...hggpppppf...',
    '..hgggppppppf..',
    '.hggpppffffppf.',
    'hggppffffppffff',
    '...hggpppppf...',
    '.hgggpppppppf..',
    'hggppff.k.ffppf',
    '.fff....k...ff.',
    '........k......',
    '.......kk......',
  ],

  // 13x12: spiky serrated meadow thistle with staggered bristly purple heads
  thistle: [
    '.....LL......',
    '....LLVL.....',
    '.....VV...L..',
    '.L...22..LLV.',
    'LVL..21..VV..',
    '.V..4224.22..',
    '.24.2122.42..',
    '422.42124224.',
    '.1242121211..',
    '421211121224.',
    '.1121111211..',
    '..11111111...',
  ],

  // 20x15: mature rounded bush built from overlapping scalloped leafy lobes
  bush_round: [
    '......l444.44.......',
    '....4ll444l4444.....',
    '...444444G444G4G....',
    '..44l44GG2G444G22...',
    '.4ll44G2222G4G2221..',
    '.444GG222444G222111.',
    '444G222l444G2221111.',
    '4GG221124GG221111111',
    '44G222122GG222111111',
    '.4GG2221122221111111',
    '.GG2222211221111111.',
    '..1222211111111111..',
    '...11111111111111...',
    '....11111.111111....',
    '......11...111......',
  ],

  // 13x6: low cluster of crisp white oxeye daisies with staggered stems
  daisy_patch: [
    '..c.....c....',
    '.cYc...cYc...',
    '..c..c..c....',
    '..2.cYc.2..c.',
    '.121.c.121cYc',
    '1212121121.2.',
  ],

  // 24x9: mossy weathered fallen log with branch stub and clean cut end face
  fallen_log: [
    '.....kK.................',
    '....4KJ...444...........',
    '...42KKJJ444442.........',
    '..k22JJJJJ22222244......',
    '.kKJJJJJJJJJJ222222kJJ..',
    'kKJJKKKKKKKKKKKKKKJKKJJ.',
    'kKKKKKKKKKKKKKKKKKJKkKJk',
    'kKKKKKKKKkkkkkkkkkJKkKJk',
    '.kkKKKKkkkkkkkkkkkkKJJk.',
  ],

  // 15x4: creeping organic trefoil clover mat of varied connected clumps
  clover_patch: [
    '..l4.....l44...',
    '.4421.l4l4221..',
    '12112442112112.',
    '.11111211.111..',
  ],
};
