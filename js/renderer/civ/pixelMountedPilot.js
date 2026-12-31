// Hand-crafted mounted & vehicle engine reusing the REAL approved figures from
// js/renderer/civ/people/ at full foot-unit scale (~42 px standing), mounted on
// hand-shaded pixel-art animals (horse back at standing man's chest height ~30 px).
//
// Also exports shared helpers for pixelMountedRiders.js and pixelMountedVehicles.js.
// Pilot units: horse_archer (Era 2), knight (Era 3), war_chariot (Era 2).
// Every land unit locks its lowest opaque pixel onto one fixed canvas row across
// idle, walk, attack and death in ALL 5 drawn views (0=N, 1=NW, 2=W, 3=SW, 4=S).
import './people/people.js';
import { art } from './people/art.js';
import { CHARACTERS } from './people/character.js';
import { dressed } from './people/equipment.js';
import { personRows } from './people/people.js';
import { rigPose, rigRows } from './people/rig.js';
import { seatOnRow } from './pixelMountedCore.js';
import { lightBearer } from './people/lights.js';
import { crewArmed, crewDress, RIG_CREW } from './mountedCrew.js';
import { riderLight } from './mountedLights.js';

export const VIEW_NAMES = ['N', 'NW', 'W', 'SW', 'S'];
const GREY_HEAD_REMAP = { l: 'v', s: 'V', b: 'N', r: 'n', m: 'i', d: 'I', h: 'I', k: 'S' };
export const DEATH_T = [0.06, 0.24, 0.50, 0.78, 0.94, 1.0];
export const PILOT_GROUND_ROW = 87;

// ---------------------------------------------------------------- Grid Painter
export function makeGrid(W, H) {
  const g = Array.from({ length: H }, () => Array(W).fill('.'));
  const put = (x, y, c) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (c && c !== '.' && iy >= 2 && iy < H - 2 && ix >= 2 && ix < W - 2) g[iy][ix] = c;
  };
  const line = (x0, y0, x1, y1, c, w = 1) => {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    const half = (w - 1) / 2;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      if (w <= 1) put(x, y, c);
      else {
        for (let dy = -half; dy <= half; dy += 1) {
          for (let dx = -half; dx <= half; dx += 1) {
            if (dx * dx + dy * dy <= half * half + 0.35) put(x + dx, y + dy, c);
          }
        }
      }
    }
  };
  const bone = (x0, y0, x1, y1, r0, r1, lit, mid, shade) => {
    const dx = x1 - x0, dy = y1 - y0;
    const sq = dx * dx + dy * dy || 1;
    const pad = Math.ceil(Math.max(r0, r1) + 2);
    for (let y = Math.floor(Math.min(y0, y1) - pad); y <= Math.ceil(Math.max(y0, y1) + pad); y++) {
      for (let x = Math.floor(Math.min(x0, x1) - pad); x <= Math.ceil(Math.max(x0, x1) + pad); x++) {
        const raw = ((x - x0) * dx + (y - y0) * dy) / sq;
        const t = Math.max(0, Math.min(1, raw));
        const u = x - x0 - t * dx;
        const v = y - y0 - t * dy;
        const r = r0 + (r1 - r0) * t;
        if (u * u + v * v > r * r) continue;
        const sh = (u + 0.65 * v) / (r || 1);
        put(x, y, sh < -0.1 ? lit : sh < 0.45 ? mid : shade);
      }
    }
  };
  const disc = (cx, cy, rx, ry, mid, lit = null, shade = null) => {
    for (let j = -Math.ceil(ry); j <= Math.ceil(ry); j++) {
      const s = 1 - (j / (ry || 1)) ** 2;
      if (s < 0) continue;
      const hw = Math.round(rx * Math.sqrt(s));
      for (let i = -hw; i <= hw; i++) {
        const sh = i / (rx || 1) + (j / (ry || 1)) * 0.9;
        let c = mid;
        if (lit && sh < -0.35) c = lit;
        else if (shade && sh > 0.42) c = shade;
        put(cx + i, cy + j, c);
      }
    }
  };
  const stamp = (ox, oy, rows, remap = null) => {
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j];
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (ch === '.') continue;
        put(ox + i, oy + j, remap ? (remap[ch] ?? ch) : ch);
      }
    }
  };
  const poly = (pts, fillFn, edge = null) => {
    let minY = Infinity, maxY = -Infinity;
    for (const [, y] of pts) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
    minY = Math.max(2, Math.floor(minY));
    maxY = Math.min(H - 3, Math.ceil(maxY));
    for (let y = minY; y <= maxY; y++) {
      const xs = [];
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
          xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.round(xs[k]), b = Math.round(xs[k + 1]);
        for (let x = a; x <= b; x++) put(x, y, typeof fillFn === 'function' ? fillFn(x, y) : fillFn);
      }
    }
    if (edge) {
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
        line(x1, y1, x2, y2, edge, 1);
      }
    }
  };
  const stampRot = (px, py, rows, ax, ay, angle, remap = null) => {
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const rw = rows[0].length, rh = rows.length;
    const rad = Math.ceil(Math.hypot(rw, rh));
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const sx = Math.round(ax + dx * ca + dy * sa);
        const sy = Math.round(ay - dx * sa + dy * ca);
        if (sy < 0 || sy >= rh || sx < 0 || sx >= rw) continue;
        const ch = rows[sy][sx];
        if (ch === '.') continue;
        put(px + dx, py + dy, remap ? (remap[ch] ?? ch) : ch);
      }
    }
  };
  const stampRowsClip = (ox, oy, rows, maxRow, remap = null) => {
    const end = Math.min(rows.length, Math.max(0, maxRow));
    for (let j = 0; j < end; j++) {
      const row = rows[j];
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (ch === '.') continue;
        put(ox + i, oy + j, remap ? (remap[ch] ?? ch) : ch);
      }
    }
  };
  const fx = [];
  const addFx = (fn) => fx.push(fn);
  const finish = () => {
    const out = Array.from({ length: H }, () => Array(W).fill('.'));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (g[y][x] !== '.') out[y][x] = g[y][x];
        else if (
          (x > 0 && g[y][x - 1] !== '.') ||
          (x + 1 < W && g[y][x + 1] !== '.') ||
          (y > 0 && g[y - 1][x] !== '.') ||
          (y + 1 < H && g[y + 1][x] !== '.')
        ) out[y][x] = 'o';
      }
    }
    const fxCtx = {
      put: (x, y, c) => {
        const ix = Math.round(x), iy = Math.round(y);
        if (c && c !== '.' && iy >= 2 && iy < H - 2 && ix >= 2 && ix < W - 2) out[iy][ix] = c;
      },
      line: (x0, y0, x1, y1, c) => {
        const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
        for (let i = 0; i <= n; i++) {
          const ix = Math.round(x0 + (x1 - x0) * i / n), iy = Math.round(y0 + (y1 - y0) * i / n);
          if (iy >= 2 && iy < H - 2 && ix >= 2 && ix < W - 2) out[iy][ix] = c;
        }
      },
    };
    for (const fn of fx) fn(fxCtx);
    return out.map((r) => r.join(''));
  };
  return { g, W, H, put, line, bone, disc, stamp, poly, stampRot, stampRowsClip, addFx, finish };
}

// ---------------------------------------------------------------- Hand-drawn Horse Anatomy
export const HORSE_HEAD_W = art(`
  .........dh..d.
  ........dmh.dh.
  .......dbrmdrr.
  ......dlbbrbmr.
  .....sllbrrbbh.
  ...sllssbbbrrm.
  ..lllsbsbebbrm.
  .sllbsbsbbrbrm.
  .sbbsrbbbrbrmh.
  sbrbrbbbmrrmh..
  kbmrbm...rrm...
  .mmm.....mmh...`);

