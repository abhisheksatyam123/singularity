/**
 * Art-resolution pixel overlay layer for campaign/battle WebGPU views.
 *
 * All pictorial world overlays (selection rings, target rings, building footprints,
 * HP/gather/construction bars, projectiles, battle VFX, sonar sweeps, territory borders,
 * rally flags) are plotted as hard-edged whole art pixels onto one reusable offscreen
 * canvas sized and shifted from `pixelSnappedView`, then composited once onto the main
 * overlay canvas with `imageSmoothingEnabled = false`. Text labels stay native resolution
 * and are drawn directly on the main canvas after `flush()`.
 */

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return null;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function hpColor(ratio) {
  if (ratio > 0.6) return '#22c55e';
  if (ratio > 0.3) return '#facc15';
  return '#ef4444';
}

/** Art-pixel dimensions and transform matching `pixelSnappedView` on the GPU canvas. */
export function overlayGridMetrics(view, pxScale) {
  const s = Math.max(1, pxScale | 0);
  const w = Math.max(1, Math.round(view.viewW / s));
  const h = Math.max(1, Math.round(view.viewH / s));
  return {
    w,
    h,
    pxScale: s,
    // Maps viewport CSS px (sx, sy) to art-pixel coords on the snapped canvas.
    scale: 1 / s,
    tx: view.offX / s,
    ty: view.offY / s,
  };
}

/** Device-pixel destination rect for compositing the overlay canvas onto `mainCtx`. */
export function overlayCompositeRect(view, dpr = 1) {
  const r = dpr > 0 ? dpr : 1;
  return {
    left: view.left,
    top: view.top,
    width: view.viewW,
    height: view.viewH,
    devLeft: view.left * r,
    devTop: view.top * r,
    devWidth: view.viewW * r,
    devHeight: view.viewH * r,
  };
}

/**
 * Plot an integer Bresenham line via `plot(x, y)`.
 * Optional `dashOn`/`dashOff` draw dashed lines along step index.
 */
export function plotLine(x0, y0, x1, y1, plot, opts = null) {
  let ax = Math.round(x0), ay = Math.round(y0);
  const bx = Math.round(x1), by = Math.round(y1);
  const dx = Math.abs(bx - ax), dy = Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1, sy = ay < by ? 1 : -1;
  let err = dx - dy;
  const dashOn = opts && opts.dashOn > 0 ? opts.dashOn | 0 : 0;
  const dashOff = opts && opts.dashOff > 0 ? opts.dashOff | 0 : 0;
  const period = dashOn && dashOff ? dashOn + dashOff : 0;
  const phase = opts && Number.isFinite(opts.dashPhase) ? Math.floor(opts.dashPhase) : 0;
  let step = 0;
  for (;;) {
    if (!period || (((step + phase) % period) + period) % period < dashOn) {
      plot(ax, ay);
    }
    if (ax === bx && ay === by) break;
    const e2 = err * 2;
    if (e2 > -dy) { err -= dy; ax += sx; }
    if (e2 < dx) { err += dx; ay += sy; }
    step++;
  }
}

/**
 * Plot a crisp integer 2:1 (or arbitrary) ellipse outline via arc-length stepping.
 * Deduplicates pixels so dashed/solid rings stay clean and evenly spaced.
 */
export function plotEllipse(cx, cy, rx, ry, plot, opts = null) {
  const irx = Math.max(1, Math.round(rx));
  const iry = Math.max(1, Math.round(ry));
  const icx = Math.round(cx), icy = Math.round(cy);
  const dashOn = opts && opts.dashOn > 0 ? opts.dashOn : 0;
  const dashOff = opts && opts.dashOff > 0 ? opts.dashOff : 0;
  const period = dashOn && dashOff ? dashOn + dashOff : 0;
  const maxR = Math.max(irx, iry);
  const steps = Math.max(24, Math.ceil(Math.PI * 2 * maxR * 1.5));
  let prevX = NaN, prevY = NaN, arc = 0;
  let lastRawX = icx + irx, lastRawY = icy;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const fx = icx + Math.cos(a) * irx;
    const fy = icy + Math.sin(a) * iry;
    if (i > 0) arc += Math.hypot(fx - lastRawX, fy - lastRawY);
    lastRawX = fx; lastRawY = fy;
    const ix = Math.round(fx), iy = Math.round(fy);
    if (ix === prevX && iy === prevY) continue;
    prevX = ix; prevY = iy;
    if (!period || (Math.floor(arc) % period) < dashOn) plot(ix, iy);
  }
}

