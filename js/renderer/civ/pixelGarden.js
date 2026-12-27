/**
 * Hand-crafted decorative garden wildlife sprites (peacock, parrot, squirrel, butterfly, firefly).
 * Zero imports, pure and deterministic. All frames face RIGHT with '.' transparent and equal-length rows.
 * Every hex exists in PALETTE or RAMPS of js/renderer/civ/pixelSprites.js.
 */

export const GARDEN_PALETTES = Object.freeze({
  peacock: Object.freeze({
    o: '#2b1d16', // outline
    e: '#120d0c', // pupil
    W: '#fbf6ea', // cheek white
    n: '#1b2744', // deepest indigo (neck shadow / eyespot core)
    b: '#28437a', // royal navy blue
    B: '#3a6bb4', // bright sapphire blue
    l: '#64a0dc', // sunlit blue neck/chest highlight
    L: '#a9d3f0', // iridescent blue specular
    t: '#17403f', // dark emerald-teal train shadow
    T: '#24706a', // emerald-teal train mid
    M: '#48a596', // luminous teal ring
    m: '#96d6c0', // bright aqua shimmer
    g: '#2b4522', // deep forest feather
    G: '#3f5f2a', // leaf green feather
    f: '#5a7d35', // sunlit green barb
    F: '#a6c062', // lime-green shimmer tip
    u: '#987026', // bronze leg / wing shadow
    U: '#c69a38', // warm gold halo / wing
    y: '#e8c65a', // bright gold beak / eyespot / crest
    Y: '#f7e6a0', // bright gold glint
  }),
  parrot: Object.freeze({
    o: '#2b1d16', // outline
    e: '#120d0c', // eye
    W: '#fbf6ea', // face patch
    d: '#4a1a18', // deep crimson shadow
    r: '#7c2a22', // dark scarlet
    R: '#b03f2e', // rich macaw red
    f: '#d8674a', // sunlit scarlet highlight
    F: '#eea07c', // warm coral crest highlight
    b: '#28437a', // deep wing blue
    B: '#3a6bb4', // bright cobalt flight feather
    l: '#64a0dc', // sky-blue wing glint
    u: '#987026', // beak shade / talons
    y: '#e8c65a', // golden wing bar / beak
    Y: '#f7e6a0', // beak highlight
  }),
  squirrel: Object.freeze({
    o: '#2b1d16', // outline
    e: '#120d0c', // eye / nose
    W: '#fbf6ea', // eye glint / chin
    w: '#f0dfbd', // cream belly / throat
    k: '#3a2114', // acorn cap / deep shadow
    d: '#5c3820', // dark chestnut shadow
    b: '#74411f', // russet shadow
    r: '#a5622f', // warm russet coat
    l: '#c98545', // bright sunlit russet
    h: '#e2c08a', // golden-tan tail rim highlight
    U: '#c69a38', // acorn nut
    u: '#987026', // acorn shade
  }),
  butterfly: Object.freeze({
    o: '#2b1d16', // body / wing edge
    W: '#fbf6ea', // wing border speckle
    d: '#7c2a22', // warm deep orange shadow
    r: '#b03f2e', // wing base orange-red
    f: '#d8674a', // bright tangerine wing
    y: '#e8c65a', // golden wing center
    Y: '#f7e6a0', // sunlit wing shimmer
  }),
  firefly: Object.freeze({
    o: '#2b1d16', // tiny dark body speck
    u: '#987026', // warm amber dim glow
    y: '#e8c65a', // golden halo
    Y: '#f7e6a0', // bright warm lantern
    W: '#fbf6ea', // white-hot core
    g: '#a6c062', // outer green-gold glow
    G: '#cfdc8c', // soft lime glow
  }),
});

const IDLE_POSES = new Set(['idle0', 'idle1', 'idle2', 'idle3']);
const PEACOCK_POSES = new Set([
  'idle0', 'idle1', 'idle2', 'idle3',
  'walk0', 'walk1', 'walk2', 'walk3',
  'dance0', 'dance1', 'dance2', 'dance3',
]);

function blankGrid(w, h) {
  return Array.from({ length: h }, () => Array(w).fill('.'));
}

