/**
 * Behaviour of the decorative animals (gazelle, boar and piglets, fox, rabbit, bear, heron, duck). Render-only:
 * it reads people, buildings and simulated cats, moves its own records and never writes to game state.
 * Speeds ease in and out and headings turn at a limited rate; the clip follows from what the body really does.
 */
import { AMBIENT, buildingNear, clamp, habitable, isWalkableTile, nextRand, overlaps, waterSide } from './ambientPlacement.js';
import { canGraze, clipSeconds, createAnim, driftFace, hasClip, screenPixels, stepAnim } from './wildlifeAnimator.js';
import { CAT_SPECIES } from '../../config/civ/wildlife.js';

const TAU = Math.PI * 2;
const MAX_STEP = 0.05; // seconds per behaviour step
const FOX_SIGHT = 6, POUNCE_RANGE = 1.3, POUNCE_TIME = 0.55, CATCH_CHANCE = 0.2;
const REAR_TIME = 1.5;
/** How far a cat frightens compared with a person: a stalking one is noticed late, a running one from far away. */
const CAT_FEAR = { stalk: 0.6, rest: 0.7, eat: 0.7, chase: 1.6, attack: 1.6 };
const CALM = new Set(['graze', 'look', 'walk', 'alert', 'stalk', 'eat', 'spear']);
const DODGE = [0.5, -0.5, 1.1, -1.1, 1.8, -1.8, 2.7];

/* ---- threats ---- */
const CELL = 12, GRID_THRESHOLD = 48;
const cellKey = (x, y) => y * 65536 + x;
const MAX_FEAR = Math.max(1.2, ...Object.values(CAT_FEAR));
/** Shared by all groups of one map: ground, buildings, threats and the result of the last threat search. */
export function createEnv(map, herds) {
  return { map, herds, rects: [], bodies: new Map(), cells: new Map(), links: new Int32Array(0), threats: new Float64Array(512), threatLen: 0, onScreen: () => false, dx: 0, dy: 0, dist: 0 };
}

/** Everyone who can frighten an animal, filtered once per picture: x, y, fear factor, 1 for cats. */
export function collectThreats(env, units, game) {
  const people = Array.isArray(units) ? units : [], cats = Array.isArray(game) ? game : [];
  if (env.threats.length < (people.length + cats.length) * 4) env.threats = new Float64Array((people.length + cats.length) * 8);
  let n = 0;
  const put = (o, fear, cat) => { env.threats[n++] = o.x; env.threats[n++] = o.y; env.threats[n++] = fear; env.threats[n++] = cat; };
  for (const u of people) {
    if (u && u.action !== 'dead' && u.insideBuildingId == null && Number.isFinite(u.x) && Number.isFinite(u.y)) put(u, 1, 0);
  }
  for (const c of cats) {
    if (c && (CAT_SPECIES.has(c.species) || c.species === 'wolf' || c.species === 'hyena') && c.state !== 'dead' && c.hp > 0 && Number.isFinite(c.x) && Number.isFinite(c.y)) put(c, CAT_FEAR[c.state] || 1.2, 1);
  }
  env.threatLen = n;
  // Positions stay live as each group moves. Rebuild buckets once per picture.
  env.bodies.clear();
  for (const d of cats) if (d && d.hp > 0 && d.state !== 'dead' && d.species !== 'fish' && d.species !== 'vulture') indexBody(env, d);
  for (const h of env.herds.values()) for (const a of h.animals) {
    if (!(a.alt > 0) && a.state !== 'gone' && a.state !== 'dead') indexBody(env, a);
  }
  // Small groups are cheaper to scan directly. Link larger groups by cell without per-unit allocations.
  const cells = env.cells;
  cells.clear();
  if (n < GRID_THRESHOLD * 4) return;
  if (env.links.length < n / 4) env.links = new Int32Array(env.threats.length / 4);
  for (let i = n - 4; i >= 0; i -= 4) {
    const key = cellKey(Math.floor(env.threats[i] / CELL), Math.floor(env.threats[i + 1] / CELL));
    env.links[i / 4] = cells.get(key) ?? -1;
    cells.set(key, i);
  }
}

