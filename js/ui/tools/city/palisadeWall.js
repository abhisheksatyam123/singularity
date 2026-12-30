/**
 * Palisade wall tool: draw the line first, build it afterwards.
 *
 * Dragging lays an L-shaped run on the map as a plan. More drags add runs; nothing is paid or built until Build. A
 * second finger, right click or Escape drops the run being drawn, Undo the last one drawn, Cancel all of them.
 */
import { lTiles } from '../geometry.js';
import { selectedBuilderIds } from './siteOrders.js';
import { CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import { viewerFactionId } from '../../../renderer/civ/viewerFaction.js';


/** @param {import('../../core/app.js').App} app */
export function createPalisadeWallTool(app) {
  const wood = Number(CIV_BUILDING_BY_ID.palisade_wall.cost.wood);
  let runs = [], start = null, end = null, hover = null, revision = 0;

  const check = (x, y) => {
    const r = app.game.civBuild('palisade_wall', x, y, { dryRun: true });
    return r?.ok || r?.reason === 'insufficient_resources' ? null : r?.reason || 'invalid_terrain';
  };
  const inMap = (t) => !!t && !!app.game?.inBounds?.(t.x, t.y);

  /**
   * The plan as drawn on the map. `ok`: can be built; `short`: free ground, but the wood does not reach that far.
   * Tiles that already carry a palisade are part of a line without being built again.
   */
  let memo = { key: '', plan: null };
  function plan() {
    const st = app.game?.state, stock = Number(st?.civFactions?.find((f) => f.id === viewerFactionId())?.stockpile?.wood) || 0;
    const key = (start ? start.x + ',' + start.y : '') + '|' + (end ? end.x + ',' + end.y : '') + '|' + revision + '|' + Math.floor(stock / wood) + '|' + (st?.civBuildings?.length || 0);
    if (memo.key !== key || memo.state !== st) memo = { key, state: st, plan: survey(stock) }; // asked for every frame
    return memo.plan;
  }
  function survey(stock) {
    const all = start && end ? [...runs, lTiles(start.x, start.y, end.x, end.y)] : runs;
    const seen = new Set(), tiles = [];
    let left = Math.floor(stock / wood);
    for (const { x, y } of all.flat()) {
      if (seen.has(x + ',' + y)) continue;
      seen.add(x + ',' + y);
      const reason = check(x, y), short = !reason && left <= 0;
      if (!reason) left -= 1;
      tiles.push({ x, y, ok: !reason && !short, short, reason });
    }
    const free = tiles.filter((t) => !t.reason).length, count = tiles.filter((t) => t.ok).length;
    return { tiles, count, free, wood: count * wood, missing: (free - count) * wood, drawing: !!start, runs: runs.length };
  }

  const changed = () => { revision += 1; if (app.renderer?.overlay) app.renderer.overlay.preview = null; app.ui?.refreshToolbar?.(); };

  return {
    id: 'palisade_wall',
    label: 'Palisade Wall',
    hint: 'Draw the line, then press Build. A second finger or right click drops the line you are drawing.',
    plan,
    get hover() { return start || runs.length ? null : hover; },
    down(t) {
      if (!inMap(t)) return;
      start = end = { x: t.x, y: t.y };
      changed();
    },
    move(t) {
      hover = inMap(t) ? { x: t.x, y: t.y } : null;
      if (start && hover) end = hover;
    },
    up(t) {
      if (!start) return;
      if (inMap(t)) end = { x: t.x, y: t.y };
      const run = lTiles(start.x, start.y, end.x, end.y);
      start = end = null;
      if (run.some((p) => !check(p.x, p.y))) runs.push(run);
      changed();
    },
    key(e) {
      if (e.key === 'Enter') { this.build(); return true; }
      if (e.key === 'Backspace') { this.undo(); return true; }
      return false;
    },
    /** Drop only the run being drawn. True when there was one. */
    cancelStroke() {
      const had = !!start;
      start = end = null;
      if (had) changed();
      return had;
    },
    undo() { if (!this.cancelStroke()) { runs.pop(); changed(); } },
    clear() { runs = []; start = end = null; changed(); },
    /** Pay for the plan and send the selected villagers, spread along the line. */
    build() {
      const { tiles } = plan(), game = app.game, ids = selectedBuilderIds(game.state, viewerFactionId());
      if (!ids.length) return { ok: false, error: 'Select villagers first' };
      const sites = [];
      for (const t of tiles) {
        if (!t.ok) continue;
        const r = game.civBuild('palisade_wall', t.x, t.y, { builderIds: ids });
        if (r?.ok) sites.push(r.building);
        else if (r?.reason === 'insufficient_resources') break;
      }
      if (!sites.length) return { ok: false, error: 'Nothing to build here' };
      // Multiplayer: the sites exist when the order is due; the villagers then go from one to the next by themselves.
      if (sites.every(Boolean)) ids.forEach((id, i) => game.civOrder([id], { type: 'build', buildingId: sites[Math.floor((i * sites.length) / ids.length)].id }));
      this.clear();
      return { ok: true, count: sites.length };
    },
    cancel() { hover = null; this.clear(); },
    leave() { this.cancel(); },
  };
}
