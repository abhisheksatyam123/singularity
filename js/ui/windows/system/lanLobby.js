/**
 * "Local game" lobby: up to eight browsers meet without a server (js/net/rtcRoomClient.js). The host hands every guest
 * an invite link, the guest hands back a reply code, then the browsers are connected directly.
 */
import { el, clear } from '../../core/dom.js';
import { createRtcRoomClient } from '../../../net/rtcRoomClient.js';
import { GAME_MODES } from '../../../net/mpProtocol.js';
import { LAN_MAX_SEATS, LAN_UNITS_PER_SEAT } from '../../../config/civ/lan.js';
import { createLanMatch, defaultLanMapSize, LAN_DEFAULT_COLORS } from '../../../simulation/civ/battle/lanMatch.js';
import { useRoomClient } from '../../hud/mpHud.js';
import { buildColourSwatches, copyText, loadSavedColour, loadSavedName, savePlayerColour, savePlayerName, shareText } from './lobbyShared.js';

const HASH = '#lan=';
const WIFI_HINT = 'Both devices must be in the same network. Some guest or office Wi-Fi networks block devices from each other.';

/** Invite code in a link or pasted text, or ''. */
export function inviteCodeFrom(text) {
  const s = String(text || '').trim();
  const at = s.indexOf(HASH);
  if (at < 0) return s;
  const code = s.slice(at + HASH.length);
  try { return decodeURIComponent(code); } catch { return code; } // cut in the middle of an escape: Join says it is damaged
}

/** The code stays behind '#', so it never reaches the web server. */
export function inviteLink(code, base = location.href) {
  return base.split('#')[0].split('?')[0] + HASH + code;
}

/** One seat per connected player, in the order they came; a colour taken by somebody before is replaced by a free one. */
export function seatPlayers(players) {
  const used = new Set();
  return players.map((p, i) => {
    let color = p.colour;
    if (!color || used.has(color)) color = LAN_DEFAULT_COLORS.find((c) => !used.has(c));
    used.add(color);
    return { peerId: p.peerId, factionId: i + 1, name: p.name, color };
  });
}

/** What the host still has to do before the start, or '' when the match can begin. */
export function startBlocker(players, openInvites) {
  if (players.length < 2) return 'Invite at least one player.';
  return openInvites ? 'Finish or cancel the open invites first.' : '';
}

function pairingError(err) {
  const text = String(err?.message || err);
  if (/expired/i.test(text)) return 'This code has expired. Ask for a new invite.';
  if (/version|protocol/i.test(text)) return 'The other player uses a different version of the game. Reload the page on both devices.';
  if (/Reply|Invite code, not|expected/i.test(text)) return 'This is the wrong kind of code. The host needs the reply code, the guest the invite.';
  if (/already|used|unknown invite|no pending/i.test(text)) return 'This code was used already or belongs to another invite.';
  return 'The code is damaged or not complete. Copy it again. (' + text + ')';
}

