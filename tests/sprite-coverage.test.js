// Every unit and building needs art throughout its lifetime. tools/sprites/sprite-gallery.mjs checks the live draw path.
import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CIV_ERAS } from '../js/config/civ/civRtsEras.js';
import { CIV_BUILDINGS, CIV_UNIT_TYPES } from '../js/config/civ/civUnits.js';
import { isPalisade } from '../js/config/civ/palisade.js';
import { skipLegacyPainted } from '../js/renderer/civ/civBuildingModels.js';
import { PAINTED_MAX_ERA } from '../js/renderer/core/paintedSprites.js';
import { personHasClip, personKindFor } from '../js/renderer/civ/pixelPeople.js';

const root = resolve(import.meta.dir, '..');
const manifest = JSON.parse(readFileSync(join(root, 'assets/sprites/buildings/manifest.json'), 'utf8')).buildings;
const CLIPS = ['idle', 'walk', 'attack', 'death'];
const WORK = ['chop', 'mine', 'forage', 'build', 'farm', 'haul'];

function unitHasArt(def, age) {
  const clips = def.id === 'villager' ? [...CLIPS, ...WORK] : CLIPS;
  // ids 2 and 3: both looks of a villager
  return [2, 3].every((id) => personKindFor(def.id, id, age) && clips.every((clip) => personHasClip(def.id, id, age, clip)));
}

/** The same choice as getPaintedBuilding (paintedSprites.js): the newest picture up to this age, else the base one. */
function buildingHasArt(def, age) {
  if (isPalisade({ typeId: def.id })) return true;
  const entry = manifest[def.id];
  if (!entry || skipLegacyPainted(def.id, age) || age > (PAINTED_MAX_ERA[def.id] ?? 7)) return false;
  let src = entry.src;
  for (let i = age; i >= 0; i--) if (entry.eras?.[i]) { src = entry.eras[i]; break; }
  return Boolean(src) && existsSync(join(root, src));
}

/** { id: 'ages without art' } */
function gaps(defs, from, has) {
  const out = {};
  for (const def of defs) {
    const ages = CIV_ERAS.map((_, age) => age).filter((age) => age >= from(def) && !has(def, age)).join('');
    if (ages) out[def.id] = ages;
  }
  return out;
}
const unitGaps = () => gaps(CIV_UNIT_TYPES, (d) => d.eraMin, unitHasArt);
const buildingGaps = () => gaps(CIV_BUILDINGS, (d) => d.eraMin ?? CIV_ERAS.findIndex((e) => e.id === d.eraId), buildingHasArt);

describe('sprite coverage', () => {
  test('every unit has native art for each clip and age', () => {
    expect(unitGaps()).toEqual({});
  });
  test('every building has its own or an earlier sprite in each age', () => {
    expect(buildingGaps()).toEqual({});
  });
});
