# Economy, industry & town decisions

Rationale for economy, loan, bankruptcy, industry and town-authority rules in the transport simulation. Current defaults live in `js/simulation/core/settings.js`.

## Loans & inflation

- **`inflationAdjustsMaxLoan` (default `false`):** Follows OpenLoco parity (no inflation adjustment to max loan). Enabling it changes money trajectory and save balances, so it is strictly opt-in with no save migration.
- **Single cap helper (`maxLoanCap`):** `borrow()`, the Finances window (`Max borrow` / `Max loan`), AI rivals (`manageLoan`) and bankruptcy checks all read `maxLoanCap(state, company)`, which returns `effectiveMaxLoan(state)` when `inflationAdjustsMaxLoan` is on and `company.maxLoan` otherwise. Note: while on, a custom `company.maxLoan` from New Game options is ignored.

## Bankruptcy opt-in rules

All three default to `false` to preserve pre-existing Singularity behaviour:

- **`bankruptcyNegativeLoanRule`:** Off = any negative cash counts as trouble (9 months → bankrupt). On = trouble only when `money - loan < -maxLoan` (matching OpenTTD).
- **`bankruptcySinglePlayerContinue`:** Off = bankruptcy triggers game over. On = posts a news item and lets the local player keep playing (AI rivals are unaffected; debt counter keeps growing).
- **`negativeCashInterest`:** Off = interest on the loan only. On = also charges `trunc(-money * loanInterestRate / 1200)` monthly while cash is negative (monthly split matching TT's loan interest cycle, skipped under infinite money).

## Industry cargo & lifecycle

- **`industryCargoBacklog` (default `false`):** Off = undelivered daily output is discarded. On = keeps undelivered output in `ind.cargoBacklog` (u16 cap 65535 per slot) and offers it to accepting stations each monthly tick. `selectGoods` still applies. Offered monthly rather than daily; a closing industry discards leftover backlog.
- **`industryAbandonment` (default `false`):** Off = no abandonment. On = secondary (processing) industries idle for at least 5 years close with chance 1/180 per month (primary industries excluded). `lastProductionYear` is tracked only while enabled, so toggling on mid-game starts the clock from `foundingYear` or the next producing month.
- **`protectLastIndustry` (default `false`):** Off = last instance of an industry type may close. On = blocks closure when at most one instance remains (counts closing instances too; OpenTTD's oil-wells exception is not modelled).

## Town authority, size & growth

- **Monthly rating drift (keep `+12 / -15`):** Keeps OpenTTD-like per-station drift within 20 tiles (`+12` served within 20 days, `-15` unserved, clamped `[-1000, 1000]`) instead of OpenLoco's `+1`/month. Refusal thresholds (`rating < 0`) and council tiers are tuned around `±12/-15`; `+1` would make refusal nearly unreachable.
- **Town size & build speed (keep baseline):** Town size uses placed population with hysteresis (`[0, 150, 500, 2500, 8000]`, downgrade threshold `+100`) and `buildSpeed` derives from monthly delivered cargo (`floor(delivered / 100) + 1`, clamped `[1, 4]`). OpenLoco's `populationCapacity` / `cargoInfluenceFlags` require static object data Singularity does not model, and changing `town.size` changes `MAX_LEVEL_BY_SIZE` and RNG consumption during growth.
- **`localGiveMoney` (default `false`):** Documented extension (OpenTTD's `economy.give_money` is company-to-company, not a town action). When on, adds town action `give_money` costing `max(20000, round(population * 90))` (inflated) for `+200` rating capped at `800`, reusing bribe's success path with no RNG draw and no hostility risk. Hidden and refused when off.
- **`townGrowthModel` (default `'tt'`):** `'tt'` keeps the delivered-cargo `buildSpeed` model above. `'ottd'` switches to OpenTTD's station-driven growth period table (20-day load/unload activity within authority radius; 1/12 chance with no active station; one `growTown` step per passing check). `st.lastUnload` is written only when `'ottd'` is active. Not modelled: `larger_town` halving, transfer unload timestamps, `HZB_TOWN_EDGE`.
