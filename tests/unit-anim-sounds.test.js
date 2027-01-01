// Protects full unit x pose and animal x clip sound coverage, frame-lock triggers, mute/pause/off-screen culling and cooldowns.
// Covers js/audio/unitAnimSfx.js and extended js/audio/wildlifeSfx.js.
import { test, expect } from 'bun:test';

// Run fake AudioContext/window/localStorage inside an isolated subprocess.
test('all unit and animal animations have sound cues with frame-locks and anti-spam rules', () => {
  const result = Bun.spawnSync([process.execPath, import.meta.dir + '/fixtures/unit-anim-sounds.fixture.mjs']);
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  expect(result.stdout.toString()).toContain('unit-anim-sounds.test.js OK');
});
