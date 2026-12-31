/**
 * Shared context passed to every panel under js/ui/hud/civ/ and composed by js/ui/windows/civ/civRtsHud.js.
 *
 * Panel contract:
 *   - Export createMyPanel(ctx, deps) returning { el, update(...), destroy?() }.
 *   - Always read the live game from ctx.game (it changes on new game; never cache a reference).
 *   - Full-screen modals also register in MODAL_NAMES (modalStack.js) and escapeKey.js.
 *   - Keep updates cheap by redrawing only when a signature of the displayed data changes.
 *   - Layout: data/format/viewModels/simModules are pure readers (no DOM); topBar/chronicle/commandBar/build/selection/modals are panels.
 */

import { createModalStack } from './modalStack.js';
import { viewerFaction } from '../../../renderer/civ/viewerFaction.js';

export function createHudContext({ game, renderer, rtsController, splineBuildTool, onToolClear, onToolbarRefresh }) {
  const ctx = {
    game: game || null,
    renderer,
    rtsController,
    splineBuildTool,
    onToolClear,
    onToolbarRefresh,
    refresh() {},
    modals: createModalStack(),
    minimap: null,
    /** Building definitions startBuild() accepts besides CIV_BUILDINGS (set once the DOM exists). */
    buildingLookup: null,
    /** Signature of the drawn selection panel; clearing it forces a redraw. */
    selectionSignature: '',
    invalidateSelection() { ctx.selectionSignature = ''; },
    /** Shared by the two "idle villager" buttons. */
    idleCycleIndex: 0,
    getPlayerFaction() {
      return viewerFaction(ctx.game?.state);
    },
  };
  return ctx;
}
