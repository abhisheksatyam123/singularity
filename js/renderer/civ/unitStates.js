/**
 * The unit's animation states in one place. The simulation only names what a unit does (unit.action); these tables say
 * which clip shows it, what moves the clip on, and whether the unit walks meanwhile. Render-only, no simulation writes.
 *
 * What may interrupt what, highest first (unitPoseFor, civUnitSprites.js):
 *   death > a chieftain's blow > flinch from a hit > other gestures (rally, command, healing) > the action below.
 * An interruption only covers the action for its own few ticks; then the unit shows again whatever it does by then.
 */

/**
 * pose: the clip; villager, spearman, monk: their own clip for the same action.
 * motion: 'walk' = on the move; 'work' = stands, but walks until the drawn figure has reached its place;
 *   'errand' = named after its purpose, walks whenever it moves; 'still' = everything else.
 */
const states = {
  idle: { pose: 'idle', motion: 'still' },
  walk: { pose: 'walk', motion: 'walk' },
  move: { pose: 'walk', motion: 'walk' },
  attack_move: { pose: 'walk', motion: 'walk' },
  flee: { pose: 'walk', motion: 'walk' },
  patrol: { pose: 'walk', motion: 'walk' },
  charge: { pose: 'walk', motion: 'walk' },
  haul: { pose: 'walk', villager: 'haul', motion: 'walk' },
  attack: { pose: 'attack', motion: 'work' },
  chop: { pose: 'attack', villager: 'chop', motion: 'work' },
  mine: { pose: 'attack', villager: 'mine', motion: 'work' },
  build: { pose: 'attack', villager: 'build', motion: 'work' },
  forage: { pose: 'idle', villager: 'forage', spearman: 'gather', motion: 'work' },
  gather: { pose: 'idle', villager: 'forage', spearman: 'gather', motion: 'still' },
  farm: { pose: 'idle', villager: 'farm', motion: 'still' },
  heal: { pose: 'idle', monk: 'attack', motion: 'still' },
  convert: { pose: 'idle', monk: 'attack', motion: 'still' },
  enlist: { pose: 'idle', motion: 'errand' }, // to the barracks
  equip: { pose: 'idle', motion: 'errand' }, // to the armoury
  tame: { pose: 'idle', motion: 'errand' }, // to the animal
  hit: { pose: 'hit', motion: 'still' },
  dead: { pose: 'death', motion: 'still' },
  death: { pose: 'death', motion: 'still' },
};
const STATES = new Map(Object.entries(states));
export const UNIT_ACTIONS = Object.freeze(Object.keys(states));

/** Clip for a kind of figure doing `action`; unknown actions (sleep, riding, waiting) stand. */
export function poseOfAction(kind, action) {
  const state = STATES.get(action);
  return state ? state[kind] ?? state.pose : 'idle';
}
const motionOf = (action) => STATES.get(action)?.motion ?? 'still';
export const isWalkAction = (action) => motionOf(action) === 'walk';
export const isWorkAction = (action) => motionOf(action) === 'work';
/** Tiles per tick from which a unit on an errand counts as walking; less is only being pushed aside. */
const ERRAND_STEP = 0.01;
/** Whether the unit is on its way, given how far it moved in the last tick. */
export function isWalking(action, step) {
  const motion = motionOf(action);
  return motion === 'walk' || (motion === 'errand' && step >= ERRAND_STEP);
}

/**
 * clock: what moves the clip on. 'time': seconds; 'distance': tiles walked, so that feet do not slide; 'work': seconds,
 * one stroke per `seconds`; 'fall': time since death. A blow follows the simulation's cooldown where that is known.
 */
const WORK = { frames: 4, clock: 'work', seconds: 1.2 };
const POSES = new Map(Object.entries({
  idle: { frames: 4, clock: 'time' },
  walk: { frames: 8, clock: 'distance' },
  haul: { frames: 8, clock: 'distance' },
  death: { frames: 6, clock: 'fall' },
  attack: { ...WORK, seconds: 1.0 },
  chop: { ...WORK, seconds: 1.8 },
  mine: { ...WORK, seconds: 1.9 },
  forage: { ...WORK, seconds: 2.0 },
  gather: { ...WORK, seconds: 2.0 },
  build: { ...WORK, seconds: 1.4 },
  farm: { ...WORK, seconds: 0.8 },
}));
/** { frames, clock, seconds } of a clip; one that is not listed runs like work. */
export const poseClip = (pose) => POSES.get(pose) ?? WORK;
