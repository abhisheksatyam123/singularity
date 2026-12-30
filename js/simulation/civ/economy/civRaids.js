/**
 * Raids: every few minutes a hungry pack of wolves, a pride or a tiger comes to the village and goes for villagers.
 *
 * A raid makes for the town over dry ground and falls on the nearest villager outside. It ends when one villager is
 * dead, when it is beaten back, or when it finds no way in: palisades stop animals and gates open only for people, so
 * a closed ring keeps the village safe. Soldiers near a raider go after it and return to their post; wolves and cats
 * turn away from more soldiers than they can take on. Villagers strike back when bitten, but lose alone.
 *
 * On each raider `raid = { ticks, path, wait, gone }`, on the world `civRaid = { at, id, alert, x, y, species }`.
 * Pure simulation module: no DOM, no clock, no Math.random.
 */
import { ATTACK_TICKS, CAT_SPECIES } from '../../../config/civ/wildlife.js';
import { CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';
import { applyAnimalDamage } from '../combat/civCombat.js';
import { getFactionTechMultipliers, issueUnitOrder } from '../units/civUnits.js';
import { animalRand, clearLine, distance, faceTo, getCivDeer, isAlive, isPassableLand, setState, settlementCenter, stand, startFlee, steer, stepToLand } from './civAnimals.js';
import { atan2, hypot } from '../../core/detMath.js';

const PLAYER = 1;
export const FIRST_RAID_TICKS = 40 * 240; // four minutes of peace at normal speed (40 ticks a second)
const RAID_GAP = 40 * 170, RAID_GAP_SPREAD = 40 * 110;
const RAID_TICKS = 40 * 100; // then the raiders lose interest
const WALLED_OUT_TICKS = 40 * 14; // how long they prowl outside a closed palisade
const MAX_DISTANCE = 45;
const ALERT_RANGE = 13; // from the middle of the town, or 7 from a villager
const SCENT = 9; // tiles at which a raider picks a villager
const GUARD_RANGE = 7; // tiles at which a soldier goes after a raider
const REACH = 1.05, BLOW_REACH = 1.4, BLOW_TICK = 10;
/** size: how many come. nerve: soldiers one of them stands up to. bite: damage before armour. rest: ticks between bites. */
const RAIDERS = Object.freeze({
  wolf: Object.freeze({ size: 3, nerve: 0.7, bite: 5, rest: 46, run: 0.064, trot: 0.036 }),
  tiger: Object.freeze({ size: 1, nerve: 1.6, bite: 9, rest: 44, run: 0.07, trot: 0.032 }),
  tigress: Object.freeze({ size: 1, nerve: 1.6, bite: 8, rest: 44, run: 0.07, trot: 0.032 }),
  lioness: Object.freeze({ size: 2, nerve: 1.2, bite: 7, rest: 46, run: 0.066, trot: 0.032 }),
});

const isOut = (u) => !!u && u.action !== 'dead' && u.action !== 'riding' && u.hp > 0 && u.insideBuildingId == null && u.embarkedIn == null;
const isVillager = (u) => isOut(u) && u.factionId === PLAYER && u.role === 'civilian';
const isGuard = (u) => isOut(u) && u.factionId === PLAYER && u.role !== 'civilian' && u.role !== 'naval' && u.role !== 'air_ai'
  && (Number(CIV_UNIT_BY_ID[u.typeId]?.attack) || 0) > 0;

function nearest(units, d, range, pred) {
  let best = null, bestDist = range;
  for (const u of units) {
    if (!pred(u)) continue;
    const dist = distance(u, d);
    if (dist < bestDist) { bestDist = dist; best = u; }
  }
  return best;
}

/** Called once a tick, before the animals move. */
export function planRaids(state) {
  if (!state.history10k?.enabled) return;
  const tick = state.tick || 0;
  const raid = state.civRaid ??= { at: tick + FIRST_RAID_TICKS, id: 0, alert: 0, x: 0, y: 0, species: '' };
  if (tick % 10 === 0) guard(state, raid);
  if (tick % 40 || tick < raid.at || state.civGame.some((d) => d?.raid && isAlive(d))) return;
  const town = settlementCenter(state), units = state.civUnits || [];
  let villagerCount = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u && u.factionId === PLAYER && u.typeId === 'villager' && u.action !== 'dead' && ++villagerCount >= 3) break;
  }
  if (villagerCount < 3) { raid.at = tick + 2400; return; }
  const lead = nearest(state.civGame, town, MAX_DISTANCE, (d) => d && RAIDERS[d.species] && isAlive(d) && d.hp > d.maxHp * 0.6
    && d.foeId == null && d.state !== 'eat' && distance(d, town) > 6);
  if (!lead) { raid.at = tick + 1200; return; }
  const pack = state.civGame.filter((d) => d && d.species === lead.species && d.herdId === lead.herdId && isAlive(d) && distance(d, lead) < 12);
  pack.sort((a, b) => distance(a, lead) - distance(b, lead) || a.id - b.id);
  for (const d of pack.slice(0, RAIDERS[lead.species].size)) {
    d.preyId = d.foeId = null;
    d.raid = { ticks: RAID_TICKS, path: null, wait: 0, gone: 0 };
    setState(d, 'walk', RAID_TICKS);
  }
  raid.id += 1;
  raid.species = lead.species;
  raid.at = tick + RAID_GAP + Math.floor(animalRand(lead) * RAID_GAP_SPREAD);
}

