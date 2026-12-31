/**
 * Unified WebGPU instanced world sprite renderer: ShelfAtlas, WORLD_SPRITE_WGSL shader, and WorldInstancer passes.
 *
 *  - ShelfAtlas: multi-page 2048x2048 texture-array packer (2px padding, up to 6 pages capped by maxTextureArrayLayers).
 *    Each drawable or SpritePainter art-code upload keeps its slot until evicted; pages touched this frame are pinned.
 *  - WORLD_SPRITE_WGSL: 64-byte (16 float) instances in shadow, upright sprite, and x-ray buffers (renderShadows /
 *    renderSprites / renderXray). Alpha markers 254/253/252 (teamMark) swap up to MAX_TEAMS=64 faction ramps in the shader.
 *  - Ground passes (TerrainGpuPass in terrainGpu.js, NetworkGpuPass in networkGpu.js) draw before these sprite passes.
 */

import { isPixelArtEnabled } from './pixelArt.js';
import { SpritePainter } from './spritePainter.js';

export const ATLAS_SIZE = 2048;
export const ATLAS_PAD = 2;
export const FLOATS_PER_INSTANCE = 16;
export const BYTES_PER_INSTANCE = FLOATS_PER_INSTANCE * 4;
export const SHADOW_SKEW_X = 0.45;
export const SHADOW_SCALE_Y = 0.36;
export const SHADOW_ALPHA = 0.38;
/** Largest |opts.shear| push() accepts (it is packed next to the mode in b.w, so it must stay well below 0.5). */
export const MAX_INSTANCE_SHEAR = 0.25;
/** Team colours the shader can tell apart; pictures of further teams are painted in their own colours. */
export const MAX_TEAMS = 64;
/** Colours per team: base, shade and light, marked in the atlas by alpha 254, 253 and 252 (see teamMark). */
const TEAM_TONES = 3;
/** Packed atlas colour that stands for tone 0..2 of whichever team the sprite is pushed with (opts.team). */
export const teamMark = (tone) => ((254 - tone) << 24 | 0x808080) >>> 0;

