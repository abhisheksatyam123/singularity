// Protects shared team-independent unit textures, team colour table/flag propagation through shadows/x-rays and overflow team colours.
// Covers worldInstancer.js, spritePainter.js, pixelPeople.js and pixelSprites.js.
import { expect, test } from 'bun:test';
import { MAX_TEAMS, teamMark, WORLD_SPRITE_WGSL, WorldInstancer } from '../js/gpu2d/worldInstancer.js';
import { paintedPixels } from '../js/gpu2d/spritePainter.js';
import { personFrame, personSlot, teamRamp } from '../js/renderer/civ/pixelPeople.js';
import { halfArt, sharedColours } from '../js/renderer/civ/pixelSprites.js';

const KEY = 'spearman:idle0:SW@iron-sarissa-mail', BLUE = '#2563eb', RED = '#dc2626';
const hex = (px, i) => (px[i * 4 + 3] === 255 ? '#' + [0, 1, 2].map((k) => px[i * 4 + k].toString(16).padStart(2, '0')).join('') : px[i * 4 + 3]);
function instancer(fineScale) {
  const gi = new WorldInstancer(null), art = new Map(), getSlot = gi.getSlot.bind(gi);
  gi.fineScale = fineScale;
  gi.getSlot = (key, make) => getSlot(key, () => { const m = make(); art.set(key, m.source); return m; });
  gi.beginFrame();
  return { gi, art };
}

test('all teams share one picture close up, and the team table gives each its own colours', () => {
  const { gi, art } = instancer(2), blue = personSlot(gi, KEY, BLUE), red = personSlot(gi, KEY, RED);
  expect(blue.slot).toBe(red.slot);
  expect(gi.atlas.spriteCount).toBe(1);
  expect([blue.team, red.team, personSlot(gi, KEY, BLUE).team]).toEqual([1, 2, 1]);
  const px = paintedPixels([...art.values()][0]), rows = personFrame(KEY).rows.join('');
  let marked = 0;
  [...rows].forEach((ch, i) => {
    const tone = 'Ttu'.indexOf(ch);
    if (tone >= 0) { marked++; expect(hex(px, i)).toBe(254 - tone); } else if (ch !== '.') expect(typeof hex(px, i)).toBe('string');
  });
  expect(marked).toBeGreaterThan(20);
  for (const [team, colour] of [[1, BLUE], [2, RED]]) ['T', 't', 'u'].forEach((ch, tone) => {
    const at = ((team - 1) * 3 + tone) * 4;
    expect('#' + [...gi.teamTable.slice(at, at + 3)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')).toBe(teamRamp(colour)[ch]);
  });
  expect(teamMark(2) >>> 24).toBe(252);
  expect(WORLD_SPRITE_WGSL).toContain('array<vec4<f32>, ' + MAX_TEAMS * 3 + '>');
});

test('team, page and flags reach the sprite, its shadow and its x-ray, and survive a replay', () => {
  const { gi } = instancer(2), art = personSlot(gi, KEY, RED);
  gi.teamNumber(BLUE, ['#000000', '#000000', '#000000']);
  const team = personSlot(gi, KEY, BLUE).team, opts = { flip: true, fine: true, team };
  gi.push(art.slot, 5, 5, 9, 9, 0.5, 1, opts);
  gi.pushXray(art.slot, 5, 5, 9, 9, 0.5, 1, opts);
  for (const list of [gi.sp, gi.sh, gi.xr]) expect([list[6] >> 7, (list[6] >> 2) & 31, list[6] & 3]).toEqual([team, art.slot.page, 3]);
  expect(gi.record(0, 0).pages).toEqual([art.slot.page]);
});

test('a team too many still gets its own colours', () => {
  const { gi, art } = instancer(2);
  for (let i = 0; i < MAX_TEAMS; i++) expect(gi.teamNumber('#0000' + i.toString(16).padStart(2, '0'), ['#010203', '#010203', '#010203'])).toBe(i + 1);
  const late = personSlot(gi, KEY, RED);
  expect(late.team).toBe(0);
  const px = paintedPixels([...art.values()][0]), at = [...personFrame(KEY).rows.join('')].indexOf('T');
  expect(hex(px, at)).toBe(teamRamp(RED).T);
});

test('zoomed out, a picture is made without a canvas, at half size, in shared colours and outlined', () => {
  const { gi, art } = instancer(1), slot = personSlot(gi, KEY, RED), frame = personFrame(KEY);
  expect([slot.fine, slot.team, slot.slot.w, slot.slot.h]).toEqual([false, 0, frame.w / 2, frame.h / 2]);
  expect(personSlot(gi, KEY, BLUE).slot).not.toBe(slot.slot);
  const small = [...art.values()][0], px = paintedPixels(small), shared = new Set(sharedColours());
  const seen = new Set(Array.from(small.codes, (_, i) => hex(px, i)));
  seen.delete(0);
  for (const colour of seen) expect(shared.has(colour), String(colour)).toBe(true);
  // Four equal pixels keep their colour; a lone pixel is not enough to fill one.
  const palette = new Uint32Array(128); palette[84] = 0xffb46b3a; // #3a6bb4
  const art4 = (text) => ({ codes: Uint8Array.from(text, (c) => c.charCodeAt(0)), palette, w: 4, h: 2 });
  expect(hex(paintedPixels(halfArt(art4('TT..TT..'))), 0)).toBe('#3a6bb4');
  expect(hex(paintedPixels(halfArt(art4('TT..TT..'))), 1)).toBe('#2b1d16');
  expect(paintedPixels(halfArt(art4('T.......'))).every((v) => v === 0)).toBe(true);
});
