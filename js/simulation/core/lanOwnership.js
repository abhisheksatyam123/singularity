/**
 * Single authoritative ownership gate for LAN RTS matches (`state.civLan`).
 *
 * Pure module: zero DOM, zero net/UI/renderer imports.
 * Consulted exclusively by `commandBus.js` inside `executeCommand` when
 * `state.civLan` is set. Outside LAN matches it is never invoked.
 */

import { isLivingVillager } from '../civ/economy/campaignBuilders.js';

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** `reason` is what the civ interface shows, `error` what the others show. */
const deny = (error) => ({ ok: false, reason: error, error });

function findSeatFaction(state, factionId) {
  if (!Number.isInteger(factionId)) return null;
  const seats = state?.civLan?.seats;
  if (!Array.isArray(seats)) return null;
  if (!seats.some((s) => s && s.factionId === factionId)) return null;
  const factions = state?.civFactions;
  if (!Array.isArray(factions)) return null;
  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (f && f.id === factionId) return f;
  }
  return null;
}

function getUnit(state, id) {
  if (id == null || !Array.isArray(state?.civUnits)) return null;
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (u && u.id === id) return u;
  }
  return null;
}

function getBuilding(state, id) {
  if (id == null || !Array.isArray(state?.civBuildings)) return null;
  for (let i = 0; i < state.civBuildings.length; i++) {
    const b = state.civBuildings[i];
    if (b && b.id === id) return b;
  }
  return null;
}

function checkOwnedUnit(state, id, fid, label = 'unit') {
  const u = getUnit(state, id);
  if (!u || u.action === 'dead' || (Number.isFinite(u.hp) && u.hp <= 0)) {
    return deny('Unknown or dead ' + label + ': ' + String(id));
  }
  if (u.factionId !== fid) return deny('Foreign ' + label + ': ' + String(id));
  return null;
}

/**
 * Units of a group order. A living unit of somebody else refuses the whole order. Units that died while the order was
 * on its way drop out, so that one death does not cancel the order of an army.
 */
function ownedUnits(state, ids, fid) {
  if (!Array.isArray(ids)) return { err: deny('Missing unit list') };
  const units = new Map();
  for (const u of state.civUnits) if (u.action !== 'dead' && u.hp > 0) units.set(u.id, u);
  const own = [];
  for (const id of ids) {
    const u = units.get(id);
    if (!u) continue;
    if (u.factionId !== fid) return { err: deny('Foreign unit: ' + String(id)) };
    own.push(id);
  }
  return own.length ? { ids: own } : { err: deny('No living unit in the order') };
}

/** Rule for commands whose first argument is a unit list or an object with `unitIds`. */
function firstArgUnits(state, args, fid) {
  const obj = isPlainObject(args[0]) ? args[0] : null;
  const r = ownedUnits(state, obj ? obj.unitIds : args[0], fid);
  if (r.err) return r.err;
  return { ok: true, args: [obj ? { ...obj, unitIds: r.ids } : r.ids, ...args.slice(1)] };
}

function checkOwnedBuilding(state, id, fid, label = 'building') {
  const b = getBuilding(state, id);
  if (!b || (Number.isFinite(b.hp) && b.hp <= 0)) {
    return deny('Unknown or destroyed ' + label + ': ' + String(id));
  }
  if (b.factionId !== fid) return deny('Foreign ' + label + ': ' + String(id));
  return null;
}

/** Verify an explicit faction argument matches `fid`, or return a copy filling it in when absent. */
function enforceArgFaction(args, idx, fid) {
  const out = args.slice();
  while (out.length <= idx) out.push(undefined);
  const given = out[idx];
  if (given !== undefined && given !== null && given !== fid) {
    return { err: deny('Forged factionId: ' + String(given)) };
  }
  out[idx] = fid;
  return { args: out };
}