export const HORSE_HEAD_SW = art(`
  ........dh..d..
  .......dbm.dh..
  ......sllbrrm..
  .....llssbbrmh.
  ....sllbsbbrmh.
  ...sllbsbbbrrh.
  ..sllbsbebbrrm.
  ..sbbsrbbbrrmh.
  .sbrbsbbbrmmh..
  .kbmrbbm.rmh...
  ..mmm..........`);

export const HORSE_HEAD_WHITE_W = art(`
  .........in..i.
  ........iNi.in.
  .......iNNviNi.
  ......vVNvNiNi.
  .....VVNvNNvNi.
  ...VVVNNvNNvni.
  ..VVVNNNNevvni.
  .vVVNvNNNvNNni.
  .vNNniNNNvNni..
  NvNniNNNniNi...
  iNniNi...ni....
  .iii.....ii....`);

export const HORSE_HEAD_WHITE_SW = art(`
  ........in..i..
  .......iNi.in..
  ......VVNviNi..
  .....VVVNNvni..
  ....vVVNvNNni..
  ...vVVNvNNvni..
  ..vVVNvNenvni..
  ..vNNniNNvni...
  .NvNniNNnii....
  .iNniNi..i.....
  ..iii..........`);

export const HORSE_HEAD_DARK_W = art(`
  .........qe..q.
  ........qSQ.qS.
  .......qSSiQSq.
  ......ISSSiSSq.
  .....nISSSiSQ..
  ...nniISSSSSQ..
  ..nniSSISeSSQ..
  .iSSiSSISSSSQ..
  .iSSQSSISSSQ...
  ISQSISSSQSS....
  qSQSQ...SQ.....
  .QQQ.....QQ....`);

export const HORSE_HEAD_DARK_SW = art(`
  ........qe..q..
  .......qSQ.qS..
  ......nISSSSQ..
  .....nniISSSQ..
  ....iISSSiSSQ..
  ...iSSISSeSSQ..
  ..iSSQSSISSSQ..
  ..ISQSISSSSQ...
  .qSQSQ.QSSQ....
  ..QQQ..........`);

export const CHAMFRON_W = art(`
  ..v...
  .VNv..
  vNV...
  VNi...
  vNi...
  .N....`);

export const BRONZE_HORSE_W = art(`
  ..........br..mh
  ..........rrmmhh
  ........brbbbrrhh
  ......bsbbrrrbrmhh
  .....brerbbbrbbrmhh
  ....rrrbbmbrrrbbrmhh
  ..brbbrrmrrrbbrrrmhh
  .ssrrbTmhrbbbbbrrmhhh
  .sbbrTTmmrbbbbbrmrmhh
  .mkmmhh..bbbsbbbrmrmh
  ..mmm....bbsbbbrbrmmhh
  .........brbbrbrrrmrhh
  .........brrbmrmrrrmmh
  .........Trmrbbrrrrrmh
  .........uTTrbbbbrrrmh
  ..........uuTTTTTTTtth`);

// Diagonal horse trot/canter across 8 frames: always >= 2 hooves on ground (lift = 0)!
export function horseLegsPhase(pose, f) {
  if (pose !== 'walk') {
    return {
      bob: pose === 'idle' ? [0, 0, -1, 0][f % 4] : 0,
      stride: [0, 0, 0, 0],
      lift: [0, 0, 0, 0],
    };
  }
  const strideTable = [
    [-8,  8, -8,  8],
    [-4,  6, -4,  6],
    [ 0,  2,  0,  2],
    [ 5, -3,  5, -3],
    [ 8, -8,  8, -8],
    [ 6, -4,  6, -4],
    [ 2,  0,  2,  0],
    [-3,  5, -3,  5],
  ];
  const liftTable = [
    [0, 3, 0, 4],
    [0, 5, 0, 5],
    [0, 3, 0, 3],
    [2, 0, 2, 0],
    [4, 0, 4, 0],
    [5, 0, 5, 0],
    [3, 0, 3, 0],
    [0, 2, 0, 2],
  ];
  const bobTable = [0, -1, -2, -1, 0, -1, -2, -1];
  return {
    bob: bobTable[f],
    stride: strideTable[f],
    lift: liftTable[f],
  };
}

export function drawHorseLeg(pic, hipX, hipY, footX, footY, isFront, far, pal, greave = false) {
  const { bone, line, disc } = pic;
  const bendDir = isFront ? -1 : 1;
  const dx = footX - hipX;
  const midX = hipX + dx * 0.48 + (footY < hipY + 14 ? bendDir * 3 : bendDir * 1.2);
  const midY = hipY + (footY - hipY) * 0.50;
  const cLit = far ? pal.mid : pal.lit;
  const cMid = far ? pal.shade : pal.mid;
  const cDark = far ? pal.deep : pal.shade;

  bone(hipX, hipY, midX, midY, isFront ? 2.6 : 3.2, 1.8, cLit, cMid, cDark);
  bone(midX, midY, footX, footY - 2, 1.7, 1.35, cLit, cMid, cDark);
  if (greave && !far) {
    line(midX - 1, midY + 1, footX - 1, footY - 3, 'v', 1);
    line(midX, midY + 1, footX, footY - 3, 'N', 1);
  }
  disc(footX, footY - 1, 2.0, 1.4, far ? 'h' : 'd', far ? 'k' : 'g', 'Q');
  line(footX - 2, footY, footX + 1, footY, 'h', 1);
}

/** Draw a crisp vertical edge-on cart/chariot wheel profile for N and S views. */
export function drawVerticalWheelProfile(pic, wx, bottomY, radius, tireC, rimC, hubC, wAngle = 0) {
  const { poly, line, disc } = pic;
  const topY = bottomY - radius * 2;
  const midY = bottomY - radius;
  // Thick rounded wooden/iron wheel tread facing camera
  poly([[wx - 2, topY], [wx + 2, topY], [wx + 2, bottomY], [wx - 2, bottomY]], (x, y) => {
    if (y === topY || y === bottomY) return tireC;
    if (x === wx - 2) return rimC;
    if (x === wx + 2) return 'h';
    // Moving spoke/stud bands rotate vertically across walk frames!
    const band = Math.round(((y - topY) + Math.sin(wAngle + 0.4) * 5) % 6);
    return band === 0 ? 'y' : (band === 3 ? rimC : tireC);
  });
  // Flat tread contact patch on the ground row and top row
  line(wx - 2, bottomY, wx + 2, bottomY, tireC, 1);
  line(wx - 2, topY, wx + 2, topY, tireC, 1);
  // Protruding iron axle cap
  disc(wx, midY, 2.5, 2.5, hubC, 'v', 'h');
  line(wx - 2, midY, wx + 2, midY, rimC, 1);
}

export function extractPeopleUpper(kind, clip, frame, dir, outfitSuffix = '', extraBelow = 1, bare = false) {
  const ch = outfitSuffix ? dressed(CHARACTERS.get(kind), outfitSuffix) : CHARACTERS.get(kind);
  const key = kind + ':' + clip + frame + ':' + dir + (outfitSuffix ? '@' + outfitSuffix : '');
  const light = riderLight();
  const rows = bare ? rigRows(kind, clip, frame, dir, undefined, true, lightBearer(ch, light)) : personRows(key + (light ? '#' + light : ''));
  if (!rows) return null;
  const beltRow = Math.round(ch.size.originY + ch.build.belt);
  const pose = rigPose(kind, clip, frame, dir, ch);
  return {
    rows,
    originX: ch.size.originX,
    beltRow,
    maxRow: beltRow + extraBelow,
    waistScreenX: ch.size.originX + pose.waist[0],
    pose,
    ch,
  };
}

