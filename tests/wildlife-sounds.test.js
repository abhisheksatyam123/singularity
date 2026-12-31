// Protects wildlife audio mute, pause, off-screen culling and cooldown rules via tests/fixtures/wildlife-sounds.fixture.mjs.
// Covers js/audio/wildlifeSfx.js.
import { test, expect } from 'bun:test';

// Keep the fake window, localStorage and AudioContext out of the shared test process.
test('wildlife effects respect mute, pause, visibility and cooldowns', () => {
  const result = Bun.spawnSync([process.execPath, import.meta.dir + '/fixtures/wildlife-sounds.fixture.mjs']);
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  expect(result.stdout.toString()).toContain('wildlife-sounds.test.js OK');
});
