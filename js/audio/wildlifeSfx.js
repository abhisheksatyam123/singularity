/**
 * Complete species- and clip-specific wildlife sound engine (real recordings + bespoke Web Audio synthesis).
 *
 * Covers all 29 species in WILDLIFE_CLIPS plus 5 garden/ambient creatures (peacock, squirrel, parrot, butterfly, firefly)
 * across every animation state/clip (idle, graze, walk, run, stalk, attack, eat, sit, sleep, pet, play, alert, fly,
 * swim, jump, slither, climb, steal, death, flee, dance, call, look, chase, rest, pounce).
 *
 * Reuses the shared AudioContext / master gain / limiter from sfx.js so mute (`tt.muted`) and volume (`tt.sfxVolume`)
 * apply automatically. Vocal cues prefer genuine field recordings in assets/audio/sfx/animals/ (pitch/gain shaped per
 * species); subtle locomotion, grazing, eating, sleeping, petting, wingbeats, splashes and unrecorded species use
 * original procedural synthesis so lions never roar on a soft footstep and rabbits never sound like deer.
 *
 * Anti-spam guarantees (safe to call every frame, even while panning or paused):
 *  - paused / muted / no context / suspended context -> false, no nodes created;
 *  - off-screen (computeSpatial with no audible gain) -> false, no nodes, and NO cooldown is consumed;
 *  - global minimum gap between wildlife cues plus per-animal, per-activity cooldowns (blocked calls never extend them);
 *  - bounded cooldown map with automatic pruning.
 */
import { getAudioContext, getMasterGain, isMuted } from './sfx.js';
import { computeSpatial, getAudioCamera } from './spatial.js';
import { playSoundGroup } from './soundEngine.js';
import { animalSoundGroup } from './soundGroups.js';

/** Global minimum gap between any two wildlife sounds, ms. */
export const WILDLIFE_GLOBAL_COOLDOWN_MS = 800;

/** Per-individual cooldowns by activity, ms. */
export const WILDLIFE_COOLDOWNS_MS = Object.freeze({
  attack: 5000,
  flee: 4000,
  dance: 9000,
  call: 7000,
  death: 1500,
  alert: 4500,
  stalk: 6500,
  eat: 6500,
  graze: 8500,
  walk: 2400,
  run: 1400,
  fly: 2800,
  swim: 2400,
  jump: 2600,
  slither: 3200,
  climb: 3000,
  steal: 4500,
  play: 5500,
  pet: 4500,
  sit: 7500,
  sleep: 10000,
  idle: 12000,
});

const ALIASES = Object.freeze({
  chirp: 'call',
  roar: 'attack',
  pounce: 'attack',
  chase: 'attack',
  rest: 'sleep',
  look: 'alert',
  dance: 'dance',
});

/**
 * Per-species acoustic DNA.
 * base: fundamental Hz; hi: upper chirp/accent Hz; dur: typical cue length s; vol: base synth gain;
 * wave: primary oscillator type; noiseHz: foley filter center Hz; foot: step style; samplePitch: rate tweak for .ogg;
 * sampleVol: gain tweak for .ogg; samples: activities allowed to trigger a real .ogg recording (others stay bespoke foley).
 */
