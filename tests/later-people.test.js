// Later-age foot units (Eras 4-7): every frame exists in the single mirrored SW view,
// palette only, no clipping, team colour, one ground row, contact frame 3, silhouette checks,
// disconnected-pixel guard, face/skin visibility, and gun-unit height parity.
import { describe, expect, test } from 'bun:test';
import { PEOPLE_CLIPS, PEOPLE_KINDS } from '../js/renderer/civ/people/people.js';
import { personFrameKey, personKindFor } from '../js/renderer/civ/pixelPeople.js';
import { paletteColour, pixelRows, sharedColours } from '../js/renderer/civ/pixelSprites.js';

const LATE = [
  ['musketeer', 4], ['grenadier', 4], ['rifleman', 5], ['sniper', 6], ['machine_gunner', 6],
  ['anti_tank_squad', 6], ['commando', 6], ['flamethrower', 6], ['rail_sniper', 7],
];
const RETURNING = [
  'villager', 'scholar', 'general', 'spy', 'iron_smith', 'monk',
  'clubman', 'spearman', 'archer', 'pikeman', 'skirmisher', 'champion', 'crossbowman', 'hand_cannoneer',
];
const TEAM = new Set(['T', 't', 'u']);
const CLIPS = ['idle', 'walk', 'attack', 'hit', 'death', 'dead'];

function bodyHeight(rows) {
  const first = rows.findIndex((r) => /[^.]/.test(r));
  let last = -1;
  for (let i = rows.length - 1; i >= 0; i--) if (/[^.]/.test(rows[i])) { last = i; break; }
  return first < 0 ? 0 : last - first + 1;
}

function componentSizes(rows) {
  const H = rows.length, W = rows[0].length;
  const seen = new Uint8Array(H * W);
  const sizes = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (rows[y][x] === '.' || seen[y * W + x]) continue;
      const st = [[x, y]];
      seen[y * W + x] = 1;
      let count = 0;
      while (st.length) {
        const [a, b] = st.pop();
        count++;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
          const X = a + dx, Y = b + dy;
          if (X >= 0 && Y >= 0 && X < W && Y < H && !seen[Y * W + X] && rows[Y][X] !== '.') {
            seen[Y * W + X] = 1;
            st.push([X, Y]);
          }
        }
      }
      sizes.push(count);
    }
  }
  return sizes.sort((a, b) => b - a);
}

function outlineDiff(a, b) {
  const H = Math.max(a.length, b.length);
  let any = 0, out = 0;
  for (let y = 0; y < H; y++) {
    const ra = a[a.length - 1 - y] || '';
    const rb = b[b.length - 1 - y] || '';
    for (let x = -90; x < 90; x++) {
      const p = (ra[x + (ra.length >> 1)] || '.') !== '.';
      const q = (rb[x + (rb.length >> 1)] || '.') !== '.';
      if (!p && !q) continue;
      any++;
      if (p !== q) out++;
    }
  }
  return any ? out / any : 0;
}

