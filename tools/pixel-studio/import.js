// Add from image: finds the animations in a picture and turns them into game pixel art.
// The functions above setup() are pure, so they can be tested without a browser.
const lum = (r, g, b) => r * .3 + g * .59 + b * .11;

/** 1 = drawing, 0 = background. Uses transparency when the picture has it, else the colours along its edge. */
export function findMask({ data, width: w, height: h }, tol = 40) {
  const mask = new Uint8Array(w * h).fill(1), edge = [];
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);
  if (edge.filter((i) => data[i * 4 + 3] < 128).length > edge.length * .05) {
    for (let i = 0; i < w * h; i++) mask[i] = data[i * 4 + 3] >= 128 ? 1 : 0;
    return mask;
  }
  for (let i = 0; i < w * h; i++) if (data[i * 4 + 3] < 128) mask[i] = 0;
  const tally = new Map();
  for (const i of edge) {
    const o = i * 4; if (data[o + 3] < 128) continue;
    const k = (data[o] >> 4 << 8) | (data[o + 1] >> 4 << 4) | data[o + 2] >> 4, t = tally.get(k) || [0, 0, 0, 0];
    t[0]++; for (let c = 0; c < 3; c++) t[c + 1] += data[o + c]; tally.set(k, t);
  }
  // merge nearby edge colour buckets so noise/compression cannot split one background colour into two slots
  const clusters = [];
  for (const t of [...tally.values()].sort((a, b) => b[0] - a[0])) {
    const avg = [t[1] / t[0], t[2] / t[0], t[3] / t[0]];
    const hit = clusters.find((c) => Math.hypot(avg[0] - c[1] / c[0], avg[1] - c[2] / c[0], avg[2] - c[3] / c[0]) <= 28);
    if (hit) { for (let j = 0; j < 4; j++) hit[j] += t[j]; } else clusters.push([...t]);
  }
  // up to two distinct edge colours, so a drawn checkerboard background also goes
  const top = clusters.sort((a, b) => b[0] - a[0]);
  const bg = top.slice(0, 2).filter((t, i) => !i || t[0] > edge.length * .12).map((t) => [t[1] / t[0], t[2] / t[0], t[3] / t[0]]);
  const match = (i, c) => { const o = i * 4; return Math.hypot(data[o] - c[0], data[o + 1] - c[1], data[o + 2] - c[2]) <= tol; };
  const isBg = (i) => data[i * 4 + 3] < 128 || bg.some((c) => match(i, c));
  const stack = []; const visit = (i) => { if (mask[i] && isBg(i)) { mask[i] = 0; stack.push(i); } };
  edge.forEach(visit);
  while (stack.length) { const i = stack.pop(), x = i % w; if (x) visit(i - 1); if (x < w - 1) visit(i + 1); if (i >= w) visit(i - w); if (i < w * (h - 1)) visit(i + w); }
  // enclosed checkerboard pockets (e.g. between legs that touch at the bottom): only remove if both checker colours appear
  if (bg.length === 2 && Math.hypot(bg[0][0] - bg[1][0], bg[0][1] - bg[1][1], bg[0][2] - bg[1][2]) > 28) {
    const seen = new Uint8Array(w * h);
    for (let s = 0; s < w * h; s++) {
      if (!mask[s] || seen[s] || !isBg(s)) continue;
      const comp = [s]; seen[s] = 1; let c0 = 0, c1 = 0;
      for (let q = 0; q < comp.length; q++) {
        const i = comp[q], x = i % w;
        if (match(i, bg[0])) c0++; if (match(i, bg[1])) c1++;
        const nbrs = []; if (x) nbrs.push(i - 1); if (x < w - 1) nbrs.push(i + 1); if (i >= w) nbrs.push(i - w); if (i < w * (h - 1)) nbrs.push(i + w);
        for (const j of nbrs) if (mask[j] && !seen[j] && isBg(j)) { seen[j] = 1; comp.push(j); }
      }
      if (comp.length >= 8 && c0 >= comp.length * .1 && c1 >= comp.length * .1) for (const i of comp) mask[i] = 0;
    }
  }
  return mask;
}

