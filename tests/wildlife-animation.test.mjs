#!/usr/bin/env bun
/**
 * Wildlife animation and the behaviour of the decorative animals.
 * Run: bun tests/wildlife-animation.test.mjs
 */
import { WILDLIFE_CLIPS, DEAD_KINDS } from '../js/renderer/civ/wildlifeClips.js';
import { paletteColour, pixelRows } from '../js/renderer/civ/pixelSprites.js';
import { ATTACK_TICKS, attackProgress, clipForState, clipFrames, clipSeconds, createAnim, driftFace, hasClip, isGait, spriteKey, stepAnim, stepSimAnim, strideOf } from '../js/renderer/civ/wildlifeAnimator.js';
import { AMBIENT, createHerd } from '../js/renderer/civ/ambientPlacement.js';
import { collectThreats, createEnv, updateHerd } from '../js/renderer/civ/ambientWildlife.js';
import { ambientHerds, appendCivWildlife, birdFrame, wildlifePixelKey } from '../js/renderer/civ/civWildlife.js';
import { animalKeys, catalogue } from '../tools/pixel-studio/catalogue.mjs';
import { Game } from '../js/simulation/core/game.js';
import { tickCivRts } from '../js/simulation/civ/world/civTick.js';
import { issueUnitOrder, spawnCivUnit } from '../js/simulation/civ/units/civUnits.js';
import { ensureCivGame, tickCivGame, killCivDeer } from '../js/simulation/civ/economy/civHerds.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok -', msg); } else { fail++; console.log('  FAIL -', msg); } };
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), msg + (JSON.stringify(a) === JSON.stringify(b) ? '' : ' (got ' + JSON.stringify(a) + ', expected ' + JSON.stringify(b) + ')'));
const DT = 1 / 60;
const CATS = ['lion', 'lioness', 'tiger', 'tigress'];

console.log('state to clip');
{
  const clip = (kind, state, more = {}) => clipForState(kind, { state, ...more }, 1);
  for (const kind of [...CATS, 'cub', 'deer', 'fawn']) {
    same([clip(kind, 'flee'), clip(kind, 'chase'), clip(kind, 'walk'), clip(kind, 'dead')], ['run', 'run', 'walk', 'dead'], kind + ': flee and chase run, walk walks, dead is dead');
  }
  same([clip('lion', 'stalk'), clip('lion', 'attack'), clip('lion', 'eat')], ['stalk', 'attack', 'eat'], 'cats stalk, attack and eat');
  ok(['sit', 'sleep'].includes(clip('tiger', 'rest')), 'a resting cat sits or sleeps');
  ok([0, 1, 2, 3].map((b) => clipForState('cub', { state: 'rest' }, b)).includes('play'), 'resting cubs also play');
  same(clip('tigress', 'flee', { defensiveSwipeTicks: 9 }), 'attack', 'a defensive swipe shows the attack');
  same([clip('deer', 'alert'), clip('deer', 'graze'), clip('deer', 'stalk'), clip('lion', 'alert')], ['alert', 'graze', 'walk', 'idle'], 'clips a species lacks are replaced');
  same(clip('deer', 'no such state'), 'idle', 'an unknown state is idle');
  const all = ['graze', 'walk', 'flee', 'alert', 'stalk', 'chase', 'attack', 'eat', 'rest', 'dead'];
  ok([...CATS, 'cub', 'deer', 'fawn'].every((k) => all.every((s) => [0, 1, 2, 3].every((b) => { const c = clipForState(k, { state: s }, b); return c === 'dead' ? DEAD_KINDS.includes(k) : !!WILDLIFE_CLIPS[k][c]; }))), 'every state gives a clip its species has');
}

console.log('every key resolves to art');
{
  const missing = [], art = new Set();
  const check = (key, name) => { const rows = pixelRows(key); art.add(key); if (!rows || rows.some((r) => [...r].some((c) => c !== '.' && !paletteColour(c, key)))) missing.push(name + ' -> ' + key); };
  for (const [kind, clips] of Object.entries(WILDLIFE_CLIPS)) for (const antlers of kind === 'deer' ? [false, true] : [false]) {
    for (const [clip, n] of Object.entries(clips)) for (let f = 0; f < n; f++) check(spriteKey(kind, clip, f, antlers), kind + ' ' + clip + f);
    for (const clip of ['run', 'stalk', 'attack', 'eat', 'alert', 'play', 'sleep', 'fly', 'death', 'dead', 'idle']) for (const f of [0, 5, 7]) check(spriteKey(kind, clip, f, antlers), kind + ' ' + clip + f + ' (not in its list)');
  }
  same(missing, [], art.size + ' keys drawn from known colours');
}