function put(g, x, y, ch) {
  const ix = Math.round(x), iy = Math.round(y);
  if (ch !== '.' && iy >= 0 && iy < g.length && ix >= 0 && ix < g[0].length) g[iy][ix] = ch;
}

function ellipse(g, cx, cy, rx, ry, ch) {
  const irx = Math.ceil(rx), iry = Math.ceil(ry);
  for (let dy = -iry; dy <= iry; dy++) {
    for (let dx = -irx; dx <= irx; dx++) {
      const nx = dx / Math.max(0.5, rx), ny = dy / Math.max(0.5, ry);
      if (nx * nx + ny * ny <= 1.0) put(g, cx + dx, cy + dy, ch);
    }
  }
}

function line(g, x0, y0, x1, y1, ch) {
  let ix0 = Math.round(x0), iy0 = Math.round(y0);
  const ix1 = Math.round(x1), iy1 = Math.round(y1);
  const dx = Math.abs(ix1 - ix0), dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1, sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    put(g, ix0, iy0, ch);
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = err * 2;
    if (e2 > -dy) { err -= dy; ix0 += sx; }
    if (e2 < dx) { err += dx; iy0 += sy; }
  }
}

function outlined(grid) {
  const h = grid.length, w = grid[0].length;
  const out = blankGrid(w + 2, h + 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (grid[y][x] === '.') continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (out[y + 1 + dy][x + 1 + dx] === '.') out[y + 1 + dy][x + 1 + dx] = 'o';
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (grid[y][x] !== '.') out[y + 1][x + 1] = grid[y][x];
    }
  }
  return out.map((r) => r.join(''));
}

/* ============================================================================
 * PEACOCK (31x26 inner -> 33x28 outlined, facing RIGHT, grounded on row 27)
 * Royal iridescent blue body/neck/crest silhouetted cleanly in front of a
 * shimmering fanned emerald-teal train filled with golden-cyan eyespots.
 * ========================================================================== */
