# Pixel Studio

Browser tool for viewing, editing, and importing the game's pixel art on desktop or phone.

## Run

```bash
bun tools/pixel-studio/server.mjs
```

- Listens on port `8472` by default (override with `PIXEL_STUDIO_PORT`).
- Prints both a local link and a LAN link with the `?t=` access token (stored in `tools/pixel-studio/.token`).
- `index.html` and `import.js` are read from disk on each request; only changes to `server.mjs` require restarting the server.

## Features

- **Search & picker**: Search by name or category, or pick from the dropdown (Units, Animals, Trees, Plants, Resources) with live thumbnails and `Edited` markers. Add `&open=villager` to the link to start on that unit or animal.
- **Animation and direction selectors**: One animation is shown at a time in a large live preview. Pick it with the Animation buttons and, for units drawn from several sides, the Direction buttons. Changing direction keeps the frame number.
- **Drawing & selection tools**: Pencil (`P`), Eraser (`E`, or right-click), Fill (`G`), Pick colour (`I`), Select & move (`M`), Cut (`Ctrl+X`), Copy (`Ctrl+C`), Paste (`Ctrl+V`, including into another frame), Flip (`H`), Delete (`Delete`/`Backspace`), Undo (`Ctrl+Z`), Redo (`Ctrl+Y`), Save (`Ctrl+S`).
- **Canvas helpers**: Zoom slider, pixel Grid toggle, Show previous frame (onion skin), and Restore original per frame.
- **Colours**: Shows colours used by the current asset first, with `More colours` expandable below. Recolour a swatch on the current frame or across every pose of that unit or animal, or add a new colour.
- **Mobile UI**: Adapts cleanly to phones (down to 320 px wide) with a compact sticky picker + Save header, a horizontally scrollable bottom tool bar, 44 px+ tap targets, single-finger drawing, and two-finger pinch to zoom and pan.
- **Add from image**: Choose, drop, or paste a sprite sheet holding one or many animations in rows:
  - Automatically removes transparent, solid coloured, or drawn checkerboard backgrounds (including enclosed checkerboard holes) and drops small text labels.
  - Detects whether drawings already have a dark outline, lets you toggle `Add dark outline`, adjust height (`Size`), flip rows (`Face the other way`), and tap individual frames on the sheet to leave them out.
  - Includes an `Frames found wrong?` drawer for tuning background removal, joining loose parts, or slicing equal-box grids (including sheets with drawn grid lines).
  - Assign detected rows to the asset's poses; all frames of an animal are aligned to one shared canvas size so standing and walking never change size.
- **Save & change history**:
  - `Save` writes overrides to `js/renderer/civ/pixelOverrides.json`, which `pixelRows()` and `paletteFor()` read first (unedited sprites remain untouched).
  - Every save or restore appends one line to changes.jsonl (inside `tools/pixel-studio/`, created on first save) (key, pixel count, cell diff, palette diff, timestamp). Click `Changes` to browse history and jump straight to any edited frame.
- **Update game preview**: Runs `tools/build-web.js` and copies `dist/` to `tasks/2026-12-25-living-world/artifacts/preview-site` (or `PIXEL_STUDIO_PREVIEW`).

## Notes & limits

- Intended for local/LAN use on the owner's network (protected by the `.token` query key, not hardened for the public internet).
- Edited pixels are stored per sprite key in `pixelOverrides.json`; recolouring can optionally update every pose of the same asset at once.
