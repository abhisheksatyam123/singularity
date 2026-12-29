// Era 4 (Gunpowder), Era 5 (Industrial), Era 6 (Modern) and Era 7 (AI/Singularity)
// costume overlays for returning foot units (villager, scholar, general, spy, iron_smith, monk
// and older soldiers). Every colour hex comes verbatim from sharedColours().
// Zero fixed bright red (f/F/c). Characters used are limited to the shared keys (no x/X/Z/W/A).
import { art, recolour } from './art.js';
import { ERA_DIRS } from './eraPalette.js';

const dirMap = (front, back = front) => ({ S: front, SW: front, W: front, NW: back, N: back });

function lateLayer(on, rows, top, left) {
  const mapped = typeof rows === 'object' && !Array.isArray(rows)
    ? rows
    : Object.fromEntries(ERA_DIRS.map((d) => [d, rows]));
  return {
    on,
    after: on === 'chest' ? 'torso' : on === 'waist' ? 'kilt' : on,
    top,
    name: on === 'head' ? 'head' : 'torso',
    rows: mapped,
    left: Object.fromEntries(ERA_DIRS.map((d) => [d, left])),
  };
}

export const LATE_CHEST = {
  // Era 4 colonial/regimental coat with white cross-straps
  regimental_coat: dirMap(art(`
    uTTvwTTvwTt
    uTTTvwwvTTt
    uTTTTwwTTTt
    uTTTvyyvTTt
    uTTvwTTvwTt
    ukkkkYYkkkt`)),
  colonial_apron: dirMap(art(`
    .VVwTTTwVV.
    .wwTTTTTww.
    .wTTTTTTTw.
    .kTTTTTTTk.
    .kYyyyyYYk.
    .uTTTTTTTtt`)),
  // Era 5 industrial greatcoat / overalls
  power_loom: dirMap(art(`
    uTTkTTTkTTt
    uTTkTTTkTTt
    uTTkYYTkTTt
    uTTkTTTkTTt
    ukkkYYYkkkt
    uTTTTTTTTtt`)),
  overalls: dirMap(art(`
    .NNkTTTkNN.
    .NNTTTTTNN.
    .uTTTTTTTt.
    .uTTTyTTTt.
    .uTTTTTTTt.
    .kYyyyyYYk.`)),
  victorian_coat: dirMap(art(`
    .qQTTTTTQq.
    .qQTyyYTQq.
    .qQTTTTTQq.
    .qQTTTTTQq.
    .ukYYyYYku.
    .qQTTTTTQq.`)),
  // Era 6 modern tactical / hi-vis / lab coat
  tactical: dirMap(art(`
    uTTETTTETTu
    ETTkTTTkTTE
    uTTkYYTkTTu
    ETTkTTTkTTE
    ukkkYYYkkkt
    uTTTTTTTTtt`)),
  hivis_vest: dirMap(art(`
    .uTTyYyTTu.
    .uTTyYyTTu.
    .uTTTTTTTu.
    .yYYTTTYYy.
    .uTTTTTTTu.
    .kYyyyyYYk.`)),
  lab_coat: dirMap(art(`
    .VVvTTTVvV.
    VVvvTTTvvVV
    VVvvTTTVvVV
    VVvTTTTTvVV
    .VVvTTTVvV.
    .uTTTTTTTt.`)),
  stealth_suit: dirMap(art(`
    .qQTTTTTQq.
    .qQMTTTMQq.
    .qQMTTTMQq.
    .uTTTTTTTt.
    .qQMTTTMQq.
    .qQTTTTTQq.`)),
  // Era 7 exo underlayer / singularity suit
  exo_suit: dirMap(art(`
    uTTvVNNVvTt
    MMTvVvvVvTM
    uTTvVNNVvTt
    MMTvTTTTvTM
    uTTqTTTTqTt
    ukkkVVVkkkt`)),
  cyber_robe: dirMap(art(`
    .VVvTTTVvV.
    VvvTTTTTvvV
    VvvTTVTTvvV
    .vVTTTTTVv.
    .VvvTTTVvV.
    .uTTTTTTTt.`)),
};

export const LATE_WAIST = {
  scholar_4: art(`qQTTTTTQq\nqQTyyYTQq\nqQTTTTTQq\nyyTTTTTyy`),
  scholar_5: art(`QQTTTTTQQ\nQQTyyYTQQ\nQQTTTTTQQ\nzzTTTTTzz`),
  scholar_6: art(`VVvTTTVvV\nVVvTTTVvV\nVVvTTTVvV\nuTTTTTTTT`),
  scholar_7: art(`MMvTTTVMM\nVVvTTTVVV\nuTTVVVTTu\nMMTTTTTMM`),
};

// ---------------------------------------------------------------- Hats & Helmets (Eras 4-7)
// Large, readable silhouettes that sit over the top of any head art.

