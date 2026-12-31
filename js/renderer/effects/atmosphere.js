/**
 * Toggle helpers for the day/night and weather overlay flags on a renderer instance.
 * Imported by js/ui/hud/cityHud.js and js/ui/windows/city/constructionManager.js.
 */

/**
 * Toggle the day/night overlay on a renderer instance.
 * @param {any} renderer
 * @returns {boolean} New enabled state
 */
export function toggleDayNight(renderer) {
  if (!renderer) return false;
  if (!renderer.overlay) renderer.overlay = {};
  renderer.overlay.dayNight = !renderer.overlay.dayNight;
  return renderer.overlay.dayNight;
}

/**
 * Toggle the dynamic weather overlay on a renderer instance.
 * @param {any} renderer
 * @returns {boolean} New enabled state
 */
export function toggleWeather(renderer) {
  if (!renderer) return false;
  if (!renderer.overlay) renderer.overlay = {};
  renderer.overlay.weather = !renderer.overlay.weather;
  return renderer.overlay.weather;
}
