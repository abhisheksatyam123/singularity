/**
 * Hand-placed native pixel-art resource deposits (food, stone, gold, iron, wood, oil).
 * Pure data module: no imports, no DOM, no side effects, no randomisation.
 * Each deposit has 3 fill levels: [0] nearly depleted, [1] mid, [2] full.
 * Bottom row is the ground line; sprites are centred horizontally with no outer dark outline.
 */

export const DEPOSIT_PALETTE = {
  // foliage greens (from pixelSprites PALETTE & RAMPS)
  f: '#1c2f1a',
  1: '#2f4a20',
  2: '#4a6c2a',
  4: '#a3bf58',
  l: '#cfdc8c',
  // berry reds (from pixelSprites PALETTE & RAMPS)
  m: '#7c2a22',
  r: '#b8443a',
  R: '#d8674a',
  // neutral / stone greys (from pixelSprites PALETTE & RAMPS)
  a: '#3a2c26',
  s: '#54433a',
  S: '#75645a',
  t: '#968d78',
  T: '#c6bca4',
  H: '#e6dccb',
  // gold ore (from pixelSprites RAMPS)
  u: '#987026',
  y: '#c69a38',
  Y: '#e8c65a',
  C: '#f7e6a0',
  // iron ore slate + rust oxide (from pixelSprites PALETTE & RAMPS)
  i: '#3a3440',
  I: '#6a6474',
  e: '#9a8b7e',
  d: '#74411f',
  O: '#a5622f',
  c: '#c98545',
  // cut wood logs (from pixelSprites RAMPS)
  k: '#3a2114',
  K: '#5c3820',
  w: '#80532f',
  W: '#a67343',
  p: '#c89a62',
  P: '#e2c08a',
  // oil tar seep (from pixelSprites RAMPS)
  o: '#120d0c',
};

