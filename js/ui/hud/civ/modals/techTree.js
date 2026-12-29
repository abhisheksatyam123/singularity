/** 8-Era Industrial Tech Tree modal. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { CIV_ERAS, CIV_TECHS, canResearchCivTech } from '../../../../config/civ/civRtsEras.js';
import { campaignTechs, campaignResearchStatus, formatResearchTime, campaignTechById } from '../../../../config/civ/campaignResearch.js';
import { campaignMatch } from '../../../../simulation/progression/campaignMatch.js';
import { BUILDING_BY_ID, BUILDINGS_BY_TECH_REQ, TECH_BY_ID, UNITS_BY_TECH_REQ } from '../data.js';
import { UNLOCK_DOMAINS, getTechUnlocks } from '../../../../config/progression/techUnlockRegistry.js';
import { livestockUnlockedByTech, animalPortraitSrc, ageGateStatus } from '../../livestockUi.js';
import {
  formatCostCompact,
  formatEraYear,
  isUnitDefFirearms,
  isUnitDefMounted,
} from '../format.js';

/** Completed, living player-owned building count for a type. */
function completedBuildingCount(state, faction, typeId) {
  const fid = faction?.id ?? 1;
  const list = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  let count = 0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (!b || b.factionId !== fid || b.typeId !== typeId) continue;
    if (!b.completed) continue;
    if (!(Number(b.hp) > 0)) continue;
    count++;
  }
  return count;
}

/** Living villagers, matching the population condition in campaignResearchStatus. */
function campaignVillagerCount(state, faction) {
  const fid = faction?.id ?? 1;
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  let count = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.factionId !== fid || u.typeId !== 'villager') continue;
    if (u.action === 'dead') continue;
    if (!(Number(u.hp) > 0)) continue;
    count++;
  }
  return count;
}

function campaignSignature(state, faction, techList) {
  const stockpile = faction?.stockpile || {};
  const stockBits = Object.keys(stockpile)
    .sort()
    .map((k) => k + ':' + Math.floor(Number(stockpile[k]) || 0))
    .join(',');
  const buildingIds = new Set();
  for (const tech of techList) {
    for (const id of tech.buildings || []) buildingIds.add(id);
  }
  const countBits = [...buildingIds]
    .sort()
    .map((id) => id + ':' + completedBuildingCount(state, faction, id))
    .join(',');
  const unlocked = Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs.join(',') : '';
  return [unlocked, stockBits, countBits, 'villagers:' + campaignVillagerCount(state, faction)].join('|');
}

