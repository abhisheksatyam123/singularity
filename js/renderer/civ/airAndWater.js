/**
 * Where a unit is drawn relative to the ground: aircraft fly above their shadow, ships sit in foam and leave a wake.
 * Render only. Native art for an aircraft keeps the usual ground anchor; only its height is set here.
 */
import { drawFx, fxPicture, fxRows } from './fxSprites.js';
import { MACHINE_FLY_HEIGHT } from './pixelMachines.js';
import { UNIT_PIXEL_UNITS } from './pixelPeople.js';
import { PIXEL_UNITS } from './pixelSprites.js';

/** World px (at zoom 1) between a flying unit and its shadow, for native art and painted sheets alike. */
export const FLIGHT_HEIGHT = Object.freeze(Object.fromEntries(
  Object.entries(MACHINE_FLY_HEIGHT).map(([typeId, artPx]) => [typeId, artPx * UNIT_PIXEL_UNITS])));
/**
 * Share of the height lost by each death frame: the wreck is down by frame 4. The helicopter's picture already
 * crumples onto its skids on its own curve, so the whole rig comes down in step with it instead of ahead of it.
 */
const FALL = [0, 0.25, 0.5, 0.75, 1];
const FALLS = { attack_helicopter: [0, 0.12, 0.37, 0.7, 1] };
const SHIPS = new Set(['galley', 'transport_ship', 'fire_ship', 'frigate', 'cannon_galleon', 'battleship', 'aircraft_carrier']);

export const isFlyer = (typeId) => Object.hasOwn(FLIGHT_HEIGHT, typeId);
export const isShip = (typeId) => SHIPS.has(typeId);
/** Height above ground; a dying aircraft comes down over its death frames. */
export function flightLift(typeId, deathFrame = 0) {
  if (!isFlyer(typeId)) return 0;
  const fall = FALLS[typeId] || FALL;
  return FLIGHT_HEIGHT[typeId] * (1 - fall[Math.min(fall.length - 1, Math.max(0, deathFrame | 0))]);
}

const views = new WeakMap();
/**
 * The instancer without the sun shadow, which would hang in the air or lie on the water. A plain forwarding object,
 * made once: using the instancer as a prototype would slow down every write on it.
 */
export function withoutShadow(gi) {
  let view = views.get(gi);
  if (!view) {
    views.set(gi, view = {
      push: (slot, x, y, w, h, px, py, opts) => gi.push(slot, x, y, w, h, px, py, { ...opts, shadow: false }),
      getSlot: (key, make) => gi.getSlot(key, make),
      teamNumber: (colour, tones) => gi.teamNumber(colour, tones),
      pushXray: (...args) => gi.pushXray(...args),
      get fineScale() { return gi.fineScale; },
      get lastRect() { return gi.lastRect; },
      get spCount() { return gi.spCount; },
    });
  }
  return view;
}

export function drawFlightShadow(gi, ctx, typeId, x, y, zoom) {
  const big = typeId === 'stealth_bomber' || typeId === 'fighter_jet';
  const w = big ? 24 : 16, h = big ? 9 : 7;
  const pic = fxPicture('shadow:' + w, w, h, (c) => {
    c.fillStyle = '#120d0c';
    for (let row = 0; row < h; row++) {
      const half = Math.round(w / 2 * Math.sqrt(1 - ((row + 0.5 - h / 2) / (h / 2)) ** 2));
      c.fillRect(w / 2 - half, row, half * 2, 1);
    }
  });
  drawFx(gi, ctx, 'shadow:' + w, pic, x, y, zoom, { alpha: 0.35 });
}

const FOAM = { f: '#e6dccb', b: '#a9d3f0' };
/** Foam along the waterline and, under way, a wake behind the stern (dir8: 0 = screen north, clockwise). */
export function drawShipWater(gi, ctx, x, y, zoom, dir8, moving, tick, id = 0) {
  const dot = fxRows('foam', ['ff', '.b'], FOAM), long = fxRows('foam-long', ['bfffb'], FOAM);
  const beat = Math.floor((tick + id * 5) / 8), u = PIXEL_UNITS * zoom;
  for (let i = 0; i < 10; i++) { // ring round the hull
    const a = (i / 10) * Math.PI * 2;
    drawFx(gi, ctx, 'foam-long', long, x + Math.cos(a) * 15 * u, y + Math.sin(a) * 5 * u, zoom, { alpha: (i + beat) % 3 ? 0.55 : 0.9 });
  }
  if (!moving) return;
  const t = (dir8 & 7) * Math.PI / 4, bx = -Math.sin(t), by = Math.cos(t) / 2; // screen step backwards
  for (let i = 1; i <= 5; i++) {
    const back = 14 + i * 7 - (tick + id) % 7, spread = 2 + i * 2.2;
    for (const side of [-1, 1]) {
      drawFx(gi, ctx, 'foam', dot, x + (bx * back - by * 2 * side * spread) * u, y + (by * back + bx * 0.5 * side * spread) * u, zoom, { alpha: 0.9 - i * 0.13 });
    }
  }
}
