/**
 * Compact 0 A.D.-style `TileClass` bitset grid for map generation and world bootstrap.
 *
 * Stores 1 bit per tile in a `Uint16Array` (128x128 uses only 2 KB per class).
 * Pure simulation module: zero DOM, zero clock, zero Math.random, zero save overhead
 * (intended as a transient bootstrap/placement structure, not stored on `state`).
 */

export const DEFAULT_TILE_CLASSES = Object.freeze([
  'water',
  'courtyard',
  'resource',
  'forest',
  'avoid',
  'base',
]);

export class TileClass {
  /**
   * @param {number} width
   * @param {number} height
   */
  constructor(width, height) {
    this.width = Math.max(0, width | 0);
    this.height = Math.max(0, height | 0);
    this.stride = (this.width + 15) >> 4;
    this.bits = new Uint16Array(this.height * this.stride);
  }

  /** @param {number} x @param {number} y @returns {boolean} */
  has(x, y) {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return false;
    return (this.bits[iy * this.stride + (ix >> 4)] & (1 << (ix & 0xf))) !== 0;
  }

  /** @param {number} x @param {number} y */
  add(x, y) {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return;
    this.bits[iy * this.stride + (ix >> 4)] |= 1 << (ix & 0xf);
  }

  /** @param {number} x @param {number} y */
  remove(x, y) {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return;
    this.bits[iy * this.stride + (ix >> 4)] &= ~(1 << (ix & 0xf));
  }

  /** Mark an inclusive axis-aligned rectangle `[x0..x1] x [y0..y1]`. */
  addRect(x0, y0, x1, y1) {
    const minX = Math.max(0, x0 | 0);
    const maxX = Math.min(this.width - 1, x1 | 0);
    const minY = Math.max(0, y0 | 0);
    const maxY = Math.min(this.height - 1, y1 | 0);
    for (let y = minY; y <= maxY; y++) {
      const row = y * this.stride;
      for (let x = minX; x <= maxX; x++) {
        this.bits[row + (x >> 4)] |= 1 << (x & 0xf);
      }
    }
  }

  clear() {
    this.bits.fill(0);
  }

  /** Byte footprint of the underlying bitset buffer. */
  get byteLength() {
    return this.bits.byteLength;
  }

  /**
   * Count members (or non-members) inside the Euclidean circle of `radius` around `(cx, cy)`.
   * Fast word-skip mirrors 0 A.D. `rmgen/TileClass.js`.
   *
   * @param {number} cx
   * @param {number} cy
   * @param {number} radius
   * @param {boolean} [returnMembers=true]
   * @returns {number}
   */
  countInRadius(cx, cy, radius, returnMembers = true) {
    if (this.width <= 0 || this.height <= 0 || !(radius >= 0)) return 0;
    let members = 0;
    let total = 0;
    const r2 = radius * radius;
    const yMin = Math.max(Math.ceil(cy - radius), 0);
    const yMax = Math.min(Math.floor(cy + radius), this.height - 1);
    for (let iy = yMin; iy <= yMax; iy++) {
      const dy = iy - cy;
      const dxSpan = Math.sqrt(Math.max(0, r2 - dy * dy));
      const xMin = Math.max(Math.ceil(cx - dxSpan), 0);
      const xMax = Math.min(Math.floor(cx + dxSpan), this.width - 1);
      if (xMin > xMax) continue;
      const wxMin = xMin >> 4;
      const wxMax = xMax >> 4;
      const row = iy * this.stride;
      for (let wx = wxMin; wx <= wxMax; wx++) {
        const bitMin = wx === wxMin ? xMin & 0xf : 0;
        const bitMax = wx === wxMax ? xMax & 0xf : 15;
        total += bitMax - bitMin + 1;
        const word = this.bits[row + wx];
        if (word === 0) continue;
        for (let b = bitMin; b <= bitMax; b++) {
          if ((word & (1 << b)) !== 0) members++;
        }
      }
    }
    return returnMembers ? members : total - members;
  }

  countMembersInRadius(cx, cy, radius) {
    return this.countInRadius(cx, cy, radius, true);
  }

  countNonMembersInRadius(cx, cy, radius) {
    return this.countInRadius(cx, cy, radius, false);
  }

  /** Fast early-exit check for whether any marked tile lies inside `radius`. */
  hasInRadius(cx, cy, radius) {
    if (this.width <= 0 || this.height <= 0 || !(radius >= 0)) return false;
    const r2 = radius * radius;
    const yMin = Math.max(Math.ceil(cy - radius), 0);
    const yMax = Math.min(Math.floor(cy + radius), this.height - 1);
    for (let iy = yMin; iy <= yMax; iy++) {
      const dy = iy - cy;
      const dxSpan = Math.sqrt(Math.max(0, r2 - dy * dy));
      const xMin = Math.max(Math.ceil(cx - dxSpan), 0);
      const xMax = Math.min(Math.floor(cx + dxSpan), this.width - 1);
      if (xMin > xMax) continue;
      const wxMin = xMin >> 4;
      const wxMax = xMax >> 4;
      const row = iy * this.stride;
      for (let wx = wxMin; wx <= wxMax; wx++) {
        const word = this.bits[row + wx];
        if (word === 0) continue;
        const bitMin = wx === wxMin ? xMin & 0xf : 0;
        const bitMax = wx === wxMax ? xMax & 0xf : 15;
        for (let b = bitMin; b <= bitMax; b++) {
          if ((word & (1 << b)) !== 0) return true;
        }
      }
    }
    return false;
  }
}

/**
 * Allocate a named map of `TileClass` bitsets for bootstrap or skirmish generation.
 * @param {number} width
 * @param {number} height
 * @param {readonly string[]} [names=DEFAULT_TILE_CLASSES]
 * @returns {Record<string, TileClass>}
 */
export function createTileClassSet(width, height, names = DEFAULT_TILE_CLASSES) {
  /** @type {Record<string, TileClass>} */
  const set = Object.create(null);
  for (let i = 0; i < names.length; i++) {
    set[names[i]] = new TileClass(width, height);
  }
  return set;
}
