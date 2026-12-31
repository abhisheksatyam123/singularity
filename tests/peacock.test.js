// Protects peacock pixel palette/clips, roaming/dance state syncing without touching sim state and dry-land avoidance rules.
// Covers pixelGarden.js, gardenWildlife.js and ambientPlacement.js.
import { expect, test } from 'bun:test';
import { GARDEN_PALETTES, gardenRows } from '../js/renderer/civ/pixelGarden.js';
import { appendGarden } from '../js/renderer/civ/gardenWildlife.js';
import { buildRects, buildingNear, isWalkableTile } from '../js/renderer/civ/ambientPlacement.js';

function makeMap(size = 32, waterFn = null) {
  const tiles = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      tiles.push({ terrain: waterFn && waterFn(x, y) ? 'water' : 'grass' });
    }
  }
  return { width: size, height: size, tiles };
}

function makeWorld(map, buildings, { herds = new Map(), sim = new Map(), clock = 0 } = {}) {
  return {
    env: { map, rects: buildRects(buildings) },
    herds,
    sim,
    clock,
  };
}

function makeView(cx, cy, radius = 16) {
  return {
    tileBounds: { minTx: cx - radius, maxTx: cx + radius, minTy: cy - radius, maxTy: cy + radius },
    viewW: 1280,
    viewH: 720,
    zoom: 1,
    project: (x, y) => ({ x: 640 + (x - cx - (y - cy)) * 32, y: 360 + (x - cx + (y - cy)) * 16 }),
  };
}

function solidCount(rows) {
  let n = 0;
  for (const r of rows) for (const c of r) if (c !== '.') n++;
  return n;
}

test('peacock art has folded idle/walk and fanned dance with legal colours', () => {
  const pal = GARDEN_PALETTES.peacock;
  for (const clip of ['idle', 'walk', 'dance']) {
    const uniq = new Set();
    for (let f = 0; f < 4; f++) {
      const rows = gardenRows('peacock', clip + f);
      expect(rows).toBeTruthy();
      expect(rows.length).toBe(28);
      expect(rows.every((r) => r.length === 33)).toBe(true);
      expect([...rows[27]].some((c) => c !== '.')).toBe(true); // grounded
      for (const r of rows) for (const c of r) if (c !== '.') expect(pal[c]).toBeTruthy();
      uniq.add(rows.join(''));
    }
    expect(uniq.size).toBe(4);
  }
  // Fanned dance silhouette covers noticeably more pixels than folded idle/walk
  const idlePx = solidCount(gardenRows('peacock', 'idle0'));
  const walkPx = solidCount(gardenRows('peacock', 'walk0'));
  const dancePx = solidCount(gardenRows('peacock', 'dance0'));
  expect(dancePx).toBeGreaterThan(idlePx + 80);
  expect(Math.abs(walkPx - idlePx)).toBeLessThan(35);

  // Unknown poses and non-peacock walk/dance return null
  expect(gardenRows('peacock', 'fly0')).toBeNull();
  expect(gardenRows('peacock', 'idle')).toBeNull();
  expect(gardenRows('squirrel', 'walk0')).toBeNull();
  expect(gardenRows('squirrel', 'dance0')).toBeNull();
  expect(gardenRows('parrot', 'dance0')).toBeNull();
});

test('peacock roams, dances briefly, stays synced clip/state/frame/face, and touches no state', () => {
  const map = makeMap(32);
  const cc = { typeId: 'civic_center', x: 14, y: 14, w: 3, h: 3, hp: 100 };
  const buildings = [cc];
  const beforeBuildings = JSON.stringify(buildings);
  const world = makeWorld(map, buildings, { clock: 0 });
  const view = makeView(15, 15);
  const clips = new Set();
  let danceSteps = 0;
  let totalSteps = 0;
  let startX = null, startY = null;
  let maxMove = 0;
  let bad = 0;

  const show = (a) => {
    if (a.kind !== 'peacock') return;
    if (startX === null) { startX = a.x; startY = a.y; }
    maxMove = Math.max(maxMove, Math.hypot(a.x - startX, a.y - startY));
    clips.add(a.clip);
    if (a.clip === 'dance') danceSteps++;
    totalSteps++;
    if (a.clip !== a.state) bad++;
    if (!Number.isInteger(a.frame) || a.frame < 0 || a.frame > 3) bad++;
    if (a.face !== -1 && a.face !== 1) bad++;
    if (!isWalkableTile(map, a.x, a.y)) bad++;
    if (buildingNear(world.env.rects, a.x, a.y, 2.25)) bad++;
  };

  for (let i = 0; i < 60 * 120; i++) {
    world.clock = i / 60;
    appendGarden(world, view, buildings, [], show, 0);
  }

  expect(bad).toBe(0);
  expect(clips.has('idle')).toBe(true);
  expect(clips.has('walk')).toBe(true);
  expect(clips.has('dance')).toBe(true);
  expect(maxMove).toBeGreaterThan(1.0);
  expect(danceSteps / totalSteps).toBeGreaterThan(0.01);
  expect(danceSteps / totalSteps).toBeLessThan(0.35); // brief occasional display
  expect(JSON.stringify(buildings)).toBe(beforeBuildings);
});

