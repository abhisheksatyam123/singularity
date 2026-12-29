// Articulated tail boom, tandem canopy, outboard rocket pods and four blades.
// Ground pivot at skid height; world draws the whole rig at altitude.
// On destruction the blades stop and snap, the tail droops and the machine
// falls onto its skids while the engine burns.
export function helicopter(p) {
  const { point, line, oval, stamp, dot, walk, death, f, view, dx, dy } = p;
  const floor = Math.round(Math.abs(dy) * 20 - dx * 4);
  const bob = death ? 0 : [0, 1, 0, -1, 0, 1, 1, 0][f];
  const drop = Math.round((floor + 5) * [0, .1, .32, .6, .85, 1][death]);
  const y = -floor - 19 - bob + drop;
  const at = (a, b, h) => point(a, b, h - y);
  for (const b of [-8, 8]) {
    const buckled = death >= 2 && b > 0;
    for (const a of [-11, 12]) {
      if (death >= 4 && a < 0 && b < 0) continue;
      line(...at(a, b, -6), ...point(a, b, floor + 2 - (death >= 3 && a < 0 ? 1 : 0)), 'S', 2);
    }
    for (const a of [-20, 20]) {
      // One runner buckles upward on impact but still ends on the same ground row.
      const kink = buckled ? Math.sign(a) * 7 : 0;
      if (kink) {
        line(...point(0, b, floor + 1), ...point(kink, b, floor + 4), 'd', 2);
        line(...point(0, b, floor + 1), ...point(kink, b, floor + 4), 'G');
        line(...point(kink, b, floor + 4), ...point(a, b, floor + 1), 'd', 2);
        line(...point(kink, b, floor + 4), ...point(a, b, floor + 1), 'G');
      } else {
        line(...point(0, b, floor + 1), ...point(a, b, floor + 1), 'd', 2);
        line(...point(0, b, floor + 1), ...point(a, b, floor + 1), 'G');
      }
      line(...point(a, b, floor + 1), ...point(a * 1.12, b, floor + 4), 'S', 2);
    }
  }
  function tail() {
    const slope = .16 - death * .095;
    const hMin = (y - 1 - 58 * dy) / 47; // keep the drooping tail above the ground row
    const bend = a => Math.max((a - 11) * slope, hMin * (a - 11));
    for (let a = 11; a <= 58; a++) {
      const [x, v] = at(-a, 0, bend(a));
      const r = 7 - Math.floor((a - 11) / 9);
      oval(x, v, r, r, 'S'); oval(x, v - 1, r, r - 1, a > 41 && a < 50 ? 'T' : 'I');
      dot(x, v - r, a > 41 && a < 50 ? 'u' : 'H');
    }
    const [x, v] = at(-57, 0, bend(57) - 1.5 - death * .8);
    stamp(x - 3, v - 14, '....HHHHI/...uTTTTt/...uTTTTt/..uTTTTt/..uTTTt/.HGGGGI/.HGGGI/HGGGGI/HGGGIS/HGGGIS/GGGGIS/GGGIS/GGGGIS/GGGGIS/IIIIIS/IIISS/SSSS'.replace('/GGGIS/GGGGIS', '/GGGGIS/GGGGIS'));
    const a = death ? .5 + death * .22 : f * 1.21;
    for (const s of [-8, 8]) {
      const len = death >= 2 && s > 0 ? 4 : 8;
      line(x, v - 4, x + len * Math.cos(a), v - 4 + len * Math.sin(a), 'd', 2);
    }
    oval(x, v - 4, 2, 2, 'G'); dot(x, v - 5, 'w');
  }
  function pod(b) {
    const [x, v] = at(2, b, -2);
    line(0, y, x, v, 'S', 5); line(0, y, x, v, 'H', 2);
    const aFrom = dy < 0 ? 11 : -6, aTo = dy < 0 ? -6 : 11, aStep = dy < 0 ? -1 : 1;
    for (let a = aFrom; aStep > 0 ? a <= aTo : a >= aTo; a += aStep) {
      const [u, j] = at(a, b, -5);
      oval(u, j, 5, 5, 'o'); oval(u, j, 4, 4, a < -2 ? 't' : 'I');
      oval(u, j - 2, 3, 1, a < -2 ? 'T' : 'G'); dot(u, j - 3, 'H');
    }
    const [u, j] = at(11, b, -5);
    if (dy >= 0) {
      stamp(u - 3, j - 3, '.HHHHG./GqqGqqI/GqqGqqI/IGGGGII/IqqGqqS/IqqIqqS/.SSSSS.');
    } else {
      // Closed rear cap of the pod (drawn last in N/NW so it seals the tube cleanly!)
      const [ru, rj] = at(-6, b, -5);
      oval(ru, rj, 5, 5, 'o'); oval(ru, rj, 4, 4, 'S'); oval(ru - 1, rj - 1, 3, 3, 'I');
      oval(ru, rj + 1, 2, 2, 't'); dot(ru, rj - 2, 'G'); dot(ru - 1, rj - 3, 'H');
    }
    if (b > 0) p.flash(u, j - (dy >= 0 ? 1 : 0), false, dy >= 0 ? 0.78 : 0.9); // flash sits on the rocket-pod muzzle face
  }
  if (dy >= 0) tail();
  pod(-23);
  const w = [12, 21, 27, 21, 12][view];
  oval(0, y, w, 13, 'd'); oval(0, y - 1, w, 12, 'I'); oval(-1, y - 3, w - 2, 10, 'G');
  for (let j = 0; j < 6; j++) {
    const r = w - Math.floor(j * j / 7);
    line(-r, y + j, r, y + j, 'uTTTTt'[j]);
  }
  for (let i = -w + 6; i < w - 3; i += 6) dot(i, y + 7, 'H');
  const [cx, cy] = at(16, 0, 3);
  if (dy >= 0) {
    oval(cx, cy, 12, 10, 'd'); oval(cx, cy - 1, 11, 9, 'M');
    stamp(cx - 10, cy - 9, '......vvvvHHHH/....vVvHHHGGGII/...VvvHHGGGIIIIIS/..vvHHGGGIIIIISSSS/.vHHGGGIIIIISSSSSSS/.HGGGGIIIISSSSSSSSS/GGGGIIIISSSSSSSSSSS/GGGIIISSSSSSSSSSSSS/IIIISSSSSSSSSSSSSSS');
    line(cx + (dx ? 3 : 0), cy - 9, cx + (dx ? -1 : 0), cy + 6, 'd', 2);
    line(cx - 9, cy + 4, cx + 9, cy + 4, 'G', 2);
    stamp(cx - 5, cy + 6, '.HHHHHHH./GIIIyUIIS/GSSSyOISS/.SSSSSSS.');
  }
  stamp(1 - (dx ? 0 : 8), y - 10, '.HHHHHHHHHHHH./HGGGGGGGGGGGGI/GGdGdGdGdGGGIS/GIdIdIdIdIIISS/ISdSdSdSdSSSSd/SSSSSSSSSSSSdd');
  if (dy < 0) tail();
  pod(23);
  const top = y - 19;
  stamp(-3, top, 'GGGGGGG/SSSSSSS/.dGGGd./.dGGGd./.dGGGd./.dGGGd./.dGGGd./.dGGGd./.dGGGd.');
  const spin = death ? .55 : (f + (walk ? .5 : 0)) * Math.PI / 8;
  for (let j = 0; j < 4; j++) {
    const a = j * Math.PI / 2 + spin + .1; // blades freeze where they stood when the engine died
    const u = Math.cos(a), v = .28 * Math.sin(a) + death * .05 * u;
    const len = death >= 3 && j === 2 ? 22 : death >= 4 && j === 0 ? 30 : 48;
    for (let i = 1; i <= len; i++) {
      const x = i * u, z = top + i * v + Math.max(0, i - 22) * death * .055;
      line(x - 1, z, x + 1, z, i > len - 5 ? 'Y' : 'S', 2); dot(x, z, i > len - 5 ? 'y' : 'G');
    }
  }
  oval(0, top, 5, 3, 'd'); oval(-1, top - 1, 4, 2, 'G'); dot(-2, top - 2, 'w');
  if (p.shot === 2) dot(0, top, 'U');
  if (death >= 3) {
    // A snapped blade tip and dust on the ground beside the wreck
    const bx = view <= 2 ? 28 : -26;
    line(bx - 8, -3, bx + 5, -2, 'S', 2); line(bx - 8, -4, bx - 3, -4, 'Y', 2); dot(bx - 8, -6, 'y');
    for (const [ox, r] of [[-24, 5], [20, 6], [8, 4]]) { oval(ox, -1, r, 2, 'n'); oval(ox - 1, -2, r - 2, 1, 'H'); }
  }
  p.burn(6, y - 4);
}
