/**
 * Screen-space Canvas2D overlay for RTS feedback such as unit work-order pins and palisade placement plans.
 */
import { viewerFaction } from '../../renderer/civ/viewerFaction.js';
import { drawPalisadePlan } from '../../renderer/civ/palisadeSprites.js';

const WORK_MARKERS = {
  chop: ['🪓', '#a3e675'], mine: ['⛏️', '#88d9ff'],
  build: ['🔨', '#ffbb68'], forage: ['🧺', '#ffe477'],
};

// Keep the pin on the target while the tool swings twice above it.
function drawWorkMarker(ctx, q, action, p) {
  const [icon, color] = WORK_MARKERS[action];
  const swing = Math.sin(p * Math.PI * 2) ** 2;
  ctx.save();
  ctx.translate(q.x, q.y);
  ctx.globalAlpha = Math.min(1, (1 - p) * 4);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-6, -15); ctx.lineTo(0, -2); ctx.lineTo(6, -15);
  ctx.fill();
  ctx.translate(0, -28);
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fillStyle = '#17222e';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.translate(0, 2 - 4 * swing);
  if (action !== 'forage') ctx.rotate(0.8 * swing - 0.35);
  ctx.font = '20px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(icon, 0, 0);
  ctx.restore();
}

// W14c: screen-space overlay for touch-first RTS commands: placement ghost (valid/invalid tiles) and rally flag.
// Also the wall being drawn and the animals of a raid.
// Pure 2D canvas on top of the map; pointer-events none so taps reach the map canvas.
export function createRtsOverlay({ container, getRenderer, getRts, getGame, getTool, onRaid }) {
  const cv = document.createElement('canvas');
  cv.className = 'rts-overlay';
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:6';
  container.append(cv);
  let raf = 0, dead = false;
  const proj = (r, fx, fy) => { const w = r.tileCenterScreen(fx, fy); return r.camera.worldToScreen(w.x, w.y); };
  const TILE_LOOK = {
    good: ['rgba(74,222,128,.38)', '#bbf7d0'], short: ['rgba(250,204,21,.34)', '#fde68a'], bad: ['rgba(248,113,113,.5)', '#fecaca'],
  };
  /** One map tile, tinted. */
  function diamond(ctx, r, t, look) {
    const [fill, line] = TILE_LOOK[look];
    ctx.beginPath();
    for (const [dx, dy] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) { const p = proj(r, t.x + dx, t.y + dy); ctx.lineTo(p.x, p.y); }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  function label(ctx, text, x, y, ok) {
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,.75)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = ok ? '#dcfce7' : '#fecaca';
    ctx.fillText(text, x, y);
  }

  /** The drawn wall line as it will stand: green can be built, yellow lacks wood, red is taken or wet. */
  function drawWallPlan(ctx, r, plan, hover, st) {
    const tiles = plan.tiles.length ? plan.tiles : hover ? [{ ...hover, ok: true }] : [];
    for (const t of tiles) diamond(ctx, r, t, t.ok ? 'good' : t.short ? 'short' : 'bad');
    const walls = plan.tiles.filter((t) => !t.reason).map((t) => ({ typeId: 'palisade_wall', x: t.x, y: t.y }));
    if (!walls.length) return;
    ctx.save();
    ctx.globalAlpha = 0.82;
    drawPalisadePlan(ctx, walls, st?.civBuildings || [], (x, y) => proj(r, x, y), r.camera.zoom, viewerFaction(st)?.color, viewerFaction(st)?.eraIndex);
    ctx.restore();
  }

  let alarm = null; // the raid already announced
  /** Rings the animals of a raid, points at them from the edge of the screen, and raises the alarm once. */
  function markRaiders(ctx, r, st, W, H) {
    const raid = st?.civRaid;
    if (alarm === null || (raid && raid.alert < alarm)) alarm = raid?.alert || 0;
    if (!raid?.alert) return;
    const raiders = (st.civGame || []).filter((d) => d?.raid && !d.raid.gone && d.state !== 'dead');
    if (raid.alert !== alarm) { alarm = raid.alert; onRaid?.({ species: raid.species, count: raiders.length, x: raid.x, y: raid.y }); }
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 180);
    ctx.save();
    for (const d of raiders) {
      const p = proj(r, d.x, d.y);
      ctx.strokeStyle = 'rgba(239,68,68,' + (0.55 + 0.4 * pulse).toFixed(2) + ')';
      ctx.fillStyle = '#ef4444';
      if (p.x > 20 && p.y > 20 && p.x < W - 20 && p.y < H - 20) {
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, 13 * r.camera.zoom, 6.5 * r.camera.zoom, 0, 0, Math.PI * 2);
        ctx.stroke();
        continue;
      }
      const a = Math.atan2(p.y - H / 2, p.x - W / 2), k = Math.min((W / 2 - 34) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - 34) / Math.abs(Math.sin(a) || 1e-6));
      ctx.save();
      ctx.translate(W / 2 + Math.cos(a) * k, H / 2 + Math.sin(a) * k);
      ctx.rotate(a);
      ctx.globalAlpha = 0.6 + 0.4 * pulse;
      ctx.beginPath();
      ctx.moveTo(14, 0); ctx.lineTo(-8, -10); ctx.lineTo(-3, 0); ctx.lineTo(-8, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function frame() {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    const r = getRenderer?.(), rts = getRts?.();
    if (!r?.camera || !rts) return;
    const sel = rts.getSelection?.();
    const place = sel?.pendingBuildTypeId ? rts.getPlacement?.() : null;
    const st = getGame?.()?.state;
    let rally = null;
    if (sel?.selectedBuildingId != null && st?.civBuildings) {
      const b = st.civBuildings.find((x) => x && x.id === sel.selectedBuildingId);
      if (b?.rallyPoint) rally = b.rallyPoint;
    }
    const W = Math.round(cv.clientWidth), H = Math.round(cv.clientHeight);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    const tool = getTool?.();
    const plan = tool?.id === 'palisade_wall' ? tool.plan() : null;
    if (plan) drawWallPlan(ctx, r, plan, tool.hover, st);
    if (place) {
      for (const t of place.tiles) diamond(ctx, r, t, t.ok ? (place.ok ? 'good' : 'short') : 'bad');
      const m = proj(r, place.x + (place.w - 1) / 2, place.y + (place.h - 1) / 2), gate = place.typeId === 'palisade_gate';
      if (gate) {
        ctx.save();
        ctx.globalAlpha = place.ok ? 0.85 : 0.5;
        drawPalisadePlan(ctx, [{ typeId: place.typeId, x: place.x, y: place.y, w: place.w, h: place.h, orientation: place.orientation }], [], (x, y) => proj(r, x, y), r.camera.zoom, viewerFaction(st)?.color, viewerFaction(st)?.eraIndex);
        ctx.restore();
      }
      label(ctx, place.name + (place.ok ? '' : ' - ' + String(place.reason).replace(/_/g, ' ')), m.x, m.y - (gate ? 72 * r.camera.zoom : 8), place.ok);
    }
    // Ground move-order pulse + converging chevron animation
    const markers = rts.getMoveMarkers?.() || [];
    if (markers.length) {
      const now = performance.now();
      ctx.save();
      for (let i = 0; i < markers.length; i++) {
        const mk = markers[i];
        const p = Math.min(1, Math.max(0, (now - mk.t0) / mk.duration));
        const alpha = 1 - p;
        const q = proj(r, mk.x, mk.y);
        if (WORK_MARKERS[mk.action]) {
          drawWorkMarker(ctx, q, mk.action, p);
          continue;
        }
        const rx = 6 + p * 22;
        const ry = rx * 0.5;
        ctx.strokeStyle = 'rgba(74, 222, 128, ' + (alpha * 0.95).toFixed(2) + ')';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(q.x, q.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(187, 247, 208, ' + (alpha * 0.9).toFixed(2) + ')';
        ctx.beginPath();
        ctx.arc(q.x, q.y, 3.2 * (1 - p * 0.4), 0, Math.PI * 2);
        ctx.fill();
        const cy = q.y - 18 + p * 12;
        ctx.strokeStyle = 'rgba(134, 239, 172, ' + alpha.toFixed(2) + ')';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(q.x - 7, cy - 6);
        ctx.lineTo(q.x, cy);
        ctx.lineTo(q.x + 7, cy - 6);
        ctx.stroke();
      }
      ctx.restore();
    }
    markRaiders(ctx, r, st, W, H);
    if (rally) {
      const q = proj(r, rally.x, rally.y);
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x, q.y - 24); ctx.stroke();
      ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.moveTo(q.x, q.y - 24); ctx.lineTo(q.x + 16, q.y - 19); ctx.lineTo(q.x, q.y - 13); ctx.closePath(); ctx.fill();
    }
  }
  raf = requestAnimationFrame(frame);
  return { canvas: cv, destroy() { dead = true; cancelAnimationFrame(raf); cv.remove(); } };
}