// Reusable scratch array for active raiders (zero allocation every 10 ticks when no raid is active).
const _raidersScratch = [];

/** Soldiers near a raider go after it; when it is gone everybody who fought returns to what they did. */
function guard(state, raid) {
  _raidersScratch.length = 0;
  const game = state.civGame;
  if (Array.isArray(game)) {
    for (let i = 0; i < game.length; i++) {
      const d = game[i];
      if (d?.raid && isAlive(d)) _raidersScratch.push(d);
    }
  }
  const raiders = _raidersScratch;
  const units = state.civUnits || [];
  if (raiders.length === 0) {
    let anyPosted = false;
    for (let i = 0; i < units.length; i++) {
      if (units[i]?.raidPost) { anyPosted = true; break; }
    }
    if (!anyPosted) return;
  }
  for (const u of units) {
    if (!u || u.factionId !== PLAYER || u.action === 'dead') continue;
    if (u.raidPost) {
      const foe = getCivDeer(state, u.targetDeerId);
      if (foe?.raid && isAlive(foe) && hypot(foe.x - u.raidPost.x, foe.y - u.raidPost.y) < GUARD_RANGE + 5) continue;
      standDown(state, u, foe);
    }
    if (!raiders.length || !isGuard(u) || u.targetUnitId != null || u.targetDeerId != null || u.targetBuildingId != null || u.forceMove === true) continue;
    const foe = nearest(raiders, u, GUARD_RANGE, () => true);
    if (!foe) continue;
    u.raidPost = { x: u.x, y: u.y };
    u.targetDeerId = foe.id;
  }
  // The alarm is raised once a raid, when the first animal is near enough to matter.
  if (!raiders.length || raid.alert === raid.id) return;
  const town = settlementCenter(state);
  for (const d of raiders) {
    if (distance(d, town) > ALERT_RANGE && !nearest(state.civUnits || [], d, 7, isVillager)) continue;
    raid.alert = raid.id;
    raid.x = d.x;
    raid.y = d.y;
    raiders.length = 0;
    return;
  }
  raiders.length = 0;
}

function standDown(state, u, foe) {
  const { x, y, work } = u.raidPost;
  delete u.raidPost;
  if (foe && u.targetDeerId === foe.id) u.targetDeerId = null;
  if (u.targetDeerId != null || u.targetUnitId != null) return;
  if (work) { // a villager takes up the interrupted job
    const site = work.building != null ? (state.civBuildings || []).find((b) => b.id === work.building && !b.completed && b.hp > 0) : null;
    if (site) issueUnitOrder(state, [u.id], { type: 'build', buildingId: site.id });
    else {
      u.action = 'idle';
      u.playerOrdered = false;
      if (work.resource != null) u.targetResourceId = work.resource;
    }
  } else if (hypot(u.x - x, u.y - y) > 1.5) issueUnitOrder(state, [u.id], { type: 'move', x, y });
  else u.action = 'idle';
}

