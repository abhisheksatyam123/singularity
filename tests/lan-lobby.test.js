// Protects URL hash invite code parsing, unique faction/colour assignment for 8 players, start blockers and viewer faction IDs.
// Covers lanLobby.js and viewerFaction.js.
import { afterEach, expect, test } from 'bun:test';
import { inviteCodeFrom, inviteLink, seatPlayers, startBlocker } from '../js/ui/windows/system/lanLobby.js';
import { isRivalFaction, setViewerFaction, viewerFaction, viewerFactionId } from '../js/renderer/civ/viewerFaction.js';

afterEach(() => setViewerFaction(null));

test('the invite code stays behind the #, away from the web server, and comes back from link or plain text', () => {
  const link = inviteLink('R1zO-abc_DEF', 'https://host.example/game/?duel=1#old');
  expect(link).toBe('https://host.example/game/#lan=R1zO-abc_DEF');
  expect(new URL(link).search).toBe('');
  for (const text of [link, ' ' + link + '\n', 'R1zO-abc_DEF', '#lan=R1zO-abc_DEF']) expect(inviteCodeFrom(text)).toBe('R1zO-abc_DEF');
  expect(inviteCodeFrom(undefined)).toBe('');
  expect(inviteCodeFrom('#lan=abc%E0%A4')).toBe('abc%E0%A4'); // cut off: a code that will be refused, no exception
});

test('eight players with the same colour get eight factions and eight colours', () => {
  const seats = seatPlayers(Array.from({ length: 8 }, (_, i) => ({ peerId: 'p' + i, name: 'P' + i, colour: '#2563eb' })));
  expect(seats.map((s) => s.factionId)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(new Set(seats.map((s) => s.color)).size).toBe(8);
  expect(seats[0].color).toBe('#2563eb');
});

test('the match starts with two players and no open invite', () => {
  expect(startBlocker([1], 0)).toMatch(/Invite/);
  expect(startBlocker([1, 2], 1)).toMatch(/open invites/);
  expect(startBlocker([1, 2], 0)).toBe('');
});

test('the viewer is faction 1, in a match the own seat', () => {
  const state = { civFactions: [{ id: 1, isPlayer: true }, { id: 2, isPlayer: true }, { id: 3 }] };
  expect(viewerFaction(state).id).toBe(1);
  expect(state.civFactions.filter(isRivalFaction).map((f) => f.id)).toEqual([3]);
  setViewerFaction(2);
  expect(viewerFactionId()).toBe(2);
  expect(viewerFaction(state).id).toBe(2);
  expect(state.civFactions.filter(isRivalFaction).map((f) => f.id)).toEqual([1, 3]);
});
