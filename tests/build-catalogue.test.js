// Every campaign building can be reached: it is listed in the build catalogue under a tab, its technology can be
// researched, the game accepts it when the player has age and technology, and no style rule hides the catalogue.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as research from '../js/config/civ/campaignResearch.js';
import { CIV_ERAS } from '../js/config/civ/civRtsEras.js';
import { CIV_BUILDINGS } from '../js/config/civ/civUnits.js';
import { Game } from '../js/simulation/core/game.js';
import { CAMPAIGN_BUILD_TABS, HUD_BUILDINGS } from '../js/ui/hud/civ/data.js';
import { campaignBuildCategoryFor } from '../js/ui/hud/civ/format.js';

const root = resolve(import.meta.dir, '..');
const techs = Object.values(research).find((v) => Array.isArray(v) && v[0]?.eraId);
const buildings = CIV_BUILDINGS.filter((b) => !b.battleLabOnly);
const eraIndex = (id) => CIV_ERAS.findIndex((e) => e.id === id);

describe('build catalogue', () => {
  test('lists every campaign building under one of its tabs', () => {
    const tabs = new Set(CAMPAIGN_BUILD_TABS.map((t) => t.id));
    const missing = buildings.filter((b) => !HUD_BUILDINGS.some((h) => h.id === b.id) || !tabs.has(campaignBuildCategoryFor(b)) || eraIndex(b.eraId) < 0);
    expect(missing.map((b) => b.id)).toEqual([]);
  });

  test('every building technology can be researched, no later than a later age allows', () => {
    const bad = buildings.filter((b) => b.techReq && !techs.some((t) => t.id === b.techReq));
    expect(bad.map((b) => b.id + ' needs ' + b.techReq)).toEqual([]);
  });

  test('the game accepts every building once the player has its age and technology', () => {
    const game = Game.create({ scenario: 'human_history_10k', seed: 1, rivals: 0 });
    const s = game.state, faction = s.civFactions[0];
    faction.eraIndex = 7;
    faction.eraId = CIV_ERAS[7].id;
    faction.unlockedTechs = techs.map((t) => t.id);
    for (const k of ['wood', 'food', 'stone', 'gold', 'iron', 'oil', 'science', 'compute']) faction.stockpile[k] = 100000;
    const refused = [];
    for (const def of buildings) {
      let result = null;
      for (let y = 4; y < s.map.height - 6 && !result?.ok; y += 2) {
        for (let x = 4; x < s.map.width - 6 && !result?.ok; x += 2) result = game.civBuild(def.id, x, y, { dryRun: true, factionId: 1 });
      }
      if (!result?.ok) refused.push(def.id + ': ' + result?.reason);
    }
    expect(refused).toEqual([]);
  }, 60000);

  test('no style rule hides the open catalogue', () => {
    const hiding = [];
    for (const file of ['css/pixelHud.css', 'css/singularityHud.css']) {
      const css = readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!/display\s*:\s*none/.test(body)) continue;
        for (const selector of selectors.split(',')) {
          // hides the whole command bar or the catalogue inside it, without excluding the open state
          if (/\.civ-rts-cmdbar(\s+\.civ-cmd-build)?\s*$/.test(selector.trim()) && !selector.includes(':not(.shud-catalog)')) hiding.push(file + ': ' + selector.trim());
        }
      }
    }
    expect(hiding).toEqual([]);
  });
});
