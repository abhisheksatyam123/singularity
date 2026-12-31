/**
 * Pose-time LOD threshold and frame-quantization step for distant/dense Civ units.
 * Imported by civWorldLayer.js; keeps close-up, selected, dead, and hero units at full rate.
 */

export const CIV_UNIT_LOD_THRESHOLD = 0.55;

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

