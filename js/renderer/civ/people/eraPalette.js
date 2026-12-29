// Shared Iron & Medieval palette extensions and reusable weapon/clothing/effect helpers.
// Every colour hex here comes verbatim from pixelSprites.js sharedColours().
// Every character key is unused in INK and in Stone/Bronze custom palettes (archer, oldman, shaman).
import { art } from './art.js';
import { TOOLS } from './tools.js';

export const ERA_INK = {
  // Iron / Steel ramp (pairs with INK: S=#54433a, G=#968d78, H=#c6bca4)
  I: '#6f6858', // dark slate-iron / chainmail shadow
  i: '#75645a', // mid-dark iron
  n: '#9a8b7e', // warm mid grey / ash / smoke
  N: '#c2b5a5', // light iron / steel base
  v: '#e6dccb', // bright steel sheen
  V: '#fbf6ea', // specular steel highlight / bright smoke
  // Crimson keys kept ONLY for legacy palette lookup compatibility (NOT used on clothing/shields!)
  c: '#7c2a22',
  f: '#b03f2e',
  F: '#d8674a',
  // Gold / Brass trim (pairs with INK: y=#e8c65a)
  z: '#987026', // dark brass / gold shadow
  Y: '#c69a38', // mid gold / brass
  U: '#f7e6a0', // bright flash core / gold glint
  O: '#e0a03c', // orange ember / muzzle flash edge
  // Dark Charcoal / Spy Cloak / Soot / Dark Plate
  q: '#1a1210', // near-black charcoal / dark plate recess
  Q: '#241a18', // dark soot / deep shadow
  M: '#1b2744', // deep midnight navy
  // Forest / Olive
  E: '#3f5f2a', // dark olive
  K: '#5a7d35', // olive tunic
  // Scholar / Royal Purple
  D: '#64408a', // deep purple robe
  L: '#9a72c0', // lit purple trim
};

export const ERA_DIRS = ['S', 'SW', 'W', 'NW', 'N'];

export function eraLayer(on, rows, top, left, extra = {}) {
  const mapRows = typeof rows === 'object' && !Array.isArray(rows)
    ? rows
    : Object.fromEntries(ERA_DIRS.map((d) => [d, rows]));
  const mapLeft = typeof left === 'object'
    ? left
    : Object.fromEntries(ERA_DIRS.map((d) => [d, left]));
  return {
    on,
    after: extra.after ?? (on === 'chest' ? 'torso' : on === 'waist' ? 'kilt' : on),
    top,
    name: extra.name ?? (on === 'head' ? 'head' : 'torso'),
    rows: mapRows,
    left: mapLeft,
    ...extra,
  };
}

// ---------------------------------------------------------------- Weapon Shapes

// Iron Gladius: broad double-edged Roman shortsword with brass guard & pommel.
export function gladiusShape(x, y, light) {
  if (y < -5 || y > 21) return null;
  const a = Math.abs(x);
  if (y <= -3) return a > 1.7 ? null : y < -4 ? 'y' : 'Y';
  if (y <= 3) return a > 1.1 ? null : x < 0 ? 'r' : 'm';
  if (y <= 5.2) return a > 3.6 ? null : y > 4.2 ? 'y' : 'z';
  if (y > 18) {
    const tip = (21.5 - y) * 0.72;
    if (a > tip) return null;
    return x * light < 0 ? 'V' : 'N';
  }
  const waist = y > 10 && y < 14 ? 0.25 : 0;
  const half = 2.05 - waist;
  if (a > half) return null;
  if (a < 0.5) return 'i';
  return x * light < -half + 1 ? 'V' : x * light < 0 ? 'v' : x * light > half - 0.9 ? 'I' : 'N';
}

// Flanged Steel Mace (Medieval clubman): bold unmistakable spiked/flanged head on stout haft.
export function maceShape(x, y, light) {
  if (y < -7 || y > 18.5) return null;
  const a = Math.abs(x);
  if (y <= -5) return a > 1.7 ? null : 'Y'; // brass pommel
  if (y <= 7) {
    if (y > 3.5 && y < 5.5) return a > 1.5 ? null : 'y'; // grip collar
    return a > 1.15 ? null : x < 0 ? 'r' : 'h'; // iron-bound haft
  }
  if (y <= 9.2) return a > 2.2 ? null : 'I'; // socket
  // Flanged head (widest at y ~ 13.5) with protruding side/top spikes
  const dy = y - 13.2;
  const dist = Math.hypot(x * 0.95, dy);
  if (y > 15.5 && a <= 1.2) return x * light < 0 ? 'V' : 'N'; // top spike
  if (Math.abs(dy) <= 1.2 && a >= 2.8 && a <= 5.4) return y > 13.2 ? 'V' : 'I'; // horizontal flanges
  if (Math.abs(Math.abs(x) - Math.abs(dy) * 0.9) <= 1.0 && dist <= 5.0) return x * light < 0 ? 'v' : 'N'; // diagonal flanges
  if (dist <= 3.6) return x * light < -1 ? 'v' : x * light > 1 ? 'I' : 'N';
  return null;
}