export const LATE_HATS = {
  // Era 4 Gunpowder
  tricorn: dirMap(
    art(`
      ...zYYYYYYYz...
      ..yQQQQQQQQQy..
      .yQQQTTTTTQQQy.
      yQQQqzYyzqQQQy.`),
    art(`
      ...zYYYYYYYz...
      ..yQQQQQQQQQy..
      .yQQQTTTTTQQQy.
      yQQQqzYyzqQQQy.`),
  ),
  bicorne: dirMap(
    art(`
      .....zYYYz.....
      ....yQQQQQy....
      ..yQQQTTTQQQy..
      .yQQQQQQQQQQQy.
      yQQqqqqqqqqqqQy`),
    art(`
      .....zYYYz.....
      ....yQQQQQy....
      ..yQQQTTTQQQy..
      .yQQQQQQQQQQQy.
      yQQqqqqqqqqqqQy`),
  ),
  bonnet: dirMap(
    art(`
      ....VVVVVV....
      ...VvvvvvVV...
      ..VvvVVVVvvV..
      .VvVVTttTVVvV.
      .VvvVVVVVVvvV.
      ..VVvvvvvvVV..`),
    art(`
      ....VVVVVV....
      ...VvvvvvVV...
      ..VvvVVVVvvV..
      .VvVVTttTVVvV.
      .VvvVVVVVVvvV.
      ..VVvvvvvvVV..`),
  ),
  colonial_cap: dirMap(
    art(`
      ..uTTTTTTt..
      .VVwwTTwwVV.
      ..tTTTTTTt..`),
    art(`
      ..uTTTTTTt..
      .VVVVVVVVVV.
      ..tTTTTTTt..`),
  ),
  // Era 5 Industrial
  kepi: dirMap(
    art(`
      ...iNNNNNNi...
      ..iNNNNNNNNi..
      .iNNNNTTTTNNi.
      .IIIIIIIIIIII.
      .qqqqqqqqqqqq.`),
    art(`
      ...iNNNNNNi...
      ..iNNNNNNNNi..
      .iNNNNTTTTNNi.
      .IIIIIIIIIIII.
      .qqqqqqqqqqqq.`),
  ),
  flat_cap: dirMap(
    art(`
      ....iiiiiii....
      ...iIIIIIIIi...
      ..iIIINNIIIIi..
      .iIIIIIIIIIIIi.
      .IIqqqqqqqqqII.`),
    art(`
      ....iiiiiii....
      ...iIIIIIIIi...
      ..iIIINNIIIIi..
      .iIIIIIIIIIIIi.
      .IIqqqqqqqqqII.`),
  ),
  bowler: dirMap(
    art(`
      ....zzzzz....
      ...zQQQQQz...
      ..zQQQQQQQz..
      .zQQQTTTQQQz.
      zQQQQQQQQQQQz
      .qqqqqqqqqqq.`),
    art(`
      ....zzzzz....
      ...zQQQQQz...
      ..zQQQQQQQz..
      .zQQQTTTQQQz.
      zQQQQQQQQQQQz
      .qqqqqqqqqqq.`),
  ),
  goggle_cap: dirMap(
    art(`
      ...iIIIIIIIi...
      ..iIIINNIIIIi..
      .iIIIIIIIIIIIi.
      ..yVVyQQyVVy...
      .qqqqqqqqqqqq.`),
    art(`
      ...iIIIIIIIi...
      ..iIIINNIIIIi..
      .iIIIIIIIIIIIi.
      .yVVyQQQQyVVy..
      .qqqqqqqqqqqq.`),
  ),
  // Era 6 Modern
  hard_hat: dirMap(
    art(`
      ...yyyyyy...
      ..yYYYYYYy..
      .yYYzYYzYYy.
      yYYYYYYYYYYy
      zzzzzzzzzzzz`),
    art(`
      ...yyyyyy...
      ..yYYYYYYy..
      .yYYzYYzYYy.
      yYYYYYYYYYYy
      zzzzzzzzzzzz`),
  ),
  combat_helm: dirMap(
    art(`
      ...iEEEEEi...
      ..iEEEEEEIi..
      .uTTTTTTTTu..
      .IEEEEEEEII..
      .qqqqqqqqqq..`),
    art(`
      ...iEEEEEi...
      ..iEEEEEEIi..
      .uTTTTTTTTu..
      .IEEEEEEEII..
      .qqqqqqqqqq..`),
  ),
  beret: dirMap(
    art(`
      ...uuTTTTTt...
      ..uTuuTTTTTt..
      .uTTuTyyTTTTt.
      .qqqqqqqqqqqq.`),
    art(`
      ...tTTTTTTu...
      ..ttTTTTTTuu..
      .ttTTTTTTTTt..
      .qqqqqqqqqqqq.`),
  ),
  nvg_hood: dirMap(
    art(`
      ...qqqqqqq...
      ..qQqqqqqQq..
      .qQqqqqqqqQq.
      .qQVVqqqVVQq.
      .qTTTTTTTTq..
      .qqqqqqqqqqq.`),
    art(`
      ...qqqqqqq...
      ..qQqqqqqQq..
      .qQqqqqqqqQq.
      .qTTTTTTTTq..
      .qqqqqqqqqqq.`),
  ),
  welder_helm: dirMap(
    art(`
      ...iNNNNNi...
      ..iNNNNNNNi..
      .iINNVvvVNnI.
      .iINNVvvVNnI.
      .IINNNNNNNII.
      .qqqqqqqqqqq.`),
    art(`
      ...iNNNNNi...
      ..iNNNNNNNi..
      .iINNNNNNNnI.
      .iINNNNNNNnI.
      .IINNNNNNNII.
      .qqqqqqqqqqq.`),
  ),
  // Era 7 AI & Singularity
  exo_visor: dirMap(
    art(`
      ..MMiNNNNiMM..
      .MMNNNNNNNNMM.
      .MNvvvvvvvvNM.
      .MNNVVVVVVNNM.
      .MMTTTTTTMM..
      ..MMiNNNNiMM..`),
    art(`
      ..MMiNNNNiMM..
      .MMNNNNNNNNMM.
      .MMTTTTTTMM..
      .MMNNNNNNNNMM.
      .MMNNNNNNNNMM.
      ..MMiNNNNiMM..`),
  ),
  exo_cmd_helm: dirMap(
    art(`
      ...yyMMMMyy...
      ..yyMMNNMMyy..
      .MMNNNNNNNNMM.
      .MNvvvvvvvvNM.
      .MNNVVVVVVNNM.
      .MMTTTTTTMM..
      ..MMiNNNNiMM..`),
    art(`
      ...yyMMMMyy...
      ..yyMMNNMMyy..
      .MMNNNNNNNNMM.
      .MMTTTTTTMM..
      .MMNNNNNNNNMM.
      .MMNNNNNNNNMM.
      ..MMiNNNNiMM..`),
  ),
  exo_w: dirMap(
    art(`
      ..MMiNNNNiMM.y
      .MMNNNNNNNNMMy
      .MNvvvvvvvvNMy
      .MNNVVVVVVNNM.
      .MMTTTTTTMM..
      ..MMiNNNNiMM..`),
    art(`
      ..MMiNNNNiMM.y
      .MMNNNNNNNNMMy
      .MMTTTTTTMMy
      .MMNNNNNNNNMM.
      .MMNNNNNNNNMM.
      ..MMiNNNNiMM..`),
  ),
};

