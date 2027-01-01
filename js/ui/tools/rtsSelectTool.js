/**
 * Pure UI controller for Civilization + RTS marquee/click unit selection,
 * control groups (Ctrl+1..9 / 1..9), double-click type selection, RTS hotkeys
 * ('.' idle villager, 'A' attack-move, 'S' stop), formations & stances,
 * friendly building selection + rally points, building placement, and
 * right-click contextual orders.
 *
 * Named exports only; never writes simulation state, only calls `game.civ*` methods.
 * Selection lives here and is published with `game.civSetSelection`.
 */

import { playAnimalTapSfx, playBuildingSelectSfx, playCivSfx } from '../../audio/civSfx.js';
import { getDiplomacyState } from '../../simulation/civ/ai/civDiplomacy.js';
import { isUnitStealthedTo } from '../../simulation/civ/combat/civNaval.js';
import { getTreeGrove } from '../../simulation/civ/economy/civTrees.js';
import { CIV_BUILDINGS } from '../../config/civ/civUnits.js';
import { isHuntable } from '../../config/civ/wildlife.js';
import { livestockKindForSpecies } from '../../config/civ/livestock.js';
import { canTameAnimal } from '../../simulation/civ/economy/civLivestock.js';
import { hasAgricultureTech, techLockMessage, livestockReasonMessage, AGRICULTURE_TECH_ID } from '../hud/livestockUi.js';
import { applicableUnitIds } from './transport/groupOrders.js';
import { gateFootprint } from '../../config/civ/palisade.js';
import { canRallyBuilding, gatherActionForResource, inferGateOrientation } from '../../simulation/civ/units/civUnits.js';
import { campaignBuildCost } from '../../simulation/civ/progression/techGates.js';

import { siteAtTile, siteOrderPayload, selectedBuilderIds, readSites, workerOrderOpts } from './city/siteOrders.js';
import { campaignActive } from '../../simulation/industry/campaignIndustries.js';
import { getUnitHpBarLayout, estimateBuildingRoofHeight } from '../../renderer/civ/civMarkers.js';
import { flightLift, isFlyer } from '../../renderer/civ/airAndWater.js';
import { viewerFactionId } from '../../renderer/civ/viewerFaction.js';

function pickAnimalAtPoint(state, renderer, p, tile, accept, touchPad = false) {
  const list = state?.civGame;
  const cam = renderer?.camera;
  if (!Array.isArray(list) || !p) return null;
  const zoom = cam?.zoom || 1;
  const hx = touchPad ? 32 * zoom : 20 * zoom;
  const hyDown = touchPad ? 14 * zoom : 6 * zoom;
  const hyUp = touchPad ? 46 * zoom : 30 * zoom;
  const tileR = touchPad ? 1.25 : 0.8;
  let best = null, bestD = Infinity;
  for (const a of list) {
    if (!accept(a)) continue;
    const wp = renderer?.tileCenterScreen?.(a.x, a.y);
    const sp = wp && cam?.worldToScreen?.(wp.x, wp.y);
    let d;
    if (sp) {
      const dx = p.x - sp.x, dy = p.y - sp.y;
      if (Math.abs(dx) > hx || dy > hyDown || dy < -hyUp) continue; // sprite box above the feet
      d = dx * dx + dy * dy;
    } else {
      d = tile ? Math.hypot(a.x - tile.x, a.y - tile.y) : Infinity;
      if (d > tileR) continue;
    }
    if (d < bestD) { bestD = d; best = a; }
  }
  return best;
}

/** Any living animal whose drawn body is under canvas point `p`, or null (left-click inspection). */
export function animalAtPoint(state, renderer, p, tile = null, touchPad = false) {
  return pickAnimalAtPoint(state, renderer, p, tile, (a) => !!a && a.state !== 'dead' && a.hp > 0, touchPad);
}

/** Living huntable animal whose drawn body is under canvas point `p`, or null (right-click hunt). */
export function huntableAtPoint(state, renderer, p, tile = null) {
  return pickAnimalAtPoint(state, renderer, p, tile, isHuntable);
}

/** Living wild tameable animal (wolf, dog, ox, horse) under canvas point `p`, or null. */
export function tameableAtPoint(state, renderer, p, tile = null, touchPad = false) {
  return pickAnimalAtPoint(
    state,
    renderer,
    p,
    tile,
    (a) => !!a && a.state !== 'dead' && a.hp > 0 && a.ownerFactionId == null && !!livestockKindForSpecies(a.species),
    touchPad,
  );
}

export const SELECTABLE_PRODUCTION_BUILDINGS = Object.freeze([
  'civic_center',
  'barracks',
  'chariot_stable',
  'archery_range',
  'siege_workshop',
  'monastery',
  'castle',
  'gunsmith_armory',
  'market',
  'siege_tank_factory',
  'drone_hangar',
  'shipyard',
  'military_airfield',
  'missile_silo',
  'gatehouse',
  'singularity_core_site',
]);

export const RTS_FORMATIONS = Object.freeze(['line', 'wedge', 'box', 'scattered']);
export const RTS_STANCES = Object.freeze(['aggressive', 'defensive', 'stand_ground', 'passive', 'violent']);

const PRODUCTION_BUILDING_SET = new Set(SELECTABLE_PRODUCTION_BUILDINGS);
const FORMATION_SET = new Set(RTS_FORMATIONS);
const STANCE_SET = new Set(RTS_STANCES);

const MARQUEE_DRAG_THRESHOLD_PX = 6;
const UNIT_CLICK_SCREEN_RADIUS_PX = 20;
// Body capsule: segment feet->head (head above feet from getUnitHpBarLayout, which mirrors
// the ~26.6px*zoom*roleHeight render in civWorldLayer). Radius scales with zoom, clamped so
// taps far from any figure still deliberately miss at low zoom.
const UNIT_CAPSULE_RADIUS_MIN_PX = 12;
const UNIT_CAPSULE_RADIUS_MAX_PX = 28;
const UNIT_CLICK_TILE_RADIUS = 1.25;
const DOUBLE_CLICK_MS = 360;
const DOUBLE_CLICK_TYPE_RADIUS = 18;
const RESOURCE_ORDER_RADIUS = 1.85;
const PRECISE_RESOURCE_RADIUS = 0.8; // includes half-tile farm centres but not an adjacent tile
const ENEMY_UNIT_ORDER_RADIUS = 1.65;
const BUILDING_ORDER_PAD = 1.1;

/**
 * Project a world tile coordinate `(tx, ty)` into canvas-local screen pixels.
 * @param {any} renderer
 * @param {number} tx
 * @param {number} ty
 * @returns {{ x: number, y: number } | null}
 */
function projectTileToScreen(renderer, tx, ty) {
  if (!renderer || !Number.isFinite(tx) || !Number.isFinite(ty)) return null;
  if (typeof renderer.tileCenterScreen === 'function' && renderer.camera && typeof renderer.camera.worldToScreen === 'function') {
    const world = renderer.tileCenterScreen(tx, ty);
    if (world && Number.isFinite(world.x) && Number.isFinite(world.y)) {
      return renderer.camera.worldToScreen(world.x, world.y);
    }
  }
  if (typeof renderer.worldToScreen === 'function') {
    return renderer.worldToScreen(tx, ty);
  }
  return null;
}

/**
 * Pick the map tile under canvas-local screen coordinates `(sx, sy)`.
 * @param {any} renderer
 * @param {number} sx
 * @param {number} sy
 * @returns {{ x: number, y: number } | null}
 */
function pickMapTile(renderer, sx, sy) {
  if (!renderer || typeof renderer.pickTile !== 'function') return null;
  const t = renderer.pickTile(sx, sy);
  if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.y)) return null;
  return { x: t.x, y: t.y };
}

/**
 * Check whether tile `(tx, ty)` lies within a building footprint (plus optional padding).
 * @param {any} b
 * @param {number} tx
 * @param {number} ty
 * @param {number} [pad=0.35]
 * @returns {boolean}
 */
function tileHitsBuilding(b, tx, ty, pad = 0.35) {
  if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return false;
  const w = Number.isFinite(b.w) && b.w > 0 ? b.w : 2;
  const h = Number.isFinite(b.h) && b.h > 0 ? b.h : 2;
  return (
    tx >= b.x - pad &&
    tx <= b.x + w - 1 + pad &&
    ty >= b.y - pad &&
    ty <= b.y + h - 1 + pad
  );
}

/**
 * Distance from tile `(tx, ty)` to the center of a building.
 * @param {any} b
 * @param {number} tx
 * @param {number} ty
 * @returns {number}
 */
