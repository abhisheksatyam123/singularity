/**
 * Opening a campaign address while a campaign save exists (Safari on an iPad reloads tabs by itself): the player is
 * asked before anything is generated or written. planResume is pure; askResume is the small dialog.
 */
import { CIV_ERAS } from '../../../config/civ/civRtsEras.js';
import { el } from '../../core/dom.js';

const CAMPAIGN = 'human_history_10k';

export const yearText = (year) => (Number.isFinite(year) ? (year < 0 ? -year + ' BCE' : year + ' CE') : '');

/** What a loaded campaign is: the words of the Continue button and what an address can disagree with. */
export function describeCampaign(state) {
  const factions = state.civFactions || [];
  const player = factions.find((f) => f.id === 1) || factions[0];
  const rivals = factions.filter((f) => f !== player);
  return {
    year: state.history10k?.historicalYear,
    age: CIV_ERAS[player?.eraIndex || 0]?.name || '',
    seed: state.seed,
    rivals: rivals.length,
    rivalDifficulty: rivals[0]?.aiState?.difficulty || null,
  };
}

/** Where the address asks for another world than the saved one, one sentence each. */
export function addressDifferences(save, want) {
  const out = [];
  if (want.seed && want.seed !== save.seed) out.push('seed ' + want.seed + ' (saved: ' + save.seed + ')');
  if (want.rivals !== undefined && want.rivals !== save.rivals) out.push(want.rivals + (want.rivals === 1 ? ' rival' : ' rivals') + ' (saved: ' + save.rivals + ')');
  if (want.rivalDifficulty && save.rivals > 0 && save.rivalDifficulty && want.rivalDifficulty !== save.rivalDifficulty) {
    out.push(want.rivalDifficulty + ' difficulty (saved: ' + save.rivalDifficulty + ')');
  }
  return out;
}

/**
 * The newest autosave of the campaign that really loads.
 * @param {{slots: {slot: string, status: 'ok'|'corrupt'|'empty', data?: string, meta?: object|null}[],
 *   load: (data: string) => Promise<any>, want: {seed?: number, rivals?: number, rivalDifficulty?: string}}} o
 * @returns {Promise<{kind: 'none'} | {kind: 'broken', reason: string} | {kind: 'continue', game: any, slot: string,
 *   savedAt: number, campaign: object, differences: string[], skipped: number}>}
 */
export async function planResume({ slots, load, want }) {
  const list = slots.filter((s) => s.status !== 'empty').sort((a, b) => (b.meta?.savedAt || 0) - (a.meta?.savedAt || 0));
  let reason = null, skipped = 0;
  for (const entry of list) {
    if (entry.status !== 'ok') { reason ||= 'the save data is damaged'; skipped++; continue; }
    let game;
    try { game = await load(entry.data); } catch (err) { reason ||= String(err?.message || err); skipped++; continue; }
    if (game.state.scenario !== CAMPAIGN) continue; // a save of something else is not this campaign
    const campaign = describeCampaign(game.state);
    return { kind: 'continue', game, slot: entry.slot, savedAt: entry.meta?.savedAt || 0, campaign, differences: addressDifferences(campaign, want), skipped };
  }
  return reason ? { kind: 'broken', reason } : { kind: 'none' };
}

/** @returns {Promise<'continue'|'new'>} */
export function askResume(plan) {
  return new Promise((done) => {
    const overlay = el('div.resume-overlay', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Saved campaign' });
    const pick = (value) => { overlay.remove(); done(value); };
    const box = el('div.resume-box', null, el('h2', { text: 'Your campaign' }));
    if (plan.kind === 'continue') {
      const c = plan.campaign, when = plan.savedAt ? 'saved ' + new Date(plan.savedAt).toLocaleString() : 'autosave';
      if (plan.skipped) box.append(el('p', { text: 'The newest autosave could not be opened. This is an older one.' }));
      if (plan.differences.length) box.append(el('p', { text: 'This address asks for ' + plan.differences.join(', ') + '. Continue keeps the saved world.' }));
      box.append(el('button.btn.primary.resume-continue', { type: 'button', onclick: () => pick('continue') },
        el('b', { text: 'Continue' }), el('span', { text: [yearText(c.year), c.age, when].filter(Boolean).join(' · ') })));
    } else {
      box.append(el('p', { text: 'The saved campaign cannot be opened (' + plan.reason + '). A new game will take its place; a copy of the old data is kept.' }));
    }
    box.append(el('button.btn.resume-new', { type: 'button', text: 'New game', onclick: () => pick('new') }));
    overlay.append(box);
    document.body.append(overlay);
    box.querySelector('button')?.focus({ preventScroll: true });
  });
}