export function drawRidingLegs(pic, hipX, hipY, view, near, legPal) {
  const { bone, disc, line } = pic;
  const { lit, mid, shade, bootLit, bootMid, bootShade } = legPal;
  if (view === 4 || view === 0) {
    for (const s of [-1, 1]) {
      const kx = hipX + s * 9, ky = hipY + 7;
      const bx = hipX + s * 10, by = hipY + 15;
      bone(hipX + s * 3, hipY + 1, kx, ky, 2.8, 2.4, lit, mid, shade);
      bone(kx, ky, bx, by - 2, 2.2, 1.9, bootLit, bootMid, bootShade);
      disc(bx, by, 2.2, 1.8, bootMid, bootLit, bootShade);
      line(bx - 1, by + 1, bx + 1, by + 1, 'N', 1);
    }
    return;
  }
  const fwd = view === 2 ? -5 : -4;
  const kx = hipX + fwd;
  const ky = hipY + 7;
  const bx = kx + (view === 2 ? 2 : 1);
  const by = ky + 8;
  if (view === 3 && !near) {
    bone(hipX + 4, hipY + 1, hipX + 7, hipY + 6, 2.2, 1.9, shade, shade, 'h');
    return;
  }
  bone(hipX, hipY + 1, kx, ky, 3.6, 3.1, 'o', 'o', 'o');
  bone(kx, ky, bx, by - 1, 2.9, 2.5, 'o', 'o', 'o');
  bone(hipX, hipY + 1, kx, ky, 2.8, 2.3, lit, mid, shade);
  bone(kx, ky, bx, by - 1, 2.1, 1.8, bootLit, bootMid, bootShade);
  disc(bx - 1, by, 2.8, 1.6, bootMid, bootLit, bootShade);
  line(bx - 3, by + 1, bx + 1, by + 1, 'N', 1);
  line(hipX - 1, hipY + 1, bx - 1, by - 2, 'h', 1);
}

/** Heraldic kite shield matching people/rig.js verbatim. */
export function drawKiteShield(pic, sx, sy, view, { goldTrim = false, narrow = false } = {}) {
  const rimLit = goldTrim ? 'y' : 'v';
  const rimDark = goldTrim ? 'z' : 'I';
  const crossLit = goldTrim ? 'U' : 'y';
  const crossDark = goldTrim ? 'y' : 'Y';
  const scale = narrow || view === 2 ? 1.3 : 1.0;
  for (let j = -7; j <= 8; j++) {
    const hw = Math.round((j < -1 ? 5.0 : 5.0 * Math.max(0, 1 - (j + 1) / 10)) / scale);
    for (let i = -hw; i <= hw; i++) {
      const edge = Math.abs(i) === hw || j === -7;
      const rim = i + j < 0;
      const cross = Math.abs(i) <= 0 || Math.abs(j + 2) <= 0;
      const col = edge ? (rim ? rimLit : rimDark) : cross ? (rim ? crossLit : crossDark) : (rim ? 'T' : 't');
      pic.put(sx + i, sy + j, col);
    }
  }
}

// ---------------------------------------------------------------- Textured Caparison / Saddlecloth
export function drawKnightCaparison(pic, x0, y0, x1, y1, view, { goldTrim = false, plateUpper = false } = {}) {
  const { poly, line, disc } = pic;
  const skirtY = y1 + 10;
  if (view === 4 || view === 0) {
    const cx = (x0 + x1) / 2;
    const pts = [
      [cx - 9, y0 + 2], [cx + 9, y0 + 2],
      [cx + 10, skirtY - 1], [cx + 5, skirtY + 1],
      [cx, skirtY - 1], [cx - 5, skirtY + 1], [cx - 10, skirtY - 1],
    ];
    poly(pts, (x, y) => {
      if (y >= skirtY - 2) return 'y';
      if (Math.abs(x - cx) <= 1 && y > y0 + 5 && y < skirtY - 3) return goldTrim ? 'U' : 'v';
      if (y === Math.round((y0 + skirtY) / 2) + 1 && Math.abs(x - cx) <= 4) return goldTrim ? 'y' : 'v';
      return (x - cx) < -2 ? 'u' : (x - cx) > 3 ? 't' : 'T';
    }, 'y');
    if (plateUpper) {
      disc(cx, y0 + 4, 7.5, 3.0, 'N', 'V', 'I');
    }
    return;
  }
  const midX = (x0 + x1) / 2;
  const pts = [
    [x0 - 2, y0 + 1], [x1 + 2, y0 + 1],
    [x1 + 3, skirtY - 2], [x1 - 3, skirtY + 1],
    [midX + 3, skirtY - 2], [midX - 3, skirtY + 1],
    [x0 + 3, skirtY - 2], [x0 - 3, skirtY],
  ];
  poly(pts, (x, y) => {
    if (y >= skirtY - 2) return 'y';
    if (y === skirtY - 3) return goldTrim ? 'U' : 'v';
    const fold = Math.sin((x - x0) * 0.45);
    if (y === y0 + 2) return 'u';
    if (Math.abs(x - midX) <= 1 && y >= y0 + 5 && y <= skirtY - 5) return goldTrim ? 'U' : 'y';
    if (Math.abs(y - (y0 + 10)) <= 1 && Math.abs(x - midX) <= 4) return goldTrim ? 'U' : 'y';
    if (fold > 0.55) return 'u';
    if (fold < -0.55) return 't';
    return 'T';
  }, null);
  if (plateUpper) {
    // Silver & gold barding plates over chest and rump for Paladin!
    disc(x0 + 3, y0 + 3, 6.2, 3.2, 'N', 'V', 'I');
    disc(x1 - 3, y0 + 3, 6.2, 3.2, 'N', 'V', 'I');
    line(x0 - 1, y0 + 5, x0 + 7, y0 + 5, 'y', 1);
    line(x1 - 7, y0 + 5, x1 + 1, y0 + 5, 'y', 1);
  }
  line(x0 - 1, y0 + 2, x1 + 1, y0 + 2, 'u', 1);
  line(midX - 1, y0 + 1, midX - 1, y1 + 1, 'h', 1);
}

export function drawArcherBlanket(pic, x0, y0, x1, y1, view, { border = 'y', stripe = null } = {}) {
  const { poly, line } = pic;
  const bot = y1 + 2;
  if (view === 4 || view === 0) {
    const cx = (x0 + x1) / 2;
    const hw = Math.max(8, Math.round((x1 - x0) / 2));
    poly([[cx - hw, y0 + 1], [cx + hw, y0 + 1], [cx + hw, bot], [cx - hw, bot]], (x, y) => {
      if (y >= bot - 1) return border;
      if (stripe && y === y0 + 4) return stripe;
      return x < cx ? 'u' : x > cx + 2 ? 't' : 'T';
    });
    return;
  }
  poly([[x0, y0], [x1, y0], [x1 + 1, bot], [x0 - 1, bot]], (x, y) => {
    if (y >= bot - 1) return border;
    if (y === y0) return 'u';
    if (stripe && Math.abs(y - (y0 + 4)) <= 0) return stripe;
    if (((x - x0) + (y - y0)) % 5 === 0) return 't';
    return y < y0 + 4 ? 'T' : 't';
  });
  line(x0 - 1, bot + 1, x1 + 1, bot + 1, border, 1);
}

