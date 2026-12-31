#!/usr/bin/env bun
/**
 * Headless campaign match runner (AI vs AI or player-passive vs rivals).
 * Imports ZERO browser or renderer code.
 *
 * Usage:
 *   bun tools/sim/headless-match.mjs --seed 1 --ticks 65000 --rivals 1
 *   bun tools/sim/headless-match.mjs --seed 1 --seeds 2 --ticks 20000 --start-age 3 --rivals 1
 *   bun tools/sim/headless-match.mjs --seed 1 --ticks 120000 --strategies herder,farmer --swap-sides --rivals-first
 *   bun tools/sim/headless-match.mjs --seed 1 --seeds 5 --ticks 65000 --rivals 1 --json --out artifacts/matches.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { Game } from '../../js/simulation/core/game.js';
import { CIV_ERAS, CIV_ERA_BY_ID } from '../../js/config/civ/civRtsEras.js';
import { CIV_BUILDINGS, CIV_UNIT_BY_ID, CIV_UNIT_TYPES } from '../../js/config/civ/civUnits.js';
import {
  campaignTechs,
  campaignTechById,
  campaignResearchStatus,
  campaignAgeGate,
} from '../../js/config/civ/campaignResearch.js';
import {
  spawnCampaignRival,
  runCivAiFaction,
  pickNextCampaignTech,
  isMountedCavalryType,
  CAMPAIGN_AI_STRATEGIES,
} from '../../js/simulation/civ/ai/campaignRival.js';
import { getStorageRoom } from '../../js/simulation/civ/economy/civStorage.js';
import { countFactionFarms } from '../../js/simulation/civ/economy/civFarming.js';
import {
  computeFactionPopStats,
  placeCivBuilding,
} from '../../js/simulation/civ/units/civUnits.js';
import { clearTreesInFootprint } from '../../js/simulation/civ/economy/civTrees.js';

const STOCK_KEYS = ['wood', 'food', 'stone', 'gold', 'iron', 'oil', 'science', 'compute'];

function parseArgs(argv) {
  const opts = {
    seed: 1,
    seeds: 1,
    ticks: 65000,
    rivals: 1,
    difficulty: 'normal',
    aiPlayer: true,
    keepCommanders: false,
    strategies: null, // "player,rival": overrides the seeded picks
    swapSides: false, // the two settlements trade places at tick 0
    equalTreasury: false, // test fixture: every rival begins with as much gold as the player's treasury
    saveAt: null, // "tick:file": write the save of that tick (to reproduce a fault from just before it)
    passivePlayer: false, // test fixture: the AI player builds and defends but never raids
    rivalsFirst: false, // the AI player decides after the simulation step instead of before it
    startAge: null,
    json: false,
    out: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--seed' && argv[i + 1] != null) opts.seed = Number(argv[++i]);
    else if (a === '--seeds' && argv[i + 1] != null) opts.seeds = Number(argv[++i]);
    else if (a === '--ticks' && argv[i + 1] != null) opts.ticks = Number(argv[++i]);
    else if (a === '--rivals' && argv[i + 1] != null) opts.rivals = Number(argv[++i]);
    else if (a === '--difficulty' && argv[i + 1] != null) opts.difficulty = argv[++i];
    else if (a === '--start-age' && argv[i + 1] != null) opts.startAge = Math.max(0, Math.min(7, Number(argv[++i])));
    else if (a === '--out' && argv[i + 1] != null) opts.out = argv[++i];
    else if (a === '--json') opts.json = true;
    else if (a === '--ai-player') opts.aiPlayer = true;
    else if (a === '--no-ai-player') opts.aiPlayer = false;
    else if (a === '--keep-commanders') opts.keepCommanders = true;
    else if (a === '--strategies' && argv[i + 1] != null) opts.strategies = argv[++i].split(',');
    else if (a === '--swap-sides') opts.swapSides = true;
    else if (a === '--save-at' && argv[i + 1] != null) opts.saveAt = argv[++i];
    else if (a === '--passive-player') opts.passivePlayer = true;
    else if (a === '--rivals-first') opts.rivalsFirst = true;
    else if (a === '--equal-treasury') opts.equalTreasury = true;
    else if (a === '--help' || a === '-h') {
      console.log('Usage: bun tools/sim/headless-match.mjs [--seed N] [--seeds N] [--ticks N] [--rivals N] [--difficulty easy|normal|hard] [--start-age 0..7] [--ai-player|--no-ai-player] [--keep-commanders] [--passive-player] [--save-at TICK:FILE] [--strategies P,R] [--swap-sides] [--rivals-first] [--equal-treasury] [--json] [--out FILE]');
      process.exit(0);
    }
  }
  return opts;
}

function livestockTotal(faction) {
  const ls = faction?.livestock;
  if (!ls || typeof ls !== 'object') return 0;
  return (Number(ls.dog) || 0) + (Number(ls.ox) || 0) + (Number(ls.horse) || 0);
}

function snapshotStockpile(faction) {
  const out = {};
  const sp = faction?.stockpile || {};
  for (const k of STOCK_KEYS) {
    out[k] = Number.isFinite(Number(sp[k])) ? Math.round((Number(sp[k]) || 0) * 10) / 10 : String(sp[k]);
  }
  return out;
}

function eraIndexOf(eraId) {
  const e = CIV_ERA_BY_ID[eraId];
  return e ? e.index : 0;
}

function placeFixtureBuilding(state, faction, typeId, ox, oy) {
  const def = CIV_BUILDINGS.find((b) => b.id === typeId);
  if (!def) return null;
  const w = Math.max(1, Number(def.footprint?.w) || 2);
  const h = Math.max(1, Number(def.footprint?.h) || 2);
  const mapW = state.map?.width || 112;
  const mapH = state.map?.height || 112;
  const x = Math.max(2, Math.min(mapW - w - 2, Math.round(ox)));
  const y = Math.max(2, Math.min(mapH - h - 2, Math.round(oy)));
  clearTreesInFootprint(state, x, y, w, h);
  return placeCivBuilding(state, { factionId: faction.id, typeId, x, y, completed: true });
}

/** Fairness check: player and first rival trade their whole settlements (buildings, villagers, capital). */
function swapSettlements(state) {
  const [a, b] = state.civFactions || [];
  if (!a || !b) return;
  for (const list of [state.civBuildings, state.civUnits, state.civResources]) {
    for (const item of list || []) {
      if (item?.factionId === a.id) item.factionId = b.id;
      else if (item?.factionId === b.id) item.factionId = a.id;
    }
  }
  [a.capitalX, a.capitalY, b.capitalX, b.capitalY] = [b.capitalX, b.capitalY, a.capitalX, a.capitalY];
  state.civTerritoryDirty = true;
}

