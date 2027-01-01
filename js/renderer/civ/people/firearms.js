// Gunpowder (Era 4: musketeer, grenadier) and Industrial (Era 5: rifleman) shoulder arms.
// All contact frames are frame 3 (matching RELEASE_AT_THREE in civUnitSprites.js).
import { art } from './art.js';
import { CHARACTERS, defineCharacter } from './character.js';
import { WIDE, DYING } from './clips.js';
import { guns } from './gunTable.js';

export const gunTurn = { SW: 0 };

export const gunFire = {
  tool: 'gun',
  turn: gunTurn,
  smear: false,
  feet: WIDE,
  frames: [
    { lean: 1, drop: 1, rh: [4, 5, 20], lh: 9, aim: [1, 0, 0.48] },
    { lean: 2, drop: 2, rh: [5, 4, 22], lh: 9, aim: [1, 0, 0.18] },
    { lean: 3, drop: 2, rh: [6, 4, 24], lh: 10, aim: [1, 0, 0.02] },
    { lean: -1, drop: 2, rh: [3, 4, 24], lh: 10, aim: [1, 0, 0.12], fire: 3 },
    { lean: -2, drop: 3, rh: [3, 5, 22], lh: 9, aim: [1, 0, 0.22], fire: 4 },
    { lean: 0, drop: 2, rh: [4, 6, 20], lh: 9, aim: [1, 0, 0.34], fire: 5 },
  ],
};

// A compact fall for the gunpowder and later soldiers: arms stay close to the body,
// the weapon lies beside the body on the ground.
export const GUN_FALL = {
  supine: {
    3: { hip: [-3, 26], spine: 52, legs: { near: [-58, 12], far: [-78, -8] }, arms: { near: [-30, -90], far: [35, -40] } },
    4: { hip: [-2, 27], spine: 88, legs: { near: [-112, -62], far: [-122, -98] }, arms: { near: [-150, 165], far: [135, 150] } },
    5: { hip: [-2, 28], spine: 90, legs: { near: [-116, -24], far: [-90, -94] }, arms: { near: [-68, 158], far: [135, 100] } },
  },
  prone: {
    3: { hip: [-3, 26], spine: 52, legs: { near: [-8, -72], far: [-22, -84] }, arms: { near: [55, 95], far: [95, 130] } },
    4: { hip: [-2, 27], spine: 86, legs: { near: [-72, -112], far: [-92, -128] }, arms: { near: [62, 100], far: [120, 95] } },
    5: { hip: [-2, 28], spine: 90, legs: { near: [-64, -112], far: [-92, -86] }, arms: { near: [58, 140], far: [138, 96] } },
  },
};

const coat = art(`
  uTTvwTTvwTt
  uTTTvwwvTTt
  uTTTTwwTTTt
  uTTTvyyvTTt
  uTTvwTTvwTt
  uTvwTTTTvwt
  ukkkkYYkkkt`);
const tails = art(`
  uTTTTTTTTtt
  uTTTTwTTTtt
  uTTTwwwTTtt
  uTTt...uTtt
  uTt.....utt`);

export const allViews = (rows) => ({ SW: rows });

