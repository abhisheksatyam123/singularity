/**
 * Lions and tigers (`state.civGame`): hunting deer, eating, and fighting off people.
 *
 * Hunting. Lionesses hunt together: they close in from two sides, stalk while unnoticed, sprint and strike; then the
 * lion and the cubs come to eat. Tigers hunt alone, through the forest where they can, with a short sprint. A cat that
 * is hungry but has no deer near moves its home closer to a herd. Most hunts fail, and a herd never loses its last
 * HERD_FLOOR grown deer to cats, nor any fawn: they are chased, never caught.
 *
 * People. A cat runs from people. It strikes one only while that person attacks it (noteAnimalStruck), or stands
 * close when it has no way out; then it breaks off. Only on a raid (civRaids.js) does it come after people.
 *
 * Pure simulation module: no DOM, no clock, no Math.random.
 */
import { getCivFaction, getCivUnit, getFactionTechMultipliers } from '../units/civUnits.js';
import { campaignMatch } from '../../progression/campaignMatch.js';
import { getPassiveProfile } from '../combat/civSkillEffects.js';
import { applyAnimalDamage } from '../combat/civCombat.js';
import { CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';
import { ATTACK_TICKS, CAT_SPECIES, CAT_TRAITS } from '../../../config/civ/wildlife.js';
import {
  TAU, animalRand, carcassOf, clearLine, distance, faceTo, getCivDeer, inForest, isAlive, isGrazeTile, isPassableLand, killCivDeer,
  moveAnimal, nearestPerson, setState, settlementCenter, stand, startFlee, steer, stepToLand,
} from './civAnimals.js';

export const HERD_FLOOR = 3; // grown deer of a herd that cats always leave alive
export const CARCASS_LEFT = 90; // food of a carcass (150) that cats leave for villagers
const EAT_RATE = 0.015; // food a tick for each cat
const EAT_STEP = 4; // ticks between bites
const PROWL_SPEED = 0.026;
const STALK_RANGE = 7; // from here on the cat creeps
const SIGHT = 12; // tiles at which a hungry cat picks a deer
const LOSE_RANGE = 6.5;
const REACH = 0.7, BLOW_REACH = 1.2, BLOW_TICK = 10;
const RIVAL_SPACE = 6; // cats of different groups keep this apart
const TOWN_SPACE = 9; // cats on the move stay this far from the middle of the town
const PRIDE = 'lion', LEAD = 'lioness';

const FIGHT_TICKS = 240, HELP_TICKS = 100, CORNERED_FIGHT_TICKS = 40, FIGHT_REST = 160;
const HELP_RADIUS = 5, FIGHT_LEASH = 2.6, FIGHT_PAUSE = 26, SPRING_RANGE = 1.9, PERSON_REACH = 1.25, LUNGE_SPEED = 0.08;
const CORNER_RADIUS = 1.3, CORNER_TICKS = 25, CORNER_STEP = 5;

const isLion = (d) => d.species === PRIDE || d.species === LEAD;

/** Hunting, or on the way to a hunt: such an animal does not lead its group. */
export function isBusy(d) {
  return d.state === 'stalk' || d.state === 'chase' || d.state === 'attack' || (d.preyId != null && d.state === 'walk');
}

/** Grown deer alive in a herd. */
export function herdStrength(list, herdId) {
  let n = 0;
  for (const o of list) if (o && o.species === 'deer' && o.herdId === herdId && isAlive(o)) n++;
  return n;
}

/** Does this cat start the hunts of its group? A tiger always; in a pride the first lioness, or the lion without one. */
function leadsHunt(list, d) {
  if (!isLion(d)) return true;
  let lion = null;
  for (const o of list) {
    if (!o || o.herdId !== d.herdId || !isAlive(o)) continue;
    if (o.species === LEAD) return o === d;
    if (o.species === PRIDE && !lion) lion = o;
  }
  return lion === d;
}

function rivalNear(list, d, x, y, radius) {
  for (const o of list) {
    if (o && o.herdId !== d.herdId && CAT_SPECIES.has(o.species) && isAlive(o) && Math.hypot(o.x - x, o.y - y) < radius) return true;
  }
  return false;
}

/** Is another group already after this herd? */
function isTaken(list, d, herdId) {
  for (const o of list) {
    if (!o || o.preyId == null || o.herdId === d.herdId || !isAlive(o)) continue;
    for (const p of list) if (p && p.id === o.preyId && p.herdId === herdId) return true;
  }
  return false;
}

/** A tiger with another cat near moves off and lives there from now on. */
function giveWay(state, d) {
  let rival = null, best = RIVAL_SPACE - 1;
  for (const o of state.civGame) {
    if (!o || o === d || !CAT_SPECIES.has(o.species) || !isAlive(o)) continue;
    const dist = distance(o, d);
    if (dist < best) { best = dist; rival = o; }
  }
  if (!rival) return false;
  const away = Math.atan2(d.y - rival.y, d.x - rival.x);
  for (let k = 0; k < 7; k++) {
    const a = away + ((k + 1) >> 1) * (k & 1 ? 0.45 : -0.45), x = d.x + Math.cos(a) * 4, y = d.y + Math.sin(a) * 4;
    if (!isGrazeTile(state.map, x, y) || !clearLine(state.map, d.x, d.y, x, y)) continue;
    d.homeX = d.targetX = x;
    d.homeY = d.targetY = y;
    setState(d, 'walk', 400);
    return true;
  }
  return false;
}

/* ---- planning ---- */
/** The easiest deer in sight: near, weak, tired, away from its herd, without antlers. Herds that can spare one come first. */
function choosePrey(state, d) {
  const list = state.civGame;
  let best = null, bestScore = Infinity;
  for (const o of list) {
    if (!o || o.species !== 'deer' || !isAlive(o) || o.state === 'flee' || o.state === 'attack') continue;
    const dist = distance(o, d);
    if (dist > SIGHT) continue;
    let mate = 6;
    for (const m of list) if (m && m !== o && m.herdId === o.herdId && isAlive(m)) mate = Math.min(mate, distance(m, o));
    const score = dist - mate * 0.8 + (o.hp / 30) * 2 + o.stamina / 120 + (o.antlers ? 1.5 : 0) + (herdStrength(list, o.herdId) > HERD_FLOOR ? 0 : 5);
    if (score >= bestScore || isTaken(list, d, o.herdId) || rivalNear(list, d, o.x, o.y, RIVAL_SPACE) || nearestPerson(o.x, o.y, 5)) continue;
    if (!clearLine(state.map, d.x, d.y, o.x, o.y)) continue;
    bestScore = score;
    best = o;
  }
  return best;
}

let cameFrom = new Int32Array(0), queue = new Int32Array(0);
/**
 * Next resting place on the way to the nearest herd over dry ground, clear of the town, of people and of other cats.
 * A breadth-first search over the map; asked for once every few hundred ticks by a hungry cat only.
 */
function legTowardsPrey(state, d) {
  const { map, civGame: list } = state, W = map?.width | 0, H = map?.height | 0;
  if (!Array.isArray(map?.tiles) || map.tiles.length < W * H || !W) return null;
  const herds = [];
  for (const o of list) {
    if (o && o.species === 'deer' && isAlive(o) && !herds.some((h) => h.herdId === o.herdId)
      && !isTaken(list, d, o.herdId) && !rivalNear(list, d, o.homeX, o.homeY, RIVAL_SPACE + 4)) herds.push(o);
  }
  // Prefer herds that can spare a deer.
  const rich = herds.filter((h) => herdStrength(list, h.herdId) > HERD_FLOOR), goals = rich.length ? rich : herds;
  if (!goals.length) return null;
  if (cameFrom.length < W * H) { cameFrom = new Int32Array(W * H); queue = new Int32Array(W * H); }
  cameFrom.fill(-1, 0, W * H);
  const town = settlementCenter(state), start = Math.floor(d.y) * W + Math.floor(d.x);
  let head = 0, tail = 0, found = -1;
  cameFrom[start] = start;
  queue[tail++] = start;
  while (head < tail && found < 0) {
    const at = queue[head++], x = at % W, y = (at - x) / W;
    for (const h of goals) {
      const dx = h.homeX - x - 0.5, dy = h.homeY - y - 0.5, d2 = dx * dx + dy * dy;
      if (d2 < 81 && d2 > 36 && clearLine(map, x + 0.5, y + 0.5, h.homeX, h.homeY)) { found = at; break; }
    }
    for (let k = 0; k < 4; k++) {
      const nx = x + (k === 0) - (k === 1), ny = y + (k === 2) - (k === 3), to = ny * W + nx;
      if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1 || cameFrom[to] >= 0) continue;
      if (!isPassableLand(map, nx, ny) || Math.hypot(nx + 0.5 - town.x, ny + 0.5 - town.y) < TOWN_SPACE) continue;
      cameFrom[to] = at;
      queue[tail++] = to;
    }
  }
  if (found < 0) return null;
  // The farthest tile of the way, up to 7 tiles off, that can be reached in a straight line.
  for (let at = found; at !== start; at = cameFrom[at]) {
    const x = (at % W) + 0.5, y = Math.floor(at / W) + 0.5;
    if (Math.hypot(x - d.x, y - d.y) <= 7 && clearLine(map, d.x, d.y, x, y)) return rivalNear(list, d, x, y, RIVAL_SPACE) || nearestPerson(x, y, 5) ? null : { x, y };
  }
  return null;
}

