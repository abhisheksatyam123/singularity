// Ceramic shoulder shells over a black iron skeleton. Individual feet follow
// alternate lift arcs. The right arm carries the cannon: on attack it lifts to
// the shoulder and fires a visible beam from every side. On destruction the
// whole machine topples as one piece, parts kept in proportion, and the
// reactor burns.
import { rig, spin, stampSpun } from './pixelMachinesCore.js';
const shell = [
  '....vvHHHHHHH...',
  '..vVVvHHHHHHHGI.',
  '.vVvHHHHHHHHGGGI',
  '.vHHHHHHHGHHGGGI',
  'HGGGGGGGGGGGGGII',
  'uuuuuuuuuuuuuTTt',
  'uTTTTTTTTTTTTTTt',
  'uTTTTwwwTTTTTTTt',
  'uTTTTTwTTTTTTTTt',
  'TTTTTTTTTTTTTTtt',
  'tttttttttttttttd',
  'GHHHHGGGGGGGIIIS',
  '.GGSIGGGGGGISISd',
  '.IIIIIISSSSSSSd.',
  '..SSSSSSSSSSdd..',
].join('/');
const joint = '.HHHHHHI./HGGGGGGIS/GISSSSSIS/GIdGGdSIS/GIdGHdSIS/IIddddSIS/ISSSSSSSd/.SSSSSSd.';
// The machine tips further each frame, pivoting on its feet; the top goes right.
const DEATH_ANGLE = [0.05, 0.17, 0.36, 0.62, 0.95, 1.25];

