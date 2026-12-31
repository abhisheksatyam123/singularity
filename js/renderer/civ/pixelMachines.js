/**
 * Registry of Era 6-7 pixel-art machines (ground, air, sea) baked through pixelMachinesCore.js.
 * Maps unit typeIds to their directional rig generators and shared era ink palette.
 */
import { INK } from './people/art.js';
import { ERA_INK } from './people/eraPalette.js';
import { rig } from './pixelMachinesCore.js';
import { helicopter } from './pixelMachinesHelicopter.js';
import { tank } from './pixelMachinesTank.js';
import { mech } from './pixelMachinesMech.js';
import { armoredCar, artillery, aaGun, merchantTruck, mechanizedInfantry, hoverCavalry } from './pixelMachinesGround.js';
import { fighterJet, stealthBomber, autonomousDrone } from './pixelMachinesAir.js';
import { battleship, aircraftCarrier } from './pixelMachinesSea.js';

export const machinePalette = { ...INK, ...ERA_INK };
const rigs = {
  battle_tank: [6, 152, 96, tank],
  attack_helicopter: [6, 152, 96, helicopter],
  singularity_mech: [7, 160, 112, mech],
  armored_car: [6, 140, 104, armoredCar],
  artillery: [6, 184, 118, artillery],
  aa_gun: [6, 188, 120, aaGun],
  merchant_truck: [6, 176, 100, merchantTruck],
  mechanized_infantry: [6, 310, 108, mechanizedInfantry],
  hover_cavalry: [7, 168, 104, hoverCavalry],
  fighter_jet: [6, 200, 120, fighterJet],
  stealth_bomber: [6, 230, 112, stealthBomber],
  autonomous_drone: [7, 120, 96, autonomousDrone],
  battleship: [6, 300, 144, battleship],
  aircraft_carrier: [6, 310, 154, aircraftCarrier],
};
export const MACHINE_CONTACT_FRAME = Object.freeze({ battle_tank: 3, attack_helicopter: 3, singularity_mech: 3, armored_car: 3, artillery: 3, aa_gun: 3, merchant_truck: 3, mechanized_infantry: 3, hover_cavalry: 3, fighter_jet: 3, stealth_bomber: 3, autonomous_drone: 3, battleship: 3, aircraft_carrier: 3 });
export const MACHINE_CLIP_COUNTS = Object.freeze({ idle: 4, walk: 8, attack: 6, death: 6 });
// Aircraft are drawn with their lowest pixel on the canvas bottom row (belly / wash / skid height).
// The world raises these sprites by this many art pixels (x 0.625 = world units) above the ground anchor
// and draws their shadow underneath; no shadow is baked in.
export const MACHINE_FLY_HEIGHT = Object.freeze({ attack_helicopter: 28, fighter_jet: 40, stealth_bomber: 48, autonomous_drone: 30 });
export const isMachineArt = type => Object.hasOwn(rigs, type);
export const isMachineArtForEra = (type, era) => isMachineArt(type) && era >= rigs[type][0];

export function machineKey(unit, sel, era) {
  const type = unit.typeId;
  if (!isMachineArtForEra(type, era ?? rigs[type]?.[0])) return null;
  const pose = Object.hasOwn(MACHINE_CLIP_COUNTS, sel.pose) ? sel.pose : 'idle';
  const count = MACHINE_CLIP_COUNTS[pose];
  const f = Number.isFinite(sel.phase) && pose !== 'death' ? Math.floor(sel.phase * count) : sel.frame;
  const dir = sel.dir8 & 7;
  return ['machine', type, pose, Math.max(0, Math.min(count - 1, f | 0)), Math.min(dir, 8 - dir)].join(':');
}

export function machineRows(key) {
  if (typeof key !== 'string') return null;
  const [prefix, type, pose, frame, view, extra] = key.split(':');
  if (prefix !== 'machine' || !isMachineArt(type) || extra !== undefined || !Object.hasOwn(MACHINE_CLIP_COUNTS, pose) ||
      !/^[0-7]$/.test(frame) || +frame >= MACHINE_CLIP_COUNTS[pose] || !/^[0-4]$/.test(view)) return null;
  const [, width, height, draw] = rigs[type];
  const p = rig(width, height, pose, +frame, +view);
  draw(p);
  return p.rows();
}
