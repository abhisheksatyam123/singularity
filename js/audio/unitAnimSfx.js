/**
 * Complete unit- and animation-specific sound engine (real .ogg recordings + bespoke Web Audio synthesis).
 *
 * Covers all 65 campaign units in CIV_UNIT_BY_ID (people, mounted cavalry, carts, siege, ships, vehicles, aircraft,
 * mechs) across every animation pose and gesture (idle, walk, haul, attack, chop, mine, build, forage, gather, farm,
 * heal, convert, hit, death, rally, command, ground_slam, recover).
 *
 * Render-only: never writes simulation state and never imports UI, renderer, or worker code.
 * Reuses the shared AudioContext / master gain / limiter from sfx.js so mute and volume apply automatically.
 *
 * Frame-lock & anti-spam guarantees:
 *  - paused / muted / suspended / no-context -> false, zero nodes created, zero cooldowns consumed;
 *  - off-screen (computeSpatial inaudible) -> false, zero nodes, zero cooldowns consumed;
 *  - stride/work/attack cues fire on their contact/release frame rather than every rendered frame;
 *  - pose-entry cues (hit, death, rally, command, ground_slam, recover) fire once per transition;
 *  - global cooldown, per-pose category cooldown, per-unit cooldown, and bounded tracking maps.
 */
import { getAudioContext, getMasterGain, isMuted } from './sfx.js';
import { computeSpatial, getAudioCamera } from './spatial.js';
import { playSoundGroup } from './soundEngine.js';

/** Global minimum gap between any two unit animation sounds, ms. */
export const UNIT_ANIM_GLOBAL_COOLDOWN_MS = 140;

/** Minimum gap between two cues of the same pose category across all units, ms. */
export const UNIT_ANIM_CATEGORY_COOLDOWN_MS = Object.freeze({
  attack: 160,
  walk: 260,
  haul: 320,
  chop: 280,
  mine: 280,
  build: 280,
  forage: 340,
  gather: 340,
  farm: 360,
  heal: 650,
  convert: 900,
  hit: 240,
  death: 260,
  rally: 1200,
  command: 1400,
  ground_slam: 800,
  recover: 1200,
  idle: 4500,
});

/** Per-unit cooldowns by canonical pose, ms. */
export const UNIT_ANIM_COOLDOWNS_MS = Object.freeze({
  attack: 380,
  walk: 520,
  haul: 580,
  chop: 680,
  mine: 700,
  build: 680,
  forage: 800,
  gather: 800,
  farm: 720,
  heal: 1800,
  convert: 2400,
  hit: 480,
  death: 5000,
  rally: 3500,
  command: 4000,
  ground_slam: 1800,
  recover: 2600,
  idle: 13000,
});

/** Action/state aliases mapped onto canonical animation poses. */
const POSE_ALIASES = Object.freeze({
  move: 'walk',
  attack_move: 'walk',
  flee: 'walk',
  patrol: 'walk',
  charge: 'walk',
  enlist: 'walk',
  equip: 'walk',
  tame: 'walk',
  dead: 'death',
});

/**
 * Per-unit acoustic DNA for all 65 CIV_UNIT_BY_ID units.
 * move: locomotion foley type; atk: attack foley type; vocal: voice pitch factor;
 * body: 'flesh' | 'armor' | 'wood' | 'heavy_wood' | 'metal' | 'ship' | 'air' | 'mech';
 * pitch: playback rate tweak for real .ogg samples; atkFrame: contact/release frame (0..5);
 * sampleAtk: optional SoundGroup id from soundGroups.js for attack; sampleIdle: optional ambient vocal/foley group.
 */