// ---------------------------------------------------------------- Full Pilot Mounted Unit
export function drawMountedPilotUnit(typeId, pose, f, view, rider = null, crewGear = '') {
  const armed = crewArmed(crewGear);
  const royal = typeId === 'paladin';
  const isKnight = typeId === 'knight' || royal;
  const dark = typeId === 'hussar' || typeId === 'dragoon';
  const grey = typeId === 'mounted_rifleman';
  const W = 156, H = 96;
  const cx = 78, groundY = PILOT_GROUND_ROW;
  const pic = makeGrid(W, H);
  const { bone, disc, line, stamp, stampRot, stampRowsClip, addFx } = pic;
  const dir = VIEW_NAMES[view];

  const pal = grey ? { lit: 'N', mid: 'i', shade: 'I', deep: 'S', mane: 'n', maneDark: 'I' } : dark ? { lit: 'g', mid: 'k', shade: 'd', deep: 'Q', mane: 'd', maneDark: 'Q' } : isKnight
    ? { lit: 'V', mid: 'N', shade: 'n', deep: 'i', mane: 'n', maneDark: 'i' }
    : { lit: 'l', mid: 'b', shade: 'r', deep: 'm', mane: 'm', maneDark: 'h' };

  const sideScale = view === 2 ? 1.0 : (view === 1 || view === 3 ? 0.78 : 0);
  const bodyLen = Math.round(16 * sideScale);
  const bodyY = groundY - 24;
  const backY = groundY - 30;
  const legSpread = view === 4 || view === 0 ? 5.5 : 4;

  // ---------------- DEATH: horse on its side with folded legs, rider thrown down beside it, WEAPON NEVER VANISHES!
  if (pose === 'death') {
    const t = DEATH_T[f];
    const drop = Math.round(t * 13);
    const hy = bodyY + drop;
    const hCX = cx + (view === 2 ? 2 : 0);
    const frontView = view === 0 || view === 4;
    const bodyRx = frontView ? 9.5 : bodyLen + 3;
    const headArt = isKnight ? HORSE_HEAD_WHITE_W : dark ? HORSE_HEAD_DARK_W : HORSE_HEAD_W;

    // Folded legs: hips on the flank, knees bent outward, hooves on the ground.
    const drawFoldedLegs = (far) => {
      for (let i = 0; i < 4; i++) {
        const front = i < 2;
        const isFar = i % 2 === 0;
        if (isFar !== far) continue;
        let hipX, dir;
        if (frontView) {
          hipX = hCX + (front ? -4 : 4);
          dir = (front ? -1 : 1) * (far ? 1 : -1);
          // one pair of legs flops to each side
          hipX = hCX + (front ? -3 : 3);
          dir = front ? (far ? -1 : 1) : (far ? 1 : -1);
        } else {
          hipX = hCX + (front ? -bodyLen + 4 : bodyLen - 4);
          dir = front ? -1 : 1;
        }
        const kneeX = hipX + dir * (5 + t * 5);
        const kneeY = Math.min(groundY - 4, hy + 6);
        const footX = kneeX + dir * (3 + t * 2);
        const footY = groundY - (far ? 2 : 1);
        bone(hipX, hy + 2, kneeX, kneeY, 2.7, 2.0, far ? pal.shade : pal.lit, far ? pal.deep : pal.mid, far ? pal.deep : pal.shade);
        bone(kneeX, kneeY, footX, footY - 1, 1.8, 1.3, far ? pal.deep : pal.mid, far ? pal.deep : pal.shade, pal.deep);
        disc(footX, footY - 1, 2.1, 1.5, far ? 'h' : 'd', far ? 'k' : 'g', 'Q');
        line(footX - 2, footY, footX + 1, footY, 'h', 1);
      }
    };

    drawFoldedLegs(true);
    // Barrel resting on its side (same thickness as a standing horse, never a flat puddle)
    disc(hCX, hy + 1, bodyRx, 7.8, pal.mid, pal.lit, pal.shade);
    disc(hCX + (view === 2 ? -bodyLen + 3 : 0), hy, 7.5, 7.0, pal.mid, pal.lit, pal.shade);
    if (isKnight) drawKnightCaparison(pic, hCX - 10, hy - 5, hCX + 10, hy + 4, view);
    else drawArcherBlanket(pic, hCX - 7, hy - 4, hCX + 7, hy + 3, view);
    drawFoldedLegs(false);

    // Tail lying flat behind the rump
    const tailX = frontView ? hCX : hCX + bodyRx - 2;
    bone(tailX, hy + 1, tailX + (frontView ? 5 : 9), Math.min(groundY - 2, hy + 10), 2.3, 1.4, pal.mane, pal.maneDark, pal.maneDark);

    if (frontView) {
      // seen from front/back: a small neck stub and muzzle peeking past the shoulder
      bone(hCX - 2, hy - 2, hCX - 9, Math.min(groundY - 3, hy + 7), 3.6, 2.4, pal.lit, pal.mid, pal.shade);
      stamp(hCX - 17, groundY - 8, HORSE_HEAD_SW);
    } else {
      // Neck and head lowered onto the ground in front of the chest
      const nx = hCX - bodyRx - 2;
      const ny = groundY - 1;
      bone(hCX - bodyRx + 4, hy - 2, nx + 4, ny - 5, 5.4, 3.4, pal.lit, pal.mid, pal.shade);
      bone(hCX - bodyRx + 3, hy - 6, nx + 5, ny - 9, 2.2, 1.6, pal.mane, pal.maneDark, pal.maneDark);
      stamp(nx - 11, groundY - (view === 2 ? HORSE_HEAD_W.length : HORSE_HEAD_SW.length), view === 2 ? headArt : (isKnight ? HORSE_HEAD_WHITE_SW : dark ? HORSE_HEAD_DARK_SW : HORSE_HEAD_SW), grey ? GREY_HEAD_REMAP : null);
    }

    if (rider) return rider(pic, cx, backY);
    const riderKind = isKnight ? 'champion' : 'stone_age_archer';
    const outfit = isKnight ? '' : crewDress(typeId, crewGear);
    const upper = extractPeopleUpper(riderKind, 'hit', 0, dir, outfit, 12, isKnight);
    const rx = hCX + Math.round((frontView ? 15 : 23) + t * 13);
    const ry = Math.min(groundY - 8, backY + Math.round(t * 26));
    if (upper) {
      const ang = t * (Math.PI * 0.48);
      const slice = upper.rows.slice(Math.max(0, upper.beltRow - 28), upper.maxRow);
      stampRot(rx, ry, slice, upper.waistScreenX, slice.length - 12, ang);
    }

    // WEAPON NEVER VANISHES: stays tumbling with rider on f=0..2, lies on the ground beside him f=3..5!
    if (isKnight) {
      const lX0 = f < 3 ? rx - 14 : rx - 4;
      const lY0 = f < 3 ? ry - 6 + f * 6 : groundY - 2;
      const lX1 = f < 3 ? rx + 26 : rx + 26;
      const lY1 = f < 3 ? ry - 14 + f * 10 : groundY - 1;
      line(lX0, lY0, lX1, lY1, 'm', 2);
      line(lX0, lY0 - 1, lX1, lY1 - 1, 'b', 1);
      line(lX1, lY1, lX1 + 6, lY1, 'V', 2);
      // Dropped kite shield resting beside fallen knight
      drawKiteShield(pic, rx - 8, Math.min(groundY - 9, ry + 3), view);
    } else if (armed) {
      // Full recurve bow stays visible while falling AND lies flat on ground f=3..5!
      const bx = f < 3 ? rx - 2 + f * 3 : rx + 5;
      const by = f < 3 ? ry - 12 + f * 6 : groundY - 6;
      line(bx - 9, by + 9, bx - 6, by - 4, 'm', 2);
      line(bx - 6, by - 4, bx + 3, by - 8, 'm', 2);
      line(bx + 3, by - 8, bx + 9, by + 4, 'm', 2);
      line(bx - 5, by - 4, bx + 3, by - 7, 'y', 1);
      line(bx - 9, by + 9, bx + 9, by + 4, 'w', 1);
      pic.put(bx - 10, by + 9, 'y'); pic.put(bx + 10, by + 4, 'y');
    }
    if (f >= 4) disc(hCX + 4, groundY - 1, 9, 1, 'R', 'R', 'R');
    return seatOnRow(pic.finish(), groundY);
  }

  // ---------------- ALIVE: Idle, Walk (8-frame diagonal trot), Attack (6-frame)
  const lp = horseLegsPhase(pose, f);
  const bob = lp.bob;
  const by = bodyY + bob;
  const bTop = backY + bob;
  const attackRear = pose === 'attack' && isKnight && f === 2 ? -2 : 0;

  const swish = pose === 'walk' ? Math.round(Math.sin((f / 8) * Math.PI * 2) * 3) : (f % 2 ? 1 : 0);
  if (view !== 4) {
    const tx0 = view === 0 ? cx : cx + bodyLen + 1;
    const tx1 = view === 0 ? cx + swish : tx0 + (pose === 'walk' ? 8 : 6);
    bone(tx0, by - 3, tx0 + (view === 0 ? 0 : 4), by + 5 + swish * 0.4, 2.4, 2.0, pal.mane, pal.mane, pal.maneDark);
    bone(tx0 + (view === 0 ? 0 : 4), by + 5 + swish * 0.4, tx1, Math.min(groundY - 3, by + 16), 2.0, 1.3, pal.mane, pal.maneDark, pal.maneDark);
  }

  const legDefs = view === 4 || view === 0
    ? [
        [cx - 6, by + 2, -6, true, true],
        [cx + 6, by + 2,  6, true, false],
        [cx - 5, by + 3, -5, false, true],
        [cx + 5, by + 3,  5, false, false],
      ]
    : [
        [cx - bodyLen + 4, by + 3, -legSpread, true, true],
        [cx + bodyLen - 4, by + 4, -legSpread, false, true],
        [cx - bodyLen + 5, by + 4,  legSpread, true, false],
        [cx + bodyLen - 5, by + 5,  legSpread, false, false],
      ];

  for (let i = 0; i < 4; i++) {
    const [hx0, hy0, , isFront, far] = legDefs[i];
    if (!far) continue;
    const idx = isFront ? 0 : 2;
    const fx = hx0 + (view === 4 || view === 0 ? 0 : lp.stride[idx]);
    const fy = groundY - lp.lift[idx];
    drawHorseLeg(pic, hx0, hy0, fx, fy, isFront, true, pal, isKnight);
  }

  if (view === 4 || view === 0) {
    disc(cx, by + 1, 9.5, 8.0, pal.mid, pal.lit, pal.shade);
    disc(cx, by - 1, 8.5, 6.0, pal.lit, pal.lit, pal.mid);
  } else {
    disc(cx + bodyLen - 4, by - 1, 9.5, 8.5, pal.mid, pal.lit, pal.shade);
    disc(cx - 1, by + 1, bodyLen - 2, 7.6, pal.mid, pal.lit, pal.shade);
    disc(cx - bodyLen + 3, by - 1 + attackRear, 9.0, 8.8, pal.mid, pal.lit, pal.shade);
    line(cx - bodyLen + 5, bTop + 1, cx + bodyLen - 5, bTop + 1, pal.lit, 2);
  }

  for (let i = 0; i < 4; i++) {
    const [hx0, hy0, , isFront, far] = legDefs[i];
    if (far) continue;
    const idx = isFront ? 1 : 3;
    const fx = hx0 + (view === 4 || view === 0 ? 0 : lp.stride[idx]);
    const fy = groundY - lp.lift[idx];
    drawHorseLeg(pic, hx0, hy0, fx, fy, isFront, false, pal, isKnight);
  }

  if (isKnight) drawKnightCaparison(pic, cx - bodyLen + 1, bTop + 1, cx + bodyLen - 1, by + 5, view, { goldTrim: royal, plateUpper: royal });
  else if (view === 0 || view === 4) drawArcherBlanket(pic, cx - 11, bTop + 1, cx + 11, by + 4, view);
  else drawArcherBlanket(pic, cx - Math.round(bodyLen * 0.65), bTop + 1, cx + Math.round(bodyLen * 0.55), by + 4, view);

  let frontHead;
  let bitX = cx, bitY = bTop - 5;
  if (view === 4) {
    // Front view: horse neck and head drawn in front of the rider (like camel_archer).
    const hy = groundY - 27;
    frontHead = () => {
      // neck rising from the chest between the rider's legs
      bone(cx, groundY - 11, cx, hy + 5, 5.8, 4.6, pal.lit, pal.mid, pal.shade);
      // ears
      bone(cx - 4, hy - 5, cx - 6, hy - 12, 2.0, 1.2, pal.mid, pal.shade, pal.deep);
      bone(cx + 4, hy - 5, cx + 6, hy - 12, 2.0, 1.2, pal.mid, pal.shade, pal.deep);
      pic.put(cx - 6, hy - 12, pal.deep); pic.put(cx + 6, hy - 12, pal.deep);
      // forelock
      disc(cx, hy - 7, 2.8, 2.0, pal.mane, pal.mane, pal.maneDark);
      // forehead / face
      disc(cx, hy - 2, 5.6, 5.8, pal.mid, pal.lit, pal.shade);
      // long muzzle
      disc(cx, hy + 6, 4.2, 3.8, pal.shade, pal.mid, pal.deep);
      pic.put(cx - 2, hy + 8, 'e'); pic.put(cx + 2, hy + 8, 'e');
      pic.put(cx - 3, hy - 3, 'e'); pic.put(cx + 3, hy - 3, 'e');
      // white blaze down the face
      line(cx, hy - 5, cx, hy + 4, isKnight ? pal.lit : 'W', 1);
      if (isKnight) {
        line(cx - 4, hy - 4, cx + 4, hy - 4, 'N', 2);
        disc(cx, hy + 2, 2.4, 2.6, 'V', 'v', 'N');
      }
    };
    bitX = cx - 4; bitY = hy + 5;
  } else if (view === 0) {
    disc(cx, by + 1, 9.5, 8.2, pal.shade, pal.mid, pal.deep);
    if (isKnight) drawKnightCaparison(pic, cx - 9, bTop + 1, cx + 9, by + 5, 0);
    bone(cx, by + 1, cx + swish, Math.min(groundY - 4, by + 16), 2.4, 1.4, pal.mane, pal.maneDark, pal.maneDark);
    bitX = cx; bitY = bTop - 6;
  } else {
    const nx0 = cx - bodyLen + 1;
    const nx1 = nx0 - (view === 2 ? 10 : 8);
    const ny1 = bTop - 13 + attackRear;
    bone(nx0, by - 3, nx1 + 3, ny1 + 4, 5.8, 3.8, pal.lit, pal.mid, pal.shade);
    bone(nx0 + 2, bTop - 1, nx1 + 6, ny1 + 1, 2.2, 1.6, pal.mane, pal.maneDark, pal.maneDark);
    const hArt = isKnight
      ? (view === 2 ? HORSE_HEAD_WHITE_W : HORSE_HEAD_WHITE_SW)
      : (view === 2 ? HORSE_HEAD_W : HORSE_HEAD_SW);
    const headX = nx1 - (view === 2 ? 10 : 8);
    const headY = ny1 - 3;
    stamp(headX, headY, dark ? (view === 2 ? HORSE_HEAD_DARK_W : HORSE_HEAD_DARK_SW) : hArt, grey ? GREY_HEAD_REMAP : null);
    if (isKnight) {
      stamp(headX + 2, headY + 3, CHAMFRON_W);
      line(headX + 8, headY, headX + 12, headY - 4, 'T', 2);
      line(headX + 10, headY - 1, headX + 14, headY - 3, 'u', 1);
    }
    bitX = headX + 3; bitY = headY + 9;
    line(bitX, bitY, headX + 9, headY + 4, 'h', 1);
    pic.put(bitX, bitY, 'y');
  }

  disc(cx + (view === 2 || view === 1 || view === 3 ? -1 : 0), bTop, view === 2 ? 7 : 6, 2.5, 'm', 'r', 'h');

  if (rider) return rider(pic, cx, bTop, frontHead, bitX, bitY);
  const riderKind = isKnight ? 'champion' : 'stone_age_archer';
  const outfit = isKnight ? '' : crewDress(typeId, crewGear);
  const pClip = pose === 'walk' ? 'idle' : pose;
  const pFrame = pose === 'walk' ? (f % 4) : f;
  const upper = extractPeopleUpper(riderKind, pClip, pFrame, dir, outfit, 1, isKnight);

  if (upper) {
    const saddleX = cx + (view === 2 ? -1 : 0);
    const saddleY = bTop - 1;
    const ox = Math.round(saddleX - upper.waistScreenX);
    const oy = Math.round(saddleY - upper.beltRow + (isKnight ? 0 : 1));

    if (view === 0 || view === 4) {
      drawRidingLegs(pic, saddleX, saddleY, view, false, isKnight
        ? { lit: 'v', mid: 'N', shade: 'I', bootLit: 'N', bootMid: 'I', bootShade: 'i' }
        : { lit: 'N', mid: 'i', shade: 'I', bootLit: 'r', bootMid: 'm', bootShade: 'h' });
    }

    const reinX = ox + upper.originX + upper.pose.left.wrist[0];
    const reinY = oy + (upper.beltRow - 22) + upper.pose.left.wrist[1];
    if (view !== 0) line(bitX, bitY, reinX, reinY, 'h', 1);
    stampRowsClip(ox, oy, upper.rows, upper.maxRow);
    frontHead?.();

    if (!isKnight) {
      drawRidingLegs(pic, saddleX, saddleY, view, true, { lit: 'N', mid: 'i', shade: 'I', bootLit: 'r', bootMid: 'm', bootShade: 'h' });
      if (armed && pose === 'attack' && f === 3) {
        const ax0 = view === 4 ? cx : ox + upper.originX - 16;
        const ay0 = oy + upper.beltRow - 14;
        const ax1 = view === 0 || view === 4 ? ax0 : ax0 - 18;
        const ay1 = view === 4 ? ay0 + 8 : view === 0 ? ay0 - 8 : ay0;
        addFx((fx) => {
          fx.line(ax0, ay0, ax1, ay1, 'U');
          fx.line(ax0, ay0 + 1, ax1, ay1 + 1, 'y');
          fx.put(ax1, ay1, 'V');
          fx.put(ax1 + (view === 2 || view === 3 || view === 1 ? 1 : 0), ay1 - 1, 'V');
        });
      }
    } else {
      // Fix defect #3: lower kite shield during attack frames so the great helm visor is NEVER covered!
      if (view !== 0) {
        const atkDrop = pose === 'attack' ? (f >= 1 && f <= 4 ? 7 : 4) : 0;
        const sx = Math.round(ox + upper.originX + upper.pose.left.wrist[0]) + (view === 2 ? 4 : 0);
        const sy = Math.round(oy + (upper.beltRow - 22) + upper.pose.left.wrist[1]) + atkDrop;
        drawKiteShield(pic, sx - 3, Math.max(sy, saddleY - 3), view);
      }

      const hx = ox + upper.originX + upper.pose.skull[0];
      const hy = oy + (upper.beltRow - 22) + upper.pose.skull[1] - 4;
      const pWave = pose === 'walk' ? Math.round(Math.sin((f / 8) * Math.PI * 2)) : 0;
      bone(hx, hy, hx + 4, hy - 5 + pWave, 2.2, 2.0, 'u', 'T', 't');
      bone(hx + 4, hy - 5 + pWave, hx + 10, hy - 3 + pWave, 2.0, 1.3, 'T', 'T', 't');

      drawRidingLegs(pic, saddleX, saddleY, view, true, { lit: 'v', mid: 'N', shade: 'I', bootLit: 'N', bootMid: 'I', bootShade: 'i' });

      const handX = ox + upper.originX + upper.pose.right.wrist[0];
      const handY = Math.max(saddleY - 7, oy + upper.ch.size.originY + upper.pose.right.wrist[1]);
      bone(handX, oy + upper.ch.size.originY + upper.pose.right.wrist[1], handX, handY, 2, 2, 'N', 'n', 'I');
      const thrust = pose === 'attack' ? [0, 3, 6, -4, -12, -4][f] : 0;
      const tilt = pose === 'attack' ? [-5, -1, 3, 2, 2, -4][f] : (pose === 'walk' ? -6 : -18);
      let lButtX = handX + 12, lButtY = handY - tilt * 0.3;
      let lTipX = handX - 30 + thrust, lTipY = handY + tilt;
      if (view === 4) {
        lButtX = handX; lButtY = handY - 12;
        lTipX = handX; lTipY = handY + 18 - (pose === 'attack' && f === 4 ? 4 : 0);
      } else if (view === 0) {
        lButtX = handX; lButtY = handY + 8;
        lTipX = handX; lTipY = handY - 22 + thrust * 0.3;
      } else if (view === 1) {
        lTipY = handY + tilt - 7;
        lTipX = handX - 24 + thrust;
      } else if (view === 3) {
        lTipY = handY + tilt + 6;
        lTipX = handX - 27 + thrust;
      }
      line(lButtX, lButtY, lTipX, lTipY, 'm', 2);
      line(lButtX, lButtY - 1, lTipX, lTipY - 1, 'b', 1);
      disc(handX, handY, 2.8, 2.8, 'N', 'v', 'I');
      const dx = lTipX - lButtX, dy = lTipY - lButtY;
      const len = Math.hypot(dx, dy) || 1;
      const pEndX = lTipX + (dx / len) * 6, pEndY = lTipY + (dy / len) * 6;
      line(lTipX, lTipY, pEndX, pEndY, 'V', 2);
      const pX = lButtX + dx * 0.80, pY = lButtY + dy * 0.80;
      const pw = pose === 'walk' ? Math.round(Math.sin((f / 8) * Math.PI * 2) * 1.5) : 0;
      if (view !== 0 && view !== 4) {
        pic.poly([
          [pX, pY], [pX + 9, pY + 2 + pw], [pX + 6, pY + 4 + pw], [pX + 10, pY + 6 + pw], [pX + 1, pY + 4],
        ], (x, y) => (y >= pY + 4 ? 'y' : 'T'), 't');
      }
      if (pose === 'attack' && f === 4) {
        addFx((fx) => {
          fx.line(pEndX, pEndY, pEndX + (dx / len) * 5, pEndY + (dy / len) * 5, 'V');
          fx.put(pEndX + (dx / len) * 3, pEndY + (dy / len) * 2 - 1, 'U');
          fx.put(pEndX + (dx / len) * 3, pEndY + (dy / len) * 2 + 1, 'U');
        });
      }
    }
  }

  return seatOnRow(pic.finish(), groundY);
}

