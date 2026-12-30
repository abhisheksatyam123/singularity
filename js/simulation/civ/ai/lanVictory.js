/**
 * End of a LAN match (`state.civLan`): the last faction standing wins. A faction is out when it has no living unit and
 * no finished civic centre (nobody is left to finish one), or when its player left (civResign); its player stays as a spectator and the others play on.
 */
export function lastFactionStanding(state, factions) {
  const tick = Number(state.tick) || 0;
  const living = new Set();
  for (const u of state.civUnits) if (u.action !== 'dead' && u.hp > 0) living.add(u.factionId);
  for (const b of state.civBuildings) if (b.typeId === 'civic_center' && b.completed && b.hp > 0) living.add(b.factionId);
  for (const f of factions) {
    if (f.defeatedTick == null && !living.has(f.id)) f.defeatedTick = tick;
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
