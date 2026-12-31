# Map generation & climate decisions

Rationale for persisted mapgen choices, heightmap transforms, water borders, snow line and climate growth gates.

## Persisted New Game map options & `townLayout`

- Browser-only key `tt.newGameMapgen` stores non-default values for mapgen selects (`terrain`, `seaLevel`, `rivers`, `cliffs`, `lakes`, `mountainStyle`, `smoothness`, `variety`, `townDensity`, `townLayout`, `industryDensity`, `climate`, `snowLine`, `heightmapRotation`, `waterBorders`). Selecting a default removes the entry; invalid/unknown entries fall back to `MAPGEN_DEFAULTS`.
- `townLayout` (default `'mixed'`) is also a `SETTING_META` entry (`newGame: true`) mirrored from `state.mapgen.townLayout` so the Settings window shows what the current map uses. Changing it applies only to new maps.
- Seed, map size, town count, start year, scenario, economy options, company colour and heightmap file handles are intentionally not persisted.

## Climate growth gates (`climateGrowthOttd`, default `false`)

- Off = pre-existing Singularity gates (arctic towns above snow line always need food; desert towns always need food and water; funding does not bypass gates).
- On (OpenTTD `UpdateTownGrowth`):
  - Funded towns (`fundMonths > 0`) bypass both gates.
  - Arctic towns above snow line need food only when `population > 90`.
  - Desert towns need food and water only when `population > 60`.
  - On arctic maps with `farmFields` on, farm field sites with `height + 2 >= snowLine` are rejected.
- `old_act` maps to `town.foodLastMonth > 0` (and `town.waterLastMonth > 0` for desert). Temperate maps are untouched.

## Heightmap rotation (`heightmapRotation`, default `'none'`)

- New-game mapgen option (stripped at default so default saves are unchanged). Supports exact dihedral permutations: `none`, `rot90`, `rot180`, `rot270`, `flipX`, `flipY`, `transpose`, `antiTranspose`.
- Applied in `generateTerrainFromHeights` before slope limiting, rivers/lakes and cover placement. Quarter-turns and transposes require a square map. Ignored on noise-generated maps.
- Aspect-ratio preservation is not implemented (heightmaps are stretched to map size).

## Water borders (`waterBorders`, default `'none'`)

- New-game mapgen option (stripped at default): floods chosen map-edge tiles to `terrain = 'water'`, `height = 0` at the start of `finishTerrain` (before `limitSlopes`, so coasts step naturally).
- Values: `none`, `all`, `random`, or comma-separated `north`/`east`/`south`/`west`.
- `'random'` hashes `String(seed) + ':waterBorders'` separately from the terrain RNG so it is deterministic, never perturbs town/industry placement, and always chooses a non-empty subset (1..15). No void-border mode exists.

## Snow line (`snowLine`, default `5`)

- Mapgen option in `0..7` height levels: Low (`3`), Medium (`5`, default), High (`7`).
- Terrain snow starts at `snowLine + 2` (`SNOW_TERRAIN_OFFSET = 2`), where OpenTTD's snow density reaches full snow: Low → height `5`, Medium → height `7` (matches the old hard-coded threshold), High → `9` (no snow terrain on a `0..7` map).
- Climate rules (growth gate, density, farm fields) use `snowLine` directly, creating OpenTTD's 2-level transition ramp where partial snow precedes full snow terrain.
- Terrain snow applies in every climate (including temperate); only climate gameplay effects are sub-arctic only.
