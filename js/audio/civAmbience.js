/**
 * 0 A.D.-style viewport-localized ambient soundscape sampler & mixer for Civilization / RTS gameplay.
 *
 * Scans ONLY what is audible inside the active camera viewport (throttled ~4 Hz,
 * zero heavy allocations, sparse terrain grid sampling) and activates AT MOST 6 simultaneous
 * looping beds — picking the highest-energy beds in view and smoothly fading all others out.
 *
 * Layering philosophy (calm, never noisy):
 *  - Zoomed out (< 0.85): gentle overview warmth (0.28x presence, narrower stereo spread)
 *  - Zoomed in (>= 1.25): rich, warm localized stereo presence (campfires, smithy, rivers, birds)
 *  - Weather (rain/storm) softly lowers delicate birds/crickets so weather feels natural
 *  - Nighttime swaps woodland birds/cicadas for gentle night frogs & village crickets
 */

import { computeSpatial } from './spatial.js';
import { setAmbientBed, silenceAllAmbientBeds } from './soundEngine.js';
import { createCivMusicBridge } from './music.js';

/** Hard cap on simultaneous active sample ambience beds (keeps the mix clean & airy). */
export const MAX_ACTIVE_AMBIENT_BEDS = 6;
const SAMPLE_INTERVAL_MS = 250;
const WATER_TERRAINS = new Set(['water', 'deep_water', 'river', 'ocean', 'sea']);

const BED_IDS = Object.freeze([
  'amb_wind_woods',
  'amb_wind_pine',
  'amb_storm_wind',
  'amb_woodland_birds',
  'amb_dawn_chorus',
  'amb_night_frogs',
  'amb_cicadas',
  'amb_campfire',
  'amb_village_hearth',
  'amb_night_crickets',
  'amb_shaman_drum',
  'amb_sawmill',
  'amb_smithy',
  'amb_watermill',
  'amb_crowd',
  'amb_stream',
  'amb_river',
  'amb_sluice',
  'amb_waterfall',
  'amb_shore',
  'amb_rain_thunder',
]);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function getTile(map, x, y) {
  if (!map || !map.tiles) return null;
  const w = map.width | 0;
  const h = map.height | 0;
  if (x < 0 || y < 0 || (w > 0 && x >= w) || (h > 0 && y >= h)) return null;
  if (Array.isArray(map.tiles[0])) return map.tiles[y]?.[x] || null;
  if (w > 0) return map.tiles[y * w + x] || null;
  return null;
}

function timePhase(timeOfDay) {
  if (!timeOfDay || typeof timeOfDay !== 'object') return 'day';
  const p = typeof timeOfDay.phase === 'string' ? timeOfDay.phase.toLowerCase() : '';
  if (p === 'night' || p === 'dawn' || p === 'dusk' || p === 'day') return p;
  const h = Number(timeOfDay.hour);
  if (Number.isFinite(h)) {
    const mod = ((h % 24) + 24) % 24;
    if (mod < 5 || mod >= 21) return 'night';
    if (mod < 7.5) return 'dawn';
    if (mod >= 18.5) return 'dusk';
    return 'day';
  }
  return 'day';
}

function addAccum(acc, w, pan) {
  if (w <= 0) return;
  acc.w += w;
  acc.panSum += w * pan;
}

function makeAccum() {
  return { w: 0, panSum: 0 };
}

function softSat(w, scale = 0.6) {
  return w <= 0 ? 0 : clamp(1 - Math.exp(-w * scale), 0, 1);
}

/**
 * Compute desired ambient bed weights (pure, testable, DOM-free).
 * Returns a map of `bedId -> { weight, pan, cutoffHz }` containing at most `MAX_ACTIVE_AMBIENT_BEDS` entries.
 *
 * @param {any} state
 * @param {{ x:number, y:number, zoom:number, viewW:number, viewH:number }} cam
 * @param {{ hour?:number, phase?:string }|null} [timeOfDay]
 * @param {{ kind?:string, intensity?:number, blizzard?:boolean }|null} [weather]
 */
