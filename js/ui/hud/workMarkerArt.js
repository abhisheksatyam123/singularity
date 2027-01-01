/**
 * Crisp pixel-art work confirmations drawn by rtsOverlay.js: a dark rimmed pin holding a tool
 * sprite (axe, pick, basket, seedling, hammer) that swings in stepped frames, with impact sparks.
 * Everything is integer grid cells filled with fillRect (no arcs, gradients, text or fonts),
 * so the result stays sharp and legible on phone and desktop.
 */

// One art pixel is 2 CSS px; the pin itself is 17 x 20 cells including its tail.
const PX = 2;
const GRID_H = 20;
const FRAMES = 8;

const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const mix = (a, b, t) => {
  const [r1, g1, b1] = hex(a), [r2, g2, b2] = hex(b);
  const r = Math.round(r1 + (r2 - r1) * t), g = Math.round(g1 + (g2 - g1) * t), bl = Math.round(b1 + (b2 - b1) * t);
  return '#' + [r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('');
};

// Pin body: 17x17 rounded plaque (1 cell outline, 2 cell accent rim, 11x11 window) plus a tail.
// k outline, H/r/R accent rim highlight/accent/shadow, i window.
const PIN = [
  '...kkkkkkkkkkk...',
  '..kHHHHHHHHHHHk..',
  '.kHrrrrrrrrrrrRk.',
  'kHriiiiiiiiiiiRRk',
  'kHriiiiiiiiiiiRRk',
  'krriiiiiiiiiiiRRk',
  'krriiiiiiiiiiiRRk',
  'krriiiiiiiiiiiRRk',
  'krriiiiiiiiiiiRRk',
  'krriiiiiiiiiiiRRk',
  'krriiiiiiiiiiiRRk',
  'krriiiiiiiiiiiRRk',
  'krriiiiiiiiiiiRRk',
  'krRiiiiiiiiiiiRRk',
  '.kRrrrrrrrrrrrRk.',
  '..kRRRRRRRRRRRk..',
  '...kkkkkkkkkkk...',
  '......krrRk......',
  '.......krk.......',
  '........k........',
];

// 11x11 tool windows, one character per art pixel; '.' is the dark plaque window.
const TOOL_PALETTE = { w: '#eab068', W: '#b06f33', s: '#f7fbff', S: '#b3c3d2', d: '#7d90a3' };
const ICONS = {
  chop: {
    palette: TOOL_PALETTE,
    grid: [
      '...ssss....',
      '..ssSSSd...',
      '.ssSSSSSwW.',
      'ssSSSSSSwW.',
      'sSSSSSSSwW.',
      'sSSSSSSdwW.',
      '.sSSSSddwW.',
      '..sSSdd.wW.',
      '........wW.',
      '........wW.',
      '........wW.',
    ],
  },
  mine: {
    palette: TOOL_PALETTE,
    grid: [
      '....sss....',
      '..ssSSSss..',
      '.ssSSSSSss.',
      'ss.dSSSd.ss',
      '...dSSSd...',
      '....WwW....',
      '....WwW....',
      '....WwW....',
      '....WwW....',
      '....WwW....',
      '....WwW....',
    ],
  },
  forage: {
    palette: { y: '#ffe38a', Y: '#d9a93e', g: '#8fe06a', G: '#4fae4a', r: '#e2574c', l: '#ff9d7a', c: '#c9894a', C: '#8a5527' },
    grid: [
      '...cCCCc...',
      '..cCgGgCc..',
      '.cCrgGlGCc.',
      'CyyyyyyyyyC',
      '.CYYYYYYYC.',
      '.YcYcYcYcY.',
      '.cYcYcYcYc.',
      '.YcYcYcYcY.',
      '..cYcYcYc..',
      '..CYcYcYC..',
      '...CCCCC...',
    ],
  },
  farm: {
    palette: { g: '#7fe05f', G: '#4fae4a', l: '#e9ffb0', r: '#ff8a7a', c: '#a9672f', C: '#7a4520' },
    grid: [
      '...g...g...',
      '..gGg.gGg..',
      '.gGGl.gGlg.',
      '..gGg.GGg..',
      '.....gg....',
      '....CCCC...',
      '...cCCCCc..',
      '..CcCcCcCc.',
      '..cCcCcCcC.',
      '..CCCCCCCC.',
      '...........',
    ],
  },
  build: {
    palette: TOOL_PALETTE,
    grid: [
      '...........',
      '..sssssss..',
      '.sSSSSSSSs.',
      '.sSSSSSSSd.',
      '..dddwWdd..',
      '.....wW....',
      '.....wW....',
      '.....wW....',
      '.....wW....',
      '.....wW....',
      '.....wW....',
    ],
  },
};

// Impact sparks burst out of the top-right corner of the pin.
const SPARKS = [
  ['..w..', '.wcw.', '..w..'],
  ['w...w', '..w..', '.wWw.', '..w..', 'w...w'],
];

const RIM = {
  chop: '#a3e675', mine: '#88d9ff', build: '#ffbb68', forage: '#ffe477', farm: '#8fe06a',
};

const ACTION_NAMES = Object.keys(ICONS);
const cache = new Map();

function colorsFor(action) {
  if (cache.has(action)) return cache.get(action);
  const accent = RIM[action];
  const colors = {
    k: '#0c1219',
    i: '#1b2836',
    r: accent,
    H: mix(accent, '#ffffff', 0.5),
    R: mix(accent, '#0c1219', 0.42),
  };
  cache.set(action, colors);
  return colors;
}

/** True when the action has a pixel work marker (chop, mine, forage, farm, build). */
export function isWorkMarkerAction(action) {
  return ACTION_NAMES.includes(action);
}

/** Stepped animation frame for normalised marker age p (0..1). */
export function workMarkerFrame(p) {
  const f = Math.min(FRAMES - 1, Math.max(0, Math.floor(p * FRAMES)));
  return {
    frame: f,
    // Two swings per marker: raise, hold, strike, impact, settle.
    raise: f === 0 || f === 1 || f === 5 ? 1 : 0,
    strike: f === 2 || f === 3 || f === 6 ? 1 : 0,
    spark: f === 2 || f === 6 ? 1 : f === 3 ? 2 : 0,
    alpha: f === 7 ? 0.55 : 1,
  };
}

function drawGrid(ctx, grid, ox, oy, palette, turn = false) {
  for (let y = 0; y < grid.length; y++) {
    const row = grid[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.') continue;
      const color = palette[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      const dx = turn ? grid.length - 1 - y : x, dy = turn ? x : y;
      ctx.fillRect(ox + dx * PX, oy + dy * PX, PX, PX);
    }
  }
}

/**
 * Draw one animated pixel-art work marker. (x, y) is the target point on screen (already
 * pixel-snapped); p is the marker age from 0 to 1.
 */
export function drawWorkMarker(ctx, x, y, action, p) {
  if (!isWorkMarkerAction(action)) return;
  const colors = colorsFor(action);
  const anim = workMarkerFrame(p);
  const ox = x - 8 * PX;
  // Pin sits above the target; the bob and strike nudge it by whole art pixels.
  const oy = y - 2 - GRID_H * PX - anim.raise * PX + anim.strike * PX;

  ctx.save();
  ctx.globalAlpha *= anim.alpha;
  ctx.imageSmoothingEnabled = false;
  drawGrid(ctx, PIN, ox, oy, colors);

  // Tool window: 11x11 at pin offset (3, 3). Raised frames turn the tool a quarter turn.
  const icon = ICONS[action];
  const swing = action === 'forage' || action === 'farm' ? 0 : anim.raise;
  drawGrid(ctx, icon.grid, ox + 3 * PX, oy + 3 * PX, icon.palette, swing);

  // Impact sparks at the top-right corner.
  if (anim.spark) {
    const spark = SPARKS[anim.spark - 1];
    const pal = { w: colors.H, c: '#ffffff', W: colors.r };
    const sx = ox + 14 * PX, sy = oy + (anim.spark === 1 ? 1 : 0) * PX;
    drawGrid(ctx, spark, sx, sy, pal);
  }
  ctx.restore();
}
