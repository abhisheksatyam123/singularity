/** World-space research map. Canvas draws the circuitry; inventions stay native buttons. */
const DX = 196, DY = 162;
const COLORS = ['#ffbe60', '#ffa972', '#ffca8a', '#ffdc86', '#b7d3da', '#98ccff', '#56edec', '#adacff'];
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function layoutTechGraph(techs, eras) {
  const byId = new Map(techs.map(t => [t.id, t]));
  const nodes = new Map(), bands = [], edges = [];
  let x = 0, height = 0;
  for (const era of eras) {
    const group = techs.filter(t => t.eraId === era.id);
    if (!group.length) continue;
    const columns = [];
    const depths = new Map();
    const depth = t => {
      if (depths.has(t)) return depths.get(t);
      const parents = t.prereqs.map(id => byId.get(id)).filter(p => p?.eraId === era.id);
      const result = parents.length ? 1 + Math.max(...parents.map(depth)) : 0;
      depths.set(t, result);
      return result;
    };
    // Make the three final branches converge from one column into the core.
    const core = group.find(t => t.id === 'singularity_core');
    for (const t of group) {
      const col = core?.prereqs.includes(t.id) ? depth(core) - 1 : depth(t);
      (columns[col] ??= []).push(t);
    }
    const rows = Math.max(...columns.map(c => c.length));
    for (const [col, items] of columns.entries()) {
      // Keep branches close to their parents, and spread sparse columns into the gaps.
      const rank = t => {
        const parents = t.prereqs.map(id => nodes.get(id)).filter(Boolean);
        return parents.reduce((sum, p) => sum + p.y, 0) / (parents.length || 1);
      };
      items.sort((a, b) => rank(a) - rank(b));
      const step = DY * Math.min(1.36, rows / items.length);
      items.forEach((tech, row) => {
        const node = { tech, era, color: COLORS[era.index], x: x + col * DX, y: (row - (items.length - 1) / 2) * step };
        nodes.set(tech.id, node);
      });
    }
    const w = columns.length * DX;
    height = Math.max(height, rows * DY);
    bands.push({ era, group, x: x + (w - DX) / 2, w, h: rows * DY, color: COLORS[era.index] });
    x += w + 54;
  }
  for (const to of nodes.values()) {
    const nearest = Math.max(...to.tech.prereqs.map(id => nodes.get(id)?.x ?? -Infinity));
    for (const id of to.tech.prereqs) {
      const from = nodes.get(id);
      if (from) edges.push({ from, to, nearest: from.x === nearest });
    }
  }
  return { nodes, edges, bands, width: x - 54, height };
}

function star(ctx, x, y, size) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4, r = i % 2 ? size * 0.18 : size;
    ctx.lineTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r);
  }
  ctx.fill();
}

function burst(ctx, node, seconds) {
  const { x, y, color } = node;
  const p = clamp((seconds - 0.18) / 1.55, 0, 1);
  const r = 44 + 166 * (1 - (1 - p) ** 3);
  ctx.save();
  ctx.translate(x, y);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = (1 - p) ** 2;
  const flash = ctx.createRadialGradient(0, 0, 25, 0, 0, r + 42);
  flash.addColorStop(0, '#fff9da');
  flash.addColorStop(0.4, color + '99');
  flash.addColorStop(1, color + '00');
  ctx.fillStyle = flash;
  ctx.fillRect(-260, -260, 520, 520);
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 9;
  for (const radius of [r, r * 0.75]) {
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.stroke();
  }
  for (let i = 0; i < 48; i++) {
    ctx.rotate(Math.PI / 24);
    const d = r * (0.6 + (i * 17 % 23) / 34);
    ctx.fillStyle = i % 3 ? color : '#fffbe1';
    if (i % 5 === 0) star(ctx, d, 0, 6 + 6 * Math.sin(i + seconds * 16));
    else ctx.fillRect(d, -1, (i % 6 ? 2 + i % 7 : 60) * (1 - p), 2);
  }
  ctx.restore();
}

