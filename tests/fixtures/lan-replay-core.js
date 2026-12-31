/**
 * Browser-safe deterministic cross-engine replay core (T1 gate for 8-player LAN lockstep).
 *
 * ZERO Node or Bun imports — runs identically in Bun, Chromium, Firefox, and WebKit.
 * Builds one packed start save (`game.serialize()`) covering:
 *  - 8 factions (1..6 human seats, 7..8 AI rivals)
 *  - melee, ranged, vehicles (battle_tank, armored_car, trade_cart, merchant_truck),
 *    aircraft (fighter_jet, attack_helicopter, autonomous_drone),
 *    ships (galley, frigate, battleship, transport_ship) on a central river
 *  - gathering villagers on trees & resource nodes, building, training
 *  - wildlife (`civGame`) active from the start save
 *  - formation orders (`line`, `wedge`, `box`, `scattered`) at multiple headings
 *  - 1,600 ticks with a mid-battle save/reload option at tick 800
 *
 * Every checkpoint hashes exact IEEE-754 float64 bits of all authoritative fields
 * (reusing the FNV-style 64-bit bit-mixing design of tests/sim-digest.mjs).
 */

import { Game } from '../../js/simulation/core/game.js';
import { initCivState, spawnCivUnit, placeCivBuilding } from '../../js/simulation/civ/units/civUnits.js';
import { initCivDiplomacy, setDiplomacyState } from '../../js/simulation/civ/ai/civDiplomacy.js';
import { seedCivGame } from '../../js/simulation/civ/economy/civHerds.js';
import { CIV_UNIT_BY_ID } from '../../js/config/civ/civUnits.js';
import { hypot as detHypot, sin as detSin, cos as detCos, atan2 as detAtan2, pow as detPow } from '../../js/simulation/core/detMath.js';

export const DEFAULT_TICKS = 1600;
export const DEFAULT_CHECKPOINT_INTERVAL = 100;
export const DEFAULT_RELOAD_TICK = 800;

// Exact float64 bit mixer (same design as tests/sim-digest.mjs).
const f64Buf = new Float64Array(1);
const u32Buf = new Uint32Array(f64Buf.buffer);

function floatBitsHex(v) {
  f64Buf[0] = v;
  // Little-endian u32Buf[1] is high word, u32Buf[0] is low word on x86/ARM64 LE.
  const hi = u32Buf[1] >>> 0;
  const lo = u32Buf[0] >>> 0;
  return hi.toString(16).padStart(8, '0') + lo.toString(16).padStart(8, '0');
}

function mixWord(h, w) {
  h = Math.imul(h ^ w, 0x01000193);
  return h ^ (h >>> 15);
}

function mixValue(h, v) {
  if (typeof v === 'number') {
    if (Number.isNaN(v)) return mixWord(h, 0x7ff80001);
    f64Buf[0] = v;
    return mixWord(mixWord(mixWord(h, 1), u32Buf[0]), u32Buf[1]);
  }
  if (v === null) return mixWord(h, 0);
  if (v === undefined) return mixWord(h, 3);
  if (typeof v === 'boolean') return mixWord(h, v ? 5 : 4);
  if (typeof v === 'string') {
    h = mixWord(h, 2);
    for (let i = 0; i < v.length; i++) h = mixWord(h, v.charCodeAt(i));
    return h;
  }
  if (Array.isArray(v)) {
    h = mixWord(h, 6);
    h = mixWord(h, v.length);
    for (let i = 0; i < v.length; i++) h = mixValue(h, v[i]);
    return h;
  }
  if (typeof v === 'object') {
    const keys = Object.keys(v).sort();
    h = mixWord(h, 7);
    h = mixWord(h, keys.length);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      h = mixValue(h, k);
      h = mixValue(h, v[k]);
    }
    return h;
  }
  return mixWord(h, 8);
}

export const AUTHORITATIVE_GROUPS = Object.freeze([
  'meta',
  'civUnits',
  'civBuildings',
  'civProjectiles',
  'civFactions',
  'civResources',
  'civTrees',
  'civGame',
  'civDiplomacy',
  'vehicles',
]);

const UNIT_FIELDS = [
  'id', 'factionId', 'typeId', 'x', 'y', 'vx', 'vy', 'hp', 'maxHp',
  'action', 'dir', 'targetUnitId', 'targetBuildingId', 'targetResourceId',
  'targetDeerId', 'targetX', 'targetY', 'postX', 'postY', 'attackCooldown',
  'lastAttackerId', 'waypoints', 'waypointIdx', 'guardChiefId', 'insideBuildingId',
  'embarkedIn', 'supplied', 'carryType', 'carryAmt', 'revealedToFactions',
  'attackMove', 'forceMove', 'playerOrdered', 'stance', 'kills', 'xp', 'rank',
];