console.log('pixel studio lists every drawn frame');
{
  const listed = new Set([...catalogue().values()].flat()), keys = Object.keys(WILDLIFE_CLIPS).flatMap(animalKeys);
  const undrawn = keys.filter((k) => !pixelRows(k));
  same(keys.filter((k) => pixelRows(k) && !listed.has(k)), [], listed.size + ' pictures listed');
  console.log('  note: ' + undrawn.length + ' of ' + keys.length + ' contract frames are not drawn yet' + (undrawn.length ? ': ' + undrawn.slice(0, 12).join(' ') + ' ...' : ''));
}

console.log('one-shot clips');
{
  const an = createAnim('lion', 0.3), seen = [];
  for (let i = 0; i < 90; i++) { stepAnim(an, 'attack', DT); if (seen.at(-1) !== an.frame) seen.push(an.frame); }
  same(seen, [0, 1, 2, 3, 4, 5], 'attack plays its frames once, in order, and holds the last');
  same(seen.length, clipFrames('lion', 'attack'), 'and all of them');
  const byTicks = [];
  for (let t = 0; t <= ATTACK_TICKS; t++) byTicks.push(Math.min(5, Math.floor(attackProgress({ state: 'attack', stateTicks: t }) * 6)));
  same([...new Set(byTicks)], [0, 1, 2, 3, 4, 5], 'attack follows stateTicks');
  same([attackProgress({ state: 'attack' }), attackProgress({ state: 'flee', defensiveSwipeTicks: 18 })], [-1, 0], 'old saves without stateTicks fall back to time; a swipe counts down');

  const deer = { state: 'graze', hp: 30, screenFace: 1 }, a = createAnim('deer', 0.2), clips = [];
  const step = () => { stepSimAnim(a, deer, DT, 0, 0, 1); const k = a.clip + a.frame; if (clips.at(-1) !== k) clips.push(k); };
  for (let i = 0; i < 30; i++) step();
  clips.length = 0;
  deer.state = 'dead'; deer.hp = 0;
  for (let i = 0; i < 120; i++) step();
  same(clips, ['death0', 'death1', 'death2', 'death3', 'dead0'], 'death plays once, then the still frame');

  const allKinds = Object.keys(WILDLIFE_CLIPS);
  same(allKinds.length, 29, 'all 29 wildlife species present in contract');
  const badContract = [], badSeq = [], badPerm = [], badInterrupt = [], badFace = [];
  for (const kind of allKinds) {
    if (!DEAD_KINDS.includes(kind) || !hasClip(kind, 'death') || !hasClip(kind, 'dead') || clipFrames(kind, 'death') !== 4 || clipForState(kind, { state: 'dead' }) !== 'dead') badContract.push(kind);
    const ent = { state: kind === 'bird' ? 'fly' : 'graze', hp: 30, screenFace: 1 };
    const an = createAnim(kind, 0.2, 1), seq = [];
    for (let i = 0; i < 30; i++) stepSimAnim(an, ent, DT, 0, 0, 1);
    const faceBefore = an.face;
    ent.state = 'dead'; ent.hp = 0; ent.screenFace = -1;
    for (let i = 0; i < 120; i++) {
      stepSimAnim(an, ent, DT, 0, 0, 1, -1);
      const k = an.clip + an.frame;
      if (seq.at(-1) !== k) seq.push(k);
    }
    if (seq.join(',') !== 'death0,death1,death2,death3,dead0') badSeq.push(kind + ':' + seq.join(','));
    if (an.face !== faceBefore) badFace.push(kind + '(dead)');
    for (const want of ['dead', 'idle', 'walk', 'run', 'attack']) {
      for (let i = 0; i < 20; i++) stepAnim(an, want, DT, 1, -1);
      if (an.clip !== 'dead' || an.frame !== 0) { badPerm.push(kind + '->' + an.clip + an.frame); break; }
    }
    const mid = createAnim(kind, 0.1, 1);
    stepAnim(mid, 'death', DT, 0, 1);
    const midFace = mid.face;
    stepAnim(mid, 'run', DT, 5, -1);
    stepAnim(mid, 'dead', DT, 0, -1);
    if (mid.clip !== 'death') badInterrupt.push(kind + '->' + mid.clip);
    if (mid.face !== midFace) badFace.push(kind + '(death)');
  }
  same(badContract, [], 'all 29 species declare 4-frame death and still dead');
  same(badSeq, [], 'all 16 species play death0..3 once then dead0');
  same(badPerm, [], 'all 16 species remain permanently dead');
  same(badInterrupt, [], 'unfinished death cannot be interrupted');
  same(badFace, [], 'facing does not flip during death or dead');
}

