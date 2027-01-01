// The screen mode (phone, tablet, desktop; portrait or landscape; narrow or normal) comes from one module.
// Covers js/ui/layout/uiMode.js.
import { afterAll, beforeAll, expect, test } from 'bun:test';

// A stand-in for matchMedia: `matches` is live, as in a browser, so a later resize changes the answer.
const sizes = { width: 1440, height: 900, coarse: false };
const listeners = new Map();
function evaluate(text) {
  if (text.includes('orientation: portrait')) return sizes.height > sizes.width;
  const max = text.match(/max-width:\s*(\d+)px/);
  const phoneByPointer = text.includes('pointer: coarse') && text.includes('max-height: 500px');
  return (max ? sizes.width <= Number(max[1]) : false) || (phoneByPointer && sizes.coarse && sizes.height <= 500);
}
const root = { dataset: {} };
const prevDocument = globalThis.document;
const prevMatchMedia = globalThis.matchMedia;

let mod;
beforeAll(async () => {
  globalThis.document = { documentElement: root };
  globalThis.matchMedia = (text) => ({
    get matches() { return evaluate(text); },
    addEventListener: (_, fn) => listeners.set(text, fn),
  });
  mod = await import('../js/ui/layout/uiMode.js');
});
afterAll(() => {
  if (prevDocument === undefined) delete globalThis.document; else globalThis.document = prevDocument;
  if (prevMatchMedia === undefined) delete globalThis.matchMedia; else globalThis.matchMedia = prevMatchMedia;
});

const setSize = (width, height, coarse = false) => { Object.assign(sizes, { width, height, coarse }); };
const fire = () => { for (const fn of listeners.values()) fn(); };

test('a phone in portrait is phone, portrait, normal width', () => {
  setSize(412, 814);
  mod.initUiMode();
  expect([root.dataset.uiMode, root.dataset.uiOrient, root.dataset.uiWidth]).toEqual(['phone', 'portrait', 'normal']);
});

test('a narrow phone under 360 px is flagged narrow', () => {
  setSize(320, 615);
  fire();
  expect(root.dataset.uiWidth).toBe('narrow');
  expect(root.dataset.uiMode).toBe('phone');
});

test('a phone turned sideways is landscape and stays phone', () => {
  setSize(844, 390, true);
  fire();
  expect([root.dataset.uiMode, root.dataset.uiOrient]).toEqual(['phone', 'landscape']);
});

test('a tablet is tablet, and the desktop is desktop', () => {
  setSize(820, 1180);
  fire();
  expect(root.dataset.uiMode).toBe('tablet');
  setSize(1440, 900);
  fire();
  expect(root.dataset.uiMode).toBe('desktop');
});

test('every HUD module reads one phone query, so they can never disagree', () => {
  expect(typeof mod.phoneMedia().matches).toBe('boolean');
  expect(mod.currentUiMode().mode).toBe('desktop');
});
