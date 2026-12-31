/** Campaign and skirmish research map and selection inspector. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { CIV_ERAS, CIV_TECHS, canResearchCivTech } from '../../../../config/civ/civRtsEras.js';
import { campaignTechs, campaignResearchStatus, formatResearchTime, campaignTechById } from '../../../../config/civ/campaignResearch.js';
import { campaignMatch } from '../../../../simulation/progression/campaignMatch.js';
import { lastEraIndex } from '../../../../simulation/progression/ageCap.js';
import { BUILDINGS_BY_TECH_REQ, TECH_BY_ID, UNITS_BY_TECH_REQ } from '../data.js';
import { UNLOCK_DOMAINS, getTechUnlocks } from '../../../../config/progression/techUnlockRegistry.js';
import { livestockUnlockedByTech, animalPortraitSrc, ageGateStatus } from '../../livestockUi.js';
import { createTechGraph } from './techGraph.js';

// 76-tile bespoke pixel-art sprite mapping in assets/sprites/hud/research/inventions.png.
const TECH_TILE = {
  // I. Stone Age
  flint_tools: 0, fire_hearths: 1, woven_baskets: 2, stone_axes: 3, tribal_spears: 4,
  pottery_kilns: 5, bronze_metallurgy: 6, wheel_and_chariotry: 7, domestication_and_plow: 8,
  // II. Bronze Age
  horse_taming: 29, equestrian_archery: 18, irrigation_canals: 21, masonry_walls: 20, world_wonders_monuments: 22,
  writing_recordkeeping: 23, sailing_shipwrighting: 24, law_codes: 25,
  // III. Iron & Classical Age
  iron_smelting: 27, paved_stone_roads: 28, archery_fletching: 18, stirrups_barding: 29,
  coinage_markets: 9, aqueduct_engineering: 21, phalanx_pikes: 30, desert_warfare: 29,
  military_command: 31, mathematics_astronomy: 32, democracy_civic_law: 26,
  hydraulic_concrete: 33, glassblowing_chemistry: 34,
  // IV. Medieval Age
  crop_rotation: 8, heavy_plow_stirrup: 29, watermills: 35, printing_press: 15,
  black_powder: 37, black_powder_handgonnes: 37, steel_crossbows: 19, siege_engineering: 38,
  heavy_cavalry_chivalry: 13, monastic_orders: 9, greek_fire_naval: 39,
  espionage_craft: 40, logistics_supply_trains: 41, blast_furnace: 36,
  banking_bookkeeping: 9, magnetic_compass: 42,
  // V. Gunpowder & Maritime Age
  oceanic_navigation: 24, star_fort_bastions: 20, flintlock_muskets: 45, dragoon_tactics: 29,
  siege_artillery_powder: 37, scientific_method: 43, coal_coke_smelting: 44,
  constitutional_law: 25, industrial_chemistry: 14,
  // VI. Industrial & Steam Age
  steam_engine: 46, bessemer_steel: 36, railroad_networks: 47, telegraph_comms: 50,
  rifled_barrels: 45, repeating_carbines: 45, rifled_artillery: 48, mechanized_textiles: 49,
  machine_tools: 10, portland_cement: 33, germ_theory_vaccines: 51, public_education: 15,
  // VII. Modern & Information Age
  oil_refining: 52, internal_combustion: 53, assembly_line: 10, haber_bosch_fertilizer: 14,
  precision_optics: 34, automatic_firearms: 45, armored_warfare: 61, mechanized_warfare: 61,
  electrification_grid: 50, commercial_aviation: 60, aluminum_smelting: 54,
  petrochemicals_plastics: 55, radio_vacuum_tubes: 57, antibiotics_medicine: 51,
  nuclear_fission: 72, transistor: 58, integrated_circuit: 16, optical_lithography: 59,
  semiconductor_fab: 16, photolithography: 59, internet_protocols: 69, gps_logistics: 62,
  automated_warehousing: 41, composite_armor: 56, anti_armor_rockets: 61,
  incendiary_warfare: 39, flak_air_defense: 62, rotary_aviation: 63, carrier_doctrine: 65,
  strategic_missiles: 66, containerization: 64, rocketry_satellites: 66,
  carbon_fiber_composites: 56, renewables_li_ion: 67, biotech_crispr: 68,
  global_trade_standards: 69,
  // VIII. AI & Singularity Age
  transformer_neural_nets: 70, autonomous_robotics_fabs: 71, fusion_power_grid: 12,
  orbital_drone_swarms: 17, self_improving_agi: 70, singularity_core: 73,
  railgun_ballistics: 74, antigrav_propulsion: 75,
  metamaterials_superconductors: 56, orbital_infrastructure: 66,
};
/** The technologies of the ages this match can reach; the same array for the same list and age. */
const shownTechs = new Map();
function techsUpTo(all, lastEra) {
  if (lastEra >= CIV_ERAS.length - 1) return all;
  let byAge = shownTechs.get(all);
  if (!byAge) shownTechs.set(all, byAge = new Map());
  if (!byAge.has(lastEra)) {
    const eras = new Set(CIV_ERAS.slice(0, lastEra + 1).map((e) => e.id));
    byAge.set(lastEra, all.filter((t) => eras.has(t.eraId)));
  }
  return byAge.get(lastEra);
}
const CAT_TILE = { economy: 9, industry: 10, transit: 11, military: 13, science: 14, civic: 15 };
function setInvention(ico, tech) {
  ico.setAttribute('aria-hidden', 'true');
  ico.style.setProperty('--ti', String(TECH_TILE[tech.id] ?? CAT_TILE[tech.category] ?? 15));
}

