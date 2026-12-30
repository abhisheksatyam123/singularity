/**
 * Species-specific interactive AI for the 13 new wildlife species:
 * - Group 1 (Domestication & Village Life): wolf, dog, sheep, horse, ox
 * - Group 2 (High-Stakes Stone Age Hunting): mammoth, bison
 * - Group 3 (Water & Shoreline Life): fish, crocodile
 * - Group 4 (Scavengers & Ecosystem): vulture, hyena
 * - Group 5 (Ambient & Micro-Interactions): snake, monkey
 *
 * Deterministic (uses each animal's own PRNG, never Math.random() or wall clock).
 */
import { ATTACK_TICKS, NEW_WORLD_SPECIES } from '../../../config/civ/wildlife.js';
import { LIVESTOCK } from '../../../config/civ/livestock.js';
import { animalRand, clearLine, distance, getCivDeer, isAlive, isPassableLand, killCivDeer, nearestPerson, setState, stand, steer, stepToLand as stepTowards, tileAt } from './civAnimals.js';
import { HERD_FLOOR, herdStrength } from './civPredators.js';
import { atan2, cos, hypot, sin } from '../../core/detMath.js';



const HEAVY_DEFENDERS = Object.freeze({
  mammoth: { dmg: 18, speed: 0.048, reach: 1.5, aggro: 9 },
  bison: { dmg: 11, speed: 0.058, reach: 1.3, aggro: 8 },
  ox: { dmg: 9, speed: 0.052, reach: 1.25, aggro: 7 },
});

const PREDATOR_THREATS = new Set(['wolf', 'hyena', 'lion', 'lioness', 'tiger', 'tigress', 'crocodile']);
const DOG_GUARD_THREATS = new Set(LIVESTOCK.dog.effects.threats);
const ATTACK_MID = Math.floor(ATTACK_TICKS * 0.5);
const WOLF_FEED_TICKS = 1800; // a wolf rests after a kill instead of hunting on without end
const CROC_FEED_TICKS = 1400; // the same for a crocodile
const CROC_PEOPLE_REST = 180; // after biting a villager a crocodile backs off for a while

/** New-world predators respect the same herd floor as the cats: a herd keeps its last grown deer. */
function canTakePrey(list, prey) {
  if (!isAlive(prey)) return false;
  if (prey.species === 'deer') return herdStrength(list, prey.herdId) > HERD_FLOOR;
  return true;
}

function isWaterTile(map, x, y) {
  const t = tileAt(map, x, y);
  return !!(t && (t.terrain === 'water' || t.terrain === 'deep_water' || t.water));
}

// Per-tick lightweight cache for whether any carcass/berry food nodes exist in state.civResources.
let _resCacheRef = null;
let _resCacheTick = -1;
let _resCacheLen = -1;
let _resHasCarcass = false;
let _resHasBerry = false;

function refreshFoodPresenceCache(state) {
  const res = state?.civResources;
  if (!Array.isArray(res) || res.length === 0) return false;
  const tick = Number.isFinite(state.tick) ? state.tick : -2;
  if (res === _resCacheRef && tick === _resCacheTick && res.length === _resCacheLen) return true;
  _resCacheRef = res;
  _resCacheTick = tick;
  _resCacheLen = res.length;
  let hasCarcass = false;
  let hasBerry = false;
  for (let i = 0; i < res.length; i++) {
    const r = res[i];
    if (!r || r.type !== 'food') continue;
    if (r.kind === 'carcass') {
      if (r.amount > 0) hasCarcass = true;
    } else if (r.kind !== 'bundle' && r.amount > 1) {
      hasBerry = true;
    }
    if (hasCarcass && hasBerry) break;
  }
  _resHasCarcass = hasCarcass;
  _resHasBerry = hasBerry;
  return true;
}

function nearestEntity(list, d, radius, pred) {
  let best = null;
  let bestD = radius;
  let bestD2 = radius * radius;
  const dx0 = d.x;
  const dy0 = d.y;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (!o || o === d) continue;
    const dx = o.x - dx0;
    if (dx >= bestD || dx <= -bestD) continue;
    const dy = o.y - dy0;
    if (dy >= bestD || dy <= -bestD) continue;
    const d2 = dx * dx + dy * dy;
    if (d2 >= bestD2) continue;
    if (!pred(o)) continue;
    bestD2 = d2;
    bestD = Math.sqrt(d2);
    best = o;
  }
  return best;
}

