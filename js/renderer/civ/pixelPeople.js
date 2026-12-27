/**
 * Native pixel-art people on the map. Units are the core of the game, so their pixels are half as big as those of the
 * rest of the world (UNIT_PIXEL_UNITS). Where the screen cannot show that (gi.fineScale 1), the figure is reduced to
 * ordinary art pixels. Frames come from people/people.js through pixelRows, so edits made in Pixel Studio apply.
 */
import { ART_PIXEL_UNITS } from '../../gpu2d/pixelArt.js';
import { spriteEraId, spriteVariantNumber, STONE_AGE_ERA } from '../core/spriteAtlases.js';
import { bareRows, PEOPLE_CLIPS, PEOPLE_KINDS } from './people/people.js';
import { paletteColour, pixelImage, pixelRows, snapColour } from './pixelSprites.js';

/** World units per pixel of a person: two pixels for every art pixel. */
export const UNIT_PIXEL_UNITS = ART_PIXEL_UNITS / 2;

/** Drawn facing for each screen direction (0 N, clockwise); eastern ones are mirrored. */
const FACING = ['N', 'NW', 'W', 'SW', 'S', 'SW', 'W', 'NW'];
const LOAD = { wood: 'wood', food: 'food', stone: 'stone', ore: 'stone', gold: 'gold' };
/** Tiles per walk cycle. The drawn step covers 0.44; 0.66 keeps the legs from racing and the feet from sliding much. */
export const PERSON_STRIDE_TILES = 0.66;
const NO_TEAM = '#3a6bb4';

/** Which drawn person stands for a unit, or null when it still uses a painted sheet. */
export function personKindFor(typeId, id, eraIndex) {
  if (!PEOPLE_KINDS.includes(typeId) || spriteEraId(eraIndex ?? 0) !== STONE_AGE_ERA) return null;
  if (typeId !== 'villager') return typeId;
  return (spriteVariantNumber(id) ?? 0) % 2 === 1 && PEOPLE_KINDS.includes('villager_f') ? 'villager_f' : 'villager';
}

/** True when a unit's pixel art has this clip, false when it lacks it, null when the unit has no pixel art. */
export function personHasClip(typeId, id, eraIndex, clip) {
  const kind = personKindFor(typeId, id, eraIndex);
  return kind ? Boolean(PEOPLE_CLIPS[kind][clip]) : null;
}

const heads = new Map();
/** Height of the standing body without its weapon, in world units; 0 when the unit has no pixel art. */
export function personHeadHeight(typeId, id, eraIndex) {
  const kind = personKindFor(typeId, id, eraIndex);
  if (!kind) return 0;
  if (!heads.has(kind)) {
    const rows = bareRows(kind + ':idle0:S');
    heads.set(kind, (rows.length - rows.findIndex((r) => /[^.]/.test(r))) * UNIT_PIXEL_UNITS);
  }
  return heads.get(kind);
}

/** Sprite key of the frame that shows a pose chosen by unitPoseFor (or of a corpse), or null. */
export function personFrameKey(kind, sel) {
  const clip = sel.pose, count = PEOPLE_CLIPS[kind]?.[clip];
  if (!count) return null;
  const frame = clip === 'death' || !Number.isFinite(sel.phase)
    ? Math.min(count - 1, Math.max(0, sel.frame | 0))
    : Math.min(count - 1, Math.floor(sel.phase * count));
  const load = clip === 'haul' && LOAD[sel.carry];
  return kind + ':' + clip + frame + ':' + FACING[sel.dir8] + (load ? ':' + load : '');
}

const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
const teamRamps = new Map();
/** Base, shade and light of a faction colour, all from the shared palette. */
export function teamRamp(colour) {
  if (teamRamps.has(colour)) return teamRamps.get(colour);
  const m = /^#?([0-9a-f]{6})$/i.exec(colour || '') || /([0-9a-f]{6})/i.exec(NO_TEAM);
  const rgb = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  const ramp = {
    T: hex(snapColour(...rgb)),
    t: hex(snapColour(...rgb.map((v) => v * 0.62))),
    u: hex(snapColour(...rgb.map((v) => v + (255 - v) * 0.35))),
  };
  teamRamps.set(colour, ramp);
  return ramp;
}

const frames = new Map(); // key -> trimmed rows and the ground point inside them
/** Frame without its empty border: { rows, w, h, px, py }; px, py = ground point as a share of the size. */
export function personFrame(key) {
  if (frames.has(key)) return frames.get(key);
  const rows = pixelRows(key);
  let out = null;
  if (rows) {
    // Even borders, so that the half-size version keeps the same ground point.
    const fullW = rows[0].length, fullH = rows.length, used = rows.map((r) => /[^.]/.test(r));
    const top = used.indexOf(true) & ~1;
    const left = Math.min(...rows.map((r) => { const i = r.search(/[^.]/); return i < 0 ? fullW : i; })) & ~1;
    const right = Math.max(...rows.map((r) => r.replace(/\.+$/, '').length));
    const w = (right - left + 1) & ~1, h = (fullH - top + 1) & ~1;
    out = {
      rows: rows.slice(top).map((r) => r.slice(left, left + w).padEnd(w, '.')), w, h,
      px: (fullW / 2 - left) / w, py: (fullH - 1 - top) / h,
    };
  }
  frames.set(key, out);
  return out;
}

function paintFrame(key, frame, team) {
  if (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined') return null;
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(frame.w, frame.h) : document.createElement('canvas');
  cv.width = frame.w; cv.height = frame.h;
  const c = cv.getContext('2d');
  if (!c) return null;
  const ramp = teamRamp(team), edited = {};
  // A team colour the owner repainted in Pixel Studio is no longer a team colour.
  for (const ch of 'Ttu') edited[ch] = paletteColour(ch, key);
  frame.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === '.') continue;
      const colour = edited[row[x]] ? ramp[row[x]] : paletteColour(row[x], key);
      if (colour) { c.fillStyle = colour; c.fillRect(x, y, 1, 1); }
    }
  });
  return cv;
}

/** Atlas slot of a person's frame with its size in world units: { slot, w, h, px, py, fine }, or null. */
export function personSlot(gi, key, team) {
  const frame = personFrame(key);
  if (!frame) return null;
  const fine = gi.fineScale > 1, w = frame.w * UNIT_PIXEL_UNITS, h = frame.h * UNIT_PIXEL_UNITS;
  const slot = gi.getSlot((fine ? 'pu:' : 'pu2:') + key + ':' + team, () => {
    const source = paintFrame(key, frame, team);
    if (!source) return null;
    return fine ? { source, w: frame.w, h: frame.h } : pixelImage(source, w, h, { outline: true });
  });
  return slot && { slot, w, h, px: frame.px, py: frame.py, fine };
}

/** A person faces east when the drawn western facing is mirrored. */
export const personFlip = (dir8) => dir8 >= 1 && dir8 <= 3;
