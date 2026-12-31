// Protects era 6/7 machine roster, machine: key contract, mirroring and full non-clipped rendering across clips and views.
// Covers pixelMachines.js, pixelPeople.js and civUnits.js.
import { expect, test } from 'bun:test';
import { personHeadHeight, UNIT_PIXEL_UNITS } from '../js/renderer/civ/pixelPeople.js';
import { CIV_UNIT_BY_ID } from '../js/config/civ/civUnits.js';
import {
  MACHINE_CLIP_COUNTS,
  MACHINE_CONTACT_FRAME,
  isMachineArt,
  isMachineArtForEra,
  machineKey,
  machinePalette,
  machineRows,
} from '../js/renderer/civ/pixelMachines.js';

const ERA6 = ['battle_tank', 'attack_helicopter', 'armored_car', 'artillery', 'mechanized_infantry', 'aa_gun', 'merchant_truck', 'fighter_jet', 'stealth_bomber', 'battleship', 'aircraft_carrier'];
const ERA7 = ['singularity_mech', 'autonomous_drone', 'hover_cavalry'];
const ALL = [...ERA6, ...ERA7];
const TEAM = ['T', 't', 'u'];
const FLASH = new Set(['y', 'O', 'U', 'V', 'u', 'Y']);
const AIR = ['attack_helicopter', 'fighter_jet', 'stealth_bomber', 'autonomous_drone'];
const VIEWS = 5;
const UNARMED = 'merchant_truck';
const firstEra = id => (ERA7.includes(id) ? 7 : 6);

function boundsOf(rows) {
  const h = rows.length, w = rows[0].length;
  let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (rows[y][x] === '.') continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { w, h, minX, maxX, minY, maxY };
}
const cache = new Map();
const cached = key => {
  if (!cache.has(key)) cache.set(key, machineRows(key));
  return cache.get(key);
};
const rowsAt = (id, pose, f, view) => cached(['machine', id, pose, f, view].join(':'));
const rowsDir = (id, pose, f, dir8) => cached(machineKey({ typeId: id }, { pose, frame: f, dir8 }, firstEra(id)));
const flashCount = rows => rows.join('').split('').filter(c => FLASH.has(c)).length;
const hasTeam = rows => rows.join('').split('').some(c => TEAM.includes(c));

test('ids and ages: 14 machines exist, era 6 units appear in eras 6 and 7, era 7 units only in era 7', () => {
  expect(ALL.length).toBe(14);
  expect(ERA6.length).toBe(11);
  expect(ERA7.length).toBe(3);
  for (const id of ALL) {
    expect(CIV_UNIT_BY_ID[id], id).toBeTruthy();
    expect(isMachineArt(id), id).toBe(true);
    const first = firstEra(id);
    expect(isMachineArtForEra(id, first), id + ' era ' + first).toBe(true);
    expect(isMachineArtForEra(id, first - 1), id + ' before era ' + first).toBe(false);
    for (let e = first; e <= 7; e++) expect(isMachineArtForEra(id, e), id + ' era ' + e).toBe(true);
  }
  for (const id of ERA6) {
    expect(isMachineArtForEra(id, 6), id + ' era 6').toBe(true);
    expect(isMachineArtForEra(id, 7), id + ' era 7').toBe(true);
    expect(isMachineArtForEra(id, 5), id + ' era 5').toBe(false);
  }
  for (const id of ERA7) expect(isMachineArtForEra(id, 6), id + ' era 6').toBe(false);
  expect(isMachineArt('clubman')).toBe(false);
  expect(isMachineArt('battle_tank_unknown')).toBe(false);
  expect(isMachineArtForEra('unknown', 7)).toBe(false);
  expect(isMachineArtForEra('battle_tank', 0)).toBe(false);
});

