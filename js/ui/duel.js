/**
 * Device-hosted 1v1 Stone Age duel over WebRTC.
 * Player 1 (Blue) runs the only simulation in a Web Worker and streams binary deltas over a
 * WebRTC DataChannel to Player 2 (Red). Zero game simulation runs on any server.
 * Pairing works 100% serverless (Invite / Reply code or link) and also supports 1-tap 6-char
 * room codes when a stateless /signal-ws relay is reachable on the same origin.
 */
import { DUEL_BATTLE, DUEL_GAME, DUEL_TPS, parseDuelRoomCode, validateDuelOrder } from '../net/duelProtocol.js';
import { createDuelPeer, duelSyncChecksum, unpackSignal } from '../net/webrtcDuel.js';
import { createSimWorkerClient } from '../simworker/client.js';
import { createSnapshotApplier, createSnapshotPacker } from '../simworker/snapshot.js';
import { Game } from '../simulation/core/game.js';
import { BATTLE_LAB_MAX_TICKS } from '../simulation/civ/battle/civBattleLab.js';
import { createRenderer } from '../renderer/core/createRenderer.js';
import { preloadUnitSpritesForState } from '../renderer/civ/civUnitSprites.js';
import { createRtsSelectController } from './tools/rtsSelectTool.js';
import { setAudioCamera } from '../audio/spatial.js';
import { createSfxPlayer } from './hud/civ/sfx.js';
import { createRtsOverlay } from './hud/rtsOverlay.js';
import { el, setText } from './core/dom.js';

const TEAM = ['', 'Blue', 'Red'];
const PAUSE_GRACE_MS = 60_000;
const button = (text, onclick, cls = '') => el('button' + (cls ? '.' + cls : ''), { type: 'button', text, onclick });
const home = () => location.replace(location.pathname + '?duel');

async function copyOrShare(text, btn, labelDone, title) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      setText(btn, labelDone);
      return true;
    }
  } catch { /* fall through */ }
  if (typeof navigator.share === 'function') {
    try { await navigator.share({ title, text }); setText(btn, 'Shared'); return true; } catch { /* cancelled */ }
  }
  return false;
}

/** Optional 1-tap LAN signaling WebSocket (same origin only; zero game logic). */
async function openSignalSocket(timeoutMs = 1200) {
  try {
    const r = await fetch('/healthz', { cache: 'no-store' });
    if (!r.ok) return null;
    const info = await r.json();
    if (!info?.signaling) return null;
  } catch { return null; }
  return new Promise((resolve) => {
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let done = false;
    let ws;
    try { ws = new WebSocket(scheme + '//' + location.host + '/signal-ws'); } catch { return resolve(null); }
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try { ws.close(); } catch { /* ignore */ }
      resolve(null);
    }, timeoutMs);
    ws.onopen = () => { if (!done) { done = true; clearTimeout(timer); resolve(ws); } };
    ws.onerror = () => { if (!done) { done = true; clearTimeout(timer); resolve(null); } };
    ws.onclose = () => { if (!done) { done = true; clearTimeout(timer); resolve(null); } };
  });
}

function bindMap(canvas, camera, rts, playing) {
  let drag;
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, pan: false };
  };
  canvas.onpointermove = (e) => {
    if (!e.isPrimary || !drag) return;
    const dx = drag.x - e.clientX, dy = drag.y - e.clientY;
    if (!drag.pan && Math.hypot(dx, dy) < 6) return;
    camera.pan(dx, dy);
    drag = { x: e.clientX, y: e.clientY, pan: true };
  };
  canvas.onpointercancel = () => { drag = null; };
  canvas.onpointerup = (e) => {
    if (!e.isPrimary || !drag) return;
    if (playing() && !drag.pan) rts.handleTap({ x: e.offsetX, y: e.offsetY }, e);
    drag = null;
  };
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onwheel = (e) => { e.preventDefault(); camera.zoomAt(e.deltaY > 0 ? 0.85 : 1.18, e.offsetX, e.offsetY); };
}

