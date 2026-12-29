/**
 * New Game window: the one game — the Stone Age scenario. Seed, map size, rivals, difficulty, Start;
 * "Continue" resumes the autosave.
 */
import { el } from '../../core/dom.js';
import { confirmDiscardGame } from '../../core/save/discardGuard.js';
import { readSlot, slotMeta } from '../../core/save/storage.js';
import { date, money } from '../../core/format.js';
import {
  RIVAL_COUNTS,
  RIVAL_DIFFICULTIES,
  SINGULARITY_SCENARIO_ID,
  loadNewGameRivals,
  saveNewGameRivals,
} from '../../prefs/newGamePrefs.js';

/**
 * Labeled form field.
 * @param {string} label
 * @param {HTMLElement} input
 * @returns {HTMLElement}
 */
export function field(label, input) {
  return el('label.field', null, el('span.field-label', { text: label }), input);
}

function buildSegmented(options, initial, onChange, ariaLabel) {
  const wrap = el('div.ng-seg', { role: 'group', 'aria-label': ariaLabel });
  let current = initial;
  const btns = [];
  const sync = () => {
    for (const [val, btn] of btns) {
      const on = val === current;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
  };
  for (const [val, label] of options) {
    const btn = el('button.btn.ng-seg-btn', {
      type: 'button',
      text: label,
      onclick: () => {
        current = val;
        sync();
        onChange(val);
      },
    });
    btn.dataset.value = String(val);
    btns.push([val, btn]);
    wrap.appendChild(btn);
  }
  sync();
  return wrap;
}

/**
 * @param {import('../../core/app.js').App} app
 */
export function openNewGame(app, { fromTitle = false, fresh = false } = {}) {
  // wm.open returns an already-open window as is (its DOM), so rebuild it on every open.
  if (app.wm.windows.has('newGame')) app.wm.close('newGame');
  return app.wm.open('newGame', {
    title: 'New Game',
    width: 510,
    className: 'ng-setup',
    build(body, win) {
      const remembered = loadNewGameRivals();
      let rivalCount = remembered.rivals;
      let rivalDifficulty = remembered.rivalDifficulty;

      const seed = /** @type {HTMLInputElement} */ (el('input.input.mono', { type: 'number', value: String(Math.floor(Math.random() * 1e6)) }));
      const dice = el('button.btn.sm.ng-roll', { type: 'button', 'aria-label': 'Random seed', title: 'Random seed', onclick: () => { seed.value = String(Math.floor(Math.random() * 1e6)); } });
      const size = /** @type {HTMLSelectElement} */ (el('select.input', null,
        el('option', { value: '64', text: '64 × 64 (small)' }),
        el('option', { value: '96', text: '96 × 96 (medium)' }),
        el('option', { value: '112', text: '112 × 112 (campaign)', selected: true }),
        el('option', { value: '128', text: '128 × 128 (large)' }),
        el('option', { value: '160', text: '160 × 160 (huge)' }),
        el('option', { value: '192', text: '192 × 192 (huge)' })));
      size.value = '112';

      const diffLabel = el('span.field-label', { text: 'Difficulty' });
      const diffGroup = buildSegmented(
        RIVAL_DIFFICULTIES.map((d) => [d, d.charAt(0).toUpperCase() + d.slice(1)]),
        rivalDifficulty,
        (val) => {
          rivalDifficulty = val;
          saveNewGameRivals({ rivals: rivalCount, rivalDifficulty });
        },
        'Rival difficulty',
      );
      const diffRow = el('div.field.ng-diff-row', null, diffLabel, diffGroup);
      diffRow.hidden = rivalCount === 0;

      const rivalGroup = buildSegmented(
        RIVAL_COUNTS.map((n) => [n, n === 0 ? 'None' : String(n)]),
        rivalCount,
        (val) => {
          rivalCount = val;
          diffRow.hidden = rivalCount === 0;
          saveNewGameRivals({ rivals: rivalCount, rivalDifficulty });
        },
        'Number of rivals',
      );
      const rivalRow = el('div.field.ng-rivals-row', null, el('span.field-label', { text: 'Rivals' }), rivalGroup);

      const desc = el('div.scenario-desc.ng-scenario-desc', { text: 'Start a Stone Age settlement in 8000 BCE.' });

      const launchGame = async () => {
        if (fromTitle && !fresh && !(await confirmDiscardGame(app.game))) return;
        saveNewGameRivals({ rivals: rivalCount, rivalDifficulty });
        const s = Number(size.value);
        await app.newGame({
          scenario: SINGULARITY_SCENARIO_ID,
          seed: Number(seed.value) || 1,
          width: s, height: s,
          rivals: rivalCount,
          rivalDifficulty,
        }, { openTech: !fromTitle });
      };

      body.append(
        desc,
        field('Seed', el('span.inline', null, seed, dice)),
        field('Map size', size),
        rivalRow,
        diffRow);
      const start = el('button.btn.primary', { type: 'button', text: 'Start new game' });
      start.addEventListener('click', () => launchGame());
      const row = el('div.btn-row', null, start);
      const meta = !fromTitle && slotMeta('autosave');
      if (meta) {
        row.appendChild(el('button.btn', { type: 'button', text: 'Continue (' + date(meta.date) + ', ' + money(meta.money) + ')', onclick: async () => {
          const status = readSlot('autosave');
          if (status.status !== 'ok') { app.toast('Autosave is corrupt', 'error', true); return; }
          if (await app.loadFromString(status.data)) win.close();
        } }));
      }
      body.appendChild(row);
    },
  });
}
