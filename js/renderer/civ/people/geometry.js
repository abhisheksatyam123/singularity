// Canvas size, bone lengths and small geometry helpers.
//
// Drawing space: x = 0 is the middle of the body, y = 0 the top of the head,
// y = 41 the ground.

export const GROUND = 41;

// Every canvas ends one row below the soles, and its middle column is x = 0.
// Taller figures have a taller canvas and reach into negative y.
export const canvasSize = (width = 80, height = 64) => ({ width, height, originX: width / 2, originY: height - 2 - GROUND });

// Default bone lengths in pixels. Every pose keeps them, so limbs never stretch.
export const THIGH = 8.8;
export const SHIN = 8.6;
export const UPPER_ARM = 6.9;
export const FOREARM = 6.4;

// Where the lower hand sits on the axe haft, measured from the upper hand.
export const HAND_GAP = -7.5;

// Middle joint of a two-bone limb. side picks which way the joint bends.
// The end point is pulled in when it is out of reach, so bones keep their length.
export function bend(root, target, first, second, side) {
  let dx = target[0] - root[0];
  let dy = target[1] - root[1];
  const distance = Math.hypot(dx, dy) || 0.01;
  const reach = Math.min(distance, first + second - 0.05);
  dx /= distance;
  dy /= distance;
  const along = (first * first - second * second + reach * reach) / (2 * reach);
  const out = Math.sqrt(Math.max(0, first * first - along * along)) * side;
  const joint = [root[0] + dx * along - dy * out, root[1] + dy * along + dx * out];
  const end = [root[0] + dx * reach, root[1] + dy * reach];
  return { joint, end };
}

export const polar = ([x, y], angle, length) => [x + Math.sin(angle) * length, y + Math.cos(angle) * length];

// One number per cell, for sets and maps.
export const at = (x, y) => (y + 100) * 1000 + x + 100;