console.log('strides');
{
  const frames = (kind, clip, dt, speed) => {
    const an = createAnim(kind, 0), out = [];
    an.clip = clip; an.phase = 0;
    for (let moved = 0; moved < strideOf(kind, clip) * 1.01; moved += speed * dt) { stepAnim(an, clip, dt, speed * dt); if (out.at(-1) !== an.frame) out.push(an.frame); }
    return out;
  };
  same(frames('deer', 'run', 1 / 60, 60).slice(0, 8), [0, 1, 2, 3, 4, 5, 6, 7], 'run frames come in order');
  same(frames('deer', 'run', 1 / 60, 60), frames('deer', 'run', 1 / 120, 30), 'one stride shows the same frames at any speed and picture rate');
  const an = createAnim('lion', 0); an.clip = 'walk'; an.phase = 0;
  for (let i = 0; i < 50; i++) stepAnim(an, 'walk', DT, 0);
  same(an.frame, 0, 'legs stand still without movement');
  ok(Object.entries(WILDLIFE_CLIPS).every(([k, c]) => !c.run || strideOf(k, 'run') > strideOf(k, 'walk')), 'every species runs in longer strides than it walks');
  const phase = an.phase; stepAnim(an, 'run', DT, 0);
  same([an.clip, an.phase], ['run', phase], 'legs keep their place from walk to run');
  const before = JSON.stringify(an); stepAnim(an, 'idle', 0, 9, -1);
  same(JSON.stringify(an), before, 'a paused game changes nothing');
}

console.log('no flicker');
{
  const an = createAnim('deer', 0.5); let changes = 0, last = an.clip, turns = 0, face = an.face;
  for (let i = 0; i < 120; i++) {
    stepAnim(an, i % 2 ? 'walk' : 'graze', DT, 0.3, i % 4 < 2 ? 1 : -1);
    if (an.clip !== last) { changes++; last = an.clip; }
    if (an.face !== face) { turns++; face = an.face; }
  }
  ok(changes <= 8, 'alternating states change the clip at most 4 times a second (' + changes + ' in 2 s)');
  same(turns, 0, 'a direction that flips every other picture is ignored');
  for (let i = 0; i < 30; i++) stepAnim(an, 'walk', DT, 0.3, -1);
  same(an.face, -1, 'a lasting direction turns the animal');
  same(driftFace(createAnim('deer'), 0.001, 0.001, DT), 0, 'movement straight down the screen does not turn it');
  const group = [0.1, 0.35, 0.6, 0.85].map((s) => createAnim('deer', s)), sets = new Set();
  for (let i = 0; i < 240; i++) { for (const g of group) stepAnim(g, 'graze', DT); sets.add(group.map((g) => g.frame).join('')); }
  ok([...sets].some((s) => new Set(s).size > 2), 'a group does not graze in step');
  const b = { beat: 0, glide: 1.5 }, fly = []; for (let t = 0; t < 3; t += DT) fly.push(birdFrame(b, t));
  ok(new Set(fly).size === 6 && fly.slice(-40).every((f) => f === fly.at(-1)), 'birds beat their wings, then glide');
}

/* ---- behaviour on a small map: grass with a lake in the middle ---- */
function testMap(size = 48) {
  const tiles = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) tiles.push({ terrain: Math.hypot(x - 24, y - 24) < 6 ? 'water' : 'grass' });
  return { width: size, height: size, tiles };
}
function scene(kind, x, y, seed = 1) {
  const map = testMap(), herds = new Map(), env = createEnv(map, herds), herd = createHerd(1, kind, x, y, seed, map, []);
  herds.set(1, herd);
  const log = herd.animals.map(() => []);
  const run = (seconds, people = [], cats = [], each = null) => {
    for (let t = 0; t < seconds; t += DT) {
      if (each) each(t);
      collectThreats(env, people, cats);
      for (const h of herds.values()) updateHerd(h, env, DT);
      herd.animals.forEach((a, i) => { if (log[i].at(-1) !== a.state) log[i].push(a.state); });
    }
  };
  return { map, herds, env, herd, run, log };
}
const withYoung = () => { for (let s = 1; s < 60; s++) { const sc = scene('boar', 10, 10, s); if (sc.herd.animals.length > 2) return sc; } return null; };
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

