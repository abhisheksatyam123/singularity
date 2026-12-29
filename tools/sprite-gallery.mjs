// Live check: does every unit, building and animation show its sprite in the running game?
// Usage: bun tools/sprite-gallery.mjs [--era N] [--only id,id] [--units] [--buildings] [--out dir] [--url url]
// Needs the game server (default http://localhost:8466/). Reads the real draw path: atlas keys given to the GPU
// instancer and, while a sprite is baked, the images drawn into it. Exit 1 on any code / painted / missing case.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { CIV_BUILDINGS, CIV_UNIT_TYPES } from '../js/config/civ/civUnits.js';
import { CIV_ERAS } from '../js/config/civ/civRtsEras.js';

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf('--' + name); return i < 0 ? null : argv[i + 1]; };
const flag = (name) => argv.includes('--' + name);
const only = opt('only')?.split(',').filter(Boolean) ?? null;
const era = opt('era');
const ages = era === null ? [0, 1, 2, 3, 4, 5, 6, 7] : [Number(era)];
const doUnits = flag('units') || !flag('buildings');
const doBuildings = flag('buildings') || !flag('units');
const out = resolve(opt('out') || 'tasks/2026-12-29-tech-driven-ages/artifacts/gallery');
const url = opt('url') || 'http://localhost:8466/?singularity=1&notitle=1&scenario=human_history_10k&seed=1&fresh=1';
mkdirSync(out, { recursive: true });

