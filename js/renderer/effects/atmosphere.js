/**
 * Atmosphere Overlay Renderer (render-only; never mutates simulation state).
 * Renders world-space night window lights & vehicle headlights, screen-space dawn/dusk/night
 * ambient tinting, and deterministic animated weather particles (rain, snow, fog, winter blizzard).
 * No imports from js/ui/.
 */


/**
 * Render the atmosphere overlay: world-space night building lights & car headlights,
 * screen-space ambient lighting tint, and dynamic weather particles.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} game Game instance or state object
 * @param {any} heights Heights helper (optional)
 * @param {{x0:number,x1:number,y0:number,y1:number}|null} range Visible tile range
 * @param {{width?:number,height?:number,dpr?:number,dayNight?:boolean,weather?:boolean}|null} [viewport=null]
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