const PROFILES = Object.freeze({
  lion:      { base: 82,   hi: 155,  dur: 0.56, vol: 0.125, wave: 'sawtooth', noiseHz: 320,  foot: 'paw_heavy',  samplePitch: 1.0,  sampleVol: 0.95, samples: ['attack', 'stalk', 'sleep', 'call'] },
  lioness:   { base: 96,   hi: 180,  dur: 0.50, vol: 0.115, wave: 'sawtooth', noiseHz: 360,  foot: 'paw_heavy',  samplePitch: 1.12, sampleVol: 0.90, samples: ['attack', 'stalk', 'sleep', 'call'] },
  tiger:     { base: 92,   hi: 170,  dur: 0.54, vol: 0.125, wave: 'sawtooth', noiseHz: 340,  foot: 'paw_heavy',  samplePitch: 1.0,  sampleVol: 0.95, samples: ['attack', 'stalk', 'sleep', 'call'] },
  tigress:   { base: 106,  hi: 196,  dur: 0.48, vol: 0.112, wave: 'sawtooth', noiseHz: 390,  foot: 'paw_heavy',  samplePitch: 1.12, sampleVol: 0.88, samples: ['attack', 'stalk', 'sleep', 'call'] },
  cub:       { base: 340,  hi: 640,  dur: 0.22, vol: 0.065, wave: 'triangle', noiseHz: 1100, foot: 'paw_soft',   samplePitch: 1.55, sampleVol: 0.55, samples: ['sleep', 'play', 'pet'] },
  deer:      { base: 520,  hi: 760,  dur: 0.20, vol: 0.065, wave: 'triangle', noiseHz: 1350, foot: 'hoof_light', samplePitch: 1.0,  sampleVol: 0.80, samples: ['attack', 'alert', 'flee', 'call'] },
  fawn:      { base: 780,  hi: 1160, dur: 0.16, vol: 0.050, wave: 'sine',     noiseHz: 1650, foot: 'hoof_tiny',  samplePitch: 1.48, sampleVol: 0.58, samples: ['alert', 'flee', 'call'] },
  gazelle:   { base: 640,  hi: 920,  dur: 0.14, vol: 0.055, wave: 'triangle', noiseHz: 1550, foot: 'hoof_light', samplePitch: 1.16, sampleVol: 0.65, samples: ['alert', 'flee', 'call'] },
  boar:      { base: 145,  hi: 250,  dur: 0.24, vol: 0.095, wave: 'sawtooth', noiseHz: 540,  foot: 'trot',       samplePitch: 1.0,  sampleVol: 0.88, samples: ['attack', 'alert', 'flee', 'call'] },
  piglet:    { base: 460,  hi: 920,  dur: 0.16, vol: 0.055, wave: 'triangle', noiseHz: 1400, foot: 'hoof_tiny',  samplePitch: 1.55, sampleVol: 0.50, samples: ['flee', 'call'] },
  fox:       { base: 680,  hi: 1280, dur: 0.18, vol: 0.062, wave: 'triangle', noiseHz: 1250, foot: 'paw_soft',   samplePitch: 1.0,  sampleVol: 0.0,  samples: [] },
  bear:      { base: 78,   hi: 145,  dur: 0.44, vol: 0.118, wave: 'sawtooth', noiseHz: 290,  foot: 'stomp_soft', samplePitch: 1.0,  sampleVol: 0.0,  samples: [] },
  rabbit:    { base: 1120, hi: 1750, dur: 0.09, vol: 0.036, wave: 'sine',     noiseHz: 1950, foot: 'hop',        samplePitch: 1.0,  sampleVol: 0.0,  samples: [] },
  heron:     { base: 340,  hi: 490,  dur: 0.24, vol: 0.052, wave: 'square',   noiseHz: 1050, foot: 'wade',       samplePitch: 1.0,  sampleVol: 0.0,  samples: [] },
  duck:      { base: 560,  hi: 720,  dur: 0.15, vol: 0.052, wave: 'square',   noiseHz: 980,  foot: 'paddle',     samplePitch: 1.0,  sampleVol: 0.0,  samples: [] },
  bird:      { base: 2350, hi: 3250, dur: 0.11, vol: 0.040, wave: 'sine',     noiseHz: 2600, foot: 'wing_small', samplePitch: 1.0,  sampleVol: 0.52, samples: ['call'] },
  wolf:      { base: 320,  hi: 580,  dur: 0.34, vol: 0.090, wave: 'sawtooth', noiseHz: 850,  foot: 'paw_mid',    samplePitch: 1.0,  sampleVol: 0.85, samples: ['attack', 'stalk', 'alert', 'call'] },
  dog:       { base: 360,  hi: 660,  dur: 0.14, vol: 0.072, wave: 'sawtooth', noiseHz: 980,  foot: 'paw_mid',    samplePitch: 1.0,  sampleVol: 0.78, samples: ['attack', 'play', 'pet', 'alert', 'call'] },
  sheep:     { base: 310,  hi: 440,  dur: 0.24, vol: 0.055, wave: 'triangle', noiseHz: 920,  foot: 'hoof_light', samplePitch: 1.0,  sampleVol: 0.72, samples: ['alert', 'flee', 'call'] },
  horse:     { base: 420,  hi: 860,  dur: 0.30, vol: 0.088, wave: 'sawtooth', noiseHz: 740,  foot: 'hoof_heavy', samplePitch: 1.0,  sampleVol: 0.82, samples: ['attack', 'alert', 'flee', 'run', 'call'] },
  ox:        { base: 118,  hi: 175,  dur: 0.42, vol: 0.095, wave: 'sawtooth', noiseHz: 390,  foot: 'stomp_soft', samplePitch: 1.0,  sampleVol: 0.76, samples: ['attack', 'alert', 'call'] },
  mammoth:   { base: 64,   hi: 420,  dur: 0.62, vol: 0.130, wave: 'sawtooth', noiseHz: 240,  foot: 'stomp_huge', samplePitch: 0.82, sampleVol: 0.92, samples: ['attack', 'alert', 'flee', 'call'] },
  bison:     { base: 92,   hi: 148,  dur: 0.40, vol: 0.105, wave: 'sawtooth', noiseHz: 310,  foot: 'stomp_huge', samplePitch: 0.86, sampleVol: 0.82, samples: ['attack', 'alert', 'call'] },
  fish:      { base: 240,  hi: 420,  dur: 0.14, vol: 0.042, wave: 'sine',     noiseHz: 1150, foot: 'splash',     samplePitch: 1.0,  sampleVol: 0.0,  samples: [] },
  crocodile: { base: 68,   hi: 120,  dur: 0.50, vol: 0.112, wave: 'sawtooth', noiseHz: 420,  foot: 'slide_wet',  samplePitch: 1.0,  sampleVol: 0.90, samples: ['attack', 'stalk', 'alert', 'call'] },
  vulture:   { base: 440,  hi: 640,  dur: 0.24, vol: 0.048, wave: 'sawtooth', noiseHz: 1500, foot: 'wing_big',   samplePitch: 0.92, sampleVol: 0.70, samples: ['attack', 'call'] },
  hyena:     { base: 520,  hi: 980,  dur: 0.26, vol: 0.080, wave: 'sawtooth', noiseHz: 1100, foot: 'paw_mid',    samplePitch: 1.0,  sampleVol: 0.85, samples: ['attack', 'stalk', 'play', 'call'] },
  snake:     { base: 2100, hi: 3400, dur: 0.24, vol: 0.048, wave: 'sine',     noiseHz: 3800, foot: 'slither',    samplePitch: 1.0,  sampleVol: 0.82, samples: ['attack', 'alert', 'call'] },
  monkey:    { base: 860,  hi: 1680, dur: 0.18, vol: 0.062, wave: 'triangle', noiseHz: 1500, foot: 'climb',      samplePitch: 1.0,  sampleVol: 0.80, samples: ['attack', 'play', 'steal', 'alert', 'call'] },
  peacock:   { base: 620,  hi: 990,  dur: 0.28, vol: 0.055, wave: 'triangle', noiseHz: 2600, foot: 'claw_light', samplePitch: 1.0,  sampleVol: 0.76, samples: ['dance', 'call'] },
  squirrel:  { base: 1850, hi: 2600, dur: 0.10, vol: 0.036, wave: 'square',   noiseHz: 2100, foot: 'scurry',     samplePitch: 1.0,  sampleVol: 0.0,  samples: [] },
  parrot:    { base: 2150, hi: 3300, dur: 0.12, vol: 0.045, wave: 'sine',     noiseHz: 2400, foot: 'wing_small', samplePitch: 1.0,  sampleVol: 0.0,  samples: [] },
  butterfly: { base: 3100, hi: 4200, dur: 0.08, vol: 0.018, wave: 'sine',     noiseHz: 4600, foot: 'flutter',    samplePitch: 1.0,  sampleVol: 0.0,  samples: [] },
  firefly:   { base: 3800, hi: 4900, dur: 0.07, vol: 0.016, wave: 'sine',     noiseHz: 5200, foot: 'flutter',    samplePitch: 1.0,  sampleVol: 0.0,  samples: [] },
});

