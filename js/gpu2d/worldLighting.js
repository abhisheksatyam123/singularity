/** Grade the composited world, not individual layers: shadows, terrain and
 * sprites see the same lights, while HUD and selection art remain ungraded.
 * A two-channel mask stores the strongest incident light and its small core.
 * Instanced quads keep the cost local even in towns with hundreds of lamps. */
const LIGHTING_SHADER = /* wgsl */ `
struct Grade {
  weights: vec4f, // twilight, moonlight, lamp power, vignette
  sky: vec4f,
  shadow: vec4f,
  bounce: vec4f,
  key: vec4f,
  white: vec4f,
  view: vec4f, // CSS size and snapped camera offset
};
@group(0) @binding(0) var<uniform> g: Grade;
@group(0) @binding(1) var scene: texture_2d<f32>;
@group(0) @binding(2) var lights: texture_2d<f32>;
struct Vertex { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) strength: f32 };

@vertex fn vs_lamp(@builtin(vertex_index) i: u32, @location(0) lamp: vec4f) -> Vertex {
  let uv = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0;
  let p = (lamp.xy + g.view.zw + uv * lamp.z * vec2f(1.0, 0.72)) / g.view.xy;
  return Vertex(vec4f(p * vec2f(2,-2) + vec2f(-1,1), 0, 1), uv, lamp.w);
}
@fragment fn fs_lamp(v: Vertex) -> @location(0) vec4f {
  let d = length(v.uv);
  let pool = (1.0 - smoothstep(0.0, 1.0, d)) * v.strength;
  let core = (1.0 - smoothstep(0.015, 0.075, length(v.uv * vec2f(1.35, 0.8)))) * v.strength;
  return vec4f(pool, core, 0, 1);
}

@vertex fn vs_world(@builtin(vertex_index) i: u32) -> Vertex {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Vertex(vec4f(p * vec2f(2,-2) + vec2f(-1,1), 0, 1), p, 1);
}
@fragment fn fs_world(v: Vertex) -> @location(0) vec4f {
  let pixel = vec2i(v.pos.xy);
  let src = textureLoad(scene, pixel, 0).rgb;
  let luma = vec3f(0.26, 0.63, 0.11);
  let y = dot(src, luma);
  let lit = smoothstep(0.26, 0.72, y);
  let warm = clamp((src.r - src.b) * 1.7, 0.0, 1.0);
  // Daylight: soften local chroma, cool the occluded planes, lift sunlit ones.
  let base = mix(vec3f(y), src, 0.82);
  let day = base * mix(vec3f(0.91,0.97,1.04), vec3f(1.08,1.04,0.99), lit)
          + mix(g.sky.rgb, g.white.rgb, lit) * (0.065 - 0.04 * lit);
  let twilight = g.weights.x;
  let night = g.weights.y;
  let daylight = max(0.0, 1.0 - twilight - night);
  let fill = mix(g.shadow.rgb, g.sky.rgb, y);
  // Low sun lights the material rather than replacing it with a value ramp.
  // Sky reaches the shaded planes; the last warm light stays on bright edges.
  let exposure = smoothstep(0.19, 0.72, y + 0.05 * warm - 0.25 * night);
  let shade = base * (0.27 + 0.65 * g.sky.rgb) + 0.32 * fill;
  let directSun = base * (0.32 + 0.88 * g.key.rgb) + 0.075 * g.key.rgb;
  let lowSun = mix(shade, directSun, exposure);
  let twilightLight = mix(lowSun, g.white.rgb, smoothstep(0.74, 1.0, y));
  // Moonlit materials vary in value and blue/violet hue, never in local green.
  let foliage = max(0.0, src.g - src.r);
  let water = max(0.0, src.b - src.r);
  let moon = fill + vec3f(0.38,0.47,0.31) * y*y*y
           + vec3f(0.19,0.008,0.038) * warm * y
           + vec3f(-0.22,0.02,0.31) * foliage + vec3f(0.03,0.10,0.48) * water;
  // When amber and blue overlap, follow the sky hue through the midtones
  // (cool teal at dawn, rose at sunset) instead of cancelling to grey.
  let skyTint = g.sky.rgb - vec3f(dot(g.sky.rgb, luma));
  let reflected = skyTint * (1.0 - exposure) * y * twilight * night;
  var rgb = day * daylight + twilightLight * twilight + moon * night + reflected;
  if (g.weights.z > 0.0) {
    let lamp = textureLoad(lights, pixel, 0).rg;
    // Fade in the whole pool: scaling the mask turned bright cores into
    // dark purple shadows while the lamps were coming on.
    let unlit = rgb;
    // Reflected light stays purple in the shadows. Only illuminated planes
    // traverse the red-magenta bridge to orange and a peach relative white.
    let bounce = mix(g.shadow.rgb, g.bounce.rgb, y * 1.30);
    let coral = mix(vec3f(0.60,0.13,0.31), g.key.rgb, smoothstep(0.22,0.68,y));
    let fire = mix(coral, g.white.rgb, smoothstep(0.58,0.96,y));
    rgb = mix(rgb, bounce, smoothstep(0.0,0.5,lamp.x) * 0.88);
    let direct = smoothstep(0.15,0.95,lamp.x) * smoothstep(0.12,0.49,y + warm*0.10);
    let bridge = mix(g.shadow.rgb, vec3f(0.87,0.23,0.40), y);
    rgb = mix(rgb, bridge, smoothstep(0.0,0.52,direct));
    rgb = mix(rgb, fire, smoothstep(0.18,1.0,direct));
    rgb = mix(unlit, mix(rgb, g.white.rgb, lamp.y), g.weights.z);
  }
  let edge = v.uv * 2.0 - 1.0;
  return vec4f(rgb * (1.0 - g.weights.w * smoothstep(0.45,2.0,dot(edge,edge))), 1);
}
`;

