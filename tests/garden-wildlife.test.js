// Protects garden wildlife pixel validity and opening civic center species counts by day and night (fireflies).
// Covers civWildlife.js, pixelSprites.js and ambientPlacement.js.
import { test, expect } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { appendCivWildlife, wildlifePixelKey } from '../js/renderer/civ/civWildlife.js';
import { pixelRows, paletteColour } from '../js/renderer/civ/pixelSprites.js';
import { isWalkableTile } from '../js/renderer/civ/ambientPlacement.js';

const kinds = ['peacock', 'squirrel', 'parrot', 'butterfly', 'firefly'];
test('all garden frames resolve to colored pixels', () => {
  for (const kind of kinds) {
    const frames = new Set();
    for (let i = 0; i < 4; i++) {
      const key = kind + ':idle' + i, rows = pixelRows(key);
      expect(rows?.length).toBeGreaterThan(0);
      frames.add(rows.join(''));
      for (const ch of new Set(rows.join(''))) if (ch !== '.') expect(paletteColour(ch, key)).toBeTruthy();
    }
    expect(frames.size).toBeGreaterThan(1);
  }
});

test('opening civic center draws four species by day and fireflies at night', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const state = Game.create({ scenario: 'human_history_10k', seed }).state;
    const cc = state.civBuildings[0], cx = cc.x + 1, cy = cc.y + 1;
    const before = JSON.stringify(state.civBuildings);
    for (const nightAlpha of [0, 1]) {
      const list = [], air = appendCivWildlife(state, list, {
        buildings: state.civBuildings, units: state.civUnits, camera: { zoom: 1 }, nightAlpha,
        tileBounds: { minTx: cx - 16, maxTx: cx + 16, minTy: cy - 16, maxTy: cy + 16 },
        project: (x, y) => ({ x: 640 + (x - cx - y + cy) * 32, y: 360 + (x - cx + y - cy) * 16 }),
      });
      const keys = [...list.map(it => wildlifePixelKey(it.animal)), ...air.map(it => it.key)];
      for (const kind of kinds) expect(keys.some(key => key.startsWith(kind + ':idle')), seed + ' ' + kind + ' ' + keys.join(',')).toBe(kind !== 'firefly' || !!nightAlpha);
      for (const { animal: a } of list) if (kinds.includes(a.kind)) expect(isWalkableTile(state.map, a.x, a.y)).toBe(true);
    }
    expect(JSON.stringify(state.civBuildings)).toBe(before);
  }
});