const BUILDING_FIELDS = [
  'id', 'factionId', 'typeId', 'x', 'y', 'w', 'h', 'hp', 'maxHp',
  'completed', 'committed', 'buildProgress', 'trainQueue', 'residentIds',
  'garrisonIds', 'attackCooldown', 'rallyX', 'rallyY',
];

const FACTION_FIELDS = [
  'id', 'eraIndex', 'popCap', 'techVersion', 'unlockedTechs', 'activeResearch',
  'stockpile', 'tactics',
];

const RESOURCE_FIELDS = [
  'id', 'type', 'kind', 'x', 'y', 'amount', 'maxAmount', 'lastHarvestTick',
  'treeTileX', 'treeTileY',
];

const ANIMAL_FIELDS = [
  'id', 'species', 'x', 'y', 'vx', 'vy', 'hp', 'state', 'timer', 'rng',
  'preyId', 'stateTicks', 'stamina', 'hunger', 'wary', 'foeId', 'foeTicks',
  'foeRest', 'cornerTicks', 'carcassResourceId', 'walkDist', 'dir', 'screenFace',
];

const VEHICLE_FIELDS = [
  'id', 'ownerId', 'modelId', 'x', 'y', 'speed', 'state', 'orderIndex',
];

function sortedById(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return [];
  return arr.filter(Boolean).slice().sort((a, b) => {
    const ai = a.id, bi = b.id;
    if (ai === bi) return 0;
    if (typeof ai === 'number' && typeof bi === 'number') return ai - bi;
    return String(ai) < String(bi) ? -1 : 1;
  });
}

function hashFields(h, list, fields) {
  h = mixWord(h, list.length);
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    for (let f = 0; f < fields.length; f++) {
      const k = fields[f];
      // saveMigrate fills default embarkedIn: null on deserialized units.
      const v = k === 'embarkedIn' ? (item[k] ?? null) : item[k];
      h = mixValue(h, v);
    }
  }
  return h;
}

/**
 * Compute per-group exact float-bit 32-bit hashes for a simulation state.
 * @param {object} state
 * @returns {{ combined: string, groups: Record<string, string> }}
 */
export function computeStateDigest(state) {
  const groups = {};
  let seed = 0x811c9dc5 | 0;

  // 0. Meta
  let hm = seed;
  hm = mixValue(hm, state.tick);
  hm = mixValue(hm, state.rngState);
  hm = mixValue(hm, state.nextCivId);
  hm = mixValue(hm, state.nextId);
  groups.meta = (hm >>> 0).toString(16).padStart(8, '0');

  // 1. civUnits
  groups.civUnits = (hashFields(seed, sortedById(state.civUnits), UNIT_FIELDS) >>> 0).toString(16).padStart(8, '0');

  // 2. civBuildings
  groups.civBuildings = (hashFields(seed, sortedById(state.civBuildings), BUILDING_FIELDS) >>> 0).toString(16).padStart(8, '0');

  // 3. civProjectiles (all keys sorted)
  const projs = sortedById(state.civProjectiles);
  let hp = mixWord(seed, projs.length);
  for (let i = 0; i < projs.length; i++) hp = mixValue(hp, projs[i]);
  groups.civProjectiles = (hp >>> 0).toString(16).padStart(8, '0');

  // 4. civFactions
  groups.civFactions = (hashFields(seed, sortedById(state.civFactions), FACTION_FIELDS) >>> 0).toString(16).padStart(8, '0');

  // 5. civResources
  groups.civResources = (hashFields(seed, sortedById(state.civResources), RESOURCE_FIELDS) >>> 0).toString(16).padStart(8, '0');

  // 6. civTrees
  let ht = seed;
  if (state.civTrees && typeof state.civTrees === 'object') {
    const tKeys = Object.keys(state.civTrees).sort();
    ht = mixWord(ht, tKeys.length);
    for (let i = 0; i < tKeys.length; i++) {
      const k = tKeys[i];
      const rec = state.civTrees[k];
      ht = mixValue(ht, k);
      if (rec && typeof rec === 'object') {
        ht = mixValue(ht, rec.amount);
        ht = mixValue(ht, rec.maxAmount);
        ht = mixValue(ht, rec.stage);
        ht = mixValue(ht, rec.trees);
        ht = mixValue(ht, rec.lastHarvestTick);
        ht = mixValue(ht, rec.materializedId);
        ht = mixValue(ht, rec.cut);
      } else {
        ht = mixValue(ht, rec);
      }
    }
  }
  groups.civTrees = (ht >>> 0).toString(16).padStart(8, '0');

  // 7. civGame (wildlife)
  groups.civGame = (hashFields(seed, sortedById(state.civGame), ANIMAL_FIELDS) >>> 0).toString(16).padStart(8, '0');

  // 8. civDiplomacy
  groups.civDiplomacy = (mixValue(seed, state.civDiplomacy || {}) >>> 0).toString(16).padStart(8, '0');

  // 9. vehicles
  groups.vehicles = (hashFields(seed, sortedById(state.vehicles), VEHICLE_FIELDS) >>> 0).toString(16).padStart(8, '0');

  let combined = '';
  for (let i = 0; i < AUTHORITATIVE_GROUPS.length; i++) {
    combined += groups[AUTHORITATIVE_GROUPS[i]];
  }
  return { combined, groups };
}

