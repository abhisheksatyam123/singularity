# Tools

Developer scripts for building, checking, hosting, benchmarking, simulating and importing assets.

## Build, checks, lint & hosting (top level — referenced by `package.json` / CI)

- `tools/build-web.js` — Unified Vite production build into `dist/` with `assets/` and `build.json` (`bun tools/build-web.js [--out dist] [--base /subpath/]`).
- `tools/check-boundaries.js` — Checks import boundaries, determinism, import cycles and unreachable files (`bun tools/check-boundaries.js`).
- `tools/check-dist.js` — Validates `dist/` build artifacts, OpenGFX manifest and Vite bundles (`bun tools/check-dist.js`).
- `tools/check-host.js` — Smoke-checks a running web host for index, `/healthz`, gzip, ETag and assets (`bun tools/check-host.js [http://host:port]`).
- `tools/check-imports.js` — Verifies every `.js`/`.mjs` file parses and all relative ES imports resolve (`bun tools/check-imports.js`).
- `tools/check-size.js` — Reports source files over the line-count limit (`bun tools/check-size.js`).
- `tools/host.sh` — Manages hosting the production build (`dist/`) + multiplayer server (`sh tools/host.sh start|stop|restart|status|logs|install|uninstall`).
- `tools/lint.js` — Runs `oxlint` with the shrink-only baseline `tools/checks/lint-baseline.txt` (`bun tools/lint.js [--prune]`).
- `tools/world-hash.js` — Prints a short hash of a random world after N days (`bun tools/world-hash.js [seed] [days]`).

### `tools/checks/`

- `tools/checks/ast.js` — Shared AST parsing helper used by `check-boundaries.js` and `check-imports.js`.
- `tools/checks/check-civ-config.js` — Validates civilisation config tables and references (`bun tools/checks/check-civ-config.js --strict`).
- `tools/checks/config.js` — Folder/layer config used by `check-boundaries.js` and `check-size.js`.
- `tools/checks/files.js` — Source file listing helper used by `check-boundaries.js` and `check-size.js`.
- `tools/checks/ratchet.js` — Shrink-only baseline ratchet helper used by `check-boundaries.js` and `lint.js`.

### `tools/deploy/`

- `tools/deploy/deploy.js` — Production deploy script (`bun tools/deploy/deploy.js`).
- `tools/deploy/serve.js` — Static production server for `dist/` with telemetry sink (`bun tools/deploy/serve.js`).

## Benchmarks (`tools/bench/`)

- `tools/bench/bench-battle.mjs` — Large-battle browser benchmark with isolated local server (`bun tools/bench/bench-battle.mjs [output.json] [seconds] [units] [edge] [zoom]`).
- `tools/bench/battle-fixture.mjs` — Browser-side battle setup helper imported by `bench-battle.mjs`.
- `tools/bench/battle-worker.js` — Simulation worker wrapper loaded by `battle-fixture.mjs` at `/tools/bench/battle-worker.js`.
- `tools/bench/bench-render.js` — Real rAF frame-time and `render()` CPU benchmark via Playwright WebGPU (`bun tools/bench/bench-render.js [--url URL] [--json out.json] [--frames 300] [--big] [--soft]`).

## Combat (`tools/combat/`)

- `tools/combat/battle-sim.mjs` — Battle simulation harness (see `docs/BATTLE_SIMULATIONS.md`).

## OpenGFX / OpenTTD extractors (`tools/ogfx/`)

- `tools/ogfx/extract.js` — Extracts OpenGFX temperate sprites and manifests (`bun tools/ogfx/extract.js [--src dir]`).
- `tools/ogfx/extract_arctic.js` — Extracts OpenGFX sub-arctic sprites (`bun tools/ogfx/extract_arctic.js [--src dir]`).
- `tools/ogfx/extract_extra.js` — Extracts OpenGFX extra sprites (`bun tools/ogfx/extract_extra.js [--src dir]`).
- `tools/ogfx/extract_toyland.js` — Extracts OpenGFX toyland sprites (`bun tools/ogfx/extract_toyland.js [--src dir]`).
- `tools/ogfx/extract_tropic.js` — Extracts OpenGFX sub-tropic sprites (`bun tools/ogfx/extract_tropic.js [--src dir]`).
- `tools/ogfx/gen-airport-positions.js` — Generates `js/simulation/transport/air/airportPositions.js` from OpenTTD `airport_movement.h` (`bun tools/ogfx/gen-airport-positions.js <airport_movement.h> > js/simulation/transport/air/airportPositions.js`).
- `tools/ogfx/gen_large_house_table.js` — Generates `js/renderer/pack/tables/large_house_table.js` from OpenTTD (`bun tools/ogfx/gen_large_house_table.js [--ottd dir]`).
- `tools/ogfx/gen_toyland_table.js` — Generates `js/renderer/pack/tables/toyland_table.js` from OpenTTD (`bun tools/ogfx/gen_toyland_table.js [--ottd dir]`).
- `tools/ogfx/gen_tropic_house_table.js` — Generates `js/renderer/pack/tables/tropic_house_table.js` from OpenTTD (`bun tools/ogfx/gen_tropic_house_table.js [--ottd dir]`).
- `tools/ogfx/groups.js` — Sprite group definitions used by `extract.js`.
- `tools/ogfx/industry_chain.py` — Prints OpenTTD industry layout snippets for `js/renderer/pack/tables/ottd_tables.js` (`python3 tools/ogfx/industry_chain.py <openttd/src>`).
- `tools/ogfx/png.js` — PNG encoder/decoder helper used by the OpenGFX extractors.
- `tools/ogfx/pnml.js` — PNML parser helper used by the OpenGFX extractors.

