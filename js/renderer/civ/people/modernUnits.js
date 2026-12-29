// Modern & Information (Era 6: sniper, machine_gunner, anti_tank_squad, commando, flamethrower)
// and AI & Singularity (Era 7: rail_sniper) foot units.
// All contact frames are frame 3 (matching RELEASE_AT_THREE in civUnitSprites.js).
// Zero fixed bright red (f/F/c). All custom palette colours come verbatim from sharedColours().
import { art } from './art.js';
import { allViews, defineGunSoldier, gunFire, gunReady } from './firearms.js';

// Local cyan/plasma ramp strictly from sharedColours() (scoped to Era 7 unit palette only!).
const CYAN_PALETTE = {
  x: '#96d6c0', // bright plasma teal
  X: '#48a596', // mid cyan/teal
  Z: '#24706a', // deep teal
  W: '#a9d3f0', // pale icy blue highlight
  A: '#17403f', // dark energy housing
};

// ---------------------------------------------------------------- Era 6: Sniper
// Bush hood, ragged ghillie mantle and trailing fringe, long thin scoped rifle.
const sniperTorso = art(`
  EuuTTETTTETTuE
  ETTuTTTuTTTEE.
  uTTKTTTKTtuEE.
  ETTuTTTuTTE.E.
  uTTkTTTkTTuE..
  EkkYYYYYkkEE..
  .uTTETTTETTu..`);
const sniperSkirt = art(`
  uTTETTTETTu
  ETTuTTTuTTE
  uTT.tTt.TTu
  E.E.ttt.E.E`);
const sniperPack = allViews(art(`
  .uTTTEE.
  .ETTTTE.
  .kTTTEk.
  .EETTE..`));
const sniperMantle = allViews(art(`
    ..EKE.EEEEEEE.EKE..\n    .TTEEEEEEEEEEEEETT.\n    EEEEEEEEEEEEEEEEEEE\n    EEETEEEEEEEEETEEEEE\n    .EEEEEEEEEEEEEEEEE.\n    ..EKE.EEEEEEE.EKE..`));
const sniperFringe = allViews(art(`
    T.T.T.T.T.T.T.T\n    .T..T..T..T..T.\n    ..T...T...T....`));

defineGunSoldier('sniper', 'telescopic_rifle', `
  ...EKEuTTuEKE...
  .EEuuTTETTTuEE..
  EEEuTTTTTTTuEEE.
  .EEuTTTTTTTuEE..
  ...qEKKKKEq.....
  ...qqqqqqq......`, {
  build: { half: 6.3, shoulders: 25.3, idleFeet: 7.6, walkWider: 1.2 },
  torso: allViews(sniperTorso),
  kilt: allViews(sniperSkirt),
  arms: {
    left: { upper: { from: 0, to: 1, tones: 'uTt' }, fore: { from: 0, to: 0.9, tones: 'KEb' } },
    right: { upper: { from: 0, to: 1, tones: 'uTt' }, fore: { from: 0, to: 0.9, tones: 'KEb' } },
  },
  legs: { thigh: { from: 0, to: 1, tones: 'EEM' }, shin: { from: 0, to: 1, tones: 'qQm' } },
  layers: [
    { on: 'chest', after: 'start', name: 'pack', rows: { S: sniperPack.S, SW: sniperPack.SW, W: sniperPack.W }, left: { S: -3, SW: 2, W: 3 }, top: 1 },
    { on: 'chest', after: 'torso', name: 'torso', rows: allViews(sniperMantle.S), left: { S: -9, SW: -9, W: -8, NW: -9, N: -9 }, top: 0, over: ['torso'] },
    { on: 'waist', after: 'kilt', name: 'torso', rows: allViews(sniperFringe.S), left: { S: -7, SW: -7, W: -7, NW: -7, N: -7 }, top: -3 },
  ],
  rest: { rh: [4, 7, 22], lh: 8, aim: [0.9, 0.04, 0.42], sway: 0.18, drop: 1.2 },
  attack: {
    ...gunFire,
    frames: [
      { lean: 1, drop: 3, rh: [4, 6, 23], lh: 8, aim: [1, 0, 0.24] },
      { lean: 1, drop: 3, rh: [5, 6, 24], lh: 8, aim: [1, 0, 0.1] },
      { lean: 1, drop: 3, rh: [5, 6, 24], lh: 9, aim: [1, 0, 0.02] },
      { lean: -2, drop: 4, rh: [3, 6, 24], lh: 9, aim: [1, 0, 0.08], fire: 3 },
      { lean: -2, drop: 4, rh: [3, 6, 23], lh: 8, aim: [1, 0, 0.2], fire: 4 },
      { lean: 0, drop: 3, rh: [4, 7, 22], lh: 8, aim: [1, 0, 0.3], fire: 5 },
    ],
  },
  size: { width: 164, height: 88 },
});

