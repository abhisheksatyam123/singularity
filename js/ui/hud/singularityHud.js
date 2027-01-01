/**
 * Unified 8-era Singularity HUD shell (top bar, minimap slot, selection dock, command/orders deck).
 * Driven every 250 ms from js/main.js using the pure snapshot in hudViewModel.js; patches existing DOM nodes
 * via setText/key checks instead of rebuilding. mobileHud.js arranges these same controls for phones.
 */
import { createMobileHud } from './mobileHud.js';
import { createSelectionCard } from './selectionCard.js';
import { wildlifeInspectorModel } from './wildlifeInspector.js';
import { palisadeIcon } from '../../renderer/civ/palisadeSprites.js';
import { getPaintedBuilding, getPaintedBuildingSrc } from '../../renderer/core/paintedSprites.js';
import { hudIcon } from './hudIcons.js';
import { buildingPanelModel, createBuildingPanel } from './buildingPanel.js';
import { roadSurfaceForButton } from './roadSurfaceButton.js';
import { ERA_START_YEAR } from '../../config/progression/eraTable.js';
import { CIV_WEAPON_BY_ID, resolveEquippedUnitStats } from '../../config/civ/civWeapons.js';
import { COMMANDER_MODES } from '../../simulation/civ/ai/civCommanders.js';
import { CIV_BUILDINGS, CIV_UNIT_TYPES, CIV_UNIT_BY_ID, GENERAL_AURA_RADIUS, GENERAL_DAMAGE_DEALT_MULT, GENERAL_DAMAGE_TAKEN_MULT, SHAMAN_HEALING_PULSE, getUnitDamageType } from '../../config/civ/civUnits.js';
import { BASE_TPS } from '../core/loop.js';
import { getTreeGrove } from '../../simulation/civ/economy/civTrees.js';
import { isGatherer, isCombatUnit } from '../tools/transport/groupOrders.js';
import { LIVESTOCK } from '../../config/civ/livestock.js';
import { livestockCount } from '../../simulation/civ/economy/civLivestock.js';
import { getStorageRoom } from '../../simulation/civ/economy/civStorage.js';
import {
  animalPortraitSrc,
  decorateAnimalInspectorModel,
  dogAlertMessage,
  livestockReasonMessage,
  tameProgressPct,
  techLockMessage,
  visibleLivestockKinds,
  AGRICULTURE_TECH_ID,
  hasAgricultureTech,
  allowedFarmTilesNear,
  ageGateStatus,
} from './livestockUi.js';
import { viewerFactionId } from '../../renderer/civ/viewerFaction.js';
// Unified era-themed Singularity HUD shell. Pure DOM; consumes a plain snapshot.
// Earliest plausible calendar year per era index; the displayed year never precedes it.
export { ERA_START_YEAR };
export function formatEraYear(year, eraIndex) {
  const start = ERA_START_YEAR[eraIndex];
  const y = Math.trunc(Number.isFinite(start) ? Math.max(year, start) : year);
  return Math.abs(y) + (y < 0 ? ' BCE' : ' CE');
}


const THEMES = ['wood', 'stone', 'iron', 'brass', 'maritime', 'steel', 'glass'];
const SVG_NS = 'http://www.w3.org/2000/svg';

// Sculpted 200:110 isometric diamond minimap bezel palettes for all 6 era HUD skins.
const BEZEL_SKINS = {
  wood:  { nw: '#9e7444', ne: '#7b562e', sw: '#5c3d1e', se: '#3b2410', ink: '#1e1209', hi: '#e6c286', stud: '#e0b050', studLo: '#6a4618', spandrel: '#4b331b' },
  stone: { nw: '#908a7c', ne: '#726d61', sw: '#555148', se: '#38352f', ink: '#1a1815', hi: '#dfd6be', stud: '#e8c45e', studLo: '#745a1e', spandrel: '#46433c' },
  iron:  { nw: '#737c88', ne: '#565f69', sw: '#3b424a', se: '#242930', ink: '#121519', hi: '#cfd6df', stud: '#c8d0d8', studLo: '#3e454e', spandrel: '#2b3038' },
  brass: { nw: '#ddb04d', ne: '#b4832c', sw: '#885d1a', se: '#55380d', ink: '#1e1307', hi: '#f7de96', stud: '#f3cb62', studLo: '#6c4712', spandrel: '#3c2a13' },
  maritime: { nw: '#c89a4b', ne: '#9c7332', sw: '#2d4558', se: '#1f2f3d', ink: '#0f1a24', hi: '#ede2c6', stud: '#e8c36f', studLo: '#6a4d1c', spandrel: '#1a2833' },
  steel: { nw: '#7d8e9f', ne: '#5b6978', sw: '#3e4853', se: '#242b33', ink: '#11161c', hi: '#d6e0ea', stud: '#ff9a3c', studLo: '#7e4410', spandrel: '#252d36' },
  glass: { nw: '#1d6c88', ne: '#134e66', sw: '#0c3649', se: '#072030', ink: '#061520', hi: '#67e8f9', stud: '#22d3ee', studLo: '#0e7490', spandrel: '#0a2232' },
};

function minimapBezelMarkup(themeName) {
  const c = BEZEL_SKINS[themeName] || BEZEL_SKINS.wood;
  const isGlass = themeName === 'glass';
  const railCol = isGlass ? '#22d3ee' : c.ink;
  const railW = isGlass ? '1.35' : '1.4';
  const innerHi = isGlass ? '#67e8f9' : c.hi;

  // Arm mid-rivets/ornaments along the 4 diagonal bevel arms (midpoint between outer and inner lips)
  const armPts = [
    // NW arm: (110,6.2) -> (11.2,60.5)
    [82, 21.5], [60.6, 33.4], [39.2, 45.2],
    // NE arm: (110,6.2) -> (208.8,60.5)
    [138, 21.5], [159.4, 33.4], [180.8, 45.2],
    // SE arm: (208.8,60.5) -> (110,114.8)
    [180.8, 75.8], [159.4, 87.6], [138, 99.5],
    // SW arm: (11.2,60.5) -> (110,114.8)
    [39.2, 75.8], [60.6, 87.6], [82, 99.5],
  ];

  let ornaments = '';
  if (themeName === 'wood') {
    // Carved wood chamfer notches + warm wooden peg studs
    for (let i = 0; i < armPts.length; i++) {
      if (i % 3 !== 1) continue;
      const [px, py] = armPts[i];
      ornaments += '<circle cx="' + px + '" cy="' + py + '" r="2.2" fill="' + c.studLo + '" stroke="' + c.ink + '" stroke-width=".8"/>'
        + '<circle cx="' + (px - 0.5) + '" cy="' + (py - 0.5) + '" r="1.0" fill="' + c.stud + '"/>';
    }
  } else if (themeName === 'stone') {
    // Chiseled ashlar mortar ticks across the bevel faces
    ornaments += '<path d="M77 18.5 L83 25 M44 37 L50 43.5 M143 18.5 L137 25 M176 37 L170 43.5'
      + ' M77 102.5 L83 96 M44 84 L50 77.5 M143 102.5 L137 96 M176 84 L170 77.5"'
      + ' stroke="' + c.ink + '" stroke-width="1.1" stroke-opacity=".65"/>'
      + '<path d="M78 18 L84 24.5 M142 18 L136 24.5" stroke="' + c.hi + '" stroke-width=".6" stroke-opacity=".45"/>';
  } else if (themeName === 'iron' || themeName === 'brass' || themeName === 'maritime') {
    // Hammered iron / polished brass rivets along each bevel arm
    for (let i = 0; i < armPts.length; i++) {
      const [px, py] = armPts[i];
      ornaments += '<circle cx="' + px + '" cy="' + py + '" r="1.85" fill="' + c.studLo + '" stroke="' + c.ink + '" stroke-width=".75"/>'
        + '<circle cx="' + (px - 0.45) + '" cy="' + (py - 0.45) + '" r="0.85" fill="' + c.hi + '"/>';
    }
  } else if (themeName === 'steel') {
    // Machined flange notches + recessed hex bolts at arm midpoints
    for (let i = 0; i < armPts.length; i++) {
      if (i % 3 !== 1) continue;
      const [px, py] = armPts[i];
      ornaments += '<polygon points="' + px + ',' + (py - 2.4) + ' ' + (px + 2.2) + ',' + (py - 1.1) + ' ' + (px + 2.2) + ',' + (py + 1.1)
        + ' ' + px + ',' + (py + 2.4) + ' ' + (px - 2.2) + ',' + (py + 1.1) + ' ' + (px - 2.2) + ',' + (py - 1.1) + '"'
        + ' fill="' + c.nw + '" stroke="' + c.ink + '" stroke-width=".8"/>'
        + '<circle cx="' + px + '" cy="' + py + '" r=".75" fill="' + c.stud + '"/>';
    }
  } else if (isGlass) {
    // Luminous holographic tick marks & glowing reticle rails
    ornaments += '<path d="M72 27 L82 21.5 M148 27 L138 21.5 M72 94 L82 99.5 M148 94 L138 99.5"'
      + ' stroke="#22d3ee" stroke-width="1.2" stroke-linecap="round" opacity=".85"/>'
      + '<polygon points="110,6.2 208.8,60.5 110,114.8 11.2,60.5" fill="none" stroke="#67e8f9" stroke-width=".6" stroke-dasharray="6 4" opacity=".55"/>';
  }

  // 4 cardinal corner clasps / medallions (N, E, S, W)
  const corners = [
    [110, 6.2],   // N
    [208.8, 60.5],// E
    [110, 114.8], // S
    [11.2, 60.5], // W
  ];
  let clasps = '';
  for (let i = 0; i < 4; i++) {
    const [cx, cy] = corners[i];
    if (isGlass) {
      clasps += '<polygon points="' + cx + ',' + (cy - 4.4) + ' ' + (cx + 5.2) + ',' + cy + ' ' + cx + ',' + (cy + 4.4) + ' ' + (cx - 5.2) + ',' + cy + '"'
        + ' fill="#082436" stroke="#22d3ee" stroke-width="1.2"/>'
        + '<circle cx="' + cx + '" cy="' + cy + '" r="1.6" fill="#67e8f9"/>';
    } else if (themeName === 'steel') {
      clasps += '<polygon points="' + cx + ',' + (cy - 4.2) + ' ' + (cx + 5.0) + ',' + cy + ' ' + cx + ',' + (cy + 4.2) + ' ' + (cx - 5.0) + ',' + cy + '"'
        + ' fill="' + c.sw + '" stroke="' + c.ink + '" stroke-width="1.1"/>'
        + '<circle cx="' + cx + '" cy="' + cy + '" r="1.7" fill="' + c.stud + '" stroke="' + c.ink + '" stroke-width=".6"/>';
    } else {
      clasps += '<polygon points="' + cx + ',' + (cy - 4.5) + ' ' + (cx + 5.6) + ',' + cy + ' ' + cx + ',' + (cy + 4.5) + ' ' + (cx - 5.6) + ',' + cy + '"'
        + ' fill="' + c.studLo + '" stroke="' + c.ink + '" stroke-width="1.15"/>'
        + '<polygon points="' + cx + ',' + (cy - 2.6) + ' ' + (cx + 3.2) + ',' + cy + ' ' + cx + ',' + (cy + 2.6) + ' ' + (cx - 3.2) + ',' + cy + '"'
        + ' fill="' + c.stud + '"/>'
        + '<circle cx="' + (cx - 0.7) + '" cy="' + (cy - 0.6) + '" r=".75" fill="' + c.hi + '"/>';
    }
  }

  // Subtle decorative corner spandrel brackets inside the 220x121 box
  const spandrel = '<g opacity="' + (isGlass ? '.72' : '.52') + '" fill="none" stroke="' + (isGlass ? '#22d3ee' : c.hi) + '" stroke-width=".9">'
    + '<path d="M5 17 V5 H19 M215 17 V5 H201 M5 104 V116 H19 M215 104 V116 H201"/>'
    + '</g>';

  return spandrel
    // Outer drop shadow behind diamond bezel
    + '<polygon points="110,3.8 216.2,61.6 110,119.5 3.8,61.6" fill="none" stroke="#000" stroke-width="3.2" opacity=".48"/>'
    // 4 sculpted directional bevel facets (NW sunlit -> NE mid -> SW mid-shade -> SE deep shade)
    + '<polygon points="110,2.5 4.5,60.5 17.8,60.5 110,9.8" fill="' + c.nw + '"/>'
    + '<polygon points="110,2.5 215.5,60.5 202.2,60.5 110,9.8" fill="' + c.ne + '"/>'
    + '<polygon points="4.5,60.5 110,118.5 110,111.2 17.8,60.5" fill="' + c.sw + '"/>'
    + '<polygon points="215.5,60.5 110,118.5 110,111.2 202.2,60.5" fill="' + c.se + '"/>'
    // Facet miter crease lines
    + '<path d="M110 2.5 L110 9.8 M215.5 60.5 L202.2 60.5 M110 118.5 L110 111.2 M4.5 60.5 L17.8 60.5" stroke="' + c.ink + '" stroke-width="1" opacity=".75"/>'
    // Crisp NW top-left catch-light ridge & SE inner shadow rim
    + '<polyline points="6.5,60.5 110,3.8 213.5,60.5" fill="none" stroke="' + innerHi + '" stroke-width="1.05" opacity="' + (isGlass ? '.75' : '.48') + '"/>'
    + '<polyline points="19.5,60.5 110,110.2 200.5,60.5" fill="none" stroke="' + innerHi + '" stroke-width=".85" opacity="' + (isGlass ? '.55' : '.28') + '"/>'
    // Outer & inner hand-inked diamond borders
    + '<polygon points="110,2.5 215.5,60.5 110,118.5 4.5,60.5" fill="none" stroke="' + railCol + '" stroke-width="' + railW + '" stroke-linejoin="miter"/>'
    + '<polygon points="110,9.8 202.2,60.5 110,111.2 17.8,60.5" fill="none" stroke="' + (isGlass ? '#22d3ee' : c.ink) + '" stroke-width="1.35" stroke-linejoin="miter"/>'
    + ornaments
    + clasps;
}
// Epoch emblem icon per era index (used where no painted capital art exists).
// Era V maritime uses the existing ship icon; VI industrial uses the gear; VIII uses hyperConduit via ERA8_ICON (utility).
export const EMBLEMS = { 4: 'ship', 5: 'industry', 6: 'compute', 7: 'utility' };
const ACTIONS = [
  ['viewRoute', 'View Route', 'canViewRoute', '🗺'],
  ['modify', 'Modify Orders', 'canModify', '✎'],
  ['refit', 'Refit Cargo', 'canRefit', '📦'],
  ['depot', 'Send to Depot', 'canDepot', '🏠'],
  ['duplicate', 'Clone Vehicle', 'canDuplicate', '⧉'],
  ['sell', 'Sell Vehicle', 'canSell', '💰'],
];