function drawPeacockBodyAndHead(g, f, bodyBob, stepIdx = -1, headPeek = 0) {
  // Legs anchored at same coordinates as dance (x=15..19, bottom row y=25)
  if (stepIdx < 0) {
    line(g, 16, 20 + bodyBob, 15, 25, 'u');
    put(g, 14, 25, 'u'); put(g, 15, 25, 'U'); put(g, 16, 25, 'U');
    line(g, 19, 20 + bodyBob, 19, 25, 'U');
    put(g, 18, 25, 'U'); put(g, 19, 25, 'y'); put(g, 20, 25, 'y');
  } else {
    // 4-frame aristocratic strut alternating planted & lifted claws
    const legs = [
      // [farKneeX, farFootX, farFootY, nearKneeX, nearFootX, nearFootY]
      [15, 13, 25, 19, 22, 25], // 0: clean split stride
      [16, 17, 22, 19, 19, 25], // 1: far leg lifts gracefully
      [17, 20, 25, 18, 14, 25], // 2: crisp opposite split stride
      [16, 16, 25, 20, 20, 22], // 3: near leg lifts gracefully
    ][stepIdx];
    line(g, 16, 20 + bodyBob, legs[0], legs[2] - 2, 'u');
    line(g, legs[0], legs[2] - 2, legs[1], legs[2], 'u');
    put(g, legs[1], legs[2], 'U');
    if (legs[2] === 25) { put(g, legs[1] - 1, 25, 'u'); put(g, legs[1] + 1, 25, 'U'); }
    else { put(g, legs[1], legs[2] + 1, 'u'); } // drooping lifted toe

    line(g, 19, 20 + bodyBob, legs[3], legs[5] - 2, 'U');
    line(g, legs[3], legs[5] - 2, legs[4], legs[5], 'U');
    put(g, legs[4], legs[5], 'y');
    if (legs[5] === 25) { put(g, legs[4] - 1, 25, 'U'); put(g, legs[4] + 1, 25, 'y'); }
    else { put(g, legs[4], legs[5] + 1, 'U'); }
  }

  // Sculpted royal-blue torso
  const by = 18 + bodyBob;
  ellipse(g, 16.5, by, 4.4, 3.1, 'b');
  ellipse(g, 19, by - 1, 2.3, 2.5, 'B');
  put(g, 20, by - 2, 'l'); put(g, 21, by - 2, 'l');
  put(g, 20, by - 1, 'L'); put(g, 21, by - 1, 'l');
  put(g, 13, by + 1, 'n'); put(g, 14, by + 2, 'n'); put(g, 15, by + 2, 'n');
  put(g, 16, by + 2, 'n'); put(g, 17, by + 2, 'n'); put(g, 18, by + 2, 'n');

  // Bronze-gold folded wing on flank
  ellipse(g, 15.5, by - 0.5, 2.6, 1.5, 'U');
  put(g, 14, by - 1, 'y'); put(g, 15, by - 1, 'y'); put(g, 16, by - 1, 'U');
  put(g, 13, by, 'u'); put(g, 14, by, 'u'); put(g, 15, by, 'u');

  // Graceful arched royal-blue neck
  const hDx = headPeek;
  const hDy = bodyBob + (stepIdx >= 0 ? (stepIdx % 2 === 1 ? -1 : 0) : [0, 0, 1, 0][f]);
  const ny = 10 + hDy;
  line(g, 20, by - 2, 22 + hDx, 13 + hDy, 'B');
  line(g, 21, by - 2, 23 + hDx, 13 + hDy, 'l');
  line(g, 22 + hDx, 13 + hDy, 22 + hDx, ny, 'B');
  line(g, 23 + hDx, 13 + hDy, 23 + hDx, ny, 'l');
  put(g, 21 + hDx, 14 + hDy, 'b'); put(g, 21 + hDx, 13 + hDy, 'b'); put(g, 21 + hDx, 12 + hDy, 'n');
  put(g, 22 + hDx, 12 + hDy, 'L'); put(g, 22 + hDx, 11 + hDy, 'B');
  put(g, 23 + hDx, 12 + hDy, 'l');

  // Iridescent head, crisp white cheek, golden beak & 3-plume crown crest
  const hx = 23 + hDx, hy = 8 + hDy;
  ellipse(g, hx, hy, 2.2, 1.8, 'B');
  put(g, hx - 1, hy - 1, 'l'); put(g, hx, hy - 1, 'L');
  put(g, hx - 1, hy, 'b'); put(g, hx, hy, 'W'); put(g, hx + 1, hy, 'W');
  put(g, hx + 1, hy, 'e');
  put(g, hx + 2, hy, 'y'); put(g, hx + 3, hy, 'Y');
  put(g, hx + 4, hy, 'y'); put(g, hx + 2, hy + 1, 'u');

  const cs = f === 1 ? -1 : f === 3 ? 1 : 0;
  line(g, hx - 1, hy - 2, hx - 2 + cs, hy - 4, 'B');
  put(g, hx - 2 + cs, hy - 4, 'y');
  line(g, hx, hy - 2, hx + cs, hy - 5, 'B');
  put(g, hx + cs, hy - 5, f === 2 ? 'Y' : 'y');
  line(g, hx + 1, hy - 2, hx + 2 + cs, hy - 4, 'l');
  put(g, hx + 2 + cs, hy - 4, f === 0 ? 'Y' : 'y');
}