export const UNIT_SOUND_PROFILES = Object.freeze({
  // --- Stone to Iron Age civilians & leaders ---
  villager:            { move: 'foot_light',   atk: 'tool',          body: 'flesh',      vocal: 1.04, pitch: 1.04, atkFrame: 4, sampleAtk: 'club' },
  iron_smith:          { move: 'boot',         atk: 'hammer_heavy',  body: 'armor',      vocal: 0.90, pitch: 0.90, atkFrame: 4, sampleAtk: 'mine_metal' },
  scholar:             { move: 'foot_light',   atk: 'staff',         body: 'flesh',      vocal: 0.96, pitch: 1.08, atkFrame: 4, sampleAtk: null },
  monk:                { move: 'foot_light',   atk: 'chant',         body: 'flesh',      vocal: 0.88, pitch: 0.94, atkFrame: 4, sampleAtk: null },
  oldman:              { move: 'foot_shuffle', atk: 'cane',          body: 'flesh',      vocal: 0.78, pitch: 0.84, atkFrame: 4, sampleAtk: 'club' },
  shaman:              { move: 'foot_light',   atk: 'spirit_drum',   body: 'flesh',      vocal: 0.84, pitch: 0.92, atkFrame: 4, sampleAtk: null },
  chieftain:           { move: 'boot',         atk: 'war_club',      body: 'armor',      vocal: 0.82, pitch: 0.86, atkFrame: 4, sampleAtk: 'club' },
  general:             { move: 'hoof_armored', atk: 'saber',         body: 'armor',      vocal: 0.86, pitch: 0.92, atkFrame: 4, sampleAtk: 'melee' },
  spy:                 { move: 'foot_stealth', atk: 'dagger',        body: 'flesh',      vocal: 1.12, pitch: 1.16, atkFrame: 4, sampleAtk: 'melee' },
  bullock_cart:        { move: 'wheel_wood',   atk: 'horn_ox',       body: 'wood',       vocal: 0.72, pitch: 0.82, atkFrame: 4, sampleAtk: null },
  trade_cart:          { move: 'wheel_wood',   atk: 'whip',          body: 'wood',       vocal: 0.95, pitch: 0.95, atkFrame: 4, sampleAtk: null },
  supply_wagon:        { move: 'wheel_heavy',  atk: 'horn_low',      body: 'heavy_wood', vocal: 0.82, pitch: 0.88, atkFrame: 4, sampleAtk: null },
  merchant_truck:      { move: 'tire',         atk: 'horn_truck',    body: 'metal',      vocal: 0.76, pitch: 0.90, atkFrame: 3, sampleAtk: null },

  // --- Infantry ---
  clubman:             { move: 'foot',         atk: 'club',          body: 'flesh',      vocal: 0.96, pitch: 1.00, atkFrame: 4, sampleAtk: 'club' },
  spearman:            { move: 'foot',         atk: 'spear',         body: 'flesh',      vocal: 0.98, pitch: 1.00, atkFrame: 4, sampleAtk: 'spear' },
  pikeman:             { move: 'boot',         atk: 'pike',          body: 'armor',      vocal: 0.92, pitch: 0.93, atkFrame: 4, sampleAtk: 'spear' },
  champion:            { move: 'boot_heavy',   atk: 'greatsword',    body: 'armor',      vocal: 0.86, pitch: 0.88, atkFrame: 4, sampleAtk: 'melee' },

  // --- Ranged foot ---
  stone_age_archer:    { move: 'foot_light',   atk: 'bow_wood',      body: 'flesh',      vocal: 1.02, pitch: 0.96, atkFrame: 3, sampleAtk: 'arrow' },
  archer:              { move: 'foot_light',   atk: 'bow',           body: 'flesh',      vocal: 1.05, pitch: 1.02, atkFrame: 3, sampleAtk: 'arrow' },
  skirmisher:          { move: 'foot_light',   atk: 'javelin',       body: 'flesh',      vocal: 1.08, pitch: 1.12, atkFrame: 3, sampleAtk: 'spear' },
  crossbowman:         { move: 'boot',         atk: 'crossbow',      body: 'armor',      vocal: 0.94, pitch: 0.86, atkFrame: 3, sampleAtk: 'arrow' },
  hand_cannoneer:      { move: 'boot',         atk: 'hand_cannon',   body: 'armor',      vocal: 0.90, pitch: 1.14, atkFrame: 3, sampleAtk: 'cannon' },
  musketeer:           { move: 'boot',         atk: 'musket',        body: 'flesh',      vocal: 0.94, pitch: 1.24, atkFrame: 3, sampleAtk: 'cannon' },
  grenadier:           { move: 'boot_heavy',   atk: 'grenade',       body: 'armor',      vocal: 0.88, pitch: 0.92, atkFrame: 3, sampleAtk: 'cannon' },
  rifleman:            { move: 'boot',         atk: 'rifle',         body: 'flesh',      vocal: 0.96, pitch: 1.38, atkFrame: 3, sampleAtk: null },
  sniper:              { move: 'foot_stealth', atk: 'sniper',        body: 'flesh',      vocal: 0.92, pitch: 1.18, atkFrame: 3, sampleAtk: null },
  machine_gunner:      { move: 'boot_heavy',   atk: 'mg',            body: 'armor',      vocal: 0.88, pitch: 1.45, atkFrame: 3, sampleAtk: null },
  anti_tank_squad:     { move: 'boot_heavy',   atk: 'rpg',           body: 'armor',      vocal: 0.85, pitch: 0.84, atkFrame: 3, sampleAtk: 'cannon' },
  commando:            { move: 'foot_stealth', atk: 'silenced',      body: 'flesh',      vocal: 0.98, pitch: 1.30, atkFrame: 3, sampleAtk: null },
  flamethrower:        { move: 'boot_heavy',   atk: 'flamethrower',  body: 'armor',      vocal: 0.84, pitch: 0.95, atkFrame: 3, sampleAtk: null },
  rail_sniper:         { move: 'boot',         atk: 'railgun',       body: 'armor',      vocal: 0.90, pitch: 1.10, atkFrame: 3, sampleAtk: null },

  // --- Cavalry & mounted ---
  war_chariot:         { move: 'wheel_chariot',atk: 'chariot_bow',   body: 'wood',       vocal: 0.94, pitch: 1.00, atkFrame: 3, sampleAtk: 'arrow' },
  cavalry:             { move: 'hoof',         atk: 'saber',         body: 'flesh',      vocal: 0.95, pitch: 1.02, atkFrame: 4, sampleAtk: 'melee' },
  horse_archer:        { move: 'hoof',         atk: 'bow',           body: 'flesh',      vocal: 1.02, pitch: 1.06, atkFrame: 3, sampleAtk: 'arrow' },
  knight:              { move: 'hoof_armored', atk: 'lance',         body: 'armor',      vocal: 0.84, pitch: 0.90, atkFrame: 4, sampleAtk: 'spear' },
  hussar:              { move: 'hoof_fast',    atk: 'saber_fast',    body: 'flesh',      vocal: 1.00, pitch: 1.08, atkFrame: 4, sampleAtk: 'melee' },
  paladin:             { move: 'hoof_armored', atk: 'holy_blade',    body: 'armor',      vocal: 0.82, pitch: 0.86, atkFrame: 4, sampleAtk: 'melee' },
  dragoon:             { move: 'hoof',         atk: 'carbine',       body: 'flesh',      vocal: 0.94, pitch: 1.28, atkFrame: 3, sampleAtk: null },
  mounted_rifleman:    { move: 'hoof_fast',    atk: 'rifle',         body: 'flesh',      vocal: 0.96, pitch: 1.36, atkFrame: 3, sampleAtk: null },
  camel_rider:         { move: 'camel',        atk: 'scimitar',      body: 'flesh',      vocal: 0.92, pitch: 0.96, atkFrame: 4, sampleAtk: 'melee' },
  camel_archer:        { move: 'camel',        atk: 'bow_recurve',   body: 'flesh',      vocal: 0.96, pitch: 1.00, atkFrame: 3, sampleAtk: 'arrow' },
  war_elephant:        { move: 'elephant',     atk: 'tusk_charge',   body: 'flesh',      vocal: 0.65, pitch: 0.86, atkFrame: 4, sampleAtk: 'elephant_trumpet' },
  hover_cavalry:       { move: 'hover',        atk: 'pulse_lance',   body: 'mech',       vocal: 1.06, pitch: 1.18, atkFrame: 3, sampleAtk: null },

  // --- Siege ---
  battering_ram:       { move: 'wheel_heavy',  atk: 'ram',           body: 'heavy_wood', vocal: 0.70, pitch: 0.78, atkFrame: 4, sampleAtk: 'club' },
  mangonel:            { move: 'wheel_heavy',  atk: 'mangonel',      body: 'heavy_wood', vocal: 0.74, pitch: 0.82, atkFrame: 3, sampleAtk: 'club' },
  trebuchet:           { move: 'wheel_heavy',  atk: 'trebuchet',     body: 'heavy_wood', vocal: 0.68, pitch: 0.72, atkFrame: 3, sampleAtk: null },
  field_cannon:        { move: 'wheel_heavy',  atk: 'cannon',        body: 'metal',      vocal: 0.76, pitch: 0.96, atkFrame: 3, sampleAtk: 'cannon' },
  bombard_cannon:      { move: 'wheel_heavy',  atk: 'bombard',       body: 'metal',      vocal: 0.70, pitch: 0.80, atkFrame: 3, sampleAtk: 'cannon' },
  artillery:           { move: 'tread',        atk: 'artillery',     body: 'metal',      vocal: 0.66, pitch: 0.76, atkFrame: 3, sampleAtk: 'cannon' },
  aa_gun:              { move: 'tread',        atk: 'aa_gun',        body: 'metal',      vocal: 0.84, pitch: 1.22, atkFrame: 3, sampleAtk: null },

  // --- Armor & mechanised ---
  armored_car:         { move: 'tire_heavy',   atk: 'autocannon',    body: 'metal',      vocal: 0.84, pitch: 1.12, atkFrame: 3, sampleAtk: null },
  mechanized_infantry: { move: 'tread_light',  atk: 'autocannon',    body: 'metal',      vocal: 0.86, pitch: 1.18, atkFrame: 3, sampleAtk: null },
  battle_tank:         { move: 'tread',        atk: 'tank_cannon',   body: 'metal',      vocal: 0.68, pitch: 0.82, atkFrame: 3, sampleAtk: 'cannon' },
  singularity_mech:    { move: 'mech',         atk: 'mech_beam',     body: 'mech',       vocal: 0.62, pitch: 0.90, atkFrame: 3, sampleAtk: null },

  // --- Naval ---
  galley:              { move: 'oar',          atk: 'arrow_volley',  body: 'ship',       vocal: 0.88, pitch: 0.94, atkFrame: 3, sampleAtk: 'arrow' },
  fire_ship:           { move: 'oar_fast',     atk: 'fire_stream',   body: 'ship',       vocal: 0.86, pitch: 1.00, atkFrame: 3, sampleAtk: null },
  frigate:             { move: 'sail',         atk: 'broadside',     body: 'ship',       vocal: 0.78, pitch: 0.92, atkFrame: 3, sampleAtk: 'cannon' },
  cannon_galleon:      { move: 'sail_heavy',   atk: 'bombard',       body: 'ship',       vocal: 0.72, pitch: 0.82, atkFrame: 3, sampleAtk: 'cannon' },
  transport_ship:      { move: 'sail',         atk: 'horn_ship',     body: 'ship',       vocal: 0.80, pitch: 0.88, atkFrame: 4, sampleAtk: null },
  battleship:          { move: 'steam_ship',   atk: 'naval_salvo',   body: 'metal',      vocal: 0.62, pitch: 0.70, atkFrame: 3, sampleAtk: 'cannon' },
  aircraft_carrier:    { move: 'steam_ship',   atk: 'carrier_launch',body: 'metal',      vocal: 0.58, pitch: 0.74, atkFrame: 3, sampleAtk: null },

  // --- Air ---
  attack_helicopter:   { move: 'rotor',        atk: 'missile',       body: 'air',        vocal: 0.82, pitch: 1.05, atkFrame: 3, sampleAtk: null },
  fighter_jet:         { move: 'jet',          atk: 'missile_fast',  body: 'air',        vocal: 0.96, pitch: 1.25, atkFrame: 3, sampleAtk: null },
  stealth_bomber:      { move: 'jet_heavy',    atk: 'bomb_drop',     body: 'air',        vocal: 0.70, pitch: 0.78, atkFrame: 3, sampleAtk: null },
  autonomous_drone:    { move: 'drone',        atk: 'drone_pulse',   body: 'mech',       vocal: 1.22, pitch: 1.32, atkFrame: 3, sampleAtk: null },
});

