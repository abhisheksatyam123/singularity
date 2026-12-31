/** Night light of a settlement: one emitter per real fire, doorway or window of the building picture. */
import { ACTIVITY_MIN_ZOOM, drawFlame, mirrored, picturePoints } from './buildingActivity.js';
import { BUILDING_ACTIVITY } from './buildingActivity.data.js';
import { facingFor } from './gateFacing.js';

/** x, y, ground reach, height | r, g, b (with power), facing | opening: centre offset x, y, half width, half height. */
export const FLOATS_PER_LIGHT = 12;

/** Nobody spends the night here. */
const DARK = new Set(['storage_pit', 'storage_depot', 'lumber_camp', 'quarry_camp', 'animal_pen', 'irrigation_sluice', 'scaffold_tower',
  'palisade_wall', 'palisade_gate', 'mudbrick_wall', 'stone_wall', 'wall_gate', 'wall_gate_y', 'wonder_pyramids', 'wonder_terracotta_army']);

// Light colour by age: open fire and oil, then gas and tungsten, then white electric, then cool white.
const FIRE = [1.12, 0.60, 0.22], TUNGSTEN = [1.02, 0.74, 0.42], ELECTRIC = [0.92, 0.84, 0.64], COOL = [0.66, 0.84, 0.95];
const lampColor = (era) => (era < 5 ? FIRE : era === 5 ? TUNGSTEN : era === 6 ? ELECTRIC : COOL);

/** Openings (PNG pixels) of pictures without a fire or window in buildingActivity.data.js: that list also makes a
 * building look busy, a door only lets light out. Loose boxes are fine, only their dark pixels glow. */
const door = (x, y, w, h) => [{ fx: 'window', x, y, w, h }];
const DOORS = {
  'stone/mud_hut_v2.png': door(100, 182, 28, 54), 'stone/mud_hut.png': door(96, 178, 26, 28),
  'iron/granary.png': door(66, 144, 30, 48), 'industrial/granary.png': door(120, 177, 12, 36), 'ai/granary.png': door(180, 111, 9, 21),
  'bronze/adobe_house.png': [...door(154, 186, 16, 28), ...door(60, 150, 18, 22)],
  'bronze/river_port.png': door(128, 186, 16, 20),
  'medieval/manor_house.png': [...door(166, 160, 32, 48), ...door(70, 160, 10, 20)],
  'medieval/watermill.png': door(78, 174, 32, 42), 'medieval/blacksmith.png': door(134, 180, 32, 44),
  'medieval/market.png': door(148, 156, 32, 28), 'medieval/gatehouse.png': door(116, 168, 40, 64),
  'medieval/siege_workshop.png': door(44, 174, 36, 28), 'medieval/shipyard.png': door(120, 158, 28, 38),
  'medieval/dock.png': door(166, 212, 12, 26), 'medieval/castle.png': door(116, 222, 24, 28),
  'medieval/monastery.png': door(168, 180, 32, 44), 'medieval/timber_house.png': door(64, 144, 34, 54),
};

// Pictures with an open fire but no recorded point, and buildings drawn without a picture: offsets from the ground
// anchor in world px. x, y, reach, power, height above the ground, side for a doorway.
const HEARTH = [0, 6, 140, 1, 0], FORGE = [3, -5, 96, 0.95, 0], GATE = [-4, 5, 84, 0.8, 0], BRAZIER = [0, -34, 92, 0.75, 34];
const DOOR = [-6, -3, 66, 0.72, 0, -1];
const FIRES = {
  civic_center: HEARTH, armory_workshop: FORGE, blacksmith: FORGE, bronze_smithy: FORGE, pottery_kiln: FORGE,
  gunsmith_armory: FORGE, siege_workshop: FORGE, watchtower: BRAZIER, watch_tower: BRAZIER, barracks: GATE, castle: GATE,
  gatehouse: GATE, market: GATE, shipyard: GATE, dock: GATE, river_port: GATE, mud_hut: DOOR, timber_house: DOOR,
  adobe_house: DOOR, brick_apartment: DOOR, manor_house: DOOR, arcology: DOOR, monastery: DOOR, research_hall: DOOR, granary: DOOR,
};
const STONE_FIRES = { civic_center: [1, 20, 140, 1, 0], armory_workshop: [-14, -6, 92, 0.9, 0], barracks: [-15, 8, 84, 0.85, 0],
  watch_tower: [0, -39, 92, 0.75, 39] };

