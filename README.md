# Singularity

A browser strategy game written in plain JavaScript ES modules (Bun for dev, checks and tools).

A new game starts the **Singularity** civilisation RTS campaign: gather resources, research technologies,
build a settlement, tame livestock and fight rivals across the **Stone, Bronze and Iron Ages** (new matches
end at the Iron & Classical Age; **victory is by conquest**). You can play **campaign**, **skirmish**,
**LAN** and **multiplayer** matches (including two-player Stone Age duels).

The project began as an OpenTTD-inspired transport game (trains, buses, trucks, ships, aircraft, towns and
industries). That transport and city-sim game still lives in the codebase — see
[`docs/PLAYER_GUIDE.md`](docs/PLAYER_GUIDE.md) and [`docs/README.md`](docs/README.md) for the full docs index.

> **WebGPU only.** The game world is drawn exclusively with WebGPU — there is no Canvas2D fallback.
> Use a current Chrome, Edge, Firefox or Safari with hardware acceleration enabled, served over
> `https://` on a LAN/Tailscale address or `http://localhost` for local dev. (2D canvas is used only
> internally for overlays, the minimap and offscreen sprite baking.)

## Quick start

```sh
bun run dev        # http://localhost:5173 (PORT overrides; localhost is a secure context)
bun run check      # imports, layer boundaries, cycles, civ config
bun run lint       # oxlint
bun run typecheck  # tsc --noEmit (js/gpu2d/** + api.d.ts)
bun run test       # test suite
bun run build:web  # build dist/ for static hosting
```

No runtime dependencies and no build step in dev: the browser loads native ES modules from `js/`.

## Campaign basics

- Choose **0–3 rivals** and a difficulty in New Game.
- Gather food and wood, then open the **Tech Tree** to unlock equipment, units and buildings. Research **Bronze Metallurgy** to leave the Stone Age; later advances unlock within the Stone, Bronze and Iron Ages (`LAST_PLAYABLE_ERA = 2` in `js/config/progression/eraTable.js`).
- **Livestock:** research **Fire Hearths** (dogs), **Agriculture & Oxen** (oxen) and **Horse Taming** (horses). Select a villager, tap a wild animal and choose **Tame**; breed more at an **Animal Pen**.

## Headless tools

```sh
bun tools/sim/headless-match.mjs --seed 1 --rivals 1 --ticks 65000
bun tools/combat/battle-sim.mjs                    # regenerate docs/BATTLE_SIMULATIONS.md + SVGs
bun tools/sprites/sprite-gallery.mjs --out gallery         # requires dev server on :8466 + Playwright Chromium
```

## Deploying & hosting

```sh
bun run build:web && bun run check:dist   # static bundle in dist/
bun run deploy                            # publish an atomic versioned release (see docs/DEPLOY.md)
sh tools/host.sh start                    # serve dist/ on your Tailscale IP (PORT=8080)
```

For HTTPS LAN duels, systemd units, rollback and Tailscale serving, see [`docs/DEPLOY.md`](docs/DEPLOY.md).

## Feature flags (`js/config/features.js`)

| Flag | Default | Effect |
| --- | --- | --- |
| `metro` | `false` | Metro window, lens and hotkey. |
| `trams` | `false` | Tram track, stops and vehicles. |
| `townAuthorityRefusal` | `false` | Low local-authority ratings refuse building/demolition. |
| `blueprints` | `true` | Copy/paste track, road, station and signal layouts. |
| `steepLand` | `true` | Double-height slopes that refuse track/roads/stations/depots. |
| `viaducts` | `true` | Straight elevated decks at a chosen height. |
| `waterLevels` | `true` | Raise/lower enclosed lake water levels. |

## Project layout

| Folder | Responsibility |
| --- | --- |
| `js/config/` | Static data tables (`city/`, `civ/`, `industry/`, `progression/`, `transport/`) and `features.js`. |
| `js/simulation/` | Pure, deterministic simulation (no DOM): `core/`, `world/`, `transport/`, `city/`, `industry/`, `company/`, `progression/`, `civ/`, `diagnostics/`. |
| `js/renderer/` | Renderer helpers by subject (`terrain/`, `transport/`, `city/`, `civ/`, `effects/`, `overlays/`) and sprite art. |
| `js/gpu2d/` | WebGPU world backend (2D canvas only for overlays, minimap and offscreen baking). |
| `js/input/`, `js/ui/`, `js/audio/` | Controls, HUD/windows, recorded SFX (`assets/audio/sfx/`) and Web Audio. |
| `js/net/`, `server/` | Multiplayer client, company lobby (`server.js`) and LAN duel server (`server/duelServer.js`). |
| `js/simworker/`, `js/workers/` | Simulation, crowd-helper and save compression Web Workers. |
| `tools/`, `tests/`, `docs/` | Checks/build/deploy scripts, tests and [`docs/README.md`](docs/README.md). |

## Contributing & license

See [`CONTRIBUTING.md`](CONTRIBUTING.md).

**GPL-2.0** (`LICENSE`): parts of the transport layer and OpenGFX assets (`assets/opengfx/`) are ported from
[OpenTTD](https://github.com/OpenTTD/OpenTTD) and [OpenGFX](https://github.com/OpenTTD/OpenGFX) (GPL-2.0).
`js/renderer/net/locoPieces.js` is ported from [OpenLoco](https://github.com/OpenLoco/OpenLoco) (MIT).
