/**
 * Reusable selection profile card for the Singularity HUD bottom dock.
 * Creates DOM nodes once and patches text/src in place while the simulation runs.
 */
import { getUnitPortraitSrc } from './civ/portraits.js';
import { wildlifePortraitSrc } from './wildlifeInspector.js';

// Keep the same nodes while the simulation is running; only the values change.
export function createSelectionCard(parent, { onSelectType } = {}) {
  function part(tag, cls, host) {
    const node = document.createElement(tag);
    node.className = cls;
    host.appendChild(node);
    return node;
  }
  function text(node, value) {
    const str = String(value ?? '');
    if (node.textContent !== str) { node.textContent = str; node.title = str; }
  }
  const card = part('div', 'shud-profile', parent);
  const figure = part('div', 'shud-figure', card);
  const portrait = part('img', 'shud-portrait', figure);
  portrait.alt = '';
  const identity = part('div', 'shud-identity', card);
  const role = part('span', 'shud-role', identity);
  const name = part('strong', 'shud-name', identity);
  const health = part('div', 'shud-health', identity);
  const meter = part('meter', 'shud-meter', health);
  meter.setAttribute('aria-label', 'Health');
  const hp = part('b', 'shud-hp', health);
  const strip = part('div', 'shud-stats', card);
  const stats = Array.from({length: 3}, () => {
    const cell = part('div', 'shud-stat', strip);
    return [cell, part('span', '', cell), part('b', '', cell)];
  });
  // Multi-unit visual roster: one portrait tile per unit type with count badge on top.
  const roster = part('div', 'shud-group-roster', card);
  roster.hidden = true;
  roster.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-unit-type]');
    if (btn && onSelectType) onSelectType(btn.dataset.unitType);
  });
  const equipRow = part('div', 'shud-equip-row', card);
  equipRow.hidden = true;
  const task = part('div', 'shud-task', card);
  const taskBar = part('div', 'shud-task-bar', card);
  const taskFill = part('div', 'shud-task-fill', taskBar);
  taskBar.hidden = true;
  const carried = part('div', 'shud-carried', card);
  let lastRosterKey = '';
  let lastEquipKey = '';

  return (model, era) => {
    const show = !!(model.portraitUnit || model.portraitAnimal);
    card.hidden = !show;
    parent.classList.toggle('has-profile', show);
    if (!show) return;
    const groupTypes = Array.isArray(model.group?.types) && model.group.count > 1 ? model.group.types : null;
    card.classList.toggle('is-group', !!groupTypes);

    if (groupTypes) {
      figure.hidden = true;
      roster.hidden = false;
      const rKey = era + '|' + groupTypes.map((g) => g.typeId + ':' + g.count).join(',');
      if (rKey !== lastRosterKey) {
        lastRosterKey = rKey;
        roster.textContent = '';
        for (const g of groupTypes) {
          const tile = document.createElement('button');
          tile.type = 'button';
          tile.className = 'shud-group-tile';
          tile.dataset.unitType = g.typeId;
          tile.title = g.name + ' ×' + g.count + ' — click to select only ' + g.name;
          tile.setAttribute('aria-label', g.name + ', ' + g.count + ' selected');
          const countBadge = document.createElement('span');
          countBadge.className = 'shud-group-count';
          countBadge.textContent = '×' + g.count;
          tile.appendChild(countBadge);
          const src = getUnitPortraitSrc(g.typeId, era, undefined, g.sampleId);
          if (src) {
            const img = document.createElement('img');
            img.alt = '';
            img.src = src;
            tile.appendChild(img);
          }
          const lbl = document.createElement('span');
          lbl.className = 'shud-group-label';
          lbl.textContent = g.name;
          tile.appendChild(lbl);
          roster.appendChild(tile);
        }
      }
    } else {
      figure.hidden = false;
      roster.hidden = true;
      lastRosterKey = '';
      const src = model.portraitAnimal ? wildlifePortraitSrc(model.portraitAnimal)
        : getUnitPortraitSrc(model.portraitUnit.typeId, era, undefined, model.portraitUnit.id, model.portraitUnit.equipment);
      if (src && portrait.getAttribute('src') !== src) portrait.src = src;
      portrait.hidden = !src;
    }

    text(role, model.roleLabel || model.title);
    text(name, model.name);
    const current = Math.ceil(model.hp), max = Math.ceil(model.maxHp);
    health.hidden = !(max > 0);
    if (meter.max !== max) meter.max = max;
    if (meter.value !== current) meter.value = current;
    text(hp, current + '/' + max + ' HP');
    strip.hidden = !model.stats?.length || !!groupTypes;
    stats.forEach(([cell, key, val], i) => {
      const pair = model.stats?.[i];
      cell.hidden = !pair;
      if (pair) { text(key, pair[0]); text(val, pair[1]); }
    });
    const eqChips = Array.isArray(model.equipChips) && model.equipChips.length && !groupTypes ? model.equipChips : null;
    equipRow.hidden = !eqChips;
    if (eqChips) {
      const ek = eqChips.map((c) => c.slot + ':' + c.label + ':' + (c.tone || '')).join('|');
      if (ek !== lastEquipKey) {
        lastEquipKey = ek;
        equipRow.textContent = '';
        for (const c of eqChips) {
          const sp = document.createElement('span');
          sp.className = 'shud-eq-chip' + (c.tone ? ' is-' + c.tone : '');
          sp.title = c.title || (c.slot + ': ' + c.label);
          const b = document.createElement('b');
          b.textContent = c.slot;
          const v = document.createElement('span');
          v.textContent = c.label;
          sp.append(b, v);
          equipRow.appendChild(sp);
        }
      }
    } else {
      lastEquipKey = '';
    }
    text(task, model.task);
    const tp = model.taskProgress;
    const showTp = typeof tp === 'number' && Number.isFinite(tp);
    taskBar.hidden = !showTp;
    if (showTp) {
      const w = Math.max(0, Math.min(100, Math.round(tp))) + '%';
      if (taskFill.style.width !== w) taskFill.style.width = w;
    }
    text(carried, model.carry);
  };
}