// ---------------------------------------------------------------- Iron Age War Chariot (fixed N/S, death spear, SW spark)
function drawIronChariotPilot(pose, f, view, outfit) {
  const W = 156, H = 96;
  const cx = 78, groundY = PILOT_GROUND_ROW;
  const pic = makeGrid(W, H);
  const { line, disc, bone, stamp, stampRot, poly, addFx } = pic;
  const dir = VIEW_NAMES[view];
  const walk = pose === 'walk';
  const strike = pose === 'attack';
  const death = pose === 'death';
  const t = death ? DEATH_T[f] : 0;
  const wAngle = walk ? (f / 8) * Math.PI * 2 : 0;
  // The driver wears his own gear. His spear and the scythes on the hubs are one item; without it he uses his fists.
  const armed = crewArmed(outfit);
  const upper = extractPeopleUpper(RIG_CREW.war_chariot.kind, strike && !armed ? 'attack' : 'idle', strike && !armed ? f : f % 4, dir, outfit, 1, true);

  // True readable front (S) and rear (N) views (fix defect #4!)
  if (view === 0 || view === 4) {
    const front = view === 4;
    const bob = walk ? [0, -1, -2, -1, 0, -1, -2, -1][f] : pose === 'idle' && f === 2 ? -1 : 0;
    const drop = Math.round(t * 10);
    const y0 = groundY - 24 + bob + drop;

    if (!front) {
      // N (rear view): twin horses peek forward ahead of chariot box (ears, backs, necks, outer hooves)
      for (const s of [-1, 1]) {
        const hx = cx + s * 13;
        const hy = groundY - 24 + bob + drop + Math.round(5 * t);
        const stride = -horseLegsPhase(pose, f).lift[s < 0 ? 0 : 1];
        drawHorseLeg(pic, hx + s * 6, hy + 2, hx + s * 7, groundY + stride, true, true, { lit: 'b', mid: 'r', shade: 'm', deep: 'h' });
        disc(hx, hy, 8, 8, 'b', 'l', 'r');
        disc(hx, hy - 2, 6.2, 6.0, 'b', 'l', 'r'); // muscular neck & mane visible above rail!
        disc(hx, hy - 10, 4.4, 5.2, 'b', 'l', 'r'); // head
        line(hx - 3, hy - 14, hx - 4, hy - 18, 'm', 2); // ear
        line(hx + 3, hy - 14, hx + 4, hy - 18, 'b', 2); // ear
      }
    }

    // Readable vertical wheel profiles flanking the carriage box!
    for (const s of [-1, 1]) {
      drawVerticalWheelProfile(pic, cx + s * 20, groundY, 11, 'Q', 'N', 'I', wAngle);
      if (!armed) continue;
      // Short iron scythe blade bolted to the hub cap
      const wy = groundY - 11;
      line(cx + s * 20, wy, cx + s * 27, wy + (front ? 2 : -1), 'I', 2);
      line(cx + s * 21, wy - 1, cx + s * 27, wy + (front ? 1 : -2), 'N', 1);
    }

    // Carriage box (iron-framed timber with bold team panel), narrower so the wheels show
    poly([[cx - 12, y0], [cx + 12, y0], [cx + 12, y0 + 15], [cx - 12, y0 + 15]], (x, y) => {
      if (y === y0 || y === y0 + 14 || Math.abs(x - cx) >= 11) return 'I';
      if (Math.abs(x - cx) <= 8 && y >= y0 + 3 && y <= y0 + 11) {
        if (y === y0 + 3 || y === y0 + 11) return 'y';
        return x < cx ? 'u' : 'T';
      }
      return 'm';
    });

    // Real approved skirmisher upper body inside cab!
    if (upper) {
      const ox = Math.round(cx - upper.waistScreenX);
      const oy = Math.round(y0 + 1 - upper.beltRow);
      if (death) {
        const slice = upper.rows.slice(Math.max(0, upper.beltRow - 26), upper.maxRow);
        stampRot(cx + Math.round(t * 18), y0 + 2, slice, upper.waistScreenX, slice.length - 2, t * 1.4);
      } else {
        pic.stampRowsClip(ox, oy, upper.rows, upper.maxRow);
        // Visible raised spear shaft & tip in N/S!
        if (armed) {
          const sX = cx + (front ? -7 : 7);
          const sY0 = y0 - 3;
          const sY1 = y0 - (strike ? [22, 24, 26, 31, 26, 23][f] : 22);
          line(sX, sY0, sX, sY1, 'm', 2);
          line(sX, sY1, sX, sY1 - 6, 'V', 2);
        }
      }
    }

    if (front) {
      // S (front view): twin FULLY READABLE rounded warhorses in front of carriage with collars & chamfrons!
      for (const s of [-1, 1]) {
        const hx = cx + s * 10;
        const hy = groundY - 24 + bob + drop + Math.round(5 * t);
        const stride = -horseLegsPhase(pose, f).lift[s < 0 ? 0 : 1];
        drawHorseLeg(pic, hx - 3, hy + 8, hx - 3, groundY + stride, true, true, { lit: 'l', mid: 'b', shade: 'r', deep: 'm' });
        drawHorseLeg(pic, hx + 3, hy + 8, hx + 3, groundY - (stride ? 0 : (walk ? 2 : 0)), true, false, { lit: 'l', mid: 'b', shade: 'r', deep: 'm' });
        // Rounded muscular chest & shoulders
        disc(hx, hy + 6, 7.2, 6.8, 'b', 'l', 'r');
        // Team breast collar band
        line(hx - 6, hy + 8, hx + 6, hy + 8, 'T', 2);
        line(hx - 5, hy + 7, hx + 5, hy + 7, 'y', 1);
        // Rounded neck & sculpted head with iron chamfron
        bone(hx, hy + 2, hx, hy - 8, 4.6, 3.6, 'l', 'b', 'r');
        disc(hx, hy - 7, 4.8, 5.8, 'b', 'l', 'r');
        disc(hx, hy - 2, 3.0, 2.5, 'm', 'r', 'h'); // muzzle
        line(hx - 3, hy - 12, hx - 4, hy - 16, 'm', 2);
        line(hx + 3, hy - 12, hx + 4, hy - 16, 'b', 2);
        line(hx, hy - 10, hx, hy - 4, 'N', 2);
        pic.put(hx - 2, hy - 7, 'e'); pic.put(hx + 2, hy - 7, 'e');
      }
      // Wooden yoke resting across the two horse necks + centre pole to the cab
      const ykN = groundY - 29 + bob + drop;
      line(cx - 16, ykN, cx + 16, ykN, 'm', 3);
      line(cx - 15, ykN - 1, cx + 15, ykN - 1, 'h', 1);
      for (const s of [-1, 1]) {
        line(cx + s * 10 - 4, ykN, cx + s * 10 - 4, ykN - 4, 'y', 2);
        line(cx + s * 10 + 4, ykN, cx + s * 10 + 4, ykN - 4, 'y', 2);
      }
      line(cx, ykN + 1, cx, y0, 'm', 2);
    } else {
      // N rear: yoke across the horses' necks peeking above the cab
      const ykN = groundY - 34 + bob + drop;
      line(cx - 18, ykN, cx + 18, ykN, 'm', 3);
      line(cx - 17, ykN - 1, cx + 17, ykN - 1, 'h', 1);
      line(cx, ykN + 1, cx, y0, 'm', 2);
    }
    if (death && armed) {
      // Fallen spear lies on the ground beside the cart, in front of everything
      line(cx + 12, groundY - 2, cx + 36, groundY - 2, 'm', 2);
      line(cx + 36, groundY - 2, cx + 42, groundY - 2, 'V', 2);
      line(cx + 12, groundY - 3, cx + 34, groundY - 3, 's', 1);
    }
    return seatOnRow(pic.finish(), groundY);
  }

  // Profile / 3/4 views (W, SW, NW)
  const step = walk ? (Math.PI * f) / 4 : 0;
  const bounce = walk ? Math.round(Math.cos(step * 2)) : (pose === 'idle' && f === 2 ? 1 : 0);
  const drop = Math.round(t * 14);
  const horseY = groundY - 34 + bounce + drop;
  const cabX = cx + 22;
  const cabY = groundY - 26 + bounce + Math.round(t * 11);
  const horseBaseX = cx - 22;
  const lp = horseLegsPhase(pose, f);

  const farOffX = 4, farOffY = -4;
  for (let i = 0; i < 4; i++) {
    const isFront = i < 2;
    const bx = horseBaseX + farOffX + (isFront ? 6 : 22);
    const stride = death ? (isFront ? -6 : 6) * t : lp.stride[i];
    const fy = death ? Math.min(groundY, horseY + 26) : groundY - lp.lift[i] - 2;
    drawHorseLeg(pic, bx, horseY + farOffY + 12, bx + stride, fy, isFront, true, { lit: 'b', mid: 'r', shade: 'm', deep: 'h' });
  }
  disc(horseBaseX + farOffX + 14, horseY + farOffY + 10, 15, 7, 'r', 'b', 'm');
  stamp(horseBaseX + farOffX - 8, horseY + farOffY - 5, BRONZE_HORSE_W, { b: 'r', s: 'b', r: 'm', l: 'b' });

  for (let i = 0; i < 4; i++) {
    const isFront = i < 2;
    const bx = horseBaseX + (isFront ? 7 : 24);
    const stride = death ? (isFront ? -7 : 7) * t : lp.stride[i];
    const lift = death ? 0 : lp.lift[i];
    const fy = death ? Math.min(groundY, horseY + 26) : groundY - lift;
    drawHorseLeg(pic, bx, horseY + 13, bx + stride, fy, isFront, i % 2 === 0, { lit: 'l', mid: 'b', shade: 'r', deep: 'm' });
  }
  disc(horseBaseX + 15, horseY + 12, 16, 7.5, 'b', 'l', 'r');
  bone(horseBaseX + 30, horseY + 9, horseBaseX + 36, Math.min(groundY - 3, horseY + 22), 2.2, 1.5, 'm', 'h', 'h');
  stamp(horseBaseX - 8, horseY - 4, BRONZE_HORSE_W);
  line(horseBaseX - 2, horseY, horseBaseX - 6, horseY + 5, 'N', 2);
  pic.put(horseBaseX - 3, horseY, 'V');
  for (let k = 0; k < 5; k++) {
    line(horseBaseX + 4 + k, horseY + 5, horseBaseX + 8 + k, horseY + 18, 'huTTI'[k], 1);
  }

  line(horseBaseX + 6, horseY + 15, cabX - 12, cabY + 10, 'h', 3);
  line(horseBaseX + 6, horseY + 14, cabX - 12, cabY + 9, 's', 1);

  const handX = cabX - 8, handY = cabY - 7;
  if (upper) {
    const ox = Math.round(cabX - upper.waistScreenX);
    const oy = Math.round(cabY + 1 - upper.beltRow);
    if (death) {
      const slice = upper.rows.slice(Math.max(0, upper.beltRow - 26), upper.maxRow);
      stampRot(cabX + Math.round(t * 19), cabY + 1, slice, upper.waistScreenX, slice.length - 2, t * 1.45);
      // Fix defect #2: chariot spear stays visible while falling & lies on the ground!
      const sx0 = f < 3 ? cabX + 16 : cabX - 4;
      const sy0 = f < 3 ? cabY - 2 + f * 6 : groundY - 2;
      const sx1 = f < 3 ? cabX - 26 + f * 8 : cabX + 38;
      const sy1 = f < 3 ? cabY - 14 + f * 9 : groundY - 1;
      if (armed) {
        line(sx0, sy0, sx1, sy1, 'm', 2);
        line(sx1, sy1, sx1 + (f < 3 ? -7 : 7), sy1, 'V', 2);
      }
    } else {
      line(handX, handY, horseBaseX - 4, horseY + 5, 'h', 1);
      line(handX, handY + 1, horseBaseX + farOffX - 4, horseY + farOffY + 4, 'h', 1);
      pic.stampRowsClip(ox, oy, upper.rows, upper.maxRow);
    }
  }

  if (!death && armed) {
    const thrust = strike ? [0, 5, 9, -14, -8, -3][f] : 0;
    const tipY = handY - (strike ? [7, 10, 11, 2, 1, 5][f] : 9);
    const tipX = cabX - 38 + thrust;
    const buttX = cabX + 14 + thrust * 0.4;
    const buttY = handY + 4;
    line(buttX, buttY, tipX, tipY, 'm', 2);
    line(buttX, buttY - 1, tipX, tipY - 1, 's', 1);
    line(tipX, tipY, tipX - 9, tipY - 1, 'N', 2);
    line(tipX - 2, tipY - 1, tipX - 10, tipY - 1, 'V', 1);
    poly([[tipX + 4, tipY + 1], [tipX + 11, tipY + 4], [tipX + 4, tipY + 5]], 'T', 'y');
    // Fix defect #5: NO detached floating white pixel! Contiguous impact streak only.
    if (strike && f === 3) {
      addFx((fx) => {
        fx.line(tipX - 10, tipY - 1, tipX - 20, tipY - 1, 'U');
        fx.line(tipX - 16, tipY - 1, tipX - 21, tipY - 1, 'V');
      });
    }
  }

  const cabPts = [
    [cabX - 16, cabY], [cabX + 16, cabY],
    [cabX + 13, cabY + 14], [cabX - 13, cabY + 14],
  ];
  poly(cabPts, (x, y) => {
    if (y === cabY || y === cabY + 1 || y === cabY + 13) return (x < cabX ? 'v' : 'I');
    if (Math.abs(x - (cabX - 14)) <= 1 || Math.abs(x - (cabX + 14)) <= 1) return 'I';
    if (y >= cabY + 4 && y <= cabY + 10) {
      if (y === cabY + 4 || y === cabY + 10) return 'y';
      return (Math.abs(x - cabX) <= 3 ? 'u' : 'T');
    }
    return y < cabY + 6 ? 'r' : 'm';
  }, 'h');

  const wx = cabX, wy = groundY - 12;
  const wR = 11;
  disc(wx, wy, wR + 1, wR + 1, 'Q', 'I', 'Q');
  disc(wx, wy, wR - 1, wR - 1, 'N', 'v', 'I');
  disc(wx, wy, wR - 3, wR - 3, 'd', 'h', 'Q');
  for (let s = 0; s < 8; s++) {
    const a = wAngle + (s * Math.PI * 2) / 8;
    const col = s === 0 ? 'y' : (s % 2 === 0 ? 'l' : 'b');
    line(wx, wy, wx + Math.cos(a) * (wR - 2), wy + Math.sin(a) * (wR - 2), col, s === 0 ? 2 : 1);
  }
  disc(wx + Math.cos(wAngle) * (wR - 1.5), wy + Math.sin(wAngle) * (wR - 1.5), 1.3, 1.3, 'y');
  disc(wx, wy, 3.2, 3.2, 'N', 'v', 'I');
  if (armed) {
    line(wx, wy, wx - 11, wy + 2, 'N', 2);
    line(wx - 8, wy + 1, wx - 14, wy + 4, 'V', 1);
  }
  disc(wx, wy, 1.4, 1.4, 'y');

  // Subtle isometric pitch matching approved Bronze chariot, then ALWAYS lock to groundY!
  const slope = (2 - view) * 0.085;
  const out = pic.finish();
  if (Math.abs(slope) < 0.01) return seatOnRow(out, groundY);
  const pitched = Array.from({ length: H }, () => Array(W).fill('.'));
  for (let x = 1; x < W - 1; x++) {
    const lift = Math.max(0, Math.round(Math.abs(slope) * 32 - (x - cx) * slope));
    for (let y = 0; y < H; y++) {
      const dstY = y - lift + 3;
      if (dstY >= 0 && dstY < H) pitched[dstY][x] = out[y][x];
    }
  }
  return seatOnRow(pitched.map((r) => r.join('')), groundY);
}

// ---------------------------------------------------------------- Public Pilot Dispatcher
export const PILOT_TYPES = Object.freeze(['horse_archer', 'knight', 'war_chariot']);
export const isPilotType = (typeId) => PILOT_TYPES.includes(typeId);

export function drawPilotUnit(typeId, pose, f, view, outfit = '') {
  if (typeId === 'war_chariot') return drawIronChariotPilot(pose, f, view, outfit);
  return drawMountedPilotUnit(typeId, pose, f, view, null, outfit);
}