/** Rows of frames: [[{x0,y0,x1,y1,n,ids}]]. Each row is one animation. */
export function findRows(mask, w, h, join = 2) {
  const labels = new Int32Array(w * h), stack = []; let parts = [], id = 0;
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || labels[s]) continue;
    const p = { x0: w, y0: h, x1: 0, y1: 0, n: 0, ids: new Set([++id]) }; labels[s] = id; stack.push(s);
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i - x) / w; p.n++; p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x); p.y0 = Math.min(p.y0, y); p.y1 = Math.max(p.y1, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const a = x + dx, b = y + dy, j = b * w + a; if (a >= 0 && b >= 0 && a < w && b < h && mask[j] && !labels[j]) { labels[j] = id; stack.push(j); } }
    }
    parts.push(p);
  }
  parts = parts.sort((a, b) => b.n - a.n).slice(0, 500);
  const area = (p) => (p.x1 - p.x0 + 1) * (p.y1 - p.y0 + 1);
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < parts.length; i++) for (let j = parts.length - 1; j > i; j--) {
      const a = parts[i], b = parts[j], gx = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1), gy = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1);
      if (gx > join || gy > join) continue;
      const over = gx <= 0 && gy <= 0 ? (1 - gx) * (1 - gy) / Math.min(area(a), area(b)) : 0;
      if (Math.min(a.n, b.n) / Math.max(a.n, b.n) > .25 && over < .5) continue; // two whole frames that nearly touch
      a.x0 = Math.min(a.x0, b.x0); a.x1 = Math.max(a.x1, b.x1); a.y0 = Math.min(a.y0, b.y0); a.y1 = Math.max(a.y1, b.y1); a.n += b.n; b.ids.forEach((k) => a.ids.add(k)); parts.splice(j, 1); again = true;
    }
  }
  const big = parts.filter((p) => p.n > (parts.length ? Math.max(...parts.map((q) => q.n)) : 0) * .2).map((p) => p.n).sort((a, b) => a - b), mid = big[big.length >> 1] || 0;
  parts = parts.filter((p) => p.n >= Math.max(12, mid * .2)); // drops labels and specks
  const rows = [];
  for (const p of parts.sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1)) {
    const r = rows.find((q) => Math.min(q.y1, p.y1) - Math.max(q.y0, p.y0) > .5 * Math.min(q.y1 - q.y0, p.y1 - p.y0));
    if (r) { r.f.push(p); r.y0 = Math.min(r.y0, p.y0); r.y1 = Math.max(r.y1, p.y1); } else rows.push({ y0: p.y0, y1: p.y1, f: [p] });
  }
  return { labels, rows: rows.sort((a, b) => a.y0 - b.y0).map((r) => r.f.sort((a, b) => a.x0 - b.x0)) };
}