let from = new Int32Array(0), queue = new Int32Array(0);
/** Tiles to walk from the animal to (x, y); when a palisade is in the way, to the spot nearest to it (`shut`). */
function wayTo(map, d, x, y) {
  const W = map.width | 0, H = map.height | 0, start = Math.floor(d.y) * W + Math.floor(d.x);
  if (from.length < W * H) { from = new Int32Array(W * H); queue = new Int32Array(W * H); }
  from.fill(-1, 0, W * H);
  let head = 0, tail = 0, best = start, bestDist = hypot(d.x - x, d.y - y);
  from[start] = start;
  queue[tail++] = start;
  while (head < tail && bestDist > 1) {
    const at = queue[head++], ax = at % W, ay = (at - ax) / W;
    const dist = hypot(ax + 0.2 - x, ay + 0.2 - y);
    if (dist < bestDist) { bestDist = dist; best = at; }
    for (let k = 0; k < 4; k++) {
      const nx = ax + (k === 0) - (k === 1), ny = ay + (k === 2) - (k === 3), to = ny * W + nx;
      if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1 || from[to] >= 0 || !isPassableLand(map, nx + 0.2, ny + 0.2)) continue;
      from[to] = at;
      queue[tail++] = to;
    }
  }
  const tiles = [];
  for (let at = best; at !== start; at = from[at]) tiles.push(at);
  return { tiles, shut: bestDist > 2.5, x, y };
}

/** One step along a way to (x, y). Returns true when that place cannot be reached. */
function goTo(state, d, x, y, speed) {
  const { map } = state, r = d.raid;
  if (!Array.isArray(map?.tiles) || clearLine(map, d.x, d.y, x, y)) {
    r.path = null;
    stepToLand(map, d, x, y, speed);
    return false;
  }
  if (!r.path || r.ticks % 120 === 0 || hypot(r.path.x - x, r.path.y - y) > 3) r.path = wayTo(map, d, x, y);
  const { tiles, shut } = r.path, W = map.width | 0;
  const cx = (i) => (tiles[i] % W) + 0.2, cy = (i) => Math.floor(tiles[i] / W) + 0.2;
  while (tiles.length > 1 && clearLine(map, d.x, d.y, cx(tiles.length - 2), cy(tiles.length - 2))) tiles.pop();
  const last = tiles.length - 1;
  if (last >= 0 && hypot(cx(last) - d.x, cy(last) - d.y) > 0.15) stepToLand(map, d, cx(last), cy(last), speed);
  else if (last > 0) tiles.pop();
  else stand(d);
  return shut;
}

function endRaid(d, awayFrom) {
  delete d.raid;
  d.wary = 1800; // no hunting, and no second raid at once
  if ('hunger' in d) d.hunger = 0;
  if ('foeRest' in d) d.foeRest = 400;
  const dist = awayFrom ? distance(d, awayFrom) || 1 : 1;
  setState(d, 'walk', 1);
  startFlee(d, awayFrom ? (d.x - awayFrom.x) / dist : d.fleeX, awayFrom ? (d.y - awayFrom.y) / dist : d.fleeY);
  d.timer = 160;
}

function callOff(state, d) {
  const town = settlementCenter(state);
  for (const o of state.civGame) if (o?.raid && o.herdId === d.herdId && isAlive(o)) { o.raid.gone = 260; o.preyId = null; o.raid.town = town; }
}

/** A bitten villager drops its work and hits back; guard() sends it back afterwards. */
function strikeBack(u, d) {
  if (u.role !== 'civilian' || u.typeId !== 'villager' || u.raidPost || u.targetUnitId != null || u.forceMove === true) return;
  u.raidPost = { x: u.x, y: u.y, work: { building: u.targetBuildingId ?? null, resource: u.targetResourceId ?? null } };
  u.targetBuildingId = null;
  u.targetDeerId = d.id;
}

