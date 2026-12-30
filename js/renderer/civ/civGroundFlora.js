/**
 * Ambient ground flora & woodland-edge props (render-only, zero simulation/state mutation).
 *
 * Draws pixel-art sprites from pixelSprites.js (grass tufts, ferns, berry shrubs, wildflowers,
 * mossy stones, fallen twigs, shoreline reeds, and forest-floor moss) drawn
 * on the terrain surface underneath depth-sorted trees, buildings, and units. Works identically
 * on WebGPU (WorldInstancer `gi.push`) and Canvas2D (`ctx.drawImage`).
 */

import { drawPixelSprite } from './pixelSprites.js';
import { collectMovers, leanFrame, partAt, swayLevel, windLevel } from './plantSway.js';
import { treeWindTime } from './civTreeArt.js';
import { isReduceMotion } from '../transport/vehicleFx.js';
import { isUnitStealthedTo } from '../../simulation/civ/combat/civNaval.js';
import { viewerFactionId } from './viewerFaction.js';

/** Below this zoom a one art-pixel lean is not visible, so plants stay upright. */
export const SWAY_MIN_ZOOM = 0.7;

/** Upright or leaning frame of one plant; `u`, `v` are its tile position. */
function swayFrame(level, u, v, time, moving, flip) {
  const push = moving ? partAt(u, v) : 0;
  if (push) return leanFrame(Math.min(level, Math.abs(push)), Math.sign(push), flip);
  return leanFrame(Math.min(level, windLevel(u, v, time)), 1, flip);
}

