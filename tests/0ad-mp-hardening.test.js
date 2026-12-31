// Protects multiplayer interceptor target snapshotting, nested command faction scoping and pre-tactics checksum compatibility.
// Covers mpSession.js, commandBus.js and stateChecksum.js.
import { expect, test } from 'bun:test';
import { installMultiplayerInterceptor } from '../js/net/mpSession.js';
import { executeCommand, withCompanyContext } from '../js/simulation/core/commandBus.js';
import { stateChecksum } from '../js/simulation/core/save/stateChecksum.js';

test('missing and null tactics preserve the pre-tactics checksum', () => {
  const faction = { id: 1 };
  const state = { civFactions: [faction] };
  expect(stateChecksum(state)).toBe(448732917);
  faction.tactics = null;
  faction.aiState = { tactics: null };
  expect(stateChecksum(state)).toBe(448732917);
});

for (const campaign of [false, true]) {
  test(`${campaign ? 'campaign' : 'rival'} tactics survive JSON reload and affect checksum`, () => {
    const tactics = { state: 'STAGING', targetX: null, peakArmy: 8 };
    const faction = campaign ? { aiState: { tactics } } : { tactics };
    const state = { civFactions: [faction] };
    const original = stateChecksum(state);
    expect(stateChecksum(JSON.parse(JSON.stringify(state)))).toBe(original);
    for (const patch of [{ state: 'ATTACKING' }, { targetX: 0 }, { peakArmy: 9 }]) {
      const saved = { ...tactics };
      Object.assign(tactics, patch);
      expect(stateChecksum(state)).not.toBe(original);
      Object.assign(tactics, saved);
    }
  });
}

for (const [name, key, value] of [['civSetStance', 'stance', 'passive'], ['civSetFormation', 'formation', 'line']]) {
  test(name + ` snapshots omitted targets without overriding explicit IDs or previews`, () => {
    const sent = [];
    const game = { state: { civSelectedUnitIds: [3, 5] }, [name]: () => 'preview' };
    installMultiplayerInterceptor({ game, mp: {
      isActiveGame: () => true,
      submitCommand: (cmd, args) => sent.push([cmd, args]),
    } });
    const opts = { [key]: value };
    game[name](null, value);
    game[name](opts);
    game[name]([9], value);
    game[name]({ ...opts, unitIds: [] });
    expect(game[name]({ ...opts, dryRun: true })).toBe('preview');
    game.state.civSelectedUnitIds.push(7);
    expect(opts).not.toHaveProperty('unitIds');
    expect(sent).toEqual([
      [name, [[3, 5], value]],
      [name, [{ ...opts, unitIds: [3, 5] }]],
      [name, [[9], value]],
      [name, [{ ...opts, unitIds: [] }]],
    ]);
  });
}

test('nested commands inherit or override faction scope and restore it even on errors', () => {
  const state = { company: {} };
  const game = { state, civSetStance: () => state._activeFactionId };
  const run = (meta) => executeCommand(game, 'civSetStance', [], meta);
  expect(run({ factionId: 0 })).toBe(0);
  expect(state).not.toHaveProperty('_activeFactionId');
  withCompanyContext(state, null, () => {
    expect(run()).toBe(2);
    expect(run({ factionId: null })).toBeNull();
    game.civSetStance = () => { throw new Error('faction ' + state._activeFactionId); };
    expect(() => run({ factionId: 4 })).toThrow('faction 4');
    expect(state._activeFactionId).toBe(2);
  }, undefined, 2);
  expect(state).not.toHaveProperty('_activeFactionId');
  expect(() => run({ factionId: 5 })).toThrow('faction 5');
  expect(state).not.toHaveProperty('_activeFactionId');
});
