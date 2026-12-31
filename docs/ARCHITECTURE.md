# Architecture

Cross-cutting rules that do not fit in a single file header. File-level contracts live at the top of each module; folder overviews live in `js/*/README.md` (linked from [`README.md`](../README.md)).

## Two games in one codebase

This repository contains two games sharing `Game`, `state`, the WebGPU renderer and the UI shell:

1. **Singularity campaign / RTS** (default for new games via `js/initialGame.js`): Stone, Bronze and Iron Ages, gathering, research, livestock, armies, skirmish presets, LAN matches and two-player duels.
2. **Transport and city simulation** (OpenTTD/OpenLoco-inspired): tile terrain, towns, industries, cargo chains, rail/road/ship/air networks, vehicles, orders, signals, finances and optional Republic economy systems (`js/config/features.js` gates suspended systems like `metro` and `trams`).

## Layer rules

Enforced by `bun run check` (`tools/checks/config.js`):

- `js/simulation/` and `js/config/` may **not** import `ui`, `renderer`, `gpu2d`, `input`, `audio`, `net`, `main` or `workers`.
- `js/renderer/` and `js/gpu2d/` may **not** import `ui`, `input`, `audio` or `main`.
- `js/workers/` and `js/simworker/` may **not** import `ui`, `input`, `audio` or `main`.
- `js/simulation/` must stay **pure and deterministic** (no DOM, `Math.random`, clock or timers; transcendental math comes from `js/simulation/core/detMath.js`).
- Every `.js` file under `js/` and `assets/` must be reachable from `index.html`, an `.html` viewer, `tools/`, `tests/`, `server/`, `server.js` or `vite.config.ts`.
- Allowlists (`tools/checks/boundaries-allow.txt`, `tools/checks/cycles-allow.txt`, `tools/checks/lint-baseline.txt`) shrink only.

## Boot, state and commands

- `index.html` loads `js/main.js`, which selects a game via `js/initialGame.js` (explicit `?battle=` / `?scenario=`, then autosave/resume choice, then a fresh campaign or random map), creates the WebGPU renderer via `js/renderer/core/createRenderer.js`, wires input/HUD/audio/workers and starts the fixed-step loop (`js/ui/core/loop.js`).
- `Game` (`js/simulation/core/game.js`) owns a plain JSON-serialisable `state` object, the seeded RNG and an event emitter (`js/simulation/core/events.js`). UI and renderers read `state` and call `Game` commands rather than mutating state directly.
- Multiplayer and replayable actions flow through `js/simulation/core/commandBus.js` (`executeCommand`).

## One simulation tick

`Game.step()` runs in this order:

1. OpenLoco-style transport loop (`js/simulation/core/gameLoop.js`): day counter (`DAY_INCREMENT = 682`, ~96.09 ticks/day), daily/monthly/yearly managers for tiles, towns, industries, vehicles, stations, companies, AI rivals, subsidies, contracts, trees, disasters and CargoDist.
2. Campaign / 10,000-year history hooks (when `state.history10k.enabled`): wilderness clearing, monthly agriculture/population/era sync/villager growth, yearly era advance.
3. Spline vehicles (if any), then **`tickCivRts(state)`** (`js/simulation/civ/world/civTick.js`) when in RTS/campaign mode: territory, units/research/ages, transit commutes, armory, commanders, gathering, livestock, separation, spatial hash, combat, alerts, Battle Lab, naval, air/missiles, supply, diplomacy, rival AI, wonders, barter, auto-queue, fog-of-war, victory check, path budget release.
4. City buildings, research, supply chain, waste, distribution, technical services, fuel, zoning and city events (no-ops when unused).

## One rendered frame

- Rendering is **WebGPU-only** (`js/gpu2d/Gpu2DRenderer.js` on `#world-gpu2d`). There is no Canvas2D world fallback; a fatal GPU failure stops the world and shows the error page.
- Each `render()` runs:
  1. The transparent 2D overlay canvas (`BaseOverlayRenderer`, `overlayOnly`) for labels, ghosts, selection, smoke and overlays.
  2. Early-out when paused and nothing changed (camera, tick, lighting, dirty caches).
  3. Phase 1 before `beginFrame()`: collect visible terrain/object chunks within frame CPU budgets (tighter while panning), upload dirty textures and pack sprite/city atlases so no GPU texture lifecycle calls happen inside a render pass.
  4. Phase 2: draw terrain, instanced world sprites (from baked sprite atlases — missing sprites draw nothing), network/water layers and lighting/grading.
- `bun run typecheck` (`tsc --noEmit`) checks `js/gpu2d/**` and `js/renderer/core/api.d.ts`.

## Where the simulation runs (threading)