// ---------------------------------------------------------------- Era 6: Machine Gunner
// Big round steel helmet, flak pads, ammo drum on the hip, wide stance, heavy MG.
const mgTorso = art(`
  .uTTTyYTTu.
  uTTTyyYTTTt
  uTTTyYTTTTt
  uTTyyYTTTTt
  uTTyYTTTTTt
  ukkkYYYkkkt
  uTTTTTTTTtt`);
const mgSkirt = art(`
  uTTTTTTTTtt
  uTTITTTITtt
  qQQt...tQQq
  qQQ.....QQq`);
const mgPad = art(`
  EEv.............vEE
  EEE.............EEE
  .EE.............EE.`);
const mgDrum = art(`
  .yyyy.
  yYYYYy
  yYTTYy
  yYYYYy
  yYyYyy
  yYYYYy
  .yYYy.
  ..yy..`);

defineGunSoldier('machine_gunner', 'heavy_mg', `
  ...iiEEEEEii...
  ..iEEEEEEEEEi..
  .iEEEEEEEEEEEi.
  .uTTTTTTTTTTTu.
  .IEEEEEEEEEEEI.
  .IEEEEEEEEEEEI.
  ..qQQQQQQQQQq..`, {
  build: { half: 7.8, shoulders: 30.5, idleFeet: 9.4, walkWider: 1.6, armClear: 4.5, lyingHalf: 7.6, heavy: true,
    thigh: [3.1, 2.3], shin: [2.3, 1.8], upper: [3.0, 2.3], fore: [2.4, 1.85] },
  torso: allViews(mgTorso),
  kilt: allViews(mgSkirt),
  legs: { thigh: { from: 0, to: 1, tones: 'KEb' }, shin: { from: 0, to: 1, tones: 'qQm' } },
  layers: [
    { on: 'chest', after: 'torso', name: 'torso', rows: allViews(mgPad), left: { S: -8, SW: -8, W: -8, NW: -8, N: -8 }, top: 0, over: ['torso'] },
    { on: 'waist', after: 'kilt', name: 'torso', rows: { S: mgDrum, SW: mgDrum, W: mgDrum }, left: { S: -11, SW: -10, W: -10 }, top: -3 },
  ],
  rest: { rh: [4, 8.5, 20], lh: 7, aim: [0.92, 0.08, 0.28], sway: 0.2 },
  attack: {
    ...gunFire,
    frames: [
      { lean: 1, drop: 2, rh: [4, 8, 19], lh: 8, aim: [1, 0, 0.25] },
      { lean: 2, drop: 3, rh: [5, 7, 20], lh: 8, aim: [1, 0, 0.08] },
      { lean: 3, drop: 3, rh: [6, 7, 20.5], lh: 9, aim: [1, 0, 0.02] },
      { lean: -1, drop: 3, rh: [3, 7, 20.5], lh: 9, aim: [1, 0, 0.1], fire: 3 },
      { lean: -1, drop: 3, rh: [3, 7, 20], lh: 9, aim: [1, 0, 0.08], fire: 4 },
      { lean: 0, drop: 2, rh: [4, 8, 19], lh: 8, aim: [1, 0, 0.22], fire: 5 },
    ],
  },
  size: { width: 176, height: 90 },
});

// ---------------------------------------------------------------- Era 6: Anti-Tank Squad
// Helmeted operator with dark goggles, rig and spare rocket tubes; shoulder-mounted launcher.
const atTorso = art(`
  uTTkTTTkTTt
  uTTkTTTkTTt
  uTTkTTTkTTt
  uTTkYYTkTTt
  uTTkTTTkTTt
  ukkkYYYkkkt
  uTTTTTTTTtt`);
const atPackBack = art(`
  .iiiiii.
  iEEiEEi.
  iEtytEi.
  iEEiEEi.
  iEEiEEi.
  iEqQqEi.
  .iiiii..`);