test('peacock stays dry around water and avoids nearby sim and decorative animals', () => {
  const map = makeMap(32, (x, y) => Math.hypot(x - 19, y - 16) < 2.2 || y < 12);
  const cc = { typeId: 'civic_center', x: 14, y: 14, w: 3, h: 3, hp: 100 };
  const buildings = [cc];
  const sim = new Map();
  const herds = new Map();
  const world = makeWorld(map, buildings, { sim, herds, clock: 0 });
  const view = makeView(15, 15);
  let peacock = null;

  // Capture initial peacock
  appendGarden(world, view, buildings, [], (a) => { if (a.kind === 'peacock') peacock = a; }, 0);
  expect(peacock).toBeTruthy();

  // Place a simulated deer very close to peacock and verify peacock steps away
  const px0 = peacock.x, py0 = peacock.y;
  sim.set(99, { x: px0 + 0.3, y: py0, clip: 'idle' });
  for (let i = 1; i <= 120; i++) {
    world.clock = i / 30;
    appendGarden(world, view, buildings, [], () => {}, 0);
    expect(isWalkableTile(map, peacock.x, peacock.y)).toBe(true);
  }
  expect(Math.hypot(peacock.x - (px0 + 0.3), peacock.y - py0)).toBeGreaterThan(1.0);

  // Place a decorative herd animal close by and ensure peacock avoids it too
  const hx = peacock.x + 0.25, hy = peacock.y;
  herds.set(1, { animals: [{ x: hx, y: hy, state: 'idle', alt: 0 }] });
  for (let i = 121; i <= 240; i++) {
    world.clock = i / 30;
    appendGarden(world, view, buildings, [], () => {}, 0);
    expect(isWalkableTile(map, peacock.x, peacock.y)).toBe(true);
  }
  expect(Math.hypot(peacock.x - hx, peacock.y - hy)).toBeGreaterThan(1.0);
});

test('peacock freezes when paused and does not simulate or teleport offscreen', () => {
  const map = makeMap(32);
  const cc = { typeId: 'civic_center', x: 14, y: 14, w: 3, h: 3, hp: 100 };
  const buildings = [cc];
  const world = makeWorld(map, buildings, { clock: 10 });
  const near = makeView(15, 15);
  const far = makeView(100, 100, 10);
  let peacock = null;

  appendGarden(world, near, buildings, [], (a) => { if (a.kind === 'peacock') peacock = a; }, 0);
  const snap = { x: peacock.x, y: peacock.y, clip: peacock.clip, state: peacock.state, frame: peacock.frame, face: peacock.face };

  // Paused: clock unchanged -> exact same state
  for (let i = 0; i < 20; i++) {
    appendGarden(world, near, buildings, [], () => {}, 0);
  }
  expect({ x: peacock.x, y: peacock.y, clip: peacock.clip, state: peacock.state, frame: peacock.frame, face: peacock.face }).toEqual(snap);

  // Offscreen: nothing emitted and no teleport when returning after a big clock jump
  let drawnFar = 0;
  world.clock = 50;
  appendGarden(world, far, buildings, [], () => { drawnFar++; }, 0);
  expect(drawnFar).toBe(0);
  expect({ x: peacock.x, y: peacock.y }).toEqual({ x: snap.x, y: snap.y });

  // Return to view after 40s gap: dt is clamped so peacock moves at most ~0.14 tiles on first frame
  appendGarden(world, near, buildings, [], () => {}, 0);
  expect(Math.hypot(peacock.x - snap.x, peacock.y - snap.y)).toBeLessThan(0.2);
});