/** Nearest threat within `radius`: sets env.dx/dy (unit vector away from it) and env.dist. */
export function threatened(env, kind, x, y, radius) {
  const t = env.threats, bold = kind === 'bear' ? 0.5 : 1; // cats do not worry a bear much
  let best = radius * radius, hit = -1;
  const grid = env.cells.size > 0, reach = radius * MAX_FEAR;
  const minX = grid ? Math.floor((x - reach) / CELL) : 0, maxX = grid ? Math.floor((x + reach) / CELL) : 0;
  const minY = grid ? Math.floor((y - reach) / CELL) : 0, maxY = grid ? Math.floor((y + reach) / CELL) : 0;
  for (let cy = minY; cy <= maxY; cy++) for (let cx = minX; cx <= maxX; cx++) {
    const first = grid ? (env.cells.get(cellKey(cx, cy)) ?? -1) : 0;
    for (let i = first; i >= 0 && i < env.threatLen; i = grid ? env.links[i / 4] : i + 4) {
      const dx = x - t[i], dy = y - t[i + 1], fear = t[i + 2] * (t[i + 3] ? bold : 1);
      const d = (dx * dx + dy * dy) / (fear * fear);
      if (d < best || (d === best && i < hit)) { best = d; hit = i; }
    }
  }
  if (hit < 0) return false;
  const dx = x - t[hit], dy = y - t[hit + 1], len = Math.hypot(dx, dy);
  env.dx = len > 1e-4 ? dx / len : 1;
  env.dy = len > 1e-4 ? dy / len : 0;
  env.dist = Math.sqrt(best);
  return true;
}
const senses = (a, env, radius) => threatened(env, a.kind, a.x, a.y, radius);

/* ---- movement ---- */
function rotate(a, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), x = a.hx * c - a.hy * s;
  a.hy = a.hx * s + a.hy * c;
  a.hx = x;
}

const BODY_CELL = 3;
function indexBody(env, a) {
  const key = cellKey(Math.floor(a.x / BODY_CELL), Math.floor(a.y / BODY_CELL));
  let bucket = env.bodies.get(key);
  if (!bucket) env.bodies.set(key, bucket = []);
  bucket.push(a);
}

function bodyRadius(kind) {
  if (kind === 'rabbit' || kind === 'piglet' || kind === 'duck' || kind === 'snake') return 0.21;
  if (kind === 'bear' || kind === 'bison' || kind === 'mammoth') return 0.55;
  return 0.36;
}

function clearOfBodies(env, a, x, y) {
  const cx = Math.floor(x / BODY_CELL), cy = Math.floor(y / BODY_CELL);
  for (let j = cy - 1; j <= cy + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
    const bucket = env.bodies.get(cellKey(i, j));
    if (!bucket) continue;
    for (const other of bucket) {
      if (other === a || other.alt > 0 || other.state === 'dead' || other.state === 'gone') continue;
      const gap = a.prey === other && a.state === 'pounce' ? 0.3 : bodyRadius(a.kind) + bodyRadius(other.kind || other.species);
      const d2 = (x - other.x) ** 2 + (y - other.y) ** 2;
      // If already crowded, allow steps that increase separation.
      if (d2 < gap * gap && d2 <= (a.x - other.x) ** 2 + (a.y - other.y) ** 2) return false;
    }
  }
  return true;
}

// Gameplay cannot depend on camera-local wildlife. When a simulated body
// approaches, the decorative animal yields sideways on its own layer.
function yieldToGame(env, a, dt) {
  const cx = Math.floor(a.x / BODY_CELL), cy = Math.floor(a.y / BODY_CELL);
  for (let j = cy - 1; j <= cy + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
    const bucket = env.bodies.get(cellKey(i, j));
    if (!bucket) continue;
    for (const d of bucket) {
      if (!d.species) continue;
      const dx = a.x - d.x, dy = a.y - d.y, gap = bodyRadius(a.kind) + bodyRadius(d.species);
      const dist = Math.hypot(dx, dy);
      if (dist >= gap) continue;
      const step = Math.min(gap - dist, dt * 3.5);
      const angle = Math.atan2(dy, dx);
      for (const turn of [0, 0.9, -0.9]) {
        const x = a.x + Math.cos(angle + turn) * step, y = a.y + Math.sin(angle + turn) * step;
        if (!open(env, a, x, y) || !clearOfBodies(env, a, x, y)) continue;
        a.x = x; a.y = y;
        return;
      }
    }
  }
}

function open(env, a, x, y) {
  return isWalkableTile(env.map, x, y) && (!buildingNear(env.rects, x, y) || !!buildingNear(env.rects, a.x, a.y));
}

/** Move along the heading, sliding around water, rock and buildings. False when it is boxed in. */
function advance(a, env, dt) {
  const step = a.speed * dt;
  if (!(step > 0)) return true;
  const look = Math.max(step, 0.55);
  for (let pass = 0; pass < 2; pass++) {
    for (let k = -1; k < DODGE.length; k++) {
      const c = k < 0 ? 1 : Math.cos(DODGE[k]), s = k < 0 ? 0 : Math.sin(DODGE[k]);
      const hx = a.hx * c - a.hy * s, hy = a.hx * s + a.hy * c;
      const x = a.x + hx * step, y = a.y + hy * step;
      if (!open(env, a, x, y) || !clearOfBodies(env, a, x, y)) continue;
      if (pass === 0 && !open(env, a, a.x + hx * look, a.y + hy * look)) continue;
      a.hx = hx; a.hy = hy;
      a.x += hx * step; a.y += hy * step;
      return true;
    }
  }
  a.speed = 0;
  return false;
}