const atPackSide = art(`
  .iEEEi.
  iEtyEi.
  iEEiEi.
  iEEiEi.
  iEqQEi.
  .iiii..`);

defineGunSoldier('anti_tank_squad', 'at_launcher', `
  ...iEEEEEEi...
  ..iEEEEEEEEi..
  ..uTTTTTTTTu..
  .iEqQqQqQqQEI.
  .iEEEEEEEEEEI.
  .iEEEEEEEEEEI.
  ..qqqqqqqqqq..`, {
  build: { half: 6.7, shoulders: 28.2, idleFeet: 7.2, walkWider: 1.2 },
  torso: allViews(atTorso),
  kilt: allViews(mgSkirt),
  legs: { thigh: { from: 0, to: 1, tones: 'KEb' }, shin: { from: 0, to: 1, tones: 'qQm' } },
  layers: [
    { on: 'chest', after: 'start', name: 'spare', rows: { S: atPackBack, SW: atPackSide, W: atPackSide }, left: { S: -4, SW: 3, W: 3 }, top: 1 },
    { on: 'chest', after: 'torso', name: 'spare', rows: { NW: atPackBack, N: atPackBack }, left: { NW: -4, N: -4 }, top: 1, over: ['torso'] },
  ],
  // Carried high right on the shoulder, both hands on the tube.
  rest: { rh: [4, 8, 22], lh: 7, aim: [0.92, 0.05, 0.3], sway: 0.2 },
  ready: {
    S: { ...gunReady.S, rh: [4, 8, 23], lh: 7 },
    NW: { rh: [-3, 5, 23], lh: 8, aim: [0.94, 0.22, 0.12] },
    N: { rh: [-3, 5, 23], lh: 8, aim: [0.9, 0.32, 0.16] },
  },
  attack: {
    ...gunFire,
    frames: [
      { lean: 1, drop: 2, rh: [4, 7, 24], lh: 7, aim: [1, 0, 0.22] },
      { lean: 2, drop: 2, rh: [5, 6.5, 25], lh: 8, aim: [1, 0, 0.08] },
      { lean: 2, drop: 2, rh: [6, 6.5, 25.5], lh: 8, aim: [1, 0, 0.02] },
      { lean: -2, drop: 3, rh: [3, 6.5, 25.5], lh: 8, aim: [1, 0, 0.1], fire: 3 },
      { lean: -2, drop: 3, rh: [3, 7, 24], lh: 8, aim: [1, 0, 0.18], fire: 4 },
      { lean: 0, drop: 2, rh: [4, 8, 23], lh: 7, aim: [1, 0, 0.28], fire: 5 },
    ],
  },
  size: { width: 164, height: 90 },
});

// ---------------------------------------------------------------- Era 6: Commando
// Small tilted beret (no brim), compact pack, short suppressed carbine, lean narrow stance.
const cmdTorso = art(`
  uTTqTTTqTTt
  qTTqTTTqTTq
  qTTqTTTqTTq
  uTTqTTTqTTt
  qTTqTTTqTTq
  ukkkYYYkkkt
  qQQTTTTTQQq`);
const cmdSkirt = art(`
  qQQTTTTTQQq
  qQQtTTTtQQq
  qQQ.tTt.QQq
  qQ..qqq..Qq`);
const cmdPackFront = art(`
  ......I..
  ......i..
  .iiiiiii.
  iEEEEEEEi
  iEtttttEi
  iEtTTTtEi
  iEEEEEEEi
  ikYYYkEi.
  .iEEEEEi.`);
const cmdPackSide = art(`
  ...I...
  ...i...
  .iEEEi.
  iEEEEEi
  iEtTEi.
  iEtTEi.
  iEEEEEi
  ikYYki.
  .iEEi..`);

