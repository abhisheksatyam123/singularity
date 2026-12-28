#!/usr/bin/env bun
/**
 * Campaign calendar/era gate:
 *  - the historical year stops at the end of the Stone Age until bronze_metallurgy is researched
 *  - legacy saves already beyond Stone keep advancing
 *  - manual advanceHistoryYear on non-campaign fixtures is unrestricted
 *  - advanceCampaignBronze bumps to at least -3000 and syncs history10k.eraId + the Civ era
 *  - cultivation is gated on domestication_and_plow for campaign matches with a civ faction
 *  - passive Civ science -> campaign RP feeding is gone
 */
import { tickSingularityCampaignMonthly } from '../js/simulation/progression/singularityCampaign.js';
import { Game } from '../js/simulation/core/game.js';
import { advanceHistoryYear, convertClearedToFarm } from '../js/simulation/world/wildernessMap.js';
import {
  advanceCampaignBronze,
  campaignCivEraIndex,
} from '../js/simulation/civ/economy/campaignCiv.js';
import { historyEraForYear } from '../js/config/progression/history10k.js';
import { currentHistory10kEra } from '../js/config/transport/historicalVehicles.js';

const failures = [];
const check = (ok, name, info = '') => {
  if (!ok) failures.push(name);
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? ': ' + info : ''));
};

function freshCampaign() {
  const g = Game.create({ scenario: 'human_history_10k', seed: 1 });
  g.state.history10k.unlockedTechs = [];
  return g;
}

function grassTile(s) {
  const home = s.towns[0];
  for (let y = Math.max(0, home.y - 6); y <= home.y + 6; y++) {
    for (let x = Math.max(0, home.x - 6); x <= home.x + 6; x++) {
      const t = s.map.tiles[y * s.map.width + x];
      if (t && t.terrain === 'grass' && !t.wilderness && !t.building && !t.road && !t.rail && !t.farmland) {
        return { x, y, tile: t };
      }
    }
  }
  throw new Error('no cleared grass tile found');
}

// 1. Calendar gate: fresh campaign cannot auto-advance past Stone without bronze_metallurgy.
{
  const g = freshCampaign();
  const s = g.state;
  for (let i = 0; i < 30; i++) advanceHistoryYear(s);
  const r = historyEraForYear(s.history10k.historicalYear);
  check(s.history10k.historicalYear < -3000, 'Stone calendar stops before Bronze start', 'year=' + s.history10k.historicalYear);
  check(s.history10k.eraId === 'neolithic_wilderness', 'history10k.eraId stays Neolithic', s.history10k.eraId);
  check(r.id === 'neolithic_wilderness', 'history year resolves to Neolithic', r.id);
  check(campaignCivEraIndex(s) === 0, 'campaign civ era stays Stone Age', String(campaignCivEraIndex(s)));
  const frozen = s.history10k.historicalYear;
  advanceHistoryYear(s);
  check(s.history10k.historicalYear === frozen, 'further annual steps stay blocked in Stone');
}

// 2. Researched bronze_metallurgy lifts the gate.
{
  const g = freshCampaign();
  const s = g.state;
  s.history10k.unlockedTechs.push('bronze_metallurgy');
  for (let i = 0; i < 30; i++) advanceHistoryYear(s);
  const r = historyEraForYear(s.history10k.historicalYear);
  check(s.history10k.historicalYear >= -3000, 'bronze_metallurgy lets the calendar cross -3000', 'year=' + s.history10k.historicalYear);
  check(r.id !== 'neolithic_wilderness' || s.history10k.historicalYear === -3000, 'era moves beyond Neolithic when allowed', r.id);
}

// 3. Legacy saves already beyond Stone are preserved and keep advancing.
{
  const g = freshCampaign();
  const s = g.state;
  s.history10k.historicalYear = -3000;
  s.history10k.eraId = 'bronze_iron_age';
  advanceHistoryYear(s);
  check(s.history10k.historicalYear > -3000, 'legacy Bronze save keeps advancing', 'year=' + s.history10k.historicalYear);

  const g2 = freshCampaign();
  const s2 = g2.state;
  s2.history10k.historicalYear = 1800;
  s2.history10k.eraId = 'industrial_revolution';
  advanceHistoryYear(s2);
  check(s2.history10k.historicalYear === 1810, 'later legacy save is not clamped back to Stone', 'year=' + s2.history10k.historicalYear);
}

