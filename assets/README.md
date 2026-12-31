# Assets layout

Runtime media shipped with the game lives here. The Vite build copies
runtime assets to `dist/assets` (excluding `source/`, READMEs and caches —
see `vite.config.ts`).

| Path | What | Entry point |
|---|---|---|
| `sprites/index.json` | Baked sprite-atlas registry, schema `sprite-atlases/1`; entries `characters/<stem>`, `trees/<stem>` with `dir` relative to the index | `js/renderer/core/spriteAtlases.js` |
| `sprites/characters/<stem>/` | Character atlases (`atlas.png` + `atlas.json`, optional `mask.png`, `weapons/`) | registry above; viewer `characters/bodies.html` |
| `sprites/trees/<stem>/` | Static tree atlases | registry above; viewer `trees/index.html` |
| `sprites/buildings/manifest.json` | Painted building PNGs per era (`stone/`, `bronze/`, `iron/`, `medieval/`, `gunpowder/`, `industrial/`, `modern/`, `ai/`) | `js/renderer/core/paintedSprites.js` |
| `sprites/units/manifest.json` | Legacy manifest-driven unit sheets | `js/renderer/core/unitSpriteAtlas.js` |
| `opengfx/` | OpenTTD/OpenGFX packs (GPL-2.0, see `opengfx/LICENSE`) — do not rename | `js/renderer/pack/loader.js` |
| `characters/` | Standalone character viewer (public URL preserved) | `characters/index.html` |
| `trees/` | Standalone tree viewer + catalog/wind helpers (public URL preserved) | `trees/index.html` |
| `audio/` | Recorded sound effects under `audio/sfx/` (64 sounds in `audio/sfx/manifest.json`, credits in `audio/sfx/CREDITS.md`), alongside synthesized Web Audio in `js/audio/` | `js/audio/civSfx.js` |
| `source/` | Authoring-only originals incl. `samples/` scratch art; **not shipped** (see `source/README.md`) | — |
