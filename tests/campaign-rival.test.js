// Protects deterministic campaign rival spawning and ensures the default human_history_10k campaign remains rival-free unless requested.
// Covers campaignRival.js, civRivalAi.js, campaignResearch.js and civLivestock.js.
import { describe, expect, test } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import {
  CAMPAIGN_AI_DIFFICULTY,
  CAMPAIGN_AI_STRATEGIES,
  spawnCampaignRival,
  runCivAiFaction,
  pickNextCampaignTech,
} from '../js/simulation/civ/ai/campaignRival.js';
import { tickCivRivalAi } from '../js/simulation/civ/ai/civRivalAi.js';
import { campaignTechById, campaignTechs } from '../js/config/civ/campaignResearch.js';
import { livestockCount } from '../js/simulation/civ/economy/civLivestock.js';
import { advanceHistoryYear } from '../js/simulation/world/wildernessMap.js';
import { syncCampaignCivEra } from '../js/simulation/civ/economy/campaignCiv.js';
import { placeCivBuilding } from '../js/simulation/civ/units/civUnits.js';
import { ensureQuarryResources, getQuarryMinerals, getQuarryRateMult, tickCivTreeRegrowth } from '../js/simulation/civ/economy/civMining.js';
import { materializeTreeResource, clearTreesInFootprint, getTreeGrove, syncHarvestedTree } from '../js/simulation/civ/economy/civTrees.js';

function snapshotState(state) {
  return {
    tick: state.tick,
    factions: (state.civFactions || []).map((f) => ({
      id: f.id,
      isPlayer: Boolean(f.isPlayer),
      strategy: f.aiStrategy || null,
      eraIndex: f.eraIndex,
      eraId: f.eraId,
      unlockedTechs: [...(f.unlockedTechs || [])],
      activeResearch: f.activeResearch ? { ...f.activeResearch } : null,
      stockpile: {
        wood: Math.round((Number(f.stockpile?.wood) || 0) * 100) / 100,
        food: Math.round((Number(f.stockpile?.food) || 0) * 100) / 100,
        stone: Math.round((Number(f.stockpile?.stone) || 0) * 100) / 100,
        iron: Math.round((Number(f.stockpile?.iron) || 0) * 100) / 100,
        oil: Math.round((Number(f.stockpile?.oil) || 0) * 100) / 100,
      },
      livestock: f.livestock ? { ...f.livestock } : { dog: 0, ox: 0, horse: 0 },
      aiFirstAttackTick: f.aiState?.firstAttackTick ?? null,
    })),
    buildings: (state.civBuildings || []).map((b) => ({
      id: b.id,
      factionId: b.factionId,
      typeId: b.typeId,
      x: b.x,
      y: b.y,
      completed: Boolean(b.completed),
      hp: b.hp,
    })),
    units: (state.civUnits || []).map((u) => ({
      id: u.id,
      factionId: u.factionId,
      typeId: u.typeId,
      x: Math.round((Number(u.x) || 0) * 100) / 100,
      y: Math.round((Number(u.y) || 0) * 100) / 100,
      hp: Math.round((Number(u.hp) || 0) * 100) / 100,
      action: u.action,
    })),
  };
}

