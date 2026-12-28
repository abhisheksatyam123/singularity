/** Chronicle historical discoveries map onto campaign CIV techs and record read-only lessons. */
import {
  HISTORY_TO_CAMPAIGN_TECH,
  CAMPAIGN_TECH_TO_HISTORY,
  campaignTechIdForHistoryTech,
  historyTechIdForCampaignTech,
  legacyCampaignTechIds,
  recordCampaignDiscovery,
  researchHistoryTech,
} from '../js/simulation/progression/history10kProgression.js';
import { HISTORY_10K_TECHS } from '../js/config/progression/history10kTechs.js';
import { campaignTechById } from '../js/config/civ/campaignResearch.js';

let failed = 0, passed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else { failed++; console.log('FAIL ' + name + ' ' + detail); }
}

const entries = Object.entries(HISTORY_TO_CAMPAIGN_TECH);
check('15 historical nodes mapped', entries.length === 15 && HISTORY_10K_TECHS.every((t) => HISTORY_TO_CAMPAIGN_TECH[t.id]));
check('mapping is one-to-one', new Set(entries.map(([, c]) => c)).size === 15);
check('reverse lookup matches', entries.every(([h, c]) => CAMPAIGN_TECH_TO_HISTORY[c] === h));
check('helpers agree', Object.keys(HISTORY_TO_CAMPAIGN_TECH).every((h) => historyTechIdForCampaignTech(campaignTechIdForHistoryTech(h)) === h));
check('mapped campaign techs exist', entries.every(([, c]) => campaignTechById.has(c)));

function freshCampaignState() {
  return {
    company: { money: 200000, loan: 100000 },
    history10k: {
      enabled: true,
      eraId: 'neolithic_wilderness',
      historicalYear: -8000,
      unlockedTechs: [],
      chronicle: [],
      researchPoints: 0,
    },
  };
}

// Recording a discovery is read-only and never charges or advances the year.
{
  const s = freshCampaignState();
  const money = s.company.money;
  const r = recordCampaignDiscovery(s, 'paved_stone_roads');
  check('record paved_stone_roads ok', r.ok && r.recorded, JSON.stringify(r).slice(0, 120));
  check('legacy history unlock + lesson recorded',
    s.history10k.unlockedTechs.includes('macadam_gravel_roads') && s.history10k.chronicle.length === 1
    && s.history10k.chronicle[0].techId === 'macadam_gravel_roads' && !!s.history10k.chronicle[0].lesson);
  check('no year/era advance on record', s.history10k.historicalYear === -8000 && s.history10k.eraId === 'neolithic_wilderness');
  check('no wealth charge on record', s.company.money === money);
  const dup = recordCampaignDiscovery(s, 'paved_stone_roads');
  check('duplicate discovery ignored', dup.ok === false && dup.reason === 'already_recorded'
    && s.history10k.unlockedTechs.length === 1 && s.history10k.chronicle.length === 1);
  const unmapped = recordCampaignDiscovery(s, 'flint_tools');
  check('unmapped campaign tech ignored', unmapped.ok === false && unmapped.reason === 'not_chronicle_tech');
  const sing = recordCampaignDiscovery(s, 'singularity_core');
  check('singularity discovery sets legacy flag', sing.ok && s.history10k.singularitySynthesized === true);
  check('legacyCampaignTechIds migrates earned discoveries',
    legacyCampaignTechIds(s).join(',') === 'paved_stone_roads,singularity_core',
    legacyCampaignTechIds(s).join(','));
}

// Alternate purchase in an active campaign is refused without charge.
{
  const s = freshCampaignState();
  const money = s.company.money;
  const r = researchHistoryTech(s, 'domestication_and_plow');
  check('campaign legacy purchase refused', r.ok === false && r.reason === 'campaign_uses_tech_tree', JSON.stringify(r).slice(0, 120));
  check('refused purchase charges nothing', s.company.money === money && s.history10k.unlockedTechs.length === 0);
}

if (failed) {
  console.log(`history10k-chronicle: ${passed} passed, ${failed} failed`);
  process.exit(1);
}
console.log(`history10k-chronicle: ${passed} passed`);
