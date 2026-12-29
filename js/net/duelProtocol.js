/** Both renderers start with the same empty arena. Only the host advances it. */
export const DUEL_GAME = { scenario: 'human_history_10k', seed: 1, rivals: 0 };
export const DUEL_BATTLE = { id: 'stone_10v10', manual: true };
export const DUEL_TPS = 40;
export const DUEL_PORT = 8451;

const alive = (u) => u && u.hp > 0 && u.action !== 'dead';

/**
 * Validate a player's duel order against authoritative state.
 * Returns a clean command payload for `game.civOrder`, or null if invalid/forged.
 * @param {any} state
 * @param {number} side  1 (Blue) or 2 (Red)
 * @param {number[]} ids
 * @param {any} order
 */
export function validateDuelOrder(state, side, ids, order) {
  if (!state || (side !== 1 && side !== 2) || !order || !Array.isArray(ids) || !ids.length || ids.length > 200) return null;
  if (new Set(ids).size !== ids.length) return null;
  const { civUnits, civBuildings, map } = state;
  if (!Array.isArray(civUnits) || !map) return null;
  const unitById = new Map();
  for (let i = 0; i < civUnits.length; i++) if (civUnits[i]) unitById.set(civUnits[i].id, civUnits[i]);
  for (let i = 0; i < ids.length; i++) {
    const u = unitById.get(ids[i]);
    if (!u || u.factionId !== side || !alive(u)) return null;
  }
  const { type, unitId, buildingId, x, y } = order;
  if (type === 'move' || type === 'attack_move') {
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
    return { type, x, y, formation: 'line' };
  }
  if (type === 'stop') return { type };
  if (type === 'attack') {
    const foe = 3 - side;
    const tu = unitById.get(unitId);
    if (tu && tu.factionId === foe && alive(tu)) return { type, unitId };
    if (Array.isArray(civBuildings) && civBuildings.some((b) => b && b.id === buildingId && b.factionId === foe && alive(b))) {
      return { type, buildingId };
    }
    return null;
  }
  return null;
}

/** Extract a 4-6 char duel room code from a raw code or short invite URL (`/?d=AB3K`, `/d/AB3K`, `/?duel=AB3K`). */
export function parseDuelRoomCode(raw) {
  const txt = String(raw || '').trim();
  if (!txt) return null;
  if (/^[A-Za-z0-9]{4,6}$/.test(txt)) return txt.toUpperCase();
  let url = null;
  try {
    url = new URL(txt, 'https://local.invalid');
  } catch {
    return null;
  }
  const qp = url.searchParams.get('d') || url.searchParams.get('duel') || '';
  if (/^[A-Za-z0-9]{4,6}$/.test(qp.trim())) return qp.trim().toUpperCase();
  const pm = url.pathname.match(/^\/d\/([A-Za-z0-9]{4,6})\/?$/);
  if (pm) return pm[1].toUpperCase();
  return null;
}
