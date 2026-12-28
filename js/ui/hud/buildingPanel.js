import { CIV_BUILDING_BY_ID, CIV_UNIT_BY_ID } from '../../config/civ/civUnits.js';
import { CIV_WEAPON_BY_ID } from '../../config/civ/civWeapons.js';
import { campaignTechById } from '../../config/civ/campaignResearch.js';
import { getBuildingTrainRoster } from '../../config/progression/techUnlockRegistry.js';
import { ARMORY_PICKUP_BUILDINGS, getCraftableGearForBuilding } from '../../simulation/civ/economy/civArmory.js';
import { getFactionStorageSummary } from '../../simulation/civ/economy/civStorage.js';
import { resolveBuildingPaintedPath } from './civ/icons.js';
import { getUnitPortraitSrc } from './civ/portraits.js';
import { preloadUnitSpritesForTypes } from '../../renderer/civ/civUnitSprites.js';

// 96x80 world-model portraits for the types without a painted manifest entry.
const modelPortraits = [
  'air_defense_turret', 'arcology', 'brick_apartment', 'drone_hangar', 'military_airfield', 'missile_silo',
  'quarry_camp', 'research_hall', 'siege_tank_factory', 'singularity_core_site', 'wonder_colosseum',
  'wonder_colossus', 'wonder_pyramids', 'wonder_supercollider', 'wonder_terracotta_army', 'wonder_versailles',
];