export function openDuel(canvas, viewport) {
  document.body.classList.add('duel');
  const query = new URLSearchParams(location.search);
  const urlCode = parseDuelRoomCode(query.get('d') || query.get('duel') || '') || '';
  const urlOffer = (query.get('offer') || '').trim();

  let side = 0; // 1 = Host (Blue), 2 = Guest (Red)
  let phase = 'lobby'; // 'lobby' | 'pairing' | 'ready' | 'playing' | 'paused' | 'ended'
  let closed = false;
  let started = false;
  let readyState = [false, false];
  let hostAway = false;
  let guestAway = false;
  let awaySince = 0;
  let lastPeerRx = 0;

  let peer = null;
  let signalWs = null;
  let game = null;
  let renderer = null;
  let rts = null;
  let playSounds = null;
  let simWorker = null;
  let workerOrder = null;
  let fallbackTimer = null;
  let guestApplier = null;
  let lastAlive = { 1: 10, 2: 10 };
  let lastRecordedHostTick = -1;

  const playing = () => phase === 'playing' && Boolean(peer?.open);
  const status = el('p', { role: 'status', text: 'Create a room and send the short link to play.' });
  const title = el('h1', { text: 'Stone Age duel' });
  const entry = el('div.duel-actions');
  const lobby = el('section.duel-panel', null,
    el('small', { text: 'SINGULARITY   /   1 VS 1   ·   WEBRTC' }),
    title, status, entry,
    el('p.duel-help', { text: 'Defeat the other army within 5 minutes. Tap a unit or select All / Melee / Archers. Tap ground to move, or press Attack and tap where to fight. Drag to pan.' }));
  const score = el('strong');
  const clock = el('span');
  const hint = el('span');
  const desyncBadge = el('span.duel-desync', {
    role: 'alert',
    hidden: true,
    style: 'color:#fbbf24;background:rgba(120,53,15,0.65);border:1px solid rgba(251,191,36,0.45);border-radius:999px;padding:1px 8px;font-size:11px;font-weight:600;',
    text: 'Sync warning',
  });
  const hud = el('div.duel-hud', { hidden: true });
  viewport.append(lobby, hud);

  const confirmBtn = button('Ready', () => {
    if (!peer?.open || !game) return;
    if (side === 1) {
      readyState[0] = true;
      updateHostFlow();
    } else {
      readyState[1] = true;
      peer.sendJson({ type: 'ready' });
      syncReadyPanel();
    }
  }, 'primary');

  function cleanupNetwork() {
    clearInterval(fallbackTimer);
    fallbackTimer = null;
    try { signalWs?.close(); } catch { /* ignore */ }
    signalWs = null;
    simWorker?.dispose?.();
    simWorker = null;
    peer?.close?.();
    peer = null;
  }

  function finish(reason, alive) {
    if (phase === 'ended') return;
    closed = true;
    phase = 'ended';
    if (alive) lastAlive = alive;
    cleanupNetwork();
    hud.hidden = true;
    lobby.hidden = false;
    setText(title, reason);
    setText(status, started ? ('Blue ' + lastAlive[1] + '  ·  Red ' + lastAlive[2]) : 'Match closed');
    entry.replaceChildren(button('Back to lobby', home, 'primary'));
  }

  function leave(notifyPeer = true) {
    if (notifyPeer && peer?.open) peer.sendJson({ type: 'leave' });
    finish('Match ended', lastAlive);
  }

  function updateHudFromState() {
    if (!game) return;
    const s = game.state;
    const lab = s.civRts?.battleLab;
    if (lab?.alive) lastAlive = { 1: lab.alive[1], 2: lab.alive[2] };
    setText(score, 'Blue ' + lastAlive[1] + '  ·  Red ' + lastAlive[2]);
    const left = Math.max(0, Math.ceil((BATTLE_LAB_MAX_TICKS - (s.tick || 0)) / DUEL_TPS));
    setText(clock, Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'));
  }

  function selection() {
    if (!rts) return;
    setText(hint, rts.attackMoveArmed ? 'Tap where to attack' : (rts.selectedUnitIds.length + ' selected'));
  }

  function syncReadyPanel() {
    if (phase === 'ended') return;
    const myReady = side === 1 ? readyState[0] : readyState[1];
    confirmBtn.disabled = !game || !peer?.open || myReady;
    setText(confirmBtn, myReady ? 'Ready ✓' : 'Ready');
    if (phase === 'paused') {
      lobby.hidden = false;
      hud.hidden = true;
      setText(status, 'Paused · Return to both devices within 60 seconds.');
      return;
    }
    if (phase === 'playing') {
      lobby.hidden = true;
      hud.hidden = false;
      return;
    }
    lobby.hidden = false;
    hud.hidden = true;
    if (!game) setText(status, 'Connected! Loading the arena…');
    else if (myReady) setText(status, 'Waiting for your partner to tap Ready…');
    else setText(status, 'Connected directly over WebRTC. Both tap Ready to begin.');
  }

  function setHostSimSpeed(spd) {
    if (simWorker?.active) simWorker.setSpeed(spd);
  }

  function updateHostFlow() {
    if (side !== 1 || closed || !peer?.open) return;
    const bothReady = readyState[0] && readyState[1];
    const anyAway = hostAway || guestAway;
    if (!bothReady) {
      phase = 'ready';
      setHostSimSpeed(0);
    } else if (anyAway) {
      if (phase !== 'paused') awaySince = Date.now();
      phase = 'paused';
      setHostSimSpeed(0);
    } else {
      phase = 'playing';
      if (!started && game && rts) {
        rts.selectUnits(game.state.civUnits.filter((u) => u && u.factionId === 1).map((u) => u.id));
        started = true;
      }
      setHostSimSpeed(1);
    }
    peer.sendJson({ type: 'state', phase, ready: readyState });
    syncReadyPanel();
  }

  /** Fallback when Workers are unavailable: step on Host main thread and pack binary deltas at 20 Hz. */
  function startMainThreadFallback(g) {
    const packer = createSnapshotPacker(g.state);
    workerOrder = (ids, cmd) => g.civOrder(ids, cmd);
    let stepAcc = 0;
    let lastT = performance.now();
    fallbackTimer = setInterval(() => {
      if (!playing() || closed) { lastT = performance.now(); return; }
      const now = performance.now();
      stepAcc += Math.min(0.1, (now - lastT) / 1000) * DUEL_TPS;
      lastT = now;
      const steps = Math.min(4, Math.floor(stepAcc));
      stepAcc -= steps;
      if (!steps) return;
      for (let i = 0; i < steps; i++) g.step();
      const { message } = packer.pack();
      peer?.recordChecksum?.(message.tick | 0, duelSyncChecksum(g.state));
      peer?.sendSnapshot(message);
      if (g.state.civRts?.battleLab?.endTick != null) checkHostEnd();
    }, 50);
  }

  function checkHostEnd() {
    if (side !== 1 || closed || !game) return;
    const lab = game.state.civRts?.battleLab;
    if (!lab || lab.endTick == null) return;
    setHostSimSpeed(0);
    clearInterval(fallbackTimer);
    fallbackTimer = null;
    const alive = lab.alive ? { 1: lab.alive[1], 2: lab.alive[2] } : lastAlive;
    peer?.sendJson({ type: 'state', phase: 'finished', ready: readyState, winner: lab.winner, alive, tick: game.state.tick });
    finish(!lab.winner ? 'Draw' : (lab.winner === 1 ? 'Victory!' : 'Defeat'), alive);
  }

  async function loadArena() {
    const g = Game.create(DUEL_GAME);
    g.civSpawnBattleLab(DUEL_BATTLE);
    await preloadUnitSpritesForState(g.state);
    renderer = await createRenderer(canvas, g);
    renderer.resize();
    const cam = renderer.camera;
    const center = () => {
      cam.zoom = Math.max(0.5, Math.min(1.55, cam.viewW / 965, (cam.viewH - 115) / 510));
      cam.centerOn(g.state.map.width / 2, g.state.map.height / 2);
    };
    center();

    if (side === 1) {
      // Host runs the authoritative simulation in a Web Worker and streams binary deltas over WebRTC.
      simWorker = createSimWorkerClient({
        game: g,
        init: {
          scenario: DUEL_GAME.scenario,
          seed: DUEL_GAME.seed,
          rivals: DUEL_GAME.rivals,
          battle: DUEL_BATTLE.id,
          swap: false,
          humanOnly: true,
          minSnapMs: 50,
        },
        onSnapshot: (msg) => {
          peer?.sendSnapshot(msg);
        },
        onError: (err) => {
          console.error('[duel host worker]', err);
          if (!closed) finish('Simulation error on host device');
        },
        onFallback: () => {
          if (!closed) startMainThreadFallback(g);
        },
      });
      const routedOrder = g.civOrder.bind(g);
      workerOrder = routedOrder;
      g.civOrder = (ids, order) => {
        if (!playing()) return 0;
        const cmd = validateDuelOrder(g.state, 1, ids, order);
        return cmd ? workerOrder(ids, cmd) : 0;
      };
    } else {
      // Guest never runs simulation ticks; only applies binary deltas from Host.
      guestApplier = createSnapshotApplier(g.state);
      g.civOrder = (ids, order) => {
        if (!playing() || !ids.length) return 0;
        peer?.sendJson({ type: 'order', ids, order });
        return ids.length;
      };
    }

    rts = createRtsSelectController({ game: g, renderer, playerFactionId: side, onSelectionChange: selection });
    const select = (ranged) => rts.selectUnits(
      g.state.civUnits
        .filter((u) => u && u.factionId === side && (ranged == null || (u.role === 'ranged') === ranged))
        .map((u) => u.id),
    );
    const attack = button('Attack', () => rts.setAttackMoveArmed(!rts.attackMoveArmed), 'primary');
    hud.replaceChildren(
      el('div.duel-top', null,
        el('b', { class: 'side-' + side, text: 'You: ' + TEAM[side] }),
        score, clock, desyncBadge,
        button('Leave', () => { if (window.confirm('End this duel for both players?')) leave(true); })),
      el('div.duel-bottom', null,
        hint,
        button('All', () => select(null)),
        button('Melee', () => select(false)),
        button('Archers', () => select(true)),
        attack,
        button('Stop', () => rts.issueStopOrder())),
      el('div.duel-zoom', null,
        button('+', () => cam.zoomAt(1.3)),
        button('Fit', center),
        button('−', () => cam.zoomAt(1 / 1.3))),
    );
    createRtsOverlay({ container: viewport, getRenderer: () => renderer, getRts: () => rts, getGame: () => g });
    bindMap(canvas, cam, rts, playing);

    game = g;
    playSounds = createSfxPlayer({ game });
    updateHudFromState();

    let prev = performance.now();
    function frame(now) {
      if (closed) return;
      if (side === 1 && simWorker?.active) {
        simWorker.sync(playing() ? 1 : 0);
        const hostTick = g.state.tick | 0;
        if (hostTick !== lastRecordedHostTick) {
          lastRecordedHostTick = hostTick;
          peer?.recordChecksum?.(hostTick, duelSyncChecksum(g.state));
        }
        if (playing()) {
          rts.syncSelection();
          selection();
          updateHudFromState();
          if (!document.hidden) playSounds();
          checkHostEnd();
        }
      }
      if (started) renderer.render(Math.min(0.1, (now - prev) / 1000), { paused: !playing() });
      prev = now;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    syncReadyPanel();
    if (side === 1 && readyState[0] && readyState[1]) updateHostFlow();
  }

  function onPeerOpen() {
    try { signalWs?.close(); } catch { /* ignore */ }
    signalWs = null;
    lastPeerRx = Date.now();
    phase = 'ready';
    setText(title, 'You are ' + TEAM[side]);
    entry.replaceChildren(confirmBtn, button('Leave', () => leave(true)));
    confirmBtn.disabled = true;
    syncReadyPanel();
    loadArena().catch((err) => {
      console.error(err);
      leave(true);
      finish('Could not load the arena. Check WebGPU.');
    });
  }

  function onPeerJson(msg) {
    if (closed || !msg || typeof msg !== 'object') return;
    lastPeerRx = Date.now();
    if (msg.type === 'leave') return finish('Your partner left the duel.', lastAlive);
    if (msg.type === 'presence') {
      if (side === 1) {
        const nextAway = Boolean(msg.away);
        if (guestAway !== nextAway) {
          guestAway = nextAway;
          updateHostFlow();
        }
      }
      return;
    }
    if (side === 1) {
      if (msg.type === 'ready') {
        readyState[1] = true;
        updateHostFlow();
      } else if (msg.type === 'order' && playing() && game && workerOrder) {
        const cmd = validateDuelOrder(game.state, 2, msg.ids, msg.order);
        if (cmd) workerOrder(msg.ids, cmd);
        else peer?.sendJson({ type: 'rejected' });
      }
    } else {
      if (msg.type === 'state') {
        readyState = Array.isArray(msg.ready) ? msg.ready : readyState;
        if (msg.phase === 'finished') {
          const alive = msg.alive || lastAlive;
          return finish(!msg.winner ? 'Draw' : (msg.winner === 2 ? 'Victory!' : 'Defeat'), alive);
        }
        phase = msg.phase;
        if (phase === 'playing' && !started && game && rts) {
          rts.selectUnits(game.state.civUnits.filter((u) => u && u.factionId === 2).map((u) => u.id));
          started = true;
        }
        syncReadyPanel();
      } else if (msg.type === 'rejected') {
        setText(hint, 'Select living units');
      }
    }
  }

  function onPeerSnapshot(msg) {
    if (closed || side !== 2 || !game || !guestApplier) return;
    lastPeerRx = Date.now();
    guestApplier.receive(msg);
    guestApplier.commit();
    if (!started && rts) {
      rts.selectUnits(game.state.civUnits.filter((u) => u && u.factionId === 2).map((u) => u.id));
      started = true;
    }
    rts?.syncSelection();
    selection();
    updateHudFromState();
    peer?.recordChecksum?.(game.state.tick | 0, duelSyncChecksum(game.state));
    if (renderer?.camera) setAudioCamera(renderer.camera);
    if (!document.hidden && playSounds) playSounds();
    const lab = game.state.civRts?.battleLab;
    if (lab && lab.endTick != null) {
      finish(!lab.winner ? 'Draw' : (lab.winner === 2 ? 'Victory!' : 'Defeat'), lab.alive);
    }
  }

  function createPeerInstance() {
    peer = createDuelPeer({
      onOpen: onPeerOpen,
      onClose: () => { if (!closed) finish('Connection lost.', lastAlive); },
      onConnectionState: (st) => {
        if (closed) return;
        if (side === 1 && st === 'disconnected') {
          guestAway = true;
          updateHostFlow();
        }
      },
      onJson: onPeerJson,
      onSnapshot: onPeerSnapshot,
      getLocalChecksum: (tick) => (
        game && (game.state?.tick | 0) === tick
          ? duelSyncChecksum(game.state)
          : null
      ),
      onDesync: (info) => {
        console.warn('[duel] checksum mismatch at tick', info.tick, info);
        desyncBadge.hidden = false;
        setText(desyncBadge, '⚠ Sync warning (t' + info.tick + ')');
        desyncBadge.title = 'Local ' + info.localChecksum + ' vs remote ' + info.remoteChecksum;
      },
    });
    return peer;
  }

  async function startHost() {
    side = 1;
    phase = 'pairing';
    setText(title, 'You are Blue (Host)');
    setText(status, 'Creating room…');
    entry.replaceChildren(button('Cancel', home));
    try {
      const p = createPeerInstance();
      const { code: offerCode } = await p.createOffer();
      const inviteUrl = location.origin + location.pathname + '?duel&offer=' + encodeURIComponent(offerCode);
      const replyBox = /** @type {HTMLTextAreaElement} */ (el('textarea.duel-box', {
        rows: 2,
        placeholder: 'Paste Red reply code here',
        'aria-label': 'Reply code',
      }));
      const connectBtn = button('Connect', async () => {
        const val = replyBox.value.trim();
        if (!val) return setText(status, 'Paste the reply code from your partner first.');
        connectBtn.disabled = true;
        setText(status, 'Connecting directly over Wi-Fi…');
        try {
          await p.acceptAnswer(val);
        } catch (err) {
          connectBtn.disabled = false;
          setText(status, err.message || 'Invalid reply code. Try copying it again.');
        }
      }, 'primary');
      const copyLinkBtn = button('Copy invite link', () => copyOrShare(inviteUrl, copyLinkBtn, 'Invite link copied', 'Join Singularity Duel'), 'primary');
      const copyCodeBtn = button('Copy invite code', () => copyOrShare(offerCode, copyCodeBtn, 'Invite code copied', 'Singularity Invite Code'));

      // Check if optional same-origin LAN signaling relay is running (zero game logic).
      const ws = await openSignalSocket(700);
      if (ws && !closed && phase === 'pairing') {
        signalWs = ws;
        ws.onmessage = async (e) => {
          const msg = JSON.parse(e.data);
          if (msg.type === 'created') {
            const roomUrl = location.origin + '/?d=' + msg.code;
            const roomEl = el('strong.duel-code', { text: msg.code });
            const linkEl = el('div.duel-link', { text: roomUrl });
            const copyRoomBtn = button('Copy link', () => copyOrShare(roomUrl, copyRoomBtn, 'Link copied!', 'Join Singularity Duel'), 'primary');
            const actions = [roomEl, linkEl, copyRoomBtn];
            if (typeof navigator.share === 'function') {
              const shareBtn = button('Share link', async () => {
                try { await navigator.share({ title: 'Join Singularity Duel', url: roomUrl }); } catch { /* cancelled */ }
              });
              actions.push(shareBtn);
            }
            actions.push(button('Cancel', home));
            setText(status, 'Send this link to your partner. They join automatically when they tap it.');
            entry.replaceChildren(...actions);
            // Best-effort auto-copy so the host can paste immediately.
            try { navigator.clipboard?.writeText?.(roomUrl).then(() => setText(copyRoomBtn, 'Link copied!'), () => {}); } catch { /* ignore */ }
          } else if (msg.type === 'answer') {
            setText(status, 'Partner joined! Connecting directly via WebRTC…');
            try { await p.acceptAnswer(msg.answer); } catch { setText(status, 'Handshake failed. Try again.'); }
          } else if (msg.type === 'error') {
            setText(status, msg.reason || 'Pairing failed.');
          }
        };
        ws.send(JSON.stringify({ type: 'create', offer: offerCode }));
        return;
      }

      // 100% serverless direct pairing UI
      setText(status, 'Step 1: Send the invite link to your partner. Step 2: Paste their reply code below.');
      const codePreview = el('textarea.duel-box.duel-code-sm', { rows: 2, readOnly: true, 'aria-label': 'Invite code', text: offerCode });
      entry.replaceChildren(
        copyLinkBtn,
        copyCodeBtn,
        codePreview,
        replyBox,
        connectBtn,
        button('Cancel', home),
      );
    } catch (err) {
      console.error(err);
      setText(status, err?.message || 'Could not start WebRTC host.');
      entry.replaceChildren(button('Back', home));
    }
  }

  async function startJoinDirect(offerText) {
    side = 2;
    phase = 'pairing';
    setText(title, 'You are Red');
    setText(status, 'Creating direct WebRTC reply…');
    entry.replaceChildren(button('Cancel', home));
    try {
      const p = createPeerInstance();
      const { code: answerCode } = await p.acceptOffer(offerText);
      const copyReplyBtn = button('Copy reply code', () => copyOrShare(answerCode, copyReplyBtn, 'Reply code copied', 'Singularity Reply Code'), 'primary');
      const replyPreview = el('textarea.duel-box.duel-code-sm', { rows: 2, readOnly: true, 'aria-label': 'Your reply code', text: answerCode });
      setText(status, 'Send this reply code back to Blue. Connection opens automatically once Blue pastes it.');
      entry.replaceChildren(copyReplyBtn, replyPreview, button('Cancel', home));
    } catch (err) {
      console.error(err);
      setText(status, err?.message || 'Invalid invite code.');
      entry.replaceChildren(button('Back', home));
    }
  }

  async function startJoinRoom(code) {
    side = 2;
    phase = 'pairing';
    setText(title, 'You are Red');
    setText(status, 'Looking up room ' + code + '…');
    entry.replaceChildren(button('Cancel', home));
    const ws = await openSignalSocket(1500);
    if (!ws) {
      setText(status, 'No room relay on this address. Paste Blue’s full Invite link or Invite code instead.');
      entry.replaceChildren(button('Back', home));
      return;
    }
    signalWs = ws;
    const p = createPeerInstance();
    ws.onmessage = async (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'offer') {
        setText(status, 'Room found! Connecting directly to Blue over WebRTC…');
        try {
          const { code: answerCode } = await p.acceptOffer(msg.offer);
          ws.send(JSON.stringify({ type: 'answer', answer: answerCode }));
        } catch {
          setText(status, 'Could not connect to host.');
        }
      } else if (msg.type === 'error') {
        setText(status, msg.reason || 'Room not found.');
        entry.replaceChildren(button('Back', home));
      }
    };
    ws.send(JSON.stringify({ type: 'join', code }));
  }

  function showEntry() {
    const input = /** @type {HTMLInputElement} */ (el('input', {
      placeholder: 'Code or link',
      'aria-label': 'Room code or link',
      autocomplete: 'off',
      autocapitalize: 'characters',
      value: urlCode,
    }));
    const onJoin = async () => {
      const raw = input.value.trim();
      if (!raw) return setText(status, 'Enter the room code or paste the invite link.');
      const roomCode = parseDuelRoomCode(raw);
      if (roomCode) return startJoinRoom(roomCode);
      try {
        await unpackSignal(raw);
        return startJoinDirect(raw);
      } catch {
        return setText(status, 'Enter a 4-character room code or paste a valid duel link.');
      }
    };
    input.onkeydown = (e) => { if (e.key === 'Enter') onJoin(); };
    entry.replaceChildren(
      button('Create room', startHost, 'primary'),
      el('div.duel-row', null, input, button('Join', onJoin)),
    );
  }

  document.addEventListener('visibilitychange', () => {
    if (closed || !peer?.open) return;
    if (side === 1) {
      hostAway = document.hidden;
      updateHostFlow();
    } else {
      peer.sendJson({ type: 'presence', away: document.hidden });
    }
  });

  setInterval(() => {
    if (closed || !peer?.open) return;
    if (side === 1) {
      if (phase === 'playing' && !guestAway && lastPeerRx && Date.now() - lastPeerRx > 5500) {
        guestAway = true;
        updateHostFlow();
      }
      if (phase === 'paused' && awaySince && Date.now() - awaySince >= PAUSE_GRACE_MS) {
        leave(true);
        return;
      }
      peer.sendJson({ type: 'presence', away: document.hidden });
    } else {
      peer.sendJson({ type: 'presence', away: document.hidden });
    }
    if (phase === 'playing' && game) {
      peer.sendChecksum(game.state.tick | 0, duelSyncChecksum(game.state));
    }
  }, 2000);

  if (urlOffer) startJoinDirect(urlOffer);
  else if (/^[A-Z0-9]{4,6}$/.test(urlCode)) startJoinRoom(urlCode);
  else showEntry();
}