const TABLE = { ...DOORS };
for (const [name, list] of Object.entries(BUILDING_ACTIVITY)) {
  const lit = list.filter((p) => p.fx === 'fire' || p.fx === 'window');
  if (lit.length) TABLE[name] = lit;
}
const TOWERS = new Set(['watch_tower', 'watchtower']);

/** Lit fires and openings of a finished building, relative to its ground anchor in world px. */
function emitters(item) {
  const b = item.entity, typeId = b.typeId, era = item.eraIndex || 0;
  if (b.completed === false || b.hp <= 0 || item.constructionPct < 1 || DARK.has(typeId)) return [];
  const facing = facingFor(typeId, era, item.gateAxis);
  const points = picturePoints(facing.typeId, era, TABLE, true);
  if (!points) {
    const f = (era === 0 && STONE_FIRES[typeId]) || FIRES[typeId];
    return f ? [{ x: f[0], y: f[1], reach: f[2], power: f[3], height: f[4], side: f[5] || 0, hole: [0, 0, 0, 0] }] : [];
  }
  return (facing.mirror ? mirrored(points) : points).map((p) => {
    if (p.fx === 'fire') {
      // A flame high on the picture is a chimney flare or tower brazier: its pool lies on the ground below.
      const height = Math.max(0, Math.min(60, -p.at[1] - 8));
      const hearth = typeId === 'civic_center';
      return { x: p.at[0], y: p.at[1], reach: hearth ? 140 : 96, power: hearth ? 1 : 0.9, height, side: 0, hole: [0, 0, 0, 0] };
    }
    const [w, h] = p.size, x = p.at[0] + w / 2, foot = p.at[1] + h;
    // Tall openings reach the floor; small ones are windows in the wall above it.
    const tall = h > 8, height = tall ? 0 : TOWERS.has(typeId) ? 34 : 9;
    return { x, y: foot, reach: tall ? 78 : 56, power: tall ? 0.85 : 0.5, height, side: x > 1 ? 1 : -1, hole: [0, -h / 2, w / 2, h / 2] };
  });
}

export function collectSettlementLight(lights, item, zoom, tick = null) {
  const b = item.entity, era = item.eraIndex || 0, color = lampColor(era), active = b.craftJob ? 1.18 : 1;
  emitters(item).forEach((e, i) => {
    // Tick-based, not wall time: pause freezes the fire. Electric lights stay steady.
    const phase = tick == null ? 0 : tick * 0.29 + (b.x || 0) * 13 + (b.y || 0) * 7 + i * 5;
    const flicker = era < 5 && tick != null ? 1 + 0.035 * Math.sin(phase) + 0.022 * Math.sin(phase * 1.71) : 1;
    const power = e.power * active * flicker;
    lights.push(item.sx + e.x * zoom, item.sy + e.y * zoom, e.reach * zoom * active * flicker, e.height * zoom,
      color[0] * power, color[1] * power, color[2] * power, e.side,
      e.hole[0] * zoom, e.hole[1] * zoom, e.hole[2] * zoom, e.hole[3] * zoom);
  });
}

/** A light needs a visible source: open fires burn at night although nobody works there. */
export function drawNightFlames(gi, ctx, item, zoom, tick) {
  if (zoom < ACTIVITY_MIN_ZOOM || (item.eraIndex || 0) > 4) return;
  const t = tick + (Number(item.entity.id) || 0) * 7;
  for (const e of emitters(item)) if (!e.side) drawFlame(gi, ctx, item.sx + e.x * zoom, item.sy + e.y * zoom, zoom, t);
}
