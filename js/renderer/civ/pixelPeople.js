/**
 * Native pixel-art people on the map: turns unit pose keys into GPU atlas slots at half art-pixel scale (UNIT_PIXEL_UNITS).
 * Where the screen cannot show half pixels (gi.fineScale === 1), figures are reduced to ordinary art pixels.
 *
 * Unit picture pipeline: unit state -> clip/pose (civUnitSprites.js) -> layered body, clothes, and gear (people/people.js
 * + people/equipment.js) -> palette-coded rows drawn in background workers (pictureWorkers.js, up to 2 threads; 16 MB
 * FRAME_STORE_BYTES cap) -> GPU SpritePainter uploads to ShelfAtlas slot -> WorldInstancer quad (team colours marked by
 * alpha 254/253/252 via teamMark and tinted per instance in the shader). Offscreen units are culled in civWorldLayer.js.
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
import { cachedGetSlot, paletteColour, paletteFor, drawRows, halfArt, pixelImage, snapColour } from './pixelSprites.js';

/** World units per pixel of a person: two pixels for every art pixel. */
export const UNIT_PIXEL_UNITS = ART_PIXEL_UNITS / 2;

/** Pixel Studio can still address every authored view. Gameplay mirrors one three-quarter view, like wildlife. */
const FOOT_VIEW = 'SW';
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
    const rows = bareRows(kind + ':idle0:' + FOOT_VIEW);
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
  // Only mounted, vehicle and machine rigs need separate cache entries for different views.
  const picture = PEOPLE_CLIPS[kind] ? frame : frame * 5 + Math.min(sel.dir8, 8 - sel.dir8);
  const at = (picture * LIGHTS.length + light) * LOADS.length + load;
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
 * Looks: all units of one kind, age and equipment share one, holding keys by pose, frame and (for rigs) view.
 * Each unit's look is remembered until something it wears changes, so a key is spelled out once, not per frame.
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

/** Uncached key for inspecting the original directional art, including outfit and light variants. */
export function personArtKey(kind, sel, unit = null, era = 0) {
  return spelledKey(kind, sel, unit, era, FACING[sel.dir8]);
}

function spelledKey(kind, sel, unit, era, view = FOOT_VIEW) {
  const key = plainFrameKey(kind, sel, unit, era, view);
  return key && sel.light && !isMachineKind(kind) && !(sel.pose === 'death' && isRig(kind)) ? key + '#' + sel.light : key;
}

function plainFrameKey(kind, sel, unit, era, view) {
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
  return kind + ':' + clip + frame + ':' + view + (load ? ':' + load : '') + (outfit ? '@' + outfit : '');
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
  get bytes() { return 400 + this.codes.length; }
  get rows() {
    const rows = [];
    for (let at = 0; at < this.codes.length; at += this.w) rows.push(String.fromCharCode(...this.codes.subarray(at, at + this.w)));
    return rows;
  }
}

/** A frame stored with only the colours it uses, packed at 4, 5 or 6 bits per pixel. */
class PackedFrame {
  constructor({ w, h, px, py, lamps, palette, packed, bits, count }) {
    Object.assign(this, { w, h, px, py, lamps, palette, packed, bits, count });
  }
  get bytes() { return 400 + this.packed.length + this.palette.length; }
  get codes() {
    const out = new Uint8Array(this.count), mask = (1 << this.bits) - 1;
    let acc = 0, bits = 0, at = 0;
    for (let i = 0; i < this.count; i++) {
      while (bits < this.bits) { acc |= (this.packed[at++] ?? 0) << bits; bits += 8; }
      out[i] = this.palette[acc & mask];
      acc >>>= this.bits; bits -= this.bits;
    }
    return out;
  }
  get rows() {
    const codes = this.codes, rows = [];
    for (let at = 0; at < codes.length; at += this.w) rows.push(String.fromCharCode(...codes.subarray(at, at + this.w)));
    return rows;
  }
}

