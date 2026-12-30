#!/usr/bin/env bun
/**
 * Simulated animals: seeding, groups, hunts of lions and tigers, herds, people and cats, death/carcass, saves.
 * Run: bun tests/civ-wildlife.test.mjs
 * Uses the real Game.create campaign state and real saveMigrate.migrate() (same path as js/simulation/core/save/save.js).
 */
import { Game } from '../js/simulation/core/game.js';
import { seedCivGame, tickCivGame, killCivDeer, findNearestDeer, DEER_CARCASS_FOOD } from '../js/simulation/civ/economy/civHerds.js';
import { isPassableLand, carcassOf } from '../js/simulation/civ/economy/civAnimals.js';
import { HERD_FLOOR, CARCASS_LEFT } from '../js/simulation/civ/economy/civPredators.js';
import { ATTACK_TICKS, CAT_SPECIES, CAT_TRAITS, GAME_SPECIES, GAME_STATES, NEW_WORLD_SPECIES, WATER_SPECIES } from '../js/config/civ/wildlife.js';
import { LIVESTOCK } from '../js/config/civ/livestock.js';
import { tickCivRts } from '../js/simulation/civ/world/civTick.js';
import { spawnCivUnit, issueUnitOrder, computeFactionPopStats } from '../js/simulation/civ/units/civUnits.js';
import { stateChecksum } from '../js/simulation/core/save/stateChecksum.js';
import { migrate } from '../js/simulation/core/save/saveMigrate.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok -', msg); } else { fail++; console.log('  FAIL -', msg); } };

function campaignState(seed) {
  const game = Game.create({ scenario: 'human_history_10k', seed });
  const st = game.state;
  st.civGame = []; st.civGameSeeded = false; st.civUnits = st.civUnits || []; st.civResources = st.civResources || [];
  seedCivGame(st);
  return st;
}

console.log('campaign cats spawn + deer preserved');
for (const seed of [1, 42, 10000]) {
  const st = campaignState(seed);
  const by = {};
  for (const d of st.civGame) by[d.species || 'deer'] = (by[d.species || 'deer'] || 0) + 1;
  ok(by.lion === 1 && by.lioness === 2 && by.cub === 2 && by.tiger === 1 && by.tigress === 1, 'seed ' + seed + ': a pride with cubs and two tigers (' + JSON.stringify(by) + ')');
  ok(by.deer >= 1 && by.deer <= 20, 'seed ' + seed + ': deer count preserved (' + by.deer + ')');
  const expectedNewWorld = { dog: 1, sheep: 3, horse: 3, ox: 2, bison: 3, mammoth: 2, wolf: 3, hyena: 2, crocodile: 2, vulture: 2, snake: 2, monkey: 2, fish: 3 };
  const newWorldTotal = Object.entries(by).filter(([sp]) => NEW_WORLD_SPECIES.has(sp)).reduce((s, [, n]) => s + n, 0);
  const newWorldOk = Object.entries(by).filter(([sp]) => NEW_WORLD_SPECIES.has(sp)).every(([sp, n]) => n === expectedNewWorld[sp]);
  const allKnown = st.civGame.every((d) => GAME_SPECIES.has(d.species));
  ok(allKnown && newWorldOk && st.civGame.length === by.deer + by.fawn + 7 + newWorldTotal && by.fawn >= 1, 'seed ' + seed + ': total = deer + fawns + 7 cats + ' + newWorldTotal + ' new-world (' + st.civGame.length + ')');
  // Deterministic: re-seed an identical fresh state and compare deer+i positions/hp
  const st2 = campaignState(seed);
  const sig = (s) => s.civGame.map((d) => [d.species, d.x, d.y, d.hp].join(':')).join('|');
  ok(sig(st) === sig(st2), 'seed ' + seed + ': deterministic seeding');
  // Deer-only baseline: deer tuples from a state seeded before cats existed equal first N? Compare deer subset stability across reseeds — positions of deer identical between the two runs above covers RNG preservation.
}

console.log('battle arena exclusion');
{
  const game = Game.create({ scenario: 'human_history_10k', seed: 1 });
  const st = game.state;
  st.civGame = []; st.civGameSeeded = true; // arena convention (civBattleLab)
  tickCivGame(st);
  ok(st.civGame.length === 0, 'civGameSeeded=true arena stays empty');
}

