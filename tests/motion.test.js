// Protects planted-foot stride velocity, integer-pixel screen sliding and attack reach/guard timing.
// Covers character.js, equipment.js, motion.js and rig.js.
import { expect, test } from 'bun:test';
import '../js/renderer/civ/people/people.js';
import { CHARACTERS } from '../js/renderer/civ/people/character.js';
import { dressed } from '../js/renderer/civ/people/equipment.js';
import { between, footAt, MOTION_STYLES, sinkAt, strikeFrames, withMotion } from '../js/renderer/civ/people/motion.js';
import { rigPose, rigRows } from '../js/renderer/civ/people/rig.js';

const DIRS = ['S', 'SW', 'W', 'NW', 'N'];
const base = dressed(CHARACTERS.get('spearman'), 'iron-sarissa-mail');
const styled = Object.entries(MOTION_STYLES).map(([name, style]) => [name, style, withMotion(base, style)]);

test('a planted foot moves back evenly on the ground, a swinging one comes forward above it, and the step loops', () => {
  for (const style of Object.values(MOTION_STYLES)) {
    for (let p = 0; p < 4; p++) {
      expect(footAt(p + 1, style).forward - footAt(p, style).forward).toBeCloseTo(-style.stride);
      expect(footAt(p, style).lift).toBe(0);
    }
    for (const p of [5, 6, 7]) {
      expect(footAt(p, style).lift).toBeGreaterThan(0);
      expect(footAt(p + 1, style).forward).toBeGreaterThan(footAt(p, style).forward);
    }
    expect(footAt(8, style)).toEqual(footAt(0, style));
    expect(footAt(8 - 1e-6, style).forward).toBeCloseTo(footAt(0, style).forward);
    expect(sinkAt(2, style.bounce)).toBeCloseTo(sinkAt(6, style.bounce)); // both steps alike
  }
});

test('on the screen planted feet slide by whole, equal pixels in every style', () => {
  for (const [name, style, character] of styled) {
    const x = Array.from({ length: 8 }, (_, f) => rigPose('spearman', 'walk', f, 'W', character).legs.find((l) => l.isRight).at);
    for (const at of x) expect(at.every(Number.isInteger), name).toBe(true);
    for (const f of [4, 5, 6, 7]) expect(x[(f + 1) % 8][0] - x[f][0], name).toBe(style.stride); // his right foot is planted from frame 4
  }
});

test('the blow reaches furthest in frame 4 and starts from the usual guard', () => {
  const { frames } = base.clips.attack;
  for (const [name, style, character] of styled) {
    const reach = Array.from({ length: 6 }, (_, f) => -rigPose('spearman', 'attack', f, 'W', character).headAt[0]);
    expect(reach.indexOf(Math.max(...reach)), name).toBe(4);
    expect(reach.indexOf(Math.min(...reach)), name).toBe(2);
    expect(strikeFrames([frames[0], frames[2], frames[4]], style)[0]).toBe(frames[0]);
  }
  expect(between({ drop: 2, rh: [0, 0, 0], lh: -11 }, { lean: 4, rh: [2, 4, 6], lh: -11 }, 0.5)).toEqual({ drop: 1, rh: [1, 2, 3], lh: -11, lean: 2 });
});

test('every generated frame is new, whole and on the ground', () => {
  for (const [name, , character] of styled) for (const [clip, count] of [['walk', 8], ['attack', 6]]) for (const dir of DIRS) {
    const seen = new Set();
    for (let f = 0; f < count; f++) {
      const rows = rigRows('spearman', clip, f, dir, undefined, false, character), at = [name, clip + f, dir].join(' ');
      expect(/[^.]/.test(rows[0]) || rows.some((r) => r[0] !== '.' || r.at(-1) !== '.'), at + ' clipped').toBe(false);
      const lowest = rows.findLastIndex((r) => /[^.]/.test(r));
      expect(rows.length - 1 - lowest, at + ' floats').toBeLessThanOrEqual(2);
      for (const ch of new Set(rows.join(''))) expect(/[ -~]/.test(ch)).toBe(true);
      seen.add(rows.join('\n'));
    }
    expect(seen.size, name + clip + dir).toBe(count);
  }
  expect(CHARACTERS.get('spearman').clips.walk.frames).toBeUndefined(); // the game's own man is untouched
});