/** Store a frame with the colours it actually uses. Frames with over 63 colours stay as they are. */
function packFrame(frame) {
  if (!frame || frame.packed) return frame;
  const codes = frame.codes, index = new Map();
  for (let i = 0; i < codes.length; i++) { const c = codes[i]; if (c !== 46 && !index.has(c)) index.set(c, index.size + 1); }
  const palette = new Uint8Array(index.size + 1);
  palette[0] = 46;
  for (const [c, at] of index) palette[at] = c;
  if (palette.length > 64) return frame;
  const bits = palette.length <= 16 ? 4 : palette.length <= 32 ? 5 : 6;
  const packed = new Uint8Array(Math.ceil(codes.length * bits / 8));
  let acc = 0, n = 0, at = 0;
  for (let i = 0; i < codes.length; i++) {
    acc |= (codes[i] === 46 ? 0 : index.get(codes[i])) << n;
    n += bits;
    while (n >= 8) { packed[at++] = acc & 255; acc >>>= 8; n -= 8; }
  }
  if (n > 0) packed[at] = acc & 255;
  return new PackedFrame({ w: frame.w, h: frame.h, px: frame.px, py: frame.py, lamps: frame.lamps, palette, packed, bits, count: codes.length });
}

/** Memory for unit pictures on this thread: about 7000 of them, more than a battle of 600 mixed units shows. */
export const FRAME_STORE_BYTES = 16 * 1024 * 1024;
const FRAME_OVERHEAD = 400; // the objects around the pixels, and the key
const dropListeners = new Set();
/** Told the keys of pictures that were forgotten. */
export function onFramesDropped(listener) { dropListeners.add(listener); }
// A layered picture is drawn from a body picture and an overlay. Pictures that keep parts share keys here.
const layerDeps = new Map(), layerInfo = new Map();
const addLayerDep = (part, full) => { let set = layerDeps.get(part); if (!set) layerDeps.set(part, set = new Set()); set.add(full); };
const frames = createFrameStore({
  limit: FRAME_STORE_BYTES,
  sizeOf: (frame) => (frame ? frame.bytes : FRAME_OVERHEAD),
  onDrop: (keys) => {
    const gone = new Set();
    for (const key of keys) { const deps = layerDeps.get(key); if (deps) for (const full of deps) gone.add(full); else gone.add(key); }
    const list = [...gone];
    for (const listener of dropListeners) listener(list);
  },
});
export const frameStoreStats = () => frames.stats();

/** Frame without its empty border: { codes, w, h, px, py, lamps, rows }; px, py = ground point as a share of the size. */
export function personFrame(key) {
  let frame = frames.get(key);
  if (frame === undefined) frames.add(key, frame = drawFrame(key));
  return frame;
}

const cacheFrame = (key) => {
  let frame = frames.get(key);
  if (frame === undefined) { const raw = drawFrame(key); frames.add(key, frame = raw ? packFrame(raw) : raw); }
  return frame;
};

/**
 * Outfit pictures whose clothes (the third part of an outfit key: age-gear-vest) only change part of the figure are
 * kept as shared body pictures plus overlays of the pixels that change. Overlay keys depend on the overlay pixels, so
 * every weapon and pose that shows the same garment shares one overlay. Returns the outfit without its vest, or null.
 */
function withoutVest(key) {
  const hash = key.indexOf('#');
  const figure = hash < 0 ? key : key.slice(0, hash), light = hash < 0 ? '' : key.slice(hash);
  const at = figure.indexOf('@');
  if (at < 0) return null;
  const parts = figure.slice(at + 1).split('-');
  if (parts.length !== 3 || !parts[2]) return null;
  parts[2] = '';
  return figure.slice(0, at + 1) + parts.join('-') + light;
}