defineGunSoldier('commando', 'carbine', `
  ...uuTTTt...
  ..uuuTTTTt..
  .uTTuTTTTtt.
  .tTTyTTTTtt.
  ..qqqqQQqq..`, {
  build: { half: 6.2, shoulders: 27.6, idleFeet: 5.0, walkWider: 0.9, armClear: 3.6 },
  headTop: 12.0,
  headNeck: [5.5, 7.5],
  torso: allViews(cmdTorso),
  kilt: allViews(cmdSkirt),
  arms: {
    left: { upper: { from: 0, to: 1, tones: 'uTt' }, fore: { from: 0, to: 0.9, tones: 'qQm' } },
    right: { upper: { from: 0, to: 1, tones: 'uTt' }, fore: { from: 0, to: 0.9, tones: 'qQm' } },
  },
  legs: { thigh: { from: 0, to: 1, tones: 'Mqq' }, shin: { from: 0, to: 1, tones: 'qQm' } },
  layers: [
    { on: 'chest', after: 'start', name: 'torso', rows: { S: cmdPackFront, SW: cmdPackSide, W: cmdPackSide }, left: { S: -5, SW: 2, W: 3 }, top: -2 },
    { on: 'chest', after: 'torso', name: 'torso', rows: { NW: cmdPackFront, N: cmdPackFront }, left: { NW: -5, N: -5 }, top: -2, over: ['torso'] },
  ],
  rest: { rh: [7, 6, 21.5], lh: 7, aim: [0.95, 0.08, 0.28], sway: 0.2 },
  ready: {
    S: { rh: [6, 7, 21], lh: 7, aim: [0.46, 0.78, 0.42] },
    NW: { rh: [4, 6.5, 22], lh: 7, aim: [0.94, 0.22, 0.14] },
    N: { rh: [4, 8.5, 21], lh: 7, aim: [0.9, 0.3, 0.24] },
  },
  attack: {
    ...gunFire,
    frames: [
      { lean: 2, drop: 3, rh: [6, 6, 20], lh: 7, aim: [1, 0, 0.36] },
      { lean: 3, drop: 3, rh: [7, 5, 21], lh: 7, aim: [1, 0, 0.14] },
      { lean: 4, drop: 4, rh: [8, 5, 22], lh: 8, aim: [1, 0, 0.02] },
      { lean: 0, drop: 4, rh: [5, 5, 22], lh: 8, aim: [1, 0, 0.08], fire: 3, views: { N: { rh: [1, 9, 21], lh: 8, aim: [0.8, 0.35, 0.34] } } },
      { lean: 0, drop: 4, rh: [5, 5, 21], lh: 8, aim: [1, 0, 0.16], fire: 4, views: { N: { rh: [1, 9, 21], lh: 8, aim: [0.8, 0.35, 0.34] } } },
      { lean: 1, drop: 3, rh: [6, 6, 20], lh: 7, aim: [1, 0, 0.28], fire: 5 },
    ],
  },
  size: { width: 156, height: 88 },
});

// ---------------------------------------------------------------- Era 6: Flamethrower
// Round gas-mask hood, bulky twin fuel tanks on the back, insulated coat, nozzle lance + hose.
const flameTanks = {
  S: art(`
    .yY.........Yy.
    .Yz.........zY.
    .Yz...yyy...zY.
    .Yz..yYYYy..zY.
    .yY.........Yy.
    .II.........II.`),
  SW: art(`
    ..yY.....Yy..
    ..Yz.....zY..
    ..Yz.yyy.zY..
    ..YzyYYYyzY..
    ..yY.....Yy..
    ..II.....II..`),
  W: art(`
    ..yY.....Yy..
    ..Yz.....zY..
    ..Yz.yyy.zY..
    ..YzyYYYyzY..
    ..yY.....Yy..
    ..II.....II..`),
  NW: art(`
    .yYY.YYYY.YYy.
    .Yzz.Yzyz.zYY.
    .Yzz.Yzyz.zYY.
    .III.TTTT.III.
    .yYY.YYYY.YYy.
    .Yzz.Yzyz.zYY.
    .III.IIII.III.`),
  N: art(`
    .yYY.YYYY.YYy.
    .Yzz.Yzyz.zYY.
    .Yzz.Yzyz.zYY.
    .III.IIII.III.
    .yYY.YYYY.YYy.
    .Yzz.Yzyz.zYY.
    .III.IIII.III.`),
};
const flameTorso = art(`
  uTTqTTTqTTt
  uTTqTTTqTTt
  uTTkTTTkTTt
  uTTqTTTqTTt
  uTTqTTTqTTt
  ukkqYYYqkkt
  uTTTTTTTTtt`);