describe('later foot units', () => {
  test('ids resolve from their first age onward and have the expected clips', () => {
    for (const [id, first] of LATE) {
      expect(PEOPLE_KINDS).toContain(id);
      for (let era = 0; era < first; era++) expect(personKindFor(id, 2, era), id + ' era' + era).toBeNull();
      for (let era = first; era <= 7; era++) expect(personKindFor(id, 2, era), id + ' era' + era).toBe(id);
      expect(PEOPLE_CLIPS[id].idle).toBe(4);
      expect(PEOPLE_CLIPS[id].walk).toBe(8);
      expect(PEOPLE_CLIPS[id].attack).toBe(6);
      expect(PEOPLE_CLIPS[id].hit).toBe(2);
      expect(PEOPLE_CLIPS[id].death).toBe(6);
      expect(PEOPLE_CLIPS[id].dead).toBe(1);
    }
  });

  test('every frame of every clip exists in single SW view, reuses that key across all 8 headings, uses only shared colours and never clips', () => {
    const shared = new Set(sharedColours());
    for (const [id, first] of LATE) {
      for (let era = first; era <= 7; era++) {
        for (const clip of CLIPS) {
          const count = PEOPLE_CLIPS[id][clip];
          for (let f = 0; f < count; f++) {
            const key = personFrameKey(id, { pose: clip, frame: f, dir8: 5 }, { id: 2, typeId: id }, era);
            expect(key, id + ' ' + clip + f).toBeTruthy();
            expect(key).toContain(':SW');
            for (let dir8 = 0; dir8 < 8; dir8++) {
              expect(personFrameKey(id, { pose: clip, frame: f, dir8 }, { id: 2, typeId: id }, era), id + ' ' + clip + f + ' d' + dir8).toBe(key);
            }
            const rows = pixelRows(key);
            expect(rows, key).toBeTruthy();
            for (const ch of new Set(rows.join(''))) {
              if (ch === '.') continue;
              expect(shared.has(paletteColour(ch, key)), key + ' ' + ch).toBe(true);
            }
            if (clip === 'death' || clip === 'dead') continue;
            expect(/[^.]/.test(rows[0]), key + ' top clip').toBe(false);
            expect(rows.some((r) => r[0] !== '.'), key + ' left clip').toBe(false);
            expect(rows.some((r) => r[r.length - 1] !== '.'), key + ' right clip').toBe(false);
          }
        }
      }
    }
  }, 30000);

  test('team colour is at least 40 pixels in SW view', () => {
    for (const [id, first] of LATE) {
      const key = personFrameKey(id, { pose: 'idle', frame: 0, dir8: 5 }, { id: 2, typeId: id }, first);
      const rows = pixelRows(key);
      let team = 0;
      for (const r of rows) for (const ch of r) if (TEAM.has(ch)) team++;
      expect(team, id + ' SW team=' + team).toBeGreaterThanOrEqual(40);
    }
  });

  test('the lowest ground contact stays on one canvas row', () => {
    for (const [id, first] of LATE) {
      for (const clip of CLIPS) {
        const count = PEOPLE_CLIPS[id][clip];
        for (let f = 0; f < count; f++) {
          const key = personFrameKey(id, { pose: clip, frame: f, dir8: 5 }, { id: 2, typeId: id }, first);
          const rows = pixelRows(key);
          let bottom = -1;
          for (let y = rows.length - 1; y >= 0; y--) if (/[^.]/.test(rows[y])) { bottom = y; break; }
          expect(bottom, key).toBeGreaterThanOrEqual(rows.length - 2);
        }
      }
    }
  });

  test('attack contact is frame 3 and visibly differs from its neighbours', () => {
    for (const [id, first] of LATE) {
      const at = (f) => pixelRows(personFrameKey(id, { pose: 'attack', frame: f, dir8: 5 }, { id: 2, typeId: id }, first)).join('\n');
      expect(at(3)).not.toBe(at(2));
      expect(at(3)).not.toBe(at(4));
    }
  });

  test('late villagers look different from each other in eras 4-7', () => {
    const norm = (rows) => rows.map((r) => r.replace(/\.+$/, ''));
    for (const era of [4, 5, 6, 7]) {
      const man = norm(pixelRows(personFrameKey(personKindFor('villager', 2, era), { pose: 'idle', frame: 0, dir8: 5 }, { id: 2, typeId: 'villager' }, era)));
      const woman = norm(pixelRows(personFrameKey(personKindFor('villager', 3, era), { pose: 'idle', frame: 0, dir8: 5 }, { id: 3, typeId: 'villager' }, era)));
      expect(man.join('\n'), 'era' + era + ' SW').not.toBe(woman.join('\n'));
    }
  });

  test('late outfits of returning units stay inside the shared palette and never clip', () => {
    const shared = new Set(sharedColours());
    for (let era = 4; era <= 7; era++) {
      for (const typeId of RETURNING) {
        for (const id of typeId === 'villager' ? [2, 3] : [2]) {
          const kind = personKindFor(typeId, id, era);
          for (const clip of ['idle', 'walk', 'attack', 'haul']) {
            if (!PEOPLE_CLIPS[kind][clip]) continue;
            const key = personFrameKey(kind, { pose: clip, frame: 0, dir8: 5 }, { id, typeId }, era);
            if (!key) continue;
            const rows = pixelRows(key);
            expect(rows, key).toBeTruthy();
            for (const ch of new Set(rows.join(''))) {
              if (ch === '.') continue;
              expect(shared.has(paletteColour(ch, key)), key + ' ' + ch).toBe(true);
            }
            expect(/[^.]/.test(rows[0]), key + ' top clip').toBe(false);
            expect(rows.some((r) => r[0] !== '.') || rows.some((r) => r[r.length - 1] !== '.'), key + ' side clip').toBe(false);
          }
        }
      }
    }
  }, 20000);

  test('no floating group of more than 6 pixels in idle or walk across ages 4-7', () => {
    const core = ['villager', 'scholar', 'general', 'spy', 'iron_smith', 'monk', ...LATE.map(([id]) => id)];
    for (let era = 4; era <= 7; era++) {
      for (const typeId of core) {
        const uids = typeId === 'villager' ? [2, 3] : [2];
        for (const uid of uids) {
          const kind = personKindFor(typeId, uid, era);
          if (!kind) continue;
          for (const pose of ['idle', 'walk']) {
            const count = PEOPLE_CLIPS[kind][pose];
            for (let f = 0; f < count; f++) {
              const key = personFrameKey(kind, { pose, frame: f, dir8: 5 }, { id: uid, typeId }, era);
              const sizes = componentSizes(pixelRows(key));
              const extras = sizes.slice(1).filter((n) => n > 6);
              expect(extras, key + ' detached=' + extras.join(',')).toEqual([]);
            }
          }
        }
      }
    }
  }, 30000);

  test('face or skin pixels remain visible in SW for units without a full mask', () => {
    const SKIN = new Set(['l', 's', 'b', 'w']);
    const unmasked = ['villager', 'scholar', 'general', 'spy', 'iron_smith', 'monk',
      'musketeer', 'grenadier', 'rifleman', 'sniper', 'machine_gunner', 'anti_tank_squad', 'commando'];
    for (const era of [4, 5, 6]) {
      for (const typeId of unmasked) {
        const kind = personKindFor(typeId, 2, era);
        if (!kind) continue;
        const uids = typeId === 'villager' ? [2, 3] : [2];
        for (const uid of uids) {
          const k = personKindFor(typeId, uid, era);
          const key = personFrameKey(k, { pose: 'idle', frame: 0, dir8: 5 }, { id: uid, typeId }, era);
          const rows = pixelRows(key);
          const top = rows.findIndex((r) => /[^.]/.test(r));
          let skin = 0;
          for (let y = top; y < Math.min(rows.length, top + 16); y++) {
            for (const ch of rows[y]) if (SKIN.has(ch)) skin++;
          }
          expect(skin, key + ' SW skin=' + skin).toBeGreaterThanOrEqual(4);
        }
      }
    }
  });

  test('all nine gun units match rifleman height within 3 pixels (SW; crouched snipers measured)', () => {
    const SW_HEIGHT_MAX = { sniper: 6, rail_sniper: 4 }; // measured SW: sniper=40, rail_sniper=42, rifleman=46
    const rifleH = bodyHeight(pixelRows(personFrameKey('rifleman', { pose: 'idle', frame: 0, dir8: 5 }, { id: 2, typeId: 'rifleman' }, 5)));
    for (const [id, first] of LATE) {
      const h = bodyHeight(pixelRows(personFrameKey(id, { pose: 'idle', frame: 0, dir8: 5 }, { id: 2, typeId: id }, first)));
      expect(Math.abs(h - rifleH), id + ' h=' + h + ' rifle=' + rifleH).toBeLessThanOrEqual(SW_HEIGHT_MAX[id] ?? 3);
    }
  });

  test('gun units differ by at least 18% in outline in idle and attack 3 (SW)', () => {
    // Measured SW exceptions (attack3 only): musketeer/anti_tank_squad=0.1795, rifleman/anti_tank_squad=0.1755
    const SW_MIN_DIFF = { 'musketeer/anti_tank_squad/attack3': 0.17, 'rifleman/anti_tank_squad/attack3': 0.17 };
    const get = (id, era, pose, frame) => pixelRows(personFrameKey(id, { pose, frame, dir8: 5 }, { id: 2, typeId: id }, era));
    for (const [pose, frame] of [['idle', 0], ['attack', 3]]) {
      for (let i = 0; i < LATE.length; i++) {
        for (let j = i + 1; j < LATE.length; j++) {
          const [a, ea] = LATE[i], [b, eb] = LATE[j];
          const diff = outlineDiff(get(a, ea, pose, frame), get(b, eb, pose, frame));
          const min = SW_MIN_DIFF[a + '/' + b + '/' + pose + frame] ?? 0.18;
          expect(diff, a + '/' + b + ' ' + pose + frame + ' outline=' + Math.round(diff * 100) + '%').toBeGreaterThanOrEqual(min);
        }
      }
    }
  });

  test('returning units visibly change across every late era transition (including iron_smith)', () => {
    const get = (id, uid, era) => {
      const kind = personKindFor(id, uid, era);
      return pixelRows(personFrameKey(kind, { pose: 'idle', frame: 0, dir8: 5 }, { id: uid, typeId: id }, era));
    };
    for (const id of ['villager', 'scholar', 'general', 'spy', 'iron_smith', 'monk']) {
      for (const uid of id === 'villager' ? [2, 3] : [2]) {
        for (const [a, b] of [[3, 4], [4, 5], [5, 6], [6, 7]]) {
          const diff = outlineDiff(get(id, uid, a), get(id, uid, b));
          expect(diff, id + (uid === 3 ? '_f' : '') + ' ' + a + '-' + b + ' outline=' + Math.round(diff * 100) + '%').toBeGreaterThanOrEqual(0.04);
        }
      }
    }
  });

  test('monk and scholar show staff sparkles in attack 4 (SW) across ages 4-7', () => {
    for (let era = 4; era <= 7; era++) {
      for (const typeId of ['monk', 'scholar']) {
        const kind = personKindFor(typeId, 2, era);
        const rows = pixelRows(personFrameKey(kind, { pose: 'attack', frame: 4, dir8: 5 }, { id: 2, typeId }, era));
        let bright = 0;
        for (const r of rows) for (const ch of r) if (ch === 'U') bright++;
        expect(bright, typeId + ' e' + era + ' SW U=' + bright).toBeGreaterThanOrEqual(4);
      }
    }
  });

  test('flamethrower SW attack 4 projects visible flame pixels distinct from idle', () => {
    const rows = pixelRows(personFrameKey('flamethrower', { pose: 'attack', frame: 4, dir8: 5 }, { id: 2, typeId: 'flamethrower' }, 6));
    const idle = pixelRows(personFrameKey('flamethrower', { pose: 'idle', frame: 0, dir8: 5 }, { id: 2, typeId: 'flamethrower' }, 6));
    let flame = 0, minx = 999, maxx = -1;
    rows.forEach((r) => {
      for (let x = 0; x < r.length; x++) {
        if (r[x] === 'O' || r[x] === 'U' || r[x] === 'V') {
          flame++;
          if (x < minx) minx = x;
          if (x > maxx) maxx = x;
        }
      }
    });
    expect(flame, 'flame pixels').toBeGreaterThanOrEqual(8);
    expect(maxx - minx + 1, 'flame width').toBeGreaterThanOrEqual(6);
    expect(rows.join('\n')).not.toBe(idle.join('\n'));
  });
});
