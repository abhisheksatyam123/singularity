/** Light the composited world: every pixel keeps its own colour and is multiplied by the light that reaches it
 * (sky in the shaded planes, sun or moon on the bright ones, plus nearby fires and lamps). HUD and selection art stay
 * ungraded. Lamps add up in a float target, so two fires overlap like real light. Water is marked by scene alpha < 1
 * (terrainGpu.js) and also mirrors the sky. */
import { FLOATS_PER_LIGHT } from '../renderer/civ/settlementLights.js';

const LIGHTING_SHADER = /* wgsl */ `
struct Grade {
  power: vec4f, // lamps, colour kept, vignette
  shade: vec4f, // light in the shaded planes
  sun: vec4f,   // light on the planes facing the sun or moon
  haze: vec4f,  // air light, strongest in the shade
  water: vec4f, // mirrored sky colour, strength
  view: vec4f,  // CSS size and snapped camera offset
};
@group(0) @binding(0) var<uniform> g: Grade;
@group(0) @binding(1) var scene: texture_2d<f32>;
@group(0) @binding(2) var lights: texture_2d<f32>;

struct Lamp {
  @location(0) at: vec4f,    // source x, y (CSS px), ground reach, height of the flame above the ground
  @location(1) color: vec4f, // rgb with power, side an opening faces: -1 left, 1 right, 0 open fire, 2..9 a beam in direction 0..7 (0 north, clockwise)
  @location(2) hole: vec4f,  // lit opening: centre offset x, y and half size
};
struct LampOut {
  @builtin(position) pos: vec4f,
  @location(0) d: vec2f,
  @location(1) @interpolate(flat) at: vec4f,
  @location(2) @interpolate(flat) color: vec4f,
  @location(3) @interpolate(flat) hole: vec4f,
};
@vertex fn vs_lamp(@builtin(vertex_index) i: u32, l: Lamp) -> LampOut {
  let d = (vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0) * vec2f(l.at.z, l.at.z * 0.72 + l.at.w);
  let p = (l.at.xy + g.view.zw + d) / g.view.xy;
  return LampOut(vec4f(p * vec2f(2,-2) + vec2f(-1,1), 0, 1), d, l.at, l.color, l.hole);
}
@fragment fn fs_lamp(v: LampOut) -> @location(0) vec4f {
  let reach = v.at.z;
  let side = v.color.w;
  // The ground is seen at 2:1. Above the foot of the light we mostly see upright faces turned towards it.
  let ground = v.d - vec2f(0.0, v.at.w);
  var q = length(vec2f(ground.x, ground.y * select(1.85, 1.45, ground.y < 0.0))) / reach;
  var aim = 1.0;
  if (side > 1.5) {
    let turn = (side - 2.0) * 0.785398;
    let g2 = vec2f(ground.x, ground.y * 1.85) / reach;
    let ahead = dot(g2, vec2f(sin(turn), -cos(turn)));
    let off = abs(dot(g2, vec2f(cos(turn), sin(turn))));
    aim = smoothstep(-0.03, 0.10, ahead) * (1.0 - smoothstep(0.30, 0.75, off / (max(ahead, 0.0) + 0.16)));
    q = length(g2) * 0.9;
  } else if (side != 0.0) {
    // A door or window throws its light forwards along the tile axis, not back through its own wall.
    let forward = dot(ground, vec2f(side * 0.894, 0.447)) / reach;
    aim = smoothstep(-0.10, 0.22, forward);
    q = q * mix(1.35, 0.92, smoothstep(0.0, 0.5, forward));
  }
  let edge = max(0.0, 1.0 - q * q);
  let pool = edge * edge / (1.0 + 7.0 * q * q) * aim;
  // Small halo on whatever stands right at the flame.
  let near = max(0.0, 1.0 - length(v.d) / (reach * 0.30));
  let fall = clamp(pool + 0.30 * near * near, 0.0, 1.0);
  // Firelight reddens as it fades: blue is lost first.
  let light = v.color.rgb * pow(vec3f(fall), vec3f(0.88, 1.0, 1.16));
  var open = 0.0;
  if (v.hole.z > 0.0) {
    if (side != 0.0 && side < 1.5) {
      // Soft arched glow inside a doorway or window: never a sharp rectangle.
      let u = (v.d - v.hole.xy) / max(v.hole.zw, vec2f(1.0));
      let oval = length(vec2f(u.x * 1.05, (u.y - 0.14) * 0.96));
      open = (1.0 - smoothstep(0.24, 1.0, oval)) * smoothstep(-1.05, 0.35, u.y);
    } else {
      let box = abs(v.d - v.hole.xy) - v.hole.zw;
      open = 1.0 - smoothstep(-1.0, 0.6, max(box.x, box.y));
    }
  }
  return vec4f(light, open);
}

struct Vertex { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs_world(@builtin(vertex_index) i: u32) -> Vertex {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Vertex(vec4f(p * vec2f(2,-2) + vec2f(-1,1), 0, 1), p);
}
// Straight up to 0.72, then a soft shoulder instead of a hard clipped disc.
fn shoulder(c: vec3f) -> vec3f {
  let over = max(c - 0.72, vec3f(0));
  return min(c, vec3f(0.72)) + 0.28 * (1.0 - exp(-over / 0.28));
}
@fragment fn fs_world(v: Vertex) -> @location(0) vec4f {
  let pixel = vec2i(v.pos.xy);
  let texel = textureLoad(scene, pixel, 0);
  let y = dot(texel.rgb, vec3f(0.26, 0.63, 0.11));
  let facing = smoothstep(0.24, 0.72, y);
  let base = mix(vec3f(y), texel.rgb, g.power.y);
  var rgb = base * mix(g.shade.rgb, g.sun.rgb, facing) + g.haze.rgb * (1.0 - 0.6 * facing);
  let wet = 1.0 - texel.a;
  let mirror = smoothstep(0.04, 0.40, wet) * g.water.w;
  let glint = smoothstep(0.42, 0.95, wet) * g.water.w;
  rgb = mix(rgb, g.water.rgb * (0.62 + 0.75 * y), 0.62 * mirror) + g.water.rgb * 0.85 * glint;
  if (g.power.x > 0.0) {
    let lamp = textureLoad(lights, pixel, 0);
    let light = lamp.rgb * g.power.x;
    // Next to a fire the eye adapts and the blue of the night steps back.
    rgb = rgb * (1.0 - 0.38 * min(1.0, light.r)) + mix(vec3f(y), texel.rgb, 0.92) * light;
    // The painted dark of a doorway catches warm interior light without turning into a flat block.
    let room = lamp.a * g.power.x * (1.0 - smoothstep(0.18, 0.40, y));
    let hue = light / max(max(light.r, light.g), max(light.b, 0.05));
    rgb = mix(rgb, hue * (0.50 + 0.85 * y), room * 0.68);
    rgb = rgb + texel.rgb * hue * lamp.a * g.power.x * smoothstep(0.42, 0.75, y) * 0.45;
  }
  let edge = v.uv * 2.0 - 1.0;
  return vec4f(shoulder(rgb) * (1.0 - g.power.z * smoothstep(0.45,2.0,dot(edge,edge))), 1);
}
`;

