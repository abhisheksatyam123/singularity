/** Cosmetic wildlife around civic clearings. No saved entities or off-camera simulation. */
import { buildingNear, clamp, hash01, isWalkableTile, nextRand } from './ambientPlacement.js';

const TAU = Math.PI * 2;
const groups = new WeakMap();
const species = ['peacock', 'squirrel', 'parrot', 'butterfly', 'butterfly', 'firefly', 'firefly', 'firefly'];

const PEACOCK_SPEED = 0.55; // tiles/s leisurely strut
const PEACOCK_HOME_MAX = 8.5; // stay around the civic clearing
const AVOID_DIST = 2.0; // start steering away from other animals inside this radius
const BLOCK_DIST = 1.05; // do not step right on top of another animal
const DANCE_MIN = 2.4;
const DANCE_MAX = 3.2;
const DANCE_COOLDOWN_MIN = 12;
const DANCE_COOLDOWN_MAX = 20;
const BUILDING_SQ = 2.25;
const MAX_DT = 0.25;

function plant(map, rects, center) {
  const animals = [], cx = center.x + 1, cy = center.y + 1;
  for (let i = 0; i < species.length; i++) {
    const kind = species[i], phase = hash01(cx, cy, i + 42) * TAU;
    // Prefer the foreground, on opposite sides of the buildings for the two ground animals.
    for (let j = 0; j < 96; j++) {
      const angle = (i === 0 ? 0.1 : i === 1 ? 1.5 : phase) + j * 2.4;
      const radius = 4 + j % 4;
      const x = Math.round(cx + radius * Math.cos(angle)) + 0.25;
      const y = Math.round(cy + radius * Math.sin(angle)) + 0.25;
      if (!isWalkableTile(map, x, y) || buildingNear(rects, x, y, BUILDING_SQ) || animals.some(a => Math.hypot(a.x - x, a.y - y) < 1.5)) continue;
      const a = { kind, x, y, phase, clip: 'idle', state: 'idle', frame: 0, face: i === 0 ? -1 : 1 };
      if (kind === 'peacock') {
        a.homeX = cx;
        a.homeY = cy;
        a.tx = x;
        a.ty = y;
        a.timer = 2.0 + (phase / TAU) * 3.0;
        a.danceCool = 4.0 + (phase / TAU) * 8.0;
        a.animT = phase;
        a.rng = (Math.floor(hash01(cx, cy, 991) * 0x7fffffff) | 1);
      }
      animals.push(a);
      break;
    }
  }
  return animals;
}

/** Collect nearby live animal positions (other garden animals, ambient herds, sim animals) for peacock avoidance. */
function collectNearbyAnimals(world, group, self, px, py) {
  const out = [];
  const check = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const dx = px - x, dy = py - y;
    if (dx * dx + dy * dy < AVOID_DIST * AVOID_DIST) out.push({ x, y });
  };
  for (const o of group.animals) {
    if (o !== self && (o.kind === 'peacock' || o.kind === 'squirrel')) check(o.x, o.y);
  }
  if (world.herds) {
    for (const h of world.herds.values()) {
      if (!h?.animals) continue;
      for (const o of h.animals) {
        if (!o || o.state === 'gone' || o.state === 'dead' || o.alt > 8) continue;
        check(o.x, o.y);
      }
    }
  }
  if (world.sim) {
    for (const o of world.sim.values()) {
      if (!o || o.state === 'dead' || o.clip === 'dead' || o.kind === 'fish' || o.clip === 'fly') continue;
      check(o.x, o.y);
    }
  }
  return out;
}

function spotSafe(map, rects, x, y, nearby, fromX = null, fromY = null) {
  if (!isWalkableTile(map, x, y) || buildingNear(rects, x, y, BUILDING_SQ)) return false;
  for (const o of nearby) {
    const nextD = Math.hypot(x - o.x, y - o.y);
    if (nextD >= BLOCK_DIST) continue;
    if (fromX === null || nextD <= Math.hypot(fromX - o.x, fromY - o.y) + 1e-4) return false;
  }
  return true;
}

