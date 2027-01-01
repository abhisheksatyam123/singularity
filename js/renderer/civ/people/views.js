// Shared fallen boot, carry loads (SW side view), and impact burst sprites.
import { art } from './art.js';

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
