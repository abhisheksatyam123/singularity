// Protects immediate player defeat when wiped out and rival elimination leaving remaining factions fighting until one survives.
// Covers civVictory.js and campaignCiv.js.
import { test, expect, describe } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { evaluateCivVictory, getCivScenarioObjectives, ECONOMIC_HOLD_TICKS, DEFEAT_GRACE_TICKS } from '../js/simulation/civ/ai/civVictory.js';
import { tickCampaignVillagerGrowth } from '../js/simulation/civ/economy/campaignCiv.js';

const world = (rivals) => Game.create({ scenario: 'human_history_10k', seed: 1, rivals });
const wipe = (state, f, { keepCentre = false } = {}) => {
  state.civUnits = state.civUnits.filter((u) => u.factionId !== f.id);
  if (!keepCentre) state.civBuildings = state.civBuildings.filter((b) => !(b.factionId === f.id && b.typeId === 'civic_center'));
};

describe('defeat', () => {
  for (const rivals of [2, 3]) {
    test('a player with nothing left loses at once, with ' + rivals + ' rivals still fighting', () => {
      const { state } = world(rivals);
      expect(state.civFactions.length).toBe(rivals + 1);
      wipe(state, state.civFactions[0]);
      evaluateCivVictory(state);
      expect(state.civFactions[0].defeatedTick).toBe(state.tick);
      expect(state.civVictory.defeatedFactionId).toBe(1);
      expect(state.civVictory.winnerFactionId).not.toBe(1);
      expect(state.civVictory.victoryType).toBe('conquest');
    });

    test('a beaten rival is out but the match goes on until one side is left (' + rivals + ' rivals)', () => {
      const { state } = world(rivals);
      for (const [i, f] of state.civFactions.slice(1).entries()) {
        wipe(state, f);
        evaluateCivVictory(state);
        expect(f.defeatedTick).not.toBeUndefined();
        expect(Boolean(state.civVictory)).toBe(i === rivals - 1);
      }
      expect(state.civVictory.winnerFactionId).toBe(1);
    });
  }

  test('both sides wiped out ends without a winner', () => {
    const { state } = world(1);
    for (const f of state.civFactions) wipe(state, f);
    evaluateCivVictory(state);
    expect(state.civVictory).toMatchObject({ winnerFactionId: null, victoryType: 'draw' });
  });

  test('with a civic centre but nobody left there is a grace time, and a newcomer in it saves the town', () => {
    const { state } = world(1);
    const rival = state.civFactions[1];
    wipe(state, rival, { keepCentre: true });
    rival.stockpile.food = 0;
    evaluateCivVictory(state);
    state.tick += DEFEAT_GRACE_TICKS - 1;
    evaluateCivVictory(state);
    expect(rival.defeatedTick).toBeUndefined();
    rival.stockpile.food = 100;
    tickCampaignVillagerGrowth(state);
    expect(state.civUnits.filter((u) => u.factionId === rival.id).length).toBe(1);
    state.tick += 10;
    evaluateCivVictory(state);
    expect(rival.nobodySinceTick).toBeUndefined();
    wipe(state, rival, { keepCentre: true });
    evaluateCivVictory(state);
    state.tick += DEFEAT_GRACE_TICKS;
    evaluateCivVictory(state);
    expect(state.civVictory.winnerFactionId).toBe(1);
  });

  test('games without technology locks keep the old rules', () => {
    const { state } = world(2);
    delete state.history10k.techLocks;
    wipe(state, state.civFactions[0]);
    evaluateCivVictory(state);
    expect(state.civVictory ?? null).toBeNull();
    expect(state.civFactions[0].defeatedTick).toBeUndefined();
  });
});

describe('economic victory with technology locks', () => {
  const rich = (eraIndex) => {
    const game = world(1);
    const rival = game.state.civFactions[1];
    Object.assign(rival, { eraIndex });
    rival.stockpile.science = 1e6;
    delete game.state.history10k.lastEra; // a match through all ages
    return { game, state: game.state, rival };
  };

  test('not in the Modern Age, and not in the AI Age without the Singularity Core', () => {
    for (const era of [6, 7]) {
      const { state } = rich(era);
      evaluateCivVictory(state);
      state.tick += ECONOMIC_HOLD_TICKS * 2;
      expect(evaluateCivVictory(state).winner).toBeNull();
    }
  });

  test('in the AI Age it takes the Core technology held for a while, and survives a reload', () => {
    const { game, state, rival } = rich(7);
    rival.unlockedTechs.push('singularity_core');
    evaluateCivVictory(state);
    state.tick += ECONOMIC_HOLD_TICKS / 2;
    expect(evaluateCivVictory(state).byFaction[String(rival.id)].economicPct).toBe(75);
    const loaded = Game.deserialize(game.serialize()).state;
    expect(loaded.civVictory ?? null).toBeNull();
    loaded.tick += ECONOMIC_HOLD_TICKS / 2;
    evaluateCivVictory(loaded);
    expect(loaded.civVictory).toMatchObject({ winnerFactionId: rival.id, victoryType: 'economic' });
  });

  test('the clock resets when the civic centre or the condition is lost, warns the player, ignores the bankroll', () => {
    const { state, rival } = rich(7);
    rival.unlockedTechs.push('singularity_core');
    evaluateCivVictory(state);
    expect(rival.economicHoldSinceTick).toBe(state.tick);
    expect(state.civFloatingEvents.some((e) => e.type === 'victory_warning' && e.factionId === rival.id)).toBe(true);
    expect(getCivScenarioObjectives(state, 1).some((o) => o.id === 'rival_economic_' + rival.id)).toBe(true);
    const centre = state.civBuildings.find((b) => b.factionId === rival.id && b.typeId === 'civic_center');
    centre.hp = 0;
    evaluateCivVictory(state);
    expect(rival.economicHoldSinceTick).toBeUndefined();
    centre.hp = 100;
    rival.stockpile.science = 0;
    rival.transitDeliveries = 50; // the bankroll alone is far above 5000 gold
    evaluateCivVictory(state);
    expect(rival.economicHoldSinceTick).toBeUndefined();
    rival.stockpile.science = 1e6;
    for (const lose of [() => { rival.eraIndex = 6; }, () => { rival.unlockedTechs = []; }]) {
      Object.assign(rival, { eraIndex: 7, unlockedTechs: ['singularity_core'] });
      evaluateCivVictory(state);
      expect(rival.economicHoldSinceTick).not.toBeUndefined();
      lose();
      evaluateCivVictory(state);
      expect(rival.economicHoldSinceTick).toBeUndefined();
    }
  });

  test('old games still win with 3000 science in the Modern Age', () => {
    const { state, rival } = rich(6);
    delete state.history10k.techLocks;
    evaluateCivVictory(state);
    expect(state.civVictory).toMatchObject({ winnerFactionId: rival.id, victoryType: 'economic' });
  });
});