/** @param {import('../../core/app.js').App} app @param {{ invite?: string }} [arg] */
export function openLanLobby(app, arg) {
  if (app.wm.windows.has('lanLobby')) app.wm.close('lanLobby');
  let name = loadSavedName(), colour = loadSavedColour();
  let seats = 2, unitsPerSeat = LAN_UNITS_PER_SEAT[0];
  let invite = inviteCodeFrom(arg?.invite), reply = '', error = '', busy = false;
  /** Host: invites waiting for their reply. @type {Array<{ inviteId: string, link: string, reply: string }>} */
  let invites = [];
  let pasted = ''; // drawing the window again on this change would swallow the click on Join
  let client = null, unsubscribe = null, root = null;

  const connectClient = (role) => {
    client = createRtcRoomClient({ role });
    client.on('invite_expired', ({ inviteId }) => {
      invites = invites.filter((i) => i.inviteId !== inviteId);
      error = 'An invite has expired. Invite the player again.'; render();
    });
    client.on('close', ({ manual }) => {
      if (manual || app.mp.isActiveGame()) return;
      leave(); error = 'The connection to the host is lost.'; render();
    });
    useRoomClient(app, client);
    unsubscribe?.();
    unsubscribe = app.mp.subscribe(render);
  };
  /** Run a step; its failure is shown in the window. */
  const step = async (fn, explain = (e) => String(e?.message || e)) => {
    busy = true; error = ''; render();
    try { await fn(); } catch (e) { error = explain(e); }
    busy = false; render();
  };
  const button = (text, onclick, cls = '') => el('button.btn' + cls, { type: 'button', text, disabled: busy, onclick });
  const copyButton = (label, text) => button(label, async (e) => {
    const ok = await copyText(text);
    e.target.textContent = ok ? 'Copied' : 'Mark the text and copy it';
  });
  const codeBox = (label, value, props = {}) => el('textarea.input.mono.lan-code', { rows: 3, 'aria-label': label, spellcheck: false, text: value, ...props });
  const section = (title, ...content) => el('div.mp-section', null, el('div.mp-section-title', { text: title }), ...content);
  const choice = (label, value, options, onchange) => el('label.field', null, el('span.field-label', { text: label }),
    el('select.input', { onchange: (e) => onchange(Number(e.target.value)) }, ...options.map(([v, text]) => el('option', { value: String(v), text, selected: v === value }))));

  const host = () => step(async () => {
    connectClient('host');
    await app.mp.createRoom({ name, colour, config: { gameMode: GAME_MODES.LAN_RTS, playMode: 'competitive', unitsPerSeat, mapSize: defaultLanMapSize(seats) } });
  });
  const join = () => step(async () => {
    connectClient('guest');
    const { mp } = app; // a cancelled attempt must not join with the next connection
    const connected = mp.ensureConnected();
    ({ replyCode: reply } = await client.pairing.acceptInvite(invite || inviteCodeFrom(pasted)));
    connected.then(() => mp.joinRoom('', { name, colour }));
  }, pairingError);
  const addInvite = () => step(async () => {
    const { inviteId, code } = await client.pairing.createInvite();
    invites.push({ inviteId, link: inviteLink(code), reply: '' });
  });
  const acceptReply = (inv) => step(async () => {
    await client.pairing.acceptReply(inv.reply.trim());
    invites = invites.filter((i) => i !== inv);
  }, pairingError);
  const cancelInvite = (inv) => { client.pairing.cancelInvite(inv.inviteId); invites = invites.filter((i) => i !== inv); render(); };
  const start = () => step(async () => {
    const list = seatPlayers(app.mp.getState().players);
    const game = createLanMatch({ seats: list, unitsPerSeat, mapSize: defaultLanMapSize(list.length), seed: crypto.getRandomValues(new Uint32Array(1))[0] });
    app.mp.startGame(game.serialize({ pack: true }), {}, { tick: 0, seats: Object.fromEntries(list.map((s) => [s.peerId, s.factionId])) });
  });
  const leave = () => {
    unsubscribe?.(); unsubscribe = null;
    app.mp.leaveRoom();
    useRoomClient(app, null);
    client = null; invites = []; reply = ''; invite = ''; pasted = ''; error = '';
    render();
  };

  const playerRows = (players, me) => el('div.mp-players-list', null, ...seatPlayers(players).map((s, i) => el('div.mp-player-row' + (s.peerId === me ? '.is-me' : ''), null,
    el('span.mp-player-dot', { style: { background: s.color } }),
    el('span.mp-player-name', { text: s.name + (s.peerId === me ? ' (you)' : '') }),
    i === 0 ? el('span.mp-badge.mp-badge-host', { text: 'Host' }) : null)));

  const entryView = () => [
    section('You',
      el('label.field', null, el('span.field-label', { text: 'Name' }), el('input.input', { type: 'text', maxLength: 24, value: name, oninput: (e) => { name = e.target.value.trim() || 'Player'; savePlayerName(name); } })),
      el('div.field', null, el('span.field-label', { text: 'Colour' }), buildColourSwatches(colour, (hex) => { colour = hex; savePlayerColour(hex); }))),
    invite ? null : section('Host a game',
      choice('Players', seats, Array.from({ length: LAN_MAX_SEATS - 1 }, (_, i) => [i + 2, 'up to ' + (i + 2)]), (v) => { seats = v; }),
      choice('Units per player', unitsPerSeat, LAN_UNITS_PER_SEAT.map((v) => [v, String(v) + (v > 500 ? ' (fast computers)' : '')]), (v) => { unitsPerSeat = v; }),
      button('Create local game', host, '.primary')),
    section(invite ? 'You are invited to a local game' : 'Join a game',
      invite ? null : el('p.muted.small', { text: 'Open the invite link of the host, or paste it here.' }),
      invite ? null : codeBox('Invite link', pasted, { oninput: (e) => { pasted = e.target.value; } }),
      button('Join', join, invite ? '.primary' : '')),
  ];

  const hostView = (st) => {
    const free = seats - st.players.length - invites.length;
    const wait = startBlocker(st.players, invites.length);
    return [
      section('Players ' + st.players.length + ' of ' + seats, playerRows(st.players, st.peerId),
        free > 0 ? button('Invite a player', addInvite) : null),
      ...invites.map((inv, i) => section('Invite ' + (i + 1),
        el('p.muted.small', { text: '1. Send this link to one player.' }),
        codeBox('Invite link', inv.link, { readOnly: true, onfocus: (e) => e.target.select() }),
        el('div.mp-join-row', null, copyButton('Copy link', inv.link), navigator.share ? button('Share', () => shareText({ title: 'Singularity', url: inv.link })) : null, button('Cancel', () => cancelInvite(inv))),
        el('p.muted.small', { text: '2. Paste the reply code this player sends back.' }),
        codeBox('Reply code', inv.reply, { oninput: (e) => { inv.reply = e.target.value; } }),
        button('Connect', () => acceptReply(inv), '.primary'))),
      el('p.muted.small', { text: unitsPerSeat + ' units per player. ' + (wait || 'Everybody is here.') }),
      el('div.mp-footer', null, button('Leave', leave, '.danger'), el('button.btn.primary', { type: 'button', text: 'Start the match', disabled: busy || Boolean(wait), onclick: start })),
    ];
  };

  const guestView = (st) => st.room ? [
    section('Players', playerRows(st.players, st.peerId)),
    el('p.muted.small', { text: (st.config?.unitsPerSeat || '') + ' units per player. The host starts the match.' }),
    el('div.mp-footer', null, button('Leave', leave, '.danger')),
  ] : [
    section('Send this reply code to the host', codeBox('Reply code', reply, { readOnly: true, onfocus: (e) => e.target.select() }),
      el('div.mp-join-row', null, copyButton('Copy reply code', reply), navigator.share ? button('Share', () => shareText({ title: 'Singularity', text: reply })) : null)),
    el('p.muted.small', { text: 'Keep this page open. You are connected as soon as the host has pasted the code. ' + WIFI_HINT }),
    el('div.mp-footer', null, button('Cancel', leave, '.danger')),
  ];

  function render() {
    if (!root) return;
    const st = client ? app.mp.getState() : null;
    const view = !globalThis.RTCPeerConnection ? [el('p', { text: 'This browser cannot connect to other browsers directly.' })]
      : client?.role === 'host' && st.room ? hostView(st)
        : client?.role === 'guest' && (reply || st.room) ? guestView(st) : entryView();
    clear(root);
    root.append(...view.filter(Boolean), ...(error ? [el('div.mp-error-banner', { role: 'alert', text: error })] : []));
  }

  return app.wm.open('lanLobby', {
    title: 'Local game',
    width: 490,
    className: 'mp-lobby-win',
    build(body) { root = el('div.mp-lobby'); body.appendChild(root); render(); },
    onClose() {
      root = null;
      unsubscribe?.();
      if (client && app.mp.getState().room?.status !== 'playing') leave(); // the start of the match closes the window too
    },
  });
}

/** Open the lobby for an invite link, now and when one is opened while the page is already there. */
export function watchInviteLinks(app, signal) {
  const check = () => {
    if (!location.hash.startsWith(HASH)) return false;
    const invite = location.hash;
    history.replaceState(null, '', location.pathname + location.search);
    app.open('lanLobby', { invite });
    return true;
  };
  addEventListener('hashchange', check, { signal });
  return check();
}
