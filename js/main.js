/**
 * Browser entry point loaded by index.html; wires boot, rendering, HUD, input and the fixed-step loop.
 *
 * Folders under js/:
 *   simulation/ (deterministic game rules, never imports UI), config/ (data tables),
 *   renderer/ + gpu2d/ (WebGPU drawing), audio/, net/ (multiplayer/LAN), input/,
 *   simworker/ + workers/ (off-thread helpers), telemetry/ (performance and error reports), ui/ (HUD, tools, windows).
 *
 * Boot: createInitialGame -> createRenderer (WebGPU) -> Minimap -> App -> HUDs -> setupInput -> startLoop.
 * Loop: frame() draws every rAF and refreshes HUD/windows every 250 ms; simulation runs in fixed steps.
 * Debug handles: window.__game, __app, __renderer (tools/qa/screenshot.js uses them), __ttLog (ui/core/logger.js).
 * Boundary rule (tools/checks/config.js): simulation/ and config/ never import ui/, renderer/, input/, audio/, net/ or workers/.
 */
import { preloadSpriteUnits } from './renderer/core/spriteAtlases.js';
import { preloadUnitSpritesForState, isUnitRosterSpriteReady } from './renderer/civ/civUnitSprites.js';
import { showLoading, hideLoading, setLoadingText, showLoadingFailure } from './ui/core/loading.js';
import { createCityHud } from './ui/hud/cityHud.js';
import { createRtsSelectController } from './ui/tools/rtsSelectTool.js';
import { createSplineBuildTool } from './ui/tools/splineBuildTool.js';
import { unlockRefusal } from './simulation/progression/unlocks.js';
import { createCivRtsHud } from './ui/windows/civ/civRtsHud.js';
import { selectHudSnapshot } from './ui/hud/hudViewModel.js';
import { getEraRadarLenses, getEraSpecForState } from './config/progression/eraRegistry.js';
import { createVehicleSelectionResolver } from './ui/windows/transport/vehicleSelection.js';
import { focusVehicleRefit } from './ui/windows/transport/vehicleDetail.js';
import { createSingularityHud } from './ui/hud/singularityHud.js';
import { createRtsOverlay } from './ui/hud/rtsOverlay.js';
import { selectedBuilderIds } from './ui/tools/city/siteOrders.js';
import { roadSurfaceForButton } from './ui/hud/roadSurfaceButton.js';
import { createToolActionBar } from './ui/hud/toolActionBar.js';
import { createLensDock } from './ui/hud/lensDock.js';
import { isSimCacheDue } from './ui/core/simCacheDue.js';
import { createCommandPalette } from './ui/hud/commandPalette.js';
import { createQuickStartGuide } from './ui/hud/quickStartGuide.js';
import { drawMinimapLensOverlay, hitTestMinimapAlert, mountMinimapLensBar } from './ui/hud/minimapLenses.js';
import { createCitySoundscape } from './ui/core/soundscape.js';
import { createSimWorkerPool } from './workers/simPool.js';
import { createSimWorkerPool as createMultiCoreWorkerPool } from './workers/simWorkerPool.js';
import { attachSimWorkerPool, tickMultiCoreWorkers } from './simulation/core/tick.js';
import { createWorkerOffload } from './workers/workerOffload.js';
import { toggleEnvironmentOverlay } from './renderer/overlays/environmentOverlay.js';
import { toggleBottlenecks } from './renderer/overlays/bottlenecks.js';
import { HOTKEY_ACTIONS, shortcutTable, effectiveKeys, currentOverrides, onHotkeysChanged, performUndoBuild } from './ui/prefs/hotkeys.js';
import { initialGame } from './initialGame.js';
import { Game } from './simulation/core/game.js';
import { createRenderer } from './renderer/core/createRenderer.js';
import { recordFrame, addTelemetrySource, reportError } from './telemetry/perf.js';
import { setTelemetryOff } from './telemetry/send.js';
import { countVehicles } from './telemetry/vehicleStats.js';
import { createBattleTelemetry } from './telemetry/battleStats.js';
import { Minimap } from './renderer/core/minimap.js';
import { setCargoColors } from './renderer/sprites/vehicles.js';
import { App } from './ui/core/app.js';
import { createToolbar } from './ui/hud/toolbar.js';
import { syncLinkLegend, toggleLinkOverlay } from './ui/hud/linkLegend.js';
import { applyA11y } from './ui/prefs/a11yPrefs.js';
import { loadArtScale } from './ui/prefs/artScalePrefs.js';
import { zoomForArtScale } from './gpu2d/pixelArt.js';
import { createStatusbar } from './ui/hud/statusbar.js';
import { setupInput } from './input/input.js';
import { startLoop } from './ui/core/loop.js';
import { saveHeld } from './simulation/core/save/saveHold.js';
import { createSimWorkerClient } from './simworker/client.js';
import { updateCostReadout } from './ui/hud/costReadout.js';
import { AutosaveController } from './ui/core/save/autosaveController.js';
import { cargoColorMap } from './ui/core/cargo.js';
import { installAudioUnlock, isMuted, getAudioContext, play } from './audio/sfx.js';
import { playWildlifeSound } from './audio/wildlifeSfx.js';
import { playUnitAnimSound } from './audio/unitAnimSfx.js';
import { setWildlifeSoundSink } from './renderer/civ/civWildlife.js';
import { setUnitAnimSoundSink } from './renderer/civ/civWorldLayer.js';
import { setAudioCamera } from './audio/spatial.js';
import { initPack, togglePack } from './renderer/pack/index.js';
import { closeTitleMenu, openTitleMenu, titleMenuOpen } from './ui/windows/system/titleMenu.js';
import { isEraDispatchModalOpen } from './ui/windows/civ/eraDispatchModal.js';
import { screenshotCanvas } from './ui/core/screenshot.js';
import { renderExtras } from './ui/core/extraViewport.js';
import { initLogger, logger } from './ui/core/logger.js';
import { helpDismissed } from './ui/prefs/helpPrefs.js';
import { watchInviteLinks } from './ui/windows/system/lanLobby.js';
import { createMultiplayerController, createMpHud } from './ui/hud/mpHud.js';
import { getRoomCodeFromUrl } from './net/mpProtocol.js';
import { mountBattleLabBanner } from './ui/hud/battleLabBanner.js';
import { viewerFaction, viewerFactionId } from './renderer/civ/viewerFaction.js';

