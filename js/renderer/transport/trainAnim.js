/**
 * Rich procedural locomotive animation & kinetic FX overlays (render-only; NO spinning wheels).
 *
 * Provides:
 *   - `classifyTrainTraction(v, model)`: resolves traction ('steam' | 'diesel' | 'electric' | 'maglev'),
 *     `isHighSpeed`, and `isMaglev` flags from vehicle/model metadata.
 *   - `computeTrainMotion(v, seg, frame, reduceMotion)`: computes per-frame body sway, engine
 *     vibration, maglev hover float, speed-scaled curve banking (<= 3 deg), and steam firebox glow.
 *   - `drawLocomotiveAnimOverlay(ctx, sx, sy, seg, motion, frame, elecActive)`: renders firebox
 *     ember pool, overhead pantograph arc flash, maglev under-hull levitation pulse, high-speed
 *     aerodynamic slipstream highlights, and subtle traction-tinted daytime forward headlight cone.
 */
import { MODEL_BY_ID } from '../../config/transport/vehicles.js';

/** Maximum curve bank rotation in radians (3 degrees). */
const MAX_BANK_RAD = (3 * Math.PI) / 180;

/**
 * Classify a train's traction and high-speed capabilities from its vehicle record or model.
 * @param {any} v
 * @param {any} [model]
 * @returns {{traction:'steam'|'diesel'|'electric'|'maglev', isHighSpeed:boolean, isMaglev:boolean}}
 */
export function classifyTrainTraction(v, model = null) {
  const m = model || (v && v.modelId ? MODEL_BY_ID[v.modelId] : null);
  const idStr = String((v && v.modelId) || (m && m.id) || '');
  const nameStr = String((m && m.name) || '');

  const isMaglev = Boolean(
    (m && (m.railType === 3 || m.traction === 'maglev'))
    || /maglev|neural_maglev/i.test(idStr)
    || /maglev/i.test(nameStr)
  );

  const isHighSpeed = Boolean(
    isMaglev
    || /hst|shinkansen|bullet|bolt/i.test(idStr)
    || /hst|shinkansen|bullet/i.test(nameStr)
    || (m && m.kind === 'engine' && Number(m.speed) >= 200)
  );

  let traction = 'diesel';
  if (isMaglev) {
    traction = 'maglev';
  } else if (
    (m && (m.traction === 'electric' || m.electric))
    || (v && v.metroLine)
    || /electric|emu|shinkansen/i.test(nameStr)
    || /eng_volt|eng_spark|eng_heavy_freight|eng_metro_emu|eng_shinkansen/i.test(idStr)
  ) {
    traction = 'electric';
  } else if (
    /steam|choo/i.test(nameStr)
    || /puffer|comet|choo/i.test(idStr)
  ) {
    traction = 'steam';
  }

  return { traction, isHighSpeed, isMaglev };
}

/**
 * Compute per-frame render-only kinetic motion parameters for a train segment (NO wheel rotation).
 * Respects `reduceMotion` by zeroing sway, hover bob, and banking.
 *
 * @param {any} v vehicle state (read-only)
 * @param {any} seg segment record (read-only; reads `_run`, `_curv`)
 * @param {number} frame render frame counter
 * @param {boolean} [reduceMotion=false]
 * @returns {{dx:number, dy:number, bankRad:number, fireboxAlpha:number, hoverDy:number, traction:string, isHighSpeed:boolean, isMaglev:boolean}}
 */
export function computeTrainMotion(v, seg, frame, reduceMotion = false) {
  const { traction, isHighSpeed, isMaglev } = classifyTrainTraction(v);
  const f = Number.isFinite(Number(frame)) ? Number(frame) : 0;
  const vid = Number(v && v.id) || 0;
  const speed = Math.max(0, Number(v && v.speed) || 0);
  const running = Boolean((seg && seg._run) || (v && v.state === 'running'));
  const moving = running && speed > 0.002;

  if (reduceMotion) {
    const fireboxAlpha = traction === 'steam' ? (running ? 0.45 : 0.22) : 0;
    return {
      dx: 0,
      dy: 0,
      bankRad: 0,
      fireboxAlpha,
      hoverDy: 0,
      traction,
      isHighSpeed,
      isMaglev,
      reduceMotion: true,
    };
  }

  let dx = 0;
  let dy = 0;
  let hoverDy = 0;
  let fireboxAlpha = 0;
  const speedNorm = Math.min(1, speed / 0.24);

  if (traction === 'steam') {
    // Speed-scaled rhythmic chuff cadence sway (<= 0.45px y, <= 0.35px x)
    const chuffPhase = f * (0.14 + Math.min(0.42, speed * 2.2)) + vid * 1.7;
    if (moving) {
      const amp = 0.4 + 0.6 * speedNorm;
      dy = Math.sin(chuffPhase * 2) * 0.45 * amp;
      dx = Math.sin(chuffPhase) * 0.35 * amp;
    }
    if (running) {
      const flicker = 0.5 + 0.5 * Math.sin(f * 0.31 + vid * 2.3) * (0.7 + 0.3 * Math.cos(f * 0.17 + vid));
      fireboxAlpha = 0.35 + 0.30 * flicker; // 0.35..0.65
    } else {
      fireboxAlpha = 0.22;
    }
  } else if (traction === 'diesel') {
    // Subtle low-amplitude engine vibration (<= 0.25px y)
    if (running) {
      dy = Math.sin(f * 0.85 + vid * 1.3) * (moving ? 0.25 : 0.12);
    }
  } else if (isMaglev) {
    // Smooth sinusoidal electromagnetic hover float (zero wheels)
    hoverDy = Math.sin(f * 0.14 + vid) * 1.1;
  }

  // Smooth speed-scaled curve banking (clamped to <= 3 degrees; stronger tilt for HST / Maglev)
  const curv = Number(seg && seg._curv) || 0;
  let bankRad = 0;
  if (moving && curv !== 0) {
    const tiltGain = isMaglev ? 0.44 : isHighSpeed ? 0.38 : 0.24;
    const rawBank = curv * tiltGain * Math.min(1, speed / 0.14);
    bankRad = Math.max(-MAX_BANK_RAD, Math.min(MAX_BANK_RAD, rawBank));
  }

  return {
    dx,
    dy,
    bankRad,
    fireboxAlpha,
    hoverDy,
    traction,
    isHighSpeed,
    isMaglev,
    reduceMotion: false,
  };
}

