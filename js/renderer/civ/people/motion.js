/**
 * Motion from rules: a walk from a gait formula, a strike from three key poses. The result is an ordinary character for
 * rig.js, so outfits, weapons, views and shading work as they do for hand-made poses.
 * Finished experiment kept on purpose: only tests/motion.test.js imports it.
 */

const FRAMES = 8; // of a walk; a foot is planted for phases 0-4 and swings forward in 5-7
const PLANTED = 4;

/**
 * stride: pixels a planted foot moves back per frame, seen from the side. lift: height of the swinging foot. bounce: how far
 * the body sinks when a foot lands. lean: shoulders ahead of the feet. arms: swing of arms and shoulders.
 * windup, lunge: size of the draw-back and of the blow, 1 = the key pose. recover: share of the way back to guard in the
 * last frame of a strike; a heavy man takes longer.
 */
export const MOTION_STYLES = Object.freeze({
  standard: Object.freeze({ stride: 4, lift: 3, bounce: 1, lean: 1, arms: 1, windup: 1, lunge: 1, recover: 0.6 }),
  light: Object.freeze({ stride: 5, lift: 4, bounce: 1, lean: 2, arms: 1.3, windup: 0.8, lunge: 1.1, recover: 0.8 }),
  heavy: Object.freeze({ stride: 3, lift: 2, bounce: 2, lean: 0, arms: 0.6, windup: 1.25, lunge: 0.9, recover: 0.35 }),
});

const smooth = (t) => t * t * (3 - 2 * t);
const whole = (value) => Math.round(value) || 0; // no negative zero

/** Where a foot is in one phase of its step: forward of the hips, and above the ground. */
export function footAt(phase, { stride, lift }) {
  const p = ((phase % FRAMES) + FRAMES) % FRAMES, far = stride * PLANTED / 2;
  if (p <= PLANTED) return { forward: far - stride * p, lift: 0 };
  const t = (p - PLANTED) / (FRAMES - PLANTED);
  return { forward: far * (2 * smooth(t) - 1), lift: lift * Math.sin(Math.PI * t) };
}

/** How far the body sinks: most just after a foot lands, least when the legs pass each other. Twice per cycle. */
export const sinkAt = (frame, bounce) => bounce * (1 + Math.cos((frame / FRAMES) * 4 * Math.PI - 0.5)) / 2;

/** Step tables in the form of stepsOf (rig.js). Steps on the screen are whole pixels, so planted feet move evenly. */
function gaitSteps(style) {
  const feet = Array.from({ length: FRAMES }, (_, phase) => footAt(phase, style));
  const slant = Math.max(1, whole(style.stride * 0.6)) / style.stride;
  const still = feet.map(() => 0);
  const depth = (toViewer) => feet.map((foot) => whole(toViewer * foot.forward / 8));
  const across = (scale) => feet.map((foot) => whole(-foot.forward * scale));
  return {
    S: { x: still, y: depth(1), base: 5, ground: [40, 40] },
    SW: { x: across(slant), y: still, base: 7, ground: [40, 41] },
    W: { x: across(1), y: still, base: 1, ground: [41, 41] },
    NW: { x: across(slant), y: still, base: 7, ground: [40, 41] },
    N: { x: still, y: depth(-1), base: 5, ground: [40, 40] },
    forward: feet.map((foot) => foot.forward * 0.875),
  };
}

function walkFrames({ rest }, style) {
  const [out, height] = rest.walkLeft ?? [];
  return Array.from({ length: FRAMES }, (_, frame) => {
    const swing = Math.cos((frame / FRAMES) * 2 * Math.PI) * style.arms;
    const bob = whole(sinkAt(frame, style.bounce));
    const [f, r, z] = rest.rh;
    const pose = { bob, swing, lean: style.lean + (rest.lean ?? 0), rh: [f + 1.5 * swing, r, z - bob - 0.8 * swing] };
    if (rest.walkLeft) pose.lh = [1 - 5 * swing, out, height - bob + Math.abs(swing)];
    return pose;
  });
}

const REST = { drop: 0, lean: 0, hip: 0, twist: 0, head: 0, slide: 0, kneesOut: 0.35 };
/** A pose between two others; t may leave 0..1 to exaggerate. Words, such as a grip, come from the first. */
export function between(a, b, t) {
  const pose = {};
  for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (name === 'views') continue;
    const from = a[name] ?? REST[name] ?? b[name], to = b[name] ?? REST[name] ?? from;
    if (typeof from === 'number' && typeof to === 'number') pose[name] = from + (to - from) * t;
    else if (Array.isArray(from) && Array.isArray(to)) pose[name] = from.map((value, i) => value + (to[i] - value) * t);
    else pose[name] = from;
  }
  // A view with its own values blends them with the plain pose of the other key.
  const views = new Set([...Object.keys(a.views ?? {}), ...Object.keys(b.views ?? {})]);
  if (views.size) {
    const seen = ({ views: own, ...plain }, dir) => ({ ...plain, ...own?.[dir] });
    pose.views = Object.fromEntries([...views].map((dir) => [dir, between(seen(a, dir), seen(b, dir), t)]));
  }
  return pose;
}

/** Six frames from guard, draw-back and blow. The blow lands in frame 4, where the simulation deals its damage. */
export function strikeFrames([guard, drawn, blow], style) {
  const back = between(guard, drawn, style.windup), hit = between(guard, blow, style.lunge);
  return [guard, between(guard, back, 0.6), back, between(back, hit, 0.8), hit, between(hit, guard, style.recover)];
}

/** `character` walking and striking by rule. keys: the frames of its own attack that serve as guard, draw-back and blow. */
export function withMotion(character, style, keys = [0, 2, 4]) {
  const { walk, attack } = character.clips;
  return {
    ...character,
    steps: gaitSteps(style),
    lift: Array.from({ length: FRAMES }, (_, phase) => whole(footAt(phase, style).lift)),
    clips: {
      ...character.clips,
      walk: { ...walk, frames: walkFrames(character, style) },
      attack: { ...attack, frames: strikeFrames(keys.map((i) => attack.frames[i]), style) },
    },
  };
}
