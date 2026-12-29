/** Shared simulation-clock lighting, sampled once per frame. Materials keep their colour at every hour; only the
 * light on them changes. */
import { getDayHour } from '../../simulation/world/dayCycle.js';

const HOURS_PER_DAY = 24;
const DEFAULT_TICKS_PER_DAY = 240;
const TWO_PI = Math.PI * 2;

// The weights blend complete lighting models, not a screen tint. At midnight
// the key and contextual white describe local flames only, never sky fill.
function frame(id, label, hour, dusk, night, lamps, angle, sky, shadow, bounce, key, white) {
  return Object.freeze({
    id, label, hour, dusk, night, emissiveStrength: lamps, keyAngleRad: angle,
    ambientRgb: Object.freeze(sky), shadowRgb: Object.freeze(shadow),
    neutralWashRgb: Object.freeze(bounce), keyLightRgb: Object.freeze(key),
    contextualWhite: Object.freeze(white),
    ambientAlpha: 0.03 + 0.15 * dusk + 0.53 * night,
    keyAlpha: 0.16 + 0.12 * dusk - 0.16 * night,
    neutralWashAlpha: 0.01 + 0.04 * dusk, vignetteAlpha: 0.04 + 0.05 * dusk + 0.10 * night,
  });
}

const midnight = frame('moonlight', 'Moonlight', 0, 0, 1, 1, 3.14,
  [55, 82, 178], [10, 12, 45], [125, 68, 165], [255, 113, 48], [255, 213, 157]);

/** The dark hours before the moon is up and after it has set. */
const DEEP_NIGHT = { id: 'deep_night', label: 'Deep Night' };

export const TIME_OF_DAY_KEYFRAMES = Object.freeze([
  midnight,
  Object.freeze({ ...midnight, hour: 2.5 }),
  Object.freeze({ ...midnight, ...DEEP_NIGHT, hour: 4.5, keyAngleRad: 0.12 }),
  frame('dawn', 'Dawn', 5.5, 0.48, 0.52, 0.64, 0.12,
    [78, 140, 202], [23, 42, 81], [130, 101, 176], [255, 174, 119], [255, 224, 185]),
  frame('sunrise', 'Sunrise', 6.6, 1, 0, 0, 0.25,
    [116, 165, 215], [33, 50, 94], [141, 108, 179], [255, 199, 140], [255, 239, 212]),
  frame('morning', 'Morning', 9, 0, 0, 0, 0.81,
    [134, 173, 218], [53, 73, 110], [221, 187, 160], [255, 227, 166], [255, 244, 222]),
  frame('midday', 'Midday', 13, 0, 0, 0, Math.PI / 2,
    [141, 184, 225], [61, 84, 116], [212, 202, 184], [255, 241, 202], [255, 250, 233]),
  frame('afternoon', 'Afternoon', 15.5, 0, 0, 0, 2.17,
    [127, 163, 210], [58, 70, 112], [219, 173, 146], [255, 215, 143], [255, 240, 214]),
  frame('golden_hour', 'Golden Hour', 17.5, 1, 0, 0, 2.75,
    [123, 127, 195], [54, 36, 86], [132, 89, 160], [255, 175, 81], [255, 222, 165]),
  frame('sunset', 'Sunset', 18.75, 0.82, 0.18, 0.32, 3.03,
    [118, 90, 182], [39, 23, 73], [141, 73, 161], [255, 137, 69], [255, 203, 152]),
  frame('blue_hour', 'Blue Hour', 20, 0.21, 0.79, 1, 3.12,
    [69, 88, 183], [16, 17, 58], [126, 68, 165], [255, 109, 50], [255, 208, 150]),
  Object.freeze({ ...midnight, ...DEEP_NIGHT, hour: 21.25 }),
  Object.freeze({ ...midnight, hour: 23 }),
]);