/** A hungry, rested cat looks for a hunt: pick a deer, or move the group nearer to a herd. */
function planHunt(state, d) {
  const list = state.civGame, prey = choosePrey(state, d);
  if (prey) {
    let hunters = 0;
    for (const o of list) {
      if (!o || o.herdId !== d.herdId || !isAlive(o)) continue;
      if (o !== d && (o.species !== LEAD || (o.state !== 'graze' && o.state !== 'walk' && o.state !== 'rest') || o.foeId != null || distance(o, d) > 8 || hunters > 1)) continue;
      o.preyId = prey.id;
      setState(o, 'walk', 2400);
      hunters++;
    }
    return true;
  }
  const leg = legTowardsPrey(state, d);
  d.wary = leg ? 200 : 1500;
  if (!leg) return false;
  for (const o of list) {
    if (!o || o.herdId !== d.herdId || !isAlive(o)) continue;
    o.homeX = leg.x;
    o.homeY = leg.y;
    if (o.state === 'graze' || o.state === 'rest') o.timer = Math.min(o.timer, 5 + Math.floor(animalRand(o) * 40));
  }
  return false;
}

/* ---- the hunt ---- */
function endHunt(d, ran) {
  const { hungry } = CAT_TRAITS[d.species];
  d.preyId = null;
  d.hunger = Math.min(d.hunger, hungry - 4000 - Math.floor(animalRand(d) * 2000));
  if (ran) setState(d, 'rest', 300 + Math.floor(animalRand(d) * 400));
  else setState(d, 'graze', 30 + Math.floor(animalRand(d) * 60));
  stand(d);
}