/** Every canonical unit animation pose & gesture covered by this module. */
export const UNIT_SOUND_POSES = Object.freeze(Object.keys(UNIT_ANIM_COOLDOWNS_MS));

const WORK_POSES = new Set(['chop', 'mine', 'build', 'forage', 'gather', 'farm']);
const ENTRY_POSES = new Set(['hit', 'death', 'rally', 'command', 'ground_slam', 'recover', 'heal', 'convert']);
const MAX_TRACKED_UNITS = 1024;
const MAX_UNIT_FRAME_STATE = 1536;

let lastGlobalAt = -Infinity;
const lastCategoryAt = new Map();
const perUnitAt = new Map();
const unitFrameState = new Map(); // id -> { pose, frame, firedForPose }
/** @type {AudioBuffer|null} */ let noiseBuf = null; /** @type {unknown} */ let noiseCtx = null;

/** Test/pause helper: clear all cooldowns and per-unit frame history. */
export function resetUnitAnimSounds() {
  lastGlobalAt = -Infinity;
  lastCategoryAt.clear();
  perUnitAt.clear();
  unitFrameState.clear();
}

function normalizePose(raw) {
  const s = String(raw || 'idle').toLowerCase();
  const mapped = POSE_ALIASES[s] || s;
  return Object.prototype.hasOwnProperty.call(UNIT_ANIM_COOLDOWNS_MS, mapped) ? mapped : 'idle';
}

