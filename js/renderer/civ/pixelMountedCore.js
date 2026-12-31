// Core palette, 2.5D isometric drawing primitives, gaits and keys for Era 2-3
// mounted units, siege engines, wagons and fire ship. All colours are drawn
// strictly from the shared game palette (INK + ERA_INK + pixelSprites RAMPS).
import { INK } from './people/art.js';
import { ERA_INK } from './people/eraPalette.js';
import { crewOutfit } from './mountedCrew.js';

/**
 * Full palette for mounted/siege/wagon/fire-ship sprites.
 * Aligns 1:1 with people/ ERA_INK so composited real people rigs keep exact colours.
 * T, t, u = team colour.
 */
export const mountedPalette = {
  ...INK,
  ...ERA_INK,
  // Archer copper hair tones (matching people/archer.js)
  A: '#a5622f',
  B: '#74411f',
  C: '#4a1a18',
  // Extra aliases strictly from sharedColours() (unused in INK/ERA_INK/archer)
  W: '#fbf6ea', // bright white / specular
  Z: '#3a2c26', // dark slate shadow
  p: '#7c2a22', // dark wine crimson (unused in champion)
  P: '#4a1a18', // deepest maroon
  x: '#64408a', // royal purple
  X: '#9a72c0', // bright purple
  j: '#c98545', // warm bronze/tan
  J: '#a5622f', // bronze shade
  O: '#e0a03c', // warm amber flame
  E: '#3f5f2a', // leaf dark green
  M: '#1b2744', // deep steel navy shadow
  q: '#1a1210', // near-black charcoal
  Q: '#241a18', // soot shadow
};

/** Exact eras & unit ids covered by this module. */
export const MOUNTED_ERA_MIN = Object.freeze({
  horse_archer: 2,
  camel_rider: 2,
  camel_archer: 2,
  war_elephant: 2,
  war_chariot: 2,
  bullock_cart: 2,
  cavalry: 3,
  knight: 3,
  hussar: 3,
  paladin: 3,
  battering_ram: 2,
  mangonel: 3,
  trebuchet: 3,
  trade_cart: 3,
  supply_wagon: 3,
  fire_ship: 3,
  dragoon: 4,
  field_cannon: 4,
  bombard_cannon: 4,
  frigate: 4,
  cannon_galleon: 4,
  galley: 4,
  transport_ship: 4,
  mounted_rifleman: 5,
});

export const MOUNTED_TYPES = Object.freeze(Object.keys(MOUNTED_ERA_MIN));
export const MOUNTED_CLIP_COUNTS = Object.freeze({ idle: 4, walk: 8, attack: 6, death: 6 });

/**
 * Attack contact frame per unit (0..5) matching unitPoseFor timing in
 * js/renderer/civ/civUnitSprites.js (ranged/release/jet = 3, melee/slam = 4).
 */
export const MOUNTED_CONTACT_FRAME = Object.freeze({
  horse_archer: 3,
  camel_archer: 3,
  war_chariot: 3,
  mangonel: 3,
  trebuchet: 3,
  fire_ship: 3,
  dragoon: 3,
  mounted_rifleman: 3,
  field_cannon: 3,
  bombard_cannon: 3,
  frigate: 3,
  cannon_galleon: 3,
  galley: 3,
  camel_rider: 4,
  war_elephant: 4,
  cavalry: 4,
  knight: 4,
  hussar: 4,
  paladin: 4,
  battering_ram: 4,
});

export const isMountedArt = (typeId) => Object.hasOwn(MOUNTED_ERA_MIN, typeId);

/** True when this unit type should use pixelMounted art in the given era index. */
export function isMountedArtForEra(typeId, eraIndex = 0) {
  if (!isMountedArt(typeId)) return false;
  return (eraIndex | 0) >= MOUNTED_ERA_MIN[typeId];
}