export function defineGunSoldier(kind, weapon, hat, options = {}) {
  const base = CHARACTERS.get('hand_cannoneer');
  const cap = art(hat);
  const arm = { upper: { from: 0, to: 1, tones: 'uTt' }, fore: { from: 0, to: 0.88, tones: 'uTt' } };
  const hit = base.clips.hit;
  defineCharacter({
    ...base,
    kind,
    weapon: 'gun',
    size: options.size || { width: 144, height: 86 },
    heads: { SW: [...cap, ...base.heads.SW.slice(4)] },
    headTop: options.headTop ?? (cap.length + 6.5),
    headNeck: options.headNeck ?? [5.5, cap.length + 1],
    torso: options.torso || allViews(coat),
    kilt: options.kilt || allViews(tails),
    torsoTop: options.torsoTop ?? 0,
    build: { ...base.build, shoulders: 29, ...options.build },
    arms: options.arms || { left: arm, right: arm },
    legs: options.legs || { thigh: { from: 0, to: 1, tones: 'vNI' }, shin: { from: 0, to: 1, tones: 'Sqq' } },
    rest: options.rest || { rh: [4, 5, 20], lh: 8, aim: [0.86, 0.05, 0.65], sway: 0.3 },
    tools: options.tools || { gun: guns[weapon] },
    dropped: options.dropped || { grip: [-12, 39], angle: -90 },
    dying: options.dying || DYING.map((p, i) => (i === 1 ? { ...p, aim: [0.9, 0.45, 0.08] } : p)),
    layers: options.layers || [],
    shield: null,
    shieldOnBack: false,
    clips: {
      idle: { cycle: 'idle', ...(options.ready ? { views: options.ready } : {}) },
      walk: { cycle: 'walk', ...(options.ready ? { views: options.ready } : {}) },
      attack: options.attack || gunFire,
      hit: options.hit || { ...hit, tool: 'gun' },
    },
    carry: options.carry ?? { SW: [0, 0, 0] },
    lyingNeck: options.lyingNeck ?? 1.2,
    fallenLift: options.fallenLift ?? -2,
    fall: options.fall ?? GUN_FALL,
    lift: options.lift ?? [0, 0, 0, 0, 0, 2, 1, 3],
    bootPhases: options.bootPhases ?? ['heel', 'flat', 'flat', 'flat', 'flat', 'toe', 'toe', 'heel'],
    ...(options.extra || {}),
  });
}

// ---------------------------------------------------------------- Era 4: Musketeer
defineGunSoldier('musketeer', 'musket', `
  ....yyQQQQyy....
  ...yQQQQQQQQy...
  ..yQQSSSSSSQQy..
  .yQQSSQQQQSSQQy.
  QyQQQQTTTTQQQQyQ
  .QyQQQQQQQQQQyQ.
  ..qqqqqqqqqqqq..`, {
  build: { half: 6.7, shoulders: 27.2, idleFeet: 6.7, walkWider: 1.2 },
  rest: { rh: [5, 9, 23], lh: 8, aim: [0.55, 0.15, 0.82], sway: 0.18 },
  layers: [
    { on: 'waist', after: 'kilt', name: 'torso', top: -2, rows: { SW: art('\n    .wwhH.\n    wbbbhw\n    wbbybw\n    wbbbbw\n    .hhhw.\n    ..hh..') }, left: { SW: 5 } },
    { on: 'waist', after: 'kilt', name: 'torso', top: -1, rows: { SW: art('\n    .mhh.\n    mbhhm\n    mbyym\n    mbhhm\n    .mmh.\n    ..h..') }, left: { SW: -10 } },
  ],
});

// ---------------------------------------------------------------- Era 4: Grenadier
function grenade({ item, pose, canvas }) {
  const release = pose.plan?.release ?? 0;
  if (release > 2) return;
  const { grip, sin, cos } = item.at;
  const rows = ['...U.O', '..Oyy.', '...z..', '.NSSQ.', 'NISQQq', 'ISQQqq', '.Qqqq.'];
  const far = release === 2 ? 22 : 1;
  const drop = release === 2 ? 4 : 0;
  canvas.paint('weapon', canvas.cellsOf(
    Math.round(grip[0] + sin * far) - 3,
    Math.round(grip[1] - cos * far) - 5 + drop,
    rows,
  ));
}

