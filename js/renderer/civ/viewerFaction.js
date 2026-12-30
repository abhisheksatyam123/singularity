/**
 * The faction this browser plays. For display, camera, input and sound only: orders carry the faction the room assigned
 * (js/net/roomOrder.js), and the simulation checks it (js/simulation/core/lanOwnership.js).
 */
let seat = null;

/** Faction of this browser in a LAN match; null everywhere else, where the player is faction 1. */
export function setViewerFaction(factionId) {
  seat = factionId ?? null;
}

export function viewerFactionId() {
  return seat ?? 1;
}

/** Record of the viewer's faction in `state`, or null when there are no factions. */
export function viewerFaction(state) {
  const factions = state?.civFactions;
  if (!Array.isArray(factions)) return null;
  return factions.find((f) => f?.id === viewerFactionId()) || factions.find((f) => f?.isPlayer) || factions[0] || null;
}

/** Another side to deal with. In a LAN match every faction is a player's; elsewhere those marked so are the viewer's. */
export function isRivalFaction(f) {
  return Boolean(f) && f.id !== viewerFactionId() && (seat !== null || !f.isPlayer);
}
