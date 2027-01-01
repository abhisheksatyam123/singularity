// Protects per-unit torches/headlights in the single SW view across ages/actions, untouched daytime frames, dropped torches on death and crowd caps.
// Covers pixelPeople.js, people.js and settlementLights.js.
import { test, expect } from 'bun:test';
import { CIV_UNIT_BY_ID } from '../js/config/civ/civUnits.js';
import { personFrame, personFrameKey, personKindFor } from '../js/renderer/civ/pixelPeople.js';
import { paletteColour, pixelRows } from '../js/renderer/civ/pixelSprites.js';
import { PEOPLE_CLIPS } from '../js/renderer/civ/people/people.js';
import { FLOATS_PER_LIGHT } from '../js/renderer/civ/settlementLights.js';
import { HEADLIGHT_TYPES, MAX_UNIT_LIGHTS, carriesLight, flushUnitLights, headlights, lightStyleFor, lightUnit } from '../js/renderer/civ/unitLights.js';

const NIGHT_CLIPS = ['idle', 'walk', 'attack', 'haul', 'chop', 'build', 'forage'];

test('every unit type shows a burning light in every age and action (single SW view reused across headings)', () => {
  const shown = new Set();
  let frames = 0, hidden = 0;
  for (const typeId of Object.keys(CIV_UNIT_BY_ID)) {
    const seen = new Set();
    for (let era = 0; era < 8; era++) {
      const kind = personKindFor(typeId, 2, era), style = lightStyleFor(era);
      if (!kind || seen.has(kind + style)) continue;
      seen.add(kind + style);
      shown.add(typeId);
      if (kind.startsWith('machine:')) { expect(HEADLIGHT_TYPES).toContain(typeId); continue; }
      const clips = PEOPLE_CLIPS[kind] || { idle: 4, walk: 8, attack: 6 };
      for (const pose of NIGHT_CLIPS) if (clips[pose]) for (const frame of [0, clips[pose] >> 1]) {
        const key = personFrameKey(kind, { pose, frame, dir8: 5, light: style }, { id: 2, typeId }, era);
        for (let dir8 = 0; dir8 < 8; dir8++) expect(personFrameKey(kind, { pose, frame, dir8, light: style }, { id: 2, typeId }, era)).toBe(key);
        const art = personFrame(key);
        expect(art, key).toBeTruthy();
        for (const ch of new Set(art.rows.join(''))) if (ch !== '.') expect(paletteColour(ch, key), key + ' ' + ch).toBeTruthy();
        frames++;
        if (!art.lamps.length) hidden++;
      }
    }
  }
  for (const typeId of Object.keys(CIV_UNIT_BY_ID)) expect(shown.has(typeId), typeId).toBe(true);
  expect(hidden / frames).toBeLessThan(0.01); // a gun or an arm may cover a belt lantern for a moment
}, 60000);

test('daytime pictures are untouched, a dying man drops his torch and it goes out', () => {
  const at = (sel, id = 'villager') => personFrameKey(id, { frame: 0, dir8: 4, ...sel }, null, 0);
  expect(at({ pose: 'idle' })).toBe('villager:idle0:SW');
  expect(personFrame(at({ pose: 'idle' })).lamps).toEqual([]);
  for (const frame of [0, 2, 3, 5]) {
    const lit = at({ pose: 'death', frame, light: 'torch' });
    expect(personFrame(lit).lamps).toEqual([]);
    expect(pixelRows(lit)).not.toEqual(pixelRows(at({ pose: 'death', frame })));
  }
  // Raised while walking, planted beside him at work.
  const height = (pose) => -personFrame(at({ pose, light: 'torch' })).lamps[0].y;
  expect(height('walk')).toBeGreaterThan(30);
  expect(height('chop')).toBeLessThan(28);
});

test('torches light up one by one, headlights point ahead, a crowd is not burnt out', () => {
  const lit = (night) => Array.from({ length: 200 }, (_, id) => carriesLight(id, night)).filter(Boolean).length;
  expect([lit(0.2), lit(1)]).toEqual([0, 200]);
  expect(lit(0.5)).toBeGreaterThan(50);
  expect(lit(0.5)).toBeLessThan(170);
  for (const lamp of headlights('battle_tank')) {
    expect(lamp.x).toBeLessThan(-18);
    expect(lamp.x).toBeGreaterThan(-40);
  }

  const one = { style: 'torch', lamps: null, y: 100, flip: false, dir8: 4, unitPx: 1, zoom: 1, tick: 0 };
  const collect = (n, gap) => {
    const units = [], out = [];
    for (let id = 0; id < n; id++) lightUnit(null, null, units, { ...one, id, x: id * gap });
    flushUnitLights(out, units);
    return out;
  };
  const alone = collect(1, 0), crowd = collect(12, 3);
  expect(alone.length).toBe(FLOATS_PER_LIGHT);
  expect(crowd.length).toBe(12 * FLOATS_PER_LIGHT);
  let sum = 0;
  for (let i = 4; i < crowd.length; i += FLOATS_PER_LIGHT) sum += crowd[i];
  expect(sum).toBeLessThan(alone[4] * 2.5);
  expect(collect(1000, 400).length / FLOATS_PER_LIGHT).toBeLessThanOrEqual(MAX_UNIT_LIGHTS);
});