function profileFor(typeId) {
  const id = String(typeId || 'villager').toLowerCase();
  return UNIT_SOUND_PROFILES[id] || UNIT_SOUND_PROFILES.villager;
}

/**
 * Return the deterministic sound descriptor for any (typeId, pose, carry) combination without touching Web Audio.
 * Useful for auditing complete unit × animation coverage.
 */
export function describeUnitAnimSound(typeId, pose = 'idle', carry = null) {
  const id = String(typeId || 'villager').toLowerCase();
  const p = profileFor(id);
  const canon = normalizePose(pose);
  let sampleGroup = null;
  if (canon === 'attack') sampleGroup = p.sampleAtk || null;
  else if (canon === 'chop') sampleGroup = 'chop';
  else if (canon === 'mine') sampleGroup = carry === 'metal' || carry === 'iron' || carry === 'gold' ? 'mine_metal' : 'mine';
  else if (canon === 'build') sampleGroup = carry === 'stone' ? 'build_stone' : 'build';
  else if (canon === 'forage' || canon === 'gather') sampleGroup = 'forage';
  else if (canon === 'farm') sampleGroup = 'farm';
  else if (canon === 'rally') sampleGroup = 'war_cry';
  else if (canon === 'command') sampleGroup = 'horn';

  return {
    typeId: id,
    pose: canon,
    move: p.move,
    atk: p.atk,
    body: p.body,
    vocal: p.vocal,
    atkFrame: p.atkFrame,
    sampleGroup,
    samplePitch: p.pitch,
    synthId: id + ':' + canon + ':' + (canon === 'walk' || canon === 'haul' ? p.move : canon === 'attack' ? p.atk : p.body),
    cooldownMs: UNIT_ANIM_COOLDOWNS_MS[canon],
    layer: sampleGroup ? 'hybrid' : 'synth',
  };
}

function nowMs(opts) {
  return opts && Number.isFinite(opts.now) ? opts.now
    : (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
}

function getNoise(ctx) {
  if (noiseBuf && noiseCtx === ctx) return noiseBuf;
  if (typeof ctx.createBuffer !== 'function') return null;
  const sr = Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const len = Math.max(1, Math.floor(sr));
  const buf = ctx.createBuffer(1, len, sr);
  if (!buf || typeof buf.getChannelData !== 'function') return null;
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  noiseBuf = buf; noiseCtx = ctx; return buf;
}

function tone(ctx, dest, type, f0, f1, dur, vol, delay = 0, attack = 0.008) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(20, f0), t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol), t + Math.min(attack, dur * 0.45));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.04);
}

function noise(ctx, dest, dur, freq, vol, delay = 0, type = 'bandpass', q = 1.2) {
  const buf = getNoise(ctx); if (!buf) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = Math.max(60, freq); if ('Q' in f) f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.max(0.0001, vol), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(dest); src.start(t); src.stop(t + dur + 0.02);
}

