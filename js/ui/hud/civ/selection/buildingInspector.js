/** Selected building: status, rally, queue, special actions and train grid. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { CIV_UNIT_TYPES } from '../../../../config/civ/civUnits.js';
import { makeCampaignCommandButton } from '../commandButton.js';
import { BARTER_BATCH_SIZE } from '../../../../simulation/civ/economy/civStorage.js';
import {
  BUILDING_BY_ID,
  ERA_BY_ID,
  EXTRA_TRAIN_UNITS_BY_BUILDING,
  TECH_BY_ID,
  UNIT_BY_ID,
} from '../data.js';

import {
  canAfford,
  formatCostCompact,
  getFactionBadgeMeta,
  isUnitDefFirearms,
  isUnitDefMounted,
} from '../format.js';
import { appendCostChips, appendIllustratedBuildingIcon } from '../icons.js';
import { appendIllustratedUnitIcon } from '../portraits.js';
import { findBestEnemyTarget } from '../viewModels.js';
import { viewerFactionId } from '../../../../renderer/civ/viewerFaction.js';

const GATE_BUILDING_IDS = new Set(['wall_gate', 'palisade_gate', 'gatehouse']);
const GATE_MODE_OPTIONS = Object.freeze([
  { id: 'auto', label: 'Auto', title: 'Opens for friendly units, blocks enemies' },
  { id: 'open', label: 'Open', title: 'Keep gate open for passage' },
  { id: 'locked', label: 'Locked', title: 'Lock gate to block all units' },
]);
const BARTER_TRADE_RESOURCES = Object.freeze(['food', 'wood', 'stone', 'iron', 'oil']);

function isGateBuilding(bld) {
  return Boolean(bld && (GATE_BUILDING_IDS.has(bld.typeId) || bld.isGate === true));
}

/**
 * Queue up to `count` units cleanly via the game's existing `civTrain` command.
 * Stops at the first refusal (pop cap / resources / lock) with zero partial leaks.
 */
export function batchTrainUnits(game, buildingId, unitTypeId, count = 5) {
  const n = Math.max(1, Math.min(20, Math.floor(Number(count) || 5)));
  let queued = 0;
  let lastResult = null;
  if (!game || typeof game.civTrain !== 'function') {
    return { queued: 0, lastResult: { ok: false, reason: 'no_train_fn' } };
  }
  for (let i = 0; i < n; i++) {
    const res = game.civTrain(buildingId, unitTypeId);
    lastResult = res;
    if (!res || res.ok === false) break;
    queued++;
  }
  return { queued, lastResult };
}

