/**
 * The town gates are drawn with their opening on the front left face, which fits a wall along x. For a wall along y the
 * picture <type>_y of the same age is used when the manifest has one, else the normal picture is mirrored.
 */
import { isFacedGate, townGateAxis } from '../../config/civ/palisade.js';
import { getPaintedBuilding } from '../core/paintedSprites.js';

const folder = (src) => src.slice(0, src.lastIndexOf('/'));
const cache = new WeakMap(); // building list -> { size, axes }

/** Which way the wall through this gate runs; recounted when a building appears or goes. */
export function gateAxisOf(gate, buildings) {
  let entry = cache.get(buildings);
  if (!entry || entry.size !== buildings.length) cache.set(buildings, entry = { size: buildings.length, axes: new Map() });
  let axis = entry.axes.get(gate.id);
  if (!axis) entry.axes.set(gate.id, axis = townGateAxis(gate, buildings));
  return axis;
}

/** { typeId: whose picture to draw, mirror: draw it flipped } for a building of this age facing its wall. */
export function facingFor(typeId, era, axis) {
  if (typeId === 'mudbrick_wall' && axis === 'y' && getPaintedBuilding(typeId, era)?.native) return { typeId, mirror: true };
  if (!isFacedGate(typeId) || axis !== 'y') return { typeId, mirror: false };
  const own = getPaintedBuilding(typeId + '_y', era), base = getPaintedBuilding(typeId, era);
  if (own && base && folder(own.src) === folder(base.src)) return { typeId: typeId + '_y', mirror: false };
  return { typeId, mirror: true };
}
