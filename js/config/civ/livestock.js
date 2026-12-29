/**
 * Livestock taming, breeding, effects, and mounted-unit animal costs.
 * Pure config module: zero imports, zero DOM, zero RNG.
 *
 * Rules:
 * - Players and campaign rivals must discover the tech for a species before taming/owning it.
 * - Wild wolves tame into dogs (fire_hearths). Oxen require domestication_and_plow. Horses require horse_taming.
 * - Breeding runs at a completed `animal_pen` using food and time, with no hard ownership cap.
 *   Breeding with >= 2 owned animals uses `breedTicks`. Breeding with 1 owned animal is allowed at
 *   `breedTicks * soloBreedMult` (2x longer) so losing a single wild animal never creates a dead end.
 * - Camels and elephants (camel_rider, camel_archer, war_elephant) are intentionally unchanged.
 */

export const LIVESTOCK_KINDS = Object.freeze(['dog', 'ox', 'horse']);

export const LIVESTOCK = Object.freeze({
  dog: Object.freeze({
    id: 'dog',
    name: 'Dog',
    primaryWildSpecies: 'wolf',
    wildSpecies: Object.freeze(['wolf', 'dog']),
    tamedSpecies: 'dog',
    tech: 'fire_hearths',
    tameTicks: 160,
    tameRange: 1.8,
    breedCost: Object.freeze({ food: 40 }),
    breedTicks: 240,
    breedMinOwned: 2,
    soloBreedMult: 2,
    effects: Object.freeze({
      guardRadius: 10,
      maxRadiusPerExtraDog: 0.5,
      maxGuardRadius: 16,
      deterRadius: 3.0,
      deterSpeed: 0.072,
      threats: Object.freeze(['wolf', 'hyena', 'snake', 'lion', 'lioness', 'tiger', 'tigress']),
    }),
  }),
  ox: Object.freeze({
    id: 'ox',
    name: 'Ox',
    primaryWildSpecies: 'ox',
    wildSpecies: Object.freeze(['ox']),
    tamedSpecies: 'ox',
    tech: 'domestication_and_plow',
    tameTicks: 220,
    tameRange: 1.9,
    breedCost: Object.freeze({ food: 75 }),
    breedTicks: 360,
    breedMinOwned: 2,
    soloBreedMult: 2,
    effects: Object.freeze({
      farmBonusPerOx: 0.05,
      farmBonusCap: 0.35,
      haulBonusPerOx: 2,
      haulBonusCap: 12,
    }),
  }),
  horse: Object.freeze({
    id: 'horse',
    name: 'Horse',
    primaryWildSpecies: 'horse',
    wildSpecies: Object.freeze(['horse']),
    tamedSpecies: 'horse',
    tech: 'horse_taming',
    tameTicks: 240,
    tameRange: 1.9,
    breedCost: Object.freeze({ food: 90 }),
    breedTicks: 400,
    breedMinOwned: 2,
    soloBreedMult: 2,
    effects: Object.freeze({
      enablesMounted: true,
    }),
  }),
});

/** Animals consumed when queuing each horse-mounted or horse/ox-drawn unit in the campaign. */
export const UNIT_LIVESTOCK = Object.freeze({
  war_chariot: Object.freeze({ horse: 2 }),
  bullock_cart: Object.freeze({ ox: 1 }),
  cavalry: Object.freeze({ horse: 1 }),
  horse_archer: Object.freeze({ horse: 1 }),
  knight: Object.freeze({ horse: 1 }),
  hussar: Object.freeze({ horse: 1 }),
  paladin: Object.freeze({ horse: 1 }),
  dragoon: Object.freeze({ horse: 1 }),
  mounted_rifleman: Object.freeze({ horse: 1 }),
  supply_wagon: Object.freeze({ horse: 2 }),
  trade_cart: Object.freeze({ horse: 1 }),
});

/** Return the frozen animal cost map for a unit typeId, or null if it consumes no livestock. */
export function livestockNeed(typeId) {
  return Object.prototype.hasOwnProperty.call(UNIT_LIVESTOCK, typeId) ? UNIT_LIVESTOCK[typeId] : null;
}

/** Return the livestock kind id ('dog' | 'ox' | 'horse') matching a wild species, or null. */
export function livestockKindForSpecies(species) {
  if (!species) return null;
  for (let i = 0; i < LIVESTOCK_KINDS.length; i++) {
    const kind = LIVESTOCK_KINDS[i];
    if (LIVESTOCK[kind].wildSpecies.includes(species)) return kind;
  }
  return null;
}

/** Create a fresh zeroed livestock counter object. */
export function zeroLivestock() {
  return { dog: 0, ox: 0, horse: 0 };
}