// Tempered Steel Longsword: slim blade with cruciform guard.
export function longswordShape(x, y, light) {
  if (y < -6.5 || y > 25) return null;
  const a = Math.abs(x);
  if (y <= -4.5) return a > 1.7 ? null : 'v';
  if (y <= 3.2) return a > 1.1 ? null : x < 0 ? 'k' : 'h';
  if (y <= 5.1) return a > 4.6 ? null : y > 4.1 ? 'v' : 'i';
  const half = Math.min(1.85 - Math.max(0, y - 5) * 0.032, (25.5 - y) * 0.48);
  if (half <= 0 || a > half) return null;
  if (a < 0.45 && y < 19) return 'i';
  return x * light < -half + 0.85 ? 'V' : x * light < 0 ? 'v' : 'N';
}

// Massive Two-Handed Greatsword (Medieval Champion): huge broad blade, wide crossguard, long two-hand grip.
export function greatswordShape(x, y, light) {
  if (y < -12 || y > 33) return null;
  const a = Math.abs(x);
  if (y <= -10) return a > 2.0 ? null : y < -11 ? 'y' : 'Y'; // heavy brass pommel
  if (y <= 3.5) {
    if (y > -3.5 && y < -2.0) return a > 1.5 ? null : 'Y'; // grip ring
    return a > 1.25 ? null : x < 0 ? 'k' : 'q'; // long two-hand leather grip
  }
  if (y <= 6.2) return a > 6.6 ? null : y > 4.8 ? 'V' : 'I'; // sweeping wide quillions
  // Ricasso lugs around y = 9..11
  if (y >= 9 && y <= 11.2 && a <= 3.4 && a >= 1.8) return 'N';
  const half = Math.min(2.65 - Math.max(0, y - 6) * 0.035, (33.5 - y) * 0.52);
  if (half <= 0 || a > half) return null;
  if (a < 0.55 && y < 25) return 'I'; // deep dark fuller
  return x * light < -half + 1.0 ? 'V' : x * light < 0 ? 'v' : x * light > half - 0.8 ? 'I' : 'N';
}

// Iron Spear / Sarissa Pike: long ash shaft with broad forged iron leaf head.
export function ironSpearShape(longPike = false) {
  const bot = longPike ? -28 : -22;
  const top = longPike ? 31 : 25.5;
  const headStart = longPike ? 19 : 13.5;
  return (x, y, light) => {
    if (y < bot || y > top) return null;
    const a = Math.abs(x);
    if (y < bot + 3) return a > 1.25 ? null : 'I';
    if (y < headStart) return a > 1.05 ? null : x < 0 ? 'b' : 'm';
    if (y < headStart + 2.5) return a > 1.55 ? null : y < headStart + 1 ? 'N' : 'I';
    const tipHalf = Math.min(1.7 + (y - headStart - 2.5) * 0.65, (top + 0.5 - y) * 0.36);
    if (a > tipHalf) return null;
    return a < 0.5 ? 'i' : x * light < 0 ? 'V' : 'N';
  };
}

// Tempered Steel Halberd: long polearm with axe blade, rear fluke, and long thrust spike.
export function halberdShape(x, y, light) {
  if (y < -26 || y > 31) return null;
  const a = Math.abs(x);
  if (y < 14) return a > 1.1 ? null : x < 0 ? 'b' : 'm';
  if (y >= 18) {
    const spike = Math.min(1.3, (31.5 - y) * 0.25);
    if (a <= spike) return x * light < 0 ? 'V' : 'N';
  }
  if (y >= 13 && y <= 20 && a <= 1.5) return y % 2 < 1 ? 'N' : 'I';
  if (x <= -1.2 && x >= -7.2 && y >= 13.5 && y <= 23.5) {
    const arc = Math.abs(y - 18.5) - (1.8 + (-x - 1.2) * 0.58);
    if (arc <= 0) return x < -5.8 ? 'V' : y > 18.5 ? 'v' : 'N';
  }
  if (x >= 1.2 && x <= 5.2 && y >= 16.5 && y <= 20.5) {
    const fluke = Math.abs(y - 18.5 - (x - 1.2) * 0.35);
    if (fluke <= 1.2 - (x - 1.2) * 0.18) return y > 18.5 ? 'N' : 'I';
  }
  return null;
}

