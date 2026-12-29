// Era 2-7 mounted units, chariots, carts, siege engines, artillery and ships.
// Follows the exact contract of pixelBronzeVehicles.js:
//   isMountedArt(typeId), mountedKey(unit, sel), mountedRows(key), mountedPalette.
// Key prefix: 'mounted:'
// Views 0..4 correspond to N, NW, W, SW, S; NE/E/SE are mirrored by personFlip(dir8).
import {
  MOUNTED_CLIP_COUNTS,
  MOUNTED_CONTACT_FRAME,
  MOUNTED_ERA_MIN,
  MOUNTED_TYPES,
  isMountedArt,
  isMountedArtForEra,
  mountedKey,
  mountedPalette,
} from './pixelMountedCore.js';
import { drawPilotUnit, isPilotType, PILOT_TYPES } from './pixelMountedPilot.js';
import { drawMountedUnit, isRiderType, RIDER_TYPES } from './pixelMountedRiders.js';
import { drawCartOrArtillery, isCartType, CART_TYPES } from './pixelMountedCarts.js';
import { drawShipUnit, isShipType, SHIP_TYPES } from './pixelMountedShips.js';
import { drawSiegeOrWagon } from './pixelMountedSiege.js';
import { hasLamp, mountLight, withRiderLight } from './mountedLights.js';

export {
  MOUNTED_CLIP_COUNTS,
  MOUNTED_CONTACT_FRAME,
  MOUNTED_ERA_MIN,
  MOUNTED_TYPES,
  PILOT_TYPES,
  RIDER_TYPES,
  CART_TYPES,
  SHIP_TYPES,
  isMountedArt,
  isMountedArtForEra,
  mountedKey,
  mountedPalette,
};

export function mountedRows(key) {
  if (typeof key !== 'string') return null;
  const [rig, light] = key.split('#');
  if (!light) return rigRows(rig);
  const rows = withRiderLight('m' + light, () => rigRows(rig));
  if (!rows || hasLamp(rows)) return rows;
  const [, typeId, pose, frame, view] = rig.split(':');
  return mountLight(rows, pose === 'idle' && frame === '0' ? rows : rigRows(['mounted', typeId, 'idle', 0, view].join(':')), Number(view), light);
}

function rigRows(key) {
  const parts = key.split(':');
  if (parts[0] !== 'mounted') return null;
  const [, typeId, pose, frameStr, viewStr] = parts;
  if (!isMountedArt(typeId)) return null;
  if (!Object.hasOwn(MOUNTED_CLIP_COUNTS, pose)) return null;
  if (!/^[0-7]$/.test(frameStr) || !/^[0-4]$/.test(viewStr)) return null;
  const f = Number(frameStr);
  if (f >= MOUNTED_CLIP_COUNTS[pose]) return null;
  const view = Number(viewStr);
  if (isPilotType(typeId)) return drawPilotUnit(typeId, pose, f, view);
  if (isRiderType(typeId)) return drawMountedUnit(typeId, pose, f, view);
  if (isCartType(typeId)) return drawCartOrArtillery(typeId, pose, f, view);
  if (isShipType(typeId)) return drawShipUnit(typeId, pose, f, view);
  return drawSiegeOrWagon(typeId, pose, f, view);
}