test('key contract: machine: prefix, clip counts, mirroring, phase and contact frames', () => {
  expect(MACHINE_CLIP_COUNTS).toEqual({ idle: 4, walk: 8, attack: 6, death: 6 });
  expect(Object.keys(MACHINE_CONTACT_FRAME).sort()).toEqual([...ALL].sort());
  for (const id of ALL) {
    expect(MACHINE_CONTACT_FRAME[id], id).toBe(3);
    expect(MACHINE_CONTACT_FRAME[id]).toBeLessThan(MACHINE_CLIP_COUNTS.attack);
  }
  expect(machineKey({ typeId: 'battle_tank' }, { pose: 'walk', phase: 0.5, dir8: 5 }, 6)).toBe('machine:battle_tank:walk:4:3');
  expect(machineKey({ typeId: 'armored_car' }, { pose: 'idle', frame: 0, dir8: 1 }, 6))
    .toBe(machineKey({ typeId: 'armored_car' }, { pose: 'idle', frame: 0, dir8: 7 }, 6));
  expect(machineKey({ typeId: 'armored_car' }, { pose: 'idle', frame: 0, dir8: 2 }, 6))
    .toBe(machineKey({ typeId: 'armored_car' }, { pose: 'idle', frame: 0, dir8: 6 }, 6));
  expect(machineKey({ typeId: 'battle_tank' }, { pose: 'idle', frame: 0, dir8: 0 }, 5)).toBeNull();
  expect(machineKey({ typeId: 'singularity_mech' }, { pose: 'idle', frame: 0, dir8: 0 }, 6)).toBeNull();
  expect(machineKey({ typeId: 'singularity_mech' }, { pose: 'idle', frame: 0, dir8: 0 }, 7)).toBe('machine:singularity_mech:idle:0:0');
  expect(machineRows('mounted:battle_tank:idle:0:0')).toBeNull();
  expect(machineRows('machine:unknown:idle:0:0')).toBeNull();
  expect(machineRows('machine:battle_tank:dance:0:0')).toBeNull();
  expect(machineRows('machine:battle_tank:idle:9:0')).toBeNull();
  expect(machineRows('machine:battle_tank:idle:0:5')).toBeNull();
  expect(machineRows('machine:hover_cavalry:idle:0:0:extra')).toBeNull();
  expect(machineRows('machine:hover_cavalry:idle:0:0')).toBeTruthy();
});

test('every machine: all clips, all frames, five drawn views render full-size sprites, palette only, no clipping', () => {
  const sizes = new Map();
  const problems = [];
  for (const id of ALL) {
    for (const [pose, count] of Object.entries(MACHINE_CLIP_COUNTS)) {
      for (let view = 0; view < VIEWS; view++) {
        for (let f = 0; f < count; f++) {
          const tag = id + ' ' + pose + f + ' v' + view;
          const rows = rowsAt(id, pose, f, view);
          if (!rows) { problems.push('missing ' + tag); continue; }
          const w = rows[0].length, h = rows.length;
          if (!sizes.has(id)) sizes.set(id, [w, h]);
          if (w !== sizes.get(id)[0] || h !== sizes.get(id)[1]) problems.push('size ' + tag);
          if (Math.max(w, h) >= 2048) problems.push('atlas ' + tag);
          let top = -1, bottom = -1, left = w, right = -1;
          for (let y = 0; y < h; y++) {
            if (rows[y].length !== w) { problems.push('row width ' + tag); break; }
            for (let x = 0; x < w; x++) {
              const c = rows[y][x];
              if (c === '.') continue;
              if (c !== 'o' && !machinePalette[c]) problems.push('palette ' + tag + ' ' + c);
              if (y < top || top < 0) top = y;
              bottom = y;
              if (x < left) left = x;
              if (x > right) right = x;
            }
          }
          if (top <= 0) problems.push('clip top ' + tag);
          if (left <= 0) problems.push('clip left ' + tag);
          if (right >= w - 1) problems.push('clip right ' + tag);
          if (bottom !== h - 1) problems.push('ground row ' + tag + ' ' + bottom + '/' + (h - 1));
        }
      }
    }
  }
  expect([...new Set(problems)].slice(0, 12)).toEqual([]);
  expect(sizes.size).toBe(14);
  expect(machinePalette.T).toBeTruthy();
  expect(machinePalette.t).toBeTruthy();
  expect(machinePalette.u).toBeTruthy();
}, 30000);

