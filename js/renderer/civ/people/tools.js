// Tools and weapons, described in tool space: across the haft and along it from the grip.

const inside = (value, low, high) => value > low && value < high;

// Club: a stout handle that swells steadily into a weathered grey, round-ended head.
function club(across, along, lit) {
  if (along < -7.5 || along > 17.4) return null;
  let half = 1.7 + 2.6 * Math.max(0, Math.min(1, (along - 1) / 10));
  // Knots on either side keep the edge from looking turned on a lathe.
  if (across < 0 && along > 11 && along < 15) half += 0.7;
  if (across > 0 && along > 7 && along < 10) half += 0.7;
  if (along > 12) half = Math.min(half, Math.sqrt(Math.max(0, 5.4 ** 2 - (along - 12) ** 2)));
  if (Math.abs(across) > half) return null;
  const shade = (across / half) * lit;
  // One dark binding between the brown handle and the pale grey head.
  if (along > 4.6 && along < 6.8) return 'h';
  if (along >= 6.8) return shade < -0.5 ? 'H' : shade < 0.55 ? 'G' : 'g';
  return shade < -0.45 ? 'r' : shade < 0.5 ? 'm' : 'h';
}

// Axe: thin haft, stone wedge on the cutting side, dark lashing.
function axe(across, along) {
  if (along > 8.4 && along < 13.6 && across > -1.6 && across < 1.6) return 'k';
  if (along > 9.4 && along < 12.4 && across >= 1.6 && across < 2.6) return 'S';
  const reach = -across;
  if (reach >= 1.6 && reach <= 5.8) {
    const spread = 1.7 + (reach - 1.6) * 0.42;
    if (Math.abs(along - 10.8) <= spread) return reach > 4.6 ? 'w' : along > 10.4 ? 'H' : 'G';
  }
  if (Math.abs(across) <= 1.05 && along >= -10 && along <= 15) return across < 0 ? 'b' : 'r';
  return null;
}

// Pick: a long curved stone, pointed at both ends, lashed across the haft.
function pick(across, along) {
  if (Math.abs(across) < 1.7 && inside(along, 9.4, 14.4)) return 'k';
  const reach = Math.abs(across);
  const middle = 12.6 - reach * reach * 0.075;
  const half = 1.9 - reach * 0.17;
  if (reach < 8.2 && Math.abs(along - middle) <= half) return along > middle ? 'H' : reach > 6 ? 'H' : 'G';
  if (reach <= 1.05 && inside(along, -10, 14.5)) return across < 0 ? 'b' : 'r';
  return null;
}

// Hammer: short haft and a blunt block of stone.
function hammer(across, along) {
  if (inside(across, -4.6, 4.2) && inside(along, 7, 12)) {
    if (Math.abs(across) < 1.2) return 'k';
    return along > 10.2 ? 'H' : across > 2.6 ? 'g' : 'G';
  }
  if (Math.abs(across) <= 1.2 && inside(along, -4, 12.6)) return across < 0 ? 'b' : 'r';
  return null;
}

// Hoe: long haft with a flat stone blade set across its end.
function hoe(across, along) {
  if (inside(across, -6.2, 1.6) && inside(along, 17.6, 21.2)) {
    if (across > -1.4) return 'k';
    return across < -4.6 ? 'w' : along > 19.4 ? 'H' : 'G';
  }
  if (Math.abs(across) <= 1.05 && inside(along, -7, 20.5)) return across < 0 ? 'b' : 'r';
  return null;
}

// shape(across, along, lit) gives the colour at a place, or null.
// head: from the grip to the middle of the working end. reach: farthest pixel from
// the grip. over: parts that get a dark edge where the tool crosses them.
const PARTS = ['torso', 'farArm', 'nearArm', 'leg', 'kilt'];
export const OVER_ALL = [...PARTS, 'head'];
export const TOOLS = {
  club: { shape: club, head: 12, reach: 26, over: PARTS },
  axe: { shape: axe, head: 11, reach: 26, over: OVER_ALL },
  pick: { shape: pick, head: 12, reach: 26, over: OVER_ALL },
  hammer: { shape: hammer, head: 9.5, reach: 26, over: OVER_ALL },
  hoe: { shape: hoe, head: 19.5, reach: 26, over: OVER_ALL },
};

// placed: { grip, sin, cos } plus, for views that need it,
// length: foreshortening of the haft, breadth: of the head, flip: -1 mirrors the head,
// slide: how far the hand has moved up the haft from its usual place.
// tool: a name from TOOLS, or a character's own { shape, head, reach, over }.
export function drawTool(canvas, tool, { grip, sin, cos, length = 1, breadth = 1, flip = 1, slide = 0 }) {
  const { shape, reach = 26, over = OVER_ALL } = typeof tool === 'string' ? TOOLS[tool] : tool;
  // The lit edge of the club is whichever side faces the upper left.
  const lit = (cos + sin < 0 ? -1 : 1) * flip;
  const cells = [];
  for (let y = -reach; y <= reach; y++) {
    for (let x = -reach; x <= reach; x++) {
      let across = (x * cos + y * sin) * flip;
      if (Math.abs(across) > 1.6) across /= breadth;
      const colour = shape(across, (x * sin - y * cos) / length + slide, lit);
      if (colour) cells.push([Math.round(grip[0]) + x, Math.round(grip[1]) + y, colour]);
    }
  }
  canvas.paint('weapon', cells, { over });
}