/**
 * Light on the campaign world (worldLighting.js), as multipliers of the painted colours: shade = sky light in the
 * shaded planes, sun = sun or moon on the bright planes, haze = air light, water = mirrored sky and its strength,
 * keep = how much local colour the eye still sees. After the blue hour it gets dark, then the moon rises
 * and lights the middle of the night, and it is dark once more before dawn.
 */
const light = (shade, sun, haze, water, keep) => ({ shade, sun, haze, water, keep });
const DAY = light([0.93, 0.99, 1.06], [1.08, 1.04, 0.99], [0.034, 0.044, 0.054], [0.60, 0.80, 0.95, 0], 0.84);
const NIGHT = light([0.27, 0.35, 0.47], [0.42, 0.50, 0.62], [0.004, 0.016, 0.044], [0.07, 0.14, 0.31, 0.85], 0.84);
const WORLD_LIGHT = {
  moonlight: light([0.36, 0.49, 0.66], [0.55, 0.70, 0.87], [0.006, 0.028, 0.066], [0.11, 0.28, 0.52, 0.85], 0.85),
  deep_night: NIGHT,
  dawn: light([0.50, 0.62, 0.78], [0.80, 0.80, 0.82], [0.020, 0.030, 0.045], [0.42, 0.52, 0.68, 0.75], 0.84),
  sunrise: light([0.74, 0.80, 0.93], [1.12, 0.99, 0.84], [0.040, 0.034, 0.036], [0.90, 0.72, 0.62, 0.60], 0.90),
  morning: DAY, midday: DAY,
  afternoon: light([0.92, 0.95, 1.02], [1.11, 1.04, 0.93], [0.036, 0.040, 0.046], [0.75, 0.80, 0.86, 0.1], 0.87),
  golden_hour: light([0.78, 0.73, 0.82], [1.17, 1.00, 0.72], [0.040, 0.026, 0.038], [0.96, 0.70, 0.52, 0.65], 0.94),
  sunset: light([0.62, 0.55, 0.70], [1.08, 0.82, 0.72], [0.038, 0.020, 0.056], [0.84, 0.48, 0.52, 0.80], 0.94),
  blue_hour: light([0.40, 0.55, 0.74], [0.60, 0.76, 0.92], [0.006, 0.030, 0.072], [0.13, 0.32, 0.58, 0.85], 0.84),
};

/** Named time-of-day preset hours (`auto: null` delegates to simulation tick). */
export const TIME_OF_DAY_PRESETS = Object.freeze({
  auto: null,
  dawn: 5.5,
  morning: 9.0,
  midday: 13.0,
  golden_hour: 17.5,
  blue_hour: 20.0,
  deep_night: 21.25,
});

/**
 * Era-tailored localized emissive light profiles for nation buildings.
 * High-chroma warm accents are reserved for active fire, furnace, flare,
 * residential window, and drafting-lamp light sources.
 */
