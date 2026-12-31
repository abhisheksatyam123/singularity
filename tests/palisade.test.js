// Protects palisade neighbor joining without parallel rungs, gate end-only connections and 3-tile rotated gate replacement.
// Covers palisade.js, civUnits.js, civTick.js and civRaids.js.
import { test, expect } from 'bun:test';
import { Game } from '../js/simulation/core/game.js';
import { LINK, gateFootprint, wallLinks } from '../js/config/civ/palisade.js';
import { placeCivBuilding, spawnCivUnit, issueUnitOrder } from '../js/simulation/civ/units/civUnits.js';
import { tickCivRts } from '../js/simulation/civ/world/civTick.js';
import { FIRST_RAID_TICKS } from '../js/simulation/civ/economy/civRaids.js';
import { fillAnimalFields } from '../js/config/civ/wildlife.js';
import { isPassableLand, gatherFences } from '../js/simulation/civ/economy/civAnimals.js';

const wall = (x, y) => ({ typeId: 'palisade_wall', x, y });

/** The campaign on level grass, five villagers round the town, no animals and no resources. */
function village() {
  const g = Game.create({ wilderness10k: true, civRtsMode: true, scenario: 'human_history_10k', seed: 7 }), st = g.state;
  for (const t of st.map.tiles) { t.terrain = 'grass'; t.height = 1; delete t.river; delete t.waterH; delete t.deposit; }
  st.civGame = [];
  st.civResources = [];
  st.civTrees = {};
  const cc = st.civBuildings.find((b) => b.typeId === 'civic_center'), c = { x: cc.x + 1.5, y: cc.y + 1.5 };
  const men = st.civUnits.filter((u) => u.typeId === 'villager');
  men.forEach((u, i) => { u.x = c.x - 2 + i; u.y = c.y + 3; });
  const hold = () => men.forEach((u) => { if (u.action === 'idle') u.playerOrdered = true; }); // nobody sleeps or wanders off
  hold();
  return { g, st, cc, c, men, run(n, each) { for (let i = 0; i < n; i++) { st.tick += 1; tickCivRts(st); hold(); each?.(); } } };
}

function pack(st, species, x, y, n, hp) {
  for (let i = 0; i < n; i++) {
    const d = {
      id: 90000 + i, species, x: x + i * 0.7, y, vx: 0, vy: 0, hp, maxHp: hp, state: 'graze', timer: 500, stateTicks: 0, wary: 0, homeX: x, homeY: y,
      herdId: 206, targetX: x, targetY: y, fleeX: 1, fleeY: 0, dir: 0, screenFace: 1, walkDist: 0, antlers: false, size: 1, seed01: 0.4, rng: 77 + i, carcassResourceId: null,
    };
    fillAnimalFields(d);
    st.civGame.push(d);
  }
}
const raidNow = (st) => { st.civRaid = { at: 0, id: 0, alert: 0, x: 0, y: 0, species: '' }; };
const alive = (men) => men.filter((u) => u.hp > 0 && u.action !== 'dead').length;

function ring(st, c, r, gateSide) {
  const x0 = Math.floor(c.x) - r, y0 = Math.floor(c.y) - r, n = 2 * r + 1, mid = Math.floor(c.x);
  for (let i = 0; i < n; i++) for (const [x, y] of [[x0 + i, y0], [x0 + i, y0 + n - 1], [x0, y0 + i], [x0 + n - 1, y0 + i]]) {
    if (gateSide && y === y0 + n - 1 && Math.abs(x - mid) <= 1) continue;
    if (!st.civBuildings.some((b) => b.typeId === 'palisade_wall' && b.x === x && b.y === y)) placeCivBuilding(st, { factionId: 1, typeId: 'palisade_wall', x, y, completed: true });
  }
  if (gateSide) placeCivBuilding(st, { factionId: 1, typeId: 'palisade_gate', x: mid - 1, y: y0 + n - 1, completed: true, orientation: 'x' });
  return { bottom: y0 + n - 1, mid };
}

test('walls join their neighbours, but lines side by side do not grow rungs', () => {
  const row = wallLinks([wall(0, 0), wall(1, 0), wall(2, 0)]);
  expect(row.get('1,0')).toBe(LINK.E | LINK.W);
  const two = wallLinks([0, 1, 2, 3].flatMap((x) => [wall(x, 0), wall(x, 1)]));
  expect(two.get('1,0')).toBe(LINK.E | LINK.W);
  expect(two.get('2,1')).toBe(LINK.E | LINK.W);
  const tee = wallLinks([wall(0, 0), wall(1, 0), wall(2, 0), wall(1, 1)]);
  expect(tee.get('1,0')).toBe(LINK.E | LINK.W | LINK.S);
});

test('a wall joins a gate at its ends only', () => {
  const links = wallLinks([wall(0, 0), { typeId: 'palisade_gate', x: 1, y: 0, w: 3, h: 1, orientation: 'x' }, wall(2, 1)]);
  expect(links.get('0,0')).toBe(LINK.E);
  expect(links.get('2,1')).toBe(0);
});