/** Pixels of `full` that differ from `base`, as a trimmed overlay frame; null when `full` is just `base`. */
function splitDifference(base, full) {
  const bx = Math.round(base.px * base.w), by = Math.round(base.py * base.h);
  const fx = Math.round(full.px * full.w), fy = Math.round(full.py * full.h);
  const bcodes = base.codes, fcodes = full.codes;
  const at = (codes, f, ox, oy, gx, gy) => {
    const x = gx + ox, y = gy + oy;
    return x < 0 || y < 0 || x >= f.w || y >= f.h ? 46 : codes[y * f.w + x];
  };
  const gx0 = Math.min(-bx, -fx), gx1 = Math.max(base.w - 1 - bx, full.w - 1 - fx);
  const gy0 = Math.min(-by, -fy), gy1 = Math.max(base.h - 1 - by, full.h - 1 - fy);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const changed = [];
  for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
    const bc = at(bcodes, base, bx, by, gx, gy), fc = at(fcodes, full, fx, fy, gx, gy);
    if (bc !== 46 && fc === 46) return { erase: true };
    if (fc !== 46 && fc !== bc) {
      changed.push(gx, gy, fc);
      if (gx < x0) x0 = gx; if (gx > x1) x1 = gx;
      if (gy < y0) y0 = gy; if (gy > y1) y1 = gy;
    }
  }
  if (!changed.length) return { frame: null };
  const w = x1 - x0 + 1, h = y1 - y0 + 1, codes = new Uint8Array(w * h).fill(46);
  for (let i = 0; i < changed.length; i += 3) codes[(changed[i + 1] - y0) * w + (changed[i] - x0)] = changed[i + 2];
  return { frame: new PersonFrame({ codes, w, h, px: -x0 / w, py: -y0 / h, lamps: NO_LAMPS }) };
}

