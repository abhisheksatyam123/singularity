#!/usr/bin/env bun
/**
 * A whole local game in real browsers, by hand (needs WebGPU): bun tests/lan-lobby-browsers.mjs [players=2] [--firefox] [--shots dir] [--seconds n] [--speed 1|2|4] [--root dist]
 * The web server answers only GET for files. Host and guests go through the lobby, play with orders from everybody, then
 * the exact states at the same tick are compared.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, firefox } from 'playwright';

const argv = process.argv.slice(2);
const opt = (name, fallback) => { const i = argv.indexOf('--' + name); return i < 0 ? fallback : argv[i + 1]; };
/** A built release has no single modules to import: no mouse part, and the rounded checksum instead of exact bits. */
const built = opt('root', null), root = path.resolve(import.meta.dir, '..', built || '.');
const count = Number(argv.find((a) => /^\d$/.test(a)) || 2), seconds = Number(opt('seconds', 20)), shots = opt('shots', null);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const other = [];
const server = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  fetch(req) {
    const url = new URL(req.url), file = path.join(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
    if (req.method !== 'GET' || req.headers.get('upgrade')) { other.push(req.method + ' ' + url.pathname + (req.headers.get('upgrade') ? ' (upgrade)' : '')); return new Response('files only', { status: 405 }); }
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response('not found', { status: 404 });
    return new Response(Bun.file(file), { headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' } });
  },
});
const base = 'http://localhost:' + server.port + '/';
const GPU = ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--use-vulkan', '--use-angle=vulkan', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'];
const browsers = [await chromium.launch({ channel: 'chromium', args: GPU })];
const problems = [], pages = [];
let ok = true;
const check = (good, text) => { ok &&= Boolean(good); console.log((good ? 'ok   ' : 'FAIL ') + text); };
const shot = async (page, name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, name + '.png') }); } };
const click = (page, name) => page.getByRole('button', { name, exact: true }).last().click();

/** Every button and field of the open window lies inside the page and can be hit. */
const fits = async (page, what) => {
  const bad = await page.evaluate(() => [...document.querySelectorAll('.mp-lobby button, .mp-lobby textarea, .mp-lobby input, .mp-lobby select')].filter((e) => {
    e.scrollIntoView({ block: 'nearest' });
    const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return r.x < 0 || r.right > innerWidth + 1 || r.y < 0 || r.bottom > innerHeight + 1 || !(hit === e || e.contains(hit));
  }).map((e) => e.textContent.slice(0, 20) || e.ariaLabel));
  check(!bad.length, what + ' fits the page ' + bad.join(', '));
};