/**
 * TEST FIXTURE for `--start-age N`:
 * Sets BOTH sides to era N, unlocks all earlier-age campaign technologies,
 * grants matching storage buildings, and sets an identical fair stockpile.
 */
function applyStartAgeFixture(state, startAge) {
  const era = CIV_ERAS[startAge];
  if (!era) return;
  const priorTechs = campaignTechs
    .filter((t) => eraIndexOf(t.eraId) < startAge)
    .map((t) => t.id);

  // Scale physical stocks, not gold: player gold is also company money. Replacing it
  // with a small goods allowance leaves the original loan and both earned-gold baselines intact
  // but removes the funds to service them. Keep the equal starting treasuries from spawn.
  const fixtureStock = {
    wood: 600 + startAge * 300,
    food: 600 + startAge * 300,
    stone: 500 + startAge * 250,
    iron: startAge >= 2 ? 300 + (startAge - 1) * 350 : 0,
    oil: startAge >= 5 ? 400 + (startAge - 4) * 350 : 0,
    science: startAge >= 6 ? 1000 : 0,
    compute: startAge >= 6 ? 1000 : 0,
  };
  const depotCount = startAge >= 6 ? 6 : (startAge >= 4 ? 4 : (startAge >= 2 ? 2 : 1));

  for (const f of state.civFactions || []) {
    if (!f) continue;
    f.eraIndex = startAge;
    f.eraId = era.id;
    f.unlockedTechs = [...priorTechs];
    f.activeResearch = null;
    if (f.isPlayer && state.history10k) {
      // Keep campaign calendar in step so syncCampaignCivEra never resets player backward.
      const eraStartYears = [-8000, -3000, -500, 500, 1500, 1800, 1945, 2030];
      state.history10k.historicalYear = eraStartYears[startAge] ?? -3000;
      state.history10k.eraId = startAge >= 7 ? 'singularity_epoch' : (startAge >= 6 ? 'silicon_robotics' : (startAge >= 5 ? 'industrial_revolution' : (startAge >= 1 ? 'bronze_iron_age' : 'neolithic_wilderness')));
    }
    const cx = Number(f.capitalX) || 50;
    const cy = Number(f.capitalY) || 50;
    placeFixtureBuilding(state, f, 'storage_pit', cx - 3, cy - 3);
    placeFixtureBuilding(state, f, 'granary', cx + 4, cy - 2);
    for (let d = 0; d < depotCount; d++) {
      placeFixtureBuilding(state, f, 'storage_depot', cx - 5 + (d % 3) * 4, cy + 4 + Math.floor(d / 3) * 3);
    }
    if (startAge >= 1) {
      placeFixtureBuilding(state, f, 'quarry_camp', cx + 5, cy + 2);
      placeFixtureBuilding(state, f, 'barracks', cx - 6, cy + 1);
      f.livestock = { dog: 2, ox: 2, horse: 4 };
    }
    if (!f.stockpile || typeof f.stockpile !== 'object') f.stockpile = {};
    Object.assign(f.stockpile, fixtureStock);
    computeFactionPopStats(state, f.id);
  }
  state.civTerritoryDirty = true;
}

