/**
 * Shared emissive-strength accessor read by sprites/construction.js and terrain/objects.js.
 * Currently never written, so getLastEmissiveStrength() always returns null.
 */

let lastEmissiveStrength = null;

/** @returns {number|null} */
export function getLastEmissiveStrength() {
  return lastEmissiveStrength;
}

