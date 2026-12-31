/**
 * Civilization + RTS HUD, Command Bar, Live Unit Inspector,
 * 8-Era Industrial Tech Tree Modal, and Diplomacy & Victory Modal.
 *
 * Pure UI module (named exports only). This file only composes the panels in
 * js/ui/hud/civ/ and runs the update order; panel contract lives in js/ui/hud/civ/context.js.
 */

import { createCivMinimap, pushMinimapFlare } from './civMinimap.js';
import { focusCameraOnTile } from '../../hud/civ/camera.js';
import { isMilitaryUnit } from '../../hud/civ/format.js';
import { createPerfOverlay } from '../../overlays/perfOverlay.js';
import { closeCivModelViewer, openCivModelViewer } from './civModelViewer.js';
import { createBuildPanel } from '../../hud/civ/build/buildPanel.js';
import { createCampaignOrders } from '../../hud/civ/campaignOrders.js';
import { createChronicle } from '../../hud/civ/chronicle.js';
import { createCommandBar } from '../../hud/civ/commandBar.js';
import { createHudContext } from '../../hud/civ/context.js';
import { HUD_BUILDING_BY_ID } from '../../hud/civ/data.js';
import { createEscapeHandler } from '../../hud/civ/escapeKey.js';
import { createHeadlessHud } from '../../hud/civ/headless.js';
import { createDiplomacyModal } from '../../hud/civ/modals/diplomacy.js';
import { createObjectivesModal } from '../../hud/civ/modals/objectives.js';
import { createSkirmishModal } from '../../hud/civ/modals/skirmish.js';
import { createTechTreeModal } from '../../hud/civ/modals/techTree.js';
import { createVictorySummaryModal } from '../../hud/civ/modals/victorySummary.js';
import { createWarStatsModal } from '../../hud/civ/modals/warStats.js';
import { createCampaignUnitHeader } from '../../hud/civ/selection/campaignUnitHeader.js';
import { createControlGroups } from '../../hud/civ/selection/controlGroups.js';
import { createFormationStance } from '../../hud/civ/selection/formationStance.js';
import { createNodeInspectors } from '../../hud/civ/selection/nodeInspectors.js';
import { createSelectionPanel } from '../../hud/civ/selection/selectionPanel.js';
import { createSelectionSection } from '../../hud/civ/selection/selectionSection.js';
import { createSfxPlayer } from '../../hud/civ/sfx.js';
import { createStartBuild } from '../../hud/civ/startBuild.js';
import { createTopBar } from '../../hud/civ/topBar.js';
import { countFleetAndUnits, harvestCampaignSelection } from '../../hud/civ/viewModels.js';
import { viewerFactionId } from '../../../renderer/civ/viewerFaction.js';

/**
 * Create the Civilization + RTS HUD overlay, command bar, live inspector,
 * Industrial Tech Tree modal, and Diplomacy & Victory modal.
 *
 * @param {{
 *   game: any,
 *   renderer: any,
 *   rtsController: any,
 *   container?: HTMLElement | null,
 * }} opts
 */

const ALERT_FLARE_DURATION_MS = Object.freeze({
  attack: 5500,
  alert: 4500,
  gather: 3500,
  rally: 3000,
});

function getIdleMilitaryUnits(state, factionId) {
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  return units
    .filter((u) => (
      u
      && u.factionId === factionId
      && u.action === 'idle'
      && u.insideBuildingId == null
      && (u.hp === undefined || Number(u.hp) > 0)
      && isMilitaryUnit(u)
    ))
    .sort((a, b) => {
      const an = Number(a.id);
      const bn = Number(b.id);
      if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
      return String(a.id ?? '').localeCompare(String(b.id ?? ''));
    });
}