export function mountedKey(unit, sel, eraIndex) {
  const typeId = unit?.typeId;
  const pose = ['walk', 'attack', 'death'].includes(sel?.pose) ? sel.pose : 'idle';
  const count = MOUNTED_CLIP_COUNTS[pose];
  const raw = Number.isFinite(sel?.phase) && pose !== 'death' ? Math.floor(sel.phase * count) : sel?.frame;
  const frame = Math.max(0, Math.min(count - 1, raw | 0));
  const dir8 = ((sel?.dir8 | 0) % 8 + 8) % 8;
  const view = Math.min(dir8, 8 - dir8);
  const era = Number.isFinite(eraIndex) ? (eraIndex | 0) : MOUNTED_ERA_MIN[typeId] ?? 2;
  const outfit = crewOutfit(typeId, unit?.equipment);
  return ['mounted', typeId, pose, frame, view, era].join(':') + (outfit ? '@' + outfit : '');
}

// ---------------------------------------------------------------- View math
// Screen heading vectors for drawn views 0..4 (eastern 1,2,3 are mirrored from NW,W,SW).
// view 0=N (away), 1=NW, 2=W (left profile), 3=SW, 4=S (toward camera).
const HEADINGS = [
  [0, -1],
  [-0.80, -0.60],
  [-1, 0],
  [-0.80, 0.60],
  [0, 1],
];

/**
 * Create a 2.5D isometric painter targeting a discrete character grid.
 * Local coords: lx forward (+front, -back), ly left/right (+right when facing W = away,
 * -ly = near camera on W/NW/SW!), lz up (+height, 0 = ground plane).
 */