function overlayKeyOf(kind, frame) {
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
  const mix = (n) => { h1 = Math.imul(h1 ^ n, 0x01000193); h2 = Math.imul(h2 ^ (n + 0x9e37), 0x85ebca6b); };
  mix(frame.w); mix(frame.h); mix(-Math.round(frame.px * frame.w)); mix(-Math.round(frame.py * frame.h));
  for (let i = 0; i < frame.codes.length; i++) mix(frame.codes[i]);
  return kind + ':ov' + (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

function layersOf(key) {
  if (!key.includes('@')) return null;
  let info = layerInfo.get(key);
  const ready = info && (info.single ? frames.has(info.base) : frames.has(info.base) && (!info.weapon || frames.has(info.weapon)) && (!info.overlay || frames.has(info.overlay)));
  if (ready) {
    frames.get(info.base);
    if (info.weapon) frames.get(info.weapon);
    if (info.overlay) frames.get(info.overlay);
    return info;
  }
  return buildLayers(key);
}

function buildLayers(key) {
  let full;
  try { full = drawFrame(key); } catch { full = null; }
  if (!full) {
    if (!frames.has(key)) frames.add(key, null);
    const info = { base: key, overlay: null, single: true, lamps: null };
    layerInfo.set(key, info);
    return info;
  }
  storeSplit(key, full);
  const info = layerInfo.get(key);
  frames.get(info.base);
  if (info.weapon) frames.get(info.weapon);
  if (info.overlay) frames.get(info.overlay);
  return info;
}

function storeSplit(key, full) {
  const baseKey = withoutVest(key), kind = key.split(':')[0];
  const box = { w: full.w, h: full.h, px: full.px, py: full.py };
  if (!baseKey) {
    // An outfit with no clothing layer is the same shared body picture the clothed looks use.
    if (!frames.has(key)) frames.add(key, packFrame(full));
    addLayerDep(key, key);
    layerInfo.set(key, { base: key, weapon: null, overlay: null, single: false, lamps: full.lamps, box });
    return true;
  }
  const fallback = () => {
    if (!frames.has(key)) frames.add(key, full);
    layerInfo.set(key, { base: key, weapon: null, overlay: null, single: true, lamps: full.lamps, box });
    return true;
  };
  // A = body + weapon/tool (no clothes); V = clothes/armour/helmet/shield changes on top of A.
  const base = cacheFrame(baseKey);
  if (!base) return fallback();
  const clothes = splitDifference(base, full);
  if (clothes.erase) return fallback();
  addLayerDep(baseKey, key);
  if (!clothes.frame) {
    layerInfo.set(key, { base: baseKey, weapon: null, overlay: null, single: false, lamps: full.lamps, box });
    return true;
  }
  const clothesKey = overlayKeyOf(kind, clothes.frame);
  if (!frames.has(clothesKey)) frames.add(clothesKey, packFrame(clothes.frame));
  addLayerDep(clothesKey, key);
  layerInfo.set(key, { base: baseKey, weapon: null, overlay: clothesKey, single: false, lamps: full.lamps, box });
  return true;
}

function composeFrames(list, box = null) {
  if (!list.length) return null;
  if (list.length === 1 && !box) return list[0];
  const fx = box ? Math.round(box.px * box.w) : 0, fy = box ? Math.round(box.py * box.h) : 0;
  let x0 = box ? -fx : Infinity, y0 = box ? -fy : Infinity, x1 = box ? box.w - 1 - fx : -Infinity, y1 = box ? box.h - 1 - fy : -Infinity;
  const placed = [];
  for (const frame of list) {
    const gx = Math.round(frame.px * frame.w), gy = Math.round(frame.py * frame.h);
    if (!box) {
      if (-gx < x0) x0 = -gx; if (-gy < y0) y0 = -gy;
      if (frame.w - 1 - gx > x1) x1 = frame.w - 1 - gx;
      if (frame.h - 1 - gy > y1) y1 = frame.h - 1 - gy;
    }
    placed.push({ frame, gx, gy });
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, codes = new Uint8Array(w * h).fill(46);
  for (const { frame, gx, gy } of placed) {
    const source = frame.codes;
    for (let y = 0; y < frame.h; y++) for (let x = 0; x < frame.w; x++) {
      const c = source[y * frame.w + x];
      if (c === 46) continue;
      const tx = x - gx - x0, ty = y - gy - y0;
      if (tx >= 0 && ty >= 0 && tx < w && ty < h) codes[ty * w + tx] = c;
    }
  }
  return new PersonFrame({ codes, w, h, px: -x0 / w, py: -y0 / h, lamps: NO_LAMPS });
}

/** The pictures a unit picture is drawn from: [{ key, frame }] (one for pictures that are not layered). */
export function personPictureParts(key) {
  const info = layersOf(key);
  if (!info) {
    const frame = personFrame(key);
    return frame ? [{ key, frame }] : null;
  }
  const base = frames.get(info.base);
  if (!base) return null;
  const parts = [{ key: info.base, frame: base }];
  for (const partKey of [info.weapon, info.overlay]) {
    if (!partKey) continue;
    const frame = frames.get(partKey);
    if (!frame) return null;
    parts.push({ key: partKey, frame });
  }
  parts.box = info.box || null;
  return parts;
}

/** Frame parts to have ready before a unit shows its pose. */
export function preparePerson(key) {
  const info = layersOf(key);
  if (!info) return personFrame(key);
  if (info.single) return frames.get(info.base);
  frames.get(info.base);
  if (info.weapon) frames.get(info.weapon);
  if (info.overlay) frames.get(info.overlay);
  return info;
}

/** Lamp positions of a unit picture, including pictures that were split into layers. */
export function personLamps(key) {
  const info = layerInfo.get(key) ?? (key.includes('@') ? layersOf(key) : null);
  if (info) return info.lamps ?? null;
  return personFrame(key)?.lamps ?? null;
}
/** Draw a frame without keeping it: the worker threads hand theirs over. Null for a key without a picture. */
function frameOfRows(rows, key) {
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
export function drawFrame(key) {
  return frameOfRows(drawRows(key), key);
}
const NO_LAMPS = Object.freeze([]);

/** A frame drawn by a worker (pictureWorkers.js). */
export function acceptFrame(key, frame) {
  if (!frame) { if (!frames.has(key)) frames.add(key, null); return; }
  const picture = frame instanceof PersonFrame ? frame : new PersonFrame(frame);
  if (key.includes('@') && storeSplit(key, picture)) return;
  if (!frames.has(key)) frames.add(key, picture);
}
/** Whether a picture is ready to be shown; asking counts as a use. */
export function hasFrame(key) {
  const info = layerInfo.get(key);
  if (info) return info.single ? frames.has(info.base) : frames.has(info.base) && (!info.weapon || frames.has(info.weapon)) && (!info.overlay || frames.has(info.overlay));
  return frames.has(key);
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

// Portrait cards and UI previews use exactly the same pixels and faction colours as WebGPU.
// Bound the extra canvases even if many outfits and teams have appeared in a long campaign.
const painted = new Map();
export function personCanvas(key, team) {
  const cacheKey = key + ':' + team;
  if (painted.has(cacheKey)) return painted.get(cacheKey);
  let frame;
  const info = layersOf(key);
  if (info) {
    const list = [];
    for (const partKey of [info.base, info.weapon, info.overlay]) {
      if (!partKey) continue;
      const part = frames.get(partKey);
      if (!part) return null;
      list.push(part);
    }
    frame = composeFrames(list, info.box);
  } else frame = personFrame(key);
  const image = frame && paintFrame(key, frame, team);
  if (!image) return null;
  const art = { image, w: frame.w, h: frame.h, px: frame.px, py: frame.py };
  if (painted.size >= 256) painted.delete(painted.keys().next().value);
  painted.set(cacheKey, art);
  return art;
}

export function drawPersonCanvas(ctx, key, team, sx, sy, zoom, flip, alpha = 1) {
  const art = personCanvas(key, team);
  if (!art) return false;
  const k = UNIT_PIXEL_UNITS * zoom;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(flip ? -k : k, k);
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
function partSlot(gi, key, frame, team, wantFine) {
  if (!frame) return null;
  const w = frame.w * UNIT_PIXEL_UNITS, h = frame.h * UNIT_PIXEL_UNITS;
  let fine = wantFine && gi.fineScale > 1, number = fine && gi.teamNumber ? gi.teamNumber(team, teamTones(team)) : 0, source;
  const make = () => {
    const art = frameArt(key, frame, number ? null : team);
    if (art) return fine ? { source: art, w: frame.w, h: frame.h } : smallPicture(art);
    source ??= paintFrame(key, frame, team);
    if (!source) return null;
    return fine ? { source, w: frame.w, h: frame.h } : pixelImage(source, w, h, { outline: true });
  };
  let slot = fine && cachedGetSlot(gi, 'pu:' + key + (number ? '' : ':' + team), make);
  // A full atlas cannot evict pages already drawn this frame. Try the same pose at
  // ordinary pixel density before falling back to an unrelated legacy sheet.
  // Half-size pixels mix team and other colours, so these small pictures are made for each team.
  if (!slot) {
    fine = false;
    number = 0;
    slot = cachedGetSlot(gi, 'pu2:' + key + ':' + team, make);
  }
  return slot && { slot, w, h, px: frame.px, py: frame.py, fine, team: number };
}

export function personSlot(gi, key, team) {
  return partSlot(gi, key, personFrame(key), team, true);
}

/**
 * Every GPU picture a unit is drawn from, in order: usually its shared body and an overlay of the pixels its
 * clothes, armour, helmet, shield or tool change. One picture for units that cannot be split.
 */
const partCaches = new WeakMap();
export function personParts(gi, key, team) {
  const atlas = gi?.atlas;
  const cacheable = atlas && typeof atlas.generation === 'number';
  const cacheKey = key + '\0' + team + '\0' + (gi.fineScale > 1 ? 1 : 0);
  let cache = null, hit = null;
  if (cacheable) {
    cache = partCaches.get(gi);
    if (!cache) partCaches.set(gi, cache = new Map());
    hit = cache.get(cacheKey);
    if (hit && hit.gen === atlas.generation && hit.parts.every((a) => a.slot.gen === atlas.generation)) return hit.parts;
    if (hit) cache.delete(cacheKey);
  }
  const parts = personPictureParts(key);
  if (!parts) return null;
  let out = parts.map((p) => partSlot(gi, p.key, p.frame, team, true));
  if (out.some((a) => !a)) return null;
  if (out.length > 1 && out.some((a) => !a.fine) && out.some((a) => a.fine)) {
    out = parts.map((p) => partSlot(gi, p.key, p.frame, team, false));
    if (out.some((a) => !a)) return null;
  }
  if (cache) {
    if (cache.size >= 4096) cache.delete(cache.keys().next().value);
    cache.set(cacheKey, { parts: out, gen: atlas.generation });
  }
  return out;
}
function smallPicture(art) {
  const small = halfArt(art);
  return { source: small, w: small.w, h: small.h };
}

/** On vertical paths a foot unit keeps its last horizontal facing; directional rigs have actual N/S views. */
export function personFlip(dir8, kind = null, screenFacing = 0) {
  if ((dir8 === 0 || dir8 === 4) && screenFacing === 1 && PEOPLE_CLIPS[kind]) return true;
  return dir8 >= 1 && dir8 <= 3;
}