function buildPeacockFolded(f, walking = false) {
  // Same 31x26 inner -> 33x28 outlined canvas so feet stay locked across idle/walk/dance!
  const g = blankGrid(31, 26);
  const bodyBob = walking ? [0, -1, 0, -1][f] : 0;
  const tailLift = walking ? [0, 1, 0, -1][f] : [0, 0, -1, 0][f];
  const tipBob = walking ? [0, 1, -1, 0][f] : [0, 1, 0, 0][f];

  // Long sweeping folded emerald-teal train trailing gracefully down to the left
  for (let x = 1; x <= 14; x++) {
    const t = (14 - x) / 13; // 0 at rump -> 1 at trailing feather tip
    const cy = 18.2 + bodyBob * (1 - t * 0.7) + Math.pow(t, 1.15) * 4.4 - tailLift * t * 0.8 + (t > 0.7 ? tipBob * (t - 0.7) * 2 : 0);
    const halfH = t < 0.2 ? 2.1 : t < 0.65 ? 2.6 - (t - 0.2) * 1.1 : Math.max(0.9, 2.0 - (t - 0.65) * 3.1);
    const y0 = Math.max(15, Math.floor(cy - halfH));
    const y1 = Math.min(25, Math.ceil(cy + halfH));
    for (let y = y0; y <= y1; y++) {
      const ny = (y - cy) / Math.max(0.8, halfH);
      let ch;
      if (ny < -0.55) ch = t > 0.3 ? 'F' : 'f';
      else if (ny < -0.15) ch = t > 0.55 ? 'M' : 'G';
      else if (ny < 0.35) ch = t > 0.2 ? 'T' : 'G';
      else ch = 't';
      // Animated shimmer ripple sweeping back along the folded train
      const wave = Math.sin(t * 7 - f * (Math.PI / 2));
      if (wave > 0.82 && ny > -0.5 && ny < 0.45) ch = ny < 0.1 ? 'm' : 'M';
      put(g, x, y, ch);
    }
  }
  // Soft rounded feather tip fans at far left
  const tipY = Math.min(24, Math.max(20, Math.round(22.5 - tailLift * 0.5 + tipBob * 0.4)));
  put(g, 0, tipY, 'F'); put(g, 0, tipY + 1, 'T'); put(g, 1, tipY - 1, 'f');

  // 4 jewel-like folded eyespots shimmering along the trailing plume
  const spots = [
    [11, 19 + bodyBob],
    [8, 20 + Math.round(bodyBob * 0.5)],
    [5, 21 - Math.round(tailLift * 0.3)],
    [2, tipY],
  ];
  spots.forEach(([ex, ey], idx) => {
    const sh = (idx + f) % 4;
    put(g, ex, ey - 1, sh === 0 ? 'Y' : 'y');
    put(g, ex - 1, ey, 'U');
    put(g, ex + 1, ey, sh === 1 ? 'm' : 'M');
    put(g, ex, ey, sh === 2 ? 'B' : 'n');
    put(g, ex, ey + 1, 'T');
  });

  // Draw body, legs, neck, head & crest cleanly on top of tail base
  drawPeacockBodyAndHead(g, f, bodyBob, walking ? f : -1, walking ? (f % 2 === 1 ? 1 : 0) : 0);
  // Subtle deep teal overlap feather right behind rump
  put(g, 12, 18 + bodyBob, 't'); put(g, 13, 17 + bodyBob, 'T');

  return outlined(g);
}