export function createTechTreeModal(ctx) {
  const { getPlayerFaction } = ctx;

  let techModalOpen = false;
  let selectedTechId, lastTechList, lastSignature, previousResearch, previousFaction;
  let noticeTimer;
  const techModal = document.createElement('div');
  techModal.className = 'civ-tech-modal research-board';
  techModal.hidden = true;
  techModal.setAttribute('role', 'dialog');
  techModal.setAttribute('aria-modal', 'true');
  techModal.setAttribute('aria-label', 'Technology Tree');

  const techDialog = document.createElement('div');
  techDialog.className = 'civ-tech-dialog';

  const techHeader = document.createElement('div');
  techHeader.className = 'civ-tech-header';
  const techTitleWrap = document.createElement('div');
  techTitleWrap.className = 'civ-tech-title-wrap';
  const techTitle = document.createElement('h2');
  techTitle.className = 'civ-tech-title';
  techTitle.textContent = 'Technology Tree';
  const techSubtitle = document.createElement('div');
  techSubtitle.className = 'civ-tech-subtitle';
  techTitleWrap.append(techTitle, techSubtitle);

  const techCloseBtn = document.createElement('button');
  techCloseBtn.type = 'button';
  techCloseBtn.className = 'civ-rts-btn';
  techCloseBtn.textContent = 'Close';
  techCloseBtn.addEventListener('click', () => closeTechTree());
  techHeader.append(techTitleWrap, techCloseBtn);

  const techBody = document.createElement('div');
  techBody.className = 'civ-tech-body';

  const techEraBar = document.createElement('div');
  techEraBar.className = 'civ-tech-erabar';

  const techDetail = document.createElement('div');
  techDetail.className = 'civ-tech-detail';

  const graph = createTechGraph(techBody, techEraBar, {
    setInvention,
    onSelect(id) {
      playCivSfx('select', { volume: 0.55 });
      selectedTechId = id;
      renderTechTree();
    },
  });
  const notice = document.createElement('button');
  notice.type = 'button';
  notice.className = 'tech-discovery';
  notice.hidden = true;
  notice.setAttribute('aria-live', 'polite');
  notice.addEventListener('click', () => openTechTree(notice.dataset.discovery));

  techDialog.append(techHeader, techEraBar, techBody, techDetail);
  techModal.appendChild(techDialog);
  techModal.addEventListener('click', (e) => {
    if (e.target === techModal) closeTechTree();
  });

  function openTechTree(focusTechId = null) {
    ctx.modals.closeOthers('tech');
    notice.hidden = true;
    techModalOpen = true;
    techModal.hidden = false;
    lastSignature = '';
    const faction = getPlayerFaction();
    const id = typeof focusTechId === 'string' ? focusTechId : faction?.activeResearch?.techId;
    selectedTechId = id;
    renderTechTree();
    graph.open(faction?.eraIndex || 0, id);
  }

  function closeTechTree() {
    techModalOpen = false;
    techModal.hidden = true;
    graph.stop();
  }

  function toggleTechTree() {
    if (techModalOpen) closeTechTree();
    else openTechTree();
  }

  // Chronicle/history links open this one tree instead of a second purchase UI.
  // detail: { techId?: string } (or a bare tech id string).
  function onExternalOpen(e) {
    const detail = e && e.detail;
    const techId = typeof detail === 'string'
      ? detail
      : (detail && typeof detail.techId === 'string' ? detail.techId : null);
    openTechTree(techId);
  }
  document.addEventListener('campaign-open-tech', onExternalOpen);

  function startResearch(techId) {
    const result = ctx.game?.civResearch?.(techId);
    if (!result || result.ok === false) {
      const btn = techDetail.querySelector('.civ-td-btn');
      btn.textContent = (result?.reason || 'Cannot research').replaceAll('_', ' ');
      return;
    }
    playCivSfx('research_start');
    lastSignature = '';
    ctx.refresh();
    renderTechTree();
  }

  // The HUD samples this even with the tree closed. Only a confirmed player
  // project can celebrate: loading a save, switching players or cancelling cannot.
  function trackResearch(faction) {
    const id = previousResearch;
    const completed = id && faction && previousFaction === faction.id
      && faction.activeResearch?.techId !== id && faction.unlockedTechs?.includes(id);
    previousResearch = faction?.activeResearch?.techId;
    previousFaction = faction?.id;
    if (!completed) return;
    const tech = campaignMatch(ctx.game.state) ? campaignTechById.get(id) : TECH_BY_ID[id];
    if (!tech) return;
    const era = CIV_ERAS.find(e => e.id === tech.eraId);
    playCivSfx('research_complete', { pitch: 0.88 + era.index * 0.055, core: id === 'singularity_core' });
    if (techModalOpen) graph.celebrate(id);
    const icon = document.createElement('i');
    icon.className = 'tech-invention';
    setInvention(icon, tech);
    const label = document.createElement('span');
    label.textContent = 'Research complete';
    const name = document.createElement('strong');
    name.textContent = tech.name;
    label.append(name);
    notice.dataset.discovery = id;
    notice.replaceChildren(icon, label);
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 4100);
  }

  function renderTechTree() {
    if (!techModalOpen) return;
    const state = ctx.game?.state || null;
    const inCampaign = campaignMatch(state);
    const faction = getPlayerFaction();
    const eraIdx = CIV_ERAS[faction?.eraIndex]?.index ?? 0;
    const unlockedList = Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : [];
    const unlockedSet = new Set(unlockedList);
    const activeRes = faction?.activeResearch || null;
    const stockpile = faction?.stockpile || {};
    const lastEra = lastEraIndex(state);
    const techList = techsUpTo(inCampaign ? campaignTechs : CIV_TECHS, lastEra);
    const techNameOf = id => (inCampaign ? campaignTechById.get(id) : TECH_BY_ID[id])?.name || id;

    const progressPct = activeRes && activeRes.required > 0
      ? Math.min(99, Math.floor(((Number(activeRes.progress) || 0) / activeRes.required) * 100))
      : 0;

    if (lastTechList !== techList) {
      graph.build(techList, CIV_ERAS.filter((e) => e.index <= lastEra));
      lastTechList = techList;
      lastSignature = '';
    }
    const status = new Map();
    // Only run building, worker and map-wide road checks for reachable projects
    // or the inspected node. Unreachable nodes still have their full graph links.
    const currentEras = new Set(CIV_ERAS.slice(0, eraIdx + 1).map(e => e.id));
    const checks = new Map();
    for (const tech of techList) {
      const id = tech.id;
      if (unlockedSet.has(id)) status.set(id, 'unlocked');
      else if (activeRes?.techId === id) status.set(id, 'researching');
      else if (id !== selectedTechId && (activeRes || !currentEras.has(tech.eraId) || tech.prereqs.some(p => !unlockedSet.has(p)))) {
        status.set(id, 'locked');
      } else if (inCampaign && faction) {
        const check = campaignResearchStatus(state, faction, tech);
        checks.set(id, check);
        status.set(id, check.ok ? 'available' : 'locked');
      } else {
        status.set(id, faction && !activeRes && canResearchCivTech(id, unlockedSet, eraIdx) ? 'available' : 'locked');
      }
    }
    if (!status.has(selectedTechId)) {
      const local = techList.filter(t => t.eraId === CIV_ERAS[eraIdx]?.id);
      selectedTechId = activeRes?.techId || local.find(t => status.get(t.id) === 'available')?.id
        || local.find(t => !unlockedSet.has(t.id))?.id || local[0]?.id || techList[0].id;
    }
    const t = techList.find(item => item.id === selectedTechId);
    if (inCampaign && faction && status.get(t.id) === 'locked' && !checks.has(t.id)) {
      checks.set(t.id, campaignResearchStatus(state, faction, t));
    }
    const gate = inCampaign ? ageGateStatus(state, faction) : null;
    const sig = [eraIdx, selectedTechId, progressPct, ...status.values(), gate?.text,
      JSON.stringify(checks.get(selectedTechId)),
      ...Object.keys(t.cost || {}).map(key => (stockpile[key] || 0) >= t.cost[key]),
    ].join('|');
    if (sig === lastSignature) return;
    lastSignature = sig;
    const summary = [CIV_ERAS[eraIdx].name, unlockedSet.size + '/' + techList.length + ' researched'];
    if (activeRes) summary.push(techNameOf(activeRes.techId) + ' ' + progressPct + '%');
    else if (gate) summary.push(gate.text);
    techSubtitle.textContent = summary.join('  /  ');
    graph.update(status, progressPct, selectedTechId, eraIdx);
    const isU = status.get(t.id) === 'unlocked';
    const isR = status.get(t.id) === 'researching';
    const can = status.get(t.id) === 'available';
    const chk = checks.get(t.id);
    const bUnlocks = BUILDINGS_BY_TECH_REQ.get(t.id) || [];
    const uUnlocks = UNITS_BY_TECH_REQ.get(t.id) || [];
    const reqs = (t.prereqs || []).map((pid) => ({ id: pid, name: techNameOf(pid), ok: unlockedSet.has(pid) }));

    if (techDetail.dataset.selected !== selectedTechId) techDetail.scrollTop = 0;
    techDetail.dataset.selected = selectedTechId;
    techDetail.textContent = '';
    const left = document.createElement('div');
    left.className = 'civ-td-left';
    const ico = document.createElement('i');
    ico.className = 'tech-invention';
    setInvention(ico, t);
    const info = document.createElement('div');
    info.className = 'civ-td-info';
    const h3 = document.createElement('div');
    h3.className = 'civ-td-name';
    h3.textContent = t.name;
    const desc = document.createElement('div');
    desc.className = 'civ-td-desc';
    desc.textContent = t.desc || '';
    info.append(h3, desc);
    left.append(ico, info);

    const mid = document.createElement('div');
    mid.className = 'civ-td-mid';
    if (reqs.length) {
      const row = document.createElement('div'); row.className = 'civ-td-row';
      const lbl = document.createElement('b'); lbl.textContent = 'Requires: '; row.append(lbl);
      for (const r of reqs) {
        const sp = document.createElement('button');
        sp.type = 'button';
        sp.addEventListener('click', () => {
          selectedTechId = r.id;
          renderTechTree();
          graph.focus(r.id);
        });
        sp.className = 'civ-td-tag ' + (r.ok ? 'is-ok' : 'is-miss');
        sp.textContent = (r.ok ? '✓ ' : '✗ ') + r.name;
        row.append(sp);
      }
      mid.append(row);
    }
    if (chk?.checklist?.length) {
      const row = document.createElement('div'); row.className = 'civ-td-row';
      const lbl = document.createElement('b'); lbl.textContent = 'Tasks: '; row.append(lbl);
      for (const item of chk.checklist.slice(0, 5)) {
        const sp = document.createElement('span');
        sp.className = 'civ-td-tag ' + (item.done ? 'is-ok' : 'is-miss');
        sp.textContent = (item.done ? '✓ ' : '✗ ') + item.label;
        row.append(sp);
      }
      mid.append(row);
    }
    const cost = document.createElement('div');
    cost.className = 'civ-td-row';
    const costLabel = document.createElement('b');
    costLabel.textContent = 'Cost:';
    cost.append(costLabel);
    for (const [resource, amount] of Object.entries(t.cost || {})) {
      if (!(amount > 0)) continue;
      const tag = document.createElement('span');
      tag.className = 'civ-td-tag' + (!isU && !isR && (stockpile[resource] || 0) < amount ? ' is-miss' : '');
      tag.textContent = amount + ' ' + resource.replaceAll('_', ' ');
      cost.append(tag);
    }
    if (cost.childElementCount === 1) cost.append('Free');
    mid.append(cost);
    if (inCampaign && t.durationSec) {
      const row = document.createElement('div'); row.className = 'civ-td-row';
      const lbl = document.createElement('b'); lbl.textContent = 'Time: '; row.append(lbl);
      const sp = document.createElement('span'); sp.className = 'civ-td-tag';
      if (activeRes && activeRes.techId === t.id && activeRes.required > 0) {
        const leftRatio = Math.max(0, 1 - (activeRes.progress / activeRes.required));
        sp.textContent = formatResearchTime(leftRatio * t.durationSec) + ' remaining';
      } else {
        sp.textContent = formatResearchTime(t.durationSec);
      }
      row.append(sp);
      mid.append(row);
    }
    if (chk && !chk.ok && chk.missing?.length) {
      const taskLabels = new Set((chk.checklist || []).map(c => c.label));
      const extra = chk.missing.filter(m => !taskLabels.has(m) && !reqs.some(r => r.name === m));
      if (extra.length) {
        const row = document.createElement('div'); row.className = 'civ-td-row';
        const lbl = document.createElement('b'); lbl.textContent = 'Needed: '; row.append(lbl);
        for (const m of extra.slice(0, 4)) {
          const sp = document.createElement('span'); sp.className = 'civ-td-tag is-miss'; sp.textContent = m; row.append(sp);
        }
        mid.append(row);
      }
    }
    const dAnimals = livestockUnlockedByTech(t.id);
    if (dAnimals.length) {
      const row = document.createElement('div');
      row.className = 'civ-td-row civ-td-animal-row';
      const lbl = document.createElement('b');
      lbl.textContent = 'Animals: ';
      row.append(lbl);
      for (const a of dAnimals) {
        const sp = document.createElement('span');
        sp.className = 'civ-td-tag is-unlock is-animal';
        const aSrc = animalPortraitSrc(a.id, 24);
        if (aSrc) {
          const img = document.createElement('img');
          img.src = aSrc;
          img.alt = '';
          img.className = 'civ-tech-animal-ico';
          sp.append(img);
        }
        const labelText = a.primaryWildSpecies !== a.id
          ? (a.name + ' (tame wild ' + a.primaryWildSpecies + ')')
          : (a.name + ' (tame wild ' + a.id + ')');
        sp.append(document.createTextNode(labelText));
        row.append(sp);
      }
      mid.append(row);
    }
    const allUnlocks = getTechUnlocks(t.id);
    const reg = Object.fromEntries(UNLOCK_DOMAINS.map((d) => [d.id, (allUnlocks[d.id] || []).filter((item) => item.eraIndex <= lastEra)]));
    const unlockDomains = UNLOCK_DOMAINS.filter((d) => (reg[d.id]?.length || 0) > 0);
    if (unlockDomains.length) {
      for (const d of unlockDomains) {
        const items = reg[d.id];
        const row = document.createElement('div');
        row.className = 'civ-td-row civ-td-unlock-row';
        const lbl = document.createElement('b');
        lbl.textContent = d.label + ': ';
        row.append(lbl);
        const cap = items.length > 5 ? 4 : items.length;
        for (const item of items.slice(0, cap)) {
          const sp = document.createElement('span');
          sp.className = 'civ-td-tag is-unlock is-dom-' + d.id;
          sp.textContent = item.name;
          if (item.desc) sp.title = item.desc;
          row.append(sp);
        }
        if (items.length > cap) {
          const more = document.createElement('span');
          more.className = 'civ-td-tag is-unlock is-more';
          more.textContent = '+' + (items.length - cap) + ' more';
          more.title = items.slice(cap).map((x) => x.name).join(', ');
          row.append(more);
        }
        mid.append(row);
      }
    } else if (bUnlocks.length || uUnlocks.length) {
      const row = document.createElement('div'); row.className = 'civ-td-row';
      const lbl = document.createElement('b'); lbl.textContent = 'Unlocks: '; row.append(lbl);
      for (const b of bUnlocks) { const sp = document.createElement('span'); sp.className = 'civ-td-tag is-unlock'; sp.textContent = b.name; row.append(sp); }
      for (const u of uUnlocks) { const sp = document.createElement('span'); sp.className = 'civ-td-tag is-unlock'; sp.textContent = u.name; row.append(sp); }
      mid.append(row);
    }

    const right = document.createElement('div');
    right.className = 'civ-td-right';
    const actBtn = document.createElement('button');
    actBtn.type = 'button';
    actBtn.className = 'civ-td-btn ' + (isU ? 'is-unlocked' : isR ? 'is-researching' : can ? 'is-ready' : 'is-locked');
    actBtn.disabled = !can;
    actBtn.textContent = isU ? 'Unlocked' : isR ? 'Researching ' + progressPct + '%' : can ? 'Start Research' : 'Locked';
    if (can) {
      actBtn.addEventListener('click', () => {
        startResearch(t.id);
      });
    }
    right.append(actBtn);
    techDetail.append(left, mid, right);
  }

  return {
    el: techModal, notice, trackResearch,
    open: openTechTree,
    close: closeTechTree,
    toggle: toggleTechTree,
    render: renderTechTree,
    isOpen: () => techModalOpen,
    invalidate() {
      lastSignature = '';
      previousResearch = selectedTechId = null;
      notice.hidden = true;
    },
    destroy() {
      document.removeEventListener('campaign-open-tech', onExternalOpen);
      clearTimeout(noticeTimer);
      graph.destroy();
      techModalOpen = false;
      techModal.hidden = notice.hidden = true;
    },
  };
}