export const PIXEL_DEPOSITS = {
  // A basket set down by a hauler, not a new bush or ore vein.
  bundle: [[
    '...kKKKk...',
    '..kp...Kk..',
    '..K..p..K..',
    '.kPpPPppWk.',
    '.KwwWwWwwK.',
    '..KpWppWK..',
    '..KwwWwwK..',
    '...kkkkk...',
  ]],
  // Leafy berry bush with irregular red berry clusters; fewer berries as depleted (8 colours)
  food: [
    // Level 0: 15x11 (picked-over low shrub, 1 small berry cluster)
    [
      '.....4l4.......',
      '....44442..4...',
      '..44222224422..',
      '.422222222221..',
      '.22211Rr22111..',
      '22211rm2211111.',
      '21111111111f11.',
      '.111f11f11ff1..',
      '..11fff1fff1...',
      '...11ff.ff11...',
      '....1f...f1....',
    ],
    // Level 1: 21x15 (medium leafy bush, 3 varied berry clusters)
    [
      '........4l44.........',
      '......44l4444..44....',
      '....44444424444l22...',
      '...44l4222224422221..',
      '..44222R22222222211..',
      '.44222rrm222242Rr211.',
      '.22222rmm222222rm211.',
      '222111111122222111111',
      '2211f1111421111111f11',
      '.111111Rr21111f111f1.',
      '.11f11rmm111ff11ff1..',
      '..1f1111111ff11ff1...',
      '...11ff11fff11ff1....',
      '....11ff..ff1f11.....',
      '......11...f11.......',
    ],
    // Level 2: 26x18 (full lush asymmetrical berry bush, 6 varied berry clusters)
    [
      '..........4ll44...........',
      '........44l444444..444....',
      '......44l444424444l4422...',
      '....44444424224444442221..',
      '..444l4222Rr2224422222211.',
      '.44422222rmm2222222Rr2211.',
      '.4222Rr222112242222rmm2111',
      '.222rmm2211112222221mm1111',
      '42221mm22111122242211111f1',
      '2221111111f1122Rr221111ff1',
      '22111f11111122rmm2211R2f11',
      '21111114R22111111111rrm11.',
      '.11f111rrm21111f1111mm11..',
      '.111f111mm11ff111ff1111...',
      '..11ff11111fff11ff11f1....',
      '...11fff11ff111ff1ff1.....',
      '....11ff..11ff1.ff11......',
      '......11....11...1........',
    ],
  ],

  // Angular faceted granite boulders firmly grounded on flat base (6 colours)
  stone: [
    // Level 0: 14x11 (one angular boulder + small chip resting on flat base)
    [
      '....HHTt......',
      '...HTTTTt.....',
      '..HTTTTTtS....',
      '.HTTTTTttSS...',
      'HTTTTTttSSss..',
      'TTTTtttSSSss..',
      'ttttttSSSSssa.',
      'tttttSSSaaTTs.',
      'ssSSSSSsaTTSSs',
      '.sssssssaSSssa',
      '..aaaaaa..aaa.',
    ],
    // Level 1: 22x15 (two solid angular faceted boulders, grounded flat)
    [
      '.......HHHTt..........',
      '......HTTTTTt.........',
      '.....HTTTTTTTtS.......',
      '....HTTTTTTTTTtS......',
      '...HTTTTTTTTTttSS.....',
      '..HTTTTTTTTtttSSss....',
      '.HTTTTTTTtttSSSSssS...',
      '.TTTTTTttttSSSSSSss...',
      'HtttttSSSSaHHHTTTSSs..',
      'ttttttSSSaaHTTTTTTTs..',
      'ttttttSSsaHTTTTTttSSs.',
      'ttttttSSsaTTTTTttSSssa',
      'ssSSSSSSsatttttSSSSssa',
      '.ssssSSssattSSSSSSsaa.',
      '..aaaaaa..aaaaaaaaaa..',
    ],
    // Level 2: 28x18 (three overlapping angular granite peaks, solid flat base)
    [
      '..........HHHHTt............',
      '.........HTTTTTTt...........',
      '........HTTTTTTTTtS.........',
      '.......HTTTTTTTTTTtS........',
      '......HTTTTTTTTTTTttS.......',
      '.....HTTTTTTTTTTTTttSS......',
      '....HTTTTTTTTTTTtttSSss.....',
      '..HHTTTTTtTTTTtttSSSSss.....',
      '.HTTTTTTTtTTTtttSSSSSSss....',
      'HTTTTTTTTttSSSttSSSSSsssa...',
      'TTTTTTTTttSSSaHHHHTTTTSSs...',
      'TTTTtttSSSSsaHTTTTTTTTTtSs..',
      'ttttttSSSSsaHTTTTTTTTTttSSs.',
      'tttttSSSSssaTTTTTTTTtttSSssa',
      'ttttSSSSsssatttttttSSSSSSssa',
      'ssSSSSSSsssatttttSSSSSSssaa.',
      '.ssssSSSssaaassSSSSSSssaaa..',
      '..aaaaaaaaa..aaaaaaaaaaaa...',
    ],
  ],

  // Dark angular host rock laced with jagged branching gleaming gold veins (8 colours)
  gold: [
    // Level 0: 14x11 (broken dark boulder with exposed gold vein)
    [
      '....TTtt......',
      '...TTTtts.....',
      '..TTtuYCss....',
      '.TTuyYCsss....',
      'TTtuYCsssss...',
      'tttuyyssssa...',
      'sssuyssssssa..',
      'sssssssssaTts.',
      '.sssssssaTuYCs',
      '..ssssssaayysa',
      '...aaaaa..aaa.',
    ],
    // Level 1: 22x15 (two solid angular rocks with bold jagged gold seams)
    [
      '.......TTTtt..........',
      '......TTTTtts.........',
      '.....TTTtuYCts........',
      '....TTTtuyYCsss.......',
      '...TTTtuYCttssss......',
      '..TTttuyyssuYCsss.....',
      '.TTttuysssstYCssss....',
      '.ttsuysssssuysssssa...',
      'ttsssssssaTTtttsssa...',
      'ssssssssaTTtuYCtsssa..',
      'sssssssaTTtuyYCttsssa.',
      'sssssssaTttuuYCsssssa.',
      '.ssssssa.ssuyyssssaa..',
      '..ssssaa..ssaaaaaaa...',
      '...aaaa....aaaaaa.....',
    ],
    // Level 2: 28x18 (chunky 3-peak dark outcrop with crisp branching gold ore veins)
    [
      '..........TTTttt............',
      '.........TTTTttts...........',
      '........TTTtuYCtts..........',
      '.......TTTtuyYCttss.........',
      '......TTTtuYCtssssss........',
      '.....TTTtuyysssuYCtts.......',
      '....TTttuyssssuyYCttsa......',
      '..TTTtuyysssstuYCsssssa.....',
      '.TTtttuyssssstuyssssssa.....',
      'TTtuYCttssssstssstTTttss....',
      'TtuyYCttsssssssaTTTtYCtss...',
      'ttuuYCttssssssaTTtuyYCttss..',
      'sssuyysssssssaTTttuuYCtsssa.',
      'ssssysssssssaTtttuyYCsssssa.',
      '.sssssssssssa.sssuyyssssaa..',
      '..sssssssssaa.ssuyssssaaa...',
      '...aaaaaaaaa..aaaaaaaaaa....',
      '.....aaaaa.....aaaaaaa......',
    ],
  ],

  // Blocky flat-topped cool-slate ironstone slabs with strata rust-orange ore bands (7 colours)
  iron: [
    // Level 0: 14x11 (angular chipped ironstone slab, kinked rust vein)
    [
      '...HeeeeeeI...',
      '..HeeIIIIIIi..',
      '.HeeIIIIccIIi.',
      '.eeIIIcOOIIii.',
      '.eIIIIOddIIii.',
      '.eIIIcOddIIii.',
      '.IIIcOIIIIIii.',
      '.IIcOddIIIIii.',
      '.iiOddIIIIii..',
      '..iIOIIIIii...',
      '...iiiiiii....',
    ],
    // Level 1: 22x15 (two stepped ironstone boulders with natural kinked rust strata)
    [
      '......HeeeeeeI........',
      '.....HeeIIIIIIi.......',
      '....HeeIIIIccIIi......',
      '...HeeIIIcOOIIIii.....',
      '...eeIIIIOddIIIii.....',
      '..HeeIIIcOddIIIii.....',
      '..eeIIIcOdIIIHeeeeeeI.',
      '..eIIccOdIIIiHeeIIIIi.',
      '..IIcOOIIIIIieeIccIIi.',
      '..IIOddIIIIIieIcOOIii.',
      '..iIOdIIIIIIieIOddIii.',
      '...iOIIIIIIIiiIOdIiii.',
      '...iiIIIIIIIiIiOdiii..',
      '....iiiiiiii.iiiiii...',
      '.....iiiiii...iiii....',
    ],
    // Level 2: 28x18 (stratified cool-slate ironstone outcrop with branching rust seams)
    [
      '........HeeeeeeeeI..........',
      '.......HeeIIIIIIIi..........',
      '......HeeIIIIccIIii.........',
      '.....HeeIIIIcOOIIii.........',
      '....HeeIIIIIIddIIIii........',
      '..HeeeeeIIIcOddIIIiii.......',
      '.HeeIIIIIIcOddIIIIiii.......',
      '.eeIIIccIcOddIIIIIIiI.......',
      '.eIIIcOOIOdIIHeeeeeeeeeI....',
      '.IIIIOddIddIiHeeIIIIIIIIi...',
      '.IIIcOdIIIIIieeIIIIccIIIii..',
      '.IIcOddIIIIIieIIIIcOOIIIii..',
      '.IcOddIIIIIIieIIcOOdIIIIiii.',
      '.iOOIIIIIIIIiIIIcOdIIIIIii..',
      '..iIIIIIIIIIiIIcOddIIIIIii..',
      '...iiIIIIIIIiIiIOdIIIIiii...',
      '....iiiiiiii.iIiiiiiiiii....',
      '.....iiiiii...iiiiiiii......',
    ],
  ],

  // Stacked freshly cut cylindrical timber logs with clean oval pale end-grains (6 colours)
  wood: [
    // Level 0: 16x9 (1 stout cut log + small wedge billet)
    [
      '...WWWWWWWWw....',
      '..pPWWWWWWWWw...',
      '.pPPpwwwwwwwwK..',
      '.pPwpKKKKKKKKk..',
      '.pPPpKKKKKKKKk..',
      '..pPKkkkkkkkKk..',
      '...kKKKKKKKKk...',
      '....kkkkkkkkk...',
      '......kkkkk.....',
    ],
    // Level 1: 22x12 (tidy 3-log stack: 2 bottom, 1 top)
    [
      '.......WWWWWWWWw......',
      '......pPWWWWWWWWw.....',
      '.....pPPpwwwwwwwwK....',
      '.....pPwpKKKKKKKKk....',
      '..WWWpPPpKKKKKKKKkWw..',
      '.pPWWwpPKkkkkkkkKWWWw.',
      'pPPpwwWWWWWWpPwwwwwwwK',
      'pPwpKKpPWWWWpPPpKKKKKk',
      'pPPpKpPPpwwwpPwpKKKKKk',
      '.pPKKpPwpKKKpPPpKKKKk.',
      '..kkkkPPpKKKKpPKkkkk..',
      '....kkpPKkkkk.kkkkk...',
    ],
    // Level 2: 28x15 (full 6-log pyramid stack: 3 bottom, 2 middle, 1 top)
    [
      '..........WWWWWWWWw.........',
      '.........pPWWWWWWWWw........',
      '........pPPpwwwwwwwwK.......',
      '........pPwpKKKKKKKKk.......',
      '.....WWWpPPpKKKKKKKKkWw.....',
      '....pPWWwpPKkkkkkkkKWWWw....',
      '...pPPpwwWWWWWWpPwwwwwwwK...',
      '...pPwpKKpPWWWWpPPpKKKKKk...',
      '.WWpPPpKpPPpwwwpPwpKKKKKKWw.',
      'pPWwpPKKpPwpKKKpPPpKKKKKWWWw',
      'PPpwwwwKpPPpKKKKpPKwwwwwwwwK',
      'PwpKKKKKKpPKKKKKpPwpKKKKKKKk',
      'PPpKKKKKKkkkkkkkkPPpKKKKKKk.',
      '.pPKkkkkk.kkkkkk.pPKkkkkkk..',
      '..kkkkkk..........kkkkkkk...',
    ],
  ],

  // Natural flat tar seep embedded with rim pebbles, anchored grass blades, sky sheen & bubbles (8 colours)
  oil: [
    // Level 0: 14x6 (small tar remnant with grounded edge pebbles & grass)
    [
      '....tT...2....',
      '...Toooooo4...',
      '..2ooaSaooot..',
      '..ToooooooT...',
      '...oooooo2....',
      '....oooo......',
    ],
    // Level 1: 20x8 (medium flat oil seep, 1 raised tar bubble, grounded stones & blades)
    [
      '.....tT...4...2.....',
      '...tTooooooo..24....',
      '..2TooaSaaooootT....',
      '..2ooooaaSaooooo24..',
      '...ooooaooooooootT..',
      '....oooooooooooT2...',
      '.....oooooooooo.....',
      '.......oooooo.......',
    ],
    // Level 2: 26x10 (wide natural tar seep basin, 2 glossy bubbles, sky sheen, rim stones & grass)
    [
      '.......tT....4....2.......',
      '....t.tToooooooo.24tT.....',
      '..tTT.ooaSaaaooootToT..2..',
      '..TooooaSSaaaaooooTo..24..',
      '..2oooooaaaaooooSaoootT...',
      '...ooooooaoooooaaooooo42..',
      '...toooooooooooooooooT2...',
      '....oooooooooooooooot.....',
      '......oooooooooooo2.......',
      '.........oooooo...........',
    ],
  ],
};
