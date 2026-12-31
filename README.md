# Singularity

A browser strategy game written in plain JavaScript ES modules (Bun for dev, checks and tools).

A new game starts the **Singularity** civilisation RTS campaign: gather resources, research technologies,
build a settlement, tame livestock and fight rivals across the **Stone, Bronze and Iron Ages** (new matches
end at the Iron & Classical Age; **victory is by conquest**). You can play **campaign**, **skirmish**,
**LAN** and **multiplayer** matches (including two-player Stone Age duels).

The project began as an OpenTTD-inspired transport game (trains, buses, trucks, ships, aircraft, towns and
industries). That transport and city-sim game still lives in the codebase.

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

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Cross-cutting rules: two games in one repo, layers, one tick, one frame, threading, determinism, saves, benchmarks and screenshots.
- [`docs/PLAYER_GUIDE.md`](docs/PLAYER_GUIDE.md) — Player reference for the city and transport simulation modes.
- [`docs/COMBAT_SYSTEM.md`](docs/COMBAT_SYSTEM.md) — Combat rules, damage formula, counters, auras and supply checked by `tests/combat-regression.mjs`.
- [`docs/BATTLE_SIMULATIONS.md`](docs/BATTLE_SIMULATIONS.md) — Generated battle report with SVG charts (`bun tools/combat/battle-sim.mjs`).
- [`docs/PIXEL_ART_STYLE.md`](docs/PIXEL_ART_STYLE.md) — Campaign pixel-art grid, palette, outline and animation rules.
- [`docs/DEPLOY.md`](docs/DEPLOY.md) — Static hosting, atomic release deploys (`bun run deploy`), systemd services, LAN duels, HTTPS certificates and Tailscale hosting.
- `docs/decisions/` — Why transport/economy/settings/UI/map rules are as they are (`transport.md`, `economy.md`, `settings.md`, `ui.md`, `map-and-climate.md`, plus `settings-round-ab.md` and `settings-round-ac.md` cited by `js/simulation/core/settings.js`).

Code-level overviews live in file headers and folder READMEs: [`js/README.md`](js/README.md), [`js/simulation/civ/README.md`](js/simulation/civ/README.md), [`js/renderer/README.md`](js/renderer/README.md), [`js/gpu2d/README.md`](js/gpu2d/README.md), [`js/simworker/README.md`](js/simworker/README.md), [`js/net/README.md`](js/net/README.md), [`tools/README.md`](tools/README.md).

## Campaign basics

- Choose **0–3 rivals** and a difficulty in New Game.
- Gather food and wood, then open the **Tech Tree** to unlock equipment, units and buildings. Research **Bronze Metallurgy** to leave the Stone Age; later advances unlock within the Stone, Bronze and Iron Ages (`LAST_PLAYABLE_ERA = 2` in `js/config/progression/eraTable.js`).
- **Livestock:** research **Fire Hearths** (dogs), **Agriculture & Oxen** (oxen) and **Horse Taming** (horses). Select a villager, tap a wild animal and choose **Tame**; breed more at an **Animal Pen**.

## Headless tools

```sh
bun tools/sim/headless-match.mjs --seed 1 --rivals 1 --ticks 65000
bun tools/combat/battle-sim.mjs                          # regenerate docs/BATTLE_SIMULATIONS.md + SVGs
bun tools/sprites/sprite-gallery.mjs --out gallery       # requires dev server on :8466 + Playwright Chromium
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

## Contributing & license

See [`CONTRIBUTING.md`](CONTRIBUTING.md).

**GPL-2.0** (`LICENSE`): parts of the transport layer and OpenGFX assets (`assets/opengfx/`) are ported from
[OpenTTD](https://github.com/OpenTTD/OpenTTD) and [OpenGFX](https://github.com/OpenTTD/OpenGFX) (GPL-2.0).
`js/renderer/net/locoPieces.js` is ported from [OpenLoco](https://github.com/OpenLoco/OpenLoco) (MIT).