/** Per-device resources. Reuse both attachments until the drawing buffer changes. */
export function createWorldLighting(device, format) {
  const module = device.createShaderModule({ code: LIGHTING_SHADER });
  const max = { operation: 'max', srcFactor: 'one', dstFactor: 'one' };
  const lamps = device.createRenderPipeline({
    layout: 'auto', primitive: { topology: 'triangle-strip' },
    vertex: { module, entryPoint: 'vs_lamp', buffers: [{ arrayStride: 16, stepMode: 'instance',
      attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }] }] },
    fragment: { module, entryPoint: 'fs_lamp', targets: [{ format: 'rg8unorm', blend: { color: max, alpha: max } }] },
  });
  const world = device.createRenderPipeline({
    layout: 'auto', vertex: { module, entryPoint: 'vs_world' },
    fragment: { module, entryPoint: 'fs_world', targets: [{ format }] },
  });
  const data = new Float32Array(28);
  const uniform = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const params = { binding: 0, resource: { buffer: uniform } };
  const lampGroup = device.createBindGroup({ layout: lamps.getBindGroupLayout(0), entries: [params] });
  let scene, mask, sceneView, maskView, worldGroup, instances, count;
  function prepare(width, height, frame) {
    if (scene?.width !== width || scene.height !== height) {
      scene?.destroy(); mask?.destroy();
      const opts = { size: [width, height], usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT };
      scene = device.createTexture({ ...opts, format });
      mask = device.createTexture({ ...opts, format: 'rg8unorm' });
      sceneView = scene.createView(); maskView = mask.createView();
      worldGroup = device.createBindGroup({ layout: world.getBindGroupLayout(0), entries: [params,
        { binding: 1, resource: sceneView }, { binding: 2, resource: maskView }] });
    }
    const g = frame.lighting;
    // Skip the mask pass when unlit, and never sample last frame's lights.
    count = g.emissiveStrength > 0 && frame.lights ? frame.lights.length / 4 : 0;
    data.set([g.dusk, g.night, count ? g.emissiveStrength : 0, g.vignetteAlpha]);
    let i = 4;
    for (const rgb of [g.ambientRgb, g.shadowRgb, g.neutralWashRgb, g.keyLightRgb, g.contextualWhiteRgb]) {
      data[i++] = rgb[0]/255; data[i++] = rgb[1]/255; data[i++] = rgb[2]/255; i++;
    }
    data.set([frame.viewW, frame.viewH, frame.offX, frame.offY], 24);
    device.queue.writeBuffer(uniform, 0, data);
    if (count) {
      if (!instances || instances.size < count * 16) {
        instances?.destroy();
        instances = device.createBuffer({ size: Math.max(4096, count * 32), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      }
      device.queue.writeBuffer(instances, 0, new Float32Array(frame.lights));
    }
    return sceneView;
  }
  function render(encoder, output) {
    const begin = view => encoder.beginRenderPass({ colorAttachments: [
      { view, loadOp: 'clear', storeOp: 'store', clearValue: [0,0,0,0] }] });
    if (count) {
      const lightPass = begin(maskView);
      lightPass.setPipeline(lamps);
      lightPass.setBindGroup(0, lampGroup);
      lightPass.setVertexBuffer(0, instances);
      lightPass.draw(4, count);
      lightPass.end();
    }
    const pass = begin(output);
    pass.setPipeline(world);
    pass.setBindGroup(0, worldGroup);
    pass.draw(3);
    pass.end();
  }
  function destroy() { scene?.destroy(); mask?.destroy(); uniform.destroy(); instances?.destroy(); }
  return { prepare, render, destroy };
}
