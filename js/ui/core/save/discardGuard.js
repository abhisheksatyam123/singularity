/** Confirm before overwriting player progress. Callers must await the decision. */
import { askPlayer } from '../modal.js';

export function confirmDiscardGame(game, ask = askPlayer) {
  return !game || ask('Discard the current game? Progress since the last save will be lost.', 'Discard');
}

export function confirmOverwriteSlot(slot, ask = askPlayer) {
  return ask('Overwrite save slot ' + slot + '?', 'Overwrite');
}