export function renderBuilding(ctx, view) {
  const {
    selBody,
    restoreScroll,
    state,
    faction,
    stockpile,
    unlockedSet,
    eraIdx,
    isCampaignSel,
    bld,
    allUnits,
    curTick,
    armCampaignOrder,
    orders,
  } = view;

    const def = BUILDING_BY_ID[bld.typeId];
    const playerFactionId = faction?.id ?? viewerFactionId();
    const isPlayerOwned = bld.factionId === playerFactionId;
    const maxHp = Number(bld.maxHp ?? def?.hp) || 100;
    const curHp = Math.max(0, Math.round(Number(bld.hp ?? maxHp)));
    const hpPct = Math.max(0, Math.min(100, (curHp / Math.max(1, maxHp)) * 100));

    const appendCancelBuildingControl = (parent) => {
      if (!isPlayerOwned) return;
      const cancelRow = document.createElement('div');
      cancelRow.className = 'civ-queue-qol-row civ-cancel-bld-row';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'civ-cmd-btn civ-cancel-bld-btn';
      cancelBtn.dataset.action = 'cancel-building';
      cancelBtn.textContent = 'Cancel & Refund';
      cancelBtn.title = 'Cancel construction and refund invested resources';
      const hasCancelCmd = typeof ctx.game?.civCancelBuilding === 'function';
      if (!hasCancelCmd) cancelBtn.disabled = true;
      cancelBtn.addEventListener('click', () => {
        if (typeof ctx.game?.civCancelBuilding !== 'function') return;
        const res = ctx.game.civCancelBuilding(bld.id);
        if (res && res.ok === false) return;
        playCivSfx('select');
        ctx.invalidateSelection();
        ctx.refresh();
      });
      cancelRow.appendChild(cancelBtn);
      parent.appendChild(cancelRow);
    };

    const isProdBld = (Array.isArray(def?.trainsUnits) && def.trainsUnits.length > 0) ||
      (EXTRA_TRAIN_UNITS_BY_BUILDING[bld.typeId]?.length > 0);
    const rx = bld.rallyPoint?.x ?? bld.rallyX;
    const ry = bld.rallyPoint?.y ?? bld.rallyY;

    if (isCampaignSel) {
      const bHead = document.createElement('div');
      bHead.className = 'campaign-bld-head';

      const bThumb = document.createElement('div');
      bThumb.className = 'campaign-bld-thumb';
      appendIllustratedBuildingIcon(bThumb, bld.typeId, def, eraIdx);

      const bInfo = document.createElement('div');
      bInfo.className = 'campaign-bld-info';

      const bTop = document.createElement('div');
      bTop.className = 'campaign-bld-title-row';
      const title = document.createElement('div');
      title.className = 'campaign-sel-title';
      title.textContent = def ? def.name : bld.typeId;
      const hpChip = document.createElement('span');
      hpChip.className = 'campaign-bld-hp-text';
      hpChip.textContent = `HP ${curHp}/${maxHp}`;
      bTop.append(title, hpChip);

      const hpBar = document.createElement('div');
      hpBar.className = 'civ-hp-bar campaign-bld-hp-bar';
      const hpFill = document.createElement('div');
      hpFill.className = 'civ-hp-fill';
      hpFill.style.width = `${hpPct.toFixed(1)}%`;
      hpBar.appendChild(hpFill);

      bInfo.append(bTop, hpBar);

      if (!bld.completed) {
        const work = Number(def?.buildWork) || 100;
        const pct = Math.min(100, Math.round(((Number(bld.buildProgress) || 0) / Math.max(1, work)) * 100));
        const stEl = document.createElement('div');
        stEl.className = 'civ-sel-hint';
        stEl.textContent = `Under construction (${pct}%) — Right-click with villagers to build.`;
        bInfo.appendChild(stEl);
        bHead.append(bThumb, bInfo);
        selBody.appendChild(bHead);
        appendCancelBuildingControl(selBody);
        restoreScroll();
        return;
      }

      if (isProdBld || (Number.isFinite(rx) && Number.isFinite(ry))) {
        const rallyEl = document.createElement('div');
        rallyEl.className = 'civ-sel-hint civ-rally-line';
        rallyEl.textContent = Number.isFinite(rx) && Number.isFinite(ry)
          ? `🚩 Rally: (${Math.round(rx)}, ${Math.round(ry)})`
          : '🚩 Rally: Default';
        bInfo.appendChild(rallyEl);
      }

      bHead.append(bThumb, bInfo);

      if (typeof ctx.game?.civSetRally === 'function' || typeof ctx.game?.dispatch === 'function') {
        const bActions = document.createElement('div');
        bActions.className = 'campaign-bld-actions';
        const gpBtn = makeCampaignCommandButton(
          'gather-point',
          'Set Rally',
          'Set Gathering Point — then click the map where new units should gather',
          () => armCampaignOrder({ kind: 'gather-point', buildingId: bld.id, unitIds: [] }),
        );
        gpBtn.classList.add('campaign-bld-rally-btn');
        gpBtn.classList.toggle('active', orders.getArmed()?.kind === 'gather-point' && orders.getArmed()?.buildingId === bld.id);
        bActions.appendChild(gpBtn);
        bHead.appendChild(bActions);
      }

      selBody.appendChild(bHead);
    } else {
      const title = document.createElement('div');
      title.className = 'civ-sel-summary';
      title.textContent = `${def ? def.name : bld.typeId} — HP ${curHp}/${maxHp}`;
      selBody.appendChild(title);

      const hpBar = document.createElement('div');
      hpBar.className = 'civ-hp-bar';
      const hpFill = document.createElement('div');
      hpFill.className = 'civ-hp-fill';
      hpFill.style.width = `${hpPct.toFixed(1)}%`;
      hpBar.appendChild(hpFill);
      selBody.appendChild(hpBar);

      if (!bld.completed) {
        const work = Number(def?.buildWork) || 100;
        const pct = Math.min(100, Math.round(((Number(bld.buildProgress) || 0) / Math.max(1, work)) * 100));
        const stEl = document.createElement('div');
        stEl.className = 'civ-sel-hint';
        stEl.textContent = `Under construction (${pct}%) — Right-click with villagers to build.`;
        selBody.appendChild(stEl);
        appendCancelBuildingControl(selBody);
        restoreScroll();
        return;
      }

      if (isProdBld || (Number.isFinite(rx) && Number.isFinite(ry))) {
        const rallyEl = document.createElement('div');
        rallyEl.className = 'civ-sel-hint civ-rally-line';
        rallyEl.textContent = Number.isFinite(rx) && Number.isFinite(ry)
          ? `🚩 Rally: (${Math.round(rx)}, ${Math.round(ry)})`
          : '🚩 Rally: Default';
        selBody.appendChild(rallyEl);
      }
    }

    // Garrison status & Ungarrison control (0 A.D. GarrisonHolder; sim field is `bld.garrisonIds`).
    const garrisonList = Array.isArray(bld.garrisonIds)
      ? bld.garrisonIds
      : (Array.isArray(bld.garrisonedIds) ? bld.garrisonedIds : null);
    if (garrisonList) {
      const gCap = Number.isFinite(bld.garrisonCapacity)
        ? bld.garrisonCapacity
        : (Number.isFinite(def?.garrisonCapacity) ? def.garrisonCapacity : null);
      const gRow = document.createElement('div');
      gRow.className = 'civ-context-actions civ-garrison-row';
      gRow.dataset.control = 'garrison-status';

      const gChip = document.createElement('span');
      gChip.className = 'civ-meta-tag';
      gChip.dataset.control = 'garrison-count';
      gChip.textContent = gCap != null
        ? 'Garrison: ' + garrisonList.length + '/' + gCap
        : 'Garrison: ' + garrisonList.length;
      gRow.appendChild(gChip);

      if (garrisonList.length > 0 && isPlayerOwned) {
        const uBtn = document.createElement('button');
        uBtn.type = 'button';
        uBtn.className = 'civ-mini-btn civ-context-btn';
        uBtn.dataset.action = 'ungarrison';
        uBtn.textContent = 'Ungarrison';
        uBtn.title = 'Eject all garrisoned units around this building';
        const hasUngarrisonCmd = typeof ctx.game?.civUngarrison === 'function'
          || typeof ctx.game?.dispatch === 'function';
        if (!hasUngarrisonCmd) uBtn.disabled = true;
        uBtn.addEventListener('click', () => {
          let res;
          if (typeof ctx.game?.civUngarrison === 'function') {
            res = ctx.game.civUngarrison(bld.id);
          } else if (typeof ctx.game?.dispatch === 'function') {
            res = ctx.game.dispatch('civUngarrison', { buildingId: bld.id });
          } else {
            return;
          }
          if (res && res.ok === false) return;
          playCivSfx('select');
          ctx.invalidateSelection();
          ctx.refresh();
        });
        gRow.appendChild(uBtn);
      }

      selBody.appendChild(gRow);
    }

    // Gate mode toggle ('auto' | 'open' | 'locked').
    if (isGateBuilding(bld) && isPlayerOwned) {
      const gateRow = document.createElement('div');
      gateRow.className = 'civ-context-actions civ-gate-mode-row';
      gateRow.dataset.control = 'gate-mode';

      const gateLbl = document.createElement('span');
      gateLbl.className = 'civ-stance-label';
      gateLbl.textContent = 'Gate';
      gateRow.appendChild(gateLbl);

      const curMode = bld.gateMode === 'open' || bld.gateMode === 'locked' ? bld.gateMode : 'auto';
      const hasGateCmd = typeof ctx.game?.civSetGateMode === 'function';
      for (let i = 0; i < GATE_MODE_OPTIONS.length; i++) {
        const opt = GATE_MODE_OPTIONS[i];
        const gBtn = document.createElement('button');
        gBtn.type = 'button';
        gBtn.className = curMode === opt.id ? 'civ-mini-btn active is-active' : 'civ-mini-btn';
        gBtn.dataset.action = 'set-gate-mode';
        gBtn.dataset.gateMode = opt.id;
        gBtn.textContent = opt.label;
        gBtn.title = opt.title;
        if (!hasGateCmd) gBtn.disabled = true;
        gBtn.addEventListener('click', () => {
          if (typeof ctx.game?.civSetGateMode !== 'function') return;
          const res = ctx.game.civSetGateMode(bld.id, opt.id);
          if (res && res.ok === false) return;
          playCivSfx('select');
          ctx.invalidateSelection();
          ctx.refresh();
        });
        gateRow.appendChild(gBtn);
      }

      selBody.appendChild(gateRow);
    }

    if (Array.isArray(bld.trainQueue) && bld.trainQueue.length > 0) {
      const qRow = document.createElement('div');
      qRow.className = 'civ-queue-row';
      for (let i = 0; i < bld.trainQueue.length; i++) {
        const q = bld.trainQueue[i];
        const uDef = UNIT_BY_ID[q.typeId];
        const chip = document.createElement('span');
        chip.className = 'civ-queue-chip';
        if (i === 0 && q.totalTicks > 0) {
          const pct = Math.max(0, Math.min(100, Math.round((1 - q.remainingTicks / q.totalTicks) * 100)));
          chip.textContent = `${uDef ? uDef.name : q.typeId} ${pct}%`;
        } else {
          chip.textContent = uDef ? uDef.name : q.typeId;
        }
        qRow.appendChild(chip);
      }
      selBody.appendChild(qRow);
    }

    // Dynamically gather trainable units including Naval & Air units when defined/unlocked
    const baseTrainable = Array.isArray(def?.trainsUnits)
      ? def.trainsUnits
      : (EXTRA_TRAIN_UNITS_BY_BUILDING[bld.typeId] || []);
    const extraForBld = CIV_UNIT_TYPES
      .filter((u) => u.trainBuilding === bld.typeId && !baseTrainable.includes(u.id))
      .map((u) => u.id);
    const trainable = [...baseTrainable, ...extraForBld];

    if (bld.typeId === 'train_station' || bld.typeId === 'bus_depot' || bld.typeId === 'market') {
      const segs = Array.isArray(state?.splineNet?.segments) ? state.splineNet.segments : [];
      const vehs = Array.isArray(state?.splineNet?.vehicles) ? state.splineNet.vehicles : [];
      const wantKind = bld.typeId === 'train_station' ? 'rail' : (bld.typeId === 'bus_depot' ? 'road' : null);
      const activeSegs = wantKind ? segs.filter((s) => s && s.kind === wantKind).length : segs.length;
      const connectedVehs = wantKind ? vehs.filter((v) => v && v.kind === wantKind) : vehs;
      const tradeUnits = bld.typeId === 'market'
        ? allUnits.filter((u) => u && u.factionId === bld.factionId && u.action !== 'dead' && (u.typeId === 'trade_cart' || u.typeId === 'bullock_cart' || u.typeId === 'merchant_truck')).length
        : 0;
      const totalConnected = connectedVehs.length + tradeUnits;
      let onboard = 0;
      for (let vi = 0; vi < connectedVehs.length; vi++) {
        const v = connectedVehs[vi];
        onboard += Array.isArray(v?.passengers) ? v.passengers.length : (Number(v?.passengerCount) || 0);
      }
      const explicitRate = Number(bld.goldPerMin ?? bld.cargoRate ?? bld.transitGoldRate);
      const goldCargoRate = Number.isFinite(explicitRate) && explicitRate > 0
        ? Math.round(explicitRate)
        : (connectedVehs.length * (wantKind === 'rail' ? 18 : 10) + tradeUnits * 12 + onboard * 2);

      const routeCard = document.createElement('div');
      routeCard.className = 'civ-transit-route-summary';
      routeCard.dataset.buildingType = bld.typeId;

      const rHead = document.createElement('div');
      rHead.className = 'civ-transit-route-head';
      rHead.textContent = '🛤️ Transit Route Summary';

      const rGrid = document.createElement('div');
      rGrid.className = 'civ-transit-route-grid';
      const segStat = document.createElement('span');
      segStat.textContent = `Segments: ${activeSegs}`;
      const vehStat = document.createElement('span');
      vehStat.textContent = `Vehicles: ${totalConnected}`;
      const rateStat = document.createElement('span');
      rateStat.textContent = `Rate: +${goldCargoRate} 🪙/min`;
      rGrid.append(segStat, vehStat, rateStat);

      routeCard.append(rHead, rGrid);
      selBody.appendChild(routeCard);
    }

    // Market Barter panel (read-only view of `state.civBarterPrices`; dispatches `civBarterTrade`).
    if (bld.typeId === 'market' && bld.completed && isPlayerOwned) {
      const prices = state?.civBarterPrices && typeof state.civBarterPrices === 'object'
        ? state.civBarterPrices
        : {};
      const amount = BARTER_BATCH_SIZE;
      const hasBarterCmd = typeof ctx.game?.civBarterTrade === 'function'
        || typeof ctx.game?.dispatch === 'function';

      const barterCard = document.createElement('div');
      barterCard.className = 'civ-barter-panel';
      barterCard.dataset.control = 'market-barter';

      const bTitle = document.createElement('div');
      bTitle.className = 'civ-transit-route-head';
      bTitle.textContent = '⚖️ Market Barter';
      barterCard.appendChild(bTitle);

      const triggerBarter = (sellRes, buyRes) => {
        let res;
        if (typeof ctx.game?.civBarterTrade === 'function') {
          res = ctx.game.civBarterTrade(sellRes, buyRes, amount);
        } else if (typeof ctx.game?.dispatch === 'function') {
          res = ctx.game.dispatch('civBarterTrade', { sellRes, buyRes, amount });
        } else {
          return;
        }
        if (res && res.ok === false) return;
        playCivSfx('select');
        ctx.invalidateSelection();
        ctx.refresh();
      };

      for (let i = 0; i < BARTER_TRADE_RESOURCES.length; i++) {
        const resId = BARTER_TRADE_RESOURCES[i];
        const pct = Number.isFinite(Number(prices[resId])) ? Math.round(Number(prices[resId])) : 100;
        const row = document.createElement('div');
        row.className = 'civ-stance-row civ-barter-row';

        const lbl = document.createElement('span');
        lbl.className = 'civ-stance-label';
        lbl.textContent = resId + ' (' + pct + '%)';

        const sellBtn = document.createElement('button');
        sellBtn.type = 'button';
        sellBtn.className = 'civ-mini-btn';
        sellBtn.dataset.action = 'barter-trade';
        sellBtn.dataset.barterSide = 'sell';
        sellBtn.dataset.sellRes = resId;
        sellBtn.dataset.buyRes = 'gold';
        sellBtn.dataset.amount = String(amount);
        sellBtn.textContent = 'Sell ' + amount;
        sellBtn.title = 'Sell ' + amount + ' ' + resId + ' for gold';
        if (!hasBarterCmd) sellBtn.disabled = true;
        sellBtn.addEventListener('click', () => triggerBarter(resId, 'gold'));

        const buyBtn = document.createElement('button');
        buyBtn.type = 'button';
        buyBtn.className = 'civ-mini-btn';
        buyBtn.dataset.action = 'barter-trade';
        buyBtn.dataset.barterSide = 'buy';
        buyBtn.dataset.sellRes = 'gold';
        buyBtn.dataset.buyRes = resId;
        buyBtn.dataset.amount = String(amount);
        buyBtn.textContent = 'Buy ' + amount;
        buyBtn.title = 'Spend ' + amount + ' gold to buy ' + resId;
        if (!hasBarterCmd) buyBtn.disabled = true;
        buyBtn.addEventListener('click', () => triggerBarter('gold', resId));

        row.append(lbl, sellBtn, buyBtn);
        barterCard.appendChild(row);
      }

      selBody.appendChild(barterCard);
    }

    if (bld.typeId === 'missile_silo') {
      const missileCd = Math.max(0, Math.ceil(Number(
        bld.missileCooldownUntilTick != null
          ? Number(bld.missileCooldownUntilTick) - curTick
          : (bld.missileCooldown ?? bld.cooldown ?? bld.cooldownTicks)
      ) || 0));
      const missileCost = def?.missileCost || { gold: 150, iron: 100 };
      const affordOk = canAfford(stockpile, missileCost);
      const target = findBestEnemyTarget(state, Number(bld.x) || 0, Number(bld.y) || 0, { preferPriorityBuilding: true });

      const siloBar = document.createElement('div');
      siloBar.className = 'civ-context-actions';
      siloBar.dataset.control = 'missile-silo-actions';

      const statusChip = document.createElement('span');
      statusChip.className = `civ-meta-tag ${missileCd > 0 ? 'civ-supply-low' : 'civ-supply-ok'}`;
      statusChip.dataset.control = 'missile-silo-status';
      statusChip.textContent = missileCd > 0
        ? `⏳ Cooldown: ${missileCd}`
        : `Ready • Cost: ${formatCostCompact(missileCost)}`;

      const launchBtn = document.createElement('button');
      launchBtn.type = 'button';
      launchBtn.className = 'civ-mini-btn civ-context-btn';
      launchBtn.dataset.siloAction = 'launch-missile';
      launchBtn.textContent = '🚀 Launch Missile';
      launchBtn.disabled = missileCd > 0 || !target || !affordOk;
      launchBtn.title = !target
        ? 'No enemy target detected'
        : missileCd > 0
          ? `Silo reloading (${missileCd} ticks remaining)`
          : !affordOk
            ? `Requires ${formatCostCompact(missileCost)}`
            : `Strike ${target.label} at (${target.x}, ${target.y})`;
      launchBtn.addEventListener('click', () => {
        if (!target) return;
        if (typeof ctx.game?.dispatch === 'function') {
          ctx.game.dispatch('civLaunchMissile', { siloId: bld.id, x: target.x, y: target.y });
        } else if (typeof ctx.game?.civLaunchMissile === 'function') {
          ctx.game.civLaunchMissile(bld.id, target.x, target.y);
        } else {
          return;
        }
        playCivSfx('order');
        ctx.invalidateSelection();
        ctx.refresh();
      });

      siloBar.append(statusChip, launchBtn);
      selBody.appendChild(siloBar);
    }

    if (trainable.length > 0) {
      const trainGrid = document.createElement('div');
      trainGrid.className = isCampaignSel ? 'civ-cmd-grid campaign-train-grid' : 'civ-cmd-grid';
      trainGrid.style.marginTop = isCampaignSel ? '5px' : '6px';
      const bldFactionColor = faction?.color || getFactionBadgeMeta(bld.factionId).color;
      const orderedTrainable = trainable
        .filter((uid) => {
          const u = UNIT_BY_ID[uid];
          if (!u || u.battleLabOnly) return false;
          const uEra = Number.isFinite(u.eraMin) ? u.eraMin : (ERA_BY_ID[u.eraId]?.index ?? 0);
          return uEra <= eraIdx;
        })
        .sort((a, b) => {
          const ua = UNIT_BY_ID[a], ub = UNIT_BY_ID[b];
          const ea = Number.isFinite(ua?.eraMin) ? ua.eraMin : (ERA_BY_ID[ua?.eraId]?.index ?? 0);
          const eb = Number.isFinite(ub?.eraMin) ? ub.eraMin : (ERA_BY_ID[ub?.eraId]?.index ?? 0);
          return eb - ea;
        });
      for (let i = 0; i < orderedTrainable.length; i++) {
        const uid = orderedTrainable[i];
        const uDef = UNIT_BY_ID[uid];
        if (!uDef) continue;
        const reqEra = Number.isFinite(uDef.eraMin) ? uDef.eraMin : (ERA_BY_ID[uDef.eraId]?.index ?? 0);
        const eraOk = eraIdx >= reqEra;
        const techOk = !uDef.techReq || unlockedSet.has(uDef.techReq);
        if (reqEra < eraIdx && !techOk) continue;
        const affordOk = canAfford(stockpile, uDef.cost);

        const tBtn = document.createElement('button');
        tBtn.type = 'button';
        tBtn.className = isCampaignSel ? 'civ-cmd-btn campaign-train-card' : 'civ-cmd-btn';
        tBtn.dataset.unitId = uDef.id;
        tBtn.disabled = !(eraOk && techOk && affordOk);
        const isMounted = isUnitDefMounted(uDef);
        const isFirearms = isUnitDefFirearms(uDef);
        const reqTechDef = uDef.techReq ? TECH_BY_ID[uDef.techReq] : null;
        const reqEraName = ERA_BY_ID[uDef.eraId]?.name || uDef.eraId;
        const tagParts = [];
        if (isMounted) tagParts.push('Mounted');
        if (isFirearms) tagParts.push('Firearms');
        const tagSuffix = tagParts.length ? ` [${tagParts.join(' • ')}]` : '';

        let lockReasonShort = '';
        if (!eraOk) {
          lockReasonShort = `Req: ${reqEraName}`;
          tBtn.dataset.lockReason = 'era';
          tBtn.title = `${uDef.name}${tagSuffix} — Cost: ${formatCostCompact(uDef.cost)} — Locked: Requires ${reqEraName}${reqTechDef ? ` & Tech: ${reqTechDef.name} attack attack` : ''}`;
        } else if (!techOk) {
          lockReasonShort = `Tech: ${reqTechDef?.name || uDef.techReq}`;
          tBtn.dataset.lockReason = 'tech';
          tBtn.title = `${uDef.name}${tagSuffix} — Cost: ${formatCostCompact(uDef.cost)} — Locked: Research ${reqTechDef?.name || uDef.techReq}${reqTechDef?.desc ? ` (${reqTechDef.desc}) attack attack` : ''}`;
        } else if (!affordOk) {
          lockReasonShort = 'Need resources';
          tBtn.dataset.lockReason = 'cost';
          tBtn.title = `${uDef.name}${tagSuffix} — Insufficient resources (Cost: ${formatCostCompact(uDef.cost)}) — ${uDef.desc}`;
        } else {
          tBtn.title = `${uDef.name}${tagSuffix} — Cost: ${formatCostCompact(uDef.cost)} (Pop ${uDef.popCost}${reqTechDef ? ` • Unlocked by ${reqTechDef.name}` : ''}) — ${uDef.desc}`;
        }
        tBtn.setAttribute('aria-label', tBtn.title);

        if (isCampaignSel) {
          const topRow = document.createElement('span');
          topRow.className = 'campaign-train-top';

          const uThumb = document.createElement('span');
          uThumb.className = 'campaign-train-icon';
          appendIllustratedUnitIcon(uThumb, uDef.id, uDef.name, eraIdx, bldFactionColor);

          const titleWrap = document.createElement('span');
          titleWrap.className = 'campaign-train-title-wrap';
          const nEl = document.createElement('span');
          nEl.className = 'civ-cmd-name';
          nEl.textContent = `Train ${uDef.name}`;
          titleWrap.appendChild(nEl);

          if (isMounted || isFirearms) {
            const badgeRow = document.createElement('span');
            badgeRow.className = 'campaign-train-badges';
            if (isMounted) {
              const mb = document.createElement('span');
              mb.className = 'civ-hud-badge is-mounted';
              mb.textContent = 'Mounted';
              badgeRow.appendChild(mb);
            }
            if (isFirearms) {
              const fb = document.createElement('span');
              fb.className = 'civ-hud-badge is-firearms';
              fb.textContent = 'Firearms';
              badgeRow.appendChild(fb);
            }
            titleWrap.appendChild(badgeRow);
          }

          topRow.append(uThumb, titleWrap);

          const cEl = document.createElement('span');
          cEl.className = 'civ-cmd-cost campaign-train-costs';
          appendCostChips(cEl, uDef.cost, stockpile);

          tBtn.append(topRow, cEl);
          if (lockReasonShort) {
            const reasonEl = document.createElement('span');
            reasonEl.className = !eraOk || !techOk
              ? 'campaign-train-reason is-locked'
              : 'campaign-train-reason is-unaffordable';
            reasonEl.textContent = !eraOk || !techOk ? `🔒 ${lockReasonShort}` : lockReasonShort;
            tBtn.appendChild(reasonEl);
          }
        } else {
          const headRow = document.createElement('span');
          headRow.className = 'civ-cmd-head';
          const nEl = document.createElement('span');
          nEl.className = 'civ-cmd-name';
          nEl.textContent = `Train ${uDef.name}`;
          headRow.appendChild(nEl);

          if (isMounted) {
            const mb = document.createElement('span');
            mb.className = 'civ-hud-badge is-mounted';
            mb.textContent = 'Mounted';
            headRow.appendChild(mb);
          }
          if (isFirearms) {
            const fb = document.createElement('span');
            fb.className = 'civ-hud-badge is-firearms';
            fb.textContent = 'Firearms';
            headRow.appendChild(fb);
          }

          const cEl = document.createElement('span');
          cEl.className = 'civ-cmd-cost';
          cEl.textContent = formatCostCompact(uDef.cost);
          tBtn.append(headRow, cEl);
        }

        tBtn.addEventListener('click', (ev) => {
          if (ev?.shiftKey) {
            const { queued } = batchTrainUnits(ctx.game, bld.id, uDef.id, 5);
            if (queued > 0) {
              playCivSfx('select');
              ctx.invalidateSelection();
              ctx.refresh();
            }
            return;
          }
          const res = ctx.game?.civTrain?.(bld.id, uDef.id);
          if (res && res.ok !== false) {
            playCivSfx('select');
            ctx.invalidateSelection();
            ctx.refresh();
          }
        });
        trainGrid.appendChild(tBtn);
      }
      selBody.appendChild(trainGrid);
      if (trainable.length > 0 && bld.completed) {
        const qolRow = document.createElement('div');
        qolRow.className = 'civ-queue-qol-row';
        const defaultType = bld.autoQueueTypeId && trainable.includes(bld.autoQueueTypeId)
          ? bld.autoQueueTypeId
          : trainable[0];
        const batchBtn = document.createElement('button');
        batchBtn.type = 'button';
        batchBtn.className = 'civ-cmd-btn civ-batch-btn';
        batchBtn.textContent = "×5 " + (UNIT_BY_ID[defaultType]?.name || defaultType);
        batchBtn.title = 'Queue up to 5 units (or Shift+click any unit)';
        batchBtn.addEventListener('click', () => {
          const { queued } = batchTrainUnits(ctx.game, bld.id, defaultType, 5);
          if (queued > 0) {
            playCivSfx('select');
            ctx.invalidateSelection();
            ctx.refresh();
          }
        });
        const autoBtn = document.createElement('button');
        autoBtn.type = 'button';
        const autoOn = Boolean(bld.autoQueueTypeId);
        autoBtn.className = autoOn ? 'civ-cmd-btn civ-autoq-btn is-active' : 'civ-cmd-btn civ-autoq-btn';
        autoBtn.textContent = autoOn ? "Auto: " + (UNIT_BY_ID[bld.autoQueueTypeId]?.name || bld.autoQueueTypeId) : "Auto-Queue: Off";
        autoBtn.title = 'Automatically repeat training when queue empties';
        const hasAutoCmd = typeof ctx.game?.civSetAutoQueue === 'function';
        if (!hasAutoCmd) autoBtn.disabled = true;
        autoBtn.addEventListener('click', () => {
          if (typeof ctx.game?.civSetAutoQueue !== 'function') return;
          const next = bld.autoQueueTypeId ? null : defaultType;
          const res = ctx.game.civSetAutoQueue(bld.id, next);
          if (res && res.ok === false) return;
          playCivSfx('select');
          ctx.invalidateSelection();
          ctx.refresh();
        });
        qolRow.append(batchBtn, autoBtn);
        selBody.appendChild(qolRow);
      }
    } else {
      const hint = document.createElement('div');
      hint.className = 'civ-sel-hint';
      hint.textContent = def?.desc || 'Civilization structure.';
      selBody.appendChild(hint);
    }
    restoreScroll();
    return;
}