function runSingleMatch(seed, opts) {
  const problems = [];
  const tStart = performance.now();
  let game;
  try {
    game = Game.create({ scenario: 'human_history_10k', seed });
  } catch (err) {
    return {
      seed,
      ticks: 0,
      msPer1000Ticks: 0,
      elapsedMs: 0,
      testFixture: opts.startAge != null ? { startAge: opts.startAge } : null,
      factions: [],
      problems: [{ severity: 'bug', kind: 'exception', tick: 0, message: String(err?.stack || err) }],
    };
  }

  const state = game.state;
  for (let r = 0; r < opts.rivals; r++) {
    try {
      const spawned = spawnCampaignRival(state, { difficulty: opts.difficulty, seedOffset: r });
      if (!spawned.ok) {
        problems.push({
          severity: 'bug',
          kind: 'spawn_failed',
          tick: 0,
          message: 'Failed to spawn rival #' + (r + 1) + ': ' + spawned.reason,
        });
      }
    } catch (err) {
      problems.push({
        severity: 'bug',
        kind: 'exception',
        tick: 0,
        message: 'spawnCampaignRival #' + (r + 1) + ': ' + String(err?.stack || err),
      });
    }
  }

  // Compatibility option: campaign rivals now receive the player's starting treasury at spawn.
  if (opts.equalTreasury) {
    const gold = state.civFactions.find((f) => f?.isPlayer)?.stockpile.gold;
    for (const f of state.civFactions) if (!f.isPlayer && gold > 0) f.stockpile.gold = gold;
  }

  if (opts.swapSides) swapSettlements(state);
  if (opts.strategies) {
    for (let i = 0; i < state.civFactions.length; i++) {
      const id = opts.strategies[i];
      if (!CAMPAIGN_AI_STRATEGIES[id]) continue;
      const f = state.civFactions[i];
      f.aiStrategy = id;
      if (f.aiState) f.aiState.strategy = id;
    }
  }

  if (opts.startAge != null) {
    applyStartAgeFixture(state, opts.startAge);
  }

  const player = (state.civFactions || []).find((f) => f && f.isPlayer) || null;
  // When AI drives player in headless AI-vs-AI mode, disable player-only civCommanders
  // so Quartermaster/Marshal do not asymmetrically drain wood/stone or recall scouts.
  if (opts.aiPlayer && !opts.keepCommanders && player) {
    player.commanders = {
      steward: { mode: 'manual' },
      quartermaster: { mode: 'manual' },
      marshal: { mode: 'manual' },
    };
  }

  const trackers = new Map();
  for (const f of state.civFactions || []) {
    trackers.set(f.id, {
      id: f.id,
      name: f.name,
      isPlayer: Boolean(f.isPlayer),
      strategy: f.aiStrategy || (f.isPlayer ? 'ai_player' : 'unknown'),
      seenTechs: new Set(f.unlockedTechs || []),
      seenEra: Number(f.eraIndex) || 0,
      seenUnitIds: new Set(),
      armies: [], // [tick, soldiers] every 5000 ticks
      eliminatedTick: null, // the civic center is gone: the side is out
      villagerLine: [],
      powerLine: [],
      buildLine: [],
      trainedUnitTypes: new Set(),
      builtBuildingTypes: new Set(),
      timeline: {
        techs: [],
        ages: [{ tick: 0, eraIndex: Number(f.eraIndex) || 0, eraId: f.eraId || 'stone_age' }],
        firstTameTick: null,
        firstMountedTick: null,
        firstAttackTick: null,
      },
      lastResearchId: null,
      lastResearchProgress: -1,
      researchStallTicks: 0,
      idleReadyTechId: null,
      idleResearchReadyTicks: 0,
      majorityIdleTicks: 0,
      foodLowStreak: 0,
      maxFoodLowStreak: 0,
      skippedPrereqs: [],
      reportedResearchStall: false,
      reportedIdleVillagers: false,
      reportedNeg: new Set(),
      reportedNan: new Set(),
    });
  }

  // Record initial units/buildings so we track newly trained/built types cleanly.
  for (const u of state.civUnits || []) {
    const tr = u && trackers.get(u.factionId);
    if (tr) tr.seenUnitIds.add(u.id + ":" + u.typeId);
  }
  for (const b of state.civBuildings || []) {
    const tr = b && trackers.get(b.factionId);
    if (tr && b.typeId) tr.builtBuildingTypes.add(b.typeId);
  }

  const unitMotion = new Map();
  const CHECK_INTERVAL = 100;

  // What became of every unit: the nearest hostile soldier or animal at the moment it vanished.
  const living = new Map();
  const losses = [];
  const noteLosses = (tick) => {
    const now = new Set();
    for (const u of state.civUnits || []) {
      if (!u || u.action === 'dead' || !(u.hp > 0)) continue;
      now.add(u.id);
      living.set(u.id, { f: u.factionId, type: u.typeId, x: u.x, y: u.y });
    }
    for (const [id, u] of living) {
      if (now.has(id)) continue;
      living.delete(id);
      let by = 'other';
      let best = 10;
      for (const e of state.civUnits || []) {
        const d = e.factionId !== u.f && e.typeId !== 'villager' ? Math.hypot(e.x - u.x, e.y - u.y) : Infinity;
        if (d < best) { best = d; by = 'army'; }
      }
      if (by === 'other' && (state.civGame || []).some((a) => a.hp > 0 && a.attack !== 0 && ['lion', 'lioness', 'tiger', 'tigress', 'wolf', 'hyena', 'crocodile', 'bear'].includes(a.species) && Math.hypot(a.x - u.x, a.y - u.y) < 3)) by = 'animal';
      if (by === 'other' && (state.civBuildings || []).some((b) => b.factionId !== u.f && b.typeId === 'civic_center' && Math.hypot(b.x + 1.5 - u.x, b.y + 1.5 - u.y) < 10)) by = 'town';
      losses.push({ tick, factionId: u.f, typeId: u.type, by });
    }
  };
  let victory = null;

  let completedTicks = 0;
  for (let tick = 1; tick <= opts.ticks; tick++) {
    try {
      const drive = () => opts.aiPlayer && player
        && runCivAiFaction(state, player, { difficulty: opts.difficulty, strategy: opts.strategies?.[0] });
      if (opts.passivePlayer && player?.aiState) player.aiState.defendOnly = true;
      if (!opts.rivalsFirst) drive();
      game.step();
      if (opts.rivalsFirst) drive();
      completedTicks = tick;
    } catch (err) {
      problems.push({
        severity: 'bug',
        kind: 'exception',
        tick,
        message: String(err?.stack || err),
      });
      break;
    }

    if (opts.saveAt && tick === Number(opts.saveAt.split(':')[0])) fs.writeFileSync(opts.saveAt.split(':')[1], game.serialize());
    if (tick % 10 === 0) noteLosses(tick);
    if (!victory && state.civVictory) victory = { ...state.civVictory };
    if (tick % CHECK_INTERVAL !== 0 && tick !== opts.ticks) continue;

    for (const b of state.civBuildings || []) {
      const tr = b && trackers.get(b.factionId);
      if (tr && b.typeId && b.hp > 0) tr.builtBuildingTypes.add(b.typeId);
    }

    const vilCounts = new Map();
    const idleVilCounts = new Map();
    const aliveIds = new Set();
    for (const u of state.civUnits || []) {
      if (!u || u.action === 'dead' || (Number(u.hp) || 0) <= 0) continue;
      aliveIds.add(u.id);
      const tr = trackers.get(u.factionId);
      if (tr) {
        if (!tr.seenUnitIds.has(u.id + ":" + u.typeId)) {
          tr.seenUnitIds.add(u.id + ":" + u.typeId);
          tr.trainedUnitTypes.add(u.typeId);
        }
        if (tr.timeline.firstMountedTick == null && isMountedCavalryType(u.typeId)) {
          tr.timeline.firstMountedTick = tick;
        }
        if (u.typeId === 'villager') {
          vilCounts.set(u.factionId, (vilCounts.get(u.factionId) || 0) + 1);
          if (u.action === 'idle' && u.insideBuildingId == null && u.targetResourceId == null && u.targetBuildingId == null && u.targetDeerId == null && u.tameAnimalId == null) {
            idleVilCounts.set(u.factionId, (idleVilCounts.get(u.factionId) || 0) + 1);
          }
        }
      }

      if (u.action === 'walk' && Number.isFinite(u.targetX) && Number.isFinite(u.targetY) && Math.hypot(u.targetX - u.x, u.targetY - u.y) > 1.5) {
        const prev = unitMotion.get(u.id);
        if (prev && Math.hypot(u.x - prev.x, u.y - prev.y) < 0.15) {
          prev.stuckTicks += CHECK_INTERVAL;
          if (prev.stuckTicks >= 800 && !prev.reported) {
            prev.reported = true;
            problems.push({
              severity: 'bug',
              kind: 'stuck_unit',
              tick,
              factionId: u.factionId,
              unitId: u.id,
              message: 'Unit ' + u.id + ' (' + u.typeId + ', faction ' + u.factionId + ') stuck at (' + u.x.toFixed(1) + ', ' + u.y.toFixed(1) + ') walking to (' + u.targetX.toFixed(1) + ', ' + u.targetY.toFixed(1) + ') for ' + prev.stuckTicks + ' ticks',
            });
          }
        } else {
          unitMotion.set(u.id, { x: u.x, y: u.y, stuckTicks: 0, reported: false });
        }
      } else {
        unitMotion.delete(u.id);
      }
    }
    for (const id of Array.from(unitMotion.keys())) {
      if (!aliveIds.has(id)) unitMotion.delete(id);
    }

    for (const f of state.civFactions || []) {
      const tr = trackers.get(f.id);
      if (!tr) continue;

      const activeStrat = f.aiStrategy || (tr.strategy === 'ai_player' ? null : tr.strategy);
      if (activeStrat && tr.strategy === 'ai_player') tr.strategy = activeStrat;

      for (const tid of f.unlockedTechs || []) {
        if (!tr.seenTechs.has(tid)) {
          const techDef = campaignTechById.get(tid);
          if (techDef && Array.isArray(techDef.prereqs)) {
            for (const pre of techDef.prereqs) {
              if (!tr.seenTechs.has(pre)) {
                tr.skippedPrereqs.push({ tick, techId: tid, missingPrereq: pre });
                problems.push({
                  severity: 'bug',
                  kind: 'skipped_prereq',
                  tick,
                  factionId: f.id,
                  message: 'Faction ' + f.id + ' (' + f.name + ') unlocked ' + tid + ' without prereq ' + pre,
                });
              }
            }
          }
          tr.seenTechs.add(tid);
          tr.timeline.techs.push({ tick, techId: tid });
        }
      }

      const eraIdx = Number(f.eraIndex) || 0;
      if (eraIdx > tr.seenEra) {
        tr.seenEra = eraIdx;
        tr.timeline.ages.push({ tick, eraIndex: eraIdx, eraId: f.eraId || CIV_ERAS[eraIdx]?.id || ('era_' + eraIdx) });
      }
      if (tr.timeline.firstTameTick == null && livestockTotal(f) > 0) {
        tr.timeline.firstTameTick = tick;
      }
      if (tr.timeline.firstAttackTick == null && f.aiState?.firstAttackTick != null) {
        tr.timeline.firstAttackTick = f.aiState.firstAttackTick;
      }

      const sp = f.stockpile || {};
      for (const k of STOCK_KEYS) {
        const raw = sp[k];
        if (raw === undefined) continue;
        const num = Number(raw);
        if (!Number.isFinite(num)) {
          if (!tr.reportedNan.has(k)) {
            tr.reportedNan.add(k);
            problems.push({
              severity: 'bug',
              kind: 'nan_resource',
              tick,
              factionId: f.id,
              message: 'Faction ' + f.id + ' (' + f.name + ') resource ' + k + ' is ' + String(raw),
            });
          }
        } else if (num < -0.001) {
          if (!tr.reportedNeg.has(k)) {
            tr.reportedNeg.add(k);
            problems.push({
              severity: 'bug',
              kind: 'negative_resource',
              tick,
              factionId: f.id,
              message: 'Faction ' + f.id + ' (' + f.name + ') resource ' + k + ' is negative (' + num + ')',
            });
          }
        }
      }

      if (tick % 5000 === 0) {
        tr.armies.push([tick, (state.civUnits || []).filter((u) => u && u.factionId === f.id && u.action !== 'dead' && u.hp > 0
          && u.typeId !== 'villager' && CIV_UNIT_BY_ID[u.typeId]?.role !== 'civilian').length]);
        tr.villagerLine.push([tick, vilCounts.get(f.id) || 0]);
        tr.powerLine.push([tick, (state.civUnits || []).reduce((n, u) => n + (u.factionId === f.id && u.hp > 0 && u.typeId !== 'villager' ? Number(CIV_UNIT_BY_ID[u.typeId]?.attack) || 0 : 0), 0)]);
        tr.buildLine.push([tick, (state.civBuildings || []).filter((b) => b.factionId === f.id && b.hp > 0).length]);
      }
      if (tr.eliminatedTick == null && !(state.civBuildings || []).some((b) => b && b.factionId === f.id && b.typeId === 'civic_center' && b.hp > 0)) {
        tr.eliminatedTick = tick;
      }
      const totalV = vilCounts.get(f.id) || 0;
      const foodVal = Number(sp.food) || 0;
      if (tr.eliminatedTick == null && totalV > 0 && foodVal < 20) {
        tr.foodLowStreak += CHECK_INTERVAL;
        if (tr.foodLowStreak > tr.maxFoodLowStreak) tr.maxFoodLowStreak = tr.foodLowStreak;
      } else {
        tr.foodLowStreak = 0;
      }

      const isDriven = Boolean(f.aiState) && (opts.aiPlayer || !f.isPlayer);
      if (isDriven) {
        const ar = f.activeResearch;
        if (ar && ar.techId) {
          tr.idleResearchReadyTicks = 0;
          tr.idleReadyTechId = null;
          if (ar.techId === tr.lastResearchId && ar.progress <= tr.lastResearchProgress) {
            tr.researchStallTicks += CHECK_INTERVAL;
          } else {
            tr.lastResearchId = ar.techId;
            tr.lastResearchProgress = ar.progress;
            tr.researchStallTicks = 0;
          }
          if (tr.researchStallTicks >= 600 && !tr.reportedResearchStall) {
            tr.reportedResearchStall = true;
            problems.push({
              severity: 'bug',
              kind: 'research_stalled',
              tick,
              factionId: f.id,
              message: 'Faction ' + f.id + ' (' + f.name + ') activeResearch ' + ar.techId + ' stalled at ' + ar.progress + '/' + ar.required + ' for ' + tr.researchStallTicks + ' ticks',
            });
          }
        } else {
          tr.lastResearchId = null;
          tr.lastResearchProgress = -1;
          tr.researchStallTicks = 0;
          const savingForAge = !f.isPlayer && !state.history10k?.techLocks && (Number(f.eraIndex) || 0) >= 1 && (Number(f.eraIndex) || 0) < 7 && campaignAgeGate(f).ok;
          const nextTech = pickNextCampaignTech(state, f, activeStrat || 'farmer');
          if (!savingForAge && nextTech && campaignResearchStatus(state, f, nextTech).ok) {
            if (tr.idleReadyTechId === nextTech.id) {
              tr.idleResearchReadyTicks += CHECK_INTERVAL;
            } else {
              tr.idleReadyTechId = nextTech.id;
              tr.idleResearchReadyTicks = 0;
            }
            if (tr.idleResearchReadyTicks >= 1500 && !tr.reportedResearchStall) {
              tr.reportedResearchStall = true;
              problems.push({
                severity: 'bug',
                kind: 'research_stalled',
                tick,
                factionId: f.id,
                message: 'Faction ' + f.id + ' (' + f.name + ') left ready tech ' + nextTech.id + ' unstarted for ' + tr.idleResearchReadyTicks + ' ticks',
              });
            }
          } else {
            tr.idleReadyTechId = null;
            tr.idleResearchReadyTicks = 0;
          }
        }
      }

      const idleV = idleVilCounts.get(f.id) || 0;
      if (totalV > 0 && idleV / totalV >= 0.5) {
        tr.majorityIdleTicks += CHECK_INTERVAL;
        if (tr.majorityIdleTicks >= 1200 && !tr.reportedIdleVillagers) {
          tr.reportedIdleVillagers = true;
          problems.push({
            severity: 'warn',
            kind: 'idle_villagers',
            tick,
            factionId: f.id,
            message: 'Faction ' + f.id + ' (' + f.name + ') had ' + idleV + '/' + totalV + ' villagers idle for ' + tr.majorityIdleTicks + ' ticks; room ' + Object.entries(getStorageRoom(state, f.id)).filter(([k]) => ['wood', 'food', 'stone', 'gold', 'iron', 'oil'].includes(k)).map(([k, v]) => k + '=' + Math.round(v)).join(' ') + '; stopped by a full store ' + state.civUnits.filter((u) => u.factionId === f.id && u.typeId === 'villager' && u.action === 'idle' && u.storageBlocked).length,
          });
        }
      } else {
        tr.majorityIdleTicks = 0;
      }
    }
  }

  const elapsedMs = performance.now() - tStart;
  const msPer1000Ticks = completedTicks > 0 ? Math.round((elapsedMs / completedTicks) * 1000) : 0;

  const targetEraId = opts.startAge != null ? CIV_ERAS[opts.startAge]?.id : null;
  const eraUnits = targetEraId ? CIV_UNIT_TYPES.filter((u) => !u.battleLabOnly && u.eraId === targetEraId).map((u) => u.id) : [];
  const eraBuildings = targetEraId ? CIV_BUILDINGS.filter((b) => !b.isWonder && b.eraId === targetEraId).map((b) => b.id) : [];

  const factions = (state.civFactions || []).map((f) => {
    const tr = trackers.get(f.id);
    const units = (state.civUnits || []).filter((u) => u && u.factionId === f.id && u.action !== 'dead' && (Number(u.hp) || 0) > 0);
    const villagers = units.filter((u) => u.typeId === 'villager').length;
    const military = units.filter((u) => u.typeId !== 'villager' && CIV_UNIT_BY_ID[u.typeId]?.role !== 'civilian').length;
    const buildings = (state.civBuildings || []).filter((b) => b && b.factionId === f.id && (Number(b.hp) || 0) > 0);
    const pop = computeFactionPopStats(state, f.id);
    const strat = f.aiStrategy || (tr?.strategy === 'ai_player' ? 'farmer' : tr?.strategy) || 'farmer';
    const nextTech = pickNextCampaignTech(state, f, strat);
    const nextStatus = nextTech ? campaignResearchStatus(state, f, nextTech) : null;
    const trained = tr ? Array.from(tr.trainedUnitTypes).sort() : [];
    const built = tr ? Array.from(tr.builtBuildingTypes).sort() : [];
    return {
      id: f.id,
      name: f.name,
      isPlayer: Boolean(f.isPlayer),
      strategy: strat,
      eraIndex: Number(f.eraIndex) || 0,
      eraId: f.eraId || 'stone_age',
      eraName: CIV_ERAS[Number(f.eraIndex) || 0]?.name || f.eraId || 'Stone Age',
      techCount: (f.unlockedTechs || []).length,
      unlockedTechs: [...(f.unlockedTechs || [])],
      activeResearch: f.activeResearch ? { ...f.activeResearch } : null,
      nextTech: nextTech ? { id: nextTech.id, ok: nextStatus?.ok, reason: nextStatus?.reason, missing: nextStatus?.missing } : null,
      villagers,
      military,
      farms: countFactionFarms(state, f.id),
      buildings: buildings.length,
      completedBuildings: buildings.filter((b) => b.completed).length,
      pop: pop.population,
      popCap: pop.popCap,
      maxFoodLowStreak: tr?.maxFoodLowStreak || 0,
      skippedPrereqs: tr?.skippedPrereqs || [],
      armies: tr?.armies || [],
      eliminatedTick: tr?.eliminatedTick ?? null,
      villagerLine: tr?.villagerLine || [],
      powerLine: tr?.powerLine || [],
      buildLine: tr?.buildLine || [],
      losses: losses.filter((l) => l.factionId === f.id),
      trainedUnitTypes: trained,
      builtBuildingTypes: built,
      unusedEraUnits: targetEraId ? eraUnits.filter((id) => !trained.includes(id)) : [],
      unusedEraBuildings: targetEraId ? eraBuildings.filter((id) => !built.includes(id)) : [],
      livestock: f.livestock ? { ...f.livestock } : { dog: 0, ox: 0, horse: 0 },
      stockpile: snapshotStockpile(f),
      timeline: tr?.timeline || { techs: [], ages: [], firstTameTick: null, firstMountedTick: null, firstAttackTick: null },
      lastSightedTarget: f.aiState?.lastSightedTarget || null,
    };
  });

  return {
    seed,
    ticks: completedTicks,
    msPer1000Ticks,
    elapsedMs: Math.round(elapsedMs),
    testFixture: opts.startAge != null ? { startAge: opts.startAge, eraId: CIV_ERAS[opts.startAge]?.id } : null,
    factions,
    victory,
    problems,
  };
}