// Era-banded tree layout: each era occupies a distinct horizontal band,
// with technologies arranged in columns by prerequisite depth inside their era.
const TREE_W = 224, TREE_H = 96, TREE_GX = 42, TREE_GY = 22, TREE_PAD_X = 18, TREE_TOP = 72, TREE_PAD_B = 26, ERA_GAP = 36;
// 76-tile bespoke pixel-art sprite mapping in assets/sprites/hud/research/inventions.png.
const TECH_TILE = {
  // I. Stone Age
  flint_tools: 0, fire_hearths: 1, woven_baskets: 2, stone_axes: 3, tribal_spears: 4,
  pottery_kilns: 5, bronze_metallurgy: 6, wheel_and_chariotry: 7, domestication_and_plow: 8,
  // II. Bronze Age
  equestrian_archery: 18, irrigation_canals: 21, masonry_walls: 20, world_wonders_monuments: 22,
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
const CAT_TILE = { economy: 9, industry: 10, transit: 11, military: 13, science: 14, civic: 15 };
function setInvention(ico, tech) {
  ico.setAttribute('aria-hidden', 'true');
  ico.style.setProperty('--ti', String(TECH_TILE[tech.id] ?? CAT_TILE[tech.category] ?? 15));
}
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

function layoutTechTree(techs, eras) {
  const byId = new Map(techs.map((t) => [t.id, t]));
  const pos = new Map();
  const bands = [];
  let cursorX = TREE_PAD_X;
  let maxRows = 1;

  for (let eIdx = 0; eIdx < eras.length; eIdx++) {
    const era = eras[eIdx];
    const eraTechs = techs.filter((t) => t.eraId === era.id);
    if (!eraTechs.length) continue;
    const inEra = new Set(eraTechs.map((t) => t.id));
    const localDepth = new Map();
    const depthOf = (t) => {
      if (localDepth.has(t.id)) return localDepth.get(t.id);
      localDepth.set(t.id, 0);
      const ps = (t.prereqs || []).filter((id) => inEra.has(id)).map((id) => depthOf(byId.get(id)));
      const d = ps.length ? 1 + Math.max(...ps) : 0;
      localDepth.set(t.id, d);
      return d;
    };
    eraTechs.forEach(depthOf);
    const sorted = eraTechs.slice().sort((a, b) =>
      localDepth.get(a.id) - localDepth.get(b.id)
      || String(a.category || '').localeCompare(String(b.category || ''))
      || String(a.id).localeCompare(String(b.id))
    );
    const rowIn = new Map();
    let eraCols = 1;
    const bandStartX = cursorX;
    for (const t of sorted) {
      const c = localDepth.get(t.id);
      const r = rowIn.get(c) || 0;
      rowIn.set(c, r + 1);
      eraCols = Math.max(eraCols, c + 1);
      maxRows = Math.max(maxRows, r + 1);
      pos.set(t.id, {
        x: bandStartX + c * (TREE_W + TREE_GX),
        y: TREE_TOP + r * (TREE_H + TREE_GY),
      });
    }
    // Centre short columns within their own era, not the much taller Modern era.
    const rows = Math.max(...rowIn.values());
    for (const t of sorted) {
      pos.get(t.id).y += (rows - rowIn.get(localDepth.get(t.id))) * (TREE_H + TREE_GY) / 2;
    }
    const bandW = eraCols * TREE_W + (eraCols - 1) * TREE_GX;
    bands.push({ era, eIdx, x: bandStartX - 14, width: bandW + 28, count: eraTechs.length });
    cursorX = bandStartX + bandW + TREE_GX + ERA_GAP;
  }
  const W = Math.max(800, cursorX);
  const H = TREE_TOP + maxRows * (TREE_H + TREE_GY) - TREE_GY + TREE_PAD_B;
  return { pos, bands, W, H };
}

function collectAncestors(techId, byId, out = new Set()) {
  const t = byId.get(techId);
  if (!t) return out;
  for (const p of t.prereqs || []) {
    if (!out.has(p)) { out.add(p); collectAncestors(p, byId, out); }
  }
  return out;
}

function buildTechTreeCanvas(body, techs, eras, currentEraIdx, unlockedSet, onSelectTech, selectedId) {
  const rawCards = [...body.querySelectorAll('.civ-tech-card')];
  const byCard = new Map(rawCards.map((c) => [c.dataset.techId, c]));
  const byId = new Map(techs.map((t) => [t.id, t]));
  const lay = layoutTechTree(techs, eras);

  const canvas = document.createElement('div');
  canvas.className = 'civ-tech-tree';
  canvas.style.setProperty('--node-width', TREE_W + 'px');
  canvas.style.setProperty('--node-height', TREE_H + 'px');
  canvas.style.width = lay.W + 'px';
  canvas.style.height = lay.H + 'px';

  // Era vertical bands & brass headers
  for (const b of lay.bands) {
    const band = document.createElement('div');
    band.className = 'civ-era-band' + (b.eIdx % 2 ? ' is-alt' : '') + (b.eIdx === currentEraIdx ? ' is-current' : '');
    band.dataset.eraId = b.era.id;
    band.style.left = b.x + 'px';
    band.style.width = b.width + 'px';
    band.style.height = lay.H + 'px';
    const hdr = document.createElement('div');
    hdr.className = 'civ-era-band-head';
    const eraUnlocked = techs.filter((t) => t.eraId === b.era.id && unlockedSet.has(t.id)).length;
    hdr.textContent = (ROMAN[b.eIdx] || (b.eIdx + 1)) + ' · ' + b.era.name.toUpperCase() + '  (' + eraUnlocked + '/' + b.count + ')';
    band.append(hdr);
    canvas.append(band);
  }

  // Dependency SVG connector layer
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'civ-tech-links');
  svg.setAttribute('width', String(lay.W));
  svg.setAttribute('height', String(lay.H));
  svg.setAttribute('viewBox', '0 0 ' + lay.W + ' ' + lay.H);
  const linkPaths = [];
  let busLane = 0;
  for (const t of techs) {
    for (const p of t.prereqs || []) {
      if (!lay.pos.has(p) || !lay.pos.has(t.id)) continue;
      const a = lay.pos.get(p), b = lay.pos.get(t.id);
      const x1 = a.x + TREE_W, y1 = a.y + TREE_H / 2, x2 = b.x, y2 = b.y + TREE_H / 2, mx = (x1 + x2) / 2;
      const path = document.createElementNS(NS, 'path');
      // Route long dependencies through staggered bus lanes above the columns to avoid crowding.
      let elbow;
      if (x2 - x1 > TREE_GX + ERA_GAP) {
        const lane = busLane++;
        const stubOut = 9 + (lane % 4) * 5;
        const stubIn = 9 + ((lane + 2) % 4) * 5;
        const busY = TREE_TOP - 24 + (lane % 5) * 4;
        elbow = 'H' + (x1 + stubOut) + ' V' + busY + ' H' + (x2 - stubIn) + ' V' + y2;
      } else {
        elbow = 'H' + mx + ' V' + y2;
      }
      path.setAttribute('d', 'M' + x1 + ',' + y1 + ' ' + elbow + ' H' + x2);
      path.dataset.from = p;
      path.dataset.to = t.id;
      const met = byCard.get(p)?.classList.contains('status-unlocked');
      if (met) path.classList.add('is-met');
      svg.append(path);
      linkPaths.push(path);
    }
  }
  canvas.append(svg);

  // Transform cards into crisp, unclipped visual nodes with pixel-art icons
  const highlight = (focusId) => {
    if (!focusId) {
      canvas.classList.remove('has-focus');
      for (const c of rawCards) c.classList.remove('is-focus', 'is-anc', 'is-dep');
      for (const l of linkPaths) l.classList.remove('is-anc', 'is-dep');
      return;
    }
    const anc = collectAncestors(focusId, byId);
    const dep = new Set(techs.filter((t) => (t.prereqs || []).includes(focusId)).map((t) => t.id));
    canvas.classList.add('has-focus');
    for (const c of rawCards) {
      const id = c.dataset.techId;
      c.classList.toggle('is-focus', id === focusId);
      c.classList.toggle('is-anc', anc.has(id));
      c.classList.toggle('is-dep', dep.has(id));
    }
    const promoted = [];
    for (const l of linkPaths) {
      const f = l.dataset.from, to = l.dataset.to;
      const isAnc = (to === focusId || anc.has(to)) && (anc.has(f) || f === focusId);
      const isDep = f === focusId && dep.has(to);
      l.classList.toggle('is-anc', isAnc);
      l.classList.toggle('is-dep', isDep);
      if (isAnc || isDep) promoted.push(l);
    }
    // Paint focused gold/emerald dependency paths cleanly on top of background lines.
    for (const l of promoted) svg.append(l);
  };

  for (const c of rawCards) {
    const id = c.dataset.techId;
    const t = byId.get(id);
    const q = lay.pos.get(id) || { x: TREE_PAD_X, y: TREE_TOP };
    c.style.left = q.x + 'px';
    c.style.top = q.y + 'px';
    c.classList.add('civ-tech-node');
    if (id === selectedId) c.classList.add('is-selected');
    // Inject pixel-art category icon badge at top-left of card
    if (t && !c.querySelector('.civ-tech-ico')) {
      const ico = document.createElement('i');
      ico.className = 'civ-tech-ico';
      setInvention(ico, t);
      c.prepend(ico);
    }
    c.addEventListener('mouseenter', () => highlight(id));
    c.addEventListener('mouseleave', () => highlight(selectedId));
    c.addEventListener('click', () => {
      selectedId = id;
      highlight(id);
      onSelectTech(id, c.classList.contains('status-available'));
    });
    canvas.append(c);
  }
  if (selectedId) highlight(selectedId);
  body.replaceChildren(canvas);
  return lay.bands;
}