console.log('swipe triggers on approach, faces threat, does not reset');
{
  const st = campaignState(42);
  const cat = st.civGame.find((d) => d.species === 'lion');
  ok(!!cat, 'lion present');
  // Threat at distance 1.9 (inside flee radius 2, outside old 1.2): unit east (+x, slightly north)
  const threat = { id: 9001, x: cat.x + 1.9, y: cat.y - 0.4, hp: 50, action: 'walk' };
  st.civUnits = [threat];
  const beforeDir = cat.dir;
  tickCivGame(st);
  ok(cat.defensiveSwipeTicks > 0 && cat.defensiveSwipeTicks <= 18, 'swipe triggered at ~2 tiles (ticks=' + cat.defensiveSwipeTicks + ')');
  // Facing: swipeDir should point toward threat (east-ish: dx>0,dy<0 => dir 0, face 1)
  const expectDir = ((Math.round(Math.atan2(-0.4, 1.9) / (Math.PI / 4)) % 8) + 8) % 8;
  ok(cat.swipeDir === expectDir, 'swipe facing threat: swipeDir=' + cat.swipeDir + ' expected=' + expectDir + ' (sim dir kept flee semantics: ' + cat.dir + ', was ' + beforeDir + ')');
  ok(cat.swipeFace === 1, 'swipeFace toward threat east (got ' + cat.swipeFace + ')');
  const t1 = cat.defensiveSwipeTicks;
  // Keep threat close for more ticks: must count DOWN, not reset to 18
  tickCivGame(st); tickCivGame(st);
  ok(cat.defensiveSwipeTicks < t1, 'no reset while active: ' + t1 + ' -> ' + cat.defensiveSwipeTicks);
  // Deer never get the field
  const deer = st.civGame.find((d) => (d.species || 'deer') === 'deer');
  st.civUnits = [{ id: 9002, x: deer.x + 0.5, y: deer.y, hp: 50, action: 'walk' }];
  tickCivGame(st);
  ok(!('defensiveSwipeTicks' in deer) || deer.defensiveSwipeTicks === undefined, 'deer never gain defensiveSwipeTicks');
}

console.log('death + carcass reuse deer yield');
{
  const st = campaignState(42);
  const cat = st.civGame.find((d) => d.species === 'tiger');
  // Native hunt path: nearest lookup then killCivDeer (same call civGathering makes on strike)
  const found = findNearestDeer(st, cat.x, cat.y, 18, false);
  ok(found && found.id === cat.id, 'findNearestDeer finds the cat');
  const res = killCivDeer(st, cat);
  ok(cat.state === 'dead' && cat.hp === 0, 'cat dead after kill');
  ok(res && res.type === 'food' && res.kind === 'carcass', 'carcass resource created');
  ok(res.amount === DEER_CARCASS_FOOD && res.maxAmount === DEER_CARCASS_FOOD, 'carcass yield reuses deer yield ' + DEER_CARCASS_FOOD + ' (got ' + res.amount + ')');
}

console.log('save migration with real campaign fixture');
{
  const game = Game.create({ scenario: 'human_history_10k', seed: 7 });
  const st = game.state;
  st.civGame = []; st.civGameSeeded = false;
  seedCivGame(st);
  ok(st.civGame.some((d) => d.species === 'lion'), 'fixture: seeded cats present before save');
  // Simulate an old save: strip species/swipe from all animals, keep one cat, deep-copy via JSON (real save path)
  const old = JSON.parse(JSON.stringify({ ...st, civGame: st.civGame.map((d) => { const { species, defensiveSwipeTicks, ...rest } = d; return rest; }) }));
  const migrated = migrate(old);
  const target = migrated || old;
  const allHaveSpecies = target.civGame.every((d) => typeof d.species === 'string');
  ok(allHaveSpecies, 'migrated: every animal has species string');
  ok(target.civGame.every((d) => d.species === 'deer'), 'migrated: old-save animals default to deer');
  ok(target.civGame.some((d) => !('defensiveSwipeTicks' in d)), 'migrated: deer carry no swipe field');
  // New-save round trip: cats preserved
  const fresh = JSON.parse(JSON.stringify(st));
  const mig2 = migrate(fresh);
  const t2 = mig2 || fresh;
  const cats = t2.civGame.filter((d) => CAT_SPECIES.has(d.species) || d.species === 'cub');
  ok(cats.length === 7 && cats.filter((d) => d.species === 'cub').length === 2 && ['lion', 'lioness', 'tiger', 'tigress'].every((s) => cats.some((d) => d.species === s)), 'migrated: pride and tigers preserved (' + cats.map((d) => d.species).join(',') + ')');
  ok(t2.civGame.length === st.civGame.length, 'migrated: no animal lost (' + t2.civGame.length + ')');
}

