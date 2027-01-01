// Native pixel-art people: every pose the game can ask for has a frame, facings and team colours are right.
import { describe, expect, test } from 'bun:test';
import { PEOPLE_CLIPS, PEOPLE_KINDS } from '../js/renderer/civ/people/people.js';
import { personFlip, personFrame, personFrameKey, personHeadHeight, personKindFor, personSlot, teamRamp } from '../js/renderer/civ/pixelPeople.js';
import { paletteColour, pixelRows, sharedColours } from '../js/renderer/civ/pixelSprites.js';
import { STONE_AGE_UNITS } from '../js/renderer/core/spriteAtlases.js';
import { civDisplayUnit, civMotionFrame } from '../js/renderer/civ/civMotion.js';
import { clearUnitCorpses, collectDetachedCorpses, framesForUnitPose, recordDeadUnitCorpse, unitPoseFor } from '../js/renderer/civ/civUnitSprites.js';

const JOBS = { villager: ['idle', 'walk', 'haul', 'chop', 'mine', 'forage', 'build', 'attack', 'farm', 'dead'], clubman: ['idle', 'walk', 'attack', 'dead'],
  spearman: ['idle', 'walk', 'attack', 'gather', 'dead'], stone_age_archer: ['idle', 'walk', 'attack', 'dead'], oldman: ['idle', 'walk', 'attack', 'dead'],
  shaman: ['idle', 'walk', 'attack', 'heal', 'dead'], chieftain: ['idle', 'walk', 'attack', 'dead'] };