function bite(state, d, u, traits) {
  const armor = (Number(CIV_UNIT_BY_ID[u.typeId]?.armor) || 0) + getFactionTechMultipliers(state, u.factionId).armorBonus;
  applyAnimalDamage(state, u, Math.max(1, traits.bite - armor));
  if (u.hp <= 0 || u.action === 'dead') callOff(state, d); // one is enough: they are gone before the next
  else strikeBack(u, d);
}

/** One tick of an animal on a raid. False for every other animal. */
export function tickRaider(state, d) {
  const r = d.raid;
  if (!r) return false;
  const traits = RAIDERS[d.species];
  if (!traits) { delete d.raid; return false; }
  const units = state.civUnits || [], town = settlementCenter(state);
  d.stateTicks += 1;
  if (d.wary > 0) d.wary -= 1;
  r.ticks -= 1;
  if (r.gone > 0) { // on the way out
    r.gone -= 1;
    setState(d, 'flee', 10);
    steer(state.map, d, atan2(d.y - town.y, d.x - town.x), traits.run * 0.9);
    if (r.gone === 0) endRaid(d, town);
    return true;
  }
  if (r.ticks <= 0) { callOff(state, d); return true; }
  if (r.wait > 0) r.wait -= 1;

  if (d.state === 'attack') {
    const u = units.find((o) => o && o.id === r.foe);
    d.timer -= 1;
    stand(d);
    if (u) faceTo(d, u.x, u.y);
    if (d.stateTicks === BLOW_TICK && isOut(u) && distance(d, u) <= BLOW_REACH) bite(state, d, u, traits);
    if (d.timer <= 0) { setState(d, 'alert', 0); r.wait = traits.rest; }
    return true;
  }

  // Too many soldiers, or badly hurt: the whole pack turns back.
  if (d.stateTicks % 10 === 0 || d.hp < d.maxHp * 0.35) {
    let soldiers = 0, mates = 0;
    for (const u of units) if (isGuard(u) && distance(u, d) < 5) soldiers += 1;
    for (const o of state.civGame) if (o?.raid && isAlive(o) && o.herdId === d.herdId && distance(o, d) < 7) mates += 1;
    if (d.hp < d.maxHp * 0.35 || soldiers > mates * traits.nerve + 0.5) { callOff(state, d); return true; }
  }

  // A soldier in its face comes first, then the nearest villager it can get at.
  let foe = nearest(units, d, 1.6, isGuard);
  if (!foe) foe = nearest(units, d, SCENT, isVillager);
  if (!foe) {
    if (distance(d, town) > 3.5 && !goTo(state, d, town.x, town.y + 2.2, traits.trot)) setState(d, 'walk', 100);
    else prowl(state, d);
    return true;
  }
  const dist = distance(d, foe);
  if (dist <= REACH && clearLine(state.map, d.x, d.y, foe.x, foe.y)) {
    stand(d);
    faceTo(d, foe.x, foe.y);
    if (r.wait > 0) setState(d, 'alert', 0);
    else { r.foe = foe.id; setState(d, 'attack', ATTACK_TICKS); }
    return true;
  }
  const close = dist < 4.5;
  if (goTo(state, d, foe.x, foe.y, close ? traits.run : traits.trot)) { prowl(state, d); return true; }
  r.shut = 0;
  setState(d, close ? 'chase' : CAT_SPECIES.has(d.species) ? 'stalk' : 'walk', 100);
  return true;
}

/** Shut out by a palisade (or nobody is out): wait about for a while, then give up. */
function prowl(state, d) {
  const r = d.raid;
  if (d.vx || d.vy) setState(d, 'walk', 100);
  else setState(d, 'alert', 0);
  r.shut = (r.shut || 0) + 1;
  if (r.shut > WALLED_OUT_TICKS) callOff(state, d);
}
