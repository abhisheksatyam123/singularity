/** Shared palisade geometry: gate length and opening, and which segments join. Pure; used by the sim, input and drawing. */

/** A gate takes three tiles of a wall line: a fenced wing, the way through, a fenced wing. */
export const GATE_LENGTH = 3;

export const isPalisade = (b) => !!b && (b.typeId === 'palisade_wall' || b.typeId === 'palisade_gate');

/** 'x' runs along map x (NW-SE on screen), 'y' along map y (NE-SW). */
export const gateAxis = (b) => (b.orientation === 'x' || b.orientation === 'y' ? b.orientation : (b.h | 0) > (b.w | 0) ? 'y' : 'x');

export const gateFootprint = (axis) => (axis === 'y' ? { w: 1, h: GATE_LENGTH } : { w: GATE_LENGTH, h: 1 });

/** The tile people walk through. Gates of older saves are one tile long, so all of them is the opening. */
export function gateOpening(b) {
  return { x: Math.floor(b.x) + (((b.w | 0) || 1) >> 1), y: Math.floor(b.y) + (((b.h | 0) || 1) >> 1) };
}

export function isGateOpening(b, x, y) {
  const o = gateOpening(b);
  return Math.floor(x) === o.x && Math.floor(y) === o.y;
}

/** Sides a segment joins: N (y-1), E (x+1), S (y+1), W (x-1). */
export const LINK = Object.freeze({ N: 1, E: 2, S: 4, W: 8 });
const SIDES = [[0, -1, LINK.N, LINK.S], [1, 0, LINK.E, LINK.W], [0, 1, LINK.S, LINK.N], [-1, 0, LINK.W, LINK.E]];
const EW = LINK.E | LINK.W, NS = LINK.N | LINK.S;

/**
 * Which neighbours every wall tile joins. A gate joins only at its two ends. Two lines that run side by side are not
 * rungs of a ladder: a link is dropped when both of its tiles already run straight through across it.
 * @param {{typeId:string,x:number,y:number,w?:number,h?:number,orientation?:string|null}[]} pieces walls and gates
 * @returns {Map<string, number>} 'x,y' of each wall -> LINK bits
 */
export function wallLinks(pieces) {
  const at = new Map();
  for (const b of pieces) {
    if (!isPalisade(b)) continue;
    const x = Math.floor(b.x), y = Math.floor(b.y);
    if (b.typeId === 'palisade_wall') { at.set(x + ',' + y, 'wall'); continue; }
    const axis = gateAxis(b), n = Math.max(b.w | 0, b.h | 0, 1);
    for (let i = 0; i < n; i++) at.set(axis === 'x' ? (x + i) + ',' + y : x + ',' + (y + i), axis);
  }
  const raw = new Map();
  for (const [key, kind] of at) {
    if (kind !== 'wall') continue;
    const [x, y] = key.split(',').map(Number);
    let mask = 0;
    for (const [dx, dy, bit] of SIDES) {
      const n = at.get((x + dx) + ',' + (y + dy));
      if (n === 'wall' || (n === 'x' && dx) || (n === 'y' && dy)) mask |= bit;
    }
    raw.set(key, mask);
  }
  const out = new Map();
  for (const [key, mask] of raw) {
    const [x, y] = key.split(',').map(Number);
    let m = mask;
    for (const [dx, dy, bit] of SIDES) {
      const n = raw.get((x + dx) + ',' + (y + dy));
      if (!(mask & bit) || n === undefined) continue;
      if (dy && (mask & EW) === EW && (n & EW) === EW) m &= ~bit;
      else if (dx && (mask & NS) === NS && (n & NS) === NS && !((mask & EW) === EW && (n & EW) === EW)) m &= ~bit;
    }
    out.set(key, m);
  }
  return out;
}
