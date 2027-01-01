/**
 * Building action deck and training/breeding panel for the Singularity HUD.
 * Builds pure view models (`buildingPanelModel`) and DOM controls (`createBuildingPanel`) for the selected building.
 */
import { CIV_BUILDING_BY_ID, CIV_UNIT_BY_ID } from '../../config/civ/civUnits.js';
import { CIV_WEAPONS, CIV_WEAPON_BY_ID } from '../../config/civ/civWeapons.js';
import { CIV_ERAS, CIV_TECH_BY_ID } from '../../config/civ/civRtsEras.js';
import { campaignTechById } from '../../config/civ/campaignResearch.js';
import { getBuildingTrainRoster } from '../../config/progression/techUnlockRegistry.js';
import { ARMORY_PICKUP_BUILDINGS, getCraftableGearForBuilding } from '../../simulation/civ/economy/civArmory.js';
import { getFactionStorageSummary } from '../../simulation/civ/economy/civStorage.js';
import { resolveBuildingPaintedPath } from './civ/icons.js';
import { getUnitPortraitSrc } from './civ/portraits.js';
import { preloadUnitSpritesForTypes } from '../../renderer/civ/civUnitSprites.js';
import { LIVESTOCK, LIVESTOCK_KINDS, livestockNeed } from '../../config/civ/livestock.js';
import { livestockCount } from '../../simulation/civ/economy/civLivestock.js';
import { animalPortraitSrc, breedingCardModel, formatLivestockNeed, techLockMessage } from './livestockUi.js';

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
  craft_cancel_last: 34, craft_clear: 35, storage: 36, hp: 37, wait: 38, ready: 39, farm: 21,
};
// Separate 24px cells for every Stone/Bronze recipe, in early-gear.png order.
const earlyGear = [
  'wpn_wooden_club', 'wpn_flint_club', 'wpn_bronze_khopesh', 'wpn_wooden_spear', 'wpn_bronze_spear',
  'wpn_chariot_lance', 'wpn_self_bow', 'wpn_bronze_ram', 'arm_woven_hide', 'arm_bronze_scale',
  'clo_cured_hide_tunic', 'clo_woven_linen_tunic', 'clo_padded_bronze_gambeson',
  'tool_flint_scrapers', 'tool_stone_axes', 'tool_bronze_picks', 'tool_woven_basket',
];
const itemArt = {
  tool_iron_implements: 'pick', tool_precision_machined: 'industry',
  wpn_steel_crossbow_warbow: 'bow', wpn_shaped_charge_rocket: 'air_ordnance',
};
const ERA_INDEX_BY_ID = Object.fromEntries(CIV_ERAS.map((e, i) => [e.id, i]));
const gearArt = item => earlyGear.includes(item.id) ? item.id : itemArt[item.id] || (item.kind === 'armor' ? 'armor' : item.track);
const label = id => String(id || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const percent = (value, total) => Math.max(0, Math.min(100, Math.round(100 * value / Math.max(1, total))));
const progress = job => percent((job.totalTicks || 0) - (job.remainingTicks || 0), job.totalTicks || 1);
const shortfall = (stock, cost) => Object.entries(cost || {}).filter(([k, n]) => (stock[k] || 0) < n);

function passiveTask(b, def, canTrain, canCraft, canBreed) {
  if (def.attack && b.attackCooldown > 0) return ['armor', 'Defending', 'Reloading'];
  if (canBreed) return ['ready', 'Idle', 'Ready to breed'];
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
  const curEra = faction?.eraIndex ?? era;
  const roster = done ? getBuildingTrainRoster(def, faction, curEra) : { all: [], currentEra: [], pastEras: [] };
  const shownUnits = new Set(roster.all.map(e => e.id));
  const lockedRoster = done ? (def.trainsUnits || []).map(uid => CIV_UNIT_BY_ID[uid]).filter(u => u && !u.battleLabOnly && !shownUnits.has(u.id)).map(uDef => {
    const uEra = Number.isFinite(uDef.eraMin) ? uDef.eraMin : (ERA_INDEX_BY_ID[uDef.eraId] ?? 0);
    const techReq = uDef.techReq || null;
    const techDef = techReq ? (CIV_TECH_BY_ID[techReq] || campaignTechById.get(techReq) || null) : null;
    return {
      id: uDef.id, def: uDef, eraIndex: uEra, eraName: CIV_ERAS[uEra]?.name || uDef.eraId || 'Era ' + (uEra + 1),
      techReq, techName: techDef?.name || techReq || '', techLocked: true, eraLocked: uEra > curEra,
    };
  }).sort((a, b) => (a.eraIndex - b.eraIndex) || a.def.name.localeCompare(b.def.name)) : [];
  const trainingOnly = id === 'barracks' && state.civBuildings.some(x =>
    x?.typeId === 'armory_workshop' && x.factionId === b.factionId && x.completed && x.hp > 0);
  const canCraftHere = done && !trainingOnly && ARMORY_PICKUP_BUILDINGS.has(id);
  const recipes = canCraftHere ? getCraftableGearForBuilding(id, faction) : [];
  const shownGear = new Set(recipes.map(i => i.id));
  const lockedRecipes = canCraftHere ? CIV_WEAPONS.filter(w => w.craftRecipe?.buildings?.includes(id) && !shownGear.has(w.id)).map(w => {
    const wEra = ERA_INDEX_BY_ID[w.eraId] ?? 0;
    const techReq = w.techReq || null;
    const techDef = techReq ? (CIV_TECH_BY_ID[techReq] || campaignTechById.get(techReq) || null) : null;
    return {
      ...w, techLocked: true, eraIndex: wEra, eraName: CIV_ERAS[wEra]?.name || '',
      techReq, techName: techDef?.name || techReq || '',
    };
  }).sort((a, b) => (a.eraIndex - b.eraIndex) || ((a.tier || 0) - (b.tier || 0)) || a.name.localeCompare(b.name)) : [];
  const training = Array.isArray(b.trainQueue) ? b.trainQueue : Array.isArray(b.queue) ? b.queue : [];
  const queued = Array.isArray(b.craftQueue) ? b.craftQueue : [];
  const isPen = id === 'animal_pen';
  const breeding = done && isPen ? LIVESTOCK_KINDS.map((k) => breedingCardModel(faction, k, stock)) : [];
  const breedQueue = Array.isArray(b.breedQueue) ? b.breedQueue : [];
  const livestock = { dog: livestockCount(faction, 'dog'), ox: livestockCount(faction, 'ox'), horse: livestockCount(faction, 'horse') };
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
    if (isPen && breedQueue.length > 0) {
      const head = breedQueue[0];
      const bDef = LIVESTOCK[head.kind];
      tasks.push(['ready', 'Breeding', bDef?.name || label(head.kind), progress(head), null, head.kind]);
    }
    const project = (capital || id === 'research_hall') && faction?.activeResearch;
    if (project) tasks.push(['research', 'Research', campaignTechById.get(project.techId)?.name || label(project.techId), percent(project.progress, project.required)]);
    if (!tasks.length) tasks.push(passiveTask(b, def, roster.all.length, recipes.length, breeding.length));
    if (id === 'research_hall') stats.push(['science', '+' + def.sciencePerDay + ' / day'], ['compute', '+' + def.computePerDay + ' / day']);
    if (def.popCap) stats.push(['villagers', '+' + def.popCap + ' housing']);
    if (def.attack) stats.push(['melee_shock', def.attack + ' attack']);
    if (def.storageCapacity && !capital) {
      for (const [res, qty] of Object.entries(def.storageCapacity)) if (qty) stats.push([res, '+' + qty]);
    } else if (id === 'armory_workshop') {
      for (const res of ['wood', 'stone', 'food', 'iron']) if (res !== 'iron' || b.workshopInput?.iron) stats.push([res, Math.floor(b.workshopInput?.[res] || 0)]);
    } else if (!stats.length && roster.all.length) stats.push(['villagers', roster.all.length + (roster.all.length === 1 ? ' unit type' : ' unit types')]);
    else if (!stats.length && recipes.length) stats.push(['craft', recipes.length + ' recipes']);
    else if (!stats.length && breeding.length) stats.push(['food', 'Dogs ' + livestock.dog + ' · Oxen ' + livestock.ox + ' · Horses ' + livestock.horse]);
    if (roster.all.length) acts.push(['rally', 'Rally']);
    if (capital || id === 'research_hall') acts.push(['research', 'Research']);
    if (capital) acts.push(['farm', 'Farm']);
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
    roster, lockedRoster, recipes, lockedRecipes, breeding, breedQueue, livestock, training, queued, stock, inventory: faction?.armory?.stock || {}, desc: def.desc || '' };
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
  const gear = earlyGear.indexOf(key);
  if (gear >= 0) node.classList.add('bp-gear');
  node.style.setProperty('--tile', String(gear >= 0 ? gear : tiles[key] ?? tiles.industry));
  node.setAttribute('aria-hidden', 'true');
  return node;
}
function animalPic(parent, kind, size = 48) {
  const src = animalPortraitSrc(kind, size);
  if (src) {
    const img = new Image();
    img.src = src;
    img.alt = '';
    img.className = 'bp-animal-img';
    parent.append(img);
    return img;
  }
  return icon(parent, 'food');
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
  card.classList.toggle('bp-idle', m.tasks.length === 1 && m.tasks[0][1] === 'Idle');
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
  const queued = Math.max(0, m.training.length - 1) + m.queued.length + Math.max(0, m.breedQueue.length - 1);
  for (const [art, action, name, pct, unit, animalKind] of m.tasks) {
    const task = part(tasks, 'bp-task');
    const pic = part(task, 'bp-art');
    if (animalKind) animalPic(pic, animalKind, 48); else if (unit) portrait(pic, unit, m.era); else icon(pic, art);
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
  if (isCraft) {
    btn.dataset.craftId = item.id;
    if (entry.techReq) btn.dataset.techReq = entry.techReq;
  } else {
    btn.dataset.unitId = item.id;
    btn.dataset.eraIndex = String(entry.eraIndex);
    if (entry.techReq) btn.dataset.techReq = entry.techReq;
  }
  const art = part(btn, 'bp-art');
  if (isCraft) icon(art, gearArt(item)); else portrait(art, item.id, Math.max(era, entry.eraIndex || 0));
  const body = part(btn, 'bp-product-body');
  part(body, 'bp-item-name ui-name', item.name);
  const costs = part(body, 'bp-cost');
  const cells = Object.entries(cost || {}).map(([key, n]) => {
    const cell = stat(costs, key, n);
    let haveEl = null;
    if (isCraft) {
      haveEl = document.createElement('span');
      haveEl.className = 'bp-have ui-name';
      cell.insertBefore(haveEl, cell.lastChild);
    }
    return [key, n, cell, haveEl];
  });
  const needAnimals = !isCraft ? livestockNeed(item.id) : null;
  const animalCells = needAnimals
    ? Object.entries(needAnimals).map(([k, n]) => {
        const cell = part(costs, 'bp-stat bp-animal-cost');
        animalPic(cell, k, 24);
        part(cell, '', String(n), 'span');
        return [k, n, cell];
      })
    : [];
  const reasonEl = part(body, 'bp-reason');
  reasonEl.hidden = true;
  const count = part(art, 'bp-count');
  const order = part(art, 'bp-order-count');
  const locked = Boolean(entry.techLocked);
  if (locked) {
    btn.classList.add('bp-is-locked');
    part(art, 'bp-lock');
  }
  const title = label(action) + ' ' + item.name;
  return m => {
    const qty = isCraft ? m.inventory[item.id] || 0 : m.training.filter(t => t.typeId === item.id).length;
    const queued = isCraft ? m.queued.filter(id => id === item.id).length : 0;
    const costLine = [], missing = [], missingAnimals = [];
    for (const [key, n, cell, haveEl] of cells) {
      const have = Math.floor(m.stock[key] || 0);
      const text = label(key) + ' ' + have + '/' + n;
      costLine.push(text);
      if (have < n) missing.push(text);
      cell.classList.toggle('bp-short', have < n);
      if (haveEl) haveEl.textContent = have + '/';
      cell.title = text;
      cell.setAttribute('aria-label', text);
    }
    for (const [k, n, cell] of animalCells) {
      const have = Number(m.livestock?.[k]) || 0;
      const text = formatLivestockNeed({ [k]: n }) + ' (' + have + '/' + n + ')';
      costLine.push(text);
      cell.classList.toggle('bp-short', have < n);
      cell.title = text;
      cell.setAttribute('aria-label', text);
      if (have < n) missingAnimals.push('Need ' + formatLivestockNeed({ [k]: n }) + ' (have ' + have + ')');
    }
    const reason = locked
      ? (entry.techReq ? techLockMessage(entry.techReq) : entry.eraName ? 'Reach ' + entry.eraName : 'Research ' + entry.techName + ' first')
      : missingAnimals.length
        ? missingAnimals[0]
        : missing.length
          ? 'Need ' + missing.join(', ')
          : '';
    btn.dataset.reason = reason;
    const showShortReason = locked || missingAnimals.length > 0;
    reasonEl.hidden = !showShortReason;
    if (showShortReason) reasonEl.textContent = reason;
    btn.dataset.lock = locked ? 'tech' : missingAnimals.length ? 'livestock' : missing.length ? 'need' : '';
    btn.classList.toggle('is-locked', !!reason);
    btn.classList.toggle('bp-pending', queued > 0 || (!isCraft && qty > 0));
    btn.dataset.queued = String(isCraft ? queued : qty);
    order.hidden = !queued;
    order.textContent = '+' + queued;
    count.hidden = !qty;
    count.textContent = '×' + qty;
    btn.dataset.holdLabel = item.name + (locked ? ' · ' + reason : '');
    btn.title = [title, reason || costLine.join(', '), isCraft && qty ? qty + ' in stock' : '', queued ? queued + ' queued' : '', item.desc].filter(Boolean).join(' · ');
    btn.setAttribute('aria-label', btn.title);
  };
}

function breedingCard(host, kind) {
  const def = LIVESTOCK[kind];
  const btn = button(host, 'bp-product bp-breed-card', 'Breed ' + def.name, 'breed:' + kind);
  btn.dataset.breedKind = kind;
  const art = part(btn, 'bp-art');
  animalPic(art, kind, 48);
  const lock = part(art, 'bp-lock');
  lock.hidden = true;
  const ownedBadge = part(art, 'bp-count');
  const qBadge = part(art, 'bp-order-count');
  const body = part(btn, 'bp-product-body');
  part(body, 'bp-item-name ui-name', def.name);
  const costs = part(body, 'bp-cost');
  const foodCell = stat(costs, 'food', String(def.breedCost.food));
  const timeEl = part(costs, 'bp-breed-time ui-name', '', 'span');
  const reasonEl = part(body, 'bp-reason');
  reasonEl.hidden = true;
  return model => {
    const info = model.breeding.find(x => x.kind === kind);
    if (!info) return;
    const queued = model.breedQueue.filter(q => q && q.kind === kind).length;
    ownedBadge.hidden = false;
    ownedBadge.textContent = '×' + info.have;
    ownedBadge.classList.toggle('bp-zero', info.have === 0);
    qBadge.hidden = !queued;
    qBadge.textContent = '+' + queued;
    foodCell.classList.toggle('bp-short', info.foodHave < info.foodCost);
    foodCell.title = 'Food ' + info.foodHave + '/' + info.foodCost;
    timeEl.textContent = info.solo ? info.timeText + ' (2x)' : info.timeText;
    timeEl.title = info.solo ? 'Only 1 owned: breeding takes twice as long' : 'Breeding time';
    lock.hidden = info.lockKind !== 'tech';
    reasonEl.hidden = !info.reason;
    reasonEl.textContent = info.reason;
    btn.dataset.lock = info.lockKind;
    btn.classList.toggle('bp-is-locked', info.lockKind === 'tech');
    btn.classList.toggle('is-locked', !info.canBreed);
    btn.dataset.holdLabel = info.name + (info.reason ? ' · ' + info.reason : ' · ' + info.timeText);
    btn.classList.toggle('bp-pending', queued > 0);
    btn.title = ['Breed ' + info.name, info.have + ' owned', info.foodCost + ' food', info.timeText, info.reason].filter(Boolean).join(' · ');
    btn.setAttribute('aria-label', btn.title);
  };
}

function renderQueueRows(host, items, kind) {
  host.textContent = '';
  host.hidden = !items.length;
  if (!items.length) return;
  part(host, 'bp-queue-head', kind === 'breed' ? 'Breeding Queue' : 'Training Queue');
  items.forEach((entry, idx) => {
    const row = part(host, 'bp-queue-row');
    const pic = part(row, 'bp-queue-pic');
    const name = kind === 'breed'
      ? (LIVESTOCK[entry.kind]?.name || label(entry.kind))
      : (CIV_UNIT_BY_ID[entry.typeId]?.name || label(entry.typeId));
    if (kind === 'breed') animalPic(pic, entry.kind, 32);
    const info = part(row, 'bp-queue-info');
    part(info, 'bp-queue-name', name);
    const waiting = kind === 'train' && entry.recruitUnitId != null && !entry.arrived;
    const statusText = idx === 0
      ? (waiting ? 'En route' : progress(entry) + '%')
      : 'Queued';
    part(info, 'bp-queue-status', statusText);
    const cancel = button(row, 'bp-queue-cancel', 'Cancel ' + name, (kind === 'breed' ? 'breed_cancel:' : 'train_cancel:') + idx);
    cancel.textContent = 'Cancel';
  });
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
    icon(tab, art); part(tab, 'ui-name', count > 2 ? title + ' (' + count + ')' : title, 'span');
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
  if (m.breeding.length) {
    const breed = page('Breed', 'food', m.breeding.length);
    breed.classList.add('bp-breed-page');
    for (const info of m.breeding) updates.push(breedingCard(breed, info.kind));
    const bQueue = part(breed, 'bp-queue-list');
    bQueue.hidden = true;
    let lastBQ = '';
    updates.push(model => {
      const sig = JSON.stringify(model.breedQueue.map((q, i) => [q.kind, i === 0 ? progress(q) : -1]));
      if (sig !== lastBQ) { lastBQ = sig; renderQueueRows(bQueue, model.breedQueue, 'breed'); }
    });
  }
  if (m.roster.all.length || m.lockedRoster.length) {
    const train = page('Train', 'villagers', m.roster.all.length);
    for (const entry of m.roster.currentEra) updates.push(productionCard(train, entry, m.era, false));
    if (m.roster.pastEras.length) {
      part(train, 'bp-divider', 'Past eras');
      for (const entry of m.roster.pastEras) updates.push(productionCard(train, entry, m.era, false));
    }
    for (const entry of m.lockedRoster) updates.push(productionCard(train, entry, m.era, false));
    const tQueue = part(train, 'bp-queue-list');
    tQueue.hidden = true;
    let lastTQ = '';
    updates.push(model => {
      const sig = JSON.stringify(model.training.map((t, i) => [t.typeId, t.recruitUnitId != null && !t.arrived, i === 0 ? progress(t) : -1]));
      if (sig !== lastTQ) { lastTQ = sig; renderQueueRows(tQueue, model.training, 'train'); }
    });
  }
  if (m.recipes.length || m.lockedRecipes.length) {
    const craft = page('Craft', 'craft', m.recipes.length);
    for (const item of m.recipes) updates.push(productionCard(craft, item, m.era, true));
    for (const item of m.lockedRecipes) updates.push(productionCard(craft, item, m.era, true));
  }
  if (m.goods.length) {
    const stores = page('Stores', 'storage');
    part(stores, 'bp-divider', 'Settlement stock / capacity');
    for (const key of m.goods) {
      const cell = part(stores, 'bp-good');
      cell.title = label(key); cell.setAttribute('aria-label', label(key));
      icon(cell, key); part(cell, 'bp-good-name ui-name', label(key), 'span');
      const value = part(cell, 'bp-value');
      updates.push(model => {
        const { have, cap } = model.storage[key];
        value.textContent = Math.floor(have) + '/' + cap;
        cell.dataset.holdLabel = label(key) + ' ' + Math.floor(have) + '/' + cap;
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
    const tip = { villagers: 'Select Villagers', craft_cancel_last: 'Cancel last queued craft', craft_clear: 'Clear craft queue', rally: 'Set rally point', farm: 'Cultivate farmland' }[id] || name;
    const btn = button(commands, 'bp-command', tip, id);
    icon(btn, id);
    if (id !== 'deselect' || !pages.length) part(btn, pages.length ? 'ui-name' : '', name, 'span');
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
    const key = [m.id, m.typeId, m.era, m.done, m.goods, m.breeding.map(b => b.kind), m.roster.all.map(e => e.id + (e.techLocked ? '!' : '')),
      m.lockedRoster.map(e => e.id), m.recipes.map(i => i.id), m.lockedRecipes.map(i => i.id), m.acts.map(a => a[0])].join('|');
    if (layout !== key) {
      layout = key; status = values = null;
      grid.replaceChildren(); grid.classList.remove('bp-simple'); grid.scrollTop = 0;
      updates = renderOrders(grid, m);
    }
    const art = !m.done && m.typeId === 'watch_tower' ? 'scaffold_tower' : m.typeId;
    const src = resolveBuildingPaintedPath(art, m.era) || resolveBuildingPaintedPath(art, 0);
    const snapshot = JSON.stringify([src, m.hp, m.maxHp, m.tasks, m.stats, m.training.length, m.queued.length, m.breedQueue.length]);
    if (snapshot !== status) { renderStatus(card, m, src); status = snapshot; }
    const counts = JSON.stringify([m.stock, m.inventory, m.livestock, m.breeding.map(b => [b.kind, b.lockKind, b.have, b.reason]), m.breedQueue.map((q, i) => [q.kind, i === 0 ? progress(q) : -1]), m.training.map((t, i) => [t.typeId, i === 0 ? progress(t) : -1, !!t.arrived]), m.queued, m.storage]);
    if (values !== counts) { for (const update of updates) update(m); values = counts; }
    grid.querySelector('[data-act="rally"]')?.classList.toggle('is-active', !!rallyArmed);
  };
}