function synthMove(ctx, dest, move, vocal, hauling) {
  const g = hauling ? 0.85 : 0.72;
  switch (move) {
    case 'foot_light':
    case 'foot_shuffle':
    case 'foot_stealth':
      noise(ctx, dest, move === 'foot_shuffle' ? 0.09 : 0.05, move === 'foot_stealth' ? 680 : 980, (move === 'foot_stealth' ? 0.016 : 0.026) * g, 0, 'bandpass', 1.5);
      break;
    case 'foot':
    case 'boot':
    case 'boot_heavy':
      tone(ctx, dest, 'sine', move === 'boot_heavy' ? 92 : 120, 48, 0.055, (move === 'boot_heavy' ? 0.036 : 0.024) * g);
      noise(ctx, dest, 0.06, move === 'boot_heavy' ? 620 : 880, 0.028 * g, 0, 'bandpass', 1.3);
      if (move === 'boot_heavy') noise(ctx, dest, 0.035, 2900, 0.010 * g, 0.01, 'highpass', 1.2); // armor clink
      break;
    case 'hoof':
    case 'hoof_fast':
    case 'hoof_armored':
      tone(ctx, dest, 'triangle', 220 * vocal, 95, 0.05, 0.042 * g);
      noise(ctx, dest, 0.035, 1150, 0.028 * g, 0, 'bandpass', 2.4);
      if (move === 'hoof_fast') tone(ctx, dest, 'triangle', 245 * vocal, 105, 0.045, 0.034 * g, 0.085);
      if (move === 'hoof_armored') noise(ctx, dest, 0.04, 3400, 0.014 * g, 0.015, 'bandpass', 3.0);
      break;
    case 'camel':
      tone(ctx, dest, 'sine', 130, 62, 0.08, 0.032 * g);
      noise(ctx, dest, 0.08, 520, 0.026 * g, 0, 'lowpass', 1.0);
      break;
    case 'elephant':
      tone(ctx, dest, 'sine', 74, 34, 0.16, 0.072 * g);
      noise(ctx, dest, 0.12, 240, 0.045 * g, 0, 'lowpass', 0.9);
      break;
    case 'wheel_wood':
    case 'wheel_chariot':
    case 'wheel_heavy':
      noise(ctx, dest, 0.14, move === 'wheel_heavy' ? 420 : 680, 0.034 * g, 0, 'bandpass', 1.4);
      tone(ctx, dest, 'triangle', move === 'wheel_heavy' ? 140 : 210, 120, 0.09, 0.022 * g, 0.02); // axle creak
      break;
    case 'tire':
    case 'tire_heavy':
      noise(ctx, dest, 0.16, 260, 0.032 * g, 0, 'lowpass', 1.0);
      tone(ctx, dest, 'sawtooth', move === 'tire_heavy' ? 68 : 88, move === 'tire_heavy' ? 62 : 98, 0.14, 0.024 * g);
      break;
    case 'tread':
    case 'tread_light':
      tone(ctx, dest, 'sawtooth', move === 'tread' ? 54 : 74, move === 'tread' ? 48 : 66, 0.18, 0.036 * g);
      noise(ctx, dest, 0.14, 920, 0.026 * g, 0, 'bandpass', 1.8); // track rattle
      break;
    case 'hover':
      tone(ctx, dest, 'sine', 195, 225, 0.18, 0.026 * g, 0, 0.04);
      noise(ctx, dest, 0.16, 1500, 0.016 * g, 0, 'bandpass', 2.0);
      break;
    case 'mech':
      tone(ctx, dest, 'sine', 64, 30, 0.16, 0.068 * g);
      tone(ctx, dest, 'triangle', 420, 260, 0.08, 0.024 * g, 0.02); // servo whirr
      break;
    case 'oar':
    case 'oar_fast':
      noise(ctx, dest, 0.16, 760, 0.034 * g, 0, 'bandpass', 1.1);
      tone(ctx, dest, 'sine', 240, 140, 0.07, 0.022 * g, 0.02);
      break;
    case 'sail':
    case 'sail_heavy':
      noise(ctx, dest, 0.22, 620, 0.028 * g, 0, 'bandpass', 0.9);
      tone(ctx, dest, 'triangle', 145, 110, 0.10, 0.014 * g, 0.03); // hull creak
      break;
    case 'steam_ship':
      tone(ctx, dest, 'sawtooth', 48, 44, 0.24, 0.038 * g);
      noise(ctx, dest, 0.20, 480, 0.028 * g, 0, 'lowpass', 0.9);
      break;
    case 'rotor':
      for (let i = 0; i < 3; i++) noise(ctx, dest, 0.06, 360, 0.042 * g, i * 0.065, 'lowpass', 1.2);
      break;
    case 'jet':
    case 'jet_heavy':
      noise(ctx, dest, 0.24, move === 'jet_heavy' ? 520 : 1200, 0.038 * g, 0, 'bandpass', 0.8);
      tone(ctx, dest, 'sawtooth', move === 'jet_heavy' ? 92 : 165, move === 'jet_heavy' ? 78 : 138, 0.22, 0.024 * g);
      break;
    case 'drone':
      tone(ctx, dest, 'triangle', 380, 415, 0.14, 0.022 * g, 0, 0.03);
      noise(ctx, dest, 0.12, 2200, 0.014 * g, 0, 'bandpass', 2.4);
      break;
    default:
      noise(ctx, dest, 0.06, 860, 0.024 * g, 0, 'bandpass', 1.4);
      break;
  }
}