function hash2D(ix, iy, salt) {
  let h = (Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(salt | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x, y, salt) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  let fx = x - x0, fy = y - y0;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash2D(x0, y0, salt), b = hash2D(x0 + 1, y0, salt);
  const c = hash2D(x0, y0 + 1, salt), d = hash2D(x0 + 1, y0 + 1, salt);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

function isWater(t) { return !!t && (t.terrain === 'water' || t.terrain === 'river' || t.terrain === 'canal'); }
function isForest(t) { return !!t && (t.terrain === 'forest' || (t.trees | 0) > 0); }
function isBlocked(t) {
  return !t || isWater(t) || isForest(t) || t.terrain === 'snow' || t.terrain === 'desert'
    || !!t.rail || !!t.road || !!t.tram || !!t.building || !!t.house
    || !!t.industry || t.industryId != null || !!t.station || !!t.depot
    || t.field !== undefined || t.townId != null;
}

/** Shapes that may stand in for each other, so the world is varied without drawing more plants. */
const VARIANTS = {
  fern: ['fern', 'fern_giant', 'mushroom_red', 'fern'],
  shrub_green: ['shrub_green', 'bush_round', 'sapling_leaf', 'sapling_pine'],
  shrub_berry: ['shrub_berry', 'bramble_berry'],
  log_moss: ['log_moss', 'fallen_log'],
  reeds: ['reeds', 'cattail_tall'],
  tuft_dry: ['tuft_dry', 'grass_golden', 'thistle'],
  tuft_lush: ['tuft_lush', 'tuft_lush', 'tuft_lush', 'clover_patch'],
  flower_cream: ['flower_cream', 'daisy_patch'],
  flower_wild: ['flower_wild', 'lupine', 'thistle'],
};
/** Beside water, tall grass becomes dune grass half of the time. */
const SHORE_VARIANTS = { ...VARIANTS, tuft_tall: ['tuft_tall', 'dune_grass'] };

const FLORA_CHUNK = 16;
const floraPlanCache = new WeakMap();

function buildFloraChunk(m, seed, cx, cy) {
  const W = m.width, H = m.height, tiles = m.tiles;
  const x0 = cx * FLORA_CHUNK;
  const y0 = cy * FLORA_CHUNK;
  const x1 = Math.min(W - 1, x0 + FLORA_CHUNK - 1);
  const y1 = Math.min(H - 1, y0 + FLORA_CHUNK - 1);
  const out = [];
  const isoOff = (u, v) => [(u - v) * 32, (u + v) * 16];

  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const idx = ty * W + tx;
      const tile = tiles[idx];
      if (isBlocked(tile)) continue;

      let nearForest = false;
      let nearWater = false;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = ty + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = tx + dx;
          if (nx < 0 || nx >= W) continue;
          const nb = tiles[ny * W + nx];
          if (isForest(nb)) nearForest = true;
          else if (isWater(nb)) nearWater = true;
        }
      }

      const r0 = hash2D(tx, ty, seed + 19);
      const r1 = hash2D(tx, ty, seed + 47);
      const r2 = hash2D(tx, ty, seed + 89);
      const r3 = hash2D(tx, ty, seed + 131);
      const lush = vnoise(tx * 0.16 + 3.2, ty * 0.16 + 7.1, seed + 53);
      const wfPatch = vnoise(tx * 0.20 + 11.7, ty * 0.20 + 2.4, seed + 97);

      if (tile.terrain === 'rock') {
        if (r0 < 0.26) {
          const [ox, oy] = isoOff((r1 - 0.5) * 0.65, (r2 - 0.5) * 0.65);
          out.push({ idx, tx, ty, kind: 'pebbles', scale: 0.62 + r3 * 0.25, ox, oy, small: false });
        } else if (r0 < 0.48) {
          const [ox, oy] = isoOff((r1 - 0.5) * 0.65, (r2 - 0.5) * 0.65);
          out.push({ idx, tx, ty, kind: 'tuft_dry', scale: 0.52 + r3 * 0.22, ox, oy, small: true });
        }
        continue;
      }

      if (nearForest) {
        out.push({ idx, tx, ty, kind: 'moss_pad', scale: 0.92 + r0 * 0.22, ox: (r1 - 0.5) * 10, oy: (r2 - 0.5) * 4, small: false });
        if (r0 < 0.48) {
          const [ox, oy] = isoOff((r1 - 0.5) * 0.66, (r2 - 0.5) * 0.66);
          out.push({ idx, tx, ty, kind: 'fern', scale: 0.56 + r3 * 0.22, ox, oy, small: false });
        }
        if (r1 < 0.28) {
          const [ox, oy] = isoOff((r2 - 0.5) * 0.62, (r3 - 0.5) * 0.62);
          out.push({ idx, tx, ty, kind: r0 < 0.35 ? 'shrub_berry' : 'shrub_green', scale: 0.52 + r0 * 0.24, ox, oy, small: false });
        } else if (r1 > 0.88) {
          const [ox, oy] = isoOff((r2 - 0.5) * 0.55, (r3 - 0.5) * 0.55);
          out.push({ idx, tx, ty, kind: 'log_moss', scale: 0.56 + r0 * 0.16, ox, oy, small: false });
        }
        if (r2 < 0.68) {
          const [ox, oy] = isoOff((r0 - 0.5) * 0.72, (r3 - 0.5) * 0.72);
          out.push({ idx, tx, ty, kind: 'tuft_tall', scale: 0.50 + r1 * 0.22, ox, oy, small: true });
        }
        continue;
      }

      if (nearWater) {
        if (r0 < 0.58) {
          const [ox, oy] = isoOff((r1 - 0.5) * 0.60, (r2 - 0.5) * 0.60);
          out.push({ idx, tx, ty, kind: 'reeds', scale: 0.58 + r3 * 0.24, ox, oy, small: false });
        }
        if (r1 < 0.34) {
          const [ox, oy] = isoOff((r2 - 0.5) * 0.66, (r3 - 0.5) * 0.66);
          out.push({ idx, tx, ty, kind: 'pebbles', scale: 0.52 + r0 * 0.20, ox, oy, small: false });
        }
        if (r2 < 0.65) {
          const [ox, oy] = isoOff((r0 - 0.5) * 0.68, (r3 - 0.5) * 0.68);
          out.push({ idx, tx, ty, kind: 'tuft_tall', scale: 0.50 + r1 * 0.20, ox, oy, small: true });
        }
        for (const it of out) if (it.idx === idx) it.shore = true;
        continue;
      }

      const tuftCount = lush > 0.66 ? 2 : (r0 < 0.72 ? 1 : 0);
      for (let k = 0; k < tuftCount; k++) {
        const hA = hash2D(tx, ty, seed + 211 + k * 37);
        const hB = hash2D(tx, ty, seed + 251 + k * 41);
        const hC = hash2D(tx, ty, seed + 293 + k * 43);
        const [ox, oy] = isoOff((hA - 0.5) * 0.74, (hB - 0.5) * 0.74);
        const kind = lush > 0.68 && hC > 0.45 ? 'tuft_tall' : lush < 0.34 && hC < 0.5 ? 'tuft_dry' : 'tuft_lush';
        out.push({ idx, tx, ty, kind, scale: 0.46 + hC * 0.24, ox, oy, small: true });
      }
      if (wfPatch > 0.52 && r1 < 0.42) {
        const [ox, oy] = isoOff((r2 - 0.5) * 0.68, (r3 - 0.5) * 0.68);
        out.push({ idx, tx, ty, kind: wfPatch > 0.68 ? 'flower_cream' : 'flower_wild', scale: 0.52 + r0 * 0.22, ox, oy, small: false });
      }
      if (lush > 0.62 && r2 < 0.085) {
        const [ox, oy] = isoOff((r0 - 0.5) * 0.58, (r1 - 0.5) * 0.58);
        out.push({ idx, tx, ty, kind: r3 < 0.4 ? 'shrub_berry' : 'shrub_green', scale: 0.48 + r0 * 0.22, ox, oy, small: false });
      } else if (r3 < 0.075) {
        const [ox, oy] = isoOff((r0 - 0.5) * 0.62, (r1 - 0.5) * 0.62);
        out.push({ idx, tx, ty, kind: 'pebbles', scale: 0.48 + r2 * 0.20, ox, oy, small: false });
      }
    }
  }
  out.forEach((it, i) => {
    const same = (it.shore ? SHORE_VARIANTS : VARIANTS)[it.kind];
    if (same) it.kind = same[Math.floor(hash2D(it.idx, i, seed + 401) * same.length)];
  });
  return out;
}