export function sampleCivAmbience(state, cam, timeOfDay = null, weather = null) {
  if (!state || !cam) return {};
  const z = Number.isFinite(cam.zoom) && cam.zoom > 0 ? cam.zoom : 1;
  const zoomBlend = clamp((z - 0.85) / 0.45, 0, 1);
  const presence = lerp(0.28, 1.0, zoomBlend);
  const panScale = lerp(0.38, 0.85, zoomBlend);
  const baseCutoff = lerp(5200, 20000, zoomBlend);

  const phase = timePhase(timeOfDay);
  const isNight = phase === 'night';
  const isDawn = phase === 'dawn';
  const isDusk = phase === 'dusk';
  const hour = Number.isFinite(Number(timeOfDay?.hour)) ? (((Number(timeOfDay.hour) % 24) + 24) % 24) : 12;
  const isMidday = !isNight && !isDawn && !isDusk && hour >= 11 && hour <= 16;

  const wKind = String(weather?.kind || 'clear').toLowerCase();
  const wInt = clamp(Number(weather?.intensity) || 0, 0, 1);
  const isStorm = wKind === 'storm' || wKind === 'blizzard' || wKind === 'heavy_blizzard' || Boolean(weather?.blizzard);
  const isRain = wKind === 'rain' && wInt > 0.05;
  const weatherMute = isStorm ? 0.25 : isRain ? clamp(1 - wInt * 0.6, 0.35, 1) : 1;

  // 1. Sample visible terrain sparsely (max ~12x12 = 144 probes around camera center)
  const map = state.map;
  const treesAcc = makeAccum();
  const waterAcc = makeAccum();
  const coastAcc = makeAccum();
  const riverAcc = makeAccum();
  let probes = 0;

  if (map && map.tiles && (map.width | 0) > 0 && (map.height | 0) > 0) {
    // Invert isometric projection at camera center to find approximate center tile
    const txC = (cam.x / 32 + cam.y / 16) * 0.5;
    const tyC = (cam.y / 16 - cam.x / 32) * 0.5;
    const span = clamp(Math.ceil((Math.max(cam.viewW, cam.viewH) / (z * 48)) * 0.6), 4, 16);
    const step = span > 10 ? 2 : 1;
    const x0 = Math.floor(txC - span);
    const x1 = Math.ceil(txC + span);
    const y0 = Math.floor(tyC - span);
    const y1 = Math.ceil(tyC + span);

    for (let ty = y0; ty <= y1; ty += step) {
      for (let tx = x0; tx <= x1; tx += step) {
        const tile = getTile(map, tx, ty);
        if (!tile) continue;
        const sp = computeSpatial({ x: tx + 0.5, y: ty + 0.5 }, cam);
        if (!sp.audible) continue;
        probes++;

        const terr = String(tile.terrain || '').toLowerCase();
        if (terr === 'forest' || (tile.trees | 0) > 0) {
          addAccum(treesAcc, sp.gain * ((tile.trees | 0) > 0 ? 1.0 : 0.7), sp.pan);
        }
        const wet = Boolean(tile.isWater || tile.water || WATER_TERRAINS.has(terr));
        if (wet) {
          addAccum(waterAcc, sp.gain, sp.pan);
          if (terr === 'river' || tile.canal) addAccum(riverAcc, sp.gain, sp.pan);
          else if (terr === 'ocean' || terr === 'sea' || terr === 'deep_water') addAccum(coastAcc, sp.gain, sp.pan);
        }
      }
    }
  }

  // 2. Sample visible civ buildings
  const campfireAcc = makeAccum();
  const hutAcc = makeAccum();
  const sawmillAcc = makeAccum();
  const smithyAcc = makeAccum();
  const watermillAcc = makeAccum();
  const sluiceAcc = makeAccum();
  const shrineAcc = makeAccum();
  const crowdAcc = makeAccum();

  const blds = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  for (let i = 0; i < blds.length; i++) {
    const b = blds[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    const sp = computeSpatial({ x: (Number(b.x) || 0) + 0.5, y: (Number(b.y) || 0) + 0.5 }, cam);
    if (!sp.audible) continue;
    const t = String(b.typeId || '').toLowerCase();
    if (t === 'civic_center') addAccum(campfireAcc, sp.gain * 1.15, sp.pan);
    else if (t === 'mud_hut' || t === 'adobe_house' || t === 'timber_house') {
      addAccum(hutAcc, sp.gain * 0.55, sp.pan);
      addAccum(crowdAcc, sp.gain * 0.25, sp.pan);
    } else if (t === 'lumber_camp') addAccum(sawmillAcc, sp.gain * 0.9, sp.pan);
    else if (t === 'bronze_smithy' || t === 'blacksmith' || t === 'armory_workshop' || t === 'gunsmith_armory') {
      addAccum(smithyAcc, sp.gain * 1.0, sp.pan);
    } else if (t === 'watermill') addAccum(watermillAcc, sp.gain * 1.0, sp.pan);
    else if (t === 'irrigation_sluice') addAccum(sluiceAcc, sp.gain * 0.85, sp.pan);
    else if (t === 'research_hall' || t === 'monastery') addAccum(shrineAcc, sp.gain * 0.7, sp.pan);
    else if (t === 'market' || t === 'barracks' || t === 'animal_pen') addAccum(crowdAcc, sp.gain * 0.65, sp.pan);
  }

  // 3. Subtle crowd energy from visible living units (capped gently so big armies stay clean)
  const units = Array.isArray(state.civUnits) ? state.civUnits : [];
  let visUnits = 0;
  let uPan = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || (Number(u.hp) || 0) <= 0) continue;
    const sp = computeSpatial({ x: Number(u.x) || 0, y: Number(u.y) || 0 }, cam);
    if (!sp.audible) continue;
    visUnits += sp.gain;
    uPan += sp.gain * sp.pan;
    if (visUnits > 10) break;
  }
  if (visUnits > 3) addAccum(crowdAcc, (visUnits - 3) * 0.16, uPan / visUnits);

  // 4. Convert accumulators into candidate beds
  const norm = probes > 0 ? Math.max(6, probes * 0.18) : 6;
  const treeEnergy = softSat(treesAcc.w / norm, 1.4);
  const waterEnergy = softSat(waterAcc.w / norm, 1.35);
  const riverEnergy = softSat(riverAcc.w / (norm * 0.7), 1.4);
  const coastEnergy = softSat(coastAcc.w / (norm * 0.9), 1.3);

  const candidates = [];
  const push = (id, weight, acc, cutoffMul = 1) => {
    const w = clamp(weight, 0, 1);
    if (w < 0.03) return;
    const pan = acc && acc.w > 0 ? clamp((acc.panSum / acc.w) * panScale, -0.7, 0.7) : 0;
    candidates.push({ id, weight: w, pan, cutoffHz: clamp(baseCutoff * cutoffMul, 1200, 20000) });
  };

  // Weather beds (high narrative clarity)
  if (isRain) push('amb_rain_thunder', clamp(0.2 + wInt * 0.75, 0, 0.95), null, 1.0);
  if (isStorm) push('amb_storm_wind', clamp(0.35 + wInt * 0.55, 0, 0.95), null, 0.85);
  else if (wKind === 'wind') push('amb_wind_pine', clamp(0.2 + wInt * 0.55, 0, 0.8), treesAcc, 0.9);

  // Forest & time-of-day nature beds
  if (treeEnergy > 0.08) {
    push('amb_wind_woods', treeEnergy * 0.55 * lerp(0.55, 1, zoomBlend), treesAcc, 0.95);
    if (isNight) {
      push('amb_night_frogs', treeEnergy * 0.6 * weatherMute * presence, treesAcc, 0.9);
    } else if (isDawn) {
      push('amb_dawn_chorus', treeEnergy * 0.75 * weatherMute * presence, treesAcc, 1.0);
    } else if (isMidday) {
      push('amb_cicadas', treeEnergy * 0.45 * weatherMute * presence, treesAcc, 0.95);
    } else {
      push('amb_woodland_birds', treeEnergy * 0.65 * weatherMute * presence, treesAcc, 1.0);
    }
  } else if (!isNight && weatherMute > 0.5) {
    // Even open grassland gets a gentle airy wind floor
    push('amb_wind_woods', 0.14 * weatherMute, null, 0.75);
  }

  // Water beds
  if (coastEnergy > 0.12) push('amb_shore', coastEnergy * 0.75 * presence, coastAcc, 0.95);
  else if (riverEnergy > 0.12) push('amb_river', riverEnergy * 0.68 * presence, riverAcc, 0.95);
  else if (waterEnergy > 0.14) push('amb_stream', waterEnergy * 0.6 * presence, waterAcc, 0.95);

  // Localized building & village beds (prominent when zoomed in, gentle when zoomed out)
  const bldScale = presence * (isStorm ? 0.6 : 1);
  if (campfireAcc.w > 0) push('amb_campfire', softSat(campfireAcc.w, 0.9) * 0.75 * bldScale, campfireAcc, 1.0);
  if (hutAcc.w > 0) {
    if (isNight) push('amb_night_crickets', softSat(hutAcc.w, 0.7) * 0.65 * weatherMute * presence, hutAcc, 0.9);
    else if (campfireAcc.w === 0) push('amb_village_hearth', softSat(hutAcc.w, 0.6) * 0.45 * bldScale, hutAcc, 0.95);
  }
  if (smithyAcc.w > 0) push('amb_smithy', softSat(smithyAcc.w, 0.85) * 0.65 * bldScale, smithyAcc, 1.0);
  if (sawmillAcc.w > 0) push('amb_sawmill', softSat(sawmillAcc.w, 0.85) * 0.58 * bldScale, sawmillAcc, 0.95);
  if (watermillAcc.w > 0) push('amb_watermill', softSat(watermillAcc.w, 0.85) * 0.6 * bldScale, watermillAcc, 0.95);
  if (sluiceAcc.w > 0) push('amb_sluice', softSat(sluiceAcc.w, 0.8) * 0.5 * bldScale, sluiceAcc, 0.95);
  if (shrineAcc.w > 0) push('amb_shaman_drum', softSat(shrineAcc.w, 0.75) * 0.42 * bldScale, shrineAcc, 0.85);
  if (crowdAcc.w > 0 && !isNight) push('amb_crowd', softSat(crowdAcc.w, 0.45) * 0.5 * bldScale, crowdAcc, 0.9);

  // Pick top MAX_ACTIVE_AMBIENT_BEDS by weight so the soundscape always breathes cleanly
  candidates.sort((a, b) => b.weight - a.weight);
  const out = {};
  const lim = Math.min(candidates.length, MAX_ACTIVE_AMBIENT_BEDS);
  for (let i = 0; i < lim; i++) {
    const c = candidates[i];
    out[c.id] = { weight: c.weight, pan: c.pan, cutoffHz: c.cutoffHz };
  }
  return out;
}

