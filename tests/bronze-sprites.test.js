// Protects early weapon visuals and equipment isolation, single-view SW rendering for early gear/vehicles and attack cooldown alignment.
// Covers civUnits.js, civWeapons.js, civArmory.js, pixelPeople.js and pixelSprites.js.
import { expect, test } from 'bun:test';
import { CIV_UNIT_BY_ID } from '../js/config/civ/civUnits.js';
import { CIV_WEAPONS } from '../js/config/civ/civWeapons.js';
import { equipUnitFromArmory } from '../js/simulation/civ/economy/civArmory.js';
import { personFrame, personFrameKey, personKindFor } from '../js/renderer/civ/pixelPeople.js';
import { paletteColour, pixelRows } from '../js/renderer/civ/pixelSprites.js';
import { clearUnitCorpses, collectDetachedCorpses, recordDeadUnitCorpse, unitPoseFor } from '../js/renderer/civ/civUnitSprites.js';
import { workshopPose } from '../js/renderer/civ/civWorldLayer.js';
import { buildingPanelModel } from '../js/ui/hud/buildingPanel.js';
import manifest from '../assets/sprites/buildings/manifest.json' with { type: 'json' };

function key(unit, pose = 'idle', frame = 0, dir8 = 5, era = 1) {
  const kind = personKindFor(unit.typeId, unit.id, era);
  return personFrameKey(kind, { pose, frame, dir8 }, unit, era);
}

const early = CIV_WEAPONS.filter(w => w.eraId === 'stone_age' || w.eraId === 'bronze_age');

test('equipping each early weapon visibly changes the same actor, but never equips another recruit', () => {
  for (const w of early.filter(w => w.kind === 'weapon')) for (const typeId of w.appliesTo) {
    if (CIV_UNIT_BY_ID[typeId].eraMin > 1) continue;
    const u = { id: 12, typeId, equipment: { weapon: null } }, second = structuredClone(u);
    const before = key(u), bare = pixelRows(before);
    equipUnitFromArmory(u, { armory: { stock: { [w.id]: 1 } } });
    expect(u.equipment.weapon).toBe(w.id);
    expect(pixelRows(key(u)), w.id).not.toEqual(bare);
    expect(key(second)).toBe(before);
    expect(pixelRows(key(second))).toBe(bare);
  }
  expect(key({ typeId: 'clubman' }, 'idle', 0, 5, 0)).toBe('clubman:idle0:SW');
  expect(key({ typeId: 'clubman', equipment: {} }, 'idle', 0, 5, 0)).toContain('fists');
});

test('all early weapon variants, bare hands, armour and vehicles render in one shared SW view', () => {
  const seen = new Set();
  for (const [typeId, gear] of Object.entries({
    clubman: [null, 'wooden_club', 'flint_club', 'bronze_khopesh'], spearman: [null, 'wooden_club', 'wooden_spear', 'bronze_spear'],
    archer: [null, 'self_bow'], war_chariot: [null, 'chariot_lance'], galley: [null, 'bronze_ram'],
    bullock_cart: [null], transport_ship: [null], scholar: [null],
  })) for (const weapon of gear) {
    const unit = { typeId, id: 2, equipment: { weapon: weapon && 'wpn_' + weapon, armor: 'arm_bronze_scale' } };
    expect(personKindFor(typeId, 2, 2), 'the Iron Age keeps pixel art').toBeTruthy();
    for (const [pose, n] of [['idle', 4], ['walk', 8], ['attack', 6], ['death', 6]]) {
      const views = new Set();
      for (let f = 0; f < n; f++) {
        const k = key(unit, pose, f, 5);
        expect(k).toBeTruthy();
        for (let dir = 0; dir < 8; dir++) expect(key(unit, pose, f, dir), typeId + ' ' + pose + f).toBe(k);
        if (!seen.has(k)) {
          const frame = personFrame(k);
          expect(frame?.w, k).toBeGreaterThan(6);
          expect(frame?.h, k).toBeGreaterThan(6);
          for (const ch of new Set(frame.rows.join(''))) if (ch !== '.') expect(paletteColour(ch, k), k + ch).toBeTruthy();
          seen.add(k);
        }
        views.add(personFrame(k).rows.join(''));
      }
      if (pose === 'walk') expect(views.size, typeId).toBeGreaterThanOrEqual(6);
    }
  }
}, 20000);

