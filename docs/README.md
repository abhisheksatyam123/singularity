# Documentation index

One-line guide to every document in `docs/`.

## Play
- [`PLAYER_GUIDE.md`](PLAYER_GUIDE.md) — Reference for the city and transport modes (tools, windows, shortcuts, settings).

## Architecture
- [`ARCHITECTURE.md`](ARCHITECTURE.md) — Module layout, state/command contracts, renderer (WebGPU), Vite dev, benchmarks and the Iron Age cap.
- [`HYBRID_WORLD_ARCHITECTURE.md`](HYBRID_WORLD_ARCHITECTURE.md) — Three-layer world design: tile grid/territory, spline transport graph and continuous unit space.
- [`SPEC_THREADING_ARCHITECTURE.md`](SPEC_THREADING_ARCHITECTURE.md) — Web Worker pools (`simPool`, `simWorkerPool`, `saveWorker`, Battle Lab and LAN `simworker`, crowd helpers).
- [`logger.md`](logger.md) — Opt-in OPFS file logger (`?log=1`, `window.__ttLog`).

## Simulation
- [`CIV_RTS_FEATURE_CATALOG.md`](CIV_RTS_FEATURE_CATALOG.md) — Singularity RTS design catalog (eras, technologies, units, buildings, animation states).
- [`COMBAT_SYSTEM.md`](COMBAT_SYSTEM.md) — Combat rules, damage formula, counters, auras and supply checked by `tests/combat-regression.mjs`.
- [`COMBAT_DAMAGE_MATRIX.md`](COMBAT_DAMAGE_MATRIX.md) — Point-in-time damage/TTK snapshot across unit pairs (paired with [`combat-damage-matrix.csv`](combat-damage-matrix.csv)).
- [`BATTLE_SIMULATIONS.md`](BATTLE_SIMULATIONS.md) — Generated battle report with SVG charts in `battle-sim/` (`bun tools/combat/battle-sim.mjs`).
- [`SPEC_COUNTRY_MANAGEMENT.md`](SPEC_COUNTRY_MANAGEMENT.md) — Draft spec and progress ledger for the Republic (Workers & Resources–style) transport/economy mode.

## Art
- [`PIXEL_ART_STYLE.md`](PIXEL_ART_STYLE.md) — Campaign pixel-art grid, palette, outline and animation rules.

## Deployment
- [`DEPLOY.md`](DEPLOY.md) — Static hosting, atomic release deploys (`bun run deploy`), systemd services, LAN duels, HTTPS certificates and Tailscale hosting.

## Decisions
- [`decisions/transport.md`](decisions/transport.md) — Rationale for autoreplace, refit, timetables, road/tram queueing, breakdowns, ships and aircraft.
- [`decisions/economy.md`](decisions/economy.md) — Rationale for loans, bankruptcy opt-ins, industry lifecycle, town authority and town growth.
- [`decisions/settings.md`](decisions/settings.md) — Approved defaults, construction settings, competitor stops, sorts and preview blocking.
- [`decisions/ui.md`](decisions/ui.md) — Transparency classes, fixed shortcuts, hotkey combos, window shade/pin and group statistics.
- [`decisions/map-and-climate.md`](decisions/map-and-climate.md) — Persisted New Game map options, climate growth gates, heightmap rotation, water borders and snow line.
- [`decisions/settings-round-ab.md`](decisions/settings-round-ab.md) — Preserved historical record cited by `js/simulation/core/settings.js` (lines 87, 149).
- [`decisions/settings-round-ac.md`](decisions/settings-round-ac.md) — Preserved historical record cited by `js/simulation/core/settings.js` (lines 416, 418).