// 4. Manual advanceHistoryYear on non-campaign fixtures is unaffected.
{
  const classic = { history10k: { enabled: false, historicalYear: -8000, eraId: 'neolithic_wilderness' }, date: { year: 1950 } };
  for (let i = 0; i < 20; i++) advanceHistoryYear(classic);
  check(classic.history10k.historicalYear >= -3000, 'non-campaign (history disabled) fixture advances past Stone', 'year=' + classic.history10k.historicalYear);

  const bare = { date: { year: 1950 } };
  for (let i = 0; i < 20; i++) advanceHistoryYear(bare);
  check(bare.history10k.historicalYear >= -3000, 'bare fixture without history mode advances past Stone', 'year=' + bare.history10k.historicalYear);
}

// 5. advanceCampaignBronze bumps to at least -3000, syncs historical era and the Civ era.
{
  const g = freshCampaign();
  const s = g.state;
  s.history10k.historicalYear = -4250;
  s.history10k.eraId = 'neolithic_wilderness';
  s.history10k.unlockedTechs.push('bronze_metallurgy');
  const out = advanceCampaignBronze(s);
  check(out && out.year === -3000, 'advanceCampaignBronze bumps year to -3000', String(out && out.year));
  check(s.history10k.historicalYear === -3000, 'historicalYear updated to -3000', String(s.history10k.historicalYear));
  check(s.history10k.eraId === 'bronze_iron_age', 'history10k.eraId synced to bronze_iron_age', s.history10k.eraId);
  check(currentHistory10kEra(s).id === 'bronze_iron_age', 'history era resolves to Bronze & Iron', currentHistory10kEra(s).id);
  const f = s.civFactions.find((x) => x.isPlayer) || s.civFactions[0];
  check((Number(f.eraIndex) || 0) >= 1, 'player Civ era synced into Bronze Age', String(f.eraIndex));
  check(campaignCivEraIndex(s) === 1, 'campaignCivEraIndex is Bronze Age', String(campaignCivEraIndex(s)));

  // Later saves never move backwards.
  const g2 = freshCampaign();
  const s2 = g2.state;
  s2.history10k.historicalYear = 1900;
  s2.history10k.eraId = 'industrial_revolution';
  const out2 = advanceCampaignBronze(s2);
  check(out2 && s2.history10k.historicalYear === 1900, 'advanceCampaignBronze never regresses a later save', String(out2 && out2.year));
  check(s2.history10k.eraId === 'industrial_revolution', 'later era id is preserved', s2.history10k.eraId);
}

// 6. Cultivation gate: campaign match with a civ faction needs domestication_and_plow.
{
  const g = freshCampaign();
  const s = g.state;
  const { x, y, tile } = grassTile(s);
  const blocked = convertClearedToFarm(s, x, y);
  check(blocked.ok === false, 'fresh campaign cultivation refused without Agriculture');
  check(/domestication_and_plow|Agriculture/i.test(String(blocked.error)), 'cultivation refusal error is clear', String(blocked.error));
  check(!tile.farmland, 'refused cultivation leaves tile unfarmed');

  s.history10k.unlockedTechs.push('domestication_and_plow');
  const allowed = convertClearedToFarm(s, x, y);
  check(allowed.ok === true, 'cultivation succeeds once domestication_and_plow is researched', String(allowed.error || ''));

  // Legacy Bronze+ save without the tech flag is allowed.
  const g2 = freshCampaign();
  const s2 = g2.state;
  s2.history10k.historicalYear = -2500;
  s2.history10k.eraId = 'bronze_iron_age';
  const t2 = grassTile(s2);
  check(convertClearedToFarm(s2, t2.x, t2.y).ok === true, 'legacy Bronze+ save may still cultivate');

  // Non-campaign (history10k disabled) is untouched.
  const g3 = freshCampaign();
  const s3 = g3.state;
  s3.history10k.enabled = false;
  const t3 = grassTile(s3);
  check(convertClearedToFarm(s3, t3.x, t3.y).ok === true, 'non-campaign cultivation is not gated');
}

// 7. Passive campaign science-to-RP is removed.
{
  const g = freshCampaign();
  const s = g.state;
  const f = s.civFactions.find((x) => x.isPlayer) || s.civFactions[0];
  f.stockpile.science = 5000;
  s.history10k.researchPoints = 7;
  tickSingularityCampaignMonthly(s);
  check(s.history10k.researchPoints === 7, 'campaign researchPoints unchanged by Civ science', String(s.history10k.researchPoints));
  check(s.history10k.campaign.researchPerMonth === 0, 'no monthly RP income', String(s.history10k.campaign.researchPerMonth));
}

console.log(failures.length ? 'FAILED (' + failures.length + '): ' + failures.join(' | ') : 'ALL campaign era/calendar checks passed');
process.exit(failures.length ? 1 : 0);
