/** Phone campaign tray. Move the live controls (not copies) into one thumb panel at a time.
 * Only the navigation row and restore handle own swipes; the world keeps pan, pinch and orders.
 */
export function createMobileHud(root, { info, options, overview, grid, selbar, orders, age, livestock, clock, speed, topRight, controls, openCatalogue }) {
  const phone = matchMedia('(max-width:740px), (pointer:coarse) and (max-height:500px)');
  const tray = document.createElement('div');
  tray.className = 'shud-tray';
  tray.innerHTML = `
    <div class="shud-sheet" id="shud-sheet" hidden>
      <div class="shud-town"><div class="shud-town-time"></div></div>
    </div>
    <nav class="shud-nav" aria-label="Campaign controls">
      <button type="button" data-panel="town">Town</button>
      <button type="button" data-panel="select">Select</button>
      <button type="button" data-panel="build">Build</button>
      <button type="button" class="shud-hide"></button>
    </nav>
    <button type="button" class="shud-restore" aria-label="Show controls" hidden></button>`;
  const sheet = tray.querySelector('.shud-sheet');
  const nav = tray.querySelector('nav');
  const tabs = nav.querySelectorAll('[data-panel]');
  const select = nav.querySelector('[data-panel="select"]');
  const hide = tray.querySelector('.shud-hide');
  const restore = tray.querySelector('.shud-restore');
  const town = sheet.querySelector('.shud-town');
  const time = sheet.querySelector('.shud-town-time');
  let last = 'town', selection = '', targeting = false, hasBuild = true;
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
    tray.dataset.panel = panel;
    root.classList.toggle('is-immersive', hidden);
    nav.hidden = hidden;
    restore.hidden = !hidden;
    sheet.hidden = !panel;
    sheet.scrollTop = 0;
    grid.scrollTop = 0;
    hide.setAttribute('aria-label', panel ? 'Close panel' : 'Hide controls');
    for (const tab of tabs) tab.setAttribute('aria-expanded', String(panel === tab.dataset.panel));
  }
  function lower() { show('', !tray.dataset.panel); }
  hide.addEventListener('click', lower);
  restore.addEventListener('click', () => show(''));
  options.addEventListener('click', () => { if (phone.matches) show(''); });
  swipe(nav, () => show(last), lower);
  swipe(restore, () => show(''));

  function layout() {
    root.classList.toggle('is-mobile', phone.matches);
    if (phone.matches) {
      time.append(clock, speed);
      town.append(options, info, age, livestock);
      sheet.append(overview, orders, grid);
      tray.insertBefore(selbar, nav);
      root.append(tray);
      selection = ''; last = 'town';
      show('');
    } else if (tray.parentNode) {
      topRight.append(clock);
      controls.insertBefore(speed, controls.lastChild);
      overview.prepend(info, options);
      root.append(age, livestock, overview, selbar, orders, grid);
      tray.remove();
      root.classList.remove('is-immersive');
    }
    info.hidden = options.hidden = !phone.matches && root.classList.contains('is-inspecting');
  }
  phone.addEventListener('change', layout);
  layout();

  function inspect(model, vehicle) {
    info.hidden = options.hidden = !phone.matches && !!model;
    if (!phone.matches) return;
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
    if (!phone.matches) return;
    tray.classList.toggle('is-targeting', active);
    if (active && !targeting) show('');
    targeting = active;
  }
  return { inspect, target, destroy() { phone.removeEventListener('change', layout); } };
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