console.log('gazelles');
{
  const s = scene('gazelle', 12, 12), who = { x: 12, y: 16, action: 'walk' };
  s.run(0.3, [who]);
  ok(s.herd.animals.every((a) => a.state === 'alert'), 'all heads go up (' + s.herd.animals.map((a) => a.state) + ')');
  let turnsSeen = 0, sign = 0; const lead = s.herd.animals[0]; let top = 0, jump = 0, v = 0;
  s.run(4, [who], [], () => {
    const w = Math.sign(lead.hx * lead.fy - lead.hy * lead.fx); if (lead.state === 'flee' && w && w !== sign) { turnsSeen++; sign = w; }
    top = Math.max(top, lead.speed); jump = Math.max(jump, Math.abs(lead.speed - v)); v = lead.speed;
  });
  ok(s.log.every((l) => l.includes('flee')), 'then all sprint');
  ok(turnsSeen >= 3, 'in a zigzag (' + turnsSeen + ' bends)');
  ok(top > 2.5 && jump < 0.25, 'speed eases in and out (top ' + top.toFixed(1) + ', largest step ' + jump.toFixed(2) + ')');
  ok(s.herd.animals.every((a) => gap(a, who) > 5), 'and get away');
  ok(s.herd.animals.every((a) => s.herd.animals.some((o) => o !== a && gap(a, o) < 3.5)), 'still as a group');
}

console.log('rabbits');
{
  const s = scene('rabbit', 12, 12), r = s.herd.animals[0], who = { x: r.x + 1.7, y: r.y, action: 'walk' };
  s.run(0.1, [who]);
  same(r.state, 'alert', 'a rabbit freezes first');
  s.run(1.2, [who]);
  same(s.log[0].slice(0, 3).filter((x) => x !== 'graze'), ['alert', 'flee'], 'then bolts');
}

console.log('fox and rabbits');
{
  let caught = 0, escaped = 0, back = 0, stalked = 0, badDeath = [];
  for (let seed = 1; seed <= 60; seed++) {
    const s = scene('fox', 12, 12, seed), fox = s.herd.animals[0], prey = createHerd(2, 'rabbit', 15, 12, seed, s.map, []);
    s.herds.set(2, prey);
    fox.hunger = 0;
    const deathSeq = new Map();
    s.run(25, [], [], () => {
      for (const r of prey.animals) {
        if (r.state !== 'dead') continue;
        let l = deathSeq.get(r);
        if (!l) deathSeq.set(r, l = []);
        const k = r.clip + r.frame;
        if (l.at(-1) !== k) l.push(k);
      }
    });
    if (s.log[0].includes('stalk')) stalked++;
    if (!s.log[0].includes('pounce')) continue;
    if (s.log[0].includes('eat')) {
      caught++;
      const deadOrGone = prey.animals.find((r) => r.state === 'dead' || r.state === 'gone');
      fox.hunger = 999;
      s.run(120, [], [], () => {
        for (const r of prey.animals) {
          if (r.state !== 'dead') continue;
          let l = deathSeq.get(r);
          if (!l) deathSeq.set(r, l = []);
          const k = r.clip + r.frame;
          if (l.at(-1) !== k) l.push(k);
        }
      });
      if (deadOrGone && deadOrGone.state !== 'dead' && deadOrGone.state !== 'gone' && deadOrGone.clip !== 'dead') back++;
      const seq = deadOrGone && deathSeq.get(deadOrGone);
      if (!seq || seq.join(',') !== 'death0,death1,death2,death3,dead0') badDeath.push(seed + ':' + (seq ? seq.join(',') : 'none'));
    } else escaped++;
  }
  ok(stalked > 50, 'a hungry fox stalks a rabbit nearby (' + stalked + '/60)');
  ok(caught > 0 && escaped > caught, 'usually the rabbit escapes (' + escaped + ' escaped, ' + caught + ' caught)');
  same(back, caught, 'a caught rabbit is gone for a while, then there is one again');
  same(badDeath, [], 'every caught rabbit plays death0..3 then dead0 before disappearing');
}