const WINDOW_REFRESH_MS = 250;
const STATUS_REFRESH_MS = 200;

/**
 * Collapse/expand the minimap panel. Remembered in localStorage ('tt.minimap' = '0' collapsed / '1' expanded);
 * default: expanded on wide screens, collapsed on narrow (<= 700 px) screens. UI only.
 * @param {HTMLElement} wrap
 * @param {HTMLElement} btn
 * @param {AbortSignal} [signal]
 */
function wireMinimapToggle(wrap, btn, signal) {
  let saved = null;
  try { saved = localStorage.getItem('tt.minimap'); } catch { /* ignore */ }
  const narrow = window.matchMedia ? window.matchMedia('(max-width: 700px)').matches : window.innerWidth <= 700;
  const expanded0 = saved === '0' ? false : saved === '1' ? true : !narrow;
  const apply = (exp) => {
    wrap.classList.toggle('collapsed', !exp);
    btn.textContent = exp ? 'Map ▾' : 'Map ▴';
    btn.setAttribute('aria-expanded', String(exp));
  };
  apply(expanded0);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const exp = wrap.classList.contains('collapsed');
    apply(exp);
    try { localStorage.setItem('tt.minimap', exp ? '1' : '0'); } catch { /* ignore */ }
  }, signal ? { signal } : undefined);
}

/**
 * Campaign-only minimap frame theme: adds/removes .cmm-campaign and the era
 * material class (.cmm-theme-wood / -iron / -glass) on #minimap-wrap, driven
 * by the player faction's eraIndex (0-1 wood, 2-4 iron, 5-7 glass). Outside
 * the campaign all classes are removed, leaving the base minimap unchanged.
 * @param {any} app
 */
let lastMinimapFrameKey = null;
function syncCampaignMinimapFrame(app) {
  const wrap = document.getElementById('minimap-wrap');
  if (!wrap) return;
  const state = app?.game?.state;
  let theme = null;
  if (state?.history10k?.enabled) {
    const pf = viewerFaction(state);
    const raw = Number(pf?.eraIndex);
    const eraIndex = Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : 0;
    theme = eraIndex <= 1 ? 'wood' : eraIndex <= 4 ? 'iron' : 'glass';
  }
  const key = theme ? `campaign:${theme}` : 'off';
  if (key === lastMinimapFrameKey && wrap.dataset.cmmTheme === (theme || '')) return;
  lastMinimapFrameKey = key;
  wrap.classList.remove('cmm-campaign', 'cmm-theme-wood', 'cmm-theme-iron', 'cmm-theme-glass');
  if (theme) {
    wrap.classList.add('cmm-campaign', `cmm-theme-${theme}`);
    wrap.dataset.cmmTheme = theme;
  } else {
    delete wrap.dataset.cmmTheme;
  }
}

/** Prefix a tool label unless the hint already starts with it ("Bus stop: click…" under "Bus Stop"). */
function withLabel(label, hint) {
  const h = String(hint || '');
  if (!label) return h;
  return h.toLowerCase().startsWith(String(label).toLowerCase()) ? h : `${label}: ${h}`;
}


/** Secure (HTTPS) version of this page on the known LAN HTTPS port, preserving host/path/query/hash.
 *  Only for the app's known mapping http:8088 -> https:8449 (same host). null otherwise. Never auto-navigates. */