/** Turn towards a direction and ease to a speed; sharp turns are taken slowly, a standing animal turns quickly. */
function steer(a, dx, dy, target, dt) {
  const d = AMBIENT[a.kind], dot = a.hx * dx + a.hy * dy, most = d.turn * dt * (a.speed < 0.15 ? 4 : 1);
  rotate(a, clamp(Math.atan2(a.hx * dy - a.hy * dx, dot), -most, most));
  a.speed += clamp(target * Math.max(0.35, dot) - a.speed, -d.brake * dt, d.accel * dt);
}
function go(a, env, dx, dy, target, dt) { steer(a, dx, dy, target, dt); return advance(a, env, dt); }

/** Roll to a stop. */
function coast(a, env, dt) {
  a.speed = Math.max(0, a.speed - AMBIENT[a.kind].brake * dt);
  advance(a, env, dt);
}

/* ---- changing state ---- */
function enter(a, state, timer) { a.state = state; a.timer = timer; }
function rest(a) {
  a.look = 0;
  const r = nextRand(a);
  if (a.kind === 'heron') enter(a, 'look', 4 + r * 9);
  else if (a.kind === 'fox') enter(a, 'look', 2.5 + r * 4);
  else if (a.kind === 'bear') enter(a, 'look', 4 + r * 6);
  else if (!canGraze(a.kind)) enter(a, 'look', 3 + r * 5);
  else if (a.kind === 'rabbit') enter(a, 'graze', 2 + r * 3.5);
  else if (a.kind === 'duck') enter(a, 'graze', 2.5 + r * 4);
  else enter(a, 'graze', 3.5 + r * 5.5);
}
/** Which way a threat (or prey) lies on screen, to look at it. */
function faceAway(a, dx, dy) { a.look = dx - dy > 0 ? -1 : 1; }

function alarm(a, env, seconds) {
  faceAway(a, env.dx, env.dy);
  a.wary = 5;
  a.prey = null;
  enter(a, 'alert', seconds);
}

function startFlee(a, dx, dy, wait = 0) {
  const len = Math.hypot(dx, dy) || 1;
  a.fx = dx / len; a.fy = dy / len;
  a.wait = wait; a.zigTime = 0; a.prey = null;
  enter(a, 'flee', 1.4 + nextRand(a) * 0.8);
}

/** One bolts, the others follow a moment later in the same direction. */
function fleeTogether(a, herd, env) {
  const { dx, dy } = env;
  startFlee(a, dx, dy, 0);
  for (const o of herd.animals) if (o !== a && CALM.has(o.state)) startFlee(o, dx, dy, 0.05 + nextRand(o) * 0.3);
}

/** A walk target near home or, for followers, beside the leader. */
function wander(a, herd, env, hurry = 1) {
  const lead = a.lead && CALM.has(a.lead.state) ? a.lead : null;
  if (buildingNear(env.rects, a.homeX, a.homeY)) { a.homeX = a.x; a.homeY = a.y; } // the settlement has grown over its home
  const away = Math.hypot(a.x - a.homeX, a.y - a.homeY) > 3;
  const cx = lead ? lead.tx : away ? a.homeX : a.x, cy = lead ? lead.ty : away ? a.homeY : a.y;
  for (let i = 0; i < 8; i++) {
    const ang = nextRand(a) * TAU, rad = a.kind === 'piglet' ? 0.7 + nextRand(a) * 0.6 : lead ? 0.7 + nextRand(a) * 1.1 : 0.35 + nextRand(a) * 1.85;
    const x = cx + Math.cos(ang) * rad, y = cy + Math.sin(ang) * rad * 0.85, dist = Math.hypot(x - a.x, y - a.y);
    if (dist < 0.3 || !habitable(env.map, a.kind, x, y) || !open(env, a, (a.x + x) * 0.5, (a.y + y) * 0.5) || buildingNear(env.rects, x, y)) continue;
    if (herd.animals.some((o) => o !== a && o.state !== 'gone' && overlaps(x, y, o.tx, o.ty))) continue;
    a.tx = x; a.ty = y; a.hurry = hurry;
    enter(a, 'walk', 1 + (dist / (AMBIENT[a.kind].walk * hurry)) * 1.6);
    if (!a.lead) for (const o of herd.animals) if (o !== a && (o.state === 'graze' || o.state === 'look')) o.timer = Math.min(o.timer, 0.3 + o.seed * 1.2);
    return;
  }
  a.tx = a.x; a.ty = a.y;
  rest(a);
}