export const WORLD_SPRITE_WGSL = /* wgsl */ `
struct U {
  view: vec4<f32>,   // viewW, viewH (css px), offset added to screen anchors (css px)
  sun: vec4<f32>,    // shadow skew, length, opacity, cool fill
  snap: vec4<f32>,   // drawn pixels per art pixel (1 = the target has one pixel per art pixel), css px per art pixel
};
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var tex: texture_2d_array<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var<uniform> teams: array<vec4<f32>, ${MAX_TEAMS * TEAM_TONES}>;

struct VIn {
  @builtin(vertex_index) vi: u32,
  @location(0) a: vec4<f32>,    // ax, ay (screen anchor = ground baseline point), sw, sh
  @location(1) b: vec4<f32>,    // pivotX, pivotY (0..1), 128 * team + 4 * layer + 2 * fine + flipX, mode + shear (mode = round(w): 0 sprite, 1 shadow, 2 x-ray; shear = w - mode)
  @location(2) uv: vec4<f32>,   // u0, v0, u1, v1
  @location(3) tint: vec4<f32>, // sprite: r,g,b,alpha | shadow: skewX, scaleY, -, alpha
};
struct VOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) tint: vec4<f32>,
  @location(2) shadow: f32,
  @location(3) @interpolate(flat) layer: u32,
  @location(4) quad: vec2<f32>,                  // 0..1 inside the sprite; outside on the extra border
  @location(5) @interpolate(flat) coarse: u32,   // 1 = keep this sprite on the art pixel grid
  @location(6) @interpolate(flat) team: u32,     // 1.. = row of the team table, 0 = the picture has its own colours
};

@vertex
fn vs_main(in: VIn) -> VOut {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 1.0),
    vec2<f32>(0.0, 1.0), vec2<f32>(1.0, 0.0), vec2<f32>(1.0, 1.0));
  var cn = corners[in.vi];
  let flags = u32(in.b.z);
  let shadowMode = floor(in.b.w + 0.5) == 1.0;
  let coarse = u.snap.x > 1.5 && !shadowMode && (flags & 2u) == 0u;
  // One art pixel of border, so that whole art pixels are covered; fs_main cuts it back on the art grid.
  if (coarse) { cn = cn + (cn * 2.0 - 1.0) * u.snap.y / max(in.a.zw, vec2<f32>(0.001)); }
  let flip = (flags & 1u) != 0u;
  let cxu = select(cn.x, 1.0 - cn.x, flip);
  let pxn = select(in.b.x, 1.0 - in.b.x, flip);
  let lx = (cn.x - pxn) * in.a.z;
  let up = (in.b.y - cn.y) * in.a.w;          // height above the ground baseline (px)
  let mode = floor(in.b.w + 0.5);
  // per-instance horizontal shear about the ground baseline (tree wind): dx = shear * height, root fixed
  let shear = in.b.w - mode;
  var p = vec2<f32>(lx + up * shear, -up);
  // Mode -1 stores rotation in turns in the fractional part, preserving the 64-byte stride.
  if (mode < -0.5) {
    let angle = shear * 6.28318530718;
    let c = cos(angle); let sn = sin(angle);
    p = vec2<f32>(lx * c + up * sn, lx * sn - up * c);
  }
  if (mode > 0.5 && mode < 1.5) {
    // sheared + compressed silhouette lying on the ground plane (follows the sprite's own sway)
    p = vec2<f32>(lx + up * in.tint.x * u.sun.x + up * shear, up * in.tint.y * u.sun.y);
  }
  let s = vec2<f32>(in.a.x, in.a.y) + u.view.zw + p;
  var o: VOut;
  o.pos = vec4<f32>(s.x / u.view.x * 2.0 - 1.0, 1.0 - s.y / u.view.y * 2.0, 0.0, 1.0);
  o.uv = vec2<f32>(mix(in.uv.x, in.uv.z, cxu), mix(in.uv.y, in.uv.w, cn.y));
  o.tint = in.tint;
  o.shadow = mode;
  o.layer = (flags >> 2u) & 31u;
  o.team = flags >> 7u;
  o.quad = cn;
  o.coarse = select(0u, 1u, coarse);
  return o;
}

@fragment
fn fs_main(in: VOut) -> @location(0) vec4<f32> {
  // On a finer target every drawn pixel of an ordinary sprite takes the value at the centre of its art pixel.
  let ux = dpdx(in.uv); let uy = dpdy(in.uv); let qx = dpdx(in.quad); let qy = dpdy(in.quad);
  var uv = in.uv;
  if (in.coarse == 1u) {
    let d = (floor(in.pos.xy / u.snap.x) + 0.5) * u.snap.x - in.pos.xy;
    uv = uv + ux * d.x + uy * d.y;
    let q = in.quad + qx * d.x + qy * d.y;
    if (q.x < 0.0 || q.y < 0.0 || q.x >= 1.0 || q.y >= 1.0) { discard; }
  }
  var t = textureSampleLevel(tex, smp, uv, in.layer, 0.0);
  if (in.team > 0u && t.a > 0.985 && t.a < 0.998) {
    let tone = u32(round((1.0 - t.a) * 255.0)) - 1u;
    t = vec4<f32>(teams[(in.team - 1u) * 3u + min(tone, 2u)].rgb, 1.0);
  }
  if (in.shadow > 1.5) {
    // W14a x-ray ghost: the unit's own pixels lifted toward a light tint, drawn over whatever occludes it
    let a = t.a * in.tint.w;
    return vec4<f32>(mix(t.rgb, in.tint.xyz, 0.4) * a, a);
  }
  if (in.shadow > 0.5) {
    let a = t.a * in.tint.w * u.sun.z;
    let shade = mix(vec3f(0.08, 0.10, 0.05), vec3f(0.10, 0.14, 0.32), u.sun.w);
    return vec4f(shade * a, a);
  }
  // Crisp pixel-art sprite cutout & subtle 24-step palette quantization (preserves premultiplied RGB/alpha)
  if (t.a < 0.36) { discard; }
  var col = t.rgb / max(t.a, 0.001);
  col = col * in.tint.xyz;
  col = floor(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)) * 20.0 + 0.5) / 20.0;
  let a = in.tint.w;
  return vec4<f32>(col * a, a);
}
`;

/** Multi-page shelf packer; pictures given as art codes are painted by the GPU (spritePainter.js). The rest: GPU upload optional (device === null => pure JS, testable). */
export class ShelfAtlas {
  constructor(device = null, opts = {}) {
    this.device = device;
    this.size = opts.size || ATLAS_SIZE;
    this.pad = opts.pad ?? ATLAS_PAD;
    this.maxPages = Math.min(opts.maxPages || 6, device?.limits?.maxTextureArrayLayers ?? Infinity);
    this.frame = 0; // bumped by WorldInstancer.beginFrame; pages touched this frame are never evicted
    this.pages = []; // { shelves:[{y,h,x}], nextY, used }; page index is the array layer
    this.texture = null;
    this.bindGroup = null;
    this._deferredTextures = [];
    this.slots = new Map();
    this.generation = 0;
    this.starved = false;
    this.epoch = 0; // changes whenever some kept slot may have lost its picture
    this.uploads = 0;
    this._scratch = null;
    this._unloading = false;
    this.painter = device ? new SpritePainter(device, this.size) : null;
  }