function pickFields(obj, fields) {
  const out = {};
  for (let i = 0; i < fields.length; i++) {
    const k = fields[i];
    if (k === 'embarkedIn') out[k] = obj[k] ?? null;
    else if (obj[k] !== undefined) out[k] = obj[k];
  }
  return out;
}

/**
 * Capture a lightweight canonical snapshot of authoritative fields for exact diffing.
 * @param {object} state
 */
export function snapshotCanonical(state) {
  const trees = {};
  if (state.civTrees && typeof state.civTrees === 'object') {
    for (const k of Object.keys(state.civTrees).sort()) {
      const rec = state.civTrees[k];
      if (!rec || typeof rec !== 'object') { trees[k] = rec; continue; }
      trees[k] = {
        amount: rec.amount,
        maxAmount: rec.maxAmount,
        stage: rec.stage,
        trees: rec.trees,
        lastHarvestTick: rec.lastHarvestTick,
        materializedId: rec.materializedId,
        cut: rec.cut,
      };
    }
  }
  return {
    meta: {
      tick: state.tick,
      rngState: state.rngState,
      nextCivId: state.nextCivId,
      nextId: state.nextId,
    },
    civUnits: sortedById(state.civUnits).map((u) => pickFields(u, UNIT_FIELDS)),
    civBuildings: sortedById(state.civBuildings).map((b) => pickFields(b, BUILDING_FIELDS)),
    civProjectiles: sortedById(state.civProjectiles).map((p) => JSON.parse(JSON.stringify(p))),
    civFactions: sortedById(state.civFactions).map((f) => pickFields(f, FACTION_FIELDS)),
    civResources: sortedById(state.civResources).map((r) => pickFields(r, RESOURCE_FIELDS)),
    civTrees: trees,
    civGame: sortedById(state.civGame).map((a) => pickFields(a, ANIMAL_FIELDS)),
    civDiplomacy: JSON.parse(JSON.stringify(state.civDiplomacy || {})),
    vehicles: sortedById(state.vehicles).map((v) => pickFields(v, VEHICLE_FIELDS)),
  };
}

function valuesEqualExact(a, b) {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isNaN(a) && Number.isNaN(b)) return true;
    return floatBitsHex(a) === floatBitsHex(b);
  }
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!valuesEqualExact(a[i], b[i])) return false;
    return true;
  }
  const ak = Object.keys(a).sort();
  const bk = Object.keys(b).sort();
  if (ak.length !== bk.length) return false;
  for (let i = 0; i < ak.length; i++) {
    if (ak[i] !== bk[i]) return false;
    if (!valuesEqualExact(a[ak[i]], b[bk[i]])) return false;
  }
  return true;
}

function fmtVal(v) {
  if (typeof v === 'number') return v + ' (bits ' + floatBitsHex(v) + ')';
  return JSON.stringify(v);
}

/**
 * Find the first field difference between two canonical snapshots.
 * @returns {{ group: string, id: any, field: string, a: string, b: string } | null}
 */
export function diffCanonicalSnapshots(snapA, snapB) {
  // meta
  for (const k of ['tick', 'rngState', 'nextCivId', 'nextId']) {
    if (!valuesEqualExact(snapA.meta[k], snapB.meta[k])) {
      return { group: 'meta', id: null, field: k, a: fmtVal(snapA.meta[k]), b: fmtVal(snapB.meta[k]) };
    }
  }
  // array groups keyed by id
  const listGroups = [
    ['civUnits', UNIT_FIELDS],
    ['civBuildings', BUILDING_FIELDS],
    ['civFactions', FACTION_FIELDS],
    ['civResources', RESOURCE_FIELDS],
    ['civGame', ANIMAL_FIELDS],
    ['vehicles', VEHICLE_FIELDS],
  ];
  for (const [gName, fields] of listGroups) {
    const la = snapA[gName] || [];
    const lb = snapB[gName] || [];
    const mapB = new Map(lb.map((x) => [x.id, x]));
    const mapA = new Map(la.map((x) => [x.id, x]));
    const ids = [...new Set([...mapA.keys(), ...mapB.keys()])].sort((x, y) => Number(x) - Number(y));
    for (const id of ids) {
      const ia = mapA.get(id);
      const ib = mapB.get(id);
      if (!ia || !ib) {
        return { group: gName, id, field: '(presence)', a: ia ? 'present' : 'missing', b: ib ? 'present' : 'missing' };
      }
      for (const f of fields) {
        if (!valuesEqualExact(ia[f], ib[f])) {
          return { group: gName, id, field: f, a: fmtVal(ia[f]), b: fmtVal(ib[f]) };
        }
      }
    }
  }
  // projectiles (compare all sorted keys)
  {
    const ma = new Map((snapA.civProjectiles || []).map((x) => [x.id, x]));
    const mb = new Map((snapB.civProjectiles || []).map((x) => [x.id, x]));
    const ids = [...new Set([...ma.keys(), ...mb.keys()])].sort((x, y) => Number(x) - Number(y));
    for (const id of ids) {
      const pa = ma.get(id);
      const pb = mb.get(id);
      if (!pa || !pb) {
        return { group: 'civProjectiles', id, field: '(presence)', a: pa ? 'present' : 'missing', b: pb ? 'present' : 'missing' };
      }
      const keys = [...new Set([...Object.keys(pa), ...Object.keys(pb)])].sort();
      for (const k of keys) {
        if (!valuesEqualExact(pa[k], pb[k])) {
          return { group: 'civProjectiles', id, field: k, a: fmtVal(pa[k]), b: fmtVal(pb[k]) };
        }
      }
    }
  }
  // civTrees
  {
    const keys = [...new Set([...Object.keys(snapA.civTrees || {}), ...Object.keys(snapB.civTrees || {})])].sort();
    for (const k of keys) {
      const ta = snapA.civTrees[k];
      const tb = snapB.civTrees[k];
      if (!valuesEqualExact(ta, tb)) {
        return { group: 'civTrees', id: k, field: '(record)', a: fmtVal(ta), b: fmtVal(tb) };
      }
    }
  }
  // civDiplomacy
  if (!valuesEqualExact(snapA.civDiplomacy, snapB.civDiplomacy)) {
    return { group: 'civDiplomacy', id: null, field: '(map)', a: fmtVal(snapA.civDiplomacy), b: fmtVal(snapB.civDiplomacy) };
  }
  return null;
}

