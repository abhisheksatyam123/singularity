// What a figure carries for light at night, and where.
//
//   torch, lantern  raised in the free hand; on the back (torch) or the belt (lantern) when a weapon needs both
//                   hands; set down beside him while he works; dropped and out when he dies
//   lamp            an electric lamp on the chest, both hands stay free
// An 'm' in front ('mtorch') is the same for a rider: nothing is ever set on the ground.
// The burning part is drawn in LAMP, so whoever shows the frame finds the flame wherever the pose put it.
import { TOOLS } from './tools.js';

export const LAMP = '!';
export const LAMP_COLOUR = '#f7e6a0';
export const LIGHT_STYLES = ['torch', 'lantern', 'lamp'];

const torch = (burning) => (across, along) => {
  const a = Math.abs(across);
  if (along >= -9 && along < 8.5) return a > 1.05 ? null : across < 0 ? 'b' : 'r';
  if (along < 8.5 || along > 14) return null;
  if (along < 11) return a > 2 ? null : across < 0 ? 'm' : 'h';
  return a > 1.9 ? null : burning ? LAMP : 'h';
};
// Hangs from the hand: a wire handle, a cap, the glass and a foot.
const lantern = (burning) => (across, along) => {
  const a = Math.abs(across);
  if (along > 0.5 || along < -11) return null;
  if (along > -3) return a > 0.6 && a < 2.4 ? 'k' : null;
  if (along > -4.6 || along < -9.6) return a > 3.2 ? null : across < 0 ? 'j' : 'J';
  return a > 3.2 ? null : a > 2.1 ? 'k' : burning ? LAMP : 'g';
};
Object.assign(TOOLS, {
  torch: { shape: torch(true), head: 12, reach: 18 }, torch_out: { shape: torch(false), head: 12, reach: 18 },
  lantern: { shape: lantern(true), head: -7, reach: 14 }, lantern_out: { shape: lantern(false), head: -7, reach: 14 },
});

/** Clips that need both hands at the work. */
const WORK = new Set(['chop', 'mine', 'farm', 'build', 'forage', 'gather']);
/** Weapons held with both hands although the left one has a place of its own in the pose tables. */
const TWO_HANDED = new Set(['crossbow', 'handgonne']);

/** The character with a light, or as he is when `light` names none. */
export function lightBearer(character, light) {
  const match = /^(m?)(torch|lantern|lamp)$/.exec(light || '');
  return match ? { ...character, light: { style: match[2], mounted: match[1] === 'm' } } : character;
}

const standing = (x, y, sin = 0) => ({ grip: [x, y], sin, cos: Math.sqrt(1 - sin * sin), flip: 1, slide: 0 });

/** The burnt-out light lying where he dropped it, opposite to his weapon. */
export function droppedLight({ light }, outside) {
  if (!light || light.style === 'lamp') return null;
  return light.style === 'torch' ? { name: 'torch_out', at: standing(14 * outside, 39, 0.99 * outside) }
    : { name: 'lantern_out', at: standing(16 * outside, 31) };
}

/** Where he carries it in this frame: 'left', 'right', 'back', 'ground', 'chest' or 'dropped'. */
export function lightPlace(character, clip, plan) {
  const { style, mounted } = character.light;
  if (clip === 'death' || clip === 'dead') return 'dropped';
  if (style === 'lamp') return 'chest';
  if (WORK.has(clip)) return mounted ? 'back' : 'ground';
  if (plan.load) return 'right';
  const taken = (hand) => plan.also?.some((item) => item.hand === hand);
  const both = !Array.isArray(plan.lh) || TWO_HANDED.has(character.weapon);
  if (!both && plan.hand !== 'left' && !taken('left')) return 'left';
  // A bow rests in the left hand; only drawing it takes the right one.
  if (!both && plan.hand === 'left' && !plan.action && !taken('right')) return 'right';
  return 'back'; // a lantern hangs from the belt instead
}

/** The plan of a frame with the light added to it. */
export function carryLight(character, clip, dir, plan, outside) {
  const place = lightPlace(character, clip, plan), { style } = character.light, { build } = character;
  if (place === 'dropped') {
    const { name, at } = droppedLight(character, outside) ?? {};
    return name ? { ...plan, also: [...(plan.also ?? []), { name, hand: 'ground', at, light: true }] } : plan;
  }
  if (place === 'chest') return { ...plan, lightPlace: place }; // rig.js draws it
  const low = (plan.bob ?? 0) + (plan.drop ?? 0), lean = plan.lean ?? 0;
  const item = { name: style, hand: place, light: true, aim: [0, 0, 1] };
  const out = { ...plan, lightPlace: place };
  if (place === 'left' || place === 'right') {
    const side = place === 'left' ? -1 : 1;
    // Clear of the face in every view: from behind the hand goes further out.
    const wide = side * (build.half + (dir === 'N' || dir === 'NW' ? 5.5 : 4.5));
    // In profile a hand held forward would cover the face, so it stays beside the shoulder.
    out[place === 'left' ? 'lh' : 'rh'] = style === 'torch'
      ? [lean + (dir === 'W' ? -2 : 6), wide, build.shoulders - 1 - low] : [lean + (dir === 'NW' ? -2 : 5), wide, build.shoulders - 7 - low];
    if (style === 'torch') item.aim = [0.16, side * 0.22, 1];
  } else if (place === 'back') {
    item.at = style === 'torch' ? [-4, -5, 0] : [0, -build.half - 1, -9];
    if (style === 'torch') item.aim = [-0.22, -0.34, 1];
    else item.hand = 'belt';
  } else if (place === 'ground') {
    // Behind him when he works to the left of the picture, else beside him.
    const x = (dir === 'N' ? -1 : 1) * 15;
    item.at = style === 'torch' ? standing(x, 32, 0.1 * Math.sign(x)) : standing(x, 30);
  }
  out.also = [...(plan.also ?? []), item];
  return out;
}
