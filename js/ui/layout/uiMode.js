/**
 * The one source of screen mode for the game HUD: phone, tablet or desktop, plus portrait or landscape and narrow or normal width.
 * It writes them to <html data-ui-mode data-ui-orient data-ui-width> so CSS reads one attribute, and it is the only
 * place that names a layout breakpoint. Code that must react to a live change uses phoneMedia().
 */
const PHONE = '(max-width: 740px), (pointer: coarse) and (max-height: 500px)';
const TABLET = '(max-width: 1200px)';
const NARROW = '(max-width: 359px)';
const PORTRAIT = '(orientation: portrait)';
const WATCHED = [['phone', PHONE], ['tablet', TABLET], ['narrow', NARROW], ['portrait', PORTRAIT]];

const queries = new Map();
let current = null;

function query(name, text) {
  if (!queries.has(name)) queries.set(name, typeof matchMedia === 'function' ? matchMedia(text) : null);
  return queries.get(name);
}

function read() {
  const on = (name, text) => Boolean(query(name, text)?.matches);
  const phone = on('phone', PHONE);
  const tablet = !phone && on('tablet', TABLET);
  return {
    mode: phone ? 'phone' : tablet ? 'tablet' : 'desktop',
    orient: on('portrait', PORTRAIT) ? 'portrait' : 'landscape',
    width: on('narrow', NARROW) ? 'narrow' : 'normal',
  };
}

function apply(next) {
  const root = document.documentElement;
  root.dataset.uiMode = next.mode;
  root.dataset.uiOrient = next.orient;
  root.dataset.uiWidth = next.width;
}

/** The phone query itself, for code that toggles classes on a live change. */
export function phoneMedia() {
  return query('phone', PHONE);
}

/** The current mode. Safe to call before initUiMode(). */
export function currentUiMode() {
  return current || read();
}

/** Sets <html data-ui-*> now, and again whenever the screen changes. Safe to call more than once. */
export function initUiMode() {
  if (current) return current;
  current = read();
  apply(current);
  const refresh = () => {
    const next = read();
    if (next.mode === current.mode && next.orient === current.orient && next.width === current.width) return;
    current = next;
    apply(next);
  };
  for (const [name, text] of WATCHED) query(name, text)?.addEventListener?.('change', refresh);
  return current;
}
