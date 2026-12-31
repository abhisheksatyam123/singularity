/**
 * Heightmap import (pure, no DOM): RGBA pixels -> OpenTTD greyscale -> map height levels.
 * Mirrors OpenTTD heightmap.cpp: RGBToGreyscale (integer 0.299/0.587/0.114 weights, /65536),
 * the image is stretched over the map (nearest sample), 0 stays sea level and 1..255 map evenly onto 1..levels.
 * The image is stretched over the map by default (heightmapAspect 'stretch'); 'fit' (U5, opt-in) keeps the
 * image aspect, centres it and pads the rest with sea (OpenTTD's img_scale/padding, heightmap.cpp:353-365).
 * Heightmap rotation is opt-in (see HEIGHTMAP_ROTATIONS / rotateGrid below); 'none' keeps the historic
 * import path byte-for-byte.
 */

/**
 * Opt-in heightmap rotations/mirrors (OpenTTD's heightmap mirror/transpose mapping, U5). Values are a
 * dihedral set: the four rotations are built from transpose + flips, so each is an exact pixel mapping.
 * 'none' (the default) leaves the image untouched.
 * @type {readonly string[]}
 */
export const HEIGHTMAP_ROTATIONS = Object.freeze([
  'none', 'rot90', 'rot180', 'rot270', 'flipX', 'flipY', 'transpose', 'antiTranspose',
]);

/**
 * Rotate/mirror a height (or greyscale) grid. All transforms are exact pixel permutations; 90/270/transpose
 * swap the output dimensions. 'none' returns an unchanged copy.
 * @param {ArrayLike<number>} grid row-major width*height values
 * @param {number} width
 * @param {number} height
 * @param {string} [rotation] one of HEIGHTMAP_ROTATIONS
 * @returns {{values:Uint8Array,width:number,height:number}}
 */
export function rotateGrid(grid, width, height, rotation = 'none') {
  if (!HEIGHTMAP_ROTATIONS.includes(rotation)) throw new Error(`heightmap: unknown rotation '${rotation}'`);
  if (grid.length !== width * height) throw new Error('heightmap: pixel count does not match the size');
  if (rotation === 'none') return { values: Uint8Array.from(grid), width, height };
  const swap = rotation === 'rot90' || rotation === 'rot270' || rotation === 'transpose' || rotation === 'antiTranspose';
  const outW = swap ? height : width;
  const outH = swap ? width : height;
  const out = new Uint8Array(outW * outH);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      let sx = 0, sy = 0;
      switch (rotation) {
        case 'rot90': sx = y; sy = height - 1 - x; break;            // clockwise quarter turn
        case 'rot180': sx = width - 1 - x; sy = height - 1 - y; break;
        case 'rot270': sx = width - 1 - y; sy = x; break;            // counter-clockwise quarter turn
        case 'flipX': sx = width - 1 - x; sy = y; break;             // horizontal mirror
        case 'flipY': sx = x; sy = height - 1 - y; break;            // vertical mirror
        case 'transpose': sx = y; sy = x; break;                     // main-diagonal reflection
        case 'antiTranspose': sx = width - 1 - y; sy = height - 1 - x; break; // anti-diagonal reflection
      }
      out[y * outW + x] = grid[sy * width + sx];
    }
  }
  return { values: out, width: outW, height: outH };
}

