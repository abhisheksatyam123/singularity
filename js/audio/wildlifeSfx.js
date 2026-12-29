/**
 * Tasteful, original procedural wildlife sound effects (no audio files, no downloads).
 *
 * Reuses the shared AudioContext / master gain / limiter from sfx.js, so the existing
 * mute (`tt.muted`) and volume (`tt.sfxVolume`) settings apply automatically — this
 * module never touches mute/volume state and creates no second context.
 *
 * Anti-spam guarantees (safe to call every frame, even while panning or paused):
 *  - paused / muted / no context / suspended context -> false, no nodes created;
 *  - off-screen (computeSpatial with no audible gain) -> false, no nodes, and NO
 *    cooldown is consumed, so panning across many animals cannot lock sound out;
 *  - a global minimum gap between any two wildlife sounds, plus a longer per-animal,
 *    per-activity cooldown. Blocked calls never extend a cooldown.
 */
import { getAudioContext, getMasterGain, isMuted } from './sfx.js';
import { computeSpatial, getAudioCamera } from './spatial.js';
import { playSoundGroup } from './soundEngine.js';
import { animalSoundGroup } from './soundGroups.js';

/** Global minimum gap between any two wildlife sounds, ms. */
export const WILDLIFE_GLOBAL_COOLDOWN_MS = 800;
/** Per-individual cooldowns by activity, ms. */
export const WILDLIFE_COOLDOWNS_MS = Object.freeze({
  attack: 5000, flee: 4000, dance: 9000, call: 7000,
});
/** Activities understood by {@link playWildlifeSound}. */
export const WILDLIFE_ACTIVITIES = Object.freeze(Object.keys(WILDLIFE_COOLDOWNS_MS));

const ALIASES = { chirp: 'call', roar: 'attack', chase: 'attack', dance: 'dance' };
let lastGlobalAt = -Infinity;
/** @type {Map<unknown, number>} key -> last played ms */
const perAnimalAt = new Map();
/** @type {AudioBuffer|null} */ let noiseBuf = null; /** @type {unknown} */ let noiseCtx = null;

/** Test/pause helper: clear all cooldown state. */
export function resetWildlifeSounds() { lastGlobalAt = -Infinity; perAnimalAt.clear(); }

/** Map a simulated/render animal's state/clip to a wildlife activity, or null. */
export function wildlifeSoundForState(animal) {
  if (!animal || typeof animal !== 'object') return null;
  const st = String(animal.state || animal.clip || '').toLowerCase();
  if (st === 'dance') return 'dance';
  if (st === 'attack') return 'attack'; // 'eat' alone is silent (no repeated crunch)
  if (st === 'flee' || st === 'run') return 'flee';
  return null;
}

function nowMs(opts) {
  const n = opts && Number.isFinite(opts.now) ? opts.now
    : (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  return n;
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

function tone(ctx, dest, type, f0, f1, dur, vol, delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol), t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
}
function noise(ctx, dest, dur, freq, vol, delay = 0, type = 'bandpass', q = 1.2) {
  const buf = getNoise(ctx); if (!buf) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; if ('Q' in f) f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.max(0.0001, vol), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(dest); src.start(t); src.stop(t + dur + 0.02);
}

/* Species flavour: [baseHz, pitchDropHz, roughType]. Original synth approximations,
   played quietly through the shared master gain — cues, not recordings. */
const BIG_CATS = new Set(['lion', 'lioness', 'tiger', 'tigress']);
function synth(ctx, dest, species, activity) {
  const cat = BIG_CATS.has(species);
  if (activity === 'attack') {
    if (species === 'wolf' || species === 'dog') { // bark/growl snap
      tone(ctx, dest, 'sawtooth', 320, 140, 0.12, 0.10); noise(ctx, dest, 0.08, 900, 0.06, 0, 'bandpass', 1);
      tone(ctx, dest, 'sawtooth', 300, 130, 0.12, 0.08, 0.16);
    } else if (cat) { // low roar/growl swell
      tone(ctx, dest, 'sawtooth', species === 'tiger' || species === 'tigress' ? 95 : 82, 55, 0.55, 0.13);
      tone(ctx, dest, 'triangle', 140, 80, 0.5, 0.08, 0.02);
      noise(ctx, dest, 0.4, 320, 0.05, 0, 'lowpass');
    } else if (species === 'deer' || species === 'fawn') { // alarm snort-bark
      noise(ctx, dest, 0.09, 1400, 0.10, 0, 'bandpass', 2);
      tone(ctx, dest, 'square', 420, 300, 0.09, 0.05, 0.01);
    } else { // generic short grunt
      tone(ctx, dest, 'triangle', 180, 110, 0.18, 0.09); noise(ctx, dest, 0.1, 600, 0.04, 0, 'lowpass');
    }
  } else if (activity === 'flee') {
    if (species === 'deer' || species === 'fawn') { // sharp alert bark + hoof scuffle
      tone(ctx, dest, 'square', 700, 520, 0.07, 0.06); noise(ctx, dest, 0.06, 1800, 0.05, 0, 'bandpass', 2);
      tone(ctx, dest, 'square', 660, 480, 0.07, 0.05, 0.11);
      noise(ctx, dest, 0.18, 900, 0.035, 0.05, 'bandpass', 0.8);
    } else if (cat || species === 'wolf') { // startled yelp/growl, brief
      tone(ctx, dest, 'sawtooth', species === 'wolf' ? 480 : 260, 180, 0.14, 0.07);
      noise(ctx, dest, 0.1, 700, 0.03, 0, 'bandpass', 1);
    } else { // rustle + short squeak
      noise(ctx, dest, 0.16, 1200, 0.045, 0, 'bandpass', 0.7);
      tone(ctx, dest, 'sine', 900, 1300, 0.08, 0.03, 0.02);
    }
  } else if (activity === 'dance') {
    // Peacock display: soft rattling feather shimmer + airy two-note call (nonmusical noise-led).
    noise(ctx, dest, 0.5, 2600, 0.035, 0, 'highpass');
    for (let i = 0; i < 5; i++) noise(ctx, dest, 0.05, 3200, 0.03, i * 0.1, 'bandpass', 3);
    tone(ctx, dest, 'sine', 880, 990, 0.12, 0.025, 0.08);
    tone(ctx, dest, 'sine', 990, 840, 0.14, 0.02, 0.24);
  } else { // call: occasional birds / parrot / squirrel chatter
    if (species === 'parrot' || species === 'bird') {
      tone(ctx, dest, 'sine', 2400, 3100, 0.09, 0.045); tone(ctx, dest, 'sine', 2900, 2300, 0.1, 0.04, 0.12);
      tone(ctx, dest, 'sine', 2600, 3200, 0.08, 0.035, 0.26);
    } else if (species === 'peacock') {
      tone(ctx, dest, 'triangle', 620, 780, 0.16, 0.05); tone(ctx, dest, 'triangle', 780, 660, 0.2, 0.045, 0.18);
    } else if (species === 'squirrel') {
      for (let i = 0; i < 3; i++) tone(ctx, dest, 'square', 1800, 1500, 0.04, 0.025, i * 0.07);
    } else if (species === 'deer' || species === 'fawn') {
      tone(ctx, dest, 'sine', 520, 430, 0.18, 0.04); noise(ctx, dest, 0.12, 800, 0.02, 0, 'lowpass');
    } else { // soft generic chirp/grunt so unknown species still cue quietly
      tone(ctx, dest, 'sine', 1600, 2100, 0.1, 0.03);
    }
  }
}

function spatialDest(ctx, master, sp) {
  if (!sp) return master;
  const g = ctx.createGain(); g.gain.value = sp.gain;
  try {
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner(); if (p.pan) p.pan.value = sp.pan;
      g.connect(p); p.connect(master); return { out: g, cleanup: () => { try { g.disconnect(); } catch {} try { p.disconnect(); } catch {} } };
    }
  } catch { /* fall back below */ }
  g.connect(master);
  return { out: g, cleanup: () => { try { g.disconnect(); } catch {} } };
}