/**
 * Build the deterministic 8-faction packed start save and scripted order list.
 * Calling this once produces a single JSON string that all engines deserialize identically.
 *
 * @returns {{ startSave: string, orders: Array<{ tick: number, cmd: string, args: any[] }>, summary: object }}
 */
export function buildLanReplayFixture() {
  const g = Game.create({ scenario: 'human_history_10k', seed: 12345 });
  const s = g.state;
  const map = s.map;
  const w = map.width;
  const h = map.height;

  // Build deterministic open arena with a north-south river strip in the center (for ships).
  // Leave some grass/forest tiles along the outer rim for wildlife & tree gathering.
  const midX = Math.floor(w * 0.5);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = map.tiles[y * w + x];
      const isRiver = x >= midX - 4 && x < midX + 4 && y >= 10 && y < h - 10;
      t.terrain = isRiver ? 'water' : 'grass';
      t.isWater = isRiver;
      t.water = isRiver;
      t.height = 0;
      t.road = 0;
      t.rail = 0;
      t.building = null;
      t.owner = null;
      t.trees = 0;
      if ('deposit' in t) t.deposit = null;
    }
  }
  // Add small forest patches near human spawns for villager wood gathering.
  const treeSpots = [];
  for (const [fx, fy] of [[18, 18], [18, h - 22], [w - 22, 18], [w - 22, h - 22]]) {
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const tx = fx + dx;
        const ty = fy + dy;
        const t = map.tiles[ty * w + tx];
        t.terrain = 'forest';
        t.trees = 3;
        treeSpots.push([tx, ty]);
      }
    }
  }

  // Non-campaign skirmish mode: unlocks all eras/units/vehicles/ships/aircraft and runs civRivalAi on !isPlayer factions.
  s.civRts = { wonderTimers: {}, activeSkirmishPreset: 'lan_replay_8p', activePreset: 'lan_replay_8p' };
  s.settings.civRtsMode = true;
  s.civFactions = [];
  s.civBuildings = [];
  s.civUnits = [];
  s.civResources = [];
  s.civProjectiles = [];
  s.civFloatingEvents = [];
  s.civSelectedUnitIds = [];
  s.civTrees = {};
  s.civGame = [];
  s.civGameSeeded = false;
  s.civNewAnimalsSeeded = false;
  s.civDiplomacy = {};
  initCivState(s);

  const bases = [
    [14, 14], // 1 (human)
    [14, h - 20], // 2 (human)
    [w - 20, 14], // 3 (human)
    [w - 20, h - 20], // 4 (human)
    [midX - 18, Math.floor(h * 0.5) - 6], // 5 (human)
    [midX + 14, Math.floor(h * 0.5) - 6], // 6 (human)
    [midX - 18, 14], // 7 (AI rival)
    [midX + 14, h - 20], // 8 (AI rival)
  ];

  const colors = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899', '#84cc16'];
  for (let i = 0; i < 8; i++) {
    const id = i + 1;
    const [bx, by] = bases[i];
    s.civFactions.push({
      id,
      name: 'Faction ' + id,
      color: colors[i],
      isPlayer: id <= 6, // 7 & 8 run civRivalAi!
      eraIndex: 8,
      unlockedTechs: ['wheel_and_chariotry', 'sailing_shipwrighting'], // market, shipyard
      activeResearch: null,
      popCap: 0,
      stockpile: { wood: 1200, food: 1200, stone: 800, gold: 1200, iron: 800, oil: 800, science: 200, compute: 0 },
      capitalX: bx + 1.5,
      capitalY: by + 1.5,
    });
  }

  initCivDiplomacy(s, { defaultState: 'war' });
  for (let a = 1; a <= 8; a++) {
    for (let b = a + 1; b <= 8; b++) {
      setDiplomacyState(s, a, b, 'war');
    }
  }
  // One alliance pair + one neutral pair for diplomacy diversity.
  setDiplomacyState(s, 1, 5, 'alliance');
  setDiplomacyState(s, 2, 6, 'peace');

  const squads = {};
  const builders = {};
  const gatherers = {};
  const barracks = {};
  const ships = {};
  const aircraft = {};

  for (let i = 0; i < 8; i++) {
    const fid = i + 1;
    const [bx, by] = bases[i];
    placeCivBuilding(s, { factionId: fid, typeId: 'civic_center', x: bx, y: by, completed: true });
    placeCivBuilding(s, { factionId: fid, typeId: 'arcology', x: bx + 4, y: by, completed: true });
    const brk = placeCivBuilding(s, { factionId: fid, typeId: 'barracks', x: bx, y: by + 4, completed: true });
    barracks[fid] = brk.id;
    placeCivBuilding(s, { factionId: fid, typeId: 'market', x: bx + 4, y: by + 4, completed: true });

    // Local resource nodes for gathering
    const stoneRes = { id: s.nextCivId++, type: 'stone', x: bx + 1.5, y: by - 1.5, amount: 500, maxAmount: 500 };
    const foodRes = { id: s.nextCivId++, type: 'food', x: bx + 3.5, y: by - 1.5, amount: 500, maxAmount: 500 };
    const goldRes = { id: s.nextCivId++, type: 'gold', x: bx + 5.5, y: by - 1.5, amount: 500, maxAmount: 500 };
    s.civResources.push(stoneRes, foodRes, goldRes);

    // Villagers: 2 gatherers + 1 builder
    const v1 = spawnCivUnit(s, { factionId: fid, typeId: 'villager', x: bx + 1.2, y: by - 0.8 });
    const v2 = spawnCivUnit(s, { factionId: fid, typeId: 'villager', x: bx + 3.2, y: by - 0.8 });
    const v3 = spawnCivUnit(s, { factionId: fid, typeId: 'villager', x: bx + 5.2, y: by - 0.8 });
    gatherers[fid] = { v1: v1.id, v2: v2.id, stone: stoneRes.id, food: foodRes.id, gold: goldRes.id };
    builders[fid] = v3.id;

    // Trade cart/vehicle
    const cartType = i % 2 === 0 ? 'trade_cart' : 'merchant_truck';
    if (CIV_UNIT_BY_ID[cartType]) {
      spawnCivUnit(s, { factionId: fid, typeId: cartType, x: bx + 2.5, y: by + 3.5 });
    }

    // Combat squad: melee + ranged + armor vehicles
    const types = ['clubman', 'spearman', 'swordsman', 'archer', 'rifleman', 'armored_car', 'battle_tank', 'artillery'];
    squads[fid] = [];
    for (let u = 0; u < types.length; u++) {
      const tid = types[u];
      if (!CIV_UNIT_BY_ID[tid]) continue;
      const sx = bx + (u % 4) * 1.1;
      const sy = by + 7 + Math.floor(u / 4) * 1.1;
      const unit = spawnCivUnit(s, { factionId: fid, typeId: tid, x: sx, y: sy });
      if (unit) squads[fid].push(unit.id);
    }

    // Aircraft (factions 1..6)
    if (fid <= 6) {
      const airType = fid % 3 === 0 ? 'fighter_jet' : fid % 3 === 1 ? 'attack_helicopter' : 'autonomous_drone';
      if (CIV_UNIT_BY_ID[airType]) {
        const a = spawnCivUnit(s, { factionId: fid, typeId: airType, x: bx + 2.0, y: by + 2.0 });
        if (a) aircraft[fid] = a.id;
      }
    }
  }

  // Ships in the central river channel (factions 1..4)
  const shipDefs = [
    [1, 'galley', midX - 2, 22],
    [1, 'transport_ship', midX - 1, 24],
    [2, 'frigate', midX + 1, 28],
    [3, 'battleship', midX - 2, h - 28],
    [4, 'frigate', midX + 1, h - 24],
    [4, 'galley', midX + 2, h - 22],
  ];
  for (const [fid, tid, sx, sy] of shipDefs) {
    if (!CIV_UNIT_BY_ID[tid]) continue;
    const ship = spawnCivUnit(s, { factionId: fid, typeId: tid, x: sx + 0.5, y: sy + 0.5 });
    if (ship) {
      if (!ships[fid]) ships[fid] = [];
      ships[fid].push(ship.id);
    }
  }

  // Seed deterministic wildlife across the map (deer, predators, new-world species).
  seedCivGame(s);

  // One packed start save shared verbatim by every engine!
  const startSave = g.serialize();

  // Fixed list of deterministic commands executed via game.executeCommand(cmd, args).
  // Includes gathering, building, training, naval moves, air sorties, diplomacy flips,
  // and formation orders at several distinct angles (line, wedge, box, scattered).
  const orders = [
    // Gather orders (trees + stone/food nodes)
    { tick: 2, cmd: 'civOrder', args: [[gatherers[1].v1], { type: 'gather', resourceId: gatherers[1].stone }] },
    { tick: 2, cmd: 'civOrder', args: [[gatherers[1].v2], { type: 'gather', treeTileX: treeSpots[0][0], treeTileY: treeSpots[0][1] }] },
    { tick: 3, cmd: 'civOrder', args: [[gatherers[2].v1], { type: 'gather', resourceId: gatherers[2].food }] },
    { tick: 3, cmd: 'civOrder', args: [[gatherers[2].v2], { type: 'gather', treeTileX: treeSpots[6][0], treeTileY: treeSpots[6][1] }] },
    { tick: 4, cmd: 'civOrder', args: [[gatherers[3].v1], { type: 'gather', resourceId: gatherers[3].gold }] },
    { tick: 4, cmd: 'civOrder', args: [[gatherers[4].v1], { type: 'gather', resourceId: gatherers[4].stone }] },

    // Building orders (for human factions 1..4)
    { tick: 5, cmd: 'civBuild', args: ['mud_hut', bases[0][0] + 8, bases[0][1] + 2, { factionId: 1, builderIds: [builders[1]] }] },
    { tick: 5, cmd: 'civBuild', args: ['watch_tower', bases[1][0] + 8, bases[1][1] + 2, { factionId: 2, builderIds: [builders[2]] }] },
    { tick: 6, cmd: 'civBuild', args: ['mud_hut', bases[2][0] - 4, bases[2][1] + 2, { factionId: 3, builderIds: [builders[3]] }] },
    { tick: 6, cmd: 'civBuild', args: ['palisade_wall', bases[3][0] - 4, bases[3][1] + 2, { factionId: 4, builderIds: [builders[4]] }] },

    // Training orders
    { tick: 10, cmd: 'civTrain', args: [barracks[1], 'spearman'] },
    { tick: 10, cmd: 'civTrain', args: [barracks[2], 'archer'] },
    { tick: 12, cmd: 'civTrain', args: [barracks[3], 'spearman'] },
    { tick: 12, cmd: 'civTrain', args: [barracks[4], 'clubman'] },

    // Formation orders at several non-cardinal angles (exercises sin/cos/atan2/hypot heavily!)
    // Heading ~37 deg (line)
    { tick: 20, cmd: 'civOrder', args: [squads[1], { type: 'attack_move', x: midX - 10, y: Math.floor(h * 0.5) - 4, formation: 'line' }] },
    // Heading ~-53 deg (wedge)
    { tick: 20, cmd: 'civOrder', args: [squads[2], { type: 'attack_move', x: midX - 10, y: Math.floor(h * 0.5) + 4, formation: 'wedge' }] },
    // Heading ~143 deg (box)
    { tick: 22, cmd: 'civOrder', args: [squads[3], { type: 'attack_move', x: midX + 10, y: Math.floor(h * 0.5) - 4, formation: 'box' }] },
    // Heading ~-127 deg (scattered)
    { tick: 22, cmd: 'civOrder', args: [squads[4], { type: 'attack_move', x: midX + 10, y: Math.floor(h * 0.5) + 4, formation: 'scattered' }] },
    // Cross-map flanking moves for 5 & 6
    { tick: 25, cmd: 'civOrder', args: [squads[5], { type: 'attack_move', x: midX - 14, y: 20, formation: 'wedge' }] },
    { tick: 25, cmd: 'civOrder', args: [squads[6], { type: 'attack_move', x: midX + 14, y: h - 22, formation: 'line' }] },

    // Ship moves inside the river channel (converging naval skirmish!)
    { tick: 30, cmd: 'civOrder', args: [ships[1], { type: 'attack_move', x: midX - 1, y: 34 }] },
    { tick: 30, cmd: 'civOrder', args: [ships[2], { type: 'attack_move', x: midX + 0.5, y: 24 }] },
    { tick: 32, cmd: 'civOrder', args: [ships[3], { type: 'attack_move', x: midX - 1, y: Math.floor(h * 0.5) }] },
    { tick: 32, cmd: 'civOrder', args: [ships[4], { type: 'attack_move', x: midX + 1, y: Math.floor(h * 0.5) }] },

    // Aircraft attack-move sweeps across the center
    { tick: 40, cmd: 'civOrder', args: [[aircraft[1]], { type: 'attack_move', x: midX + 12, y: Math.floor(h * 0.5) + 2 }] },
    { tick: 40, cmd: 'civOrder', args: [[aircraft[2]], { type: 'attack_move', x: midX + 10, y: 26 }] },
    { tick: 42, cmd: 'civOrder', args: [[aircraft[3]], { type: 'attack_move', x: midX - 10, y: h - 26 }] },
    { tick: 42, cmd: 'civOrder', args: [[aircraft[4]], { type: 'attack_move', x: midX - 12, y: 24 }] },
    { tick: 44, cmd: 'civOrder', args: [[aircraft[5]], { type: 'attack_move', x: midX + 16, y: 18 }] },
    { tick: 44, cmd: 'civOrder', args: [[aircraft[6]], { type: 'attack_move', x: midX - 16, y: h - 18 }] },

    // Mid-match stance & formation redirect (non-cardinal angle)
    { tick: 420, cmd: 'civSetStance', args: [squads[1], 'violent'] },
    { tick: 450, cmd: 'civOrder', args: [squads[1], { type: 'attack_move', x: midX - 14, y: Math.floor(h * 0.5) + 12, formation: 'wedge' }] },
    { tick: 500, cmd: 'civOrder', args: [squads[2], { type: 'attack_move', x: midX - 12, y: 26, formation: 'line' }] },
    { tick: 600, cmd: 'civSetDiplomacy', args: [2, 6, 'war'] },
    { tick: 900, cmd: 'civTrain', args: [barracks[1], 'rifleman'] },
    { tick: 900, cmd: 'civTrain', args: [barracks[3], 'archer'] },
    { tick: 1100, cmd: 'civOrder', args: [squads[3], { type: 'attack_move', x: midX + 14, y: h - 24, formation: 'box' }] },
    { tick: 1200, cmd: 'civSetDiplomacy', args: [1, 5, 'war'] },
  ];

  return {
    startSave,
    orders,
    summary: {
      factions: s.civFactions.length,
      aiRivals: s.civFactions.filter((f) => !f.isPlayer).length,
      units: s.civUnits.length,
      buildings: s.civBuildings.length,
      resources: s.civResources.length,
      animals: s.civGame.length,
      mapSize: w + 'x' + h,
      orderCount: orders.length,
      saveBytes: startSave.length,
    },
  };
}