const BUILDING_EMISSIVE_PROFILES = Object.freeze({
  // Early-era hearths, campfires, and oil lamps
  elder_circle: Object.freeze({
    colorRgb: Object.freeze([242, 144, 58]),
    radius: 26,
    intensity: 0.85,
    flicker: 0.28,
  }),
  mudbrick_huts: Object.freeze({
    colorRgb: Object.freeze([234, 168, 86]),
    radius: 20,
    intensity: 0.52,
    flicker: 0.16,
  }),
  stone_granary: Object.freeze({
    colorRgb: Object.freeze([232, 174, 96]),
    radius: 16,
    intensity: 0.35,
    flicker: 0.08,
  }),
  masonry_school: Object.freeze({
    colorRgb: Object.freeze([236, 184, 108]),
    radius: 24,
    intensity: 0.62,
    flicker: 0.10,
  }),
  grain_farm: Object.freeze({
    colorRgb: Object.freeze([236, 178, 92]),
    radius: 26,
    intensity: 0.45,
    flicker: 0.12,
  }),
  sawmill: Object.freeze({
    colorRgb: Object.freeze([238, 172, 86]),
    radius: 24,
    intensity: 0.50,
    flicker: 0.14,
  }),
  brickworks: Object.freeze({
    colorRgb: Object.freeze([244, 126, 52]),
    radius: 32,
    intensity: 0.86,
    flicker: 0.24,
  }),

  // Molten metal furnaces & foundries
  bronze_foundry: Object.freeze({
    colorRgb: Object.freeze([245, 112, 48]),
    radius: 30,
    intensity: 0.90,
    flicker: 0.24,
  }),
  blast_furnace: Object.freeze({
    colorRgb: Object.freeze([245, 112, 48]),
    radius: 34,
    intensity: 0.96,
    flicker: 0.26,
  }),
  steel_mill: Object.freeze({
    colorRgb: Object.freeze([245, 112, 48]),
    radius: 36,
    intensity: 0.94,
    flicker: 0.22,
  }),

  // Petrochemical flare & power utilities
  oil_refinery: Object.freeze({
    colorRgb: Object.freeze([248, 156, 62]),
    radius: 38,
    intensity: 0.96,
    flicker: 0.30,
  }),
  power_substation: Object.freeze({
    colorRgb: Object.freeze([240, 186, 92]),
    radius: 22,
    intensity: 0.58,
    flicker: 0.06,
  }),
  coal_power_plant: Object.freeze({
    colorRgb: Object.freeze([246, 138, 56]),
    radius: 44,
    intensity: 0.94,
    flicker: 0.18,
  }),
  oil_power_plant: Object.freeze({
    colorRgb: Object.freeze([248, 152, 64]),
    radius: 40,
    intensity: 0.92,
    flicker: 0.22,
  }),
  nuclear_power_plant: Object.freeze({
    colorRgb: Object.freeze([224, 214, 168]),
    radius: 52,
    intensity: 0.88,
    flicker: 0.03,
  }),

  // Industrial & modern factories
  concrete_plant: Object.freeze({
    colorRgb: Object.freeze([240, 176, 92]),
    radius: 34,
    intensity: 0.72,
    flicker: 0.08,
  }),
  prefab_factory: Object.freeze({
    colorRgb: Object.freeze([238, 188, 108]),
    radius: 36,
    intensity: 0.76,
    flicker: 0.05,
  }),
  vehicle_factory: Object.freeze({
    colorRgb: Object.freeze([240, 196, 118]),
    radius: 42,
    intensity: 0.84,
    flicker: 0.04,
  }),
  consumer_goods_factory: Object.freeze({
    colorRgb: Object.freeze([238, 194, 120]),
    radius: 36,
    intensity: 0.78,
    flicker: 0.04,
  }),
  electronics_fab: Object.freeze({
    colorRgb: Object.freeze([230, 212, 164]),
    radius: 38,
    intensity: 0.84,
    flicker: 0.02,
  }),

  // Warm tungsten residential windows
  brick_apartments: Object.freeze({
    colorRgb: Object.freeze([236, 198, 128]),
    radius: 26,
    intensity: 0.68,
    flicker: 0.04,
  }),
  prefab_panel_block: Object.freeze({
    colorRgb: Object.freeze([236, 198, 128]),
    radius: 30,
    intensity: 0.74,
    flicker: 0.03,
  }),
  modern_highrise: Object.freeze({
    colorRgb: Object.freeze([236, 198, 128]),
    radius: 34,
    intensity: 0.82,
    flicker: 0.02,
  }),

  // Drafting-lamp warm cream for education & research
  technical_university: Object.freeze({
    colorRgb: Object.freeze([228, 206, 152]),
    radius: 28,
    intensity: 0.70,
    flicker: 0.02,
  }),
  research_institute: Object.freeze({
    colorRgb: Object.freeze([228, 206, 152]),
    radius: 30,
    intensity: 0.74,
    flicker: 0.02,
  }),
  nuclear_research_lab: Object.freeze({
    colorRgb: Object.freeze([228, 206, 152]),
    radius: 32,
    intensity: 0.78,
    flicker: 0.02,
  }),

  // Nation infrastructure, civic services, and industrial utilities
  village_market: Object.freeze({
    colorRgb: Object.freeze([240, 178, 86]),
    radius: 26,
    intensity: 0.64,
    flicker: 0.14,
  }),
  water_pump_tower: Object.freeze({
    colorRgb: Object.freeze([240, 154, 68]),
    radius: 24,
    intensity: 0.56,
    flicker: 0.16,
  }),
  district_heating_plant: Object.freeze({
    colorRgb: Object.freeze([246, 134, 54]),
    radius: 38,
    intensity: 0.90,
    flicker: 0.20,
  }),
  fire_station: Object.freeze({
    colorRgb: Object.freeze([242, 164, 78]),
    radius: 28,
    intensity: 0.72,
    flicker: 0.06,
  }),
  construction_office: Object.freeze({
    colorRgb: Object.freeze([240, 184, 88]),
    radius: 30,
    intensity: 0.68,
    flicker: 0.10,
  }),
  water_treatment_plant: Object.freeze({
    colorRgb: Object.freeze([226, 208, 156]),
    radius: 32,
    intensity: 0.62,
    flicker: 0.03,
  }),
  municipal_hospital: Object.freeze({
    colorRgb: Object.freeze([236, 218, 172]),
    radius: 40,
    intensity: 0.88,
    flicker: 0.02,
  }),
  aluminum_smelter: Object.freeze({
    colorRgb: Object.freeze([246, 128, 52]),
    radius: 40,
    intensity: 0.92,
    flicker: 0.18,
  }),
  bakery_food_factory: Object.freeze({
    colorRgb: Object.freeze([244, 152, 66]),
    radius: 28,
    intensity: 0.72,
    flicker: 0.16,
  }),
  border_customs_house: Object.freeze({
    colorRgb: Object.freeze([238, 202, 134]),
    radius: 34,
    intensity: 0.78,
    flicker: 0.03,
  }),
  fuel_station: Object.freeze({
    colorRgb: Object.freeze([246, 204, 118]),
    radius: 32,
    intensity: 0.84,
    flicker: 0.02,
  }),
  chemical_plant: Object.freeze({
    colorRgb: Object.freeze([248, 148, 58]),
    radius: 40,
    intensity: 0.92,
    flicker: 0.26,
  }),
  solar_wind_farm: Object.freeze({
    colorRgb: Object.freeze([236, 174, 96]),
    radius: 30,
    intensity: 0.44,
    flicker: 0.06,
  }),
});

