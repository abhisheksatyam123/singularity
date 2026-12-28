// Offsets from the projected sprite pivot, before camera zoom. The Stone Age
// hearth is in the foreground, NOT at the centre of the Civic Center roof.
// Each tuple: x, y, reach, intensity. Uninhabited storage, walls etc. stay dark.
const DOOR = [-6, -3, 40, 0.76];
const FORGE = [3, -5, 70, 1];
const GATE = [-4, 5, 54, 0.84];
const LAMPS = {
  civic_center: [0, 5, 88, 1], mud_hut: DOOR, timber_house: DOOR, adobe_house: DOOR,
  brick_apartment: DOOR, manor_house: DOOR, arcology: DOOR, monastery: DOOR,
  armory_workshop: FORGE, blacksmith: FORGE, bronze_smithy: FORGE,
  pottery_kiln: FORGE, gunsmith_armory: FORGE, siege_workshop: FORGE,
  watchtower: [0, -32, 45, 0.9], watch_tower: [0, -32, 45, 0.9],
  barracks: GATE, castle: GATE, gatehouse: GATE, research_hall: DOOR,
  granary: DOOR, market: GATE, shipyard: GATE, dock: GATE, river_port: GATE,
};
const STONE = {
  civic_center: [1, 20, 103, 1], mud_hut: [-8, 0, 45, 0.82],
  armory_workshop: [-14, -6, 62, 0.92], granary: [-15, 0, 37, 0.68],
  barracks: [-15, 8, 57, 0.85], watch_tower: [0, -39, 42, 0.89],
};

export function collectSettlementLight(lights, item, zoom, tick = null) {
  const b = item.entity;
  if (b.completed === false || b.hp <= 0 || item.constructionPct < 1) return;
  const lamp = (item.eraIndex === 0 && STONE[b.typeId]) || LAMPS[b.typeId];
  if (!lamp) return;
  const [x, y, radius, strength] = lamp;
  const active = b.craftJob ? 1.18 : 1;
  // Tick-based, not wall time: pause freezes the fire. Electric lights stay steady.
  const phase = tick == null ? 0 : tick * 0.29 + (b.x || 0) * 13 + (b.y || 0) * 7;
  const flicker = item.eraIndex < 5 && tick != null
    ? 1 + 0.035 * Math.sin(phase) + 0.022 * Math.sin(phase * 1.71) : 1;
  lights.push(item.sx + x * zoom, item.sy + y * zoom, radius * zoom * active * flicker, strength * active);
}