test('attack cooldown lines up with contact, not wall time, and permits recovery', () => {
  for (const [typeId, weapon, contact] of [['archer', 'wpn_self_bow', 3], ['archer', null, 4], ['clubman', 'wpn_bronze_khopesh', 4], ['spearman', 'wpn_bronze_spear', 4]]) {
    const u = { typeId, action: 'attack', equipment: { weapon }, screenDir8: 5, attackCooldown: CIV_UNIT_BY_ID[typeId].attackCooldown };
    const frame = tick => personFrameKey(personKindFor(typeId, 2, 1), unitPoseFor(u, tick, 0, 1), u, 1);
    expect(frame(4)).toContain('attack' + contact);
    expect(frame(201)).toBe(frame(4));
    const poses = new Set();
    while (u.attackCooldown > 0) { poses.add(frame(8)); u.attackCooldown--; }
    expect(poses.size).toBe(6);
  }
});

test('a detached body retains its actual gear, not a later inventory change', () => {
  const state = { civUnits: [] }, unit = { typeId: 'spearman', id: 27, x: 4, y: 5, equipment: { weapon: null } };
  clearUnitCorpses();
  recordDeadUnitCorpse(unit, '#2563eb', 1, 100, state);
  unit.equipment.weapon = 'wpn_bronze_spear';
  const [entry] = collectDetachedCorpses(state, 400);
  expect(key(entry.corpse, 'death', 5)).toContain('fists');
  expect(pixelRows(key(entry.corpse, 'death', 5))).not.toEqual(pixelRows(key(unit, 'death', 5)));
  clearUnitCorpses();
});

test('both worker rigs retain the right load and show bronze tools only after pickup', () => {
  for (const id of [2, 3]) {
    const worker = { id, typeId: 'villager', equipment: { tool: 'tool_bronze_picks' } };
    for (const action of ['idle', 'chop', 'mine', 'build', 'farm']) {
      const first = key(worker, action, 2);
      expect(pixelRows(first), action).not.toEqual(pixelRows(key({ ...worker, equipment: {} }, action, 2)));
    }
    for (const carry of ['wood', 'food', 'stone', 'gold']) {
      const k = personFrameKey(personKindFor('villager', id, 1), { pose: 'haul', carry, frame: 0, dir8: 4 }, worker, 1);
      expect(k).toContain(':' + carry);
      expect(pixelRows(k)).toBeTruthy();
    }
  }
});

test('workshop animation is driven by an actual job, not a queued order or frame time', () => {
  const b = { typeId: 'armory_workshop', hp: 420, completed: true, craftQueue: ['wpn_wooden_club'] };
  expect(workshopPose(b, 0)).toBeNull();
  b.craftJob = { itemId: 'wpn_wooden_club', totalTicks: 60, remainingTicks: 40 };
  expect(workshopPose(b, 0)).toEqual({ dir8: 5, pose: 'build', frame: 4 });
  expect(workshopPose(b, 1)).toEqual(workshopPose(b, 0));
  expect(workshopPose(b, 2)).toBeNull();
  expect(workshopPose({ ...b, completed: false }, 0)).toBeNull();
  b.craftJob.itemId = 'tool_woven_basket';
  expect(workshopPose(b, 0).pose).toBe('forage');
  b.craftJob.remainingTicks = 0;
  expect(workshopPose(b, 0)).toBeNull();
});

test('distinct buildings and recipe art are available in the shipped sprite sources', async () => {
  const paths = new Set([manifest.buildings.armory_workshop.eras[0]]);
  for (const id of ['armory_workshop', 'bronze_smithy', 'barracks', 'archery_range', 'chariot_yard']) paths.add(manifest.buildings[id].eras[1]);
  expect(paths.size).toBe(6);
  for (const path of paths) expect(await Bun.file(path).exists(), path).toBe(true);
  const data = await Bun.file('assets/sprites/hud/early-gear.png').arrayBuffer();
  expect(new DataView(data).getUint32(16)).toBe(early.length * 24);
  for (const item of early) {
    const b = { typeId: 'armory_workshop', hp: 420, factionId: 1, craftJob: { itemId: item.id, remainingTicks: 30, totalTicks: 60 } };
    const m = buildingPanelModel({ civBuildings: [b], civFactions: [{ id: 1, eraIndex: 1 }] }, b, 1);
    expect(m.tasks.find(t => t[1] === 'Crafting')[0]).toBe(item.id);
  }
});
