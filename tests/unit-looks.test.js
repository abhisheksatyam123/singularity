// Protects equivalence between shared look key lookup and explicit key strings across units, ages, items and poses.
// Covers civUnits.js, civWeapons.js and pixelPeople.js.
import { expect, test } from 'bun:test';
import { CIV_UNIT_TYPES } from '../js/config/civ/civUnits.js';
import { CIV_WEAPON_BY_ID } from '../js/config/civ/civWeapons.js';
import { personFrameKey, personKindFor } from '../js/renderer/civ/pixelPeople.js';

const POSES = ['idle', 'walk', 'haul', 'attack', 'hit', 'death', 'dead', 'chop', 'mine', 'forage', 'gather', 'build', 'farm', 'rally', 'command', 'ground_slam', 'recover', 'nonsense'];

test('a key found through the shared look is the key spelled out, for every unit, age, item, pose, facing, light and load', () => {
  let checked = 0;
  for (let era = 0; era < 8; era++) for (const { id: typeId } of CIV_UNIT_TYPES) {
    const kind = personKindFor(typeId, 7, era);
    if (!kind) continue;
    const items = Object.values(CIV_WEAPON_BY_ID).filter((item) => item.appliesTo?.includes(typeId));
    const slot = { weapon: 'weapon', clothes: 'clothes', armor: 'armor', tool: 'tool' };
    const unit = { id: 7, typeId, equipment: null }; // one unit that changes its gear, as in the game
    for (const item of [null, undefined, ...items]) {
      unit.equipment = item === null ? null : { weapon: null, clothes: null, armor: null, tool: null, ...(item && { [slot[item.kind]]: item.id }) };
      for (const pose of POSES) for (const time of [{ phase: 0 }, { phase: 0.61 }, { phase: 0.999 }, { phase: null, frame: 2 }, { phase: null, frame: 99 }, { phase: null }]) {
        const dir8 = checked % 8, light = [undefined, 'torch', 'lantern', 'lamp'][checked % 5] , carry = [null, 'wood', 'ore', 'gold', 'food', 'stone', 'other'][checked % 7];
        const sel = { pose, dir8, light, carry, ...time };
        const spelled = personFrameKey(kind, sel, { typeId, equipment: unit.equipment }, era); // no id: no look
        expect(personFrameKey(kind, sel, unit, era)).toBe(spelled);
        expect(personFrameKey(kind, sel, unit, era)).toBe(spelled);
        checked++;
      }
    }
  }
  expect(checked).toBeGreaterThan(50000);
}, 60000);
