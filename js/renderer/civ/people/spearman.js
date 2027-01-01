// The spearman: lean and quick, a head taller in the crowd than the villager.
// Bare chest, tied-up shaggy hair, short pelt with a long loincloth, bare legs.
// Team colour: hair tie, the strap across his chest and back, the loincloth.
// He is also the worked example of HOWTO.md.
import { art, recolour } from './art.js';
import { SQUAT, STANCE, PICKING_REACH } from './clips.js';
import { defineCharacter } from './character.js';

// ---------------------------------------------------------------- Heads

// Five rows of tied hair, then twelve of head. The tie is team colour.
const HEADS = {
  SW: art(`
    ......r.m..
    .....mrmmr.
    ....mrmmmh.
    ....rmmhh..
    ....uTTt...
    ...rmmmhh..
    ..mrrmmmhh.
    .mrrmmmmhhh
    mmrmmrmmhhh
    mmlmslmmmhh
    .lllllsmhhh
    .hhlhhsmhhh
    .ewlewbshhh
    .slwlssmhh.
    .slllssshh.
    ..smmssb...
    ..bssssb...`),
};

// ---------------------------------------------------------------- Torso

// Broad shoulders, narrow waist, a claw necklace; the strap runs from his left
const TORSO = {
  SW: art(`
    .....ssbb.....
    ..llssssbuTt..
    .llHsHssuTTtb.
    .lllwlssuTTtb.
    .llllluTTtsbb.
    .bslluTTtssbb.
    ..bbuTTtsbbb..
    ..luTTtllsbb..
    ..uTTtsllsb...
    ..TTtsllsbb...
    ..Ttsslssb....
    ..tssslssb....`),
};

// ---------------------------------------------------------------- Pelt and loincloth

const PELT = {
  SW: art(`
    ..dhhhhhhhdd.
    .rruTTtbrrmrm
    .rruTTtrrbrmm
    .rbuTTtrrrmrm
    .mruTTtmrrmmh
    .mmuTTtm.mrmh
    ...uTTt...m..
    ...uTTt......
    ...TTTt......
    ...Tt.t......`),
};

// ---------------------------------------------------------------- Bare feet

const NEAR_FEET = {
  flat: art(`
    ..lsb
    ..lsb
    ..lsb
    .llssb
    rmmmmm`),
  heel: art(`
    ..lsb
    ..lsb
    l.lsb
    rllssb
    .mmmmm`),
  toe: art(`
    ...lsb
    ...lsb
    ..llsb
    .llsb.
    rmmm..`),
  hang: art(`
    ..lsb
    ..lsb
    ..lsb
    ..lsb
    ..ls.
    ..m..`),
};
const FAR_FEET = recolour(NEAR_FEET, { l: 's', s: 'b', b: 'r' });
const FEET = {
  side: Object.fromEntries(Object.keys(NEAR_FEET).map((boot) => [boot, { near: NEAR_FEET[boot], far: FAR_FEET[boot] }])),
  view: {},
  lying: art(`
    .ls....
    .lss...
    rlsssss
    rmsssbb
    .mbbbbb`),
};

// ---------------------------------------------------------------- Spear

// Forty-six pixels from the butt to the tip of the leaf-shaped stone.
// along 0 is where he holds it when he carries it upright.
const BUTT = -22;
const NECK = 13.5;
const TIP = 24.5;
function spear(across, along, lit) {
  if (along > NECK && along <= TIP) {
    const t = along - NECK;
    const half = t < 3.2 ? 1.5 + t * 0.6 : 3.5 * ((TIP - along) / (TIP - NECK - 3.2)) ** 0.8;
    if (Math.abs(across) > half) return null;
    const shade = across * lit;
    if (Math.abs(across) > half - 0.9 && shade < 0) return 'w';
    return shade < 0.4 ? 'H' : 'G';
  }
  // Sinew that ties the stone into the split shaft.
  if (along > NECK - 3.4 && along <= NECK) return Math.abs(across) <= 1.6 ? 'k' : null;
  if (across > -1.05 && across < 0.95 && along >= BUTT && along <= NECK) return across < -0.2 ? 'b' : 'r';
  return null;
}

// ---------------------------------------------------------------- Clips

// In a thrust the right hand leads and the left pushes from behind.
// slide: the hand has moved towards the butt, so more of the spear reaches ahead.
const LUNGE = [[9, 6], [-9, -6.5]];
const THRUST = { slide: -6, lh: -11 };

// While he gathers, the spear is slung across his back.
const SLUNG = [{ name: 'spear', hand: 'back', at: [-4, 0, -3], aim: [-0.6, 0.45, 0.75], slide: -1 }];