export function createTechTreeModal(ctx) {
  const { getPlayerFaction } = ctx;

  let techModalOpen = false;
  let lastTechSignature = '';

  // ---- 3. 8-Era Industrial Tech Tree Modal ----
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
  techTitle.textContent = 'Research — Stone Age to Singularity';
  const techSubtitle = document.createElement('div');
  techSubtitle.className = 'civ-tech-subtitle';
  techTitleWrap.append(techTitle, techSubtitle);

  const techCloseBtn = document.createElement('button');
  techCloseBtn.type = 'button';
  techCloseBtn.className = 'civ-rts-btn';
  techCloseBtn.textContent = '✕ Close';
  techCloseBtn.addEventListener('click', () => closeTechTree());
  techHeader.append(techTitleWrap, techCloseBtn);

  const techBody = document.createElement('div');
  techBody.className = 'civ-tech-body';

  const techEraBar = document.createElement('div');
  techEraBar.className = 'civ-tech-erabar';

  const techDetail = document.createElement('div');
  techDetail.className = 'civ-tech-detail';

  let eraScrollRaf = 0;
  techBody.addEventListener('scroll', () => {
    if (eraScrollRaf) return;
    eraScrollRaf = requestAnimationFrame(() => {
      eraScrollRaf = 0;
      if (typeof techBody._syncViewingEra === 'function') techBody._syncViewingEra();
    });
  }, { passive: true });

  // Drag-to-pan on techBody for smooth navigation across all 8 eras
  let panDown = false, panStartX = 0, panStartY = 0, panScrollX = 0, panScrollY = 0;
  techBody.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || e.target.closest('button, .civ-tech-card')) return;
    panDown = true; panStartX = e.clientX; panStartY = e.clientY;
    panScrollX = techBody.scrollLeft; panScrollY = techBody.scrollTop;
    techBody.classList.add('is-panning');
  });
  window.addEventListener('pointermove', (e) => {
    if (!panDown) return;
    techBody.scrollLeft = panScrollX - (e.clientX - panStartX);
    techBody.scrollTop = panScrollY - (e.clientY - panStartY);
  });
  window.addEventListener('pointerup', () => { panDown = false; techBody.classList.remove('is-panning'); });

  let selectedTechId = null;
  let lastBands = [];

  techDialog.append(techHeader, techEraBar, techBody, techDetail);
  techModal.appendChild(techDialog);
  techModal.addEventListener('click', (e) => {
    if (e.target === techModal) closeTechTree();
  });

  function focusTechCard(techId) {
    if (!techId) return;
    const cards = techModal.querySelectorAll('[data-tech-id]');
    for (const card of cards) {
      if (card.dataset && card.dataset.techId === techId) {
        card.classList.add('is-selected');
        if (typeof card.scrollIntoView === 'function') {
          card.scrollIntoView({ block: 'center', inline: 'center' });
        }
        if (typeof techBody._syncViewingEra === 'function') techBody._syncViewingEra();
        return;
      }
    }
  }

  function openTechTree(focusTechId = null) {
    ctx.modals.closeOthers('tech');
    techModalOpen = true;
    techModal.hidden = false;
    lastTechSignature = '';
    if (typeof focusTechId === 'string') selectedTechId = focusTechId;
    renderTechTree();
    if (typeof focusTechId === 'string') focusTechCard(focusTechId);
  }

  function closeTechTree() {
    techModalOpen = false;
    techModal.hidden = true;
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
    if (!result || result.ok === false) return;
    playCivSfx('select');
    lastTechSignature = '';
    ctx.refresh();
    renderTechTree();
  }

  function renderTechTree() {
    if (!techModalOpen) return;
    const state = ctx.game?.state || null;
    const inCampaign = campaignMatch(state);
    const faction = getPlayerFaction();
    const eraIdx = Number(faction?.eraIndex) || 0;
    const unlockedList = Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : [];
    const unlockedSet = new Set(unlockedList);
    const activeRes = faction?.activeResearch || null;
    const stockpile = faction?.stockpile || {};
    const techList = inCampaign ? campaignTechs : CIV_TECHS;
    const techNameOf = id => (inCampaign ? campaignTechById.get(id) : TECH_BY_ID[id])?.name || id;

    const progressPct = activeRes && activeRes.required > 0
      ? Math.min(100, Math.round(((Number(activeRes.progress) || 0) / activeRes.required) * 100))
      : 0;

    const sig = [
      inCampaign ? 'c' : 's',
      eraIdx,
      unlockedList.length,
      activeRes ? activeRes.techId + ':' + progressPct : '',
      Math.floor(stockpile.science || 0),
      Math.floor(stockpile.compute || 0),
      Math.floor(stockpile.gold || 0),
      inCampaign ? campaignSignature(state, faction, techList) : '',
    ].join('|');
    if (sig === lastTechSignature) return;
    lastTechSignature = sig;

    const curEra = CIV_ERAS[eraIdx] || CIV_ERAS[0];
    const activeTechName = activeRes?.techId ? techNameOf(activeRes.techId) : null;
    const totalTechs = techList.length;
    const gate = inCampaign ? ageGateStatus(state, faction) : null;
    const gatePart = gate ? '  /  ' + gate.text : '';
    techSubtitle.textContent = activeTechName
      ? curEra.name + '  /  Unlocked ' + unlockedSet.size + '/' + totalTechs + gatePart + ' • Researching: ' + activeTechName + ' (' + progressPct + '%)'
      : curEra.name + '  /  Unlocked ' + unlockedSet.size + '/' + totalTechs + gatePart + '  /  Choose an available technology to research';

    techTitle.textContent = inCampaign
      ? 'Campaign Research'
      : 'Research';

    techBody.replaceChildren();

    for (const [eIdx, era] of CIV_ERAS.entries()) {
      const eraTechs = techList.filter(t => t.eraId === era.id);
      const unlockedInEra = eraTechs.filter((t) => unlockedSet.has(t.id)).length;

      const sec = document.createElement('section');
      sec.className = 'civ-era-section';
      if (eIdx === eraIdx) sec.classList.add('is-current');
      else if (eIdx > eraIdx) sec.classList.add('is-future');

      const head = document.createElement('div');
      head.className = 'civ-era-head';

      const headLeft = document.createElement('div');
      headLeft.className = 'civ-era-head-left';
      const numEl = document.createElement('span');
      numEl.className = 'civ-era-num';
      numEl.textContent = 'Era ' + (eIdx + 1);
      const nameEl = document.createElement('span');
      nameEl.className = 'civ-era-name';
      nameEl.textContent = era.name;
      const yearEl = document.createElement('span');
      yearEl.className = 'civ-era-year';
      yearEl.textContent = formatEraYear(era.startYear);
      headLeft.append(numEl, nameEl, yearEl);

      const countEl = document.createElement('span');
      countEl.className = 'civ-era-count';
      countEl.textContent = (gate && eIdx === eraIdx + 1)
        ? (gate.text + ' • ' + unlockedInEra + ' / ' + eraTechs.length + ' unlocked')
        : (unlockedInEra + ' / ' + eraTechs.length + ' unlocked');
      head.append(headLeft, countEl);

      const grid = document.createElement('div');
      grid.className = 'civ-tech-grid';

      for (let ti = 0; ti < eraTechs.length; ti++) {
        const tech = eraTechs[ti];
        const isUnlocked = unlockedSet.has(tech.id);
        const isResearching = activeRes?.techId === tech.id;
        let campaignCheck = null;
        if (inCampaign && !isUnlocked && !isResearching) {
          campaignCheck = campaignResearchStatus(state, faction, tech);
        }
        const isEligible = inCampaign
          ? !isUnlocked && !isResearching && Boolean(campaignCheck && campaignCheck.ok)
          : !isUnlocked && !isResearching && canResearchCivTech(tech.id, unlockedSet, eraIdx);
        const status = isUnlocked
          ? 'unlocked'
          : isResearching
            ? 'researching'
            : isEligible
              ? 'available'
              : 'locked';

        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'civ-tech-card status-' + status;
        card.dataset.techId = tech.id;

        const top = document.createElement('div');
        top.className = 'civ-tech-card-top';
        const catEl = document.createElement('span');
        catEl.className = 'civ-tech-cat';
        catEl.textContent = tech.category;
        const stEl = document.createElement('span');
        stEl.className = 'civ-tech-status';
        stEl.textContent = status === 'unlocked'
          ? '✓ Unlocked'
          : status === 'researching'
            ? 'Researching ' + progressPct + '%'
            : status === 'available'
              ? 'Available'
              : 'Locked';
        top.append(catEl, stEl);

        const tName = document.createElement('div');
        tName.className = 'civ-tech-name';
        tName.textContent = tech.name;

        const tDesc = document.createElement('div');
        tDesc.className = 'civ-tech-desc';
        tDesc.textContent = tech.desc;

        const unlockedUnits = UNITS_BY_TECH_REQ.get(tech.id) || [];
        const unlockedAnimals = livestockUnlockedByTech(tech.id);
        const unlockedBlds = inCampaign
          ? (Array.isArray(tech.buildings) ? tech.buildings : []).map((id) => BUILDING_BY_ID[id] || { name: id })
          : (BUILDINGS_BY_TECH_REQ.get(tech.id) || []);
        const hasMountedUnlock = unlockedUnits.some((u) => isUnitDefMounted(u))
          || /cavalry|chariot|stirrup|knight|dragoon|mounted|horse|hover/i.test(tech.id + ' ' + tech.name);
        const hasFirearmsUnlock = unlockedUnits.some((u) => isUnitDefFirearms(u))
          || /powder|musket|rifle|sniper|firearm|gun|flintlock|breech|railgun|ballistic/i.test(tech.id + ' ' + tech.name);

        const tooltipParts = [tech.name + ' (' + era.name + ')'];
        if (unlockedUnits.length > 0) {
          tooltipParts.push(
            'Unlocks units: ' + unlockedUnits.map((u) => {
              const t = [];
              if (isUnitDefMounted(u)) t.push('Mounted');
              if (isUnitDefFirearms(u)) t.push('Firearms');
              return t.length ? u.name + ' [' + t.join('/') + ']' : u.name;
            }).join(', '),
          );
        }
        if (unlockedAnimals.length > 0) {
          tooltipParts.push('Unlocks animals: ' + unlockedAnimals.map((a) => a.name).join(', '));
        }
        if (unlockedBlds.length > 0) {
          tooltipParts.push('Unlocks buildings: ' + unlockedBlds.map((b) => b.name).join(', '));
        }
        if (inCampaign && tech.durationDays != null) {
          tooltipParts.push('Duration: ' + Math.round(Number(tech.durationDays) || 0) + ' days');
        }
        if (Array.isArray(tech.prereqs) && tech.prereqs.length > 0) {
          tooltipParts.push('Prereqs: ' + tech.prereqs.map((pid) => techNameOf(pid)).join(', '));
        }
        card.title = tooltipParts.join(' • ');

        const regUnlocks = getTechUnlocks(tech.id);
        const activeDomains = UNLOCK_DOMAINS.filter((d) => (regUnlocks[d.id]?.length || 0) > 0);
        if (activeDomains.length > 0) {
          const pips = document.createElement('span');
          pips.className = 'civ-tech-pips';
          for (const d of activeDomains.slice(0, 2)) {
            const items = regUnlocks[d.id];
            const el = document.createElement('span');
            el.className = 'civ-tech-pip is-' + d.id;
            el.textContent = '+' + items.length + d.badge;
            el.title = d.label + ': ' + items.slice(0, 8).map((x) => x.name).join(', ') + (items.length > 8 ? ' (+' + (items.length - 8) + ' more)' : '');
            pips.append(el);
          }
          top.append(pips);
        }
        card.append(top, tName, tDesc);

        if (inCampaign) {
          const costRow = document.createElement('div');
          costRow.className = 'civ-tech-cost-row';
          costRow.textContent = 'Material cost: ' + formatCostCompact(tech.cost);
          card.appendChild(costRow);

          const durationRow = document.createElement('div');
          durationRow.className = 'civ-tech-prereq civ-tech-duration';
          const days = Number(tech.durationDays);
          durationRow.textContent = 'Duration: ' + (Number.isFinite(days) ? Math.round(days) : 0) + ' days';
          card.appendChild(durationRow);

          const prereqNames = (Array.isArray(tech.prereqs) ? tech.prereqs : []).map((pid) => {
            const done = unlockedSet.has(pid);
            return (done ? '✓ ' : '✗ ') + techNameOf(pid);
          });
          const prereqRow = document.createElement('div');
          prereqRow.className = 'civ-tech-prereq civ-tech-prereqs';
          prereqRow.textContent = 'Prerequisites: ' + (prereqNames.length ? prereqNames.join(', ') : 'None');
          card.appendChild(prereqRow);

          const buildingIds = Array.isArray(tech.buildings) ? tech.buildings : [];
          const bldParts = buildingIds.map((id) => {
            const have = completedBuildingCount(state, faction, id);
            const name = BUILDING_BY_ID[id]?.name || id;
            return name + ' ' + have + '/1';
          });
          if (bldParts.length > 0) {
            const bldRow = document.createElement('div');
            bldRow.className = 'civ-tech-prereq civ-tech-buildings';
            bldRow.textContent = 'Buildings: ' + bldParts.join(', ');
            card.appendChild(bldRow);
          }

          const popReq = Number(tech.population) || 0;
          if (popReq > 0) {
            const popRow = document.createElement('div');
            popRow.className = 'civ-tech-prereq civ-tech-population';
            popRow.textContent = 'Villagers: ' + campaignVillagerCount(state, faction) + '/' + popReq;
            card.appendChild(popRow);
          }

          if (status === 'locked') {
            const miss = Array.isArray(campaignCheck?.missing) ? campaignCheck.missing.filter(Boolean) : [];
            if (miss.length > 0) {
              const missRow = document.createElement('div');
              missRow.className = 'civ-tech-prereq civ-tech-missing';
              missRow.textContent = 'Unmet: ' + miss.join('; ');
              card.appendChild(missRow);
            } else if (campaignCheck?.reason) {
              const missRow = document.createElement('div');
              missRow.className = 'civ-tech-prereq civ-tech-missing';
              missRow.textContent = 'Unmet: ' + String(campaignCheck.reason).replace(/_/g, ' ');
              card.appendChild(missRow);
            }
          }
        }

        if (hasMountedUnlock || hasFirearmsUnlock || unlockedUnits.length > 0 || unlockedBlds.length > 0 || unlockedAnimals.length > 0) {
          const unlockWrap = document.createElement('div');
          unlockWrap.className = 'civ-tech-unlocks';

          if (hasMountedUnlock || hasFirearmsUnlock) {
            const bRow = document.createElement('div');
            bRow.className = 'civ-tech-badges';
            if (hasMountedUnlock) {
              const mb = document.createElement('span');
              mb.className = 'civ-hud-badge is-mounted';
              mb.textContent = 'Mounted';
              bRow.appendChild(mb);
            }
            if (hasFirearmsUnlock) {
              const fb = document.createElement('span');
              fb.className = 'civ-hud-badge is-firearms';
              fb.textContent = 'Firearms';
              bRow.appendChild(fb);
            }
            unlockWrap.appendChild(bRow);
          }

          if (unlockedAnimals.length > 0) {
            const aRow = document.createElement('div');
            aRow.className = 'civ-tech-animals';
            for (const a of unlockedAnimals) {
              const chip = document.createElement('span');
              chip.className = 'civ-hud-badge is-animal';
              const aSrc = animalPortraitSrc(a.id, 24);
              if (aSrc) {
                const img = document.createElement('img');
                img.src = aSrc;
                img.alt = '';
                img.className = 'civ-tech-animal-ico';
                chip.append(img);
              }
              const tx = document.createElement('span');
              tx.textContent = a.primaryWildSpecies !== a.id ? (a.name + ' (from ' + a.primaryWildSpecies + ')') : a.name;
              chip.append(tx);
              aRow.append(chip);
            }
            unlockWrap.append(aRow);
          }
          const unlockNames = [
            ...unlockedUnits.map((u) => u.name),
            ...unlockedBlds.map((b) => b.name),
            ...unlockedAnimals.map((a) => a.name),
          ];
          if (unlockNames.length > 0) {
            const uLine = document.createElement('div');
            uLine.className = 'civ-tech-unlock-list';
            uLine.textContent = 'Unlocks: ' + unlockNames.join(', ');
            unlockWrap.appendChild(uLine);
          }
          card.appendChild(unlockWrap);
        }

        if (status === 'researching') {
          const bar = document.createElement('div');
          bar.className = 'civ-tech-progress';
          const fill = document.createElement('div');
          fill.className = 'civ-tech-progress-fill';
          fill.style.width = progressPct + '%';
          bar.appendChild(fill);
          card.appendChild(bar);
        }

        if (!inCampaign && status === 'locked' && Array.isArray(tech.prereqs) && tech.prereqs.length > 0) {
          const missing = tech.prereqs
            .filter((pid) => !unlockedSet.has(pid))
            .map((pid) => techNameOf(pid));
          if (missing.length > 0) {
            const pre = document.createElement('div');
            pre.className = 'civ-tech-prereq';
            pre.textContent = 'Requires: ' + missing.join(', ');
            card.appendChild(pre);
          }
        }

        if (!inCampaign) {
          const costRow = document.createElement('div');
          costRow.className = 'civ-tech-cost-row';
          costRow.textContent = formatCostCompact(tech.cost);
          card.appendChild(costRow);
        }

        grid.appendChild(card);
      }

      sec.append(head, grid);
      techBody.appendChild(sec);
    }
    if (!selectedTechId || !techList.some((t) => t.id === selectedTechId)) {
      selectedTechId = activeRes?.techId || techList.find((t) => !unlockedSet.has(t.id))?.id || techList[0]?.id || null;
    }

    const renderDetail = (tid) => {
      const t = techList.find((x) => x.id === tid);
      if (!t) { techDetail.textContent = ''; return; }
      const isU = unlockedSet.has(t.id);
      const isR = activeRes?.techId === t.id;
      const chk = inCampaign && !isU && !isR ? campaignResearchStatus(state, faction, t) : null;
      const can = inCampaign ? (!isU && !isR && Boolean(chk?.ok)) : (!isU && !isR && canResearchCivTech(t.id, unlockedSet, eraIdx));
      const bUnlocks = BUILDINGS_BY_TECH_REQ.get(t.id) || [];
      const uUnlocks = UNITS_BY_TECH_REQ.get(t.id) || [];
      const reqs = (t.prereqs || []).map((pid) => ({ name: techNameOf(pid), ok: unlockedSet.has(pid) }));

      techDetail.textContent = '';
      const left = document.createElement('div');
      left.className = 'civ-td-left';
      const ico = document.createElement('i');
      ico.className = 'civ-tech-ico is-lg';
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
          const sp = document.createElement('span');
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
      const reg = getTechUnlocks(t.id);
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
      actBtn.textContent = isU ? '✓ Unlocked' : isR ? 'Researching ' + progressPct + '%' : can ? 'Start Research' : 'Locked';
      if (can) {
        actBtn.addEventListener('click', () => {
          startResearch(t.id);
        });
      }
      right.append(actBtn);
      techDetail.append(left, mid, right);
    };

    const onSelectTech = (tid, available) => {
      selectedTechId = tid;
      for (const c of techBody.querySelectorAll('.civ-tech-card')) c.classList.toggle('is-selected', c.dataset.techId === tid);
      renderDetail(tid);
      if (available) startResearch(tid);
    };

    lastBands = buildTechTreeCanvas(techBody, techList, CIV_ERAS, eraIdx, unlockedSet, onSelectTech, selectedTechId);
    renderDetail(selectedTechId);

    // Populate Era Jump Bar with distinct gameplay-current (.is-current) & viewport-viewing (.is-viewing) states
    techEraBar.textContent = '';
    const eraBtns = [];
    let pinnedEraIdx = -1;
    let pinnedUntil = 0;
    const setViewingEra = (eIdx) => {
      for (const item of eraBtns) {
        const on = item.eIdx === eIdx;
        item.btn.classList.toggle('is-viewing', on);
        if (on && typeof item.btn.scrollIntoView === 'function') {
          item.btn.scrollIntoView({ inline: 'nearest', block: 'nearest' });
        }
      }
    };
    const syncViewingFromScroll = () => {
      if (!lastBands.length) return;
      if (pinnedEraIdx >= 0 && Date.now() < pinnedUntil) {
        setViewingEra(pinnedEraIdx);
        return;
      }
      const probe = techBody.scrollLeft + Math.round(techBody.clientWidth * 0.45);
      let active = lastBands[0].eIdx;
      for (const band of lastBands) {
        if (probe >= band.x) active = band.eIdx;
      }
      setViewingEra(active);
    };
    for (const b of lastBands) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'civ-erabar-btn' + (b.eIdx === eraIdx ? ' is-current' : '');
      const uCnt = techList.filter((t) => t.eraId === b.era.id && unlockedSet.has(t.id)).length;
      const shortName = b.era.name.replace(/ Age$/i, '').split('&')[0].trim();
      btn.textContent = shortName;
      const count = document.createElement('span');
      count.textContent = uCnt + '/' + b.count;
      btn.append(count);
      btn.setAttribute('aria-label', b.era.name + ': ' + uCnt + ' of ' + b.count + ' unlocked');
      if (b.eIdx === eraIdx) btn.setAttribute('aria-current', 'true');
      btn.addEventListener('click', () => {
        pinnedEraIdx = b.eIdx;
        pinnedUntil = Date.now() + 900;
        setViewingEra(b.eIdx);
        techBody.scrollTo({ top: 0, left: Math.max(0, b.x - 12), behavior: 'smooth' });
      });
      eraBtns.push({ eIdx: b.eIdx, btn });
      techEraBar.append(btn);
    }
    techBody._syncViewingEra = syncViewingFromScroll;
    syncViewingFromScroll();
  }

  return {
    el: techModal,
    open: openTechTree,
    close: closeTechTree,
    toggle: toggleTechTree,
    render: renderTechTree,
    isOpen: () => techModalOpen,
    invalidate: () => { lastTechSignature = ''; },
    destroy: () => {
      document.removeEventListener('campaign-open-tech', onExternalOpen);
      techModalOpen = false;
      techModal.hidden = true;
    },
  };
}