function drawMech(p) {
  const { line, oval, stamp, dot, walk, shot, f, view, dx, dy } = p;
  const step = walk ? Math.PI * f / 4 : 0;
  const y = -36 - (walk ? Math.round(2 * Math.cos(step * 2)) : f === 2 ? 1 : 0);
  const x = -(shot === 3 ? dx * 3 : 0);
  function piston(u, v, a, b, r) {
    for (let i = -r; i <= r; i++) line(u + i, v, a + i, b, i === -r ? 'd' : i === 1 - r ? 'H' : i < 0 ? 'G' : i < r - 1 ? 'I' : 'S', 3);
  }
  for (const side of [-1, 1]) {
    const swing = side * Math.sin(step), stride = walk ? side * Math.cos(step) * 12 : 0;
    const hip = x + side * (dx === -1 ? 4 : 8);
    const foot = Math.round(side * (dx === -1 ? 6 : 12) + dx * stride);
    const ground = Math.round(Math.min(0, swing * 9));
    const knee = Math.round((hip + foot) / 2 + dx * 6);
    const h = Math.round((ground + y) / 2 - 3 - Math.abs(swing * 2));
    piston(hip, y, knee, h, 6); piston(knee, h, foot, ground - 5, 5);
    stamp(foot - 5, ground - 13, 'vHHHHHHHGI/HGGGGGGGII/GIIIIIISIS/GTuuTTTTtt/GTTTTTTTtt/Ittttttttt/IIIIIIIIIS/SSSSSSSSSd');
    stamp(knee - 5, h - 3, joint);
    const toe = foot + 3 * dx;
    oval(toe, ground - 3, 9, 3, 'd'); oval(toe, ground - 4, 8, 2, 'G');
    line(toe - 7, ground - 5, toe, ground - 5, 'H'); line(toe - 7, ground, toe + 7, ground, 'd');
    for (let j = -5; j <= 6; j += 4) dot(toe + j, ground - 2, 'S');
  }
  const chest = y - 17;
  function arm(side) {
    const u = Math.round(x + side * (dx === -1 ? 7 : 19));
    const v = chest - 5 + Math.round(side * Math.sin(step) * 2);
    if (side > 0 && shot) {
      // Attack: the cannon arm lifts to shoulder height and points along the facing.
      const rec = shot === 3 ? 7 : shot === 4 ? 4 : 0;
      let ex, ey, tx, ty;
      if (dx) { ex = Math.round(u + dx * 4); ey = Math.round(v - 8); tx = Math.round(ex + dx * (30 - rec)); ty = Math.round(ey + 2 + dy * 12); }
      else if (view === 4) { ex = Math.round(u + 3); ey = Math.round(v - 9); tx = Math.round(u + 2); ty = Math.round(v + 6 - rec * 2); }
      else { ex = Math.round(u - 1); ey = Math.round(v - 9); tx = Math.round(u - 2); ty = Math.round(v - 18 - rec * .5); }
      piston(u, v, ex, ey, 5); stamp(ex - 4, ey - 3, joint);
      const len = Math.max(8, Math.round(Math.hypot(tx - ex, ty - ey)));
      const drawCannon = () => {
        for (let i = 0; i <= len; i++) {
          const a = ex + (tx - ex) * i / len, b = ey + (ty - ey) * i / len;
          const r = i < 9 ? 6 : i > len - 4 ? 5 : 4;
          oval(a, b, r, r, 'd'); oval(a, b - 1, r - 1, r - 1, i % 7 < 2 ? 'G' : 'I');
          dot(a, b - r, 'H'); dot(a, b, shot === 2 ? 'V' : 'u');
        }
        if (!dx) { oval(tx, ty, 4, 4, 'S'); oval(tx, ty, 3, 3, 'M'); oval(tx, ty, 2, 2, shot >= 2 ? 'u' : 'I'); dot(tx, ty, shot >= 2 ? 'V' : 'I'); }
        if (shot === 3) {
          // slim beam: 1 px 'u' halo each side, 'V' core, burning tip
          const d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, L = 22;
          for (let i = 2; i <= L; i++) {
            const a = tx + ux * i, b = ty + uy * i;
            dot(a, b, 'V'); dot(a - uy, b + ux, i > L - 4 ? 'V' : 'u'); dot(a + uy, b - ux, i > L - 4 ? 'V' : 'u');
          }
          oval(tx + ux * L, ty + uy * L, 2, 2, 'Y'); dot(tx + ux * L, ty + uy * L, 'V');
          p.flash(tx, ty, true, 0.7);
        } else if (shot === 2 || shot === 4) {
          p.flash(tx, ty, true, shot === 4 ? 0.9 : 0.55);
        }
      };
      if (dy < 0) drawCannon();
      stamp(u - 8, v - 8, shell);
      if (dy >= 0) drawCannon();
      return;
    }
    const elbow = u + side * 2;
    const tip = Math.round(elbow + dx * (25 + side * Math.sin(step) * 3));
    const h = Math.round(Math.min(-7, v + 15 + dy * 18 - (shot ? 4 : 0)));
    piston(u, v, elbow, v + 14, 5); stamp(elbow - 4, v + 10, joint);
    const cannon = () => {
      for (let i = 0; i <= 24; i++) {
        const a = elbow + (tip - elbow) * i / 24, b = v + 14 + (h - v - 14) * i / 24;
        const r = i < 11 ? 6 : i > 20 ? 5 : 4;
        oval(a, b, r, r, 'd'); oval(a, b - 1, r - 1, r - 1, i % 7 < 2 ? 'G' : 'I');
        dot(a, b - r, 'H'); dot(a, b, shot === 2 ? 'V' : 'u');
      }
      if (dy >= 0) {
        oval(tip, h, 4, 4, 'S'); oval(tip, h, 3, 3, 'M'); oval(tip, h, 2, 2, 'u'); dot(tip, h, 'V');
      }
    };
    if (dy < 0) cannon();
    stamp(u - 8, v - 8, shell);
    if (dy >= 0) cannon();
  }
  arm(-1);
  oval(x, y, 13, 6, 'd'); oval(x, y - 1, 12, 4, 'I');
  stamp(x - 6, y - 3, 'HHHHHHHHHHHH/SddSddSddSdd/ISSSISSSISSS/SSSSSSSSSSSS');
  for (let j = -10; j <= 11; j++) {
    const r = 16 - Math.max(0, Math.floor((j + 2) / 2)) - (dx === -1 ? 3 : 0);
    line(x - r, chest + j, x + r, chest + j, j < -6 ? 'H' : j > 7 ? 'S' : 'G');
    line(x + r - 5, chest + j, x + r, chest + j, 'I');
    if (j % 5 === 2) line(x - r, chest + j, x + r, chest + j, 'S');
  }
  const core = Math.round(x + dx * 8);
  if (view > 1) {
    oval(core, chest, 9, 9, 'd'); oval(core, chest - 1, 8, 8, 'I'); oval(core, chest, 7, 7, 'M');
    oval(core, chest, 6, 6, 'T'); oval(core, chest, 4, 4, 'u'); oval(core, chest, f === 2 ? 4 : 2, 3, 'V');
    for (const s of [-1, 1]) dot(core + s * 8, chest, 'Y');
  } else for (const s of [-1, 1]) {
    stamp(x + 6 * s - 4, chest - 8, 'vHHHHHHHG/HGGGGGGGI/GIIIIIIIS/IdddddddS/IGGGGGGIS/IdddddddS/IGGGGGGIS/IdddddddS/IGGGGGGIS/IdddddddS/ITTTTTTTS/ItttttttS/ISSSSSSSS');
  }
  const head = Math.round(x + dx * 3), top = chest - 21;
  stamp(head - 8, top, '....vvHHHHHH..../..vvHHHHHHHHGG../.vHHHHHHHHHGGGI./HGGGGGGGGGGGGGII/HGIIIIIIGGGGGIII/GSSSSSSSSSSSSSSI/IMMMMMMMMMMMMMMS/IMMMMMMMMMMMMMMS/ISSSSSSSSSSSSSSS/.IGGGGGGGGIIIIS./..ISSSGGGSSSIS../...ISSSSSSSIS...');
  if (view > 1) {
    line(head - 7, top + 6, head + 5 + dx * 6, top + 6, 'u', 2); dot(head - 4, top + 6, 'V');
  } else stamp(head - 5, top + 5, 'IIIIIIIIII/GSSGSSGSSG/GSSGSSGSSG/GSSGSSGSSG');
  line(head + 6, top + 4, head + 7, top - 4, 'S'); dot(head + 7, top - 4, 'y');
  arm(1);
}