defineGunSoldier('flamethrower', 'flame_lance', `
  ...iNNNNNi...
  ..iNNNNNNNi..
  .iIqVVVVqIi..
  .iIqVVVVqIi..
  .iINNNNNNIi..
  ..iINNNNIi...
  ...qqqqqq...`, {
  build: { half: 7.0, shoulders: 29.2, idleFeet: 6.8, walkWider: 1.2, armClear: 4.1, lyingHalf: 6.8, heavy: true,
    thigh: [3.0, 2.2], shin: [2.3, 1.75], upper: [2.9, 2.2], fore: [2.3, 1.8] },
  torso: allViews(flameTorso),
  kilt: allViews(mgSkirt),
  legs: { thigh: { from: 0, to: 1, tones: 'Iin' }, shin: { from: 0, to: 1, tones: 'qQm' } },
  layers: [
    { on: 'chest', after: 'start', name: 'tanks', rows: { S: flameTanks.S, SW: flameTanks.SW, W: flameTanks.W }, left: { S: -8, SW: 3, W: 4 }, top: 1 },
    { on: 'chest', after: 'torso', name: 'tanks', rows: { NW: flameTanks.NW, N: flameTanks.N }, left: { NW: -8, N: -8 }, top: 0, over: ['torso'] },
  ],
  rest: { rh: [4, 7, 20], lh: 8, aim: [0.95, 0.06, 0.28], sway: 0.2 },
  extra: {
    draw: {
      afterArms({ canvas, pose, dir, character }) {
        const item = pose.held[0];
        if (!item?.at) return;
        const [gx, gy] = item.at.grip;
        const tankX = [9, 9, 10, -7, -7][ ['S', 'SW', 'W', 'NW', 'N'].indexOf(dir) ];
        const tx = pose.chest[0] + tankX, ty = pose.chest[1] + 2;
        const cells = [];
        const steps = Math.max(10, Math.round(Math.hypot(gx - tx, gy - ty) * 2));
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const sag = Math.sin(t * Math.PI) * 6;
          const x = Math.round(tx + (gx - tx) * t);
          const y = Math.round(ty + (gy - ty) * t + sag);
          for (const [dx, dy, col] of [[0, 0, 'G'], [1, 0, 'H'], [0, 1, 'G'], [1, 1, 'I']]) cells.push([x + dx, y + dy, col]);
        }
        canvas.paint('hose', cells, { over: ['torso', 'arm', 'weapon', 'kilt', 'head', 'leg', 'tanks'] });
      },
    },
  },
  attack: {
    ...gunFire,
    frames: [
      { lean: 1, drop: 2, rh: [4, 6.5, 20], lh: 8, aim: [1, 0, 0.2] },
      { lean: 2, drop: 2, rh: [5, 6, 21], lh: 8, aim: [1, 0, 0.06] },
      { lean: 2, drop: 2, rh: [6, 6, 21.5], lh: 9, aim: [1, 0, 0.02] },
      { lean: -1, drop: 3, rh: [4, 6, 21.5], lh: 9, aim: [1, 0, 0.08], fire: 3 },
      { lean: -1, drop: 3, rh: [4, 6, 21], lh: 9, aim: [1, 0, 0.12], fire: 4 },
      { lean: 0, drop: 2, rh: [4, 7, 20], lh: 8, aim: [1, 0, 0.24], fire: 5 },
    ],
  },
  size: { width: 176, height: 92 },
});

// ---------------------------------------------------------------- Era 7: Rail Sniper
// Sleek angular white/navy exo-suit, tall sealed visor helm, big pauldrons and back fins,
// glowing cyan spine core, massive boxy twin-rail rifle.
const railHeadFront = art(`
  ....yyMMMMyy....
  ...yyMMNNMMyy...
  ..MMNNNNNNNNMM..
  .MMNNNNNNNNNNMM.
  .MNvvvvvvvvvvNM.
  .MNNVVVVVVVVNNM.
  .MMNNNNNNNNNNMM.
  ..MMiNNNNNNiMM..
  ...MMiiiiiiMM...`);
const railHeadBack = art(`
  ....yyMMMMyy....
  ...yyMMNNMMyy...
  ..MMNNNNNNNNMM..
  .MMNNNNNNNNNNMM.
  .MMNNNNNNNNNNMM.
  .MMNNNNNNNNNNMM.
  .MMNNNNNNNNNNMM.
  ..MMiNNNNNNiMM..
  ...MMiiiiiiMM...`);
const railTorso = art(`
  uTTvVxxVvTt
  uTTvVXXVvTt
  uTTvVxxVvTt
  uTTvZZZZvTt
  uTTqTTTTqTt
  ukkkXxxXkkt
  uTTTTTTTTtt`);