export function makeScene(width, height, view, { cx = width / 2, groundY = height - 4, isoY = 0.44 } = {}) {
  const [hx, hy] = HEADINGS[view] || HEADINGS[2];
  // Perpendicular vector pointing to the unit's RIGHT side on screen.
  const rx = -hy;
  const ry = hx;
  const cmds = [];
  const fx = [];

  function proj(lx, ly, lz) {
    return [
      cx + lx * hx + ly * rx,
      groundY + (lx * hy + ly * ry) * isoY - lz,
      lx * hy + ly * ry, // larger depth = closer to camera (drawn later)
    ];
  }

  function add(depth, draw, bias = 0) {
    cmds.push({ d: depth + bias, draw });
  }

  function addFx(draw) {
    fx.push(draw);
  }

  function makeGrid() {
    return Array.from({ length: height }, () => Array(width).fill('.'));
  }

  function put(grid, x, y, c) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (c && c !== '.' && iy >= 1 && iy < height - 1 && ix >= 1 && ix < width - 1) {
      grid[iy][ix] = c;
    }
  }

  function line2d(grid, x0, y0, x1, y1, c, w = 1) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    const half = (w - 1) / 2;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      if (w <= 1) {
        put(grid, x, y, c);
      } else {
        for (let dy = -half; dy <= half; dy += 1) {
          for (let dx = -half; dx <= half; dx += 1) {
            if (dx * dx + dy * dy <= half * half + 0.35) put(grid, x + dx, y + dy, c);
          }
        }
      }
    }
  }

  function disc2d(grid, x, y, rx0, ry0, c, topLit = null, shade = null) {
    const irx = Math.max(0.5, rx0);
    const iry = Math.max(0.5, ry0);
    for (let j = -Math.ceil(iry); j <= Math.ceil(iry); j++) {
      const s = 1 - (j / iry) ** 2;
      if (s < 0) continue;
      const hw = Math.round(irx * Math.sqrt(s));
      for (let i = -hw; i <= hw; i++) {
        let col = c;
        if (topLit && j < -iry * 0.25 && i < irx * 0.35) col = topLit;
        else if (shade && (j > iry * 0.3 || i > irx * 0.45)) col = shade;
        put(grid, x + i, y + j, col);
      }
    }
  }

  function poly2d(grid, pts, c, outlineC = null) {
    let minY = Infinity, maxY = -Infinity;
    for (const [, y] of pts) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    minY = Math.max(1, Math.floor(minY));
    maxY = Math.min(height - 2, Math.ceil(maxY));
    for (let y = minY; y <= maxY; y++) {
      const xs = [];
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
          xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.round(xs[k]);
        const b = Math.round(xs[k + 1]);
        for (let x = a; x <= b; x++) put(grid, x, y, c);
      }
    }
    if (outlineC) {
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        line2d(grid, x1, y1, x2, y2, outlineC, 1);
      }
    }
  }

  function seg(a, b, r, base, { lit = null, shade = null, bias = 0, wScale = 1 } = {}) {
    const [x0, y0, d0] = proj(...a);
    const [x1, y1, d1] = proj(...b);
    const d = (d0 + d1) / 2;
    add(d, (g) => {
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = x0 + (x1 - x0) * t;
        const y = y0 + (y1 - y0) * t;
        disc2d(g, x, y, r * wScale, r, base, lit, shade);
      }
    }, bias);
  }

  function ball(p, rxy, rz, base, { lit = null, shade = null, bias = 0, rxMul = 1 } = {}) {
    const [x, y, d] = proj(...p);
    const sideFactor = Math.abs(hx);
    const ew = rxy * (1 + (rxMul - 1) * sideFactor);
    add(d, (g) => disc2d(g, x, y, ew, rz, base, lit, shade), bias);
  }

  function loft(a, b, ra, rb, base, { lit = null, shade = null, bias = 0 } = {}) {
    const [x0, y0, d0] = proj(...a);
    const [x1, y1, d1] = proj(...b);
    const d = (d0 + d1) / 2;
    add(d, (g) => {
      const n = Math.max(2, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const r = ra + (rb - ra) * t;
        const x = x0 + (x1 - x0) * t;
        const y = y0 + (y1 - y0) * t;
        disc2d(g, x, y, r, r, base, lit, shade);
      }
    }, bias);
  }

  function face(pts3, c, { bias = 0, edge = null, depth = null } = {}) {
    const ps = pts3.map((p) => proj(...p));
    const d = depth !== null ? depth : ps.reduce((s, p) => s + p[2], 0) / ps.length;
    add(d, (g) => poly2d(g, ps.map(([x, y]) => [x, y]), c, edge), bias);
  }

  function rod(a, b, c, { w = 1, bias = 0, glow = false } = {}) {
    const [x0, y0, d0] = proj(...a);
    const [x1, y1, d1] = proj(...b);
    if (glow) {
      addFx((g) => line2d(g, x0, y0, x1, y1, c, w));
    } else {
      add((d0 + d1) / 2, (g) => line2d(g, x0, y0, x1, y1, c, w), bias);
    }
  }

  function pt(p, c, { bias = 0, glow = false, r = 0 } = {}) {
    const [x, y, d] = proj(...p);
    if (glow) {
      addFx((g) => (r > 0 ? disc2d(g, x, y, r, r, c) : put(g, x, y, c)));
    } else {
      add(d, (g) => (r > 0 ? disc2d(g, x, y, r, r, c) : put(g, x, y, c)), bias);
    }
  }

  /**
   * 3D wheel centered at p, lying in the lx-lz plane (normal along ly).
   * Renders crisp high-contrast alternating spokes and a bright rim stud marker
   * so wheel rotation reads unmistakably during walk animation.
   */
  function wheel(center, radius, rimC, spokeC, hubC, {
    spokes = 6, angle = 0, tireC = 'h', rimW = 2, bias = 0, faceBias = 0,
    markerC = 'y', spokeAltC = 'l',
  } = {}) {
    const [cx0, cy0, cd] = proj(...center);
    const ux = hx;
    const uy = hy * isoY;
    const nSteps = Math.max(20, Math.round(radius * 4));
    const outerPts = [];
    const innerPts = [];
    const rIn = Math.max(1.5, radius - rimW);
    for (let i = 0; i < nSteps; i++) {
      const a = (i / nSteps) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      outerPts.push([cx0 + ca * radius * ux, cy0 + ca * radius * uy - sa * radius]);
      innerPts.push([cx0 + ca * rIn * ux, cy0 + ca * rIn * uy - sa * rIn]);
    }
    add(cd, (g) => {
      // Dark interior hub cavity for crisp spoke contrast
      if (Math.abs(hx) > 0.25) {
        disc2d(g, cx0, cy0, Math.max(1.2, rIn * Math.abs(hx)), rIn, 'd');
      }
      // Back rim thickness when wheel is angled
      if (Math.abs(hy) > 0.2) {
        const off = hy > 0 ? -1.4 : 1.4;
        for (let i = 0; i < nSteps; i++) {
          const [x1, y1] = outerPts[i];
          const [x2, y2] = outerPts[(i + 1) % nSteps];
          line2d(g, x1 + off, y1, x2 + off, y2, tireC, rimW);
        }
      }
      // Alternating light/dark spokes so spin is super clear!
      for (let s = 0; s < spokes; s++) {
        const a = angle + (s * Math.PI * 2) / spokes;
        const ca = Math.cos(a), sa = Math.sin(a);
        const col = s === 0 ? markerC : (s % 2 === 0 ? spokeAltC : spokeC);
        line2d(g, cx0, cy0, cx0 + ca * rIn * ux, cy0 + ca * rIn * uy - sa * rIn, col, s === 0 ? 2 : 1);
      }
      // Outer tire & rim
      for (let i = 0; i < nSteps; i++) {
        const [x1, y1] = outerPts[i];
        const [x2, y2] = outerPts[(i + 1) % nSteps];
        line2d(g, x1, y1, x2, y2, tireC, Math.max(1, rimW));
        const [ix1, iy1] = innerPts[i];
        const [ix2, iy2] = innerPts[(i + 1) % nSteps];
        line2d(g, ix1, iy1, ix2, iy2, rimC, 1);
      }
      // Orbiting bright iron/brass rivet stud at angle 0 (immediately shows wheel rotation!)
      const ma = angle;
      const mx = cx0 + Math.cos(ma) * (radius - rimW * 0.5) * ux;
      const my = cy0 + Math.cos(ma) * (radius - rimW * 0.5) * uy - Math.sin(ma) * (radius - rimW * 0.5);
      disc2d(g, mx, my, 1.3, 1.3, markerC);
      const ma2 = angle + Math.PI;
      const mx2 = cx0 + Math.cos(ma2) * (radius - rimW * 0.5) * ux;
      const my2 = cy0 + Math.cos(ma2) * (radius - rimW * 0.5) * uy - Math.sin(ma2) * (radius - rimW * 0.5);
      disc2d(g, mx2, my2, 1.1, 1.1, 'v');
      // Hub
      disc2d(g, cx0, cy0, Math.max(1.8, radius * 0.25), Math.max(1.8, radius * 0.25), hubC, 's', 'h');
    }, bias + faceBias);
  }

  function box(x0, x1, y0, y1, z0, z1, { top, front, back, left, right, edge = null, bias = 0 } = {}) {
    const f = {
      top:   [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
      front: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
      back:  [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]],
      left:  [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], // +ly
      right: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], // -ly
    };
    if (top)   face(f.top, top, { edge, bias });
    if (front) face(f.front, front, { edge, bias });
    if (back)  face(f.back, back, { edge, bias });
    if (left)  face(f.left, left, { edge, bias });
    if (right) face(f.right, right, { edge, bias });
  }

  function finish({ outlineColour = 'o' } = {}) {
    cmds.sort((a, b) => a.d - b.d);
    const grid = makeGrid();
    for (const cmd of cmds) cmd.draw(grid);

    const out = makeGrid();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (grid[y][x] !== '.') {
          out[y][x] = grid[y][x];
        } else if (
          (x > 0 && grid[y][x - 1] !== '.') ||
          (x + 1 < width && grid[y][x + 1] !== '.') ||
          (y > 0 && grid[y - 1][x] !== '.') ||
          (y + 1 < height && grid[y + 1][x] !== '.')
        ) {
          out[y][x] = outlineColour;
        }
      }
    }
    for (const draw of fx) draw(out);
    return out.map((r) => r.join(''));
  }

  return {
    view, hx, hy, rx, ry, proj, add, addFx, seg, ball, loft, face, rod, pt, wheel, box, finish,
  };
}

