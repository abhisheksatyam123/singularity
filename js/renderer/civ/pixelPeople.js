/**
 * Native pixel-art people on the map. Units are the core of the game, so their pixels are half as big as those of the
 * rest of the world (UNIT_PIXEL_UNITS). Where the screen cannot show that (gi.fineScale 1), the figure is reduced to
 * ordinary art pixels. Frames come from people/people.js through drawRows, so edits made in Pixel Studio apply.
 */
import { ART_PIXEL_UNITS } from '../../gpu2d/pixelArt.js';
import { artCodes, artPalette } from '../../gpu2d/spritePainter.js';
import { teamMark } from '../../gpu2d/worldInstancer.js';
import { createFrameStore } from './frameStore.js';
import { spriteEraId, spriteVariantNumber, STONE_AGE_ERA } from '../core/spriteAtlases.js';
import { isBronzeVehicle, vehicleKey } from './pixelBronzeVehicles.js';
import { isMountedArtForEra, MOUNTED_CLIP_COUNTS, mountedKey } from './pixelMounted.js';
import { isMachineArtForEra, MACHINE_CLIP_COUNTS, machineKey } from './pixelMachines.js';
import { outfitKey } from './people/equipment.js';
import { LAMP } from './people/lights.js';
import { bareRows, PEOPLE_CLIPS, PEOPLE_KINDS } from './people/people.js';
import { paletteColour, paletteFor, drawRows, halfArt, pixelImage, snapColour } from './pixelSprites.js';

/** World units per pixel of a person: two pixels for every art pixel. */
export const UNIT_PIXEL_UNITS = ART_PIXEL_UNITS / 2;

/** Drawn facing for each screen direction (0 N, clockwise); eastern ones are mirrored. */
const FACING = ['N', 'NW', 'W', 'SW', 'S', 'SW', 'W', 'NW'];
const LOAD = { wood: 'wood', food: 'food', stone: 'stone', ore: 'stone', gold: 'gold' };
/** Tiles per walk cycle. The drawn step covers 0.44; 0.66 keeps the legs from racing and the feet from sliding much. */
export const PERSON_STRIDE_TILES = 0.66;
const NO_TEAM = '#3a6bb4';

const IRON_FOOT = new Set(['villager', 'clubman', 'spearman', 'archer', 'pikeman', 'skirmisher', 'general', 'iron_smith', 'scholar']);
const MEDIEVAL_ONLY_FOOT = new Set(['champion', 'crossbowman', 'hand_cannoneer', 'monk', 'spy']);
/** Later foot units and the first age of each; they appear as soon as people.js can draw them. */
const LATE_FOOT = Object.freeze({
  musketeer: 4, grenadier: 4, rifleman: 5, sniper: 6, machine_gunner: 6, anti_tank_squad: 6, commando: 6, flamethrower: 6, rail_sniper: 7,
});

/** Bronze rigs that stay in use through the Medieval Age until approved newer art exists. */
const LASTING_VEHICLES = new Set(['galley', 'transport_ship', 'war_chariot', 'bullock_cart']);
/** pixelMounted units whose art passed review; the others keep their painted sheets. */
const MOUNTED_READY = new Set([
  'battering_ram', 'mangonel', 'trebuchet', 'camel_archer', 'war_elephant', 'bullock_cart', 'knight', 'paladin',
  'trade_cart', 'supply_wagon', 'fire_ship', 'war_chariot', 'camel_rider', 'hussar',
  'horse_archer', 'cavalry', 'dragoon', 'mounted_rifleman', 'field_cannon', 'bombard_cannon', 'galley', 'transport_ship',
  'frigate', 'cannon_galleon',
]);
/** pixelMachines units whose art passed review. */
export const MACHINES_READY = new Set([
  'battle_tank', 'armored_car', 'attack_helicopter', 'artillery',
  'singularity_mech', 'autonomous_drone', 'fighter_jet', 'stealth_bomber',
  'hover_cavalry', 'aa_gun', 'merchant_truck', 'battleship', 'aircraft_carrier', 'mechanized_infantry',
]);
const MACHINE = 'machine:';
/** Tallest idle frame in art pixels; the health bar sits above it. */
const MACHINE_HEAD = {
  battle_tank: 79, attack_helicopter: 80, singularity_mech: 82, armored_car: 56, artillery: 84,
  aa_gun: 80, merchant_truck: 75, mechanized_infantry: 72, hover_cavalry: 57,
  fighter_jet: 57, stealth_bomber: 58, autonomous_drone: 49, battleship: 111, aircraft_carrier: 110,
};
const isMachineKind = (kind) => typeof kind === 'string' && kind.startsWith(MACHINE);
const MOUNTED = 'mounted:';
const isMountedKind = (kind) => typeof kind === 'string' && kind.startsWith(MOUNTED);
const isRig = (kind) => isMountedKind(kind) || isMachineKind(kind) || isBronzeVehicle(kind);