export function createCivRtsHud({ game, renderer, rtsController, splineBuildTool, container, onToolClear, onToolbarRefresh, onSelectUnit, onFocusTile } = {}) {
  const ctx = createHudContext({ game, renderer, rtsController, splineBuildTool, onToolClear, onToolbarRefresh });
  ctx.idleMilitaryCycleIndex = 0;
  // Campaign: selection harvested from state (see harvestCampaignSelection).
  let campaignExternalSelIds = [];
  const { getPlayerFaction } = ctx;
  const playNewSfx = createSfxPlayer(ctx);
  const startBuild = createStartBuild(ctx);

  function cycleIdleMilitary() {
    const state = ctx.game?.state;
    const factionId = getPlayerFaction()?.id ?? viewerFactionId();
    const idleMil = getIdleMilitaryUnits(state, factionId);
    if (idleMil.length === 0) return null;
    const idx = ctx.idleMilitaryCycleIndex % idleMil.length;
    const target = idleMil[idx];
    ctx.idleMilitaryCycleIndex = (idx + 1) % idleMil.length;
    if (typeof onSelectUnit === 'function') {
      onSelectUnit(target.id, target);
    } else if (typeof rtsController?.selectUnits === 'function') {
      rtsController.selectUnits([target.id]);
    }
    if (typeof onFocusTile === 'function') {
      onFocusTile(target.x, target.y, target);
    } else {
      focusCameraOnTile(ctx.game, renderer, target.x, target.y);
    }
    ctx.invalidateSelection();
    ctx.refresh();
    return target;
  }

  function pushAlertFlare(x, y, color, kind = 'alert') {
    const resolvedColor = color || (kind === 'attack' ? '#ef4444' : kind === 'rally' ? '#38bdf8' : '#f59e0b');
    const durationMs = ALERT_FLARE_DURATION_MS[kind] ?? 4500;
    if (typeof ctx.minimap?.pushMinimapFlare === 'function') {
      return ctx.minimap.pushMinimapFlare(x, y, resolvedColor, durationMs);
    }
    return pushMinimapFlare(x, y, resolvedColor, durationMs);
  }

  const hasDom = typeof document !== 'undefined' && typeof document.createElement === 'function';
  if (!hasDom) {
    const headless = createHeadlessHud(ctx, playNewSfx, startBuild);
    const baseSetGame = headless.setGame;
    return {
      ...headless,
      setGame(nextGame) {
        ctx.idleMilitaryCycleIndex = 0;
        baseSetGame(nextGame);
      },
      cycleIdleMilitary,
      pushAlertFlare,
    };
  }
  // Only with a DOM: update() uses the elements built below, so headless keeps the context's no-op.
  ctx.refresh = update;

  // ---- Root Container ----
  const root = document.createElement('div');
  root.className = 'civ-rts-hud';
  root.hidden = true;
  const chronicle = createChronicle(ctx);
  const { button: chronicleBtn, popover: chroniclePopover } = chronicle;
  const topBar = createTopBar(ctx, { chronicleButton: chronicleBtn });
  const topbar = topBar.el;

  const buildPanel = createBuildPanel(ctx, { startBuild });
  const { el: buildSection, setCampaignBuildTab } = buildPanel;
  ctx.buildingLookup = HUD_BUILDING_BY_ID;

  const controlGroups = createControlGroups(ctx);
  const { el: selSection, body: selBody } = createSelectionSection(ctx, { cgStrip: controlGroups.el });
  const quickHotbar = typeof selSection.querySelector === 'function'
    ? selSection.querySelector('.civ-quick-hotbar')
    : null;
  if (quickHotbar) {
    const idleMilBtn = document.createElement('button');
    idleMilBtn.type = 'button';
    idleMilBtn.className = 'civ-mini-btn civ-quick-btn';
    idleMilBtn.dataset.action = 'select-idle-military';
    idleMilBtn.textContent = '⚔️ Idle Army';
    idleMilBtn.title = 'Focus next idle military unit (,)';
    idleMilBtn.addEventListener('click', () => {
      if (cycleIdleMilitary()) {
        playNewSfx();
      }
    });
    quickHotbar.appendChild(idleMilBtn);
  }

  const commandBar = createCommandBar({ buildSection, selSection });
  const cmdbar = commandBar.el;

  const orders = createCampaignOrders(ctx);
  const { el: armCatcher } = orders;

  const techModalController = createTechTreeModal(ctx);
  const techModal = ctx.modals.add('tech', techModalController).el;
  const diploModal = ctx.modals.add('diplomacy', createDiplomacyModal(ctx)).el;
  const warStatsModal = ctx.modals.add('warStats', createWarStatsModal(ctx)).el;
  const skirmishModal = ctx.modals.add('skirmish', createSkirmishModal(ctx)).el;
  const objectivesModal = ctx.modals.add('objectives', createObjectivesModal(ctx)).el;
  const victorySummaryModal = ctx.modals.add('victory', createVictorySummaryModal(ctx)).el;
  const onKeyDown = createEscapeHandler(ctx, { orders, chronicle });
  window.addEventListener('keydown', onKeyDown, true);
  const onIdleMilitaryKey = (e) => {
    if (!ctx.game?.state?.settings?.civRtsMode) return;
    if (e?.key !== ',' || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (cycleIdleMilitary()) {
      e.preventDefault?.();
    }
  };
  window.addEventListener('keydown', onIdleMilitaryKey);
  const perfOverlay = createPerfOverlay({ hotkey: 'F11' });
  perfOverlay.attachHotkey(window);

  const hasNativeMinimap = typeof document !== 'undefined' && typeof document.getElementById === 'function' && Boolean(document.getElementById('minimap-wrap'));
  let minimapDock = null;
  if (!hasNativeMinimap) {
    minimapDock = document.createElement('div');
    minimapDock.className = 'civ-minimap-dock';
    ctx.minimap = createCivMinimap(minimapDock, ctx.game, renderer);
  }

  if (minimapDock) {
    root.append(topbar, chroniclePopover, minimapDock, cmdbar, armCatcher, techModal, diploModal, warStatsModal, skirmishModal, objectivesModal, victorySummaryModal);
  } else {
    root.append(topbar, chroniclePopover, cmdbar, armCatcher, techModal, diploModal, warStatsModal, skirmishModal, objectivesModal, victorySummaryModal);
  }
  root.append(techModalController.notice);
  if (container && typeof container.appendChild === 'function') {
    container.appendChild(root);
  }

  const appendFormationAndStanceControls = createFormationStance(ctx);
  const appendCampaignUnitSelectionHeader = createCampaignUnitHeader(ctx, { orders, setCampaignBuildTab });

  const { renderTreeInspector, renderResourceInspector } = createNodeInspectors(ctx, { selBody });

  const selectionPanel = createSelectionPanel(ctx, {
    selSection, selBody, orders, renderTreeInspector, renderResourceInspector,
    appendCampaignUnitSelectionHeader, appendFormationAndStanceControls,
  });

  function update() {
    const state = ctx.game?.state;
    const active = Boolean(state?.settings?.civRtsMode);
    const inCampaign = !!ctx.game?.state?.history10k?.enabled;
    root.hidden = !active;
    root.classList.toggle('is-campaign', inCampaign);
    // In the campaign the campaign HUD already shows resources/pop/military/era/research.
    topbar.hidden = inCampaign;
    if (typeof document !== 'undefined' && document.body?.classList) {
      document.body.classList.toggle('civ-rts-active', active);
    }

    if (!active) {
      if (ctx.modals.tech.isOpen()) ctx.modals.tech.close();
      if (ctx.modals.diplomacy.isOpen()) ctx.modals.diplomacy.close();
      if (ctx.modals.warStats.isOpen()) ctx.modals.warStats.close();
      if (ctx.modals.skirmish.isOpen()) ctx.modals.skirmish.close();
      if (ctx.modals.objectives.isOpen()) ctx.modals.objectives.close();
      if (ctx.modals.victory.isOpen()) ctx.modals.victory.close();
      if (chronicle.isOpen()) chronicle.close();
      closeCivModelViewer();
      return;
    }

    playNewSfx();
    // Read it BEFORE the controller sync; when present the sync is skipped so the ids survive.
    campaignExternalSelIds = inCampaign && state ? harvestCampaignSelection(state) : [];
    if (campaignExternalSelIds.length === 0) {
      rtsController?.syncSelection?.();
    }

    const faction = getPlayerFaction();
    const stockpile = faction?.stockpile || {};

    const counts = countFleetAndUnits(state);
    topBar.update(state, faction, counts);

    const eraIdx = Number(faction?.eraIndex) || 0;
    const unlockedSet = new Set(Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : []);

    const pendingBuild = rtsController?.getSelection?.()?.pendingBuildTypeId || null;
    const armedSplineKind = splineBuildTool?.isArmed?.() ? splineBuildTool.getKind?.() : null;
    const armedSplineBridge = Boolean(splineBuildTool?.isArmed?.() && typeof splineBuildTool.isBridge === 'function' && splineBuildTool.isBridge());
    buildPanel.update({
      inCampaign, eraIdx, stockpile, unlockedSet, pendingBuild, armedSplineKind, armedSplineBridge, counts,
    });

    commandBar.update({ inCampaign, eraIdx });

    // 7. Selection, Control Groups, Chronicle Ticker, Live Inspector & Train panel
    chronicle.render(state);
    controlGroups.update(state);
    selectionPanel.update(state, faction, campaignExternalSelIds);

    // 7b. Tactical Minimap
    ctx.minimap?.update?.(state);

    // 8. Auto-open Victory Summary once when match ends, and render open modals
    ctx.modals.victory.autoOpen(state);

    techModalController.trackResearch(faction);
    if (ctx.modals.tech.isOpen()) {
      ctx.modals.tech.render();
    }
    if (ctx.modals.diplomacy.isOpen()) {
      ctx.modals.diplomacy.render();
    }
    if (ctx.modals.warStats.isOpen()) {
      ctx.modals.warStats.render();
    }
    if (ctx.modals.objectives.isOpen()) {
      ctx.modals.objectives.render();
    }
    if (ctx.modals.victory.isOpen()) {
      ctx.modals.victory.render();
    }
  }

  function setGame(nextGame) {
    ctx.game = nextGame || null;
    ctx.idleCycleIndex = 0;
    ctx.idleMilitaryCycleIndex = 0;
    ctx.modals.victory.resetAutoOpen();
    ctx.invalidateSelection();
    ctx.modals.tech.invalidate();
    ctx.modals.diplomacy.invalidate();
    ctx.modals.warStats.invalidate();
    ctx.modals.objectives.invalidate();
    ctx.modals.victory.invalidate();
    ctx.minimap?.setGame?.(ctx.game, renderer);
    ctx.refresh();
  }

  function destroy() {
    techModalController.destroy?.();
    if (typeof document !== 'undefined' && document.body?.classList) {
      document.body.classList.remove('civ-rts-active');
    }
    selectionPanel.destroy();
    ctx.minimap?.destroy?.();
    closeCivModelViewer();
    perfOverlay.destroy();
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keydown', onIdleMilitaryKey);
    if (root.parentNode) root.parentNode.removeChild(root);
  }

  function openModelViewer() {
    openCivModelViewer(ctx.game);
  }

  return {
    el: root,
    update,
    setGame,
    startBuild,
    triggerUnifiedAction: buildPanel.triggerUnifiedAction,
    openModelViewer,
    setUnifiedTab: buildPanel.setUnifiedTab,
    getActiveUnifiedTab: buildPanel.getUnifiedTab,
    isTechTreeOpen: () => ctx.modals.tech.isOpen(),
    isDiplomacyOpen: () => ctx.modals.diplomacy.isOpen(),
    isSkirmishOpen: () => ctx.modals.skirmish.isOpen(),
    openTechTree: ctx.modals.tech.open,
    closeTechTree: ctx.modals.tech.close,
    toggleTechTree: ctx.modals.tech.toggle,
    openDiplomacy: ctx.modals.diplomacy.open,
    closeDiplomacy: ctx.modals.diplomacy.close,
    toggleDiplomacy: ctx.modals.diplomacy.toggle,
    openWarStats: ctx.modals.warStats.open,
    closeWarStats: ctx.modals.warStats.close,
    toggleWarStats: ctx.modals.warStats.toggle,
    openSkirmish: ctx.modals.skirmish.open,
    closeSkirmish: ctx.modals.skirmish.close,
    toggleSkirmish: ctx.modals.skirmish.toggle,
    openObjectives: ctx.modals.objectives.open,
    closeObjectives: ctx.modals.objectives.close,
    toggleObjectives: ctx.modals.objectives.toggle,
    openVictorySummary: ctx.modals.victory.open,
    closeVictorySummary: ctx.modals.victory.close,
    toggleVictorySummary: ctx.modals.victory.toggle,
    cycleIdleMilitary,
    pushAlertFlare,
    perfOverlay,
    destroy,
  };
}
