#!/usr/bin/env bun
/**
 * Test runner: executes every suite under tests/ (each bun:test batch or standalone script in its own process).
 * Run all:     bun run test
 * Run one:     bun test tests/<name>.test.js   (or: bun test -t "<pattern>" tests/<name>.test.js)
 * Plain check: bun tests/<name>.test.mjs       (also combat-regression.mjs and sim-digest.mjs)
 *
 * Kinds of tests:
 * - *.test.js  — bun:test unit and integration suites (headless, fast).
 * - *.test.mjs — standalone scripts using custom check() helpers (exit 1 on failure).
 * - *-browsers.mjs — Playwright real-browser probes (not run by `bun run test`).
 * - sim-digest.mjs — per-tick digest compared with tests/goldens/sim-digest.json (see its header before rewriting).
 * - fixtures/ — shared helpers, fake WebGPU/RTC mocks, and saved baseline data.
 */
import { readdirSync } from 'node:fs';
import path from 'node:path';

const dir = import.meta.dir;
const files = readdirSync(dir).sort();
const bun = process.execPath;
const jobs = [
  ['bun test', [bun, 'test', ...files.filter((f) => f.endsWith('.test.js')).map((f) => path.join(dir, f))]],
  // Plain scripts, not bun:test files.
  ...files.filter((f) => f.endsWith('.test.mjs') || f === 'combat-regression.mjs' || f === 'sim-digest.mjs')
    .map((f) => [f, [bun, path.join(dir, f)]]),
];
const failed = [];
const t0 = performance.now();
for (const [name, cmd] of jobs) {
  console.log('\n== ' + name);
  const r = Bun.spawnSync(cmd, { cwd: path.resolve(dir, '..'), stdout: 'inherit', stderr: 'inherit' });
  if (r.exitCode !== 0) failed.push(name);
}
console.log('\n' + (failed.length ? 'FAILED: ' + failed.join(', ') : 'ALL ' + jobs.length + ' suites passed') + ' (' + ((performance.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(failed.length ? 1 : 0);
