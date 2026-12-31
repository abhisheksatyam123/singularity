/**
 * Gear of the people who ride or drive a rig. The crew are ordinary foot figures (people/), so a rig only names the
 * outfit they wear and the costume pieces are drawn once for both. Only gear that shows goes into a frame key; a unit
 * without an inventory (skirmish, Battle Lab, old saves, portraits) is armed and wears the rig's standard dress.
 */
import { CLOTHES_VEST } from './people/equipment.js';

const UNARMED = 'fists';
const LINEN = 'clo_woven_linen_tunic', PADDED = 'clo_padded_bronze_gambeson', LEGION = 'clo_legion_wool_tunic';
const rig = (kind, age, weapons, clothes, dress = ['', '']) => Object.freeze({
  kind, age, weapons: Object.freeze(weapons), clothes: Object.freeze(clothes), dress: Object.freeze(dress),
});
const BOWS = { wpn_composite_recurve_bow: 'recurve', wpn_steel_crossbow_warbow: 'warbow' };

/**
 * Rigs whose crew show their inventory. kind: foot figure; age: base costume of its outfit ('stone' adds no helmet, for
 * a man in a turban); weapons: what the unit may carry -> gear name in people/equipment.js, '' when the rig draws the
 * weapon itself; clothes: what it may wear; dress: gear and vest of the standard picture.
 */
export const RIG_CREW = Object.freeze({
  war_chariot: rig('skirmisher', 'iron', { wpn_chariot_lance: '' }, [LINEN, PADDED]),
  horse_archer: rig('stone_age_archer', 'iron', BOWS, [PADDED, LEGION], ['recurve', 'mail']),
  camel_archer: rig('stone_age_archer', 'iron', BOWS, [PADDED, LEGION], ['recurve', 'mail']),
  camel_rider: rig('spearman', 'stone', { wpn_desert_lance: '' }, [PADDED, LEGION]),
  war_elephant: rig('spearman', 'stone', { wpn_desert_lance: '' }, []),
});
const crewOf = (typeId) => (Object.hasOwn(RIG_CREW, typeId) ? RIG_CREW[typeId] : null);

/** Costume piece of the clothes a crew wears, or '' when they are not among the ones the unit may wear. */
export function crewVest(typeId, equipment) {
  const worn = equipment?.clothes;
  return crewOf(typeId)?.clothes.includes(worn) ? CLOTHES_VEST[worn] : '';
}

/** Outfit of a rig's crew as '<age>-<gear>-<vest>' (people/equipment.js), or '' for the standard dress. */
export function crewOutfit(typeId, equipment) {
  const crew = crewOf(typeId);
  if (!crew || !equipment) return '';
  const gear = Object.hasOwn(crew.weapons, equipment.weapon ?? '') ? crew.weapons[equipment.weapon] : UNARMED;
  const vest = crewVest(typeId, equipment) || crew.dress[1];
  return gear === crew.dress[0] && vest === crew.dress[1] ? '' : [crew.age, gear, vest].join('-');
}

const outfits = new Map();
/** Every outfit a rig can show, the standard one first. */
export function crewOutfits(typeId) {
  if (!outfits.has(typeId)) {
    const crew = crewOf(typeId);
    outfits.set(typeId, crew ? [...Object.keys(crew.weapons), null].flatMap((weapon) => (
      [null, ...crew.clothes].map((clothes) => crewOutfit(typeId, { weapon, clothes })))) : ['']);
  }
  return outfits.get(typeId);
}

/** What the crew figure is drawn with: the outfit of the key, or the rig's standard dress ('' = the plain figure). */
export function crewDress(typeId, outfit) {
  const crew = crewOf(typeId);
  return outfit || (crew?.dress.some(Boolean) ? [crew.age, ...crew.dress].join('-') : '');
}

export const crewArmed = (outfit) => outfit.split('-')[1] !== UNARMED;