/** Verify an opts object's `factionId` matches `fid`, or return a copy with `factionId: fid`. */
function enforceOptsFaction(args, idx, fid) {
  const out = args.slice();
  while (out.length <= idx) out.push(undefined);
  const raw = out[idx];
  if (raw !== undefined && raw !== null && !isPlainObject(raw)) {
    return { err: deny('Invalid opts object') };
  }
  if (raw && raw.factionId !== undefined && raw.factionId !== null && raw.factionId !== fid) {
    return { err: deny('Forged opts.factionId: ' + String(raw.factionId)) };
  }
  out[idx] = raw ? { ...raw, factionId: fid } : { factionId: fid };
  return { args: out };
}

/**
 * Auditable table of ALL commands permitted in a LAN match (`state.civLan`).
 * Every other command of `COMMAND_ALLOWLIST` is refused: company, rail, city, settings, cheats, presets, automatic
 * commanders (campaign only) and diplomacy (everybody is at war until one is left).
 *
 * Each handler returns `{ ok: true, args }` or `{ ok: false, error }`.
 */
export const LAN_COMMAND_RULES = Object.freeze({
  // Construction & buildings
  civBuild: (state, args, fid) => {
    const r = enforceOptsFaction(args, 3, fid);
    if (r.err) return r.err;
    // Builders must be named: without them the game would pick from the local selection.
    if (!r.args[3].builderIds?.length) return deny('Select villagers first');
    const builders = ownedUnits(state, r.args[3].builderIds, fid);
    if (builders.err) return builders.err;
    const villagers = new Set(state.civUnits.filter(isLivingVillager).map((u) => u.id));
    r.args[3].builderIds = builders.ids.filter((id) => villagers.has(id));
    if (!r.args[3].builderIds.length) return deny('Select villagers first');
    return { ok: true, args: r.args };
  },
  civCancelBuilding: (state, args, fid) => {
    const err = checkOwnedBuilding(state, args[0], fid);
    if (err) return err;
    const r = enforceOptsFaction(args, 1, fid);
    return r.err ? r.err : { ok: true, args: [args[0], { factionId: fid }] }; // no other options: they change the refund
  },
  civTrain: (state, args, fid) => checkOwnedBuilding(state, args[0], fid) || { ok: true, args },
  civCancelTrain: (state, args, fid) => checkOwnedBuilding(state, args[0], fid) || { ok: true, args },
  civSetAutoQueue: (state, args, fid) => checkOwnedBuilding(state, args[0], fid) || { ok: true, args },
  civSetGateMode: (state, args, fid) => {
    const err = checkOwnedBuilding(state, args[0], fid);
    if (err) return err;
    const r = enforceOptsFaction(args, 2, fid);
    return r.err ? r.err : { ok: true, args: r.args };
  },
  civUngarrison: (state, args, fid) => checkOwnedBuilding(state, args[0], fid) || { ok: true, args },
  civSetRally: (state, args, fid) => checkOwnedBuilding(state, args[0], fid) || { ok: true, args },
  civSetRallyPoint: (state, args, fid) => {
    const bId = isPlainObject(args[0]) ? args[0].buildingId : args[0];
    return checkOwnedBuilding(state, bId, fid) || { ok: true, args };
  },

  // Units, orders, stances, formations (never fall back to civSelectedUnitIds!)
  civOrder: (state, args, fid) => {
    const order = args[1];
    if (!isPlainObject(order) || typeof order.type !== 'string') return deny('Invalid order');
    if (order.type === 'garrison') {
      const err = checkOwnedBuilding(state, order.buildingId, fid, 'garrison building');
      if (err) return err;
    }
    return firstArgUnits(state, args, fid);
  },
  civSetStance: firstArgUnits,
  civSetFormation: firstArgUnits,
  civEquipUnits: firstArgUnits,
  civTameAnimal: (state, args, fid) => {
    const r = enforceArgFaction(args, 2, fid);
    return r.err ? r.err : firstArgUnits(state, r.args, fid);
  },

  // Economy, livestock, armory, research, era
  civBarterTrade: (_state, args, fid) => {
    const r = enforceArgFaction(args, 3, fid);
    return r.err ? r.err : { ok: true, args: r.args };
  },
  civCultivateFarm: (_state, args, fid) => {
    const r = enforceArgFaction(args, 2, fid);
    return r.err ? r.err : { ok: true, args: r.args };
  },
  civBreedLivestock: (state, args, fid) => checkOwnedBuilding(state, args[0], fid) || { ok: true, args },
  civCancelBreed: (state, args, fid) => checkOwnedBuilding(state, args[0], fid) || { ok: true, args },
  civCraftGear: (state, args, fid) => checkOwnedBuilding(state, args[0], fid) || { ok: true, args },
  civCancelCraft: (state, args, fid) => checkOwnedBuilding(state, args[0], fid) || { ok: true, args },
  civClearCraftQueue: (state, args, fid) => checkOwnedBuilding(state, args[0], fid) || { ok: true, args },
  civSetArmoryTarget: (_state, args, fid) => {
    const r = enforceArgFaction(args, 2, fid);
    return r.err ? r.err : { ok: true, args: r.args };
  },
  civResearch: (_state, args, fid) => {
    const r = enforceArgFaction(args, 1, fid);
    return r.err ? r.err : { ok: true, args: r.args };
  },
  civResign: (_state, args, fid) => {
    const r = enforceArgFaction(args, 0, fid);
    return r.err ? r.err : { ok: true, args: r.args };
  },
  civAdvanceEra: (_state, args, fid) => {
    const r = enforceArgFaction(args, 0, fid);
    return r.err ? r.err : { ok: true, args: r.args };
  },

  civSpyAction: (state, args, fid) => {
    const spyId = isPlainObject(args[0]) ? args[0].spyId : args[0];
    return checkOwnedUnit(state, spyId, fid, 'spy') || { ok: true, args };
  },
  // Naval, air & missile specials
  civEmbarkUnit: (state, args, fid) => {
    const uId = isPlainObject(args[0]) ? args[0].unitId : args[0];
    const tId = isPlainObject(args[0]) ? args[0].transportId : args[1];
    const uErr = checkOwnedUnit(state, uId, fid, 'unit');
    if (uErr) return uErr;
    const tErr = checkOwnedUnit(state, tId, fid, 'transport');
    if (tErr) return tErr;
    return { ok: true, args };
  },
  civDisembarkTransport: (state, args, fid) => {
    const tId = isPlainObject(args[0]) ? args[0].transportId : args[0];
    return checkOwnedUnit(state, tId, fid, 'transport') || { ok: true, args };
  },
  civLaunchMissile: (state, args, fid) => {
    const siloId = isPlainObject(args[0]) ? args[0].siloId : args[0];
    return checkOwnedBuilding(state, siloId, fid, 'silo') || { ok: true, args };
  },
  civCarrierSortie: (state, args, fid) => {
    const carrierId = isPlainObject(args[0]) ? args[0].carrierId : args[0];
    return checkOwnedUnit(state, carrierId, fid, 'carrier') || { ok: true, args };
  },
});

export const LAN_ALLOWED_COMMANDS = Object.freeze(new Set(Object.keys(LAN_COMMAND_RULES)));

/**
 * Validate and normalize a command in a LAN match (`state.civLan`).
 * Returns `{ ok: true, args }` when permitted, or `{ ok: false, error }` without mutating state.
 */
export function authorizeLanCommand(state, cmd, args, factionId) {
  if (!Object.prototype.hasOwnProperty.call(LAN_COMMAND_RULES, cmd)) {
    return deny('Command not allowed in LAN match: ' + cmd);
  }
  const faction = findSeatFaction(state, factionId);
  if (!faction) {
    return deny('Invalid or missing LAN factionId: ' + String(factionId));
  }
  if (faction.defeatedTick != null) {
    return deny('Faction ' + factionId + ' has been defeated (spectator)');
  }
  return LAN_COMMAND_RULES[cmd](state, args, factionId);
}
