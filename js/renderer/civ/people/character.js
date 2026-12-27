// The list of characters, and what a character file may say. HOWTO.md explains it.
import { INK, FIST, SMALL_FIST, BOOTS, ANKLES } from './art.js';
import { VIEW_BOOTS, FALLEN_BOOT } from './views.js';
import { THIGH, SHIN, UPPER_ARM, FOREARM, canvasSize } from './geometry.js';
import { DYING, DROPPED, SWING } from './clips.js';

export const CHARACTERS = new Map();

const widest = (rows) => Math.max(...rows.map((row) => row.length));

const BUILD = {
  belt: 22, // height of the belt; the torso art ends there
  hip: 18.7, // height of the hip joints in action
  idleHip: 19.2, // and at rest, with straighter legs
  hips: 3, // half the distance between the hip joints
  spine: 11, // from belt to shoulders; sets how far a lean lowers them
  stance: 1, // scales the sideways distance of the feet in actions
  idleFeet: 5, // half the distance of the feet at rest
  walkWider: 0, // extra pixels per foot while walking, or a value per view
  armClear: 3.6, // no contour this close to a shoulder
  lyingHalf: 6, // half the shoulder width of the lying body
  heavy: false, // a wider crescent behind the weapon
};

// How many frames a clip has.
const CYCLES = { idle: 4, walk: 8, haul: 8 };
const countOf = (action) => action.count ?? action.frames?.length ?? CYCLES[action.cycle];

export function defineCharacter(given) {
  if (CHARACTERS.has(given.kind)) throw new Error(given.kind + ' is defined twice');
  const character = {
    ...given,
    size: canvasSize(given.size?.width, given.size?.height),
    palette: { ...INK, ...given.palette },
    bones: { thigh: THIGH, shin: SHIN, upper: UPPER_ARM, fore: FOREARM, ...given.bones },
    build: { ...BUILD, ...given.build },
    headTop: given.headTop ?? 11.5,
    headNeck: given.headNeck ?? [4.5, 10],
    lyingNeck: given.lyingNeck ?? 2,
    headLeft: given.headLeft ?? { S: -5, SW: -6, W: -7, NW: -6, N: -5 },
    torsoLeft: given.torsoLeft ?? { S: -7, SW: -7, W: -5, NW: -6, N: -7 },
    torsoTop: given.torsoTop ?? 0,
    neckline: given.neckline ?? 3.5,
    lyingTorsoAnchor: given.lyingTorsoAnchor ?? ((rows) => [widest(rows) / 2 - 0.5, rows.length - 0.5]),
    kiltLeft: given.kiltLeft ?? { S: -6, SW: -7, W: -6, NW: -6, N: -6 },
    skin: { lit: 'lsb', shaded: 'sbr', ...given.skin },
    arms: given.arms ?? {},
    lyingArms: given.lyingArms ?? given.arms ?? {},
    legs: given.legs ?? {},
    fists: { hold: FIST, holdAt: [2, 1.5], free: SMALL_FIST, past: 1.2, contour: 'o', ...given.fists },
    boots: {
      side: BOOTS, view: VIEW_BOOTS, lying: FALLEN_BOOT, left: -4, lyingAnchor: [4.5, 3], ...given.boots,
      ankles: { ...ANKLES, lift: [-0.5, -4], ...given.boots?.ankles },
    },
    layers: given.layers ?? [],
    draw: given.draw ?? {},
    lay: given.lay ?? {},
    tools: given.tools ?? {},
    carry: given.carry ?? {},
    swing: given.swing ?? SWING,
    walkBob: given.walkBob ?? [1, 1, 0, 0],
    dying: given.dying ?? DYING,
    dropped: { ...DROPPED, ...given.dropped },
    fallenLift: given.fallenLift ?? 0,
    sideClips: given.sideClips ?? [],
  };
  character.clips = { ...given.clips, death: { count: 6, ...given.clips.death }, dead: { count: 1 } };
  character.counts = Object.fromEntries(Object.entries(character.clips).map(([clip, action]) => [clip, countOf(action)]));
  CHARACTERS.set(given.kind, character);
}
