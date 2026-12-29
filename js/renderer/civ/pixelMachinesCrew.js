// Real foot-unit figures (js/renderer/civ/people/) seated in the machines, so a
// soldier on a carrier is the same 42 px man as on foot.
import { extractPeopleUpper } from './pixelMountedPilot.js';
import { personAnchor, personRows } from './people/people.js';
const DIRS = ['N', 'NW', 'W', 'SW', 'S'];

const upperCache = new Map();
function upperOf(kind, clip, frame, dir, extra, bare) {
  const k = [kind, clip, frame, dir, extra, bare].join(':');
  if (!upperCache.has(k)) {
    if (upperCache.size > 512) upperCache.clear();
    upperCache.set(k, extractPeopleUpper(kind, clip, frame, dir, '', extra, bare));
  }
  return upperCache.get(k);
}

/** Blit the upper body of a real person with the waist at local rig point (lx, ly). */
export function seatSoldier(p, kind, clip, frame, view, lx, ly, extra = 1, bare = false) {
  const upper = upperOf(kind, clip, frame, DIRS[view] ?? 'S', extra, bare);
  if (!upper) return;
  const top = Math.max(0, upper.beltRow - 27);
  const ox = Math.round(p.w / 2 + lx - upper.waistScreenX);
  const oy = Math.round(p.h - 2 + ly - upper.beltRow);
  for (let r = top; r <= upper.beltRow + extra && r < upper.rows.length; r++) {
    const row = upper.rows[r];
    for (let i = 0; i < row.length; i++) if (row[i] !== '.') p.put(ox + i, oy + r, row[i]);
  }
}

/** Clip name/frame for a seated soldier in a machine pose. */
export function crewClip(pose, f, { idle = 'idle', attack = 'attack', death = 'hit' } = {}) {
  if (pose === 'walk') return [idle, f % 4];
  if (pose === 'attack') return f >= 2 ? [attack, f] : [idle, f % 4];
  if (pose === 'death') return [death, Math.min(1, Math.floor(f / 3))];
  return [idle, f % 4];
}

const deadCache = new Map();
/**
 * Blit a fallen (dead) real figure lying on the ground using that character's
 * real anchor (personAnchor). Draws cleanly using the figure's full non-empty
 * bounding box so riflemen, snipers, machine gunners and commandos all stay
 * intact and properly centered.
 */
export function laySoldier(p, kind, view, lx, ly, frame = 0) {
  const dir = DIRS[view] ?? 'S', key = kind + ':dead' + frame + ':' + dir;
  if (!deadCache.has(key)) {
    if (deadCache.size > 128) deadCache.clear();
    const rows = personRows(key);
    const anchor = personAnchor(kind) ?? { x: 74, y: 85 };
    deadCache.set(key, rows ? { rows, anchor } : null);
  }
  const entry = deadCache.get(key);
  if (!entry) return;
  const { rows, anchor } = entry;
  const ox = Math.round(p.w / 2 + lx - anchor.x);
  const oy = Math.round(p.h - 2 + ly - anchor.y);
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    if (!/[^.]/.test(row)) continue;
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch !== '.') p.put(ox + x, oy + y, ch);
    }
  }
}

/** Draw a real standing figure's fallen pose directly in canvas coords (bottom-anchored). */
export function laySoldierCanvas(p, kind, view, cx, bottomY, frame = 0) {
  const dir = DIRS[view] ?? 'S', key = kind + ':dead' + frame + ':' + dir;
  if (!deadCache.has(key)) {
    if (deadCache.size > 128) deadCache.clear();
    const rows = personRows(key);
    const anchor = personAnchor(kind) ?? { x: 74, y: 85 };
    deadCache.set(key, rows ? { rows, anchor } : null);
  }
  const entry = deadCache.get(key);
  if (!entry) return;
  const { rows, anchor } = entry;
  // Find lowest non-empty row so the body rests cleanly at bottomY.
  let maxY = -1;
  for (let y = rows.length - 1; y >= 0 && maxY < 0; y--) if (/[^.]/.test(rows[y])) maxY = y;
  if (maxY < 0) return;
  const ox = Math.round(cx - anchor.x);
  const oy = Math.round(bottomY - maxY);
  for (let y = 0; y <= maxY; y++) {
    const row = rows[y];
    if (!/[^.]/.test(row)) continue;
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch !== '.') p.put(ox + x, oy + y, ch);
    }
  }
}
