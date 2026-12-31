// Writes js/renderer/civ/buildingActivity.data.js from the point files of the picture makers. Run again after a picture
// changes: bun tools/sprites/building-activity-points.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dir, '../..');
const art = join(root, 'tools/data/building-activity');
const read = (name) => JSON.parse(readFileSync(join(art, name), 'utf8'));
const pngSize = (name) => {
  const b = readFileSync(join(root, 'assets/sprites/buildings', name));
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};
const relative = (file) => file.replace(/^.*assets\/sprites\/buildings\//, '');
const mid = (p) => (p.length === 4 ? [(p[0] + p[2]) / 2, (p[1] + p[3]) / 2] : p);

/** One picture: points in art pixels (k PNG pixels each) to the effect list. moving = { what, at } or rects. */
function effects(points, k) {
  const out = [], at = (fx, [x, y], extra = {}) => out.push({ fx, x: Math.round(x * k), y: Math.round(y * k), ...extra });
  const list = (v) => (!v?.length ? [] : Array.isArray(v[0]) ? v : [v]);
  const chimneys = list(points.chimney), fires = list(points.fire), windows = list(points.window || points.windows), doors = list(points.door);
  for (const p of chimneys.slice(0, 2)) at('smoke', p.length === 4 ? [(p[0] + p[2]) / 2, p[1]] : p);
  for (const p of fires.slice(0, 2)) at('fire', p.length === 4 ? [(p[0] + p[2]) / 2, p[3]] : p);
  for (const p of windows.slice(0, 2)) {
    const r = p.length === 4 ? p : [p[0] - 1, p[1] - 1, p[0] + 1, p[1] + 1];
    at('window', [r[0], r[1]], { w: Math.round((r[2] - r[0] + 1) * k), h: Math.round((r[3] - r[1] + 1) * k) });
  }
  const what = points.moving?.what || '';
  if (/wheel|pulley/.test(what)) at('wheel', points.moving.at);
  if (!chimneys.length && /smoke|steam/.test(what)) at('smoke', points.moving.at);
  return { out, door: doors[0] ? mid(doors[0]) : null, doorBottom: doors[0]?.length === 4 ? doors[0][3] : doors[0]?.[1] };
}

/** The worker stands just outside the door and works towards it; without a door, in front of the building. */
function worker({ out, door, doorBottom }, anchor, k) {
  const [x, y] = door ? [door[0] - 7, doorBottom + 4] : [anchor[0] - 8, anchor[1] + 8];
  out.push({ fx: 'worker', x: Math.round(x * k), y: Math.round(y * k), dir: 1, pose: 'build' });
  return out;
}

const data = {};
// Early buildings, picked on the PNG itself.
Object.assign(data, read('early.json'));
// Buildings that had no picture before: one point per element, in art pixels.
for (const b of Object.values(read('building-points.json'))) {
  const name = relative(b.file), k = pngSize(name)[0] / (b.anchor[0] * 2);
  data[name] = worker(effects(b, k), b.anchor, k);
}
// Later looks: rects in art pixels of the given canvas.
for (const [typeId, ages] of Object.entries(read('building-points-ages.json').buildings)) {
  for (const e of Object.values(ages)) {
    const name = relative(e.file), k = pngSize(name)[0] / e.canvas[0];
    const list = effects(e.points, k);
    data[name] = typeId === 'animal_pen'
      ? [{ fx: 'animals', x: Math.round(e.canvas[0] * e.anchor[0] * k), y: Math.round(e.canvas[1] * e.anchor[1] * k) }]
      : /wall|gate$/.test(typeId) ? list.out : worker(list, [e.canvas[0] * e.anchor[0], e.canvas[1] * e.anchor[1]], k);
  }
}

const value = (v) => (typeof v === 'string' ? `'${v}'` : String(v));
const entry = (e) => `    { ${Object.entries(e).map(([key, v]) => `${key}: ${value(v)}`).join(', ')} },\n`;
const lines = Object.keys(data).sort().map((name) => `  '${name}': [\n` + data[name].map(entry).join('') + '  ],\n');
const target = join(root, 'js/renderer/civ/buildingActivity.data.js');
const head = readFileSync(target, 'utf8').split('export const BUILDING_ACTIVITY')[0];
writeFileSync(target, head + 'export const BUILDING_ACTIVITY = {\n' + lines.join('') + '};\n');
console.log(`${lines.length} pictures written`);
