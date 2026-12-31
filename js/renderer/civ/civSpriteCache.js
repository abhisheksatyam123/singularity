/**
 * Level-of-Detail (LOD) unit sprite dispatcher for high-unit-count Civ+RTS views.
 *
 * At normal/close zoom (`zoom >= 0.55`), delegates to full procedural limb,
 * wheel, turret, oar, sail, and particle animations in `./civSprites.js`.
 *
 * At strategic zoomed-out distances (`zoom < 0.55`), renders an ultra-fast
 * strategic diamond/chevron silhouette with faction color, selection highlight,
 * and unsupplied warning indicator (~10x faster for 500-2,000+ units).
 */


export const CIV_UNIT_LOD_THRESHOLD = 0.55;


/**
 * Draw a civilization unit using automatic zoom-based Level-of-Detail (LOD).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} sx - Screen X coordinate
 * @param {number} sy - Screen Y coordinate
 * @param {number} zoom - Camera zoom scale
 * @param {object} unit - Unit state (`typeId`, `action`, `selected`, `supplied`, `animTick`)
 * @param {string} factionColor - Primary faction color
 * @param {number} [tick=0] - Global animation tick
 * @param {number} [lodThreshold=CIV_UNIT_LOD_THRESHOLD] - Zoom threshold below which strategic LOD is used
 * @param {number} [eraIndex] - Optional faction era index forwarded to `drawCivUnit`
 */
/**
 * Pose-time quantization step for distant/dense units (audit cheat #4).
 * 1 = full-rate animation (close-up, selected, generals/chieftains, dead).
 * Lower zoom relative to the (density-raised) threshold -> coarser steps:
 * the same final sprite is drawn, but frame/phase advance in 2- or 4-tick
 * buckets, so distant units reuse cached sprite frames instead of
 * recomputing a fresh continuous phase every frame. No vector substitutes.
 */
export function civUnitLodStep(zoom, lodThreshold = CIV_UNIT_LOD_THRESHOLD, unit = null) {
  if (!unit || unit.selected || unit.action === 'dead') return 1;
  const typeId = unit.typeId;
  if (typeId === 'general' || typeId === 'chieftain') return 1;
  const z = Number(zoom), th = Number(lodThreshold);
  if (!(z > 0) || !(th > 0) || z >= th) return 1;
  const ratio = z / th;
  return ratio < 0.6 ? 4 : 2;
}

