// Shared firearm pixel art & draw helper (zero character-registration dependencies).
// Imported safely by firearms.js, modernUnits.js, and equipment.js without ordering issues.
import { art } from './art.js';
import { drawTool } from './tools.js';

export const guns = {};

export function registerGun(name, axis, rows, options = {}) {
  const picture = art(rows);
  const end = Math.max(...picture.map((row) => row.length)) - 9;
  const flashRows = options.flash || ['..y..y...', '.OUUO...y', 'OUVVUOOO.', '.OUUOO...', '..O..y...'];
  const smokeRows = options.smoke || ['...vvv...', '.vVVVvn..', 'vvVvvvnn.', '.vnNnnNnn', '...nnN.n.'];
  const wispRows = options.wisp || ['.Nn...', 'n.vN..', '..NNn.', '....n.'];
  guns[name] = {
    head: end,
    reach: end + 5,
    lyingRaise: options.lyingRaise ?? 1.5,
    shape(x, y) {
      const c = picture[axis + Math.round(x)]?.[9 + Math.round(y)];
      return !c || c === '.' ? null : c;
    },
    draw({ canvas, item, pose }) {
      const { grip, sin, cos } = item.at;
      const flip = sin > 0 ? -1 : 1;
      drawTool(canvas, guns[name], { ...item.at, flip, length: 1, breadth: 1 });
      const phase = pose.plan?.fire;
      if (!phase || item.hand === 'ground') return;
      const outline = canvas.outline;
      canvas.outline = () => {
        outline();
        // Match drawTool's length: 1 so every burst starts right at the drawn muzzle pixel.
        // Rotate stamp rows so column i runs along the barrel (sin, -cos) and row j runs perpendicular.
        const stampRot = (stRows, startDist, dirSign = 1, driftY = 0) => {
          const h = stRows.length;
          const w = Math.max(...stRows.map((r) => r.length));
          const midY = (h - 1) / 2;
          const px = cos;
          const py = sin;
          for (let dist = -1; dist <= w + 1; dist++) {
            for (let perp = -Math.ceil(midY) - 1; perp <= Math.ceil(midY) + 1; perp++) {
              const bx = Math.round(grip[0] + (startDist + dist * dirSign) * sin + perp * px);
              const by = Math.round(grip[1] - (startDist + dist * dirSign) * cos + perp * py + driftY);
              const ci = Math.round(dist);
              const rj = Math.round(perp + midY);
              const ch = stRows[rj]?.[ci];
              if (ch && ch !== '.' && ch !== ' ') {
                canvas.burst(bx, by, [ch]);
              }
            }
          }
        };
        if (options.backblast && phase === 3) {
          stampRot(['VVvVVnn.', '.nnVVnn.', '..nnnn..'], -10, -1, 0);
        }
        if (options.flame) {
          if (phase === 3) stampRot(flashRows, end - 1, 1, 0);
          if (phase === 4) stampRot(options.flame, end - 1, 1, 0);
          if (phase === 5) stampRot(wispRows, end, 1, -1);
        } else {
          if (phase === 3) stampRot(flashRows, end - 1, 1, 0);
          if (phase === 4) stampRot(smokeRows, end - 1, 1, -1);
          if (phase === 5) stampRot(wispRows, end + 1, 1, -2);
        }
      };
    },
  };
}

// Flintlock musket (Era 4): wood stock, brass bands, long iron barrel, steel bayonet tip.
registerGun('musket', 2, `
  ..........Y...............V.
  ..........qNNNNNNNNNNNNNNNNN
  ....rrrbbbySiiiYiSSSSSSYiSSQ
  .rbbrmhh..z.rrrrmrrrrrrm
  brmmh...zzz
  rmmh
  mmh`);

// Matchlock musket (early gunpowder option).
registerGun('matchlock', 2, `
  ..........O...............i.
  ..........iIIIIIIIIIINNNNNNN
  ....rrrbbbmSiiiIiSSSSSSiiSSQ
  .rbbrmhh..k.rrrrmrrrrrrm
  brmh...kkk
  rmmh
  mmh`);

// Rifled Minié / bolt-action rifle (Era 5): long slim barrel with fixed bayonet and sight.
registerGun('rifle', 2, `
  ..................................V.
  ..........Y..iNNvNNNNNNNNNNNNNNNNNV
  ...rrrbbbySiiiYiNNNNNNNNNNNNNNYiSQ.
  .bbrrmhh..z.rrrrmrrrrrrrmm
  rrmmh...kk
  mmh`);

// Telescopic Sniper Rifle (Era 6): long thin barrel, big telescopic sight.
registerGun('telescopic_rifle', 2, `
  ............iQQQQQi..................
  ...........q.qqQqq.q.................
  ..qQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQIV
  qQQQQqQQQqqQIIqqQQQ.Q..Q....q.......V
  QQq.................q..q`, {
  flash: ['.y..V.', 'yOUUV.', '..y.V.'],
  smoke: ['..vv..', '.vVVn.', '..nn..'],
  wisp: ['.n.', 'V..', '.n.'],
  muzzleOff: 2,
});