test('a gate takes three tiles, turns with the wall and replaces its segments', () => {
  const { g, st, c, men } = village(), x = Math.floor(c.x) + 6, y = Math.floor(c.y);
  st.civFactions[0].stockpile.wood = 500;
  for (let i = -2; i <= 2; i++) placeCivBuilding(st, { factionId: 1, typeId: 'palisade_wall', x, y: y + i, completed: true });
  const ids = [men[0].id];
  const r = g.civBuild('palisade_gate', x, y - 1, { builderIds: ids, orientation: 'y' });
  expect(r.ok).toBe(true);
  expect([r.building.w, r.building.h]).toEqual([1, 3]);
  expect(gateFootprint('x')).toEqual({ w: 3, h: 1 });
  expect(st.civBuildings.filter((b) => b.typeId === 'palisade_wall').length).toBe(2);
});

test('own people pass a closed ring through the gate, animals do not', () => {
  const { st, c, men, run } = village(), { bottom, mid } = ring(st, c, 6, true), u = men[2];
  issueUnitOrder(st, [u.id], { type: 'move', x: mid + 0.5, y: bottom + 3.5 });
  let crossed = null;
  run(900, () => { if (crossed === null && Math.floor(u.y) === bottom) crossed = Math.floor(u.x); });
  expect(u.y).toBeGreaterThan(bottom + 1);
  expect(crossed).toBe(mid);
  gatherFences(st);
  for (let i = -1; i <= 1; i++) expect(isPassableLand(st.map, mid + i + 0.5, bottom + 0.5)).toBe(false);
  expect(isPassableLand(st.map, mid + 0.5, bottom + 2.5)).toBe(true);
});

test('there is peace at first, then a wolf pack takes one villager and leaves', () => {
  const { st, c, men, run } = village();
  pack(st, 'wolf', c.x + 14, c.y, 3, 65);
  run(200);
  expect(st.civRaid.at).toBeGreaterThanOrEqual(FIRST_RAID_TICKS);
  expect(st.civGame.some((d) => d.raid)).toBe(false);
  raidNow(st);
  run(4000);
  expect(st.civRaid.alert).toBe(1);
  expect(alive(men)).toBe(4);
  expect(st.civGame.some((d) => d.raid)).toBe(false);
});

test('a closed palisade keeps every villager alive', () => {
  for (const [species, n, hp] of [['wolf', 3, 65], ['tiger', 1, 90], ['lioness', 2, 100]]) {
    const { st, c, men, run } = village();
    ring(st, c, 6, true);
    pack(st, species, c.x + 14, c.y, n, hp);
    raidNow(st);
    run(4200, () => { for (const d of st.civGame) if (d.state !== 'dead') expect(Math.max(Math.abs(d.x - c.x), Math.abs(d.y - c.y))).toBeGreaterThan(5.4); });
    expect(alive(men)).toBe(5);
  }
}, 30000);

test('hungry villagers do not go hunting wolves', () => {
  const { st, c, men } = village();
  st.civFactions[0].stockpile.food = 0;
  men.forEach((u) => { u.playerOrdered = false; });
  pack(st, 'wolf', c.x + 9, c.y, 1, 65);
  for (let i = 0; i < 400; i++) { st.tick += 1; tickCivRts(st); expect(men.some((u) => u.targetDeerId != null)).toBe(false); }
});

test('spearmen and clubmen drive a raid off without being told, and go back to their post', () => {
  for (const [species, n, hp] of [['wolf', 3, 65], ['tiger', 1, 90]]) {
    const { st, c, men, run } = village(), posts = [];
    for (let i = 0; i < 4; i++) {
      const u = spawnCivUnit(st, { factionId: 1, typeId: i % 2 ? 'clubman' : 'spearman', x: c.x + 3, y: c.y + 2 + i * 0.6 });
      posts.push([u, u.x, u.y]);
    }
    pack(st, species, c.x + 14, c.y, n, hp);
    raidNow(st);
    let fought = false;
    run(4500, () => { fought ||= posts.some(([u]) => u.targetDeerId != null); });
    expect(fought).toBe(true);
    expect(alive(men)).toBe(5);
    for (const [u, x, y] of posts) if (u.action !== 'dead') { expect(u.targetDeerId).toBeNull(); expect(Math.hypot(u.x - x, u.y - y)).toBeLessThan(4); }
  }
}, 30000);

test('a crew spreads along a wall and nobody is lost in it', () => {
  const { g, st, c, men, run } = village(), y = Math.floor(c.y) + 7, x0 = Math.floor(c.x) - 3, ids = men.map((u) => u.id);
  st.civFactions[0].stockpile.wood = 500;
  for (let i = 0; i < 6; i++) expect(g.civBuild('palisade_wall', x0 + i, y, { builderIds: ids }).ok).toBe(true);
  let ticks = 0;
  const done = () => st.civBuildings.filter((b) => b.typeId === 'palisade_wall').every((b) => b.completed);
  while (!done() && ticks < 6000) { run(1); ticks += 1; }
  expect(ticks).toBeGreaterThan(500);
  expect(ticks).toBeLessThan(3000);
  run(200);
  expect(men.every((u) => u.insideBuildingId == null && u.action === 'idle')).toBe(true);
  for (const u of men) expect(Math.floor(u.y) === y && u.x >= x0 && u.x < x0 + 6).toBe(false);
});