function secureLanUrl() {
  try {
    const u = new URL(location.href);
    const isLocal = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1';
    if (u.protocol === 'https:' || isLocal) return null; // already secure-context eligible
    if (u.protocol !== 'http:' || u.port !== '8088') return null;
    u.protocol = 'https:'; u.port = '8449';
    return u.toString();
  } catch { return null; }
}
function escHtml(s){ return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
/** Non-deceptive WebGPU error overlay. Game is WebGPU-only: no Canvas world fallback is ever used. */
function showWebGpuError(err) {
  const kind = err?.kind || 'unknown';
  const vp = document.getElementById('viewport') || document.body;
  if (!vp || document.getElementById('webgpu-error')) return;
  const secure = secureLanUrl();
  const insecure = kind === 'insecure-context' || !globalThis.isSecureContext;
  const box = document.createElement('div');
  box.id = 'webgpu-error';
  box.setAttribute('role', 'alert');
  box.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:#141210;color:#f3ede0;font:14px/1.5 system-ui,sans-serif;z-index:99;';
  const title = 'WebGPU required';
  const body = insecure
    ? 'This game needs WebGPU, which browsers only allow on a secure page. Open it over HTTPS' + (secure ? ' using the link below' : ' (or on localhost)') + ' -- the game is paused and has not switched to another renderer.'
    : 'Your browser could not start WebGPU, so the game is paused. Try a current Chrome, Edge, Firefox or Safari with hardware acceleration on, opened over HTTPS. ' + (err?.message ? escHtml(err.message) + ' ' : '') + 'Your session is preserved; reload to retry.';
  box.innerHTML = `<div style="max-width:520px;padding:18px 22px;border:1px solid #e0a12b;border-radius:8px;background:#1f1c18;">
    <h2 style="margin:0 0 8px;color:#e0a12b;font-size:16px;">${title}</h2>
    <p style="margin:0 0 10px;">${body}</p>
    ${secure ? `<p style="margin:0 0 12px;"><a href="${escHtml(secure)}" style="color:#ffd98a;font-weight:600;">Open the secure (HTTPS) game</a></p>` : ''}
    <button id="webgpu-retry" type="button" style="padding:8px 14px;border:1px solid #e0a12b;border-radius:6px;background:#2a2118;color:#f3ede0;cursor:pointer;">Reload</button></div>`;
  vp.appendChild(box);
  box.querySelector('#webgpu-retry')?.addEventListener('click', () => location.reload());
}
globalThis.__showWebGpuError = showWebGpuError;

/** Boot the app. */
async function main() {
  const ac = new AbortController();
  const { signal } = ac;
  // Start loading baked sprite atlases (unconditional, non-blocking).
  preloadSpriteUnits();
  const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
  const canvas = /** @type {HTMLCanvasElement} */ ($('world'));
  const hintEl = $('tool-hint');
  setCargoColors(cargoColorMap());
  installAudioUnlock();

  const duelParams = new URLSearchParams(location.search);
  if (duelParams.has('duel') || duelParams.has('d')) {
    const { openDuel } = await import('./ui/duel.js');
    return openDuel(canvas, $('viewport'));
  }

  let boot;
  try {
    boot = await initialGame();
  } catch (err) {
    console.error('[boot] initial game/sprite loading failed:', err);
    showLoadingFailure('Could not load unit sprites', err);
    return;
  }
  const { game, source, bootLoadError, battle } = boot;
  window.__game = game;
  let renderer;
  try {
    renderer = await createRenderer(canvas, game);
  } catch (err) {
    console.error('[boot] WebGPU renderer initialization failed:', err);
    showWebGpuError(err);
    return;
  }
  renderer.resize();
  const minimap = new Minimap(/** @type {HTMLCanvasElement} */ ($('minimap')), renderer);
  const app = new App({ game, renderer, minimap, windowsEl: $('windows'), toastsEl: $('toasts'), GameClass: Game });
  // debug handles for tools/qa/screenshot.js (read-only use; nothing in the game reads them)
  window.__app = app;
  window.__renderer = renderer;
  app.simPool = createSimWorkerPool({ workerCount: 2, lazy: true });
  addTelemetrySource('simPool', () => app.simPool && app.simPool.getStats()); // worker pool panel data, in telemetry
  addTelemetrySource('gpuProbe', () => globalThis.__ttUploadProbe || null);
  addTelemetrySource('renderer', () => {
    try {
      const r = renderer;
      const wg = r._worldGpu;
      return {
        backend: r.backend, gpuFatal: r._gpuFatalError ? (r._gpuFatalError.kind || String(r._gpuFatalError.message||'')) : null,
        format: r._gpuBackend?.format || null, isLost: !!r._gpuBackend?.isLost,
        instances: wg?.stats.instances ?? null, shadows: wg?.stats.shadows ?? null,
        pages: wg?.atlas.pageCount ?? null, slots: wg?.atlas.spriteCount ?? null,
        uploads: wg?.atlas.uploads ?? null, chunkUploads: r._chunkTex?.uploads ?? null,
      };
    } catch (e) { return { error: String(e && e.message || e) }; }
  });
  const initHorizon = game.state?.settings?.asyncWorkerHorizon ?? 0;
  try {
    app.simWorkerPool = createMultiCoreWorkerPool({ enabled: true, horizon: initHorizon, lazy: true });
  } catch {
    app.simWorkerPool = createMultiCoreWorkerPool({ enabled: true, horizon: initHorizon, lazy: true, workerFactory: null });
  }
  attachSimWorkerPool(game.state, app.simWorkerPool);
  addTelemetrySource('simWorkerPool', () => app.simWorkerPool && app.simWorkerPool.getTelemetry());
  addTelemetrySource('vehicles', () => {
    const st = app.game && app.game.state;
    if (!st) return null;
    const c = countVehicles(st.vehicles);
    return { ...c, scenario: st.scenario || null, tick: st.tick, date: st.date ? { ...st.date } : null };
  }); // vehicle census for the server log (one pass, counts only)
  const workerOffload = createWorkerOffload();
  app.workerOffload = workerOffload;
  const countCompletedGoals = (st) => {
    const randDone = st?.rgoals?.done?.length || 0;
    return randDone;
  };
  const supplyMilestoneTier = (st) => {
    const vals = Object.values(st?.supplyChain?.totalProduced || {});
    let total = 0;
    for (let i = 0; i < vals.length; i++) {
      const n = Number(vals[i]);
      if (Number.isFinite(n)) total += n;
    }
    return Math.floor(total / 50);
  };
  app.simCache = {
    envTick: -999, envBusy: false,
    hudAt: 0,
    unlockedTechs: game.state.research?.unlocked?.length || 0,
    completedBlds: (game.state.cityBuildings || []).filter((b) => b.stage === 3).length,
    completedGoals: countCompletedGoals(game.state),
    supplyTier: supplyMilestoneTier(game.state),
  };
  app.mp = createMultiplayerController(app);
  app.mpHud = createMpHud(app, $('viewport'));
  const cityHud = createCityHud(app, $('viewport'));
  let civRtsHud = null;
  const rtsController = createRtsSelectController({
    game,
    renderer,
    onSelectionChange: () => { civRtsHud?.update?.(); if (app.singularityHud) refreshSingularityHud(); },
  });
  app.rtsController = rtsController;
  const splineBuildTool = createSplineBuildTool({
    game,
    renderer,
    onBuilt: () => civRtsHud?.update?.(),
  });
  app.splineBuildTool = splineBuildTool;
  const centerOnCivCapital = (targetGame) => {
    const st = targetGame?.state;
    if (!st) return false;
    const pf = viewerFaction(st);
    const cc = Array.isArray(st.civBuildings)
      ? st.civBuildings.find((b) => b && b.factionId === viewerFactionId() && b.typeId === 'civic_center')
      : null;
    if (cc) {
      app.centerOn(cc.x + (Number(cc.w) || 3) * 0.5, cc.y + (Number(cc.h) || 3) * 0.5);
      return true;
    }
    if (pf && Number.isFinite(pf.capitalX) && Number.isFinite(pf.capitalY)) {
      app.centerOn(pf.capitalX, pf.capitalY);
      return true;
    }
    return false;
  };
  civRtsHud = createCivRtsHud({
    game,
    renderer,
    rtsController,
    splineBuildTool,
    container: $('viewport'),
    onToolClear: () => app.setTool(null),
    onToolbarRefresh: () => app.ui?.refreshToolbar?.(),
  });
  app.civRtsHud = civRtsHud;
  const toolActionBar = createToolActionBar($('viewport'), app);
  const lensDock = createLensDock($('viewport'), app);
  app.lensDock = lensDock;
  const activeRadarLenses = new Set();
  app.activeRadarLenses = activeRadarLenses;
  renderer.activeRadarLenses = activeRadarLenses;
  const vehicleSelection = createVehicleSelectionResolver();
  const resolveSelectedVehicleId = () => {
    const windows = [];
    for (const [key, win] of app.wm.windows) {
      if (!key.startsWith('vehicle:')) continue;
      const id = Number(key.slice(8));
      if (Number.isFinite(id)) windows.push({ id, z: Number(win.root?.style.zIndex || 0) });
    }
    const sel = rtsController.getSelection?.();
    const rtsSig = sel ? (sel.selectedUnitIds || []).join(',') + '|' + (sel.selectedBuildingId ?? '') : '';
    const vehicles = app.game.state?.vehicles || [];
    const id = vehicleSelection.resolve({
      overlayId: renderer.overlay.selectedVehicleId,
      windows,
      rtsSig: rtsSig === '|' ? '' : rtsSig,
      exists: (vid) => vehicles.some((v) => v && v.id === vid),
    });
    if ((renderer.overlay.selectedVehicleId ?? null) !== id) renderer.overlay.selectedVehicleId = id;
    return id;
  };
  /** Drop lens ids that the current era does not offer; repaint if anything changed. */
  const pruneRadarLenses = (state) => {
    if (!activeRadarLenses.size) return;
    const valid = new Set((getEraRadarLenses(getEraSpecForState(state).index) || []).map((l) => l.id));
    let changed = false;
    for (const id of [...activeRadarLenses]) if (!valid.has(id)) { activeRadarLenses.delete(id); changed = true; }
    if (changed && 'dirty' in renderer) renderer.dirty = true;
  };
  const refreshSingularityHud = () => {
    const state = app.game.state;
    const campaign = !!state.history10k?.enabled;
    singularityHud.setVisible(campaign);
    if (!campaign) return;
    pruneRadarLenses(state);
    const selectedVehicleId = resolveSelectedVehicleId();
    if (renderer.selectedVehicleId !== selectedVehicleId) {
      renderer.selectedVehicleId = selectedVehicleId;
      if ('dirty' in renderer) renderer.dirty = true;
    }
    singularityHud?.update(selectHudSnapshot(app.game, {
      selectedVehicleId,
      activeLenses: activeRadarLenses,
      activeTool: app.tool?.id === 'footpath' ? 'road' : app.tool?.id,
      activeCivBuildingId: rtsController.pendingBuildTypeId,
    }), { year: state.history10k.historicalYear, speed: app.speed });
  };
  const singularityHud = createSingularityHud({
    container: $('viewport'),
    minimapWrap: $('minimap-wrap'),
    getGame: () => app.game,
    getRts: () => rtsController,
    getTool: () => app.tool,
    onLeaveTool: () => app.setTool(null),
    onCommand: (cmd) => {
      if (cmd === 'menu') openTitleMenu(app, {
        campaignActions: [
          ['Tech Tree', () => document.dispatchEvent(new CustomEvent('campaign-open-tech', { detail: {} }))],
          ['Objectives', () => civRtsHud.toggleObjectives()],
          ['Buildings', () => document.body.classList.toggle('shud-catalog')],
          ['Capital', () => centerOnCivCapital(app.game)],
          ['Box Select', () => rtsController.setTouchSelectMode?.(!rtsController.touchSelectMode)],
          ['Idle Villager', () => rtsController.focusNextIdleVillager?.()],
        ],
      });
      if (cmd === 'pause') app.togglePause();
      if (cmd === 'speed') app.setSpeed(app.speed === 1 ? 2 : app.speed === 2 ? 4 : 1);
      if (cmd === 'tech') document.dispatchEvent(new CustomEvent('campaign-open-tech', { detail: {} }));
      if (cmd === 'goals') civRtsHud.toggleObjectives();
      if (cmd === 'home') centerOnCivCapital(app.game);
      if (cmd === 'tools') app.commandPalette.toggle();
      if (cmd === 'guide') app.open('help');
      if (cmd === 'build') document.body.classList.toggle('shud-catalog');
      refreshSingularityHud();
    },
    onToggleLens: (lensId) => {
      if (activeRadarLenses.has(lensId)) activeRadarLenses.delete(lensId);
      else activeRadarLenses.add(lensId);
      renderer.activeRadarLenses = activeRadarLenses;
      if (renderer && 'dirty' in renderer) renderer.dirty = true;
      refreshSingularityHud();
    },
    onOrderAction: (actionId, vehicleId) => {
      if (vehicleId == null) return;
      const g = app.game;
      if (actionId === 'viewRoute') {
        const v = (g.state?.vehicles || []).find((x) => x && x.id === vehicleId);
        if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) app.centerOn(v.x, v.y);
        app.open('vehicle', vehicleId);
      } else if (actionId === 'refit') {
        app.open('vehicle', vehicleId);
        focusVehicleRefit(app, vehicleId);
      } else if (actionId === 'modify') {
        app.open('orders', vehicleId);
      } else if (actionId === 'depot') {
        app.exec(g.sendToDepot(vehicleId), { sound: 'click' });
      } else if (actionId === 'duplicate') {
        app.exec(g.cloneVehicle(vehicleId, { shareOrders: false }), { sound: 'horn' });
      } else if (actionId === 'sell') {
        app.exec(g.sellVehicle(vehicleId, { backupOrders: true }));
        if (!(g.state?.vehicles || []).some((x) => x && x.id === vehicleId)) {
          if (app.followId === vehicleId) app.follow(null);
          if (renderer.overlay.selectedVehicleId === vehicleId) renderer.overlay.selectedVehicleId = null;
          if (renderer.selectedVehicleId === vehicleId) renderer.selectedVehicleId = null;
          app.wm.windows.get('vehicle:' + vehicleId)?.close?.();
        }
      }
      refreshSingularityHud();
    },
    onBuildAction: (item) => {
      if (!item) return;
      document.body.classList.remove('shud-catalog');
      if (item.actionType === 'window' && item.targetId) {
        app.open?.(item.targetId);
      } else if (item.targetId === 'palisade_wall') {
        rtsController.cancelPlacement?.();
        if (!app.tool && !selectedBuilderIds(app.game.state).length) app.toast('Select villagers first, then choose Palisade Wall', 'warn');
        else app.setTool('palisade_wall');
      } else if (item.actionType === 'civBuilding' && item.targetId) {
        civRtsHud.startBuild(item.targetId);
      } else if (item.targetId) {
        rtsController.cancel();
        app.setTool(item.targetId);
        if (item.targetId === 'road') {
          // With technology locks the button must still work before its own surface is learnt (Paved Stone Roads
          // itself asks for ten road tiles): fall back to the dirt road.
          let surface = roadSurfaceForButton(item);
          if (app.game.state.history10k?.techLocks && unlockRefusal(app.game.state, 'surface', surface)) surface = 'dirt';
          app.tool?.setOption?.('roadSurface', surface);
        }
      }
      refreshSingularityHud();
    },
  });
  app.singularityHud = singularityHud;
  app.rtsOverlay = createRtsOverlay({ container: $('viewport'), getRenderer: () => renderer, getRts: () => rtsController, getGame: () => app.game, getTool: () => app.tool,
    onRaid: ({ species, count }) => {
      const who = { wolf: count > 1 ? 'A wolf pack is' : 'A wolf is', lioness: count > 1 ? 'Lionesses are' : 'A lioness is', tiger: 'A tiger is', tigress: 'A tigress is' }[species] || 'Wild animals are';
      app.toast(who + ' coming for your villagers! Send soldiers, or get everyone behind the palisade.', 'warn');
      play('error');
    } });
  refreshSingularityHud();
  app.commandPalette = createCommandPalette(app, document.body);
  app.quickStart = createQuickStartGuide(app, $('viewport'));
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
      if (titleMenuOpen() || isEraDispatchModalOpen() || document.querySelector('.prompt-backdrop')) return;
      e.preventDefault();
      app.commandPalette.toggle();
    }
  }, { signal });
  minimap.lensOverlayDraw = drawMinimapLensOverlay;
  minimap.alertHitTest = (st, lens, mx, my, cw, ch) => {
    const hit = hitTestMinimapAlert(st, lens, mx, my, cw, ch);
    if (hit) app.toast(`Jumped to ${hit.label}`, hit.kind === 'jam' ? 'warn' : 'info');
    return hit;
  };
  mountMinimapLensBar($('minimap-wrap'), minimap, app);
  app.soundscape = createCitySoundscape({ audioCtx: getAudioContext() });
  const unlockSoundscape = () => app.soundscape.unlock();
  window.addEventListener('pointerdown', unlockSoundscape, { once: true, signal });
  window.addEventListener('keydown', unlockSoundscape, { once: true, signal });
  if (bootLoadError) {
    const msg = bootLoadError && bootLoadError.message ? bootLoadError.message : 'invalid data';
    app.toast('Autosave could not be loaded (' + msg + '). Starting a new game; the autosave slot will not be overwritten this session.', 'error', false, 12000);
  }
  wireMinimapToggle($('minimap-wrap'), $('minimap-toggle'), signal);
  syncCampaignMinimapFrame(app);
  if (game?.state?.settings?.civRtsMode) {
    const artZoom = zoomForArtScale(loadArtScale());
    renderer.camera.zoom = artZoom; // every campaign start is on a whole art-pixel step
    if (source === 'battle') {
      // 100 v 100: both blocks on screen. 500 v 500: the centre of the clash; the renderer draws icons instead of
      // figures when more than 500 units are on screen below zoom 1.35 (civWorldLayer.js density LOD).
      const lab = game.state.civRts?.battleLab;
      renderer.camera.zoom = lab && (lab.start?.[1] || 0) > 150 ? 0.8 : zoomForArtScale(2); // at 4x both armies would be off screen
    }
    if (!centerOnCivCapital(game)) app.centerOnInterest();
    civRtsHud.update();
  } else {
    app.centerOnInterest();
  }
  initPack(renderer);

  applyA11y();
  const toolbar = createToolbar($('toolbar'), app);
  const statusbar = createStatusbar($('statusbar'), app);
  const simBehindEl = document.createElement('button');
  simBehindEl.type = 'button';
  simBehindEl.className = 'sb-mode';
  simBehindEl.dataset.sb = 'simBehind';
  simBehindEl.hidden = true;
  simBehindEl.style.color = '#fbbf24';
  simBehindEl.style.background = 'rgba(245,158,11,0.16)';
  simBehindEl.style.borderColor = 'rgba(245,158,11,0.45)';
  simBehindEl.addEventListener('click', () => app.open('simWorkers'), { signal });
  $('statusbar')?.appendChild(simBehindEl);
  app.ui.refreshToolbar = toolbar.refresh;
  app.ui.updateHint = () => {
    const t = app.tool;
    hintEl.hidden = !t || t.id === 'palisade_wall'; // that tool explains itself in the selection strip
    if (hintEl.hidden) return;
    const h = t.hint;
    if (h && typeof h === 'object') {
      // two-line hint: main sentence + smaller key-hint line
      const main = document.createElement('div');
      main.textContent = withLabel(t.label, h.main);
      const keys = document.createElement('div');
      keys.className = 'tool-hint-keys';
      keys.textContent = h.keys || '';
      keys.hidden = !h.keys;
      hintEl.replaceChildren(main, keys);
    } else {
      hintEl.textContent = withLabel(t.label, h);
    }
  };
  app.ui.onNews = () => statusbar.flashNews();

  const autosave = new AutosaveController(app);
  app.autosave = autosave;
  app.onMonth = () => autosave.onMonth();

  const unsubGameChanged = app.onGameChanged((nextGame) => {
    activeRadarLenses.clear();
    renderer.selectedVehicleId = null;
    document.body.classList.remove('shud-catalog');
    rtsController.setGame(nextGame);
    splineBuildTool.setGame(nextGame);
    civRtsHud.setGame(nextGame);
    syncCampaignMinimapFrame(app);
    toolbar.refresh();
    if (nextGame?.state?.settings?.civRtsMode) {
      centerOnCivCapital(nextGame);
      civRtsHud.update();
    }
    if (app.simWorkerPool && typeof app.simWorkerPool.reset === 'function') {
      app.simWorkerPool.reset();
    }
    if (app.simWorkerPool) {
      const nextHorizon = nextGame && nextGame.state
        ? (nextGame.state.settings?.asyncWorkerHorizon ?? 0)
        : 0;
      app.simWorkerPool.setConfig({ horizon: nextHorizon });
      if (nextGame && nextGame.state) {
        attachSimWorkerPool(nextGame.state, app.simWorkerPool);
      }
    }
  });

  // Global shortcuts come from the hotkey table (js/ui/prefs/hotkeys.js); overrides from 'tt.hotkeys'.
  /** @type {Record<string,()=>void>} */
  const shortcuts = {};
  /** @type {Record<string,()=>void>} action id -> handler */
  const hotkeyHandlers = {
    pause: () => app.togglePause(),
    metroOverlay: () => { app.renderer.showMetro = !app.renderer.showMetro; },
    linkOverlay: () => { toggleLinkOverlay(app.renderer); app.ui.refreshToolbar(); },
    bottlenecks: () => { toggleBottlenecks(app.renderer); app.ui.refreshToolbar(); },
    environmentOverlay: () => { const m = toggleEnvironmentOverlay(app.renderer); app.toast(`Environment overlay: ${m || 'off'}`, 'info'); app.ui.refreshToolbar(); },
    undoBuild: () => performUndoBuild(app),
    graphics: () => togglePack(renderer),
    sound: () => toolbar.toggleSound(),
    screenshot: () => screenshotCanvas(renderer).then((name) => app.toast(`Saved ${name}`, 'good'), (e) => app.toast('Screenshot failed: ' + (e && e.message ? e.message : e), 'error')),
    'alt:query': () => app.setTool('query'),
    lastNews: () => app.showLastNews(),
  };
  for (const a of HOTKEY_ACTIONS) {
    if (a.id.startsWith('win:')) { const name = a.id.slice(4); hotkeyHandlers[a.id] = () => app.open(name); }
    else if (a.id.startsWith('tool:')) { const id = a.id.slice(5); hotkeyHandlers[a.id] = () => app.setTool(id); }
  }
  const rebuildShortcuts = () => {
    for (const k of Object.keys(shortcuts)) delete shortcuts[k];
    Object.assign(shortcuts, shortcutTable(effectiveKeys(currentOverrides()), hotkeyHandlers));
  };
  rebuildShortcuts();
  const unsubHotkeys = onHotkeysChanged(rebuildShortcuts);
  const input = setupInput(app, canvas, shortcuts);

  let lastWin = 0, lastStatus = 0, lastSel = 0;
  const battleStats = source === 'battle' ? createBattleTelemetry() : null;
  if (battleStats) {
    addTelemetrySource('battle', battleStats.take);
    document.addEventListener('visibilitychange', battleStats.interrupt, { signal });
  }
  // T3a late-spawn gate: any new unit type/era that is not yet resident pauses sim + rendering behind
  // the loading overlay until its final sprite is ready; failures keep the overlay with a Reload action.
  let unitSpriteHold = false;
  let unitSpriteGateFailed = false;
  let unitSpriteGateFailedSig = '';
  let unitSpriteGatePromise = null;
  let lastGateState = null;
  let lastGateCount = -1;
  let lastGateNextId = -1;
  let lastGateEraSig = '';
  function gateEraSignature(st) {
    const fs = Array.isArray(st?.civFactions) ? st.civFactions : [];
    let sig = '';
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      if (f) sig += (f.id ?? '') + ':' + (Number(f.eraIndex) || 0) + ',';
    }
    return sig;
  }
  function checkUnitSpriteGate() {
    if (unitSpriteGatePromise) return true;
    const st = app.game && app.game.state;
    if (!st) return false;
    if (st !== lastGateState) {
      lastGateState = st;
      lastGateCount = -1;
      lastGateNextId = -1;
      lastGateEraSig = '';
      unitSpriteGateFailed = false;
      unitSpriteGateFailedSig = '';
    }
    const count = Array.isArray(st.civUnits) ? st.civUnits.length : 0;
    const nextId = Number(st.nextCivId) || 0;
    const eraSig = gateEraSignature(st);
    const rosterSig = count + '|' + nextId + '|' + eraSig;
    if (unitSpriteGateFailed) {
      // A new roster signature (spawn/era change) clears the previous failure latch and retries once.
      if (unitSpriteGateFailedSig === rosterSig) return true;
      unitSpriteGateFailed = false;
      unitSpriteGateFailedSig = '';
      lastGateCount = -1;
      lastGateNextId = -1;
      lastGateEraSig = '';
    }
    if (count === lastGateCount && nextId === lastGateNextId && eraSig === lastGateEraSig) return false;
    lastGateCount = count;
    lastGateNextId = nextId;
    lastGateEraSig = eraSig;
    if (isUnitRosterSpriteReady(st)) return false;
    unitSpriteHold = true;
    const baseText = 'Loading unit sprites…';
    showLoading(baseText);
    unitSpriteGatePromise = preloadUnitSpritesForState(st, { onProgress: (msg) => setLoadingText(msg ? (baseText + ' ' + msg) : baseText) })
      .then(() => {
        unitSpriteHold = false;
        unitSpriteGatePromise = null;
        hideLoading();
      })
      .catch((err) => {
        unitSpriteGatePromise = null;
        unitSpriteHold = true;
        unitSpriteGateFailed = true;
        unitSpriteGateFailedSig = rosterSig;
        console.error('[sprite-gate] late-spawn sprite load failed:', err);
        showLoadingFailure('Could not load unit sprites', err);
      });
    return true;
  }
  const reportSimError = (err) => {
    reportError(err, 'simulation');
    if (!logger.error('simulation', 'Simulation error', err)) console.error('Simulation error', err);
    app.toast('Simulation error: ' + (err && err.message ? err.message : err), 'error');
  };
  // The simulation steps in a worker (?simworker=0 turns it off); `game` becomes its mirror. LAN matches too, see lanWorker.
  const query = new URLSearchParams(location.search);
  let simWorker = null;
  if (source === 'battle' && battle && query.get('simworker') !== '0' && !query.has('room')) {
    simWorker = createSimWorkerClient({
      game,
      init: battle,
      onError: reportSimError,
      onNotice: (text) => app.toast(text, 'error'),
    });
    window.__simWorker = simWorker; // debug handle
    app.simStopped = () => simWorker.status === 'dead'; // the battle banner says so
    // rAF stops in a hidden tab, so the loop cannot tell the worker to pause.
    document.addEventListener('visibilitychange', () => { if (document.hidden) simWorker.setSpeed(0); }, { signal });
    app.onGameChanged(() => simWorker.dispose());
  }

  // The campaign moves there when its clock first runs. A worker that crashed twice stays off.
  let campaignGame = null, crashes = 0;
  const campaignWorker = () => {
    const g = app.game;
    if (g === campaignGame || source === 'battle' || crashes > 1 || !g?.state?.history10k?.enabled || !g.state.settings?.civRtsMode ||
      query.get('simworker') === '0' || query.has('room') || app.mp.isActiveGame?.() || typeof Worker !== 'function') return;
    if (saveHeld()) return; // a sliced save is reading the state
    campaignGame = g;
    simWorker = createSimWorkerClient({
      game: g,
      init: { save: g.serialize() },
      onError: reportSimError,
      onNotice: (text) => app.toast(text, 'error'),
      onCrash: (err) => {
        crashes++;
        reportError(err, 'simulation');
        console.error('Simulation worker stopped; continuing', err);
        app.setGame(Game.deserialize(g.serialize())); // a clean copy: no caches of the simulation that never ran here
      },
    });
    window.__simWorker = simWorker;
  };
  // A LAN match moves there before its first tick; the page keeps the network and hands over ordered commands.
  let lanGame = null;
  const lanWorker = () => {
    const g = app.game;
    if (g === lanGame || !g?.state?.civLan || !app.mp.isLanMatch() || query.get('simworker') === '0' || typeof Worker !== 'function') return;
    lanGame = g;
    simWorker?.dispose();
    const client = createSimWorkerClient({
      game: g,
      init: { save: g.serialize(), lan: { checkEvery: app.mp.LAN_CHECK_TICKS } },
      onReady: () => app.mp.attachLanSim(client),
      onTurn: (m) => app.mp.onLanSimTurn(m),
      onOrders: (results) => app.mp.onLanSimOrders(results),
      onError: reportSimError,
      onNotice: (text) => app.toast(text, 'error'),
      onCrash: (err) => { reportError(err, 'simulation'); console.error('Simulation worker stopped', err); app.mp.onLanSimCrash(); },
    });
    simWorker = client;
    window.__simWorker = client;
  };
  /** The player left the match: the game goes on here, from what the mirror last showed. */
  const leaveLanWorker = () => {
    const g = lanGame, played = simWorker.status === 'ready';
    simWorker.dispose();
    simWorker = null;
    if (played && app.game === g) app.setGame(Game.deserialize(g.serialize()));
  };
  app.onGameChanged((game) => setTelemetryOff(game?.state?.civLan));
  app.onGameChanged((game) => { if (lanGame && game !== lanGame) { if (simWorker?.lan) { simWorker.dispose(); simWorker = null; } lanGame = null; } });
  app.onGameChanged(() => { if (campaignGame) { simWorker?.dispose(); simWorker = null; campaignGame = null; } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) simWorker?.setSpeed(0); }, { signal });

  const loop = startLoop({
    getGame: () => app.game,
    getSpeed: () => (unitSpriteHold || !renderer.gpuUsable ? 0 : app.effectiveSpeed() * app.mp.getPace()),
    getExternalSim: () => {
      if (!simWorker && app.effectiveSpeed() > 0 && !unitSpriteHold && !titleMenuOpen()) campaignWorker();
      lanWorker();
      if (simWorker?.lan) { if (simWorker.active && !app.mp.isActiveGame()) leaveLanWorker(); }
      else if (simWorker?.active && app.mp.isActiveGame?.()) simWorker.dispose(); // company multiplayer runs on the main thread
      return simWorker?.active ? simWorker : null;
    },
    onBeforeStep: (tick) => app.mp.onBeforeStep(tick),
    onAfterStep: (state) => tickMultiCoreWorkers(state, app.simWorkerPool),
    getMaxTick: () => app.mp.getMaxTick(),
    maxSimMs: 30,
    onFrameError: (err) => reportError(err, 'frame'), // telemetry: render errors reach the host automatically
    onError: reportSimError,
    frame(dt, now) {
      if (titleMenuOpen() && !app.mp.isActiveGame?.()) return; // the illustrated title covers the entire world
      if (checkUnitSpriteGate()) return;
      battleStats?.frame(now, app.game.state, app.effectiveSpeed(), document.hidden);
      input.update(dt);
      app.updateFollow();
      workerOffload.step(app, renderer, now, isSimCacheDue);
      setAudioCamera(renderer.camera);
      const tRender = performance.now();
      const paused = !renderer.gpuUsable || app.effectiveSpeed() === 0;
      const activeSound = !paused && !document.hidden;
      setWildlifeSoundSink(activeSound ? playWildlifeSound : null);
      setUnitAnimSoundSink(activeSound ? playUnitAnimSound : null);
      try { renderer.render(dt, { paused }); }
      finally { setWildlifeSoundSink(null); setUnitAnimSoundSink(null); }
      const renderMs = performance.now() - tRender;
      recordFrame(renderer.perfFrame, renderMs); // frontend telemetry (telemetry/perf.js)
      civRtsHud?.perfOverlay?.recordFrame(renderMs, loop.stats?.simMsAvg || 0, app.game?.state, 0);
      renderExtras(dt, app.game); // extra viewports (throttled inside; see ui/core/extraViewport.js)
      updateCostReadout(app); // T43 construction cost readout (no-op unless a build tool previews)
      toolActionBar.update();
      if (!app.game.state.history10k?.enabled) lensDock.update();
      minimap.draw(now);
      if (now - app.simCache.hudAt >= 250) {
        app.simCache.hudAt = now;
        if (!app.game.state.history10k?.enabled) cityHud.update();
        app.mpHud.update();
        civRtsHud.update();
        refreshSingularityHud();
        syncCampaignMinimapFrame(app);
        if (!app.game.state.history10k?.enabled) app.quickStart?.refresh?.(); // auto-detect Quick Start steps from game state (throttled inside)
        if (app.soundscape) {
          app.soundscape.update({
            weather: app.game.getWeatherState(),
            timeOfDay: app.game.getTimeOfDay(),
            zoom: renderer.camera.zoom,
            muted: isMuted(),
            state: app.game.state,
            playerFactionId: viewerFactionId(),
            camera: renderer.camera,
            paused: paused || document.hidden,
          });
          const curTechs = app.game.state.research?.unlocked?.length || 0;
          if (curTechs > app.simCache.unlockedTechs) app.soundscape.playChime('tech_unlock');
          app.simCache.unlockedTechs = curTechs;
          const curBlds = (app.game.state.cityBuildings || []).filter((b) => b.stage === 3).length;
          if (curBlds > app.simCache.completedBlds) app.soundscape.playChime('building_complete');
          app.simCache.completedBlds = curBlds;
          const curCivBlds = (app.game.state.civBuildings || []).filter((b) => b && b.completed && b.hp > 0).length;
          if (app.simCache.completedCivBlds !== undefined && curCivBlds > app.simCache.completedCivBlds) {
            app.soundscape.playChime('building_complete');
          }
          app.simCache.completedCivBlds = curCivBlds;
          const curGoals = countCompletedGoals(app.game.state);
          if (curGoals > app.simCache.completedGoals) app.soundscape.playChime('goal_complete');
          app.simCache.completedGoals = curGoals;
          const curSupplyTier = supplyMilestoneTier(app.game.state);
          if (curSupplyTier > app.simCache.supplyTier) app.soundscape.playChime('supply_milestone');
          app.simCache.supplyTier = curSupplyTier;
        }
      }
      if (renderer.showLinks) syncLinkLegend(renderer); // legend follows the minimap rect each frame
      // OpenTTD gui.autosave_interval: real-time periodic save to 'autosave' slot (game setting)
      autosave.checkRealtime();
      if (now - lastStatus > STATUS_REFRESH_MS) {
        statusbar.update();
        const st = loop.stats;
        const showBehind = Boolean(st.behind && st.targetTps > 0);
        simBehindEl.hidden = !showBehind;
        if (showBehind) {
          simBehindEl.textContent = `Simulation behind: ${st.tps}/${st.targetTps} ticks/s`;
          simBehindEl.title = `Simulation capped at ${st.simMsAvg} ms/frame to keep UI smooth (${st.behindPct}% of ${st.targetTps} tps target). Click to open Workers monitor.`;
        }
        lastStatus = now;
      }
      if (now - lastWin > WINDOW_REFRESH_MS) {
        if (typeof app.refreshWindows === 'function') app.refreshWindows();
        else app.wm.updateAll();
        lastWin = now;
      }
      if (now - lastSel > 1000) { app.refreshSelectionCatchment(); lastSel = now; }
    },
  });
  app.loopStats = loop.stats;
  window.__loopStats = loop.stats;
  addTelemetrySource('loop', () => ({ ...loop.stats }));

  /** Keep floating windows on-screen after rotation / resize (landscape phones). */
  const clampWindows = () => app.wm.clampAll();
  let orientTimer = null;
  window.addEventListener('resize', clampWindows, { signal });
  window.addEventListener('orientationchange', () => {
    if (orientTimer) clearTimeout(orientTimer);
    orientTimer = setTimeout(() => { orientTimer = null; clampWindows(); }, 60);
  }, { signal });

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (orientTimer) { clearTimeout(orientTimer); orientTimer = null; }
    closeTitleMenu();
    ac.abort();
    unsubHotkeys?.();
    unsubGameChanged?.();
    loop.stop();
    simWorker?.dispose();
    autosave.dispose();
    app.simPool?.destroy?.();
    app.simWorkerPool?.destroy?.();
    renderer.destroy?.();
    civRtsHud?.destroy?.();
    singularityHud?.destroy?.();
    app.rtsOverlay?.destroy?.();
    document.body.classList.remove('shud-active');
    app.destroy();
  };
  app.dispose = dispose;

  const urlRoomCode = typeof getRoomCodeFromUrl === 'function' ? getRoomCodeFromUrl() : new URLSearchParams(location.search).get('room');
  if (watchInviteLinks(app, signal)) {
    // the lobby is open
  } else if (urlRoomCode) {
    app.open('mpLobby', { roomCode: urlRoomCode });
  } else if (source === 'autosave') {
    // F11: a restored autosave opens the title menu like a plain boot; Continue resumes the running game (no reload)
    if (shouldShowTitle()) openTitleMenu(app, { boot: 'autosave' });
    else app.toast('Continuing your autosaved game — New Game to start over', 'info');
  }
  else if (source === 'resume') app.toast('Campaign continued', 'good');
  else if (source === 'battle') mountBattleLabBanner(app, signal); // ?battle=<id>: no title menu, live scoreboard
  else if (source === 'scenario') app.toast('Scenario ready: ' + game.state.vehicles.length + ' vehicles', 'good');
  else if (source === 'campaign' && !shouldShowTitle()) return; // Guide is available from the campaign dock.
  else if (shouldShowTitle()) openTitleMenu(app, { boot: 'new', loadError: !!bootLoadError });
  else {
    // First run: a compact getting-started hint instead of the old full-height How-to-play
    // window. "Don't show again" persists in tt.helpDismissed; the toolbar ?/Help button
    // still opens the complete reference.
    if (!helpDismissed()) app.open('gettingStarted');
  }
}

/** Scenario and room links bypass this menu; developer tools can also request direct play. */
function shouldShowTitle() {
  return new URLSearchParams(location.search).get('notitle') !== '1';
}

initLogger();
main().finally(() => document.getElementById('title-boot')?.remove()).catch((err) => {
  if (!logger.error('boot', 'Boot failed', err)) console.error('Boot failed', err);
  document.body.insertAdjacentHTML('beforeend', '<pre style="color:#f88;padding:12px">Boot failed: ' + String(err && err.message ? err.message : err) + '</pre>');
});