export function mech(p) {
  if (p.pose !== 'death') return drawMech(p);
  const { view, f, w, h, dx } = p;
  const t = rig(w, h, 'idle', 0, view);
  drawMech(t);
  const a = DEATH_ANGLE[f], ca = Math.cos(a), sa = Math.sin(a);
  const px = w / 2 - 14, py = h - 3; // pivots on the left foot
  // Rotate into an unclipped buffer with generous vertical margin so nothing cuts off flat.
  const pad = Math.ceil(Math.max(w, h) * 0.6);
  const turned = spin(t, a, px, py, pad, 2);
  const { minX, maxX, minY, maxY } = turned;
  // Translate back into canvas coordinates (w x h) keeping 4 px side margins and resting on row h - 1.
  let sx = -pad;
  if (maxX + sx > w - 5) sx = w - 5 - maxX;
  if (minX + sx < 4) sx = 4 - minX;
  let sy = (h - 2) - maxY; // leave 1 px for the outer 'o' outline on row h - 1
  if (minY + sy < 4) sy += 4 - (minY + sy);
  stampSpun(p, turned, sx, sy);
  // shift burn/debris reference to match the unclipped buffer placement
  const sbx = sx + pad, sby = sy + pad;
  // Reactor core rides with the fallen chest; fire and smoke come from there.
  const cx0 = w / 2 + dx * 8 - px, cy0 = (h - 2 + (-36 - 17)) - py;
  const fx = Math.round(px + cx0 * ca - cy0 * sa + sbx), fy = Math.round(py + cx0 * sa + cy0 * ca + sby);
  if (f >= 2) {
    // A ceramic shoulder plate knocked loose on the ground and dust at the impact side.
    const gx = Math.max(6, Math.min(w - 18, minX + sx - 11)), gy = h - 7;
    p.stamp(gx - w / 2, gy - (h - 2), '..vHHGG../.vHHGGGI./.HHGGIIIS/IIIIIIIIId');
  }
  p.burn(fx - w / 2, fy - (h - 2) - 2);
}