/* ---- fox and rabbit ---- */
function findRabbit(a, env) {
  let best = null, near = FOX_SIGHT;
  for (const herd of env.herds.values()) {
    if (herd.kind !== 'rabbit') continue;
    for (const r of herd.animals) {
      const d = Math.hypot(r.x - a.x, r.y - a.y);
      if (d < near && d > 0.8 && (r.state === 'graze' || r.state === 'look' || r.state === 'walk')) { near = d; best = r; }
    }
  }
  return best;
}

function giveUp(a, hunger) {
  a.prey = null;
  a.hunger = hunger * (0.8 + nextRand(a) * 0.5);
  enter(a, 'look', 1.2 + nextRand(a));
}

function pounce(a, r, dist) {
  a.caught = nextRand(a) < CATCH_CHANCE;
  a.reach = dist;
  faceAway(a, a.x - r.x, a.y - r.y);
  enter(a, 'pounce', POUNCE_TIME);
  if (a.caught) { faceAway(r, r.x - a.x, r.y - a.y); r.speed = 0; enter(r, 'alert', POUNCE_TIME + 0.5); } // frozen with fear
  else startFlee(r, r.x - a.x, r.y - a.y, 0.1 + nextRand(r) * 0.08);
}

/* ---- wings ---- */
function findLanding(a, env, awayX, awayY) {
  let best = null, score = Infinity;
  for (let i = 0; i < 40; i++) {
    const ang = nextRand(a) * TAU, rad = 5 + nextRand(a) * 8;
    const x = Math.floor(a.x + Math.cos(ang) * rad) + 0.5, y = Math.floor(a.y + Math.sin(ang) * rad) + 0.5;
    if (!habitable(env.map, a.kind, x, y) || buildingNear(env.rects, x, y) || threatened(env, a.kind, x, y, AMBIENT[a.kind].see + 1)) continue;
    const s = rad + (Math.cos(ang) * awayX + Math.sin(ang) * awayY < 0 ? 8 : 0); // rather not over the threat's head
    if (s < score) { score = s; best = { x, y }; }
  }
  return best;
}

/** The whole group takes off for another stretch of shore, or leaves for a while when there is none. */
function flyAway(a, herd, env) {
  const ax = env.dx, ay = env.dy, spot = findLanding(a, env, ax, ay), taken = [];
  for (const o of herd.animals) {
    if (o.state === 'fly' || o.state === 'gone') continue;
    let x = spot ? spot.x : o.x + ax * 16, y = spot ? spot.y : o.y + ay * 16;
    for (let k = 0; spot && taken.length && k < 12; k++) {
      const ang = nextRand(o) * TAU, rad = 0.8 + k * 0.1, px = spot.x + Math.cos(ang) * rad, py = spot.y + Math.sin(ang) * rad;
      if (!habitable(env.map, o.kind, px, py) || taken.some((q) => overlaps(px, py, q.x, q.y))) continue;
      x = px; y = py;
      break;
    }
    taken.push({ x, y });
    o.tx = x; o.ty = y; o.leaving = !spot;
    if (spot) { o.homeX = x; o.homeY = y; }
    o.wait = o === a ? 0 : 0.05 + nextRand(o) * 0.35;
    enter(o, 'fly', 0);
  }
  if (spot) { herd.anchorX = spot.x; herd.anchorY = spot.y; }
}

function fly(a, env, dt) {
  if (a.wait > 0) { a.wait -= dt; coast(a, env, dt); return; }
  const d = AMBIENT[a.kind], dx = a.tx - a.x, dy = a.ty - a.y, dist = Math.hypot(dx, dy);
  if (dist > 1e-3) {
    if (dist < 1) { a.hx = dx / dist; a.hy = dy / dist; } // final approach
    steer(a, dx / dist, dy / dist, Math.min(d.flee, 0.5 + dist * 1.1), dt);
    const step = Math.min(dist, a.speed * dt);
    a.x += a.hx * step; a.y += a.hy * step;
  }
  const height = a.leaving ? d.wings : d.wings * Math.min(1, dist / 2.4);
  a.alt = Math.max(0, a.alt + clamp(height - a.alt, -30 * dt, 24 * dt));
  if (dist > 0.12) return;
  if (a.leaving) { enter(a, 'gone', 30 + nextRand(a) * 30); return; }
  if (a.alt > 1) return;
  a.alt = 0; a.speed = 0; a.wary = 2;
  enter(a, 'look', 1.5 + nextRand(a) * 2);
}

