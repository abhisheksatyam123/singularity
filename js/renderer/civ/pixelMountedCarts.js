// Era 2-4 carts, wagons and artillery crews built with the approved pilot method:
// approved Bronze ox & horse art, real people/ drivers & gunners at full foot-unit scale,
// high-contrast spinning spoked wheels, readable front/rear (N & S) views with vertical
// wheel profiles, guns with load/flash/smoke/recoil, fixed ground row 87 across ALL clips.
//
// Units: bullock_cart (Era 2), trade_cart (Era 3), supply_wagon (Era 3),
//        field_cannon (Era 4), bombard_cannon (Era 4).
import { art } from './people/art.js';
import { gaitState, seatOnRow } from './pixelMountedCore.js';
import {
  makeGrid, drawHorseLeg, drawVerticalWheelProfile, extractPeopleUpper,
  HORSE_HEAD_W, VIEW_NAMES, DEATH_T, PILOT_GROUND_ROW,
} from './pixelMountedPilot.js';

const GROUND = PILOT_GROUND_ROW;

// Exact approved ox pixel art from js/renderer/civ/pixelBronzeVehicles.js
const BRONZE_OX_W = art(`
  .....www...........w
  ......wwww.......wwH
  .......wHHwwwwwwwHG
  .......slllHGGGGgg
  .....sswwHHHHGggggmm
  ....llwwwwHHGmmkkmm
  ....lwewwHGGgskggk
  ...sssswwwHGGgggggg
  ..sssbrrHGGkkkggggg
  ..gkeggbGkkGGGGGGggg
  ..kkgggggkHHHHHGGGgg
  ....ggggHHHHHHHHGGgg
  .......kkgGGGHHHHGgk
  .........gggggGggkkk`);

const OX_LIGHT = { lit: 'w', mid: 'H', shade: 'G', deep: 'k' };
const OX_RED = { lit: 'l', mid: 'b', shade: 'r', deep: 'm' };
const HORSE_BAY = { lit: 'l', mid: 'b', shade: 'r', deep: 'm' };

function groundClampedGait(kind, pose, f) {
  const g = gaitState(kind, pose, f);
  if (pose === 'walk') {
    const minLift = Math.min(...g.legs.map((l) => l.lift));
    g.legs = g.legs.map((l) => ({ fwd: l.fwd, lift: l.lift - minLift }));
  }
  return g;
}

// High-contrast 8-spoke spinning wheel (matches pilot war_chariot craft!)
function drawSpokedWheel(pic, wx, wy, r, rimLit, rimMid, hubC, wAngle) {
  const { disc, line } = pic;
  disc(wx, wy, r + 1, r + 1, 'Q', 'I', 'Q');
  // flat tread contact patch so the tyre clearly sits on the ground row
  line(wx - 2, wy + r + 1, wx + 2, wy + r + 1, 'Q', 1);
  disc(wx, wy, r - 1, r - 1, rimMid, rimLit, 'I');
  disc(wx, wy, r - 3, r - 3, 'd', 'h', 'Q');
  for (let s = 0; s < 8; s++) {
    const a = wAngle + (s * Math.PI * 2) / 8;
    const col = s === 0 ? 'y' : s % 2 === 0 ? 'l' : 'b';
    line(wx, wy, wx + Math.cos(a) * (r - 2), wy + Math.sin(a) * (r - 2), col, s === 0 ? 2 : 1);
  }
  disc(wx + Math.cos(wAngle) * (r - 1.5), wy + Math.sin(wAngle) * (r - 1.5), 1.3, 1.3, 'y');
  disc(wx, wy, Math.max(2.2, r * 0.28), Math.max(2.2, r * 0.28), hubC, 'v', 'I');
  disc(wx, wy, 1.2, 1.2, 'y');
}

// Shared draft ox or horse front/rear (S / N) symmetric body with readable rump, head, horns/ears & collar!
function drawDraftFrontRear(pic, kind, cx, groundY, front, bob, drop, f, walk) {
  const { disc, bone, line, put } = pic;
  const ox = kind === 'ox';
  const pal = ox ? OX_LIGHT : HORSE_BAY;
  const hy = groundY - (ox ? 20 : 23) + bob + drop;
  const stride = walk ? (f % 4 < 2 ? 0 : -2) : 0;
  // Legs squarely grounded
  drawHorseLeg(pic, cx - 5, hy + 7, cx - 5, groundY + stride, front, true, pal);
  drawHorseLeg(pic, cx + 5, hy + 7, cx + 5, groundY - (walk && !stride ? 2 : 0), front, false, pal);
  // Broad rounded chest (S) or muscular rump (N)
  disc(cx, hy + 4, ox ? 10 : 8.5, ox ? 8 : 7.5, pal.mid, pal.lit, pal.shade);
  if (front) {
    // Team harness collar
    line(cx - 8, hy + 6, cx + 8, hy + 6, 'T', 2);
    line(cx - 7, hy + 5, cx + 7, hy + 5, 'y', 1);
    if (ox) {
      disc(cx, hy - 3, 6.5, 5.2, 'H', 'w', 'G');
      disc(cx, hy + 1, 4.0, 2.8, 's', 'l', 'b');
      // Curved pale horns wide & unmistakable!
      bone(cx - 5, hy - 6, cx - 11, hy - 10, 1.8, 1.0, 'V', 'w', 'H');
      bone(cx + 5, hy - 6, cx + 11, hy - 10, 1.8, 1.0, 'V', 'w', 'H');
      put(cx - 3, hy - 3, 'e'); put(cx + 3, hy - 3, 'e');
    } else {
      bone(cx, hy, cx, hy - 9, 4.8, 3.6, 'l', 'b', 'r');
      disc(cx, hy - 8, 4.6, 5.4, 'b', 'l', 'r');
      disc(cx, hy - 3, 3.0, 2.4, 'm', 'r', 'h');
      line(cx - 3, hy - 12, cx - 4, hy - 16, 'm', 2);
      line(cx + 3, hy - 12, cx + 4, hy - 16, 'b', 2);
      put(cx - 2, hy - 8, 'e'); put(cx + 2, hy - 8, 'e');
    }
  } else {
    // N rear view: rounded neck/ears/horns peeking ABOVE the cart bed!
    if (ox) {
      bone(cx - 6, hy - 12, cx - 12, hy - 16, 1.6, 1.0, 'V', 'w', 'H');
      bone(cx + 6, hy - 12, cx + 12, hy - 16, 1.6, 1.0, 'V', 'w', 'H');
    } else {
      line(cx - 3, hy - 13, cx - 4, hy - 17, 'm', 2);
      line(cx + 3, hy - 13, cx + 4, hy - 17, 'b', 2);
    }
    bone(cx, hy + 4, cx, groundY - 4, 1.8, 1.2, pal.shade, pal.deep, pal.deep);
  }
}

