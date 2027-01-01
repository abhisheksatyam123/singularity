// Sponsons and tracks share the same local coordinates. The wheels and
// turret furniture are hand-pixelled vertical details, not projected decals.
// On death the turret is knocked askew, the barrel keeps its
// length and slumps, and the engine deck burns.
export function tank(p) {
  const { point, line, oval, stamp, dot, walk, shot, death, f, dx, dy } = p;
  const floor = Math.round((32) * Math.abs(dy) - 18 * dx / 2);
  const at = (a, b, z) => point(a, b, z + floor);
  const bar = (a, b, z, u, v, h, c, w) => line(...at(a, b, z), ...at(u, v, h), c, w);
  const roll = walk ? f : 0;
  for (const b of [-14, 14]) {
    for (let a = -36; a <= 36; a++) {
      const rise = Math.max(0, Math.abs(a) - 32);
      bar(a, b - 4, 12, a, b + 4, 12, 'd', 13 - rise);
    }
    for (let a = -32; a <= 32; a += 4) {
      const pos = a + roll % 4;
      bar(pos, b - 4, 1, pos, b + 4, 1, 'I');
    }
    for (let a = -30; a <= 30; a += 10) {
      const [x, y] = at(a, b + 3, 6);
      oval(x, y, 4, 5, 'o'); oval(x, y, 3, 4, 'I');
      oval(x, y + 1, 3, 3, 'S'); oval(x, y, 2, 2, 'G'); dot(x, y, 'k');
      dot(x + Math.cos(roll * Math.PI / 4) * 2, y + Math.sin(roll * Math.PI / 4) * 2, 'w');
    }
    for (let z = 3; z <= 12; z++) {
      const a = Math.min(36, 30 + z);
      bar(a, b - 4, z, a, b + 4, z, 'SIod'[(z + roll) % 4]);
    }
  }
  const bob = walk ? [0, 1, 1, 0, 0, 1, 0, -1][f] : f === 2 ? 1 : 0;
  const deck = 20 + bob;
  for (let a = -36; a <= 36; a++) {
    const z = deck - Math.max(0, a - 26) * .6;
    bar(a, -18, z, a, 18, z, 'S', 7); bar(a, -18, z, a, 18, z, a > 26 ? 'I' : 'G', 2);
  }
  for (const b of [-18, 18]) {
    bar(-36, b, deck - 1, 28, b, deck - 1, 'o', 9);
    for (let a = -35; a < 28; a += 9) {
      if (death >= 3 && a === -17) continue; // side panel blown out
      bar(a, b, deck - 1, a + 7, b, deck - 1, a === 1 ? 'T' : 'I', 7);
      bar(a, b, deck - 1, a + 7, b, deck - 1, a === 1 ? 'u' : 'H');
      bar(a, b, deck - 6, a + 7, b, deck - 6, a === 1 ? 't' : 'S', 2);
      dot(...at(a + 2, b, deck - 3), 'H'); dot(...at(a + 6, b, deck - 5), 'k');
    }
    bar(-36, b, deck, 26, b, deck, 'H'); bar(26, b, deck, 36, b, deck - 6, 'G', 2);
  }
  for (let a = -34; a < -19; a += 3) bar(a, -13, deck, a, 13, deck, 'S');
  for (const b of [-12, 12]) {
    bar(-34, b, deck, 26, b, deck, 'I');
    const [x, y] = at(35, b, deck - (6));
    stamp(x - 3, y, '.oooo./owyySo/olYzdo/.oooo.');
  }

  const kick = Math.round([0, 3, 1, 9, 6, 3][shot]);
  const side = 1;
  const x = Math.round(-dx * (kick / 2 + 2) + death * side);
  const y = -floor - deck - 8 - Math.min(2, death);
  const n = 60 - kick;
  const sag = death * 1.6; // barrel keeps its length and droops as the turret is knocked out
  const mx = x + dx * n;
  const my = (y + dy * n - n * .09 + sag);
  const gun = () => {
    const rr = 2;
    for (let i = 10; i <= n; i++) {
      const u = x + (mx - x) * i / n, v = y + (my - y) * i / n;
      const ring = i > n - 7 || i < 21 || i % 24 === 0, r = ring ? rr + 1 : rr;
      oval(u, v, r, r, 'o'); oval(u, v - 1, r - 1, r - 1, ring ? 'I' : 'G'); dot(u, v - r + 1, 'H');
    }
    oval(mx, my, 2, 2, 'q');
    p.flash(mx, my, false, 1);
  };

  const w = 20;
  const tilt = death >= 3 ? 1 : 0; // turret knocked off its ring
  oval(x, y + 6, w - 2, 5, 'd');
  for (let j = -6; j <= 7; j++) {
    const r = w - Math.max(0, -j) - Math.max(0, j - 5);
    line(x - r, y + j, x + r, y + j, 'HHGGGGIIIIIIIS'[j + 6]);
    line(x + r - 6, y + j, x + r, y + j, j < -3 ? 'G' : 'S');
    line(x - r + 4, y + j, x - r + 10, y + j, j < -3 ? 'u' : j < 4 ? 'T' : 't');
  }
  oval(x, y - 6, w - 6, 3, 'H'); oval(x, y - 6, w - 8, 2, 'G');
  stamp(x - 6 + tilt, y - 12 + (death && tilt ? 1 : 0), '..wwHHHHH../.HGGGGGGGI./oIIIIIIIIIS/oSqqSSqqSSd/odHHGGGGISd');
  stamp(x + 2, y - 1, '.HHHHHHHHH./HGIGGGGGnIS/GGIGGGIGGIS/IIISIIIIISS/SSSSSSSSSSd');
  stamp(x - w + 6, y, '..w../.www./wwwww/..w../..w..');
  line(x + w - 5, y - 5, x + w - 3 + bob + death, y - 18 + death * 2, 'd');
  gun();
  p.burn(x - 10, y - 3);
}
