/**
 * Units carry a light at night: a torch, later a lantern, later electric lamps and headlights. The drawn frame says
 * where it is (personFrame().lamps); here are the flame on it and the light it throws. Render-only.
 */
import { MACHINE_FLY_HEIGHT } from './pixelMachines.js';
import { drawFx, fxRows } from './fxSprites.js';

/** Torches are lit one after another at dusk, not all in the same moment. */
export function carriesLight(id, night) {
  const n = (Math.imul((Number(id) || 0) + 1, 2654435761) >>> 0) / 4294967296;
  return night > 0.3 + 0.35 * n;
}
export const lightStyleFor = (era) => ((era || 0) < 5 ? 'torch' : era === 5 ? 'lantern' : 'lamp');

const FIRE = { r: '#d8674a', o: '#e8c65a', y: '#f7e6a0' };
const FLAMES = [['.r.', '.o.', 'oyo', 'oyr'], ['r..', '.or', 'oyo', 'ryo'], ['..r', 'ro.', 'oyo', 'oyo'], ['.r.', 'ror', '.yo', 'oyo']];

// Ground reach in world px, power and colour; glow: middle, half width and half height of the flame itself, in unit pixels.
const THROW = {
  torch: { reach: 62, power: 0.60, color: [1.12, 0.60, 0.22], glow: [-3, 3, 6] },
  lantern: { reach: 54, power: 0.52, color: [1.02, 0.74, 0.42], glow: [0, 2.5, 3.5] },
  lamp: { reach: 96, power: 0.55, color: [0.92, 0.86, 0.68], glow: [0, 1.5, 1.5] },
  headlight: { reach: 170, power: 0.80, color: [0.95, 0.90, 0.74] },
};
/** worldLighting.js: a beam along screen direction 0..7 (0 north, clockwise). */
const beam = (dir8) => 2 + dir8;

/** Headlights: half length, half width and height of the lamps, in unit pixels as in the pixelMachines files. */
const HEADLIGHTS = {
  battle_tank: [35, 12, 15], armored_car: [28, 9, 14], artillery: [30, 9, 13], aa_gun: [34, 9, 14], merchant_truck: [42, 9, 14],
  mechanized_infantry: [36, 10, 16], hover_cavalry: [30, 6, 16], singularity_mech: [6, 5, 66], attack_helicopter: [22, 0, 14],
  fighter_jet: [30, 0, 10], stealth_bomber: [20, 0, 10], autonomous_drone: [14, 0, 10], battleship: [80, 0, 34], aircraft_carrier: [90, 0, 34],
};
export const HEADLIGHT_TYPES = Object.keys(HEADLIGHTS);
const DX = [0, -0.77, -1, -0.77, 0], DY = [-0.48, -0.33, 0, 0.33, 0.48];

/** Lamps of a machine as offsets from its ground point in unit pixels, for one of the five drawn views. */
export function headlights(typeId, view) {
  const [length, wide, height] = HEADLIGHTS[typeId], dx = DX[view], dy = DY[view], depth = dx ? 1 : 0.62;
  const floor = length * Math.abs(dy) * depth + (wide * Math.abs(dx)) / 2;
  return (wide ? [-wide, wide] : [0]).map((b) => ({ x: length * dx * depth + b * dy * 2, y: length * dy * depth - (b * dx) / 2 - height - floor }));
}

/**
 * The flame of one drawn unit, and its light added to `out`. at: ground point on the screen; unitPx: screen px per
 * unit pixel; lamps: where the frame shows it (none: it is hidden behind him, but still shines).
 */
export function lightUnit(gi, ctx, out, { id, style, lamps, x, y, flip, dir8, unitPx, zoom, tick, lift = 0 }) {
  const side = flip ? -1 : 1, t = tick + (Number(id) || 0) * 5, spots = lamps?.length ? lamps : [{ x: 0, y: -26 }];
  if (style === 'torch' && lamps) for (const lamp of lamps) {
    const f = Math.floor(t / 4) % FLAMES.length;
    drawFx(gi, ctx, 'torch' + f, fxRows('torch' + f, FLAMES[f], FIRE), x + lamp.x * side * unitPx, y + (lamp.y + 2) * unitPx, zoom, { py: 1, flip });
  }
  const { reach, power, color, glow } = THROW[style], n = spots.length;
  const mx = spots.reduce((s, p) => s + p.x, 0) / n * side * unitPx, my = spots.reduce((s, p) => s + p.y, 0) / n * unitPx;
  const flicker = style === 'torch' ? 1 + 0.04 * Math.sin(t * 0.31) + 0.025 * Math.sin(t * 0.53) : 1;
  out.push({ x: x + mx, y: y + my, reach: reach * zoom, height: Math.max(0, -my) + lift, power: power * flicker, color,
    side: style === 'lamp' || style === 'headlight' ? beam(dir8) : 0,
    glow: glow && lamps?.length === 1 ? [0, glow[0] * unitPx, glow[1] * unitPx, glow[2] * unitPx] : [0, 0, 0, 0] });
}
const POLES = {
  torch: ['mhm', 'mhm', '.b.', '.b.', '.b.', '.b.', '.b.', '.b.', '.b.', '.b.', '.b.'],
  lantern: ['jjj', 'kyk', 'kyk', 'jjj', '.k.', '.k.', '.k.', '.k.', '.k.', '.k.'],
};
POLES.lamp = POLES.lantern;
const WOOD = { m: '#75645a', h: '#3a2114', b: '#a67343', j: '#c98545', k: '#3a2c26', y: '#f7e6a0' };
/** A light on a pole just behind a unit whose picture shows none. */
export function lightBeside(gi, out, at) {
  const { style, x, y, flip, unitPx, zoom } = at, rows = POLES[style], side = flip ? -1 : 1, lamp = { x: 15, y: -4 - rows.length * 2 };
  drawFx(gi, null, 'pole:' + style, fxRows('pole:' + style, rows, WOOD), x + lamp.x * side * unitPx, y - 4 * unitPx, zoom, { py: 1, flip });
  lightUnit(gi, null, out, { ...at, lamps: [lamp] });
}
export const machineLift = (typeId, unitPx) => (MACHINE_FLY_HEIGHT[typeId] || 0) * unitPx;

/** Most lights sent for units in one frame. */
export const MAX_UNIT_LIGHTS = 220;
/** Add the units' lights to the frame. Where many stand together each gives less, so a crowd is lit, not burnt out. */
export function flushUnitLights(lights, units) {
  const step = Math.ceil(units.length / MAX_UNIT_LIGHTS), gain = Math.sqrt(step), kept = step > 1 ? units.filter((_, i) => i % step === 0) : units;
  const cell = 64, grid = new Map(), at = (i, j) => i * 4096 + j;
  for (const u of kept) {
    const k = at(Math.floor(u.x / cell), Math.floor(u.y / cell));
    if (grid.has(k)) grid.get(k).push(u); else grid.set(k, [u]);
  }
  for (const u of kept) {
    const ci = Math.floor(u.x / cell), cj = Math.floor(u.y / cell), near = Math.min(cell, u.reach * 0.6);
    let crowd = 0;
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const v of grid.get(at(i, j)) || []) {
      if (v !== u) crowd += Math.max(0, 1 - Math.hypot(u.x - v.x, (u.y - v.y) * 1.6) / near);
    }
    const p = u.power * Math.min(1.25, gain) / (1 + 0.75 * crowd);
    lights.push(u.x, u.y, u.reach, u.height, u.color[0] * p, u.color[1] * p, u.color[2] * p, u.side, ...u.glow);
  }
}