const eraMin = (def) => def.eraMin ?? CIV_ERAS.findIndex((e) => e.id === def.eraId);
const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/** Runs in the page before the game: remember which building pictures are drawn into any canvas. */
function initPage() {
  const G = window.__gal = { bake: null, canvas: null };
  for (const C of [window.CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) {
    const draw = C.prototype.drawImage;
    C.prototype.drawImage = function (img, ...rest) {
      const src = img?.src || '';
      if (G.bake && src.includes('/assets/sprites/buildings/')) G.bake.add(src.split('/assets/sprites/buildings/')[1]);
      if (G.canvas && this.canvas?.isConnected) {
        const d = rest.length > 4 ? rest.slice(4) : rest;
        const p = this.getTransform().transformPoint({ x: d[0] + (d[2] || 0) / 2, y: d[1] + (d[3] || 0) / 2 });
        const k = this.canvas.clientWidth ? this.canvas.width / this.canvas.clientWidth : 1;
        if (d.length < 4 || d[2] * Math.abs(this.getTransform().a) / k >= 12) G.canvas.push({ x: p.x / k, y: p.y / k }); // small pictures are badges, not figures
      }
      return draw.call(this, img, ...rest);
    };
  }
}

/** Runs in the page once the game is up: hooks on the instancer, placement and the recording render. */
async function setupPage() {
  const G = window.__gal, r = window.__renderer;
  window.__app.setSpeed(0);
  const [units, motion, sprites, air, budget] = await Promise.all([
    import('/js/simulation/civ/units/civUnits.js'), import('/js/renderer/civ/civMotion.js'), import('/js/renderer/civ/civUnitSprites.js'),
    import('/js/renderer/civ/airAndWater.js'), import('/js/renderer/civ/unitFrameBudget.js'),
  ]);
  // G.run samples a whole clip in a single JS turn. There is no intervening animation frame
  // to drain deferred poses; sample the actual requested art, not the last displayed pose.
  budget.setFrameClock(null);
  const clock = performance.now.bind(performance);
  G.now = null;
  performance.now = () => G.now ?? clock();
  const gi = r.gpuInstancer || r._worldGpu;
  if (!gi) throw new Error('no GPU instancer: WebGPU is not active');
  const getSlot = gi.getSlot.bind(gi), push = gi.push.bind(gi), info = new Map(), keyOf = new WeakMap();
  // Keys are prefixed so that every sprite is baked again under the hook (its picture sources are then known).
  gi.getSlot = (key, make) => {
    const slot = getSlot('gal:' + key, () => {
      const outer = G.bake, files = G.bake = new Set();
      try { return make(); } finally { G.bake = outer; info.set(key, [...files]); }
    });
    if (slot) keyOf.set(slot, key);
    return slot;
  };
  let pushes = null;
  gi.push = (slot, x, y, ...rest) => {
    if (pushes) pushes.push({ key: keyOf.get(slot) ?? (slot && keyOf.get(slot.sheet)) ?? '?', x, y });
    return push(slot, x, y, ...rest);
  };

  const s = window.__game.state, faction = s.civFactions.find((f) => f.id === 1);
  const cc = s.civBuildings.find((b) => b.typeId === 'civic_center' && b.factionId === 1);
  const center = { x: Math.round(cc.x) + 1, y: Math.round(cc.y) + 1 };
  r.camera.zoom = 2;
  const c = r.tileCenterScreen(center.x, center.y);
  r.camera.x = c.x; r.camera.y = c.y; // tileCenterScreen gives world px, like the camera
  G.fall = 0;
  let uid = 900000, entities = [], tick = 4000;
  // Screen cell (column, row from the middle) to tile: a moves right, b moves down.
  const tileAt = (dx, dy) => { const a = dx / 128, b = dy / 64; return { x: Math.round((center.x + a + b) * 4) / 4, y: Math.round((center.y - a + b) * 4) / 4 }; };
  const grid = (i, cols, rows, w, h) => tileAt((i % cols - (cols - 1) / 2) * w, (Math.floor(i / cols) - (rows - 1) / 2) * h);

  G.clear = (age) => {
    faction.eraIndex = age; faction.eraId = window.__eraIds[age]; s.civRts.eraIndex = age;
    s.civUnits.length = 0; s.civResources.length = 0; s.civBuildings.length = 0;
    if (s.civWildlife) s.civWildlife.length = 0;
    sprites.clearUnitCorpses();
    entities = [];
  };

  /** Place a batch of units; naval ones get a water patch under them. */
  G.units = (list, dir) => {
    s.civUnits.length = 0; sprites.clearUnitCorpses();
    let wet = false;
    entities = list.map((spec, i) => {
      const p = grid(i, 8, 5, 140, 130);
      const u = units.spawnCivUnit(s, { typeId: spec.typeId, factionId: 1, x: p.x, y: p.y });
      if (!u) return { ...spec, missing: 'spawnCivUnit returned null' };
      uid += 2;
      u.id = uid + (spec.odd ? 1 : 0); u.x = p.x; u.y = p.y; u.dir = dir; u.targetX = null; u.targetY = null;
      if (spec.naval) {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const t = s.map.tiles[(Math.round(p.y) + dy) * s.map.width + Math.round(p.x) + dx];
          if (t && t.terrain !== 'water') { t.terrain = 'water'; t.height = 0; wet = true; }
        }
      }
      return { ...spec, unit: u, x: p.x, y: p.y };
    });
    if (wet) r.invalidateGround(); // the terrain picture shows the new water
  };

  G.buildings = (list) => {
    s.civBuildings.length = 0;
    entities = list.map((spec, i) => {
      const p = grid(i, 4, 3, 320, 250), w = spec.w, h = spec.h;
      const b = { id: (uid += 2), typeId: spec.typeId, factionId: 1, x: Math.floor(p.x - (w - 1) / 2), y: Math.floor(p.y - (h - 1) / 2), w, h, hp: 500, maxHp: 500, completed: true, buildProgress: 100, buildWork: 100 };
      s.civBuildings.push(b);
      return { ...spec, building: b, x: b.x + (w - 1) / 2, y: b.y + (h - 1) / 2 };
    });
  };

  const unitKey = /^(pu2?:|pxs:u|pxs:us:|u:)/, buildingKey = /^(pxs:pb:|pxd:proc:|pxd:site:|pxd:found:|pal:|pu2?:|pxfx:)/; // pu:, pxfx: = people, animals and effects of a busy building
  const sourceOf = (key) => {
    if (/^(pu2?:|pal:)/.test(key)) return 'native';
    if (/^(pxs:pb:)/.test(key)) return 'native';
    if (/^pxd:(proc|site|found):/.test(key)) return info.get(key)?.length ? 'native' : 'code';
    return 'painted';
  };
  const record = (kind) => {
    pushes = []; G.canvas = [];
    r.render(0, { paused: true });
    const seen = pushes.filter((p) => (kind === 'unit' ? unitKey : buildingKey).test(p.key));
    const canvas = G.canvas;
    pushes = null; G.canvas = null;
    const anchors = entities.map((e) => {
      if (!e.unit && !e.building) return null;
      const w = r.tileCenterScreen(e.x, e.y);
      const p = r.camera.worldToScreen(w.x, w.y);
      if (e.unit) p.y -= air.flightLift(e.typeId, G.fall) * r.camera.zoom; // G.fall: the death frame on screen
      return p;
    });
    const near = (p, max) => {
      let best = -1, d = max;
      anchors.forEach((a, i) => { if (!a) return; const n = Math.hypot(p.x - a.x, p.y - a.y); if (n < d) { d = n; best = i; } });
      return best;
    };
    const rows = entities.map(() => ({ keys: [], canvas: 0, off: 0 }));
    for (const p of seen) {
      const i = near(p, kind === 'unit' ? 100 : 150);
      if (i < 0) continue;
      rows[i].keys.push(p.key);
      rows[i].off = Math.max(rows[i].off, Math.hypot(p.x - anchors[i].x, p.y - anchors[i].y));
    }
    // A picture's middle is above the figure's feet, so the window around the anchor is taller than wide.
    for (const p of canvas) {
      const i = anchors.findIndex((a) => a && Math.abs(p.x - a.x) < (kind === 'unit' ? 65 : 110) && p.y - a.y > (kind === 'unit' ? -105 : -160) && p.y - a.y < 25);
      if (i >= 0) rows[i].canvas++;
    }
    return rows;
  };

  /** Steps one state through its frames; returns per entity the sources, keys and pictures seen. */
  G.run = (kind, state) => {
    const acc = entities.map((e) => ({ id: e.label, sources: {}, keys: new Set(), files: new Set(), off: 0 }));
    const t0 = clock() + 1000;
    const base = (tick += 2000);
    for (let k = 0; k < state.frames; k++) {
      s.tick = base + k * (state.step || 0);
      G.fall = state.name === 'death' ? k : 0;
      G.now = state.name.startsWith('death') ? t0 + k * (800 / state.frames) + (k ? 5 : 0) : null;
      for (const e of entities) {
        const u = e.unit;
        if (u) {
          Object.assign(u, { action: state.action, carryType: state.load || null, carryAmt: state.load ? 8 : 0, attackCooldown: 0, lastHitTick: -1 });
          const d = motion.civDisplayState(u);
          if (d) d.dist = state.action === 'walk' || state.action === 'haul' ? (k + 0.5) * 0.66 / state.frames : 0;
          if (state.action === 'attack' && e.cooldown > 0) u.attackCooldown = Math.max(1, Math.round(e.cooldown * (1 - k / state.frames)));
        }
        const b = e.building;
        if (b) {
          Object.assign(b, { completed: state.pct >= 1, buildProgress: state.pct * 100, hp: state.hp * 500, trainQueue: [], breedQueue: [], craftJob: null });
          faction.activeResearch = state.working ? { techId: 'none', progress: 0, required: 100 } : null;
          faction.livestock = state.working ? { dog: 1, ox: 1, horse: 1 } : { dog: 0, ox: 0, horse: 0 };
          if (state.working) {
            b.trainQueue = [{ typeId: 'villager', remainingTicks: 50, totalTicks: 100 }];
            if (b.typeId === 'animal_pen') b.breedQueue = [{ kind: 'horse', remainingTicks: 50, totalTicks: 100 }];
            if (b.typeId === 'armory_workshop') b.craftJob = { itemId: 'wpn_wooden_club', totalTicks: 60, remainingTicks: 60 - k * 5 };
          }
        }
      }
      record(kind).forEach((row, i) => {
        const a = acc[i];
        const drawn = kind === 'unit' ? row.keys : row.keys.filter((key) => !/^(pxfx:|pu2?:)/.test(key)); // people and effects are not the building
        const sources = drawn.length ? drawn.map(sourceOf) : [row.canvas ? 'canvas-fallback' : 'nothing'];
        for (const src of new Set(sources)) a.sources[src] = (a.sources[src] || 0) + 1;
        for (const key of row.keys) { a.keys.add(key); for (const f of info.get(key) || []) a.files.add(f); }
        a.off = Math.max(a.off, row.off);
      });
    }
    G.now = null;
    return acc.map((a) => ({ ...a, keys: [...a.keys], files: [...a.files] }));
  };

  /** The simulation removed the dead: what still lies on the ground? */
  G.corpse = () => {
    const t = clock() + 1000;
    G.fall = 0;
    // Fresh unit objects, so their death starts now: a slow screenshot must not let the body fade away before this look.
    sprites.clearUnitCorpses();
    entities.forEach((e) => {
      if (!e.unit) return;
      const i = s.civUnits.indexOf(e.unit);
      e.unit = s.civUnits[i] = { ...e.unit, action: 'dead' };
    });
    G.now = t;
    s.tick = (tick += 2000); record('unit');
    s.civUnits.length = 0; G.now = t + 1200; G.fall = 5;
    const rows = record('unit');
    G.now = null;
    return rows.map((row, i) => {
      const sources = {};
      for (const src of row.keys.length ? row.keys.map(sourceOf) : [row.canvas ? 'canvas-fallback' : 'nothing']) sources[src] = 1;
      return { id: entities[i].label, sources, keys: row.keys, files: [], off: row.off };
    });
  };
  /** Draw until every picture that is still loading has arrived. */
  G.warm = async (kind) => { for (let i = 0; i < 3; i++) { record(kind); await new Promise((done) => setTimeout(done, 250)); } };
  G.placed = () => entities.map((e) => ({ label: e.label, missing: e.missing || null }));
}