// Thrown Javelin: sleek light shaft with forged barbed iron tip & optional team pennant.
export function javelinShape(withPennant = false) {
  return (x, y, light) => {
    if (y < -16 || y > 22) return null;
    const a = Math.abs(x);
    if (withPennant && y >= 7 && y <= 12.5 && x >= 1 && x <= 4.2 - (12.5 - y) * 0.35) {
      return y > 10 ? 'u' : 'T';
    }
    if (y < 12) return a > 0.9 ? null : x < 0 ? 's' : 'r';
    if (y < 14) return a > 1.3 ? null : 'I';
    const tip = Math.min(2.2 - (y - 14) * 0.22, (22.5 - y) * 0.45);
    if (a > tip) return null;
    return x * light < 0 ? 'V' : 'N';
  };
}

// Heavy Forging Hammer (Iron Smith).
export function smithHammerShape(x, y, light) {
  if (y < -8 || y > 16.5) return null;
  const a = Math.abs(x);
  if (y >= 8.2 && y <= 15.6 && a <= 5.6) {
    if (a < 1.3 && y < 13.5) return 'k';
    return y > 13.5 ? 'V' : x * light < 0 ? 'v' : 'I';
  }
  if (a <= 1.2 && y >= -8 && y <= 15.2) return x < 0 ? 'b' : 'm';
  return null;
}

// Blacksmith Forging Tongs (Iron Smith left hand): sleek parallel steel pincers that curve gently inward at tips.
export function tongsShape(x, y) {
  if (y < -5 || y > 14.5) return null;
  const a = Math.abs(x);
  if (y > 7.5) {
    // Taper inward like real smith pincers (NOT flaring outward like a crab claw!)
    const t = (y - 7.5) / 7.0;
    const mid = 1.65 * Math.sin(t * Math.PI * 0.82) + 0.55;
    if (Math.abs(a - mid) < 0.72) return x < 0 ? 'v' : 'I';
    return null;
  }
  if (y >= 5.5 && y <= 7.5 && a <= 1.8) return y > 6.5 ? 'y' : 'i';
  return a <= 1.05 ? (x < 0 ? 'N' : 'i') : null;
}

// Sleek Curved Assassin Dagger (Spy): longer narrow steel blade, distinct dark crossguard & hilt.
export function daggerShape(x, y, light) {
  if (y < -3 || y > 17.5) return null;
  const a = Math.abs(x);
  if (y <= 1.8) return a > 1.0 ? null : 'q'; // grip
  if (y <= 3.6) return a > 2.8 ? null : y > 2.6 ? 'y' : 'I'; // brass-edged guard
  const curve = (y - 3.6) * 0.06;
  const half = Math.max(0.25, Math.min(1.35, (18 - y) * 0.17));
  if (Math.abs(x - curve) > half) return null;
  return x * light < curve ? 'V' : 'N';
}

// Iron Worker Tools (recolours TOOLS axe/pick/hammer/hoe stone heads to iron/steel).
export function ironTool(toolName) {
  const base = TOOLS[toolName];
  return {
    ...base,
    shape(x, y, light) {
      const ch = base.shape(x, y, light);
      return ({ w: 'V', H: 'v', G: 'N', g: 'I', S: 'i' })[ch] || ch;
    },
  };
}

// Monk Cross Staff (tall gilded cross on dark wood shaft).
export function crossStaffShape(x, y, light) {
  if (y < -22 || y > 26) return null;
  const a = Math.abs(x);
  if (y >= 17 && y <= 25.5 && a <= 1.2) return x * light < 0 ? 'y' : 'Y';
  if (y >= 20 && y <= 22.3 && a <= 4.6) return y > 21 ? 'y' : 'z';
  if (y >= 15.5 && y < 17 && a <= 1.8) return 'Y';
  if (a <= 1.05 && y < 16) return x < 0 ? 'r' : 'm';
  return null;
}