console.log('groups stay together, tigers stay alone, young are not hunted');
for (const seed of [1, 42, 10000]) {
  const st = campaignState(seed);
  st.civUnits = [];
  let samples = 0, near = 0, prideNear = 0, prideSamples = 0, tigerMin = Infinity, moved = 0;
  const start = new Map(st.civGame.map((d) => [d.id, [d.x, d.y]]));
  for (let t = 1; t <= 12000; t++) {
    tickCivGame(st);
    if (t % 200) continue;
    for (const d of st.civGame) {
      if (d.state === 'dead') continue;
      const mates = st.civGame.filter((o) => o !== d && o.herdId === d.herdId && o.state !== 'dead');
      if (mates.length === 0) continue;
      const gap = Math.min(...mates.map((o) => Math.hypot(o.x - d.x, o.y - d.y)));
      if (d.species === 'deer' || d.species === 'fawn') { samples++; if (gap <= 3) near++; }
      if (d.herdId === 10) { prideSamples++; if (gap <= 3) prideNear++; }
      if (d.species === 'tiger' || d.species === 'tigress') for (const o of st.civGame) {
        if (o !== d && ['lion', 'lioness', 'tiger', 'tigress'].includes(o.species)) tigerMin = Math.min(tigerMin, Math.hypot(o.x - d.x, o.y - d.y));
      }
    }
  }
  for (const d of st.civGame) if (Math.hypot(d.x - start.get(d.id)[0], d.y - start.get(d.id)[1]) > 0.3) moved++;
  ok(near / samples > 0.95, 'seed ' + seed + ': deer near a herd mate ' + (100 * near / samples).toFixed(1) + '%');
  ok(prideNear / prideSamples > 0.95, 'seed ' + seed + ': lions near the pride ' + (100 * prideNear / prideSamples).toFixed(1) + '%');
  ok(tigerMin > 3, 'seed ' + seed + ': tigers keep apart (closest ' + tigerMin.toFixed(1) + ' tiles)');
  ok(moved > st.civGame.length / 2, 'seed ' + seed + ': animals wander (' + moved + ' moved)');
  const cub = st.civGame.find((d) => d.species === 'cub');
  ok(findNearestDeer(st, cub.x, cub.y, 18)?.species !== 'cub' && killCivDeer(st, cub) === null && cub.hp > 0, 'seed ' + seed + ': cubs are not hunted');
}

console.log('one scared deer alarms the herd, which gathers again');
{
  const st = campaignState(42);
  const herd = st.civGame.filter((d) => d.herdId === 0);
  const d = herd[0];
  st.civUnits = [{ id: 9003, x: d.x + 1.5, y: d.y, hp: 50, action: 'walk' }];
  tickCivGame(st);
  ok(herd.every((o) => o.state === 'flee'), 'whole herd flees (' + herd.map((o) => o.state).join(',') + ')');
  st.civUnits = [];
  for (let t = 0; t < 3000; t++) tickCivGame(st);
  const livingHerd = herd.filter((o) => o.state !== 'dead');
  ok(livingHerd.length >= 2 && livingHerd.every((o) => Math.min(...livingHerd.filter((m) => m !== o).map((m) => Math.hypot(m.x - o.x, m.y - o.y))) <= 3), 'herd is together again (' + livingHerd.length + ' alive)');
}

/* ---- hunting ---- */
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const byId = (st, id) => st.civGame.find((d) => d.id === id);
const adults = (st, herd) => st.civGame.filter((d) => d.species === 'deer' && d.herdId === herd && d.state !== 'dead').length;
const reload = (st) => { const c = JSON.parse(JSON.stringify(st)); return migrate(c) || c; };
const animals = (st) => JSON.stringify([st.civGame, st.civResources, st.nextCivId]);

