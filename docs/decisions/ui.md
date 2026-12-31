# UI, transparency, hotkeys & window decisions

Display-only decisions for transparency classes, shortcuts, window chrome and group stats. None affect simulation state or save format.

## Transparency classes & invisibility

- **Classes (stored in browser-local `tt.transparency`):** Existing six classes plus `structures` (Ctrl+7, map objects like transmitters/lighthouses), `catenary` (Ctrl+8, electrified rail and tram overhead), and `text` (Ctrl+9, floating income/cost popups). All default off.
- **Why `Text` instead of `Loading`:** OpenTTD has no `TO_LOADING` class; Singularity draws no map-space loading indicator, only floating cost/income popups, so the 9th class matches OpenTTD's `Text`.
- **`transparencyInvisibleHides` (default `false`):** Off = Ctrl+Shift+1..8 fades like Ctrl+1..8. On = Ctrl+Shift+1..8 toggles the class to `'hidden'` (alpha `0`) via `classAlpha`. Ctrl+Shift+9 (`text`) stays fade/hide-toggle only. Note: setting lives in `state.settings` while the class values live in `localStorage`.

## Hotkeys & fixed shortcuts

- **Fixed window shortcuts (`js/input/fixedShortcuts.js`):** Listed read-only in the hotkey editor so they cannot collide with `HOTKEY_ACTIONS`.
  - `Delete`: close all floating windows.
  - `C`: centre on tile under cursor (unless active tool owns `C`).
  - `F1`: pause/resume; `F2`: Settings; `F3`: Save; `F4`: Map; `F7`: Stations; `F8`: Finances; `F9`: Companies; `F10`: Graphs.
- **Skipped keys:** `F5` (browser reload), `F6` (address bar), `F11` (fullscreen), `F12` (DevTools) and `Shift+F1..F12` avoid browser collisions.
- **Modifier combinations in hotkey editor:** Relaxed the old ban on Ctrl/Alt/Meta because the game's own fixed toggles already use them. `keyFromEvent` produces canonical `ctrl+[alt+][shift+]<base>` strings (`metaKey` maps to `ctrl`), while blocking fixed transparency/cheat combos and browser-reserved shortcuts (e.g. `Ctrl+W/T/N/R/L`, `Alt+F4`). Defaults remain single keys.

## Window shade & sticky toggles

- Every floating window title bar includes **shade** (`▾`/`▴`, collapses `.win-body` while keeping title bar and update tick) and **pin/sticky** (`⚑`, skipped by `closeAll()` and `closeTop()` / `Esc`, still closable via its own close button).
- Order places shade and pin before the close button so close stays last on narrow screens. State is ephemeral on the window instance (not persisted). Ctrl-click "default sticky" and roll-up animation are not ported.

## Vehicle group statistics

- Computed read-only on vehicle-list refresh (`js/ui/vehicleGroupRows.js`):
  - `loadPercent(v)`: `v.load.amount / v.capacity` in percent (100% when capacity is 0; rounds up below 50%, down at/above 50%).
  - `groupStatistics(vehicles)`: sums `profitThisYear` and `profitLastYear`, and averages `loadPercent` using integer division.
- Skipped: true last-trip `trip_occupancy` (not tracked per vehicle) and min-age profit icons (no icon column or min-age semantics).