function synthAttack(ctx, dest, atk, vocal) {
  switch (atk) {
    case 'tool':
    case 'club':
    case 'war_club':
    case 'cane':
      tone(ctx, dest, 'triangle', (atk === 'war_club' ? 140 : 185) * vocal, 65, 0.09, 0.075);
      noise(ctx, dest, 0.08, 620, 0.055, 0, 'bandpass', 1.2);
      break;
    case 'hammer_heavy':
      tone(ctx, dest, 'square', 920, 420, 0.12, 0.060);
      noise(ctx, dest, 0.10, 2400, 0.050, 0, 'highpass', 1.4);
      break;
    case 'spear':
    case 'pike':
    case 'lance':
    case 'javelin':
      noise(ctx, dest, 0.11, 1450, 0.055, 0, 'bandpass', 1.6);
      tone(ctx, dest, 'triangle', 340 * vocal, 160, 0.07, 0.048, 0.02);
      break;
    case 'sword':
    case 'saber':
    case 'saber_fast':
    case 'scimitar':
    case 'greatsword':
    case 'holy_blade':
    case 'dagger':
      noise(ctx, dest, 0.09, atk === 'dagger' ? 3200 : 2100, atk === 'dagger' ? 0.045 : 0.062, 0, 'highpass', 1.2);
      tone(ctx, dest, 'sawtooth', (atk === 'greatsword' ? 620 : atk === 'holy_blade' ? 1040 : 860) * vocal, 340, 0.10, 0.052, 0.01);
      if (atk === 'holy_blade') tone(ctx, dest, 'sine', 1320, 1760, 0.18, 0.032, 0.02);
      break;
    case 'bow':
    case 'bow_wood':
    case 'bow_recurve':
    case 'chariot_bow':
    case 'arrow_volley':
      tone(ctx, dest, 'triangle', 520 * vocal, 210, 0.09, 0.062);
      noise(ctx, dest, 0.12, 2600, 0.042, 0.02, 'bandpass', 2.0);
      if (atk === 'arrow_volley') noise(ctx, dest, 0.14, 2400, 0.042, 0.06, 'bandpass', 1.8);
      break;
    case 'crossbow':
      tone(ctx, dest, 'square', 640, 260, 0.06, 0.058);
      noise(ctx, dest, 0.09, 3100, 0.045, 0.01, 'highpass', 1.5);
      break;
    case 'hand_cannon':
    case 'musket':
    case 'carbine':
    case 'rifle':
    case 'sniper':
    case 'silenced':
      noise(ctx, dest, atk === 'silenced' ? 0.06 : atk === 'sniper' ? 0.22 : 0.14, atk === 'silenced' ? 2200 : 1200, atk === 'silenced' ? 0.042 : 0.092, 0, 'bandpass', 0.9);
      tone(ctx, dest, 'sawtooth', atk === 'sniper' ? 260 : atk === 'hand_cannon' ? 140 : 210, 48, atk === 'sniper' ? 0.18 : 0.10, atk === 'silenced' ? 0.028 : 0.072);
      break;
    case 'mg':
    case 'autocannon':
    case 'aa_gun':
      for (let i = 0; i < (atk === 'mg' ? 3 : 2); i++) {
        noise(ctx, dest, 0.05, atk === 'aa_gun' ? 980 : 1350, 0.068, i * 0.075, 'bandpass', 1.0);
        tone(ctx, dest, 'sawtooth', atk === 'aa_gun' ? 180 : 220, 62, 0.05, 0.048, i * 0.075);
      }
      break;
    case 'cannon':
    case 'bombard':
    case 'artillery':
    case 'tank_cannon':
    case 'broadside':
    case 'naval_salvo':
    case 'grenade':
    case 'rpg':
    case 'bomb_drop': {
      const heavy = atk === 'bombard' || atk === 'artillery' || atk === 'naval_salvo' || atk === 'bomb_drop';
      tone(ctx, dest, 'sawtooth', heavy ? 95 : 125, 28, heavy ? 0.38 : 0.26, heavy ? 0.115 : 0.092);
      noise(ctx, dest, heavy ? 0.34 : 0.22, heavy ? 420 : 680, heavy ? 0.098 : 0.078, 0, 'lowpass', 0.8);
      if (atk === 'rpg') noise(ctx, dest, 0.22, 1800, 0.045, 0.02, 'bandpass', 1.5); // whoosh
      if (atk === 'naval_salvo') tone(ctx, dest, 'sawtooth', 88, 26, 0.32, 0.088, 0.09);
      break;
    }
    case 'flamethrower':
    case 'fire_stream':
      noise(ctx, dest, 0.32, 560, 0.072, 0, 'lowpass', 0.9);
      noise(ctx, dest, 0.26, 1450, 0.044, 0.03, 'bandpass', 1.2);
      break;
    case 'railgun':
    case 'pulse_lance':
    case 'drone_pulse':
    case 'mech_beam':
      tone(ctx, dest, atk === 'mech_beam' ? 'sawtooth' : 'sine', atk === 'drone_pulse' ? 1650 : 1220, atk === 'mech_beam' ? 90 : 180, atk === 'mech_beam' ? 0.28 : 0.16, 0.072);
      noise(ctx, dest, 0.12, 3400, 0.048, 0, 'highpass', 1.6);
      break;
    case 'missile':
    case 'missile_fast':
      noise(ctx, dest, 0.28, 1650, 0.068, 0, 'bandpass', 1.3);
      tone(ctx, dest, 'sawtooth', 320, 740, 0.18, 0.045, 0);
      break;
    case 'ram':
      tone(ctx, dest, 'sine', 96, 32, 0.24, 0.105);
      noise(ctx, dest, 0.20, 380, 0.082, 0, 'lowpass', 0.9);
      break;
    case 'mangonel':
    case 'trebuchet':
      tone(ctx, dest, 'triangle', 160, 58, 0.18, 0.076);
      noise(ctx, dest, 0.22, 680, 0.062, 0.03, 'bandpass', 1.2);
      break;
    case 'tusk_charge':
      tone(ctx, dest, 'sawtooth', 260, 540, 0.22, 0.075);
      tone(ctx, dest, 'sine', 78, 34, 0.20, 0.088, 0.05);
      break;
    case 'chant':
    case 'staff':
      tone(ctx, dest, 'sine', 440 * vocal, 554 * vocal, 0.26, 0.045, 0, 0.04);
      tone(ctx, dest, 'sine', 660 * vocal, 660 * vocal, 0.28, 0.032, 0.06, 0.05);
      break;
    case 'spirit_drum':
      tone(ctx, dest, 'sine', 120, 62, 0.18, 0.082);
      tone(ctx, dest, 'sine', 165, 86, 0.16, 0.062, 0.14);
      break;
    case 'carrier_launch':
      noise(ctx, dest, 0.30, 1450, 0.060, 0, 'bandpass', 0.9);
      tone(ctx, dest, 'sawtooth', 140, 480, 0.26, 0.042, 0.02);
      break;
    default: // horns, whip, ox horn
      tone(ctx, dest, 'sawtooth', 220 * vocal, 280 * vocal, 0.24, 0.058, 0, 0.03);
      break;
  }
}