describe('campaign rival AI', () => {
  test('default human_history_10k campaign still has no rival', () => {
    const g = Game.create({ scenario: 'human_history_10k', seed: 42 });
    expect(g.state.civFactions.length).toBe(1);
    expect(g.state.civFactions[0].isPlayer).toBe(true);
    for (let i = 0; i < 60; i++) g.step();
    expect(g.state.civFactions.length).toBe(1);
  });

  test('spawnCampaignRival places rival deterministically with same start as player', () => {
    const g1 = Game.create({ scenario: 'human_history_10k', seed: 7 });
    const g2 = Game.create({ scenario: 'human_history_10k', seed: 7 });
    const r1 = spawnCampaignRival(g1.state);
    const r2 = spawnCampaignRival(g2.state);

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r1.reachable).toBe(true);
    expect(r1.faction.capitalX).toBe(r2.faction.capitalX);
    expect(r1.faction.capitalY).toBe(r2.faction.capitalY);
    expect(r1.strategy).toBe(r2.strategy);
    expect(Object.keys(CAMPAIGN_AI_STRATEGIES)).toContain(r1.strategy);

    const player = g1.state.civFactions[0];
    const dist = Math.hypot(r1.faction.capitalX - player.capitalX, r1.faction.capitalY - player.capitalY);
    expect(dist).toBeGreaterThanOrEqual(16);
    expect(dist).toBeLessThanOrEqual(52);

    expect(r1.faction.eraIndex).toBe(0);
    expect(r1.faction.stockpile.wood).toBe(120);
    expect(r1.faction.stockpile.food).toBe(120);
    expect(r1.faction.stockpile.stone).toBe(60);
    expect(r1.faction.stockpile.gold).toBe(player.stockpile.gold); // the same bankroll as the player's treasury
    expect(player.stockpile.gold).toBeGreaterThan(100000);
    expect(r1.villagers.length).toBe(5);
    expect(r1.huts.length).toBe(1);
    expect(r1.civicCenter.typeId).toBe('civic_center');
    expect(r1.civicCenter.completed).toBe(true);
  });

  test('difficulty table defines fair pacing parameters without resource cheats', () => {
    for (const key of ['easy', 'normal', 'hard']) {
      const d = CAMPAIGN_AI_DIFFICULTY[key];
      expect(d).toBeDefined();
      expect(d.minFirstAttackTick).toBeGreaterThan(0);
      expect(d.minAttackSquadSize).toBeGreaterThanOrEqual(3);
      expect(d.retreatHpFraction).toBeGreaterThan(0);
      expect(d.retreatHpFraction).toBeLessThan(1);
      expect(d.resourceBonus).toBeUndefined();
      expect(d.goldBonus).toBeUndefined();
    }
  });

  test('all three strategies order techs differently and never skip prerequisites', () => {
    const g = Game.create({ scenario: 'human_history_10k', seed: 11 });
    const firstPicks = new Set();
    for (const strategyId of ['farmer', 'herder', 'forager_warrior']) {
      const fakeFaction = { id: 99, eraIndex: 0, unlockedTechs: [], aiStrategy: strategyId };
      const picks = [];
      for (let step = 0; step < 12; step++) {
        const next = pickNextCampaignTech(g.state, fakeFaction, strategyId);
        if (!next) break;
        const tech = campaignTechById.get(next.id);
        expect(tech).toBeDefined();
        for (const prereq of tech.prereqs || []) {
          expect(fakeFaction.unlockedTechs).toContain(prereq);
        }
        fakeFaction.unlockedTechs.push(next.id);
        picks.push(next.id);
      }
      expect(picks).toContain('bronze_metallurgy');
      expect(picks).toContain('horse_taming');
      firstPicks.add(picks.slice(0, 3).join('>'));
    }
    expect(firstPicks.size).toBe(3);
  });

  test('tickCivRivalAi never drives the player faction in normal play', () => {
    const g = Game.create({ scenario: 'human_history_10k', seed: 3 });
    spawnCampaignRival(g.state);
    const player = g.state.civFactions[0];
    const rival = g.state.civFactions[1];
    for (let i = 0; i < 48; i++) {
      g.state.tick = i;
      tickCivRivalAi(g.state);
    }
    expect(player.activeResearch).toBeNull();
    expect(player.aiState).toBeUndefined();
    expect(rival.aiState).toBeDefined();
  });

  test('same seed gives identical result twice', () => {
    const run = () => {
      const g = Game.create({ scenario: 'human_history_10k', seed: 19 });
      spawnCampaignRival(g.state, { difficulty: 'normal' });
      const player = g.state.civFactions[0];
      for (let i = 1; i <= 1500; i++) {
        runCivAiFaction(g.state, player, { difficulty: 'normal' });
        g.step();
      }
      return snapshotState(g.state);
    };
    const a = run();
    const b = run();
    expect(a).toEqual(b);
  });

  test('save and reload mid-match continues identically', () => {
    const g1 = Game.create({ scenario: 'human_history_10k', seed: 23 });
    spawnCampaignRival(g1.state, { difficulty: 'normal' });
    const p1 = g1.state.civFactions[0];
    for (let i = 1; i <= 600; i++) {
      runCivAiFaction(g1.state, p1, { difficulty: 'normal' });
      g1.step();
    }

    const saved = g1.serialize();
    const g2 = Game.deserialize(saved);
    const p2 = g2.state.civFactions.find((f) => f && f.isPlayer);

    for (let i = 601; i <= 1400; i++) {
      runCivAiFaction(g1.state, p1, { difficulty: 'normal' });
      g1.step();
      runCivAiFaction(g2.state, p2, { difficulty: 'normal' });
      g2.step();
    }

    expect(snapshotState(g2.state)).toEqual(snapshotState(g1.state));
  });

  test('AI faction tames a nearby wild dog once fire_hearths is unlocked', () => {
    const g = Game.create({ scenario: 'human_history_10k', seed: 5 });
    const spawn = spawnCampaignRival(g.state, { strategy: 'herder', difficulty: 'normal' });
    const rival = spawn.faction;
    rival.unlockedTechs = ['fire_hearths'];
    // Place a wild dog very close to the rival settlement so the villager reaches and tames it quickly.
    if (!Array.isArray(g.state.civGame)) g.state.civGame = [];
    const dogId = 999901;
    g.state.civGame.push({
      id: dogId,
      species: 'dog',
      x: rival.capitalX + 2.5,
      y: rival.capitalY + 1.5,
      hp: 30,
      maxHp: 30,
      state: 'idle',
      vx: 0,
      vy: 0,
    });
    for (let i = 0; i < 600; i++) {
      g.step();
      if (livestockCount(rival, 'dog') >= 1) break;
    }
    expect(livestockCount(rival, 'dog')).toBeGreaterThanOrEqual(1);
  });

  test('campaign AI reaches Bronze Age without free resources (player campaign rules)', () => {
    // Drives faction 1 via runCivAiFaction using exact campaign rules in civUnits.js
    // (no free resources, no direct state edits, real villagers gathering & building).
    const g = Game.create({ scenario: 'human_history_10k', seed: 1 });
    const player = g.state.civFactions[0];
    const startEra = player.eraIndex;
    expect(startEra).toBe(0);

    for (let i = 1; i <= 48000; i++) {
      runCivAiFaction(g.state, player, { strategy: 'farmer', difficulty: 'normal' });
      g.step();
      if (player.eraIndex >= 1) break;
    }

    // Verify campaign research rules were followed (all prereqs unlocked).
    for (const tid of player.unlockedTechs || []) {
      const tech = campaignTechById.get(tid);
      if (!tech) continue;
      for (const p of tech.prereqs || []) {
        expect(player.unlockedTechs).toContain(p);
      }
    }
    expect(player.unlockedTechs).toContain('bronze_metallurgy');
    expect(player.eraIndex).toBeGreaterThanOrEqual(1);
  }, 60000);

  test('quarry_camp provides slow endless stone and unlocks iron/gold near deposit or with tech', () => {
    const g = Game.create({ scenario: 'human_history_10k', seed: 13 });
    const s = g.state;
    const f = s.civFactions[0];
    const cx = 10;
    const cy = 10;
    // Clear any random map deposit near (10,10) so the isolated stone-only assertion is exact.
    for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) { const t = s.map.tiles[(cy+dy)*s.map.width+(cx+dx)]; if (t) delete t.deposit; }
    const q = placeCivBuilding(s, { factionId: f.id, typeId: 'quarry_camp', x: cx, y: cy, completed: true });

    // Stone only when away from iron/gold deposits and without Iron Age techs, while loose ore still lies about
    // (a country with none left gets a trickle: tests/civ-quarry-circle.test.js).
    for (const type of ['iron', 'gold', 'oil']) s.civResources.push({ id: s.nextCivId++, type, x: cx + 30, y: cy, amount: 100 });
    expect(getQuarryMinerals(s, q)).toEqual(['stone']);
    ensureQuarryResources(s);
    const stoneNode = s.civResources.find((r) => r.kind === 'quarry' && r.buildingId === q.id && r.type === 'stone');
    expect(stoneNode).toBeDefined();
    expect(stoneNode.infinite).toBe(true);
    expect(getQuarryRateMult(stoneNode)).toBeLessThan(1); // slower than surface mining

    // Place a wildernessMap iron deposit next to the camp -> iron unlocks immediately.
    const tile = s.map.tiles[cy * s.map.width + (cx + 3)];
    tile.deposit = { type: 'iron', richness: 80, surveyed: false };
    expect(getQuarryMinerals(s, q)).toContain('iron');

    // Gold unlocks via coinage_markets tech.
    f.unlockedTechs = ['coinage_markets'];
    expect(getQuarryMinerals(s, q)).toContain('gold');
    ensureQuarryResources(s);
    expect(s.civResources.some((r) => r.kind === 'quarry' && r.buildingId === q.id && r.type === 'gold')).toBe(true);
  });

  test('harvested forest groves regrow slowly while cleared land stays clear', () => {
    const g = Game.create({ scenario: 'human_history_10k', seed: 17 });
    const s = g.state;
    const w = s.map.width;
    const f = s.civFactions[0];
    // Find a forest tile at least 4 tiles from any building.
    let target = null;
    for (let y = 6; y < s.map.height - 6 && !target; y++) {
      for (let x = 6; x < w - 6 && !target; x++) {
        const t = s.map.tiles[y * w + x];
        if (t?.terrain !== 'forest') continue;
        if (Math.hypot(x - f.capitalX, y - f.capitalY) < 8) continue;
        target = { x, y };
      }
    }
    expect(target).not.toBeNull();
    const res = materializeTreeResource(s, target.x, target.y);
    res.amount = 10;
    const maxAmt = res.maxAmount;
    syncHarvestedTree(s, res);
    tickCivTreeRegrowth(s);
    expect(res.amount).toBeGreaterThan(10);
    expect(res.amount).toBeLessThanOrEqual(maxAmt);

    // Cleared land (stage -1) must never regrow.
    clearTreesInFootprint(s, target.x, target.y, 1, 1);
    tickCivTreeRegrowth(s);
    expect(getTreeGrove(s, target.x, target.y)).toBeNull();
  });
});