/**
 * Throttled runtime controller that drives `soundEngine.setAmbientBed()` from `sampleCivAmbience()`.
 */
export class CivAmbienceController {
  /**
   * @param {{ musicBridge?: ReturnType<typeof createCivMusicBridge>|null, music?: boolean|object }} [opts]
   */
  constructor(opts = {}) {
    this._lastAt = -Infinity;
    this._active = new Set();
    this._musicBridge = opts.musicBridge
      || (opts.music ? createCivMusicBridge(typeof opts.music === 'object' ? opts.music : {}) : null);
  }

  setMusicBridge(bridge) {
    this._musicBridge = bridge || null;
  }

  getMusicBridge() {
    return this._musicBridge;
  }

  /**
   * Optional tick hook driving the dynamic civ music bridge (`BattleDetection` + `MusicController`).
   * Lazily initializes a bridge on first call if none was attached.
   *
   * @param {any} state
   * @param {number|object} [nowMs]
   * @param {object} [opts]
   * @returns {string} current music state
   */
  updateMusic(state, nowMs, opts) {
    if (!this._musicBridge) this._musicBridge = createCivMusicBridge();
    return this._musicBridge.update(state, nowMs, opts);
  }

  /**
   * @param {{ state?:any, camera?:any, timeOfDay?:any, weather?:any, muted?:boolean, paused?:boolean, audioCtx?:any, nowMs?:number, damageDelta?:number, playerFactionId?:number, musicBridge?:any }} params
   */
  update(params = {}) {
    const now = Number.isFinite(params.nowMs)
      ? params.nowMs
      : (typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now());
    const bridge = params.musicBridge || this._musicBridge;
    if (params.muted || params.paused) {
      if (this._active.size > 0) {
        silenceAllAmbientBeds(params.audioCtx || null);
        this._active.clear();
      }
      if (bridge) bridge.silence?.();
      return;
    }
    if (bridge) {
      bridge.update(params.state, {
        nowMs: params.nowMs,
        damageDelta: params.damageDelta,
        playerFactionId: params.playerFactionId,
        muted: params.muted,
        paused: params.paused,
      });
    }
    if (now - this._lastAt < SAMPLE_INTERVAL_MS) return;
    this._lastAt = now;

    const desired = sampleCivAmbience(params.state, params.camera, params.timeOfDay, params.weather);
    const nextActive = new Set();
    for (let i = 0; i < BED_IDS.length; i++) {
      const id = BED_IDS[i];
      const spec = desired[id];
      if (spec) {
        setAmbientBed(id, spec.weight, { pan: spec.pan, cutoffHz: spec.cutoffHz, audioCtx: params.audioCtx || null });
        nextActive.add(id);
      } else if (this._active.has(id)) {
        setAmbientBed(id, 0, { audioCtx: params.audioCtx || null });
      }
    }
    this._active = nextActive;
  }

  silence(audioCtx = null) {
    silenceAllAmbientBeds(audioCtx);
    this._active.clear();
    if (this._musicBridge) this._musicBridge.silence?.();
  }
}