/** Every supported animal/creature species id (29 WILDLIFE_CLIPS + 5 garden creatures). */
export const ANIMAL_SOUND_SPECIES = Object.freeze(Object.keys(PROFILES));

/** Every canonical animal animation sound activity. */
export const ANIMAL_SOUND_ACTIVITIES = Object.freeze(Object.keys(WILDLIFE_COOLDOWNS_MS));

let lastGlobalAt = -Infinity;
/** @type {Map<unknown, number>} key -> last played ms */
const perAnimalAt = new Map();
/** @type {AudioBuffer|null} */ let noiseBuf = null; /** @type {unknown} */ let noiseCtx = null;
const MAX_TRACKED_ANIMALS = 512;

/** Test/pause helper: clear all cooldown state. */
export function resetWildlifeSounds() { lastGlobalAt = -Infinity; perAnimalAt.clear(); }

/**
 * Legacy state-to-activity map preserved for existing callers/tests:
 * only sudden loud states (attack/dance/flee). Use wildlifeClipSoundActivity() for full clip coverage.
 */
export function wildlifeSoundForState(animal) {
  if (!animal || typeof animal !== 'object') return null;
  const st = String(animal.state || animal.clip || '').toLowerCase();
  if (st === 'dance') return 'dance';
  if (st === 'attack') return 'attack'; // 'eat' alone is silent in legacy mode
  if (st === 'flee' || st === 'run') return 'flee';
  return null;
}

