/**
 * Core Civ+RTS per-tick orchestrator.
 * Pure simulation module: zero DOM, zero renderer/UI imports, zero circular imports.
 */

import { createCivSpatialHash, rebuildCivSpatialHash } from '../units/civSpatialHash.js';
import { campaignMatch } from '../../progression/campaignMatch.js';
import { recordCampaignDiscovery, legacyCampaignTechIds } from '../../progression/history10kProgression.js';
import { advanceCampaignBronze, advanceCampaignCalendar } from '../economy/campaignCiv.js';
import { campaignAgeGate } from '../../../config/civ/campaignResearch.js';
import { getCivFaction, tickCivUnits, advanceCivEra } from '../units/civUnits.js';
import { releaseCivPathBudget } from '../units/civPathfinder.js';
import { applyLocalSeparationPass } from '../units/civSteering.js';
import { tickCivGathering } from '../economy/civGathering.js';
import { tickCivLivestock } from '../economy/civLivestock.js';
import { tickCivArmory } from '../economy/civArmory.js';
import { tickCivCommanders } from '../ai/civCommanders.js';
import { tickCivTransitCommutes } from '../../transport/spline/civTransitBridge.js';
import { rebuildCivTerritory } from './civTerritory.js';
import { tickCivCombat } from '../combat/civCombat.js';
import { tickCivNaval } from '../combat/civNaval.js';
import { tickCivAirMissile } from '../combat/civAirMissile.js';
import { tickCivRivalAi } from '../ai/civRivalAi.js';
import { tickCivSupply } from '../combat/civSupply.js';
import { tickCivDiplomacy } from '../ai/civDiplomacy.js';
import { tickCivWonders } from '../economy/civWonders.js';
import { evaluateCivVictory } from '../ai/civVictory.js';
import { tickBattleLab } from '../battle/civBattleLab.js';

/**
 * Return true when Civ+RTS mode is enabled on the given game state.
 * @param {object} state
 * @returns {boolean}
 */
export function isCivRtsMode(state) {
  return Boolean(state?.settings?.civRtsMode);
}

/**
 * Lazily attach a non-enumerable transient spatial hash cache to `state`.
 * @param {object} state
 * @returns {object}
 */
function ensureSpatialHash(state) {
  if (!state._civSpatialHash || !(state._civSpatialHash.buckets instanceof Map)) {
    const hash = createCivSpatialHash();
    Object.defineProperty(state, '_civSpatialHash', {
      value: hash,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  return state._civSpatialHash;
}

/**
 * Advance all Civ+RTS subsystems by one simulation tick.
 * No-op unless `isCivRtsMode(state)` is true.
 * @param {object} state
 */
export function tickCivRts(state, dtSec = 1 / 60) {
  if (!isCivRtsMode(state)) return;

  if (!state.civTerritory || state.civTerritoryDirty || state.tick % 60 === 0) {
    rebuildCivTerritory(state);
  }

  const hash = ensureSpatialHash(state);

  // Project older saves in both directions once, then only mirror newly completed projects.
  const player = campaignMatch(state) && getCivFaction(state, 1);
  if (player && !player.unifiedResearch) {
    player.unlockedTechs ??= [];
    for (const id of legacyCampaignTechIds(state)) {
      if (!player.unlockedTechs.includes(id)) player.unlockedTechs.push(id);
    }
    for (const id of player.unlockedTechs) recordCampaignDiscovery(state, id);
    if (player.unlockedTechs.includes('bronze_metallurgy')) advanceCampaignBronze(state);
    player.unifiedResearch = true;
  }
  const project = player && player.activeResearch;
  tickCivUnits(state);
  if (project && !player.activeResearch && player.unlockedTechs.includes(project.techId)) {
    if (project.techId === 'bronze_metallurgy') advanceCampaignBronze(state);
    recordCampaignDiscovery(state, project.techId);
  }
  if (campaignMatch(state)) advanceCampaignAges(state);
  tickCivTransitCommutes(state);
  tickCivArmory(state);
  tickCivCommanders(state);
  tickCivGathering(state);
  tickCivLivestock(state);
  applyLocalSeparationPass(state);
  rebuildCivSpatialHash(hash, state.civUnits || []);
  tickCivCombat(state, hash);
  tickBattleLab(state);
  tickCivNaval(state);
  tickCivAirMissile(state);
  tickCivSupply(state);
  tickCivDiplomacy(state);
  tickCivRivalAi(state);
  tickCivWonders(state, dtSec);
  evaluateCivVictory(state);
  releaseCivPathBudget(state);
}

/**
 * One age rule for everybody: once campaignAgeGate passes, a faction enters the next age at once and without
 * a cost; for the player the calendar moves to that age's start year. Games from before the technology locks
 * keep what they had: only the rivals' Bronze Age comes from here, the player's age follows the calendar.
 */
function advanceCampaignAges(state) {
  const locks = Boolean(state.history10k?.techLocks);
  for (const f of state.civFactions || []) {
    if (!f) continue;
    const player = f.isPlayer || f.id === 1;
    if (!locks && (player || (Number(f.eraIndex) || 0) !== 0)) continue;
    if (!campaignAgeGate(f).ok) continue;
    if (!advanceCivEra(state, f.id, { free: true }).ok) continue;
    state.civTerritoryDirty = true;
    if (player) advanceCampaignCalendar(state, f.eraIndex);
  }
}
