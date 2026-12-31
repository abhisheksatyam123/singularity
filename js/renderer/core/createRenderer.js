/**
 * Renderer entry point: creates the WebGPU-only 2D-sprite isometric renderer (js/gpu2d/Gpu2DRenderer.js).
 *
 * Frame flow: game loop calls renderer.render(dt, opts) -> Gpu2DRenderer updates TerrainGpuPass, NetworkGpuPass,
 * cached 16x16 ground / 8x8 object chunk textures, vehicle/city atlases, and WorldInstancer (civWorldLayer.js
 * submits campaign units, buildings, flora, deposits, and effects), then BaseOverlayRenderer draws the transparent
 * 2D HUD/overlay canvas (labels, rings, bars, ghosts, projectiles, marquee). 2D canvas is used only for sprite
 * baking, UI previews, minimap, and that overlay — never as a world fallback.
 */

/**
 * Create the WebGPU 2D-Sprite renderer attached to `canvas`.
 * @param {HTMLCanvasElement} canvas
 * @param {any} game
 * @param {any} [opts]
 * @returns {Promise<any>} RendererApi
 */
export async function createRenderer(canvas, game, opts = {}) {
  const mod = await import('../../gpu2d/Gpu2DRenderer.js');
  return await mod.createGpu2DRenderer(canvas, game, opts);
}