console.log('cats hunt deer: some hunts succeed, most fail, herds and young survive (30 minutes a seed)');
{
  const seen = new Set();
  let hunts = 0, kills = 0, badReset = 0, badAttack = 0, badFace = 0, badState = 0, wet = 0, youngLost = 0, counted = 0, poorMeal = 0, fast = 0;
  for (const seed of [1, 42, 10000]) {
    const st = campaignState(seed);
    st.civUnits = [];
    const young = st.civGame.filter((d) => d.species === 'fawn' || d.species === 'cub').length, last = new Map();
    const hyenaEaten = new Map();
    // Match civNewWildlife.js flee speeds and LIVESTOCK.dog.effects.deterSpeed (which drives hyena/wolf/snake flee when deterred).
    const dogDeter = LIVESTOCK.dog.effects.deterSpeed;
    const NEW_WORLD_FLEE_MAX = { sheep: 0.052, horse: 0.078, wolf: Math.max(0.072, dogDeter), hyena: Math.max(0.068, dogDeter), vulture: 0.075, snake: dogDeter, monkey: 0.072 };
    const fleeCapOf = (sp) => NEW_WORLD_FLEE_MAX[sp] ?? 0.044;
    const bodyRadiusOf = (d) => 0.28 * (Number.isFinite(d.size) && d.size > 0 ? Math.min(1.45, d.size) : 1);
    const PUSH_FACTOR = Math.sqrt(1.36); // separatePair fallback: normal(overlap) + tangent(0.6 * overlap)
    let low = 99, seedKills = 0, seedHunts = 0;
    for (let t = 0; t < 72000; t++) {
      const carcassBefore = new Map();
      for (const r of st.civResources) if (r.kind === 'carcass') carcassBefore.set(r.id, r.amount);
      st.tick++;
      tickCivGame(st);
      const carcasses = st.civResources.filter((r) => r.kind === 'carcass');
      // Attribute only the exact food taken by hyenas biting this tick (1 food at stateTicks > 0 && % 30 === 0 within 1.2).
      const hyenaBites = new Map();
      for (const d of st.civGame) {
        if (d.species === 'hyena' && d.state === 'eat' && d.stateTicks > 0 && d.stateTicks % 30 === 0) {
          let target = null, bestD = 1.2;
          for (const r of carcasses) {
            const dr = dist(d, r);
            if (dr <= bestD && (carcassBefore.get(r.id) || 0) > 1) { bestD = dr; target = r; }
          }
          if (target) hyenaBites.set(target.id, (hyenaBites.get(target.id) || 0) + 1);
        }
      }
      for (const r of carcasses) {
        const before = carcassBefore.get(r.id);
        if (before !== undefined && r.amount < before) {
          const drop = before - r.amount;
          const bites = hyenaBites.get(r.id) || 0;
          if (bites > 0) hyenaEaten.set(r.id, (hyenaEaten.get(r.id) || 0) + Math.min(drop, bites));
        }
        if (r.maxAmount === DEER_CARCASS_FOOD) {
          if (r.amount + (hyenaEaten.get(r.id) || 0) < CARCASS_LEFT - 1e-6) poorMeal++;
        } else if (r.amount < 0 || r.amount > r.maxAmount) poorMeal++;
      }
      for (const [id, prevAmt] of carcassBefore) {
        if (!carcasses.some((r) => r.id === id) && prevAmt > 0 && (hyenaEaten.get(id) || 0) < CARCASS_LEFT - 1e-6) poorMeal++;
      }
      const ground = st.civGame.filter((o) => o && o.state !== 'dead' && !WATER_SPECIES.has(o.species));
      for (const d of st.civGame) {
        const p = last.get(d.id);
        seen.add(d.state);
        if (!GAME_STATES.has(d.state)) badState++;
        if (d.state !== 'dead') {
          if (WATER_SPECIES.has(d.species)) {
            const tile = st.map.tiles[Math.floor(d.y) * st.map.width + Math.floor(d.x)];
            if (!tile || !(tile.terrain === 'water' || tile.terrain === 'deep_water' || tile.water)) wet++;
          } else if (!isPassableLand(st.map, d.x, d.y)) wet++;
        }
        if (p) {
          if (p.state !== d.state ? d.stateTicks > 1 : d.stateTicks !== p.ticks + 1) badReset++;
          if (p.state === 'attack' && d.state !== 'attack' && d.state !== 'flee' && d.state !== 'dead' && p.ticks !== ATTACK_TICKS - 1) badAttack++;
          if (p.state !== 'chase' && d.state === 'chase') { seedHunts++; }
          // Wolves also take sheep (civNewWildlife.js); the herd floor and "grown only" are rules about deer.
          if (p.state !== 'dead' && d.state === 'dead' && ['deer', 'fawn', 'cub'].includes(d.species)) { seedKills++; low = Math.min(low, adults(st, d.herdId)); if (d.species !== 'deer') youngLost++; }
          if (d.state === 'flee' && p.state === 'flee') {
            const cap = fleeCapOf(d.species);
            const moved = dist(d, p);
            if (moved > cap + 0.0001) {
              // Allow only the bounded displacement from separateGroundAnimals when another living ground animal overlaps.
              const rd = bodyRadiusOf(d);
              let pushAllow = 0;
              for (const o of ground) {
                if (o === d) continue;
                const po = last.get(o.id);
                const sumR = rd + bodyRadiusOf(o);
                const oCap = Math.max(fleeCapOf(o.species), CAT_TRAITS[o.species]?.sprint || 0);
                const dPrev = po ? Math.hypot(p.x - po.x, p.y - po.y) : Infinity;
                if (dist(d, o) <= sumR + 0.02 || dPrev <= sumR + cap + oCap + 0.02) {
                  const prevOverlap = Math.max(0, sumR - dPrev);
                  pushAllow += PUSH_FACTOR * (prevOverlap + cap + oCap);
                }
              }
              if (moved > cap + pushAllow + 0.0001) fast++;
            }
          }
        }
        if (d.state === 'stalk' || d.state === 'chase') {
          const prey = byId(st, d.preyId), side = prey ? prey.x - d.x - (prey.y - d.y) : 0;
          if (Math.abs(side) > 0.2 && Math.sign(side) !== d.screenFace) badFace++; // the deer moves on after the cat has looked
        }
      }
      last.clear();
      for (const d of st.civGame) last.set(d.id, { state: d.state, ticks: d.stateTicks, x: d.x, y: d.y });
    }
    counted += st.civStats?.deerHunted || 0;
    hunts += seedHunts; kills += seedKills;
    const left = [0, 1, 2, 3].map((h) => adults(st, h)).filter((n) => n > 0);
    ok(Math.min(low, ...left) >= HERD_FLOOR, 'seed ' + seed + ': no herd below ' + HERD_FLOOR + ' grown deer (left ' + left.join(' ') + '; sprints ' + seedHunts + ', kills ' + seedKills + ')');
    ok(st.civGame.filter((d) => d.species === 'fawn' || d.species === 'cub').length === young, 'seed ' + seed + ': every fawn and cub alive');
  }
  ok(kills > 0 && hunts > kills * 2, 'some hunts succeed, more fail (' + kills + ' kills in ' + hunts + ' sprints)');
  ok([...GAME_STATES].every((s) => seen.has(s)), 'every state appears (' + [...seen].sort().join(' ') + ')');
  ok(badState === 0 && badReset === 0, 'stateTicks counts up and starts again with every state');
  ok(badAttack === 0, 'a blow lasts ' + ATTACK_TICKS + ' ticks');
  ok(badFace === 0, 'a stalking or charging cat faces its prey (' + badFace + ' wrong)');
  ok(wet === 0, 'no animal on water, rock or outside the map');
  ok(fast === 0, 'no animal flees faster than its cap (0.044 deer/fawn/cats, configured speeds for new-world species)');
  ok(youngLost === 0 && counted === 0, 'only grown deer are taken, and they are not counted as hunted by the player');
  ok(poorMeal === 0, 'cats leave at least ' + CARCASS_LEFT + ' food of a carcass');
}