  get pageCount() { return this.pages.length; }
  get spriteCount() { return this.slots.size; }

  has(key) { return this.slots.has(key); }
  get(key) {
    const s = this.slots.get(key);
    if (s) { s.used = this.frame; const pg = this.pages[s.page]; if (pg) pg.used = this.frame; }
    return s || null;
  }

  /** Use a slot kept from an earlier frame without its key: false when its picture is gone. */
  touch(slot) {
    if (slot.gen !== this.generation) return false;
    slot.used = this.pages[slot.page].used = this.frame;
    return true;
  }

  /**
   * Start a frame. If the last one found every page in use, empty the page with the fewest pictures still in use: the
   * few that are get painted again, instead of every new picture taking the slow way round in every frame from now on.
   */
  nextFrame() {
    this.frame++;
    if (!this.starved) return;
    this.starved = false;
    const live = this.pages.map(() => 0);
    for (const s of this.slots.values()) if (this.frame - s.used < 60) live[s.page]++;
    const page = live.indexOf(Math.min(...live));
    if (page >= 0) { this.pages[page].used = -1; this._evictLru(); }
  }

  /** Evict the least-recently-used page not touched this frame so its space can be re-packed. Returns page index or -1. */
  _evictLru() {
    let best = -1, bestUsed = Infinity;
    for (let p = 0; p < this.pages.length; p++) {
      const u = this.pages[p].used ?? -1;
      if (u < this.frame && u < bestUsed) { bestUsed = u; best = p; }
    }
    if (best < 0) return -1;
    for (const [k, s] of this.slots) if (s.page === best) { this.slots.delete(k); s.gen = -1; } // slots kept by callers are void
    this.painter?.dropPage(best);
    this.epoch++;
    const pg = this.pages[best];
    pg.shelves = []; pg.nextY = this.pad; pg.used = this.frame;
    return best;
  }

  /** Reserve space (no upload). Returns the slot or null when it cannot fit in a page. */
  pack(key, w, h) {
    const hit = this.get(key);
    if (hit) return hit;
    w = Math.ceil(w); h = Math.ceil(h);
    const S = this.size, pad = this.pad;
    if (!(w > 0 && h > 0) || w + pad * 2 > S || h + pad * 2 > S) return null;
    const needH = h + pad;
    let best = null, bestWaste = Infinity;
    for (let p = 0; p < this.pages.length; p++) {
      const pg = this.pages[p];
      for (let i = 0; i < pg.shelves.length; i++) {
        const sh = pg.shelves[i];
        if (sh.h >= needH && sh.x + w + pad <= S) {
          const waste = sh.h - needH;
          if (waste < bestWaste) { bestWaste = waste; best = { pg, p, sh }; }
        }
      }
    }
    if (!best) {
      const shelfH = Math.min(S, Math.ceil(needH / 16) * 16);
      let pIdx = -1;
      for (let p = 0; p < this.pages.length; p++) {
        if (this.pages[p].nextY + shelfH <= S) { pIdx = p; break; }
      }
      if (pIdx < 0) {
        if (this.pages.length >= this.maxPages) {
          pIdx = this._evictLru();
          if (pIdx < 0) this.starved = true;
          if (pIdx < 0) return null; // every page is in use this frame
        } else {
          this.pages.push({ shelves: [], nextY: pad, used: this.frame });
          pIdx = this.pages.length - 1;
        }
      }
      const pg = this.pages[pIdx];
      const sh = { y: pg.nextY, h: shelfH, x: pad };
      pg.shelves.push(sh);
      pg.nextY += shelfH;
      best = { pg, p: pIdx, sh };
    }
    best.pg.used = this.frame;
    const x = best.sh.x, y = best.sh.y;
    best.sh.x += w + pad;
    const slot = { key, page: best.p, x, y, w, h, u0: x / S, v0: y / S, u1: (x + w) / S, v1: (y + h) / S, gen: this.generation, used: this.frame };
    this.slots.set(key, slot);
    return slot;
  }