/** Out of sight: comes back later, on foot where nobody sees it appear, or flying in. */
function away(a, env, dt) {
  a.timer -= dt;
  if (a.timer > 0) return;
  if (!habitable(env.map, a.kind, a.homeX, a.homeY) || buildingNear(env.rects, a.homeX, a.homeY) || threatened(env, a.kind, a.homeX, a.homeY, AMBIENT[a.kind].see)) { a.timer = 10; return; }
  if (AMBIENT[a.kind].wings) { a.leaving = false; a.wait = 0; a.tx = a.homeX; a.ty = a.homeY; enter(a, 'fly', 0); return; }
  if (env.onScreen(a.homeX, a.homeY) && a.timer > -60) return;
  a.x = a.tx = a.homeX; a.y = a.ty = a.homeY; a.speed = 0;
  a.anim = createAnim(a.kind, a.seed, a.hx - a.hy < 0 ? -1 : 1);
  rest(a);
}

/* ---- noticing danger, per species; `near` = inside the distance at which it must act ---- */
const REACT = {
  gazelle(a, herd, env, near) {
    if (near) fleeTogether(a, herd, env);
    else if (a.wary <= 0) for (const o of herd.animals) if (CALM.has(o.state)) alarm(o, env, 0.5 + nextRand(o) * 0.6); // every head goes up
  },
  rabbit(a, herd, env, near) {
    if (env.dist < AMBIENT.rabbit.run * 0.55) startFlee(a, env.dx, env.dy);
    else if (a.state !== 'alert' && (near || a.wary <= 0)) alarm(a, env, near ? 0.25 + nextRand(a) * 0.25 : 0.8 + nextRand(a));
  },
  fox(a, herd, env, near) {
    if (near) startFlee(a, env.dx, env.dy);
    else if (a.wary <= 0) alarm(a, env, 0.7 + nextRand(a) * 0.6);
  },
  boar(a, herd, env, near) {
    const young = herd.animals.length > 1;
    if (a.cool > 0) { if (near) fleeTogether(a, herd, env); return; }
    if (!near && !young) { if (a.wary <= 0) alarm(a, env, 0.8); return; }
    faceAway(a, env.dx, env.dy);
    a.fx = env.dx; a.fy = env.dy;
    enter(a, 'stand', young ? 0.9 + nextRand(a) * 0.5 : 0.45);
    for (const o of herd.animals) if (o !== a && o.state !== 'flee') enter(o, 'gather', 4);
  },
  piglet(a, herd, env, near) {
    if (a.lead?.state === 'flee' || !a.lead) startFlee(a, env.dx, env.dy);
    else if (near && a.lead.cool <= 0 && CALM.has(a.lead.state)) REACT.boar(a.lead, herd, env, true); // squeals for its mother
    else if (near) startFlee(a, env.dx, env.dy);
  },
  bear(a, herd, env, near) {
    if (a.cool > 0) { if (near) startFlee(a, env.dx, env.dy, 0.3); return; }
    faceAway(a, env.dx, env.dy);
    a.cool = 7;
    enter(a, 'rear', REAR_TIME);
  },
  heron(a, herd, env, near) {
    if (near) flyAway(a, herd, env);
    else if (a.wary <= 0) alarm(a, env, 1 + nextRand(a));
  },
};
REACT.duck = REACT.heron;

const spot = { x: 0, y: 0 };
/** A follower's own place on the side (dx, dy) of its leader. The result is reused by the next call. */
function placeBeside(a, herd, dx, dy) {
  const i = herd.animals.indexOf(a), side = (i - herd.animals.length / 2) * 0.75, back = 1 + (i & 1) * 0.4;
  spot.x = a.lead.x + dx * back - dy * side;
  spot.y = a.lead.y + dy * back + dx * side;
  return spot;
}

/* ---- what each state does ---- */
function idleState(a, herd, env, dt) {
  coast(a, env, dt);
  if (a.state === 'graze' && !canGraze(a.kind)) enter(a, 'look', a.kind === 'bear' ? 3.5 + nextRand(a) * 5.5 : 2.5 + nextRand(a) * 4);
  a.timer -= dt;
  if (a.lead && a.timer > 0.4 && CALM.has(a.lead.state) && Math.hypot(a.lead.x - a.x, a.lead.y - a.y) > (a.kind === 'piglet' ? 2 : 3.2)) { wander(a, herd, env, 1.7); return; }
  if (a.kind === 'fox' && a.hunger <= 0) {
    a.hunger = 0.6; // look again soon
    a.prey = findRabbit(a, env);
    if (a.prey) { enter(a, 'stalk', 16); return; }
  }
  if (a.timer > 0) return;
  const r = nextRand(a);
  if (a.kind === 'heron') {
    if (a.state === 'graze' || r < 0.2) rest(a);
    else if (r < 0.65) { a.look = waterSide(env.map, a.x, a.y); enter(a, 'spear', clipSeconds('heron', 'attack') + 0.05); }
    else wander(a, herd, env);
  } else if (a.kind === 'fox') {
    if (r < 0.35) enter(a, 'look', 2 + nextRand(a) * 3.5);
    else wander(a, herd, env);
  } else if (a.kind === 'bear') {
    if (r < 0.45) enter(a, 'look', 3.5 + nextRand(a) * 5.5);
    else wander(a, herd, env);
  } else if (!canGraze(a.kind)) {
    if (r < 0.4) enter(a, 'look', 2.5 + nextRand(a) * 4);
    else wander(a, herd, env);
  } else if (a.kind === 'rabbit') {
    if (a.state === 'graze' && r < 0.5) enter(a, 'look', 1 + nextRand(a) * 1.8);
    else if (a.state === 'look' && r < 0.45) rest(a);
    else wander(a, herd, env);
  } else if (a.kind === 'duck') {
    if (a.state === 'graze' && r < 0.45) enter(a, 'look', 1.5 + nextRand(a) * 2.5);
    else if (a.state === 'look' && r < 0.5) rest(a);
    else wander(a, herd, env);
  } else if (a.state === 'graze' && r < 0.35) enter(a, 'look', 1.2 + nextRand(a) * 2);
  else if (a.state === 'look' && r < 0.45) rest(a);
  else wander(a, herd, env);
}

