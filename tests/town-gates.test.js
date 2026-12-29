// Town gates: the owner's units walk through them both ways, everyone else is stopped, and the picture turns with the
// wall line, also for a gate of an older save that has no direction stored.
import { describe, expect, test } from 'bun:test';
import { isGatePassage, townGateAxis } from '../js/config/civ/palisade.js';
import { facingFor, gateAxisOf } from '../js/renderer/civ/gateFacing.js';
import { placeCivBuilding, issueUnitOrder, spawnCivUnit } from '../js/simulation/civ/units/civUnits.js';
import { Game } from '../js/simulation/core/game.js';

const piece = (typeId, x, y, w = 1, h = 1, factionId = 1) => ({ id: typeId + x + ',' + y, typeId, x, y, w, h, factionId, hp: 100, completed: true });

describe('direction of a town gate', () => {
  test('follows the wall beside it', () => {
    const gate = piece('wall_gate', 5, 5);
    expect(townGateAxis(gate, [gate, piece('mudbrick_wall', 4, 5), piece('mudbrick_wall', 6, 5)])).toBe('x');
    expect(townGateAxis(gate, [gate, piece('stone_wall', 5, 4), piece('stone_wall', 5, 6)])).toBe('y');
    expect(townGateAxis(gate, [gate])).toBe('x');
    const house = piece('gatehouse', 5, 5, 2, 2);
    expect(townGateAxis(house, [house, piece('stone_wall', 5, 7), piece('stone_wall', 5, 4)])).toBe('y');
    expect(townGateAxis(house, [house, piece('stone_wall', 7, 5), piece('stone_wall', 4, 6)])).toBe('x');
  });

  test('is noticed when the wall is built after the gate', () => {
    const list = [piece('wall_gate', 5, 5)];
    expect(gateAxisOf(list[0], list)).toBe('x');
    list.push(piece('mudbrick_wall', 5, 6));
    expect(gateAxisOf(list[0], list)).toBe('y');
  });

  test('a wall along y gets the mirrored picture while there is no _y picture', () => {
    expect(facingFor('wall_gate', 1, 'y')).toEqual({ typeId: 'wall_gate', mirror: true });
    expect(facingFor('wall_gate', 1, 'x')).toEqual({ typeId: 'wall_gate', mirror: false });
    expect(facingFor('barracks', 1, 'y')).toEqual({ typeId: 'barracks', mirror: false });
  });
});

describe('walking through', () => {
  test('only the owner passes, and only a finished gate', () => {
    expect(isGatePassage(piece('wall_gate', 5, 5), 1, 5, 5)).toBe(true);
    expect(isGatePassage(piece('wall_gate', 5, 5), 2, 5, 5)).toBe(false);
    expect(isGatePassage({ ...piece('wall_gate', 5, 5), completed: false }, 1, 5, 5)).toBe(false);
    expect(isGatePassage(piece('stone_wall', 5, 5), 1, 5, 5)).toBe(false);
  });

  // A closed ring of walls with the gate as its only hole: the villager has to use it, in and out.
  for (const gateType of ['wall_gate', 'gatehouse']) {
    test('a villager goes in and out through a ' + gateType, () => {
      const game = Game.create({ scenario: 'human_history_10k', seed: 1, rivals: 1 }), s = game.state;
      const x0 = 20, y0 = 20, size = 9, big = gateType === 'gatehouse' ? 2 : 1;
      for (let y = y0 - 6; y < y0 + size + 6; y++) for (let x = x0 - 6; x < x0 + size + 6; x++) {
        Object.assign(s.map.tiles[y * s.map.width + x], { terrain: 'grass', height: 1, building: null });
      }
      s.civUnits.length = 0;
      s.civResources = s.civResources.filter((r) => r.x < x0 - 6 || r.x > x0 + size + 6 || r.y < y0 - 6 || r.y > y0 + size + 6);
      s.civGame = [];
      const gx = x0 + 3, gy = y0 + size - 1;
      placeCivBuilding(s, { factionId: 1, typeId: gateType, x: gx, y: big === 2 ? gy - 1 : gy, completed: true });
      for (let i = 0; i < size; i++) for (const [x, y] of [[x0 + i, y0], [x0 + i, y0 + size - 1], [x0, y0 + i], [x0 + size - 1, y0 + i]]) {
        const taken = s.civBuildings.some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
        if (!taken) placeCivBuilding(s, { factionId: 1, typeId: 'mudbrick_wall', x, y, completed: true });
      }
      const u = spawnCivUnit(s, { factionId: 1, typeId: 'villager', x: gx + 0.5, y: gy + 3.5 });
      const walk = (x, y) => {
        issueUnitOrder(s, [u.id], { type: 'move', x, y });
        for (let i = 0; i < 900 && Math.hypot(u.x - x, u.y - y) > 0.6; i++) game.step();
        return Math.hypot(u.x - x, u.y - y) <= 0.6;
      };
      expect(walk(x0 + 4.5, y0 + 4.5)).toBe(true); // in
      expect(walk(gx + 0.5, gy + 3.5)).toBe(true); // and out again
      // The same way is closed to another faction.
      s.civUnits.length = 0;
      const enemy = spawnCivUnit(s, { factionId: 2, typeId: 'villager', x: gx + 0.5, y: gy + 3.5 });
      issueUnitOrder(s, [enemy.id], { type: 'move', x: x0 + 4.5, y: y0 + 4.5 });
      for (let i = 0; i < 900; i++) game.step();
      expect(enemy.x > x0 + 1 && enemy.x < x0 + size - 1 && enemy.y > y0 + 1 && enemy.y < y0 + size - 1).toBe(false);
    }, 60000);
  }
});
