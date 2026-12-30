/**
 * The one object the HUD panels share: the current game, the tools the panels
 * drive, the modal stack and the few values more than one panel reads or writes.
 * `refresh` is the HUD's own update(); the composer assigns it.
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