function buildPeacockDance(f) {
  const g = blankGrid(31, 26);
  const fanExpand = [0, 0.35, 0, -0.3][f];
  const fcx = 12, fcy = 15;
  const rx = 11.4 + fanExpand;
  const ry = 11.8 + fanExpand;

  // 1. Fanned emerald-teal train shifted slightly left so head & crest stand crisp against grass
  for (let y = 0; y <= 21; y++) {
    for (let x = 0; x <= 23; x++) {
      const dx = x - fcx, dy = y - fcy;
      const dist = Math.hypot(dx / rx, dy / ry);
      if (dist > 1.0) continue;
      const ang = Math.atan2(dy, dx);
      if (ang > 0.55 && ang < 2.15) continue;
      // Clear a crisp pocket around the neck & head on the upper right
      if (x >= 20 && y <= 11) continue;
      if (x >= 21 && y <= 13) continue;
      const radNoise = Math.sin(ang * 12 + f * 0.45) * 0.055;
      if (dist > 0.94 + radNoise) continue;
      const ray = Math.abs(Math.sin(ang * 9));
      let ch;
      if (dist > 0.85) ch = ray > 0.5 ? 'F' : 'f';
      else if (dist > 0.62) ch = ray > 0.62 ? 'M' : (dx < -1 ? 'G' : 'T');
      else if (dist > 0.32) ch = dx < -2 ? 'T' : (ray > 0.55 ? 'T' : 'G');
      else ch = 't';
      const wave = Math.sin(dist * 6 - f * (Math.PI / 2) + ang * 0.55);
      if (wave > 0.86 && dist > 0.34 && dist < 0.88) ch = dist > 0.62 ? 'm' : 'M';
      put(g, x, y, ch);
    }
  }

  // 2. Iconic peacock ocelli (eyespots) arranged in 2 fanned arcs
  const eyesOuter = [
    [3, 16], [2, 11], [5, 6], [9, 4], [14, 4], [18, 6],
  ];
  const eyesInner = [
    [7, 14], [6, 10], [9, 8], [13, 8], [17, 10],
  ];
  const drawEye = (ex, ey, idx) => {
    const shimmer = (idx + f) % 4;
    const halo = shimmer === 0 ? 'Y' : 'y';
    const ring = shimmer === 1 ? 'm' : 'M';
    const core = shimmer === 2 ? 'B' : 'n';
    put(g, ex - 1, ey, halo); put(g, ex + 1, ey, halo);
    put(g, ex, ey - 1, halo); put(g, ex, ey + 1, ring);
    put(g, ex - 1, ey + 1, 'U'); put(g, ex + 1, ey + 1, 'U');
    put(g, ex, ey, core);
    put(g, Math.round(ex + (fcx - ex) * 0.28), Math.round(ey + (fcy - ey) * 0.28), 'f');
  };
  eyesOuter.forEach(([x, y], i) => {
    const ox = i === 0 ? (f === 1 ? -1 : 0) : i === 5 ? (f === 1 ? 1 : 0) : 0;
    const oy = f === 1 && y < 7 ? -1 : 0;
    drawEye(x + ox, y + oy, i);
  });
  eyesInner.forEach(([x, y], i) => drawEye(x, y, i + 2));

  // 3. Slender planted legs & three-toed claws (bottom row y=25)
  line(g, 16, 20, 15, 25, 'u');
  put(g, 14, 25, 'u'); put(g, 15, 25, 'U'); put(g, 16, 25, 'U');
  line(g, 19, 20, 19, 25, 'U');
  put(g, 18, 25, 'U'); put(g, 19, 25, 'y'); put(g, 20, 25, 'y');

  // 4. Sculpted royal-blue torso & bronze folded wing (with warm tail-base blend)
  const headBob = [0, 0, 1, 0][f];
  ellipse(g, 16.5, 18, 4.4, 3.1, 'b');
  ellipse(g, 19, 17, 2.3, 2.5, 'B');
  put(g, 20, 16, 'l'); put(g, 21, 16, 'l');
  put(g, 20, 17, 'L'); put(g, 21, 17, 'l');
  put(g, 13, 19, 'n'); put(g, 14, 20, 'n'); put(g, 15, 20, 'n'); put(g, 16, 20, 'n'); put(g, 17, 20, 'n'); put(g, 18, 20, 'n');
  // bronze-gold folded wing on flank
  ellipse(g, 15.5, 17.5, 2.6, 1.5, 'U');
  put(g, 14, 17, 'y'); put(g, 15, 17, 'y'); put(g, 16, 17, 'U');
  put(g, 13, 18, 'u'); put(g, 14, 18, 'u'); put(g, 15, 18, 'u');
  // soft deep-teal feather transition behind rump
  put(g, 12, 17, 't'); put(g, 11, 18, 'T'); put(g, 12, 18, 't');

  // 5. Graceful arched royal-blue neck (clear silhouette against background!)
  const ny = 10 + headBob;
  line(g, 20, 16, 22, 13, 'B');
  line(g, 21, 16, 23, 13, 'l');
  line(g, 22, 13, 22, ny, 'B');
  line(g, 23, 13, 23, ny, 'l');
  put(g, 21, 14, 'b'); put(g, 21, 13, 'b'); put(g, 21, 12, 'n');
  put(g, 22, 12, 'L'); put(g, 22, 11, 'B');
  put(g, 23, 12, 'l');

  // 6. Iridescent head, crisp white cheek, golden beak & 3-plume crown crest
  const hx = 23, hy = 8 + headBob;
  ellipse(g, hx, hy, 2.2, 1.8, 'B');
  put(g, hx - 1, hy - 1, 'l'); put(g, hx, hy - 1, 'L');
  put(g, hx - 1, hy, 'b'); put(g, hx, hy, 'W'); put(g, hx + 1, hy, 'W');
  put(g, hx + 1, hy, 'e');
  put(g, hx + 2, hy, 'y'); put(g, hx + 3, hy, 'Y');
  put(g, hx + 4, hy, 'y'); put(g, hx + 2, hy + 1, 'u');
  // Distinct golden 3-plume crown crest standing cleanly against green grass!
  const cs = f === 1 ? -1 : f === 3 ? 1 : 0;
  line(g, hx - 1, hy - 2, hx - 2 + cs, hy - 4, 'B');
  put(g, hx - 2 + cs, hy - 4, 'y');
  line(g, hx, hy - 2, hx + cs, hy - 5, 'B');
  put(g, hx + cs, hy - 5, f === 2 ? 'Y' : 'y');
  line(g, hx + 1, hy - 2, hx + 2 + cs, hy - 4, 'l');
  put(g, hx + 2 + cs, hy - 4, f === 0 ? 'Y' : 'y');

  return outlined(g);
}