// Plain late-era man's head (hair and face, no helmet) for general and spy.
export const LATE_FACE = {
  S: art(`
    ..mmmmhhh..
    .mmhhhhmmh.
    .mhllllhmh.
    .hmlwllwlm.
    .hmewllewm.
    ..hllllssm.
    ..mmllssb..
    ...mmsssb..
    ...mmhhh...
    ....bb.....`),
  SW: art(`
    ..mmmmhhh..
    .mmhhhhmmh.
    .mhllllhmh.
    .hmllwllmh.
    .hmewllehm.
    ..mlllssbm.
    ..mmllssb..
    ...mmssb...
    ...mmhhh...
    ....bb.....`),
  W: art(`
    ..mmmmhhh..
    .mmhhhhmmh.
    .mhlllhmh..
    .hmllwlhm..
    .hmewlehm..
    ..mllssbm..
    ..mmllssb..
    ...mmssb...
    ...mmhhh...
    ....bb.....`),
  NW: art(`
    ..mmmmhhh..
    .mmhhhhmmh.
    .mhhhhhhmm.
    .mhhhhhhhm.
    .mhhmmhhhm.
    ..mhhhhhm..
    ..mmhhhmm..
    ...mmhmm...
    ...mmhh....
    ....bb.....`),
  N: art(`
    ..mmmmhhh..
    .mmhhhhmmh.
    .mhhhhhhmm.
    .mhhhhhhhm.
    .mhhmmhhhm.
    ..mhhhhhm..
    ..mmhhhmm..
    ...mmhmm...
    ...mmhh....
    ....bb.....`),
};

