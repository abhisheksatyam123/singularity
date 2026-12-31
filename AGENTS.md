# Working in this repository

A browser strategy game in plain JavaScript modules, drawn with WebGPU. Two games share the code: the **Singularity** civilisation
RTS (folders named `civ`: Stone to Iron Age, conquest victory, campaign, skirmish, LAN) and the older transport game (rail, road, towns).

**The comment at the top of each file is its documentation.** `bun run map js/simulation/civ` lists the files of a folder with
the first sentence of each. Do not add `.md` files; write a clear header, clear names, and few other comments.

## Where to start

| To change | Start at |
| --- | --- |
| Units, buildings, technologies, weapons (numbers and lists) | `js/config/civ/`, `js/config/progression/` |
| What happens in one campaign tick | `js/simulation/civ/world/civTick.js` |
| Unit orders and movement; fighting; gathering; rival AI | `js/simulation/civ/units/civUnits.js`; `js/simulation/civ/combat/civCombat.js`; `js/simulation/civ/economy/civGathering.js`; `js/simulation/civ/ai/campaignRival.js` |
| A player command (works in LAN and replays) | `js/simulation/core/commandBus.js`, `game.js` |
| How the campaign world is drawn; how a person looks | `js/renderer/civ/civWorldLayer.js`; `js/renderer/civ/people/` |
| WebGPU, atlas pages, shaders | `js/gpu2d/Gpu2DRenderer.js` |
| Campaign HUD; windows | `js/ui/hud/civ/`; `js/ui/windows/index.js` |
| Simulation worker and helper threads; LAN and lobby | `js/simworker/host.js`; `js/net/mpSession.js` |
| Start-up and wiring | `js/main.js` |

## Rules

- `js/simulation/` and `js/config/` import no UI, renderer or worker code. The simulation is deterministic: LAN players compare
  checksums, so use the game's random numbers and `js/simulation/core/detMath.js`, never `Math.random`, the clock or `Math.sin`. `bun run check` enforces
  both; the few old exceptions are listed in `tools/checks/boundaries-allow.txt`.
- UI and renderer read `game.state` and change it only through game commands.
- `tests/goldens/` holds expected simulation results. A mismatch means the game's behaviour changed: rewrite it only when that was
  intended, with `bun tests/sim-digest.mjs write` and no scenario name (a name drops all other scenarios).
- Delete code that nothing uses. The lists in `tools/checks/*.txt` may only shrink.
- `tasks/`, `dist/`, `scratchpad/` are git-ignored: notes, builds and tool output go there, never into the repository.

## Before you commit

```sh
bun run check && bun run lint && bun run typecheck
bun test "$PWD"/tests/<name>.test.js    # one file; *.test.mjs files run with plain bun
bun run test                            # everything, about 5 minutes
bun run dev                             # http://localhost:5173, needs a browser with WebGPU
```

Speed of large battles: `tools/bench/bench-battle.mjs`. Deployment: `docs/DEPLOY.md`. How the parts fit together: `docs/ARCHITECTURE.md`.
