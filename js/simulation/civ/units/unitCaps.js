/** How many units may live: for the whole world and for one faction. Pure, no imports. */

export const MAX_SIM_CITIZENS = 2000; // campaign, skirmish and multiplayer
/** Battle Lab battles only (fits the 2000 v 2000 scenario, js/simulation/civ/battle/civBattleLab.js). */
export const BATTLE_LAB_MAX_SIM_CITIZENS = 5000;

/**
 * Living-unit limit for this world. The Battle Lab marks its own two factions (`faction.battleLab`) before it spawns;
 * every other world setup and every new or loaded game has its own unmarked factions, so the mark cannot carry over.
 */
export function simUnitCap(state) {
  const lan = state?.civLan;
  if (lan && Array.isArray(lan.seats) && lan.seats.length > 0 && Number.isFinite(lan.unitsPerSeat)) {
    return lan.seats.length * lan.unitsPerSeat;
  }
  return state.civFactions?.[0]?.battleLab === true ? Math.max(MAX_SIM_CITIZENS, BATTLE_LAB_MAX_SIM_CITIZENS) : MAX_SIM_CITIZENS;
}

/**
 * Per-faction living + queued unit ceiling. In LAN matches each seat is capped
 * at `state.civLan.unitsPerSeat`; outside LAN it matches `simUnitCap(state)`.
 */
export function factionUnitCap(state, _factionId) {
  const lan = state?.civLan;
  if (lan && Array.isArray(lan.seats) && lan.seats.length > 0 && Number.isFinite(lan.unitsPerSeat)) {
    return lan.unitsPerSeat;
  }
  return simUnitCap(state);
}

/** Count living units (incl. garrisoned/embarked) and net-new queued reservations for a faction (or all factions if omitted). */
export function countUnitsAndQueued(state, factionId = null) {
  let alive = 0;
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead') continue;
    if (factionId === null || u.factionId === factionId) alive++;
  }
  let queued = 0;
  const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !Array.isArray(b.trainQueue)) continue;
    if (factionId !== null && b.factionId !== factionId) continue;
    for (let j = 0; j < b.trainQueue.length; j++) {
      const q = b.trainQueue[j];
      if (q && q.recruitUnitId == null) queued++;
    }
  }
  return { alive, queued };
}

/** May the faction get one more unit, counting those in training? Only local matches have a limit per faction. */
export function hasUnitRoom(state, factionId) {
  if (!state.civLan) return true;
  const { alive, queued } = countUnitsAndQueued(state, factionId);
  return alive + queued < factionUnitCap(state, factionId);
}
