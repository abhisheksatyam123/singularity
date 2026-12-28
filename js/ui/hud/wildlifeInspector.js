/**
 * Campaign wildlife inspector model + pixel portrait for the visible HUD.
 *
 * Model is pure data: `wildlifeInspectorModel(state, sel)` reads the selected living
 * animal out of `state.civGame` (the same records the simulation ticks and the map
 * draws). Nothing is cached: every HUD refresh reports live hp, behaviour, stamina,
 * hunger and herd size.
 *
 * Portrait uses the animal's own in-world pixel-art sprite (existing art modules
 * behind pixelSprites.js), crisp-scaled to a square PNG data URL. No new art assets.
 */

import { CAT_TRAITS, YOUNG_SPECIES, isHuntable, maxStamina } from '../../config/civ/wildlife.js';
import { carcassFoodFor } from '../../simulation/civ/economy/civAnimals.js';
import { spriteKey } from '../../renderer/civ/wildlifeAnimator.js';
import { pixelCanvas } from '../../renderer/civ/pixelSprites.js';

/** Display name, ecological role and group noun for every species the campaign can draw/select. */
const SPECIES_META = Object.freeze({
  deer: { label: 'Deer', role: 'Grazer', group: 'Herd' },
  fawn: { label: 'Fawn', role: 'Grazer', group: 'Herd' },
  gazelle: { label: 'Gazelle', role: 'Grazer', group: 'Herd' },
  boar: { label: 'Boar', role: 'Forager', group: 'Sounder' },
  piglet: { label: 'Piglet', role: 'Forager', group: 'Sounder' },
  lion: { label: 'Lion', role: 'Predator', group: 'Pride' },
  lioness: { label: 'Lioness', role: 'Predator', group: 'Pride' },
  cub: { label: 'Cub', role: 'Predator', group: 'Pride' },
  tiger: { label: 'Tiger', role: 'Predator', group: 'Solitary' },
  tigress: { label: 'Tigress', role: 'Predator', group: 'Solitary' },
  wolf: { label: 'Wolf', role: 'Predator', group: 'Pack' },
  dog: { label: 'Dog', role: 'Companion', group: 'Pack' },
  sheep: { label: 'Sheep', role: 'Grazer', group: 'Flock' },
  horse: { label: 'Horse', role: 'Grazer', group: 'Herd' },
  ox: { label: 'Ox', role: 'Grazer', group: 'Herd' },
  mammoth: { label: 'Mammoth', role: 'Grazer', group: 'Herd' },
  bison: { label: 'Bison', role: 'Grazer', group: 'Herd' },
  fish: { label: 'Fish', role: 'Aquatic', group: 'Shoal' },
  crocodile: { label: 'Crocodile', role: 'Predator', group: 'Solitary' },
  vulture: { label: 'Vulture', role: 'Scavenger', group: 'Solitary' },
  hyena: { label: 'Hyena', role: 'Scavenger', group: 'Clan' },
  snake: { label: 'Snake', role: 'Predator', group: 'Solitary' },
  monkey: { label: 'Monkey', role: 'Forager', group: 'Troop' },
  fox: { label: 'Fox', role: 'Predator', group: 'Solitary' },
  bear: { label: 'Bear', role: 'Predator', group: 'Solitary' },
  rabbit: { label: 'Rabbit', role: 'Grazer', group: 'Warren' },
  heron: { label: 'Heron', role: 'Aquatic', group: 'Solitary' },
  duck: { label: 'Duck', role: 'Aquatic', group: 'Flock' },
  bird: { label: 'Bird', role: 'Aquatic', group: 'Flock' },
});

const STATE_LABELS = Object.freeze({
  graze: 'Grazing',
  walk: 'Wandering',
  flee: 'Fleeing',
  alert: 'Alert',
  stalk: 'Stalking prey',
  chase: 'Chasing prey',
  attack: 'Attacking',
  eat: 'Feeding',
  rest: 'Resting',
  dead: 'Dead',
});

/** Short live behaviour line for the animal's current simulation state. */
export function animalBehaviourLabel(animal) {
  if (!animal) return '';
  if (animal.state === 'dead' || !(animal.hp > 0)) return 'Dead';
  if (Number(animal.defensiveSwipeTicks) > 0) return 'Fighting back';
  if (animal.state === 'walk' && animal.preyId != null) return 'Tracking prey';
  if (animal.state === 'eat' && animal.preyId != null) return 'Feeding on kill';
  return STATE_LABELS[animal.state] || (animal.state ? String(animal.state) : 'Resting');
}

/** Living animals in the same herd/pride (including this one). */
function groupSize(state, animal) {
  if (animal?.herdId == null || !Array.isArray(state?.civGame)) return 1;
  let n = 0;
  for (let i = 0; i < state.civGame.length; i++) {
    const o = state.civGame[i];
    if (o && o.herdId === animal.herdId && o.state !== 'dead' && o.hp > 0) n++;
  }
  return Math.max(1, n);
}

function hungerPct(animal, cat) {
  return Math.max(0, Math.min(100, Math.round(((Number(animal.hunger) || 0) / Math.max(1, cat.hungry)) * 100)));
}

/**
 * Model of the animal selected in `sel.selectedAnimalId`, or null.
 * Shape matches the HUD inspector's named fields:
 * { kind, id, species, name, roleLabel, hp, maxHp, stats: [[label, value], ...],
 *   task, carry, portraitAnimal, actions: [[actionId, label], ...], title, l1, l2, l3, acts }
 */