/**
 * Run a deterministic replay from a packed start save and ordered commands.
 *
 * @param {{
 *   startSave: string,
 *   orders: Array<{ tick: number, cmd: string, args: any[] }>,
 *   ticks?: number,
 *   checkpointInterval?: number,
 *   reloadAtTick?: number | null,
 *   captureSnapshotAt?: number[] | null,
 * }} opts
 */
export function runLanReplay(opts) {
  const ticks = opts.ticks ?? DEFAULT_TICKS;
  const interval = opts.checkpointInterval ?? DEFAULT_CHECKPOINT_INTERVAL;
  const reloadAt = opts.reloadAtTick ?? null;
  const captureSet = opts.captureSnapshotAt ? new Set(opts.captureSnapshotAt) : null;

  let game = Game.deserialize(opts.startSave);
  const byTick = new Map();
  for (const ord of opts.orders) {
    let list = byTick.get(ord.tick);
    if (!list) { list = []; byTick.set(ord.tick, list); }
    list.push(ord);
  }

  const checkpoints = [];
  const snapshots = {};
  const cmdErrors = [];
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  // Checkpoint 0 (exact state right after deserializing startSave)
  checkpoints.push({ tick: 0, ...computeStateDigest(game.state) });
  if (captureSet && captureSet.has(0)) snapshots[0] = snapshotCanonical(game.state);

  for (let step = 1; step <= ticks; step++) {
    const due = byTick.get(step);
    if (due) {
      for (let i = 0; i < due.length; i++) {
        const ord = due[i];
        const res = game.executeCommand(ord.cmd, ord.args);
        if (res && res.ok === false) {
          cmdErrors.push({ tick: step, cmd: ord.cmd, reason: res.reason || res.error || 'failed' });
        }
      }
    }

    game.step();

    if (reloadAt !== null && step === reloadAt) {
      game = Game.deserialize(game.serialize());
    }

    if (step % interval === 0 || step === ticks) {
      checkpoints.push({ tick: step, ...computeStateDigest(game.state) });
    }
    if (captureSet && captureSet.has(step)) {
      snapshots[step] = snapshotCanonical(game.state);
    }
  }

  const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return {
    checkpoints,
    snapshots,
    cmdErrors,
    elapsedMs: Math.round(elapsedMs * 10) / 10,
    endStats: {
      tick: game.state.tick,
      units: game.state.civUnits.length,
      aliveUnits: game.state.civUnits.filter((u) => u && u.action !== 'dead').length,
      buildings: game.state.civBuildings.length,
      projectiles: game.state.civProjectiles.length,
      animals: game.state.civGame.length,
      treeRecords: Object.keys(game.state.civTrees || {}).length,
    },
  };
}