  /** Pack + upload once. `source` is any drawable. Repeat keys cost nothing. */
  add(key, source, w, h) {
    const hit = this.get(key);
    if (hit) return hit;
    if (!w || !h) { w = source?.naturalWidth || source?.width || source?.videoWidth; h = source?.naturalHeight || source?.height || source?.videoHeight; }
    let slot = this.pack(key, w, h);
    if (!slot) return null; // full of this-frame sprites; never reset mid-frame (that blanked every unit)
    if (this.device && source && this._upload(slot, source) === false) {
      this.slots.delete(key); // not decoded / blank: do not poison the cache, retry later
      return null;
    }
    return slot;
  }

  /** Drop everything (atlas full / device lost). Bumps `generation` so stale slots can be detected. */
  reset() {
    if (this.texture) this._deferredTextures.push(this.texture);
    this.texture = null;
    this.bindGroup = null;
    this.pages = [];
    this.slots.clear();
    this.painter?.clear();
    this.generation++;
    this.epoch++;
  }

  /** Stop all future WebGPU uploads/destroys without mutating live resources during Firefox teardown. */
  markUnloading() {
    this._unloading = true;
    this.device = null;
    this.reset();
    this.painter = null;
    this._deferredTextures.length = 0;
  }

  /** Called after frame submission, never while a pass could still reference an old view. */
  flushDeferred() {
    for (const tex of this._deferredTextures) tex.destroy();
    this._deferredTextures.length = 0;
  }

  dispose() {
    if (this._unloading) return;
    this.reset();
    this.flushDeferred();
    this.painter?.destroy();
    this.painter = null;
    this.device = null;
  }