/** Rows for a picture laid out in equal cells. Handles drawn grid lines when img is given. */
export function gridRows(mask, w, h, cols, lines, img = null, tol = 40) {
  const rows = [];
  const uniformLine = (coords, inner) => {
    if (!img || coords.length < 4) return false;
    const d = img.data, o0 = coords[coords.length >> 1] * 4;
    let same = 0, diff = 0;
    for (let k = 0; k < coords.length; k++) {
      const o = coords[k] * 4, oi = inner[k] * 4;
      if (Math.hypot(d[o] - d[o0], d[o + 1] - d[o0 + 1], d[o + 2] - d[o0 + 2]) <= 26) same++;
      if (Math.hypot(d[o] - d[oi], d[o + 1] - d[oi + 1], d[o + 2] - d[oi + 2]) > 24 || !mask[inner[k]]) diff++;
    }
    return same >= coords.length * .85 && diff >= coords.length * .5;
  };
  for (let r = 0; r < lines; r++) {
    const f = [];
    for (let c = 0; c < cols; c++) {
      let xA = Math.floor(c * w / cols), xB = Math.floor((c + 1) * w / cols) - 1;
      let yA = Math.floor(r * h / lines), yB = Math.floor((r + 1) * h / lines) - 1;
      if (img && xB - xA > 10 && yB - yA > 10) {
        const trim = 3;
        for (let k = 0; k < trim && yB - yA > 8; k++) {
          const cs = [], ins = []; for (let x = xA; x <= xB; x++) { cs.push(yA * w + x); ins.push((yA + 3) * w + x); }
          if (uniformLine(cs, ins)) { cs.forEach((i) => { mask[i] = 0; }); yA++; } else break;
        }
        for (let k = 0; k < trim && yB - yA > 8; k++) {
          const cs = [], ins = []; for (let x = xA; x <= xB; x++) { cs.push(yB * w + x); ins.push((yB - 3) * w + x); }
          if (uniformLine(cs, ins)) { cs.forEach((i) => { mask[i] = 0; }); yB--; } else break;
        }
        for (let k = 0; k < trim && xB - xA > 8; k++) {
          const cs = [], ins = []; for (let y = yA; y <= yB; y++) { cs.push(y * w + xA); ins.push(y * w + xA + 3); }
          if (uniformLine(cs, ins)) { cs.forEach((i) => { mask[i] = 0; }); xA++; } else break;
        }
        for (let k = 0; k < trim && xB - xA > 8; k++) {
          const cs = [], ins = []; for (let y = yA; y <= yB; y++) { cs.push(y * w + xB); ins.push(y * w + xB - 3); }
          if (uniformLine(cs, ins)) { cs.forEach((i) => { mask[i] = 0; }); xB--; } else break;
        }
        // if an outer grid border blocked findMask from clearing this cell's background, clear it per cell
        const cw = xB - xA + 1, ch = yB - yA + 1;
        let ones = 0; for (let y = yA; y <= yB; y++) for (let x = xA; x <= xB; x++) if (mask[y * w + x]) ones++;
        if (ones > cw * ch * .82) {
          const sub = new Uint8ClampedArray(cw * ch * 4);
          for (let y = 0; y < ch; y++) sub.set(img.data.subarray(((yA + y) * w + xA) * 4, ((yA + y) * w + xB + 1) * 4), y * cw * 4);
          const cm = findMask({ data: sub, width: cw, height: ch }, tol);
          for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) mask[(yA + y) * w + xA + x] = cm[y * cw + x];
        }
      }
      const p = { x0: w, y0: h, x1: 0, y1: 0, n: 0, ids: null };
      for (let y = yA; y <= yB; y++) for (let x = xA; x <= xB; x++) if (mask[y * w + x]) { p.n++; p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x); p.y0 = Math.min(p.y0, y); p.y1 = Math.max(p.y1, y); }
      if (p.n > 8) f.push(p);
    }
    if (f.length) rows.push(f);
  }
  return rows;
}

/** True when the drawings already have a dark outline (checks 1-2px inward so blur/anti-aliasing does not fool it). */
export function hasDarkEdge(img, mask) {
  let n = 0, dark = 0; const w = img.width, h = img.height, rad = Math.max(w, h) < 300 ? 1 : 2;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!mask[i] || (mask[i - 1] && mask[i + 1] && mask[i - w] && mask[i + w])) continue;
    n++; let minL = 255;
    for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
      const a = x + dx, b = y + dy;
      if (a < 0 || b < 0 || a >= w || b >= h) continue;
      const j = b * w + a;
      if (mask[j]) { const o = j * 4, l = lum(img.data[o], img.data[o + 1], img.data[o + 2]); if (l < minL) minL = l; }
    }
    if (minL < 75) dark++;
  }
  return n > 0 && dark > n * .5;
}

