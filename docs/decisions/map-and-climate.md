# Map generation & climate decisions

Why mapgen and climate options behave as they do.

- **New Game mapgen persistence (`tt.newGameMapgen`):** Stores only non-default selects; seeds, map size, town count, start year, scenario, economy options, company colour and heightmap handles stay per-session. `townLayout` is mirrored into `state.settings` so Settings reflects the current map, though changing it affects only new maps.
- **`climateGrowthOttd` (default `false`):** Keeps Singularity's stricter gates unless opted in; OpenTTD's `old_act` maps to `foodLastMonth`/`waterLastMonth`.
- **`heightmapRotation` (default `'none'`):** Dihedral permutations on square maps only (noise maps ignore it). Aspect-ratio preservation is not implemented (heightmaps are stretched).
- **`waterBorders` (default `'none'`):** `'random'` hashes `seed + ':waterBorders'` separately from the terrain RNG so it never perturbs town/industry placement, and always picks a non-empty subset (1..15). No void-border mode exists.
- **`snowLine` (default `5`):** Terrain snow starts at `snowLine + 2` (`SNOW_TERRAIN_OFFSET = 2`), matching OpenTTD's full-snow density ramp so default `5 + 2 = 7` preserves old maps; High (`7`) produces no snow terrain on `0..7` heights. Terrain snow applies in every climate; climate gameplay gates remain sub-arctic only.