test('machine health bars clear the tallest idle picture in every facing', () => {
  for (const id of ALL) {
    let height = 0;
    for (let view = 0; view < VIEWS; view++) {
      for (let f = 0; f < MACHINE_CLIP_COUNTS.idle; f++) {
        const { h, minY } = boundsOf(rowsAt(id, 'idle', f, view));
        height = Math.max(height, h - minY);
      }
    }
    expect(personHeadHeight(id, 2, firstEra(id)), id).toBe(height * UNIT_PIXEL_UNITS);
  }
});

test('one ground row for every machine and view across all clips', () => {
  const bad = [];
  for (const id of ALL) {
    const h = rowsAt(id, 'idle', 0, 0).length;
    for (let view = 0; view < VIEWS; view++) {
      const bottoms = new Set();
      for (const [pose, count] of Object.entries(MACHINE_CLIP_COUNTS)) {
        for (let f = 0; f < count; f++) bottoms.add(boundsOf(rowsAt(id, pose, f, view)).maxY);
      }
      if (bottoms.size !== 1 || !bottoms.has(h - 1)) bad.push(id + ' v' + view + ' ' + [...bottoms].join(','));
    }
  }
  expect(bad).toEqual([]);
}, 30000);

test('team colour is visible in all 8 directions for every machine', () => {
  const bad = [];
  for (const id of ALL) {
    for (let dir8 = 0; dir8 < 8; dir8++) {
      for (const [pose, f] of [['idle', 0], ['walk', 2], ['attack', 3], ['death', 3]]) {
        if (!hasTeam(rowsDir(id, pose, f, dir8))) bad.push(id + ' dir' + dir8 + ' ' + pose + f);
      }
    }
  }
  expect(bad).toEqual([]);
}, 30000);

test('walk and attack animate; the contact frame flashes at the muzzle in all 8 directions', () => {
  const bad = [];
  for (const id of ALL) {
    for (const view of [0, 1, 2, 3, 4]) {
      const walk = new Set(), atk = new Set(), death = new Set();
      for (let f = 0; f < MACHINE_CLIP_COUNTS.walk; f++) walk.add(rowsAt(id, 'walk', f, view).join('\n'));
      for (let f = 0; f < MACHINE_CLIP_COUNTS.attack; f++) atk.add(rowsAt(id, 'attack', f, view).join('\n'));
      for (let f = 0; f < MACHINE_CLIP_COUNTS.death; f++) death.add(rowsAt(id, 'death', f, view).join('\n'));
      if (walk.size < 4) bad.push(id + ' walk v' + view + ' ' + walk.size);
      if (id !== UNARMED && atk.size < 4) bad.push(id + ' attack v' + view + ' ' + atk.size);
      if (death.size < 5) bad.push(id + ' death v' + view + ' ' + death.size);
    }
    for (let dir8 = 0; dir8 < 8 && id !== UNARMED; dir8++) {
      const contact = rowsDir(id, 'attack', MACHINE_CONTACT_FRAME[id], dir8);
      const before = rowsDir(id, 'attack', MACHINE_CONTACT_FRAME[id] - 1, dir8);
      if (!(flashCount(contact) > flashCount(before))) bad.push(id + ' dir' + dir8 + ' flash ' + flashCount(before) + '<' + flashCount(contact));
    }
  }
  expect(bad).toEqual([]);
  for (const id of AIR) expect(isMachineArt(id), id).toBe(true);
}, 30000);

test('the unarmed merchant truck plays its idle frames as attack, without a flash', () => {
  for (let view = 0; view < VIEWS; view++) {
    for (let f = 0; f < MACHINE_CLIP_COUNTS.attack; f++) {
      expect(rowsAt(UNARMED, 'attack', f, view)).toEqual(rowsAt(UNARMED, 'idle', f % MACHINE_CLIP_COUNTS.idle, view));
    }
  }
});

function massOf(rows) {
  let n = 0, x = 0, y = 0;
  rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] !== '.') { n++; x += i; y += j; } });
  return { n, x: x / n, y: y / n };
}

