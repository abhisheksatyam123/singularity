# Economy, industry & town decisions

Why economy and town rules behave as they do (current defaults live in `js/simulation/core/settings.js`).

- **`inflationAdjustsMaxLoan` (default `false`):** Follows OpenLoco parity (no inflation on max loan); enabling alters money trajectories so it stays opt-in. Note: while on, `maxLoanCap` uses inflated `effectiveMaxLoan(state)` and ignores a custom New Game `company.maxLoan`.
- **Bankruptcy opt-ins (all `false`):** Preserve Singularity's defaults (negative cash triggers trouble; bankruptcy ends the game; interest on loan only). Enabling gives OpenTTD's rules; `negativeCashInterest` is split monthly to match loan interest.
- **`industryCargoBacklog` (default `false`):** Keeps undelivered daily output in a buffer offered monthly (not daily, unlike OpenTTD); a closing industry discards leftover backlog.
- **`industryAbandonment` / `protectLastIndustry` (both `false`):** Opt-in OpenTTD rules. `lastProductionYear` is tracked only while enabled, so mid-game opt-in starts the clock from `foundingYear`; OpenTTD's oil-wells exception is not modelled.
- **Town monthly rating drift (keep `+12 / -15`):** OpenLoco's `+1`/month would make `rating < 0` refusal nearly unreachable on Singularity's scale.
- **Town size & build speed (keep baseline):** OpenLoco's `populationCapacity` / `cargoInfluenceFlags` need static object data Singularity lacks, and changing `town.size` alters `MAX_LEVEL_BY_SIZE` and growth RNG.
- **`localGiveMoney` (default `false`):** Extension, not an OpenTTD town-action port (`economy.give_money` is company-to-company). Reuses bribe's success path with no hostility risk.
- **`townGrowthModel` (default `'tt'`):** `'ottd'` swaps to OpenTTD's station-driven period table; `larger_town` halving, transfer unload timestamps and `HZB_TOWN_EDGE` are not modelled.