/** Which drawn person stands for a unit, or null when it still uses a painted sheet. */
export function personKindFor(typeId, id, eraIndex) {
  const era = spriteEraId(eraIndex ?? 0);
  if (MACHINES_READY.has(typeId) && isMachineArtForEra(typeId, eraIndex ?? 0)) return MACHINE + typeId;
  if (MOUNTED_READY.has(typeId) && isMountedArtForEra(typeId, eraIndex ?? 0)) return MOUNTED + typeId;
  if (LASTING_VEHICLES.has(typeId) && (era === 'iron_classical' || era === 'medieval_feudal')) return typeId;
  const age = Number(eraIndex) || 0;
  if (Object.hasOwn(LATE_FOOT, typeId)) return age >= LATE_FOOT[typeId] && PEOPLE_KINDS.includes(typeId) ? typeId : null;
  if (age >= 4 && (IRON_FOOT.has(typeId) || MEDIEVAL_ONLY_FOOT.has(typeId))) return personKindFor(typeId, id, 3);
  if (era === 'iron_classical' || era === 'medieval_feudal') {
    if (!IRON_FOOT.has(typeId) && !(era === 'medieval_feudal' && MEDIEVAL_ONLY_FOOT.has(typeId))) return null;
    if (typeId === 'archer') return 'stone_age_archer';
    if (typeId === 'scholar') return 'oldman';
    if (!PEOPLE_KINDS.includes(typeId)) return null;
    if (typeId !== 'villager') return typeId;
    return (spriteVariantNumber(id) ?? 0) % 2 === 1 && PEOPLE_KINDS.includes('villager_f') ? 'villager_f' : 'villager';
  }
  if (era !== STONE_AGE_ERA && era !== 'bronze_age') return null;
  if (era === 'bronze_age' && isBronzeVehicle(typeId)) return typeId;
  if (typeId === 'archer' && era === 'bronze_age') return 'stone_age_archer';
  if (typeId === 'scholar' && era === 'bronze_age') return 'oldman';
  if (!PEOPLE_KINDS.includes(typeId)) return null;
  if (typeId !== 'villager') return typeId;
  return (spriteVariantNumber(id) ?? 0) % 2 === 1 && PEOPLE_KINDS.includes('villager_f') ? 'villager_f' : 'villager';
}

/** True when a unit's pixel art has this clip, false when it lacks it, null when the unit has no pixel art. */
export function personHasClip(typeId, id, eraIndex, clip) {
  const kind = personKindFor(typeId, id, eraIndex);
  if (isRig(kind)) return ['idle', 'attack', 'walk', 'death'].includes(clip);
  return kind ? Boolean(PEOPLE_CLIPS[kind][clip]) : null;
}

const heads = new Map();
/** Height of the standing body without its weapon, in world units; 0 when the unit has no pixel art. */
export function personHeadHeight(typeId, id, eraIndex) {
  const kind = personKindFor(typeId, id, eraIndex);
  if (!kind) return 0;
  if (isMachineKind(kind)) return (MACHINE_HEAD[kind.slice(MACHINE.length)] ?? 60) * UNIT_PIXEL_UNITS;
  if (isMountedKind(kind)) return (typeId === 'war_elephant' || typeId === 'trebuchet' ? 68 : 54) * UNIT_PIXEL_UNITS;
  if (isBronzeVehicle(kind)) return 50 * UNIT_PIXEL_UNITS;
  if (!heads.has(kind)) {
    const rows = bareRows(kind + ':idle0:S');
    heads.set(kind, (rows.length - rows.findIndex((r) => /[^.]/.test(r))) * UNIT_PIXEL_UNITS);
  }
  return heads.get(kind);
}

