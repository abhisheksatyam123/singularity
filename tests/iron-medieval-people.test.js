// Iron & Classical (era 2) and Medieval (era 3) animated pixel-art foot units.
import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PEOPLE_CLIPS } from '../js/renderer/civ/people/people.js';
import { personFlip, personFrame, personFrameKey, personKindFor } from '../js/renderer/civ/pixelPeople.js';
import { paletteColour, pixelRows, sharedColours } from '../js/renderer/civ/pixelSprites.js';

const ERA2_UNITS = ['villager', 'clubman', 'spearman', 'archer', 'pikeman', 'skirmisher', 'general', 'iron_smith', 'scholar'];
const ERA3_ONLY = ['champion', 'crossbowman', 'hand_cannoneer', 'monk', 'spy'];
const ERA3_UNITS = [...ERA2_UNITS, ...ERA3_ONLY];
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);

describe('iron & medieval foot units', () => {
  test('personKindFor resolves every era 2 and era 3 foot unit and retains them in era 4', () => {
    for (const typeId of ERA2_UNITS) {
      expect(personKindFor(typeId, 2, 2), 'era2 ' + typeId).toBeTruthy();
      expect(personKindFor(typeId, 2, 3), 'era3 ' + typeId).toBeTruthy();
      expect(personKindFor(typeId, 2, 4), 'era4 ' + typeId).toBeTruthy();
    }
    for (const typeId of ERA3_ONLY) {
      expect(personKindFor(typeId, 2, 2), 'era2 excludes ' + typeId).toBeNull();
      expect(personKindFor(typeId, 2, 3), 'era3 includes ' + typeId).toBeTruthy();
      expect(personKindFor(typeId, 2, 4), 'era4 ' + typeId).toBeTruthy();
    }
    // Villager gender variants
    expect(personKindFor('villager', 2, 2)).toBe('villager');
    expect(personKindFor('villager', 3, 2)).toBe('villager_f');
    expect(personKindFor('villager', 2, 3)).toBe('villager');
    expect(personKindFor('villager', 3, 3)).toBe('villager_f');
    // Riders, siege engines and wagons come from pixelMounted
    expect(personKindFor('battering_ram', 2, 2)).toBe('mounted:battering_ram');
    for (const m of ['battering_ram', 'mangonel', 'trebuchet']) {
      if (m !== 'battering_ram') expect(personKindFor(m, 2, 2)).toBeNull();
      expect(personKindFor(m, 2, 3)).toBe('mounted:' + m);
    }
    expect(personKindFor('war_chariot', 2, 2)).toBe('mounted:war_chariot');
  });

  test('every clip frame exists in single SW view, reuses that key across all 8 headings, uses only shared palette colours, and has no edge clips', () => {
    const shared = new Set(sharedColours());
    const checked = new Set();
    for (const [era, units] of [[2, ERA2_UNITS], [3, ERA3_UNITS]]) {
      for (const typeId of units) {
        const ids = typeId === 'villager' ? [2, 3] : [2];
        for (const id of ids) {
          const unit = { id, typeId };
          const kind = personKindFor(typeId, id, era);
          for (const [pose, count] of Object.entries(PEOPLE_CLIPS[kind])) {
            for (let f = 0; f < count; f++) {
              const carry = pose === 'haul' ? 'wood' : null;
              const k = personFrameKey(kind, { pose, frame: f, dir8: 5, carry }, unit, era);
              expect(k, typeId + ' ' + pose + f).toBeTruthy();
              expect(k).toContain(':SW');
              for (let dir8 = 0; dir8 < 8; dir8++) {
                expect(personFrameKey(kind, { pose, frame: f, dir8, carry }, unit, era), typeId + ' ' + pose + f + ' d' + dir8).toBe(k);
              }
              if (checked.has(k)) continue;
              checked.add(k);
              const rows = pixelRows(k);
              expect(rows, k).toBeTruthy();
              for (const ch of new Set(rows.join(''))) {
                if (ch === '.') continue;
                const col = paletteColour(ch, k);
                expect(shared.has(col), k + ' ' + ch + '=' + col).toBe(true);
              }
              if (pose !== 'death' && pose !== 'dead') {
                expect(/[^.]/.test(rows[0]), k + ' top clip').toBe(false);
                expect(rows.some((r) => r[0] !== '.'), k + ' left clip').toBe(false);
                expect(rows.some((r) => r[r.length - 1] !== '.'), k + ' right clip').toBe(false);
              }
              const pf = personFrame(k);
              expect(pf.w % 2).toBe(0);
              expect(pf.h % 2).toBe(0);
            }
          }
        }
      }
    }
    expect(checked.size).toBeGreaterThan(400);
  }, 30000);

  test('all 8 headings share one SW key and mirror via personFlip for era 2-3 units', () => {
    for (const typeId of ['pikeman', 'skirmisher', 'general', 'iron_smith', 'champion', 'crossbowman', 'hand_cannoneer', 'monk', 'spy']) {
      const era = ERA3_ONLY.includes(typeId) ? 3 : 2;
      const kind = personKindFor(typeId, 2, era);
      const at = (dir8) => personFrameKey(kind, { pose: 'idle', frame: 0, phase: 0, dir8 }, { id: 2, typeId }, era);
      const sw = at(5);
      expect(sw).toContain(':SW');
      for (let dir8 = 0; dir8 < 8; dir8++) expect(at(dir8), typeId + ' d' + dir8).toBe(sw);
    }
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((d) => personFlip(d))).toEqual([false, true, true, true, false, false, false, false]);
    expect([personFlip(0, 1), personFlip(4, 1)]).toEqual([true, true]);
  });

  test('villagers support all work clips and carry loads in eras 2 and 3', () => {
    for (const era of [2, 3]) {
      for (const id of [2, 3]) {
        const unit = { id, typeId: 'villager' };
        const kind = personKindFor('villager', id, era);
        for (const pose of ['idle', 'walk', 'chop', 'mine', 'build', 'forage', 'farm', 'attack', 'hit', 'death']) {
          expect(PEOPLE_CLIPS[kind][pose], pose).toBeGreaterThan(0);
          const k = personFrameKey(kind, { pose, frame: 0, dir8: 5 }, unit, era);
          expect(pixelRows(k), k).toBeTruthy();
        }
        for (const carry of ['wood', 'food', 'stone', 'gold']) {
          const k = personFrameKey(kind, { pose: 'haul', frame: 0, dir8: 5, carry }, unit, era);
          expect(k).toContain(':' + carry);
          expect(pixelRows(k), k).toBeTruthy();
        }
      }
    }
  });

  test('real era 2-3 equipment items visibly change rendered units', () => {
    const kOf = (typeId, era, eq, pose = 'idle', frame = 0) => {
      const u = { id: 2, typeId, equipment: eq };
      return personFrameKey(personKindFor(typeId, 2, era), { pose, frame, dir8: 5 }, u, era);
    };
    const cases = [
      ['clubman', 2, {}, { weapon: 'wpn_iron_gladius', armor: 'arm_iron_mail' }],
      ['clubman', 3, { weapon: 'wpn_iron_gladius', armor: 'arm_iron_mail' }, { weapon: 'wpn_steel_longsword', armor: 'arm_steel_plate' }],
      ['spearman', 2, {}, { weapon: 'wpn_iron_sarissa', armor: 'arm_iron_mail' }],
      ['spearman', 3, { weapon: 'wpn_iron_sarissa', armor: 'arm_iron_mail' }, { weapon: 'wpn_steel_halberd', armor: 'arm_steel_plate' }],
      ['archer', 2, { weapon: 'wpn_self_bow' }, { weapon: 'wpn_composite_recurve_bow', armor: 'arm_iron_mail' }],
      ['archer', 3, { weapon: 'wpn_composite_recurve_bow' }, { weapon: 'wpn_steel_crossbow_warbow', clothes: 'clo_tailored_regimental_coat' }],
      ['pikeman', 2, { weapon: 'wpn_iron_sarissa' }, { weapon: 'wpn_steel_halberd', armor: 'arm_steel_plate' }],
      ['villager', 2, { tool: null }, { tool: 'tool_iron_implements', clothes: 'clo_legion_wool_tunic' }],
    ];
    for (const [typeId, era, beforeEq, afterEq] of cases) {
      const a = pixelRows(kOf(typeId, era, beforeEq));
      const b = pixelRows(kOf(typeId, era, afterEq));
      expect(a, typeId + ' before').toBeTruthy();
      expect(b, typeId + ' after').toBeTruthy();
      expect(b.join('\n'), typeId + ' ' + JSON.stringify(afterEq)).not.toBe(a.join('\n'));
    }
  });

  test('attack contact frames match unitPoseFor convention (6 frames; 3 ranged, 4 melee)', () => {
    for (const typeId of ['archer', 'skirmisher', 'crossbowman', 'hand_cannoneer']) {
      const era = typeId === 'crossbowman' || typeId === 'hand_cannoneer' ? 3 : 2;
      const kind = personKindFor(typeId, 2, era);
      expect(PEOPLE_CLIPS[kind].attack, typeId).toBe(6);
      expect(pixelRows(personFrameKey(kind, { pose: 'attack', frame: 3, dir8: 5 }, { id: 2, typeId }, era))).toBeTruthy();
    }
    for (const typeId of ['clubman', 'spearman', 'pikeman', 'general', 'iron_smith', 'champion', 'monk', 'spy', 'scholar']) {
      const era = ['champion', 'monk', 'spy'].includes(typeId) ? 3 : 2;
      const kind = personKindFor(typeId, 2, era);
      expect(PEOPLE_CLIPS[kind].attack, typeId).toBe(6);
      expect(pixelRows(personFrameKey(kind, { pose: 'attack', frame: 4, dir8: 5 }, { id: 2, typeId }, era))).toBeTruthy();
    }
    // Hand cannoneer muzzle flash frame 3 must differ from frame 2 and frame 4
    const g = (f) => pixelRows(personFrameKey('hand_cannoneer', { pose: 'attack', frame: f, dir8: 5 }, { id: 2, typeId: 'hand_cannoneer' }, 3)).join('\n');
    expect(g(3)).not.toBe(g(2));
    expect(g(3)).not.toBe(g(4));
  });

  test('canonical SW Stone and Bronze pixel output is unchanged against the pre-edit baseline', () => {
    const baseline = JSON.parse(readFileSync('tests/fixtures/stone-bronze-baseline.json', 'utf8'));
    const keys = Object.keys(baseline);
    expect(keys.length).toBe(322);
    for (const k of keys) {
      const rows = pixelRows(k);
      expect(rows, k).toBeTruthy();
      expect(hash(rows.join('\n')), k).toBe(baseline[k]);
    }
  });
});

