// Stone Age people as native pixel art. HOWTO.md explains the whole folder.
//
// personRows('<kind>:<clip><frame>:<dir>') returns rows of palette characters, for
// example personRows('villager:walk3:SW'). Hauling takes an optional load:
// 'villager:haul3:SW:wood', then '@<outfit>' and '#<light>' (lights.js). Unknown keys return null.
import { dressed } from './equipment.js';
import { LOAD_NAMES } from './views.js';
import { GROUND } from './geometry.js';
import { CHARACTERS } from './character.js';
import { sidePose, sideRows } from './sideview.js';
import { rigPose, rigRows } from './rig.js';
import { lightBearer } from './lights.js';
import { fallenPose, fallenRows } from './fallen.js';

// One line per character, in the order in which lists and sheets show them.
// The empty braces are for install.sh, which rewrites every "from" line.
import {} from './villager.js';
import {} from './clubman.js';
import {} from './woman.js';
import {} from './spearman.js';
import {} from './archer.js';
import {} from './oldman.js';
import {} from './shaman.js';
import {} from './chieftain.js';
import { ERA_INK } from './eraPalette.js';
import {} from './pikeman.js';
import {} from './skirmisher.js';
import {} from './general.js';
import {} from './iron_smith.js';
import {} from './champion.js';
import {} from './crossbowman.js';
import {} from './hand_cannoneer.js';
import {} from './monk.js';
import {} from './spy.js';
import {} from './firearms.js';
import {} from './modernUnits.js';

export { TEAM_CHARACTERS } from './art.js';
const all = [...CHARACTERS.values()];
const byKind = (pick) => Object.fromEntries(all.map((character) => [character.kind, pick(character)]));

export const PEOPLE_KINDS = all.map((character) => character.kind);
// The game mirrors SW, W and NW for the three eastern directions.
export const PEOPLE_DIRS = ['S', 'SW', 'W', 'NW', 'N'];
export const PEOPLE_LOADS = LOAD_NAMES;
export const PEOPLE_CLIPS = byKind((character) => character.counts);
export const PEOPLE_PALETTES = byKind((character) => ({ ...ERA_INK, ...character.palette }));

// Canvas of a kind, and its ground contact point: the middle of the row under the boots.
export function personSize(kind) {
  const character = CHARACTERS.get(kind);
  return character ? { width: character.size.width, height: character.size.height } : null;
}
export function personAnchor(kind) {
  const character = CHARACTERS.get(kind);
  return character ? { x: character.size.originX, y: character.size.originY + GROUND + 1 } : null;
}
// The anchor of the usual 80x64 canvas. Prefer personAnchor(kind).
export const PEOPLE_ANCHOR = personAnchor('villager');

// Splits a key into its parts, or returns null when any of them is unknown.
export function parseKey(key) {
  const match = /^([a-z][a-z_]*):([a-z][a-z_]*)(\d):([A-Z]+)(?::([a-z]+))?$/.exec(key);
  if (!match) return null;
  const [, kind, clip, digit, dir, load] = match;
  const frame = Number(digit);
  const character = CHARACTERS.get(kind);
  if (!character || !PEOPLE_DIRS.includes(dir)) return null;
  if (!Object.hasOwn(character.counts, clip) || frame >= character.counts[clip]) return null;
  if (load !== undefined && (character.clips[clip].cycle !== 'haul' || !PEOPLE_LOADS.includes(load))) return null;
  // Which module draws it.
  let source = 'rig';
  if ((dir === 'SW' || dir === 'W') && character.sideClips.includes(clip)) source = 'side';
  if (clip === 'dead' || (clip === 'death' && frame > 2)) source = 'fallen';
  return { kind, clip, frame, dir, load, source };
}

export function personRows(key) {
  const [figure, light] = key.split('#');
  const [body, outfit] = figure.split('@');
  const parts = parseKey(body);
  if (!parts) return null;
  const { kind, clip, frame, dir, load, source } = parts;
  // The approved side drawings have fixed tools. For inventory variants the
  // jointed view draws the same outfit in every direction, including falls. So it does for a light.
  if (outfit || light) {
    const plain = CHARACTERS.get(kind);
    const character = lightBearer(outfit ? dressed(plain, outfit) : plain, light);
    if (source === 'fallen') return fallenRows(kind, clip === 'dead' ? 5 : frame, dir, false, character);
    return rigRows(kind, clip, frame, dir, load, false, character);
  }
  if (source === 'side') return sideRows(key);
  if (source === 'fallen') return fallenRows(kind, clip === 'dead' ? 5 : frame, dir);
  return rigRows(kind, clip, frame, dir, load);
}

// The same figure without its tools: he must be recognisable by body and head alone.
export function bareRows(key) {
  const parts = parseKey(key);
  if (!parts) return null;
  const { kind, clip, frame, dir, source } = parts;
  if (source === 'fallen') return fallenRows(kind, clip === 'dead' ? 5 : frame, dir, true);
  return rigRows(kind, clip, frame, dir, undefined, true);
}

// Joint positions behind a frame, for tests.
export function personPose(key) {
  const parts = parseKey(key);
  if (!parts) return null;
  const { kind, clip, frame, dir, source } = parts;
  if (source === 'side') return sidePose(key);
  if (source === 'fallen') return fallenPose(kind, clip === 'dead' ? 5 : frame, dir);
  return rigPose(kind, clip, frame, dir);
}