const KIT = {
  collar: art(`
    ...yyYYYYYYYyy...
    ..yTTTTTTTTTTTy..
    .yTTTTTTTTTTTTTy.
    yTTttTTTTTTTTttTy`),
  tails: art(`
    uTTTTTTTTTTTTtt.
    TTTtTTTTTTTTtTTt
    tTt..........tTt`),
  satchel: art(`
    .mmhh.
    mbbbhm
    mbbymm
    mbbyym
    mbbmmm
    .hmmh.
    ..hh..`),
  packFront: art(`
    ..iiiiiiii...
    .iEEEEEEEEi..
    iEEttttttEEi.
    iEEtTTTTtEEi.
    iEEtTTTTtEEi.
    iEEEEEEEEEEi.
    iEkYYYYYYkEi.
    .iEEEEEEEEi..
    ..iiiiiiii...`),
  packSide: art(`
    .iEEEEi.
    iEEEEEEi
    iEEtTTEi
    iEEtTTEi
    iEEEEEEi
    ikYYYYki
    iEEEEEEi
    .iEEEEi.
    ..iiii..`),
  packBack: art(`
    ..iiiiiiii...
    .iEEEEEEEEi..
    iEEttttttEEi.
    iEEtTTTTtEEi.
    iEEtTTTTtEEi.
    iEEEEEEEEEEi.
    iEkYYYYYYkEi.
    .iEEEEEEEEi..
    ..iiiiiiii...`),
  pauldrons: art(`
    NNv...........vNN
    NNM...........MNN
    MNN...........NNM
    .MM...........MM.`),
  fins: art(`
    MM...........MM
    MM...........MM
    MMv.........vMM
    MMv.........vMM
    .MM.........MM.
    .MM.........MM.`),
  finSide: art(`
    MM.
    MMv
    MMv
    MMv
    .MM
    .MM`),
  blueFront: art(`
    uTTTTTTt
    TTTTTTTt
    tTTyyTTt
    uTTTTTTt
    .tTTTTt.`),
  smithApron: art(`
    .VTTTTTTTV.
    VVTtTTTtTVV
    .mrrrrrrm.
    .mkrrrrkm.
    .mkrrrrkm.
    .mkryyrkm.
    .mkryyrkm.
    .kkmmmmkk.`),
  womanKilt: art(`
    uTTTTTTTTt
    HHwwHHGGg.
    HHwwHHGGg.
    HHwwHHGGg.
    HHwwHHGGg.
    HHwwHHGGg.`),
};

function poweredHammer(x, y) {
  if (y >= 6.5 && y <= 14 && Math.abs(x) <= 4.8) {
    if (Math.abs(x) < 1.2) return 'q';
    return y > 11.4 ? 'V' : Math.abs(x) > 3.3 ? 'y' : 'N';
  }
  if (Math.abs(x) <= 1.3 && y >= -4 && y <= 12.5) return x < 0 ? 'M' : 'q';
  return null;
}

const STAFF_SPARKLE = art(`
  ..U..U..U.
  .Uyy..yyU.
  U..yyyy..U
  .Uyy..yyU.
  ..U..U..U.`);