describe('iron & medieval review fixes', () => {
  const TEAM = new Set(['T', 't', 'u']);
  const RED = new Set(['f', 'F', 'c']);
  const countChars = (rows, set) => {
    let n = 0;
    for (const r of rows) for (const ch of r) if (set.has(ch)) n++;
    return n;
  };
  const bodyHeight = (rows) => {
    const first = rows.findIndex((r) => /[^.]/.test(r));
    let last = -1;
    for (let i = rows.length - 1; i >= 0; i--) if (/[^.]/.test(rows[i])) { last = i; break; }
    return first < 0 ? 0 : last - first + 1;
  };
  const diffRatio = (a, b) => {
    const norm = (rows) => {
      const f = rows.findIndex((r) => /[^.]/.test(r));
      const trimmed = rows.slice(Math.max(0, f));
      return { trimmed, h: trimmed.length, w: rows[0].length };
    };
    const A = norm(a), B = norm(b);
    const H = Math.max(A.h, B.h), W = Math.max(A.w, B.w);
    let diff = 0, union = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const ca = A.trimmed[A.h - H + y]?.[Math.floor((A.w - W) / 2) + x] ?? '.';
        const cb = B.trimmed[B.h - H + y]?.[Math.floor((B.w - W) / 2) + x] ?? '.';
        if (ca !== '.' || cb !== '.') {
          union++;
          if (ca !== cb) diff++;
        }
      }
    }
    return union ? diff / union : 0;
  };

  test('every era 2 and era 3 foot unit meets team-colour minimum (>= 40 in SW)', () => {
    for (const [era, units] of [[2, ERA2_UNITS], [3, ERA3_UNITS]]) {
      for (const typeId of units) {
        const kind = personKindFor(typeId, 2, era);
        const k = personFrameKey(kind, { pose: 'idle', frame: 0, dir8: 5 }, { id: 2, typeId }, era);
        const tc = countChars(pixelRows(k), TEAM);
        expect(tc, typeId + ' era' + era + ' SW team=' + tc).toBeGreaterThanOrEqual(40);
      }
    }
  });

  test('zero fixed bright red clothing/shield pixels in era 2 and era 3 default units', () => {
    for (const [era, units] of [[2, ERA2_UNITS], [3, ERA3_UNITS]]) {
      for (const typeId of units) {
        const kind = personKindFor(typeId, 2, era);
        const k = personFrameKey(kind, { pose: 'idle', frame: 0, dir8: 5 }, { id: 2, typeId }, era);
        const rc = countChars(pixelRows(k), RED);
        expect(rc, typeId + ' era' + era + ' SW red=' + rc).toBe(0);
      }
    }
  });

  test('clubman, champion and general have clearly distinct silhouettes in Iron and Medieval (SW)', () => {
    const get = (t, era) => pixelRows(personFrameKey(personKindFor(t, 2, era), { pose: 'idle', frame: 0, dir8: 5 }, { id: 2, typeId: t }, era));
    expect(diffRatio(get('clubman', 2), get('general', 2)), 'iron club vs gen').toBeGreaterThan(0.5);
    expect(diffRatio(get('clubman', 3), get('champion', 3)), 'med club vs champ').toBeGreaterThan(0.5);
    expect(diffRatio(get('clubman', 3), get('general', 3)), 'med club vs gen').toBeGreaterThan(0.5);
    expect(diffRatio(get('champion', 3), get('general', 3)), 'med champ vs gen').toBeGreaterThan(0.5);
  });

  test('Medieval skirmisher, iron_smith and archer visibly differ from Iron Age', () => {
    const get = (t, era) => pixelRows(personFrameKey(personKindFor(t, 2, era), { pose: 'idle', frame: 0, dir8: 5 }, { id: 2, typeId: t }, era));
    for (const t of ['skirmisher', 'iron_smith', 'archer']) {
      expect(diffRatio(get(t, 2), get(t, 3)), t + ' iron vs medieval').toBeGreaterThan(0.22);
    }
  });

  test('spy height matches peer units (40-43 px)', () => {
    const rows = pixelRows(personFrameKey(personKindFor('spy', 2, 3), { pose: 'idle', frame: 0, dir8: 5 }, { id: 2, typeId: 'spy' }, 3));
    const h = bodyHeight(rows);
    expect(h).toBeGreaterThanOrEqual(40);
    expect(h).toBeLessThanOrEqual(43);
  });
});