/** Build a hard-alpha (0/255) 1-art-px dashed ellipse canvas for WebGPU aura slots. */
export function buildAuraCanvas(rx, ry, color, dashOn = 4, dashOff = 3) {
  const irx = Math.max(1, Math.round(rx));
  const iry = Math.max(1, Math.round(ry));
  const w = irx * 2 + 3;
  const h = iry * 2 + 3;
  const cv = makeCanvas(w, h);
  const c = cv && cv.getContext('2d');
  if (!c) return null;
  c.fillStyle = color;
  plotEllipse(irx + 1, iry + 1, irx, iry, (x, y) => c.fillRect(x, y, 1, 1), { dashOn, dashOff });
  return { source: cv, w, h };
}

/**
 * Create a reusable pixel-overlay surface.
 * Pass optional `createCanvas` in headless tests.
 */
export function createPixelOverlay(opts = null) {
  const factory = opts && typeof opts.createCanvas === 'function' ? opts.createCanvas : makeCanvas;
  let canvas = null;
  let ctx = null;
  let width = 0, height = 0;
  let pxScale = 2;
  let view = null;
  let dpr = 1;
  let active = false;
  let hasDrawn = false;
  let minX = 0, minY = 0, maxX = -1, maxY = -1;
  let prevMinX = 0, prevMinY = 0, prevMaxX = -1, prevMaxY = -1;
  let flushedCount = 0;
  let skippedCount = 0;

  function markDirty(x0, y0, x1, y1) {
    const cx0 = x0 < 0 ? 0 : x0;
    const cy0 = y0 < 0 ? 0 : y0;
    const cx1 = x1 >= width ? width - 1 : x1;
    const cy1 = y1 >= height ? height - 1 : y1;
    if (cx0 > cx1 || cy0 > cy1) return;
    if (!hasDrawn) {
      minX = cx0; minY = cy0; maxX = cx1; maxY = cy1;
      hasDrawn = true;
    } else {
      if (cx0 < minX) minX = cx0;
      if (cy0 < minY) minY = cy0;
      if (cx1 > maxX) maxX = cx1;
      if (cy1 > maxY) maxY = cy1;
    }
  }

  function toArtX(sx) {
    return Math.round((sx + view.offX) / pxScale);
  }
  function toArtY(sy) {
    return Math.round((sy + view.offY) / pxScale);
  }

  function px(ax, ay, w = 1, h = 1, color = null) {
    const ix = Math.round(ax), iy = Math.round(ay);
    const iw = Math.max(1, Math.round(w)), ih = Math.max(1, Math.round(h));
    if (ix + iw <= 0 || iy + ih <= 0 || ix >= width || iy >= height) return;
    if (color) ctx.fillStyle = color;
    ctx.fillRect(ix, iy, iw, ih);
    markDirty(ix, iy, ix + iw - 1, iy + ih - 1);
  }

  function lineCss(sx0, sy0, sx1, sy1, color, lineOpts = null) {
    const ax0 = toArtX(sx0), ay0 = toArtY(sy0);
    const ax1 = toArtX(sx1), ay1 = toArtY(sy1);
    const thick = lineOpts && lineOpts.thickness > 1 ? Math.round(lineOpts.thickness) : 1;
    ctx.fillStyle = color;
    if (thick <= 1) {
      plotLine(ax0, ay0, ax1, ay1, (x, y) => px(x, y, 1, 1), lineOpts);
    } else {
      const off = Math.floor(thick / 2);
      plotLine(ax0, ay0, ax1, ay1, (x, y) => px(x - off, y - off, thick, thick), lineOpts);
    }
  }

  function ellipseCss(cx, cy, rxCss, ryCss, color, ellOpts = null) {
    const icx = toArtX(cx), icy = toArtY(cy);
    const irx = Math.max(1, Math.round(rxCss / pxScale));
    const iry = Math.max(1, Math.round(ryCss / pxScale));
    if (icx + irx + 2 < 0 || icx - irx - 2 >= width || icy + iry + 2 < 0 || icy - iry - 2 >= height) return;
    ctx.fillStyle = color;
    plotEllipse(icx, icy, irx, iry, (x, y) => px(x, y, 1, 1), ellOpts);
  }

  function begin(pixelView, scale, deviceRatio = 1) {
    if (!pixelView || !(scale > 1)) { active = false; return false; }
    const m = overlayGridMetrics(pixelView, scale);
    if (!canvas || width !== m.w || height !== m.h) {
      canvas = factory(m.w, m.h);
      ctx = canvas ? canvas.getContext('2d') : null;
      if (!ctx) { active = false; return false; }
      width = m.w;
      height = m.h;
      prevMaxX = -1;
      prevMaxY = -1;
    } else if (prevMaxX >= prevMinX && prevMaxY >= prevMinY) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(prevMinX, prevMinY, prevMaxX - prevMinX + 1, prevMaxY - prevMinY + 1);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    pxScale = m.pxScale;
    view = pixelView;
    dpr = deviceRatio > 0 ? deviceRatio : 1;
    hasDrawn = false;
    minX = width; minY = height; maxX = -1; maxY = -1;
    active = true;
    return true;
  }

  function flush(mainCtx) {
    if (!active || !mainCtx) return false;
    active = false;
    if (!hasDrawn) {
      prevMaxX = -1; prevMaxY = -1;
      skippedCount++;
      return false;
    }
    prevMinX = minX; prevMinY = minY; prevMaxX = maxX; prevMaxY = maxY;
    const rect = overlayCompositeRect(view, dpr);
    mainCtx.save();
    mainCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    mainCtx.imageSmoothingEnabled = false;
    mainCtx.drawImage(canvas, rect.left, rect.top, rect.width, rect.height);
    mainCtx.restore();
    flushedCount++;
    return true;
  }

  /** Solid whole-art-pixel bar (1 art px dark border, dark track, solid fill). */
  function bar(cxCss, topYCss, widthCss, heightCss, ratio, fillCol = null, borderCol = '#020617', trackCol = '#1e293b') {
    const r = clamp(Number.isFinite(ratio) ? ratio : 0, 0, 1);
    const w = Math.max(4, Math.round(widthCss / pxScale));
    const h = Math.max(2, Math.round(heightCss / pxScale));
    const x = toArtX(cxCss) - Math.floor(w / 2);
    const y = Math.round((topYCss + view.offY) / pxScale);
    px(x - 1, y - 1, w + 2, h + 2, borderCol);
    px(x, y, w, h, trackCol);
    const fw = r > 0 ? Math.max(1, Math.round(w * r)) : 0;
    if (fw > 0) px(x, y, Math.min(w, fw), h, fillCol || hpColor(r));
  }

  /** Ground selection ellipse under a selected unit (hard 1-art-px dark casing + gold ring). */
  function selectionRing(sx, sy, zoom, timeSec = 0, outlineOnly = false) {
    const pulse = 1 + Math.sin(timeSec * 4.6) * 0.038;
    const rx = 14 * zoom * pulse;
    const ry = rx * 0.5;
    const cy = sy + 1.4 * zoom;
    const icx = toArtX(sx), icy = toArtY(cy);
    const irx = Math.max(4, Math.round(rx / pxScale));
    const iry = Math.max(2, Math.round(ry / pxScale));
    if (!outlineOnly) {
      ctx.fillStyle = '#2a1b0e';
      plotEllipse(icx, icy, irx + 1, iry + 1, (x, y) => px(x, y, 1, 1));
    }
    ctx.fillStyle = '#f6d365';
    plotEllipse(icx, icy, irx, iry, (x, y) => px(x, y, 1, 1));
    if (!outlineOnly) {
      px(icx - irx, icy, 1, 1, '#fef3c7');
      px(icx + irx, icy, 1, 1, '#fef3c7');
      px(icx, icy - iry, 1, 1, '#fef3c7');
      px(icx, icy + iry, 1, 1, '#fef3c7');
    }
  }

  /** Target ring under a hovered/selected tree or resource deposit. */
  function targetRing(sx, sy, zoom, selected) {
    ellipseCss(sx, sy + 2 * zoom, 20 * zoom, 10 * zoom, selected ? '#ffec8c' : '#e2e8f0');
  }

  /** Selected building diamond footprint: hollow gold outline + cream corner brackets (no fill over WebGPU building). */
  function buildingFootprint(pts, mode, _timeSec = 0) {
    if (!Array.isArray(pts) || pts.length !== 4 || mode === 'fill') return;
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) & 3];
      lineCss(a.x, a.y, b.x, b.y, '#f6d365');
    }
    const t = 0.22;
    for (let i = 0; i < 4; i++) {
      const c = pts[i], a = pts[(i + 3) & 3], n = pts[(i + 1) & 3];
      lineCss(c.x + (a.x - c.x) * t, c.y + (a.y - c.y) * t, c.x, c.y, '#2a1b0e', { thickness: 2 });
      lineCss(c.x, c.y, c.x + (n.x - c.x) * t, c.y + (n.y - c.y) * t, '#2a1b0e', { thickness: 2 });
      lineCss(c.x + (a.x - c.x) * t, c.y + (a.y - c.y) * t, c.x, c.y, '#fef3c7');
      lineCss(c.x, c.y, c.x + (n.x - c.x) * t, c.y + (n.y - c.y) * t, '#fef3c7');
    }
  }

  /** Crisp pixel-art villager chop chips (solid 1-art-px flecks). */
  function chopChips(sx, sy, zoom, timeSec) {
    const t = Number.isFinite(timeSec) ? timeSec : 0;
    for (let i = 0; i < 4; i++) {
      const ph = (t * 2.2 + i * 0.27) % 1;
      if (ph > 0.85) continue;
      const dir = i % 2 ? 1 : -1;
      const ax = toArtX(sx + dir * (6 + ph * 12) * zoom);
      const ay = toArtY(sy - (12 + Math.sin(ph * Math.PI) * 4) * zoom);
      px(ax, ay, 1, 1, '#e9c98d');
    }
  }

  /** Hard-edged pixel-art projectile matching `drawCivProjectile` flight arc & angle. */
  function projectile(sx, sy, tx, ty, progress, proj, zoom) {
    const p = clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
    const kind = (proj?.kind || proj?.type || 'arrow').toString().toLowerCase();
    const dx = tx - sx, dy = ty - sy;
    const dist = Math.hypot(dx, dy);
    const isFlat = kind === 'laser' || kind === 'beam' || kind === 'plasma' || kind === 'rail_beam' ||
      kind === 'bullet' || kind === 'musket' || kind === 'tracer' || kind === 'tank_shell' ||
      kind === 'sniper_trace' || kind === 'sniper' || kind === 'rocket' || kind === 'missile' ||
      kind === 'flame_jet' || kind === 'flame';
    let x = sx + dx * p, y = sy + dy * p, angle = Math.atan2(dy, dx);
    if (!isFlat) {
      const isHeavy = kind === 'cannonball' || kind === 'shell' || kind === 'artillery' || kind === 'boulder' || kind === 'rock' || kind === 'trebuchet';
      const defArc = isHeavy ? Math.min(70 * zoom, dist * 0.34 + 14 * zoom) : Math.min(42 * zoom, dist * 0.22 + 8 * zoom);
      const arcH = Number.isFinite(proj?.arcHeight) ? proj.arcHeight * zoom : defArc;
      y += -4 * arcH * p * (1 - p);
      angle = Math.atan2(dy - 4 * arcH * (1 - 2 * p), dx);
    }
    const cx = toArtX(x), cy = toArtY(y);
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const pxA = -sa, pyA = ca; // perpendicular unit vector
    const accent = typeof proj?.color === 'string' && proj.color ? proj.color : '#fbf6ea';

    if (kind === 'boulder' || kind === 'rock' || kind === 'cannonball' || kind === 'shell' || kind === 'artillery') {
      const col = kind === 'boulder' || kind === 'rock' ? '#968d78' : '#3a2c26';
      px(cx - 1, cy - 1, 3, 3, '#2b1d16');
      px(cx - 1, cy - 1, 2, 2, col);
      px(cx - 1, cy - 1, 1, 1, '#c6bca4');
      return;
    }
    if (kind === 'laser' || kind === 'beam' || kind === 'plasma' || kind === 'rail_beam') {
      const col = accent !== '#fbf6ea' ? accent : '#38bdf8';
      ctx.fillStyle = col;
      plotLine(cx - ca * 7, cy - sa * 7, cx + ca * 5, cy + sa * 5, (lx, ly) => px(lx, ly, 1, 1));
      px(cx, cy, 1, 1, '#fbf6ea');
      return;
    }
    if (kind === 'bullet' || kind === 'musket' || kind === 'tracer' || kind === 'sniper_trace' || kind === 'sniper') {
      ctx.fillStyle = '#fde68a';
      plotLine(cx - ca * 4, cy - sa * 4, cx + ca * 2, cy + sa * 2, (lx, ly) => px(lx, ly, 1, 1));
      px(Math.round(cx + ca * 2), Math.round(cy + sa * 2), 1, 1, '#fbf6ea');
      return;
    }
    if (kind === 'fireball' || kind === 'flame' || kind === 'flame_jet') {
      px(cx - 1, cy - 1, 3, 3, '#ea580c');
      px(cx, cy, 2, 2, '#facc15');
      return;
    }
    // Default: arrow / javelin / bolt in whole art pixels (zero rotation blur).
    const half = kind === 'javelin' ? 5 : 4;
    const tx0 = Math.round(cx - ca * half), ty0 = Math.round(cy - sa * half);
    const tx1 = Math.round(cx + ca * half), ty1 = Math.round(cy + sa * half);
    // Faint crisp trail pixel behind tail
    px(Math.round(cx - ca * (half + 2)), Math.round(cy - sa * (half + 2)), 1, 1, '#e6dccb');
    // Pale wooden shaft over a dark underline, so it shows on grass and on bodies
    ctx.fillStyle = '#2b1d16';
    plotLine(tx0, ty0 + 1, tx1, ty1 + 1, (lx, ly) => px(lx, ly, 1, 1));
    ctx.fillStyle = '#e2c08a';
    plotLine(tx0, ty0, tx1, ty1, (lx, ly) => px(lx, ly, 1, 1));
    // Broadhead tip
    px(Math.round(cx + ca * (half + 1)), Math.round(cy + sa * (half + 1)), 1, 1, '#e2e8f0');
    px(tx1, ty1, 1, 1, '#cbd5e1');
    // Fletching wings
    px(Math.round(tx0 + pxA), Math.round(ty0 + pyA), 1, 1, accent);
    px(Math.round(tx0 - pxA), Math.round(ty0 - pyA), 1, 1, accent);
  }

  /** Pixel-art battle VFX event (crisp rings, '+' sparkles, bursts — no gradients). */
  function vfxEvent(evt, sx, sy, zoom) {
    const maxTtl = Number.isFinite(evt.maxTtl) ? evt.maxTtl : 30;
    const ttl = Number.isFinite(evt.ttl) ? evt.ttl : maxTtl * 0.5;
    const progress = maxTtl > 0 ? clamp(1 - ttl / maxTtl, 0, 1) : 0.5;
    if (progress >= 0.999) return;
    const radius = Math.max(4, Number.isFinite(evt.radius) ? evt.radius : 18) * zoom;
    const color = typeof evt.color === 'string' && evt.color ? evt.color : '#facc15';
    const kind = typeof evt.kind === 'string' ? evt.kind : 'explosion';
    const icx = toArtX(sx), icy = toArtY(sy);
    const ir = Math.max(2, Math.round(radius / pxScale));

    if (kind === 'heal_pulse' || kind === 'shaman_heal') {
      const expand = Math.pow(progress, 0.7);
      const lift = Math.round(expand * 9);
      const erx = Math.max(3, Math.round(ir * (0.35 + expand * 0.75)));
      const ery = Math.max(2, Math.round(erx * 0.5));
      ctx.fillStyle = '#34d399';
      plotEllipse(icx, icy - lift, erx, ery, (x, y) => px(x, y, 1, 1), { dashOn: 3, dashOff: 2 });
      // Crisp 3x3 pixel '+' sparkles
      if (progress < 0.85) {
        const plusCol = kind === 'shaman_heal' ? '#86efac' : '#fde047';
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + progress * 1.4;
          const sxp = Math.round(icx + Math.cos(a) * erx * 0.65);
          const syp = Math.round(icy - lift - 2 - (i % 2) * 3 + Math.sin(a) * ery * 0.45);
          px(sxp - 1, syp, 3, 1, plusCol);
          px(sxp, syp - 1, 1, 3, plusCol);
        }
      }
      return;
    }
    if (kind === 'hit_spark') {
      const r = Math.max(2, Math.round(ir * (0.3 + progress * 0.6)));
      px(icx, icy, 1, 1, '#fbf6ea');
      if (progress < 0.8) {
        for (let i = 0; i < 4; i++) {
          const a = i * (Math.PI / 2) + 0.4 + progress * 0.3;
          px(Math.round(icx + Math.cos(a) * r), Math.round(icy + Math.sin(a) * r), 1, 1, color);
        }
      }
      return;
    }
    if (kind === 'city_capture') {
      const expand = Math.pow(progress, 0.65);
      const erx = Math.max(4, Math.round(ir * (0.3 + expand * 1.1)));
      const ery = Math.max(2, Math.round(erx * 0.5));
      ctx.fillStyle = color;
      plotEllipse(icx, icy, erx, ery, (x, y) => px(x, y, 1, 1));
      ctx.fillStyle = '#fde047';
      plotEllipse(icx, icy - 2, Math.max(2, erx - 3), Math.max(1, ery - 2), (x, y) => px(x, y, 1, 1), { dashOn: 2, dashOff: 2 });
      return;
    }
    // explosion / default
    const expand = Math.pow(progress, 0.55);
    const cr = Math.max(2, Math.round(ir * (0.25 + expand * 0.75)));
    ctx.fillStyle = progress < 0.5 ? '#f97316' : '#54433a';
    plotEllipse(icx, icy, cr, Math.max(2, Math.round(cr * 0.65)), (x, y) => px(x, y, 1, 1));
    if (progress < 0.55) {
      px(icx - 1, icy - 1, 3, 3, '#facc15');
      px(icx, icy, 1, 1, '#fbf6ea');
    }
  }

  /** Crisp pixel-art sonar sweep (outer dashed ring, expanding ping, sweeping line). */
  function sonarSweep(sx, sy, radiusPx, timeSec = 0) {
    const rx = Math.max(3, Math.round(radiusPx / pxScale));
    const ry = Math.max(2, Math.round(rx * 0.5));
    const icx = toArtX(sx), icy = toArtY(sy);
    ctx.fillStyle = '#22d3ee';
    plotEllipse(icx, icy, rx, ry, (x, y) => px(x, y, 1, 1), { dashOn: 3, dashOff: 3 });
    const ping = ((timeSec * 0.55) % 1 + 1) % 1;
    const prx = Math.max(2, Math.round(rx * (0.15 + ping * 0.85)));
    const pry = Math.max(1, Math.round(ry * (0.15 + ping * 0.85)));
    ctx.fillStyle = '#67e8f9';
    plotEllipse(icx, icy, prx, pry, (x, y) => px(x, y, 1, 1), { dashOn: 2, dashOff: 3 });
    const a = (timeSec * 1.65) % (Math.PI * 2);
    ctx.fillStyle = '#a5f3fc';
    plotLine(icx, icy, icx + Math.cos(a) * rx, icy + Math.sin(a) * ry, (x, y) => px(x, y, 1, 1));
  }

  /** Crisp pixel-art station supply pulse ring. */
  function stationPulse(sx, sy, zoom, tick, idx) {
    const phase = ((tick * 0.015 + idx * 0.27) % 1 + 1) % 1;
    const rx = (22 + phase * 42) * zoom;
    const ry = rx * 0.5;
    ellipseCss(sx, sy + 2 * zoom, rx, ry, '#34d399', { dashOn: 3, dashOff: 3 });
  }

  /** Crisp pixel-art dashed trade caravan route line. */
  function tradeRoute(x0, y0, x1, y1, timeSec = 0) {
    lineCss(x0, y0, x1, y1, '#facc15', { dashOn: 3, dashOff: 3, dashPhase: -Math.floor(timeSec * 4) });
  }

  /** Crisp pixel-art rally path line, target ring, pole, and pennant. */
  function rallyFlag(bsx, bsy, rsx, rsy, factionColor, zoom, tick) {
    const col = factionColor || '#34d399';
    lineCss(bsx, bsy, rsx, rsy, col, { dashOn: 3, dashOff: 2 });
    const s = clamp(zoom, 0.65, 1.8);
    ellipseCss(rsx, rsy, 7 * s, 3.6 * s, col);
    const rx = toArtX(rsx), ry = toArtY(rsy);
    const poleH = Math.max(6, Math.round((18 * s) / pxScale));
    px(rx, ry - poleH, 1, poleH, '#e2e8f0');
    const wave = Math.round(Math.sin(tick * 0.2));
    px(rx + 1, ry - poleH, 4, 3, col);
    px(rx + 5, ry - poleH + 1 + (wave > 0 ? 1 : 0), 2, 2, col);
    px(rx + 7, ry - poleH + 1 + (wave > 0 ? 1 : 0), 1, 1, col);
  }

  return {
    get canvas() { return canvas; },
    get ctx() { return ctx; },
    get width() { return width; },
    get height() { return height; },
    get pxScale() { return pxScale; },
    get active() { return active; },
    get hasDrawn() { return hasDrawn; },
    get stats() { return { flushedCount, skippedCount, width, height, minX, minY, maxX, maxY }; },
    begin,
    flush,
    toArtX,
    toArtY,
    px,
    line: lineCss,
    ellipse: ellipseCss,
    bar,
    selectionRing,
    targetRing,
    buildingFootprint,
    chopChips,
    projectile,
    vfxEvent,
    sonarSweep,
    stationPulse,
    tradeRoute,
    rallyFlag,
  };
}