// Scholar Scroll / Staff (Classical gilded ferrule & parchment scroll).
export function scholarStaffShape(x, y, light) {
  if (y < -20 || y > 23) return null;
  const a = Math.abs(x);
  if (y >= 19.5 && y <= 23 && a <= 1.8) return x * light < 0 ? 'U' : 'Y';
  if (y >= 17.5 && y < 19.5 && a <= 1.35) return 'z';
  if (a <= 1.05 && y < 17.5) return x < 0 ? 'b' : 'm';
  return null;
}

// ---------------------------------------------------------------- Custom Draw Helpers

export function pixelLine([x, y], [X, Y]) {
  const steps = Math.max(1, Math.round(Math.max(Math.abs(X - x), Math.abs(Y - y))));
  return Array.from({ length: steps + 1 }, (_, i) => [
    Math.round(x + ((X - x) * i) / steps),
    Math.round(y + ((Y - y) * i) / steps),
  ]);
}

// Composite Recurve Bow: distinctive double-curved horn & wood limbs, steel-tipped arrows.
export function drawRecurveBow({ canvas, pose, item, dir, character }) {
  const STRING_SIDE = { S: 1, SW: 1, W: -1, NW: -1, N: -1 };
  const { sin, cos } = item.at;
  const grip = item.at.grip.map(Math.round);
  const drawn = item.hand === 'left' ? pose.plan.drawn : undefined;
  const hand = drawn === undefined ? null : pose.right.wrist.map(Math.round);
  let side = item.string ?? (item.hand === 'ground' ? Math.sign(-sin) || 1 : STRING_SIDE[dir]);
  if (pose.plan?.aiming) side = Math.sign(pose.right.shoulder[0] - grip[0]) || 1;
  const half = 12 - (drawn ?? 0) * 1.4;
  const brace = 5.5 + (drawn ?? 0) * 1.2;
  const cells = [];
  for (let y = -16; y <= 16; y++) for (let x = -16; x <= 16; x++) {
    const along = x * sin - y * cos;
    const across = (x * cos + y * sin) * side;
    if (Math.abs(along) > half + 0.5) continue;
    const t = Math.abs(along) / half;
    const curve = brace * Math.pow(t, 1.5) - (t > 0.72 ? 2.4 * Math.pow((t - 0.72) / 0.28, 1.6) : 0);
    const off = across - curve;
    if (off < -1.2 || off > 1.05) continue;
    const col = t < 0.2 ? 'k' : t > 0.78 ? 'y' : off < -0.1 ? 'v' : 'm';
    cells.push([grip[0] + x, grip[1] + y, col]);
  }
  const tipOff = brace - 2.4;
  const tip = (end) => [
    grip[0] + sin * half * end + cos * side * tipOff,
    grip[1] - cos * half * end + sin * side * tipOff,
  ];
  const over = ['torso', 'farArm', 'nearArm', 'leg', 'kilt', 'head'];
  canvas.paint('weapon', cells, { over });
  const str = hand ? [...pixelLine(tip(1), hand), ...pixelLine(hand, tip(-1))] : pixelLine(tip(1), tip(-1));
  const head = item.hand === 'ground' ? null : pose.skull;
  const inHead = ([x, y]) => head && y < head[1] - 1 && Math.abs(x - head[0]) < 7;
  const col = hand ? 'w' : 'o';
  const prevOutline = canvas.outline;
  canvas.outline = () => {
    prevOutline();
    for (const [x, y] of str) if (y <= 41 && !inHead([x, y])) canvas.burst(x, y, [col]);
  };
  if (hand) {
    const dx = grip[0] - hand[0], dy = grip[1] - hand[1];
    const len = Math.hypot(dx, dy) || 1;
    const ahead = [grip[0] + (dx / len) * 6, grip[1] + (dy / len) * 6];
    const shaft = pixelLine(hand, ahead).map(([x, y], i, arr) => [x, y, i < 2 ? 'T' : i > arr.length - 3 ? 'V' : 'b']);
    canvas.paint('arrow', shaft, { over });
  }
  void character;
}