function synthBodyCue(ctx, dest, pose, p, carry) {
  const v = p.vocal;
  switch (pose) {
    case 'chop':
      tone(ctx, dest, 'triangle', 170, 72, 0.08, 0.068);
      noise(ctx, dest, 0.07, 920, 0.056, 0, 'bandpass', 1.4);
      break;
    case 'mine':
      if (carry === 'metal' || carry === 'iron' || carry === 'gold') {
        tone(ctx, dest, 'square', 1420, 820, 0.09, 0.050);
        noise(ctx, dest, 0.07, 3600, 0.042, 0, 'highpass', 1.6);
      } else {
        tone(ctx, dest, 'triangle', 760, 320, 0.07, 0.052);
        noise(ctx, dest, 0.08, 2200, 0.052, 0, 'bandpass', 1.8);
      }
      break;
    case 'build':
      tone(ctx, dest, 'triangle', carry === 'stone' ? 620 : 280, carry === 'stone' ? 280 : 120, 0.07, 0.060);
      noise(ctx, dest, 0.06, carry === 'stone' ? 1900 : 1100, 0.048, 0, 'bandpass', 1.6);
      break;
    case 'forage':
    case 'gather':
      noise(ctx, dest, 0.14, 2100, 0.038, 0, 'bandpass', 1.5);
      break;
    case 'farm':
      noise(ctx, dest, 0.12, 960, 0.042, 0, 'bandpass', 1.2);
      tone(ctx, dest, 'sine', 160, 90, 0.06, 0.028, 0.02);
      break;
    case 'heal':
      tone(ctx, dest, 'sine', 523 * v, 659 * v, 0.24, 0.042, 0, 0.03);
      tone(ctx, dest, 'sine', 784 * v, 1046 * v, 0.28, 0.034, 0.09, 0.04);
      break;
    case 'convert':
      tone(ctx, dest, 'triangle', 330 * v, 440 * v, 0.30, 0.048, 0, 0.04);
      tone(ctx, dest, 'sine', 495 * v, 660 * v, 0.34, 0.038, 0.10, 0.05);
      break;
    case 'hit':
      if (p.body === 'metal' || p.body === 'mech') {
        tone(ctx, dest, 'square', 980, 420, 0.09, 0.055);
        noise(ctx, dest, 0.07, 2900, 0.042, 0, 'highpass', 1.5);
      } else if (p.body === 'armor') {
        tone(ctx, dest, 'triangle', 620, 260, 0.08, 0.052);
        noise(ctx, dest, 0.07, 1750, 0.042, 0, 'bandpass', 1.6);
      } else if (p.body === 'ship' || p.body === 'wood' || p.body === 'heavy_wood') {
        tone(ctx, dest, 'triangle', 160, 72, 0.11, 0.062);
        noise(ctx, dest, 0.09, 760, 0.048, 0, 'bandpass', 1.2);
      } else {
        tone(ctx, dest, 'sawtooth', 260 * v, 145 * v, 0.10, 0.048); // grunt
        noise(ctx, dest, 0.05, 920, 0.032, 0, 'bandpass', 1.4);
      }
      break;
    case 'death':
      if (p.body === 'metal' || p.body === 'air' || p.body === 'mech') {
        tone(ctx, dest, 'sawtooth', 120, 28, 0.42, 0.095);
        noise(ctx, dest, 0.38, 520, 0.082, 0, 'lowpass', 0.8);
      } else if (p.body === 'ship') {
        tone(ctx, dest, 'sawtooth', 135, 42, 0.42, 0.078);
        noise(ctx, dest, 0.40, 820, 0.064, 0.06, 'bandpass', 0.9);
      } else if (p.body === 'wood' || p.body === 'heavy_wood') {
        tone(ctx, dest, 'triangle', 180, 58, 0.24, 0.072);
        noise(ctx, dest, 0.22, 1150, 0.064, 0.02, 'bandpass', 1.3);
      } else {
        tone(ctx, dest, 'sawtooth', 240 * v, 92 * v, 0.28, 0.056);
        noise(ctx, dest, 0.12, 420, 0.036, 0.12, 'lowpass', 1.0); // fall thud
      }
      break;
    case 'rally':
      tone(ctx, dest, 'sawtooth', 280 * v, 420 * v, 0.24, 0.060, 0, 0.03);
      tone(ctx, dest, 'triangle', 420 * v, 560 * v, 0.22, 0.045, 0.12, 0.03);
      break;
    case 'command':
      tone(ctx, dest, 'sawtooth', 220 * v, 330 * v, 0.30, 0.058, 0, 0.03);
      break;
    case 'ground_slam':
      tone(ctx, dest, 'sine', 96, 26, 0.32, 0.110);
      noise(ctx, dest, 0.24, 340, 0.088, 0, 'lowpass', 0.9);
      break;
    case 'recover':
      tone(ctx, dest, 'sine', 340 * v, 260 * v, 0.18, 0.032, 0, 0.04);
      break;
    case 'idle':
      if (p.body === 'metal' || p.body === 'air' || p.body === 'mech') {
        tone(ctx, dest, 'sine', p.body === 'mech' ? 96 : 64, p.body === 'mech' ? 104 : 60, 0.22, 0.016, 0, 0.06);
      } else if (p.body === 'ship') {
        noise(ctx, dest, 0.20, 560, 0.014, 0, 'bandpass', 0.9);
      } else {
        noise(ctx, dest, 0.12, 720, 0.012, 0, 'bandpass', 1.8); // soft breath / rustle
      }
      break;
    default:
      break;
  }
}

function spatialDest(ctx, master, sp) {
  if (!sp) return master;
  const g = ctx.createGain(); g.gain.value = sp.gain;
  try {
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner(); if (p.pan) p.pan.value = sp.pan;
      g.connect(p); p.connect(master);
      return { out: g, cleanup: () => { try { g.disconnect(); } catch {} try { p.disconnect(); } catch {} } };
    }
  } catch { /* fall back below */ }
  g.connect(master);
  return { out: g, cleanup: () => { try { g.disconnect(); } catch {} } };
}

