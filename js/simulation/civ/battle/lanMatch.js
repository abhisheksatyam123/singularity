/**
 * Fair, deterministic 2-to-8-player LAN RTS match builder.
 *
 * Pure simulation module: zero DOM, zero clock, zero Math.random, zero net imports.
 * Reuses `civBootstrap.js` helpers (`createFactionRecord`, `buildSettlementCore`,
 * `pickFairResourceRingSpots`, `spawnWoodGroveNode`, `spawnResourceNode`) without
 * duplicating settlement or resource placement logic.
 *
 * Shared contract (`state.civLan`):
 *   `{ seats: [{ factionId, name, color }], unitsPerSeat: 500 | 800 }`
 * Saved with the game, folded into `stateChecksum`, and never mutated after start.
 */

import { Game } from '../../core/game.js';
import { createMap } from '../../world/map.js';
import { createRng, hashSeed } from '../../core/rng.js';
import { cos, sin } from '../../core/detMath.js';
import { SAVE_VERSION } from '../../core/constants.js';
import { createCompany } from '../../company/economy.js';
import { initCivState, spawnCivUnit, assignResidentToHut, computeFactionPopStats } from '../units/civUnits.js';
import { initCivDiplomacy } from '../ai/civDiplomacy.js';
import { ensureCivTerritory } from '../world/civTerritory.js';
import { TileClass } from '../world/tileClass.js';
import {
  createFactionRecord,
  buildSettlementCore,
  pickFairResourceRingSpots,
  spawnWoodGroveNode,
  spawnResourceNode,
} from '../world/civBootstrap.js';
import { LAST_PLAYABLE_ERA } from '../../../config/progression/eraTable.js';
import { LAN_MAX_SEATS, LAN_MIN_SEATS, LAN_UNITS_PER_SEAT } from '../../../config/civ/lan.js';

export const LAN_DEFAULT_COLORS = Object.freeze([
  '#2563eb', '#dc2626', '#16a34a', '#d97706',
  '#9333ea', '#0891b2', '#db2777', '#65a30d',
]);

const START_STOCKPILE = Object.freeze({
  wood: 160,
  food: 160,
  stone: 80,
  gold: 40,
  iron: 0,
  oil: 0,
  science: 0,
  compute: 0,
});

/** Resources around every town: distance in tiles and first angle, measured from the way to the map centre. */
const TOWN_RESOURCES = Object.freeze([
  { type: 'wood', count: 4, minR: 6, maxR: 8, angle: 0.2 },
  { type: 'food', count: 4, minR: 6, maxR: 8, angle: 1.0, amount: 400 },
  { type: 'stone', count: 2, minR: 7, maxR: 9, angle: 2.3, amount: 600 },
  { type: 'gold', count: 2, minR: 8, maxR: 10, angle: 3.1, amount: 600 },
  { type: 'wood', count: 12, minR: 11, maxR: 14, angle: 0.1 },
  { type: 'food', count: 4, minR: 11, maxR: 13, angle: 0.7, amount: 800 },
  { type: 'iron', count: 2, minR: 11, maxR: 13, angle: 1.7, amount: 1500 },
  { type: 'stone', count: 2, minR: 12, maxR: 14, angle: 2.6, amount: 1500 },
  { type: 'gold', count: 2, minR: 12, maxR: 14, angle: 0.4, amount: 1500 },
]);

/** Default map size for a LAN match seat count. */
export function defaultLanMapSize(seatCount) {
  return seatCount <= 4 ? 112 : 160;
}

/** Validate and normalize `seats` list (2..8 unique factionIds in 1..8, sorted by factionId). */
function normalizeSeats(seats) {
  if (!Array.isArray(seats) || seats.length < LAN_MIN_SEATS || seats.length > LAN_MAX_SEATS) {
    throw new Error('LAN match requires ' + LAN_MIN_SEATS + '..' + LAN_MAX_SEATS + ' seats');
  }
  const seen = new Set();
  const out = [];
  for (let i = 0; i < seats.length; i++) {
    const raw = seats[i];
    const factionId = Number(raw?.factionId);
    if (!Number.isInteger(factionId) || factionId < 1 || factionId > LAN_MAX_SEATS) {
      throw new Error('Invalid LAN seat factionId: ' + String(raw?.factionId));
    }
    if (seen.has(factionId)) {
      throw new Error('Duplicate LAN seat factionId: ' + factionId);
    }
    seen.add(factionId);
    const name = typeof raw?.name === 'string' && raw.name.trim()
      ? raw.name.trim().slice(0, 40)
      : ('Player ' + factionId);
    const color = typeof raw?.color === 'string' && raw.color.trim()
      ? raw.color.trim().slice(0, 24)
      : LAN_DEFAULT_COLORS[(factionId - 1) % LAN_DEFAULT_COLORS.length];
    out.push({ factionId, name, color });
  }
  out.sort((a, b) => a.factionId - b.factionId);
  return out;
}

/**
 * Create a fair, deterministic LAN RTS match for 2..8 human factions.
 * Every seat receives identical Stone Age starting structures, 5 villagers,
 * stockpiles, and symmetric nearby wood/food/stone/gold rings on dry connected land.
 * All factions start at war with `isPlayer: true` and no AI takeover.
 * Normal skirmish tech/economy rules apply (never campaign rules for player 1).
 *
 * @param {{
 *   seats: Array<{ factionId: number, name?: string, color?: string }>,
 *   unitsPerSeat?: 500 | 800,
 *   mapSize?: number,
 *   seed?: number | string,
 * }} opts
 * @returns {Game}
 */