/* ============================================================================
 * PARROT (16x12 inner -> 18x14 outlined, facing RIGHT, flying scarlet macaw)
 * Lush scarlet body & tail, curved golden beak, broad tri-colour flapping wings.
 * ========================================================================== */
function buildParrot(f) {
  const g = blankGrid(16, 12);
  const by = [6, 5, 5, 6][f];
  const tailWave = [1, 0, -1, 0][f];

  // 1. Far wing
  if (f === 0) {
    line(g, 9, by - 1, 7, 1, 'R');
    line(g, 8, by - 1, 5, 1, 'b');
    put(g, 7, 2, 'y'); put(g, 6, 1, 'B');
  } else if (f === 1) {
    line(g, 9, by - 1, 5, 2, 'R');
    line(g, 8, by - 1, 4, 2, 'b');
    put(g, 6, 2, 'y');
  } else if (f === 2) {
    put(g, 8, by - 2, 'r'); put(g, 9, by - 2, 'R');
  } else {
    line(g, 9, by - 1, 6, by - 3, 'b');
    put(g, 7, by - 2, 'y');
    put(g, 8, by - 2, 'R');
  }

  // 2. Long graceful scarlet & cobalt macaw tail
  line(g, 5, by + 1, 0, by + 2 + tailWave, 'R');
  line(g, 5, by, 1, by + 1 + tailWave, 'f');
  put(g, 0, by + 2 + tailWave, 'B');
  put(g, 1, by + 2 + tailWave, 'b');
  put(g, 2, by + 1 + tailWave, 'r');

  // 3. Plump scarlet body & breast
  ellipse(g, 8.5, by, 3.6, 1.9, 'R');
  put(g, 6, by - 1, 'f'); put(g, 7, by - 1, 'f'); put(g, 8, by - 1, 'f');
  put(g, 9, by - 1, 'f'); put(g, 10, by - 1, 'f');
  put(g, 7, by + 1, 'r'); put(g, 8, by + 1, 'r'); put(g, 9, by + 1, 'r');
  put(g, 10, by + 1, 'd');
  put(g, 6, by + 2, 'u');

  // 4. Scarlet head, crisp white cheek patch, eye & classic curved golden beak
  const hx = 12, hy = by - 1;
  ellipse(g, hx, hy, 1.8, 1.6, 'R');
  put(g, hx - 1, hy - 1, 'F'); put(g, hx, hy - 1, 'f');
  put(g, hx, hy, 'W'); put(g, hx + 1, hy, 'W');
  put(g, hx + 1, hy, 'e');
  put(g, hx + 2, hy, 'Y'); put(g, hx + 3, hy, 'y');
  put(g, hx + 3, hy + 1, 'y'); put(g, hx + 3, hy + 2, 'u');
  put(g, hx + 2, hy + 1, 'u');

  // 5. Broad feathered near wing (scarlet coverts -> gold bar -> cobalt primaries)
  if (f === 0) {
    for (let s = 0; s <= 5; s++) {
      const wx = 8 - s * 0.65;
      const wy = by - 1 - s * 0.9;
      put(g, wx, wy, s < 2 ? 'f' : s < 3 ? 'y' : 'l');
      put(g, wx + 1, wy, s < 2 ? 'R' : s < 3 ? 'y' : 'B');
      put(g, wx + 2, wy, s < 2 ? 'R' : s < 4 ? 'B' : 'b');
    }
    put(g, 5, 0, 'l'); put(g, 6, 0, 'B'); put(g, 4, 1, 'B');
  } else if (f === 1) {
    for (let s = 0; s <= 6; s++) {
      const wx = 9 - s * 0.85;
      const wy = by - 1 - s * 0.3;
      put(g, wx, wy, s < 2 ? 'f' : s < 4 ? 'y' : 'l');
      put(g, wx, wy + 1, s < 2 ? 'R' : s < 4 ? 'B' : 'b');
      put(g, wx, wy + 2, s < 3 ? 'r' : 'b');
    }
  } else if (f === 2) {
    for (let s = 0; s <= 5; s++) {
      const wx = 9 - s * 0.7;
      const wy = by + s * 1.0;
      put(g, wx, wy, s < 2 ? 'f' : s < 3 ? 'y' : 'l');
      put(g, wx + 1, wy, s < 2 ? 'R' : s < 3 ? 'y' : 'B');
      put(g, wx + 2, wy, s < 2 ? 'r' : 'b');
    }
    put(g, 5, 11, 'b'); put(g, 6, 11, 'B');
  } else {
    for (let s = 0; s <= 5; s++) {
      const wx = 9 - s * 0.85;
      const wy = by + s * 0.45;
      put(g, wx, wy, s < 2 ? 'f' : s < 4 ? 'y' : 'l');
      put(g, wx, wy + 1, s < 2 ? 'R' : s < 4 ? 'B' : 'b');
    }
  }

  return outlined(g);
}