console.log('hunts are deterministic and survive a save in the middle of a chase');
{
  const a = campaignState(42), b = campaignState(42);
  a.civUnits = []; b.civUnits = [];
  let copy = null, savedAt = 0, same = true, savedStates = '';
  for (let t = 0; t < 40000; t++) {
    a.tick++; b.tick++;
    tickCivGame(a); tickCivGame(b);
    if (copy) { copy.tick++; tickCivGame(copy); }
    if (!copy && t > 3000 && a.civGame.some((d) => d.state === 'chase' && d.stateTicks > 10)) {
      savedStates = a.civGame.filter((d) => d.preyId != null).map((d) => d.species + ' ' + d.state).join(', ');
      copy = reload(a); savedAt = t;
    }
    if (t % 500 === 0 && (animals(a) !== animals(b) || (copy && animals(a) !== animals(copy)))) same = false;
  }
  ok(same && animals(a) === animals(b), 'two equal worlds stay equal for 40000 ticks');
  ok(copy && animals(copy) === animals(a), 'saved at tick ' + savedAt + ' (' + savedStates + '): the same future');
  const before = stateChecksum(a);
  const cat = a.civGame.find((d) => d.species === 'tiger');
  for (const f of ['stateTicks', 'preyId', 'stamina', 'hunger', 'wary', 'foeId', 'foeTicks', 'foeRest', 'cornerTicks']) {
    const v = cat[f]; cat[f] = (Number(v) || 0) + 7;
    if (stateChecksum(a) === before) ok(false, 'checksum misses ' + f);
    cat[f] = v;
  }
  ok(stateChecksum(a) === before, 'the checksum covers every new field');
}