console.log('boar');
{
  const s = withYoung(), [sow, ...young] = s.herd.animals, who = { x: sow.x + 2.4, y: sow.y, action: 'walk' };
  let near = Infinity, tight = Infinity;
  s.run(6, [who], [], () => { near = Math.min(near, gap(sow, who)); if (sow.state === 'charge' || sow.state === 'toss') tight = Math.min(tight, Math.max(...young.map((p) => gap(p, sow)))); });
  same(s.log[0].filter((x) => ['stand', 'charge', 'toss', 'flee'].includes(x)).slice(0, 4), ['stand', 'charge', 'toss', 'flee'], 'a sow stands, mock-charges, then flees');
  ok(near < 2 && near > 0.6, 'the charge stops short (' + near.toFixed(2) + ' tiles)');
  ok(tight < 2.2, 'piglets run to her (' + tight.toFixed(2) + ' tiles)');
  const again = withYoung(), at = { x: again.herd.animals[0].x + 2.4, y: again.herd.animals[0].y, action: 'walk' }; let stacked = 0, seen = 0;
  again.run(1.6, [at], [], (t) => { const list = again.herd.animals; if (t < 1.1 || list[0].state === 'flee') return; seen++; if (list.some((p, i) => list.some((q, j) => j > i && Math.abs(p.x - q.x - p.y + q.y) < 0.4 && Math.abs(p.x - q.x + p.y - q.y) < 0.4))) stacked++; });
  ok(seen > 5 && stacked === 0, 'each in a place of its own behind her (' + stacked + ' of ' + seen + ' pictures stacked)');
  ok(young.every((p) => gap(p, who) > 3), 'and leave with her');
  let piled = 0, run = 0;
  for (let seed = 1; seed < 40; seed++) {
    const r = scene('boar', 14, 14, seed), all = r.herd.animals; if (all.length < 3) continue;
    r.run(5, [{ x: all[0].x + 2.4, y: all[0].y, action: 'walk' }], [], () => { if (all[0].state !== 'flee' || all[0].speed < 1.5) return; run++; if (all.some((p, i) => all.some((q, j) => j > i && Math.abs(p.x - q.x - p.y + q.y) < 0.35 && Math.abs(p.x - q.x + p.y - q.y) < 0.35))) piled++; });
  }
  ok(run > 100 && piled / run < 0.1, 'without running in one heap (' + ((100 * piled) / run).toFixed(1) + '% of pictures)');
}

console.log('bear');
{
  const s = scene('bear', 12, 12), bear = s.herd.animals[0], who = { x: 15, y: 12, action: 'walk' };
  s.run(1, [who]);
  same([bear.state, bear.clip], ['rear', 'attack'], 'a bear rears up as a warning');
  s.run(3, [who]);
  ok(!s.log[0].includes('flee'), 'and stays when nobody comes closer');
  let after = -1; const t0 = bear.speed; who.x = bear.x + 1; who.y = bear.y;
  s.run(4, [who], [], (t) => { if (after < 0 && bear.speed > 1.2) after = t; });
  ok(s.log[0].includes('flee') && after > 1, 'it leaves slowly when crowded (' + after.toFixed(1) + ' s to get going from ' + t0.toFixed(1) + ')');
}

console.log('heron and ducks');
for (const kind of ['heron', 'duck']) {
  const s = scene(kind, 24.5, 17.5), a = s.herd.animals[0], from = { x: a.x, y: a.y };
  if (kind === 'heron') { s.run(60); ok(s.log[0].includes('spear'), 'a heron spears fish'); }
  const who = { x: a.x + 1.5, y: a.y - 1, action: 'walk' }; let top = 0, onWater = 0;
  s.run(12, [who], [], () => { top = Math.max(top, a.alt); if (a.alt === 0 && s.map.tiles[Math.floor(a.y) * 48 + Math.floor(a.x)].terrain === 'water') onWater++; });
  ok(top > 12 && s.log.every((l) => l.includes('fly')), kind + ': all fly off (' + top.toFixed(0) + ' units high)');
  ok(s.herd.animals.every((o) => o.state !== 'fly' && o.alt === 0) && gap(a, from) > 3 && gap(a, who) > 3, kind + ': and land elsewhere on the shore (' + gap(a, from).toFixed(1) + ' tiles away)');
  same(onWater, 0, kind + ': never standing in the lake');
}

console.log('cats frighten them too');
for (const kind of ['gazelle', 'rabbit', 'fox', 'boar']) {
  const s = scene(kind, 12, 12), a = s.herd.animals[0];
  s.run(5, [], [{ species: 'lion', state: 'chase', hp: 90, x: a.x + 2, y: a.y }]);
  ok(s.log[0].includes('flee'), kind + ' flees from a running lion');
}

