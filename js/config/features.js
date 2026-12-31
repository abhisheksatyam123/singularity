/**
 * Code-level feature flags for whole systems that can be toggled across every play style.
 * Distinct from per-game settings (`simulation/core/settings.js`), which live inside save state.
 * Shipped defaults are frozen; tests override them with `setFeatures()` and restore with `resetFeatures()`.
 */

/** Shipped defaults (focus mode, plus steepLand, viaducts, waterLevels and blueprints). Frozen; use setFeatures() to override. */
export const DEFAULT_FEATURES = Object.freeze({
  metro: false,
  trams: false,
  townAuthorityRefusal: false,
  blueprints: true,
  steepLand: true,
  viaducts: true,
  waterLevels: true,
});

/** Live flags (mutable only through setFeatures / resetFeatures). */
const FEATURES = { ...DEFAULT_FEATURES };

/** @param {string} id @returns {boolean} true when the feature is switched on */
export function featureOn(id) {
  return FEATURES[id] === true;
}

/** Override flags (tests, tools). Unknown ids are ignored. @param {Record<string, boolean>} patch */
export function setFeatures(patch) {
  for (const k of Object.keys(patch || {})) if (k in DEFAULT_FEATURES) FEATURES[k] = patch[k] === true;
}

/** Back to the shipped defaults. */
export function resetFeatures() {
  Object.assign(FEATURES, DEFAULT_FEATURES);
}
