// Protects travelling gust periodicity, bounded shared wind poses and wind bypass for distant or dead trees.
// Covers treeWind.js.
import { test, expect } from 'bun:test';
import { TREE_PRESETS, windPose, drawWindTree } from '../js/renderer/civ/treeWind.js';

test('gust passes between world positions, settles and has bounded shared poses', () => {
  for (const p of Object.values(TREE_PRESETS)) {
    const frames = Array.from({ length: 96 }, (_, i) => windPose(p, 0, 0, i / 10));
    expect(frames).toContain(0);
    expect(Math.max(...frames)).toBeGreaterThan(1);
    expect(new Set(frames).size).toBeLessThanOrEqual(5);
    for (let i = 0; i < 96; i++) {
      expect(windPose(p, 58, 0, (i + 10) / 10)).toBe(frames[i]);
      expect(windPose(p, 0, 232, (i + 10) / 10)).toBe(frames[i]);
    }
  }
});

test('distant and dead trees bypass wind before any canvas or atlas access', () => {
  expect(drawWindTree(null, 'tree:oak', {}, {}, 0, 0, 0.4, 1)).toBe(false);
  expect(drawWindTree(null, 'tree:dead_gnarled_tree', {}, {}, 0, 0, 2, 1)).toBe(false);
});