  /** Shared array; callers address page p at origin.z = p. Grows lazily, not 96 MiB up front. */
  pageTexture(p) {
    if (this._unloading || !this.device || !this.pages[p]) return null;
    const old = this.texture;
    if (old && p < old.depthOrArrayLayers) return old;
    // Exactly one layer per page: growth happens at most maxPages - 1 times, and phones keep no spare 16 MiB layers.
    const layers = this.pageCount;
    const tex = this.device.createTexture({
      size: [this.size, this.size, layers], format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC |
        GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    if (old) {
      // Queue order: preserve all previous uploads before writing the new layer or drawing this frame.
      const encoder = this.device.createCommandEncoder();
      encoder.copyTextureToTexture({ texture: old }, { texture: tex }, [this.size, this.size, old.depthOrArrayLayers]);
      this.device.queue.submit([encoder.finish()]);
      this._deferredTextures.push(old);
    }
    this.bindGroup = null;
    this.texture = tex;
    return tex;
  }

  /**
   * Upload one sprite. Canvas sources use copyExternalImageToTexture (works on WebKit).
   * Anything else (HTMLImageElement/SVG, ImageBitmap...) is rasterised through a 2D
   * scratch canvas, alpha-checked, premultiplied and uploaded with aligned writeTexture:
   * WebKit WebGPU uploads blank pixels / throws for SVG images. Returns false if the
   * source has no visible pixels yet (undecoded) so the caller can retry later.
   */
  _upload(slot, source) {
    if (this._unloading || !this.device) return false;
    const tex = this.pageTexture(slot.page);
    if (!tex) return false;
    if (source.codes) {
      this.painter.add(slot, source);
      this.uploads++;
      return true;
    }
    const q = this.device.queue;
    // Apple mobile WebKit silently uploads blank pixels for canvas sources via copyExternalImageToTexture;
    // fall through to the rasterised writeTexture path there (same guard as webgpuBackend.js).
    const appleMobileWebKit = /iP(hone|ad|od)|CriOS|FxiOS|EdgiOS|OPiOS/.test(globalThis.navigator?.userAgent || '');
    const isCanvas = !appleMobileWebKit && ((typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) ||
      (typeof OffscreenCanvas !== 'undefined' && source instanceof OffscreenCanvas));
    if (isCanvas && source.width === slot.w && source.height === slot.h) {
      try {
        q.copyExternalImageToTexture({ source }, { texture: tex, origin: [slot.x, slot.y, slot.page], premultipliedAlpha: true }, [slot.w, slot.h]);
        this.uploads++;
        return true;
      } catch { /* fall through to raster path */ }
    }
    try {
      const w = slot.w, h = slot.h;
      const cv = this._scratch || (this._scratch = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas'));
      cv.width = w; cv.height = h;
      const c = cv.getContext('2d', { willReadFrequently: true });
      c.clearRect(0, 0, w, h);
      c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
      c.drawImage(source, 0, 0, w, h);
      const px = c.getImageData(0, 0, w, h).data;
      const bpr = Math.ceil((w * 4) / 256) * 256;
      const out = new Uint8Array(bpr * h);
      let any = false;
      for (let y = 0; y < h; y++) {
        let si = y * w * 4, di = y * bpr;
        for (let x = 0; x < w; x++, si += 4, di += 4) {
          const a = px[si + 3];
          if (a) {
            any = true;
            out[di] = Math.round(px[si] * a / 255);
            out[di + 1] = Math.round(px[si + 1] * a / 255);
            out[di + 2] = Math.round(px[si + 2] * a / 255);
            out[di + 3] = a;
          }
        }
      }
      if (!any) return false;
      q.writeTexture({ texture: tex, origin: [slot.x, slot.y, slot.page] }, out, { bytesPerRow: bpr, rowsPerImage: h }, [w, h]);
      this.uploads++;
      return true;
    } catch { return false; }
  }
}

const XRAY_TINT = [0.82, 0.93, 1.0];
const XRAY_ALPHA = 0.62;

export class WorldInstancer {
  /** @param {GPUDevice|null} device @param {GPUTextureFormat} [format] */
  constructor(device = null, format = 'bgra8unorm', opts = {}) {
    this.device = device;
    this.format = format;
    this.atlas = new ShelfAtlas(device, opts.atlas || {});
    this.cap = opts.capacity || 4096;
    this.sp = new Float32Array(this.cap * FLOATS_PER_INSTANCE);
    this.sh = new Float32Array(this.cap * FLOATS_PER_INSTANCE);
    this.xr = new Float32Array(256 * FLOATS_PER_INSTANCE);
    this.spCount = 0; this.shCount = 0; this.xrCount = 0;
    this.lights = []; // visible settlement emitters packed as x, y, radius, power
    this.lastRect = { x: 0, y: 0, w: 0, h: 0 }; // screen quad of the most recent successful push() (for occlusion tests)
    this.active = false;
    this._frameGen = 0;
    this._invalid = false;
    this._unloading = false;
    this._deferredBuffers = [];
    this.stats = { instances: 0, shadows: 0, draws: 0, pages: 0, sprites: 0, uploads: 0 };
    this.buffer = null; this.bufBytes = 0;
    this.pipeline = null; this.uniformBuffer = null; this.sampler = null;
    this.uniforms = new Float32Array(12);
    this.teams = new Map(); // colour -> row + 1 of the team table
    this.teamTable = new Float32Array(MAX_TEAMS * TEAM_TONES * 4);
    this.teamBuffer = null;
    this._teamsChanged = false;
    /** Marked pixels must not be blended with their neighbours. */
    this._marksTeams = isPixelArtEnabled();
    /** Drawn pixels per art pixel this frame: 2 = sprites pushed with opts.fine show art pixels of half the size. */
    this.fineScale = 1;
    if (device) this._initGpu();
  }

  _initGpu() {
    const d = this.device;
    const module = d.createShaderModule({ code: WORLD_SPRITE_WGSL });
    this.pipeline = d.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module, entryPoint: 'vs_main',
        buffers: [{
          arrayStride: BYTES_PER_INSTANCE, stepMode: 'instance',
          attributes: [0, 1, 2, 3].map((i) => ({ shaderLocation: i, offset: i * 16, format: 'float32x4' })),
        }],
      },
      fragment: {
        module, entryPoint: 'fs_main',
        targets: [{ format: this.format, blend: {
          color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        } }],
      },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    });
    this.uniformBuffer = d.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.teamBuffer = d.createBuffer({ size: this.teamTable.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const f = this._marksTeams ? 'nearest' : 'linear';
    this.sampler = d.createSampler({ magFilter: f, minFilter: f, addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  }

  /** Number to push a team's sprites with (opts.team); tones: its '#rrggbb' base, shade and light. 0: paint them in its colours. */
  teamNumber(colour, tones) {
    const known = this.teams.get(colour);
    if (known !== undefined) return known;
    const number = this._marksTeams && this.teams.size < MAX_TEAMS ? this.teams.size + 1 : 0;
    if (!number) return 0;
    tones.forEach((tone, i) => {
      const v = parseInt(tone.slice(1), 16);
      this.teamTable.set([(v >> 16) / 255, (v >> 8 & 255) / 255, (v & 255) / 255, 1], ((number - 1) * TEAM_TONES + i) * 4);
    });
    this.teams.set(colour, number);
    this._teamsChanged = true;
    return number;
  }

  /** Atlas lookup: packs + uploads `make()`'s drawable once per key. `make` returns {source,w,h}|null. */
  getSlot(key, make) {
    let s = this.atlas.get(key);
    if (s) return s;
    const m = make();
    if (!m || !m.source) return null;
    // Optional cap: downsample big bakes into a smaller slot (m.maxDim) to pack many more sprites per page.
    let w = m.w, h = m.h;
    if (m.maxDim && w > 0 && h > 0 && Math.max(w, h) > m.maxDim) {
      const k = m.maxDim / Math.max(w, h); w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
    }
    s = this.atlas.add(key, m.source, w, h);
    return s;
  }

  /** A frame is a UV view, not another allocation in the atlas. Touch the sheet on each use for LRU safety. */
  getSheetFrame(key, source, frame) {
    const { x, y, w, h } = frame;
    if (!(w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= source.width && y + h <= source.height)) return null;
    const sheet = this.getSlot(key, () => ({ source, w: source.width, h: source.height }));
    if (!sheet) return null;
    const size = this.atlas.size, left = sheet.x + x, top = sheet.y + y;
    return { page: sheet.page, gen: sheet.gen, u0: left / size, v0: top / size, u1: (left + w) / size, v1: (top + h) / size };
  }

  beginFrame() {
    if (this._unloading) return;
    this.atlas.nextFrame();
    this.lights.length = 0;
    this.spCount = 0; this.shCount = 0; this.xrCount = 0;
    this._frameGen = this.atlas.generation;
    this._invalid = false;
    this.active = true;
  }

  _grow(arrName, need) {
    const cur = this[arrName];
    if (need * FLOATS_PER_INSTANCE <= cur.length) return;
    let n = cur.length / FLOATS_PER_INSTANCE;
    while (n < need) n *= 2;
    const nx = new Float32Array(n * FLOATS_PER_INSTANCE);
    nx.set(cur);
    this[arrName] = nx;
  }

  /** What was pushed since the given counts, to be drawn again unchanged in later frames (see replay). */
  record(spFrom, shFrom) {
    const F = FLOATS_PER_INSTANCE, sp = this.sp.slice(spFrom * F, this.spCount * F), sh = this.sh.slice(shFrom * F, this.shCount * F);
    const pages = new Set();
    for (const a of [sp, sh]) for (let i = 6; i < a.length; i += F) pages.add((a[i] >> 2) & 31);
    return { sp, sh, pages: [...pages], epoch: this.atlas.epoch, rect: { ...this.lastRect } };
  }
  /** False when a picture is gone: draw it anew. */
  replay(r) {
    if (!this.active || r.epoch !== this.atlas.epoch) return false;
    for (const p of r.pages) this.atlas.pages[p].used = this.atlas.frame;
    const F = FLOATS_PER_INSTANCE, ns = r.sp.length / F, nh = r.sh.length / F;
    this._grow('sp', this.spCount + ns);
    this._grow('sh', this.shCount + nh);
    this.sp.set(r.sp, this.spCount * F);
    this.sh.set(r.sh, this.shCount * F);
    this.spCount += ns;
    this.shCount += nh;
    Object.assign(this.lastRect, r.rect);
    return true;
  }

  _write(arr, idx, o) { for (let i = 0; i < 16; i++) arr[idx + i] = o[i]; }

  /**
   * Push one sprite (upright) and, unless opts.shadow === false, its sheared silhouette shadow.
   * (ax, ay) is the screen-space ground baseline point; pivot (px,py) is where that point sits in the sprite (0..1).
   * opts.shear: horizontal shear about that baseline (dx = shear * height above it; trees' wind sway), clamped to
   * +-MAX_INSTANCE_SHEAR; applied to the sprite and its ground shadow. Default 0 (unchanged output).
   */
  push(slot, ax, ay, sw, sh, px, py, opts = null) {
    if (!slot || !this.active) return false;
    if (slot.gen !== this.atlas.generation) { this._invalid = true; return false; }
    const pg = this.atlas.pages[slot.page];
    if (pg) { slot.used = pg.used = this.atlas.frame; }
    const flip = opts && opts.flip ? 1 : 0;
    const flags = (opts && opts.team ? opts.team * 128 : 0) + slot.page * 4 + (opts && opts.fine ? 2 : 0) + flip;
    const sr = opts && opts.shear ? Number(opts.shear) : 0;
    const shear = sr > 0 ? Math.min(MAX_INSTANCE_SHEAR, sr) : sr < 0 ? Math.max(-MAX_INSTANCE_SHEAR, sr) : 0;
    const alpha = opts && opts.alpha !== undefined ? opts.alpha : 1;
    const tr = opts && opts.tint ? opts.tint[0] : 1, tg = opts && opts.tint ? opts.tint[1] : 1, tb = opts && opts.tint ? opts.tint[2] : 1;
    const wantShadow = !(opts && opts.shadow === false);
    if (wantShadow) {
      const i = this.shCount * FLOATS_PER_INSTANCE;
      this._grow('sh', this.shCount + 1);
      const a = this.sh;
      a[i] = ax; a[i + 1] = ay; a[i + 2] = sw; a[i + 3] = sh;
      a[i + 4] = px; a[i + 5] = py; a[i + 6] = flags; a[i + 7] = 1 + shear;
      a[i + 8] = slot.u0; a[i + 9] = slot.v0; a[i + 10] = slot.u1; a[i + 11] = slot.v1;
      a[i + 12] = opts && opts.skewX !== undefined ? opts.skewX : SHADOW_SKEW_X;
      a[i + 13] = opts && opts.scaleY !== undefined ? opts.scaleY : SHADOW_SCALE_Y;
      a[i + 14] = 0;
      a[i + 15] = (opts && opts.shadowAlpha !== undefined ? opts.shadowAlpha : SHADOW_ALPHA) * alpha;
      this.shCount++;
    }
    const i = this.spCount * FLOATS_PER_INSTANCE;
    this._grow('sp', this.spCount + 1);
    const a = this.sp;
    a[i] = ax; a[i + 1] = ay; a[i + 2] = sw; a[i + 3] = sh;
    a[i + 4] = px; a[i + 5] = py; a[i + 6] = flags; a[i + 7] = opts?.angle ? -1 + opts.angle / (2 * Math.PI) : shear;
    a[i + 8] = slot.u0; a[i + 9] = slot.v0; a[i + 10] = slot.u1; a[i + 11] = slot.v1;
    a[i + 12] = tr; a[i + 13] = tg; a[i + 14] = tb; a[i + 15] = alpha;
    this.spCount++;
    const lr = this.lastRect;
    lr.x = ax - (flip ? 1 - px : px) * sw; lr.y = ay - py * sh; lr.w = sw; lr.h = sh;
    return true;
  }

  /** Occlusion-only ghost of a sprite, drawn after all depth-sorted sprites. tint = [r,g,b]; alpha 0..1. */
  pushXray(slot, ax, ay, sw, sh, px, py, opts = null) {
    if (!slot || !this.active) return false;
    if (slot.gen !== this.atlas.generation) { this._invalid = true; return false; }
    const pg = this.atlas.pages[slot.page];
    if (pg) { slot.used = pg.used = this.atlas.frame; }
    this._grow('xr', this.xrCount + 1);
    const i = this.xrCount * FLOATS_PER_INSTANCE, a = this.xr;
    const t = opts && opts.tint ? opts.tint : XRAY_TINT;
    a[i] = ax; a[i + 1] = ay; a[i + 2] = sw; a[i + 3] = sh;
    a[i + 4] = px; a[i + 5] = py; a[i + 6] = (opts && opts.team ? opts.team * 128 : 0) + slot.page * 4 + (opts && opts.fine ? 2 : 0) + (opts && opts.flip ? 1 : 0); a[i + 7] = 2;
    a[i + 8] = slot.u0; a[i + 9] = slot.v0; a[i + 10] = slot.u1; a[i + 11] = slot.v1;
    a[i + 12] = t[0]; a[i + 13] = t[1]; a[i + 14] = t[2]; a[i + 15] = opts && opts.alpha !== undefined ? opts.alpha : XRAY_ALPHA;
    this.xrCount++;
    return true;
  }

  /** End of collection: if the atlas was reset mid-frame the frame is dropped (next overlay frame repopulates). */
  endFrame() {
    if (this._invalid || this._frameGen !== this.atlas.generation) {
      this.spCount = 0; this.shCount = 0; this.xrCount = 0;
    }
    this.stats.instances = this.spCount;
    this.stats.shadows = this.shCount;
    this.stats.pages = this.atlas.pageCount;
    this.stats.sprites = this.atlas.spriteCount;
    this.stats.uploads = this.atlas.uploads;
  }

  /** Upload collected instances (call outside/inside pass; queue.writeBuffer is ordered before the submit). */
  upload() {
    this.stats.draws = 0; // counted per submitted render; unchanged frames re-render without beginFrame()
    if (this._unloading || !this.device) return;
    this.atlas.painter?.flush(this.atlas.texture);
    if (this._teamsChanged) { this._teamsChanged = false; this.device.queue.writeBuffer(this.teamBuffer, 0, this.teamTable); }
    const total = (this.shCount + this.spCount + this.xrCount) * BYTES_PER_INSTANCE;
    if (!total) return;
    if (!this.buffer || this.bufBytes < total) {
      if (this.buffer) this._deferredBuffers.push(this.buffer);
      let n = Math.max(this.bufBytes, 1 << 16);
      while (n < total) n *= 2;
      this.bufBytes = n;
      this.buffer = this.device.createBuffer({ size: n, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    }
    const q = this.device.queue;
    if (this.shCount) q.writeBuffer(this.buffer, 0, this.sh.buffer, 0, this.shCount * BYTES_PER_INSTANCE);
    if (this.spCount) q.writeBuffer(this.buffer, this.shCount * BYTES_PER_INSTANCE, this.sp.buffer, 0, this.spCount * BYTES_PER_INSTANCE);
    if (this.xrCount) q.writeBuffer(this.buffer, (this.shCount + this.spCount) * BYTES_PER_INSTANCE, this.xr.buffer, 0, this.xrCount * BYTES_PER_INSTANCE);
  }

  setView(viewW, viewH, lighting = null, offX = 0, offY = 0, artPx = 1) {
    if (this._unloading || !this.device || !this.uniformBuffer) return;
    const u = this.uniforms;
    u[0] = viewW; u[1] = viewH; u[2] = offX; u[3] = offY;
    // Sunrise and sunset cast in opposite directions; the moon shadow is short and stable. Between sun and moon the
    // light has no direction: one shadow fades out before the other fades in, so none swings across the ground.
    const sun = lighting ? Math.cos(lighting.keyAngleRad) : 0;
    const night = lighting?.night || 0, moonlit = night > 0.5;
    const cast = Math.abs(1 - 2 * night);
    u[4] = !lighting ? 1 : moonlit ? 0.6 : 1.85 * sun;
    u[5] = !lighting ? 1 : moonlit ? 0.66 : 0.58 + 0.66 * Math.abs(sun);
    u[6] = lighting ? (moonlit ? 0.72 : 0.86 + 0.31 * lighting.dusk) * cast : 1;
    u[7] = lighting ? 1 : 0;
    u[8] = this.fineScale; u[9] = artPx;
    this.device?.queue.writeBuffer(this.uniformBuffer, 0, u);
  }

  _draw(pass, count, base) {
    if (this._unloading || !this.device || !count || !this.buffer) return 0;
    const atlas = this.atlas;
    if (this._frameGen !== atlas.generation) return 0;
    if (!atlas.bindGroup) {
      const tex = atlas.pageTexture(atlas.pageCount - 1);
      if (!tex) return 0;
      atlas.bindGroup = this.device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniformBuffer } },
          { binding: 1, resource: tex.createView({ dimension: '2d-array' }) },
          { binding: 2, resource: this.sampler },
          { binding: 3, resource: { buffer: this.teamBuffer } },
        ],
      });
    }
    pass.setPipeline(this.pipeline);
    pass.setVertexBuffer(0, this.buffer);
    pass.setBindGroup(0, atlas.bindGroup);
    pass.draw(6, count, 0, base);
    this.stats.draws++;
    return 1;
  }

  /** Real sheared silhouette shadows, drawn over terrain before upright objects. */
  renderShadows(pass) { return this._draw(pass, this.shCount, 0); }

  /** Depth-ordered upright sprites. */
  renderSprites(pass) { return this._draw(pass, this.spCount, this.shCount); }

  /** Ghost silhouettes of units hidden behind trees/roofs; after sprites so it overlays the occluder. */
  renderXray(pass) { return this._draw(pass, this.xrCount, this.shCount + this.spCount); }

  flushDeferred() {
    if (this._unloading) return;
    this.atlas.flushDeferred();
    for (const b of this._deferredBuffers) b?.destroy?.();
    this._deferredBuffers.length = 0;
  }

  /** Stop all future WebGPU submissions/destroys during navigation teardown (Firefox PWebGPU QueueId safety). */
  markUnloading() {
    this._unloading = true;
    this.atlas.markUnloading();
    this._deferredBuffers.length = 0;
    this.buffer = null;
    this.uniformBuffer = null;
    this.teamBuffer = null;
    this.pipeline = null;
    this.device = null;
    this.active = false;
    this.spCount = 0; this.shCount = 0; this.xrCount = 0;
  }

  dispose() {
    if (this._unloading) return;
    this.atlas.dispose();
    this.buffer?.destroy?.(); this.buffer = null;
    this.uniformBuffer?.destroy?.(); this.uniformBuffer = null;
    this.teamBuffer?.destroy?.(); this.teamBuffer = null;
    for (const b of this._deferredBuffers) b?.destroy?.();
    this._deferredBuffers.length = 0;
    this.pipeline = null; this.device = null; this.active = false;
    this.spCount = 0; this.shCount = 0; this.xrCount = 0;
  }
}