function pickPeacockTarget(a, map, rects, nearby) {
  const farHome = Math.hypot(a.x - a.homeX, a.y - a.homeY) > PEACOCK_HOME_MAX;
  const cx = farHome ? a.homeX : a.x;
  const cy = farHome ? a.homeY : a.y;
  for (let i = 0; i < 16; i++) {
    const ang = nextRand(a) * TAU;
    const rad = 1.6 + nextRand(a) * 2.8;
    const x = cx + Math.cos(ang) * rad;
    const y = cy + Math.sin(ang) * rad;
    if (Math.hypot(x - a.homeX, y - a.homeY) > PEACOCK_HOME_MAX + 1.5) continue;
    const mx = (a.x + x) * 0.5, my = (a.y + y) * 0.5;
    if (!spotSafe(map, rects, x, y, nearby)) continue;
    if (!isWalkableTile(map, mx, my) || buildingNear(rects, mx, my, BUILDING_SQ)) continue;
    a.tx = x;
    a.ty = y;
    a.state = 'walk';
    a.clip = 'walk';
    a.timer = 1.5 + (Math.hypot(x - a.x, y - a.y) / PEACOCK_SPEED) * 1.4;
    return true;
  }
  return false;
}

function updatePeacock(a, world, group, dt) {
  const { map, rects } = world.env;
  // Emergency rescue if a building was placed under the peacock or terrain changed
  if (!isWalkableTile(map, a.x, a.y) || buildingNear(rects, a.x, a.y, BUILDING_SQ)) {
    const nearby = collectNearbyAnimals(world, group, a, a.x, a.y);
    for (let r = 1; r <= 6; r++) {
      let moved = false;
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * TAU;
        const nx = a.x + Math.cos(ang) * r, ny = a.y + Math.sin(ang) * r;
        if (spotSafe(map, rects, nx, ny, nearby)) {
          a.x = nx; a.y = ny; a.tx = nx; a.ty = ny;
          a.state = 'idle'; a.clip = 'idle'; a.timer = 2;
          moved = true;
          break;
        }
      }
      if (moved) break;
    }
    return false;
  }

  if (dt > 0) {
    a.animT += dt;
    a.danceCool = Math.max(0, a.danceCool - dt);
    a.timer -= dt;
    const nearby = collectNearbyAnimals(world, group, a, a.x, a.y);

    // Sum gentle repulsion from nearby animals
    let rx = 0, ry = 0, crowded = false;
    for (const o of nearby) {
      const dx = a.x - o.x, dy = a.y - o.y, d = Math.hypot(dx, dy);
      if (d < AVOID_DIST && d > 1e-4) {
        const push = (AVOID_DIST - d) / AVOID_DIST;
        rx += (dx / d) * push;
        ry += (dy / d) * push;
        if (d < 1.35) crowded = true;
      }
    }

    if (a.state === 'dance') {
      if (crowded || a.timer <= 0) {
        a.state = 'idle';
        a.clip = 'idle';
        a.timer = 2.0 + nextRand(a) * 2.5;
        a.danceCool = DANCE_COOLDOWN_MIN + nextRand(a) * (DANCE_COOLDOWN_MAX - DANCE_COOLDOWN_MIN);
      }
    } else if (a.state === 'walk') {
      let dx = a.tx - a.x + rx * 2.2;
      let dy = a.ty - a.y + ry * 2.2;
      const goalDist = Math.hypot(a.tx - a.x, a.ty - a.y);
      const len = Math.hypot(dx, dy);
      if (goalDist < 0.2 && !crowded) {
        a.state = 'idle';
        a.clip = 'idle';
        a.timer = 2.2 + nextRand(a) * 3.2;
      } else if (a.timer <= 0 || len < 1e-3) {
        a.state = 'idle';
        a.clip = 'idle';
        a.timer = 1.8 + nextRand(a) * 2.4;
      } else {
        dx /= len; dy /= len;
        const step = (crowded ? 1.8 : PEACOCK_SPEED) * dt;
        // Try primary direction, then slight dodges around obstacles/animals
        const dodges = [0, 0.65, -0.65, 1.3, -1.3];
        let moved = false;
        for (const ang of dodges) {
          const c = Math.cos(ang), s = Math.sin(ang);
          const hx = dx * c - dy * s, hy = dx * s + dy * c;
          const nx = a.x + hx * step, ny = a.y + hy * step;
          if (!spotSafe(map, rects, nx, ny, nearby, a.x, a.y) || !isWalkableTile(map, (nx + a.x) / 2, (ny + a.y) / 2)) continue;
          const screenDx = hx - hy;
          if (Math.abs(screenDx) > 0.12) a.face = screenDx > 0 ? 1 : -1;
          a.x = nx; a.y = ny;
          moved = true;
          break;
        }
        if (!moved) {
          a.state = 'idle';
          a.clip = 'idle';
          a.timer = 1.5 + nextRand(a) * 2.0;
        }
      }
    } else {
      // idle
      if (crowded) {
        // Step calmly away from approaching animal
        const len = Math.hypot(rx, ry) || 1;
        a.tx = a.x + (rx / len) * 2.2;
        a.ty = a.y + (ry / len) * 2.2;
        a.state = 'walk';
        a.clip = 'walk';
        a.timer = 2.5;
      } else if (a.timer <= 0) {
        const roll = nextRand(a);
        if (a.danceCool <= 0 && roll < 0.35) {
          a.state = 'dance';
          a.clip = 'dance';
          a.timer = DANCE_MIN + nextRand(a) * (DANCE_MAX - DANCE_MIN);
          a.animT = 0;
        } else if (!pickPeacockTarget(a, map, rects, nearby)) {
          a.state = 'idle';
          a.clip = 'idle';
          a.timer = 2.0 + nextRand(a) * 2.0;
        }
      }
    }
  }

  // Keep clip strictly matching state; animate at species-appropriate fps
  a.clip = a.state;
  const fps = a.clip === 'walk' ? 6 : a.clip === 'dance' ? 4 : 2.6;
  a.frame = Math.floor(a.animT * fps) % 4;
  return true;
}

