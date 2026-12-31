# Settings & defaults decisions

Approved defaults and rationale (`js/simulation/core/settings.js` cites [`settings-round-ab.md`](settings-round-ab.md) and [`settings-round-ac.md`](settings-round-ac.md) by line number, so those two files stay untouched).

- **`economyType` (`'openloco'`):** Project rules follow OpenLoco; no OpenTTD target recorded.
- **`timetableLateness` (`false`):** Turning it on changes timetabled orders for every game; `timetableLatenessConditional` stays inert until enabled.
- **`maxBridgeLength` / `maxTunnelLength` (`64`):** Approved default. Singularity counts both heads (64 ≈ OpenTTD 62 between heads). Known bug: `aqueduct.js` counts between heads (off by two vs. the label).
- **`autoslope` (`true`) & `selectGoods` (`true`):** Match OpenTTD defaults.
- **`serviceAtHelipad`, `disableElrails`, `enginePreviewBlock` (`false`):** Kept opt-in.
- **`townTraffic` on existing saves:** Stored values are kept; missing keys fall back to `false` (no migration).
- **Dropped:** Signal timeouts (`BLOCK_TIMEOUT_TICKS` is a fixed constant), noise model (no code), unpowered-electric stall (no target), `max_bridge_height` (no hard cap exists).
- **`mapHeightLimit` (`7`):** OpenTTD's `0` = unlimited; Singularity uses height levels `0..7`, so options are `3..7` (default `7`).
- **`buildOnSlopes` (`true`):** Checked on rail/road lines only, not stations/depots/bridges/tunnels.
- **`trainSignalSide` (`'right'`):** Render-only; direction arrows are not mirrored.
- **`roadStopOnCompetitorRoad` (`true`):** Preserves pre-existing behaviour (bus/truck stops only; tram stops excluded).
- **Vehicle list sorts (`number`, `capacity`):** Appended after existing sorts to preserve default index `0` (`name`). `number` sorts by vehicle id (not OpenTTD unit number); `capacity` sums all cargoes.
