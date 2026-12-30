/**
 * End of a LAN match (`state.civLan`): the last faction standing wins. A faction is out when it has no living unit and
 * no civic centre; its player stays as a spectator and the others play on.
 */
export function lastFactionStanding(state, factions, civicCentersByFaction) {
  const tick = Number(state.tick) || 0;
  const living = new Set();
  for (const u of state.civUnits) if (u.action !== 'dead' && u.hp > 0) living.add(u.factionId);
  for (const f of factions) {
    if (f.defeatedTick == null && !living.has(f.id) && !civicCentersByFaction.get(f.id)) f.defeatedTick = tick;
  }
  const alive = factions.filter((f) => f.defeatedTick == null);
  if (alive.length > 1) return null;
  const winner = alive[0];
  return {
    winnerFactionId: winner?.id ?? null,
    victoryType: winner ? 'conquest' : 'draw',
    tick,
    summary: winner ? winner.name + ' is the last civilization standing!' : 'Every civilization has fallen. Nobody wins.',
  };
}