function summarizeTargets(results) {
  let bothBronze = 0;
  let anyIron = 0;
  let bothIron = 0;
  let anyMedieval = 0;
  let mountedSeeds = 0;
  let maxFoodStreak = 0;
  let skippedTotal = 0;
  let bugCount = 0;
  let highestEra = 0;
  for (const r of results) {
    const allBronze = r.factions.length > 0 && r.factions.every((f) => f.eraIndex >= 1);
    if (allBronze) bothBronze++;
    if (r.factions.some((f) => f.eraIndex >= 2)) anyIron++;
    if (r.factions.length > 0 && r.factions.every((f) => f.eraIndex >= 2)) bothIron++;
    if (r.factions.some((f) => f.eraIndex >= 3)) anyMedieval++;
    if (r.factions.some((f) => f.timeline.firstMountedTick != null)) mountedSeeds++;
    bugCount += r.problems.filter((p) => p.severity === 'bug').length;
    for (const f of r.factions) {
      if (f.maxFoodLowStreak > maxFoodStreak) maxFoodStreak = f.maxFoodLowStreak;
      skippedTotal += (f.skippedPrereqs || []).length;
      if (f.eraIndex > highestEra) highestEra = f.eraIndex;
    }
  }
  return {
    seeds: results.length,
    bothBronze,
    anyIron,
    bothIron,
    anyMedieval,
    mountedSeeds,
    maxFoodLowStreak: maxFoodStreak,
    skippedPrereqs: skippedTotal,
    bugCount,
    highestEraIndex: highestEra,
    highestEraName: CIV_ERAS[highestEra]?.name || ('era_' + highestEra),
  };
}