export function gaitState(kind, pose, f) {
  const walk = pose === 'walk';
  const idle = pose === 'idle';
  const breath = idle ? [0, 0.5, 0, -0.4][f % 4] : 0;
  if (!walk) {
    return {
      bob: breath,
      pitch: 0,
      roll: 0,
      legs: [
        { fwd: 0, lift: 0 },
        { fwd: 0, lift: 0 },
        { fwd: 0, lift: 0 },
        { fwd: 0, lift: 0 },
      ],
    };
  }
  const t = (f / 8) * Math.PI * 2;
  if (kind === 'camel') {
    const phases = [t, t + Math.PI, t + 0.25, t + Math.PI + 0.25];
    return {
      bob: Math.sin(t * 2) * 1.1,
      pitch: Math.cos(t * 2) * 0.6,
      roll: Math.sin(t) * 1.2,
      legs: phases.map((a) => ({ fwd: Math.cos(a) * 6.5, lift: Math.max(0, Math.sin(a)) * 4.5 })),
    };
  }
  if (kind === 'elephant') {
    const phases = [t, t + Math.PI, t + Math.PI * 0.55, t + Math.PI * 1.55];
    return {
      bob: Math.sin(t * 2) * 0.9,
      pitch: Math.sin(t) * 0.4,
      roll: Math.cos(t) * 0.8,
      legs: phases.map((a) => ({ fwd: Math.cos(a) * 4.2, lift: Math.max(0, Math.sin(a)) * 2.8 })),
    };
  }
  if (kind === 'ox') {
    const phases = [t, t + Math.PI, t + Math.PI * 0.9, t + Math.PI * 1.9];
    return {
      bob: Math.cos(t * 2) * 0.7,
      pitch: Math.sin(t * 2) * 0.3,
      roll: 0,
      legs: phases.map((a) => ({ fwd: Math.cos(a) * 4.2, lift: Math.max(0, Math.sin(a)) * 2.6 })),
    };
  }
  const phases = [t, t + Math.PI * 0.92, t + Math.PI, t + 0.08];
  return {
    bob: Math.cos(t * 2) * 1.6 + 0.6,
    pitch: Math.sin(t * 2) * 1.1,
    roll: 0,
    legs: phases.map((a) => ({ fwd: Math.cos(a) * 7.8, lift: Math.max(0, Math.sin(a)) * 5.8 })),
  };
}

/**
 * Shift rows vertically so the lowest opaque pixel lands squarely on targetRow.
 * Guarantees pixelPeople.personFrame() anchors idle, walk, attack and death on
 * the exact same ground line without floating or sinking.
 */
export function seatOnRow(rows, targetRow) {
  const h = rows.length, w = rows[0].length;
  let lowest = -1, top = h;
  for (let y = 0; y < h; y++) {
    if (/[^.]/.test(rows[y])) {
      if (y < top) top = y;
      lowest = y;
    }
  }
  if (lowest < 0 || lowest === targetRow) return rows;
  // Clamp shift so the sprite never clips off row 0 or row h - 1
  let shift = targetRow - lowest;
  if (top + shift < 1) shift = 1 - top;
  if (lowest + shift > h - 2) shift = (h - 2) - lowest;
  if (shift === 0) return rows;
  const empty = ".".repeat(w);
  const out = Array(h).fill(empty);
  for (let y = 0; y < h; y++) {
    const dy = y + shift;
    if (dy >= 0 && dy < h) out[dy] = rows[y];
  }
  return out;
}