// 24px cells in building-orders.png, shared by the action deck and running tasks.
const tiles = {
  flint: 0, basket: 1, worker_tools: 2, polearm: 3, cavalry_arms: 3, bow: 4, pick: 5,
  firearms: 6, siege_ordnance: 7, naval_ordnance: 7, air_ordnance: 8, armor: 9, craft: 10,
  research: 11, gold: 12, iron: 13, oil: 14, science: 15, compute: 16, wonder: 17, defense: 18,
  air: 19, industry: 20, grain: 21, coal: 22, ship: 23, wood: 24, food: 25, stone: 26,
  villagers: 27, clothes: 28, club: 29, melee_shock: 30, rally: 31, deselect: 32, help_build: 33,
  craft_cancel_last: 34, craft_clear: 35, storage: 36, hp: 37, wait: 38, ready: 39,
};
const itemArt = {
  tool_flint_scrapers: 'flint', tool_bronze_picks: 'pick', tool_iron_implements: 'pick',
  tool_precision_machined: 'industry', wpn_wooden_club: 'club', wpn_flint_club: 'club',
  wpn_steel_crossbow_warbow: 'bow', wpn_shaped_charge_rocket: 'air_ordnance',
};
const gearArt = item => itemArt[item.id] || (item.kind === 'armor' ? 'armor' : item.track);
const label = id => String(id || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const percent = (value, total) => Math.max(0, Math.min(100, Math.round(100 * value / Math.max(1, total))));
const progress = job => percent((job.totalTicks || 0) - (job.remainingTicks || 0), job.totalTicks || 1);
const shortfall = (stock, cost) => Object.entries(cost || {}).filter(([k, n]) => (stock[k] || 0) < n);

function passiveTask(b, def, canTrain, canCraft) {
  if (def.attack && b.attackCooldown > 0) return ['armor', 'Defending', 'Reloading'];
  if (canTrain || canCraft) return [canTrain ? 'villagers' : 'craft', 'Idle', canTrain ? 'Ready to train' : 'Ready to craft'];
  if (def.storageCapacity) return ['storage', 'Open', 'Receiving goods'];
  if (def.dropoffResources?.length) return ['storage', 'Drop-off', def.dropoffResources.map(label).join(', ')];
  if (def.attack) return ['armor', 'On guard', 'Range ' + def.attackRange];
  if (def.category === 'defense') return ['defense', 'Standing', 'Settlement defense'];
  if (def.sciencePerDay) return ['science', 'Research', '+' + def.sciencePerDay + ' science / day'];
  return ['ready', 'Operational', label(def.category)];
}

// Training includes its running head; crafting removes it from the queue on start.
export function buildingPanelModel(state, b, era) {
  const id = b.typeId;
  const def = CIV_BUILDING_BY_ID[id] || {};
  const faction = state.civFactions?.find(f => f?.id === b.factionId);
  const stock = faction?.stockpile || {};
  const done = b.completed !== false && (b.hp ?? def.hp) > 0;
  const capital = id === 'civic_center' || id === 'town_center';
  const roster = done ? getBuildingTrainRoster(def, faction, faction?.eraIndex ?? era) : { all: [] };
  const trainingOnly = id === 'barracks' && state.civBuildings.some(x =>
    x?.typeId === 'armory_workshop' && x.factionId === b.factionId && x.completed && x.hp > 0);
  const recipes = done && !trainingOnly && ARMORY_PICKUP_BUILDINGS.has(id) ? getCraftableGearForBuilding(id, faction) : [];
  const training = Array.isArray(b.trainQueue) ? b.trainQueue : Array.isArray(b.queue) ? b.queue : [];
  const queued = Array.isArray(b.craftQueue) ? b.craftQueue : [];
  const tasks = [], stats = [], acts = [];
  if (!done) {
    const crew = (state.civUnits || []).filter(u => u?.factionId === b.factionId && u.targetBuildingId === b.id && (u.action === 'build' || u.action === 'walk'));
    tasks.push(['help_build', 'Construction', !crew.length ? 'Needs builder' : crew.some(u => u.action === 'build') ? 'Building' : 'Builder on the way',
      percent(b.buildProgress || 0, b.buildWork || def.buildWork || 60)]);
    stats.push(['villagers', crew.length + (crew.length === 1 ? ' builder' : ' builders')]);
    acts.push(['help_build', 'Send Builder']);
  } else {
    const recruit = training[0];
    if (recruit) {
      const waiting = recruit.recruitUnitId != null && !recruit.arrived;
      tasks.push(['villagers', waiting ? 'Recruit en route' : 'Training', CIV_UNIT_BY_ID[recruit.typeId]?.name || label(recruit.typeId),
        waiting ? null : progress(recruit), recruit.typeId]);
    }
    const job = b.craftJob;
    const gear = CIV_WEAPON_BY_ID[job?.itemId || queued[0]];
    if (gear) {
      const missing = shortfall(stock, gear.craftRecipe.inputs);
      const status = job ? 'Crafting' : missing.length ? 'Needs ' + missing.map(([key]) => key).join(', ') : 'Queued';
      tasks.push([gearArt(gear), status, gear.name, job ? progress(job) : null]);
    }
    const project = (capital || id === 'research_hall') && faction?.activeResearch;
    if (project) tasks.push(['research', 'Research', campaignTechById.get(project.techId)?.name || label(project.techId), percent(project.progress, project.required)]);
    if (!tasks.length) tasks.push(passiveTask(b, def, roster.all.length, recipes.length));
    if (id === 'research_hall') stats.push(['science', '+' + def.sciencePerDay + ' / day'], ['compute', '+' + def.computePerDay + ' / day']);
    if (def.popCap) stats.push(['villagers', '+' + def.popCap + ' housing']);
    if (def.attack) stats.push(['melee_shock', def.attack + ' attack']);
    if (def.storageCapacity && !capital) {
      for (const [res, qty] of Object.entries(def.storageCapacity)) if (qty) stats.push([res, '+' + qty]);
    } else if (id === 'armory_workshop') {
      for (const res of ['wood', 'stone', 'food', 'iron']) if (res !== 'iron' || b.workshopInput?.iron) stats.push([res, Math.floor(b.workshopInput?.[res] || 0)]);
    } else if (!stats.length && roster.all.length) stats.push(['villagers', roster.all.length + (roster.all.length === 1 ? ' unit type' : ' unit types')]);
    else if (!stats.length && recipes.length) stats.push(['craft', recipes.length + ' recipes']);
    if (roster.all.length) acts.push(['rally', 'Rally']);
    if (capital || id === 'research_hall') acts.push(['research', 'Research']);
    if (recipes.length || queued.length) acts.push(['craft_cancel_last', 'Undo'], ['craft_clear', 'Clear']);
  }
  if (!capital) acts.push(['villagers', 'Villagers']);
  acts.push(['deselect', 'Deselect']);
  const storage = done && def.storageCapacity ? getFactionStorageSummary(state, b.factionId) : {};
  const goods = Object.keys(def.storageCapacity || {}).filter(res => def.storageCapacity[res] > 0 && storage[res]?.cap && !['science', 'compute'].includes(res));
  const full = goods.filter(res => storage[res].have >= storage[res].cap);
  if (full.length && tasks[0][0] === 'storage') tasks[0] = ['storage', 'Storage full', full.map(label).join(', ')];
  return { kind: 'building', id: b.id, bid: b.id, typeId: id, name: def.name || label(id), def, done, era,
    hp: Math.max(0, Math.round(b.hp ?? def.hp ?? 0)), maxHp: b.maxHp || def.hp || 1, tasks, stats, acts, storage, goods,
    roster, recipes, training, queued, stock, inventory: faction?.armory?.stock || {}, desc: def.desc || '' };
}

function part(parent, cls, text, tag = 'div') {
  const node = document.createElement(tag);
  node.className = cls;
  if (text != null) node.textContent = text;
  parent.append(node);
  return node;
}
function icon(parent, key) {
  const node = part(parent, 'bp-icon', null, 'i');
  node.style.setProperty('--tile', String(tiles[key] ?? tiles.industry));
  node.setAttribute('aria-hidden', 'true');
  return node;
}
function portrait(parent, id, era) {
  const fallback = icon(parent, 'villagers');
  const paint = () => {
    const src = getUnitPortraitSrc(id, era);
    if (!src) return false;
    const img = new Image(); img.src = src; img.alt = '';
    fallback.replaceWith(img);
    return true;
  };
  if (!paint()) preloadUnitSpritesForTypes([id], era).then(paint).catch(() => {});
}
function meter(parent, value, cls) {
  const bar = part(parent, 'bp-meter ' + cls);
  part(bar, 'bp-fill').style.width = value + '%';
}
function stat(parent, key, value, title) {
  const cell = part(parent, 'bp-stat');
  icon(cell, key);
  part(cell, '', value, 'span');
  cell.title = title || label(key) + ' ' + value;
  cell.setAttribute('aria-label', cell.title);
  return cell;
}

function renderStatus(card, m, src) {
  card.replaceChildren();
  card.classList.toggle('bp-busy', m.tasks.length > 1);
  const head = part(card, 'bp-head');
  const frame = part(head, 'bp-scene');
  if (src) {
    const img = part(frame, 'bp-building', null, 'img');
    img.alt = ''; img.src = src;
  } else {
    const tile = modelPortraits.indexOf(m.typeId);
    if (tile >= 0) {
      const image = part(frame, 'bp-model');
      image.style.backgroundPositionX = (100 * tile / (modelPortraits.length - 1)) + '%';
    } else icon(frame, m.def.category);
  }
  const text = part(head, 'bp-identity');
  part(text, 'bp-name', m.name).title = m.desc;
  const health = part(text, 'bp-health');
  const pct = percent(m.hp, m.maxHp);
  icon(health, 'hp');
  part(health, '', m.hp + '/' + m.maxHp, 'span');
  meter(health, pct, pct < 35 ? 'bp-low' : 'bp-hp');
  const stats = part(text, 'bp-stats');
  if (m.typeId === 'armory_workshop' && m.done) part(stats, 'bp-muted', 'Delivered');
  for (const [key, value] of m.stats) stat(stats, key, value);
  if (!m.stats.length) part(stats, 'bp-muted', label(m.def.category));
  const tasks = part(card, 'bp-tasks');
  const queued = Math.max(0, m.training.length - 1) + m.queued.length;
  for (const [art, action, name, pct, unit] of m.tasks) {
    const task = part(tasks, 'bp-task');
    const pic = part(task, 'bp-art');
    if (unit) portrait(pic, unit, m.era); else icon(pic, art);
    const body = part(task, 'bp-task-body');
    const line = part(body, 'bp-task-line');
    part(line, 'bp-state', action, 'span');
    task.classList.toggle('bp-waiting', action.startsWith('Needs') || name === 'Needs builder' || action === 'Storage full');
    if (queued && tasks.childElementCount === 1 && m.tasks.length === 1) part(line, 'bp-queued', queued + ' queued', 'span');
    part(body, 'bp-subject', name).title = action + ': ' + name;
    if (pct != null) {
      part(task, 'bp-pct', pct + '%');
      meter(body, pct, 'bp-work');
    }
  }
}

function button(parent, cls, name, act) {
  const btn = part(parent, cls, null, 'button');
  btn.type = 'button';
  btn.title = name; btn.setAttribute('aria-label', name);
  if (act) btn.dataset.act = act;
  return btn;
}
function productionCard(host, entry, era, isCraft) {
  const item = isCraft ? entry : entry.def;
  const cost = isCraft ? item.craftRecipe.inputs : item.cost;
  const action = isCraft ? 'craft' : 'train';
  const btn = button(host, 'bp-product', item.name, action + ':' + item.id);
  if (isCraft) btn.dataset.craftId = item.id;
  else {
    btn.dataset.unitId = item.id;
    btn.dataset.eraIndex = String(entry.eraIndex);
    if (entry.techReq) btn.dataset.techReq = entry.techReq;
  }
  const art = part(btn, 'bp-art');
  if (isCraft) icon(art, gearArt(item)); else portrait(art, item.id, era);
  const body = part(btn, 'bp-product-body');
  part(body, 'bp-item-name', item.name);
  const costs = part(body, 'bp-cost');
  const cells = Object.entries(cost || {}).map(([key, n]) => [key, n, stat(costs, key, n)]);
  const count = part(art, 'bp-count');
  const order = part(art, 'bp-order-count');
  const locked = entry.techLocked;
  if (locked) part(art, 'bp-lock');
  const title = label(action) + ' ' + item.name;
  return m => {
    const qty = isCraft ? m.inventory[item.id] || 0 : m.training.filter(t => t.typeId === item.id).length;
    const queued = isCraft ? m.queued.filter(id => id === item.id).length : 0;
    const costLine = [], missing = [];
    for (const [key, n, cell] of cells) {
      const have = Math.floor(m.stock[key] || 0);
      const text = label(key) + ' ' + have + '/' + n;
      costLine.push(text);
      if (have < n) missing.push(text);
      cell.classList.toggle('bp-short', have < n);
      if (isCraft) cell.lastChild.textContent = have + '/' + n;
      cell.title = text;
      cell.setAttribute('aria-label', text);
    }
    const reason = locked ? 'Research ' + entry.techName : missing.length ? 'Need ' + missing.join(', ') : '';
    btn.dataset.lock = locked ? 'tech' : missing.length ? 'need' : '';
    btn.classList.toggle('is-locked', !!reason);
    btn.classList.toggle('bp-pending', queued > 0 || (!isCraft && qty > 0));
    btn.dataset.queued = String(isCraft ? queued : qty);
    order.hidden = !queued;
    order.textContent = '+' + queued;
    count.hidden = !qty;
    count.textContent = '×' + qty;
    btn.title = [title, reason || costLine.join(', '), isCraft && qty ? qty + ' in stock' : '', queued ? queued + ' queued' : '', item.desc].filter(Boolean).join(' · ');
    btn.setAttribute('aria-label', btn.title);
  };
}

function renderOrders(grid, m) {
  const header = part(grid, 'bp-header');
  const tools = part(header, 'bp-tools');
  const queueTools = [];
  const updates = [];
  const pages = [];
  function page(title, art, count = 0) {
    const tab = button(header, 'bp-tab', title);
    header.insertBefore(tab, tools);
    icon(tab, art); part(tab, '', count > 2 ? title + ' (' + count + ')' : title, 'span');
    const pane = part(grid, 'bp-page');
    pane.dataset.page = title;
    pages.push({ tab, pane });
    const activate = () => {
      for (const tool of queueTools) tool.hidden = title !== 'Craft';
      for (const p of pages) {
        p.tab.setAttribute('aria-pressed', String(tab === p.tab));
        p.pane.hidden = p.tab !== tab;
      }
    };
    tab.addEventListener('click', activate);
    if (pages.length === 1) activate();
    else { pane.hidden = true; tab.setAttribute('aria-pressed', 'false'); }
    return pane;
  }
  if (m.roster.all.length) {
    const train = page('Train', 'villagers', m.roster.all.length);
    for (const entry of m.roster.currentEra) updates.push(productionCard(train, entry, m.era, false));
    if (m.roster.pastEras.length) {
      part(train, 'bp-divider', 'Past eras');
      for (const entry of m.roster.pastEras) updates.push(productionCard(train, entry, m.era, false));
    }
  }
  if (m.recipes.length) {
    const craft = page('Craft', 'craft', m.recipes.length);
    for (const item of m.recipes) updates.push(productionCard(craft, item, m.era, true));
  }
  if (m.goods.length) {
    const stores = page('Stores', 'storage');
    part(stores, 'bp-divider', 'Settlement stock / capacity');
    for (const key of m.goods) {
      const cell = part(stores, 'bp-good');
      icon(cell, key); part(cell, '', label(key));
      const value = part(cell, 'bp-value');
      updates.push(model => {
        const { have, cap } = model.storage[key];
        value.textContent = Math.floor(have) + '/' + cap;
        cell.style.setProperty('--stored', percent(have, cap) + '%');
        cell.classList.toggle('bp-short', have >= cap * 0.9);
      });
    }
  }
  if (pages.length === 1) pages[0].tab.disabled = true;
  if (!pages.length) {
    part(header, 'bp-divider', 'Actions');
    grid.classList.add('bp-simple');
  }
  const commands = pages.length ? tools : part(grid, 'bp-page');
  for (const [id, name] of m.acts) {
    const tip = { villagers: 'Select Villagers', craft_cancel_last: 'Cancel last queued craft', craft_clear: 'Clear craft queue', rally: 'Set rally point' }[id] || name;
    const btn = button(commands, 'bp-command', tip, id);
    icon(btn, id);
    if (id !== 'deselect' || !pages.length) part(btn, '', name, 'span');
    if (id === 'craft_cancel_last' || id === 'craft_clear') {
      if (m.recipes.length) { queueTools.push(btn); btn.hidden = !!m.roster.all.length; }
      updates.push(model => { btn.disabled = !model.queued.length; });
    }
  }
  return updates;
}

// Retain active tabs, keyboard focus and scroll position on live queue/cost changes.
export function createBuildingPanel(parent, grid) {
  const card = part(parent, 'bp-card');
  card.hidden = true;
  let layout, status, values, updates;
  return (m, rallyArmed) => {
    const active = m?.kind === 'building';
    card.hidden = !active;
    grid.classList.toggle('bp-deck', active);
    if (!active) {
      if (layout) { grid.replaceChildren(); grid.classList.remove('bp-simple'); layout = null; }
      return;
    }
    const key = [m.id, m.typeId, m.era, m.done, m.goods, m.roster.all.map(e => e.id + (e.techLocked ? '!' : '')),
      m.recipes.map(i => i.id), m.acts.map(a => a[0])].join('|');
    if (layout !== key) {
      layout = key; status = values = null;
      grid.replaceChildren(); grid.classList.remove('bp-simple'); grid.scrollTop = 0;
      updates = renderOrders(grid, m);
    }
    const art = !m.done && m.typeId === 'watch_tower' ? 'scaffold_tower' : m.typeId;
    const src = resolveBuildingPaintedPath(art, m.era) || resolveBuildingPaintedPath(art, 0);
    const snapshot = JSON.stringify([src, m.hp, m.maxHp, m.tasks, m.stats, m.training.length, m.queued.length]);
    if (snapshot !== status) { renderStatus(card, m, src); status = snapshot; }
    const counts = JSON.stringify([m.stock, m.inventory, m.training.map(t => t.typeId), m.queued, m.storage]);
    if (values !== counts) { for (const update of updates) update(m); values = counts; }
    grid.querySelector('[data-act="rally"]')?.classList.toggle('is-active', !!rallyArmed);
  };
}