describe('pixel people', () => {
  test('a full fine atlas reuses the same compact native frame at the same size and anchor', () => {
    const key = personFrameKey(personKindFor('trebuchet', 2, 6), { pose: 'walk', frame: 3, dir8: 4 }, null, 6);
    const team = '#2563eb';
    const high = personSlot({ fineScale: 2, getSlot: (k) => k }, key, team);
    const tried = [];
    const compact = personSlot({ fineScale: 2, getSlot(k) {
      tried.push(k);
      return k.startsWith('pu2:') ? k : null;
    } }, key, team);
    expect(tried).toEqual(['pu:' + key + ':' + team, 'pu2:' + key + ':' + team]);
    expect(compact).toEqual({ ...high, fine: false, slot: tried[1] });
  });

  test('every action of every Stone Age unit reuses one SW frame across all eight directions', () => {
    for (const typeId of Object.keys(JOBS)) for (const action of JOBS[typeId]) for (const id of [2, 3]) {
      for (const carryType of ['wood', 'food', 'stone', 'gold', 'iron']) {
        const keys = new Set();
        for (let dir8 = 0; dir8 < 8; dir8++) {
          const unit = { id: typeId + id + action + carryType, typeId, action, screenDir8: dir8, carryType, carryAmt: 5, walkDist: 0.4 };
          const sel = unitPoseFor(unit, 30, 1000, 0);
          const key = personFrameKey(personKindFor(typeId, unit.id, 0), sel);
          expect(key, key).toContain(':SW');
          expect(pixelRows(key), key).toBeTruthy();
          keys.add(key);
        }
        expect(keys.size, typeId + ' ' + action + ' ' + carryType).toBe(1);
      }
    }
  });

  test('a phase runs through all frames of a clip and never past the end', () => {
    for (const kind of PEOPLE_KINDS) for (const [pose, count] of Object.entries(PEOPLE_CLIPS[kind])) {
      if (pose === 'death' || pose === 'dead') continue;
      const seen = new Set();
      for (let i = 0; i < 100; i++) seen.add(personFrameKey(kind, { pose, phase: i / 100, frame: 0, dir8: 4 }));
      expect(seen.size).toBe(count);
    }
    expect(framesForUnitPose('death')).toBe(PEOPLE_CLIPS.villager.death);
  });

  test('every human clip shares one picture per frame across all headings, with or without a cached look', () => {
    for (const kind of PEOPLE_KINDS) for (const [pose, count] of Object.entries(PEOPLE_CLIPS[kind])) {
      const unit = { id: 2, typeId: kind };
      const keys = new Set();
      for (let frame = 0; frame < count; frame++) for (let dir8 = 0; dir8 < 8; dir8++) {
        const sel = { pose, frame, dir8, light: 'torch', carry: 'wood' };
        const key = personFrameKey(kind, sel, unit);
        expect(key).toBe(personFrameKey(kind, { ...sel, dir8: 5 }, { typeId: kind }));
        expect(key).toContain(':SW' + (pose === 'haul' ? ':wood' : '') + '#torch');
        keys.add(key);
      }
      expect(keys.size).toBe(count);
    }
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((d) => personFlip(d))).toEqual([false, true, true, true, false, false, false, false]);
    expect([personFlip(0, 1), personFlip(4, 1), personFlip(0, 0), personFlip(4, 0)]).toEqual([true, true, false, false]);
  });

  test('vertical turns keep the last horizontal facing through idle and death', () => {
    for (const [dir, right] of [[0, true], [2, false]]) {
      const u = { id: 22, typeId: 'villager', x: 3, y: 4, action: 'idle', dir };
      const state = { tick: 0, civUnits: [u] };
      civMotionFrame(state, 0);
      u.dir = 5; // straight up in screen space
      for (let i = 1; i <= 20; i++) { state.tick = i; civMotionFrame(state, i * 25); }
      const { unit } = civDisplayUnit(u);
      expect(unit.screenDir8).toBe(0);
      expect(personFlip(unit.screenDir8, unit.screenFacing)).toBe(right);
      recordDeadUnitCorpse(unit, '#2563eb', 0, 500, state);
      state.civUnits = [];
      const [body] = collectDetachedCorpses(state, 600);
      expect(personFlip(body.sel.dir8, body.corpse.screenFacing)).toBe(right);
      clearUnitCorpses();
    }
  });

  test('riders, machines and vehicles share one mirrored SW picture across all headings', () => {
    for (const [typeId, era] of [['knight', 3], ['battle_tank', 6], ['war_chariot', 1]]) {
      const kind = personKindFor(typeId, 2, era), keys = new Set();
      for (let dir8 = 0; dir8 < 8; dir8++) keys.add(personFrameKey(kind, { pose: 'walk', frame: 2, dir8 }, { typeId, id: 2 }, era));
      expect(keys.size, typeId).toBe(1);
    }
    expect(personFlip(0, 1)).toBe(true);
    expect(personFlip(4, 1)).toBe(true);
    expect(personFlip(1, 0)).toBe(true);
    expect(personFlip(5, 0)).toBe(false);
  });

  test('native people cover Stone through the later ages', () => {
    expect(personKindFor('villager', 2, 1)).toBe('villager');
    expect(personKindFor('spearman', 2, 1)).toBe('spearman');
    expect(personKindFor('spearman', 2, 2)).toBe('spearman');
    expect(personKindFor('spearman', 2, 3)).toBe('spearman');
    expect(personKindFor('spearman', 2, 4)).toBe('spearman');
    expect(personKindFor('axeman', 2, 0)).toBeNull();
    for (const typeId of Object.keys(STONE_AGE_UNITS)) expect(personKindFor(typeId, 2, 0)).toBe(typeId);
    expect(personKindFor('clubman', 3, 0)).toBe('clubman');
  });

  test('trimmed frames keep the ground point in place and stay on even pixels', () => {
    for (const kind of PEOPLE_KINDS) for (const pose of ['idle0', 'walk3', 'death5']) {
      const key = kind + ':' + pose + ':SW', f = personFrame(key), full = pixelRows(key);
      expect(f.w % 2).toBe(0); expect(f.h % 2).toBe(0);
      const x = f.px * f.w, y = f.py * f.h;
      expect(Math.abs(x - Math.round(x)) < 1e-9 && Math.abs(y - Math.round(y)) < 1e-9).toBe(true);
      const flat = full.map((r) => r).join(''), cells = [...flat].filter((c) => c !== '.').length;
      expect([...f.rows.join('')].filter((c) => c !== '.').length).toBe(cells);
      if (pose !== 'death5') expect(f.rows[y - 1] ?? '', key).toMatch(/[^.]/);
    }
  });

  test('team colours follow the faction and stay in the shared palette', () => {
    const blue = teamRamp('#2563eb'), red = teamRamp('#dc2626'), shared = sharedColours();
    expect(blue).not.toEqual(red);
    for (const r of [blue, red]) { expect(new Set(Object.values(r)).size).toBe(3); for (const c of Object.values(r)) expect(shared).toContain(c); }
  });

  test('people use only colours of the shared palette', () => {
    const shared = new Set(sharedColours());
    for (const kind of PEOPLE_KINDS) for (const [pose, n] of Object.entries(PEOPLE_CLIPS[kind])) for (let f = 0; f < n; f++) {
      const key = kind + ':' + pose + f + ':SW';
      for (const ch of new Set(pixelRows(key).join(''))) if (ch !== '.') expect(shared.has(paletteColour(ch, key)), key + ' ' + ch).toBe(true);
    }
  });

  test('special moves are played from the pixel art', () => {
    const cast = unitPoseFor({ id: 4, typeId: 'shaman', action: 'idle', screenDir8: 4, shamanCastTick: 100 }, 116, 1000, 0);
    expect(cast.pose).toBe('recover');
    expect(pixelRows(personFrameKey('shaman', cast))).toBeTruthy();
    const poses = new Set();
    for (let tick = 0; tick < 200; tick += 4) {
      const sel = unitPoseFor({ id: 4, typeId: 'chieftain', action: 'attack', screenDir8: 5, attackCooldown: 24 - (tick % 24) }, tick, 1000, 0);
      poses.add(sel.pose);
      expect(pixelRows(personFrameKey('chieftain', sel)), sel.pose).toBeTruthy();
    }
    expect([...poses].sort()).toEqual(['attack', 'ground_slam']);
    for (const clip of ['rally', 'command']) expect(PEOPLE_CLIPS.chieftain[clip]).toBe(8);
  });

  test('the chieftain is the tallest, the old man the shortest', () => {
    const h = Object.fromEntries(Object.keys(STONE_AGE_UNITS).map((t) => [t, personHeadHeight(t, 2, 0)]));
    expect(h.chieftain).toBe(Math.max(...Object.values(h)));
    expect(h.oldman).toBe(Math.min(...Object.values(h)));
  });
});