export function nearestColour(palette) {
  const rgb = palette.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))), memo = new Map();
  return (r, g, b) => { const k = (r >> 3 << 10) | (g >> 3 << 5) | b >> 3; if (!memo.has(k)) { let best = Infinity, hit = 0; rgb.forEach((c, i) => { const d = 3 * (r - c[0]) ** 2 + 4 * (g - c[1]) ** 2 + 2 * (b - c[2]) ** 2; if (d < best) { best = d; hit = i; } }); memo.set(k, palette[hit]); } return memo.get(k); };
}

/** One frame as rows of '#hex' or null. scale = art pixels per picture pixel. */
export function toPixels(img, mask, labels, f, scale, snap, { outline = true, flip = false } = {}) {
  const w = Math.max(1, Math.round((f.x1 - f.x0 + 1) * scale)), h = Math.max(1, Math.round((f.y1 - f.y0 + 1) * scale)), cw = (f.x1 - f.x0 + 1) / w, ch = (f.y1 - f.y0 + 1) / h;
  const nx = Math.min(6, Math.ceil(cw)), ny = Math.min(6, Math.ceil(ch)); let out = [];
  for (let y = 0; y < h; y++) { const row = []; for (let x = 0; x < w; x++) {
    const votes = new Map(); let hit = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const at = Math.min(f.y1, Math.floor(f.y0 + (y + (j + .5) / ny) * ch)) * img.width + Math.min(f.x1, Math.floor(f.x0 + (x + (i + .5) / nx) * cw));
      if (!mask[at] || (f.ids && !f.ids.has(labels[at]))) continue;
      const o = at * 4, c = snap(img.data[o], img.data[o + 1], img.data[o + 2]); hit++; votes.set(c, (votes.get(c) || 0) + 1);
    }
    row.push(hit * 2 >= nx * ny ? [...votes].sort((a, b) => b[1] - a[1])[0][0] : null);
  } out.push(flip ? row.reverse() : row); }
  if (outline) {
    const p = Array.from({ length: h + 2 }, (_, y) => Array.from({ length: w + 2 }, (_, x) => out[y - 1]?.[x - 1] || null));
    out = p.map((r, y) => r.map((c, x) => c || (p[y - 1]?.[x] || p[y + 1]?.[x] || r[x - 1] || r[x + 1] ? '#2b1d16' : null)));
  }
  return out;
}

/** Same canvas for every frame: feet on the bottom row, body weight centred so it does not jitter. */
export function align(frames) {
  const mid = frames.map((f) => { let n = 0, s = 0; f.forEach((r) => r.forEach((c, x) => { if (c) { n++; s += x; } })); return Math.round(s / Math.max(1, n)); });
  const left = Math.max(...mid), right = Math.max(...frames.map((f, i) => f[0].length - 1 - mid[i])), side = Math.max(left, right), h = Math.max(...frames.map((f) => f.length));
  return frames.map((f, i) => Array.from({ length: h }, (_, y) => Array.from({ length: side * 2 + 1 }, (_, x) => f[y - h + f.length]?.[x - side + mid[i]] || null)));
}

/** Pick `want` frames spread evenly over the ones found. */
export const pick = (list, want) => Array.from({ length: want }, (_, i) => list[Math.floor(i * list.length / want)]);

