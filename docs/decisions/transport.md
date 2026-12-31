# Transport simulation decisions

Why transport rules behave as they do (current defaults live in `js/simulation/core/settings.js`).

- **Autoreplace & groups:** `company.autoreplaceWhenOld` and `company.groupAutoreplace` stay lazy so untouched saves are unchanged. `autoreplaceProtectOttd` (default `false`) switches `replaceProtect` from blocking everything to OpenTTD's rule (blocking only the company-wide rule).
- **Partial refit & timetables:** `partialRefit`, `timetableLateness` and `timetableEstimates` all default `false` to preserve pre-existing behaviour and keep saves clean; estimates are display-only.
- **`gradualLoading` (default `false`):** Uses OpenTTD's per-class load amounts/waits converted from 74 to 96 ticks/day. Deviations: departs immediately on a short cycle (no extra wait), first slice uses `LOAD_TICKS = 40`, no cargo multipliers/NewGRF callbacks, and improved-load waits keep cycling.
- **Road vehicles & trams:** Articulated vehicles cannot overtake (matching OpenTTD). `roadvehQueue` (default `true`) applies to drive-through stop bay tiles because Singularity has no dead-end bays. `roadvehDriveThrough` and `tramQueue` default `false`.
- **Breakdowns & servicing:** `breakdownStop` (default `false`) keeps OpenLoco crawling; `serviceOnDepotVisit` (default `false`) keeps OpenLoco's interval-only reset (`breakdown_chance /= 4` not modelled); `shipBreakdownReduced` and `ageDecayOttd` (365-day years) default `false`.
- **Train crashes:** Cross-owner collisions are skipped (matching OpenTTD). Driver term adds 2 victims per consist (gated by `vehicleCollisions`, default `false`).
- **Unpowered electric trains (`disableElrailsUnpowered`):** Skipped — no zero-power stall model exists.
- **Ships:** Movement stays 4-connected — in both OpenTTD and OpenLoco, "8-way" means 8 sprite facings, not diagonal tile moves. `shipTurnCost` (default `false`) adds YAPF's 90° curve penalty only.
- **Aircraft range:** Not implemented — OpenTTD base-game aircraft all have `max_range = 0` (unlimited); non-zero ranges come only from NewGRF.