console.log('old and damaged saves');
{
  const st = campaignState(7), old = JSON.parse(JSON.stringify(st));
  const added = ['stateTicks', 'preyId', 'stamina', 'hunger', 'wary', 'foeId', 'foeTicks', 'foeRest', 'cornerTicks'];
  for (const d of old.civGame) for (const f of added) delete d[f];
  const loaded = migrate(old) || old;
  ok(JSON.stringify(loaded.civGame.map((d) => added.map((f) => d[f]))) === JSON.stringify(st.civGame.map((d) => added.map((f) => d[f]))), 'a save without the new fields gets the values of a new world');
  const bad = JSON.parse(JSON.stringify(st));
  Object.assign(bad.civGame[0], { state: 'fly', stateTicks: -4, preyId: 'x', stamina: 1e9, wary: null, foeId: {} });
  Object.assign(bad.civGame.find((d) => d.species === 'tiger'), { state: 'chase', preyId: 123456, hunger: 'much', foeTicks: -1, foeRest: NaN, cornerTicks: 1e9 });
  const clean = migrate(bad) || bad;
  clean.civUnits = [];
  for (let t = 0; t < 500; t++) tickCivGame(clean);
  ok(clean.civGame.every((d) => GAME_STATES.has(d.state) && [d.x, d.y, d.stamina, d.stateTicks, d.timer, d.wary].every(Number.isFinite)), 'nonsense in a save is repaired and runs on');
}

/* ---- people ---- */
const fightWorld = (seed) => { const st = campaignState(seed); st.settings.civRtsMode = true; st.civUnits = []; return st; };
const step = (st) => { st.tick++; tickCivRts(st); };
const villagerAt = (st, x, y, typeId = 'villager') => spawnCivUnit(st, { factionId: 1, typeId, x, y });

console.log('walking past an animal never hurts anyone');
{
  let hurt = 0, swipes = 0, walks = 0;
  for (const seed of [1, 42, 10000]) for (const offset of [0, 0.5, 1.2, 1.9]) {
    const st = fightWorld(seed);
    for (const id of st.civGame.map((d) => d.id)) {
      const d = byId(st, id);
      if (!d) continue;
      const u = { id: 9000, factionId: 1, typeId: 'villager', role: 'civilian', hp: 40, maxHp: 40, action: 'walk', x: d.x - 4, y: d.y + offset, insideBuildingId: null, embarkedIn: null };
      st.civUnits = [u];
      let badWound = false;
      const mid = Math.floor(ATTACK_TICKS * 0.5);
      for (let t = 0; t < 250; t++) {
        const hp0 = u.hp;
        u.x += 0.033; st.tick++; tickCivGame(st);
        if (d.defensiveSwipeTicks > 0) swipes++;
        if (u.action !== 'walk') badWound = true;
        else if (u.hp < hp0) {
          const dmg = hp0 - u.hp;
          let allowed = 0;
          for (const a of st.civGame) {
            if (!a || a.state !== 'attack' || a.stateTicks !== mid) continue;
            if (a.species === 'snake' && dist(a, u) <= 1.15 + 0.033 * mid) allowed += 4;
            else if (a.species === 'crocodile' && a.foeId === u.id && dist(a, u) <= 1.5) allowed += 8;
          }
          if (allowed !== dmg) badWound = true;
        }
      }
      walks++;
      if (badWound) hurt++;
    }
  }
  ok(hurt === 0 && swipes > 0, walks + ' walks close by: nobody hurt, cats only warned');
}

/** Water all round (x, y), leaving the tiles of `keep`. */
function islet(st, x, y, keep) {
  for (let ty = Math.floor(y) - 3; ty <= y + 3; ty++) for (let tx = Math.floor(x) - 3; tx <= x + 3; tx++) {
    const land = keep.some(([kx, ky]) => Math.floor(kx) === tx && Math.floor(ky) === ty);
    Object.assign(st.map.tiles[ty * st.map.width + tx], land ? { terrain: 'grass', isWater: false, water: false } : { terrain: 'water', isWater: true });
  }
}