const railSkirt = art(`
  uTTTTTTTTtt
  TTTvTTTvTTt
  qMM.tTt.MMq
  qM..ZZZ..Mq`);
const railPad = art(`
  NNv...............vNN
  NNM...............MNN
  MNN...............NNM
  .TT...............TT.`);
const railFin = art(`
  MM.............MM
  MM.............MM
  MMv...........vMM
  MMv...........vMM
  .TT...........TT.
  .tt...........tt.`);
const railFinSide = art(`
  MM.
  MMv
  MMv
  MMv
  .TT
  .tt`);
const spineCore = {
  S: art(`
    .AxA.
    .XWX.
    .AxA.`),
  SW: art(`
    .AxA.
    .XWX.
    .AxA.`),
  W: art(`
    .AxA.
    .XWX.
    .AxA.`),
  NW: art(`
    .uTTu.
    .AXWA.
    .ZxxZ.
    .AXWA.
    .tTTt.`),
  N: art(`
    .uTTu.
    .AXWA.
    .ZxxZ.
    .AXWA.
    .tTTt.`),
};

defineGunSoldier('rail_sniper', 'railgun', `
  ....yyMMMMyy....`, {
  build: { half: 7.6, shoulders: 31.0, idleFeet: 8.0, walkWider: 1.4, armClear: 4.4, lyingHalf: 7.4, heavy: true,
    thigh: [3.2, 2.3], shin: [2.35, 1.85], upper: [3.1, 2.3], fore: [2.5, 1.9] },
  extra: {
    palette: CYAN_PALETTE,
    heads: {
      S: railHeadFront,
      SW: railHeadFront,
      W: railHeadFront,
      NW: railHeadBack,
      N: railHeadBack,
    },
    headTop: 8.5,
    headNeck: [6.0, 8.0],
    layers: [
      { on: 'chest', after: 'start', name: 'core', rows: { S: spineCore.S, SW: spineCore.SW, W: spineCore.W }, left: { S: -2, SW: 3, W: 3 }, top: 1 },
      { on: 'chest', after: 'start', name: 'torso', rows: { S: railFin, SW: railFinSide, W: railFinSide }, left: { S: -7, SW: 3, W: 2 }, top: -3 },
      { on: 'chest', after: 'torso', name: 'torso', rows: { NW: railFin, N: railFin }, left: { NW: -7, N: -7 }, top: -3, over: ['torso'] },
      { on: 'chest', after: 'torso', name: 'core', rows: { NW: spineCore.NW, N: spineCore.N }, left: { NW: -3, N: -3 }, top: 0, over: ['torso'] },
      { on: 'chest', after: 'torso', name: 'torso', rows: allViews(railPad), left: { S: -9, SW: -9, W: -8, NW: -9, N: -9 }, top: -1, over: ['torso'] },
    ],
  },
  torso: allViews(railTorso),
  kilt: allViews(railSkirt),
  arms: {
    left: { upper: { from: 0, to: 1, tones: 'uTt' }, fore: { from: 0.45, to: 0.95, tones: 'xXZ' } },
    right: { upper: { from: 0, to: 1, tones: 'uTt' }, fore: { from: 0.45, to: 0.95, tones: 'xXZ' } },
  },
  legs: { thigh: { from: 0, to: 0.85, tones: 'Mqq' }, shin: { from: 0.15, to: 1.0, tones: 'vNI' } },
  rest: { rh: [4, 8, 22], lh: 8, aim: [0.93, 0.03, 0.3], sway: 0.15 },
  attack: {
    ...gunFire,
    frames: [
      { lean: 1, drop: 2, rh: [4, 7, 23], lh: 8, aim: [1, 0, 0.22] },
      { lean: 1, drop: 2, rh: [5, 7, 24], lh: 8, aim: [1, 0, 0.08] },
      { lean: 1, drop: 2, rh: [5, 7, 24], lh: 9, aim: [1, 0, 0.02] },
      { lean: -2, drop: 3, rh: [3, 7, 24], lh: 9, aim: [1, 0, 0.08], fire: 3 },
      { lean: -2, drop: 3, rh: [3, 7, 23], lh: 8, aim: [1, 0, 0.2], fire: 4 },
      { lean: 0, drop: 2, rh: [4, 8, 22], lh: 8, aim: [1, 0, 0.3], fire: 5 },
    ],
  },
  size: { width: 186, height: 94 },
});