export function createLanMatch(opts = {}) {
  const seats = normalizeSeats(opts.seats);
  const unitsPerSeat = opts.unitsPerSeat === undefined ? 500 : Number(opts.unitsPerSeat);
  if (!LAN_UNITS_PER_SEAT.includes(unitsPerSeat)) {
    throw new Error('Invalid unitsPerSeat: ' + String(opts.unitsPerSeat) + ' (expected 500 or 800)');
  }

  const size = opts.mapSize === undefined ? defaultLanMapSize(seats.length) : Math.floor(Number(opts.mapSize));
  if (!Number.isInteger(size) || size < 64 || size > 512) {
    throw new Error('Invalid mapSize: ' + String(opts.mapSize) + ' (expected integer 64..512)');
  }

  const seed = opts.seed === undefined ? 1 : opts.seed;
  const state = {
    version: SAVE_VERSION,
    seed,
    rngState: hashSeed(seed),
    tick: 0,
    dayCounter: 0,
    date: { year: -8000, month: 0, day: 1 },
    map: createMap(size, size),
    towns: [],
    industries: [],
    stations: [],
    depots: [],
    vehicles: [],
    company: createCompany(),
    news: [],
    nextId: 1,
    settings: { civRtsMode: true },
    civRts: {
      wonderTimers: {},
      activeSkirmishPreset: 'lan_rts',
      activePreset: 'lan_rts',
      lastEra: LAST_PLAYABLE_ERA,
      lockedDiplomacy: true, // everybody is at war until one is left
    },
    civLan: {
      seats: seats.map((s) => ({ factionId: s.factionId, name: s.name, color: s.color })),
      unitsPerSeat,
    },
    civStats: {
      transitBoardings: 0,
      transitDeliveries: 0,
      transitCommerceGold: 0,
      transitCargoDelivered: 0,
      resourcesGathered: 0,
      unitsTrained: 0,
      battlesWon: 0,
      deerHunted: 0,
    },
  };

  initCivState(state);
  const rng = createRng(state);

  // Symmetric dry connected grass arena with identical starting ring radius.
  const centerX = size * 0.5;
  const centerY = size * 0.5;
  const ringRadius = Math.floor(size * 0.34);
  const angle0 = rng.next() * Math.PI * 2;
  const n = seats.length;

  const anchors = [];
  for (let i = 0; i < n; i++) {
    const seat = seats[i];
    const seatAngle = angle0 + (i / n) * Math.PI * 2;
    const ax = Math.max(12, Math.min(size - 15, Math.floor(centerX + cos(seatAngle) * ringRadius - 1)));
    const ay = Math.max(12, Math.min(size - 15, Math.floor(centerY + sin(seatAngle) * ringRadius - 1)));
    anchors.push({ seat, seatAngle, x: ax, y: ay });

    const faction = createFactionRecord({
      id: seat.factionId,
      name: seat.name,
      color: seat.color,
      isPlayer: true,
      capitalX: ax,
      capitalY: ay,
      stockpile: { ...START_STOCKPILE },
    });
    state.civFactions.push(faction);
  }

  initCivDiplomacy(state, { defaultState: 'war' });

  const used = new TileClass(size, size); // one resource per tile, also between neighbours
  // Place identical settlement cores, 5 villagers, and symmetric resource rings per seat.
  for (let i = 0; i < n; i++) {
    const { seat, seatAngle, x, y } = anchors[i];
    const anchor = { x, y };
    const { civicCenter, huts } = buildSettlementCore(state, seat.factionId, anchor);

    // 5 villagers symmetrically around Civic Center facing inward.
    for (let vi = 0; vi < 5; vi++) {
      const ang = seatAngle + Math.PI + (vi / 5) * Math.PI * 2;
      const vx = x + 1.5 + cos(ang) * 2.5;
      const vy = y + 1.5 + sin(ang) * 2.5;
      const hut = huts[vi % huts.length];
      const u = spawnCivUnit(state, {
        factionId: seat.factionId,
        typeId: 'villager',
        x: vx,
        y: vy,
        producer: civicCenter,
        homeBuildingId: hut ? hut.id : null,
      });
      if (u && hut && u.homeBuildingId !== hut.id) {
        assignResidentToHut(state, u, hut);
      }
    }

    const avoid = { x0: x - 4, y0: y - 4, x1: x + 6, y1: y + 6 };
    for (const r of TOWN_RESOURCES) {
      const spots = pickFairResourceRingSpots(state.map, x + 1, y + 1, r.count, r.minR, r.maxR, seatAngle + Math.PI + r.angle, used, avoid, r.type !== 'wood');
      for (const spot of spots) {
        if (r.type !== 'wood' || !spawnWoodGroveNode(state, spot.x, spot.y)) spawnResourceNode(state, r.type, spot.x, spot.y, r.amount);
      }
    }

    computeFactionPopStats(state, seat.factionId);
  }

  state.civGameSeeded = true; // no herds or predators at the start: they would favour the towns they stand near
  ensureCivTerritory(state);

  return new Game(state);
}