/** Map any animal state or clip name (with optional numeric suffix, e.g. 'walk3') to a canonical sound activity. */
export function wildlifeClipSoundActivity(animal) {
  if (!animal || typeof animal !== 'object') return null;
  const raw = String(animal.clip || animal.state || '').toLowerCase().replace(/\d+$/, '');
  if (!raw || raw === 'gone' || raw === 'hidden') return null;
  const mapped = ALIASES[raw] || raw;
  return WILDLIFE_COOLDOWNS_MS[mapped] ? mapped : null;
}

function normalizeSpecies(species) {
  const s = String(species || 'bird').toLowerCase();
  return Object.prototype.hasOwnProperty.call(PROFILES, s) ? s : s;
}

function profileFor(species) {
  const s = String(species || 'bird').toLowerCase();
  return PROFILES[s] || PROFILES.bird;
}

/**
 * Return the deterministic sound descriptor for any (species, activity) pair without touching Web Audio.
 * Useful for auditing full coverage across every species × animation clip.
 */
export function describeAnimalSound(species, activity = 'call') {
  const s = normalizeSpecies(species);
  const p = profileFor(s);
  const rawAct = String(activity || 'call').toLowerCase().replace(/\d+$/, '');
  const a = WILDLIFE_COOLDOWNS_MS[ALIASES[rawAct] || rawAct] ? (ALIASES[rawAct] || rawAct) : 'call';
  const group = p.samples.includes(a) ? animalSoundGroup(s, a) : null;
  return {
    species: s,
    activity: a,
    sampleGroup: group,
    samplePitch: group ? p.samplePitch : 1,
    sampleGain: group ? p.sampleVol : 0,
    synthId: s + ":" + a,
    baseHz: p.base,
    hiHz: p.hi,
    noiseHz: p.noiseHz,
    foot: p.foot,
    cooldownMs: WILDLIFE_COOLDOWNS_MS[a],
    layer: group ? 'hybrid' : 'synth',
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

function tone(ctx, dest, type, f0, f1, dur, vol, delay = 0, attack = 0.014) {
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

function footFoley(ctx, dest, p, scale = 1, running = false) {
  const gap = running ? 0.095 : 0.14;
  const v = scale * (running ? 1.25 : 0.85);
  switch (p.foot) {
    case 'hoof_heavy':
    case 'hoof_light':
    case 'hoof_tiny':
    case 'trot': {
      const hz = p.foot === 'hoof_heavy' ? 190 : p.foot === 'trot' ? 250 : p.foot === 'hoof_light' ? 360 : 520;
      const g = (p.foot === 'hoof_heavy' ? 0.052 : 0.032) * v;
      tone(ctx, dest, 'triangle', hz, hz * 0.45, 0.055, g);
      noise(ctx, dest, 0.04, hz * 3.4, g * 0.7, 0, 'bandpass', 2.2);
      if (running) {
        tone(ctx, dest, 'triangle', hz * 1.08, hz * 0.48, 0.05, g * 0.82, gap);
        noise(ctx, dest, 0.035, hz * 3.6, g * 0.55, gap, 'bandpass', 2.2);
      }
      break;
    }
    case 'stomp_huge':
    case 'stomp_soft': {
      const hz = p.foot === 'stomp_huge' ? 68 : 96;
      const g = (p.foot === 'stomp_huge' ? 0.09 : 0.055) * v;
      tone(ctx, dest, 'sine', hz * 1.3, hz * 0.45, 0.14, g);
      noise(ctx, dest, 0.12, p.foot === 'stomp_huge' ? 220 : 340, g * 0.65, 0, 'lowpass', 0.9);
      break;
    }
    case 'wing_big':
    case 'wing_small':
    case 'flutter': {
      const hz = p.foot === 'wing_big' ? 420 : p.foot === 'wing_small' ? 1150 : 2800;
      const g = (p.foot === 'wing_big' ? 0.040 : p.foot === 'wing_small' ? 0.026 : 0.014) * v;
      noise(ctx, dest, p.foot === 'wing_big' ? 0.18 : 0.09, hz, g, 0, 'bandpass', 1.4);
      noise(ctx, dest, p.foot === 'wing_big' ? 0.14 : 0.07, hz * 1.12, g * 0.75, running ? 0.1 : 0.16, 'bandpass', 1.4);
      break;
    }
    case 'splash':
    case 'paddle':
    case 'wade':
    case 'slide_wet': {
      const g = 0.036 * v;
      noise(ctx, dest, 0.16, p.foot === 'splash' ? 1200 : 880, g, 0, 'bandpass', 1.1);
      tone(ctx, dest, 'sine', 420, 220, 0.07, g * 0.5, 0.01);
      break;
    }
    case 'slither':
      noise(ctx, dest, 0.20, 2400, 0.024 * v, 0, 'bandpass', 2.4);
      noise(ctx, dest, 0.16, 2900, 0.018 * v, 0.11, 'bandpass', 2.6);
      break;
    case 'climb':
    case 'scurry':
      for (let i = 0; i < 3; i++) noise(ctx, dest, 0.04, 1850 + i * 320, 0.022 * v, i * 0.055, 'bandpass', 2.8);
      break;
    case 'hop':
      tone(ctx, dest, 'sine', 260, 140, 0.055, 0.022 * v);
      noise(ctx, dest, 0.05, 1300, 0.020 * v, 0.01, 'bandpass', 1.5);
      if (running) noise(ctx, dest, 0.045, 1450, 0.018 * v, 0.10, 'bandpass', 1.5);
      break;
    default: // paw_heavy, paw_mid, paw_soft, claw_light
      noise(ctx, dest, 0.075, p.foot === 'paw_heavy' ? 420 : 980, (p.foot === 'paw_heavy' ? 0.038 : 0.022) * v, 0, 'bandpass', 1.2);
      if (running) noise(ctx, dest, 0.06, p.foot === 'paw_heavy' ? 460 : 1080, 0.026 * v, gap, 'bandpass', 1.2);
      break;
  }
}

/** Original procedural synthesis for all 34 species × all 22 canonical animation activities. */
function synth(ctx, dest, species, activity) {
  const s = String(species || 'bird').toLowerCase();
  const p = profileFor(s);
  const f0 = p.base, hi = p.hi, vol = p.vol;

  switch (activity) {
    case 'attack': {
      if (s === 'wolf' || s === 'dog') {
        tone(ctx, dest, 'sawtooth', f0, f0 * 0.45, 0.12, vol);
        noise(ctx, dest, 0.08, p.noiseHz, vol * 0.65, 0, 'bandpass', 1.1);
        tone(ctx, dest, 'sawtooth', f0 * 0.94, f0 * 0.42, 0.12, vol * 0.85, 0.15);
      } else if (s === 'lion' || s === 'lioness' || s === 'tiger' || s === 'tigress' || s === 'bear') {
        tone(ctx, dest, 'sawtooth', f0, f0 * 0.64, p.dur, vol);
        tone(ctx, dest, 'triangle', f0 * 1.72, f0 * 0.95, p.dur * 0.9, vol * 0.62, 0.02);
        noise(ctx, dest, p.dur * 0.72, p.noiseHz, vol * 0.42, 0, 'lowpass', 1.0);
      } else if (s === 'snake') {
        noise(ctx, dest, 0.28, 3600, vol * 1.1, 0, 'highpass', 1.4);
        noise(ctx, dest, 0.12, 1900, vol * 0.85, 0.09, 'bandpass', 2.4);
      } else if (s === 'crocodile') {
        tone(ctx, dest, 'sawtooth', f0, f0 * 0.52, 0.34, vol);
        noise(ctx, dest, 0.09, 980, vol * 1.1, 0.06, 'bandpass', 1.8); // jaw snap
      } else if (s === 'mammoth' || s === 'bison' || s === 'ox') {
        tone(ctx, dest, 'sawtooth', f0, f0 * 0.58, p.dur * 0.7, vol);
        tone(ctx, dest, 'triangle', hi, f0 * 1.8, 0.22, vol * 0.68, 0.04);
        noise(ctx, dest, 0.16, p.noiseHz, vol * 0.6, 0.02, 'lowpass', 0.9);
      } else if (s === 'fox' || s === 'hyena' || s === 'monkey') {
        tone(ctx, dest, p.wave, hi, f0, 0.11, vol * 0.95);
        tone(ctx, dest, p.wave, hi * 0.92, f0 * 0.85, 0.12, vol * 0.8, 0.12);
        noise(ctx, dest, 0.07, p.noiseHz, vol * 0.55, 0.01, 'bandpass', 1.4);
      } else if (s === 'heron' || s === 'vulture') {
        noise(ctx, dest, 0.12, 1400, vol * 0.8, 0, 'bandpass', 1.6);
        tone(ctx, dest, 'square', hi, f0, 0.16, vol * 0.85, 0.02);
      } else {
        tone(ctx, dest, p.wave, f0, f0 * 0.62, 0.18, vol);
        noise(ctx, dest, 0.11, p.noiseHz, vol * 0.55, 0, 'bandpass', 1.5);
      }
      break;
    }
    case 'flee': {
      footFoley(ctx, dest, p, 0.9, true);
      if (s === 'deer' || s === 'fawn' || s === 'gazelle') {
        tone(ctx, dest, 'square', hi * 0.95, f0, 0.08, vol * 0.82);
        tone(ctx, dest, 'square', hi * 0.88, f0 * 0.9, 0.07, vol * 0.65, 0.11);
      } else if (s === 'rabbit' || s === 'piglet' || s === 'squirrel') {
        tone(ctx, dest, 'sine', hi, hi * 1.18, 0.07, vol * 0.72);
      } else if (s === 'duck' || s === 'heron' || s === 'parrot' || s === 'bird' || s === 'peacock') {
        tone(ctx, dest, 'triangle', hi, f0 * 1.2, 0.10, vol * 0.65);
        noise(ctx, dest, 0.18, 1200, vol * 0.55, 0.02, 'bandpass', 1.2);
      } else {
        tone(ctx, dest, p.wave, f0 * 1.4, f0 * 0.82, 0.15, vol * 0.68);
      }
      break;
    }
    case 'alert':
      noise(ctx, dest, 0.09, p.noiseHz, vol * 0.65, 0, 'bandpass', 2.0);
      tone(ctx, dest, p.wave, f0 * 1.05, hi * 0.95, 0.11, vol * 0.62, 0.01);
      break;
    case 'stalk':
      footFoley(ctx, dest, p, 0.55, false);
      tone(ctx, dest, 'sawtooth', f0 * 0.92, f0 * 0.74, 0.24, vol * 0.34, 0.02);
      noise(ctx, dest, 0.18, Math.max(240, p.noiseHz * 0.6), vol * 0.28, 0, 'lowpass', 1.1);
      break;
    case 'walk':
      footFoley(ctx, dest, p, 0.65, false);
      break;
    case 'run':
      footFoley(ctx, dest, p, 1.0, true);
      if (s === 'horse' || s === 'boar' || s === 'bison') {
        noise(ctx, dest, 0.08, p.noiseHz * 1.2, vol * 0.26, 0.06, 'bandpass', 1.6); // snort
      }
      break;
    case 'fly':
      footFoley(ctx, dest, p, 0.95, false);
      if (s === 'parrot' || s === 'bird' || s === 'duck' || s === 'heron') {
        tone(ctx, dest, 'sine', hi * 0.9, f0 * 1.2, 0.07, vol * 0.28, 0.05);
      }
      break;
    case 'swim':
      noise(ctx, dest, 0.18, 920, vol * 0.52, 0, 'bandpass', 1.0);
      tone(ctx, dest, 'sine', 340, 190, 0.09, vol * 0.24, 0.02);
      break;
    case 'jump':
      tone(ctx, dest, 'sine', f0 * 0.9, hi * 1.08, 0.11, vol * 0.52);
      noise(ctx, dest, 0.15, s === 'fish' ? 1450 : p.noiseHz, vol * 0.65, 0.07, 'bandpass', 1.2);
      break;
    case 'slither':
      noise(ctx, dest, 0.24, 2600, vol * 0.42, 0, 'bandpass', 2.4);
      noise(ctx, dest, 0.12, 4200, vol * 0.28, 0.10, 'highpass', 1.8);
      break;
    case 'climb':
      footFoley(ctx, dest, p, 0.8, false);
      if (s === 'monkey' || s === 'squirrel') tone(ctx, dest, 'triangle', f0 * 1.2, hi * 0.92, 0.07, vol * 0.36, 0.08);
      break;
    case 'steal':
      tone(ctx, dest, 'triangle', hi, hi * 1.32, 0.06, vol * 0.55);
      tone(ctx, dest, 'triangle', hi * 1.18, hi * 0.85, 0.07, vol * 0.50, 0.07);
      noise(ctx, dest, 0.08, 1900, vol * 0.32, 0.02, 'bandpass', 2.2);
      break;
    case 'graze':
      noise(ctx, dest, 0.14, 1450, vol * 0.38, 0, 'bandpass', 1.6);
      noise(ctx, dest, 0.10, 1750, vol * 0.30, 0.12, 'bandpass', 2.0);
      break;
    case 'eat':
      noise(ctx, dest, 0.07, 1100, vol * 0.45, 0, 'bandpass', 1.8);
      tone(ctx, dest, 'triangle', Math.max(90, f0 * 0.7), Math.max(60, f0 * 0.45), 0.06, vol * 0.24, 0.02);
      noise(ctx, dest, 0.07, 1280, vol * 0.36, 0.11, 'bandpass', 1.8);
      break;
    case 'sit':
      noise(ctx, dest, 0.12, Math.max(260, p.noiseHz * 0.65), vol * 0.30, 0, 'lowpass', 1.0);
      tone(ctx, dest, 'sine', f0 * 0.95, f0 * 0.68, 0.16, vol * 0.25, 0.02);
      break;
    case 'sleep':
      noise(ctx, dest, 0.28, Math.max(200, p.noiseHz * 0.45), vol * 0.22, 0, 'lowpass', 1.2);
      tone(ctx, dest, 'sine', Math.max(52, f0 * 0.55), Math.max(40, f0 * 0.44), 0.32, vol * 0.22, 0.02, 0.08);
      break;
    case 'pet':
      tone(ctx, dest, 'sine', f0 * 1.15, hi * 0.85, 0.16, vol * 0.42, 0, 0.03);
      tone(ctx, dest, 'sine', hi * 0.8, f0 * 1.05, 0.18, vol * 0.34, 0.16, 0.03);
      break;
    case 'play':
      tone(ctx, dest, p.wave, f0 * 1.2, hi, 0.09, vol * 0.48);
      tone(ctx, dest, p.wave, hi * 0.95, hi * 1.18, 0.08, vol * 0.42, 0.11);
      noise(ctx, dest, 0.08, p.noiseHz, vol * 0.28, 0.04, 'bandpass', 1.4);
      break;
    case 'death':
      tone(ctx, dest, p.wave, f0 * 1.1, Math.max(36, f0 * 0.34), 0.34, vol * 0.92, 0, 0.01);
      noise(ctx, dest, 0.18, Math.max(180, p.noiseHz * 0.45), vol * 0.60, 0.14, 'lowpass', 0.9); // ground thud
      break;
    case 'dance':
      noise(ctx, dest, 0.5, 2600, 0.035, 0, 'highpass');
      for (let i = 0; i < 5; i++) noise(ctx, dest, 0.05, 3200, 0.03, i * 0.1, 'bandpass', 3);
      tone(ctx, dest, 'sine', 880, 990, 0.12, 0.025, 0.08);
      tone(ctx, dest, 'sine', 990, 840, 0.14, 0.02, 0.24);
      break;
    case 'idle':
      tone(ctx, dest, 'sine', f0, f0 * 1.08, 0.14, vol * 0.24, 0, 0.04);
      noise(ctx, dest, 0.08, p.noiseHz, vol * 0.16, 0.02, 'bandpass', 1.6);
      break;
    default: { // call
      if (s === 'parrot' || s === 'bird') {
        tone(ctx, dest, 'sine', f0, hi, 0.09, vol);
        tone(ctx, dest, 'sine', hi * 0.94, f0 * 0.98, 0.10, vol * 0.88, 0.12);
        tone(ctx, dest, 'sine', f0 * 1.08, hi * 1.02, 0.08, vol * 0.78, 0.26);
      } else if (s === 'peacock') {
        tone(ctx, dest, 'triangle', 620, 780, 0.16, 0.05);
        tone(ctx, dest, 'triangle', 780, 660, 0.2, 0.045, 0.18);
      } else if (s === 'squirrel') {
        for (let i = 0; i < 3; i++) tone(ctx, dest, 'square', 1800, 1500, 0.04, 0.025, i * 0.07);
      } else if (s === 'butterfly' || s === 'firefly') {
        noise(ctx, dest, 0.08, p.noiseHz, vol, 0, 'bandpass', 3.0);
        tone(ctx, dest, 'sine', f0, hi, 0.06, vol * 0.4, 0.02);
      } else if (s === 'duck') {
        tone(ctx, dest, 'square', hi, f0 * 0.88, 0.10, vol * 0.9);
        tone(ctx, dest, 'square', hi * 0.96, f0 * 0.84, 0.09, vol * 0.76, 0.14);
      } else if (s === 'deer' || s === 'fawn') {
        tone(ctx, dest, 'sine', f0, f0 * 0.82, 0.18, vol * 0.75);
        noise(ctx, dest, 0.12, 800, vol * 0.35, 0, 'lowpass');
      } else {
        tone(ctx, dest, p.wave, f0, hi * 0.9, p.dur * 0.55, vol * 0.72);
        noise(ctx, dest, 0.10, p.noiseHz, vol * 0.30, 0.01, 'bandpass', 1.4);
      }
      break;
    }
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

function pruneMap(now) {
  if (perAnimalAt.size <= MAX_TRACKED_ANIMALS) return;
  for (const [id, at] of perAnimalAt) if (now - at >= 12000) perAnimalAt.delete(id);
  if (perAnimalAt.size > MAX_TRACKED_ANIMALS) {
    let drop = perAnimalAt.size - MAX_TRACKED_ANIMALS;
    for (const id of perAnimalAt.keys()) { perAnimalAt.delete(id); if (--drop <= 0) break; }
  }
}

/**
 * Play a quiet, species- and clip-specific wildlife sound if allowed by visibility,
 * pause/mute state and cooldowns. Never throws. Returns true iff sound was scheduled.
 * @param {{species?:string, kind?:string, activity?:string, clip?:string, id?:unknown, x?:number, y?:number, wx?:number, wy?:number, paused?:boolean}} ev
 * @param {{now?:number, paused?:boolean}} [opts]
 */
export function playWildlifeSound(ev, opts = {}) {
  try {
    if (!ev || typeof ev !== 'object' || ev.paused === true || opts.paused === true) return false;
    if (isMuted()) return false;
    const ctx = getAudioContext(), master = getMasterGain();
    if (!ctx || !master || ctx.state !== 'running') return false;

    const rawAct = String(ev.activity || ev.clip || 'call').toLowerCase().replace(/\d+$/, '');
    let activity = ALIASES[rawAct] || rawAct;
    if (!WILDLIFE_COOLDOWNS_MS[activity]) activity = 'call';
    const species = String(ev.species || ev.kind || 'bird').toLowerCase();
    const prof = profileFor(species);

    // Visibility first (no cooldown consumed when off-screen / inaudible).
    let sp = null;
    const hasPos = (Number.isFinite(ev.x) && Number.isFinite(ev.y)) || (Number.isFinite(ev.wx) && Number.isFinite(ev.wy));
    if (hasPos && getAudioCamera()) {
      sp = computeSpatial(ev);
      if (!sp.audible || !(sp.gain > 0)) return false;
    }

    const now = nowMs(opts);
    if (now - lastGlobalAt < WILDLIFE_GLOBAL_COOLDOWN_MS) return false;
    const key = ev.id !== undefined && ev.id !== null && ev.id !== '' ? ev.id : species;
    const prev = perAnimalAt.get(key);
    if (prev !== undefined && now - prev < WILDLIFE_COOLDOWNS_MS[activity]) return false;

    // Real field recordings are reserved for matching vocal/dramatic clips; gentle foley stays bespoke synth.
    const group = prof.samples.includes(activity) ? animalSoundGroup(species, activity) : null;
    if (group) {
      const sampleRes = playSoundGroup(group, {
        audioCtx: ctx,
        spatial: hasPos ? ev : null,
        now,
        pitch: prof.samplePitch,
        volume: prof.sampleVol,
        minIntervalMs: 0, // wildlifeSfx already enforces global + per-animal cooldowns above
      });
      if (sampleRes.played) {
        lastGlobalAt = now;
        pruneMap(now);
        perAnimalAt.set(key, now);
        return true;
      }
      if (sampleRes.culled) return false;
    }

    const built = spatialDest(ctx, master, sp);
    let dest = built, cleanup = null;
    if (built && typeof built === 'object' && 'out' in built) { dest = built.out; cleanup = built.cleanup; }
    synth(ctx, dest, species, activity);
    if (cleanup) setTimeout(cleanup, 1200);
    lastGlobalAt = now;
    pruneMap(now);
    perAnimalAt.set(key, now);
    return true;
  } catch { return false; }
}

/** Positional convenience wrapper: playWildlifeActivity('deer','flee',{x,y},42) */
export function playWildlifeSoundAt(species, activity, spatial, id, opts = {}) {
  return playWildlifeSound({ ...(spatial || {}), species, activity, id }, opts);
}
export const playWildlifeActivity = playWildlifeSoundAt;
