// Wind-driven leaf clumps for a tree sprite. Segmentation, peak detection, watershed
// labels and distance weights are computed once in the constructor; render() only
// rigidly shifts each clump on whole pixels over a static base (bark + dark backing).
const TAU = Math.PI * 2;
const GAUSS = [1, 4, 6, 4, 1];
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return null;
}

export class WindTreeAsset {
  constructor(canvas, config = {}) {
    const { leafCutoffRatio = 0.8, minPeakDist = 5, minClumpPx = 6 } = config;
    const w = canvas.width, h = canvas.height, n = w * h;
    this.width = w;
    this.height = h;
    this.clumps = [];
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const src = new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data);
    this.src = src;
    this.base = new Uint8ClampedArray(src);

    // Segment once: opaque, non-bark pixels define the canopy bounds. Dark lower
    // trunk-centre pixels are excluded along with everything below the cutoff line.
    const opaque = new Uint8Array(n);
    let top = h, bottom = -1, left = w, right = -1;
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        const o = i * 4, r = src[o], g = src[o + 1], b = src[o + 2];
        if (src[o + 3] < 128) continue;
        if (!(r > g + 4 && g > b + 2)) opaque[i] = 1;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        if (x < left) left = x;
        if (x > right) right = x;
      }
    }
    const leaf = new Uint8Array(n);
    if (bottom >= top) {
      const cutY = top + (bottom - top) * clamp(leafCutoffRatio, 0, 1);
      const tcx = (left + right) / 2, trunkHalf = Math.max(2, (right - left) * 0.09);
      const trunkTop = cutY - 6;
      for (let y = 0, i = 0; y < h; y++) {
        for (let x = 0; x < w; x++, i++) {
          if (!opaque[i] || y > cutY) continue;
          if (y > trunkTop && Math.abs(x - tcx) <= trunkHalf) continue;
          leaf[i] = 1;
        }
      }
    }

    // Luminance of leaf pixels, smoothed by a separable 5-tap Gaussian [1,4,6,4,1]/16.
    const lum = new Float32Array(n), tmp = new Float32Array(n), blur = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (!leaf[i]) continue;
      const o = i * 4;
      lum[i] = 0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2];
    }
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let k = -2; k <= 2; k++) {
          const xx = x + k;
          if (xx >= 0 && xx < w) s += lum[row + xx] * GAUSS[k + 2];
        }
        tmp[row + x] = s / 16;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let k = -2; k <= 2; k++) {
          const yy = y + k;
          if (yy >= 0 && yy < h) s += tmp[yy * w + x] * GAUSS[k + 2];
        }
        blur[y * w + x] = s / 16;
      }
    }

    // Local maxima > 42 (8-neighbourhood, lowest index wins ties on plateau edges),
    // then brightest-first suppression within minPeakDist.
    const peaks = [];
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        const v = blur[i];
        if (!leaf[i] || v <= 42) continue;
        let isPeak = true;
        for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1) && isPeak; yy++) {
          for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
            if (xx === x && yy === y) continue;
            const j = yy * w + xx, u = blur[j];
            if (u > v || (u === v && j < i)) { isPeak = false; break; }
          }
        }
        if (isPeak) peaks.push(i);
      }
    }
    peaks.sort((a, b) => blur[b] - blur[a] || a - b);
    const keep = [];
    const cell = Math.max(1, minPeakDist);
    const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
    const grid = new Array(gw * gh);
    const d2 = minPeakDist * minPeakDist;
    for (const p of peaks) {
      const px = p % w, py = (p - px) / w;
      const gx = Math.min(gw - 1, Math.floor(px / cell)), gy = Math.min(gh - 1, Math.floor(py / cell));
      let close = false;
      for (let yy = Math.max(0, gy - 1); yy <= Math.min(gh - 1, gy + 1) && !close; yy++) {
        for (let xx = Math.max(0, gx - 1); xx <= Math.min(gw - 1, gx + 1) && !close; xx++) {
          const list = grid[yy * gw + xx];
          if (!list) continue;
          for (const q of list) {
            const qx = q % w, qy = (q - qx) / w;
            const ddx = px - qx, ddy = py - qy;
            if (ddx * ddx + ddy * ddy < d2) { close = true; break; }
          }
        }
      }
      if (close) continue;
      keep.push(p);
      const gi = gy * gw + gx;
      (grid[gi] || (grid[gi] = [])).push(p);
    }

    // Brightest-first watershed: a max-heap of pixels floods 4-neighbours from the
    // peaks so bright ridges claim pixels before darker valleys do.
    const label = new Int32Array(n).fill(-1);
    const heap = [];
    const better = (a, b) => blur[a] > blur[b] || (blur[a] === blur[b] && a < b);
    const push = (i) => {
      let k = heap.length;
      heap.push(i);
      while (k > 0) {
        const par = (k - 1) >> 1;
        if (!better(heap[k], heap[par])) break;
        const t = heap[k]; heap[k] = heap[par]; heap[par] = t;
        k = par;
      }
    };
    const pop = () => {
      const topPx = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let k = 0; ;) {
          const l = k * 2 + 1, r = l + 1;
          let m = k;
          if (l < heap.length && better(heap[l], heap[m])) m = l;
          if (r < heap.length && better(heap[r], heap[m])) m = r;
          if (m === k) break;
          const t = heap[k]; heap[k] = heap[m]; heap[m] = t;
          k = m;
        }
      }
      return topPx;
    };
    for (let id = 0; id < keep.length; id++) {
      const p = keep[id];
      if (label[p] !== -1) continue;
      label[p] = id;
      push(p);
    }
    while (heap.length) {
      const cur = pop(), id = label[cur], x = cur % w, y = (cur - x) / w;
      if (x > 0 && leaf[cur - 1] && label[cur - 1] === -1) { label[cur - 1] = id; push(cur - 1); }
      if (x < w - 1 && leaf[cur + 1] && label[cur + 1] === -1) { label[cur + 1] = id; push(cur + 1); }
      if (y > 0 && leaf[cur - w] && label[cur - w] === -1) { label[cur - w] = id; push(cur - w); }
      if (y < h - 1 && leaf[cur + w] && label[cur + w] === -1) { label[cur + w] = id; push(cur + w); }
    }

    // Drop tiny clumps (their pixels stay static) and gather clump centres.
    const count = new Int32Array(keep.length);
    for (let i = 0; i < n; i++) if (label[i] >= 0) count[label[i]]++;
    const raw = [];
    const byId = new Map();
    for (let id = 0; id < keep.length; id++) {
      if (count[id] < minClumpPx) continue;
      const c = { id, px: [], sx: 0, sy: 0 };
      raw.push(c);
      byId.set(id, c);
    }
    let leafCount = 0, sumX = 0, sumY = 0;
    for (let i = 0; i < n; i++) {
      if (leaf[i]) {
        const x = i % w, y = (i - x) / w;
        leafCount++; sumX += x; sumY += y;
      }
      const id = label[i];
      if (id < 0) continue;
      const c = byId.get(id);
      if (!c) { label[i] = -1; continue; }
      const x = i % w;
      c.px.push(i); c.sx += x; c.sy += (i - x) / w;
    }
    const ccx = leafCount ? sumX / leafCount : w / 2;
    const ccy = leafCount ? sumY / leafCount : h / 2;
    let maxDist = 0;
    for (const c of raw) {
      c.cx = c.sx / c.px.length;
      c.cy = c.sy / c.px.length;
      c.dist = Math.hypot(c.cx - ccx, c.cy - ccy);
      if (c.dist > maxDist) maxDist = c.dist;
    }
    this.clumps = raw.map((c) => {
      const px = Int32Array.from(c.px);
      const rim = new Uint8Array(px.length);
      for (let k = 0; k < px.length; k++) {
        const i = px[k], x = i % w, y = (i - x) / w;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
          !src[(i - 1) * 4 + 3] || !src[(i - w) * 4 + 3]) rim[k] = 1;
      }
      return { cx: c.cx, cy: c.cy, weight: 0.35 + 0.65 * (maxDist ? c.dist / maxDist : 0), px, rim };
    });

    // Static base: every original pixel stays put except retained clump pixels, which
    // are cleared or replaced by the dark 54% eroded interior backing.
    const base = this.base;
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        if (label[i] < 0) continue;
        const o = i * 4;
        const inside = leaf[i] && x > 0 && y > 0 && x < w - 1 && y < h - 1 &&
          src[(i - 1) * 4 + 3] && src[(i + 1) * 4 + 3] && src[(i - w) * 4 + 3] && src[(i + w) * 4 + 3];
        if (inside) {
          base[o] = src[o] * 0.54;
          base[o + 1] = src[o + 1] * 0.54;
          base[o + 2] = src[o + 2] * 0.54;
        } else {
          base[o] = base[o + 1] = base[o + 2] = base[o + 3] = 0;
        }
      }
    }
  }

  render(lean, gust, breeze, phase, flip = false) {
    const w = this.width, h = this.height;
    const out = makeCanvas(w, h);
    if (!out) return null;
    const ctx = out.getContext('2d');
    if (!ctx) return out;
    const img = ctx.createImageData(w, h);
    const buf = img.data;
    buf.set(this.base);
    const src = this.src;
    const glint = clamp(gust, 0, 1);
    for (const c of this.clumps) {
      const p = phase - TAU * (c.cx - w / 2 + 0.25 * (c.cy - h)) / 69;
      let dx = Math.round(c.weight * (lean + (0.85 * breeze + 1.15 * gust) * (0.5 - 0.5 * Math.cos(p))));
      if (flip) dx = -dx;
      const dy = Math.round(-c.weight * (0.72 * breeze + 0.45 * gust) * Math.max(Math.sin(p), 0));
      const px = c.px, rim = c.rim;
      for (let k = 0; k < px.length; k++) {
        const i = px[k], x = i % w, y = (i - x) / w;
        const ox = x + dx, oy = y + dy;
        if (ox < 0 || oy < 0 || ox >= w || oy >= h) continue;
        const so = i * 4, doff = (oy * w + ox) * 4;
        let r = src[so], g = src[so + 1], b = src[so + 2];
        if (rim[k] && glint > 0) {
          const f = 0.1 * glint;
          r += (255 - r) * f;
          g += (255 - g) * f;
          b += (255 - b) * f;
        }
        buf[doff] = r;
        buf[doff + 1] = g;
        buf[doff + 2] = b;
        buf[doff + 3] = src[so + 3];
      }
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }
}
