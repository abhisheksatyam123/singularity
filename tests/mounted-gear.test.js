// Protects mounted crew gear eligibility, default fallback rendering and distinct visuals per loadout in the single SW view.
// Covers civWeapons.js, civArmory.js, mountedCrew.js, pixelMounted.js and pixelBronzeVehicles.js.
import { expect, test } from 'bun:test';
import { CIV_WEAPON_BY_ID } from '../js/config/civ/civWeapons.js';
import { equipUnitFromArmory } from '../js/simulation/civ/economy/civArmory.js';
import { crewOutfit, crewOutfits, RIG_CREW } from '../js/renderer/civ/mountedCrew.js';
import { MOUNTED_CLIP_COUNTS, mountedKey, mountedPalette, mountedRows } from '../js/renderer/civ/pixelMounted.js';
import { vehicleKey, vehiclePalette, vehicleRows } from '../js/renderer/civ/pixelBronzeVehicles.js';
import { personFrameKey, personKindFor } from '../js/renderer/civ/pixelPeople.js';

const RIGS = Object.keys(RIG_CREW);
const gear = (weapon, clothes) => ({ weapon, clothes, armor: null, tool: null, basket: null });
const loadouts = (typeId) => [...Object.keys(RIG_CREW[typeId].weapons), null].flatMap((w) => [null, ...RIG_CREW[typeId].clothes].map((c) => gear(w, c)));
const key = (typeId, equipment, pose = 'idle', frame = 0, dir8 = 5) => mountedKey({ typeId, equipment }, { pose, frame, dir8 }, 2);
const picture = (...args) => mountedRows(key(...args)).join('\n');
const standardGear = (typeId) => gear(Object.keys(RIG_CREW[typeId].weapons)[0], null);

test('a crew lists exactly the gear its unit may equip', () => {
  for (const typeId of RIGS) {
    const legal = Object.values(CIV_WEAPON_BY_ID).filter((item) => item.appliesTo?.includes(typeId)).map((item) => item.id);
    expect([...Object.keys(RIG_CREW[typeId].weapons), ...RIG_CREW[typeId].clothes].sort(), typeId).toEqual(legal.sort());
    expect(new Set(crewOutfits(typeId)).size, typeId).toBe(loadouts(typeId).length);
  }
});

test('a rig without an inventory, or with only its own weapon, keeps the standard picture', () => {
  for (const typeId of RIGS) {
    const standard = 'mounted:' + typeId + ':idle:0';
    for (const eq of [undefined, null, standardGear(typeId)]) expect(key(typeId, eq)).toBe(standard);
  }
});

test('every loadout looks different in each living pose (SW view reused across headings)', () => {
  for (const typeId of RIGS) for (const pose of ['idle', 'walk', 'attack']) {
    const shown = loadouts(typeId);
    const clips = shown.map((eq) => {
      for (let dir8 = 0; dir8 < 8; dir8++) expect(key(typeId, eq, pose, 0, dir8)).toBe(key(typeId, eq, pose, 0, 5));
      return Array.from({ length: MOUNTED_CLIP_COUNTS[pose] }, (_, f) => picture(typeId, eq, pose, f, 5)).join('|');
    });
    expect(new Set(clips).size, typeId + ' ' + pose + ' SW').toBe(clips.length);
  }
});

test('every loadout stays on the ground, inside its canvas and in the palette', () => {
  for (const typeId of RIGS) {
    const ground = new Set();
    for (const eq of loadouts(typeId)) for (const [pose, count] of Object.entries(MOUNTED_CLIP_COUNTS)) {
      for (let f = 0; f < count; f++) {
        const k = key(typeId, eq, pose, f, 5), rows = mountedRows(k), used = rows.map((r) => /[^.]/.test(r));
        expect(used[0] || used.at(-1) || rows.some((r) => r[0] !== '.' || r.at(-1) !== '.'), k + ' clipped').toBe(false);
        ground.add(used.lastIndexOf(true));
        for (const ch of new Set(rows.join(''))) if (ch !== '.') expect(mountedPalette[ch], k + ' ' + ch).toBeTruthy();
      }
    }
    expect(ground.size, typeId).toBe(1);
  }
}, 30000);

