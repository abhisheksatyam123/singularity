// Every campaign technology, from the Stone Age to the Singularity Core, with its requirements met through the
// player's own commands (build, train, gather order, road tool, research). This is a reachability test, not a fair
// game: stock is granted before each command, finished buildings are marked complete at once (buildProgress and
// hp set by hand), and research progress is set to required so the next technology can start. Unit training and
// road jobs are waited out by stepping the game. A requirement nobody can meet shows up by name.
import { test, expect } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { campaignTechs, campaignResearchStatus } from '../js/config/civ/campaignResearch.js';

test('every campaign technology can be reached through player commands', () => {
  const game = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const state = game.state;
  delete state.history10k.lastEra; // through all ages
  const player = state.civFactions[0];
  const known = () => player.unlockedTechs;
  const mine = (list) => (list || []).filter((x) => x.factionId === 1 && x.hp > 0);
  const villagers = () => mine(state.civUnits).filter((u) => u.typeId === 'villager' && u.action !== 'dead');
  const soldiers = () => mine(state.civUnits).filter((u) => u.typeId !== 'villager' && u.action !== 'dead');
  const stock = () => Object.assign(player.stockpile, { wood: 1e5, food: 1e5, stone: 1e5, iron: 1e5, oil: 1e5, science: 1e6, compute: 1e6 });
  const centre = () => mine(state.civBuildings).find((b) => b.typeId === 'civic_center');

  const build = (typeId) => {
    stock();
    const builderIds = villagers().map((u) => u.id);
    const cc = centre();
    for (let r = 3; r <= 24; r++) {
      for (let dy = -r; dy <= r; dy += 1) {
        for (let dx = -r; dx <= r; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !game.civBuild(typeId, cc.x + dx, cc.y + dy, { dryRun: true, builderIds }).ok) continue;
          const res = game.civBuild(typeId, cc.x + dx, cc.y + dy, { builderIds });
          if (!res.ok) continue;
          Object.assign(res.building, { completed: true, buildProgress: res.building.buildWork, hp: res.building.maxHp });
          return true;
        }
      }
    }
    return false;
  };
  const wait = (done, ticks = 4000) => {
    for (let i = 0; i < ticks && !done(); i++) game.step();
    return done();
  };
  const train = (typeId, at, count) => {
    for (let guard = 0; guard < 40 && count() ; guard++) {
      stock();
      const b = mine(state.civBuildings).find((x) => x.typeId === at && x.completed);
      const res = game.civTrain(b.id, typeId);
      if (!res.ok) {
        if (!build('mud_hut')) return res.reason;
        continue;
      }
      wait(() => !(b.trainQueue || []).length);
    }
    return null;
  };

  const failed = [];
  const left = [...campaignTechs];
  for (let pass = 0; left.length && pass < 400; pass++) {
    const tech = left.find((t) => t.prereqs.every((p) => known().includes(p))
      && campaignResearchStatus(state, player, t).missing.every((m) => !/Age/.test(m)));
    if (!tech) break;
    left.splice(left.indexOf(tech), 1);
    for (const id of tech.buildings) {
      if (!mine(state.civBuildings).some((b) => b.typeId === id && b.completed)) build(id);
    }
    if (tech.army) {
      if (!mine(state.civBuildings).some((b) => b.typeId === 'barracks' && b.completed)) build('barracks');
      train('clubman', 'barracks', () => soldiers().length < tech.army);
    }
    // After the army: every enlisted soldier takes a villager with him.
    if (tech.population) train('villager', 'civic_center', () => villagers().length < tech.population);
    if (tech.working) {
      const nodes = state.civResources.filter((r) => r.amount > 0 && r.type === 'wood');
      villagers().slice(0, tech.working).forEach((u, i) => game.civOrder([u.id], { type: 'gather', resourceId: nodes[i % nodes.length].id }));
    }
    if (tech.roads) {
      const cc = centre();
      for (let d = 6; d <= 20 && campaignResearchStatus(state, player, tech).missing.some((m) => m.startsWith('Build roads')); d++) {
        // As the campaign HUD sends it: the selected villagers build the road job.
        const res = game.buildRoad(cc.x - 6, cc.y + d, cc.x + 6, cc.y + d, { builderIds: villagers().map((u) => u.id), roadSurface: 'dirt' });
        if (res.ok) wait(() => !(state.construction?.jobs || []).some((j) => j.kind === 'road' && j.status !== 'done' && j.status !== 'completed'));
      }
    }
    stock();
    const res = game.civResearch(tech.id);
    if (!res.ok) {
      failed.push(tech.id + ': ' + (campaignResearchStatus(state, player, tech).missing.join(', ') || res.reason));
      continue;
    }
    player.activeResearch.progress = player.activeResearch.required;
    if (!wait(() => known().includes(tech.id), 5)) failed.push(tech.id + ': research did not finish');
  }
  expect(failed).toEqual([]);
  expect(left.map((t) => t.id + ': ' + campaignResearchStatus(state, player, t).missing.join(', '))).toEqual([]);
  expect(known()).toContain('singularity_core');
}, 300000);
