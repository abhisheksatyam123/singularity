/** Unified floating dock HUD for phone, iPad, and desktop.
 * Moves live controls (never copies) into one compact floating panel at a time so the map fills the screen.
 * Keeps `.is-mobile` strictly for phones while applying `.is-dock` across every size; replaces slow `:has()`
 * ancestor selectors with `body.shud-dock`. Only the dock row and restore pill own swipes; the map keeps pan/pinch.
 */
export function createMobileHud(root, { info, options, overview, grid, selbar, orders, age, livestock, clock, speed, topRight, controls, bottomLeft, openCatalogue }) {
  const phone = matchMedia('(max-width:740px), (pointer:coarse) and (max-height:500px)');
  const tray = document.createElement('div');
  tray.className = 'shud-tray';
  tray.innerHTML = `
    <div class="shud-sheet" id="shud-sheet" hidden>
      <div class="shud-town"><div class="shud-town-time"></div></div>
      <div class="shud-map"></div>
    </div>
    <nav class="shud-nav" aria-label="Campaign controls">
      <button type="button" data-panel="town">Town</button>
      <button type="button" data-panel="select">Select</button>
      <button type="button" data-panel="build">Build</button>
      <button type="button" data-panel="map" hidden>Map</button>
      <button type="button" class="shud-hide"></button>
    </nav>
    <button type="button" class="shud-restore" aria-label="Show controls" hidden></button>`;
  const sheet = tray.querySelector('.shud-sheet');
  const nav = tray.querySelector('nav');
  const tabs = nav.querySelectorAll('[data-panel]');
  const select = nav.querySelector('[data-panel="select"]');
  const mapTab = nav.querySelector('[data-panel="map"]');
  const hide = tray.querySelector('.shud-hide');
  const restore = tray.querySelector('.shud-restore');
  const town = sheet.querySelector('.shud-town');
  const time = sheet.querySelector('.shud-town-time');
  const mapBox = sheet.querySelector('.shud-map');
  let last = 'town', selection = '', targeting = false, hasBuild = true, hasMinimap = Boolean(bottomLeft);
  for (const tab of tabs) {
    tab.setAttribute('aria-controls', sheet.id);
    tab.addEventListener('click', () => {
      const key = tab.dataset.panel;
      if (key === 'build' && !hasBuild) { show(''); openCatalogue(); return; }
      show(tray.dataset.panel === key ? '' : key);
    });
  }

  function show(panel, hidden = false) {
    if (panel) last = panel;
    const prevPanel = tray.dataset.panel;
    tray.dataset.panel = panel;
    root.classList.toggle('is-immersive', hidden);
    nav.hidden = hidden;
    restore.hidden = !hidden;
    sheet.hidden = !panel;
    if (panel && panel !== prevPanel) {
      sheet.scrollTop = 0;
      grid.scrollTop = 0;
      grid.scrollLeft = 0;
    }
    hide.setAttribute('aria-label', panel ? 'Close panel' : 'Hide controls');
    for (const tab of tabs) tab.setAttribute('aria-expanded', String(panel === tab.dataset.panel));
  }
  function lower() { show('', !tray.dataset.panel); }
  hide.addEventListener('click', lower);
  restore.addEventListener('click', () => show(''));
  options.addEventListener('click', () => show(''));
  swipe(nav, () => show(last), lower);
  swipe(restore, () => show(''));

  function onKey(e) {
    if (e.key !== 'Escape' || !tray.dataset.panel || targeting) return;
    if (document.body.classList.contains('shud-catalog')) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    show('');
  }
  window.addEventListener('keydown', onKey);

  function layout() {
    const isPhone = phone.matches;
    root.classList.add('is-dock');
    root.classList.toggle('is-mobile', isPhone);
    document.body.classList.add('shud-dock');
    document.body.classList.toggle('shud-mobile', isPhone);

    // Move live controls into the floating dock on every viewport size.
    town.append(options, info, age, livestock);
    sheet.append(overview, orders, grid);
    if (bottomLeft) {
      if (isPhone) {
        if (bottomLeft.parentNode !== root) root.append(bottomLeft);
      } else {
        mapBox.append(bottomLeft);
      }
    }
    mapTab.hidden = isPhone || !hasMinimap;
    time.hidden = !isPhone;
    if (isPhone) {
      time.append(clock, speed);
    } else {
      topRight.append(clock);
      controls.insertBefore(speed, controls.lastChild);
    }
    tray.insertBefore(selbar, nav);
    if (tray.parentNode !== root) root.append(tray);

    if (isPhone && tray.dataset.panel === 'map') show('');
    else show(tray.dataset.panel || '');
    info.hidden = options.hidden = false;
  }
  phone.addEventListener('change', layout);
  layout();

  function inspect(model, vehicle) {
    info.hidden = options.hidden = false;
    hasBuild = !model || !!model.canBuild;
    const key = model ? model.kind + ':' + (model.id ?? model.rid ?? model.ids?.join(',') ?? [model.tx, model.ty]) : vehicle ? 'vehicle:' + vehicle.id : '';
    if (selection === key) return;
    selection = key;
    select.textContent = model?.group ? model.group.count + ' units' : model?.name || vehicle?.title || 'Select';
    select.title = select.textContent;
    last = key ? 'select' : 'town';
    if (nav.hidden || targeting) return;
    if (key) show('select');
    else if (tray.dataset.panel === 'select') show('');
  }
  function target(active) {
    if (targeting === active) return;
    tray.classList.toggle('is-targeting', active);
    if (active) show('');
    targeting = active;
  }
  function destroy() {
    phone.removeEventListener('change', layout);
    window.removeEventListener('keydown', onKey);
    document.body.classList.remove('shud-dock', 'shud-mobile');
    root.classList.remove('is-dock', 'is-mobile', 'is-immersive');
    if (tray.parentNode) {
      topRight.append(clock);
      controls.insertBefore(speed, controls.lastChild);
      overview.prepend(info, options);
      if (bottomLeft) root.append(bottomLeft);
      root.append(age, livestock, overview, selbar, orders, grid);
      tray.remove();
    }
  }
  return { inspect, target, destroy };
}

// A captured touch can synthesize a click on release, even after travelling across the map.
function swipe(area, up, down) {
  let start, dragged = false;
  area.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return;
    dragged = false;
    start = e;
    e.target.setPointerCapture(e.pointerId);
  });
  area.addEventListener('pointercancel', () => { start = null; });
  area.addEventListener('pointerup', e => {
    if (start?.pointerId !== e.pointerId) return;
    const dx = e.clientX - start.clientX, dy = e.clientY - start.clientY;
    start = null;
    dragged = Math.hypot(dx, dy) > 12;
    if (Math.abs(dy) < 20 || Math.abs(dy) < Math.abs(dx)) return;
    if (dy < 0) up(); else down?.();
  });
  area.addEventListener('click', e => {
    if (dragged && e.detail) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
}