// Apply Era 4-7 costume overlays to a cloned character definition `c`.
export function applyLateOutfit(c, age, gear, vest) {
  c.draw = { ...c.draw };
  c.lay = { ...c.lay };
  const torso = (rows) => {
    c.torso = rows;
    c.torsoLeft = { S: -5, SW: -5, W: -4, NW: -5, N: -5 };
    c.torsoTop = 1;
  };
  const hat = (rows, top = -2, left = -2) => c.layers.push(lateLayer('head', rows, top, left));
  const kiltMap = (map) => { if (c.kilt) c.kilt = recolour(c.kilt, map); };
  const legs = (thigh, shin) => { c.legs = { thigh: { from: 0, to: 0.95, tones: thigh }, shin: { from: 0.2, to: 1, tones: shin } }; };
  const arms = (upper, fore, uFrom = 0, fTo = 0.9) => {
    c.arms = {
      left: { upper: { from: 0, to: 1, tones: upper }, fore: { from: uFrom, to: fTo, tones: fore } },
      right: { upper: { from: 0, to: 1, tones: upper }, fore: { from: uFrom, to: fTo, tones: fore } },
    };
    c.lyingArms = c.arms;
  };
  const setFace = () => {
    c.heads = LATE_FACE;
    c.headLeft = { S: -5, SW: -6, W: -6, NW: -6, N: -5 };
    c.headTop = 9.5;
    c.headNeck = [5, 8];
  };
  const teamSash = (top = 0) => c.layers.push(lateLayer('waist', art(`
    uTTTTTTTTt
    tTTTTTTTTt`), top, -5));
  const kit = (era) => {
    const shifts = { gunpowder: [1.2, 1.3, 0.4], industrial: [0.6, 0.4, 0.1], modern: [0.5, 0.4, 0.1], singularity: [1.8, 1.6, 0.7] }[era];
    if (shifts) c.build = { ...c.build, shoulders: c.build.shoulders + shifts[0], idleFeet: c.build.idleFeet + shifts[1], half: c.build.half + shifts[2] };
    if (era === 'gunpowder') {
      c.layers.push(lateLayer('chest', KIT.collar, -1, -8));
      c.layers.push(lateLayer('waist', KIT.tails, -3, -7));
    } else if (era === 'industrial') {
      c.layers.push({ on: 'waist', after: 'kilt', name: 'torso', top: -2, rows: Object.fromEntries(ERA_DIRS.map((d) => [d, KIT.satchel])), left: { S: 6, SW: 5, W: 4, NW: -8, N: -8 } });
    } else if (era === 'modern') {
      c.layers.push({ on: 'chest', after: 'start', name: 'torso', top: -2, rows: { S: KIT.packFront, SW: KIT.packSide, W: KIT.packSide }, left: { S: -6, SW: 3, W: 4 } });
      c.layers.push({ on: 'chest', after: 'torso', name: 'torso', top: -1, rows: { NW: KIT.packBack, N: KIT.packBack }, left: { NW: -6, N: -6 }, over: ['torso'] });
    } else if (era === 'singularity') {
      c.layers.push({ on: 'chest', after: 'start', name: 'torso', top: -3, rows: { S: KIT.fins, SW: KIT.finSide, W: KIT.finSide }, left: { S: -7, SW: 3, W: 2 } });
      c.layers.push({ on: 'chest', after: 'torso', name: 'torso', top: -3, rows: { NW: KIT.fins, N: KIT.fins }, left: { NW: -7, N: -7 }, over: ['torso'] });
      c.layers.push(lateLayer('chest', KIT.pauldrons, -1, -8));
    }
  };
  const blueFront = () => {
    const panel = art(`
      uTTTTTTt
      TTTTTTTt
      tTTyyTTt
      uTTTTTTt
      TTTTTTTT
      tTTTTTTt`);
    c.layers.push({ on: 'waist', after: 'kilt', name: 'kilt', top: 0, rows: { S: panel, SW: panel, W: panel }, left: { S: -4, SW: -4, W: -3 }, over: ['kilt'] });
  };

  // ---------------------------------------------------------- Workers (villager / villager_f)
  const isWoman = c.kind === 'villager_f';
  if (c.kind === 'villager' || isWoman) {
    kit(age);
    if (isWoman) {
      if (age === 'gunpowder') {
        torso(LATE_CHEST.colonial_apron);
        c.skirtMap = { H: 't', w: 'T', G: 'T', g: 't', k: 'q' };
        c.skirtFlare = 2; c.skirtLength = 1;
        arms('uTt', 'uTt'); legs('Mqq', 'mhh');
        hat(LATE_HATS.bonnet, -1, -1);
      } else if (age === 'industrial') {
        torso(LATE_CHEST.victorian_coat);
        c.skirtMap = { H: 't', w: 'M', G: 'q', g: 'q', k: 'q' };
        c.skirtFlare = 3; c.skirtLength = 0;
        arms('uTt', 'uTt'); legs('Mqq', 'mhh');
        hat(LATE_HATS.bowler, -2, -2);
      } else if (age === 'modern') {
        torso(LATE_CHEST.hivis_vest);
        c.skirtMap = { H: 'N', w: 'I', G: 'n', g: 'q', k: 'q' };
        c.skirtFlare = 0; c.skirtLength = -1;
        arms('uTt', 'lsb', 0.35, 0.85); legs('Iin', 'qQm');
        hat(LATE_HATS.hard_hat, -2, -2);
      } else {
        torso(LATE_CHEST.exo_suit);
        c.skirtMap = { H: 'V', w: 'N', G: 'M', g: 'q', k: 'q' };
        c.skirtFlare = 1; c.skirtLength = 2;
        arms('vNI', 'vNI'); legs('Mqq', 'vNI');
        teamSash();
        c.layers.push(lateLayer('chest', art('uTTTTTTTTt'), 3, -5));
        hat(LATE_HATS.exo_w, -2, -2);
      }
      c.kilt = recolour(dirMap(KIT.womanKilt), c.skirtMap);
      c.kiltLeft = { S: -5, SW: -5, W: -4, NW: -5, N: -5 };
      const skirtMap = c.skirtMap;
      const paintRow = (row) => [...row].map((ch) => skirtMap[ch] ?? ch).join('');
      const hideRowLate = (w, depth) => Array.from({ length: w }, (_, i) => {
        const f = (i + 0.5) / w;
        let col = f < 0.1 ? 'H' : f < 0.4 ? 'w' : f < 0.6 ? 'H' : f < 0.84 ? 'G' : 'g';
        if (depth > 0.35 && Math.abs(i - Math.round(w * 0.42)) < 0.5) col = 'G';
        if (depth > 0.5 && Math.abs(i - Math.round(w * 0.72)) < 0.5) col = 'g';
        return col;
      }).join('');
      c.lay.kilt = ({ canvas, pose: { hip, across }, back, dir }) => {
        const skirt = Array.from({ length: 10 }, (_, row) => paintRow(hideRowLate(row < 2 ? 11 : 13, row / 10)).padStart(row < 2 ? 12 : 13, '.'));
        canvas.paint('kilt', canvas.turned(skirt, [6, 0], hip, across, back), { over: ['arm', 'leg', 'weapon'] });
        canvas.paint('kilt', canvas.turned(art('uTTTTTTTTt\ntTTTTTTTTt'), [5, 0.5], hip, across, back));
      };
      c.lay.afterLeg = ({ canvas }, { root, joint }, far) => {
        const knee = [root[0] + (joint[0] - root[0]) * 0.9, root[1] + (joint[1] - root[1]) * 0.9];
        const tone = paintRow(far ? 'HGg' : 'wHG');
        canvas.paint('kilt', canvas.bone(root, knee, 3.8, 3.2, tone), { over: ['leg'] });
      };
      return c;
    }
    if (age === 'gunpowder') {
      torso(LATE_CHEST.regimental_coat);
      kiltMap({ g: 'T', k: 't', r: 't', m: 'T', h: 't', b: 't', s: 't', H: 'u', w: 'u', G: 't' });
      arms('uTt', 'uTt'); legs('Iin', 'mhh');
      hat(LATE_HATS.tricorn, -2, -2);
    } else if (age === 'industrial') {
      torso(LATE_CHEST.overalls);
      kiltMap({ g: 'M', k: 'q', r: 'M', m: 'M', h: 'q', b: 'M', s: 'M', H: 'u', w: 'u', G: 'm' });
      arms('uTt', 'lsb', 0.35, 0.9); legs('Mqq', 'mhh');
      hat(LATE_HATS.flat_cap, -2, -1);
    } else if (age === 'modern') {
      torso(LATE_CHEST.hivis_vest);
      kiltMap({ g: 'I', k: 'q', r: 'I', m: 'I', h: 'q', b: 'I', s: 'I', H: 'N', w: 'N', G: 'n' });
      arms('uTt', 'lsb', 0.35, 0.9); legs('Iin', 'qQm');
      hat(LATE_HATS.hard_hat, -2, -2);
    } else {
      torso(LATE_CHEST.exo_suit);
      kiltMap({ g: 'T', k: 'q', r: 't', m: 'T', h: 'q', b: 't', s: 'T', H: 'u', w: 'u', G: 'T' });
      arms('vNI', 'vNI'); legs('Mqq', 'vNI');
      teamSash();
      c.layers.push(lateLayer('chest', art('uTTTTTTTTt'), 3, -5));
      hat(LATE_HATS.exo_visor, -2, -2);
    }
    return c;
  }

  // ---------------------------------------------------------- Scholar (oldman)
  if (age === 'scribe_gunpowder' || age === 'scribe_industrial' || age === 'scribe_modern' || age === 'scribe_ai') {
    // Remove Stone Age long back-hair so it does not read as a white beard on the back under late hats.
    c.layers = c.layers.filter((l) => !(l.on === 'head' && l.rows?.NW && l.rows?.N));
    c.heads = {
      ...c.heads,
      NW: recolour(c.heads.NW, { W: 'n', X: 'i', Z: 'I' }),
      N: recolour(c.heads.N, { W: 'n', X: 'i', Z: 'I' }),
    };
    c.clips = { ...c.clips, attack: { ...c.clips.attack, effect: STAFF_SPARKLE, effectInAir: true, effectTip: true, effectGap: 2 } };
    const era = { scribe_gunpowder: 'gunpowder', scribe_industrial: 'industrial', scribe_modern: 'modern', scribe_ai: 'singularity' }[age];
    kit(era);
    teamSash(0);
    if (era === 'modern' || era === 'singularity') blueFront();
    if (age === 'scribe_gunpowder') {
      torso(LATE_CHEST.victorian_coat);
      c.cloakMap = { r: 'M', m: 'Q', h: 'q', H: 'V', G: 'v', g: 'n' };
      arms('uTt', 'Iin'); legs('Iin', 'mhh');
      hat(LATE_HATS.tricorn, -2, -2);
    } else if (age === 'scribe_industrial') {
      torso(LATE_CHEST.victorian_coat);
      c.cloakMap = { r: 'q', m: 'Q', h: 'q', H: 'H', G: 'G', g: 'g' };
      arms('Iin', 'Iin'); legs('Mqq', 'mhh');
      hat(LATE_HATS.bowler, -2, -2);
    } else if (age === 'scribe_modern') {
      torso(LATE_CHEST.lab_coat);
      c.cloakMap = { r: 'V', m: 'v', h: 'N', H: 'T', G: 't', g: 'q' };
      arms('vVN', 'vVN'); legs('Iin', 'qQm');
      hat(LATE_HATS.flat_cap, -2, -1);
    } else {
      torso(LATE_CHEST.cyber_robe);
      c.cloakMap = { r: 'M', m: 'M', h: 'q', H: 'T', G: 't', g: 'q' };
      arms('MQQ', 'MQQ'); legs('Mqq', 'vNI');
      hat(LATE_HATS.exo_visor, -2, -2);
    }
    return c;
  }

  // ---------------------------------------------------------- General
  if (c.kind === 'general') {
    c.layers = c.layers.filter((l) => l.name !== 'cape');
    setFace();
    kit(age);
    if (age === 'gunpowder') {
      torso(LATE_CHEST.regimental_coat);
      kiltMap({ z: 'y', Y: 'Y', N: 'u', I: 'u', T: 'T', u: 'u', t: 't' });
      arms('uTt', 'Iin', 0.75, 0.95); legs('Iin', 'mhh');
      hat(LATE_HATS.bicorne, -2, -2);
    } else if (age === 'industrial') {
      torso(LATE_CHEST.power_loom);
      kiltMap({ z: 'q', Y: 'y', N: 'I', I: 'I', T: 'T', u: 'u', t: 't' });
      arms('uTt', 'uTt'); legs('Mqq', 'mhh');
      hat(LATE_HATS.kepi, -2, -2);
    } else if (age === 'modern') {
      torso(LATE_CHEST.tactical);
      kiltMap({ z: 'q', Y: 'y', N: 'q', I: 'q', T: 'T', u: 'u', t: 't' });
      arms('KEE', 'KEE'); legs('Iin', 'qQm');
      hat(LATE_HATS.beret, -1, -2);
    } else {
      torso(LATE_CHEST.exo_suit);
      kiltMap({ z: 'q', Y: 'v', N: 'M', I: 'M', T: 'T', u: 'u', t: 't' });
      arms('vNI', 'vNI'); legs('Mqq', 'vNI');
      hat(LATE_HATS.exo_cmd_helm, -2, -2);
    }
    return c;
  }

  // ---------------------------------------------------------- Spy
  if (c.kind === 'spy') {
    setFace();
    teamSash();
    kit(age);
    if (age === 'gunpowder') {
      torso(LATE_CHEST.victorian_coat);
      legs('Iin', 'mhh'); arms('uTt', 'uTt');
      hat(LATE_HATS.tricorn, -2, -2);
    } else if (age === 'industrial') {
      torso(LATE_CHEST.stealth_suit);
      legs('qQm', 'Iin'); arms('uTt', 'Qqq');
      hat(LATE_HATS.bowler, -2, -2);
    } else if (age === 'modern') {
      torso(LATE_CHEST.stealth_suit);
      legs('Iin', 'qQm'); arms('uTt', 'Qqq');
      hat(LATE_HATS.nvg_hood, -2, -2);
    } else {
      torso(LATE_CHEST.exo_suit);
      legs('Mqq', 'vNI'); arms('uTt', 'vNI');
      hat(LATE_HATS.exo_visor, -2, -2);
    }
    return c;
  }

  // ---------------------------------------------------------- Iron smith
  if (c.kind === 'iron_smith') {
    kit(age); // the per-era silhouette parts, as for villager, spy and monk
    if (age === 'gunpowder') {
      torso(dirMap(KIT.smithApron));
      kiltMap({ m: 'r', k: 'm', b: 'r', r: 'm', T: 'T', u: 'u', t: 't' });
      legs('Iin', 'mhh'); arms('uTt', 'lsb', 0.4, 0.9);
      hat(LATE_HATS.tricorn, -1, -2);
    } else if (age === 'industrial') {
      torso(dirMap(KIT.smithApron));
      kiltMap({ m: 'r', k: 'm', b: 'r', r: 'm', T: 'T', u: 'u', t: 't' });
      legs('Mqq', 'mhh'); arms('uTt', 'lsb', 0.4, 0.9);
      hat(LATE_HATS.flat_cap, -2, -1);
    } else if (age === 'modern') {
      torso(LATE_CHEST.overalls);
      kiltMap({ m: 'M', k: 'q', b: 'M', r: 'M', T: 'T', u: 'u', t: 't' });
      legs('Mqq', 'mhh'); arms('uTt', 'lsb', 0.4, 0.9);
      hat(LATE_HATS.welder_helm, -2, -1);
    } else {
      torso(LATE_CHEST.exo_suit);
      kiltMap({ m: 'M', k: 'q', b: 'M', r: 'M', T: 'T', u: 'u', t: 't' });
      legs('Mqq', 'vNI'); arms('vNI', 'vNI');
      c.tools = { ...c.tools, hammer: { shape: poweredHammer, head: 12, reach: 26, lyingRaise: 3 } };
      hat(LATE_HATS.exo_visor, -1, -2);
    }
    return c;
  }

  // ---------------------------------------------------------- Monk
  if (c.kind === 'monk') {
    // Strip the medieval cowl's bottom blue collar rows so blue never covers the monk's chin/face.
    const collarSwap = age === 'modern' ? { u: 'V', T: 'v', t: 'N' } : age === 'singularity' ? { u: 'v', T: 'N', t: 'M' } : { u: 'w', T: 'H', t: 'G' };
    c.heads = Object.fromEntries(ERA_DIRS.map((d) => {
      const rows = c.heads[d];
      return [d, rows.map((row, idx) => (idx >= rows.length - 2 ? [...row].map((ch) => collarSwap[ch] ?? ch).join('') : row))];
    }));
    c.clips = { ...c.clips, attack: { ...c.clips.attack, effect: STAFF_SPARKLE, effectInAir: true, effectTip: true, effectGap: 2 } };
    kit(age);
    teamSash(0);
    if (age === 'modern' || age === 'singularity') blueFront();
    if (age === 'gunpowder') {
      torso(LATE_CHEST.victorian_coat);
      kiltMap({ r: 'M', m: 'Q', h: 'q', T: 'T', u: 'u', t: 't' });
      legs('Iin', 'mhh'); arms('uTt', 'uTt');
      hat(LATE_HATS.tricorn, -2, -2);
    } else if (age === 'industrial') {
      torso(LATE_CHEST.victorian_coat);
      kiltMap({ r: 'I', m: 'q', h: 'q', T: 'T', u: 'u', t: 't' });
      legs('Mqq', 'mhh'); arms('Iin', 'Iin');
      hat(LATE_HATS.bowler, -2, -2);
    } else if (age === 'modern') {
      torso(LATE_CHEST.lab_coat);
      kiltMap({ r: 'V', m: 'v', h: 'n', T: 'T', u: 'u', t: 't' });
      legs('Iin', 'qQm'); arms('vVN', 'vVN');
      hat(LATE_HATS.flat_cap, -2, -1);
    } else {
      torso(LATE_CHEST.cyber_robe);
      kiltMap({ r: 'M', m: 'Q', h: 'q', T: 'T', u: 'u', t: 't' });
      legs('Mqq', 'vNI'); arms('MQQ', 'MQQ');
      hat(LATE_HATS.exo_visor, -2, -2);
    }
    return c;
  }

  const NEW_GUNNERS = new Set(['musketeer', 'grenadier', 'rifleman', 'sniper', 'machine_gunner', 'anti_tank_squad', 'commando', 'flamethrower', 'rail_sniper']);
  if (NEW_GUNNERS.has(c.kind)) return c;

  // ---------------------------------------------------------- Older soldiers
  if (!vest && c.kind !== 'pikeman' && c.kind !== 'general') {
    if (c.kind === 'champion' || c.kind === 'crossbowman' || c.kind === 'hand_cannoneer' || c.kind === 'clubman' || c.kind === 'spearman' || c.kind === 'stone_age_archer' || c.kind === 'skirmisher') {
      if (c.kind === 'champion') {
        teamSash(-2);
        kiltMap({ N: 'u', I: 't', i: 'T', z: 'y', Y: 'Y', v: 'T', T: 'T', t: 't', u: 'u' });
        arms('uTt', 'uTt');
      }
      if (age === 'gunpowder') {
        c.layers.push(lateLayer('chest', LATE_CHEST.regimental_coat, 4, -5));
        c.layers.push(lateLayer('head', LATE_HATS.tricorn, 0, -2));
        legs('Iin', 'mhh');
      } else if (age === 'industrial') {
        c.layers.push(lateLayer('chest', LATE_CHEST.power_loom, 4, -5));
        c.layers.push(lateLayer('head', LATE_HATS.kepi, 0, -2));
        legs('Mqq', 'mhh');
      } else if (age === 'modern') {
        c.layers.push(lateLayer('chest', LATE_CHEST.tactical, 4, -5));
        c.layers.push(lateLayer('head', LATE_HATS.combat_helm, 0, -2));
        legs('Iin', 'qQm');
      } else if (age === 'singularity') {
        c.layers.push(lateLayer('chest', LATE_CHEST.exo_suit, 4, -5));
        c.layers.push(lateLayer('head', LATE_HATS.exo_visor, 0, -2));
        legs('Mqq', 'vNI');
      }
    }
    return c;
  }
  // Pikeman without vest also gets the late chest and hat.
  if (age === 'gunpowder') {
    c.layers.push(lateLayer('chest', LATE_CHEST.regimental_coat, 4, -5));
    if (c.kind === 'hand_cannoneer' || c.kind === 'pikeman') c.layers.push(lateLayer('head', LATE_HATS.tricorn, 0, -2));
  } else if (age === 'industrial') {
    c.layers.push(lateLayer('chest', LATE_CHEST.power_loom, 4, -5));
    if (c.kind === 'hand_cannoneer' || c.kind === 'crossbowman' || c.kind === 'pikeman') c.layers.push(lateLayer('head', LATE_HATS.kepi, 0, -2));
  } else if (age === 'modern') {
    c.layers.push(lateLayer('chest', LATE_CHEST.overalls, 4, -5));
    if (c.kind === 'clubman' || c.kind === 'spearman' || c.kind === 'pikeman') c.layers.push(lateLayer('head', LATE_HATS.combat_helm, 0, -2));
  } else if (age === 'singularity') {
    c.layers.push(lateLayer('chest', LATE_CHEST.exo_suit, 4, -5));
    c.layers.push(lateLayer('head', LATE_HATS.exo_visor, 0, -2));
  }
  return c;
}