- **Default (page thread):** `Game.step()` runs on the main thread. Three lazy Web Worker pools spawn zero workers at boot:
  - `simPool` (`js/workers/simPool.js`): offloads env/route/town batches above IPC thresholds when `asyncWorkerHorizon === 0`.
  - `simWorkerPool` (`js/workers/simWorkerPool.js`): opt-in fixed-horizon (`T -> T + K`) economy/spatial/path workers when `asyncWorkerHorizon > 0`. Late replies fall back deterministically to identical sync kernels (`js/workers/simKernels.js`).
  - `saveWorker` (`js/ui/saveWorker.js`): streams JSON + LZ compression off-thread during saves.
- **Simulation worker (`js/simworker/`):** Battle Lab (`?battle=`) and LAN matches run `Game.step()` in a module worker by default (`?simworker=0` keeps it on the main thread). The page keeps a typed-array mirror and network I/O; company multiplayer still steps on the main thread.
- **Crowd helpers (`js/simworker/crowdPool.js`):** up to 3 (`min(3, cores - 4)`) nested workers share `SharedArrayBuffer` arrays with the sim worker to split separation (from 2,000 units) and nearest-enemy queries (from 400 units). Requires a cross-origin isolated page (COOP/COEP headers); otherwise the sim worker runs those loops alone with identical bits.

## Determinism rules and why

- Determinism keeps **LAN lockstep matches**, **save/reload parity** and **headless tests** reproducible across engines and CPUs.
- `stateChecksum` (`js/simulation/core/save/stateChecksum.js`) folds authoritative simulation state; LAN matches compare it periodically across peers and between the sim worker and main thread (`tests/lan-worker.test.mjs`).
- Non-authoritative caches and worker pools are attached as **non-enumerable** properties (e.g. `_simWorkerPool`, `_workerCommits`) so `JSON.stringify(state)` and `tools/world-hash.js` ignore them.
- `js/simulation/core/detMath.js` provides exact FDLIBM-derived replacements for non-exact `Math.*` functions. `tests/goldens/sim-digest.json` and `bun tools/world-hash.js` pin regression digests.

## Saves and state versions

- `SAVE_VERSION = 1` (`js/simulation/core/constants.js`) gates structural compatibility; `SAVE_REVISION = 3` (`js/simulation/core/save/saveMigrate.js`) tracks explicit migrations (`MIGRATIONS[r]` upgrades `r -> r + 1`; higher revisions are refused).
- Additive lazy fields need no revision bump: `migrate()` fills defaults on load, and untouched saves omit default fields.
- Browser storage (`js/ui/core/save/storage.js`) holds 3 manual slots, `autosave` (Continue) and the `auto-1..3` ring (LZ-compressed JSON). If `autosave` fails to load at boot, `js/ui/core/save/autosaveGuard.js` locks it for the session so the recoverable payload is not overwritten.

## Last playable age

New matches end at `LAST_PLAYABLE_ERA` (`js/config/progression/eraTable.js`, index `2` = Iron & Classical Age), stored per match as `history10k.lastEra` (campaign) or `civRts.lastEra` (local/skirmish). Read with `lastEraIndex(state)` / `hasAgeCap(state)` (`js/simulation/progression/ageCap.js`). Saves without the field remain uncapped. With a cap, conquest is the only victory and `tests/iron-age-cap.test.js` checks reachability.

## Dev server & build

- `bun run dev` (`bun server.js`, port `5173`): static ES modules + multiplayer `/ws`, `/api/rooms/*`, `/telemetry`.
- `bun run dev:vite` (port `5174`): Vite dev server proxying `/ws`, `/api`, `/telemetry` to `TT_BUN_URL`.
- `bun run build:web` writes `dist/` (hashed `vite-assets/` + copied `assets/`).

## Benchmark

- Render benchmark: `bun tools/bench/bench-render.js [--url http://localhost:5174/] [--json out.json] [--frames 300] [--big] [--scene id,..] [--soft]`. Reports rAF frame times (p50/p90/p99, fps; capped at 60 fps in headless Chromium) and `render()` CPU time. Uses real WebGPU/Vulkan unless `--soft` is passed.
- Four-corner live battle: `PROFILE=1 bun tools/bench/bench-battle.mjs battle.json 30 1250 512 0.5` (seconds/corner, units/faction, map edge, zoom; `SIM=main`, `HELPERS=n`). Runs all 8 factions in one browser at speed 1 with no AI or network latency; compare both `fps` and `tps`. Do not add browser PSS and GPU-process DRM resident memory (they can overlap).

## Screenshots

- Headless harness: `bun tools/qa/screenshot.js [scene ...] [--out dir]` (Playwright Chromium, 1600×1000 DPR 1, paused at noon, fresh browser context). Default output directory: `scratchpad/screenshot/`.
- Pixel diff: `bun tools/qa/screenshot.js --compare <dirA> <dirB> [--diff dir]`.
- Drives the live app through debug globals `window.__app`, `window.__renderer` and `window.__game`.