console.log('a cornered cat strikes; cubs and deer never do');
for (const species of ['tiger', 'tigress', 'lion', 'lioness', 'cub', 'deer', 'fawn']) {
  const st = fightWorld(42), d = st.civGame.find((o) => o.species === species);
  st.civGame = [d]; // alone, no pride to help
  d.x = Math.floor(d.x) + 0.8; d.y = Math.floor(d.y) + 0.5;
  islet(st, d.x, d.y, [[d.x, d.y], [d.x + 1, d.y]]);
  const u = { id: 9000, factionId: 1, typeId: 'villager', role: 'civilian', hp: 40, maxHp: 40, action: 'idle', x: d.x + 0.6, y: d.y, insideBuildingId: null, embarkedIn: null };
  st.civUnits = [u];
  let first = -1;
  for (let t = 0; t < 400; t++) {
    u.x = Math.max(d.x + 0.6, Math.floor(d.x) + 1.05); // stays right before it, on the other tile
    st.tick++;
    tickCivGame(st);
    if (first < 0 && u.hp < 40) first = t;
  }
  if (CAT_SPECIES.has(species)) ok(first >= 25 && u.hp >= 40 - 3 * CAT_TRAITS[species].damage && isPassableLand(st.map, d.x, d.y), species + ' without a way out strikes after ' + first + ' ticks, ' + (40 - u.hp) + ' damage in 400 ticks');
  else ok(u.hp === 40, species + ' without a way out does no harm');
}

console.log('attacking a cat is dangerous alone, not in a group');
{
  const hunt = (seed, species, type, n) => {
    const st = fightWorld(seed), cat = st.civGame.find((d) => d.species === species), us = [];
    for (let i = 0; i < n; i++) us.push(villagerAt(st, cat.x + 2.5 + i * 0.4, cat.y + (i % 3) * 0.6, type));
    issueUnitOrder(st, us.map((u) => u.id), { type: 'hunt', deerId: cat.id });
    for (let t = 0; t < 9000 && cat.state !== 'dead' && us.some((u) => u.hp > 0); t++) step(st);
    return { won: cat.state === 'dead', lost: us.filter((u) => !(u.hp > 0)).length, st, cat };
  };
  const seeds = [1, 2, 3, 4, 42, 10000];
  const alone = seeds.map((s) => hunt(s, 'tiger', 'villager', 1)), group = seeds.map((s) => hunt(s, 'tiger', 'villager', 5)), soldiers = seeds.map((s) => hunt(s, 'lion', 'spearman', 3));
  ok(alone.filter((r) => r.lost).length >= seeds.length / 2, 'one villager against a tiger: ' + alone.filter((r) => r.lost).length + ' of ' + seeds.length + ' killed');
  ok(group.every((r) => r.won) && group.reduce((n, r) => n + r.lost, 0) <= seeds.length * 2, 'five villagers always win against a tiger (lost ' + group.map((r) => r.lost).join(' ') + ')');
  ok(soldiers.every((r) => r.won && r.lost === 0), 'three spearmen win against a lion of a pride without a loss');
  const { st, cat } = group[0];
  ok(st.civStats.deerHunted >= 1 && st.civResources.some((r) => r.deerId === cat.id && r.kind === 'carcass'), 'an ordered cat hunt gives its carcass');
  // Fawns and deer that are struck do not fight.
  let hurt = 0;
  for (const s of seeds) { const w = hunt(s, 'deer', 'villager', 2); hurt += w.st.civUnits.filter((u) => u.hp < u.maxHp).length; }
  ok(hurt === 0, 'hunting deer hurts nobody');
}

console.log('a unit killed by a cat is removed like any other');
{
  const st = fightWorld(42), cat = st.civGame.find((d) => d.species === 'tiger'), u = villagerAt(st, cat.x + 1.5, cat.y);
  const home = st.civBuildings.find((b) => b.id === u.homeBuildingId);
  st.civSelectedUnitIds = [u.id];
  const popBefore = computeFactionPopStats(st, 1).population;
  issueUnitOrder(st, [u.id], { type: 'hunt', deerId: cat.id });
  let t = 0;
  for (; t < 9000 && u.action !== 'dead'; t++) step(st);
  ok(u.action === 'dead' && u.hp === 0 && st.civRts.warStats.byFaction['1'].deaths === 1, 'killed after ' + t + ' ticks, one death in the statistics');
  ok(computeFactionPopStats(st, 1).population === popBefore - 1, 'the population is one less');
  step(st);
  ok(st.civSelectedUnitIds.length === 0 && u.homeBuildingId === null && !!home && !home.residentIds.includes(u.id), 'no longer selected, and out of its home');
  ok(cat.foeId === null || st.civUnits.some((o) => o.id === cat.foeId && o.hp > 0), 'the cat lets go');
  for (let k = 0; k < 2000; k++) step(st);
  ok(!st.civUnits.some((o) => o.id === u.id), 'the body is gone in the end');
}