// ---------------------------------------------------------------- Bullock Cart, Trade Cart, Supply Wagon
function drawCart(typeId, pose, f, view) {
  const isTrade = typeId === 'trade_cart';
  const isSupply = typeId === 'supply_wagon';
  const W = 156, H = 96;
  const cx = 78, groundY = GROUND;
  const pic = makeGrid(W, H);
  const { line, disc, bone, stamp, poly, stampRot } = pic;
  const dir = VIEW_NAMES[view];
  const walk = pose === 'walk';
  const death = pose === 'death';
  const t = death ? DEATH_T[f] : 0;
  const bob = walk ? [0, -1, -2, -1, 0, -1, -2, -1][f] : 0;
  const wAngle = walk ? (f / 8) * Math.PI * 2 : 0;
  const drop = Math.round(t * 10);
  const wave = walk ? Math.round(Math.sin((f / 8) * Math.PI * 2) * 2) : (f % 2 ? 1 : -1);

  // Readable symmetric N & S views with wheel profiles & draft animal chest/rump!
  if (view === 0 || view === 4) {
    const front = view === 4;
    const bedY = groundY - 27 + bob + drop;
    if (!front) drawDraftFrontRear(pic, isTrade ? 'horse' : 'ox', cx, groundY, false, bob, drop, f, walk);
    for (const s of [-1, 1]) {
      drawVerticalWheelProfile(pic, cx + s * 17, groundY, 11, 'Q', isTrade ? 'y' : 'N', isTrade ? 'Y' : 'I', wAngle);
    }
    // Wagon box with bold team panel
    poly([[cx - 14, bedY], [cx + 14, bedY], [cx + 14, bedY + 14], [cx - 14, bedY + 14]], (x, y) => {
      if (y === bedY || y === bedY + 13 || Math.abs(x - cx) >= 13) return isSupply ? 'I' : 'h';
      if (Math.abs(x - cx) <= 9 && y >= bedY + 3 && y <= bedY + 10) return y === bedY + 3 || y === bedY + 10 ? 'y' : (x < cx ? 'u' : 'T');
      return 'm';
    });
    if (isTrade) {
      // Rounded cream canvas hoop canopy
      disc(cx, bedY - 5, 14, 10, 'w', 'V', 'H');
      poly([[cx - 14, bedY - 5], [cx + 14, bedY - 5], [cx + 14, bedY + 1], [cx - 14, bedY + 1]], 'w', 'H');
      line(cx - 11, bedY - 12, cx + 11, bedY - 12, 'H', 1);
      // Team stripe across canvas front/back
      line(cx - 4, bedY - 14, cx - 4, bedY, 'T', 3);
      line(cx + 1, bedY - 14, cx + 1, bedY, 'u', 2);
      // Merchant driver peeking inside front opening
      if (front && !death) {
        const u = extractPeopleUpper('villager', 'idle', f % 4, dir, '', 1, true);
        if (u) pic.stampRowsClip(Math.round(cx - u.waistScreenX), Math.round(bedY - 2 - u.beltRow), u.rows, u.maxRow);
      }
    } else if (isSupply) {
      // Stacked crates, rolled olive tent, sacks + tall waving team banner!
      poly([[cx - 12, bedY - 10], [cx + 2, bedY - 10], [cx + 2, bedY], [cx - 12, bedY]], 'r', 'h');
      disc(cx + 7, bedY - 6, 6, 5, 'E', 'K', 'h');
      disc(cx - 5, bedY - 13, 6, 4, 'w', 'V', 'H');
      const px = cx + 11;
      const topY = death ? bedY - 4 : bedY - 30;
      line(px, bedY, px, topY, 'm', 2);
      poly([[px - 5, topY + 2], [px + 5, topY + 2], [px + 5, topY + 10], [px - 5, topY + 10]], 'T', 'N');
      // Villager teamster seated at the front of the wagon
      const drv = extractPeopleUpper('villager', 'idle', f % 4, dir, '', 1, true);
      if (drv) {
        if (death) {
          const slice = drv.rows.slice(Math.max(0, drv.beltRow - 26), drv.maxRow);
          stampRot(cx - 8 + Math.round(t * 14), bedY + 8, slice, drv.waistScreenX, slice.length - 4, t * 1.45);
        } else {
          pic.stampRowsClip(Math.round(cx - 8 - drv.waistScreenX), Math.round(bedY - 2 - drv.beltRow), drv.rows, drv.maxRow);
        }
      }
    } else {
      // Iron-age bullock_cart cargo + team banner
      disc(cx - 6, bedY - 6, 7, 6, 's', 'l', 'b');
      disc(cx + 6, bedY - 5, 6, 5, 'w', 'V', 'H');
      poly([[cx - 3, bedY - 11], [cx + 6, bedY - 11], [cx + 6, bedY - 6], [cx - 3, bedY - 6]], 'N', 'I');
      const px = cx - 11;
      line(px, bedY, px, death ? bedY - 5 : bedY - 26, 'm', 2);
      poly([[px - 4, bedY - 24], [px + 4, bedY - 24], [px + 4, bedY - 16], [px - 4, bedY - 16]], 'T', 'y');
    }
    if (front) drawDraftFrontRear(pic, isTrade ? 'horse' : 'ox', cx, groundY, true, bob, drop, f, walk);
    return seatOnRow(pic.finish(), groundY);
  }

  // W / SW / NW profile views
  const animalX = cx - 22;
  const bedX = cx + 22;
  const bedY = groundY - 26 + bob + drop;
  const g = groundClampedGait(isTrade ? 'horse' : 'ox', pose, f);
  const oxPal = isSupply ? OX_RED : OX_LIGHT;

  // Draft animal (approved Bronze ox art OR hand-shaded draft horse!)
  const animalY = groundY - (isTrade ? 24 : 21) + bob + Math.round(t * 11);
  for (let i = 0; i < 4; i++) {
    const front = i < 2, far = i % 2 === 0;
    const leg = g.legs[i];
    const hipX = animalX + (front ? -8 : 10);
    const footX = hipX + Math.round(leg.fwd * (1 - t) + (front ? -6 : 6) * t);
    const footY = groundY - Math.round(leg.lift * (1 - t));
    drawHorseLeg(pic, hipX, animalY + 3, footX, footY, front, far, isTrade ? HORSE_BAY : oxPal);
  }
  if (isTrade) {
    disc(animalX, animalY, 16, 7.5, 'b', 'l', 'r');
    bone(animalX + 15, animalY - 2, animalX + 21, Math.min(groundY - 4, animalY + 11), 2.2, 1.4, 'm', 'h', 'h');
    bone(animalX - 13, animalY - 2, animalX - 21, animalY - 15 + Math.round(t * 12), 5.2, 3.6, 'l', 'b', 'r');
    stamp(animalX - 31, animalY - 19 + Math.round(t * 12), HORSE_HEAD_W);
    for (let k = 0; k < 4; k++) line(animalX - 10 + k, animalY - 5, animalX - 7 + k, animalY + 6, 'hTTu'[k], 1);
  } else {
    disc(animalX, animalY, 16, 8.5, oxPal.mid, oxPal.lit, oxPal.shade);
    bone(animalX + 15, animalY, animalX + 21, Math.min(groundY - 4, animalY + 11), 1.8, 1.2, oxPal.shade, oxPal.deep, oxPal.deep);
    const oxRemap = isSupply ? { w: 'l', H: 'b', G: 'r', g: 'm', k: 'h' } : null;
    stamp(animalX - 20, animalY - 10 + Math.round(t * 8), BRONZE_OX_W, oxRemap);
    for (let k = 0; k < 4; k++) line(animalX - 9 + k, animalY - 4, animalX - 6 + k, animalY + 8, 'hTTu'[k], 1);
  }

  // Twin solid timber draft shafts linking yoke to wagon bed
  line(animalX - 8, animalY + 2, bedX - 14, bedY + 10, 'h', 3);
  line(animalX - 8, animalY + 1, bedX - 14, bedY + 9, 's', 1);

  // Heavy cart bed with iron/gold straps & bold team panel
  poly([[bedX - 18, bedY], [bedX + 20, bedY], [bedX + 19, bedY + 14], [bedX - 17, bedY + 14]], (x, y) => {
    if (y === bedY || y === bedY + 13) return isSupply ? 'I' : 'h';
    if (Math.abs(x - (bedX - 16)) <= 1 || Math.abs(x - (bedX + 18)) <= 1) return isSupply ? 'N' : 'I';
    if (y >= bedY + 4 && y <= bedY + 10 && x >= bedX - 10 && x <= bedX + 12) {
      return y === bedY + 4 || y === bedY + 10 ? 'y' : (x < bedX ? 'u' : 'T');
    }
    return y < bedY + 6 ? 'r' : 'm';
  }, 'h');

  if (isTrade) {
    // Arched cream canvas tilt canopy with wooden hoop ribs & gold chest!
    disc(bedX - 14, bedY - 6, 6, 10, 'w', 'V', 'H');
    disc(bedX + 14, bedY - 6, 6, 10, 'H', 'w', 'G');
    poly([[bedX - 15, bedY - 15], [bedX + 15, bedY - 15], [bedX + 16, bedY], [bedX - 16, bedY]], (x, y) => {
      if ((x - bedX) % 7 === 0) return 'H';
      if (Math.abs(x - bedX) <= 3) return y < bedY - 6 ? 'u' : 'T';
      return y < bedY - 8 ? 'V' : 'w';
    }, 'H');
    // Real villager merchant seated forward holding reins!
    const u = extractPeopleUpper('villager', 'idle', f % 4, dir, '', 1, true);
    if (u) {
      const dx = Math.round(bedX - 14 - u.waistScreenX);
      const dy = Math.round(bedY - 2 - u.beltRow);
      if (death) {
        const slice = u.rows.slice(Math.max(0, u.beltRow - 26), u.maxRow);
        stampRot(bedX - 6 + Math.round(t * 14), bedY + 8, slice, u.waistScreenX, slice.length - 4, t * 1.45);
      } else {
        line(bedX - 17, bedY - 8, animalX - 24, animalY - 10, 'h', 1);
        pic.stampRowsClip(dx, dy, u.rows, u.maxRow);
      }
    }
    // Peeking gold-banded chest & merchant pennant
    disc(bedX + 20, bedY - 2, 4.2, 4.2, 'Y', 'y', 'z');
    const px = bedX + 14, py = death ? bedY - 6 : bedY - 29;
    line(px, bedY - 14, px, py, 'm', 2);
    poly([[px, py + 1], [px + 12, py + 3 + wave], [px, py + 7]], 'T', 'y');
  } else if (isSupply) {
    // Stacked crates, rolled olive tent, grain sacks, spare spears & tall waving team standard!
    poly([[bedX - 14, bedY - 11], [bedX + 1, bedY - 11], [bedX + 1, bedY], [bedX - 14, bedY]], 'r', 'I');
    disc(bedX + 10, bedY - 6, 7, 6, 'E', 'K', 'h');
    disc(bedX - 4, bedY - 14, 7, 5, 'w', 'V', 'H');
    disc(bedX + 12, bedY - 12, 5, 4, 'H', 'w', 'G');
    // Spare spears stacked diagonally (stay visible in death!)
    line(bedX - 10, bedY - 4, bedX + 14, bedY - (death ? 6 : 20), 'm', 2);
    line(bedX + 14, bedY - (death ? 6 : 20), bedX + 19, bedY - (death ? 6 : 23), 'V', 2);
    const px = bedX + 17;
    const pyTop = death ? bedY - 7 : bedY - 34;
    line(px, bedY, px, pyTop, 'm', 2);
    poly([[px, pyTop + 1], [px + 14, pyTop + 3 + wave], [px + 10, pyTop + 7 + wave], [px + 14, pyTop + 11 + wave], [px, pyTop + 11]], 'T', 'N');
    // Real villager teamster seated at the front of the wagon holding reins!
    const drv = extractPeopleUpper('villager', 'idle', f % 4, dir, '', 1, true);
    if (drv) {
      const dx = Math.round(bedX - 15 - drv.waistScreenX);
      const dy = Math.round(bedY - 2 - drv.beltRow);
      if (death) {
        const slice = drv.rows.slice(Math.max(0, drv.beltRow - 26), drv.maxRow);
        stampRot(bedX - 6 + Math.round(t * 14), bedY + 8, slice, drv.waistScreenX, slice.length - 4, t * 1.45);
      } else {
        line(bedX - 17, bedY - 8, animalX - 24, animalY - 10, 'h', 1);
        pic.stampRowsClip(dx, dy, drv.rows, drv.maxRow);
      }
    }
  } else {
    // Iron-age bullock_cart tall cargo + iron ingots + team pennant
    disc(bedX - 7, bedY - 6, 7.5, 7, 's', 'l', 'b');
    disc(bedX + 8, bedY - 6, 7, 6.5, 'w', 'V', 'H');
    disc(bedX, bedY - 12, 6, 5.5, 's', 'l', 'b');
    poly([[bedX - 10, bedY - 5], [bedX + 3, bedY - 5], [bedX + 3, bedY], [bedX - 10, bedY]], 'N', 'I');
    const px = bedX + 16;
    const pyTop = death ? bedY - 5 : bedY - 29;
    line(px, bedY, px, pyTop, 'm', 2);
    poly([[px, pyTop + 1], [px + 11, pyTop + 3 + wave], [px, pyTop + 8]], 'T', 'y');
  }

  // Spinning spoked wheels!
  const wR = 11;
  drawSpokedWheel(pic, bedX + 1, groundY - wR, wR, isTrade ? 'y' : 'v', isTrade ? 'Y' : 'N', isTrade ? 'Y' : 'I', wAngle);
  if (view === 3 || view === 1) {
    drawSpokedWheel(pic, bedX - 5, groundY - wR - 2, wR - 1, isTrade ? 'Y' : 'N', 'I', 'i', wAngle);
  }

  // Subtle isometric pitch matching approved Bronze vehicles, strictly anchored to GROUND!
  const slope = (2 - view) * 0.065;
  const out = pic.finish();
  if (Math.abs(slope) < 0.01) return seatOnRow(out, groundY);
  const pitched = Array.from({ length: H }, () => Array(W).fill('.'));
  for (let x = 1; x < W - 1; x++) {
    const lift = Math.max(0, Math.round(Math.abs(slope) * 28 - (x - cx) * slope));
    for (let y = 0; y < H; y++) {
      const dy = y - lift + 3;
      if (dy >= 0 && dy < H) pitched[dy][x] = out[y][x];
    }
  }
  return seatOnRow(pitched.map((r) => r.join('')), groundY);
}

