/** Selection-driven bottom-up HUD tray for phone, tablet, and desktop.
 * When nothing is selected, the bottom of the screen stays 100% open map (no root dock).
 * Selecting a unit, building, vehicle, resource, or tree opens its tray flush at the bottom edge,
 * expanding upward (Layer 1 actions/tabs at bottom -> Layer 2 leaf tiles/build strip -> Layer 3 header).
 * Targeting/placement modes swap in the Confirm/Cancel bar automatically.
 */

import { initUiMode, phoneMedia } from '../layout/uiMode.js';

export function createMobileHud(root, { overview, grid, selbar, orders, clock, speed, topRight, controls, bottomLeft, clearSelection }) {
  initUiMode();
  const phone = phoneMedia();
  const tray = document.createElement('div');
  tray.className = 'shud-tray';
  tray.innerHTML = '<div class="shud-sheet" id="shud-sheet" role="region" hidden></div>';
  const sheet = tray.querySelector('.shud-sheet');

  // Touch screens are icon-first: holding any icon button for 500ms reveals its name above the tray.
  const bubble = document.createElement('div');
  bubble.className = 'ui-dock__bubble';
  bubble.hidden = true;
  bubble.setAttribute('role', 'status');
  tray.append(bubble);
  let pressTimer = 0, held = false, pressOrigin = null;
  const holdSel = '.bp-tab, .bp-command, .bp-product, .bp-good, .shud-order-btn';
  const nameOf = (btn) => (btn.dataset.holdLabel || btn.querySelector('.ui-name')?.textContent || btn.getAttribute('aria-label') || btn.title || '').trim();
  tray.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest(holdSel);
    if (!btn || !e.isPrimary) return;
    held = false;
    pressOrigin = { x: e.clientX, y: e.clientY };
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      const label = nameOf(btn);
      if (!label) return;
      held = true;
      bubble.textContent = label;
      bubble.hidden = false;
    }, 500);
  });
  tray.addEventListener('pointermove', (e) => {
    if (!pressOrigin || !pressTimer) return;
    if (Math.hypot(e.clientX - pressOrigin.x, e.clientY - pressOrigin.y) > 10) {
      clearTimeout(pressTimer);
      pressTimer = 0;
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
    tray.addEventListener(type, () => {
      clearTimeout(pressTimer);
      pressTimer = 0;
      pressOrigin = null;
      if (held) {
        setTimeout(() => { held = false; }, 0);
        setTimeout(() => { bubble.hidden = true; }, 1200);
      }
    });
  }
  tray.addEventListener('click', (e) => {
    if (!held) return;
    e.stopPropagation(); e.preventDefault();
    held = false;
  }, true);

  let selection = '', targeting = false, buildOpen = false;

  function syncBuildBtn() {
    const btn = grid.querySelector('.shud-order-btn[data-act="build"]');
    if (!btn) return;
    btn.classList.toggle('is-active', buildOpen);
    btn.setAttribute('aria-pressed', String(buildOpen));
  }

  function setBuildOpen(on) {
    buildOpen = Boolean(on);
    tray.dataset.build = buildOpen ? 'open' : '';
    syncBuildBtn();
  }

  function show(panel) {
    const prevPanel = tray.dataset.panel;
    tray.dataset.panel = panel;
    sheet.hidden = !panel;
    if (!panel) setBuildOpen(false);
    if (panel && panel !== prevPanel) {
      sheet.scrollTop = 0;
      grid.scrollTop = 0;
      grid.scrollLeft = 0;
    }
  }

  function toggleBuild() {
    if (tray.dataset.panel !== 'select') return false;
    setBuildOpen(!buildOpen);
    return buildOpen;
  }

  function back() {
    if (root.hidden || targeting) return false;
    if (document.body.classList.contains('shud-catalog')) {
      document.body.classList.remove('shud-catalog');
      return true;
    }
    if (buildOpen) {
      setBuildOpen(false);
      return true;
    }
    if (tray.dataset.panel) {
      clearSelection?.();
      show('');
      return true;
    }
    return false;
  }

  function layout() {
    const isPhone = phone.matches;
    root.classList.add('is-dock');
    root.classList.toggle('is-mobile', isPhone);
    document.body.classList.add('shud-dock');
    document.body.classList.toggle('shud-mobile', isPhone);

    sheet.append(overview, orders, grid);
    if (bottomLeft && bottomLeft.parentNode !== root) root.append(bottomLeft);
    // Keep speed in top-right controls on every viewport so game speed is always 1 tap away.
    controls.insertBefore(speed, controls.lastChild);
    if (!isPhone) topRight.append(clock);
    if (selbar.parentNode !== tray) tray.append(selbar);
    if (tray.parentNode !== root) root.append(tray);
    show(!targeting && selection ? 'select' : '');
  }
  phone.addEventListener('change', layout);
  layout();

  function inspect(model, vehicle) {
    const key = model ? model.kind + ':' + (model.id ?? model.rid ?? model.ids?.join(',') ?? [model.tx, model.ty]) : vehicle ? 'vehicle:' + vehicle.id : '';
    if (selection === key) {
      syncBuildBtn();
      return;
    }
    selection = key;
    setBuildOpen(false);
    if (targeting) return;
    show(key ? 'select' : '');
  }

  function target(active) {
    if (targeting === active) return;
    targeting = active;
    tray.classList.toggle('is-targeting', active);
    if (active) show('');
    else if (selection) show('select');
  }

  function destroy() {
    phone.removeEventListener('change', layout);
    document.body.classList.remove('shud-dock', 'shud-mobile');
    root.classList.remove('is-dock', 'is-mobile');
    if (tray.parentNode) {
      topRight.append(clock);
      controls.insertBefore(speed, controls.lastChild);
      if (bottomLeft) root.append(bottomLeft);
      root.append(overview, selbar, orders, grid);
      tray.remove();
    }
  }

  return { inspect, target, toggleBuild, back, destroy };
}
