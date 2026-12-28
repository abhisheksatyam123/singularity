/**
 * Campaign <-> Civ-RTS bridge. There is one game: the Stone Age scenario runs the
 * Civ-RTS layer (one player faction, villagers, buildings) on the same map, with no rival. This module keeps the two halves in step:
 *  - the player's civilization is founded on the first settlement, with no starter
 *    chariot / bus / train;
 *  - one era clock: the campaign era (history10k) sets the player faction's Civ era, the Civ "advance era"
 *    button does not run ahead of history;
 *  - cargo carts deliver to the settlement also fill the civilization's stockpile.
 */
import { CIV_ERAS } from '../../../config/civ/civRtsEras.js';
import { CANONICAL_ERAS, eraIndexForYear } from '../../../config/progression/eraTable.js';
import { historyEraForYear, formatHistoryYear } from '../../../config/progression/history10k.js';
import { CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';
import { getCivFaction, computeFactionPopStats, spawnCivUnit } from '../units/civUnits.js';
import { FOOD_VALUE } from '../../industry/campaignIndustries.js';

/** Campaign era id (js/config/progression/history10k.js) -> Civ era index (js/config/civ/civRtsEras.js). */
export const HISTORY_TO_CIV_ERA = Object.freeze({
  neolithic_wilderness: 0, // Stone Age
  bronze_iron_age: 2, // Bronze Age + Iron & Classical (Medieval is reached by research inside this span)
  industrial_revolution: 4, // Gunpowder & Maritime (year refines to 5 = Industrial & Steam via historicalYear)
  modern_logistics: 6, // Modern & Information
  silicon_robotics: 6, // Modern & Information
  singularity_epoch: 7, // AI & Singularity
});

/** Settlement cargo -> Civ stockpile resource. Food cargos use FOOD_VALUE (processed food counts double). */
const CARGO_TO_STOCK = Object.freeze({ WOOD: 'wood', STON: 'stone', IORE: 'iron', BMAT: 'stone', GOOD: 'gold' });

/** Finished goods preserve their late-game science bonus for wonders. */
export const GOOD_SCIENCE_PER_UNIT = 1;

/** Food stockpile cost of one campaign-grown villager (the villager unit's own cost in js/config/civ/civUnits.js). */
export const CAMPAIGN_VILLAGER_FOOD_COST = Math.max(1, Number(CIV_UNIT_BY_ID.villager?.cost?.food) || 50);

/**
 * Campaign people represented by one villager unit: the Stone Age start is 40 campaign people with 5 villagers.
 * The home settlement's campaign population never drops below villagers * this factor (see the sync below).
 */
export const CAMPAIGN_PEOPLE_PER_VILLAGER = 8;

function countPlayerVillagers(state, factionId) {
  let n = 0;
  for (const u of state.civUnits || []) {
    if (u && u.factionId === factionId && u.typeId === 'villager' && u.action !== 'dead') n++;
  }
  return n;
}

/**
 * Keep the home settlement's campaign population in step with its villager units: a floor of
 * villagers * CAMPAIGN_PEOPLE_PER_VILLAGER people. The floor only ever raises the number — any
 * higher population grown by the agriculture/food model (simulation/world/wildernessMap.js) is preserved, so the
 * campaign number follows the villagers plus the existing food model, deterministically.
 * @returns {number} the villager-derived floor population
 */
export function syncCampaignTownPopulationFromVillagers(state, factionId) {
  const home = (Array.isArray(state.towns) ? state.towns : [])[0];
  if (!home) return 0;
  const floor = countPlayerVillagers(state, factionId) * CAMPAIGN_PEOPLE_PER_VILLAGER;
  if (floor > (Number(home.population) || 0)) home.population = floor;
  return floor;
}

/**
 * Monthly villager growth for the player's civilization: when the faction food stockpile covers
 * CAMPAIGN_VILLAGER_FOOD_COST and the faction is below its popCap (from completed buildings,
 * huts included), spawn one villager at the civic center and spend the food. Also syncs the home
 * settlement's campaign population from the villager count. Deterministic: no RNG, clock or array scan
 * order beyond state order.
 * @returns {{spawned:number, atCap:boolean, capEvent:boolean, population:number, popCap:number, villagers:number}}
 *   capEvent is true only on the month the faction first reaches popCap for that cap value
 *   (the caller sends the "Build more huts..." news, as it does for era messages).
 */
export function tickCampaignVillagerGrowth(state) {
  const out = { spawned: 0, atCap: false, capEvent: false, population: 0, popCap: 0, villagers: 0 };
  if (!campaignCivActive(state)) return out;
  const f = playerFaction(state);
  const h10 = state.history10k;
  if (!f || !h10) return out;
  if (!f.stockpile || typeof f.stockpile !== 'object') f.stockpile = {};

  let stats = computeFactionPopStats(state, f.id);
  if (stats.popCap > 0 && stats.population < stats.popCap && (Number(f.stockpile.food) || 0) >= CAMPAIGN_VILLAGER_FOOD_COST) {
    const cc = (Array.isArray(state.civBuildings) ? state.civBuildings : []).find(
      (b) => b && b.factionId === f.id && b.typeId === 'civic_center' && b.completed && (Number(b.hp) || 0) > 0,
    );
    const sx = cc ? (Number.isFinite(cc.rallyX) ? cc.rallyX : cc.x + (cc.w || 3) * 0.5) : Number(f.capitalX) || 0;
    const sy = cc ? (Number.isFinite(cc.rallyY) ? cc.rallyY : cc.y + (cc.h || 3) + 1) : Number(f.capitalY) || 0;
    const unit = spawnCivUnit(state, { factionId: f.id, typeId: 'villager', x: sx, y: sy });
    if (unit) {
      f.stockpile.food = (Number(f.stockpile.food) || 0) - CAMPAIGN_VILLAGER_FOOD_COST;
      out.spawned = 1;
      stats = computeFactionPopStats(state, f.id);
    }
  }

  out.population = stats.population;
  out.popCap = stats.popCap;
  out.atCap = stats.popCap > 0 && stats.population >= stats.popCap;
  if (!out.atCap) {
    delete h10.popCapNotifiedFor;
  } else if (h10.popCapNotifiedFor !== stats.popCap) {
    h10.popCapNotifiedFor = stats.popCap;
    out.capEvent = true;
  }

  out.villagers = countPlayerVillagers(state, f.id);
  syncCampaignTownPopulationFromVillagers(state, f.id);
  return out;
}

/** True when the Civ-RTS layer runs inside the campaign. */
export function campaignCivActive(state) {
  // Deliberately the raw flag, not campaignActive(): the civ layer keeps running as before when a skirmish is
  // loaded over a campaign.
  return !!state?.history10k?.enabled && !!state.settings?.civRtsMode;
}

/** Bootstrap options for the player's civilization on the campaign map. */
export function campaignCivBootstrapOpts(state, base = {}) {
  const home = (state.towns || [])[0];
  const opts = { ...base };
  if (home && !opts.anchor) opts.anchor = { x: home.x + 3, y: home.y + 3 };
  if (home && !opts.playerName) opts.playerName = home.name;
  return opts;
}

function playerFaction(state) {
  const fs = Array.isArray(state.civFactions) ? state.civFactions : [];
  return fs.find((f) => f && f.isPlayer) || getCivFaction(state, 1) || null;
}

/** Civ era index the campaign currently allows for the player. */
export function campaignCivEraIndex(state) {
  const h = state?.history10k;
  const y = Number(h?.historicalYear);
  if (h && h.historicalYear != null && Number.isFinite(y)) return eraIndexForYear(y);
  const id = h?.eraId;
  return Object.prototype.hasOwnProperty.call(HISTORY_TO_CIV_ERA, id) ? HISTORY_TO_CIV_ERA[id] : 0;
}

/**
 * Bring the player faction up to the campaign era. Returns the new era name when it changed, else null.
 * Never moves a faction backwards.
 */
export function syncCampaignCivEra(state) {
  if (!campaignCivActive(state)) return null;
  const f = playerFaction(state);
  if (!f) return null;
  const target = Math.min(campaignCivEraIndex(state), CIV_ERAS.length - 1);
  if ((Number(f.eraIndex) || 0) >= target) return null;
  const era = CIV_ERAS[target];
  f.eraIndex = target;
  f.eraId = era?.id ?? 'era_' + target;
  state.civTerritoryDirty = true;
  return era?.name ?? f.eraId;
}

/** Block the player's own "advance era" from running ahead of the campaign era (rivals are unaffected). */
export function campaignCivEraBlock(state, factionId) {
  if (!campaignCivActive(state)) return null;
  const f = playerFaction(state);
  if (!f || f.id !== factionId) return null;
  if ((Number(f.eraIndex) || 0) + 1 > campaignCivEraIndex(state)) {
    return { ok: false, reason: 'era_follows_history', message: 'Your civilization advances with history: research the campaign techs to reach the next era.' };
  }
  return null;
}

/** A cart delivery to the settlement also fills the player civilization's stockpile. */
export function creditCampaignCivStockpile(state, cargoId, amount) {
  if (!campaignCivActive(state) || !(amount > 0)) return;
  const f = playerFaction(state);
  if (!f) return;
  if (!f.stockpile || typeof f.stockpile !== 'object') f.stockpile = {};
  const food = FOOD_VALUE[cargoId];
  const key = food ? 'food' : CARGO_TO_STOCK[cargoId];
  if (!key) return;
  f.stockpile[key] = (Number(f.stockpile[key]) || 0) + amount * (food || 1);
  if (cargoId === 'GOOD') {
    f.stockpile.science = (Number(f.stockpile.science) || 0) + amount * GOOD_SCIENCE_PER_UNIT;
  }
}

/**
 * Advance the campaign calendar to the start of the Bronze & Iron Age (at least -3000) once Bronze
 * Metallurgy is completed, and bring the historical era / player civilization era in step.
 * Never moves a later save backwards.
 */
export function advanceCampaignBronze(state) {
  const h10 = state && state.history10k;
  if (!h10 || h10.enabled === false) return null;
  const bronzeStart = CANONICAL_ERAS[1].startYear; // -3000
  const current = Number(h10.historicalYear);
  const year = Math.max(Number.isFinite(current) ? current : bronzeStart, bronzeStart);
  h10.historicalYear = year;
  const era = historyEraForYear(year);
  h10.eraId = era.id;
  const civEra = syncCampaignCivEra(state);
  return {
    year: h10.historicalYear,
    label: formatHistoryYear(h10.historicalYear),
    era,
    eraId: h10.eraId,
    civEra,
  };
}