test('death starts where the machine stands: frame 0 keeps the idle place and size', () => {
  const bad = [];
  for (const id of ALL) {
    for (let view = 0; view < VIEWS; view++) {
      const idle = massOf(rowsAt(id, 'idle', 0, view)), hit = massOf(rowsAt(id, 'death', 0, view));
      const moved = Math.hypot(hit.x - idle.x, hit.y - idle.y), size = hit.n / idle.n;
      if (moved > 4 || Math.abs(size - 1) > 0.25) bad.push(id + ' v' + view + ' moved ' + moved.toFixed(1) + ' size ' + size.toFixed(2));
    }
  }
  expect(bad).toEqual([]);
}, 30000);


// Transparent pixels completely enclosed by the silhouette (not reachable from outside the canvas).
function enclosedHoles(rows) {
  const H = rows.length, W = rows[0].length;
  const seen = Array.from({ length: H + 2 }, () => new Uint8Array(W + 2));
  const stack = [[0, 0]];
  seen[0][0] = 1;
  while (stack.length) {
    const [x, y] = stack.pop();
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= W + 2 || ny >= H + 2 || seen[ny][nx]) continue;
      const c = (nx === 0 || ny === 0 || nx === W + 1 || ny === H + 1) ? '.' : rows[ny - 1][nx - 1];
      if (c !== '.') continue;
      seen[ny][nx] = 1; stack.push([nx, ny]);
    }
  }
  const holes = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (rows[y][x] === '.' && !seen[y + 1][x + 1]) holes.push([x, y]);
  return holes;
}
function longestRun(row) {
  let best = 0, cur = 0;
  for (let x = 0; x < row.length; x++) { if (row[x] === '.') cur = 0; else { cur++; if (cur > best) best = cur; } }
  return best;
}

test('no transparent hole inside a hull or upper structure in S, NW and N idle for both ships', () => {
  const bad = [];
  for (const id of ['battleship', 'aircraft_carrier']) {
    for (const view of [4, 1, 0, 2, 3]) { // S, NW, N, W, SW
      for (const pose of ['idle', 'walk', 'attack']) {
        const n = MACHINE_CLIP_COUNTS[pose];
        for (let f = 0; f < n; f++) {
          const h = enclosedHoles(rowsAt(id, pose, f, view));
          if (h.length) bad.push(id + ' v' + view + ' ' + pose + f + ' holes ' + h.length + ' @' + h[0].join(','));
        }
      }
    }
  }
  expect(bad).toEqual([]);
}, 30000);

test('alive and dead frames are not cut flat at the ground row', () => {
  // The row above the ground row must not hold a horizontal run wider than the machine itself
  // (its widest idle row) plus room for fallen crew or torn wreckage; a sprite truncated by the
  // canvas bottom would leave a flat slab there.
  const bad = [];
  for (const id of ALL) {
    for (let view = 0; view < VIEWS; view++) {
      const idle = rowsAt(id, 'idle', 0, view);
      const H = idle.length;
      const idleWidest = Math.max(...idle.map(longestRun));
      const cap = Math.max(idleWidest, longestRun(idle[H - 2]) + 24);
      for (const [pose, count] of Object.entries(MACHINE_CLIP_COUNTS)) {
        for (let f = 0; f < count; f++) {
          const r = rowsAt(id, pose, f, view);
          const run = longestRun(r[H - 2]);
          if (run > cap) bad.push(id + ' v' + view + ' ' + pose + f + ' run ' + run + ' > ' + cap);
        }
      }
    }
  }
  expect(bad).toEqual([]);
}, 30000);

test('rows are cheap to build: a whole unit (24 frames x 5 views) is generated in under a second', () => {
  for (const id of ALL) {
    const t0 = performance.now();
    for (let view = 0; view < VIEWS; view++) for (const [pose, count] of Object.entries(MACHINE_CLIP_COUNTS)) for (let f = 0; f < count; f++) machineRows(['machine', id, pose, f, view].join(':'));
    const ms = performance.now() - t0;
    expect(ms, id + ' ms ' + Math.round(ms)).toBeLessThan(1000);
  }
}, 30000);
