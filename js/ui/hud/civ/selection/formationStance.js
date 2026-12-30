/** Formation and stance buttons under a unit selection. */

import { playCivSfx } from '../../../../audio/civSfx.js';
import { FORMATION_OPTIONS, STANCE_OPTIONS } from '../data.js';
import { isMilitaryUnit } from '../format.js';
import { viewerFactionId } from '../../../../renderer/civ/viewerFaction.js';

const STANCE_TITLES = Object.freeze({
  aggressive: 'Engage nearby enemies and pursue',
  defensive: 'Engage enemies within sight, hold position after',
  stand_ground: 'Hold position and attack only in range',
  passive: 'Do not automatically engage enemies',
  violent: 'Actively seek and pursue any enemy',
});

function findNearestFriendlyBuilding(state, unit, factionId) {
  const blds = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  let best = null;
  let bestD2 = Infinity;
  const ux = Number(unit?.x) || 0;
  const uy = Number(unit?.y) || 0;
  for (let i = 0; i < blds.length; i++) {
    const b = blds[i];
    if (!b || !b.completed || b.factionId !== factionId || (b.hp !== undefined && Number(b.hp) <= 0)) continue;
    const cap = Number.isFinite(b.garrisonCapacity) ? b.garrisonCapacity : 10;
    const count = Array.isArray(b.garrisonIds) ? b.garrisonIds.length : 0;
    if (count >= cap) continue;
    const dx = (Number(b.x) || 0) - ux;
    const dy = (Number(b.y) || 0) - uy;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = b;
    }
  }
  return best;
}

export function createFormationStance(ctx) {
  const { rtsController } = ctx;

  function appendFormationAndStanceControls(parent, selectedUnits) {
    const milUnits = selectedUnits.filter((u) => isMilitaryUnit(u));
    if (milUnits.length === 0) return;

    const block = document.createElement('div');
    block.className = 'civ-stance-block';

    const activeFormation = rtsController?.activeFormation || 'line';
    const fRow = document.createElement('div');
    fRow.className = 'civ-stance-row';
    const fLbl = document.createElement('span');
    fLbl.className = 'civ-stance-label';
    fLbl.textContent = 'Formation';
    fRow.appendChild(fLbl);
    for (let i = 0; i < FORMATION_OPTIONS.length; i++) {
      const opt = FORMATION_OPTIONS[i];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'civ-mini-btn';
      b.dataset.formation = opt.id;
      b.classList.toggle('active', activeFormation === opt.id);
      b.textContent = opt.label;
      b.addEventListener('click', () => {
        rtsController?.setFormation?.(opt.id);
        const unitIds = milUnits.map((u) => u.id);
        if (typeof ctx.game?.dispatch === 'function') {
          ctx.game.dispatch('civSetFormation', { unitIds, formation: opt.id });
        } else if (typeof ctx.game?.civSetFormation === 'function') {
          ctx.game.civSetFormation(unitIds, opt.id);
        }
        playCivSfx('select');
        ctx.invalidateSelection();
        ctx.refresh();
      });
      fRow.appendChild(b);
    }

    const activeStance = milUnits[0]?.stance || 'aggressive';
    const sRow = document.createElement('div');
    sRow.className = 'civ-stance-row civ-stance-row-stances';
    if (sRow.style) sRow.style.flexWrap = 'wrap';
    const sLbl = document.createElement('span');
    sLbl.className = 'civ-stance-label';
    sLbl.textContent = 'Stance';
    sRow.appendChild(sLbl);
    for (let i = 0; i < STANCE_OPTIONS.length; i++) {
      const opt = STANCE_OPTIONS[i];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'civ-mini-btn';
      b.dataset.stance = opt.id;
      b.classList.toggle('active', activeStance === opt.id);
      b.textContent = opt.label;
      if (STANCE_TITLES[opt.id]) b.title = STANCE_TITLES[opt.id];
      b.addEventListener('click', () => {
        rtsController?.setSelectedStance?.(opt.id);
        const unitIds = milUnits.map((u) => u.id);
        if (typeof ctx.game?.dispatch === 'function') {
          ctx.game.dispatch('civSetStance', { unitIds, stance: opt.id });
        } else if (typeof ctx.game?.civSetStance === 'function') {
          ctx.game.civSetStance(unitIds, opt.id);
        }
        playCivSfx('select');
        ctx.invalidateSelection();
        ctx.refresh();
      });
      sRow.appendChild(b);
    }

    block.append(fRow, sRow);

    const playerFactionId = ctx.getPlayerFaction?.()?.id ?? viewerFactionId();
    const garrisonable = milUnits.filter((u) => u.factionId === playerFactionId && u.insideBuildingId == null && u.action !== 'dead');
    const hasGarrisonCmd = typeof ctx.game?.civGarrison === 'function'
      || typeof ctx.game?.civOrder === 'function'
      || typeof ctx.game?.dispatch === 'function';
    if (garrisonable.length > 0 && hasGarrisonCmd) {
      const targetBld = findNearestFriendlyBuilding(ctx.game?.state, garrisonable[0], playerFactionId);
      if (targetBld) {
        const gRow = document.createElement('div');
        gRow.className = 'civ-stance-row';
        const gBtn = document.createElement('button');
        gBtn.type = 'button';
        gBtn.className = 'civ-mini-btn';
        gBtn.dataset.action = 'garrison';
        gBtn.textContent = 'Garrison';
        gBtn.title = 'Order selected units to garrison in the nearest friendly building';
        gBtn.addEventListener('click', () => {
          const unitIds = garrisonable.map((u) => u.id);
          if (typeof ctx.game?.civGarrison === 'function') {
            ctx.game.civGarrison(unitIds, targetBld.id);
          } else if (typeof ctx.game?.civOrder === 'function') {
            ctx.game.civOrder(unitIds, { type: 'garrison', buildingId: targetBld.id });
          } else if (typeof ctx.game?.dispatch === 'function') {
            ctx.game.dispatch('civOrder', { unitIds, order: { type: 'garrison', buildingId: targetBld.id } });
          }
          playCivSfx('select');
          ctx.invalidateSelection();
          ctx.refresh();
        });
        gRow.appendChild(gBtn);
        block.appendChild(gRow);
      }
    }

    parent.appendChild(block);
  }

  return appendFormationAndStanceControls;
}