function formatTextReport(results, opts) {
  const lines = [];
  const fixtureTag = opts.startAge != null ? (' [TEST FIXTURE --start-age ' + opts.startAge + ' (' + CIV_ERAS[opts.startAge]?.name + ')]') : '';
  lines.push('Headless campaign matches' + fixtureTag + ': seeds=' + results.length + ', ticks=' + opts.ticks + ', rivals=' + opts.rivals + ', difficulty=' + opts.difficulty + ', aiPlayer=' + opts.aiPlayer + ', keepCommanders=' + opts.keepCommanders);
  for (const r of results) {
    lines.push('');
    lines.push('=== Seed ' + r.seed + ' (' + r.ticks + ' ticks, ' + r.msPer1000Ticks + ' ms/1k ticks, ' + r.elapsedMs + ' ms total) ===');
    for (const f of r.factions) {
      lines.push('  [' + (f.isPlayer ? 'PLAYER' : 'RIVAL ') + ' #' + f.id + ' ' + f.name + ' | ' + f.strategy + '] Era: ' + f.eraName + ' (' + f.eraIndex + ') | Techs: ' + f.techCount + ' | Vil: ' + f.villagers + ' | Mil: ' + f.military + ' | Farms: ' + f.farms + ' | Bld: ' + f.completedBuildings + '/' + f.buildings + ' | Pop: ' + f.pop + '/' + f.popCap + ' | MaxFood<20Streak: ' + f.maxFoodLowStreak + (f.eliminatedTick != null ? ' | OUT@' + f.eliminatedTick : ''));
      lines.push('    Stockpile: wood=' + f.stockpile.wood + ' food=' + f.stockpile.food + ' stone=' + f.stockpile.stone + ' gold=' + f.stockpile.gold + ' iron=' + f.stockpile.iron + ' oil=' + f.stockpile.oil + ' | Livestock: dog=' + (f.livestock.dog || 0) + ' ox=' + (f.livestock.ox || 0) + ' horse=' + (f.livestock.horse || 0));
      const techLine = f.timeline.techs.map((t) => t.techId + '@' + t.tick).join(', ') || 'none';
      const ageLine = f.timeline.ages.map((a) => a.eraId + '@' + a.tick).join(', ');
      lines.push('    Ages: ' + ageLine);
      lines.push('    Army attack (tick:sum): ' + f.powerLine.map(([t, n]) => t / 1000 + 'k:' + n).join(' '));
      lines.push('    Buildings (tick:count): ' + f.buildLine.map(([t, n]) => t / 1000 + 'k:' + n).join(' '));
      lines.push('    Villagers (tick:count): ' + f.villagerLine.map(([t, n]) => t / 1000 + 'k:' + n).join(' '));
      const vl = f.losses.filter((l) => l.typeId === 'villager');
      const count = (list) => Object.entries(list.reduce((m, l) => ({ ...m, [l.by]: (m[l.by] || 0) + 1 }), {})).map(([k, n]) => k + ' ' + n).join(', ') || 'none';
      lines.push('    Lost: villagers ' + vl.length + ' (' + count(vl) + '), first @' + (vl[0]?.tick ?? '-') + '; soldiers ' + (f.losses.length - vl.length) + ' (' + count(f.losses.filter((l) => l.typeId !== 'villager')) + ')');
      lines.push('    Army (tick:soldiers): ' + f.armies.map(([t, n]) => t / 1000 + 'k:' + n).join(' '));
      lines.push('    Techs: ' + techLine);
      lines.push('    Trained: ' + (f.trainedUnitTypes.join(', ') || 'none'));
      lines.push('    Built: ' + (f.builtBuildingTypes.join(', ') || 'none'));
      if (opts.startAge != null) {
        lines.push('    Unused era units: ' + (f.unusedEraUnits.join(', ') || 'none'));
        lines.push('    Unused era buildings: ' + (f.unusedEraBuildings.join(', ') || 'none'));
      }
      lines.push('    Milestones: firstTame=' + (f.timeline.firstTameTick ?? '-') + ' firstMounted=' + (f.timeline.firstMountedTick ?? '-') + ' firstAttack=' + (f.timeline.firstAttackTick ?? '-'));
      if (f.activeResearch) {
        lines.push('    Researching: ' + f.activeResearch.techId + ' (' + f.activeResearch.progress + '/' + f.activeResearch.required + ')');
      } else if (f.nextTech) {
        lines.push('    Next tech: ' + f.nextTech.id + ' (' + (f.nextTech.ok ? 'ready' : f.nextTech.reason) + ': ' + (f.nextTech.missing || []).join('; ') + ')');
      }
    }
    lines.push('  Winner: ' + (r.victory ? '#' + r.victory.winnerFactionId + ' by ' + r.victory.victoryType + ' @' + r.victory.tick : 'none'));
    if (r.problems.length === 0) {
      lines.push('  Problems: none');
    } else {
      lines.push('  Problems (' + r.problems.length + '):');
      for (const p of r.problems) {
        lines.push('    [' + p.severity.toUpperCase() + '] ' + p.kind + ' @' + p.tick + ': ' + p.message);
      }
    }
  }
  const sum = summarizeTargets(results);
  lines.push('');
  lines.push('=== Summary ===');
  lines.push('  Both sides Bronze+: ' + sum.bothBronze + '/' + sum.seeds);
  lines.push('  Both sides Iron+:   ' + sum.bothIron + '/' + sum.seeds);
  lines.push('  Any side Iron+:     ' + sum.anyIron + '/' + sum.seeds);
  lines.push('  Any side Medieval+: ' + sum.anyMedieval + '/' + sum.seeds);
  lines.push('  Mounted unit seen:  ' + sum.mountedSeeds + '/' + sum.seeds);
  lines.push('  Max food<20 streak: ' + sum.maxFoodLowStreak + ' ticks');
  lines.push('  Skipped prereqs:    ' + sum.skippedPrereqs);
  lines.push('  Bug problems:       ' + sum.bugCount);
  lines.push('  Highest era:        ' + sum.highestEraName + ' (' + sum.highestEraIndex + ')');
  return lines.join('\n') + '\n';
}

const opts = parseArgs(process.argv.slice(2));
const results = [];
for (let i = 0; i < opts.seeds; i++) {
  results.push(runSingleMatch(opts.seed + i, opts));
}

const summary = summarizeTargets(results);
const payload = opts.seeds === 1 ? { ...results[0], summary } : { opts, testFixture: opts.startAge != null, summary, results };
const output = opts.json ? JSON.stringify(payload, null, 2) + '\n' : formatTextReport(results, opts);

if (opts.out) {
  fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
  fs.writeFileSync(opts.out, output, 'utf8');
  if (!opts.json) process.stdout.write(output);
  else console.log('Wrote JSON report to ' + opts.out);
} else {
  process.stdout.write(output);
}

const hasBug = results.some((r) => r.problems.some((p) => p.severity === 'bug'));
process.exit(hasBug ? 1 : 0);