const throwBall = {
  ...gunFire,
  tool: 'bomb',
  frames: [
    { lean: 0, rh: [5, 11, 20], lh: [3, -8, 20], aim: [0, 0, 1] },
    { lean: -2, twist: -34, rh: [-6, 11, 29], lh: [7, -7, 21], aim: [0, 0, 1] },
    { lean: -3, twist: -44, rh: [-7, 9, 35], lh: [10, -7, 24], aim: [0, 0, 1] },
    { lean: 4, twist: 30, rh: [15, 6, 30], lh: [2, -9, 20], aim: [1, 0, 0.48], release: 1 },
    { lean: 6, twist: 38, rh: [17, 5, 22], lh: [-3, -8, 18], aim: [1, 0, 0], release: 2 },
    { lean: 3, rh: [9, 6, 17], lh: [1, -8, 19], aim: [1, 0, 0], release: 3 },
  ],
};
const sling = [{ name: 'sling', hand: 'back', at: [-4, -8, -13], aim: [0.02, -0.28, 0.96] }];

defineGunSoldier('grenadier', 'musket', `
  ...uTTTTTTu...
  ..uTTTTTTTTu..
  .vuTTTTTTTTtv.
  .vuTTTTTTTTtv.
  .vuTTtTTtTTtv.
  .vuTTTTTTTTtv.
  .vuTTTTTTTTtv.
  .vuTTTTTTTTtv.
  ..qQQQQQQQQq..
  ..QQQQQQQQQQ..`, {
  build: { half: 6.9, shoulders: 29.2, idleFeet: 8.4, walkWider: 1.4 },
  layers: [
    { on: 'waist', after: 'kilt', name: 'torso', top: -2, rows: { SW: art('\n    .mmhh.\n    mbbbhm\n    mbbymm\n    mbbyym\n    mbbmmm\n    .hmmh.\n    ..hh..') }, left: { SW: 5 } },
  ],
  tools: { gun: guns.musket, bomb: { draw: grenade, head: 3, lyingRaise: 5 }, sling: guns.musket },
  rest: { rh: [4, 5, 20], lh: 8, aim: [0.86, 0.05, 0.65], sway: 0.3 },
  extra: {
    clips: {
      idle: { cycle: 'idle' },
      walk: { cycle: 'walk' },
      attack: { ...throwBall, also: sling },
      hit: { ...CHARACTERS.get('musketeer').clips.hit },
    },
  },
});

// ---------------------------------------------------------------- Era 5: Rifleman
const rifleCoat = art(`
  uTTkTTTkTTt
  uTTkTTTkTTt
  uTTkTTTkTTt
  uTTkTTTkTTt
  uTTkTTTkTTt
  ukkkYYYkkkt
  uTTTTTTTTtt`);
const rifleSkirt = art(`
  uTTTTTTTTtt
  uTTTtTtTTtt
  uTTt...tTtt
  qQQt...tQQq`);

defineGunSoldier('rifleman', 'rifle', `
  ....uTTu....
  ...uTTTTt...
  ..iNvvvvNi..
  .iNNvTTvNNi.
  .iNNNNNNNNi.
  ..iNvvvvNi..
  ..iNNNNNNi..
  ..IIIIIIII..
  ...qqqqqq...`, {
  build: { half: 6.0, shoulders: 27.6, idleFeet: 4.0, walkWider: 0.8 },
  rest: { rh: [4, 6, 20], lh: 8, aim: [0.95, 0.05, 0.45], sway: 0.2 },
  layers: [
    { on: 'chest', after: 'start', name: 'torso', top: -2, rows: { SW: art('\n    .iEEEEi.\n    iEEEEEEi\n    iEEtTTEi\n    iEEtTTEi\n    iEEEEEEi\n    ikYYYYki\n    iEEEEEEi\n    .iEEEEi.\n    ..iiii..') }, left: { SW: 3 } },
    { on: 'chest', after: 'torso', name: 'torso', top: -1, rows: {}, left: {}, over: ['torso'] },
  ],
  torso: allViews(rifleCoat),
  kilt: allViews(rifleSkirt),
  legs: { thigh: { from: 0, to: 1, tones: 'nII' }, shin: { from: 0, to: 1, tones: 'qQm' } },
  size: { width: 148, height: 86 },
});