test('unarmed crews still move when they strike, and drop no weapon when they fall', () => {
  for (const typeId of RIGS) {
    const bare = gear(null, null);
    expect(new Set([0, 1, 2, 3, 4, 5].map((f) => picture(typeId, bare, 'attack', f))).size, typeId).toBeGreaterThanOrEqual(5);
    const pixels = (eq) => picture(typeId, eq, 'death', 5).replace(/[.\n]/g, '').length;
    expect(pixels(bare), typeId).toBeLessThan(pixels(standardGear(typeId)));
  }
});

test('picking gear up from the armory changes the picture on the map', () => {
  for (const [typeId, weapon, clothes, outfit] of [
    ['war_chariot', 'wpn_chariot_lance', 'clo_padded_bronze_gambeson', 'iron--padded'],
    ['horse_archer', 'wpn_composite_recurve_bow', 'clo_legion_wool_tunic', 'iron-recurve-legion'],
    ['camel_archer', 'wpn_composite_recurve_bow', 'clo_padded_bronze_gambeson', 'iron-recurve-padded'],
    ['camel_rider', 'wpn_desert_lance', 'clo_legion_wool_tunic', 'stone--legion'],
    ['war_elephant', 'wpn_desert_lance', null, ''],
  ]) {
    const unit = { id: 9, typeId, factionId: 1, hp: 105, maxHp: 105, equipment: gear(null, null), unarmed: true };
    const at = () => personFrameKey(personKindFor(typeId, 9, 2), { pose: 'idle', frame: 0, dir8: 6 }, unit, 2);
    const before = at();
    equipUnitFromArmory(unit, { id: 1, armory: { stock: { [weapon]: 1, ...(clothes && { [clothes]: 1 }) } } });
    expect(unit.equipment.weapon, typeId).toBe(weapon);
    expect(unit.equipment.clothes, typeId).toBe(clothes);
    expect(at(), typeId).not.toBe(before);
    expect(at()).toBe('mounted:' + typeId + ':idle:0' + (outfit && '@' + outfit));
  }
});

test('lights work with gear, and gear a rig cannot carry is refused', () => {
  for (const typeId of RIGS) for (const outfit of crewOutfits(typeId).filter(Boolean)) for (const light of ['torch', 'lantern']) {
    expect(mountedRows('mounted:' + typeId + ':walk:3@' + outfit + '#' + light)?.join(''), typeId + outfit).toContain('!');
  }
  expect(mountedRows('mounted:war_chariot:idle:0@iron-rail-')).toBeNull();
  expect(mountedRows('mounted:knight:idle:0@iron-fists-')).toBeNull();
  expect(mountedRows('mounted:knight:idle:0:2:3')).toBeNull();
  expect(crewOutfit('war_elephant', gear('wpn_desert_lance', 'clo_legion_wool_tunic'))).toBe('');
});

test('the Bronze Age chariot shows the same six loadouts', () => {
  const bronze = (eq, pose, frame, dir8 = 5) => vehicleKey({ typeId: 'war_chariot', equipment: eq }, { pose, frame, dir8 });
  expect(bronze(null, 'idle', 0, 5)).toBe('vehicle:war_chariot:idle:0:1');
  for (let dir8 = 0; dir8 < 8; dir8++) expect(bronze(null, 'idle', 0, dir8)).toBe('vehicle:war_chariot:idle:0:1');
  for (const [pose, count] of [['idle', 4], ['walk', 8], ['attack', 6], ['death', 6]]) for (let f = 0; f < count; f++) {
    const pictures = loadouts('war_chariot').map((eq) => vehicleRows(bronze(eq, pose, f, 5)).join('\n'));
    expect(new Set(pictures).size, pose + f + ' SW').toBe(6);
    for (const ch of new Set(pictures.join(''))) if (!'.\n'.includes(ch)) expect(vehiclePalette[ch], ch).toBeTruthy();
  }
  const lit = bronze(gear(null, 'clo_woven_linen_tunic'), 'walk', 3, 5) + '#torch';
  expect(vehicleRows(lit).join('')).toContain('!');
  expect(vehicleRows('vehicle:war_chariot:idle:0:1:plate')).toBeNull();
  expect(vehicleRows('vehicle:war_chariot:idle:0:2:1')).toBeNull();
});
