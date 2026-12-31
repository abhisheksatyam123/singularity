/**
 * Deterministic maritime buoyancy heave and roll for ships (render-only, no RNG).
 * Called by js/gpu2d/Gpu2DRenderer.js; zeroes motion when reduceMotion is true.
 */

/** Maximum buoyancy heave amplitude in screen pixels. */
const MAX_HEAVE_PX = 1.2;
/** Maximum roll oscillation amplitude in radians. */
const MAX_ROLL_RAD = 0.025;

/**
 * Compute deterministic per-frame maritime buoyancy heave and roll for a ship segment.
 * Respects `reduceMotion` by zeroing both heave and roll.
 *
 * @param {any} v vehicle state (read-only)
 * @param {any} seg segment record (read-only)
 * @param {number} frame render frame counter
 * @param {boolean} [reduceMotion=false]
 * @returns {{heaveDy:number, rollRad:number, moving:boolean, speed:number, wakePhase:number, reduceMotion:boolean}}
 */
export function computeShipMotion(v, seg, frame, reduceMotion = false) {
  const f = Number.isFinite(Number(frame)) ? Number(frame) : 0;
  const vid = Number(v && v.id) || 0;
  const speed = Math.max(0, Number(v && v.speed) || 0);
  const running = Boolean((seg && seg._run) || (v && v.state === 'running'));
  const moving = running && speed > 0.002;

  if (reduceMotion) {
    return {
      heaveDy: 0,
      rollRad: 0,
      moving,
      speed,
      wakePhase: 0,
      reduceMotion: true,
    };
  }

  // Deterministic buoyancy heave (±1.2px) and subtle roll (±0.025 rad)
  const heaveDy = Math.sin(f * 0.085 + vid * 1.9) * MAX_HEAVE_PX;
  const rollRad = Math.sin(f * 0.062 + vid * 2.7 + 0.9) * MAX_ROLL_RAD;
  const wakePhase = (f * 0.06 + (vid % 17) * 0.19) % 1;

  return {
    heaveDy,
    rollRad,
    moving,
    speed,
    wakePhase,
    reduceMotion: false,
  };
}