## Pixel Studio (`tools/pixel-studio/`)

See `tools/pixel-studio/README.md`.

- `tools/pixel-studio/catalogue.mjs` — Shared sprite catalogue metadata for Pixel Studio and tests.
- `tools/pixel-studio/import.js` — Browser-side import helper for `index.html`.
- `tools/pixel-studio/server.mjs` — Local Pixel Studio server (`bun tools/pixel-studio/server.mjs`).

## QA (`tools/qa/`)

- `tools/qa/screenshot.js` — Headless Playwright screenshot & pixel-diff harness; default output `scratchpad/screenshot/` (`bun tools/qa/screenshot.js [scene ...] [--out dir] [--compare A B]`).

## Refactor (`tools/refactor/`)

- `tools/refactor/move-modules.mjs` — Bulk-moves repo files from a JSON map and rewrites imports/references (`bun tools/refactor/move-modules.mjs <map.json> [--dry-run]`).
- `tools/refactor/move-modules.test.js` — Unit tests for `move-modules.mjs` (`bun test tools/refactor/move-modules.test.js`).

## Simulation & campaign (`tools/sim/`)

- `tools/sim/balanceSim.js` — Headless 25-year workforce economy KPI harness (`bun tools/sim/balanceSim.js`).
- `tools/sim/headless-match.mjs` — Headless campaign match runner (`bun tools/sim/headless-match.mjs --seed 1 --rivals 1 --ticks 65000`).
- `tools/sim/play-campaign.mjs` — Playwright iPad-touch campaign playthrough check; default output `scratchpad/play-campaign/` (`bun tools/sim/play-campaign.mjs [--only name,name] [--out dir]`).
- `tools/sim/replay.mjs` — Inspects and verifies deterministic replay JSON files (`bun tools/sim/replay.mjs <file.json> [--verify] [--expected checksums.json]`).

## Sprites (`tools/sprites/`)

See `tools/sprites/README.md` for details on importers and `extract-animations.mjs`.

- `tools/sprites/building-activity-points.mjs` — Writes `js/renderer/civ/buildingActivity.data.js` from `tools/data/building-activity/` JSON (`bun tools/sprites/building-activity-points.mjs`).
- `tools/sprites/cut-sprite-sheet.py` — Cuts the Era I forager walk spec sheet into a sprite sheet; default preview `scratchpad/cut-sprite-sheet/preview.png` (`python3 tools/sprites/cut-sprite-sheet.py [--src PATH] [--sheet PATH]`).
- `tools/sprites/embed-atlas-meta.mjs` — Embeds `atlas.json` metadata into `atlas.png` as an iTXt chunk (`bun tools/sprites/embed-atlas-meta.mjs [--dir assets/sprites/characters]`).
- `tools/sprites/extract-animations.mjs` — Generic sprite grid/labelled sheet extractor (`bun tools/sprites/extract-animations.mjs --help`).
- `tools/sprites/import-big-cats.mjs` — Imports lion, lioness, tiger and tigress sheets (`bun tools/sprites/import-big-cats.mjs [source-dir [verify-dir]]`).
- `tools/sprites/import-chieftain.mjs` — Imports chieftain sprite sheet (`bun tools/sprites/import-chieftain.mjs`).
- `tools/sprites/import-clubman.mjs` — Imports clubman sprite sheet (`bun tools/sprites/import-clubman.mjs`).
- `tools/sprites/import-farmer.mjs` — Imports farmer sprite sheet (`bun tools/sprites/import-farmer.mjs`).
- `tools/sprites/import-shaman.mjs` — Imports shaman sprite sheet (`bun tools/sprites/import-shaman.mjs`).
- `tools/sprites/import-sheet-unit.mjs` — Shared sheet-unit PNG/atlas importer used by the per-unit importers (`bun tools/sprites/import-sheet-unit.mjs --help`).
- `tools/sprites/import-spearman.mjs` — Imports spearman sprite sheet (`bun tools/sprites/import-spearman.mjs`).
- `tools/sprites/import-world-buildings.py` — Cuts the 12 Stone Age buildings into `assets/sprites/buildings/stone/` (`python3 tools/sprites/import-world-buildings.py <source.png> [outdir]`).
- `tools/sprites/import-world-terrain.py` — Builds `assets/sprites/terrain/` painted ground textures (`python3 tools/sprites/import-world-terrain.py <source-dir> [--out DIR]`).
- `tools/sprites/import-world-trees.py` — Imports world-tree sheets into `assets/sprites/trees/<id>/` (`python3 tools/sprites/import-world-trees.py <source-dir> [--preview-dir DIR] [--no-write]`).
- `tools/sprites/sprite-gallery.mjs` — Live Playwright check that units, buildings and animations draw their sprites; default output `scratchpad/sprite-gallery/` (`bun tools/sprites/sprite-gallery.mjs [--era N] [--out dir]`).
