/**
 * Split-Tone Atmospheric Grading & Warm Emissive Key-Light Canvas 2D Pass.
 *
 * Pure Canvas 2D (zero DOM, zero Math.random, zero external state mutation).
 * Implements:
 *   1. `drawWarmEmissivePools` — world-space additive (`lighter`) warm light pools
 *      for active running trains/road vehicles (directional forward headlamp pools + rear red tailglows),
 *      culled to the visible tile range.
 *   2. `drawTimeOfDayColorGrade` — screen-space 4-layer Marco Bucci split-tone pass
 *      (cool ambient multiply foundation, directional warm soft-light key light, subtle
 *      soft-light harmony glaze, and multiply edge vignette).
 */


/** Most recent `emissiveStrength` observed from time-of-day grading (null if unset). */
let lastEmissiveStrength = null;

/** @returns {number|null} */
export function getLastEmissiveStrength() {
  return lastEmissiveStrength;
}

/**
 * Project a subtle, feathered headlight cone from the front of a vehicle onto the road or track.
 */