const STATES = {
  graze: idleState,
  look: idleState,
  walk(a, herd, env, dt) {
    const dx = a.tx - a.x, dy = a.ty - a.y, dist = Math.hypot(dx, dy);
    a.timer -= dt;
    if (dist < 0.1 || a.timer <= 0 || !go(a, env, dx / dist, dy / dist, AMBIENT[a.kind].walk * a.hurry * clamp(dist / 0.35, 0.4, 1), dt)) rest(a);
  },
  alert(a, herd, env, dt) {
    coast(a, env, dt);
    a.timer -= dt;
    if (a.timer > 0) return;
    const d = AMBIENT[a.kind];
    if (a.kind === 'gazelle' && senses(a, env, d.see * 0.9)) fleeTogether(a, herd, env);
    else if (a.kind === 'rabbit' && senses(a, env, d.run * 1.2)) startFlee(a, env.dx, env.dy);
    else enter(a, 'look', 0.6 + nextRand(a));
  },
  flee(a, herd, env, dt) {
    if (a.wait > 0) { a.wait -= dt; coast(a, env, dt); return; }
    const d = AMBIENT[a.kind];
    a.timer -= dt;
    if (senses(a, env, d.see * 1.2)) {
      const k = Math.min(1, dt * 4), x = a.fx + (env.dx - a.fx) * k, y = a.fy + (env.dy - a.fy) * k, len = Math.hypot(x, y);
      if (len > 0.05) { a.fx = x / len; a.fy = y / len; }
      a.timer = Math.max(a.timer, 0.6);
    }
    let bend = 0, speed = d.flee, fx = a.fx, fy = a.fy;
    if (a.kind === 'gazelle') bend = 0.6 * herd.zigSide; // the group zigzags as one
    else if (a.kind === 'rabbit') {
      a.zigTime -= dt;
      if (a.zigTime <= 0) { a.zigTime = 0.3 + nextRand(a) * 0.35; a.zig = (a.zig > 0 ? -1 : 1) * (0.35 + nextRand(a) * 0.6); }
      bend = a.zig;
      speed *= 1 + 0.35 * Math.sin(a.anim.phase * TAU); // bounds
    } else if (a.kind === 'piglet' && a.lead?.state === 'flee') {
      const p = placeBeside(a, herd, a.lead.fx, a.lead.fy), mx = p.x - a.x, my = p.y - a.y, gap = Math.hypot(mx, my);
      fx = a.lead.hx + mx * 1.5; fy = a.lead.hy + my * 1.5; // stays ahead of its mother, away from the danger
      const len = Math.hypot(fx, fy) || 1; fx /= len; fy /= len;
      speed = clamp(a.lead.speed + (mx * a.lead.hx + my * a.lead.hy) * 2, 0.6, d.flee * (gap > 1.5 ? 1.1 : 1));
    }
    const c = Math.cos(bend), s = Math.sin(bend), moved = go(a, env, fx * c - fy * s, fx * s + fy * c, speed * clamp(a.timer / 0.4, 0.45, 1), dt);
    if (a.timer > 0 && moved) return;
    a.wary = 1.5;
    if (!moved) { a.fx = -a.fy; a.fy = fx; } // boxed in: try sideways next time
    a.tx = a.x; a.ty = a.y;
    faceAway(a, a.fx, a.fy); // stops and looks back
    enter(a, 'look', 1 + nextRand(a) * 1.5);
  },
  /* boar */
  stand(a, herd, env, dt) {
    coast(a, env, dt);
    a.timer -= dt;
    if (a.timer > 0) return;
    if (!senses(a, env, AMBIENT.boar.see * 1.1)) { a.wary = 3; enter(a, 'look', 1); return; }
    if (herd.animals.length > 1 && env.dist > 1) { a.fx = env.dx; a.fy = env.dy; enter(a, 'charge', 0.7); return; }
    a.cool = 12;
    fleeTogether(a, herd, env);
  },
  charge(a, herd, env, dt) {
    a.timer -= dt;
    const clear = senses(a, env, 9) && env.dist > 1.2;
    if (a.timer > 0 && clear && go(a, env, -env.dx, -env.dy, AMBIENT.boar.flee, dt)) { faceAway(a, env.dx, env.dy); return; }
    enter(a, 'toss', clipSeconds('boar', 'attack')); // stops short and tosses its tusks
  },
  toss(a, herd, env, dt) {
    coast(a, env, dt);
    a.timer -= dt;
    if (a.timer > 0) return;
    a.cool = 12;
    if (senses(a, env, AMBIENT.boar.see * 1.3)) {
      startFlee(a, env.dx, env.dy);
      for (const o of herd.animals) if (o !== a) startFlee(o, env.dx, env.dy, nextRand(o) * 0.15);
    } else enter(a, 'look', 1.5);
  },
  gather(a, herd, env, dt) {
    const m = a.lead;
    a.timer -= dt;
    if (!m || a.timer <= 0 || !(m.state === 'stand' || m.state === 'charge' || m.state === 'toss')) { enter(a, 'look', 1); return; }
    const p = placeBeside(a, herd, m.fx, m.fy), dx = p.x - a.x, dy = p.y - a.y, dist = Math.hypot(dx, dy);
    faceAway(a, m.fx, m.fy);
    if (dist < 0.2) coast(a, env, dt);
    else go(a, env, dx / dist, dy / dist, AMBIENT.piglet.flee * clamp(dist, 0.3, 1), dt);
  },
  /* bear */
  rear(a, herd, env, dt) {
    coast(a, env, dt);
    a.timer -= dt;
    if (a.timer > 0) return;
    if (senses(a, env, AMBIENT.bear.run * 1.4)) startFlee(a, env.dx, env.dy, 0.4);
    else enter(a, 'look', 1.5 + nextRand(a));
  },
  /* heron */
  spear(a, herd, env, dt) {
    coast(a, env, dt);
    a.timer -= dt;
    if (a.timer <= 0) enter(a, 'graze', 1.2 + nextRand(a));
  },
  /* fox */
  stalk(a, herd, env, dt) {
    const r = a.prey, dx = r ? r.x - a.x : 0, dy = r ? r.y - a.y : 0, dist = Math.hypot(dx, dy);
    a.timer -= dt;
    if (!r || !CALM.has(r.state) || dist > FOX_SIGHT + 2 || a.timer <= 0) { giveUp(a, 10); return; }
    if (dist < POUNCE_RANGE) { pounce(a, r, dist); return; }
    if (dist < 2.4 && r.state !== 'alert' && nextRand(r) < dt * 0.25) { faceAway(r, -dx, -dy); enter(r, 'alert', 0.8 + nextRand(r)); } // it hears something
    const creep = r.state === 'alert' ? 0.02 : dist > 3 ? 0.6 : 0.34; // stands still while the rabbit looks
    if (!go(a, env, dx / dist, dy / dist, creep, dt)) giveUp(a, 10);
  },
  pounce(a, herd, env, dt) {
    const r = a.prey, u = 1 - a.timer / POUNCE_TIME;
    a.timer -= dt;
    if (r && u > 0.15) { // crouch, then one long leap that slows on landing
      const dx = r.x - a.x, dy = r.y - a.y, dist = Math.hypot(dx, dy) || 1;
      if (u < 0.5) { a.hx = dx / dist; a.hy = dy / dist; }
      a.speed = dist < 0.12 ? 0 : Math.min(4.5, ((a.reach * Math.PI) / (2 * 0.85 * POUNCE_TIME)) * Math.sin((Math.PI * (u - 0.15)) / 0.85));
      advance(a, env, dt);
    } else coast(a, env, dt);
    if (a.timer > 0) return;
    if (a.caught && r && r.state !== 'dead' && r.state !== 'gone' && Math.hypot(r.x - a.x, r.y - a.y) < 0.6) {
      const respawn = 45 + nextRand(r) * 45;
      a.prey = null; a.hunger = 70 + nextRand(a) * 60; a.speed = 0;
      const eatTime = 4.5 + nextRand(a) * 2;
      enter(a, 'eat', eatTime);
      r.speed = 0; r.prey = null; r.respawn = respawn;
      enter(r, 'dead', eatTime);
    } else enter(a, 'chase', 1.1 + nextRand(a) * 0.5);
  },
  chase(a, herd, env, dt) {
    const r = a.prey, dx = r ? r.x - a.x : 0, dy = r ? r.y - a.y : 0, dist = Math.hypot(dx, dy);
    a.timer -= dt;
    if (!r || r.state === 'dead' || r.state === 'gone' || a.timer <= 0 || dist < 0.05) { giveUp(a, 25); return; }
    if (r.state === 'flee') { r.fx = dx / dist; r.fy = dy / dist; r.timer = Math.max(r.timer, 0.7); }
    else if (CALM.has(r.state)) startFlee(r, dx, dy);
    if (!go(a, env, dx / dist, dy / dist, AMBIENT.fox.flee, dt)) giveUp(a, 25);
  },
  eat(a, herd, env, dt) {
    coast(a, env, dt);
    a.timer -= dt;
    if (a.timer <= 0) enter(a, 'look', 1.5);
  },
};

