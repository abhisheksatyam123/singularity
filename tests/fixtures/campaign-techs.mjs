/** Fixture help: tests that jump the calendar to a later epoch also need the discoveries of that epoch. */
import { campaignTechs } from '../../js/config/civ/campaignResearch.js';
import { CIV_ERAS } from '../../js/config/civ/civRtsEras.js';
import { HISTORY_10K_ERAS } from '../../js/config/progression/history10k.js';

export function grantEpochTechs(state) {
  const f = state.civFactions?.find((x) => x?.id === 1);
  const year = state.history10k.historicalYear;
  const epoch = HISTORY_10K_ERAS.find((e, i) => year < (HISTORY_10K_ERAS[i + 1]?.startYear ?? Infinity));
  const end = HISTORY_10K_ERAS[HISTORY_10K_ERAS.indexOf(epoch) + 1]?.startYear ?? Infinity;
  if (!f) return;
  const open = new Set(CIV_ERAS.filter((e) => e.startYear < end).map((e) => e.id));
  f.unlockedTechs = [...new Set([...(f.unlockedTechs || []), ...campaignTechs.filter((t) => open.has(t.eraId)).map((t) => t.id)])];
}