try {
  if (argv.includes('--firefox')) browsers.push(await firefox.launch({ firefoxUserPrefs: { 'dom.webgpu.enabled': true, 'gfx.webgpu.ignore-blocklist': true } }));
  const open = async (i, url, viewport) => {
    const ctx = await browsers[i === 1 && browsers[1] ? 1 : 0].newContext({ viewport });
    await ctx.addInitScript((n) => localStorage.setItem('tt.mp.playerName', 'Player ' + n), i + 1);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push('page ' + (i + 1) + ': ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/404|405/.test(m.text())) problems.push('page ' + (i + 1) + ' console: ' + m.text().slice(0, 300)); });
    page.on('websocket', (w) => other.push('websocket ' + w.url()));
    await page.goto(url);
    await page.waitForFunction(() => window.__app?.mp, null, { timeout: 90000 });
    return page;
  };
  const host = await open(0, base, { width: 1440, height: 900 });
  pages.push(host);
  await host.evaluate(() => window.__app.open('lanLobby'));
  await host.getByLabel('Players').selectOption(String(count));
  await shot(host, '1-host-entry');
  await click(host, 'Create local game');
  for (let i = 1; i < count; i++) {
    await click(host, 'Invite a player');
    const link = await host.getByLabel('Invite link').inputValue();
    if (i === 1) { await shot(host, '2-host-invite'); await fits(host, 'the invite'); console.log('     invite link: ' + link.length + ' characters'); }
    // The first guest opens the link, the others paste it into the lobby.
    const guest = await open(i, i === 1 ? link : base, i === 1 ? { width: 1280, height: 720 } : { width: 800, height: 600 });
    if (i > 1) { await guest.evaluate(() => window.__app.open('lanLobby')); await guest.getByLabel('Invite link').fill(link); }
    if (i === 1) await shot(guest, '3-guest-invited');
    await click(guest, 'Join');
    const reply = guest.getByLabel('Reply code');
    await reply.waitFor();
    if (i === 1) { await shot(guest, '4-guest-reply'); await guest.setViewportSize({ width: 390, height: 780 }); await shot(guest, '5-guest-reply-phone'); await fits(guest, 'the reply page on a phone'); await guest.setViewportSize({ width: 1280, height: 720 }); }
    await host.getByLabel('Reply code').fill(await reply.inputValue());
    await click(host, 'Connect');
    await host.waitForFunction((n) => window.__app.mp.getState().players.length === n, i + 1, { timeout: 20000 });
    pages.push(guest);
  }
  check(true, count + ' browsers in the lobby');
  await shot(host, '6-host-ready');
  await click(host, 'Start the match');
  for (const p of pages) await p.waitForFunction(() => window.__app.game.state.civLan && window.__app.game.state.tick > 20, null, { timeout: 45000 });
  check(true, 'the match runs everywhere');
  const askedBefore = other.length;
  check((await Promise.all(pages.map((p) => p.evaluate(() => Boolean(window.__simWorker?.lan && window.__simWorker.status === 'ready'))))).every(Boolean), 'every browser simulates in its worker');
  for (const p of pages) await p.waitForFunction(() => window.__simWorker?.stats.helpers > 0, null, { timeout: 5000 }).catch(() => {}); // reported once a second
  const threads = await Promise.all(pages.map((p) => p.evaluate(() => [crossOriginIsolated, navigator.hardwareConcurrency, window.__simWorker?.stats.helpers])));
  check(threads.every(([isolated, cores, helpers]) => isolated && helpers === Math.max(0, Math.min(3, cores - 4))), 'helper threads run: ' + JSON.stringify(threads));
  const factions = await Promise.all(pages.map((p) => p.evaluate(() => window.__app.localFactionId)));
  check(new Set(factions).size === count, 'everybody has an own faction: ' + factions.join(' '));
  await pages[0].waitForTimeout(1500);
  check(!(await host.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.offsetParent && /500v500|Skirmish|Diplomacy/.test(b.textContent)))), 'buttons that do nothing in a local game are hidden');
  await pages[1].evaluate(async (code) => { for (const w of ['load', 'newGame']) await window.__app.open(w); location.hash = '#lan=' + code; }, 'x');
  await pages[1].waitForTimeout(500);
  check(await pages[1].evaluate(() => window.__app.mp.isActiveGame() && !['load', 'newGame', 'lanLobby'].some((w) => window.__app.wm.windows.has(w))), 'another game cannot replace a running match');
  await shot(host, '7-match-host');
  await shot(pages[1], '8-match-guest');

  if (!built) {
  // The guest plays with the mouse: his town in view, his stock in the bar, a hut placed and a walk ordered by clicks.
  const guest = pages[1];
  await guest.setViewportSize({ width: 1600, height: 1000 }); // enough open map between the panels, wherever the town lies
  await guest.waitForTimeout(300);
  const huts = (p) => p.evaluate(() => window.__app.game.state.civBuildings.filter((b) => b.typeId === 'mud_hut' && b.factionId === 2).length);
  const before = await huts(host);
  /** Position on the page of a tile, in the browser. */
  const onPage = (tile) => guest.evaluate(async ([x, y]) => {
    const { tileToScreen } = await import('/js/renderer/core/iso.js'), { camera } = window.__app;
    const at = tileToScreen(x + 0.5, y + 0.5), p = camera.worldToScreen(at.x, at.y);
    const box = [...document.querySelectorAll('canvas')].sort((a, b) => b.clientWidth - a.clientWidth)[0].getBoundingClientRect();
    return [box.x + p.x, box.y + p.y, box.width, box.height];
  }, tile);
  const spot = await guest.evaluate(() => {
    const { game, rtsController: rts, localFactionId: me } = window.__app, home = game.state.civBuildings.find((b) => b.factionId === me && b.typeId === 'civic_center'), free = [];
    for (let r = 5; r < 9; r++) for (let a = 0; a < 12; a++) { const x = Math.round(home.x + r * Math.cos(a / 2)), y = Math.round(home.y + r * Math.sin(a / 2)); if (game.civBuild('mud_hut', x, y, { dryRun: true }).ok) free.push([x, y]); }
    const men = game.state.civUnits.filter((u) => u.factionId === me).slice(0, 2).map((u) => u.id);
    rts.selectUnits(men);
    rts.setPendingBuild('mud_hut');
    return { free, home: [home.x + 1, home.y + 1], men, selected: rts.selectedUnitIds.length };
  });
  check(spot.selected === 2, 'the guest selects his own villagers');
  const [hx, hy, w, h] = await onPage(spot.home);
  check(Math.abs(hx - w / 2) < w / 4 && Math.abs(hy - h / 2) < h / 3, 'his town is in view at the start');
  /** Page position of the first of these tiles that is not under a panel. */
  const clickable = async (tiles) => {
    for (const t of tiles) {
      const [x, y] = await onPage(t);
      if (await guest.evaluate(([a, b]) => document.elementFromPoint(a, b)?.tagName === 'CANVAS', [x, y])) return { x, y, tile: t };
    }
    throw new Error('every tile is under a panel');
  };
  const site = await clickable(spot.free);
  await guest.mouse.move(site.x, site.y);
  await guest.mouse.click(site.x, site.y);
  await host.waitForFunction((n) => window.__app.game.state.civBuildings.filter((b) => b.typeId === 'mud_hut' && b.factionId === 2).length > n, before, { timeout: 8000 });
  check(true, 'a hut placed with the mouse stands on the host as well');
  await guest.waitForFunction(() => window.__app.game.state.civFactions[1].stockpile.wood < 160, null, { timeout: 15000 }); // paid when a builder arrives
  await guest.evaluate((men) => window.__app.rtsController.selectUnits(men), spot.men);
  const open2 = await guest.evaluate(([x, y]) => {
    const s = window.__app.game.state, free = [];
    for (let dx = -10; dx <= 10; dx++) for (let dy = -10; dy <= 10; dy++) if (Math.hypot(dx, dy) > 5 && ![...s.civResources, ...s.civBuildings, ...s.civUnits].some((o) => Math.hypot(o.x - x - dx, o.y - y - dy) < 2.5)) free.push([x + dx, y + dy]);
    return free;
  }, spot.home);
  const goal = await clickable(open2);
  await guest.mouse.click(goal.x, goal.y, { button: 'right' });
  await host.waitForFunction(([men, [x, y]]) => window.__app.game.state.civUnits.filter((u) => men.includes(u.id) && Math.hypot(u.targetX - x, u.targetY - y) < 4).length === 2, [spot.men, goal.tile], { timeout: 8000 });
  check(true, 'a walk ordered with the right mouse button reaches the host');
  await guest.waitForFunction(() => { const w = (id) => String(Math.floor(window.__app.game.state.civFactions.find((f) => f.id === id).stockpile.wood)); return w(1) !== w(2) && [...document.querySelectorAll('.civ-res-val')].filter((e) => e.offsetParent)[0].textContent === w(2); }, null, { timeout: 15000 });
  check(true, 'the bar shows his own stock, not that of player 1');
  }
  const from = await host.evaluate(() => window.__app.game.state.tick), t0 = Date.now();
  const factor = Number(opt('speed', 1));
  await host.evaluate((n) => window.__app.mp.requestSpeed(n), factor);
  let k = 0;
  while (Date.now() - t0 < seconds * 1000) {
    k++;
    await Promise.all(pages.map((p) => p.evaluate((n) => {
      const { game, localFactionId: me } = window.__app, s = game.state;
      const mine = s.civUnits.filter((u) => u.factionId === me && u.action !== 'dead').map((u) => u.id), home = s.civBuildings.find((b) => b.factionId === me && b.typeId === 'civic_center');
      const wood = s.civResources.filter((r) => r.type === 'wood').sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))[0];
      if (n % 4 === 1) game.civTrain(home.id, 'villager');
      else if (n % 4 === 2) game.civOrder(mine.slice(0, 3), { type: 'gather', resourceId: wood.id });
      else game.civOrder(mine.slice(3), { type: 'move', x: home.x + ((n * 5) % 17) - 6, y: home.y + ((n * 3) % 13) - 5 });
    }, k)));
    await host.waitForTimeout(400);
  }
  const speed = ((await host.evaluate(() => window.__app.game.state.tick)) - from) / ((Date.now() - t0) / 1000);
  check(speed > 34 * factor, 'host runs ' + speed.toFixed(1) + ' of ' + 40 * factor + ' ticks a second');

  await host.evaluate(() => window.__app.mp.requestSpeed(0));
  await host.waitForTimeout(1500);
  const ticks = await Promise.all(pages.map((p) => p.evaluate(() => window.__app.game.state.tick)));
  check(Math.max(...ticks) - Math.min(...ticks) <= 8, 'paused at ticks ' + ticks.join(' '));
  // step the browsers that are behind up to the same sealed tick, then compare exact bits
  const states = await Promise.all(pages.map((p) => p.evaluate(async ([top, rounded]) => {
    const { game, mp } = window.__app, sim = window.__simWorker;
    if (sim?.lan && sim.active) { // the default: the exact state is in the worker, which handles these in order
      const n = top - game.state.tick;
      if (top > mp.getMaxTick()) return 'not sealed';
      if (n > 0) sim.worker.postMessage({ type: 'step', n });
      const s = JSON.parse(await game.serializeAsync());
      if (s.tick !== top) return 'at tick ' + s.tick;
      delete s.civSfxQueue; // drained with every snapshot
      return JSON.stringify(s);
    }
    while (game.state.tick < top) { if (game.state.tick >= mp.getMaxTick()) return 'not sealed'; mp.onBeforeStep(game.state.tick); game.step(); }
    if (rounded) return 'checksum ' + game.stateChecksum() + ' '.repeat(50);
    const { computeStateDigest } = await import('/tests/fixtures/lan-replay-core.js');
    return JSON.stringify(computeStateDigest(game.state));
  }, [Math.max(...ticks), Boolean(built)])));
  check(states.every((s) => s === states[0] && s.length > 50), 'all games are equal bit by bit at tick ' + Math.max(...ticks));
  const stops = await Promise.all(pages.map((p) => p.evaluate(() => window.__app.mp.getStopReason())));
  check(stops.every((s) => !s), 'no match was stopped ' + stops.join(' '));
  check(await host.evaluate((n) => window.__app.game.state.civUnits.length > 5 * n, count), 'villagers were trained');

  await host.evaluate(() => window.__app.mp.requestSpeed(1));
  const during = other.slice(askedBefore);
  check(!during.length, 'nobody asked the web server for anything but files during the match ' + during.slice(0, 3).join(', '));
  await click(pages.at(-1), 'Leave');
  await host.waitForFunction((n) => window.__app.mp.getState().players.length === n, count - 1, { timeout: 20000 });
  const at = await host.evaluate(() => window.__app.game.state.tick);
  await host.waitForTimeout(1500);
  check(await host.evaluate((t) => window.__app.game.state.tick > t + 20, at), 'a guest left, the match goes on');
  check(await host.evaluate((n) => window.__app.game.state.civFactions[n - 1].defeatedTick > 0, count), 'who left is out');
  const asked = other.filter((r) => r !== 'POST /telemetry'); // diagnostics of pages outside a match; a file server refuses them
  check(!asked.length, 'the web server only gave files ' + asked.slice(0, 3).join(', '));
} catch (e) {
  check(false, String(e.message).slice(0, 700));
  for (const [i, p] of pages.entries()) console.log('page ' + (i + 1), await p.evaluate(() => {
    const { mp, game, speed } = window.__app, st = mp.getState();
    return JSON.stringify({ lan: Boolean(game.state.civLan), tick: game.state.tick, max: mp.getMaxTick(), pace: mp.getPace(), speed, stop: mp.getStopReason(), wait: mp.getWaitingFor(), started: st.started, players: st.players.length, error: mp.getLastError(), text: document.querySelector('.mp-error-banner, .toast')?.textContent });
  }).catch((x) => x.message));
  for (const [i, p] of pages.entries()) console.log('page ' + (i + 1) + ' text: ' + (await p.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400));
  for (const [i, p] of pages.entries()) await shot(p, 'failed-' + (i + 1));
} finally {
  if (problems.length) { ok = false; console.log('page problems (' + problems.length + '):\n  ' + [...new Set(problems)].slice(0, 10).join('\n  ')); }
  for (const b of browsers) await b.close().catch(() => {});
  server.stop(true);
}
process.exit(ok ? 0 : 1);