/* ============================================================================
 * SQUIRREL (15x12 inner -> 17x14 outlined, facing RIGHT, grounded on row 13)
 * Russet woodland squirrel with big fluffy S-tail holding a tiny acorn.
 * ========================================================================== */
function buildSquirrel(f) {
  const g = blankGrid(15, 12);
  const tailSway = [0, 1, 0, -1][f];
  const nibble = [0, 1, 0, -1][f];
  const earTwitch = f === 2 ? -1 : 0;

  // 1. Big lush S-curved russet bushy tail rising high behind the back
  const tailPts = [
    [6, 9, 1.3],
    [4, 8, 1.6],
    [2, 6, 1.9],
    [2 + tailSway * 0.5, 3, 2.0],
    [4 + tailSway, 1, 1.7],
    [6 + tailSway, 1, 1.2],
  ];
  for (const [cx, cy, rad] of tailPts) {
    ellipse(g, cx, cy, rad, rad * 0.9, 'r');
  }
  put(g, 1, 5, 'l'); put(g, 1, 4, 'h'); put(g, 1 + tailSway, 2, 'h');
  put(g, 2 + tailSway, 1, 'h'); put(g, 3 + tailSway, 0, 'h');
  put(g, 4 + tailSway, 0, 'h'); put(g, 5 + tailSway, 0, 'l');
  put(g, 6 + tailSway, 1, 'l');
  put(g, 3, 7, 'b'); put(g, 3, 5, 'l'); put(g, 4, 4, 'b');
  put(g, 5, 3, 'd'); put(g, 5, 2, 'l'); put(g, 4, 8, 'b');

  // 2. Plump seated haunch & warm cream belly
  ellipse(g, 8, 8.5, 2.7, 2.4, 'r');
  ellipse(g, 8.5, 7, 2.0, 2.1, 'r');
  put(g, 7, 6, 'l'); put(g, 6, 7, 'l'); put(g, 6, 8, 'l');
  put(g, 7, 9, 'b'); put(g, 7, 10, 'd');
  put(g, 9.5, 7, 'w'); put(g, 10, 7, 'w');
  put(g, 9, 8, 'w');   put(g, 10, 8, 'w');
  put(g, 9, 9, 'w');   put(g, 10, 9, 'w');

  // 3. Rounded cute head, perky tufted ears & bright eye
  const hx = 10, hy = 4 + (f === 1 ? 1 : 0);
  ellipse(g, hx, hy, 2.1, 1.8, 'r');
  put(g, hx - 1, hy - 1, 'l'); put(g, hx, hy - 1, 'l');
  put(g, hx + 1, hy, 'e');
  put(g, hx, hy - 1, 'W');
  put(g, hx + 2, hy, 'l'); put(g, hx + 2, hy + 1, 'd');
  put(g, hx + 1, hy + 1, 'w');
  put(g, hx - 1, hy - 2 + earTwitch, 'l'); put(g, hx - 1, hy - 1, 'r');
  put(g, hx + 1, hy - 2, 'l'); put(g, hx + 1, hy - 3, 'b');

  // 4. Tiny front paws holding a golden acorn (nibbling cycle)
  const ay = Math.max(6, Math.min(8, 7 + nibble));
  put(g, 11, ay + 1, 'l'); put(g, 12, ay + 1, 'l');
  put(g, 13, ay, 'U');     put(g, 14, ay, 'u');
  put(g, 13, ay - 1, 'k'); put(g, 14, ay - 1, 'd');

  // 5. Planted hind foot on row 11
  put(g, 6, 11, 'd'); put(g, 7, 11, 'b'); put(g, 8, 11, 'r');
  put(g, 9, 11, 'l'); put(g, 10, 11, 'l');

  return outlined(g);
}

