/**
 * Shared lobby UI helpers used by both the online company lobby (`mpLobby.js`)
 * and the browser-to-browser Local game lobby (`lanLobby.js`).
 */
import { el } from '../../core/dom.js';
import { COMPANY_COLOURS, DEFAULT_PLAYER_COLOUR } from '../../../simulation/company/companyColour.js';

export const STORAGE_NAME_KEY = 'tt.mp.playerName';
export const STORAGE_COLOUR_KEY = 'tt.mp.playerColour';

export function loadSavedName() {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_NAME_KEY) : null;
    return v && v.trim() ? v.trim().slice(0, 24) : 'Player';
  } catch {
    return 'Player';
  }
}

export function savePlayerName(name) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_NAME_KEY, name);
  } catch { /* ignore */ }
}

export function loadSavedColour() {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_COLOUR_KEY) : null;
    if (v && COMPANY_COLOURS.some((c) => c.hex === v)) return v;
  } catch { /* ignore */ }
  return DEFAULT_PLAYER_COLOUR;
}

export function savePlayerColour(hex) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_COLOUR_KEY, hex);
  } catch { /* ignore */ }
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export async function shareText({ title, text, url }) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({ title, text, url });
      return true;
    }
  } catch { /* user cancelled or share unavailable */ }
  return false;
}

export function buildColourSwatches(selectedHex, onSelect, label = 'Player colour') {
  const wrap = el('div.mp-swatches', { role: 'radiogroup', 'aria-label': label });
  for (const c of COMPANY_COLOURS) {
    const active = c.hex === selectedHex;
    const sw = el(`button.mp-swatch${active ? '.is-selected' : ''}`, {
      type: 'button',
      title: c.name,
      'aria-label': c.name,
      'aria-checked': String(active),
      role: 'radio',
      style: { background: c.hex },
      onclick: () => {
        onSelect(c.hex);
        for (const node of wrap.children) {
          const match = node.dataset.hex === c.hex;
          node.classList.toggle('is-selected', match);
          node.setAttribute('aria-checked', String(match));
        }
      },
    });
    sw.dataset.hex = c.hex;
    wrap.appendChild(sw);
  }
  return wrap;
}