function pruneMaps(now) {
  if (perUnitAt.size > MAX_TRACKED_UNITS) {
    for (const [id, at] of perUnitAt) if (now - at >= 15000) perUnitAt.delete(id);
    if (perUnitAt.size > MAX_TRACKED_UNITS) {
      let drop = perUnitAt.size - MAX_TRACKED_UNITS;
      for (const id of perUnitAt.keys()) { perUnitAt.delete(id); if (--drop <= 0) break; }
    }
  }
  if (unitFrameState.size > MAX_UNIT_FRAME_STATE) {
    let drop = unitFrameState.size - MAX_UNIT_FRAME_STATE;
    for (const id of unitFrameState.keys()) { unitFrameState.delete(id); if (--drop <= 0) break; }
  }
}

/** Decide whether the unit's current pose+frame is a contact/release/transition moment worth sounding. */
function isTriggerMoment(key, pose, frame, atkFrame, forceTrigger) {
  if (forceTrigger) return true;
  const prev = unitFrameState.get(key);
  const f = Number.isFinite(frame) ? frame : 0;
  unitFrameState.set(key, { pose, frame: f });

  if (!prev) {
    // First sight: only trigger instant dramatic entries (death/hit/slam), avoid burst on initial camera load.
    return pose === 'death' || pose === 'ground_slam';
  }
  if (prev.pose !== pose) {
    // Pose changed: trigger entry poses immediately; walk/work/attack wait for their contact frame.
    if (ENTRY_POSES.has(pose)) return true;
    if (pose === 'attack' && f === atkFrame) return true;
    return false;
  }
  if (prev.frame === f) return false;
  if (pose === 'walk' || pose === 'haul') return f === 2 || f === 6;
  if (pose === 'attack') return f === atkFrame || (atkFrame > 3 && f === 3 && prev.frame > f);
  if (WORK_POSES.has(pose)) return f === 2 || (prev.frame > f && f === 1);
  if (pose === 'idle') return f === 0 && prev.frame !== 0;
  return false;
}

/**
 * Play a unit's animation-locked sound cue if permitted by pause/mute/visibility/frame-lock/cooldowns.
 * Never throws. Returns true iff audio was scheduled.
 * @param {{id?:unknown, typeId?:string, pose?:string, action?:string, frame?:number, carry?:string|null, x?:number, y?:number, wx?:number, wy?:number, paused?:boolean, force?:boolean}} ev
 * @param {{now?:number, paused?:boolean, force?:boolean}} [opts]
 */
export function playUnitAnimSound(ev, opts = {}) {
  try {
    if (!ev || typeof ev !== 'object' || ev.paused === true || opts.paused === true) return false;
    if (isMuted()) return false;
    const ctx = getAudioContext(), master = getMasterGain();
    if (!ctx || !master || ctx.state !== 'running') return false;

    const pose = normalizePose(ev.pose || ev.action || 'idle');
    const typeId = String(ev.typeId || 'villager').toLowerCase();
    const prof = profileFor(typeId);
    const key = ev.id !== undefined && ev.id !== null && ev.id !== '' ? ev.id : typeId;

    // Visibility first (zero cooldown consumed when off-screen / inaudible).
    let sp = null;
    const hasPos = (Number.isFinite(ev.x) && Number.isFinite(ev.y)) || (Number.isFinite(ev.wx) && Number.isFinite(ev.wy));
    if (hasPos && getAudioCamera()) {
      sp = computeSpatial(ev);
      if (!sp.audible || !(sp.gain > 0)) return false;
    }

    const force = Boolean(ev.force || opts.force);
    if (!isTriggerMoment(key, pose, ev.frame, prof.atkFrame, force)) return false;

    const now = nowMs(opts);
    if (!force) {
      if (now - lastGlobalAt < UNIT_ANIM_GLOBAL_COOLDOWN_MS) return false;
      const lastCat = lastCategoryAt.get(pose);
      if (lastCat !== undefined && now - lastCat < UNIT_ANIM_CATEGORY_COOLDOWN_MS[pose]) return false;
      const prevUnit = perUnitAt.get(key);
      if (prevUnit !== undefined && now - prevUnit < UNIT_ANIM_COOLDOWNS_MS[pose]) return false;
    }

    const desc = describeUnitAnimSound(typeId, pose, ev.carry || null);
    if (desc.sampleGroup) {
      const sampleRes = playSoundGroup(desc.sampleGroup, {
        audioCtx: ctx,
        spatial: hasPos ? ev : null,
        now,
        pitch: desc.samplePitch,
        volume: pose === 'attack' ? 0.78 : pose === 'idle' ? 0.35 : 0.68,
        minIntervalMs: 0,
      });
      if (sampleRes.played) {
        lastGlobalAt = now;
        lastCategoryAt.set(pose, now);
        pruneMaps(now);
        perUnitAt.set(key, now);
        return true;
      }
      if (sampleRes.culled) return false;
    }

    const built = spatialDest(ctx, master, sp);
    let dest = built, cleanup = null;
    if (built && typeof built === 'object' && 'out' in built) { dest = built.out; cleanup = built.cleanup; }
    if (pose === 'walk' || pose === 'haul') synthMove(ctx, dest, prof.move, prof.vocal, pose === 'haul');
    else if (pose === 'attack') synthAttack(ctx, dest, prof.atk, prof.vocal);
    else synthBodyCue(ctx, dest, pose, prof, ev.carry || null);
    if (cleanup) setTimeout(cleanup, 1000);

    lastGlobalAt = now;
    lastCategoryAt.set(pose, now);
    pruneMaps(now);
    perUnitAt.set(key, now);
    return true;
  } catch { return false; }
}
