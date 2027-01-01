// Layered unit pictures: a shared body and a shared overlay of clothes/armour/tool pixels must draw the same picture.
import { describe, expect, test } from 'bun:test';
import { CIV_WEAPON_BY_ID } from '../js/config/civ/civWeapons.js';
import { drawFrame, personFrameKey, personKindFor, personPictureParts } from '../js/renderer/civ/pixelPeople.js';
import { PEOPLE_CLIPS } from '../js/renderer/civ/people/people.js';

function composeParts(parts) {
  const box = parts.box || null;
  const fx = box ? Math.round(box.px * box.w) : 0, fy = box ? Math.round(box.py * box.h) : 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const list = [];
  for (const { frame } of parts) {
    const gx = Math.round(frame.px * frame.w), gy = Math.round(frame.py * frame.h);
    if (box) { x0 = -fx; y0 = -fy; x1 = box.w - 1 - fx; y1 = box.h - 1 - fy; }
    else { x0 = Math.min(x0, -gx); y0 = Math.min(y0, -gy); x1 = Math.max(x1, frame.w - 1 - gx); y1 = Math.max(y1, frame.h - 1 - gy); }
    list.push({ frame, gx, gy });
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, codes = new Uint8Array(w * h).fill(46);
  for (const { frame, gx, gy } of list) for (let y = 0; y < frame.h; y++) for (let x = 0; x < frame.w; x++) {
    const c = frame.codes[y * frame.w + x];
    if (c !== 46) { const tx = x - gx - x0, ty = y - gy - y0; if (tx >= 0 && ty >= 0 && tx < w && ty < h) codes[ty * w + tx] = c; }
  }
  return { codes, w, h, px: -x0 / w, py: -y0 / h };
}

describe('layered unit pictures', () => {
  test('body plus clothes, armour and weapon overlays draw the exact same pixels', () => {
    const cases = [
      ['villager', 2, { tool: 'tool_iron_implements', clothes: 'clo_cured_hide_tunic' }],
      ['villager', 2, { tool: 'tool_bronze_picks', clothes: 'clo_woven_linen_tunic' }, 'torch'],
      ['clubman', 2, { weapon: 'wpn_iron_gladius', armor: 'arm_iron_mail' }],
      ['spearman', 1, { weapon: 'wpn_bronze_spear', armor: 'arm_bronze_scale' }, 'lantern'],
      ['archer', 2, { weapon: 'wpn_iron_gladius', armor: 'arm_iron_mail' }],
    ];
    let checked = 0, layered = 0;
    for (const [typeId, era, equipment, light] of cases) {
      const unit = { id: 77, typeId, artId: 0, equipment };
      const kind = personKindFor(typeId, 0, era);
      for (const [pose, n] of Object.entries(PEOPLE_CLIPS[kind])) for (let frame = 0; frame < Math.min(n, 4); frame++) {
        const sel = { pose, frame, dir8: 5, carry: pose === 'haul' ? 'wood' : null, light: light || null };
        const key = personFrameKey(kind, sel, unit, era);
        for (const d of [0, 4]) expect(personFrameKey(kind, { ...sel, dir8: d }, unit, era)).toBe(key);
        const full = drawFrame(key), parts = personPictureParts(key);
        expect(parts).not.toBeNull();
        expect(parts.length).toBeGreaterThan(0);
        if (parts.length > 1) layered++;
        const got = composeParts(parts);
        expect([got.w, got.h]).toEqual([full.w, full.h]);
        expect([got.px, got.py]).toEqual([full.px, full.py]);
        expect(Buffer.from(got.codes).equals(Buffer.from(full.codes))).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
    expect(layered).toBeGreaterThan(100);
  });

  test('an Iron Age villager stores a shared body and overlays instead of a body per outfit', () => {
    const typeId = 'villager', era = 2, kind = personKindFor(typeId, 0, era);
    const items = Object.values(CIV_WEAPON_BY_ID).filter((i) => i.appliesTo?.includes(typeId) && ['stone_age', 'bronze_age', 'iron_classical'].includes(i.eraId));
    const of = (k) => [null, ...items.filter((i) => i.kind === k).map((i) => i.id)];
    const full = new Map(), parts = new Map();
    for (const tool of of('tool')) for (const clothes of of('clothes')) {
      const unit = { id: 78, typeId, artId: 0, equipment: { tool, clothes } };
      for (const [pose, n] of Object.entries(PEOPLE_CLIPS[kind])) for (let frame = 0; frame < n; frame++) {
        const key = personFrameKey(kind, { pose, frame, dir8: 5 }, unit, era);
        if (!full.has(key)) full.set(key, drawFrame(key).codes.length + 400);
        for (const part of personPictureParts(key)) parts.set(part.key, part.frame.codes.length + 400);
      }
    }
    const fullBytes = [...full.values()].reduce((a, b) => a + b, 0);
    const partBytes = [...parts.values()].reduce((a, b) => a + b, 0);
    expect(partBytes).toBeLessThan(fullBytes * 0.5);
  });
});