/** Per-device resources. Reuse both attachments until the drawing buffer changes. */
export function createWorldLighting(device, format) {
  const module = device.createShaderModule({ code: LIGHTING_SHADER });
  const add = { operation: 'add', srcFactor: 'one', dstFactor: 'one' };
  const max = { ...add, operation: 'max' };
  const lamps = device.createRenderPipeline({
    layout: 'auto', primitive: { topology: 'triangle-strip' },
    vertex: { module, entryPoint: 'vs_lamp', buffers: [{ arrayStride: FLOATS_PER_LIGHT * 4, stepMode: 'instance',
      attributes: [0, 1, 2].map((n) => ({ shaderLocation: n, offset: n * 16, format: 'float32x4' })) }] },
    fragment: { module, entryPoint: 'fs_lamp', targets: [{ format: 'rgba16float', blend: { color: add, alpha: max } }] },
  });
  const world = device.createRenderPipeline({
    layout: 'auto', vertex: { module, entryPoint: 'vs_world' },
    fragment: { module, entryPoint: 'fs_world', targets: [{ format }] },
  });
  const data = new Float32Array(24);
  const uniform = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const params = { binding: 0, resource: { buffer: uniform } };
  const lampGroup = device.createBindGroup({ layout: lamps.getBindGroupLayout(0), entries: [params] });
  let scene, mask, sceneView, maskView, worldGroup, instances, count;
  function prepare(width, height, frame) {
    if (scene?.width !== width || scene.height !== height) {
      scene?.destroy(); mask?.destroy();
      const opts = { size: [width, height], usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT };
      scene = device.createTexture({ ...opts, format });
      mask = device.createTexture({ ...opts, format: 'rgba16float' });
      sceneView = scene.createView(); maskView = mask.createView();
      worldGroup = device.createBindGroup({ layout: world.getBindGroupLayout(0), entries: [params,
        { binding: 1, resource: sceneView }, { binding: 2, resource: maskView }] });
    }
    const g = frame.lighting;
    // Skip the mask pass when unlit, and never sample last frame's lights.
    count = g.emissiveStrength > 0 && frame.lights ? frame.lights.length / FLOATS_PER_LIGHT : 0;
    data.set([count ? g.emissiveStrength : 0, g.saturation, g.vignetteAlpha]);
    let i = 4;
    for (const rgba of [g.shadeLight, g.sunLight, g.haze, g.water]) { data.set(rgba, i); i += 4; }
    data.set([frame.viewW, frame.viewH, frame.offX, frame.offY], i);
    device.queue.writeBuffer(uniform, 0, data);
    if (count) {
      if (!instances || instances.size < frame.lights.length * 4) {
        instances?.destroy();
        instances = device.createBuffer({ size: Math.max(4096, frame.lights.length * 8), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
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
