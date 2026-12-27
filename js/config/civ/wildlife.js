/** Campaign animals that live in the simulation (`state.civGame`). Shared by the sim, the save cleaner, input and drawing. */
export const CAT_SPECIES = new Set(['lion', 'lioness', 'tiger', 'tigress']);
/** Young animals follow their group and are never hunted. */
export const YOUNG_SPECIES = new Set(['fawn', 'cub']);
export const NEW_WORLD_SPECIES = new Set(['wolf', 'dog', 'sheep', 'horse', 'ox', 'mammoth', 'bison', 'fish', 'crocodile', 'vulture', 'hyena', 'snake', 'monkey']);
export const FRIENDLY_SPECIES = new Set(['dog']);
export const WATER_SPECIES = new Set(['fish']);
export const GAME_SPECIES = new Set(['deer', ...CAT_SPECIES, ...YOUNG_SPECIES, ...NEW_WORLD_SPECIES]);
/** 20 deer, 4 fawns, a pride of 5, 2 tigers, and one spare. */
export const CIV_GAME_MAX = 72;
/** `flee` and `chase` are drawn running; `rest` is lying or sitting. */
export const GAME_STATES = new Set(['graze', 'walk', 'flee', 'alert', 'stalk', 'chase', 'attack', 'eat', 'rest', 'dead']);
export const ATTACK_TICKS = 24;

/**
 * Hunting traits. Speeds in tiles/tick, distances in tiles, times in ticks (40 a second at normal speed).
 * hungry: hunger (one a tick) at which a hunt starts. charge: distance at which the sprint starts. strike: chance that
 * a blow within reach kills a deer. damage: one blow against a person who attacks or corners the cat, before armour.
 */
export const CAT_TRAITS = Object.freeze({
  lion: Object.freeze({ sprint: 0.066, stalk: 0.015, stamina: 100, hungry: 6500, charge: 2.8, strike: 0.55, damage: 9, restChance: 0.65 }),
  lioness: Object.freeze({ sprint: 0.07, stalk: 0.016, stamina: 120, hungry: 6500, charge: 2.9, strike: 0.48, damage: 7, restChance: 0.6 }),
  tiger: Object.freeze({ sprint: 0.082, stalk: 0.013, stamina: 70, hungry: 7000, charge: 2.6, strike: 0.5, damage: 9, restChance: 0.4 }),
  tigress: Object.freeze({ sprint: 0.082, stalk: 0.013, stamina: 70, hungry: 7000, charge: 2.6, strike: 0.5, damage: 8, restChance: 0.4 }),
});
const GRAZER_STAMINA = 240;
export function maxStamina(species) { return CAT_TRAITS[species]?.stamina ?? GRAZER_STAMINA; }

export function isHuntable(a) {
  return !!a && a.state !== 'dead' && a.hp > 0 && !YOUNG_SPECIES.has(a.species) && !FRIENDLY_SPECIES.has(a.species) && !WATER_SPECIES.has(a.species);
}

const count = (v, max) => (Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0);
const idOrNull = (v) => (Number.isFinite(v) ? Math.floor(v) : null);

/**
 * Give an animal every behaviour field, keeping valid values: new animals, old saves and damaged saves.
 * preyId: the animal it hunts or eats. foeId: whom it fights off (a unit; for a deer, a cat), for foeTicks more ticks;
 * foeRest: ticks before it fights again. wary: ticks before it looks up again or plans again. cornerTicks: how long it has been trapped.
 */
export function fillAnimalFields(d) {
  const cat = CAT_TRAITS[d.species];
  d.stateTicks = count(d.stateTicks, 1e9);
  d.preyId = idOrNull(d.preyId);
  const full = maxStamina(d.species);
  d.stamina = Number.isFinite(d.stamina) ? Math.max(0, Math.min(full, d.stamina)) : full;
  d.wary = count(d.wary, 1e5);
  d.foeId = idOrNull(d.foeId);
  if (cat) {
    // The first hunt comes at a different time for every animal.
    d.hunger = Number.isFinite(d.hunger) ? count(d.hunger, 1e6) : Math.floor((0.25 + 0.6 * (Number(d.seed01) || 0)) * cat.hungry);
    d.foeTicks = count(d.foeTicks, 1000);
    d.foeRest = count(d.foeRest, 1000);
    d.cornerTicks = count(d.cornerTicks, 1000);
    d.defensiveSwipeTicks = count(d.defensiveSwipeTicks, 18);
    d.swipeDir = count(d.swipeDir, 7);
    d.swipeFace = d.swipeFace === -1 ? -1 : 1;
  } else {
    delete d.hunger; delete d.foeTicks; delete d.foeRest; delete d.cornerTicks;
  }
  return d;
}