// ---------------------------------------------------------------- Era 4 Field Cannon & Bombard Cannon (with real crew!)
// Stamp a full standing foot soldier (rig canvas figure ~42 px tall) with feet on groundY.
function stampSoldier(pic, kind, dir, clip, frame, footX, groundY, remap = null) {
  const u = extractPeopleUpper(kind, clip, frame, dir, '', 22, true);
  if (!u) return null;
  const ox = Math.round(footX - u.originX);
  const oy = Math.round(groundY - (u.maxRow - 2));
  pic.stampRowsClip(ox, oy, u.rows, u.maxRow, remap);
  const hand = (side) => [ox + u.originX + u.pose[side].wrist[0], oy + u.ch.size.originY + u.pose[side].wrist[1]];
  const head = [ox + u.originX + u.pose.skull[0], oy + u.ch.size.originY + u.pose.skull[1] - 4];
  return { u, ox, oy, hand, head };
}

// Fallen crewman: the whole rig slice tips over from the feet to lie on the ground.
function fallenSoldier(pic, kind, dir, x, groundY, t, angleSign, angleScale = 1.48) {
  const u = extractPeopleUpper(kind, 'hit', 0, dir, '', 22, true);
  if (!u) return;
  const slice = u.rows.slice(Math.max(0, u.beltRow - 28), u.maxRow);
  const ang = angleSign * t * angleScale;
  const py = groundY - Math.round(2 + 12 * Math.cos(ang));
  pic.stampRot(Math.round(x), py, slice, u.waistScreenX, slice.length - 12, ang);
}

