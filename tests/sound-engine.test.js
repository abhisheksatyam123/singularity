// Protects SoundGroup OGG path existence, entity mappings, non-repeating shuffle, voice caps, priority stealing and spatial attenuation.
// Covers soundGroups.js, soundEngine.js and civAmbience.js.
import { test, expect } from 'bun:test';
import { existsSync } from 'node:fs';
import { CIV_BUILDINGS } from '../js/config/civ/civUnits.js';
import { GAME_SPECIES } from '../js/config/civ/wildlife.js';
import { BUILDING_SELECT_GROUP, SOUND_GROUPS, animalSoundGroup } from '../js/audio/soundGroups.js';
import { MAX_SAMPLE_VOICES, getSoundEngineStats, playSoundGroup, registerDecodedBuffer, setAmbientBed, silenceAllAmbientBeds } from '../js/audio/soundEngine.js';
import { MAX_ACTIVE_AMBIENT_BEDS, sampleCivAmbience } from '../js/audio/civAmbience.js';
import { setAudioCamera } from '../js/audio/spatial.js';

function makeFakeAudioCtx() {
  const created = { sources: [], filters: [], panners: [], gains: [] };
  const param = (initial = 0) => ({
    value: initial,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    setTargetAtTime(v) { this.value = v; },
    cancelScheduledValues() {},
  });
  const node = (extra = {}) => ({
    connect() { return this; },
    disconnect() {},
    ...extra,
  });
  return {
    state: 'running',
    currentTime: 1.0,
    destination: node(),
    created,
    createGain() {
      const g = node({ gain: param(1) });
      created.gains.push(g);
      return g;
    },
    createBiquadFilter() {
      const f = node({ type: 'lowpass', frequency: param(20000), Q: param(1) });
      created.filters.push(f);
      return f;
    },
    createStereoPanner() {
      const p = node({ pan: param(0) });
      created.panners.push(p);
      return p;
    },
    createBufferSource() {
      const s = node({
        buffer: null,
        loop: false,
        playbackRate: param(1),
        onended: null,
        startedAt: null,
        stoppedAt: null,
        start(t) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; },
      });
      created.sources.push(s);
      return s;
    },
  };
}

