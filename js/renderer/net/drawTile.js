/**
 * Per-tile driver of the smooth net renderer: draws the road and rail ribbons (net/index.js spans)
 * touching tile (x,y). Called from groundCache for every tile right after drawTransport.
 * Ribbons are drawn unclipped with a one-point overlap at span ends: a tile that spills onto a
 * neighbour redraws the same span there, so the neighbour's ground never hides a ribbon.
 * Ported from OpenLoco (MIT) track/road layering; geometry is our own (see r6-contract.md).
 */
import { getNet } from './index.js';
import { netActive } from './state.js';
import { packActive } from '../pack/state.js';
import { netTileSprite, netTexReady } from './texTile.js';
import { drawSloped } from '../terrain/slope.js';

/**
 * True when the net draws this tile's road (or rail) surface, so the old per-tile sprite must
 * be skipped (node tiles keep their sprites). Tiles with both road and rail are nodes.
 * @param {any} map
 * @param {any} tile
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function netDrawsSurface(map, tile, x, y) {
  if (!map || !netActive()) return false;
  const road = tile.road | 0, rail = tile.tunnel ? 0 : (tile.rail | 0);
  if (road && rail) return false;
  if (road) return getNet(map, 'road').covered[y * map.width + x] === 1;
  if (rail) {
    if ((tile.trk | 0) >= 2) return false; // high-speed viaduct (Monorail/Maglev) never renders as ground ballast
    return getNet(map, 'rail').covered[y * map.width + x] === 1;
  }
  return false;
}

/**
 * Draw the net ribbons of tile (x,y).
 * @param {CanvasRenderingContext2D} ctx world-space context (same origin as groundCache)
 * @param {{width:number,height:number,tiles:any[]}} map
 * @param {number} x
 * @param {number} y
 * @param {number} sx flat tile centre x (unused: screen is computed from tile coords)
 * @param {number} sy flat tile centre y (unused)
 * @param {{surfaceH:(fx:number,fy:number)=>number}} heights Heights instance
 */
export function drawNetTile(ctx, map, x, y, sx, sy, heights) {
  if (!netActive()) return;
  const i = y * map.width + x;
  // High-speed track (Monorail trk=2, Maglev trk=3) is drawn as an elevated viaduct in renderer.js:
  // never paint plain wooden-sleeper ballast via texTile.js when no road or plain-rail span touches this tile.
  const rList = getNet(map, 'road').byTile[i];
  if (!rList) {
    const railNet = getNet(map, 'rail');
    const gList = railNet.byTile[i];
    if (gList && gList.every((sp) => (railNet.edges[sp.e].trk | 0) >= 2)) return;
  }
  // straight road/rail texture (OpenGFX, or procedural) bent along the smooth centreline
  const s = netTileSprite(map, x, y, packActive() && netTexReady());
  if (s) drawSloped(ctx, s, sx, sy, heights.tileCorners(x, y));
}