// Heavy Medieval Steel-Tipped Warbow (used when archer equips wpn_steel_crossbow_warbow).
export function drawWarbow({ canvas, pose, item, dir, character }) {
  const STRING_SIDE = { S: 1, SW: 1, W: -1, NW: -1, N: -1 };
  const { sin, cos } = item.at;
  const grip = item.at.grip.map(Math.round);
  const drawn = item.hand === 'left' ? pose.plan.drawn : undefined;
  const hand = drawn === undefined ? null : pose.right.wrist.map(Math.round);
  let side = item.string ?? (item.hand === 'ground' ? Math.sign(-sin) || 1 : STRING_SIDE[dir]);
  if (pose.plan?.aiming) side = Math.sign(pose.right.shoulder[0] - grip[0]) || 1;
  const half = 14.0 - (drawn ?? 0) * 1.4;
  const brace = 6.0 + (drawn ?? 0) * 1.3;
  const cells = [];
  for (let y = -17; y <= 17; y++) for (let x = -17; x <= 17; x++) {
    const along = x * sin - y * cos;
    const across = (x * cos + y * sin) * side;
    if (Math.abs(along) > half + 0.5) continue;
    const t = Math.abs(along) / half;
    const off = across - brace * Math.pow(t, 1.75);
    if (off < -1.35 || off > 1.15) continue;
    const col = t < 0.18 ? 'y' : t > 0.84 ? 'V' : t > 0.72 ? 'N' : off < -0.15 ? 'r' : 'h';
    cells.push([grip[0] + x, grip[1] + y, col]);
  }
  const tip = (end) => [grip[0] + sin * half * end + cos * side * brace, grip[1] - cos * half * end + sin * side * brace];
  const over = ['torso', 'farArm', 'nearArm', 'leg', 'kilt', 'head'];
  canvas.paint('weapon', cells, { over });
  const str = hand ? [...pixelLine(tip(1), hand), ...pixelLine(hand, tip(-1))] : pixelLine(tip(1), tip(-1));
  const head = item.hand === 'ground' ? null : pose.skull;
  const inHead = ([x, y]) => head && y < head[1] - 1 && Math.abs(x - head[0]) < 7;
  const col = hand ? 'w' : 'o';
  const prevOutline = canvas.outline;
  canvas.outline = () => {
    prevOutline();
    for (const [x, y] of str) if (y <= 41 && !inHead([x, y])) canvas.burst(x, y, [col]);
  };
  if (hand) {
    const dx = grip[0] - hand[0], dy = grip[1] - hand[1];
    const len = Math.hypot(dx, dy) || 1;
    const ahead = [grip[0] + (dx / len) * 7, grip[1] + (dy / len) * 7];
    const shaft = pixelLine(hand, ahead).map(([x, y], i, arr) => [x, y, i < 2 ? 'T' : i > arr.length - 3 ? 'V' : 'b']);
    canvas.paint('arrow', shaft, { over });
  }
  void character;
}

// Steel-prod Crossbow: wooden stock pointing along aim, curved steel bow prod across front.
export function drawCrossbow({ canvas, pose, item }) {
  const { sin, cos, flip = 1 } = item.at;
  const grip = item.at.grip.map(Math.round);
  const cells = [];
  for (let y = -18; y <= 18; y++) for (let x = -18; x <= 18; x++) {
    const along = x * sin - y * cos;
    const across = (x * cos + y * sin) * flip;
    const a = Math.abs(across);
    // Wooden tiller stock
    if (along >= -6 && along <= 13 && a <= 1.4) {
      cells.push([grip[0] + x, grip[1] + y, along < -2 ? 'm' : across < 0 ? 'b' : 'r']);
      continue;
    }
    // Curved steel bow prod at the nose (along ~ 10..12)
    if (a >= 1.2 && a <= 9.5) {
      const targetAlong = 12.2 - a * a * 0.068;
      if (Math.abs(along - targetAlong) <= 1.2) {
        cells.push([grip[0] + x, grip[1] + y, along > targetAlong ? 'V' : a > 7 ? 'v' : 'N']);
        continue;
      }
    }
    // Loaded steel bolt when aiming/ready
    if (pose.plan?.loaded && along >= 2 && along <= 15 && a <= 0.6) {
      cells.push([grip[0] + x, grip[1] + y, along > 12 ? 'V' : along < 4 ? 'T' : 'N']);
    }
  }
  const over = ['torso', 'farArm', 'nearArm', 'leg', 'kilt'];
  canvas.paint('weapon', cells, { over });
  // Taut bowstring connecting the two curved steel prod tips (distinguishes crossbow from a pickaxe!)
  const tipL = [Math.round(grip[0] + sin * 6.1 - cos * flip * 9.5), Math.round(grip[1] - cos * 6.1 - sin * flip * 9.5)];
  const tipR = [Math.round(grip[0] + sin * 6.1 + cos * flip * 9.5), Math.round(grip[1] - cos * 6.1 + sin * flip * 9.5)];
  const pullBack = pose.plan?.loaded ? -1.5 : 4.5;
  const nut = [Math.round(grip[0] + sin * pullBack), Math.round(grip[1] - cos * pullBack)];
  const strCells = [...pixelLine(tipL, nut), ...pixelLine(nut, tipR)];
  const prevOutStr = canvas.outline;
  canvas.outline = () => {
    prevOutStr();
    for (const [sx, sy] of strCells) if (sy <= 41) canvas.burst(sx, sy, ['w']);
  };
  if (pose.plan?.firing) {
    const muzzle = [Math.round(grip[0] + sin * 15), Math.round(grip[1] - cos * 15)];
    const prevOutline = canvas.outline;
    canvas.outline = () => {
      prevOutline();
      canvas.burst(muzzle[0] - 2, muzzle[1] - 2, art(`
        .V.
        VUV
        .V.`));
    };
  }
}

