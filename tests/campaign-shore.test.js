// Protects corner-contact water blocking, noise-puddle removal and dry opening unit placement with no tiny stranded islands.
// Covers campaignShore.js, map.js and tileWater.js.
import { test, expect } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { cleanCampaignShore } from '../js/simulation/world/campaignShore.js';
import { createMap } from '../js/simulation/world/map.js';
import { isDryFooting } from '../js/simulation/civ/units/tileWater.js';

test('corner contact is not an escape; narrow connected paths survive', () => {
  const map = createMap(14, 14);
  for (const [i, t] of map.tiles.entries()) {
    const x = i % 14, y = Math.floor(i / 14);
    if (x >= 5 && !(y === 7 && x <= 9) && !(x === 10 && y === 8)) t.terrain = 'water';
  }
  expect(cleanCampaignShore(map, false)).toBe(1);
  expect(map.tiles[8 * 14 + 10].terrain).toBe('water');
  expect(map.tiles[7 * 14 + 9].terrain).toBe('grass');
});

test('remove noise puddles without filling connected water', () => {
  const map = createMap(14, 14);
  for (let y = 0; y < 14; y++) map.tiles[y * 14 + 5].terrain = 'water';
  map.tiles[80].terrain = 'water';
  expect(cleanCampaignShore(map, true)).toBe(1);
  expect(map.tiles[80].terrain).toBe('grass');
  expect(map.tiles.filter(t => t.terrain === 'water')).toHaveLength(14);
});

test('generated campaigns have dry opening units and no tiny stranded islands', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const game = Game.create({ scenario: 'human_history_10k', seed });
    const { map, civUnits } = game.state;
    expect(civUnits.length).toBeGreaterThan(0);
    expect(civUnits.every(u => isDryFooting(map, u.x, u.y))).toBe(true);
    expect(cleanCampaignShore(map, false)).toBe(0);
    if (seed === 1) {
      const water = m => m.tiles.map(t => t.terrain === 'water' ? 1 : 0).join('');
      expect(water(Game.deserialize(game.serialize()).state.map)).toBe(water(map));
    }
  }
});