// Hand on the upright spear, with its butt on the ground.
const PLANTED = [6, 11, 22.2];

defineCharacter({
  kind: 'spearman',
  size: { width: 112, height: 72 },
  bones: { thigh: 9.6, shin: 9.4, upper: 7.4, fore: 6.9 },
  build: {
    half: 6.8, shoulders: 30.8, belt: 23.6, hip: 20.2, idleHip: 20.8, spine: 11.5, idleFeet: 4,
    thigh: [2.5, 1.7], shin: [1.75, 1.3], upper: [2.3, 1.6], fore: [1.8, 1.35],
  },
  heads: HEADS,
  headTop: 17.5,
  headNeck: [5, 16],
  torso: TORSO,
  kilt: PELT,
  boots: FEET,
  legs: { shin: { from: 0.5, to: 0.82, tones: 'HGg' } },
  arms: {
    left: { fore: { from: 0.42, to: 0.78, tones: 'gkk' } },
    right: { fore: { from: 0.42, to: 0.78, tones: 'gkk' } },
  },
  weapon: 'spear',
  tools: { spear: { shape: spear, head: 19, reach: 46 } },
  rest: { rh: PLANTED, aim: [0, 0, 1], sway: 0, lh: [1, -9.2, 17.6], walkLeft: [-9, 17.6], walkSlide: -5 },
  dropped: { grip: [-14, 39.5] },
  fallenLift: 1,
  clips: {
    // The spear stands on the ground while he breathes, so his hand does not move with him.
    idle: { cycle: 'idle', frames: [{ rh: PLANTED }, { rh: PLANTED }, { rh: PLANTED, lh: [2.4, -9.5, 17.9] }, { rh: PLANTED }] },
    walk: { cycle: 'walk' },
    // Two-handed thrust at chest height. The weight goes from the rear foot to the front one.
    attack: {
      tool: 'spear', effect: 'spark', smear: 'streak', streak: { near: 9, far: 16, apart: 3.4 }, feet: LUNGE,
      turn: { SW: 0 },
      frames: [
        { ...THRUST, drop: 2, rh: [8, 6, 25], aim: [1, 0, 0.1] }, // ready
        { ...THRUST, drop: 3, lean: -3, hip: -2, twist: -15, rh: [3, 7, 25], aim: [1, 0, 0.06] }, // drawn back
        { ...THRUST, drop: 4, lean: -4, hip: -3, twist: -30, rh: [0, 8, 27], aim: [1, 0, -0.06] }, // coiled
        { ...THRUST, drop: 4, lean: 4, hip: 3, twist: 20, rh: [14, 5, 25.5], aim: [1, 0, 0] }, // thrust
        { ...THRUST, drop: 5, lean: 8, hip: 5, twist: 30, rh: [18, 4, 24.5], aim: [1, 0, 0] }, // full reach
        { ...THRUST, drop: 3, lean: 2, hip: 1, twist: 5, rh: [11, 6, 24], aim: [1, 0, 0.05] }, // back to guard
      ],
    },
    // Crouched over a berry bush; the hands take turns.
    gather: {
      feet: SQUAT, reach: PICKING_REACH, also: SLUNG,
      frames: [
        { drop: 10, lean: 6, hip: -1, rh: [13, 5, 8], lh: [12, -5, 9] },
        { drop: 11, lean: 7, hip: -1, twist: 15, rh: [15, 4, 5], lh: [9, -5, 12] },
        { drop: 10, lean: 6, hip: -1, twist: 5, rh: [11, 4, 10], lh: [12, -4, 7] },
        { drop: 10, lean: 5, hip: -1, twist: -5, rh: [7, 3, 15], lh: [13, -4, 6] },
        { drop: 11, lean: 7, hip: -1, twist: -15, rh: [9, 5, 12], lh: [15, -4, 5] },
        { drop: 10, lean: 6, hip: -1, twist: -5, rh: [12, 5, 7], lh: [11, -4, 10] },
      ],
    },
    hit: {
      tool: 'spear', recoil: true, feet: STANCE,
      frames: [
        { drop: 2, lean: -5, hip: -2, twist: 15, head: -2, rh: [5, 12, 25], aim: [0.35, 0.3, 0.9], lh: [2, -9, 22] },
        { drop: 5, lean: -2, hip: -2, twist: 5, head: 1, rh: [8, 10, 22], aim: [0.2, 0.15, 1], lh: [5, -2, 21] },
      ],
    },
  },
});