/**
 * Play a quiet, species-specific wildlife sound if allowed by visibility,
 * pause/mute state and cooldowns. Never throws. Returns true iff sound was scheduled.
 * @param {{species?:string, activity?:string, id?:unknown, x?:number, y?:number, wx?:number, wy?:number, paused?:boolean}} ev
 * @param {{now?:number, paused?:boolean}} [opts]
 */
export function playWildlifeSound(ev, opts = {}) {
  try {
    if (!ev || typeof ev !== 'object' || ev.paused === true || opts.paused === true) return false;
    if (isMuted()) return false;
    const ctx = getAudioContext(), master = getMasterGain();
    if (!ctx || !master || ctx.state !== 'running') return false;

    let activity = String(ev.activity || 'call').toLowerCase();
    activity = ALIASES[activity] || activity;
    if (!WILDLIFE_COOLDOWNS_MS[activity]) activity = 'call';
    const species = String(ev.species || ev.kind || 'bird').toLowerCase();

    // Visibility first (no cooldown consumed when off-screen / inaudible).
    let sp = null;
    const hasPos = Number.isFinite(ev.x) && Number.isFinite(ev.y) || Number.isFinite(ev.wx) && Number.isFinite(ev.wy);
    if (hasPos && getAudioCamera()) {
      sp = computeSpatial(ev);
      if (!sp.audible || !(sp.gain > 0)) return false;
    }

    const now = nowMs(opts);
    if (now - lastGlobalAt < WILDLIFE_GLOBAL_COOLDOWN_MS) return false;
    const key = ev.id !== undefined && ev.id !== null && ev.id !== '' ? ev.id : species;
    const prev = perAnimalAt.get(key);
    if (prev !== undefined && now - prev < WILDLIFE_COOLDOWNS_MS[activity]) return false;

    // Prefer real field recordings from assets/audio/sfx/animals/ with distance attenuation + air LPF.
    const group = animalSoundGroup(species, activity);
    if (group) {
      const sampleRes = playSoundGroup(group, {
        audioCtx: ctx,
        spatial: hasPos ? ev : null,
        now,
        minIntervalMs: 0, // wildlifeSfx already enforces global + per-animal cooldowns above
      });
      if (sampleRes.played) {
        lastGlobalAt = now;
        for (const [id, at] of perAnimalAt) if (now - at >= 9000) perAnimalAt.delete(id);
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
    for (const [id, at] of perAnimalAt) if (now - at >= 9000) perAnimalAt.delete(id);
    perAnimalAt.set(key, now);
    return true;
  } catch { return false; }
}

/** Positional convenience wrapper: playWildlifeActivity('deer','flee',{x,y},42) */
export function playWildlifeSoundAt(species, activity, spatial, id, opts = {}) {
  return playWildlifeSound({ ...(spatial || {}), species, activity, id }, opts);
}
export const playWildlifeActivity = playWildlifeSoundAt;
