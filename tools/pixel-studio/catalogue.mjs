// Every sprite key Pixel Studio lists, grouped for browsing. Frames that are not drawn yet are left out.
import { PIXEL_PLANT_KINDS, generatedRows } from '../../js/renderer/civ/pixelSprites.js';
import { PIXEL_TREES } from '../../js/renderer/civ/pixelTrees.js';
import { PIXEL_DEPOSITS } from '../../js/renderer/civ/pixelDeposits.js';
import { PEOPLE_CLIPS, PEOPLE_DIRS, PEOPLE_KINDS, PEOPLE_LOADS } from '../../js/renderer/civ/people/people.js';
import { DEAD_KINDS, WILDLIFE_CLIPS } from '../../js/renderer/civ/wildlifeClips.js';

/** Group name per animal; the names the studio already used. */
const GROUP = { deer: 'deer', boar: 'boar', bird: 'birds', lion: 'cats/lion', lioness: 'cats/lioness', cub: 'cats/cub', tiger: 'cats/tiger', tigress: 'cats/tigress' };

/** Key of every contract frame of an animal; deer come without (`:0`) and with (`:1`) antlers. */
export function animalKeys(kind) {
  const poses = Object.entries(WILDLIFE_CLIPS[kind]).flatMap(([clip, n]) => Array.from({ length: n }, (_, f) => clip + f));
  if (DEAD_KINDS.includes(kind)) poses.push('dead');
  return poses.flatMap((p) => (kind === 'deer' ? [kind + ':' + p + ':0', kind + ':' + p + ':1'] : [kind + ':' + p]));
}

/** Key of every frame of a person, one facing after another; `:<load>` for the things they carry. */
export function personKeys(kind) {
  return PEOPLE_DIRS.flatMap((dir) => Object.entries(PEOPLE_CLIPS[kind]).flatMap(([clip, n]) => (
    ['', ...(clip === 'haul' ? PEOPLE_LOADS.map((l) => ':' + l) : [])].flatMap((load) => Array.from({ length: n }, (_, f) => kind + ':' + clip + f + ':' + dir + load)))));
}

/** @returns {Map<string, string[]>} group -> keys */
export function catalogue() {
  const groups = new Map();
  const add = (group, key) => { if (!generatedRows(key)) return; if (!groups.has(group)) groups.set(group, []); groups.get(group).push(key); };
  for (const id of Object.keys(PIXEL_TREES)) for (let f = 0; f < PIXEL_TREES[id].length; f++) add('trees', 'tree:' + id + ':' + f);
  for (const k of PIXEL_PLANT_KINDS) add('plants', k);
  for (const t of Object.keys(PIXEL_DEPOSITS)) for (let l = 0; l < PIXEL_DEPOSITS[t].length; l++) add('deposits', 'deposit:' + t + ':' + l);
  for (const kind of Object.keys(WILDLIFE_CLIPS)) for (const key of animalKeys(kind)) add(GROUP[kind] || 'fauna/' + kind, key);
  for (const kind of PEOPLE_KINDS) for (const key of personKeys(kind)) add('people/' + kind, key);
  return groups;
}
