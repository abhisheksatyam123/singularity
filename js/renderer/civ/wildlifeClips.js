/**
 * Animation clips of every campaign animal: frame count per clip. Shared contract between the art modules
 * (which draw the frames) and civWildlife.js (which picks them). Data only.
 * Sprite key: `<kind>:<clip><frame>`, deer add `:0` / `:1` for antlers. `dead` is one still frame without a number.
 */
const CAT = { idle: 4, walk: 8, run: 8, stalk: 6, attack: 6, eat: 4, sit: 2, sleep: 2, pet: 2, death: 4 };
export const WILDLIFE_CLIPS = Object.freeze({
  lion: CAT, lioness: CAT, tiger: CAT, tigress: CAT,
  cub: { idle: 4, walk: 8, run: 8, play: 6, eat: 4, sit: 2, sleep: 2, pet: 2, death: 4 },
  deer: { idle: 4, graze: 4, walk: 8, run: 8, alert: 2, attack: 6, death: 4 },
  fawn: { idle: 4, graze: 4, walk: 8, run: 8, alert: 2, death: 4 },
  gazelle: { idle: 4, graze: 4, walk: 8, run: 8, alert: 2, death: 4 },
  boar: { idle: 4, graze: 4, walk: 8, run: 8, attack: 6, death: 4 },
  piglet: { idle: 4, graze: 4, walk: 8, run: 8, death: 4 },
  fox: { idle: 4, graze: 4, walk: 8, run: 8, stalk: 6, attack: 6, eat: 4, death: 4 },
  bear: { idle: 4, graze: 4, walk: 8, run: 8, attack: 6, death: 4 },
  rabbit: { idle: 4, graze: 4, walk: 8, run: 8, alert: 2, death: 4 },
  heron: { idle: 4, graze: 4, walk: 8, attack: 6, fly: 6, death: 4 },
  duck: { idle: 4, graze: 4, walk: 8, fly: 6, death: 4 },
  bird: { fly: 6, death: 4 },
  wolf: { idle: 4, walk: 8, run: 8, stalk: 6, attack: 6, eat: 4, death: 4 },
  dog: { idle: 4, walk: 8, run: 8, sit: 2, play: 6, death: 4 },
  sheep: { idle: 4, graze: 4, walk: 8, run: 8, alert: 2, death: 4 },
  horse: { idle: 4, graze: 4, walk: 8, run: 8, alert: 2, death: 4 },
  ox: { idle: 4, graze: 4, walk: 8, run: 8, attack: 6, death: 4 },
  mammoth: { idle: 4, graze: 4, walk: 8, run: 8, attack: 6, death: 4 },
  bison: { idle: 4, graze: 4, walk: 8, run: 8, attack: 6, death: 4 },
  fish: { idle: 4, swim: 6, jump: 6, death: 4 },
  crocodile: { idle: 4, walk: 8, run: 8, stalk: 6, attack: 6, death: 4 },
  vulture: { idle: 4, walk: 6, eat: 4, fly: 6, death: 4 },
  hyena: { idle: 4, walk: 8, run: 8, stalk: 6, attack: 6, eat: 4, death: 4 },
  snake: { idle: 4, slither: 6, attack: 6, death: 4 },
  monkey: { idle: 4, walk: 8, run: 8, climb: 4, steal: 4, death: 4 },
});
/** Kinds that also have a still `dead` frame. */
export const DEAD_KINDS = Object.freeze(Object.keys(WILDLIFE_CLIPS));