const DIRS = [1, 3, 5, 7]; // tile facing: toward the camera, left, away, right
const BASE_STATES = [
  { name: 'idle', action: 'idle', frames: 4, step: 20 }, { name: 'walk', action: 'walk', frames: 8, step: 3 },
  { name: 'attack', action: 'attack', frames: 6, step: 8 }, { name: 'death', action: 'dead', frames: 6 },
];
const WORK_STATES = [
  ...['chop', 'mine', 'forage', 'build', 'farm'].map((a) => ({ name: 'work:' + a, action: a, frames: 6, step: 8 })),
  ...['wood', 'food', 'stone', 'gold'].map((load) => ({ name: 'haul:' + load, action: 'haul', load, frames: 8, step: 3 })),
];
const BUILDING_STATES = [
  { name: 'construction:10%', pct: 0.1, hp: 1, frames: 1 }, { name: 'construction:20%', pct: 0.2, hp: 1, frames: 1 }, { name: 'construction:60%', pct: 0.6, hp: 1, frames: 1 },
  { name: 'construction:90%', pct: 0.9, hp: 1, frames: 1 }, { name: 'complete', pct: 1, hp: 1, frames: 1 },
  { name: 'damaged:60%', pct: 1, hp: 0.6, frames: 4, step: 8 }, { name: 'damaged:30%', pct: 1, hp: 0.3, frames: 4, step: 8 },
  { name: 'working', pct: 1, hp: 1, working: true, frames: 6, step: 8 },
];