/**
 * Sprite key of the frame that shows a pose chosen by unitPoseFor (or of a corpse), or null. sel.light: 'torch',
 * 'lantern' or 'lamp' (people/lights.js). Machines have their own headlights, and a wreck burns without a torch.
 */
export function personFrameKey(kind, sel, unit = null, era = 0) {
  if (!kind || unit?.id === undefined || unit.id === null) return spelledKey(kind, sel, unit, era);
  const count = clipLength(kind, sel.pose), timed = Number.isFinite(sel.phase) && sel.pose !== 'death';
  const frame = timed ? Math.min(count - 1, Math.floor(sel.phase * count)) : Math.min(count - 1, Math.max(0, sel.frame | 0));
  const light = sel.light ? LIGHTS.indexOf(sel.light) : 0, load = sel.pose === 'haul' && sel.carry ? LOADS.indexOf(sel.carry) : 0;
  if (!(count > 0 && frame >= 0 && light >= 0 && load >= 0 && sel.dir8 >= 0 && sel.dir8 < 8)) return spelledKey(kind, sel, unit, era);
  const look = lookOf(kind, unit, era);
  let keys = look.get(sel.pose);
  if (!keys) look.set(sel.pose, keys = []);
  const at = ((frame * 8 + sel.dir8) * LIGHTS.length + light) * LOADS.length + load;
  return (keys[at] ??= spelledKey(kind, sel, unit, era));
}

const LIGHTS = ['', 'torch', 'lantern', 'lamp'], LOADS = ['', 'wood', 'food', 'stone', 'ore', 'gold'];
const VEHICLE_CLIP_COUNTS = { idle: 4, walk: 8, attack: 6, death: 6 };
/** Frames of the clip a kind shows for a pose; rigs stand still in poses they lack. */
function clipLength(kind, pose) {
  const rig = isMachineKind(kind) ? MACHINE_CLIP_COUNTS : isMountedKind(kind) ? MOUNTED_CLIP_COUNTS : isBronzeVehicle(kind) ? VEHICLE_CLIP_COUNTS : null;
  return rig ? rig[pose] ?? rig.idle : PEOPLE_CLIPS[kind]?.[pose] ?? 0;
}

/**
 * Looks: all units of one kind, age and equipment share one, which holds the keys of its pictures by pose, frame and
 * facing. Each unit's look is remembered until something it wears changes, so a key is spelled out once, not per frame.
 */
const looks = new Map(), worn = new Map(), WORN_MOST = 8192;
function lookOf(kind, unit, era) {
  const eq = unit.equipment || null, was = worn.get(unit.id);
  if (was && was.kind === kind && was.era === era && was.typeId === unit.typeId && was.armed === (eq !== null) &&
    (!eq || (was.weapon === eq.weapon && was.clothes === eq.clothes && was.armor === eq.armor && was.tool === eq.tool))) return was.look;
  const name = [kind, era, unit.typeId, ...(eq ? [eq.weapon, eq.clothes, eq.armor, eq.tool] : [])].join('|');
  if (!looks.has(name)) looks.set(name, new Map());
  const look = looks.get(name);
  if (worn.size >= WORN_MOST) worn.clear(); // removed units; the living are looked up again
  worn.set(unit.id, { kind, era, typeId: unit.typeId, armed: eq !== null, weapon: eq?.weapon, clothes: eq?.clothes, armor: eq?.armor, tool: eq?.tool, look });
  return look;
}

function spelledKey(kind, sel, unit, era) {
  const key = plainFrameKey(kind, sel, unit, era);
  return key && sel.light && !isMachineKind(kind) && !(sel.pose === 'death' && isRig(kind)) ? key + '#' + sel.light : key;
}

