// Protects --start-age accelerated headless starts granting prerequisite techs while keeping starting treasuries equal.
// Covers tools/sim/headless-match.mjs.
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

// Do not run a player AI turn before comparing initial balances: it can already spend gold.
function opening(...args) {
  const output = execFileSync(process.execPath, [
    'tools/sim/headless-match.mjs', '--seed', '1', '--ticks', '1', '--rivals', '2', '--no-ai-player', '--json', ...args,
  ], { cwd: resolve(import.meta.dir, '..'), encoding: 'utf8' });
  return JSON.parse(output);
}

test('accelerated headless starts grant earlier discoveries but preserve every starting treasury', () => {
  const fresh = opening();
  const iron = opening('--start-age', '2');
  expect(fresh.testFixture).toBeNull();
  expect(iron.testFixture.startAge).toBe(2);
  expect(iron.factions).toHaveLength(3);
  for (const faction of iron.factions) {
    expect(faction.eraIndex).toBe(2);
    expect(faction.unlockedTechs).toContain('bronze_metallurgy');
    expect(faction.stockpile.gold).toBe(fresh.factions[0].stockpile.gold);
  }
  expect(iron.summary.skippedPrereqs).toBe(0);
  expect(iron.summary.bugCount).toBe(0);
}, 15000);
