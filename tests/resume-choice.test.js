// What a campaign address does when a save exists: nothing to ask, Continue, a broken save, and an address that asks
// for another world than the saved one. Nothing here writes a save.
import { describe, expect, test } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { addressDifferences, planResume, yearText } from '../js/ui/windows/system/resumeChoice.js';

const load = (data) => Game.deserializeAsync(data);
const campaign = Game.create({ scenario: 'human_history_10k', seed: 7, rivals: 2, rivalDifficulty: 'normal' });
const data = campaign.serialize();
const slot = (name, over = {}) => ({ slot: name, status: 'ok', data, meta: { savedAt: 1000 }, ...over });

describe('resume choice', () => {
  test('no save: nothing to ask', async () => {
    expect(await planResume({ slots: [{ slot: 'autosave', status: 'empty' }], load, want: {} })).toEqual({ kind: 'none' });
  });

  test('a campaign save offers Continue with its year, age and time', async () => {
    const plan = await planResume({ slots: [slot('autosave')], load, want: { seed: 7, rivals: 2, rivalDifficulty: 'normal' } });
    expect(plan.kind).toBe('continue');
    expect(plan.differences).toEqual([]);
    expect(plan.savedAt).toBe(1000);
    expect(plan.campaign).toMatchObject({ age: 'Stone Age', seed: 7, rivals: 2, rivalDifficulty: 'normal' });
    expect(yearText(plan.campaign.year)).toBe('8000 BCE');
    expect(plan.game.state.civUnits.length).toBe(campaign.state.civUnits.length);
  });

  test('the newest save that loads wins', async () => {
    const plan = await planResume({ slots: [slot('autosave'), slot('auto-2', { meta: { savedAt: 2000 } })], load, want: {} });
    expect(plan.slot).toBe('auto-2');
    const fallback = await planResume({ slots: [slot('autosave', { data: '{broken', meta: { savedAt: 3000 } }), slot('auto-1')], load, want: {} });
    expect([fallback.kind, fallback.slot, fallback.skipped]).toEqual(['continue', 'auto-1', 1]);
  });

  test('damaged and incompatible saves are reported, never continued', async () => {
    const damaged = await planResume({ slots: [{ slot: 'autosave', status: 'corrupt', meta: null }], load, want: {} });
    expect(damaged.kind).toBe('broken');
    const old = JSON.stringify({ ...JSON.parse(data), version: 99 });
    const incompatible = await planResume({ slots: [slot('autosave', { data: old })], load, want: {} });
    expect(incompatible.kind).toBe('broken');
    expect(incompatible.reason).toContain('version');
  });

  test('an address with other settings says so', async () => {
    const plan = await planResume({ slots: [slot('autosave')], load, want: { seed: 3, rivals: 1, rivalDifficulty: 'hard' } });
    expect(plan.differences).toEqual(['seed 3 (saved: 7)', '1 rival (saved: 2)', 'hard difficulty (saved: normal)']);
    expect(addressDifferences(plan.campaign, {})).toEqual([]);
  });
});