export function appendGarden(world, view, buildings, air, show, night) {
  if (!buildings?.length) return;
  const { map, rects } = world.env, t = world.clock;
  const tb = view.tileBounds;
  for (const b of buildings) {
    if (b?.typeId !== 'civic_center' || b.hp <= 0 || b.x < tb.minTx - 12 || b.x > tb.maxTx + 12 || b.y < tb.minTy - 12 || b.y > tb.maxTy + 12) continue;
    let group = groups.get(b);
    if (!group || group.map !== map || group.count !== rects.length) {
      const animals = plant(map, rects, b);
      groups.set(b, group = { animals, map, count: rects.length, lastT: t });
    }
    const rawDt = t - group.lastT;
    const dt = rawDt > 0 ? clamp(rawDt, 0, MAX_DT) : 0;
    group.lastT = t;

    for (const a of group.animals) {
      const { kind, phase } = a;
      if (kind === 'peacock') {
        if (updatePeacock(a, world, group, dt)) show(a, view);
        continue;
      }
      const { x, y } = a;
      const fly = kind === 'firefly', bird = kind === 'parrot';
      if (fly && !night) continue;
      if (!bird && !fly && kind !== 'butterfly') {
        if (!isWalkableTile(map, x, y) || buildingNear(rects, x, y, BUILDING_SQ)) continue;
        a.clip = 'idle';
        a.state = 'idle';
        a.frame = Math.floor(t * 5 + phase) % 4;
        show(a, view);
        continue;
      }
      const u = t * (bird ? 0.75 : 1.3) + phase, span = bird ? 3 : 0.8;
      const p = view.project(x + Math.sin(u) * span, y + Math.cos(u) * span);
      if (!p) continue;
      const sy = p.y - view.zoom * ((bird ? 48 : 12) + 5 * Math.sin(3 * u));
      if (p.x < -64 || p.x > view.viewW + 64 || sy < -64 || sy > view.viewH + 64) continue;
      const frame = Math.floor(t * (bird ? 9 : fly ? 4 : 11) + phase) % 4;
      air.push({ key: kind + ':idle' + frame, sx: p.x, sy, pivotY: 0.5, flip: Math.cos(u) + Math.sin(u) < 0, alpha: fly ? night : 1 });
    }
  }
}