function h(tag, cls, text, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
const setText = (el, v) => { v = v == null ? '' : String(v); if (el.textContent !== v) el.textContent = v; };

export function createSingularityHud({ container, minimapWrap, onCommand, onToggleLens, onOrderAction, onBuildAction, getGame, getRts, onInspectorAction, getTool, onLeaveTool } = {}) {
  const el = h('div', 'shud shud-theme-wood');
  el.id = 'singularity-hud';

  // Top bar
  const top = h('div', 'shud-topbar', null, el); top.id = 'shud-topbar';
  const left = h('div', 'shud-top-left', null, top);
  h('div', 'shud-logo', 'SINGULARITY', left);
  const eraEl = h('div', 'shud-era', '', left);
  const ageGateEl = h('div', 'shud-age-gate', '', el);
  ageGateEl.hidden = true;
  const right = h('div', 'shud-top-right', null, top);
  const resBox = h('div', 'shud-pills', null, right);
  const livestockBox = h('div', 'shud-livestock-pills', null, el);
  livestockBox.hidden = true;
  livestockBox.setAttribute('aria-label', 'Livestock');
  function metric(parent, key, label) {
    const cell = h('div', 'shud-pill shud-' + key, null, parent);
    cell.dataset.metric = key;
    cell.append(hudIcon(key));
    h('span', null, label, cell);
    return h('b', null, '', cell);
  }
  const fleetEl = metric(right, 'fleet', 'Fleet');
  const incomeEl = metric(right, 'income', 'Income');
  const popEl = metric(right, 'population', 'Population');
  const milEl = metric(right, 'military', 'Military');
  const clockEl = h('div', 'shud-clock', '', right);
  function command(parent, id, label, title) {
    const button = h('button', 'shud-command', label, parent);
    button.type = 'button'; button.title = title; button.dataset.act = id;
    button.setAttribute('aria-label', title);
    button.addEventListener('click', () => onCommand(id));
    return button;
  }
  const controls = h('div', 'shud-controls', null, top);
  const pause = command(controls, 'pause', 'Ⅱ', 'Pause or resume');
  const speed = command(controls, 'speed', '1×', 'Change speed');
  command(controls, 'menu', '☰', 'Game menu');
  const overview = h('section', 'shud-overview', null, el);
  const info = h('div', 'shud-info', null, overview);
  const capital = h('img', 'shud-capital', null, info);
  capital.alt = '';
  const emblem = h('div', 'shud-emblem', null, info); emblem.hidden = true; emblem.setAttribute('role', 'img');
  const desc = h('div', null, null, info);
  const date = h('div', 'shud-panel-title', '', desc);
  const summary = h('strong', null, '', desc);
  const hint = h('div', 'shud-hint', '', desc);
  const cmdBar = h('div', 'shud-cmd-bar', null, desc);
  const cmdBtns = {};
  for (const [role, label, tip] of [
    ['steward', 'Steward', 'Economy & Builders Commander — click to cycle Manual / Balanced / Economy / War'],
    ['quartermaster', 'Armory', 'Quartermaster — auto-crafts Weapons, Clothes & Armor from extracted materials'],
    ['marshal', 'Marshal', 'Military Commander — click to cycle Defend / Guard / Rally / Manual'],
  ]) {
    const b = h('button', 'shud-cmd-pill', null, cmdBar);
    b.type = 'button';
    b.dataset.commander = role;
    b.title = tip;
    h('b', null, label, b);
    const val = h('span', null, '', b);
    cmdBtns[role] = { btn: b, val };
  }
  cmdBar.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-commander]');
    if (!btn) return;
    const role = btn.dataset.commander;
    const modes = COMMANDER_MODES[role];
    const game = getGame?.();
    const faction = (game?.state?.civFactions || []).find((f) => f && f.id === 1);
    if (!modes || !game?.civSetCommander) return;
    const cur = faction?.commanders?.[role]?.mode || modes[0];
    const next = modes[(modes.indexOf(cur) + 1) % modes.length];
    game.civSetCommander(role, next);
    setHint(cap(role) + ' directive: ' + cap(next) + '.');
  });
  const options = h('div', 'shud-options', null, overview);
  const utilIcons = [];
  for (const [id,label,key] of [['home','Capital','housing'],['tech','Tech Tree','science'],['goals','Objectives','military'],['build','Buildings','city'],['guide','Guide','radar'],['tools','Commands','depot']]) {
    const btn = command(options, id, '', label);
    btn.prepend(hudIcon(key));
    h('span', 'ui-name', label, btn);
    utilIcons.push([btn, key]);
  }

  // ---- Contextual object inspector (unit / building / tree grove / resource node) ----
  const inspInfo = h('div', 'shud-info shud-inspect-info', null, overview); inspInfo.hidden = true;
  const updateProfile = createSelectionCard(inspInfo, {
    onSelectType(typeId) {
      const state = getGame?.()?.state;
      const rts = getRts?.();
      if (!state || !rts?.selectUnits || !inspModel?.ids?.length) return;
      const idSet = new Set(inspModel.ids);
      const matching = (state.civUnits || [])
        .filter((u) => u && idSet.has(u.id) && u.typeId === typeId && u.action !== 'dead')
        .map((u) => u.id);
      if (matching.length) rts.selectUnits(matching);
    },
  });
  const inspTitle = h('div', 'shud-panel-title', '', inspInfo);
  const inspName = h('strong', 'shud-inspect-name', '', inspInfo);
  const inspL1 = h('div', 'shud-hint shud-inspect-l1', '', inspInfo);
  const inspL2 = h('div', 'shud-hint shud-inspect-l2', '', inspInfo);
  const inspL3 = h('div', 'shud-hint shud-inspect-l3', '', inspInfo);
  const BLD = new Map((CIV_BUILDINGS || []).map((b) => [b.id, b]));
  const UNT = new Map([...(CIV_UNIT_TYPES||[]), ...Object.values(CIV_UNIT_BY_ID||{})].map((u) => [u.id, u]));
  const cap = (v) => String(v || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const RES_NAMES = { food: 'Berry Bush', berry: 'Berry Bush', berries: 'Berry Bush', wood: 'Timber', stone: 'Stone Outcrop', gold: 'Gold Vein', iron: 'Iron Vein', coal: 'Coal Seam', oil: 'Oil Well' };
  const TASKS = { idle: 'Idle', walk: 'Walking', move: 'Walking', build: 'Building', building: 'Building', attack: 'Fighting', gather: 'Gathering' };
  const CARRY_LABELS = { wood: 'Wood', food: 'Food', berry: 'Berries', berries: 'Berries', stone: 'Stone', gold: 'Gold', iron: 'Iron', coal: 'Coal', oil: 'Oil' };
  const carryLabel = (t) => CARRY_LABELS[String(t || '').toLowerCase()] || cap(t || 'Resources');
  // Live task from real simulation unit fields (action + target/carry), used by single and group views.
  function unitTask(u) {
    if (!u) return 'Idle';
    if (u.action === 'idle' && u.storageBlocked) return cap(u.storageBlockedHint || 'Storage full');
    const carry = Number(u.carryAmt) > 0 ? carryLabel(u.carryType) : '';
    if (u.action === 'tame') {
      const a = (getGame?.()?.state?.civGame || []).find((x) => x && x.id === u.tameAnimalId);
      const pct = tameProgressPct(u, a);
      const sp = a ? cap(a.species) : 'Animal';
      return pct > 0 ? 'Taming ' + sp + ' ' + pct + '%' : 'Walking to tame ' + sp;
    }
    if (u.targetDeerId != null) return 'Hunting';
    switch (u.action) {
      case 'chop': return 'Chopping Wood';
      case 'forage': return 'Foraging Berries';
      case 'mine': {
        const t = String(u.carryType || '').toLowerCase();
        return 'Mining ' + (t && t !== 'food' ? carryLabel(t) : 'Stone');
      }
      case 'haul': return carry ? 'Hauling ' + carry : 'Hauling';
      case 'build': return 'Building';
      case 'attack': return 'Fighting';
      case 'sleep': return 'Sleeping';
      case 'wait_transit': return 'Waiting at Stop';
      case 'riding': return 'Riding Vehicle';
      case 'enlist': return u.insideBuildingId != null ? 'Training at Barracks' : 'Heading to Barracks';
      case 'equip': return 'Collecting Gear';
      case 'walk': return carry && !u.forceMove && !u.attackMove ? 'Hauling ' + carry : 'Walking';
      case 'dead': return 'Fallen';
      default: return TASKS[u.action] || cap(u.action || 'idle');
    }
  }
  /** Group summary helpers: "3 Villagers, 2 Spearmen" and "Chopping Wood 3 · Idle 2" (never one unit's task). */
  function tally(list, keyOf) {
    const m = new Map();
    for (const x of list) { const k = keyOf(x); m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }
  function groupName(list) {
    const parts = tally(list, (x) => x.typeId).map(([t, n]) => n + ' ' + (UNT.get(t)?.name || cap(t)) + (n === 1 ? '' : 's'));
    return parts.slice(0, 2).join(', ') + (parts.length > 2 ? ' +' + (parts.length - 2) + ' more' : '');
  }
  function groupTasks(list) {
    const parts = tally(list, unitTask).map(([t, n]) => t + ' ' + n);
    return parts.slice(0, 2).join(' · ') + (parts.length > 2 ? ' · +' + (parts.length - 2) : '');
  }
  /** Shared entity detail strings (single source for HUD panels): combat line + support aura/effect line from config. */
  // Compact entity detail lines, shared by unit/building inspector models.
  // Values come straight from config defs (no rounding of reach: 0.95 stays 0.95; Range uses NBSP so label+value never split).
  const fmtStat = (v) => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '');
  function unitCombatLine(u, def) {
    const atk = Number(u?.attack ?? def?.attack);
    if (!(atk > 0)) return '';
    const parts = ['Atk ' + fmtStat(atk) + ' ' + cap(getUnitDamageType(def) || 'damage')];
    const arm = Number(u?.armor ?? def?.armor);
    if (Number.isFinite(arm)) parts.push('Armor ' + fmtStat(arm));
    const rng = Number(u?.range ?? def?.range);
    if (Number.isFinite(rng) && rng > 0) parts.push('Range\u00a0' + fmtStat(rng));
    return parts.join(' \u00b7 ');
  }
  function unitAuraLine(u, def) {
    const id = String(u?.typeId ?? def?.id ?? '');
    if (id === 'shaman') {
      const perSec = Math.round((SHAMAN_HEALING_PULSE.healAmountPerInterval * BASE_TPS / SHAMAN_HEALING_PULSE.healIntervalTicks) * 10) / 10;
      return 'Heal: +' + perSec + ' HP/s (r ' + SHAMAN_HEALING_PULSE.healRadius + ')';
    }
    if (id === 'monk') return 'Heal: +6 HP/s (r 4.5)';
    if (id === 'chieftain' || id === 'general') {
      const dealt = Math.round((GENERAL_DAMAGE_DEALT_MULT - 1) * 100);
      const taken = Math.round((1 - GENERAL_DAMAGE_TAKEN_MULT) * 100);
      return GENERAL_AURA_RADIUS + ' tiles \u00b7 +' + dealt + '% attack \u00b7 \u2212' + taken + '% damage taken';
    }
    return '';
  }
  // Role/leader label from real config+schema fields (the simulation has no XP/rank progression).
  function unitRoleLabel(u, def) {
    const id = String(u?.typeId ?? def?.id ?? '');
    if (id === 'general' || id === 'chieftain') return 'Leader';
    if (id === 'shaman' || id === 'monk') return 'Healer';
    const role = String(u?.role || def?.role || '').toLowerCase();
    const cls = String(def?.unitClass || '').toLowerCase();
    if (role === 'infantry') return 'Infantry';
    if (role === 'ranged') return cls === 'firearms' ? 'Firearms' : 'Ranged';
    if (role === 'cavalry') return 'Cavalry';
    if (role === 'siege') return 'Siege';
    if (role === 'armor') return 'Armor';
    if (role === 'air_ai') return cls === 'drone' ? 'Drone' : cls === 'mech' ? 'Mech' : 'Air';
    if (role === 'naval') return 'Naval';
    if (cls === 'support') return 'Support';
    if (role === 'civilian' || cls === 'civilian') return 'Civilian';
    return cap(role || cls || 'Unit');
  }
  // At most three compact stat pairs from real unit/def values (base stats, as stored on the unit or its config).
  function unitStats(u, def) {
    const out = [];
    const eq = resolveEquippedUnitStats(u, def);
    const atk = eq.usesEquipment ? eq.attack : Number(u?.attack ?? def?.attack);
    if (!(atk > 0)) return out;
    const dtype = eq.usesEquipment && !eq.armed ? 'Unarmed' : cap(getUnitDamageType(def) || '');
    out.push(['Attack', fmtStat(atk) + (dtype ? ' ' + dtype : '')]);
    const arm = eq.usesEquipment ? eq.armor : Number(u?.armor ?? def?.armor);
    if (Number.isFinite(arm)) out.push(['Armor', fmtStat(arm)]);
    const rng = eq.usesEquipment ? eq.range : Number(u?.range ?? def?.range);
    if (Number.isFinite(rng) && rng > 0) out.push(['Range', fmtStat(rng)]);
    return out.slice(0, 3);
  }
  function unitEquipChips(u, def) {
    if (!u?.equipment) return [];
    const eq = resolveEquippedUnitStats(u, def);
    const chips = [];
    if (def?.role !== 'civilian') {
      chips.push(eq.weapon
        ? { slot: 'Wpn', label: eq.weapon.name, tone: 'ok', title: 'Weapon: ' + eq.weapon.name }
        : { slot: 'Wpn', label: 'Unarmed', tone: 'warn', title: 'Walks to Armory/Barracks once a weapon is manufactured' });
    }
    if (def?.id === 'villager') {
      chips.push(eq.tool
        ? { slot: 'Tool', label: eq.tool.name, tone: 'ok', title: 'Tool: ' + eq.tool.name }
        : { slot: 'Tool', label: 'Hands', tone: 'muted' });
      chips.push(eq.basket
        ? { slot: 'Basket', label: eq.basket.name, tone: 'ok', title: 'Basket: ' + eq.basket.name }
        : { slot: 'Basket', label: 'None', tone: 'muted' });
    }
    chips.push(eq.clothes
      ? { slot: 'Cloth', label: eq.clothes.name, tone: 'ok', title: 'Clothes: ' + eq.clothes.name }
      : { slot: 'Cloth', label: 'None', tone: 'muted' });
    if (def?.role !== 'civilian') {
      chips.push(eq.armorItem
        ? { slot: 'Arm', label: eq.armorItem.name, tone: 'ok', title: 'Armor: ' + eq.armorItem.name }
        : { slot: 'Arm', label: 'None', tone: 'muted' });
    }
    return chips;
  }
  function unitCarryText(u, def) {
    const capAmt = Number(u?.carryCap ?? def?.carryCap ?? u?.carryCapacity) || 0;
    const amt = Math.max(0, Math.round(Number(u?.carryAmt) || 0));
    if (!(capAmt > 0) && !(amt > 0)) return '';
    if (amt > 0) return carryLabel(u.carryType) + ' ' + amt + '/' + (capAmt || 10);
    return u?.typeId === 'villager' ? 'Basket empty' : 'Cargo empty';
  }
  function groupCarry(units) {
    const byType = new Map();
    let hasCapacity = false;
    for (let i = 0; i < units.length; i++) {
      const x = units[i], d = UNT.get(x.typeId);
      if ((Number(x.carryCap ?? d?.carryCap ?? x.carryCapacity) || 0) > 0) hasCapacity = true;
      const amt = Math.round(Number(x.carryAmt) || 0);
      if (amt > 0) {
        const k = String(x.carryType || 'resources').toLowerCase();
        byType.set(k, (byType.get(k) || 0) + amt);
      }
    }
    if (byType.size) return [...byType.entries()].map(([k, a]) => carryLabel(k) + ' ' + a).join(', ');
    if (!hasCapacity) return '';
    return units.every((x) => x.typeId === 'villager') ? 'Basket empty' : 'Cargo empty';
  }
  function groupRoleLabel(units) {
    const parts = tally(units, (x) => unitRoleLabel(x, UNT.get(x.typeId)));
    const shown = parts.slice(0, 2).map(([label, n]) => (n > 1 ? label + ' ×' + n : label));
    return shown.join(', ') + (parts.length > 2 ? ' +' + (parts.length - 2) : '');
  }
  function inspectorModel() {
    const game = getGame?.(); const state = game?.state; const sel = getRts?.()?.getSelection?.();
    if (!state || !sel) return null;
    if (sel.selectedAnimalId != null) return decorateAnimalInspectorModel(state, wildlifeInspectorModel(state, sel), 1);
    const ids = new Set(sel.selectedUnitIds || sel.unitIds || []);
    const units = ids.size && Array.isArray(state.civUnits) ? state.civUnits.filter((u) => u && ids.has(u.id) && u.action !== 'dead') : [];
    if (units.length) {
      const u = units[0], def = UNT.get(u.typeId);
      const nm = def?.name || cap(u.typeId || 'unit');
      const hp = units.reduce((a, x) => { const xd = UNT.get(x.typeId); return a + Math.max(0, Math.round(Number(x.hp ?? x.maxHp ?? xd?.hp) || 0)); }, 0);
      const mx = units.reduce((a, x) => a + (Number(x.maxHp ?? UNT.get(x.typeId)?.hp) || 0), 0);
      const hasGatherer = units.some(isGatherer);
      const hasCombat = units.some(isCombatUnit);
      const allVillagers = units.every((x) => x.typeId === 'villager');
      const group = units.length > 1;
      const combat = group ? '' : unitCombatLine(u, def);
      const aura = group ? '' : unitAuraLine(u, def);
      const oldCarry = Number(u.carryAmt) > 0 ? cap(u.carryType || 'Resources') + ' ' + Math.round(u.carryAmt) + '/' + (Number(u.carryCap ?? u.carryCapacity) || 10) : 'Basket empty';
      // Named model fields for the DOM: real unit/hp/role/stats/task/carry (+ group portrait tiles).
      const carryText = group ? groupCarry(units) : unitCarryText(u, def);
      const carry = carryText || aura; // last line: carried resources, else support aura detail
      const stats = group ? [] : unitStats(u, def);
      const roleLabel = group ? groupRoleLabel(units) : unitRoleLabel(u, def);
      const task = group ? groupTasks(units) : unitTask(u);
      let groupInfo = null;
      if (group) {
        const typeMap = new Map();
        for (const x of units) {
          let row = typeMap.get(x.typeId);
          if (!row) {
            row = { typeId: x.typeId, name: UNT.get(x.typeId)?.name || cap(x.typeId), count: 0, sampleId: x.id };
            typeMap.set(x.typeId, row);
          }
          row.count++;
        }
        const types = [...typeMap.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
        groupInfo = {
          count: units.length,
          types,
          composition: types.map((g) => [g.name, g.count]),
          roles: tally(units, (x) => unitRoleLabel(x, UNT.get(x.typeId))),
          tasks: tally(units, unitTask),
          hp, maxHp: mx,
        };
      }
      const equipChips = group ? [] : unitEquipChips(u, def);
      const anyNeedsGear = units.some((x) => x.equipment && (!x.equipment.weapon || !x.equipment.clothes || (x.role !== 'civilian' && !x.equipment.armor)));
      return { kind: 'unit', title: group ? 'SELECTED ' + units.length + ' UNITS' : 'SELECTED UNIT', name: group ? groupName(units) : nm,
        l1: mx ? hp + '/' + mx + ' HP' : '', l2: group ? groupTasks(units) : ['Task: ' + unitTask(u), combat].filter(Boolean).join(' · '), l3: !group && allVillagers ? oldCarry : aura,
        taskProgress: !group && u.action === 'tame' ? tameProgressPct(u, (state.civGame || []).find((x) => x && x.id === u.tameAnimalId)) : null,
        hp, maxHp: mx, portraitUnit: u, roleLabel, stats, equipChips, task, carry, aura, group: groupInfo,
        ids: units.map((x) => x.id),
        // Mixed box selections show ALL actions from ALL selected unit types; only capable units perform each action.
        canBuild: hasGatherer,
        acts: [['move', 'Move'],
          ...(hasGatherer ? [['gather', 'Gather'], ['build', 'Build'], ['farm', 'Farm']] : []),
          ...(hasCombat ? [['attack', 'Attack-move']] : []),
          ...(anyNeedsGear ? [['equip', 'Equip']] : []),
          ['stop', 'Stop'], ['deselect', 'Deselect']] };
    }
    const b = sel.selectedBuildingId != null && Array.isArray(state.civBuildings) ? state.civBuildings.find((x) => x && x.id === sel.selectedBuildingId) : null;
    if (b) return buildingPanelModel(state, b, utilEra);
    const tt = sel.selectedTreeTile;
    const grove = tt ? getTreeGrove(state, tt.tx, tt.ty) : null;
    if (grove) {
      return { kind: 'tree', title: 'SELECTED RESOURCE', name: grove.stage === 0 ? 'Felled Tree Stump' : 'Woodland Grove', tx: grove.tx, ty: grove.ty,
        l1: 'Wood ' + Math.ceil(grove.amount) + ' / ' + grove.maxAmount, l2: countGatherers(state, (u) => u.treeTileX === grove.tx && u.treeTileY === grove.ty) + ' gatherers', l3: '',
        acts: [['send', 'Send Villager'], ['camp:lumber_camp', 'Construct Camp'], ['deselect', 'Deselect']] };
    }
    const node = sel.selectedResourceId != null && Array.isArray(state.civResources) ? state.civResources.find((r) => r && r.id === sel.selectedResourceId && !(Number(r.amount) <= 0)) : null;
    if (node) {
      const key = String(node.type || node.resourceType || 'food');
      const unit = cap(key === 'berry' || key === 'berries' ? 'food' : key);
      const full = Number(node.maxAmount ?? node.max ?? node.capacity);
      return { kind: 'resource', title: 'SELECTED RESOURCE', name: node.kind === 'bundle' ? unit + ' Basket' : RES_NAMES[key] || cap(key), rid: node.id, tx: node.x, ty: node.y,
        l1: unit + ' ' + Math.ceil(node.amount) + (full > 0 ? ' / ' + full : ''),
        l2: countGatherers(state, (u) => u.targetResourceId === node.id || u.resourceId === node.id || u.gatherTargetId === node.id) + ' gatherers', l3: '',
        acts: [['send', 'Send Villager'], ['camp:storage_pit', 'Construct Camp'], ['deselect', 'Deselect']] };
    }
    return null;
  }
  function countGatherers(state, fn) {
    return (state.civUnits || []).filter((u) => u && u.action !== 'dead' && fn(u)).length;
  }
  function nearestVillager(state, x, y) {
    let best = null, bd = Infinity;
    for (const u of state.civUnits || []) {
      if (!u || u.factionId !== viewerFactionId() || u.typeId !== 'villager' || u.action === 'dead') continue;
      const d = Math.hypot(u.x - x, u.y - y) + (u.action === 'idle' ? 0 : 1000);
      if (d < bd) { bd = d; best = u; }
    }
    return best;
  }
  // ---- Touch-first selection / placement strip (W14c) ----
  const dogBanner = h('button', 'shud-dog-alert', '', el);
  dogBanner.type = 'button';
  dogBanner.hidden = true;
  dogBanner.setAttribute('role', 'alert');
  let dogAlertUntil = 0;
  const lastDogAlertByGame = new WeakMap();
  dogBanner.addEventListener('click', () => { dogAlertUntil = 0; dogBanner.hidden = true; });

  // Neither the Steward nor a gatherer can work with full stores, and an idle villager does not say why.
  const storeBanner = h('button', 'shud-dog-alert shud-store-full', 'Stores full: build a Storage Pit', el);
  storeBanner.type = 'button';
  storeBanner.hidden = true;
  storeBanner.addEventListener('click', () => document.body.classList.add('shud-catalog'));
  function updateStoreBanner() {
    const state = getGame?.()?.state;
    let full = false;
    if (state?.history10k?.enabled && (state.civUnits || []).some((u) => u.factionId === viewerFactionId() && u.typeId === 'villager' && u.action === 'idle')) {
      const room = getStorageRoom(state, 1);
      full = ['wood', 'food', 'stone'].every((k) => !(room[k] > 0));
    }
    storeBanner.hidden = !full || !dogBanner.hidden;
  }

  const tameMenuEl = h('div', 'shud-tame-menu', null, el);
  tameMenuEl.hidden = true;
  tameMenuEl.setAttribute('role', 'dialog');
  tameMenuEl.setAttribute('aria-label', 'Animal actions');
  let lastTameMenuKey = '';
  // The tap that opens the menu is followed by its own synthetic click, however late (a slow frame). Only a press
  // that began inside the open menu may act on it; a keyboard click has detail 0.
  let tamePressed = false;
  tameMenuEl.addEventListener('pointerdown', () => { tamePressed = true; });
  tameMenuEl.addEventListener('click', (e) => {
    if (e.detail !== 0 && !tamePressed) return;
    const btn = e.target.closest('button[data-tame-act]');
    if (!btn) return;
    const rts = getRts?.();
    const game = getGame?.();
    const menu = rts?.getSelection?.()?.animalOrderMenu;
    const act = btn.dataset.tameAct;
    if (!menu || !game) { rts?.clearAnimalOrderMenu?.(); return; }
    if (act === 'cancel') {
      rts?.clearAnimalOrderMenu?.();
      return;
    }
    if (act === 'inspect') {
      rts?.selectAnimal?.(menu.animalId);
      rts?.clearAnimalOrderMenu?.();
      return;
    }
    if (act === 'hunt') {
      game.civOrder?.(menu.villagerIds, { type: 'hunt', deerId: menu.animalId, queue: menu.queue });
      rts?.clearAnimalOrderMenu?.();
      setHint('Hunting ' + cap(menu.species) + '.');
      return;
    }
    if (act === 'tame') {
      const r = game.civTameAnimal?.(menu.villagerIds, menu.animalId);
      if (r && r.ok === false) {
        setHint(livestockReasonMessage(r));
      } else {
        const label = LIVESTOCK[menu.kind]?.name || cap(menu.species);
        setHint('Sending villager to tame ' + label + '.');
        rts?.clearAnimalOrderMenu?.();
      }
    }
  });

  const selbar = h('div', 'shud-selbar', null, el);
  const selNote = h('div', 'shud-selnote', null, selbar); // hint line sits above the button row, never displaces it
  const selRow = h('div', 'shud-selrow', null, selbar);
  const btnSelect = h('button', 'shud-selbtn shud-sel-toggle', 'Box select', selRow); btnSelect.type = 'button'; btnSelect.dataset.sel = 'select-mode';
  btnSelect.title = 'Box select: drag one finger (or mouse) over units. Tap again to return to pan.';
  const btnIdle = h('button', 'shud-selbtn shud-sel-idle', 'Idle Villagers', selRow); btnIdle.type = 'button'; btnIdle.dataset.sel = 'idle-villagers';
  const selHint = h('span', 'shud-selhint', '', selNote);
  const selToolBar = h('span', 'shud-seltool', null, selNote); selToolBar.hidden = true;
  const btnToolDone = h('button', 'shud-selbtn shud-sel-tool-done', 'Done', selToolBar); btnToolDone.type = 'button'; btnToolDone.dataset.sel = 'tool-done';
  btnToolDone.title = 'Finish drawing (segments already placed are kept)';
  const btnToolCancel = h('button', 'shud-selbtn shud-sel-tool-cancel', 'Cancel', selToolBar); btnToolCancel.type = 'button'; btnToolCancel.dataset.sel = 'tool-cancel';
  btnToolCancel.title = 'Stop drawing and drop the unfinished start point';
  selHint.setAttribute('role', 'status');
  const count = h('span', 'shud-unit-count', '', selRow);
  count.setAttribute('role', 'status');
  const btnRotate = h('button', 'shud-selbtn', 'Rotate', selRow); btnRotate.type = 'button'; btnRotate.dataset.sel = 'rotate-place'; btnRotate.title = 'Rotate gate (R)';
  const btnConfirm = h('button', 'shud-selbtn shud-sel-confirm', 'Confirm', selRow); btnConfirm.type = 'button'; btnConfirm.dataset.sel = 'confirm-place';
  const btnCancel = h('button', 'shud-selbtn shud-sel-cancel', 'Cancel', selRow); btnCancel.type = 'button'; btnCancel.dataset.sel = 'cancel-place';
  const btnFarmDone = h('button', 'shud-selbtn shud-sel-confirm', 'Done', selRow); btnFarmDone.type = 'button'; btnFarmDone.dataset.sel = 'farm-done'; btnFarmDone.hidden = true;
  const planButton = (id, text, title) => { const b = h('button', 'shud-selbtn', text, selRow); b.type = 'button'; b.dataset.sel = id; b.title = title; b.hidden = true; return b; };
  const btnPlanBuild = planButton('plan-build', 'Build', 'Build the drawn wall (Enter)');
  btnPlanBuild.classList.add('shud-sel-confirm');
  const btnPlanUndo = planButton('plan-undo', 'Undo', 'Remove the last line (Backspace)');
  const btnPlanCancel = planButton('plan-cancel', 'Cancel', 'Remove all lines; press again to put the tool away (Esc)');
  /** Buttons of the wall tool: nothing is built before Build is pressed. */
  function runPlan(a, tool) {
    if (a === 'plan-undo') tool.undo();
    else if (a === 'plan-cancel') { if (tool.plan().tiles.length) tool.clear(); else onLeaveTool?.(); }
    else {
      const res = tool.build();
      if (res.ok) { onLeaveTool?.(); setHint('Building ' + res.count + (res.count > 1 ? ' wall segments.' : ' wall segment.')); } else setHint(res.error + '.');
    }
    updateSelbar();
  }
  function planHint(p) {
    if (p.drawing) return 'Lift your finger to keep this line. Touch with a second finger to drop it.';
    if (!p.tiles.length) return 'Draw the wall on the map. Nothing is built until you press Build.';
    if (!p.free) return 'No free ground on this line.';
    return p.missing ? 'Yellow segments need ' + p.missing + ' more wood.' : 'Draw more lines, or press Build.';
  }
  let hintUntil = 0, hintText = '';
  function setHint(t) { hintText = t || ''; hintUntil = Date.now() + 4000; updateSelbar(); }
  const LEAVES_TOOL = new Set(['select-mode', 'idle-villagers', 'tool-done', 'tool-cancel']);
  function leaveTool() { if (getTool?.()) onLeaveTool?.(); }
  // While one finger is on the map the browser sends no click for a second one, so buttons answer to it directly.
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || e.isPrimary) return;
    const b = e.target.closest?.('button');
    if (b && !b.disabled) { e.preventDefault(); b.click(); }
  });
  selbar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); const rts = getRts?.(); if (!b || !rts) return;
    const a = b.dataset.sel;
    if (a.startsWith('plan-')) { const tool = getTool?.(); if (tool?.plan) runPlan(a, tool); return; }
    if (LEAVES_TOOL.has(a)) leaveTool();
    if (a === 'tool-done') { setHint('Drawing finished. Placed segments kept.'); updateSelbar(); return; }
    if (a === 'tool-cancel') { setHint('Drawing cancelled.'); updateSelbar(); return; }
    if (a === 'select-mode') { rts.setTouchSelectMode?.(!rts.touchSelectMode); setHint(''); }
    else if (a === 'idle-villagers') { const u = rts.focusNextIdleVillager?.(); setHint(u ? '' : 'No idle villagers.'); }
    else if (a === 'rotate-place') { rts.rotatePendingBuild?.(); }
    else if (a === 'confirm-place') { const r = rts.confirmPlacement?.(); if (r && r.ok === false) setHint('Cannot build: ' + String(r.reason || 'tap the map to position it').replace(/_/g, ' ')); }
    else if (a === 'cancel-place') { rts.cancel?.(); rts.setTouchSelectMode?.(false); setHint(''); }
    else if (a === 'farm-done') { rts.armFarm?.(false); setHint(''); }
    updateSelbar();
  });
  function updateSelbar() {
    const rts = getRts?.(); const state = getGame?.()?.state; const sel = rts?.getSelection?.();
    if (!sel || !state) { selbar.hidden = true; return; }
    selbar.hidden = false;
    const ids = new Set(sel.selectedUnitIds || []);
    const us = ids.size ? (state.civUnits || []).filter((u) => u && ids.has(u.id) && u.action !== 'dead') : [];
    const place = sel.pendingBuildTypeId ? rts.getPlacement?.() : null;
    // The path tool already supplies Undo / Done and a placement hint.
    const tool = getTool?.() || null;
    mobile.target(!!(tool || sel.pendingBuildTypeId || sel.touchSelectMode || sel.moveArmed || sel.gatherArmed || sel.attackMoveArmed || sel.rallyArmed || sel.farmArmed));
    if (tool?.id === 'footpath') { selbar.hidden = true; return; }
    const plan = tool?.id === 'palisade_wall' ? tool.plan() : null;
    btnToolDone.hidden = btnToolCancel.hidden = selToolBar.hidden = !tool || !!plan;
    let hint = Date.now() < hintUntil ? hintText : '';
    if (tool && !hint) hint = (tool.label || 'Line tool') + ' is on: tap or drag to lay it. Done/Cancel, or Box select, Move, Attack-move or Stop, leaves it.';
    if (plan && Date.now() >= hintUntil) hint = planHint(plan);
    else if (sel.pendingBuildTypeId) hint = 'Tap the map to position the building, then Confirm.';
    if (place) hint = place.placed ? (place.ok ? 'Tap the ghost again or Confirm to build ' + place.name + '.' : 'Cannot build here: ' + String(place.reason).replace(/_/g, ' ') + '. Tap another spot.') : 'Tap the map to position ' + place.name + '.';
    else if (sel.moveArmed) hint = 'Move • Choose a destination.';
    else if (sel.gatherArmed) hint = 'Gather • Choose a tree or resource.';
    else if (sel.farmArmed) {
      if (sel.lastFarmFeedback?.message && Date.now() - (sel.lastFarmFeedback.at || 0) < 4000) {
        hint = sel.lastFarmFeedback.message;
      } else {
        const cc = (state.civBuildings || []).find((b) => b && b.factionId === viewerFactionId() && (b.typeId === 'civic_center' || b.typeId === 'town_center') && b.hp > 0);
        const openCount = cc ? allowedFarmTilesNear(state, cc.x + 1, cc.y + 1, 6, 1).length : 0;
        hint = openCount ? 'Farm: tap cleared land (' + openCount + ' open nearby). Press Done to exit.' : 'Farm: no cleared land near camp. Clear trees first.';
      }
    }
    else if (sel.rallyArmed) hint = 'Tap ground to move or a resource to gather.';
    else if (sel.touchSelectMode) hint = 'Box select • Drag over units or tap to add/remove.';
    else if (sel.attackMoveArmed) hint = 'Attack-move • Choose a destination for soldiers.';
    setText(selHint, hint);
    btnSelect.classList.toggle('is-on', !!sel.touchSelectMode); btnSelect.setAttribute('aria-pressed', sel.touchSelectMode ? 'true' : 'false');
    count.hidden = !us.length;
    setText(count, us.length ? us.length + ' selected' : '');
    btnFarmDone.hidden = !sel.farmArmed;
    const armed = { move: sel.moveArmed, gather: sel.gatherArmed, attack: sel.attackMoveArmed, rally: sel.rallyArmed, farm: sel.farmArmed };
    const farmLockedNow = !!state.history10k?.enabled && !hasAgricultureTech(state, 1);
    for (const fb of el.querySelectorAll('[data-act="farm"]')) {
      fb.classList.toggle('is-locked', farmLockedNow);
      fb.dataset.lock = farmLockedNow ? 'tech' : '';
      fb.title = farmLockedNow ? techLockMessage(AGRICULTURE_TECH_ID) : 'Cultivate cleared land into farmland';
      fb.classList.toggle('is-active', !!sel.farmArmed);
    }
    for (const b of grid.querySelectorAll('.shud-order-btn')) {
      if (Object.hasOwn(armed, b.dataset.act)) b.setAttribute('aria-pressed', String(!!armed[b.dataset.act]));
    }
    btnRotate.hidden = sel.pendingBuildTypeId !== 'palisade_gate';
    btnConfirm.hidden = !place?.placed;
    btnCancel.hidden = !(sel.pendingBuildTypeId || sel.touchSelectMode || Object.values(armed).some(Boolean));
    btnIdle.hidden = !btnCancel.hidden;
    btnSelect.hidden = !!sel.pendingBuildTypeId || !!plan;
    if (plan) btnIdle.hidden = btnCancel.hidden = true;
    btnPlanBuild.hidden = btnPlanUndo.hidden = btnPlanCancel.hidden = !plan;
    if (plan) {
      btnPlanBuild.disabled = !plan.count || plan.drawing;
      btnPlanUndo.disabled = !plan.runs && !plan.drawing;
      setText(btnPlanBuild, plan.count ? 'Build ' + plan.count + (plan.missing ? ' of ' + plan.free : '') + ' (' + plan.wood + ' wood)' : 'Build');
    }
    btnConfirm.disabled = !(place && place.ok);
    const idleN = (state.civUnits || []).filter((u) => u && u.factionId === viewerFactionId() && u.typeId === 'villager' && u.action === 'idle').length;
    setText(btnIdle, 'Idle Villagers' + (idleN ? ' (' + idleN + ')' : ''));
  }
  let inspModel = null;
  function runInspectorAction(act) {
    const m = inspModel, game = getGame?.(), rts = getRts?.();
    if (!m || !act) return;
    try {
      if (onInspectorAction?.(act, m) === true) return;
      const state = game?.state;
      leaveTool();
      if (act === 'deselect') { rts?.clearSelection?.(); setHint(''); }
      else if (act === 'stop' && m.ids) { const n = rts?.issueStopOrder ? (rts.issueStopOrder() ? 1 : 0) : game?.civOrder?.(m.ids, { type: 'stop' }); setHint(n ? 'Stopped.' : 'Nothing to stop.'); }
      else if (act === 'move') { rts?.armMove?.(!rts.moveArmed); setHint(''); }
      else if (act === 'attack') { rts?.setAttackMoveArmed?.(!rts.attackMoveArmed); setHint(''); }
      else if (act === 'gather') { rts?.armGather?.(!rts.gatherArmed); setHint(''); }
      else if (act === 'rally') { rts?.armRally?.(!rts.rallyArmed); setHint(''); }
      else if (act === 'farm') {
        if (rts?.armFarm) {
          const r = rts.armFarm(!rts.farmArmed);
          if (r && r.ok === false && r.reason === 'tech_locked') setHint(r.message || techLockMessage(AGRICULTURE_TECH_ID));
          else if (rts.farmArmed) setHint('Farm: tap cleared land near camp to cultivate.');
          else setHint('');
        } else if (state?.history10k?.enabled && !hasAgricultureTech(state, 1)) {
          setHint(techLockMessage(AGRICULTURE_TECH_ID));
        }
      }
      else if (act === 'help_build' && m.bid != null) {
        const bb = (state?.civBuildings || []).find((x) => x && x.id === m.bid);
        const v = bb && nearestVillager(state, bb.x, bb.y);
        if (v) { game.civOrder([v.id], { type: 'build', buildingId: bb.id }); setHint('A villager is heading to build it.'); }
      }
      else if (act === 'mud_hut' || act === 'lumber_camp') onBuildAction?.({ actionType: 'civBuilding', targetId: act });
      else if (act.startsWith('camp:')) onBuildAction?.({ actionType: 'civBuilding', targetId: act.slice(5) });
      else if (act === 'build') mobile.toggleBuild();
      else if (act === 'construct') onCommand?.('build');
      else if (act === 'research') onCommand?.('tech');
      else if (act === 'home') onCommand?.('home');
      else if (act === 'equip' && m.ids) {
        const n = game?.civEquipUnits?.(m.ids) || 0;
        setHint(n ? 'Sending ' + n + (n > 1 ? ' units' : ' unit') + ' to Armory for gear.' : 'No compatible gear in Armory yet — manufacture Weapons/Clothes first.');
      }
      else if (act.startsWith('craft:') && m.id != null) {
        const itemId = act.slice(6);
        const r = game?.civCraftGear?.(m.id, itemId, 1);
        const iName = CIV_WEAPON_BY_ID[itemId]?.name || cap(itemId);
        setHint(r && r.ok === false ? 'Cannot craft: ' + String(r.reason || 'failed').replace(/_/g, ' ') : 'Queued ' + iName + ' in Armory.');
      }
      else if (act === 'craft_cancel_last' && m.id != null) {
        const r = game?.civCancelCraft?.(m.id);
        setHint(r && r.ok === false ? 'Nothing to cancel.' : 'Cancelled ' + (CIV_WEAPON_BY_ID[r.removed]?.name || cap(r.removed || 'craft')) + '.');
      }
      else if (act.startsWith('craft_cancel:') && m.id != null) {
        const itemId = act.slice('craft_cancel:'.length);
        const r = game?.civCancelCraft?.(m.id, itemId);
        setHint(r && r.ok === false ? 'Nothing queued to cancel.' : 'Cancelled ' + (CIV_WEAPON_BY_ID[itemId]?.name || cap(itemId)) + '.');
      }
      else if (act === 'craft_clear' && m.id != null) {
        const r = game?.civClearCraftQueue?.(m.id);
        setHint(r && r.removed > 0 ? 'Cleared ' + r.removed + ' queued craft' + (r.removed > 1 ? 's' : '') + '.' : 'Craft queue already empty.');
      }
      else if (act === 'tame_animal' && m.kind === 'animal' && m.id != null) {
        const v = nearestVillager(state, m.portraitAnimal?.x || 0, m.portraitAnimal?.y || 0);
        if (!v) { setHint('No villager available.'); }
        else {
          const r = game?.civTameAnimal?.([v.id], m.id);
          if (r && r.ok === false) setHint(livestockReasonMessage(r));
          else setHint('Sending villager to tame ' + m.name + '.');
        }
      }
      else if (act.startsWith('breed:') && m.id != null) {
        const kind = act.slice(6);
        const r = game?.civBreedLivestock?.(m.id, kind);
        if (r && r.ok === false) setHint(livestockReasonMessage({ ...r, forBreed: true }));
        else setHint('Breeding ' + (LIVESTOCK[kind]?.name || cap(kind)) + '.');
      }
      else if (act.startsWith('breed_cancel:') && m.id != null) {
        const idx = Number(act.slice(13));
        const r = game?.civCancelBreed?.(m.id, Number.isFinite(idx) ? idx : -1);
        setHint(r && r.ok === false ? livestockReasonMessage(r) : 'Cancelled ' + (LIVESTOCK[r?.entry?.kind]?.name || 'breeding') + '.');
      }
      else if (act.startsWith('train_cancel:') && m.id != null) {
        const idx = Number(act.slice(13));
        const r = game?.civCancelTrain?.(m.id, Number.isFinite(idx) ? idx : -1);
        const uName = UNT.get(r?.entry?.typeId)?.name || cap(r?.entry?.typeId || 'unit');
        setHint(r && r.ok === false ? livestockReasonMessage(r) : 'Cancelled ' + uName + '.');
      }
      else if (act.startsWith('train:') && m.id != null) {
        const r = game?.civTrain?.(m.id, act.slice(6));
        if (r && r.ok === false) {
          if (r.reason === 'no_villager_recruit') {
            setHint('No villager available — recruit a Villager from a Mud Hut first.');
          } else if (r.reason === 'missing_livestock' || r.reason === 'tech_locked') {
            setHint(livestockReasonMessage(r));
          } else {
            setHint('Cannot train: ' + String(r.reason || 'failed').replace(/_/g, ' '));
          }
        } else {
          setHint(r?.recruitUnitId != null ? 'Sending a villager to Barracks to train as ' + cap(act.slice(6)) + '.' : 'Training ' + cap(act.slice(6)) + '.');
        }
      }
      else if (act === 'villagers') {
        const ids = (state?.civUnits || []).filter((u) => u && u.factionId === viewerFactionId() && u.typeId === 'villager' && u.action !== 'dead').map((u) => u.id);
        if (ids.length) rts?.selectUnits?.(ids);
      } else if (act === 'send') {
        const v = nearestVillager(state, m.tx, m.ty);
        if (v) game.civOrder([v.id], m.kind === 'tree' ? { type: 'gather', treeTileX: m.tx, treeTileY: m.ty } : { type: 'gather', resourceId: m.rid });
      }
    } catch (err) { console.warn('[shud] inspector action failed', act, err); }

  }
  /** Next to the tapped point, never under it: right or left of the finger, else (narrow screens) below or above. */
  function placeBesideFinger(box, x, y) {
    const vw = window.innerWidth, vh = window.innerHeight, w = box.offsetWidth || 224, hi = box.offsetHeight || 260;
    const gap = 40, within = (v, lo, max) => Math.max(lo, Math.min(max, v));
    let left = x + gap, top = within(y - hi / 2, 66, vh - hi - 8);
    if (left + w > vw - 8) left = x - gap - w;
    if (left < 8) {
      left = within(x - w / 2, 8, vw - w - 8);
      top = y + gap + hi <= vh - 8 ? y + gap : within(y - gap - hi, 8, vh - hi - 8);
    }
    box.style.left = Math.round(left) + 'px';
    box.style.top = Math.round(top) + 'px';
  }
  /**
   * The full building list ("Buildings"): each card gets the picture of the present age, choosing one closes the list
   * so that the ghost and Confirm are free, and a close button stays at its top.
   */
  function updateCatalogue(eraIndex) {
    const list = document.querySelector('.civ-cmd-build');
    if (!list) return;
    if (!list.dataset.catalogue) {
      list.dataset.catalogue = 'on';
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'shud-cat-close';
      close.textContent = '✕';
      close.setAttribute('aria-label', 'Close buildings');
      close.title = 'Close buildings';
      close.addEventListener('click', () => document.body.classList.remove('shud-catalog'));
      list.prepend(close);
      list.addEventListener('click', (e) => { if (e.target.closest('button[data-building-id]')) document.body.classList.remove('shud-catalog'); });
    }
    if (!document.body.classList.contains('shud-catalog')) return;
    for (const card of list.querySelectorAll('button[data-building-id]')) {
      const id = card.dataset.buildingId, src = getPaintedBuilding(id, eraIndex)?.src || palisadeIcon(id);
      let img = card.querySelector('img.shud-cat-pic');
      if (!src) { img?.remove(); card.classList.remove('has-picture'); continue; }
      if (!img) { img = document.createElement('img'); img.className = 'shud-cat-pic'; img.alt = ''; card.prepend(img); }
      if (img.getAttribute('src') !== src) img.setAttribute('src', src);
      card.classList.add('has-picture');
    }
  }
  function updateTameMenu() {
    const menu = getRts?.()?.getSelection?.()?.animalOrderMenu || null;
    if (!menu) {
      tameMenuEl.hidden = true;
      lastTameMenuKey = '';
      tamePressed = false;
      return;
    }
    const key = [menu.animalId, menu.species, menu.canTame, menu.lockReason, menu.techId, Math.round(menu.screenX), Math.round(menu.screenY)].join('|');
    if (key !== lastTameMenuKey) {
      lastTameMenuKey = key;
      tamePressed = false;
      tameMenuEl.textContent = '';
      const def = LIVESTOCK[menu.kind];
      const name = def ? def.name : cap(menu.species);
      const head = h('div', 'shud-tame-head', null, tameMenuEl);
      const src = animalPortraitSrc(menu.kind || menu.species, 32);
      if (src) {
        const img = document.createElement('img');
        img.src = src;
        img.alt = '';
        img.className = 'shud-tame-img';
        head.append(img);
      }
      h('strong', null, 'Wild ' + cap(menu.species), head);
      const tameBtn = h('button', 'shud-tame-btn' + (menu.canTame ? ' is-primary' : ' is-locked'),
        menu.canTame ? 'Tame ' + name : 'Tame: ' + techLockMessage(menu.techId),
        tameMenuEl);
      tameBtn.type = 'button';
      tameBtn.dataset.tameAct = 'tame';
      tameBtn.dataset.locked = menu.canTame ? 'false' : 'true';
      if (menu.canHunt) {
        const huntBtn = h('button', 'shud-tame-btn', 'Hunt ' + cap(menu.species), tameMenuEl);
        huntBtn.type = 'button';
        huntBtn.dataset.tameAct = 'hunt';
      }
      const inspBtn = h('button', 'shud-tame-btn', 'Inspect', tameMenuEl);
      inspBtn.type = 'button';
      inspBtn.dataset.tameAct = 'inspect';
      const cancelBtn = h('button', 'shud-tame-btn shud-tame-cancel', 'Cancel', tameMenuEl);
      cancelBtn.type = 'button';
      cancelBtn.dataset.tameAct = 'cancel';

      tameMenuEl.hidden = false; // measured below
      placeBesideFinger(tameMenuEl, menu.screenX || 200, menu.screenY || 200);
    }
    tameMenuEl.hidden = false;
  }
  function updateInspector() {
    let m = null;
    try { m = inspectorModel(); } catch { m = null; }
    inspModel = m;
    inspInfo.hidden = !m;
    overview.classList.toggle('is-inspecting', !!m);
    el.classList.toggle('is-inspecting', !!m); // widens the command panel (CSS)
    if (!m) { delete overview.dataset.kind; return; }
    updateProfile(m, utilEra);
    overview.dataset.kind = m.kind;
    if (m.kind !== 'building') {
      setText(inspTitle, m.title); setText(inspName, m.name);
      setText(inspL1, m.l1); setText(inspL2, m.l2); setText(inspL3, m.l3);
    }
  }

  // Bottom-left
  const bl = h('div', 'shud-bottom-left', null, el); bl.id = 'shud-bottom-left';
  const slot = h('div', 'shud-minimap-slot', null, bl); slot.id = 'shud-minimap-slot';
  const minimapFrame = h('div', 'shud-minimap-frame', null, slot);
  const minimapBezel = document.createElementNS(SVG_NS, 'svg');
  minimapBezel.setAttribute('class', 'shud-minimap-bezel');
  minimapBezel.setAttribute('viewBox', '0 0 220 121');
  minimapBezel.setAttribute('aria-hidden', 'true');
  minimapBezel.innerHTML = minimapBezelMarkup('wood');
  minimapFrame.append(minimapBezel);
  const radar = h('div', 'shud-radar', null, bl);
  const radarHead = h('div', 'shud-panel-title', 'MAP LAYERS ', radar);
  const lensTag = h('span', 'shud-lens-tag', '[ACTIVE LENS]', radarHead);
  const lensBox = h('div', 'shud-lenses', null, radar);
  const idleEl = h('div', 'shud-idle', '', radar);

  // Orders
  const ord = h('div', 'shud-orders', null, el); ord.id = 'shud-orders'; ord.hidden = true;
  h('div', 'shud-panel-title', 'VEHICLE ORDERS', ord);
  const vTitle = h('div', 'shud-v-title', '', ord);
  const vSub = h('div', 'shud-v-sub', '', ord);
  const cargoRow = h('div', 'shud-cargo', null, ord);
  const cargoBar = h('div', 'shud-cargo-bar', null, cargoRow);
  cargoBar.setAttribute('role', 'progressbar');
  cargoBar.setAttribute('aria-valuemin', '0'); cargoBar.setAttribute('aria-valuemax', '100');
  const cargoFill = h('i', 'shud-cargo-fill', null, cargoBar);
  const cargoPctEl = h('span', 'shud-cargo-pct', '', cargoRow);
  const cargoTxt = h('span', 'shud-cargo-txt', '', cargoRow);
  const profitEl = h('span', 'shud-profit', '', cargoRow);
  const stepsEl = h('ol', 'shud-steps', null, ord);
  const actBox = h('div', 'shud-actions', null, ord);
  const actBtns = ACTIONS.map(([id, label, key, icon]) => {
    const b = h('button', 'shud-btn', null, actBox);
    b.type = 'button'; b.dataset.action = id;
    h('span', 'shud-ico', icon, b); h('span', null, label, b);
    b._key = key;
    return b;
  });
  actBox.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && !b.disabled && onOrderAction) onOrderAction(b.dataset.action, currentOrderId);
  });
  let currentOrderId = null;

  // Build grid
  const grid = h('div', 'shud-build-grid', null, el); grid.id = 'shud-build-grid';
  const updateBuilding = createBuildingPanel(inspInfo, grid);
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.act) {
      if (b.dataset.lock === 'tech' && b.dataset.techReq) {
        document.dispatchEvent(new CustomEvent('campaign-open-tech', { detail: { techId: b.dataset.techReq } }));
        return;
      }
      if (b.classList.contains('is-locked')) {
        if (b.title) setHint(el.classList.contains('is-mobile') && b.dataset.reason ? b.dataset.reason : b.title);
        return;
      }
      runInspectorAction(b.dataset.act);
      return;
    }
    if (b.dataset.lock === 'tech') {
      const techId = BLD.get(b._item?.targetId)?.techReq;
      if (techId) document.dispatchEvent(new CustomEvent('campaign-open-tech', { detail: { techId } }));
      return;
    }
    if (b.classList.contains('is-locked') || !onBuildAction) return;
    const it = b._item; if (it) onBuildAction(it);
  });
  lensBox.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && onToggleLens) onToggleLens(b.dataset.id);
  });

  const mobile = createMobileHud(el, { overview, grid, selbar, orders: ord,
    clock: clockEl, speed, topRight: right, controls, bottomLeft: bl,
    clearSelection: () => getRts?.()?.clearSelection?.() });
  const originalParent = minimapWrap?.parentNode;
  const originalNext = minimapWrap?.nextSibling;
  let visible = null;
  function setVisible(value) {
    if (visible === value) return;
    visible = value;
    document.body.classList.toggle('shud-active', value);
    el.hidden = !value;
    if (!minimapWrap) return;
    if (value) minimapFrame.insertBefore(minimapWrap, minimapBezel);
    else if (slot.contains(minimapWrap)) originalParent.insertBefore(minimapWrap, originalNext);
  }
  (container || document.body).appendChild(el);

  let theme = 'wood', resKey = '', livestockKey = '', lensKey = '', stepKey = '', gridKey = '', utilEra = null;
  const gridBtns = [];

  function update(s, { year, speed: rate } = {}) {
    if (!s) return;
    const era = s.era || {};
    const t = THEMES.includes(era.hudTheme) ? era.hudTheme : 'wood';
    if (t !== theme) {
      el.classList.remove('shud-theme-' + theme);
      el.classList.add('shud-theme-' + t);
      theme = t;
      if (era.id) el.dataset.era = era.id;
      minimapBezel.innerHTML = minimapBezelMarkup(t);
    }
    setText(eraEl, era.name + '  ·  ' + formatEraYear(year, era.index));
    eraEl.title = era.subtitle || era.name;

    const tb = s.topBar || {};
    const res = tb.resources || [];
    const rk = res.map((r) => r.key).join('|');
    if (rk !== resKey) {
      resKey = rk; resBox.textContent = '';
      res.forEach((r) => metric(resBox, r.icon, r.label));
    }
    res.forEach((r,i) => setText(resBox.children[i].lastChild, r.formatted));
    const { fleet: f, population: p, military: m } = tb;
    setText(fleetEl, f.active + '/' + f.cap);
    setText(incomeEl, tb.income.formatted);
    incomeEl.parentElement.hidden = Boolean(getGame?.()?.state?.history10k?.enabled); // the campaign has no money
    setText(popEl, p.current + '/' + p.cap);
    setText(milEl, m.current + '/' + m.cap);
    setText(pause, rate ? 'Ⅱ' : '▶');
    pause.classList.toggle('is-paused', !rate);
    setText(speed, (rate || 0) + '×');
    setText(date, Number.isFinite(year) ? formatEraYear(year, era.index) + '  ·  ' + era.name : era.name);
    setText(summary, (p.current - m.current) + ' civilians  ·  ' + m.current + ' military');
    const curGame = getGame?.();
    const pFac = (curGame?.state?.civFactions || []).find((x) => x && x.id === 1);
    const gateInfo = ageGateStatus(curGame?.state, pFac);
    ageGateEl.hidden = !gateInfo;
    if (gateInfo) {
      setText(ageGateEl, gateInfo.text);
      eraEl.title = (era.subtitle || era.name) + ' · ' + gateInfo.text;
    }
    const visKinds = visibleLivestockKinds(pFac);
    livestockBox.hidden = !visKinds.length;
    if (visKinds.length) {
      const lKey = visKinds.join('|');
      if (lKey !== livestockKey) {
        livestockKey = lKey;
        livestockBox.textContent = '';
        for (const k of visKinds) {
          const pill = h('div', 'shud-pill shud-livestock-pill shud-ls-' + k, null, livestockBox);
          pill.dataset.livestock = k;
          const src = animalPortraitSrc(k, 24);
          if (src) {
            const img = document.createElement('img');
            img.alt = '';
            img.src = src;
            img.className = 'shud-ls-ico';
            pill.append(img);
          }
          h('span', null, LIVESTOCK[k].name, pill);
          h('b', null, '0', pill);
        }
      }
      visKinds.forEach((k, i) => {
        const pill = livestockBox.children[i];
        if (!pill) return;
        const cnt = livestockCount(pFac, k);
        setText(pill.lastChild, cnt);
        pill.title = LIVESTOCK[k].name + ': ' + cnt;
      });
    } else if (livestockKey) {
      livestockKey = '';
      livestockBox.textContent = '';
    }
    const alert = pFac?.dogAlert;
    if (curGame && alert && alert.tick != null && alert.species) {
      const key = String(alert.tick) + ':' + String(alert.species);
      if (lastDogAlertByGame.get(curGame) !== key) {
        lastDogAlertByGame.set(curGame, key);
        const msg = dogAlertMessage(alert.species);
        setText(dogBanner, msg);
        dogBanner.hidden = false;
        dogAlertUntil = Date.now() + 5000;
        setHint(msg);
      }
    }
    if (!dogBanner.hidden && Date.now() >= dogAlertUntil) {
      dogBanner.hidden = true;
    }
    const cmds = pFac?.commanders;
    const bn = pFac?.armory?.bottlenecks?.[0];
    setText(hint, bn ? 'Armory: ' + bn : (era.index === 0 ? 'Manufacture Weapons & Clothes for troops.' : era.subtitle));
    for (const [role, ui] of Object.entries(cmdBtns)) {
      const mVal = cmds?.[role]?.mode || COMMANDER_MODES[role][0];
      setText(ui.val, cap(mVal));
      ui.btn.classList.toggle('is-active', mVal !== 'manual');
    }
    const art = era.index > 3 ? null : era.index === 3 ? 'medieval' : era.index >= 1 ? 'bronze' : 'stone';
    const capitalSrcPre = art ? getPaintedBuildingSrc('civic_center', era.index) : null;
    capital.hidden = !capitalSrcPre;
    emblem.hidden = !!capitalSrcPre;
    if (!art && emblem.dataset.era !== era.id) {
      emblem.dataset.era = era.id; emblem.textContent = '';
      emblem.setAttribute('aria-label', String(era.name ?? 'Era') + ' emblem');
      emblem.append(hudIcon(EMBLEMS[era.index] || 'city', era.index));
      h('span', 'shud-emblem-num', era.roman ?? '', emblem);
    }
    if (capitalSrcPre && capital.dataset.art !== String(era.index)) {
      capital.dataset.art = String(era.index);
      capital.src = capitalSrcPre;
    }
    setText(clockEl, tb.clock);
    if (clockEl.dataset.phase !== (tb.phase || '')) {
      clockEl.dataset.phase = tb.phase || '';
      clockEl.title = tb.phase ? 'Local time · ' + tb.phase : 'Elapsed time';
    }

    const eraIdx = Number(era.index);
    if (eraIdx !== utilEra) {
      utilEra = eraIdx;
      for (const [btn, key] of utilIcons) {
        const old = btn.querySelector(':scope > svg.hud-icon');
        if (old) old.replaceWith(hudIcon(key, eraIdx));
      }
    }

    const lenses = s.radar?.lenses || [];
    const lk = eraIdx + '|' + lenses.map((l) => l.id + l.label).join('|');
    if (lk !== lensKey) {
      lensKey = lk; lensBox.textContent = '';
      lenses.forEach((l) => {
        const b = h('button', 'shud-lens', null, lensBox); b.type = 'button'; b.dataset.id = l.id; b.title = l.label; b.setAttribute('aria-label', l.label);
        b.append(hudIcon(l.icon, eraIdx)); h('span', null, l.label, b);
      });
    }
    const activeLabels = [];
    lenses.forEach((l, i) => {
      const b = lensBox.children[i]; if (!b) return;
      b.classList.toggle('is-active', !!l.active);
      b.setAttribute('aria-pressed', l.active ? 'true' : 'false');
      if (l.color) b.style.setProperty('--lens', l.color);
      if (l.active) activeLabels.push(l.label);
    });
    const tagText = !activeLabels.length ? ''
      : activeLabels.length === 1 ? '[' + String(activeLabels[0]).toUpperCase() + ']'
      : '[' + activeLabels.length + ' LENSES ACTIVE]';
    setText(lensTag, tagText);
    lensTag.title = activeLabels.length ? 'Active: ' + activeLabels.join(', ') : 'Toggle a lens below to show routes on the map';
    setText(idleEl, s.radar?.idleVehicles ? 'Idle vehicles: ' + s.radar.idleVehicles : '');

    const o = s.orders;
    ord.hidden = !o;
    overview.hidden = !!o;
    if (o) { inspModel = null; el.classList.remove('is-inspecting'); } else updateInspector();
    if (o) {
      currentOrderId = o.id;
      setText(vTitle, o.title); setText(vSub, [o.subtitle, o.speedText].filter(Boolean).join(' · '));
      const pct = Math.max(0, Math.min(100, Number(o.cargoPct) || 0));
      cargoFill.style.width = pct + '%';
      cargoBar.setAttribute('aria-valuenow', String(Math.round(pct)));
      cargoBar.setAttribute('aria-label', 'Cargo load ' + Math.round(pct) + '%' + (o.cargoText ? ': ' + o.cargoText : ''));
      cargoBar.classList.toggle('is-empty', pct <= 0);
      setText(cargoPctEl, Math.round(pct) + '%');
      setText(cargoTxt, o.cargoText); setText(profitEl, o.profitText);
      const sk = (o.steps || []).map((x) => x.index + x.label + x.state).join('|');
      if (sk !== stepKey) {
        stepKey = sk; stepsEl.textContent = '';
        (o.steps || []).forEach((st) => {
          const li = h('li', 'shud-step is-' + String(st.state).replace(/[^a-z-]/gi, ''), null, stepsEl);
          h('span', 'shud-step-mark', st.state === 'done' ? '✓' : String(st.index + 1), li);
          h('span', 'shud-step-label', st.label, li);
          if (st.state === 'next') h('span', 'shud-step-tag', '[Next]', li);
          else if (st.state === 'scheduled') h('span', 'shud-step-tag', '[Scheduled]', li);
        });
      }
      actBtns.forEach((b) => { b.disabled = !o.actions?.[b._key]; });
    }

    el.classList.toggle('has-building', inspModel?.kind === 'building');
    updateBuilding(inspModel, getRts?.()?.rallyArmed);
    updateTameMenu();
    updateStoreBanner();
    updateCatalogue(era.index);
    updateSelbar();
    mobile.inspect(inspModel, o);
    if (inspModel?.kind === 'building') {
      gridKey = '';
      return;
    }
    // Unit/resource commands, then what the selected unit can build.
    const acts = inspModel ? inspModel.acts : [];
    const showBuild = !inspModel || !!inspModel.canBuild;
    const items = showBuild ? (s.buildGrid || []) : [];
    const iconOf = (x) => (x.icon === 'road' && roadSurfaceForButton(x) === 'dirt' ? 'trail' : x.icon);
    const gk = era.id + ':' + acts.map((a) => a[0]).join('|') + '#' + items.map((x) => x.id + x.label + iconOf(x)).join('|');
    if (gk !== gridKey) {
      gridKey = gk; grid.textContent = ''; gridBtns.length = 0; grid.scrollTop = 0;
      const orderActs = acts.filter(([id]) => !id.startsWith('train:'));
      if (orderActs.length) {
        const strip = h('div', 'shud-cmd-strip', null, grid);
        const ACT_TILE = { move: 0, gather: 1, attack: 11, stop: 2, deselect: 3, rally: 4, research: 5, help_build: 6, villagers: 7, send: 0, tame_animal: 4, farm: 1 };
        for (const [id, label] of orderActs) {
          const b = h('button', 'shud-order-btn', null, strip); b.type = 'button';
          b.dataset.act = id;
          const farmLocked = id === 'farm' && getGame?.()?.state?.history10k?.enabled && !hasAgricultureTech(getGame?.()?.state, 1);
          if (farmLocked) { b.classList.add('is-locked'); b.dataset.lock = 'tech'; }
          b.title = farmLocked ? techLockMessage(AGRICULTURE_TECH_ID) : (({ stop: 'Stop current orders and keep units selected', deselect: 'Deselect without stopping orders', attack: 'Attack-move with soldiers only', gather: 'Gather with villagers only', build: 'Build structures with selected villager', farm: 'Cultivate cleared land into farmland' })[id] || label);
          b.setAttribute('aria-label', b.title);
          b.dataset.holdLabel = label;
          const ic = h('i', 'shud-pix-ico', null, b);
          ic.style.setProperty('--ot', String(ACT_TILE[id] ?? 0));
          h('span', 'ui-name', label, b);
        }
      }
      if (items.length) {
        const bStrip = h('div', 'shud-build-strip', null, grid);
        // The ten tiles are only the common buildings. This one opens the whole list and keeps the selected builders.
        if (items.some((it) => it.actionType === 'civBuilding')) {
          const all = h('button', 'shud-build shud-build-all', null, bStrip); all.type = 'button';
          all.title = 'All buildings';
          h('i', 'shud-village', null, all);
          h('span', 'shud-build-label', 'All buildings', all);
          all.addEventListener('click', (e) => { e.stopPropagation(); document.body.classList.toggle('shud-catalog'); });
        }
        items.forEach((it) => {
          const b = h('button', 'shud-build', null, bStrip); b.type = 'button';
          b.append(hudIcon(iconOf(it))); b.title = it.label; h('span', 'shud-build-label', it.label, b);
          h('span', 'shud-build-lock', '', b).hidden = true;
          gridBtns.push(b);
        });
      }
    }
    items.forEach((it, i) => {
      const b = gridBtns[i]; if (!b) return;
      // Handcrafted pixel-art sprites for buildings and Stone Age / factory tools (no ugly SVGs).
      if (b.firstChild.tagName !== 'IMG') {
        const TOOL_SPRITES = {
          road: 'assets/sprites/hud/stone_road.png',
          roadDepot: 'assets/sprites/hud/stone_cart_depot.png',
          truckStop: 'assets/sprites/hud/stone_trading_post.png',
          demolish: 'assets/sprites/hud/stone_demolish.png',
          factory: 'assets/sprites/hud/factory.png',
        };
        const sprite = it.actionType === 'civBuilding' ? getPaintedBuilding(it.targetId, era.index) : null;
        const src = sprite?.src || palisadeIcon(it.targetId) || TOOL_SPRITES[it.targetId] || (String(it.id || '').includes('factory') ? TOOL_SPRITES.factory : null);
        if (src) {
          const img = document.createElement('img');
          img.alt = '';
          img.src = src;
          b.firstChild.replaceWith(img);
        }
      }
      b._item = it;
      const locked = !it.unlocked && !it.cancelable;
      b.classList.toggle('is-locked', locked);

      const lock = b.lastChild;
      const why = String(it.lockHint || '');
      const kind = !locked ? '' : /era/i.test(why) ? 'ERA' : /tech/i.test(why) ? 'TECH' : /short/i.test(why) ? 'NEED' : 'LOCK';
      lock.hidden = !locked;
      if (lock.textContent !== kind) lock.textContent = kind;
      b.dataset.lock = kind.toLowerCase();
      b.setAttribute('aria-disabled', locked && kind !== 'TECH' ? 'true' : 'false');
      b.title = it.tooltip || it.label;
      b.setAttribute('aria-label', it.label + (locked && why ? ' (locked: ' + why + ')' : '') + (it.costText ? ' — ' + it.costText : ''));
      b.classList.toggle('is-active', !!it.active);
    });
  }

  return {
    el, update,
    setVisible,
    refreshSelection: updateSelbar,
    back: mobile.back,
    destroy() { mobile.destroy(); setVisible(false); el.remove(); },
  };
}