// Smoothbore Handgonne: stout wooden tiller + dark iron barrel + brass band + match flash/smoke.
export function drawHandgonne({ canvas, pose, item }) {
  const { sin, cos, flip = 1 } = item.at;
  const grip = item.at.grip.map(Math.round);
  const cells = [];
  for (let y = -18; y <= 20; y++) for (let x = -18; x <= 20; x++) {
    const along = x * sin - y * cos;
    const across = (x * cos + y * sin) * flip;
    const a = Math.abs(across);
    // Wooden tiller stock
    if (along >= -8 && along <= 4 && a <= 1.55) {
      cells.push([grip[0] + x, grip[1] + y, across < 0 ? 'b' : 'm']);
      continue;
    }
    // Iron barrel with flared muzzle & brass reinforcing bands
    const barrelR = along > 14 ? 2.25 : 1.85;
    if (along >= 3.5 && along <= 17 && a <= barrelR) {
      if ((along > 5 && along < 6.6) || (along > 12 && along < 13.6)) {
        cells.push([grip[0] + x, grip[1] + y, across < 0 ? 'y' : 'z']);
      } else {
        cells.push([grip[0] + x, grip[1] + y, across < -0.7 ? 'N' : across > 0.7 ? 'Q' : 'i']);
      }
    }
  }
  const over = ['torso', 'farArm', 'nearArm', 'leg', 'kilt'];
  canvas.paint('weapon', cells, { over });

  const stage = pose.plan?.gun;
  if (!stage) return;
  const muzzle = [Math.round(grip[0] + sin * 18), Math.round(grip[1] - cos * 18)];
  const pan = [Math.round(grip[0] + sin * 5), Math.round(grip[1] - cos * 5)];
  const prevOutline = canvas.outline;
  canvas.outline = () => {
    prevOutline();
    if (stage === 'spark') {
      canvas.burst(pan[0] - 1, pan[1] - 3, art(`
        .O.
        OUO
        .O.`));
    } else if (stage === 'flash') {
      canvas.burst(muzzle[0] - 5, muzzle[1] - 5, art(`
        ...V..VV..
        ..VVUUVV..
        .VUUOOOVV.
        VUUUOOOnV.
        .OOOUOOnn.
        ..nOnnn...`));
      canvas.burst(muzzle[0] + Math.round(sin * 6) - 4, muzzle[1] - Math.round(cos * 6) - 5, art(`
        ..VVVV..
        .VVnnVV.
        VVnnVVn.
        .nnnnn..`));
    } else if (stage === 'smoke') {
      canvas.burst(muzzle[0] - 5, muzzle[1] - 7, art(`
        ..VVVn...
        .VVnnVV..
        nVVnnnVV.
        nnVVnnnn.
        .nnnnnn..`));
    } else if (stage === 'wisp') {
      canvas.burst(muzzle[0] - 2, muzzle[1] - 5, art(`
        .n.
        V.n
        .n.`));
    }
  };
}

// ---------------------------------------------------------------- Directional Helmets & Armor Art
// NO fixed bright red anywhere! All crests/plumes/tabards use team colour (T, t, u) or gold/brass (y, Y, z).
// NW and N ALWAYS show solid rounded backs with NO visor slits or face bars!

const helmDir = (front, back) => ({ S: front, SW: front, W: front, NW: back, N: back });