// Team pennant on a pole.
function artFlag(pic, x, y, wave) {
  const { line, poly } = pic;
  line(x, y, x, y - 22, 'm', 2);
  line(x - 1, y, x - 1, y - 22, 's', 1);
  poly([[x + 1, y - 21], [x + 12, y - 19 + wave], [x + 9, y - 16 + wave], [x + 12, y - 13 + wave], [x + 1, y - 12]], 'T', 'y');
  line(x - 3, y - 16, x + 3, y - 16, 'u', 1);
}

function drawArtillery(typeId, pose, f, view) {
  const bombard = typeId === 'bombard_cannon';
  const W = 156, H = 96;
  const cx = 78, groundY = GROUND;
  const pic = makeGrid(W, H);
  const { line, disc, poly, addFx } = pic;
  const dir = VIEW_NAMES[view];
  const walk = pose === 'walk';
  const fire = pose === 'attack';
  const death = pose === 'death';
  const t = death ? DEATH_T[f] : 0;
  const wAngle = walk ? (f / 8) * Math.PI * 2 : 0;
  const recoil = fire && f === 3 ? 6 : fire && f === 4 ? 4 : fire && f === 5 ? 1 : 0;
  const crewKind = bombard ? 'grenadier' : 'musketeer';
  const wave = walk ? Math.round(Math.sin((f / 8) * Math.PI * 2) * 2) : (f % 2 ? 1 : -1);

  // Crew pose helpers
  const crewClip = (role) => {
    if (death) return 'hit';
    if (fire) {
      if (role === 'loader') return f <= 2 ? 'walk' : 'idle';
      return f === 3 ? 'attack' : 'idle';
    }
    return walk ? 'walk' : 'idle';
  };
  const crewFrame = (role) => {
    if (death) return 0;
    if (fire) {
      if (role === 'loader') return f <= 2 ? f : 0;
      return f === 3 ? 3 : (f <= 2 ? f : f - 3);
    }
    return walk ? f : f % 4;
  };

  if (view === 0 || view === 4) {
    // ------------------------------ Front (S) and rear (N) views
    const front = view === 4;
    const drop = Math.round(t * 6);
    const cy = groundY - (bombard ? 13 : 16) + drop;
    const wheelX = bombard ? 16 : 14;
    const wheelR = bombard ? 10 : 12;

    // Vertical wheels flanking the carriage
    for (const s of [-1, 1]) {
      drawVerticalWheelProfile(pic, cx + s * wheelX, groundY, wheelR, 'Q', 'N', 'I', wAngle);
      // Short iron hub cap
      disc(cx + s * (wheelX + 2), groundY - wheelR, 2.0, 2.0, 'I', 'N', 'Q');
    }
    if (death) {
      // One wheel works loose and lies flat beside the wreck
      const fx = cx - wheelX - 14 - Math.round(t * 4);
      disc(fx, groundY - 3, 9, 3.2, 'Q', 'I', 'Q');
      disc(fx, groundY - 3, 2.4, 1.4, 'y', 'U', 'z');
      line(fx - 7, groundY - 3, fx + 7, groundY - 3, 'N', 1);
    }
    // Carriage axle & bold team panel
    poly([[cx - 13, cy - 3], [cx + 13, cy - 3], [cx + 13, cy + 7], [cx - 13, cy + 7]], (x, y) => {
      if (y === cy - 3 || y === cy + 6) return 'I';
      if (Math.abs(x - cx) <= 10) return y === cy - 2 ? 'u' : y === cy + 5 ? 't' : 'T';
      return 'm';
    });
    // Cannon barrel face (dark bore in S, brass cascabel in N)
    const br = bombard ? 8 : 5;
    disc(cx, cy - 5, br, br, bombard ? 'I' : 'Y', bombard ? 'N' : 'y', bombard ? 'Q' : 'z');
    if (front) {
      disc(cx, cy - 5, br - 2, br - 2, 'Q', 'q', 'Q');
      if (death) {
        // barrel rests on the ground after the carriage gives way
        disc(cx, cy - 1, br, br - 1, bombard ? 'I' : 'Y', bombard ? 'N' : 'y', bombard ? 'Q' : 'z');
      }
    } else {
      disc(cx, cy - 5, 3, 3, 'y', 'U', 'z');
    }
    // Team flag on a pole rising above the carriage (clear team colour in N and S)
    if (!death) {
      artFlag(pic, cx + 2, cy - 6, wave);
    } else {
      // fallen standard lying beside the wreck
      line(cx + 12, groundY - 2, cx + 34, groundY - 2, 'm', 2);
      poly([[cx + 30, groundY - 2], [cx + 40, groundY - 4], [cx + 38, groundY - 2], [cx + 40, groundY], [cx + 30, groundY]], 'T', 'y');
    }

    // Crew: loader on the left, gunner on the right, both outside the wheels
    const foot = groundY;
    if (death) {
      fallenSoldier(pic, crewKind, dir, cx - 34 - Math.round(t * 4), groundY, t, -1);
      fallenSoldier(pic, crewKind, dir, cx + 36 + Math.round(t * 4), groundY, t, 1);
      // dropped tools on the ground
      line(cx - 40, groundY - 2, cx - 26, groundY - 2, 'm', 2);
      line(cx + 30, groundY - 2, cx + 42, groundY - 2, 'm', 2);
    } else {
      const loadX = cx - 34 - (fire && f <= 2 ? 2 : 0) + (fire && f >= 3 ? 2 : 0);
      const gunX = cx + 34 + (fire && f >= 3 ? 2 : 0);
      const ld = stampSoldier(pic, crewKind, dir, crewClip('loader'), crewFrame('loader'), loadX, foot);
      const gn = stampSoldier(pic, crewKind, dir, crewClip('gunner'), crewFrame('gunner'), gunX, foot);
      // Loader's rammer
      if (ld) {
        const [hx, hy] = ld.hand('right');
        if (fire && f <= 2) {
          if (front) {
            // pushing the rammer into the bore facing the viewer
            const tipY = cy + 2 + f * 2;
            line(hx, hy, cx - 2, tipY, 'm', 2);
            line(hx, hy - 1, cx - 2, tipY - 1, 's', 1);
            disc(cx - 2, tipY + 2, 3, 2, 'N', 'V', 'I');
          } else {
            line(hx, hy, cx - 4, cy - 12 - f, 'm', 2);
            disc(cx - 4, cy - 13 - f, 2.4, 2.0, 'N', 'V', 'I');
          }
        } else {
          const gx = ld.ox + ld.u.originX + (ld.u.pose.right.wrist[0] < 0 ? 6 : 10);
          line(hx, hy, gx, foot - 2, 'm', 2);
          disc(gx, foot - 2, 2.4, 2.0, 'N', 'V', 'I');
        }
      }
      // Gunner's linstock
      if (gn) {
        const [hx, hy] = gn.hand('right');
        if (fire && f === 3) {
          line(hx, hy, cx + 6, cy - 6, 'm', 2);
          addFx((fx) => {
            fx.put(cx + 6, cy - 7, 'V'); fx.put(cx + 5, cy - 8, 'U'); fx.put(cx + 7, cy - 7, 'O');
            fx.put(cx + 4, cy - 9, 'U'); fx.put(cx + 8, cy - 6, 'O');
          });
        } else {
          line(hx, hy, hx - 3, hy - 17, 'm', 2);
          addFx((fx) => { fx.put(hx - 3, hy - 18, f % 2 ? 'O' : 'U'); fx.put(hx - 4, hy - 19, 'f'); });
        }
      }
      // muzzle flash (f3) & smoke (f4-5)
      if (fire && f === 3) {
        const r = bombard ? 9 : 6;
        addFx((fx) => {
          for (let j = -r; j <= r; j++) for (let i = -r * 2; i <= 2; i++) {
            const d = (i / (r * 1.9)) ** 2 + (j / r) ** 2;
            if (d <= 1.0) fx.put(cx + i, cy - 4 + j, d < 0.25 ? 'V' : d < 0.55 ? 'U' : d < 0.8 ? 'O' : 'f');
          }
          if (front) {
            fx.line(cx - r * 2, cy - 4, cx - r * 2 - 7, cy - 4, 'N', 2);
            fx.line(cx - r, cy - 2, cx - r - 5, cy - 7, 'O');
            fx.line(cx + r, cy - 2, cx + r + 5, cy - 7, 'O');
          } else {
            fx.line(cx - r - 2, cy - 3, cx - r - 12, cy - 3, 'U');
            fx.line(cx + r + 2, cy - 3, cx + r + 12, cy - 3, 'U');
            fx.line(cx - r, cy - 1, cx - r - 9, cy + 2, 'O');
            fx.line(cx + r, cy - 1, cx + r + 9, cy + 2, 'O');
          }
        });
      } else if (fire && (f === 4 || f === 5)) {
        const r = bombard ? (f === 4 ? 10 : 7) : (f === 4 ? 7 : 5);
        const sx = cx;
        const sy = cy - 9 - (f - 4) * 5;
        addFx((fx) => {
          for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
            if (i * i + j * j <= r * r) fx.put(sx + i, sy + j, j < -1 ? 'V' : (i + j) % 2 === 0 ? 'n' : 'N');
          }
          // wisps still touching the muzzle
          fx.put(cx - 3, cy - 5, 'n'); fx.put(cx + 3, cy - 6, 'N');
        });
      }
    }
    return seatOnRow(pic.finish(), groundY);
  }

  // ------------------------------ Profile / 3-4 views (W, SW, NW): barrel aims LEFT (-x)
  const gunX = cx - 4 + recoil;
  const gunY = groundY - (bombard ? 16 : 20) + Math.round(t * 7);
  const trailX = gunX + (bombard ? 24 : 30);
  const muzzleX = gunX - (bombard ? 28 : 30);
  const muzzleY = gunY - (bombard ? 1 : 2);
  const dropMuzzle = death ? Math.round(t * (bombard ? 13 : 17)) : 0;

  // Loader stands left of the muzzle; gunner behind the breech.
  const loaderX = gunX - 50 - (fire && f <= 2 ? 2 : 0) + (fire && f >= 3 ? 3 : 0);
  const gunnerX = gunX + (bombard ? 36 : 40) + (walk ? 2 : 0);

  // Loader body first (so the gun and rammer overlap him while loading)
  if (!death) stampSoldier(pic, crewKind, dir, crewClip('loader'), crewFrame('loader'), loaderX, groundY + 1);

  // Carriage / sled
  if (bombard) {
    poly([[gunX - 18, gunY + 4], [gunX + 20, gunY + 4], [gunX + 22, gunY + 12], [gunX - 16, gunY + 12]], (x, y) => {
      if (y === gunY + 4 || y === gunY + 11) return 'I';
      if (x >= gunX - 6 && x <= gunX + 8 && y >= gunY + 6 && y <= gunY + 10) return y === gunY + 6 ? 'u' : 'T';
      return 'm';
    }, 'h');
    disc(gunX + 18, groundY - 3, 2.5, 2.5, 'G', 'H', 'I');
    disc(gunX + 23, groundY - 3, 2.5, 2.5, 'G', 'H', 'I');
    disc(gunX + 20, groundY - 6, 2.4, 2.4, 'H', 'w', 'G');
  } else {
    line(gunX - 2, gunY + 2, trailX, groundY - (death ? 4 : 2), 'm', 6);
    line(gunX - 2, gunY + 1, trailX, groundY - (death ? 5 : 3), 'b', 2);
    // Bold team painted plaque on the trail
    poly([[gunX + 6, gunY + 4], [gunX + 19, gunY + 9], [gunX + 18, gunY + 14], [gunX + 5, gunY + 9]], 'T', 'y');
    if (!death) line(trailX - 2, groundY - 4, trailX + 2, groundY, 'N', 3);
    else {
      // broken trail spade lying on the ground
      line(trailX + 1, groundY - 2, trailX + 9, groundY - 4, 'N', 2);
    }
  }

  // Barrel (keeps its full length; on death the muzzle pitches down onto the ground)
  if (bombard) {
    poly([
      [gunX - 26, gunY - 8 + dropMuzzle], [gunX + 12, gunY - 10 + Math.round(dropMuzzle * 0.15)],
      [gunX + 12, gunY + 5 + Math.round(dropMuzzle * 0.15)], [gunX - 26, gunY + 6 + dropMuzzle],
    ], (x, y) => {
      if (Math.abs(x - (gunX - 18)) <= 1 || Math.abs(x - (gunX - 6)) <= 1 || Math.abs(x - (gunX + 6)) <= 1) return 'y';
      return y < gunY - 3 + dropMuzzle * 0.4 ? 'N' : y > gunY + 2 + dropMuzzle * 0.4 ? 'Q' : 'I';
    }, 'Q');
    disc(gunX - 26, gunY - 1 + dropMuzzle, 2.5, 7.0, 'Q', 'I', 'q');
    disc(gunX + 14, gunY - 2 + Math.round(dropMuzzle * 0.15), 3.0, 4.0, 'Y', 'y', 'z');
  } else {
    poly([
      [gunX - 28, gunY - 5 + dropMuzzle], [gunX + 12, gunY - 7 + Math.round(dropMuzzle * 0.12)],
      [gunX + 12, gunY + 2 + Math.round(dropMuzzle * 0.12)], [gunX - 28, gunY + 1 + dropMuzzle],
    ], (x, y) => {
      if (Math.abs(x - (gunX - 18)) <= 1 || Math.abs(x - (gunX - 2)) <= 1) return 'U';
      return y < gunY - 3 + dropMuzzle * 0.4 ? 'y' : y > gunY + dropMuzzle * 0.4 ? 'z' : 'Y';
    }, 'h');
    disc(gunX - 28, gunY - 2 + dropMuzzle, 2.0, 3.5, 'Q', 'z', 'Q');
    disc(gunX + 14, gunY - 2 + Math.round(dropMuzzle * 0.12), 2.5, 2.8, 'y', 'U', 'z');
  }

  // Wheels (squarely on the ground; spin while walking)
  if (bombard) {
    drawSpokedWheel(pic, gunX - 11, groundY - 7, 7, 'v', 'N', 'I', wAngle);
    drawSpokedWheel(pic, gunX + 11, groundY - 7, 7, 'v', 'N', 'I', wAngle);
    if (death) {
      // loose wheel rolls off and lies flat behind the sled
      disc(gunX + 30, groundY - 3, 6.5, 2.8, 'Q', 'N', 'I');
      disc(gunX + 30, groundY - 3, 2.2, 1.4, 'y', 'U', 'z');
    }
  } else {
    drawSpokedWheel(pic, gunX - 1, groundY - 12, 12, 'v', 'N', 'I', wAngle);
    if (view === 3 || view === 1) drawSpokedWheel(pic, gunX - 8, groundY - 12, 11, 'N', 'I', 'i', wAngle);
    if (death) {
      // sprung far wheel lying flat beside the carriage
      disc(gunX + 22, groundY - 3, 9, 3.2, 'Q', 'I', 'Q');
      disc(gunX + 22, groundY - 3, 2.4, 1.4, 'y', 'U', 'z');
      line(gunX + 14, groundY - 3, gunX + 30, groundY - 3, 'N', 1);
    }
  }

  // Team standard: upright on the carriage, or fallen flat beside the wreck
  if (!death) {
    artFlag(pic, gunX + (bombard ? 16 : 18), gunY - 2, wave);
  } else {
    line(gunX + 26, groundY - 2, gunX + 48, groundY - 2, 'm', 2);
    poly([[gunX + 42, groundY - 2], [gunX + 52, groundY - 4], [gunX + 50, groundY - 2], [gunX + 52, groundY], [gunX + 42, groundY]], 'T', 'y');
  }

  // Death: crew falls clear of the wreck
  if (death) {
    fallenSoldier(pic, crewKind, dir, gunX - 42 - Math.round(t * 4), groundY, t, -1);
    fallenSoldier(pic, crewKind, dir, gunX + 46 + Math.round(t * 6), groundY, t, 1);
    // dropped rammer and linstock
    line(gunX + 18, groundY - 2, gunX + 38, groundY - 3, 'm', 2);
    return seatOnRow(pic.finish(), groundY);
  }

  // Gunner behind the breech
  const gn = stampSoldier(pic, crewKind, dir, crewClip('gunner'), crewFrame('gunner'), gunnerX, groundY + 1);

  // Loader's rammer (into the muzzle while loading, upright at rest)
  if (fire && f <= 2) {
    const u = extractPeopleUpper(crewKind, crewClip('loader'), crewFrame('loader'), dir, '', 22, true);
    let hx = loaderX - 6, hy = groundY - 22;
    if (u) {
      const oy = Math.round(groundY + 1 - (u.maxRow - 2));
      hx = Math.round(loaderX - u.originX) + u.originX + u.pose.right.wrist[0];
      hy = oy + u.ch.size.originY + u.pose.right.wrist[1];
    }
    const tipX = muzzleX - (10 - f * 6);
    line(hx, hy, tipX, muzzleY + 1, 'm', 2);
    line(hx, hy - 1, tipX, muzzleY, 's', 1);
    disc(tipX + 1, muzzleY + 1, 2.2, 3.0, 'N', 'V', 'I');
  } else {
    const u = extractPeopleUpper(crewKind, crewClip('loader'), crewFrame('loader'), dir, '', 22, true);
    if (u) {
      const oy = Math.round(groundY + 1 - (u.maxRow - 2));
      const hx = Math.round(loaderX - u.originX) + u.originX + u.pose.right.wrist[0];
      const hy = oy + u.ch.size.originY + u.pose.right.wrist[1];
      line(hx, hy, hx + 4, groundY - 2, 'm', 2);
      disc(hx + 4, groundY - 2, 2.4, 2.0, 'N', 'V', 'I');
    }
  }

  // Gunner's linstock with burning match (touches the breech on the firing frame)
  if (gn) {
    const [hx, hy] = gn.hand('right');
    if (fire && f === 3) {
      line(hx, hy, gunX + 10, gunY - 8, 'm', 2);
      addFx((fx) => {
        fx.put(gunX + 10, gunY - 9, 'V'); fx.put(gunX + 9, gunY - 10, 'U'); fx.put(gunX + 11, gunY - 9, 'O');
        fx.put(gunX + 8, gunY - 11, 'f'); fx.put(gunX + 7, gunY - 10, 'O');
      });
    } else {
      line(hx, hy, hx - 2, hy - 16, 'm', 2);
      addFx((fx) => { fx.put(hx - 2, hy - 17, f % 2 ? 'O' : 'U'); fx.put(hx - 3, hy - 18, 'f'); });
    }
  }

  // Muzzle flash (contact frame 3) & billowing smoke (frames 4-5)
  if (fire && f === 3) {
    const r = bombard ? 9 : 6;
    addFx((fx) => {
      for (let j = -r; j <= r; j++) for (let i = -r * 2; i <= 1; i++) {
        const d = (i / (r * 1.9)) ** 2 + (j / r) ** 2;
        if (d <= 1.0) fx.put(muzzleX + i, muzzleY + j, d < 0.25 ? 'V' : d < 0.55 ? 'U' : d < 0.8 ? 'O' : 'f');
      }
      // Flying cannonball streak
      fx.line(muzzleX - r * 2, muzzleY, muzzleX - r * 3 - 6, muzzleY, 'N', 2);
      fx.put(muzzleX - r * 3 - 7, muzzleY, 'V');
    });
  } else if (fire && (f === 4 || f === 5)) {
    const r = bombard ? (f === 4 ? 10 : 7) : (f === 4 ? 7 : 5);
    const sx = muzzleX - (f === 4 ? 4 : 8);
    const sy = muzzleY - (f === 4 ? 4 : 9);
    addFx((fx) => {
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        if (i * i + j * j <= r * r) fx.put(sx + i, sy + j, j < -2 ? 'V' : (i + j) % 2 === 0 ? 'n' : 'N');
      }
      // smoke still touches the muzzle
      fx.put(muzzleX - 1, muzzleY, 'n'); fx.put(muzzleX, muzzleY - 1, 'N');
    });
  }

  return seatOnRow(pic.finish(), groundY);
}

// ---------------------------------------------------------------- Public Dispatcher
export const CART_TYPES = Object.freeze([
  'bullock_cart', 'trade_cart', 'supply_wagon', 'field_cannon', 'bombard_cannon',
]);
export const isCartType = (typeId) => CART_TYPES.includes(typeId);

export function drawCartOrArtillery(typeId, pose, f, view) {
  if (typeId === 'field_cannon' || typeId === 'bombard_cannon') {
    return drawArtillery(typeId, pose, f, view);
  }
  return drawCart(typeId, pose, f, view);
}