/** Clamp a finite number into `[min, max]`. */
function clamp(value, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

/** Clamp and round a single RGB channel into `[0, 255]`. */
function clampChannel(value) {
  return Math.round(clamp(value, 0, 255));
}

/** Smoothstep easing `3t^2 - 2t^3` for `t` in `[0, 1]`. */
function smoothstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** Linear interpolation between two scalars. */
function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Retain fractional channels for the GPU. Only CSS and hex output need rounding. */
function lerpRgb(rgbA, rgbB, t) {
  return [
    lerp(rgbA[0], rgbB[0], t),
    lerp(rgbA[1], rgbB[1], t),
    lerp(rgbA[2], rgbB[2], t),
  ];
}

/**
 * Shortest-arc angular interpolation normalized into `(-PI, PI]`,
 * ensuring smooth wrap-around across the midnight boundary.
 */
function lerpAngle(angleA, angleB, t) {
  let delta = (angleB - angleA) % TWO_PI;
  if (delta > Math.PI) delta -= TWO_PI;
  if (delta < -Math.PI) delta += TWO_PI;
  let result = (angleA + delta * t) % TWO_PI;
  if (result > Math.PI) result -= TWO_PI;
  if (result <= -Math.PI) result += TWO_PI;
  return result;
}

/** Normalize any finite hour value into `[0, 24)`. */
function normalizeHour(hour) {
  if (typeof hour !== 'number' || !Number.isFinite(hour)) return 0;
  const wrapped = ((hour % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY;
  return wrapped >= HOURS_PER_DAY ? 0 : wrapped;
}

/**
 * Map a simulation tick smoothly into `[0, 24)` hours,
 * wrapping cleanly for any non-negative or negative tick.
 *
 * @param {number} tick simulation tick counter
 * @param {number} [ticksPerDay=240] number of ticks per full 24-hour cycle
 * @returns {number} hour in `[0, 24)`
 */
export function hourFromTick(tick, ticksPerDay = DEFAULT_TICKS_PER_DAY) {
  if (tick && typeof tick === 'object') {
    if (tick.settings?.civRtsMode) {
      return normalizeHour(getDayHour(tick));
    }
    return hourFromTick(tick.tick || 0, ticksPerDay);
  }
  const safeTick = typeof tick === 'number' && Number.isFinite(tick) ? tick : 0;
  const safeSpan =
    typeof ticksPerDay === 'number' && Number.isFinite(ticksPerDay) && ticksPerDay > 0
      ? ticksPerDay
      : DEFAULT_TICKS_PER_DAY;
  const wrapped = ((safeTick % safeSpan) + safeSpan) % safeSpan;
  const hour = (wrapped / safeSpan) * HOURS_PER_DAY;
  return hour >= HOURS_PER_DAY ? 0 : hour;
}

/**
 * Compute the active lighting hour in `[0, 24)` for a game state.
 * When `state?.settings?.civRtsMode` is true, returns `getDayHour(state)` so
 * world sky grading and emissive building windows synchronize with citizens'
 * 24-hour sleep/commute cycle. Preserves non-Civ tick progression otherwise.
 *
 * @param {object} state
 * @param {number} [ticksPerDay=4800]
 * @param {number} [hourOffset=8.5]
 * @returns {number}
 */
export function getActiveLightingHour(state, ticksPerDay = 4800, hourOffset = 8.5) {
  if (state?.settings?.civRtsMode) {
    return normalizeHour(getDayHour(state));
  }
  return normalizeHour(hourFromTick(state?.tick || 0, ticksPerDay) + hourOffset);
}

/**
 * Convert an `[r, g, b]` triple and optional alpha into a CSS color string.
 *
 * @param {readonly [number, number, number]} rgb
 * @param {number} [alpha=1]
 * @returns {string}
 */
export function rgbToCss(rgb, alpha = 1) {
  const r = clampChannel(rgb ? rgb[0] : 0);
  const g = clampChannel(rgb ? rgb[1] : 0);
  const b = clampChannel(rgb ? rgb[2] : 0);
  const a = clamp(alpha, 0, 1);
  if (a >= 1) return `rgb(${r}, ${g}, ${b})`;
  const formattedAlpha = Number(a.toFixed(4));
  return `rgba(${r}, ${g}, ${b}, ${formattedAlpha})`;
}

/**
 * Convert an `[r, g, b]` triple into a lowercase `#rrggbb` hex string.
 *
 * @param {readonly [number, number, number]} rgb
 * @returns {string}
 */
export function rgbToHex(rgb) {
  const r = clampChannel(rgb ? rgb[0] : 0).toString(16).padStart(2, '0');
  const g = clampChannel(rgb ? rgb[1] : 0).toString(16).padStart(2, '0');
  const b = clampChannel(rgb ? rgb[2] : 0).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

/**
 * Sample the time-of-day color grade for any hour in `[0, 24)` (with wrap-around).
 * Smoothly interpolates all RGB triples, alphas, emissive strength, vignette alpha,
 * and key-light angle across the 24-hour cycle using smoothstep easing.
 *
 * @param {number} hour hour of day (any finite number; wraps modulo 24)
 * @returns {{
 *   hour: number,
 *   dusk: number,
 *   night: number,
 *   phaseId: string,
 *   phaseLabel: string,
 *   ambientRgb: [number, number, number],
 *   ambientAlpha: number,
 *   keyLightRgb: [number, number, number],
 *   keyAlpha: number,
 *   shadowRgb: [number, number, number],
 *   neutralWashRgb: [number, number, number],
 *   neutralWashAlpha: number,
 *   contextualWhiteRgb: [number, number, number],
 *   emissiveStrength: number,
 *   vignetteAlpha: number,
 *   keyAngleRad: number,
 *   shadeLight: number[], sunLight: number[], haze: number[], water: number[], saturation: number,
 * }}
 */
export function sampleTimeOfDayGrade(hour) {
  const h = normalizeHour(hour);
  const frames = TIME_OF_DAY_KEYFRAMES;
  const count = frames.length;

  let kfA = frames[count - 1];
  let kfB = frames[0];
  let span = HOURS_PER_DAY - kfA.hour + kfB.hour;
  let offset = h >= kfA.hour ? h - kfA.hour : h + (HOURS_PER_DAY - kfA.hour);

  for (let i = 0; i < count - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    if (h >= a.hour && h < b.hour) {
      kfA = a;
      kfB = b;
      span = b.hour - a.hour;
      offset = h - a.hour;
      break;
    }
  }

  const rawT = span > 0 ? clamp(offset / span, 0, 1) : 0;
  const t = smoothstep(rawT);
  const dominant = rawT < 0.5 ? kfA : kfB;
  const from = WORLD_LIGHT[kfA.id], to = WORLD_LIGHT[kfB.id];
  const blend = (field) => from[field].map((v, n) => lerp(v, to[field][n], t));

  return {
    hour: h,
    dusk: lerp(kfA.dusk, kfB.dusk, t),
    night: lerp(kfA.night, kfB.night, t),
    phaseId: dominant.id,
    phaseLabel: dominant.label,
    ambientRgb: lerpRgb(kfA.ambientRgb, kfB.ambientRgb, t),
    ambientAlpha: lerp(kfA.ambientAlpha, kfB.ambientAlpha, t),
    keyLightRgb: lerpRgb(kfA.keyLightRgb, kfB.keyLightRgb, t),
    keyAlpha: lerp(kfA.keyAlpha, kfB.keyAlpha, t),
    shadowRgb: lerpRgb(kfA.shadowRgb, kfB.shadowRgb, t),
    neutralWashRgb: lerpRgb(kfA.neutralWashRgb, kfB.neutralWashRgb, t),
    neutralWashAlpha: lerp(kfA.neutralWashAlpha, kfB.neutralWashAlpha, t),
    contextualWhiteRgb: lerpRgb(kfA.contextualWhite, kfB.contextualWhite, t),
    emissiveStrength: lerp(kfA.emissiveStrength, kfB.emissiveStrength, t),
    vignetteAlpha: lerp(kfA.vignetteAlpha, kfB.vignetteAlpha, t),
    keyAngleRad: lerpAngle(kfA.keyAngleRad, kfB.keyAngleRad, t),
    shadeLight: blend('shade'),
    sunLight: blend('sun'),
    haze: blend('haze'),
    water: blend('water'),
    saturation: lerp(from.keep, to.keep, t),
  };
}

/**
 * Return the localized emissive light profile for a building ID,
 * or `null` for unlit raw quarries, pits, mines, or unknown IDs.
 *
 * @param {string} buildingId
 * @returns {Readonly<{
 *   colorRgb: readonly [number, number, number],
 *   radius: number,
 *   intensity: number,
 *   flicker: number,
 * }> | null}
 */
export function getBuildingEmissiveProfile(buildingId) {
  if (typeof buildingId !== 'string' || buildingId.length === 0) return null;
  return Object.prototype.hasOwnProperty.call(BUILDING_EMISSIVE_PROFILES, buildingId)
    ? BUILDING_EMISSIVE_PROFILES[buildingId]
    : null;
}