/* ---- pictures ---- */
const ONE_SHOT = new Set(['spear', 'toss', 'rear', 'pounce']);

/** The clip that fits what the body does now. */
function clipOf(a) {
  if (a.state === 'dead') return a.anim.clip !== 'dead' && hasClip(a.kind, 'death') && !(a.anim.clip === 'death' && a.anim.done) ? 'death' : 'dead';
  if (a.state === 'fly' && !(a.wait > 0)) return 'fly';
  if (ONE_SHOT.has(a.state)) return 'attack';
  const fast = AMBIENT[a.kind].walk * (a.anim.clip === 'run' ? 1.4 : 1.9);
  if (a.speed > fast && hasClip(a.kind, 'run')) return 'run';
  if (a.speed > 0.05) return a.state === 'stalk' ? 'stalk' : 'walk';
  if (a.state === 'stalk') return 'stalk'; // frozen in a crouch
  if (a.state === 'eat') return hasClip(a.kind, 'eat') ? 'eat' : canGraze(a.kind) ? 'graze' : 'idle';
  if (a.state === 'graze') return canGraze(a.kind) ? 'graze' : 'idle';
  return (a.state === 'alert' || a.state === 'stand' || a.state === 'gather') && hasClip(a.kind, 'alert') ? 'alert' : 'idle';
}

