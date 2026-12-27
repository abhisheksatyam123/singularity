// The villager. His idle, walk and chop in SW and W come from sideview.js.
import { HEADS, TUNIC, TUNIC_BACK, KILT } from './art.js';
import { VIEW_HEADS, VIEW_TUNIC, VIEW_KILT } from './views.js';
import { BUILD_TURN, OVER_SHOULDER, OVER_SHOULDER_VIEWS, PICKING_REACH, SQUAT, STANCE, WIDE } from './clips.js';
import { defineCharacter } from './character.js';

export const VILLAGER_WORK = {
  // Two hands, high right to waist height in front: a standing trunk.
  chop: { tool: 'axe', effect: 'chips', feet: STANCE, frames: [
    { drop: 1, rh: [9, 4, 25], aim: [0.4, 0.1, 0.9], lh: 'haft' },
    { drop: 2, lean: -2, twist: -35, rh: [-1, 9, 28], aim: [-0.6, 0.35, 0.75], lh: 'haft', views: OVER_SHOULDER_VIEWS },
    { drop: 0, lean: 1, twist: -10, rh: [4, 4, 38], aim: [-0.35, 0.1, 0.95], lh: 'haft', views: { S: { straight: true, rh: [2, 11, 34], aim: [-0.3, 0.15, 0.95] } } },
    { drop: 1, lean: 3, hip: 1, twist: 20, rh: [13, 3, 29], aim: [0.8, 0, 0.55], lh: 'haft' },
    { drop: 3, lean: 5, hip: 2, twist: 25, rh: [14, 2, 23], aim: [1, 0, 0.05], lh: 'haft' },
    { drop: 1, lean: 2, hip: 1, twist: 5, rh: [11, 3, 23], aim: [0.75, 0, 0.55], lh: 'haft' },
  ] },
  // Straight up and straight down onto a rock on the ground.
  mine: { tool: 'pick', effect: 'rock', feet: WIDE, frames: [
    { drop: 2, lean: 2, rh: [9, 3, 21], aim: [0.45, 0, 0.9], lh: 'haft' },
    { drop: 3, lean: -1, twist: -20, rh: [1, 8, 30], aim: [-0.75, 0.35, 0.6], lh: 'haft', views: OVER_SHOULDER_VIEWS },
    { drop: 0, lean: -2, rh: [2, 4, 39.5], aim: [-0.6, 0.1, 0.8], lh: 'haft' },
    { drop: 3, lean: 5, hip: 1, twist: 10, rh: [14, 3, 26], aim: [0.9, 0, 0.45], lh: 'haft' },
    { drop: 4, lean: 6, hip: 1, twist: 15, rh: [13, 3, 14], aim: [0.8, 0, -0.6], lh: 'haft' },
    { drop: 4, lean: 5, hip: 1, twist: 5, rh: [11, 3, 17], aim: [0.95, 0, -0.1], lh: 'haft' },
  ] },
  // One hand hammers at knee to chest height, the other steadies the work.
  // The building site itself is drawn by the game.
  build: { tool: 'hammer', effect: 'spark', turn: BUILD_TURN, smear: false, feet: SQUAT, frames: [
    { drop: 4, lean: 6, hip: 1, rh: [11, 5, 20], aim: [0.75, 0, 0.65], lh: [13, -2, 12] },
    { drop: 4, lean: 5, hip: 1, twist: -5, rh: [12, 6, 26], aim: [0.25, 0.1, 0.95], lh: [13, -2, 12] },
    { drop: 4, lean: 4, hip: 1, twist: -10, rh: [11, 7, 32], aim: [-0.25, 0.15, 0.95], lh: [13, -2, 12], views: { SW: { rh: [11, 10, 30] } } },
    { drop: 4, lean: 6, hip: 1, twist: 5, rh: [9, 4, 25], aim: [0.8, -0.2, 0.55], lh: [13, -2, 12] },
    { drop: 5, lean: 7, hip: 1, twist: 12, rh: [7, 2, 18], aim: [0.96, -0.28, 0.02], lh: [13, -2, 12] },
    { drop: 5, lean: 6, hip: 1, twist: 5, rh: [7, 3, 20], aim: [0.8, -0.2, 0.5], lh: [13, -2, 12] },
  ] },
  // Crouched over a bush; the hands take turns at picking and gathering.
  forage: { feet: SQUAT, reach: PICKING_REACH, views: { S: { feet: [[2, 9.5], [-2, -9.5]] } }, frames: [
    { drop: 9, lean: 6, hip: -1, rh: [13, 5, 8], lh: [12, -5, 9] },
    { drop: 10, lean: 7, hip: -1, twist: 15, rh: [15, 4, 5], lh: [9, -5, 12] },
    { drop: 9, lean: 6, hip: -1, twist: 5, rh: [11, 4, 10], lh: [12, -4, 7] },
    { drop: 9, lean: 5, hip: -1, twist: -5, rh: [7, 3, 14], lh: [13, -4, 6] },
    { drop: 10, lean: 7, hip: -1, twist: -15, rh: [9, 5, 12], lh: [15, -4, 5] },
    { drop: 9, lean: 6, hip: -1, twist: -5, rh: [12, 5, 7], lh: [11, -4, 10] },
  ] },
  // The hoe is lifted, dropped ahead of him and dragged back through the soil.
  farm: { tool: 'hoe', effect: 'soil', cocks: [], smear: false, nudge: { S: [0, 2.5, -5] }, feet: STANCE, frames: [
    { drop: 2, lean: 3, rh: [7, 3, 23], aim: [0.45, 0, -0.9], lh: 'fore', views: { S: { rh: [9, 6, 18.5], aim: [0.46, 0.41, -0.76], lh: 'haft' } } },
    { drop: 1, lean: 1, rh: [6, 4, 26], aim: [0.95, 0, -0.1], lh: 'fore' },
    { drop: 0, lean: 0, rh: [4, 4, 29], aim: [0.8, 0, 0.6], lh: 'fore', views: { SW: { rh: [6, 7, 24] } } },
    { drop: 2, lean: 4, hip: 1, rh: [10, 3, 26], aim: [0.9, 0, -0.45], lh: 'fore' },
    { drop: 4, lean: 6, hip: 1, rh: [11, 3, 17], aim: [0.62, 0, -0.78], lh: 'fore' },
    { drop: 3, lean: 4, hip: -1, rh: [5, 3, 19], aim: [0.4, 0, -0.92], lh: 'fore', views: { S: { rh: [8, 6, 18], aim: [0.36, 0.44, -0.78], lh: 'haft' } } },
  ] },
  // One-handed slash across the enemy's chest, left arm up as a guard.
  attack: { tool: 'axe', feet: WIDE, frames: [
    { drop: 3, lean: 1, twist: -10, rh: [8, 9, 25], aim: [0.35, 0.2, 0.9], lh: [10, -4, 24] },
    { drop: 4, lean: -2, hip: -1, twist: -50, rh: [-7, 11, 27], aim: [-0.8, 0.45, 0.4], lh: [11, -2, 25], views: { SW: { ...OVER_SHOULDER, lh: [7, -4, 23] }, W: { ...OVER_SHOULDER, lh: [7, -4, 23] } } },
    { drop: 2, lean: 0, twist: -35, rh: [-1, 13, 34], aim: [-0.35, 0.5, 0.8], lh: [10, -5, 22] },
    { drop: 3, lean: 5, hip: 2, twist: 30, rh: [15, 6, 28], aim: [0.9, 0.35, 0.25], lh: [-2, -11, 21] },
    { drop: 4, lean: 6, hip: 3, twist: 45, rh: [17, -1, 25], aim: [0.95, -0.3, 0], lh: [-4, -11, 20] },
    { drop: 3, lean: 3, hip: 1, twist: 20, rh: [12, 0, 21], aim: [0.8, -0.3, -0.5], lh: [2, -10, 18] },
  ] },
  hit: { tool: 'axe', recoil: true, feet: STANCE, frames: [
    { drop: 2, lean: -5, hip: -2, twist: 15, head: -2, rh: [5, 11, 23], aim: [0.75, 0.3, 0.5], lh: [3, -11, 25], views: { NW: { lh: [2, -7, 20] } } },
    { drop: 5, lean: -2, hip: -2, twist: 5, head: 1, rh: [8, 8, 19], aim: [0.6, 0.2, 0.75], lh: [5, -2, 19] },
  ] },
};

defineCharacter({
  kind: 'villager',
  build: {
    half: 6.5, shoulders: 28.5,
    thigh: [2.65, 1.8], shin: [1.9, 1.5], upper: [2.45, 1.8], fore: [1.95, 1.5],
  },
  heads: { ...VIEW_HEADS.villager, ...HEADS.villager },
  torso: { ...VIEW_TUNIC, ...TUNIC },
  // The tunic with its back showing, for strikes that pull the near arm away.
  torsoInAction: TUNIC_BACK,
  kilt: { ...VIEW_KILT, SW: KILT, W: KILT },
  arms: { left: { fore: { from: 0.46, to: 0.78, tones: 'gkk' } } },
  lyingTorsoAnchor: (rows) => [rows[0].length / 2 - 0.5, rows.length - 0.5],
  weapon: 'axe',
  rest: { rh: [7, 9.5, 23.5], aim: [0.15, 0.2, 1], lh: [1, -9, 16.6], walkLeft: [-8.8, 16.8] },
  clips: {
    idle: { cycle: 'idle' },
    walk: { cycle: 'walk' },
    haul: { cycle: 'haul' },
    ...VILLAGER_WORK,
  },
  sideClips: ['idle', 'walk', 'chop'],
});
