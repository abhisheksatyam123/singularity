# Transport simulation decisions

Rationale for vehicle, timetable, road/tram, rail, ship and aircraft rules in the transport simulation. Current defaults live in `js/simulation/core/settings.js`.

## Autoreplace, autorenew & groups

- **Per-rule "replace when old" (`company.autoreplaceWhenOld`):** Lazy map `{ [oldModelId]: true }` (absent = replace at any age). When set, replaces a matched vehicle in a depot only once `age > effectiveMaxAge(state, v)`. Clearing the rule clears the flag.
- **Per-group and wagon-kind autoreplace (`company.groupAutoreplace`):** Lazy map `{ [groupId]: { [oldModelId]: newModelId } }`. A vehicle's group rule overrides the company-wide rule. Both setters also accept `kind: 'wagon'` models so train wagons can be remapped.
- **`autoreplaceProtectOttd` (default `false`):** Controls what `group.replaceProtect` blocks. Off = blocks group rules, company-wide rules and autorenew. On (OpenTTD) = blocks only the company-wide rule; the group's own rule (including wagon remaps) and age-based autorenew still run.
- **Nested & per-type groups:** `group.parentId` is lazy (absent = top level); reparenting rejects unknown parents, self-parenting and cycles. `strictGroupKind` enforces single-vehicle-type groups (trains, road, aircraft, ships) when enabled.

## Loading, refit & timetables

- **`partialRefit` (default `false`):** Off = vehicles must be empty in a depot to refit. On = allows refitting loaded vehicles in a depot (OpenTTD `RefitVehicle` semantics).
- **`gradualLoading` (default `false`):** Opt-in per-cycle loading and unloading using OpenTTD's per-class load amounts and waits converted from 74 to 96 ticks/day (`52/26/13/26`), with station-length loading penalty applied per wait. Deviations: departs immediately after a short cycle (no extra wait), first slice uses `LOAD_TICKS = 40`, cargo multipliers/NewGRF callbacks are not modelled, air mail matches any aircraft carrying `MAIL`, and improved-load waits keep cycling.
- **`timetableLateness` (default `false`):** Opt-in OpenTTD lateness scheduling. Adjusts station wait to `max(waitDays * TICKS_PER_DAY - lateness, 0)` using a lazy signed `lateTicks` counter per vehicle. Off leaves wait tests untouched and writes no fields.
- **`timetableEstimates` (default `false`):** Opt-in display-only measured times (`estWaitDays` / `estTravelDays`, lazy per order) recorded on completed legs when the corresponding field is not explicitly timetabled. Never feeds holds or lateness.

## Road vehicles & trams

- **Articulated vehicles cannot overtake:** Even with `roadOvertaking` on, `tryOvertake` refuses vehicles with `articSpan(v) > 0` (matching OpenTTD).
- **`roadvehQueue` (default `true`):** Matches pre-existing queueing at busy bay stops. When `false`, refuses entry when no bay is free so the vehicle backs off and retries later. (Applied to Singularity's drive-through stop bay tiles since there are no dead-end bays.)
- **`roadvehDriveThrough` (default `false`):** Off = after `BLOCK_TIMEOUT_TICKS` (3 days) blocked by a moving vehicle, turns around and re-plans. On = keeps waiting until OpenTTD's 20-day threshold, then drives through the blocker. Waiting behind a loading vehicle is unaffected.
- **`tramQueue` (default `false`):** When on, `occupancyLayer` returns `'road'` for trams so they share road occupancy and queue behind buses/trucks (oncoming traffic still passes on plain tiles).

## Breakdowns, servicing & train crashes

- **`shipBreakdownReduced` (default `false`):** On = boosts ship reliability by `SHIP_BREAKDOWN_BOOST` (`10240`, matching OpenTTD's `+0x6666` on its scale) when arming breakdown timers. Trains unchanged.
- **`ageDecayOttd` (default `false`):** On = accelerates reliability decay past max age using OpenTTD's doubling steps (16× at 3 years past max age; capped). Years are 365 days.
- **`serviceOnDepotVisit` (default `false`):** Off = depot entry resets reliability/timers only when `serviceIntervalDays` is set (OpenLoco parity). On = every depot visit calls `servicePerformed` (`breakdown_chance /= 4` not modelled).
- **`breakdownStop` (default `false`):** Off = broken-down surface vehicles crawl (OpenLoco). On = sets `speed = 0` for the full `breakdownTicks` duration (aircraft excluded).
- **Train crash victim count:** Adds `TRAIN_DRIVER_VICTIMS = 2` per crashed consist (front engine) on top of passengers (`2 + passengers(v) + 2 + passengers(o)`), gated by `vehicleCollisions` (default `false`).
- **Train crashes across owners:** `trainEnters()` skips occupants with a different `ownerId` (`null`-normalized), matching OpenTTD.
- **Unpowered electric trains (`disableElrailsUnpowered`):** Not implemented — no zero-power stall model exists in `trainRealistic.js` / `vehicleMotion.js`.

## Ships & aircraft

- **Ship 4-connected movement & `shipTurnCost` (default `false`):** In both OpenTTD and OpenLoco, "8-way" refers to 8 sprite facings, not diagonal tile moves; ship movement stays 4-connected. `shipTurnCost` adds OpenTTD's YAPF curve penalty (6 tile steps per 90° turn) so ships prefer straighter routes. Diagonal movement is intentionally not built.
- **Aircraft range (not implemented):** OpenTTD's base-game aircraft all have `max_range = 0` (unlimited); non-zero ranges exist only via NewGRF, which Singularity does not support.