function nearestCarcass(state, d, radius) {
  if (!refreshFoodPresenceCache(state) || !_resHasCarcass) return null;
  const res = state.civResources;
  let best = null;
  let bestD = radius;
  let bestD2 = radius * radius;
  const dx0 = d.x;
  const dy0 = d.y;
  for (let i = 0; i < res.length; i++) {
    const r = res[i];
    if (!r || r.type !== 'food' || r.kind !== 'carcass' || !(r.amount > 0)) continue;
    const dx = r.x - dx0;
    if (dx >= bestD || dx <= -bestD) continue;
    const dy = r.y - dy0;
    if (dy >= bestD || dy <= -bestD) continue;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; bestD = Math.sqrt(d2); best = r; }
  }
  return best;
}

function nearestBerry(state, d, radius) {
  if (!refreshFoodPresenceCache(state) || !_resHasBerry) return null;
  const res = state.civResources;
  let best = null;
  let bestD = radius;
  let bestD2 = radius * radius;
  const dx0 = d.x;
  const dy0 = d.y;
  for (let i = 0; i < res.length; i++) {
    const r = res[i];
    if (!r || r.type !== 'food' || r.kind === 'carcass' || r.kind === 'bundle' || !(r.amount > 1)) continue;
    const dx = r.x - dx0;
    if (dx >= bestD || dx <= -bestD) continue;
    const dy = r.y - dy0;
    if (dy >= bestD || dy <= -bestD) continue;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; bestD = Math.sqrt(d2); best = r; }
  }
  return best;
}

function damageUnit(u, dmg) {
  if (!u || !(u.hp > 0)) return;
  const armor = Number(u.armor) || 0;
  u.hp = Math.max(0, u.hp - Math.max(1, dmg - armor));
}

function findLivingUnit(state, id) {
  const units = state?.civUnits;
  if (!Array.isArray(units) || id == null) return null;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u && u.id === id && u.action !== 'dead' && (Number(u.hp) || 0) > 0 && u.insideBuildingId == null && u.embarkedIn == null) {
      return u;
    }
  }
  return null;
}

function nearestDeterringDog(list, d) {
  let best = null, bestD = Infinity;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (!o || o.species !== 'dog' || !isAlive(o)) continue;
    const isOwned = o.ownerFactionId != null;
    const deterR = isOwned ? LIVESTOCK.dog.effects.deterRadius : 2.2;
    const dist = distance(d, o);
    if (dist < deterR && dist < bestD) {
      bestD = dist;
      best = { dog: o, speed: isOwned ? LIVESTOCK.dog.effects.deterSpeed : 0.072 };
    }
  }
  return best;
}

function wander(map, d, speed, allowWater = false) {
  if (d.timer > 0) d.timer -= 1;
  const dist = hypot(d.targetX - d.x, d.targetY - d.y);
  // The threat is gone or the destination was reached. Don't keep a running
  // or walking state while waiting out the remaining decision timer.
  if (d.state === 'flee' || (d.state === 'walk' && dist <= 0.2)) {
    setState(d, 'rest', Math.max(1, d.timer));
    stand(d);
    return;
  }
  if (d.state === 'walk' && dist > 0.2 && d.timer > 0) {
    const ok = allowWater ? stepWater(map, d, d.targetX, d.targetY, speed) : stepTowards(map, d, d.targetX, d.targetY, speed);
    if (ok) return;
    d.timer = 0;
  }
  if (d.timer <= 0) {
    if (d.state === 'walk') {
      setState(d, 'graze', 50 + Math.floor(animalRand(d) * 110));
      stand(d);
    } else {
      const ang = animalRand(d) * Math.PI * 2;
      const rad = 1.5 + animalRand(d) * 4.5;
      const tx = d.homeX + cos(ang) * rad;
      const ty = d.homeY + sin(ang) * rad;
      if (allowWater ? isWaterTile(map, tx, ty) : (isPassableLand(map, tx, ty) && clearLine(map, d.x, d.y, tx, ty))) {
        d.targetX = tx; d.targetY = ty;
        setState(d, 'walk', 80 + Math.floor(animalRand(d) * 140));
      } else {
        d.timer = 30;
      }
    }
  }
}