/* ============================================================================
 * BUTTERFLY (9x8, facing RIGHT, jewel-like gold/tangerine flap cycle)
 * Crisp dark spotted border & white tips with delicate antennae.
 * ========================================================================== */
const BUTTERFLY_FRAMES = [
  // idle0: high open wings with delicate antennae
  [
    '.oo.o.oo.',
    'oWWoooWWo',
    'oYfyyfYoo',
    '.ooyyyoo.',
    '.orfyfro.',
    '..ororo..',
    '...ooo...',
    '.........',
  ],
  // idle1: broad mid-open wings
  [
    '....o.o..',
    'ooo..ooo.',
    'oWfoofWo.',
    'ofyyyyfo.',
    'oYfyfyYo.',
    '.orooro..',
    '..o..o...',
    '.........',
  ],
  // idle2: wings swept low/downstroke (connected cleanly across thorax)
  [
    '.........',
    '.........',
    '...o.o...',
    '.oYo.oYo.',
    'ofyyoyyo.',
    'oWfroofWo',
    '.ooo.ooo.',
    '.........',
  ],
  // idle3: flutter rising back up (1 px higher bob)
  [
    '.oo.o.oo.',
    'oYyo.oYo.',
    'ofyyfyfo.',
    'oWfyyfWo.',
    '.ooooro..',
    '...oo....',
    '.........',
    '.........',
  ],
];

/* ============================================================================
 * FIREFLY (5x5, NO dark outer outline — pulsing warm golden-lime lantern glow)
 * ========================================================================== */
const FIREFLY_FRAMES = [
  // idle0: bright radiant core
  [
    '..g..',
    '.gYg.',
    'gYWYo',
    '.gYg.',
    '..g..',
  ],
  // idle1: wide soft bloom pulse
  [
    '.gGg.',
    'gYGYg',
    'GYWWo',
    'gYGYg',
    '.gGg.',
  ],
  // idle2: gentle warm ember
  [
    '.....',
    '..u..',
    '.uyuo',
    '..u..',
    '.....',
  ],
  // idle3: rising spark
  [
    '..g..',
    '.gyg.',
    'gyYyo',
    '.gyg.',
    '..g..',
  ],
];

const BUILDERS = {
  peacock: (pose, f) => (pose.startsWith('dance') ? buildPeacockDance(f) : buildPeacockFolded(f, pose.startsWith('walk'))),
  parrot: (_, f) => PARROT_CACHE[f].slice(),
  squirrel: (_, f) => SQUIRREL_CACHE[f].slice(),
  butterfly: (_, f) => BUTTERFLY_FRAMES[f].slice(),
  firefly: (_, f) => FIREFLY_FRAMES[f].slice(),
};

const PARROT_CACHE = [0, 1, 2, 3].map((f) => buildParrot(f));
const SQUIRREL_CACHE = [0, 1, 2, 3].map((f) => buildSquirrel(f));

/**
 * Returns rows of equal-length strings facing RIGHT with '.' transparent, or null for unknown kind/pose.
 * Peacock supports 'idle0'..'idle3', 'walk0'..'walk3', and 'dance0'..'dance3'; others support 'idle0'..'idle3'.
 */
export function gardenRows(kind, pose) {
  const builder = BUILDERS[kind];
  if (!builder || typeof pose !== 'string') return null;
  const ok = kind === 'peacock' ? PEACOCK_POSES.has(pose) : IDLE_POSES.has(pose);
  if (!ok) return null;
  return builder(pose, Number(pose.slice(-1)));
}