console.log('animals look where they go');
for (const kind of Object.keys(AMBIENT).filter((k) => k !== 'piglet')) {
  let moving = 0, wrong = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const s = AMBIENT[kind].shore ? scene(kind, 24.5, 17.5, seed) : scene(kind, 12, 12, seed), last = new Map(), who = { x: 0, y: 0, action: 'walk' };
    s.run(40, [who], [], (t) => {
      const a0 = s.herd.animals[0]; if (Math.floor(t) % 12 === 6) { who.x = a0.x + 1.5; who.y = a0.y + (seed & 1 ? 1 : -1); } else who.x = who.y = -99;
      for (const a of s.herd.animals) { const p = last.get(a), side = p ? a.x - p[0] - a.y + p[1] : 0; if (Math.abs(side) > 0.006) { moving++; if (Math.sign(side) !== a.face) wrong++; } last.set(a, [a.x, a.y]); }
    });
  }
  ok(moving > 100 && wrong / moving < 0.12, kind + ': faces its way in ' + (100 - (100 * wrong) / moving).toFixed(1) + '% of moving pictures');
}

/* ---- the whole pass on a real campaign ---- */
console.log('campaign: state untouched, keys valid, unique draws, pause');
{
  const st = Game.create({ scenario: 'human_history_10k', seed: 1 }).state;
  ensureCivGame(st);
  const cc = st.civBuildings[0], bad = new Set(), kinds = new Set(), clips = new Set();
  let duplicates = 0, changed = 0, wall = 100;
  const picture = (cx, cy) => {
    const zoom = 1, project = (x, y) => ({ x: 640 + (x - cx - (y - cy)) * 32 * zoom, y: 360 + (x - cx + y - cy) * 16 * zoom }), list = [];
    const air = appendCivWildlife(st, list, { camera: { zoom }, zoom, viewW: 1280, viewH: 720, timeSec: wall, units: st.civUnits, buildings: st.civBuildings, project, tileBounds: { minTx: cx - 32, maxTx: cx + 32, minTy: cy - 32, maxTy: cy + 32 } });
    duplicates += list.length - new Set(list.map(it => it.animal)).size;
    for (const it of list) { const k = wildlifePixelKey(it.animal); kinds.add(k.split(':')[0]); clips.add(it.animal.clip); if (!pixelRows(k)) bad.add(k); }
    for (const b of air) if (!pixelRows(b.key)) bad.add(b.key);
    return [...list.map((it) => [it.animal.kind, it.sx, it.sy, it.animal.frame, it.animal.face]), ...air.map((b) => [b.key, b.sx, b.sy])];
  };
  for (let i = 0; i < 3600; i++) {
    wall += DT;
    if (i % 3 !== 2) { st.tick++; tickCivGame(st); } // 40 ticks a second
    if (i === 1500) killCivDeer(st, st.civGame.find((d) => d.species === 'deer'));
    const check = i % 60 === 0, before = check ? JSON.stringify([st.civGame, st.civUnits, st.civBuildings, st.civResources, st.tick]) : '';
    picture(cc.x + 14 * Math.sin(i / 400), cc.y + 14 * Math.cos(i / 400));
    if (check && before !== JSON.stringify([st.civGame, st.civUnits, st.civBuildings, st.civResources, st.tick])) changed++;
  }
  same(changed, 0, 'one minute of drawing changes nothing in the game state');
  same([...bad], [], 'every key drawn exists (' + [...kinds].join(' ') + '; ' + [...clips].join(' ') + ')');
  same(duplicates, 0, 'visible animals are drawn once without a crowd cutoff');
  ok(ambientHerds(st.map).length < 80, 'groups out of reach are forgotten (' + ambientHerds(st.map).length + ' kept)');
  for (let i = 0; i < 120; i++) { wall += DT; picture(cc.x, cc.y); } // paused: the clock comes to rest
  const still = JSON.stringify(picture(cc.x, cc.y));
  for (let i = 0; i < 60; i++) { wall += DT; picture(cc.x, cc.y); }
  same(JSON.stringify(picture(cc.x, cc.y)) === still, true, 'a paused game freezes every animal');
}
console.log('real hunts and fights of the simulation');
{
  const WANT = { chase: 'run', flee: 'run', attack: 'attack', stalk: 'stalk', eat: 'eat', rest: null, alert: null, graze: null, walk: 'walk' };
  /** Play a campaign for `ticks`, following `who()`, and compare every animal in view with its state. */
  const watch = (st, ticks, tick, who, stop = () => false) => {
    const seen = {}, late = new Map(), wrong = [], deaths = new Map(); let wall = 5, shared = 0, longest = 0;
    for (let i = 0; i < ticks && !stop(); i++) {
      st.tick++; wall += 1 / 40; tick();
      const c = who(); if (!c) continue;
      const list = [], project = (x, y) => ({ x: 400 + (x - c.x - (y - c.y)) * 32, y: 300 + (x - c.x + y - c.y) * 16 });
      appendCivWildlife(st, list, { camera: { zoom: 1 }, zoom: 1, viewW: 800, viewH: 600, timeSec: wall, units: st.civUnits, buildings: st.civBuildings, project, tileBounds: { minTx: c.x - 14, maxTx: c.x + 14, minTy: c.y - 14, maxTy: c.y + 14 } });
      const prideCount = st.civGame.filter((d) => ['lion', 'lioness', 'cub'].includes(d.species) && d.state !== 'dead' && d.hp > 0).length;
      const diners = list.filter(({ animal: r }) => r.clip === 'eat' && ['lion', 'lioness', 'cub'].includes(r.kind));
      const simDiners = diners.map(({ animal: r }) => st.civGame.find((d) => d.id === r.id)).filter(Boolean);
      const meal = prideCount > 0 && simDiners.length === prideCount && simDiners[0].preyId;
      const carcass = meal && list.some(({ animal: r }) => r.id === meal && r.clip === 'dead') ? st.civGame.find((d) => d.id === meal) : null;
      const clearOfDeer = carcass && simDiners.every((d) => Math.hypot(d.x - carcass.x, d.y - carcass.y) >= 0.6);
      const distinct = carcass && simDiners.every((a, idx) => simDiners.slice(idx + 1).every((b) => Math.hypot(a.x - b.x, a.y - b.y) >= 0.4));
      shared = carcass && clearOfDeer && distinct && simDiners.every((d) => d.preyId === meal) ? shared + 1 : 0;
      longest = Math.max(longest, shared);
      for (const { animal: r } of list) {
        const d = r.id !== undefined && st.civGame.find((q) => q.id === r.id); if (!d) continue;
        if (d.state === 'dead') { const l = deaths.get(d.id) || []; if (l.at(-1) !== r.clip) l.push(r.clip); deaths.set(d.id, l); continue; }
        (seen[d.state] ||= new Set()).add(r.clip);
        const want = r.kind === 'vulture' && d.state === 'walk' ? 'fly' : WANT[d.state], off = want && r.clip !== want && !(d.defensiveSwipeTicks > 0) ? (late.get(d.id) || 0) + 1 : 0;
        late.set(d.id, off);
        if (off === 16 && WILDLIFE_CLIPS[r.kind][want]) wrong.push(r.kind + ' ' + d.state + ' shows ' + r.clip); // 0.4 s
      }
    }
    return { seen, wrong, deaths, longest };
  };
  const st = Game.create({ scenario: 'human_history_10k', seed: 1 }).state;
  ensureCivGame(st); st.civUnits = [];
  let cat = null; const fresh = () => { for (const c of st.civGame) if (c.hunger !== undefined && c.state === 'graze' && c.hunger < 1e5) { c.hunger = 1e5; c.stamina = 200; } };
  const hunts = watch(st, 30000, () => { fresh(); tickCivGame(st); }, () => { const h = st.civGame.find((d) => d.preyId != null && d.state !== 'dead'); return (cat = h || cat); });
  ok(['stalk', 'chase', 'attack', 'flee', 'alert', 'rest'].every((s) => hunts.seen[s]), 'seen in hunts: ' + Object.entries(hunts.seen).map(([s, c]) => s + '=' + [...c].join('/')).join(' '));
  same([...new Set(hunts.wrong)], [], 'each state shows its clip within 0.4 s');
  ok(hunts.longest >= 200, 'whole pride eats around the same visible dead deer on distinct clear spots for at least five seconds (' + hunts.longest + ' ticks)');
  const killed = [...hunts.deaths.values()].filter((l) => l[0] === 'death');
  ok(killed.length > 0 && killed.every((l) => l.join() === 'death,dead'), 'deer killed in view fall once, then lie still (' + killed.length + ')');

  const war = Game.create({ scenario: 'human_history_10k', seed: 2 }).state; war.settings.civRtsMode = true; ensureCivGame(war);
  const tiger = war.civGame.find((d) => d.species === 'tiger'), man = spawnCivUnit(war, { factionId: 1, typeId: 'spearman', x: tiger.x + 2.5, y: tiger.y });
  const hp = man.hp, order = () => issueUnitOrder(war, [man.id], { type: 'hunt', deerId: tiger.id }); order();
  const fight = watch(war, 1500, () => { tickCivRts(war); if (man.hp > 0 && man.targetDeerId == null && tiger.state !== 'dead') order(); }, () => tiger, () => man.hp < hp * 0.7);
  ok(man.hp < hp && fight.seen.attack?.has('attack'), 'a cat that is attacked strikes back with its attack clip (' + hp + ' -> ' + Math.round(man.hp) + ' hp)');
  same([...new Set(fight.wrong)], [], 'and shows the clip of each state of the fight');
}
console.log('shared pride meal: blocked slot fallback and wait clock');
{
  const size = 24, tiles = Array.from({ length: size * size }, () => ({ terrain: 'grass' }));
  // Block MEAL_SPOTS[2] = [-1.25, -0.35] around deer at (12.5, 12.5) -> tile (11, 12)
  tiles[12 * size + 11] = { terrain: 'rock' };
  const map = { width: size, height: size, tiles };
  const deer = { id: 1, species: 'deer', x: 12.5, y: 12.5, vx: 0, vy: 0, hp: 30, maxHp: 30, state: 'graze', timer: 0, homeX: 12.5, homeY: 12.5, herdId: 0, targetX: 12.5, targetY: 12.5, fleeX: 1, fleeY: 0, dir: 0, screenFace: 1, walkDist: 0, antlers: false, size: 1, seed01: 0.1, rng: 11, carcassResourceId: null };
  const mk = (id, species, x, y, state, timer) => ({ id, species, x, y, vx: 0, vy: 0, hp: species === 'cub' ? 20 : 100, maxHp: species === 'cub' ? 20 : 100, state, timer, homeX: 12, homeY: 12, herdId: 10, targetX: x, targetY: y, fleeX: 1, fleeY: 0, dir: 0, screenFace: 1, walkDist: 0, antlers: false, size: 1, seed01: 0.2, rng: id * 17, preyId: 1, hunger: 7000, stamina: 100, stateTicks: 0, wary: 0, foeId: null, foeTicks: 0, foeRest: 0, cornerTicks: 0, defensiveSwipeTicks: 0, swipeDir: 0, swipeFace: 1 });
  const pride = [
    mk(10, 'lion', 11.7, 13.1, 'walk', 1800),
    mk(11, 'lioness', 13.1, 11.7, 'walk', 1800),
    mk(12, 'lioness', 12.5, 11.0, 'walk', 1800), // slot 2 blocked by rock
    mk(13, 'cub', 14.0, 12.5, 'graze', 209),    // max cub delay before walking
    mk(14, 'cub', 11.2, 11.2, 'walk', 1800),
  ];
  const st = { tick: 1, nextCivId: 100, map, civGame: [deer, ...pride], civUnits: [], civBuildings: [], civResources: [] };
  const food = killCivDeer(st, deer, false);
  const startAmount = food.amount;
  let foodDroppedEarly = false, allEatTick = -1, earlyAlertSeen = false;
  for (let i = 0; i < 600; i++) {
    st.tick++;
    tickCivGame(st);
    const eating = pride.filter((p) => p.state === 'eat');
    const waiting = pride.filter((p) => p.state === 'alert');
    if (waiting.length > 0 && eating.length === 0) earlyAlertSeen = true;
    if (eating.length > 0 && eating.length < pride.length && food.amount < startAmount) foodDroppedEarly = true;
    if (eating.length === pride.length && allEatTick < 0) allEatTick = i;
    if (allEatTick >= 0 && i >= allEatTick + 20) break;
  }
  ok(earlyAlertSeen && !foodDroppedEarly, 'early arrivers wait in alert without draining carcass before whole pride arrives');
  ok(allEatTick >= 0 && food.amount < startAmount, 'delayed cub still joins and whole pride eats together (' + allEatTick + ' ticks, food ' + startAmount + ' -> ' + food.amount.toFixed(2) + ')');
  const minDeerGap = Math.min(...pride.map((p) => Math.hypot(p.x - deer.x, p.y - deer.y)));
  let minPairGap = Infinity;
  for (let i = 0; i < pride.length; i++) for (let j = i + 1; j < pride.length; j++) minPairGap = Math.min(minPairGap, Math.hypot(pride[i].x - pride[j].x, pride[i].y - pride[j].y));
  const onPassable = pride.every((p) => map.tiles[Math.floor(p.y) * size + Math.floor(p.x)]?.terrain !== 'rock');
  ok(onPassable && minDeerGap >= 0.6 && minPairGap >= 0.4, 'blocked primary slot falls back to distinct passable spots clear of deer (deer ' + minDeerGap.toFixed(2) + ', pair ' + minPairGap.toFixed(2) + ')');
}

ok(isGait('run') && clipSeconds('deer', 'death') < 1 && AMBIENT.bear.accel < AMBIENT.boar.accel, 'tables agree');

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
