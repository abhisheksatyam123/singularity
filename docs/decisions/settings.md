# Settings & defaults decisions

Rules governing game settings and defaults in the transport simulation (`js/simulation/core/settings.js` `DEFAULT_SETTINGS`, metadata in `js/ui/prefs/settingsGroups.js`).

> Two older round files remain unchanged at their original paths because comments in `js/simulation/core/settings.js` cite their line numbers:
> - [`settings-round-ab.md`](settings-round-ab.md) (`loanInterestRate`, `townFounding`, `infiniteMoney`, `cargoAgingRate`, `serviceAtHelipad`)
> - [`settings-round-ac.md`](settings-round-ac.md) (`exclusiveRights`, `roadStopOnTownRoad`, `engineRenewMonths`, `engineRenewMoney`)

## Approved defaults and closed items

| Item | Decision | Reason |
| --- | --- | --- |
| `economyType` | Keep `'openloco'` | Project rules follow OpenLoco; no OpenTTD target recorded. |
| `timetableLateness` | Keep `false` | Enabling changes timetabled orders for every game. `timetableLatenessConditional` stays inert until enabled. |
| `maxBridgeLength` / `maxTunnelLength` | Keep `64` | Approved default. Singularity counts both bridge/tunnel heads, so 64 corresponds to ~62 tiles between heads. (Note: `aqueduct.js` counts between heads and is off by two vs. the "heads included" label.) |
| `autoslope` | Keep `true` | Matches OpenTTD `construction.autoslope`. |
| `serviceAtHelipad`, `disableElrails` | Keep `false` | Opt-in OpenTTD rules. |
| `selectGoods` | Keep `true` | Matches OpenTTD default (a station accepts producer cargo after a vehicle tries to load there). |
| `townTraffic` (existing saves) | Keep saved value; missing key uses default (`false`) | `getSetting` honours stored keys and falls back to `DEFAULT_SETTINGS`; no migration needed. |
| Signal timeouts / noise model / unpowered-electric stall | Dropped | No setting or stall model exists (`BLOCK_TIMEOUT_TICKS` is a fixed constant; no noise code exists). |

## Construction settings (`construction.*`)

| Setting | Default | OpenTTD default | Behaviour & caveats |
| --- | --- | --- | --- |
| `trainSignalSide` | `'right'` | Follows road side | Render-only signal post side (`'left'`, `'right'`, `'driving'`). Direction arrows are not mirrored. |
| `buildOnSlopes` | `true` | `true` | When `false`, `buildRail` / `buildRoad` refuse lines crossing non-level tiles. Stations, depots, bridges and tunnels are not checked. |
| `mapHeightLimit` | `7` | `0` (no limit) | Caps terrain height in terraforming. Singularity uses levels `0..7`, so options are `3..7` (default `7` = current cap). |
| `max_bridge_height` | Not added | `12` | No hard-coded bridge-height cap exists; decks only need to clear the ground below. |

## Competitor road stops, vehicle sorts, engine preview block

- **`roadStopOnCompetitorRoad` (default `true` = allowed):** Matches pre-existing behaviour. When `false`, bus/truck stops (not tram stops) are refused on road tiles owned by another company (`'rival'` or `'company'` with differing owner id).
- **Vehicle list sorts `number` and `capacity`:** Appended after existing sorts so default sort (`name`, index 0) is unchanged. `number` sorts by vehicle id (not OpenTTD unit number); `capacity` sums total capacity across all parts and cargoes.
- **`enginePreviewBlock` (default `false`):** When `true`, declining or timing out an engine preview blocks that company for 600 days (20 × 30 days) instead of immediately releasing the model to the public. If every candidate is blocked, preview retries every 30 days until the block expires. AI rivals always accept previews.