describe('one age rule for everybody', () => {
  const three = (eraId) => campaignTechs.filter((t) => t.eraId === eraId).slice(0, 3).map((t) => t.id);
  const setup = () => {
    const game = Game.create({ scenario: 'human_history_10k', seed: 3, rivals: 1 });
    const [player, rival] = game.state.civFactions;
    return { game, state: game.state, player, rival };
  };
  const learn = (f, ids) => { for (const id of ids) if (!f.unlockedTechs.includes(id)) f.unlockedTechs.push(id); };

  test('the discoveries open the next age at once, free, and move the calendar with the player', () => {
    const { game, state, player, rival } = setup();
    delete state.history10k.lastEra; // through later ages too
    for (const f of [player, rival]) learn(f, ['bronze_metallurgy']);
    game.step();
    expect([player.eraIndex, rival.eraIndex]).toEqual([1, 1]);
    expect(state.history10k.historicalYear).toBe(-3000);
    const steps = [['bronze_age', 2, -1200], ['iron_classical', 3, 500], ['medieval_feudal', 4, 1500]];
    for (const [eraId, index, year] of steps) {
      for (const f of [player, rival]) {
        learn(f, three(eraId).slice(0, 2));
        f.stockpile.wood = 7;
        f.stockpile.stone = 7;
      }
      game.step();
      expect([player.eraIndex, rival.eraIndex]).toEqual([index - 1, index - 1]); // two of three is not enough
      for (const f of [player, rival]) learn(f, three(eraId));
      game.step();
      expect([player.eraIndex, rival.eraIndex]).toEqual([index, index]);
      expect(state.history10k.historicalYear).toBe(year);
      expect(rival.stockpile.stone).toBeGreaterThanOrEqual(7);
    }
  });

  test('the calendar never opens an age without the discoveries', () => {
    const { game, state, player } = setup();
    learn(player, ['bronze_metallurgy']);
    game.step();
    for (let i = 0; i < 60; i++) advanceHistoryYear(state);
    syncCampaignCivEra(state);
    expect(player.eraIndex).toBe(1);
    expect(state.history10k.historicalYear).toBeLessThan(-1200);
  });

  test('save and reload across an age change continues identically', () => {
    const { game, player, rival } = setup();
    for (const f of [player, rival]) learn(f, ['bronze_metallurgy']);
    game.step();
    for (const f of [player, rival]) learn(f, three('bronze_age'));
    const before = Game.deserialize(game.serialize()); // saved with the age about to change
    game.step();
    before.step();
    const after = Game.deserialize(game.serialize());
    for (const g of [game, before, after]) {
      for (let i = 0; i < 400; i++) g.step();
      expect(g.state.civFactions.map((f) => f.eraIndex)).toEqual([2, 2]);
      expect(g.state.history10k.historicalYear).toBe(game.state.history10k.historicalYear);
    }
    expect(before.stateChecksum()).toBe(game.stateChecksum());
    expect(after.stateChecksum()).toBe(game.stateChecksum());
  });

  test('games without technology locks keep the calendar age for the player', () => {
    const { game, state, player, rival } = setup();
    delete state.history10k.techLocks;
    for (const f of [player, rival]) learn(f, ['bronze_metallurgy', ...three('bronze_age')]);
    game.step();
    game.step();
    expect([player.eraIndex, rival.eraIndex]).toEqual([1, 1]);
    expect(state.history10k.historicalYear).toBeLessThan(-1200);
  });
});

test('oil never runs out for good: Oil Refining turns a quarry into an endless well', () => {
  const state = Game.create({ scenario: 'human_history_10k', seed: 1 }).state;
  const player = state.civFactions[0];
  const cc = state.civBuildings.find((b) => b.typeId === 'civic_center');
  const q = placeCivBuilding(state, { factionId: 1, typeId: 'quarry_camp', x: cc.x + 4, y: cc.y - 6, completed: true });
  state.civResources = state.civResources.filter((r) => r.type !== 'oil');
  for (const t of state.map.tiles) if (t.deposit?.type === 'oil') delete t.deposit;
  state.civResources.push({ id: state.nextCivId++, type: 'oil', x: q.x + 30, y: q.y, amount: 100 }); // not yet run dry
  expect(getQuarryMinerals(state, q)).not.toContain('oil');
  player.unlockedTechs.push('oil_refining');
  ensureQuarryResources(state);
  expect(state.civResources.some((r) => r.kind === 'quarry' && r.type === 'oil' && r.infinite)).toBe(true);
});