/** 0 for the first hunter of this deer, 1 for the second, ... */
function huntRank(list, d) {
  let rank = 0;
  for (const o of list) {
    if (o === d) return rank;
    if (o && o.preyId === d.preyId && isAlive(o) && isBusy(o)) rank++;
  }
  return rank;
}

function sprint(d, prey) {
  setState(d, 'chase', Math.ceil(d.stamina));
  faceTo(d, prey.x, prey.y);
}

/** Close in on the deer: walking while far, creeping when near, still while the deer looks up. */
function approach(state, d, prey) {
  const list = state.civGame, traits = CAT_TRAITS[d.species], dist = distance(d, prey);
  d.timer -= 1;
  if (prey.state === 'flee' || prey.state === 'attack') {
    if (d.state === 'stalk' && dist <= traits.charge + 1.4) sprint(d, prey);
    else endHunt(d, false);
    return;
  }
  if (d.timer <= 0 || dist > SIGHT + 6) { endHunt(d, false); return; }
  if (d.stateTicks % 40 === 20 && (rivalNear(list, d, d.x, d.y, RIVAL_SPACE - 1) || nearestPerson(prey.x, prey.y, 4))) { endHunt(d, false); return; }
  const near = dist <= STALK_RANGE;
  if (near !== (d.state === 'stalk') && (near || dist > STALK_RANGE + 1.5)) setState(d, near ? 'stalk' : 'walk', d.timer);
  const pair = isLion(d);
  if (d.state === 'stalk' && dist <= traits.charge) {
    let ready = true;
    if (pair && d.stateTicks < 900) {
      for (const o of list) if (o && o !== d && o.preyId === d.preyId && isAlive(o) && isBusy(o) && distance(o, prey) > traits.charge + 0.9) ready = false;
    }
    if (ready || prey.state === 'alert') {
      sprint(d, prey);
      for (const o of list) if (o && o !== d && o.preyId === d.preyId && o.state === 'stalk' && isAlive(o)) sprint(o, prey);
      return;
    }
  }
  if (d.state === 'stalk' && prey.state === 'alert' && dist < 5.5) {
    stand(d);
    faceTo(d, prey.x, prey.y);
    return;
  }
  let gx = prey.x, gy = prey.y;
  if (pair && dist > 1.5) {
    // Each lioness makes for her own side of the deer, seen from the pride.
    const side = huntRank(list, d) === 0 ? 0.95 : -0.95, ang = Math.atan2(d.homeY - prey.y, d.homeX - prey.x) + side, ring = traits.charge - 0.4;
    gx += Math.cos(ang) * ring;
    gy += Math.sin(ang) * ring;
    if (Math.hypot(gx - d.x, gy - d.y) < 0.3) { stand(d); faceTo(d, prey.x, prey.y); return; }
  }
  let ang = Math.atan2(gy - d.y, gx - d.x);
  if (!pair) ang = coveredWay(state.map, d, ang);
  steer(state.map, d, ang, d.state === 'stalk' ? traits.stalk : PROWL_SPEED);
  faceTo(d, prey.x, prey.y);
}

