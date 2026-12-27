#!/usr/bin/env bun
/**
 * Species-appropriate idle and feeding behaviour, no predator/non-grazer grazing (including fallbacks),
 * and run > walk stride invariants for all species.
 * Run: ~/.bun/bin/bun tests/wildlife-idles.test.js
 */
import { expect, test } from 'bun:test';
import { WILDLIFE_CLIPS } from '../js/renderer/civ/wildlifeClips.js';
import { pixelRows } from '../js/renderer/civ/pixelSprites.js';
import {
  NO_GRAZE_KINDS,
  canGraze,
  clipForState,
  createAnim,
  hasClip,
  spriteKey,
  stepAnim,
  strideOf,
} from '../js/renderer/civ/wildlifeAnimator.js';
import { createHerd } from '../js/renderer/civ/ambientPlacement.js';
import { collectThreats, createEnv, updateHerd } from '../js/renderer/civ/ambientWildlife.js';

const DT = 1 / 60;
const PREDATORS_WITH_EAT = ['lion', 'lioness', 'tiger', 'tigress', 'cub', 'fox', 'wolf', 'hyena', 'vulture'];
const GRAZERS = ['deer', 'fawn', 'gazelle', 'boar', 'piglet', 'rabbit', 'heron', 'duck', 'sheep', 'horse', 'ox', 'mammoth', 'bison'];

function testMap(size = 48) {
  const tiles = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      tiles.push({ terrain: Math.hypot(x - 24, y - 24) < 6 ? 'water' : 'grass' });
    }
  }
  return { width: size, height: size, tiles };
}

function runScene(kind, x, y, seconds, seed = 1, extra = null) {
  const map = testMap();
  const herds = new Map();
  const env = createEnv(map, herds);
  const herd = createHerd(1, kind, x, y, seed, map, []);
  herds.set(1, herd);
  if (extra) extra(map, herds, herd);
  collectThreats(env, [], []);
  const states = new Set();
  const clips = new Set();
  const keys = new Set();
  for (let t = 0; t < seconds; t += DT) {
    for (const h of herds.values()) updateHerd(h, env, DT);
    for (const a of herd.animals) {
      states.add(a.state);
      clips.add(a.clip);
      keys.add(spriteKey(a.kind, a.clip, a.frame));
    }
  }
  return { herd, states, clips, keys };
}

test('no predator or non-grazer can graze directly or via fallback', () => {
  for (const kind of NO_GRAZE_KINDS) {
    expect(canGraze(kind)).toBe(false);

    // clipForState must never emit 'graze' for any state or beat
    for (const state of ['graze', 'eat', 'rest', 'idle', 'alert', 'walk', 'flee', 'chase', 'stalk', 'attack']) {
      for (let beat = 0; beat < 8; beat++) {
        expect(clipForState(kind, { state }, beat)).not.toBe('graze');
      }
    }

    // spriteKey must never resolve to a :graze frame for graze, eat, or idle requests
    for (const clip of ['graze', 'eat', 'idle']) {
      for (const f of [0, 1, 2, 3]) {
        const key = spriteKey(kind, clip, f);
        expect(pixelRows(key)).toBeTruthy();
        expect(key.split(':')[1]?.startsWith('graze')).toBe(false);
      }
    }

    // stepAnim guards direct 'graze' requests
    const an = createAnim(kind, 0.25);
    for (let i = 0; i < 30; i++) stepAnim(an, 'graze', DT);
    expect(an.clip).not.toBe('graze');
    expect(spriteKey(kind, an.clip, an.frame).split(':')[1]?.startsWith('graze')).toBe(false);
  }
});

test('predators with real eat art keep eating; bear falls back to idle', () => {
  for (const kind of PREDATORS_WITH_EAT) {
    expect(hasClip(kind, 'eat')).toBe(true);
    expect(clipForState(kind, { state: 'eat' })).toBe('eat');
    const key = spriteKey(kind, 'eat', 0);
    expect(key).toBe(kind + ':eat0');
    expect(pixelRows(key)).toBeTruthy();
  }
  expect(hasClip('bear', 'eat')).toBe(false);
  expect(clipForState('bear', { state: 'eat' })).toBe('idle');
  expect(spriteKey('bear', 'eat', 0)).toBe('bear:idle0');
});

test('herbivores, rooters, nibblers, duck and heron keep species-appropriate graze art', () => {
  for (const kind of GRAZERS) {
    expect(canGraze(kind)).toBe(true);
    const antlers = kind === 'deer';
    const key = spriteKey(kind, 'graze', 0, antlers);
    expect(pixelRows(key)).toBeTruthy();
    expect(key.startsWith(kind + ':graze')).toBe(true);
    const clips = new Set([0, 1, 2, 3].map((b) => clipForState(kind, { state: 'graze' }, b)));
    expect(clips.has('graze')).toBe(true);
  }
});

test('ambient fox and bear never graze even though createHerd spawns state=graze', () => {
  for (const kind of ['fox', 'bear']) {
    const s = runScene(kind, 12, 12, 60, 7, (_, __, h) => {
      h.animals[0].hunger = 9999;
    });
    expect(s.states.has('graze')).toBe(false);
    expect(s.clips.has('graze')).toBe(false);
    expect([...s.keys].some((k) => k.includes(':graze'))).toBe(false);
    expect(s.clips.has('idle')).toBe(true);
    expect(s.clips.has('walk')).toBe(true);
  }
});

test('hungry fox still hunts and eats with real fox:eat art (never graze)', () => {
  let sawEat = false;
  let sawGrazeKey = false;
  for (let seed = 1; seed <= 40; seed++) {
    const s = runScene('fox', 12, 12, 25, seed, (map, herds, herd) => {
      herd.animals[0].hunger = 0;
      herds.set(2, createHerd(2, 'rabbit', 15, 12, seed, map, []));
    });
    if (s.clips.has('eat')) sawEat = true;
    if ([...s.keys].some((k) => k.includes(':graze'))) sawGrazeKey = true;
  }
  expect(sawEat).toBe(true);
  expect(sawGrazeKey).toBe(false);
});

test('ambient heron, duck, rabbit, gazelle, boar and piglet use species-appropriate idle/feeding cycles', () => {
  const heron = runScene('heron', 24.5, 17.5, 60, 1);
  expect(heron.states.has('look')).toBe(true);
  expect(heron.states.has('spear')).toBe(true);

  const duck = runScene('duck', 24.5, 17.5, 45, 2);
  expect(duck.clips.has('graze')).toBe(true);
  expect(duck.clips.has('idle')).toBe(true);

  for (const kind of ['rabbit', 'gazelle', 'boar']) {
    const s = runScene(kind, 12, 12, 45, 3);
    expect(s.clips.has('graze')).toBe(true);
    expect(s.clips.has('idle')).toBe(true);
    expect(s.clips.has('walk')).toBe(true);
  }
});

test('every species with a run clip has a longer run stride than walk stride', () => {
  for (const [kind, clips] of Object.entries(WILDLIFE_CLIPS)) {
    if (!clips.run || !clips.walk) continue;
    expect(strideOf(kind, 'run')).toBeGreaterThan(strideOf(kind, 'walk'));
  }
});