function stepWater(map, d, tx, ty, speed) {
  const dx = tx - d.x, dy = ty - d.y, len = hypot(dx, dy);
  if (!(len > 1e-4)) return false;
  const nx = d.x + (dx / len) * speed, ny = d.y + (dy / len) * speed;
  if (!isWaterTile(map, nx, ny)) return false;
  d.vx = nx - d.x; d.vy = ny - d.y;
  d.x = nx; d.y = ny;
  d.walkDist = (d.walkDist || 0) + speed;
  d.screenFace = (d.vx - d.vy) >= 0 ? 1 : -1;
  return true;
}

function fleeFrom(map, d, tx, ty, speed) {
  const dx = d.x - tx, dy = d.y - ty, len = hypot(dx, dy) || 1;
  const fx = d.x + (dx / len) * 5, fy = d.y + (dy / len) * 5;
  setState(d, 'flee', 45);
  steer(map, d, atan2(fy - d.y, fx - d.x), speed);
}

/** Tick one of the 13 new species. Returns true if handled. */
export function tickNewAnimal(state, d) {
  if (!NEW_WORLD_SPECIES.has(d.species)) return false;
  const map = state.map, list = state.civGame;
  d.stateTicks += 1;
  if (d.wary > 0) d.wary -= 1;

  // 1. Fish: stays strictly on water, swims and periodically leaps.
  if (d.species === 'fish') {
    if (d.state === 'chase' && d.stateTicks < 24) return true;
    if (d.wary === 0 && animalRand(d) < 0.012) {
      setState(d, 'chase', 24);
      d.wary = 160;
      stand(d);
      return true;
    }
    wander(map, d, 0.022, true);
    return true;
  }

  // 2. Camp / Owned Dog: stays near village, warns & chases away predators.
  if (d.species === 'dog') {
    const isOwned = d.ownerFactionId != null;
    const scanR = isOwned ? LIVESTOCK.dog.effects.guardRadius : 7.5;
    const deterR = isOwned ? LIVESTOCK.dog.effects.deterRadius : 2.2;
    const deterSpeed = isOwned ? LIVESTOCK.dog.effects.deterSpeed : 0.072;
    const pest = nearestEntity(list, d, scanR, (o) => isAlive(o) && o.ownerFactionId == null && (isOwned ? DOG_GUARD_THREATS.has(o.species) : (o.species === 'wolf' || o.species === 'hyena' || o.species === 'snake')));
    if (pest) {
      setState(d, 'chase', 40);
      stepTowards(map, d, pest.x, pest.y, 0.068);
      if (!pest.raid && !NEW_WORLD_SPECIES.has(pest.species) && distance(d, pest) < deterR) fleeFrom(map, pest, d.x, d.y, deterSpeed);
      return true;
    }
    const person = nearestPerson(d.x, d.y, 8);
    if (person && distance(d, person) > 2.4) {
      setState(d, 'walk', 40);
      stepTowards(map, d, person.x, person.y, 0.042);
      return true;
    }
    if (d.timer <= 0 && animalRand(d) < 0.35) {
      setState(d, 'rest', 80 + Math.floor(animalRand(d) * 100));
      stand(d);
      return true;
    }
    wander(map, d, 0.036);
    return true;
  }

  // 3. Heavy Herd Defenders (mammoth, bison, ox): fight back & rally herd when provoked.
  const heavy = HEAVY_DEFENDERS[d.species];
  if (heavy) {
    const provoked = d.hp < d.maxHp || d.foeTicks > 0;
    if (d.foeTicks > 0) d.foeTicks -= 1;
    if (provoked) {
      // Rally nearby herd mates (bison & mammoth defend together).
      if (d.species !== 'ox' && d.wary === 0) {
        d.wary = 80;
        for (let i = 0; i < list.length; i++) {
          const m = list[i];
          if (m && m !== d && m.herdId === d.herdId && isAlive(m) && distance(d, m) < 7) m.foeTicks = Math.max(m.foeTicks || 0, 140);
        }
      }
      const foe = nearestPerson(d.x, d.y, heavy.aggro);
      if (foe) {
        const dist = distance(d, foe);
        if (dist <= heavy.reach) {
          if (d.state !== 'attack') setState(d, 'attack', ATTACK_TICKS);
          stand(d);
          if (d.stateTicks === Math.floor(ATTACK_TICKS * 0.5)) damageUnit(foe, heavy.dmg);
          return true;
        }
        setState(d, 'chase', 30);
        stepTowards(map, d, foe.x, foe.y, heavy.speed);
        return true;
      }
    }
    wander(map, d, 0.022);
    return true;
  }

  // 4. Herdables (sheep, horse): flee predators, stay calm & gently herd near people/dogs.
  if (d.species === 'sheep' || d.species === 'horse') {
    const pred = nearestEntity(list, d, 7, (o) => isAlive(o) && PREDATOR_THREATS.has(o.species));
    if (pred) {
      fleeFrom(map, d, pred.x, pred.y, d.species === 'horse' ? 0.078 : 0.052);
      return true;
    }
    wander(map, d, d.species === 'horse' ? 0.036 : 0.024);
    return true;
  }

  // 5. Wolf: pack hunts deer & sheep; flees from camp dog; rests after a kill.
  if (d.species === 'wolf') {
    const dog = nearestEntity(list, d, 5.5, (o) => isAlive(o) && o.species === 'dog');
    if (dog) { fleeFrom(map, d, dog.x, dog.y, 0.072); return true; }
    if (d.state === 'attack') {
      d.timer -= 1;
      const prey = getCivDeer(state, d.preyId);
      if (prey && isAlive(prey)) {
        if (d.stateTicks <= ATTACK_MID) stepTowards(map, d, prey.x, prey.y, 0.06); // lunge with the fleeing prey
        else stand(d);
        if (d.stateTicks === ATTACK_MID && distance(d, prey) <= 1.6 && canTakePrey(list, prey)) {
          prey.hp -= 12;
          if (prey.hp <= 0) {
            killCivDeer(state, prey, false);
            d.preyId = null;
            d.wary = WOLF_FEED_TICKS;
          }
        }
      } else stand(d);
      if (d.timer <= 0) {
        d.preyId = null;
        if (d.wary > 0) setState(d, 'rest', d.wary);
        else setState(d, 'graze', 30);
      }
      return true;
    }
    if (d.wary > 0) { wander(map, d, 0.028); return true; }
    const prey = nearestEntity(list, d, 9, (o) => isAlive(o) && (o.species === 'deer' || o.species === 'sheep') && canTakePrey(list, o));
    if (prey) {
      const dist = distance(d, prey);
      if (dist <= 1.1) {
        d.preyId = prey.id;
        setState(d, 'attack', ATTACK_TICKS);
        stand(d);
        return true;
      }
      setState(d, dist < 3.5 ? 'chase' : 'stalk', 30);
      stepTowards(map, d, prey.x, prey.y, dist < 3.5 ? 0.066 : 0.026);
      return true;
    }
    wander(map, d, 0.034);
    return true;
  }

  // 6. Hyena: scavenges carcasses, flees from people/dogs.
  if (d.species === 'hyena') {
    const dog = nearestDeterringDog(list, d);
    if (dog && !d.raid) { fleeFrom(map, d, dog.dog.x, dog.dog.y, dog.speed); return true; }
    const person = nearestPerson(d.x, d.y, 4.5);
    if (person) { fleeFrom(map, d, person.x, person.y, 0.068); return true; }
    const food = nearestCarcass(state, d, 16);
    if (food) {
      if (distance(d, food) <= 1.2) {
        setState(d, 'eat', 60);
        stand(d);
        if (d.stateTicks > 0 && d.stateTicks % 30 === 0 && food.amount > 1) food.amount = Math.max(0, food.amount - 1);
        return true;
      }
      setState(d, 'stalk', 40);
      stepTowards(map, d, food.x, food.y, 0.044);
      return true;
    }
    wander(map, d, 0.032);
    return true;
  }

  // 7. Crocodile: ambushes prey or villagers who step too close, then backs off to digest.
  if (d.species === 'crocodile') {
    if (d.state === 'attack') {
      d.timer -= 1;
      stand(d);
      if (d.stateTicks === ATTACK_MID) {
        if (d.preyId != null) {
          const prey = getCivDeer(state, d.preyId);
          if (prey && isAlive(prey) && distance(d, prey) <= 1.5 && canTakePrey(list, prey)) {
            prey.hp -= 16;
            if (prey.hp <= 0) {
              killCivDeer(state, prey, false);
              d.wary = CROC_FEED_TICKS;
            }
          }
        } else if (d.foeId != null) {
          const unit = findLivingUnit(state, d.foeId);
          if (unit && distance(d, unit) <= 1.5) {
            damageUnit(unit, 8);
            d.wary = CROC_PEOPLE_REST;
          }
        }
      }
      if (d.timer <= 0) {
        d.preyId = null;
        d.foeId = null;
        if (d.wary > 0) setState(d, 'rest', d.wary);
        else setState(d, 'graze', 40);
      }
      return true;
    }
    if (d.wary > 0) { wander(map, d, 0.018); return true; }
    const victim = nearestPerson(d.x, d.y, 2.4)
      || nearestEntity(list, d, 3.0, (o) => isAlive(o) && (o.species === 'deer' || o.species === 'sheep') && canTakePrey(list, o));
    if (victim) {
      const dist = distance(d, victim);
      if (dist <= 1.25) {
        d.preyId = victim.species ? victim.id : null;
        d.foeId = victim.species ? null : victim.id;
        setState(d, 'attack', ATTACK_TICKS);
        stand(d);
        return true;
      }
      setState(d, 'stalk', 25);
      stepTowards(map, d, victim.x, victim.y, 0.05);
      return true;
    }
    wander(map, d, 0.018);
    return true;
  }

  // 8. Vulture: circles overhead, lands to eat near fresh carcasses, takes flight from people.
  if (d.species === 'vulture') {
    const person = nearestPerson(d.x, d.y, 4);
    if (person) { fleeFrom(map, d, person.x, person.y, 0.075); return true; }
    const food = nearestCarcass(state, d, 20);
    if (food) {
      if (distance(d, food) <= 1.4) {
        setState(d, 'eat', 70);
        stand(d);
        return true;
      }
      setState(d, 'walk', 40);
      stepTowards(map, d, food.x, food.y, 0.055);
      return true;
    }
    wander(map, d, 0.048);
    return true;
  }

  // 9. Snake: slithers in grass; strikes if a unit steps right onto it.
  if (d.species === 'snake') {
    if (d.state !== 'attack') {
      const dog = nearestDeterringDog(list, d);
      if (dog && !d.raid) { fleeFrom(map, d, dog.dog.x, dog.dog.y, dog.speed); return true; }
    }
    const person = nearestPerson(d.x, d.y, 1.15);
    if (person && d.wary === 0) {
      if (d.state !== 'attack') setState(d, 'attack', ATTACK_TICKS);
      stand(d);
      if (d.stateTicks === Math.floor(ATTACK_TICKS * 0.5)) {
        damageUnit(person, 4);
        d.wary = 120;
      }
      return true;
    }
    wander(map, d, 0.024);
    return true;
  }

  // 10. Monkey: steals berries from unattended bushes, scatters when villagers approach.
  if (d.species === 'monkey') {
    const person = nearestPerson(d.x, d.y, 4.2);
    if (person) { fleeFrom(map, d, person.x, person.y, 0.072); return true; }
    const bush = nearestBerry(state, d, 10);
    if (bush) {
      if (distance(d, bush) <= 1.1) {
        setState(d, 'eat', 50);
        stand(d);
        if (d.stateTicks > 0 && d.stateTicks % 40 === 0 && bush.amount > 1) bush.amount = Math.max(1, bush.amount - 1);
        return true;
      }
      setState(d, 'walk', 40);
      stepTowards(map, d, bush.x, bush.y, 0.046);
      return true;
    }
    wander(map, d, 0.038);
    return true;
  }

  return false;
}