/** A tiger bends its way towards forest tiles, and keeps a chosen bend for a while. */
function coveredWay(map, d, ang) {
  if (d.stateTicks % 16) return Math.cos(ang) * d.fleeX + Math.sin(ang) * d.fleeY > 0.4 ? Math.atan2(d.fleeY, d.fleeX) : ang;
  let best = ang, bestScore = -Infinity;
  for (let k = -2; k <= 2; k++) {
    const a = ang + k * 0.45, x = d.x + Math.cos(a) * 1.2, y = d.y + Math.sin(a) * 1.2;
    const score = Math.cos(k * 0.45) + (inForest(map, x, y) ? 0.5 : 0) - (isPassableLand(map, x, y) ? 0 : 2);
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return best;
}

function chase(state, d, prey) {
  const traits = CAT_TRAITS[d.species], dist = distance(d, prey);
  d.stamina = Math.max(0, d.stamina - 1);
  d.timer = Math.ceil(d.stamina);
  if (!(d.stamina > 0) || dist > LOSE_RANGE) { endHunt(d, true); return; }
  if (dist <= REACH) {
    setState(d, 'attack', ATTACK_TICKS);
    faceTo(d, prey.x, prey.y);
    return;
  }
  // Cut the corner: aim at where the deer will be.
  const lead = Math.min(20, dist / traits.sprint) * 0.7;
  steer(state.map, d, Math.atan2(prey.y + prey.vy * lead - d.y, prey.x + prey.vx * lead - d.x), traits.sprint * Math.min(1, 0.55 + d.stateTicks * 0.03));
  faceTo(d, prey.x, prey.y);
}

/** Step towards a target during a blow, without running into it. */
function lunge(map, d, target, speed, gap) {
  const dist = distance(d, target), step = Math.min(speed, dist - gap);
  if (step > 0) {
    const nx = d.x + ((target.x - d.x) / dist) * step, ny = d.y + ((target.y - d.y) / dist) * step;
    if (isPassableLand(map, nx, ny)) moveAnimal(d, nx, ny);
  } else stand(d);
}

function strikeDeer(state, d, prey) {
  const list = state.civGame, traits = CAT_TRAITS[d.species];
  d.timer -= 1;
  const alive = isAlive(prey);
  if (alive && d.stateTicks <= BLOW_TICK) lunge(state.map, d, prey, traits.sprint * 0.8, 0.4);
  else stand(d);
  faceTo(d, prey.x, prey.y);
  if (alive && d.stateTicks === BLOW_TICK && distance(d, prey) <= BLOW_REACH) {
    const chance = herdStrength(list, prey.herdId) > HERD_FLOOR ? traits.strike - (prey.antlers ? 0.15 : 0) : 0;
    if (animalRand(d) < chance) {
      killCivDeer(state, prey, false);
      callToMeal(list, d, prey);
    } else if (prey.antlers && animalRand(prey) < 0.4) {
      prey.foeId = d.id;
      setState(prey, 'attack', ATTACK_TICKS); // the buck turns on the cat (civHerds.js)
      stand(prey);
    }
  }
  if (d.timer > 0) return;
  if (prey.state === 'dead') { setState(d, 'walk', MEAL_WALK_TICKS); return; }
  d.stamina = Math.max(0, d.stamina - 25);
  if (d.stamina > 10 && distance(d, prey) <= 3) sprint(d, prey);
  else endHunt(d, true);
}

/* ---- the meal ---- */
const MEAL_WALK_TICKS = 1800;
const MEAL_WAIT_TICKS = MEAL_WALK_TICKS + 300; // covers max cub delay (209) + remaining blow ticks + full walk

/** The pride comes to eat; the cubs last. */
function callToMeal(list, d, prey) {
  if (!isLion(d)) return;
  for (const o of list) {
    if (!prideMember(o, d) || o === d || o.state === 'flee' || o.foeId != null) continue;
    if ((o.state === 'eat' || o.state === 'alert') && o.preyId != null && o.preyId !== prey.id) continue;
    const alreadyHunting = o.state === 'chase' || o.state === 'stalk' || (o.state === 'walk' && o.preyId != null);
    o.preyId = prey.id;
    if (alreadyHunting) setState(o, 'walk', MEAL_WALK_TICKS);
    else if (o.state !== 'attack') setState(o, 'graze', (o.species === 'cub' ? 150 : 20) + Math.floor(animalRand(o) * 60));
  }
}

function endMeal(d) {
  d.preyId = null;
  if (d.hunger > 0) d.hunger = 0;
  setState(d, 'rest', 900 + Math.floor(animalRand(d) * 1200));
  stand(d);
}

// In isometric view, keep the foreground open so the fallen deer stays visible.
// Offsets are in map coordinates, alternating left and right of the kill.
const MEAL_SPOTS = [[-0.8, 0.6], [0.6, -0.8], [-1.25, -0.35], [-0.35, -1.25], [0.25, 0.95], [0.95, 0.25]];
const FALLBACK_MEAL_SPOTS = [
  [-1.25, 0.95], [0.95, -1.25], [-0.85, -0.85], [-1.65, -0.55], [-0.55, -1.65],
  [-0.15, 1.35], [1.35, -0.15], [-1.65, 0.35], [0.35, -1.65],
];
function prideMember(o, d) {
  return o && o.herdId === d.herdId && (isLion(o) || o.species === 'cub') && isAlive(o);
}

/** Assign each living pride member eating this kill a distinct passable spot clear of the carcass center. */
function mealSpotFor(state, d, prey) {
  const diners = state.civGame
    .filter((o) => prideMember(o, d) && o.preyId === prey.id)
    .sort((a, b) => a.id - b.id);
  const used = new Set();
  const pick = (o) => {
    for (let i = 0; i < MEAL_SPOTS.length; i++) {
      if (used.has(i)) continue;
      const [dx, dy] = MEAL_SPOTS[i], gx = prey.x + dx, gy = prey.y + dy;
      if (clearLine(state.map, prey.x, prey.y, gx, gy)) { used.add(i); return [gx, gy]; }
    }
    for (let i = 0; i < FALLBACK_MEAL_SPOTS.length; i++) {
      const k = MEAL_SPOTS.length + i;
      if (used.has(k)) continue;
      const [dx, dy] = FALLBACK_MEAL_SPOTS[i], gx = prey.x + dx, gy = prey.y + dy;
      if (clearLine(state.map, prey.x, prey.y, gx, gy)) { used.add(k); return [gx, gy]; }
    }
    for (const r of [1.0, 1.4]) {
      for (let i = 0; i < 12; i++) {
        const k = 100 + Math.round(r * 100) + i;
        if (used.has(k)) continue;
        const a = (i * TAU) / 12, gx = prey.x + Math.cos(a) * r, gy = prey.y + Math.sin(a) * r;
        if (clearLine(state.map, prey.x, prey.y, gx, gy)) { used.add(k); return [gx, gy]; }
      }
    }
    return [o.x, o.y];
  };
  for (const o of diners) {
    const spot = pick(o);
    if (o === d) return spot;
  }
  return [d.x, d.y];
}

function waitingForMeal(list, d, prey) {
  if (prey.stateTicks >= MEAL_WAIT_TICKS || !(isLion(d) || d.species === 'cub')) return false;
  return list.some((o) => prideMember(o, d) && o.preyId === prey.id && o.state !== 'eat' && o.state !== 'alert');
}

function beginEating(d, prey) {
  setState(d, 'eat', 800 + Math.floor(animalRand(d) * 500));
  stand(d);
  faceTo(d, prey.x, prey.y);
}

function startSharedMeal(list, d, prey) {
  beginEating(d, prey);
  if (!(isLion(d) || d.species === 'cub')) return;
  for (const o of list) {
    if (o !== d && prideMember(o, d) && o.preyId === prey.id && o.state === 'alert') beginEating(o, prey);
  }
}

function waitForMeal(state, d, prey) {
  const food = carcassOf(state, prey);
  if (!food || food.amount <= CARCASS_LEFT) { endMeal(d); return; }
  stand(d);
  faceTo(d, prey.x, prey.y);
  if (!waitingForMeal(state.civGame, d, prey)) startSharedMeal(state.civGame, d, prey);
}

function goToMeal(state, d, prey) {
  d.timer -= 1;
  const food = carcassOf(state, prey);
  if (d.timer <= 0 || !food || food.amount <= CARCASS_LEFT) { endMeal(d); return; }
  const dist = distance(d, prey), social = isLion(d) || d.species === 'cub';
  let gx, gy;
  if (social) {
    [gx, gy] = mealSpotFor(state, d, prey);
  } else {
    const ang = d.id * 2.4;
    gx = prey.x + Math.cos(ang) * 0.85;
    gy = prey.y + Math.sin(ang) * 0.85;
    if (!isPassableLand(state.map, gx, gy)) { gx = prey.x; gy = prey.y; }
  }
  const left = Math.hypot(gx - d.x, gy - d.y);
  const arrived = social ? (left < 0.06 || (left < 0.25 && d.timer < 300)) : (left < 0.06 || (dist < 0.9 && d.timer < 1500));
  if (arrived) {
    if (social && waitingForMeal(state.civGame, d, prey)) {
      setState(d, 'alert', 0);
      stand(d);
      faceTo(d, prey.x, prey.y);
    } else {
      startSharedMeal(state.civGame, d, prey);
    }
    return;
  }
  if (!stepToLand(state.map, d, gx, gy, PROWL_SPEED)) endMeal(d);
}

function eat(state, d, prey) {
  // Reserve the shared meal while others arrive, but never wait indefinitely for a blocked cat.
  if (waitingForMeal(state.civGame, d, prey)) {
    faceTo(d, prey.x, prey.y);
    return;
  }
  d.timer -= 1;
  if (d.stateTicks % EAT_STEP === 0) {
    const food = carcassOf(state, prey);
    if (!food || food.amount <= CARCASS_LEFT) { endMeal(d); return; }
    food.amount = Math.max(CARCASS_LEFT, food.amount - EAT_RATE * EAT_STEP);
  }
  faceTo(d, prey.x, prey.y);
  if (d.timer <= 0) endMeal(d);
}

/**
 * Hunting and eating for one cat or cub that nobody disturbs.
 * @returns {boolean} true when this tick is used up; false when it only grazes, rests or wanders
 */
export function tickHunter(state, d) {
  const hunter = CAT_SPECIES.has(d.species);
  if (d.preyId != null) {
    const prey = getCivDeer(state, d.preyId);
    if (prey && prey.state === 'dead') {
      if (d.state === 'eat') eat(state, d, prey);
      else if (d.state === 'attack') strikeDeer(state, d, prey);
      else if (d.state === 'walk') goToMeal(state, d, prey);
      else if (d.state === 'alert') waitForMeal(state, d, prey);
      else if (d.state === 'graze' || d.state === 'rest') {
        d.timer -= 1;
        if (d.timer <= 0) setState(d, 'walk', MEAL_WALK_TICKS);
      } else setState(d, 'walk', MEAL_WALK_TICKS);
      return true;
    }
    if (!prey) { // eaten or harvested up
      if (d.state === 'eat') endMeal(d);
      else if (hunter) endHunt(d, d.state === 'chase');
      else { d.preyId = null; setState(d, 'graze', 40); }
      return true;
    }
    if (d.state === 'chase') chase(state, d, prey);
    else if (d.state === 'attack') strikeDeer(state, d, prey);
    else approach(state, d, prey);
    return true;
  }
  if (d.state === 'stalk' || d.state === 'chase' || d.state === 'eat' || d.state === 'attack') setState(d, 'graze', 30); // damaged save
  if (!hunter) return false;
  if (!isLion(d) && d.stateTicks % 40 === 39 && d.state !== 'alert' && giveWay(state, d)) return true;
  const { hungry, stamina } = CAT_TRAITS[d.species];
  if (d.hunger < hungry || d.wary > 0 || d.stamina < stamina * 0.9 || d.stateTicks % 20 || (d.state !== 'graze' && d.state !== 'rest')) return false;
  return leadsHunt(state.civGame, d) && planHunt(state, d);
}

/* ---- people ---- */
/** A unit has just hit this animal. A cat turns on it for a while, and one grown pride mate close by helps. */
export function noteAnimalStruck(state, d, unit) {
  if (!isAlive(d) || d.raid || !CAT_SPECIES.has(d.species) || d.foeId != null || d.foeRest > 0) return;
  startFight(d, unit, FIGHT_TICKS);
  if (!isLion(d)) return;
  let helper = null, bestDist = HELP_RADIUS;
  for (const o of state.civGame) {
    if (!o || o === d || !isLion(o) || o.herdId !== d.herdId || !isAlive(o)) continue;
    if (o.foeId != null) return; // one helper at a time
    const dist = distance(o, unit);
    if (o.foeRest > 0 || dist > bestDist) continue;
    bestDist = dist;
    helper = o;
  }
  if (!helper) return;
  startFight(helper, unit, HELP_TICKS + Math.ceil(bestDist / PROWL_SPEED));
  if (bestDist > SPRING_RANGE) setState(helper, 'walk', 0); // comes to its mate's side first
}

function startFight(d, unit, ticks) {
  d.foeId = unit.id;
  d.foeTicks = ticks;
  d.preyId = null;
  d.cornerTicks = 0;
  d.defensiveSwipeTicks = 0;
  setState(d, 'alert', 12);
  stand(d);
  faceTo(d, unit.x, unit.y);
}

function breakOff(d, foe) {
  d.foeId = null;
  d.foeTicks = 0;
  d.foeRest = FIGHT_REST;
  if (!foe) { setState(d, 'graze', 40); return; }
  const dist = distance(d, foe) || 1;
  startFlee(d, (d.x - foe.x) / dist, (d.y - foe.y) / dist);
  d.timer = 60;
}

const isReachable = (u) => !!u && u.action !== 'dead' && u.hp > 0 && u.insideBuildingId == null && u.embarkedIn == null;

/**
 * The fight with the person in foeId, if any: face them, spring, pause, and break off when they are gone, out of
 * reach or time is up. Only a helper walks: to the attacker of its pride mate, and only while the attack goes on.
 * @returns {boolean} true while fighting
 */
export function tickFight(state, d) {
  if (d.foeRest > 0) d.foeRest -= 1;
  if (d.foeId == null) return false;
  const foe = getCivUnit(state, d.foeId), coming = d.state === 'walk';
  d.foeTicks -= 1;
  if (!isReachable(foe)) { breakOff(d, null); return true; }
  const dist = distance(d, foe);
  if (d.state === 'attack') {
    d.timer -= 1;
    if (d.stateTicks >= 3 && d.stateTicks <= BLOW_TICK) lunge(state.map, d, foe, LUNGE_SPEED, 0.8);
    else stand(d);
    if (d.stateTicks === BLOW_TICK && distance(d, foe) <= PERSON_REACH) hurtPerson(state, d, foe);
    if (d.timer <= 0) setState(d, 'alert', FIGHT_PAUSE);
  } else if (d.foeTicks <= 0 || dist > (coming ? HELP_RADIUS + 1 : FIGHT_LEASH) || (coming && foe.targetDeerId == null)) {
    breakOff(d, foe);
    return true;
  } else if (coming && dist > SPRING_RANGE) {
    steer(state.map, d, Math.atan2(foe.y - d.y, foe.x - d.x), PROWL_SPEED);
  } else {
    stand(d);
    if (coming) setState(d, 'alert', 6);
    else if (d.timer > 0) d.timer -= 1;
    else if (dist <= SPRING_RANGE) setState(d, 'attack', ATTACK_TICKS);
  }
  faceTo(d, foe.x, foe.y);
  return true;
}

function hurtPerson(state, d, unit) {
  const armor = (Number(CIV_UNIT_BY_ID[unit.typeId]?.armor) || 0) + getFactionTechMultipliers(state, unit.factionId).armorBonus;
  let dmg = Math.max(1, CAT_TRAITS[d.species].damage - armor);
  if (campaignMatch(state)) {
    const vsWild = getPassiveProfile(getCivFaction(state, unit.factionId), unit.typeId).bonusVsWildlife || 0;
    if (vsWild > 0) dmg = Math.max(1, Math.round(dmg / (1 + vsWild)));
  }
  applyAnimalDamage(state, unit, dmg);
}

/** Is there no way out? A way out is dry for more than a tile and has nobody standing in it. */
function isTrapped(map, d) {
  for (let k = 0; k < 8; k++) {
    const cx = Math.cos((k * TAU) / 8), cy = Math.sin((k * TAU) / 8);
    if (!isPassableLand(map, d.x + cx * 0.5, d.y + cy * 0.5) || !isPassableLand(map, d.x + cx * 1.2, d.y + cy * 1.2)) continue;
    if (!nearestPerson(d.x + cx * 0.9, d.y + cy * 0.9, 0.75)) return false;
  }
  return true;
}

/** Someone stands right before a cat that has had no way out for a while: it strikes once. */
export function noteCornered(state, d, person, dist) {
  if (!person || dist > CORNER_RADIUS || d.foeRest > 0 || person.role === 'naval' || person.role === 'air_ai') { d.cornerTicks = 0; return false; }
  if (d.stateTicks % CORNER_STEP === 0) d.cornerTicks = isTrapped(state.map, d) ? d.cornerTicks + CORNER_STEP : 0;
  if (d.cornerTicks < CORNER_TICKS) return false;
  startFight(d, person, CORNERED_FIGHT_TICKS);
  return true;
}