// Heavy Belt-Fed Machine Gun (Era 6): boxy receiver, long barrel, ammo box underneath.
registerGun('heavy_mg', 2, `
  ................iQQQQQ..............
  ...qqQQQQQQQQQQQQQNNIQQQQQQQQQIIII..
  qQQQQqQQQQQQQQQQQQNIQQQqqQQQQQQqiVV.
  QQq.............yyYyQ...q....q..V...
  ...............yYYYYy....q....q.....
  ..............yYYkYYy...............`, {
  flash: ['..V..y..', '.OUUVUO.', 'OUVVVUUO', '.OUUVUO.', '..y..V..'],
  smoke: ['..vvv...', '.vVVvn..', 'vvnnnVn.', '..nnN...'],
  muzzleOff: 3,
});

// Shoulder-Mounted Anti-Tank Rocket Launcher (Era 6): thick long tube with sights.
registerGun('at_launcher', 2, `
  ..iEEqEEEEEEEEEEEEEEqEEEEEEEEEi...
  qIEEqEEEEEEEEEEEEEEEEqEEEEEEEEEN..
  iIEEqEEEEEEEEEEEEEEEEqEEEEEEEEEvN.
  iIEEqEEEEEEEEEEEEEEEEqEEEEEEEvEi..
  ..iEEq..kQqq..QQ.....qEEEEEEEi....`, {
  backblast: true,
  flash: ['..y..O...', '.OUUUOO..', 'OUVVUOOOn', '.OUUUOO..', '..y..O...'],
  smoke: ['...VVVn..', '.VVnnVVn.', 'nnVVnnnV.', '.nnnnnn..'],
  wisp: ['..n..', '.V.n.', 'n..n.'],
  muzzleOff: 4,
  flashLift: 3,
});

// Suppressed Tactical Carbine (Era 6 Commando): short stubby weapon.
registerGun('carbine', 2, `
  .........qNNq..........
  ..qQQQQQQQQNQQQQqIIIIIi
  qQQqQQQqQQqNQQQQqIIIIIi
  QQq......q..q...qQQQQQ.`, {
  flash: ['.y.y.', 'yUVUy', '.y.y.'],
  smoke: ['.vv.', 'vnVn', '.nn.'],
  wisp: ['.n.', '.V.'],
  muzzleOff: 2,
});

// Pressurized Flamethrower Lance (Era 6).
registerGun('flame_lance', 2, `
  ...........................O..
  ......qqqQQQNNINNNNNNNNNNNNIy.
  ...rrqqQQQQQNNINNNNNNNNNNNNIO.
  qqqq...QQ...q..q`, {
  flame: [
    '....yO..yO..OO...y..O...',
    '.yOUUUOOOUUOOOUUOOVOO...',
    'OUUVVVUUUVVVUUUUUOUVVOy.',
    'OUUVVVUUUVVVUUUUUOOOVOy.',
    '.yOUUOOOOUUOOOUOOO.OO...',
    '....OO..OO...OO.........',
  ],
  flash: [
    '....y..OO..VV....',
    '..yOUUOOUVUVOO...',
    '.yOUUVVVUUUUOOVy.',
    '..OOUUOOOOUUOO...',
    '....OO..y..OO....',
  ],
  smoke: [
    '...y..O..VVn....',
    '..OUUOOOVnVVn...',
    'OUUOOOVVnnnVVn..',
    '.nnOOnnnnnnnn...',
    '...nnnn..nn.....',
  ],
  wisp: [
    '..O..n..',
    '.yVn.nn.',
    '..nnnn..',
  ],
  muzzleOff: 6,
  flashLift: 3,
  smokeLift: 4,
  wispLift: 6,
});

// Electromagnetic Railgun (Era 7): boxy receiver with glowing coils along a long rail.
registerGun('railgun', 2, `
  ............iQQQQQi....................
  ..qqMqqQQQQQMMMMMMNQQQQQQQQQQQQQQQQQQ..
  .qMMMqMMMMMMxWxWxWxWxWxWxWxWxWxWxWxWx.
  qMMMMqMMMMMMNQQQQQQQQQQQQQQQQQQQQQQQQV
  .qMMMqMMMMMMxWxWxWxWxWxWxWxWxWxWxWxWx.
  ..qqMqqQQQQQMMMMMMNQQQQQQQQQQQQQQQQQQ..
  ............qZXXx..q...................`, {
  flash: [
    '..W..x..W..',
    '.WxVVVVVxW.',
    'WWVVVVVVVWW',
    '.WxVVVVVxW.',
    '..W..x..W..',
  ],
  smoke: [
    '..W..x..',
    '.xWxxWn.',
    'xXWnnXWx',
    '.nXXnn..',
  ],
  wisp: ['.x.', 'W.x', '.X.'],
  muzzleOff: 6,
  flashLift: 3,
});
