/**
 * Paints pixel-art pictures into the sprite atlas on the GPU. The CPU only hands over the art itself: one byte per
 * pixel (the character code of the art row) and a palette of 128 colours. All pictures asked for in a frame are painted
 * by one instanced draw per atlas page, before the frame that shows them; no canvas and no image upload is involved.
 */

/** Palette entries: art rows use plain ASCII characters. */
export const PALETTE_SIZE = 128;
const EMPTY = '.'.charCodeAt(0);
const WORDS_PER_PICTURE = 6; // x, y, w, h, first code, palette

const WGSL = /* wgsl */ `
@group(0) @binding(0) var<storage, read> codes: array<u32>;
@group(0) @binding(1) var<storage, read> palettes: array<u32>;
struct Out { @builtin(position) pos: vec4f, @location(0) @interpolate(flat) rect: vec4u, @location(1) @interpolate(flat) at: vec2u };
@vertex fn vs(@builtin(vertex_index) i: u32, @location(0) rect: vec4u, @location(1) at: vec2u) -> Out {
  let corner = vec2f(f32(i & 1u), f32(i >> 1u));
  let p = (vec2f(rect.xy) + corner * vec2f(rect.zw)) / ATLAS;
  return Out(vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0), rect, at);
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
  let p = vec2u(in.pos.xy) - in.rect.xy;
  let i = in.at.x + p.y * in.rect.z + p.x;
  let code = (codes[i >> 2u] >> ((i & 3u) * 8u)) & 0x7fu;
  return unpack4x8unorm(palettes[in.at.y * 128u + code]);
}`;

/** '#rrggbb' as the bytes r, g, b, 255 of a little-endian word; null for any other notation. */
export function packColour(colour) {
  const m = /^#([0-9a-f]{6})$/i.exec(colour || '');
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return (0xff000000 | (v & 0xff) << 16 | (v & 0xff00) | v >> 16) >>> 0;
}

/** Art rows as one byte per pixel, padded to w; null when a character is outside ASCII. */
export function artCodes(rows, w = Math.max(...rows.map((r) => r.length))) {
  const codes = new Uint8Array(w * rows.length).fill(EMPTY);
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y], n = Math.min(w, row.length);
    for (let x = 0; x < n; x++) {
      const c = row.charCodeAt(x);
      if (c >= PALETTE_SIZE) return null;
      codes[y * w + x] = c;
    }
  }
  return codes;
}

/** 128 packed colours from colourOf(character); characters without a colour stay transparent. Null: not paintable here. */
export function artPalette(colourOf) {
  const out = new Uint32Array(PALETTE_SIZE);
  for (let c = 33; c < PALETTE_SIZE; c++) {
    const colour = c === EMPTY ? null : colourOf(String.fromCharCode(c));
    if (!colour) continue;
    const packed = packColour(colour);
    if (packed === null) return null;
    out[c] = packed;
  }
  return out;
}

/** The pixels the shader produces, for tests and for devices without a painter: RGBA bytes. */
export function paintedPixels({ codes, palette }) {
  const px = new Uint32Array(codes.length);
  for (let i = 0; i < codes.length; i++) px[i] = palette[codes[i] & 0x7f];
  return new Uint8Array(px.buffer);
}

export class SpritePainter {
  constructor(device, atlasSize) {
    this.device = device;
    this.atlasSize = atlasSize;
    this.queue = []; // { page, x, y, art }
    this.painted = 0;
    this.pipeline = null;
    this.buffers = {};
  }

  add(slot, art) { this.queue.push({ page: slot.page, x: slot.x, y: slot.y, w: slot.w, h: slot.h, art }); }
  /** The page is packed anew: what still waits for it must not land on top of its next pictures. */
  dropPage(page) { this.queue = this.queue.filter((q) => q.page !== page); }
  clear() { this.queue.length = 0; }

  _buffer(name, bytes, usage) {
    const old = this.buffers[name];
    if (old && old.size >= bytes) return old;
    old?.destroy();
    let size = old?.size || 1 << 16;
    while (size < bytes) size *= 2;
    return (this.buffers[name] = this.device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST }));
  }

  _pipeline() {
    if (this.pipeline) return this.pipeline;
    const module = this.device.createShaderModule({ code: WGSL.replace('ATLAS', this.atlasSize.toFixed(1)) });
    return (this.pipeline = this.device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: WORDS_PER_PICTURE * 4, stepMode: 'instance', attributes: [
        { shaderLocation: 0, offset: 0, format: 'uint32x4' }, { shaderLocation: 1, offset: 16, format: 'uint32x2' }] }] },
      fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
      primitive: { topology: 'triangle-strip' },
    }));
  }

  /** Paint everything asked for since the last call. Submitted at once, so it precedes the frame that samples it. */
  flush(texture) {
    const queue = this.queue;
    if (!queue.length || !texture) return 0;
    this.queue = [];
    queue.sort((a, b) => a.page - b.page); // stable: later pictures of a page stay later
    const palettes = new Map();
    let bytes = 0;
    for (const q of queue) {
      bytes += q.art.codes.length;
      if (!palettes.has(q.art.palette)) palettes.set(q.art.palette, palettes.size);
    }
    const codes = new Uint8Array((bytes + 3) & ~3), rects = new Uint32Array(queue.length * WORDS_PER_PICTURE);
    const colours = new Uint32Array(palettes.size * PALETTE_SIZE);
    for (const [palette, i] of palettes) colours.set(palette, i * PALETTE_SIZE);
    let at = 0;
    queue.forEach((q, i) => {
      codes.set(q.art.codes, at);
      rects.set([q.x, q.y, q.w, q.h, at, palettes.get(q.art.palette)], i * WORDS_PER_PICTURE);
      at += q.art.codes.length;
    });
    const d = this.device, pipeline = this._pipeline();
    const codeBuffer = this._buffer('codes', codes.length, GPUBufferUsage.STORAGE);
    const colourBuffer = this._buffer('colours', colours.byteLength, GPUBufferUsage.STORAGE);
    const rectBuffer = this._buffer('rects', rects.byteLength, GPUBufferUsage.VERTEX);
    d.queue.writeBuffer(codeBuffer, 0, codes);
    d.queue.writeBuffer(colourBuffer, 0, colours);
    d.queue.writeBuffer(rectBuffer, 0, rects);
    const group = d.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: codeBuffer } }, { binding: 1, resource: { buffer: colourBuffer } }] });
    const encoder = d.createCommandEncoder();
    for (let i = 0; i < queue.length;) {
      let end = i;
      while (end < queue.length && queue[end].page === queue[i].page) end++;
      const pass = encoder.beginRenderPass({ colorAttachments: [{
        view: texture.createView({ dimension: '2d', baseArrayLayer: queue[i].page, arrayLayerCount: 1 }), loadOp: 'load', storeOp: 'store' }] });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.setVertexBuffer(0, rectBuffer);
      pass.draw(4, end - i, 0, i);
      pass.end();
      i = end;
    }
    d.queue.submit([encoder.finish()]);
    this.painted += queue.length;
    return queue.length;
  }

  destroy() {
    this.clear();
    for (const b of Object.values(this.buffers)) b.destroy();
    this.buffers = {};
  }
}