export function setup({ $, el, assets, sprites, keysOf, colours, current, apply, toast }) {
  const snap = nearestColour(colours), dlg = $('imp'); let img, mask, labels, rows = [], sheet, tick = 0, timer;
  const target = () => assets.get($('impAsset').value);
  const solid = (rs) => rs.filter((r) => r.some((c) => c !== '.')).length;
  $('imgBtn').onclick = () => {
    $('impAsset').replaceChildren(...[...assets.values()].map((a) => { const o = el('option', '', a.name); o.value = a.id; return o; })); $('impAsset').value = current().id;
    dlg.showModal(); clearInterval(timer); timer = setInterval(() => { tick++; animate(); }, 160);
  };
  $('impClose').onclick = () => dlg.close(); dlg.onclose = () => clearInterval(timer);
  $('impFile').onchange = (e) => { load(e.target.files[0]); e.target.value = ''; };
  dlg.ondragover = (e) => e.preventDefault(); dlg.ondrop = (e) => { e.preventDefault(); load(e.dataTransfer.files[0]); };
  addEventListener('paste', (e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (!f) return; e.preventDefault(); if (!dlg.open) $('imgBtn').click(); load(f); });
  async function load(file) {
    if (!file) return; let bmp; try { bmp = await createImageBitmap(file); } catch { toast('That file is not a picture I can read'); return; }
    const s = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)); sheet = el('canvas'); sheet.width = Math.max(1, Math.round(bmp.width * s)); sheet.height = Math.max(1, Math.round(bmp.height * s));
    const g = sheet.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, sheet.width, sheet.height); img = g.getImageData(0, 0, sheet.width, sheet.height);
    $('impWork').hidden = false; $('impDrop').classList.add('has-img'); $('impDropText').textContent = 'Choose another picture'; $('impJoin').value = 1 + Math.round(Math.max(sheet.width, sheet.height) / 600); size(); find(true);
  }
  function size() { const a = target(); $('impSize').value = solid(sprites.get(keysOf(a)[0]).rows); }
  function find(fresh) {
    if (!img) return; const w = img.width, h = img.height; mask = findMask(img, Number($('impTol').value)); let found;
    const even = $('impGrid').checked; $('impCells').hidden = !even; $('impJoinRow').hidden = even;
    if (even) { labels = null; found = gridRows(mask, w, h, Math.max(1, Math.min(64, Number($('impCols').value) || 1)), Math.max(1, Math.min(64, Number($('impLines').value) || 1)), img, Number($('impTol').value)); } else ({ labels, rows: found } = findRows(mask, w, h, Number($('impJoin').value)));
    rows = found.slice(0, 40).map((f) => ({ frames: f, off: new Set(), flip: false, use: '' }));
    if (fresh) $('impOutline').checked = !hasDarkEdge(img, mask); guess(); list(); convert();
  }
  function guess() { // the longest row is usually the walk; everything else is the owner's call
    const names = [...target().anims.keys()]; rows.forEach((r) => { r.use = ''; }); const best = [...rows].sort((a, b) => b.frames.length - a.frames.length)[0];
    if (best) best.use = best.frames.length > 1 && names.includes('Walk') ? 'Walk' : names[0];
  }
  const live = (r) => r.frames.filter((f) => !r.off.has(f));
  function convert() {
    const ref = rows.find((r) => r.use && live(r).length) || rows.find((r) => live(r).length); if (!ref) { drawSheet(); summary(); return; }
    const hs = live(ref).map((f) => f.y1 - f.y0 + 1).sort((a, b) => a - b), outline = $('impOutline').checked, scale = Math.max(2, Number($('impSize').value) - (outline ? 2 : 0)) / hs[hs.length >> 1];
    $('impSizeText').textContent = $('impSize').value + ' px tall';
    for (const r of rows) { const f = live(r); r.px = f.length ? align(f.map((x) => toPixels(img, mask, labels, x, scale, snap, { outline, flip: r.flip }))) : []; }
    drawSheet(); animate(); summary();
  }
  function drawSheet() {
    const cv = $('impSheet'); cv.width = sheet.width; cv.height = sheet.height; const g = cv.getContext('2d'); g.drawImage(sheet, 0, 0); const t = Math.max(2, Math.round(sheet.width / 350)); g.lineWidth = t; g.font = 'bold ' + t * 8 + 'px system-ui';
    rows.forEach((r, i) => r.frames.forEach((f, j) => { const off = r.off.has(f); g.strokeStyle = off ? '#999' : '#d2467e'; g.setLineDash(off ? [t * 2, t * 2] : []); g.strokeRect(f.x0 - t, f.y0 - t, f.x1 - f.x0 + 2 * t, f.y1 - f.y0 + 2 * t); if (!j) { g.fillStyle = '#d2467e'; g.fillRect(f.x0 - t, f.y0 - t, t * 9, t * 9); g.fillStyle = '#fff'; g.fillText(String(i + 1), f.x0 + t, f.y0 + t * 6); } }));
  }
  $('impSheet').onclick = (e) => { const c = e.currentTarget, b = c.getBoundingClientRect(), x = (e.clientX - b.left) * c.width / b.width, y = (e.clientY - b.top) * c.height / b.height; for (const r of rows) for (const f of r.frames) if (x >= f.x0 && x <= f.x1 && y >= f.y0 && y <= f.y1) { if (!r.off.delete(f)) r.off.add(f); convert(); return; } };
  function list() {
    $('impRows').replaceChildren(...rows.map((r, i) => {
      const c = el('div', 'irow' + (r.use ? ' use' : '')), s = el('div', 'scene'), cv = el('canvas'), b = el('div'), hd = el('div', 'ihd'), sel = el('select'), fl = el('button', '', 'Face the other way'); s.append(cv);
      sel.setAttribute('aria-label', 'Use animation ' + (i + 1) + ' as'); for (const n of ['', ...target().anims.keys()]) { const o = el('option', '', n ? 'Use as ' + n : 'Do not use'); o.value = n; sel.append(o); } sel.value = r.use;
      sel.onchange = () => { r.use = sel.value; if (r.use) rows.forEach((q) => { if (q !== r && q.use === r.use) q.use = ''; }); list(); convert(); }; fl.onclick = () => { r.flip = !r.flip; convert(); };
      r.cv = cv; r.note = el('div', 'mut'); hd.append(el('span', 'inum', String(i + 1)), el('b', '', 'Animation ' + (i + 1))); b.append(hd, r.note, sel, fl); c.append(s, b); return c;
    }));
  }
  function animate() { for (const r of rows) { if (!r.cv) continue; const f = r.px?.[tick % (r.px.length || 1)]; if (!f) { r.cv.width = 1; continue; } const z = Math.max(1, Math.min(5, Math.floor(Math.min(120 / f[0].length, 110 / f.length)))); r.cv.width = f[0].length * z; r.cv.height = f.length * z; const g = r.cv.getContext('2d'); f.forEach((q, y) => q.forEach((c, x) => { if (c) { g.fillStyle = c; g.fillRect(x * z, y * z, z, z); } })); } }
  function summary() {
    const a = target(); for (const r of rows) { const n = live(r).length, k = r.use ? a.anims.get(r.use).length : 0; r.note.textContent = n + (n === 1 ? ' frame' : ' frames') + (k && n > k ? '. The game uses ' + k + ' here' : ''); }
    const use = rows.filter((r) => r.use && live(r).length); $('impFound').textContent = rows.length ? 'Found ' + rows.length + (rows.length === 1 ? ' animation' : ' animations') + '. Tap a frame in the picture to leave it out.' : 'No drawings found. Try changing Background removal.';
    $('impAdd').disabled = !use.length; $('impAdd').textContent = 'Put into ' + a.name; const st = $('impReady'); if (st) st.textContent = use.length ? use.length + (use.length === 1 ? ' animation selected' : ' animations selected') : 'Pick at least one pose below';
  }
  for (const id of ['impTol', 'impJoin', 'impGrid', 'impCols', 'impLines']) $(id).onchange = () => find(false);
  $('impSize').oninput = convert; $('impOutline').onchange = convert; $('impAsset').onchange = () => { if (!img) return; size(); guess(); list(); convert(); };
  $('impAdd').onclick = () => { const a = target(), out = new Map(); for (const r of rows) if (r.use && r.px.length) { const ks = a.anims.get(r.use); pick(r.px, ks.length).forEach((f, i) => out.set(ks[i], f)); } if (!out.size) return; apply(a, out); dlg.close(); toast('Added to ' + a.name + '. Fix any details, then Save.'); };
}