/** Small review pictures: the placed area only, as JPEG. */
const shot = (page, name) => page.screenshot({ path: join(out, name + '.jpg'), type: 'jpeg', quality: 62, clip: { x: 200, y: 80, width: 1200, height: 720 } });
const wanted = (id) => !only || only.includes(id);
const rows = new Map(); // id|age|state -> merged result
const errors = [];
let maxOff = 0;
function merge(age, state, results) {
  for (const a of results) {
    const k = [a.id, age, state].join('|');
    let row = rows.get(k);
    if (!row) rows.set(k, row = { id: a.id, age, state, sources: new Set(), keys: new Set(), files: new Set(), bad: 0, total: 0 });
    for (const [src, n] of Object.entries(a.sources)) { row.sources.add(src); row.total += n; if (src !== 'native') row.bad += n; }
    for (const key of a.keys) row.keys.add(key);
    for (const f of a.files) row.files.add(f);
    maxOff = Math.max(maxOff, a.off);
  }
}

const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-features=Vulkan', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /WebGPU|WGSL|validation/i.test(m.text()))) errors.push(m.type() + ': ' + m.text()); });
  await page.addInitScript(initPage);
  await page.addInitScript((ids) => { window.__eraIds = ids; }, CIV_ERAS.map((e) => e.id));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__game?.state.civBuildings?.length && window.__app?.rtsController && (window.__renderer?.gpuInstancer), null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  await page.evaluate(setupPage);

  for (const age of ages) {
    const t0 = Date.now();
    await page.evaluate((a) => window.__gal.clear(a), age);
    const units = !doUnits ? [] : CIV_UNIT_TYPES.filter((d) => d.eraMin <= age && wanted(d.id)).flatMap((d) => {
      const spec = { typeId: d.id, label: d.id, naval: d.domain === 'naval', cooldown: d.attackCooldown || 0 };
      return d.id === 'villager' ? [spec, { ...spec, label: 'villager(2nd look)', odd: true }] : [spec];
    });
    let n = 0;
    for (const batch of chunk(units, 40)) {
      n++;
      for (const dir of DIRS) {
        await page.evaluate(async ([list, d]) => { window.__gal.units(list, d); await window.__gal.warm('unit'); }, [batch, dir]);
        for (const p of await page.evaluate(() => window.__gal.placed())) if (p.missing) merge(age, 'spawn', [{ id: p.label, sources: { nothing: 1 }, keys: [], files: [], off: 0 }]);
        for (const state of BASE_STATES) {
          merge(age, state.name, await page.evaluate((st) => window.__gal.run('unit', st), state));
          if (dir === DIRS[1] && state.name !== 'walk') await shot(page, `age${age}-units${n}-${state.name}`);
        }
        if (dir === DIRS[1]) merge(age, 'corpse', await page.evaluate(() => window.__gal.corpse()));
      }
    }
    const villagers = units.filter((u) => u.typeId === 'villager');
    if (villagers.length) {
      for (const dir of DIRS) {
        await page.evaluate(async ([list, d]) => { window.__gal.units(list, d); await window.__gal.warm('unit'); }, [villagers, dir]);
        for (const state of WORK_STATES) merge(age, state.name, await page.evaluate((st) => window.__gal.run('unit', st), state));
      }
    }
    await page.evaluate((a) => window.__gal.clear(a), age);
    const buildings = !doBuildings ? [] : CIV_BUILDINGS.filter((d) => eraMin(d) <= age && wanted(d.id))
      .map((d) => ({ typeId: d.id, label: d.id, w: d.footprint?.w || 2, h: d.footprint?.h || 2 }));
    n = 0;
    for (const batch of chunk(buildings, 12)) {
      n++;
      await page.evaluate(async (list) => { window.__gal.buildings(list); await window.__gal.warm('building'); }, batch);
      for (const state of BUILDING_STATES) {
        await page.evaluate((st) => window.__gal.run('building', st), { ...state, frames: 1 }); // start loading
        await page.waitForTimeout(150);
        merge(age, state.name, await page.evaluate((st) => window.__gal.run('building', st), state));
        if (['construction:10%', 'construction:20%', 'complete', 'working'].includes(state.name)) await shot(page, `age${age}-buildings${n}-${state.name.replace(/[:%]/g, '')}`);
      }
    }
    console.log(`age ${age}: ${units.length} units, ${buildings.length} buildings, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
} catch (e) {
  errors.push('tool: ' + (e.stack || e.message));
  console.error(e);
  process.exitCode = 2;
} finally {
  await browser.close();
}

const list = [...rows.values()];
const sourceText = (r) => [...r.sources].sort().join('+');
// Clip named by a native unit key: pu:<kind>:<clip><frame>:... or pu:<mounted|vehicle|machine>:<type>:<clip>:...
const clipOf = (key) => {
  const p = key.split(':');
  if (!/^pu2?$/.test(p[0])) return null;
  return /^(mounted|vehicle|machine)$/.test(p[1]) ? p[3] : p[2].replace(/\d+$/, '');
};
const clips = (r) => [...new Set([...r.keys].map(clipOf).filter(Boolean))].sort().join(',');
const header = 'id\tage\tstate\tsource\tframes_seen\tnot_native_samples\tclips\tdetail';
const detail = (r) => r.files.size ? [...r.files].join(',') : [...new Set([...r.keys].map((k) => k.split(':').slice(0, 2).join(':')))].slice(0, 4).join(' ');
writeFileSync(join(out, 'table.tsv'), [header, ...list.map((r) => [r.id, r.age, r.state, sourceText(r), r.keys.size, `${r.bad}/${r.total}`, clips(r), detail(r)].join('\t'))].join('\n') + '\n');

const gaps = list.filter((r) => r.bad > 0);
const lines = ['# Sprite gallery gaps', `ages ${ages.join(',')}; ${list.length} cases; ${gaps.length} with a gap; console errors ${errors.length}`, `largest distance of a matched sprite from its entity: ${maxOff.toFixed(0)} px`, ''];
for (const age of ages) {
  lines.push(`## age ${age} (${CIV_ERAS[age].id})`);
  const byId = new Map();
  for (const g of gaps.filter((r) => r.age === age)) {
    const key = g.id + ' | ' + sourceText(g);
    (byId.get(key) || byId.set(key, []).get(key)).push(g.state);
  }
  if (!byId.size) lines.push('no gaps');
  for (const [key, states] of byId) lines.push(`- ${key} | ${states.join(', ')}`);
  lines.push('');
}
// A wrong or frozen clip is also a failure, even if a native picture was drawn.
const note = (title, found) => {
  if (found.size) lines.push(`## note: ${title}`, ...[...found].map(([id, what]) => `- ${id}: ${[...what].join(', ')}`), '');
};
const collect = (test) => {
  const found = new Map();
  for (const r of list) {
    const what = r.bad ? null : test(r);
    if (what) (found.get(r.id) || found.set(r.id, new Set()).get(r.id)).add(`age ${r.age} ${what}`);
  }
  return found;
};
const buildingIds = new Set(CIV_BUILDINGS.map((b) => b.id));
const UNIT_STATES = new Set([...BASE_STATES, ...WORK_STATES].map((st) => st.name).concat('corpse'));
const expected = (state) => (state.startsWith('work:') ? state.slice(5) : state.startsWith('haul:') ? 'haul' : state === 'corpse' ? 'death' : state);
const wrongClips = collect((r) => {
  const got = clips(r);
  return got && r.state !== 'working' && UNIT_STATES.has(r.state) && !buildingIds.has(r.id) && !got.split(',').includes(expected(r.state)) ? `${r.state} -> ${got}` : null;
});
const frozen = collect((r) => (/^(walk|attack|death|work:|haul:)/.test(r.state) && r.keys.size <= DIRS.length ? r.state : null));
note('the native art drew another clip than the state asked for', wrongClips);
note('no animation (at most one picture per facing)', frozen);
note('working building looks the same as the finished one', collect((r) => {
  if (r.state !== 'working') return null;
  const done = rows.get([r.id, r.age, 'complete'].join('|'));
  return done && [...r.keys].every((k) => done.keys.has(k)) ? 'working' : null;
}));
writeFileSync(join(out, 'gaps.md'), lines.join('\n'));
writeFileSync(join(out, 'console-errors.txt'), errors.join('\n') + (errors.length ? '\n' : ''));
console.log(list.length, 'cases,', gaps.length, 'gaps,', wrongClips.size, 'wrong clips,', frozen.size, 'frozen,', errors.length, 'console errors ->', out);
if (!list.length) process.exitCode = 2;
else if ((gaps.length || wrongClips.size || frozen.size || errors.length) && !process.exitCode) process.exitCode = 1; // a broken sprite logs an error