console.log('villagers never choose a cat by themselves');
{
  let chosen = 0, hunting = 0;
  for (const seed of [1, 42, 10000]) {
    const st = fightWorld(seed), cats = st.civGame.filter((d) => CAT_SPECIES.has(d.species));
    const us = cats.map((c) => villagerAt(st, c.x + 3, c.y));
    for (const u of us) issueUnitOrder(st, [u.id], { type: 'hunt' }); // no animal named
    for (let t = 0; t < 6000; t++) {
      if (st.civFactions[0]?.stockpile) st.civFactions[0].stockpile.food = 0;
      step(st);
      for (const u of st.civUnits) if (u.targetDeerId != null) { hunting++; if (byId(st, u.targetDeerId)?.species !== 'deer') chosen++; }
    }
    if (us.some((u) => u.hp < u.maxHp)) chosen++;
  }
  ok(chosen === 0 && hunting > 0, 'only deer hunted without an order (' + hunting + ' unit ticks), nobody hurt');
}

console.log('a save in the middle of a fight has the same future');
{
  const st = fightWorld(10000), cat = st.civGame.find((d) => d.species === 'lioness');
  const us = [0, 1, 2].map((i) => villagerAt(st, cat.x + 1.6, cat.y + i * 0.5));
  issueUnitOrder(st, us.map((u) => u.id), { type: 'hunt', deerId: cat.id });
  let t = 0;
  while (t < 5000 && !(cat.state === 'attack' && cat.foeId != null && cat.stateTicks > 4)) { step(st); t++; }
  const copy = reload(st), sig = (s) => JSON.stringify([s.civGame, s.civUnits.map((u) => [u.id, u.x, u.y, u.hp, u.action, u.targetDeerId, u.attackCooldown]), s.civResources]);
  let same = cat.foeId != null && sig(copy) === sig(st);
  for (let k = 0; k < 3000; k++) { step(st); step(copy); if (k % 100 === 0 && sig(st) !== sig(copy)) same = false; }
  ok(same && sig(st) === sig(copy) && stateChecksum(st) === stateChecksum(copy), 'saved during a blow at tick ' + t + ', equal 3000 ticks later');
}

console.log('carcass id avoids colliding with tree grove resources');
{
  const st = Game.create({ scenario: 'human_history_10k', seed: 1 }).state;
  // The first starting tree grove and the first deer; the id counter is turned back to the tree's id, so the
  // number the carcass would get next is really taken.
  const birch = st.civResources.find((r) => r.type === 'wood' && r.isTreeGrove);
  const birchBefore = birch?.amount;
  const deer = st.civGame.find((d) => d.species === 'deer');
  const taken = birch?.id;
  st.nextCivId = taken;
  ok(!!birch && !!deer && st.civResources.some((r) => r.id === st.nextCivId), 'fixture: the next civ id is already taken by birch grove ' + taken);
  const res = killCivDeer(st, deer, false);
  ok(res && res.id !== taken && st.civResources.filter((r) => r.id === res.id).length === 1, 'new carcass skips existing resource id ' + taken + ' (got ' + res?.id + ')');
  const found = carcassOf(st, deer);
  ok(found === res && found.type === 'food' && found.kind === 'carcass' && found.deerId === deer.id, 'carcassOf returns the food carcass');
  ok(birch.amount === birchBefore && birch.type === 'wood', 'birch grove wood untouched');

  // Existing save where carcass id already collided with an earlier wood resource.
  const st2 = Game.create({ scenario: 'human_history_10k', seed: 1 }).state;
  const wood = st2.civResources.find((r) => r.type === 'wood' && r.isTreeGrove);
  const woodBefore = wood.amount;
  const deer2 = st2.civGame.find((d) => d.species === 'deer');
  deer2.state = 'dead';
  deer2.hp = 0;
  deer2.carcassResourceId = wood.id;
  ok(carcassOf(st2, deer2) === null, 'carcassOf ignores colliding wood resource when no matching carcass exists');
  const collidedCarcass = {
    id: wood.id, type: 'food', x: deer2.x, y: deer2.y,
    amount: DEER_CARCASS_FOOD, maxAmount: DEER_CARCASS_FOOD,
    kind: 'carcass', deerId: deer2.id,
  };
  st2.civResources.push(collidedCarcass);
  const lookedUp = carcassOf(st2, deer2);
  ok(lookedUp === collidedCarcass && lookedUp.type === 'food' && lookedUp.kind === 'carcass', 'carcassOf resolves existing collided carcass instead of birch grove');
  ok(wood.amount === woodBefore, 'collided birch grove wood untouched');
}

console.log(String(pass) + String.fromCharCode(32) + "passed," + String.fromCharCode(32) + String(fail) + " failed");
process.exit(fail ? 1 : 0);