function paintEdge(ctx, edge, focus, now, unlock, elapsed) {
  const { from: a, to: b } = edge;
  const dx = b.x - a.x, dy = b.y - a.y;
  const incoming = b === focus, outgoing = a === focus;
  const active = incoming || outgoing;
  const charge = active && focus === unlock;
  const met = a.status === 'unlocked';
  const long = dx > DX * 1.5;
  // Cross-age cables share distant ancestors. Reveal them on inspection, not as a wall of wires.
  if (long && !active && a.era !== b.era && !edge.nearest) return;
  const finale = b.tech.id === 'singularity_core';
  const tint = finale ? '#75e9ff' : incoming ? a.color : b.color;
  const color = active || met ? tint : '#6690ac';
  ctx.globalAlpha = active ? 1 : long ? 0.24 : met ? 0.84 : 0.58;
  ctx.beginPath(); ctx.moveTo(a.x, a.y);
  const bend = Math.min(90, dx * 0.38);
  const lift = long && Math.abs(dy) < DY ? (a.y > 0 ? 100 : -100) : 0;
  ctx.lineTo(a.x + 38, a.y);
  ctx.bezierCurveTo(a.x + bend + 35, a.y + lift, b.x - bend - 35, b.y + lift, b.x - 38, b.y);
  ctx.lineTo(b.x, b.y);
  if (active || met) {
    if (finale) {
      ctx.shadowBlur = 10; ctx.shadowColor = tint;
      ctx.lineWidth = 16; ctx.strokeStyle = '#79cdff30'; ctx.stroke();
    }
    ctx.lineWidth = active ? 10 : 7;
    ctx.strokeStyle = color + '35'; ctx.stroke();
  }
  ctx.lineWidth = active ? 3 : 2;
  ctx.strokeStyle = color; ctx.stroke();
  if (active || (finale && met)) {
    ctx.strokeStyle = '#fffde0'; ctx.lineWidth = 1.8;
    ctx.setLineDash([9, 16, 2, 48]);
    ctx.lineDashOffset = -now * (charge ? 300 : 64);
    ctx.stroke(); ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    ctx.fillStyle = tint;
    ctx.beginPath(); ctx.moveTo(b.x - 55, b.y); ctx.lineTo(b.x - 65, b.y - 5); ctx.lineTo(b.x - 65, b.y + 5); ctx.fill();
  }
  if (charge && elapsed < 1.1) {
    // Sweep a spark along the same cubic, first into the medal, then out to its children.
    const p = a === unlock ? clamp((elapsed - 0.22) / 0.75, 0, 1) : clamp(elapsed / 0.22, 0, 1);
    const q = 1 - p;
    const x = a.x + 38 * q ** 3 + 3 * q * p * (q * (bend + 35) + p * (dx - bend - 35)) + p ** 3 * (dx - 38);
    const y = a.y + dy * p * p * (3 - 2 * p) + lift * 3 * p * q;
    ctx.shadowColor = tint; ctx.shadowBlur = 12; ctx.fillStyle = '#fff';
    star(ctx, x, y, 12); ctx.shadowBlur = 0;
  }
  ctx.globalAlpha = 1;
}