function plainFrameKey(kind, sel, unit, era) {
  if (isMachineKind(kind)) return machineKey(unit || { typeId: kind.slice(MACHINE.length) }, sel, era);
  if (isMountedKind(kind)) return mountedKey(unit || { typeId: kind.slice(MOUNTED.length) }, sel, era);
  if (isBronzeVehicle(kind)) return vehicleKey(unit || { typeId: kind }, sel);
  const clip = sel.pose, count = PEOPLE_CLIPS[kind]?.[clip];
  if (!count) return null;
  const frame = clip === 'death' || !Number.isFinite(sel.phase)
    ? Math.min(count - 1, Math.max(0, sel.frame | 0))
    : Math.min(count - 1, Math.floor(sel.phase * count));
  const load = clip === 'haul' && LOAD[sel.carry];
  const outfit = outfitKey(kind, era, unit, clip);
  return kind + ':' + clip + frame + ':' + FACING[sel.dir8] + (load ? ':' + load : '') + (outfit ? '@' + outfit : '');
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

/** Burning lights drawn in a frame, as middles of their pixels from the ground point; crew members may each have one. */
function lampsOf(rows, groundX, groundY) {
  const lamps = [];
  rows.forEach((row, y) => {
    for (let x = row.indexOf(LAMP); x >= 0; x = row.indexOf(LAMP, x + 1)) {
      const near = lamps.find((l) => Math.abs(l.sx / l.n - x) < 6 && Math.abs(l.sy / l.n - y) < 7);
      if (near) { near.sx += x; near.sy += y; near.n++; } else lamps.push({ sx: x, sy: y, n: 1 });
    }
  });
  return lamps.map((l) => ({ x: l.sx / l.n + 0.5 - groundX, y: l.sy / l.n + 0.5 - groundY }));
}

/** A picture as one byte per pixel (art codes); its rows of characters are only spelled out for a canvas or a test. */
class PersonFrame {
  constructor({ codes, w, h, px, py, lamps }) { Object.assign(this, { codes, w, h, px, py, lamps }); }
  get rows() {
    const rows = [];
    for (let at = 0; at < this.codes.length; at += this.w) rows.push(String.fromCharCode(...this.codes.subarray(at, at + this.w)));
    return rows;
  }
}

/** Memory for unit pictures on this thread: about 7000 of them, more than a battle of 600 mixed units shows. */
export const FRAME_STORE_BYTES = 16 * 1024 * 1024;
const FRAME_OVERHEAD = 400; // the objects around the pixels, and the key
const dropListeners = new Set();
/** Told the keys of pictures that were forgotten. */
export function onFramesDropped(listener) { dropListeners.add(listener); }
const frames = createFrameStore({
  limit: FRAME_STORE_BYTES,
  sizeOf: (frame) => FRAME_OVERHEAD + (frame ? frame.codes.length : 0),
  onDrop: (keys) => { const gone = [...keys]; for (const listener of dropListeners) listener(gone); },
});
export const frameStoreStats = () => frames.stats();

/** Frame without its empty border: { codes, w, h, px, py, lamps, rows }; px, py = ground point as a share of the size. */
export function personFrame(key) {
  let frame = frames.get(key);
  if (frame === undefined) frames.add(key, frame = drawFrame(key));
  return frame;
}
/** Draw a frame without keeping it: the worker threads hand theirs over. Null for a key without a picture. */
export function drawFrame(key) {
  const rows = drawRows(key);
  if (!rows) return null;
  // Even borders, so that the half-size version keeps the same ground point.
  const fullW = rows[0].length, fullH = rows.length, used = rows.map((r) => /[^.]/.test(r));
  const top = used.indexOf(true) & ~1;
  const left = Math.min(...rows.map((r) => { const i = r.search(/[^.]/); return i < 0 ? fullW : i; })) & ~1;
  const right = Math.max(...rows.map((r) => r.replace(/\.+$/, '').length));
  const w = (right - left + 1) & ~1, h = (fullH - top + 1) & ~1;
  const codes = artCodes(rows.slice(top).map((r) => r.slice(left, left + w)), w);
  if (!codes) throw new Error('art characters outside ASCII in ' + key);
  return new PersonFrame({
    codes, w, h, px: (fullW / 2 - left) / w, py: (fullH - 1 - top) / h,
    lamps: key.includes('#') ? lampsOf(rows, fullW / 2, fullH - 1) : NO_LAMPS,
  });
}
const NO_LAMPS = Object.freeze([]);

/** A frame drawn by a worker (pictureWorkers.js). */
export function acceptFrame(key, frame) {
  if (!frames.has(key)) frames.add(key, new PersonFrame(frame));
}
/** Whether a picture is ready to be shown; asking counts as a use. */
export const hasFrame = (key) => frames.get(key) !== undefined;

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

const palettes = new Map(); // palette object -> team colour (null: marks for any team) -> packed colours
/** Art characters of a team's base, shade and light, in the order of the team table (gpu2d/worldInstancer.js). */
const TEAM_TONES = ['T', 't', 'u'];
/** The frame as art codes and team palette for the GPU painter, or null when it needs a canvas. */
function frameArt(key, frame, team) {
  const own = paletteFor(key);
  if (!palettes.has(own)) palettes.set(own, new Map());
  const byTeam = palettes.get(own);
  if (!byTeam.has(team)) {
    const ramp = team === null ? {} : teamRamp(team);
    // A team colour the owner repainted in Pixel Studio is no longer a team colour.
    const packed = artPalette((ch) => { const c = paletteColour(ch, key); return c && ramp[ch] ? ramp[ch] : c; });
    if (packed && team === null) TEAM_TONES.forEach((ch, tone) => { if (packed[ch.charCodeAt(0)]) packed[ch.charCodeAt(0)] = teamMark(tone); });
    byTeam.set(team, packed);
  }
  const palette = byTeam.get(team);
  return palette ? { codes: frame.codes, palette, w: frame.w, h: frame.h } : null;
}

// Canvas fallback and portrait cards use exactly the same pixels and faction colours as WebGPU.
// Bound the extra canvases even if many outfits and teams have appeared in a long campaign.
const painted = new Map();
export function personCanvas(key, team) {
  const cacheKey = key + ':' + team;
  if (painted.has(cacheKey)) return painted.get(cacheKey);
  const frame = personFrame(key);
  const image = frame && paintFrame(key, frame, team);
  if (!image) return null;
  const art = { image, w: frame.w, h: frame.h, px: frame.px, py: frame.py };
  if (painted.size >= 256) painted.delete(painted.keys().next().value);
  painted.set(cacheKey, art);
  return art;
}

export function drawPersonCanvas(ctx, key, team, sx, sy, zoom, dir8, alpha = 1) {
  const art = personCanvas(key, team);
  if (!art) return false;
  const k = UNIT_PIXEL_UNITS * zoom;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(personFlip(dir8) ? -k : k, k);
  ctx.globalAlpha *= alpha;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(art.image, -art.px * art.w, -art.py * art.h);
  ctx.restore();
  return true;
}

const teamTones = (team) => { const ramp = teamRamp(team); return TEAM_TONES.map((ch) => ramp[ch]); };

/**
 * Atlas slot of a person's frame with its size in world units: { slot, w, h, px, py, fine, team }, or null. All teams
 * share one picture; push it with opts.team, or it shows grey where the team colour belongs. team 0: own colours.
 */
export function personSlot(gi, key, team) {
  const frame = personFrame(key);
  if (!frame) return null;
  const w = frame.w * UNIT_PIXEL_UNITS, h = frame.h * UNIT_PIXEL_UNITS;
  let fine = gi.fineScale > 1, number = fine && gi.teamNumber ? gi.teamNumber(team, teamTones(team)) : 0, source;
  const make = () => {
    const art = frameArt(key, frame, number ? null : team);
    if (art) return fine ? { source: art, w: frame.w, h: frame.h } : smallPicture(art);
    source ??= paintFrame(key, frame, team);
    if (!source) return null;
    return fine ? { source, w: frame.w, h: frame.h } : pixelImage(source, w, h, { outline: true });
  };
  let slot = fine && gi.getSlot('pu:' + key + (number ? '' : ':' + team), make);
  // A full atlas cannot evict pages already drawn this frame. Try the same pose at
  // ordinary pixel density before falling back to an unrelated legacy sheet.
  // Half-size pixels mix team and other colours, so these small pictures are made for each team.
  if (!slot) {
    fine = false;
    number = 0;
    slot = gi.getSlot('pu2:' + key + ':' + team, make);
  }
  return slot && { slot, w, h, px: frame.px, py: frame.py, fine, team: number };
}
function smallPicture(art) {
  const small = halfArt(art);
  return { source: small, w: small.w, h: small.h };
}

/** A person faces east when the drawn western facing is mirrored. */
export const personFlip = (dir8) => dir8 >= 1 && dir8 <= 3;
