/** Full-screen campaign title and in-game pause menu. The restored game is already in memory. */
import { el } from '../../core/dom.js';
import { nextFocusIndex } from '../../core/modal.js';
import { isMuted, setMuted, play } from '../../../audio/sfx.js';

/** @type {null | { close: () => void, atBoot: boolean }} */
let current = null;
export function titleMenuOpen() { return !!current; }
export function closeTitleMenu() { current?.close(); }
export function atTitleBoot() { return !!current?.atBoot; }

function icon(index) {
  return el('span.tm-icon', { 'aria-hidden': 'true', style: { backgroundPosition: (index * 100 / 9) + '% 0' } });
}

/** @param {import('../../core/app.js').App} app
 *  @param {{boot?: 'new'|'autosave', loadError?: boolean}} [opts] */
export function openTitleMenu(app, opts = {}) {
  if (current) return current;
  const prevFocus = /** @type {HTMLElement|null} */ (document.activeElement);
  const wasSpeed = app.speed;
  const overlay = el('div.tm-overlay', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Singularity main menu' });
  const panel = el('div.tm-panel');
  const menu = el('div.tm-menu');
  const notice = el('div.tm-notice', { role: 'status', text: opts.loadError ? 'Autosave could not be loaded. Your save has been preserved.' : '' });
  const host = el('div.tm-windows');
  const gameUI = document.getElementById('app');
  const previousHost = app.wm.container;
  const toasts = app.toasts.container;
  const toastParent = toasts.parentElement;
  let trigger = null;
  let pending = false;

  function close() {
    if (current?.close !== close) return;
    current = null;
    observer.disconnect();
    unsubscribe();
    for (const win of app.wm.windows.values()) {
      if (host.contains(win.root)) win.close();
    }
    app.wm.container = previousHost;
    toastParent.appendChild(toasts);
    window.removeEventListener('keydown', onKey, true);
    overlay.remove();
    gameUI.inert = false;
    if (!app.mp?.isActiveGame?.()) app.setSpeed(wasSpeed);
    if (prevFocus?.isConnected) prevFocus.focus({ preventScroll: true });
  }

  // Use the real settings, saves and multiplayer windows, including their nested dialogs.
  // Keep any windows already on the map behind the title, and return here on cancel.
  const observer = new MutationObserver(() => {
    overlay.classList.toggle('tm-sub', !!host.childElementCount);
    if (!host.childElementCount) {
      trigger?.focus({ preventScroll: true });
      syncSound();
    }
  });
  observer.observe(host, { childList: true });
  const unsubscribe = app.onGameChanged(close);
  async function open(name, button) {
    if (pending) return;
    pending = true;
    trigger = button;
    try {
      const setup = name === 'newGame' || name === 'load';
      const win = await app.open(name, setup ? { fromTitle: true, fresh: opts.boot === 'new' } : undefined);
      if (!win) { notice.textContent = 'Could not open this menu. Please try again.'; return; }
      if (!host.contains(win.root)) host.appendChild(win.root);
      win.root.focus({ preventScroll: true });
    } catch (err) {
      console.error('Title menu action failed', err);
      notice.textContent = 'Could not open this menu. Please try again.';
    } finally { pending = false; }
  }
  function onKey(e) {
    // Let dialog controls (including shortcut rebinding) process their own keys first.
    if (e.target.closest?.('.prompt-backdrop') || (host.childElementCount && host.contains(e.target))) return;
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!credits.hidden && !host.childElementCount) version.click();
      else if (host.childElementCount) app.wm.closeTop();
      else if (!opts.boot && !pending) close();
    } else if (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const buttons = [...overlay.querySelectorAll('button:not(:disabled)')].filter(b => b.offsetWidth);
      const i = nextFocusIndex(buttons.length, buttons.indexOf(document.activeElement), e.shiftKey || e.key === 'ArrowUp');
      buttons[i]?.focus();
    }
  }
  host.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); app.wm.closeTop(); }
  });
  function action(label, index, name, cls = '') {
    const button = el('button.tm-btn', { type: 'button', class: cls, onclick: () => {
      if (!credits.hidden) version.click();
      if (name) open(name, button);
      else if (!pending) { play('click'); close(); }
    } }, icon(index), el('span', { text: label }));
    return button;
  }
  if (opts.boot !== 'new') menu.append(action(opts.boot ? 'Continue' : 'Resume', 8, null));
  if (!opts.boot && Array.isArray(opts.campaignActions) && opts.campaignActions.length) {
    overlay.classList.add('tm-has-campaign');
    const campGrid = el('div.tm-campaign-grid');
    for (const [label, fn] of opts.campaignActions) {
      campGrid.append(el('button.tm-btn.tm-mini', { type: 'button', text: label, onclick: () => { play('click'); close(); fn(); } }));
    }
    menu.append(campGrid);
    const faction = (app.game?.state?.civFactions || []).find((f) => f && f.id === 1);
    if (faction && typeof app.game?.civSetCommander === 'function') {
      const MODES = {
        steward: ['manual', 'balanced', 'economy', 'war'],
        quartermaster: ['auto', 'manual'],
        marshal: ['defend', 'guard', 'rally', 'manual'],
      };
      const capWord = (v) => String(v || '').replace(/^./, (c) => c.toUpperCase());
      const cmdRow = el('div.tm-cmd-row');
      for (const [role, title] of [['steward', 'Steward'], ['quartermaster', 'Armory'], ['marshal', 'Marshal']]) {
        const valEl = el('span.tm-cmd-val');
        const syncCmd = () => {
          const cur = faction.commanders?.[role]?.mode || MODES[role][0];
          valEl.textContent = capWord(cur);
          btn.classList.toggle('is-active', cur !== 'manual');
        };
        const btn = el('button.tm-btn.tm-cmd-btn', { type: 'button', onclick: () => {
          const modes = MODES[role];
          const cur = faction.commanders?.[role]?.mode || modes[0];
          const next = modes[(modes.indexOf(cur) + 1) % modes.length];
          app.game.civSetCommander(role, next);
          play('click');
          syncCmd();
        } }, el('b', { text: title }), valEl);
        syncCmd();
        cmdRow.append(btn);
      }
      menu.append(cmdRow);
    }
  }
  // a game is running (not the menu before the first one): it can be saved by hand
  if (opts.boot !== 'new') menu.append(action('Save Game', 1, 'save'));
  const inLocalMatch = app.game?.state?.civLan && app.mp?.isActiveGame?.(); // it has to be left first
  if (!inLocalMatch) menu.append(action('New Game', 0, 'newGame'), action('Load Game', 1, 'load'), action('Multiplayer', 2, 'mpLobby'));
  menu.append(
    el('div.tm-pair', null, action('Settings', 3, 'settings'), action('How to Play', 4, 'help')));
  const sound = el('button.tm-sound', { type: 'button', onclick: () => { setMuted(!isMuted()); syncSound(); play('click'); } });
  function syncSound() {
    sound.title = isMuted() ? 'Enable sound' : 'Mute sound';
    sound.setAttribute('aria-label', sound.title);
    sound.replaceChildren(icon(isMuted() ? 7 : 6));
  }
  syncSound();
  const credits = el('div.tm-credits', { hidden: true, text: 'Inspired by OpenTTD · Rules adapted from OpenLoco (MIT) · Classic graphics: OpenGFX (GPL-2.0)' });
  const version = el('button.tm-version', { type: 'button', text: 'v0.1.0  ·  Credits', 'aria-expanded': 'false', onclick: () => {
    credits.hidden = !credits.hidden;
    version.setAttribute('aria-expanded', String(!credits.hidden));
  } });
  panel.append(el('h1.tm-mark', { text: 'Singularity' }), menu, notice);
  overlay.append(el('div.tm-scene', { 'aria-hidden': 'true' }), panel, sound, action('Hall of Fame', 5, 'hallOfFame', 'tm-fame'), version, credits, host, toasts);
  current = { close, atBoot: !!opts.boot };
  if (!app.mp?.isActiveGame?.()) app.setSpeed(0);
  app.wm.container = host;
  gameUI.inert = true;
  document.body.appendChild(overlay);
  window.addEventListener('keydown', onKey, true);
  menu.querySelector('button')?.focus({ preventScroll: true });
  return current;
}