function distToBuildingCenter(b, tx, ty) {
  const w = Number.isFinite(b.w) && b.w > 0 ? b.w : 2;
  const h = Number.isFinite(b.h) && b.h > 0 ? b.h : 2;
  return Math.hypot(b.x + (w - 1) * 0.5 - tx, b.y + (h - 1) * 0.5 - ty);
}

/**
 * Center the renderer camera on a map tile `(x, y)`.
 * @param {any} game
 * @param {any} renderer
 * @param {number} x
 * @param {number} y
 */
function focusCameraOnTile(game, renderer, x, y) {
  if (!renderer?.camera || typeof renderer.camera.centerOn !== 'function') return;
  const rx = Math.round(x);
  const ry = Math.round(y);
  let h = 0;
  if (game && typeof game.inBounds === 'function' && game.inBounds(rx, ry) && typeof game.tile === 'function') {
    const tile = game.tile(rx, ry);
    if (tile && Number.isFinite(tile.height)) h = tile.height;
  }
  renderer.camera.centerOn(x, y, h);
}

/**
 * Return true if the keyboard event originated from a text input or editable element.
 * @param {any} target
 * @returns {boolean}
 */
function isEditableEl(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

/**
 * Create the Civ+RTS selection, control-group, formation/stance, rally-point,
 * building placement, and contextual right-click order controller.
 *
 * @param {{
 *   game: any,
 *   renderer: any,
 *   playerFactionId?: number,
 *   onSelectionChange?: (snapshot: {
 *     selectedUnitIds: number[],
 *     selectedBuildingId: number | null,
 *     pendingBuildTypeId: string | null,
 *     attackMoveArmed: boolean,
 *     moveArmed: boolean, gatherArmed: boolean, rallyArmed: boolean, touchSelectMode: boolean,
 *     activeFormation: 'line'|'wedge'|'box'|'scattered',
 *     marquee: { x0: number, y0: number, x1: number, y1: number } | null
 *   }) => void,
 * }} opts
 */
export function createRtsSelectController({ game, renderer, onSelectionChange, playerFactionId: fixedFactionId } = {}) {
  let playerFactionId = fixedFactionId ?? viewerFactionId(); // read again in setGame
  let currentGame = game || null;
  /** @type {number[]} */
  let selectedUnitIds = [];
  /** @type {number | null} */
  let selectedBuildingId = null;
  /** @type {{ tx: number, ty: number } | null} */
  let selectedTreeTile = null;
  /** Selected resource node (berry bush, stone, ore...) id, inspected in the HUD. */
  let selectedResourceId = null;
  /** Selected living wild animal id (state.civGame), inspected in the HUD. */
  let selectedAnimalId = null;
  /** Pending Tame / Hunt / Inspect popover when right-clicking or tapping a wild wolf/horse/ox with villagers. */
  let animalOrderMenu = null;
  let lastFarmFeedback = null;
  /** @type {string | null} */
  let hoveredTreeKey = null;
  /** @type {string | null} */
  let pendingBuildTypeId = null;
  /** @type {'move'|'attack'|'gather'|'rally'|null} */
  let targetMode = null;
  /** W14c: touch Select mode - one-finger drag box-selects instead of panning. */
  let touchSelectMode = false;
  /** W14c: top-left tile of the placement ghost (touch: set by the first tap, confirmed by the second / Confirm). */
  let pendingAnchor = null;
  /** W14c: last hovered tile (mouse) used to position the ghost before any click. */
  let hoverTile = null;
  /** Short-lived ground and work order animations. */
  const moveMarkers = [];
  const pushOrderMarker = (x, y, action = 'move') => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    moveMarkers.push({ x, y, action, t0: now, duration: 950 });
    if (moveMarkers.length > 8) moveMarkers.shift();
  };
  const confirmWork = (x, y, action, sfxKind = null) => {
    pushOrderMarker(x, y, action);
    const kind = sfxKind || action;
    // A nearby worker's ambient strike must not suppress the player's tap.
    playCivSfx(kind, { x, y, minIntervalMs: 0 });
  };
  const getMoveMarkers = () => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (let i = moveMarkers.length - 1; i >= 0; i--) {
      if (now - moveMarkers[i].t0 > moveMarkers[i].duration) moveMarkers.splice(i, 1);
    }
    return moveMarkers;
  };
  /** Manual orientation override ('x'|'y'|null=auto) for palisade_gate placement. */
  let pendingOrientation = null;
  /** @type {'line'|'wedge'|'box'|'scattered'} */
  let activeFormation = 'line';
  /** @type {{ x0: number, y0: number, x1: number, y1: number } | null} */
  let marquee = null;
  let dragging = false;
  let dragMoved = false;
  let idleCycleIndex = 0;

  /** Control groups 1..9 -> array of unit IDs. @type {Map<number, number[]>} */
  const controlGroups = new Map();

  /** Last single-unit click timestamp for double-click type selection. */
  let lastUnitClick = { unitId: null, typeId: null, atMs: 0 };

  const getState = () => currentGame?.state || null;

  const isActive = () => Boolean(getState()?.settings?.civRtsMode);

  const getSelection = () => ({
    selectedUnitIds: selectedUnitIds.slice(),
    selectedBuildingId,
    selectedTreeTile: selectedTreeTile ? { ...selectedTreeTile } : null,
    selectedResourceId,
    selectedAnimalId,
    animalOrderMenu: animalOrderMenu ? { ...animalOrderMenu, villagerIds: animalOrderMenu.villagerIds.slice() } : null,
    pendingBuildTypeId,
    pendingOrientation,
    attackMoveArmed: targetMode === 'attack',
    gatherArmed: targetMode === 'gather',
    moveArmed: targetMode === 'move',
    rallyArmed: targetMode === 'rally',
    farmArmed: targetMode === 'farm',
    lastFarmFeedback: lastFarmFeedback ? { ...lastFarmFeedback } : null,
    touchSelectMode,
    pendingAnchor: pendingAnchor ? { ...pendingAnchor } : null,
    activeFormation,
    marquee: marquee ? { ...marquee } : null,
  });

  const gateAxisAt = (t) => pendingOrientation || inferGateOrientation(getState(), t.x, t.y, playerFactionId);
  /** Top-left tile of the pending building when tile `t` is tapped; `cx, cy` is that tile, about which a gate turns. */
  const anchorAt = (t) => {
    const cx = Math.floor(t.x), cy = Math.floor(t.y), { w, h } = footprintOf(pendingBuildTypeId, { x: cx, y: cy });
    return { x: cx - Math.floor((w - 1) / 2), y: cy - Math.floor((h - 1) / 2), cx, cy };
  };
  const footprintOf = (typeId, tile = null) => {
    const def = CIV_BUILDINGS.find((b) => b && b.id === typeId);
    if (typeId === 'palisade_gate' && tile) return { def, ...gateFootprint(gateAxisAt(tile)) };
    return {
      def,
      w: Math.max(1, Math.floor(Number(def?.footprint?.w ?? def?.w) || 1)),
      h: Math.max(1, Math.floor(Number(def?.footprint?.h ?? def?.h) || 1)),
    };
  };

  /** Ghost footprint + validity for the pending placement (null when none). */
  const getPlacement = () => {
    if (!pendingBuildTypeId) return null;
    const st = getState();
    const map = st?.map;
    const blds = Array.isArray(st?.civBuildings) ? st.civBuildings : [];
    const at = pendingAnchor || hoverTile;
    if (!at) return null;
    const anchor = anchorAt({ x: at.cx, y: at.cy });
    const { def, w, h } = footprintOf(pendingBuildTypeId, { x: at.cx, y: at.cy });
    const tileOk = (x, y) => {
      let ok = Boolean(map) && x >= 0 && y >= 0 && x < map.width && y < map.height;
      if (ok && !def?.waterOnly && map.tiles?.[y * map.width + x]?.terrain === 'water') ok = false;
      if (ok) {
        for (let i = 0; i < blds.length; i++) {
          const b = blds[i];
          if (!b || (Number(b.hp) || 0) <= 0) continue;
          if (x >= b.x && x < b.x + Math.max(1, b.w | 0) && y >= b.y && y < b.y + Math.max(1, b.h | 0)) {
            if (pendingBuildTypeId === 'palisade_gate' && b.typeId === 'palisade_wall' && b.factionId === playerFactionId) continue;
            ok = false; break;
          }
        }
      }
      return ok;
    };
    const tiles = [];
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const x = anchor.x + dx, y = anchor.y + dy;
        tiles.push({ x, y, ok: tileOk(x, y) });
      }
    }
    const orientation = pendingBuildTypeId === 'palisade_gate' ? gateAxisAt({ x: at.cx, y: at.cy }) : null;
    const dry = currentGame?.civBuild?.(pendingBuildTypeId, anchor.x, anchor.y, { dryRun: true, orientation });
    const ok = Boolean(dry && dry.ok !== false) && tiles.every((t) => t.ok);
    return { typeId: pendingBuildTypeId, name: def?.name || pendingBuildTypeId, x: anchor.x, y: anchor.y, w, h, tiles, ok, reason: ok ? null : (dry?.reason || 'invalid_terrain'), placed: Boolean(pendingAnchor), cost: campaignBuildCost(st, st?.civFactions?.find((f) => f.id === playerFactionId), def) || null, orientation };
  };

  /** U3b: visible floating text at a tile (same event shape placePending already uses). */
  const pushNoWorkersFeedback = (at, text) => {
    if (!getState()) return;
    currentGame.civShowError(at.x, at.y, text);
    playCivSfx('select');
    notify();
  };

  /** Commit the ghost placement: spends resources, sends the SELECTED villagers (or nearest idle) to build. */
  const placePending = (at, keepPending = false) => {
    const anchor = pendingBuildTypeId && at ? anchorAt({ x: at.cx, y: at.cy }) : null;
    if (!anchor || !currentGame?.civBuild) return { ok: false, reason: 'nothing_pending' };
    syncOverlayAndUnits();
    const st0 = getState();
    const wopts = workerOrderOpts(st0, playerFactionId);
    const buildOpts = pendingBuildTypeId === 'palisade_gate'
      ? { ...wopts, orientation: gateAxisAt({ x: at.cx, y: at.cy }) }
      : wopts;
    const res = currentGame.civBuild(pendingBuildTypeId, anchor.x, anchor.y, buildOpts);
    if (res?.reason === 'no_builders') {
      // Campaign: one instruction, then drop the ghost so the player can select villagers and place again.
      pushNoWorkersFeedback(anchor, 'Select villagers first, then place');
      clearTarget();
      notify();
      return res;
    }
    if (res && res.ok !== false) {
      const bt = String(res.building?.typeId || '').toLowerCase();
      const buildSfx = /stone|quarry|castle|pyramids|colosseum|adobe|brick|mudbrick|wall/.test(bt) ? 'build_stone' : 'build';
      confirmWork(anchor.cx, anchor.cy, 'build', buildSfx);
      if (res.building?.id != null && selectedUnitIds.length === 0) selectedBuildingId = res.building.id;
      pendingAnchor = null;
      if (!keepPending) clearTarget();
      notify();
      return res;
    }
    if (getState()) {
      currentGame.civShowError(anchor.x, anchor.y, res?.reason ? 'Cannot build: ' + String(res.reason).replace(/_/g, ' ') : 'Cannot build here');
    }
    playCivSfx('select');
    notify();
    return res || { ok: false, reason: 'failed' };
  };

  const confirmPlacement = () => (pendingAnchor ? placePending(pendingAnchor) : { ok: false, reason: 'no_ghost' });
  const cancelGesture = () => {
    marquee = null;
    dragging = dragMoved = false;
    if (renderer?.overlay) renderer.overlay.rtsMarquee = null;
  };

  /** Toggle manual orientation ('x' <-> 'y') for palisade_gate placement. */
  const rotatePendingBuild = () => {
    if (pendingBuildTypeId !== 'palisade_gate') return null;
    const at = pendingAnchor || hoverTile;
    pendingOrientation = (at ? gateAxisAt({ x: at.cx, y: at.cy }) : 'x') === 'x' ? 'y' : 'x';
    notify();
    return pendingOrientation;
  };

  const clearTarget = () => {
    cancelGesture();
    targetMode = null;
    if (pendingBuildTypeId && renderer?.overlay) renderer.overlay.toolActive = false;
    pendingBuildTypeId = pendingAnchor = hoverTile = pendingOrientation = null;
  };
  const cancelPlacement = () => { if (pendingBuildTypeId) { clearTarget(); notify(); } };
  const arm = (mode, armed) => {
    syncOverlayAndUnits();
    if (armed) {
      const eligible = mode === 'rally' ? selectedBuildingId != null
        : applicableUnitIds(getState(), selectedUnitIds, mode, playerFactionId).length > 0;
      if (!eligible) return false;
      clearTarget();
      touchSelectMode = false;
      targetMode = mode;
    } else if (targetMode === mode) clearTarget();
    notify();
    return targetMode === mode;
  };
  const armMove = (armed = true) => arm('move', armed);
  const armGather = (armed = true) => arm('gather', armed);
  const armRally = (armed = true) => arm('rally', armed);
  const armFarm = (armed = true) => {
    syncOverlayAndUnits();
    if (armed) {
      const st = getState();
      if (st?.history10k?.enabled && !hasAgricultureTech(st, playerFactionId)) {
        const msg = techLockMessage(AGRICULTURE_TECH_ID);
        lastFarmFeedback = { ok: false, message: msg, at: Date.now() };
        notify();
        return { ok: false, reason: 'tech_locked', message: msg };
      }
      clearTarget();
      touchSelectMode = false;
      targetMode = 'farm';
      lastFarmFeedback = null;
    } else if (targetMode === 'farm') {
      clearTarget();
    }
    notify();
    return { ok: targetMode === 'farm', armed: targetMode === 'farm' };
  };
  const setAttackMoveArmed = (armed = true) => arm('attack', armed);
  const setTouchSelectMode = (on) => {
    if (on) clearTarget();
    else if (touchSelectMode) cancelGesture();
    touchSelectMode = Boolean(on);
    notify();
    return touchSelectMode;
  };
  const syncOverlayAndUnits = () => {
    const state = getState();
    const selSet = new Set(selectedUnitIds);

    if (state && Array.isArray(state.civUnits)) {
      const aliveSelected = [];
      for (let i = 0; i < state.civUnits.length; i++) {
        const u = state.civUnits[i];
        if (!u) continue;
        if (u.factionId === playerFactionId && u.action !== 'dead' && selSet.has(u.id)) aliveSelected.push(u.id);
      }
      selectedUnitIds = aliveSelected;
      currentGame.civSetSelection?.(aliveSelected, playerFactionId);
    }

    if (selectedBuildingId !== null && state && Array.isArray(state.civBuildings)) {
      const exists = state.civBuildings.some(
        (b) => b && b.id === selectedBuildingId && b.factionId === playerFactionId && (b.hp === undefined || b.hp > 0),
      );
      if (!exists) selectedBuildingId = null;
    }

    if (targetMode && (targetMode === 'rally' ? selectedBuildingId == null
      : targetMode === 'farm'
        ? (selectedBuildingId == null && !(state?.civUnits || []).some((u) => u && u.factionId === playerFactionId && u.typeId === 'villager' && u.action !== 'dead' && u.hp > 0))
        : !applicableUnitIds(state, selectedUnitIds, targetMode, playerFactionId).length)) clearTarget();

    if (selectedAnimalId !== null) {
      const animals = Array.isArray(state?.civGame) ? state.civGame : [];
      const exists = animals.some((a) => a && a.id === selectedAnimalId && a.state !== 'dead' && a.hp > 0);
      if (!exists) selectedAnimalId = null;
    }
    if (animalOrderMenu !== null) {
      const animals = Array.isArray(state?.civGame) ? state.civGame : [];
      const alive = animals.some((a) => a && a.id === animalOrderMenu.animalId && a.state !== 'dead' && a.hp > 0 && a.ownerFactionId == null);
      if (!alive || selectedUnitIds.length === 0) animalOrderMenu = null;
    }

    if (renderer && renderer.overlay) {
      // Ring visibility: rtsEntityMode/toolActive written at tool lifecycle (app.setTool,
      // setPendingBuild/cancel below) and refreshed here from controller state only.
      renderer.overlay.rtsEntityMode = isActive();
      renderer.overlay.rtsMarquee = marquee ? { ...marquee } : null;
      renderer.overlay.selectedBuildingId = selectedBuildingId;
      renderer.overlay.selectedTreeTile = selectedTreeTile ? { ...selectedTreeTile } : null;
      renderer.overlay.selectedAnimalId = selectedAnimalId;
    }
  };

  const setHoveredTree = (grove) => {
    const key = grove ? grove.key : null;
    if (key === hoveredTreeKey) return;
    hoveredTreeKey = key;
    if (renderer && renderer.overlay) {
      renderer.overlay.hoveredTreeTile = grove ? { tx: grove.tx, ty: grove.ty, key: grove.key } : null;
    }
    // renderer.dirty is the write-only redraw flag (see js/renderer/core/api.d.ts, js/main.js:285)
    if (renderer) renderer.dirty = true;
  };

  /** Grove under the pointer (clicked tile first, then 1-tile canopy tolerance toward screen-bottom tiles). */
  const treeAtPoint = (tile) => {
    const state = getState();
    if (!state || !tile) return null;
    const tx = Math.floor(tile.x), ty = Math.floor(tile.y);
    const direct = getTreeGrove(state, tx, ty);
    if (direct && direct.amount > 0) return direct; // depleted stump is not a live, selectable tree
    // Canopies rise up-screen from their trunk: a canopy click on screen tile (tx,ty) belongs to the trunk at (tx+1,ty+1),
    // which projects directly below it (sy = (tx+ty)*HALF_H grows by 2*HALF_H).
    const behind = getTreeGrove(state, tx + 1, ty + 1);
    return behind && behind.amount > 0 ? behind : null;
  };

  const selectTree = (tx, ty, opts = {}) => {
    const state = getState();
    const g = state ? getTreeGrove(state, Math.floor(tx), Math.floor(ty)) : null;
    if (!g) return null;
    selectedTreeTile = { tx: g.tx, ty: g.ty };
    selectedResourceId = null;
    selectedAnimalId = null;
    selectedUnitIds = [];
    selectedBuildingId = null;
    clearTarget();
    if (!opts.silent) playCivSfx('sel_tree');
    notify();
    return { ...selectedTreeTile };
  };

  /** Nearest live resource node (berry bush, stone, ore...) within tap range of a picked map tile. */
  const pickResourceNode = (state, tile, radius = 1.2) => {
    const res = Array.isArray(state?.civResources) ? state.civResources : [];
    let best = null;
    let bd = radius;
    for (let i = 0; i < res.length; i++) {
      const r = res[i];
      if (!r || (Number.isFinite(r.amount) && r.amount <= 0)) continue;
      const d = Math.hypot(r.x - tile.x, r.y - tile.y);
      if (d <= bd) { bd = d; best = r; }
    }
    return best;
  };

  const selectResource = (id, opts = {}) => {
    const state = getState();
    const r = (state?.civResources || []).find((q) => q && q.id === id);
    if (!r) return null;
    selectedResourceId = r.id;
    selectedUnitIds = [];
    selectedAnimalId = null;
    animalOrderMenu = null;
    selectedBuildingId = null;
    selectedTreeTile = null;
    clearTarget();
    if (!opts.silent) {
      const rt = String(r.type || '').toLowerCase();
      const sk = (rt === 'iron' || rt === 'gold' || rt === 'copper' || rt === 'tin' || rt === 'bronze' || rt === 'ore' || rt === 'coal')
        ? 'sel_metal'
        : (rt === 'stone' || rt === 'rock' || rt === 'flint' || rt === 'clay') ? 'sel_stone' : 'sel_fruit';
      playCivSfx(sk);
    }
    notify();
    return r.id;
  };

  const clearAnimalOrderMenu = () => { if (animalOrderMenu !== null) { animalOrderMenu = null; notify(); } };

  /** Select a living wild animal for HUD inspection; clears units/buildings/tree/resource. */
  const selectAnimal = (animalId, opts = {}) => {
    const state = getState();
    const list = Array.isArray(state?.civGame) ? state.civGame : [];
    const hit = list.find((a) => a && a.id === animalId && a.state !== 'dead' && a.hp > 0) || null;
    selectedAnimalId = hit ? hit.id : null;
    animalOrderMenu = null;
    if (selectedAnimalId !== null) {
      selectedUnitIds = [];
      selectedBuildingId = null;
      selectedTreeTile = null;
      selectedResourceId = null;
      clearTarget();
    }
    if (!opts.silent && hit) playAnimalTapSfx(hit.species, { x: hit.x, y: hit.y });
    notify();
    return selectedAnimalId;
  };

  const notify = () => {
    syncOverlayAndUnits();
    if (typeof onSelectionChange === 'function') {
      onSelectionChange(getSelection());
    }
  };

  const setGame = (nextGame) => {
    playerFactionId = fixedFactionId ?? viewerFactionId();
    currentGame = nextGame || null;
    selectedUnitIds = [];
    selectedBuildingId = null;
    selectedTreeTile = null;
    selectedResourceId = null;
    selectedAnimalId = null;
    setHoveredTree(null);
    clearTarget();
    touchSelectMode = false;
    idleCycleIndex = 0;
    controlGroups.clear();
    lastUnitClick = { unitId: null, typeId: null, atMs: 0 };
    notify();
  };

  const selectUnits = (ids, opts = {}) => {
    const state = getState();
    const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
    const wanted = new Set(Array.isArray(ids) ? ids : []);
    const valid = [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u && u.factionId === playerFactionId && u.action !== 'dead' && wanted.has(u.id)) {
        valid.push(u.id);
      }
    }
    clearTarget();
    selectedUnitIds = valid;
    if (valid.length > 0) { selectedResourceId = null; selectedBuildingId = null; selectedTreeTile = null; selectedAnimalId = null; }
    if (!opts.silent && valid.length > 0) playCivSfx('select');
    notify();
    return valid;
  };

  const selectBuilding = (buildingId, opts = {}) => {
    const state = getState();
    const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
    const hit = buildings.find(
      (b) => b && b.id === buildingId && b.factionId === playerFactionId && (b.hp === undefined || b.hp > 0),
    );
    selectedBuildingId = hit ? hit.id : null;
    if (selectedBuildingId !== null) {
      selectedUnitIds = [];
      selectedTreeTile = null;
      selectedResourceId = null;
      selectedAnimalId = null;
      clearTarget();
    }
    if (!opts.silent && hit) playBuildingSelectSfx(hit.typeId);
    notify();
    return selectedBuildingId;
  };

  const setPendingBuild = (typeId) => {
    clearTarget();
    if (typeId) touchSelectMode = false;
    pendingBuildTypeId = typeof typeId === 'string' && typeId.length > 0 ? typeId : null;
    pendingOrientation = null;
    if (renderer?.overlay) renderer.overlay.toolActive = Boolean(pendingBuildTypeId);
    notify();
  };

  const setFormation = (formation) => {
    if (!FORMATION_SET.has(formation)) return activeFormation;
    activeFormation = formation;
    playCivSfx('select');
    notify();
    return activeFormation;
  };

  const setSelectedStance = (stance) => {
    if (!STANCE_SET.has(stance)) return false;
    syncOverlayAndUnits();
    if (selectedUnitIds.length === 0) return false;
    if (typeof currentGame?.civSetStance === 'function') {
      currentGame.civSetStance(selectedUnitIds.slice(), stance);
    }
    playCivSfx('select');
    notify();
    return true;
  };

  const saveControlGroup = (groupNum) => {
    const n = Number(groupNum);
    if (!Number.isInteger(n) || n < 1 || n > 9) return [];
    syncOverlayAndUnits();
    const saved = selectedUnitIds.slice();
    controlGroups.set(n, saved);
    if (saved.length > 0) playCivSfx('select');
    notify();
    return saved;
  };

  const recallControlGroup = (groupNum) => {
    const n = Number(groupNum);
    if (!Number.isInteger(n) || n < 1 || n > 9) return [];
    const stored = controlGroups.get(n);
    if (!Array.isArray(stored) || stored.length === 0) return [];
    const alive = selectUnits(stored);
    controlGroups.set(n, alive);
    return alive;
  };

  const getControlGroups = () => {
    /** @type {Record<number, number[]>} */
    const out = {};
    for (const [k, v] of controlGroups.entries()) {
      out[k] = v.slice();
    }
    return out;
  };

  /**
   * Cycle through alive idle player villagers, select the next one, and focus camera on it.
   * @returns {any | null}
   */
  const focusNextIdleVillager = () => {
    const units = Array.isArray(getState()?.civUnits) ? getState().civUnits : [];
    const idleVillagers = units.filter(
      (u) => u && u.factionId === playerFactionId && (u.typeId === 'villager' || u.typeId === 'citizen') && u.action === 'idle',
    );
    if (idleVillagers.length === 0) return null;
    const target = idleVillagers[idleCycleIndex % idleVillagers.length];
    idleCycleIndex = (idleCycleIndex + 1) % idleVillagers.length;
    selectUnits([target.id]);
    focusCameraOnTile(currentGame, renderer, target.x, target.y);
    return target;
  };

  const issueStopOrder = () => {
    syncOverlayAndUnits();
    clearTarget();
    if (selectedUnitIds.length === 0) { notify(); return false; }
    const n = currentGame?.civOrder?.(selectedUnitIds, { type: 'stop' });
    playCivSfx('order', { orderType: 'move' });
    notify();
    return n > 0;
  };

  const clearSelection = () => {
    selectedUnitIds = [];
    selectedBuildingId = null;
    selectedTreeTile = null;
    selectedResourceId = null;
    selectedAnimalId = null;
    setHoveredTree(null);
    clearTarget();
    touchSelectMode = false;
    notify();
  };

  const cancel = () => {
    const hadPending = Boolean(pendingBuildTypeId || targetMode || touchSelectMode || dragging);
    clearTarget();
    touchSelectMode = false;
    if (hadPending) notify();
    return hadPending;
  };

  /**
   * Pick the nearest alive player unit under screen point `p` (or tile `t`).
   * @param {{ x: number, y: number }} p
   * @param {{ x: number, y: number } | null} t
   */
  // Distance from screen point p to the vertical feet->head capsule of unit u (screen px).
  // Head = feet + getUnitHpBarLayout topOffset (negative, i.e. above feet on screen).
  const unitCapsuleDist = (p, u, scr) => {
    const zoom = Number(renderer?.camera?.zoom) || 1;
    const headOff = getUnitHpBarLayout(u.typeId, zoom).topOffset;
    const r = Math.min(UNIT_CAPSULE_RADIUS_MAX_PX, Math.max(UNIT_CAPSULE_RADIUS_MIN_PX, UNIT_CLICK_SCREEN_RADIUS_PX * zoom));
    const endPad = Math.min(12, Math.max(6, 5 * zoom));
    const ax = scr.x, ay = scr.y + endPad * 0.8, bx = scr.x, by = scr.y + headOff - endPad;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let tt = len2 > 0 ? ((p.x - ax) * dx + (p.y - ay) * dy) / len2 : 0;
    tt = Math.max(0, Math.min(1, tt));
    const d = Math.hypot(p.x - (ax + dx * tt), p.y - (ay + dy * tt));
    return { d, r };
  };

  /** Screen point of a unit's feet as drawn: aircraft fly above their tile. */
  const unitScreen = (u) => {
    const scr = projectTileToScreen(renderer, u.x, u.y);
    return scr && isFlyer(u.typeId) ? { x: scr.x, y: scr.y - flightLift(u.typeId) * (Number(renderer?.camera?.zoom) || 1) } : scr;
  };

  /** The enemy aircraft drawn under screen point `p`: its sprite is far from its tile. */
  const pickEnemyFlyer = (p, state, allied) => {
    let best = null, bestDist = Infinity;
    for (const u of state?.civUnits || []) {
      if (!u || u.action === 'dead' || !isFlyer(u.typeId) || allied(u.factionId) || isUnitStealthedTo(u, playerFactionId, state)) continue;
      const scr = unitScreen(u);
      if (!scr) continue;
      const { d, r } = unitCapsuleDist(p, u, scr);
      if (d <= r && d / r < bestDist) { bestDist = d / r; best = u; }
    }
    return best;
  };

  const pickPlayerUnit = (p, t) => {
    const state = getState();
    const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
    let best = null;
    let bestDist = Infinity;

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.factionId !== playerFactionId || u.action === 'dead') continue;
      const scr = unitScreen(u);
      if (scr && p) {
        const { d, r } = unitCapsuleDist(p, u, scr);
        // Normalised by radius so a nearer figure beats a farther larger one in crowds.
        const nd = d / r;
        if (d <= r && nd < bestDist) { bestDist = nd; best = u; }
      } else if (t) {
        const d = Math.hypot(u.x - t.x, u.y - t.y);
        if (d <= UNIT_CLICK_TILE_RADIUS && d < bestDist) { bestDist = d; best = u; }
      }
    }
    return best;
  };

  /**
   * Pick a friendly building at tile `t`, prioritizing production buildings.
   * @param {{ x: number, y: number } | null} t
   */
  const pickFriendlyBuilding = (t, p = null) => {
    if (!t) return null;
    const state = getState();
    const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
    let bestProd = null;
    let bestProdDist = Infinity;
    let bestAny = null;
    let bestAnyDist = Infinity;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.factionId !== playerFactionId || (b.hp !== undefined && b.hp <= 0)) continue;
      // Screen-body hit: a click above the footprint (on the sprite/walls/roof) projects to
      // tiles screen-north of the footprint. Re-test with the point shifted down-screen by a
      // bounded amount (~1.2 tiles of vertical sprite), still requiring horizontal footprint
      // overlap, so ground clicks beside/behind the building don't false-positive.
      const tileHit = tileHitsBuilding(b, t.x, t.y, 0.25);
      let aboveHit = false;
      if (!tileHit && p && renderer) {
        // Roof/body hit: shift the click down-screen by the visible roof height and require
        // the shifted tile to land IN the footprint, plus the click itself within the
        // footprint's screen column (same tile x after shift is impossible in iso, so use
        // horizontal screen alignment with the footprint centre instead of tile bounds).
        const zoom = Number(renderer.camera?.zoom) || 1;
        const roofPx = estimateBuildingRoofHeight(b.typeId, b.eraIndex ?? b.era ?? 0, b.completed === false ? (Number.isFinite(b.buildProgress) && Number.isFinite(b.buildWork) && b.buildWork > 0 ? b.buildProgress / b.buildWork : 0.5) : 1) * zoom;
        const shiftPx = roofPx;
        const t2 = pickMapTile(renderer, p.x, p.y + shiftPx);
        const fw = Math.max(1, b.w || 1), fh = Math.max(1, b.h || 1);
        // Footprint ground centre (average of corner tiles), NOT a single tile centre:
        // for a 3x2 this is tile (x+w/2, y+h/2), ~26px below the (x+(w-1)/2) tile centre.
        const centre = projectTileToScreen(renderer, b.x + fw * 0.5, b.y + fh * 0.5);
        const halfWpx = (fw + fh) * 16 * zoom;
        const halfHpx = (fw + fh) * 8 * zoom;
        const inSpriteBox = centre && Math.abs(p.x - centre.x) <= halfWpx && p.y >= centre.y - roofPx - halfHpx && p.y <= centre.y + halfHpx;
        const aligned = Boolean(inSpriteBox);
        if (t2 && aligned && tileHitsBuilding(b, t2.x, t2.y, 0.25)) aboveHit = true;
      }
      if (!tileHit && !aboveHit) continue;
      const d = distToBuildingCenter(b, t.x, t.y);
      if (PRODUCTION_BUILDING_SET.has(b.typeId)) {
        if (d < bestProdDist) {
          bestProdDist = d;
          bestProd = b;
        }
      } else if (d < bestAnyDist) {
        bestAnyDist = d;
        bestAny = b;
      }
    }
    return bestProd || bestAny;
  };

  const openMapTile = (p, tile) => {
    if (!tile || tile.x < 0 || tile.y < 0) return false;
    const state = getState();
    if (tile.x >= state.map?.width || tile.y >= state.map?.height) return false;
    if (renderer?.pickVehicle?.(p.x, p.y) != null || currentGame.tile?.(tile.x, tile.y)?.building) return false;
    return !state.civBuildings?.some(b => b && b.factionId !== playerFactionId && b.hp > 0 && tileHitsBuilding(b, tile.x, tile.y)) &&
      !state.civUnits?.some(u => u && u.factionId !== playerFactionId && u.action !== 'dead' && Math.hypot(u.x - tile.x, u.y - tile.y) < 0.8);
  };

  const deselectOnGround = (p) => {
    if (!isActive() || targetMode || pendingBuildTypeId ||
        (selectedBuildingId == null && selectedResourceId == null && !selectedTreeTile)) return false;
    const tile = pickMapTile(renderer, p.x, p.y);
    if (!openMapTile(p, tile) || pickPlayerUnit(p, tile) || pickFriendlyBuilding(tile, p) ||
        animalAtPoint(getState(), renderer, p, tile) || gatherTarget(tile, true)) return false;
    clearSelection();
    return true;
  };

  /**
   * Handle keyboard hotkeys for Civ+RTS mode:
   * - Ctrl+1..9: save control group
   * - 1..9: recall control group (when non-empty)
   * - '.': cycle & focus next idle player villager
   * - 'A': arm Attack-Move mode
   * - 'S': Stop selected units
   * Returns true if the event was consumed.
   * @param {KeyboardEvent | { key?: string, code?: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean, shiftKey?: boolean, target?: any }} e
   * @returns {boolean}
   */
  const handleKeyDown = (e) => {
    if (pendingBuildTypeId === 'palisade_gate' && e && (e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault?.();
      rotatePendingBuild();
      return true;
    }
    if (!isActive() || !e) return false;
    if (isEditableEl(e.target)) return false;

    const code = typeof e.code === 'string' ? e.code : '';
    const key = typeof e.key === 'string' ? e.key : '';
    const digitMatch = /^Digit([1-9])$/.exec(code) || (/^[1-9]$/.test(key) ? [key, key] : null);

    if (digitMatch) {
      const groupNum = Number(digitMatch[1]);
      if (e.ctrlKey && !e.altKey && !e.metaKey) {
        if (selectedUnitIds.length === 0) return false;
        saveControlGroup(groupNum);
        return true;
      }
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey && (e.altKey || selectedUnitIds.length > 0 || selectedBuildingId !== null)) {
        const recalled = recallControlGroup(groupNum);
        if (recalled.length > 0) return true;
      }
      return false;
    }

    if (key === '.' && e.altKey && !e.ctrlKey && !e.metaKey) {
      focusNextIdleVillager();
      return true;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return false;

    if (key === 'Escape') {
      if (cancel()) return true;
      if (selectedUnitIds.length > 0 || selectedBuildingId !== null || selectedTreeTile || selectedResourceId != null || selectedAnimalId != null) {
        clearSelection();
        return true;
      }
      return false;
    }

    if (key === ',') {
      focusNextIdleVillager();
      return true;
    }

    const lower = key.toLowerCase();
    if (lower === 'q' || (lower === 'a' && e.shiftKey)) {
      if (!setAttackMoveArmed(true)) return false;
      playCivSfx('select');
      return true;
    }

    if (lower === 'x') {
      if (issueStopOrder()) return true;
      return false;
    }

    return false;
  };

  /**
   * Handle left-button pointer down on the map canvas.
   * Returns true if the RTS controller consumed the event.
   * @param {{ x: number, y: number }} p canvas-local coordinates
   * @param {PointerEvent | { shiftKey?: boolean }} [e]
   * @returns {boolean}
   */
  const handlePointerDown = (p, e = null) => {
    if (!isActive() || !p) return false;
    animalOrderMenu = null;

    dragging = true;
    dragMoved = false;
    marquee = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    return true;
  };

  /**
   * Handle pointer move while left-dragging marquee selection.
   * @param {{ x: number, y: number }} p canvas-local coordinates
   * @returns {boolean}
   */
  const handlePointerMove = (p) => {
    if (!p) { setHoveredTree(null); return false; }
    if (!dragging || !marquee) {
      if (pendingBuildTypeId && !pendingAnchor) {
        const ht = pickMapTile(renderer, p.x, p.y);
        if (ht) hoverTile = anchorAt(ht);
      }
      if (!isActive() || pendingBuildTypeId || (targetMode && targetMode !== 'gather')) { setHoveredTree(null); return false; }
      setHoveredTree(treeAtPoint(pickMapTile(renderer, p.x, p.y)));
      return false;
    }
    setHoveredTree(null);
    marquee.x1 = p.x;
    marquee.y1 = p.y;
    const dist = Math.hypot(marquee.x1 - marquee.x0, marquee.y1 - marquee.y0);
    if (dist >= MARQUEE_DRAG_THRESHOLD_PX) {
      dragMoved = true;
      if (!targetMode && !pendingBuildTypeId && renderer?.overlay) {
        renderer.overlay.rtsMarquee = { ...marquee };
      }
    }
    return true;
  };

  /**
   * Handle left-button pointer up: finalize marquee, double-click unit type select,
   * or single-click unit/building selection.
   * @param {{ x: number, y: number }} p canvas-local coordinates
   * @param {PointerEvent | { shiftKey?: boolean, detail?: number }} [e]
   * @returns {boolean}
   */
  const handlePointerUp = (p, e = null) => {
    if (!dragging) return false;
    dragging = false;
    const box = marquee ? { ...marquee, x1: p ? p.x : marquee.x1, y1: p ? p.y : marquee.y1 } : null;
    marquee = null;
    if (renderer && renderer.overlay) {
      renderer.overlay.rtsMarquee = null;
    }

    const state = getState();
    const additive = Boolean(e?.shiftKey);

    const moved = dragMoved || (box && Math.hypot(box.x1 - box.x0, box.y1 - box.y0) >= MARQUEE_DRAG_THRESHOLD_PX);
    dragMoved = false;
    if (!p || !isActive()) return true;
    if (targetMode || pendingBuildTypeId) {
      if (!moved) handleTarget(p, e);
      return true;
    }
    if (moved && box) {
      const minX = Math.min(box.x0, box.x1);
      const maxX = Math.max(box.x0, box.x1);
      const minY = Math.min(box.y0, box.y1);
      const maxY = Math.max(box.y0, box.y1);

      const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
      const picked = additive ? new Set(selectedUnitIds) : new Set();

      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (!u || u.factionId !== playerFactionId || u.action === 'dead') continue;
        const scr = unitScreen(u);
        if (!scr) continue;
        if (scr.x >= minX && scr.x <= maxX && scr.y >= minY && scr.y <= maxY) {
          picked.add(u.id);
        }
      }

      selectedTreeTile = selectedResourceId = selectedAnimalId = selectedBuildingId = null;
      selectUnits(Array.from(picked));
      return true;
    }

    const pt = p;
    const tile = pickMapTile(renderer, pt.x, pt.y);
    const unitHit = pickPlayerUnit(pt, tile);
    if (unitHit) {
      const now = Date.now();
      const isDoubleClick =
        (e && Number(e.detail) >= 2) ||
        (lastUnitClick.typeId === unitHit.typeId && now - lastUnitClick.atMs <= DOUBLE_CLICK_MS);
      lastUnitClick = { unitId: unitHit.id, typeId: unitHit.typeId, atMs: now };

      if (!additive && isDoubleClick) {
        const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
        const picked = additive ? new Set(selectedUnitIds) : new Set();
        for (let i = 0; i < units.length; i++) {
          const u = units[i];
          if (!u || u.factionId !== playerFactionId || u.action === 'dead') continue;
          if (u.typeId !== unitHit.typeId) continue;
          // all units of that type currently on screen (falls back to a tile radius when the view size is unknown)
          const vw = renderer?.camera?.viewW, vh = renderer?.camera?.viewH;
          const scr = vw > 0 && vh > 0 ? unitScreen(u) : null;
          if (scr ? (scr.x >= 0 && scr.x <= vw && scr.y >= 0 && scr.y <= vh) : Math.hypot(u.x - unitHit.x, u.y - unitHit.y) <= DOUBLE_CLICK_TYPE_RADIUS) {
            picked.add(u.id);
          }
        }
        selectedUnitIds = Array.from(picked);
      } else if (additive) {
        const set = new Set(selectedUnitIds);
        if (set.has(unitHit.id)) set.delete(unitHit.id);
        else set.add(unitHit.id);
        selectedUnitIds = Array.from(set);
      } else {
        selectedUnitIds = [unitHit.id];
      }

      selectedBuildingId = null;
      selectedTreeTile = null;
      selectedResourceId = null;
      selectedAnimalId = null;
      playCivSfx('select');
      notify();
      return true;
    }

    if (touchSelectMode && additive) return true;
    const bldHit = pickFriendlyBuilding(tile, pt);
    if (bldHit) {
      selectBuilding(bldHit.id);
      return true;
    }

    // Living wild animal -> inspect it (never conflicts with right-click / touch hunting,
    // which still resolves through huntableAtPoint).
    const animalHit = animalAtPoint(state, renderer, pt, tile);
    if (animalHit) {
      selectAnimal(animalHit.id);
      return true;
    }

    if (!additive && !touchSelectMode && (selectedBuildingId != null || selectedUnitIds.length) && openMapTile(pt, tile)) {
      if (selectedBuildingId != null) {
        const b = state.civBuildings?.find(b => b?.id === selectedBuildingId && b.factionId === playerFactionId);
        if (canRallyBuilding(b) && orderRally(tile)) return true;
      } else if (issueGather(tile, false, true)) return true;
    }

    if (!additive && tile) {
      // Inspect the same node that an order here would use, even under a nearby canopy.
      const res = pickResourceNode(state, tile);
      if (res && !res.isTreeGrove && Math.hypot(res.x - tile.x, res.y - tile.y) <= PRECISE_RESOURCE_RADIUS) {
        selectResource(res.id);
        return true;
      }
      const grove = treeAtPoint(tile);
      if (grove && renderer?.pickVehicle?.(pt.x, pt.y) == null && !currentGame.tile?.(grove.tx, grove.ty)?.building) {
        selectTree(grove.tx, grove.ty);
        return true;
      }
      if (res) {
        selectResource(res.id);
        return true;
      }
    }

    if (!additive) {
      selectedUnitIds = [];
      selectedBuildingId = null;
      selectedTreeTile = null;
      selectedResourceId = null;
      selectedAnimalId = null;
      clearTarget();
    }
    notify();
    return true;
  };

  // Plain building clicks must still be able to target open ground beside a resource.
  // Explicit gather orders keep their wider finger tolerance on a near miss.
  const gatherTarget = (tile, precise = false) => {
    const state = getState();
    const node = pickResourceNode(state, tile, precise ? PRECISE_RESOURCE_RADIUS : RESOURCE_ORDER_RADIUS);
    if (node) {
      const action = node.kind === 'farm' ? 'farm' : gatherActionForResource(node.type);
      const metal = ['iron', 'gold', 'copper', 'tin', 'bronze', 'ore', 'coal'].includes(node.type);
      return { x: node.tileX ?? node.x, y: node.tileY ?? node.y, target: { resourceId: node.id },
        action, sfx: metal ? 'mine_metal' : action };
    }
    let grove = treeAtPoint(tile);
    if (!grove && !precise) {
      let bestD = Infinity;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const g = getTreeGrove(state, Math.floor(tile.x) + dx, Math.floor(tile.y) + dy);
          if (!g || !(g.amount > 0)) continue;
          const d = Math.hypot(g.tx + 0.5 - tile.x, g.ty + 0.5 - tile.y);
          if (d < bestD) { bestD = d; grove = g; }
        }
      }
    }
    return grove && { x: grove.tx, y: grove.ty, target: { treeTileX: grove.tx, treeTileY: grove.ty }, action: 'chop' };
  };

  const issueGather = (tile, queue, precise = false) => {
    const workers = applicableUnitIds(getState(), selectedUnitIds, 'gather', playerFactionId);
    if (!workers.length) return false;
    const work = gatherTarget(tile, precise);
    if (!work) return false;
    clearTarget();
    currentGame?.civOrder?.(workers, { type: 'gather', ...work.target, queue });
    confirmWork(work.x, work.y, work.action, work.sfx);
    notify();
    return true;
  };

  const orderRally = (tile) => {
    const work = gatherTarget(tile, true);
    const x = Math.floor(tile.x) + 0.5, y = Math.floor(tile.y) + 0.5;
    const ok = work
      ? currentGame?.civSetRallyPoint?.({ buildingId: selectedBuildingId, x: work.x, y: work.y, ...work.target })
      : currentGame?.civSetRallyPoint?.(selectedBuildingId, x, y);
    clearTarget();
    if (ok && work) confirmWork(work.x, work.y, work.action, work.sfx);
    else if (ok) {
      pushOrderMarker(x, y);
      playCivSfx('order', { orderType: 'move' });
    }
    notify();
    return Boolean(ok);
  };

  // Explicit orders never fall through to contextual orders or change selection on a miss.
  const handleTarget = (p, e) => {
    syncOverlayAndUnits();
    if (pendingBuildTypeId) {
      const t = pickMapTile(renderer, p.x, p.y);
      if (t) {
        const anchor = anchorAt(t);
        const touch = e && e.pointerType === 'touch';
        const ghost = touch && pendingAnchor && getPlacement();
        if (ghost && ghost.tiles.some((q) => q.x === anchor.cx && q.y === anchor.cy)) { placePending(pendingAnchor); return true; }
        if (touch && !(pendingAnchor && pendingAnchor.cx === anchor.cx && pendingAnchor.cy === anchor.cy)) {
          // touch: first tap only positions the ghost (no hover on iPad); tapping the same spot / Confirm places it
          pendingAnchor = anchor;
          notify();
          return true;
        }
        placePending(anchor, Boolean(e?.shiftKey));
        return true;
      }
      return true;
    }

    const tile = pickMapTile(renderer, p.x, p.y);
    if (!tile || !targetMode) return;
    const queue = Boolean(e?.shiftKey);
    if (targetMode === 'rally') return orderRally(tile);
    if (targetMode === 'farm') {
      const tx = Math.floor(tile.x);
      const ty = Math.floor(tile.y);
      const st = getState();
      const res = currentGame?.civCultivateFarm?.(tx, ty);
      if (!res || res.ok === false) {
        const msg = res?.error || livestockReasonMessage(res) || 'Cannot farm this tile';
        lastFarmFeedback = { ok: false, tx, ty, message: msg, at: Date.now() };
        currentGame?.civShowError?.(tx, ty, msg);
        notify();
        return;
      }
      const workers = (st?.civUnits || []).filter((u) => u && u.factionId === playerFactionId && u.typeId === 'villager' && u.action !== 'dead' && u.hp > 0);
      const selSet = new Set(selectedUnitIds);
      let farmCrew = workers.filter((u) => selSet.has(u.id)).map((u) => u.id);
      if (!farmCrew.length && workers.length) {
        let best = null;
        let bd = Infinity;
        for (const u of workers) {
          const d = Math.hypot((u.x || 0) - tx, (u.y || 0) - ty) + (u.action === 'idle' ? 0 : 1000);
          if (d < bd) { bd = d; best = u; }
        }
        if (best) farmCrew = [best.id];
      }
      if (farmCrew.length && res.resource?.id != null) {
        currentGame?.civOrder?.(farmCrew, { type: 'gather', resourceId: res.resource.id, queue });
      }
      lastFarmFeedback = { ok: true, tx, ty, message: farmCrew.length ? 'Farmland ready. Villagers are farming it.' : 'Farmland cultivated.', at: Date.now() };
      confirmWork(tx, ty, 'farm');
      notify();
      return;
    }
    if (targetMode === 'gather') {
      if (!issueGather(tile, queue)) currentGame?.civShowError?.(tile.x, tile.y, 'Choose a resource or tree');
      return;
    }
    const ids = applicableUnitIds(getState(), selectedUnitIds, targetMode, playerFactionId);
    const type = targetMode === 'attack' ? 'attack_move' : 'move';
    clearTarget();
    currentGame?.civOrder?.(ids, { type, x: tile.x, y: tile.y, formation: activeFormation, queue });
    pushOrderMarker(tile.x, tile.y);
    playCivSfx('order', { orderType: type === 'move' ? 'move' : 'attack' });
    notify();
  };

  /**
   * Handle short right-click contextual RTS orders (gather, build, attack, move,
   * attack_move when armed, or production building rally point).
   * Returns true if the right-click was consumed by Civ+RTS.
   * @param {{ x: number, y: number }} p canvas-local coordinates
   * @param {PointerEvent | { shiftKey?: boolean }} [e]
   * @returns {boolean}
   */
  const handleRightClick = (p, e = null, allowGroundMove = true) => {
    if (!isActive() || !p) return false;
    animalOrderMenu = null;

    if (pendingBuildTypeId) {
      cancelPlacement();
      return true;
    }
    if (targetMode) {
      handleTarget(p, e);
      return true;
    }

    syncOverlayAndUnits();
    const tile = pickMapTile(renderer, p.x, p.y);
    if (!tile) return false;
    const tx = tile.x;
    const ty = tile.y;

    // Production building rally point when a friendly building is selected and no units selected
    if (selectedUnitIds.length === 0 && selectedBuildingId != null) {
      if (typeof currentGame?.civSetRallyPoint === 'function') {
        orderRally(tile);
        return true;
      }
      return false;
    }

    if (selectedUnitIds.length === 0) return false;

    const queue = Boolean(e?.shiftKey);

    // U3b (campaign only): unfinished site under the cursor (road/bridge job, city or civ building) gets the selected villagers
    if (campaignActive(getState())) {
      const site = siteAtTile(readSites(currentGame), Math.floor(tx), Math.floor(ty));
      const payload = site ? siteOrderPayload(site) : null;
      if (payload) {
        syncOverlayAndUnits();
        const builders = selectedBuilderIds(getState(), playerFactionId);
        if (!builders.length) {
          pushNoWorkersFeedback({ x: site.x, y: site.y }, 'Select villagers to build');
          return true;
        }
        currentGame?.civOrder?.(builders, { ...payload, queue });
        confirmWork(tx, ty, 'build');
        notify();
        return true;
      }
    }

    const state = getState();

    // 0. A direct hit on an unfinished friendly site's footprint always means build (beats fuzzy resource proximity)
    {
      const blds = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
      let direct = null;
      for (let i = 0; i < blds.length; i++) {
        const b = blds[i];
        if (!b || b.factionId !== playerFactionId || b.completed) continue;
        if (b.hp !== undefined && b.hp <= 0) continue;
        if (!tileHitsBuilding(b, Math.floor(tx), Math.floor(ty), 0)) continue;
        direct = b;
        break;
      }
      if (direct) {
        currentGame?.civOrder?.(selectedUnitIds, { type: 'build', buildingId: direct.id, queue });
        confirmWork(tx, ty, 'build');
        notify();
        return true;
      }
    }

    const isAlliedFaction = (targetFactionId) => {
      if (targetFactionId === playerFactionId) return true;
      const rel = String(getDiplomacyState(state, playerFactionId, targetFactionId) || '').toLowerCase();
      return rel === 'alliance' || rel === 'allied' || rel === 'ally';
    };

    // An enemy aircraft under the pointer: whatever lies on the ground below it is not what was meant.
    const flyer = pickEnemyFlyer(p, state, isAlliedFaction);
    if (flyer) {
      currentGame?.civOrder?.(selectedUnitIds, { type: 'attack', unitId: flyer.id, queue });
      playCivSfx('order', { orderType: 'attack' });
      notify();
      return true;
    }

    // 0a. Wild tameable animal (wolf, horse, ox) with villagers selected -> offer Tame / Hunt / Inspect
    const isTouchOrder = Boolean(e?.pointerType === 'touch' || e?.isTap);
    const tameTarget = tameableAtPoint(state, renderer, p, tile, isTouchOrder);
    if (tameTarget) {
      const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
      const selSet = new Set(selectedUnitIds);
      const villagerIds = units
        .filter((u) => u && selSet.has(u.id) && u.factionId === playerFactionId && u.typeId === 'villager' && u.action !== 'dead' && u.hp > 0)
        .map((u) => u.id);
      if (villagerIds.length > 0) {
        const check = canTameAnimal(state, playerFactionId, tameTarget.id);
        animalOrderMenu = {
          animalId: tameTarget.id,
          species: tameTarget.species,
          kind: livestockKindForSpecies(tameTarget.species),
          screenX: p.x,
          screenY: p.y,
          canHunt: isHuntable(tameTarget),
          villagerIds,
          queue,
          canTame: check.ok,
          lockReason: check.ok ? '' : check.reason,
          techId: check.techId || null,
        };
        notify();
        return true;
      }
    }

    // 0b. Living wild animal under the cursor -> hunt it (big cats fight back, so only on this explicit order)
    const animal = huntableAtPoint(state, renderer, p, tile);
    if (animal) {
      const hunters = applicableUnitIds(state, selectedUnitIds, 'hunt', playerFactionId);
      if (hunters.length) {
        currentGame?.civOrder?.(hunters, { type: 'hunt', deerId: animal.id, queue });
        playCivSfx('order', { orderType: 'attack' });
        notify();
        return true;
      }
    }

    if (issueGather(tile, queue)) return true;

    // 2. Incomplete friendly building -> build
    const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
    let bestIncomplete = null;
    let bestIncDist = Infinity;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.factionId !== playerFactionId || b.completed) continue;
      if (b.hp !== undefined && b.hp <= 0) continue;
      if (!tileHitsBuilding(b, tx, ty, BUILDING_ORDER_PAD)) continue;
      const d = distToBuildingCenter(b, tx, ty);
      if (d < bestIncDist) {
        bestIncDist = d;
        bestIncomplete = b;
      }
    }
    if (bestIncomplete) {
      currentGame?.civOrder?.(selectedUnitIds, { type: 'build', buildingId: bestIncomplete.id, queue });
      confirmWork(tx, ty, 'build');
      notify();
      return true;
    }


    // 3. Enemy unit -> attack unit (skip allies and submerged stealthed enemy subs)
    const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
    let bestEnemy = null;
    let bestEnemyDist = ENEMY_UNIT_ORDER_RADIUS;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.action === 'dead' || isAlliedFaction(u.factionId)) continue;
      if (isUnitStealthedTo(u, playerFactionId, state)) continue;
      const d = Math.hypot(u.x - tx, u.y - ty);
      if (d <= bestEnemyDist) {
        bestEnemyDist = d;
        bestEnemy = u;
      }
    }
    if (bestEnemy) {
      currentGame?.civOrder?.(selectedUnitIds, { type: 'attack', unitId: bestEnemy.id, queue });
      playCivSfx('order', { orderType: 'attack' });
      notify();
      return true;
    }

    // 4. Enemy building -> attack building (skip allies)
    let bestEnemyBld = null;
    let bestEnemyBldDist = Infinity;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || isAlliedFaction(b.factionId)) continue;
      if (b.hp !== undefined && b.hp <= 0) continue;
      if (!tileHitsBuilding(b, tx, ty, BUILDING_ORDER_PAD)) continue;
      const d = distToBuildingCenter(b, tx, ty);
      if (d < bestEnemyBldDist) {
        bestEnemyBldDist = d;
        bestEnemyBld = b;
      }
    }
    if (bestEnemyBld) {
      currentGame?.civOrder?.(selectedUnitIds, { type: 'attack', buildingId: bestEnemyBld.id, queue });
      playCivSfx('order', { orderType: 'attack' });
      notify();
      return true;
    }

    // Touch shares contextual orders, but open ground is a safe deselect.
    if (!allowGroundMove) return false;
    // 5. Ground -> move (with active formation)
    currentGame?.civOrder?.(selectedUnitIds, {
      type: 'move',
      x: tx,
      y: ty,
      formation: activeFormation,
      queue,
    });
    pushOrderMarker(tx, ty);
    playCivSfx('order', { orderType: 'move' });
    notify();
    return true;
  };

  /**
   * Touch / single-tap handler (no right button on iPad): with villagers selected, a tap on a
   * resource node, tree grove, or other contextual target issues the same order as a right-click;
   * otherwise it behaves as a normal click-select (pointer down + up).
   * @param {{ x: number, y: number }} p
   * @param {any} [e]
   * @returns {boolean}
   */
  const handleTap = (p, e = null) => {
    if (!isActive() || !p) return false;
    if (pendingBuildTypeId || targetMode) {
      handleTarget(p, { pointerType: 'touch', shiftKey: e?.shiftKey });
      return true;
    }
    const tile = pickMapTile(renderer, p.x, p.y);
    if (!touchSelectMode && selectedUnitIds.length > 0 && tile) {
      // tapping one of your own units / a finished building re-selects; only concrete targets issue orders
      const unitHit = pickPlayerUnit(p, tile);
      const bld = pickFriendlyBuilding(tile, p);
      const selectsInstead = unitHit || (bld && bld.completed !== false);
      if (!selectsInstead && handleRightClick(p, e ? { ...e, isTap: true } : { isTap: true, pointerType: 'touch' }, true)) return true;
    }
    if (!handlePointerDown(p, e)) return false;
    return handlePointerUp(p, e);
  };

  return {
    get selectedUnitIds() { return selectedUnitIds; },
    get selectedBuildingId() { return selectedBuildingId; },
    get selectedTreeTile() { return selectedTreeTile; },
    get pendingBuildTypeId() { return pendingBuildTypeId; },
    get attackMoveArmed() { return targetMode === 'attack'; },
    get activeFormation() { return activeFormation; },
    get marquee() { return marquee; },
    isActive,
    getSelection,
    selectResource,
    get selectedResourceId() { return selectedResourceId; },
    get selectedAnimalId() { return selectedAnimalId; },
    get animalOrderMenu() { return animalOrderMenu; },
    get farmArmed() { return targetMode === 'farm'; },
    armFarm,
    clearAnimalOrderMenu,
    setGame,
    selectUnits,
    selectBuilding,
    selectTree,
    selectAnimal,
    setPendingBuild,
    setAttackMoveArmed,
    setFormation,
    setSelectedStance,
    saveControlGroup,
    recallControlGroup,
    getControlGroups,
    focusNextIdleVillager,
    issueStopOrder,
    clearSelection,
    deselectOnGround,
    syncSelection: syncOverlayAndUnits,
    handleKeyDown,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleRightClick,
    handleTap,
    getPlacement,
    getMoveMarkers,
    rotatePendingBuild,
    confirmPlacement,
    cancelPlacement,
    armMove,
    armGather,
    get gatherArmed() { return targetMode === 'gather'; },
    cancelGesture,
    armRally,
    setTouchSelectMode,
    get touchSelectMode() { return touchSelectMode; },
    get pendingAnchor() { return pendingAnchor; },
    get moveArmed() { return targetMode === 'move'; },
    get rallyArmed() { return targetMode === 'rally'; },
    cancel,
  };
}