export const HELMETS = {
  // Roman Galea / Iron legionary helmet with TEAM-COLOUR crest (zero fixed red).
  galea: helmDir(
    art(`
      ...tTTuuT...
      ..ttTTTTuu..
      .IINNNNNvNI.
      INNNvvvNNNIi
      INNvvvNNNNIi
      QINNNNNNNNIQ
      .q..T..T..q.`),
    art(`
      ...tTTuuT...
      ..ttTTTTuu..
      .IINNNNNNNI.
      IINNNNNNNNIi
      IINNNNNNNNIi
      QIIINNNNIIQQ
      .q..II..q...`),
  ),
  // Tall transverse General's plume crest over gilded helm (zero fixed red).
  general_crest: helmDir(
    art(`
      .tTTTTTTuuU.
      ttTTTTTuuuuu
      .tTTyYYyTTu.
      ..zYYYYyyz..
      .INNNvvvNNI.
      INNNvvvNNNIi
      .z.yNNNy..z.`),
    art(`
      .uTTTTTTtt..
      uuuuTTTTTtt.
      .uTTyYYyTTt.
      ..zyyYYYYz..
      .IINNNNNNNI.
      IINNNNNNNNIi
      .z.INNNI..z.`),
  ),
  // Conical spangenhelm with nasal guard (archer/spearman/skirmisher).
  spangen: helmDir(
    art(`
      ....iNv.....
      ...iNNvI....
      ..iNNvvNI...
      .INNNNNvNI..
      INNNvvNNNNI.
      qI..Nv...Iq.`),
    art(`
      ....iNi.....
      ...iNNNI....
      ..iNNNNNI...
      .IINNNNNNI..
      IINNNNNNNNI.
      qIIINNNIIIq.`),
  ),
  // Steel kettle helm with broad brim (pikeman/crossbowman/hand_cannoneer/medieval upgrades).
  kettle: helmDir(
    art(`
      ...iNNNNi...
      ..iNNvvNNI..
      .iNNNvvNNNI.
      iNNNNvvNNNNI
      qIINNNNNNIIq
      .QQ..QQ..QQ.`),
    art(`
      ...iNNNNi...
      ..iNNNNNNI..
      .iNNNNNNNNI.
      iNNNNNNNNNNI
      qIIINNNNIIIq
      .QQ..QQ..QQ.`),
  ),
  // Open iron nasal/skullcap with team band (Medieval clubman).
  nasal_cap: helmDir(
    art(`
      ...iNNNNi...
      ..iNNvvNNI..
      .uTTTTTTTtt.
      iNNNNvvNNNNI
      qI..Nv...Iq.`),
    art(`
      ...iNNNNi...
      ..iNNNNNNI..
      .uTTTTTTTtt.
      IINNNNNNNNIi
      .qIIINNNIIq.`),
  ),
  // Visored DARK steel great helm (Medieval Champion) — smooth rounded back in NW/N!
  great_helm: helmDir(
    art(`
      ...uTTTTTT..
      ..uuTTTTtt..
      ..iIIINNI...
      .IINNvvNNI..
      IINNvNNNNIi.
      IqQqQqQqQIi.
      IINNNNNNIi..
      .zIyNNNyIz..`),
    art(`
      ...TTuuuu...
      ..ttTTTTuu..
      ..iIIIIIi...
      .IINNNNNNI..
      IINNNNNNNIi.
      IINNNNNNNIi.
      IIiIIIIIii..
      .zIIIIIiIz..`),
  ),
  // Tall-plumed gilded knight helm (Medieval General) — smooth rounded back in NW/N!
  knight_helm: helmDir(
    art(`
      ..uuTTTTyy..
      .uuuTTTTTyy.
      ..uuTTTTtt..
      ..iNNvvNNI..
      .INNNvvNNNI.
      INNvNNNNNNIi
      INqQqQqQqQIi
      INNNvvNNNIi.
      .zIyNNNyIz..`),
    art(`
      ..yyTTTTuu..
      .yyTTTTTuuu.
      ..ttTTTTuu..
      ..iNNNNNNI..
      .IINNNNNNNI.
      IINNNNNNNNIi
      IINNNNNNNNIi
      IIIiiNNiiIIi
      .zIINNNIiz..`),
  ),
  // Iron smith headband / skullcap.
  smith_band: helmDir(
    art(`
      ..uTTTTTTt..
      ..tTTuuTTt..`),
    art(`
      ..uTTTTTTt..
      ..tTTuuTTt..`),
  ),
  // Medieval master smith iron cap with team rim.
  smith_cap: helmDir(
    art(`
      ..iIIINNi...
      .iINNNvvNI..
      .uTTTTTTTtt.
      ..tTTuuTTt..`),
    art(`
      ..iIIIIii...
      .iIINNNNNI..
      .uTTTTTTTtt.
      ..tTTuuTTt..`),
  ),
  // Classical laurel / scholar headband.
  laurel: helmDir(
    art(`
      ..yKYyKYyK..
      ..uTTTTTTt..`),
    art(`
      ..yKYyKYyK..
      ..uTTTTTTt..`),
  ),
  // Monastic cowl collar / hood rim (Monk).
  monk_cowl: helmDir(
    art(`
      ..mmmrrrrm..
      .mrrbbbbrrm.
      mrbmmmmmbbrm`),
    art(`
      ..mmmrrrrm..
      .mrrbbbbrrm.
      mrbmmmmmbbrm`),
  ),
};