export function createTechGraph(body, eraBar, { onSelect, setInvention }) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const layer = document.createElement('div');
  layer.className = 'tech-world';
  const controls = document.createElement('div');
  controls.className = 'tech-controls';
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let graph, selected, hovered, unlock, unlockAt, frame, moving, currentEra;
  let width = 0, height = 0, scale = 1, cx = 0, cy = 0;
  let following = null, lastDraw = 0;
  const pointers = new Map();
  let dragged = false;
  body.append(canvas, layer, controls);

  function schedule() {
    if (!frame && graph && body.clientWidth) frame = requestAnimationFrame(draw);
  }

  function position() {
    cx = clamp(cx, 0, graph.width - DX);
    cy = clamp(cy, -graph.height / 2, graph.height / 2);
    const left = width / 2 - cx * scale, top = height / 2 - cy * scale;
    layer.style.transform = 'translate(' + left + 'px,' + top + 'px) scale(' + scale + ')';
    body.style.setProperty('--grid', 44 * Math.max(0.5, scale) + 'px');
    body.style.backgroundPosition = left + 'px ' + top + 'px';
    layer.classList.toggle('compact', scale < 0.58);
    const band = graph.bands.find(b => cx < b.x + b.w / 2 + 27) || graph.bands.at(-1);
    if (band !== currentEra) {
      currentEra?.btn.classList.remove('is-viewing');
      currentEra = band;
      band.btn.classList.add('is-viewing');
      band.btn.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
    schedule();
  }

  function go(target, animate = true) {
    following = target;
    const zoom = target.w
      ? clamp(Math.min(width / target.w, (height - 24) / target.h), target.era ? 0.74 : 0.05, 1.28)
      : Math.max(1, scale);
    if (animate && !motion.matches) {
      moving = { x: cx, y: cy, scale, target, zoom, start: performance.now() };
      schedule();
    } else {
      moving = null; cx = target.x; cy = target.y || 0; scale = zoom; position();
    }
  }

  function resize() {
    if (!body.clientWidth || !graph) return;
    width = body.clientWidth; height = body.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (following && !moving) go(following, false);
    else position();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(body);
  motion.addEventListener('change', schedule);

  function draw(time) {
    frame = 0;
    if (!body.clientWidth) return;
    // Reserve full frame rate for gestures, camera travel and discoveries.
    if (!moving && !unlock && !pointers.size && !motion.matches && time - lastDraw < 30) {
      schedule();
      return;
    }
    lastDraw = time;
    if (moving) {
      const p = 1 - (1 - clamp((time - moving.start) / 390, 0, 1)) ** 3;
      cx = moving.x + (moving.target.x - moving.x) * p;
      cy = moving.y + ((moving.target.y || 0) - moving.y) * p;
      scale = moving.scale + (moving.zoom - moving.scale) * p;
      if (p >= 1) moving = null;
      position();
    }
    const elapsed = (time - unlockAt) / 1000;
    if (elapsed > 1.75 || motion.matches) unlock = null;
    const now = motion.matches ? 0 : time / 1000;
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.translate(width / 2, height / 2); ctx.scale(scale, scale); ctx.translate(-cx, -cy);
    const left = cx - width / scale / 2, right = cx + width / scale / 2;
    const top = cy - height / scale / 2, bottom = cy + height / scale / 2;
    // Deterministic glints, attached to the blueprint, not the screen.
    ctx.fillStyle = '#9cdfff';
    const spacing = 128 * Math.max(1, Math.ceil(0.55 / scale));
    for (let col = Math.floor(left / spacing); col < right / spacing; col++) {
      for (let row = Math.floor(top / spacing); row < bottom / spacing; row++) {
        const seed = Math.sin(col * 276 + row * 173) * 1357;
        ctx.globalAlpha = 0.36 + Math.sin(seed + now * 1.6) * 0.24;
        star(ctx, col * spacing + Math.abs(seed % spacing), row * spacing + Math.abs(seed % spacing), 1.5 + Math.abs(seed % 3));
      }
    }
    ctx.globalAlpha = 1;
    const focus = unlock || hovered || selected;
    for (const foreground of [false, true]) {
      for (const edge of graph.edges) {
        const { from, to } = edge;
        if (from.x > right || to.x < left) continue;
        if ((from === focus || to === focus) !== foreground) continue;
        paintEdge(ctx, edge, focus, now, unlock, elapsed);
      }
    }
    if (unlock && elapsed >= 0.18) burst(ctx, unlock, elapsed);
    ctx.restore();
    if (!motion.matches) schedule();
  }

  function zoomAt(factor, x = 0, y = 0) {
    following = moving = null;
    const next = clamp(scale * factor, Math.min(0.18, width / graph.width), 2.2);
    cx += x * (1 / scale - 1 / next); cy += y * (1 / scale - 1 / next);
    scale = next; position();
  }
  function control(label, text, action) {
    const btn = document.createElement('button'); btn.type = 'button';
    btn.title = label; btn.setAttribute('aria-label', label); btn.textContent = text;
    btn.addEventListener('click', action); controls.append(btn);
  }
  control('Zoom out', '−', () => zoomAt(0.78));
  control('Zoom in', '+', () => zoomAt(1.28));
  control('Show all eras', 'All', () => go({ x: (graph.width - DX) / 2, w: graph.width, h: graph.height }));
  control('Center on selection', 'Focus', () => go(selected));
  body.addEventListener('wheel', e => {
    e.preventDefault(); e.stopPropagation();
    const rect = body.getBoundingClientRect();
    zoomAt(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -180, 180) / 500),
      e.clientX - rect.left - width / 2, e.clientY - rect.top - height / 2);
  }, { passive: false });
  body.addEventListener('pointerdown', e => {
    if (controls.contains(e.target) || e.button !== 0) return;
    if (!pointers.size) dragged = false;
    pointers.set(e.pointerId, e);
    if (pointers.size > 1) dragged = true;
    (e.target.closest('.tech-orb') || body).setPointerCapture(e.pointerId);
  });
  body.addEventListener('pointermove', e => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.clientX, dy = e.clientY - prev.clientY;
    if (!dragged && Math.hypot(dx, dy) < 5) return;
    dragged = true; following = moving = hovered = null;
    body.classList.add('is-panning');
    if (pointers.size === 2) {
      const other = [...pointers.values()].find(p => p !== prev);
      const dist = p => Math.max(1, Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY));
      const rect = body.getBoundingClientRect();
      zoomAt(dist(e) / dist(prev), (prev.clientX + other.clientX - width) / 2 - rect.left,
        (prev.clientY + other.clientY - height) / 2 - rect.top);
    }
    cx -= dx / scale / pointers.size; cy -= dy / scale / pointers.size;
    pointers.set(e.pointerId, e); position();
  });
  body.addEventListener('lostpointercapture', e => {
    pointers.delete(e.pointerId);
    if (!pointers.size) body.classList.remove('is-panning');
  });

  function build(techs, eras) {
    graph = layoutTechGraph(techs, eras);
    layer.replaceChildren(); eraBar.replaceChildren();
    currentEra = hovered = following = moving = null;
    for (const band of graph.bands) {
      const btn = document.createElement('button'); btn.type = 'button';
      btn.className = 'civ-erabar-btn';
      btn.style.setProperty('--era', band.color);
      btn.textContent = band.era.name.replace(/ Age$/i, '').split('&')[0].trim();
      const count = document.createElement('span'); btn.append(count);
      btn.addEventListener('click', () => go(band));
      eraBar.append(btn); band.btn = btn; band.count = count;
    }
    for (const node of graph.nodes.values()) {
      const { tech, era, x, y } = node;
      const btn = document.createElement('button'); btn.type = 'button';
      btn.className = 'tech-orb'; btn.dataset.techId = tech.id;
      btn.style.left = x + 'px'; btn.style.top = y + 'px';
      btn.style.setProperty('--era', node.color);
      btn.style.setProperty('--metal', era.index);
      if (tech.id === 'singularity_core') btn.classList.add('is-core');
      const medal = document.createElement('span'); medal.className = 'tech-medal';
      const ico = document.createElement('i'); ico.className = 'tech-invention'; setInvention(ico, tech);
      const badge = document.createElement('span'); badge.className = 'tech-state';
      const name = document.createElement('span'); name.className = 'tech-label'; name.textContent = tech.name;
      medal.append(ico, badge); btn.append(medal, name);
      btn.addEventListener('pointerenter', e => {
        if (e.pointerType !== 'touch' && !pointers.size) { hovered = node; schedule(); }
      });
      btn.addEventListener('pointerleave', () => { hovered = null; schedule(); });
      btn.addEventListener('focus', () => {
        if (btn.matches(':focus-visible') && !pointers.size) go(node);
      });
      btn.addEventListener('click', e => {
        if (dragged && e.detail) return;
        onSelect(tech.id);
        if (scale < 0.58) go(node);
      });
      layer.append(btn); node.btn = btn; node.badge = badge;
    }
  }

  function update(status, progress, selectedId, eraIndex) {
    selected = graph.nodes.get(selectedId);
    for (const node of graph.nodes.values()) {
      const id = node.tech.id, state = status.get(id);
      const pressed = node === selected;
      if (node.status === state && state !== 'researching' && node.pressed === pressed) continue;
      node.pressed = pressed;
      node.status = state;
      node.btn.dataset.state = state;
      node.btn.setAttribute('aria-pressed', String(pressed));
      node.btn.setAttribute('aria-label', node.tech.name + ', ' + state + (state === 'researching' ? ' ' + progress + '%' : ''));
      if (state === 'researching') node.btn.style.setProperty('--progress', progress + '%');
      node.badge.textContent = state === 'researching' ? progress + '%' : state === 'available' ? '+' : '';
    }
    for (const band of graph.bands) {
      const n = band.group.filter(t => status.get(t.id) === 'unlocked').length;
      band.count.textContent = n + '/' + band.group.length;
      band.btn.title = band.era.name + ' · ' + n + ' of ' + band.group.length + ' researched';
      band.btn.setAttribute('aria-current', String(band.era.index === eraIndex));
      band.btn.style.setProperty('--done', 100 * n / band.group.length + '%');
    }
    schedule();
  }
  function stop() {
    cancelAnimationFrame(frame); frame = 0;
    unlock = hovered = moving = null;
    pointers.clear(); body.classList.remove('is-panning');
  }
  return {
    build, update, stop,
    open(eraIndex, focusId) {
      resize();
      const band = graph.bands[eraIndex] || graph.bands[0];
      const node = graph.nodes.get(focusId) || selected;
      if (width < 600 && node.x === 0) {
        // Keep both roots and their first branches within thumb reach.
        go({ x: DX / 2, y: 26, w: DX * 2, h: DY * 3 + 56 }, false);
      } else if (focusId || Math.min(width / band.w, height / band.h) < 0.62) {
        scale = 1.1;
        go(node, false);
      } else go(band, false);
    },
    focus(id) { go(graph.nodes.get(id)); },
    celebrate(id) {
      unlock = graph.nodes.get(id);
      if (!unlock) return;
      unlockAt = performance.now();
      if (unlock === selected && !pointers.size) go(unlock);
      if (!motion.matches) unlock.btn.firstChild.animate([
        { transform: 'scale(1)' }, { transform: 'scale(.9)', offset: 0.12 },
        { transform: 'scale(1.22)', filter: 'brightness(1.75)', offset: 0.27 },
        { transform: 'scale(1)' },
      ], { duration: 1130, easing: 'ease-out' });
      schedule();
    },
    destroy() { stop(); observer.disconnect(); motion.removeEventListener('change', schedule); },
  };
}
