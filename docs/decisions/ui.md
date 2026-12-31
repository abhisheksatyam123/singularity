# UI, transparency, hotkeys & window decisions

Why display-only UI rules behave as they do (none affect simulation state or saves).

- **`Text` transparency class instead of `Loading`:** OpenTTD has no `TO_LOADING` class and Singularity draws no map-space loading indicator, only floating cost/income popups — so Ctrl+9 maps to OpenTTD's `Text` class.
- **`transparencyInvisibleHides` (default `false`):** Keeps Ctrl+Shift+1..8 fading like Ctrl+1..8 unless opted in to alpha `0`. Lives in `state.settings` while class states live in `localStorage` (`tt.transparency`).
- **Skipped fixed shortcuts:** `F5` (reload), `F6` (address bar), `F11` (fullscreen), `F12` (DevTools) and `Shift+F1..F12` avoid browser collisions. Fixed shortcuts live read-only in `js/input/fixedShortcuts.js` so they cannot collide with rebindable keys.
- **Modifier combos in hotkey editor:** Allowed because the game's own fixed toggles already use Ctrl/Alt; browser-reserved and fixed combos stay blocked. Defaults remain single keys.
- **Window shade & pin:** Kept ephemeral on each window (no `windows.ini` analogue). Shade and pin sit before close so close stays last on narrow screens. Ctrl-click "default sticky" and roll-up animation are not ported.
- **Vehicle group stats:** Uses current load/capacity rather than OpenTTD's `trip_occupancy` (not tracked per vehicle). Min-age profit icons are skipped (no icon column).