/**
 * Direct IEEE-754 bit-exact probe of Math functions used by the simulation.
 * Returns per-function input count and array of 16-hex-char float64 bit strings
 * so any cross-engine comparison can count and locate every single differing bit.
 */
export function runMathDeterminismProbe() {
  const angles = [];
  for (let i = -200; i <= 200; i++) {
    angles.push(i * 0.03141592653589793);
    angles.push(i * 0.3712345678901234);
  }
  // High-angle values like golden-angle unit separation & large orbit counters
  for (let k = 1; k <= 120; k++) {
    angles.push(k * 2.399963229728653);
    angles.push(k * 17.32050807568877);
  }

  const pairs = [];
  for (let i = -40; i <= 40; i += 4) {
    for (let j = -40; j <= 40; j += 8) {
      pairs.push([i * 0.137, j * 0.271]);
    }
  }
  // Game-specific extremes (tiny separations, tile boundaries, large maps)
  pairs.push(
    [0, 0], [1e-12, -1e-12], [1e-8, 3e-9], [0.62, 0.92], [1.4142135623730951, 1.7320508075688772],
    [112.5, 112.5], [224.25, -0.75], [1e6, 1e-6], [3.141592653589793, 2.718281828459045],
  );

  const powInputs = [];
  for (let k = 0; k <= 100; k++) powInputs.push([0.9, k]);
  for (let n = 1; n <= 40; n++) powInputs.push([n, 0.7]);
  for (const [b, e] of [[1.05, 13.7], [0.95, 29.3], [2, 0.5], [1.1, 42], [0.5, 10.25], [3.7, 1.33]]) {
    powInputs.push([b, e]);
  }

  const expInputs = [];
  for (let i = -100; i <= 100; i++) expInputs.push(i * 0.173);
  expInputs.push(0, -1e-7, 1e-7, 0.6931471805599453, -0.6931471805599453, 1, -1, 10, -10);

  const sqrtInputs = [];
  for (let i = 0; i <= 250; i++) sqrtInputs.push(i * 0.193 + (i % 7) * 1e-5);
  sqrtInputs.push(0, 1e-16, 1e-8, 2, 3, 5, 0.62 * 0.62, 0.92 * 0.92, 112 * 112 + 112 * 112);

  const pack = (arr) => arr.map(floatBitsHex);
  const hashBits = (bitsArr) => {
    let h = 0x811c9dc5 | 0;
    for (let i = 0; i < bitsArr.length; i++) h = mixValue(h, bitsArr[i]);
    return (h >>> 0).toString(16).padStart(8, '0');
  };

  const results = {
    'det.sin': { inputs: angles.map((a) => 'det.sin(' + a + ')'), bits: pack(angles.map((a) => detSin(a))) },
    'det.cos': { inputs: angles.map((a) => 'det.cos(' + a + ')'), bits: pack(angles.map((a) => detCos(a))) },
    'det.atan2': { inputs: pairs.map(([y, x]) => 'det.atan2(' + y + ',' + x + ')'), bits: pack(pairs.map(([y, x]) => detAtan2(y, x))) },
    'det.hypot': { inputs: pairs.map(([x, y]) => 'det.hypot(' + x + ',' + y + ')'), bits: pack(pairs.map(([x, y]) => detHypot(x, y))) },
    'det.pow': { inputs: powInputs.map(([b, e]) => 'det.pow(' + b + ',' + e + ')'), bits: pack(powInputs.map(([b, e]) => detPow(b, e))) },
    'Math.sqrt': { inputs: sqrtInputs.map((x) => 'sqrt(' + x + ')'), bits: pack(sqrtInputs.map((x) => Math.sqrt(x))) },
    'Math.sin': { inputs: angles.map((a) => 'sin(' + a + ')'), bits: pack(angles.map((a) => Math.sin(a))) },
    'Math.cos': { inputs: angles.map((a) => 'cos(' + a + ')'), bits: pack(angles.map((a) => Math.cos(a))) },
    'Math.atan2': { inputs: pairs.map(([y, x]) => 'atan2(' + y + ',' + x + ')'), bits: pack(pairs.map(([y, x]) => Math.atan2(y, x))) },
    'Math.hypot': { inputs: pairs.map(([x, y]) => 'hypot(' + x + ',' + y + ')'), bits: pack(pairs.map(([x, y]) => Math.hypot(x, y))) },
    'Math.pow': { inputs: powInputs.map(([b, e]) => 'pow(' + b + ',' + e + ')'), bits: pack(powInputs.map(([b, e]) => Math.pow(b, e))) },
    'Math.exp': { inputs: expInputs.map((x) => 'exp(' + x + ')'), bits: pack(expInputs.map((x) => Math.exp(x))) },
  };
  for (const k of Object.keys(results)) {
    results[k].count = results[k].bits.length;
    results[k].hash = hashBits(results[k].bits);
  }
  return results;
}