/**
 * Draw deterministic ambient meadow & forest-edge ground flora over visible unbuilt tiles.
 * Placements are cached lazily per 16x16 chunk (`WeakMap` on `map.tiles`); plants lean in wind gusts and away from movers (plantSway.js).
 * Safe on both WebGPU (`gi != null`) and Canvas2D (`gi == null`).
 */
export function drawGroundFloraPass(gi, ctx, state, bounds, projectFn, zoom, _windT = 0, occupied = null, viewW = Infinity, viewH = Infinity, drawList = null) {
  if (!(zoom > 0) || !state?.map?.tiles || !bounds) return;
  const m = state.map;
  const W = m.width, H = m.height, tiles = m.tiles;
  const seed = (Number(m.seed ?? m.mapSeed ?? state.seed) || 0) >>> 0;
  const x0 = Math.max(0, Math.floor(bounds.minX));
  const x1 = Math.min(W - 1, Math.ceil(bounds.maxX));
  const y0 = Math.max(0, Math.floor(bounds.minY));
  const y1 = Math.min(H - 1, Math.ceil(bounds.maxY));
  // World-locked ranks keep the same plants through pans. Fade the least
  // important ones first as the number of visible tiles grows quadratically.
  const density = Math.min(1, 2 * zoom * zoom);

  let plan = floraPlanCache.get(tiles);
  if (!plan || plan.w !== W || plan.h !== H || plan.seed !== seed) {
    plan = { w: W, h: H, seed, chunks: new Map() };
    floraPlanCache.set(tiles, plan);
  }

  const cx0 = Math.floor(x0 / FLORA_CHUNK);
  const cx1 = Math.floor(x1 / FLORA_CHUNK);
  const cy0 = Math.floor(y0 / FLORA_CHUNK);
  const cy1 = Math.floor(y1 / FLORA_CHUNK);
  // Warm the next ring during idle time. Only the latest view is relevant.
  if (typeof requestIdleCallback === 'function') {
    plan.region = { cx0, cx1, cy0, cy1 };
    if (!plan.pending) {
      plan.pending = true;
      requestIdleCallback(() => {
        plan.pending = false;
        const r = plan.region;
        let remaining = 2;
        for (let y = Math.max(0, r.cy0 - 1); y <= r.cy1 + 1 && y * FLORA_CHUNK < H; y++) {
          for (let x = Math.max(0, r.cx0 - 1); x <= r.cx1 + 1 && x * FLORA_CHUNK < W; x++) {
            if (x >= r.cx0 && x <= r.cx1 && y >= r.cy0 && y <= r.cy1) continue;
            const key = y * 1024 + x;
            if (plan.chunks.has(key)) continue;
            plan.chunks.set(key, buildFloraChunk(m, seed, x, y));
            if (!--remaining) return;
          }
        }
      });
    }
  }
  const sway = zoom >= SWAY_MIN_ZOOM && !isReduceMotion();
  const time = _windT > 0 ? _windT : treeWindTime();
  const moving = sway && collectMovers(state, bounds,
    (u) => u.factionId !== viewerFactionId() && isUnitStealthedTo(u, viewerFactionId(), state), drawList);

  for (let cy = cy0; cy <= cy1; cy++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const key = cy * 1024 + cx;
      let list = plan.chunks.get(key);
      if (!list) {
        list = buildFloraChunk(m, seed, cx, cy);
        plan.chunks.set(key, list);
      }
      for (let i = 0; i < list.length; i++) {
        const it = list[i];

        if (it.tx < x0 || it.tx > x1 || it.ty < y0 || it.ty > y1) continue;
        const coverage = it.small ? density : Math.min(1, density * 2);
        const rank = hash2D(it.tx, it.ty, seed + 503 + Math.round(it.ox * 10));
        const alpha = Math.min(1, (coverage - rank) / Math.min(0.12, coverage) + coverage);
        if (alpha <= 0) continue;
        if (occupied && occupied.has(it.idx)) continue;
        // Skip tiles cleared/built after the chunk was cached
        const tile = tiles[it.idx];
        if (!tile || isBlocked(tile)) continue;
        const sp = projectFn(it.tx, it.ty);
        if (!sp) continue;
        const px = sp.x + it.ox * zoom;
        const py = sp.y + it.oy * zoom;
        const margin = 40 * zoom;
        if (px < -margin || px > viewW + margin || py < -margin || py > viewH + margin) continue;
        // it.scale is not applied: every plant keeps the shared art-pixel size
        const opts = { alpha, shadow: false, flip: (it.idx & 1) === 1 };
        let frame = 0;
        const level = sway ? swayLevel(it.kind) : 0;
        if (level) {
          // it.ox / it.oy are iso world offsets; turn them back into tile offsets
          const a = it.ox / 32, b = it.oy / 16;
          frame = swayFrame(level, it.tx + (a + b) / 2, it.ty + (b - a) / 2, time, moving, opts.flip);
        }
        // a leaning frame that cannot be drawn falls back to the upright plant
        if (!(frame && drawPixelSprite(gi, ctx, it.kind + '~' + frame, px, py, zoom, opts))
          && !drawPixelSprite(gi, ctx, it.kind, px, py, zoom, opts)) continue;
      }
    }
  }
}