function animate(a, dt, dx, dy) {
  const dead = a.state === 'dead';
  const moving = driftFace(a.anim, dx, dy, dt), progress = a.state === 'rear' ? 1 - a.timer / REAR_TIME : -1;
  stepAnim(a.anim, clipOf(a), dt, screenPixels(dx, dy), dead ? 0 : a.speed > 0.05 ? moving : a.look || 0, progress);
  a.clip = a.anim.clip; a.frame = a.anim.frame; a.face = a.anim.face;
}

/** Water dug under an animal: the nearest dry tile. */
function toDryLand(a, env) {
  const cx = Math.floor(a.x) + 0.5, cy = Math.floor(a.y) + 0.5;
  for (let r = 1; r <= 10; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !isWalkableTile(env.map, cx + dx, cy + dy)) continue;
    a.x = cx + dx; a.y = cy + dy; a.speed = 0;
    rest(a);
    return;
  }
}

function think(a, herd, env, dt) {
  a.wary = Math.max(0, a.wary - dt);
  a.cool = Math.max(0, a.cool - dt);
  a.hunger -= dt;
  if (a.state === 'gone') { away(a, env, dt); return; }
  if (a.state === 'dead') {
    a.speed = 0;
    a.timer -= dt;
    if (a.timer <= 0) enter(a, 'gone', a.respawn > 0 ? a.respawn : 45 + nextRand(a) * 45);
    return;
  }
  if (a.state === 'fly') { fly(a, env, dt); return; }
  if (!isWalkableTile(env.map, a.x, a.y)) toDryLand(a, env);
  if (CALM.has(a.state) || a.state === 'chase') {
    const { see, run } = AMBIENT[a.kind];
    if (senses(a, env, see)) REACT[a.kind](a, herd, env, env.dist < run);
    else {
      const b = buildingNear(env.rects, a.x, a.y);
      if (b) startFlee(a, a.x - clamp(a.x, b.x0, b.x1) || 1e-3, a.y - clamp(a.y, b.y0, b.y1));
    }
    if (a.state === 'fly') return;
  }
  STATES[a.state](a, herd, env, dt);
}

/** Advance one group by `seconds` of game time. */
export function updateHerd(herd, env, seconds) {
  const steps = Math.min(8, Math.ceil(seconds / MAX_STEP - 1e-9));
  for (let i = 0; i < steps; i++) {
    const dt = seconds / steps;
    herd.zigTime += dt;
    if (herd.zigTime > 0.65) { herd.zigTime = 0; herd.zigSide = -herd.zigSide; }
    for (const a of herd.animals) {
      const { x, y } = a;
      think(a, herd, env, dt);
      if (!a.alt && a.state !== 'dead' && a.state !== 'gone') yieldToGame(env, a, dt);
      animate(a, dt, a.x - x, a.y - y);
    }
  }
}
