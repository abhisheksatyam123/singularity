/**
 * OpenGFX water and shore ground (OpenTTD water_cmd.cpp DrawShoreTile, water_land.h,
 * SPR_SHORE_BASE = 4062.. in the OpenGFX original set, see sprites.h).
 * The temperate set ships 8 original shore sprites, measured against the pixels:
 *   4062 water on the bottom-left edge (our S neighbour), 4063 bottom-right (our E neighbour),
 *   4065 water on both bottom edges.
 * The top edges (our N and W neighbours) use the same sprites rotated by 180 degrees, which maps the
 * bottom edges onto the top edges of the diamond exactly.
 */
import '../core/iso.js';


/** Rotated-sprite cache: key "id|rot" -> canvas (64x31 image, origin at the sprite's own offset). */
const cache = new Map();
/** Drop cached shore sprites (the shared pack changed, e.g. toyland view swap). */
export function clearShoreCache() { cache.clear(); }

/**
 * Draw the shore ground of a land tile with water on some edges. Replaces the land ground sprite.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} mask EDGE_* bits of neighbouring water tiles
 * @param {number} sx flat tile centre x
 * @param {number} sy flat tile centre y
 * @param {number[]} c corner heights [hN,hE,hS,hW]
 * @returns {boolean} false when no shore sprite applies
 */