// Armour chest plates / vests — directional so back (NW/N) shows clean back armor/tabard!
export const ARMOR_CHEST = {
  // Riveted iron chainmail with bold team tabard strip front & back.
  mail: helmDir(
    art(`
      .INvTTTvNI.
      INnITTTINnI
      iNvITTTiNvI
      INnITTTINnI
      iNvITTTiNvI
      INnITTTINnI
      .IqqyyqqqI.`),
    art(`
      .INvTTTvNI.
      INnITTTINnI
      iNviTTTiNvI
      INnITTTINnI
      iNviTTTiNvI
      INnITTTINnI
      .IqqqqqqqI.`),
  ),
  // Articulated bright steel plate cuirass with brass trim & team tabard.
  plate: helmDir(
    art(`
      .vNvvNNvNv.
      vNNvTTTvvNI
      NNvNTTTvNNI
      iNvNtTtvNiI
      .NvNTTTvNI.
      iNNvNNNvNiI
      .zYyyYyyYz.`),
    art(`
      .vNvvNNvNv.
      vNNvTTTvvNI
      NNvNTTTvNNI
      iNvNTTTvNiI
      .NvNTTTvNI.
      iNNvNNNvNiI
      .zYyyYyyYz.`),
  ),
  // Dark gunmetal plate cuirass (Medieval Champion) with team surcoat center.
  dark_plate: helmDir(
    art(`
      .iIIvTTvIIi
      IiiITTTTiiI
      iIINTTTTNIi
      qIIitTTtIIq
      .IIITTTIII.
      qIIiIIIIiiq
      .zYyyYyyYz.`),
    art(`
      .iIIvTTvIIi
      IiiITTTTiiI
      iIIITTTTIIi
      qIIITTTTIIq
      .IIITTTIII.
      qIIiIIIIiiq
      .zYyyYyyYz.`),
  ),
  // Dark brown riveted leather brigandine (Medieval Clubman) with team sash/surcoat.
  brigandine: helmDir(
    art(`
      .kymTTTmyk.
      mrmkTTTkmmr
      kmmrTTTrkmk
      mrmkTTTkmmr
      kmryTTTykmk
      .kkYYyYYkk.
      .uTTTTTTTtt`),
    art(`
      .kymTTTmyk.
      mrmkTTTkmmr
      kmmrTTTrkmk
      mrmkTTTkmmr
      kmrmTTTmkmm
      .kkYYYYYkk.
      .uTTTTTTTtt`),
  ),
  // Iron & Classical legion wool tunic (TEAM COLOUR + brass trim, ZERO bright red!).
  legion: helmDir(
    art(`
      .uTTTTTTTt.
      uTTTTyyTTTt
      TTTtyTTytTT
      TTttTTTttTT
      uTTTTyyTTTt
      .kYyyyyYYk.
      .tTTttttTT.`),
    art(`
      .uTTTTTTTt.
      uTTTTyyTTTt
      TTTTTTTTTTt
      tTTTTTTTTTt
      uTTTTyyTTTt
      .kYyyyyYYk.
      .tTTttttTT.`),
  ),
  // Tailored regimental / medieval surcoat with prominent team colour.
  regimental: helmDir(
    art(`
      .uTTTHHTTTt
      uTTTTyyTTTt
      TTTTtyyTTTT
      tTTTtyyTTTt
      .kYYyyyyYk.
      .uTTTttTTTt`),
    art(`
      .uTTTTTTTt.
      uTTTTyyTTTt
      TTTTTTTTTTt
      tTTTTTTTTTt
      .kYYyyyyYk.
      .uTTTttTTTt`),
  ),
};
