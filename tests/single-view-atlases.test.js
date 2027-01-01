// Protects single-view unit atlases: compact character sheets (incl. axeman) hold only SW with valid PNG/index metadata,
// and legacy unit sheets hold one direction per entry with valid frame bounds.
import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const CHARS_DIR = join(ROOT, 'assets/sprites/characters');
const UNITS_DIR = join(ROOT, 'assets/sprites/units');
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngSize(buf, label) {
  expect(buf.length, label + ' too short').toBeGreaterThanOrEqual(24);
  expect(buf.subarray(0, 8).equals(PNG_SIG), label + ' PNG signature').toBe(true);
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

describe('single-view unit atlases', () => {
  test('compact character atlases (incl. axeman) keep only SW with complete frames, valid PNG rects, and matching index metadata', () => {
    const index = JSON.parse(readFileSync(join(ROOT, 'assets/sprites/index.json'), 'utf8'));
    const dirs = readdirSync(CHARS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    expect(dirs).toContain('axeman');

    const indexedChars = Object.entries(index.entries || {}).filter(([k, v]) => v?.category === 'characters' || k.startsWith('characters/'));
    for (const [key] of indexedChars) {
      expect(existsSync(join(CHARS_DIR, key.replace(/^characters\//, ''))), key + ' dir missing').toBe(true);
    }

    for (const name of dirs) {
      const dir = join(CHARS_DIR, name);
      const pngBuf = readFileSync(join(dir, 'atlas.png'));
      const meta = JSON.parse(readFileSync(join(dir, 'atlas.json'), 'utf8'));
      const png = pngSize(pngBuf, name + '/atlas.png');

      expect(meta.schema, name).toBe('compact-atlas/1');
      expect(meta.dirs, name).toEqual(['SW']);
      expect(meta.mirror, name).toEqual({ SE: 'flip(SW)' });
      expect(meta.size, name).toEqual(png);

      const expectedCounts = {};
      const seen = new Set();
      for (const [clip, info] of Object.entries(meta.clips || {})) {
        expect(info.frames, name + ' ' + clip).toBeGreaterThan(0);
        expectedCounts[clip] = info.frames;
        for (let i = 0; i < info.frames; i++) seen.add(clip + ':' + i);
      }
      expect(Object.keys(expectedCounts).length, name + ' has clips').toBeGreaterThan(0);

      const found = new Set();
      for (const f of meta.frames || []) {
        expect(f.dir, name + ' ' + f.clip + ':' + f.frame).toBe('SW');
        const id = f.clip + ':' + f.frame;
        expect(found.has(id), name + ' duplicate ' + id).toBe(false);
        expect(seen.has(id), name + ' unexpected ' + id).toBe(true);
        found.add(id);
        expect(f.w > 0 && f.h > 0, name + ' ' + id + ' size').toBe(true);
        expect(f.x >= 0 && f.y >= 0 && f.x + f.w <= png.w && f.y + f.h <= png.h, name + ' ' + id + ' rect').toBe(true);
      }
      expect(found.size, name + ' complete frame set').toBe(seen.size);

      const entry = index.entries?.['characters/' + name];
      if (entry) {
        const rev = createHash('sha256').update(pngBuf).digest('hex').slice(0, 16);
        expect(entry.dirs, name + ' index dirs').toEqual(['SW']);
        expect(entry.bytes, name + ' index bytes').toBe(pngBuf.length);
        expect(entry.atlasRevision, name + ' index revision').toBe(rev);
        expect(entry.clips, name + ' index clips').toEqual(expectedCounts);
      }
    }
  });

  test('legacy unit sprite entries keep one direction and valid frame rectangles inside their PNG', () => {
    const manifest = JSON.parse(readFileSync(join(UNITS_DIR, 'manifest.json'), 'utf8'));
    const types = Object.entries(manifest.types || {});
    expect(types.length).toBeGreaterThan(0);

    for (const [id, info] of types) {
      expect(info.dirs.length, id + ' dirs count').toBe(1);
      const dir = info.dirs[0];
      expect(Object.keys(info.frames || {}), id + ' frame dirs').toEqual([dir]);
      expect(info.cellW > 0 && info.cellH > 0, id + ' cell size').toBe(true);

      const png = pngSize(readFileSync(join(UNITS_DIR, info.file)), id + '/' + info.file);
      expect(info.sheetW, id + ' sheetW').toBe(png.w);
      expect(info.sheetH, id + ' sheetH').toBe(png.h);

      const clips = Object.entries(info.frames[dir] || {});
      expect(clips.length, id + ' has clips').toBeGreaterThan(0);
      for (const [clip, frames] of clips) {
        expect(frames.length, id + ' ' + clip).toBeGreaterThan(0);
        for (const f of frames) {
          expect(f.x >= 0 && f.y >= 0 && f.x + info.cellW <= png.w && f.y + info.cellH <= png.h, id + ' ' + clip + ' frame ' + f.frame).toBe(true);
        }
      }
    }
  });
});