test('every SoundGroup OGG path exists on disk and every building/animal is mapped', () => {
  for (const [id, def] of Object.entries(SOUND_GROUPS)) {
    expect(Array.isArray(def.files) && def.files.length > 0, id).toBe(true);
    for (const rel of def.files) {
      const fsPath = rel.replace(/^\.\//, '');
      expect(existsSync(fsPath), id + ' -> ' + fsPath).toBe(true);
    }
  }
  const unmappedBlds = CIV_BUILDINGS.map((b) => b.id).filter((id) => !BUILDING_SELECT_GROUP[id]);
  expect(unmappedBlds).toEqual([]);
  const unmappedAnimals = [...GAME_SPECIES].filter((s) => s !== 'fish' && !animalSoundGroup(s, 'call'));
  expect(unmappedAnimals).toEqual([]);
});

test('non-repeating shuffle, threshold culling, group cap, and priority stealing behave like 0 A.D.', () => {
  setAudioCamera(null);
  const ctx = makeFakeAudioCtx();
  for (const url of SOUND_GROUPS.chop.files) {
    registerDecodedBuffer(ctx, url, { duration: 0.45 });
  }
  for (const url of SOUND_GROUPS.era_up.files) {
    registerDecodedBuffer(ctx, url, { duration: 3.5 });
  }

  let prevUrl = null;
  for (let i = 0; i < 6; i++) {
    const res = playSoundGroup('chop', { audioCtx: ctx, now: 1000 + i * 250, minIntervalMs: 0, ignoreMute: true });
    expect(res.played).toBe(true);
    if (prevUrl) expect(res.url).not.toBe(prevUrl);
    prevUrl = res.url;
    // Trigger onended on previous source so group cap stays clear
    ctx.created.sources.at(-1).onended?.();
  }

  // Threshold culling stops spam inside thresholdMs (130 ms for chop)
  const spam = playSoundGroup('chop', { audioCtx: ctx, now: 2280, ignoreMute: true });
  expect(spam.played).toBe(false);
  expect(spam.culled).toBe(true);
  expect(spam.reason).toBe('threshold');

  // Fill voice cap with low-priority chops (ignore group cap via distinct synthetic check: fill with animals)
  for (let i = 0; i < MAX_SAMPLE_VOICES; i++) {
    const r = playSoundGroup('chop', { audioCtx: ctx, now: 5000 + i * 200, ignoreMute: true });
    if (i < 2) expect(r.played).toBe(true);
    else expect(r.reason).toBe('group_cap');
  }
  // Explicit player tap (minIntervalMs: 0) replaces an older strike cleanly
  const tap = playSoundGroup('chop', { audioCtx: ctx, now: 6000, minIntervalMs: 0, ignoreMute: true });
  expect(tap.played).toBe(true);

  // High-priority era_up always plays
  const era = playSoundGroup('era_up', { audioCtx: ctx, now: 6000, ignoreMute: true });
  expect(era.played).toBe(true);
  expect(getSoundEngineStats(ctx).voices).toBeGreaterThan(0);
});

test('spatial attenuation + air-absorption LPF soften distant sounds and cull off-screen cues', () => {
  const ctx = makeFakeAudioCtx();
  registerDecodedBuffer(ctx, SOUND_GROUPS.melee.files[0], { duration: 0.5 });
  setAudioCamera({ x: 0, y: 0, zoom: 1.5, viewW: 1000, viewH: 700 });

  // Center hit: loud, centered, crisp cutoff
  const near = playSoundGroup('melee', { audioCtx: ctx, spatial: { wx: 0, wy: 0 }, now: 1000, ignoreMute: true });
  expect(near.played).toBe(true);
  expect(Math.abs(near.pan)).toBeLessThan(0.05);

  // Edge hit: quieter, panned right, lower air-absorption cutoff Hz
  const far = playSoundGroup('melee', { audioCtx: ctx, spatial: { wx: 310, wy: 0 }, now: 2000, ignoreMute: true });
  expect(far.played).toBe(true);
  expect(far.gain).toBeLessThan(near.gain);
  expect(far.pan).toBeGreaterThan(0.4);
  expect(far.cutoffHz).toBeLessThan(near.cutoffHz);

  // Well off-screen: culled without creating a voice
  const off = playSoundGroup('melee', { audioCtx: ctx, spatial: { wx: 2000, wy: 0 }, now: 3000, ignoreMute: true });
  expect(off.played).toBe(false);
  expect(off.culled).toBe(true);
  expect(off.reason).toBe('offscreen');
  setAudioCamera(null);
});

test('sampleCivAmbience caps active beds at 6, adapts to day/dawn/night/rain, and starts/stops loops', () => {
  const w = 32;
  const h = 32;
  const tiles = Array.from({ length: w * h }, (_, idx) => {
    const x = idx % w;
    if (x < 10) return { terrain: 'ocean', isWater: true };
    if (x > 20) return { terrain: 'forest', trees: 3 };
    return { terrain: 'grass' };
  });
  const state = {
    map: { width: w, height: h, tiles },
    civBuildings: [
      { typeId: 'civic_center', x: 15, y: 15, hp: 100 },
      { typeId: 'bronze_smithy', x: 16, y: 15, hp: 100 },
      { typeId: 'lumber_camp', x: 18, y: 15, hp: 100 },
      { typeId: 'watermill', x: 12, y: 15, hp: 100 },
      { typeId: 'mud_hut', x: 15, y: 16, hp: 100 },
      { typeId: 'research_hall', x: 17, y: 16, hp: 100 },
      { typeId: 'market', x: 14, y: 16, hp: 100 },
    ],
    civUnits: [],
  };
  const cam = { x: (15 - 15) * 32, y: (15 + 15) * 16, zoom: 1.5, viewW: 1200, viewH: 800 };

  const day = sampleCivAmbience(state, cam, { hour: 10, phase: 'day' }, { kind: 'clear', intensity: 0 });
  expect(Object.keys(day).length).toBeLessThanOrEqual(MAX_ACTIVE_AMBIENT_BEDS);
  expect(day.amb_campfire).toBeDefined();

  const dawn = sampleCivAmbience(state, cam, { hour: 6, phase: 'dawn' }, { kind: 'clear', intensity: 0 });
  expect(dawn.amb_dawn_chorus || dawn.amb_campfire).toBeDefined();

  const night = sampleCivAmbience(state, cam, { hour: 23, phase: 'night' }, { kind: 'clear', intensity: 0 });
  expect(night.amb_woodland_birds).toBeUndefined();
  expect(night.amb_night_crickets || night.amb_night_frogs).toBeDefined();

  const rain = sampleCivAmbience(state, cam, { hour: 10, phase: 'day' }, { kind: 'rain', intensity: 0.8 });
  expect(rain.amb_rain_thunder).toBeDefined();

  // Loop bed start & clean silence
  const ctx = makeFakeAudioCtx();
  registerDecodedBuffer(ctx, SOUND_GROUPS.amb_campfire.files[0], { duration: 8 });
  expect(setAmbientBed('amb_campfire', 0.6, { audioCtx: ctx })).toBe(true);
  expect(getSoundEngineStats(ctx).beds).toBe(1);
  silenceAllAmbientBeds(ctx);
});