export function wildlifeInspectorModel(state, sel) {
  if (!state || !sel) return null;
  const id = sel.selectedAnimalId;
  if (id == null || !Array.isArray(state.civGame)) return null;
  let animal = null;
  for (let i = 0; i < state.civGame.length; i++) {
    const a = state.civGame[i];
    if (a && a.id === id) { animal = a; break; }
  }
  if (!animal || animal.state === 'dead' || !(animal.hp > 0)) return null;

  const species = String(animal.species || animal.kind || 'deer');
  const meta = SPECIES_META[species] || { label: species.charAt(0).toUpperCase() + species.slice(1), role: 'Wildlife', group: 'Group' };
  const cat = CAT_TRAITS[species] || null;
  const young = YOUNG_SPECIES.has(species);

  const maxHp = Math.max(0, Math.round(Number(animal.maxHp ?? animal.hp) || 0));
  const hp = Math.max(0, Math.min(maxHp || Infinity, Math.round(Number(animal.hp) || 0)));

  // roleLabel: deer show sex + role; others show role. Species is the name.
  let roleLabel = meta.role;
  if (species === 'deer') roleLabel = (animal.antlers ? 'Stag' : 'Doe') + ' · ' + meta.role;

  const task = animalBehaviourLabel(animal);

  // Up to 3 short stats, never repeating hp/species/behaviour.
  const stats = [];
  const maxSt = maxStamina(species);
  const curSt = Math.max(0, Math.round(Number.isFinite(Number(animal.stamina)) ? Number(animal.stamina) : maxSt));
  stats.push(['Stamina', curSt + '/' + maxSt]);

  const members = groupSize(state, animal);
  if (meta.group === 'Solitary' || (animal.herdId == null && members <= 1)) {
    if (cat) stats.push(['Hunger', hungerPct(animal, cat) + '%']);
    stats.push(['Group', 'Solitary']);
  } else {
    stats.push([meta.group, String(members)]);
    if (cat) {
      stats.push(['Hunger', hungerPct(animal, cat) + '%']);
    } else {
      stats.push(['Food', young ? '—' : String(carcassFoodFor(species))]);
    }
  }

  const huntable = isHuntable(animal);
  const carry = huntable && !stats.some(([key]) => key === 'Food') ? 'Food ' + carcassFoodFor(species) : '';
  const actions = [['deselect', 'Deselect']];

  return {
    kind: 'animal',
    id: animal.id,
    species,
    name: meta.label,
    roleLabel,
    hp,
    maxHp,
    stats: stats.slice(0, 3),
    task,
    carry,
    portraitAnimal: animal,
    actions,
    // Existing HUD inspector line aliases.
    title: 'SELECTED WILDLIFE',
    l1: maxHp ? hp + '/' + maxHp + ' HP' : '',
    l2: task ? 'Task: ' + task : '',
    l3: carry,
    acts: actions,
  };
}

/* ---- portrait ---- */
const portraitCache = new Map();

/** Sprite key used for the portrait (exported for tests/tools). */
export function wildlifePortraitKey(animalOrSpecies) {
  return pixelSpriteKeyFor(animalOrSpecies);
}

function pixelSpriteKeyFor(animalOrSpecies) {
  const species = typeof animalOrSpecies === 'string'
    ? animalOrSpecies
    : String(animalOrSpecies?.species || animalOrSpecies?.kind || 'deer');
  const antlers = typeof animalOrSpecies === 'object' && animalOrSpecies ? !!animalOrSpecies.antlers : false;
  return spriteKey(species, 'idle', 0, antlers);
}

/**
 * Cached square PNG data URL of an animal's existing pixel-art sprite (idle pose,
 * antlers respected), crisp nearest-neighbour scaled. Returns null without a canvas.
 * @param {object|string} animalOrSpecies live animal ({species, antlers}) or species id
 * @param {number} [size=64] square output edge in px (CSS px)
 */
export function wildlifePortraitSrc(animalOrSpecies, size = 64) {
  if (typeof document === 'undefined') return null;
  const px = Math.max(16, Math.round(Number(size) || 64));
  let key = 'deer:idle0:0';
  try { key = pixelSpriteKeyFor(animalOrSpecies); } catch (_) { /* fall back below */ }
  const cacheKey = key + '|' + px;
  if (portraitCache.has(cacheKey)) return portraitCache.get(cacheKey);
  let out = null;
  try {
    let entry = pixelCanvas(key);
    if (!entry || !entry.canvas) entry = pixelCanvas('deer:idle0:0');
    if (entry && entry.canvas && entry.w > 0 && entry.h > 0) {
      const canvas = document.createElement('canvas');
      canvas.width = px;
      canvas.height = px;
      const c = canvas.getContext('2d');
      if (c) {
        c.imageSmoothingEnabled = false;
        const pad = Math.max(2, Math.round(px * 0.08));
        const avail = px - pad * 2;
        const fit = Math.min(avail / entry.w, avail / entry.h);
        const scale = fit >= 1 ? Math.floor(fit) : fit;
        const dw = Math.max(1, Math.round(entry.w * scale));
        const dh = Math.max(1, Math.round(entry.h * scale));
        c.drawImage(entry.canvas, Math.round((px - dw) / 2), Math.round((px - dh) / 2), dw, dh);
        out = canvas.toDataURL('image/png');
      }
    }
  } catch (_) { out = null; }
  if (out) portraitCache.set(cacheKey, out);
  return out;
}

/** Test hook: clear the portrait data-URL cache. */
export function clearWildlifePortraitCache() { portraitCache.clear(); }
