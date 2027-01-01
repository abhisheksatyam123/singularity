// Plays the campaign like a player on an iPad, through touch taps on the visible controls, and reports what is broken.
// Usage: bun tools/sim/play-campaign.mjs [--only name,name] [--out dir]   (needs the game server on localhost:8466)
// Where the script has to set the game up (an animal brought near, a technology or age granted) it says "fixture:".
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf('--' + name); return i < 0 ? null : argv[i + 1]; };
const only = opt('only')?.split(',') ?? null;
const out = resolve(opt('out') || 'scratchpad/play-campaign');
// simworker=0: the fixtures write to the page's game state, which is only a mirror when a worker runs the campaign.
const GAME = 'http://localhost:8466/?singularity=1&scenario=human_history_10k&rivals=2&difficulty=normal&simworker=0';
const URL_ = GAME + '&fresh=1'; // no question about an earlier save: every stage starts the same
mkdirSync(out, { recursive: true });

const report = [], errors = [];
let failed = 0;
const note = (text) => { report.push(text); console.log(text); };
const check = (name, ok, detail = '') => { if (!ok) failed++; note((ok ? 'ok    ' : 'FAIL  ') + name + (detail ? '  [' + detail + ']' : '')); };

const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-features=Vulkan', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] });

async function open(width = 1180, height = 820, address = URL_, isMobile = false) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const seen = (text) => errors.push('[' + width + 'x' + height + '] ' + text);
  page.on('pageerror', (e) => seen('pageerror ' + e.message));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) seen(m.type() + ' ' + m.text().slice(0, 250)); });
  page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') seen('request failed ' + r.url()); }); // aborted = the page was left while loading
  page.on('response', (r) => { if (r.status() >= 400) seen('HTTP ' + r.status() + ' ' + r.url()); });
  await page.goto(address);
  await page.waitForFunction(() => window.__game?.state.civUnits?.length && window.__app?.rtsController && window.__renderer?.gpuInstancer, null, { timeout: 120000 });
  await page.waitForTimeout(2000);
  return { context, page, ...tools(page) };
}

function tools(page) {
  const wait = (ms) => page.waitForTimeout(ms);
  const state = (fn, arg) => page.evaluate(fn, arg);
  const shot = (name) => page.screenshot({ path: join(out, name + '.jpg'), type: 'jpeg', quality: 55 });
  const button = async (name) => { await page.getByRole('button', { name }).first().tap(); await wait(450); };
  const speed = (n) => page.evaluate((v) => window.__app.setSpeed(v), n);
  /** Screen point of a tile; pans there first when it is off screen or under the panels. */
  async function at(x, y, dy = 0) {
    const get = () => page.evaluate(([x, y]) => { const r = window.__renderer, w = r.tileCenterScreen(x, y), p = r.camera.worldToScreen(w.x, w.y), b = document.querySelector('canvas').getBoundingClientRect(); return { x: b.left + p.x, y: b.top + p.y }; }, [x, y]);
    let p = await get();
    const vp = page.viewportSize();
    if (p.x < 60 || p.x > vp.width - 60 || p.y < 150 || p.y > vp.height * 0.55) {
      await page.evaluate(([x, y]) => { const r = window.__renderer, w = r.tileCenterScreen(x, y); r.camera.x = w.x; r.camera.y = w.y + 40 / r.camera.zoom; }, [x, y]);
      await wait(300);
      p = await get();
    }
    return { x: p.x, y: p.y + dy };
  }
  async function tap(x, y, dy = 0) { const p = await at(x, y, dy); await page.touchscreen.tap(p.x, p.y); await wait(400); return p; }
  const player = () => state(() => { const s = window.__game.state, f = s.civFactions[0]; return { tick: s.tick, era: f.eraIndex, stock: { ...f.stockpile }, techs: [...f.unlockedTechs], research: f.activeResearch?.techId || null, livestock: { ...f.livestock }, units: s.civUnits.filter((u) => u.factionId === 1).map((u) => ({ id: u.id, type: u.typeId, action: u.action, x: u.x, y: u.y, inside: u.insideBuildingId ?? null })), buildings: s.civBuildings.filter((b) => b.factionId === 1).map((b) => ({ id: b.id, type: b.typeId, x: b.x, y: b.y, w: b.w || 2, h: b.h || 2, done: b.completed !== false })), pop: document.body.innerText.match(/POPULATION\s+(\d+\/\d+)/)?.[1] }; });
  const selected = () => state(() => [...window.__app.rtsController.selectedUnitIds]);
  /** Night puts villagers indoors: run on until they are out again. */
  async function daylight() {
    for (let i = 0; i < 80; i++) {
      const out = await state(() => window.__game.state.civUnits.some((u) => u.factionId === 1 && u.typeId === 'villager' && u.insideBuildingId == null && u.action !== 'sleep'));
      if (out) return true;
      await speed(4); await wait(2000);
    }
    return false;
  }
  async function selectVillager() {
    await daylight(); await speed(0); await wait(900);
    for (const u of (await player()).units.filter((u) => u.type === 'villager' && u.inside == null)) {
      await tap(u.x, u.y, -18);
      const sel = await selected();
      if (sel.length) return sel[0];
    }
    return null;
  }
  /** Free ground for a w x h building, nearest to the player's town centre. */
  const freeSpots = (w, h, count = 6) => state(([w, h, count]) => {
    const s = window.__game.state, cc = s.civBuildings.find((b) => b.factionId === 1 && b.typeId === 'civic_center'), found = [];
    const free = (x, y) => {
      for (let dx = -1; dx <= w; dx++) for (let dy = -1; dy <= h; dy++) {
        const t = s.map.tiles[(y + dy) * s.map.width + x + dx];
        if (!t || t.terrain === 'water' || s.civBuildings.some((b) => x + dx >= b.x && x + dx < b.x + (b.w || 2) && y + dy >= b.y && y + dy < b.y + (b.h || 2))) return false;
        if (s.civResources.some((r) => Math.floor(r.x) === x + dx && Math.floor(r.y) === y + dy)) return false;
      }
      return true;
    };
    for (let r = 4; r < 24 && found.length < count; r++) {
      for (let a = 0; a < 48 && found.length < count; a++) {
        const x = Math.round(cc.x + Math.cos(a * 0.13) * r), y = Math.round(cc.y + Math.sin(a * 0.13) * r);
        if (free(x, y) && !found.some(([p, q]) => Math.abs(p - x) < w + 2 && Math.abs(q - y) < h + 2)) found.push([x, y]);
      }
    }
    return found;
  }, [w, h, count]);
  const isMobile = () => state(() => Boolean(document.querySelector('#singularity-hud.is-mobile')));
  const isDock = () => state(() => Boolean(document.querySelector('#singularity-hud.is-dock')));
  const panel = () => state(() => document.querySelector('.shud-tray')?.getAttribute('data-panel') ?? null);
  const hudHidden = () => state(() => {
    const r = document.querySelector('.shud-tray')?.getBoundingClientRect();
    return !r || r.height <= 1;
  });
  async function openPanel(name) {
    if (name === 'build') {
      const btn = page.locator('.shud-order-btn[data-act="build"]:visible').first();
      if (await btn.count()) {
        if (await state(() => document.querySelector('.shud-tray')?.dataset.build !== 'open')) {
          await btn.tap();
          await wait(300);
        }
        return true;
      }
      return false;
    }
    return await panel() === name;
  }
  async function openMenuAction(label) {
    await page.locator('.shud-controls [data-act=menu]').tap();
    await page.locator('.tm-overlay').waitFor();
    await page.locator('.tm-campaign-grid button', { hasText: label }).first().tap();
    await wait(450);
  }
  async function swipe(from, to) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type, pt) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pt ? [{ x: Math.round(pt.x), y: Math.round(pt.y) }] : [] });
    await send('touchStart', from); await wait(40);
    for (let i = 1; i <= 8; i++) { await send('touchMove', { x: from.x + (to.x - from.x) * i / 8, y: from.y + (to.y - from.y) * i / 8 }); await wait(25); }
    await send('touchEnd'); await cdp.detach().catch(() => {}); await wait(450);
  }
  const deselect = async () => { await page.locator('[data-act=deselect]:visible').first().tap({ timeout: 1500 }).catch(() => {}); };
  /** The full building list behind the "Buildings" button: every category tab. Returns false when it stays hidden. */
  async function catalogue(label) {
    const tabs = page.locator('.civ-campaign-build-tab:visible');
    if (!await tabs.count()) { await openMenuAction('Buildings'); }
    await page.locator('.civ-campaign-build-tab:visible').first().waitFor({ timeout: 3000 }).catch(() => {});
    for (let i = 0; i < await tabs.count(); i++) {
      await tabs.nth(i).tap(); await wait(300);
      const item = page.locator('.civ-cmd-build button.civ-cmd-btn:visible', { hasText: label }).first();
      if (await item.count()) { await item.tap(); await wait(450); return true; }
    }
    return false;
  }
  /** Palette (or catalogue) button, tap on the ground, Confirm. Returns the new building, if any. */
  async function build(label, typeId, spot) {
    const before = (await player()).buildings.map((b) => b.id);
    if (await isDock()) await openPanel('build');
    const palette = page.locator('button.shud-build:visible', { hasText: label }).first();
    if (await palette.count()) { await palette.tap(); await wait(450); } else if (!await catalogue(label)) return null;
    await tap(spot[0], spot[1]);
    await page.getByRole('button', { name: 'Confirm' }).tap().catch(() => {});
    await wait(700);
    return (await player()).buildings.find((b) => !before.includes(b.id) && b.type === typeId) || null;
  }
  /** fixture: a technology and materials the player would otherwise earn over a long game. */
  const grant = (techs, stock = 3000) => state(([techs, stock]) => { const f = window.__game.state.civFactions[0]; for (const t of techs) if (!f.unlockedTechs.includes(t)) f.unlockedTechs.push(t); for (const k of ['wood', 'food', 'stone', 'gold', 'iron', 'oil']) f.stockpile[k] = Math.max(f.stockpile[k] || 0, stock); }, [techs, stock]);
  const text = async () => (await page.evaluate(() => document.body.innerText)).replace(/\n+/g, ' | ');
  /** Controls that are too small for a finger, leave the screen, or cut their own text. */
  const audit = (name) => page.evaluate(() => {
    const small = new Set(), off = new Set(), clipped = new Set();
    const label = (e) => ((e.innerText || e.getAttribute('aria-label') || e.title || e.className) + '').replace(/\s+/g, ' ').slice(0, 28);
    for (const e of document.querySelectorAll('button,[role=button],[role=tab],select,input')) {
      const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      if (!r.width || !r.height || cs.visibility === 'hidden') continue;
      const t = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.x + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2)));
      if (!t || (!e.contains(t) && !t.contains(e))) continue;
      if (r.width < 43.5 || r.height < 43.5) small.add(label(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
      if (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1) off.add(label(e));
      if (e.scrollWidth > e.clientWidth + 2 && cs.overflow !== 'visible' && e.tagName !== 'INPUT' && e.tagName !== 'SELECT') clipped.add(label(e));
    }
    return { small: [...small], off: [...off], clipped: [...clipped] };
  }).then(async (r) => { await shot(name); note('audit ' + name + ': under 44 px [' + r.small.join('; ') + ']' + (r.off.length ? ' off screen [' + r.off.join('; ') + ']' : '') + (r.clipped.length ? ' text cut [' + r.clipped.join('; ') + ']' : '')); return r; });
  return { wait, state, shot, button, speed, at, tap, player, selected, daylight, selectVillager, freeSpots, build, catalogue, deselect, grant, text, audit, isMobile, isDock, panel, hudHidden, openPanel, openMenuAction, swipe };
}

const stages = {};
const run = async (name, fn) => {
  if (only && !only.includes(name)) return;
  note('--- ' + name);
  try { await fn(); } catch (e) { check(name + ' ran to the end', false, e.message.split('\n').slice(0, 4).join(' ') + ' at ' + (e.stack.match(/play-campaign\.mjs:\d+/)?.[0] || '')); }
};

// 1. A new game from the menu, with rivals.
let g = await open();
stages.newGame = async () => {
  await g.page.getByText('☰').tap(); await g.wait(600);
  await g.button('New Game');
  await g.page.locator('.ng-rivals-row button', { hasText: '2' }).tap();
  await g.page.locator('.ng-setup input').first().fill('7');
  await g.shot('01-newgame');
  await g.button('Start new game');
  await g.page.getByRole('button', { name: 'Discard', exact: true }).tap({ timeout: 4000 }).catch(() => {});
  await g.wait(8000);
  const s = await g.state(() => ({ seed: window.__game.state.seed, f: window.__game.state.civFactions.length, d: window.__game.state.civFactions[1]?.aiState?.difficulty }));
  check('new game with two rivals starts from the menu', s.seed === 7 && s.f === 3, JSON.stringify(s));
};

stages.gather = async () => {
  const id = await g.selectVillager();
  check('a tap selects a villager', id != null);
  const stone = await g.state(() => { const s = window.__game.state, cc = s.civBuildings.find((b) => b.factionId === 1); return s.civResources.filter((r) => r.type === 'stone' && r.amount > 0).sort((a, b) => Math.hypot(a.x - cc.x, a.y - cc.y) - Math.hypot(b.x - cc.x, b.y - cc.y))[0]; });
  await g.tap(stone.x, stone.y);
  await g.speed(4); await g.wait(2500);
  const u = await g.state((id) => window.__game.state.civUnits.find((u) => u.id === id), id);
  check('tapping a rock sends the villager to gather', u.targetResourceId === stone.id || /mine|haul/.test(u.action), u.action);
};

stages.build = async () => {
  await g.selectVillager();
  const [spot] = await g.freeSpots(2, 2, 3);
  const b = await g.build('Storage Pit', 'storage_pit', spot);
  check('palette, tap, Confirm places a building', Boolean(b));
  await g.speed(4); await g.wait(9000);
  check('the villager builds it', b && (await g.player()).buildings.find((x) => x.id === b.id)?.done);
};

stages.research = async () => {
  await g.deselect(); // with a unit selected the Tech Tree button is hidden
  await g.button('Tech Tree');
  await g.audit('02-techtree');
  await g.page.getByRole('button', { name: /Fire Hearths/ }).first().tap(); await g.wait(500);
  await g.button('Start Research');
  await g.button(/Close/);
  const p = await g.player();
  check('a technology card and Start Research begin research', p.research === 'fire_hearths' || p.techs.includes('fire_hearths'), String(p.research));
};

// Taming, the way the lead asked: a real touch tap, the menu stays, Tame, the animal becomes ours.
stages.tame = async () => {
  await g.grant(['fire_hearths']);
  await g.selectVillager();
  const dog = await g.state(() => {
    const s = window.__game.state, u = s.civUnits.find((u) => u.id === window.__app.rtsController.selectedUnitIds[0]);
    const a = s.civGame.find((a) => a.species === 'dog' && a.hp > 0 && a.ownerFactionId == null) || s.civGame.find((a) => a.species === 'wolf' && a.hp > 0 && a.ownerFactionId == null);
    a.x = a.homeX = a.targetX = u.x + 3; a.y = a.homeY = a.targetY = u.y - 1; a.vx = a.vy = 0;
    return { id: a.id, x: a.x, y: a.y };
  });
  note('fixture: a wild animal is moved next to the villager');
  const point = await g.tap(dog.x, dog.y, -10);
  await g.wait(900);
  const menu = g.page.locator('.shud-tame-menu');
  const open = await menu.isVisible();
  check('the Tame menu stays open after the tap', open);
  await g.shot('03-tame-menu');
  if (!open) return;
  const box = await menu.boundingBox(), vp = g.page.viewportSize();
  check('the menu is beside the finger, not under it', !(point.x > box.x && point.x < box.x + box.width && point.y > box.y && point.y < box.y + box.height), JSON.stringify({ point, box }));
  check('the menu is inside the screen', box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width && box.y + box.height <= vp.height);
  await menu.getByRole('button', { name: /^Tame/ }).tap();
  await g.wait(500);
  const sent = await g.state(() => window.__game.state.civUnits.some((u) => u.factionId === 1 && u.action === 'tame'));
  check('Tame sends the villager', sent);
  let owned = false;
  for (let i = 0; i < 30 && !owned; i++) {
    await g.speed(4); await g.wait(2000);
    owned = await g.state((id) => window.__game.state.civGame.find((a) => a.id === id)?.ownerFactionId === 1, dog.id);
  }
  check('the animal becomes owned', owned, JSON.stringify(await g.state((id) => { const s = window.__game.state, a = s.civGame.find((x) => x.id === id); return { livestock: s.civFactions[0].livestock, animal: a && [a.hp, a.ownerFactionId ?? null, a.tameProgress ?? null, Math.round(a.x), Math.round(a.y)], tamers: s.civUnits.filter((u) => u.factionId === 1 && u.tameAnimalId === id).map((u) => [u.action, Math.round(u.x), Math.round(u.y), u.hp]) }; }, dog.id)));
};

stages.pen = async () => {
  await g.grant(['fire_hearths', 'domestication_and_plow']);
  note('fixture: domestication_and_plow and materials granted');
  await g.selectVillager();
  const [, spot] = await g.freeSpots(2, 2, 3);
  const pen = await g.build('Animal Pen', 'animal_pen', spot);
  check('an animal pen can be placed from the palette', Boolean(pen));
  if (!pen) return;
  for (let i = 0; i < 40; i++) { await g.speed(4); await g.wait(1500); if ((await g.player()).buildings.find((b) => b.id === pen.id).done) break; }
  await g.speed(0); await g.button('Deselect').catch(() => {});
  await g.tap(pen.x + 0.5, pen.y + 0.5, -10);
  await g.audit('04-pen');
  const before = (await g.player()).livestock.dog || 0;
  const breed = g.page.getByRole('button', { name: /Dog/ }).first();
  const has = await breed.count() > 0;
  check('the pen offers breeding', has);
  if (!has) return;
  await breed.tap();
  let after = before;
  for (let i = 0; i < 40 && after <= before; i++) { await g.speed(4); await g.wait(2000); after = (await g.player()).livestock.dog || 0; }
  check('breeding adds an animal', after > before, before + ' -> ' + after);
};

stages.army = async () => {
  await g.grant(['fire_hearths', 'domestication_and_plow', 'flint_tools', 'tribal_spears', 'stone_axes']);
  await g.selectVillager();
  const spots = await g.freeSpots(3, 2, 6);
  const barracks = await g.build('Barracks', 'barracks', spots[2] || spots[0]);
  check('a barracks can be placed', Boolean(barracks));
  if (!barracks) return;
  for (let i = 0; i < 60; i++) { await g.speed(4); await g.wait(1500); if ((await g.player()).buildings.find((b) => b.id === barracks.id).done) break; }
  await g.speed(0); await g.button('Deselect').catch(() => {});
  await g.tap(barracks.x + 1, barracks.y + 0.5, -16);
  await g.audit('05-barracks');
  const count = (p) => p.units.filter((u) => u.type !== 'villager').length;
  const before = count(await g.player());
  const train = g.page.getByRole('button', { name: /Clubman/ }).first();
  check('the barracks offers a clubman', await train.count() > 0);
  await train.tap().catch(() => {});
  let now = before;
  for (let i = 0; i < 30 && now <= before; i++) { await g.speed(4); await g.wait(2000); now = count(await g.player()); }
  check('a soldier is trained', now > before);
  await g.speed(4); await g.wait(8000);
  const armed = await g.state(() => window.__game.state.civUnits.filter((u) => u.factionId === 1 && u.typeId === 'clubman').map((u) => u.equipment?.weapon || null));
  note('clubman weapons: ' + JSON.stringify(armed));
  // Equipping by hand: what the soldier's card and the workshop offer.
  await g.daylight(); await g.speed(0); await g.deselect();
  const soldier = (await g.player()).units.find((u) => u.type === 'clubman' && u.inside == null);
  check('the trained soldier is on the map', Boolean(soldier));
  if (!soldier) return;
  await g.tap(soldier.x, soldier.y, -18);
  await g.shot('05-soldier');
  const controls = () => g.state(() => [...document.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(); return r.height && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button') === b; }).map((b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ')));
  note('soldier selected, controls: ' + (await controls()).join(' | '));
  const gear = () => g.state((id) => JSON.stringify(window.__game.state.civUnits.find((u) => u.id === id)?.equipment), soldier.id);
  const was = await gear();
  const equip = g.page.getByRole('button', { name: /Equip|Gear|Armory|Weapon|Arm /i }).first();
  if (await equip.count()) {
    await equip.tap().catch(() => {}); await g.wait(600);
    await g.shot('05-equip');
    const said = (await g.text()).match(/(Sending \d+ units? to Armory[^|]*|No compatible gear[^|]*)/)?.[0];
    check('Equip answers the player', Boolean(said), said || 'no message');
  }
  note('equipment before ' + was + ' after ' + await gear());
};

stages.farm = async () => {
  await g.grant(['domestication_and_plow']);
  await g.selectVillager();
  const [, , spot] = await g.freeSpots(3, 3, 6);
  await g.button('Farm');
  await g.tap(spot[0] + 1, spot[1] + 1);
  await g.speed(4); await g.wait(6000);
  const acts = await g.state(() => window.__game.state.civUnits.filter((u) => u.factionId === 1).map((u) => u.action));
  const farmed = await g.state(([x, y]) => { const s = window.__game.state; return s.map.tiles[(y + 1) * s.map.width + x + 1]; }, spot);
  check('the Farm order starts farming', acts.some((a) => /farm|till|plant|harvest|sow/.test(a)) || /farm|field|crop/.test(JSON.stringify(farmed)), [...new Set(acts)].join() + ' ' + JSON.stringify(farmed).slice(0, 120));
  await g.shot('06-farm');
};

stages.walls = async () => {
  await g.grant(['domestication_and_plow', 'flint_tools', 'tribal_spears']);
  // The wall tool: choose it, drag a line with a finger, press Build.
  await g.selectVillager();
  const [spot] = await g.freeSpots(2, 6, 1);
  const count = async () => (await g.player()).buildings.filter((b) => b.type === 'palisade_wall').length;
  const before = await count();
  const tile = g.page.locator('button.shud-build:visible', { hasText: 'Palisade Wall' }).first();
  check('the villager strip offers the palisade wall', await tile.count() > 0);
  await tile.tap(); await g.wait(400);
  const from = await g.at(spot[0], spot[1]), to = await g.at(spot[0], spot[1] + 4);
  const cdp = await g.context.newCDPSession(g.page);
  const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y }] : [] });
  await touch('touchStart', from);
  for (let i = 1; i <= 8; i++) await touch('touchMove', { x: from.x + (to.x - from.x) * i / 8, y: from.y + (to.y - from.y) * i / 8 });
  await touch('touchEnd');
  await g.wait(600); await g.shot('07-wall-plan');
  const go = g.page.getByRole('button', { name: /^Build/ }).filter({ hasNotText: 'Buildings' }).first();
  check('the drawn wall offers Build', await go.count() > 0);
  await go.tap({ timeout: 4000 }).catch(() => {});
  await g.wait(700);
  check('a wall line can be placed by finger', await count() > before, before + ' -> ' + await count());
  await g.selectVillager();
  const gate = await g.build('Palisade Gate', 'palisade_gate', [spot[0], spot[1] + 2]);
  check('a gate can be placed', Boolean(gate));
  await g.speed(4); await g.wait(6000);
  await g.shot('07-wall');
};

stages.attack = async () => {
  await g.daylight(); await g.speed(0); await g.button('Deselect').catch(() => {});
  const ids = await g.state(async () => {
    const units = await import('/js/simulation/civ/units/civUnits.js'), s = window.__game.state;
    const own = s.civUnits.find((u) => u.factionId === 1 && u.typeId === 'clubman') || units.spawnCivUnit(s, { typeId: 'clubman', factionId: 1, x: s.civUnits[0].x + 3, y: s.civUnits[0].y });
    const enemy = units.spawnCivUnit(s, { typeId: 'clubman', factionId: 2, x: own.x + 3, y: own.y - 1 });
    return { own: own.id, enemy: enemy.id };
  });
  note('fixture: an enemy clubman is placed near the soldier');
  const pos = (id) => g.state((id) => { const u = window.__game.state.civUnits.find((u) => u.id === id); return u && { x: u.x, y: u.y, hp: u.hp, action: u.action }; }, id);
  let p = await pos(ids.own); await g.tap(p.x, p.y, -18);
  p = await pos(ids.enemy); await g.tap(p.x, p.y, -18);
  await g.speed(1); await g.wait(5000);
  const e = await pos(ids.enemy);
  check('tapping an enemy with a soldier selected attacks it', !e || e.hp < p.hp || (await pos(ids.own))?.action === 'attack', JSON.stringify(e));
  await g.shot('08-attack');
};

stages.save = async () => {
  await g.speed(0); await g.wait(500);
  await g.page.getByText('☰').tap(); await g.wait(600);
  await g.audit('09-menu');
  const canSave = await g.page.getByRole('button', { name: /^Save/ }).count();
  check('the menu has a Save button', canSave > 0);
  if (!canSave) return;
  await g.page.getByRole('button', { name: 'Save Game' }).tap(); await g.wait(700);
  await g.page.getByRole('button', { name: 'Slot 1' }).tap();
  await g.page.getByRole('button', { name: /Replace|Overwrite|Yes/ }).tap({ timeout: 1500 }).catch(() => {});
  const said = await g.page.getByText('Saved to slot 1').first().waitFor({ timeout: 5000 }).then(() => true, () => false);
  check('saving is confirmed', said);
  await g.wait(500);
  await g.page.getByRole('button', { name: 'Load Game' }).tap(); await g.wait(700);
  const list = await g.text();
  await g.audit('10-load');
  check('the save list shows game year and age', /(BCE|CE) · [A-Z][a-z]+[^·|]*Age · saved/.test(list), list.slice(list.indexOf('Slot 1'), list.indexOf('Slot 1') + 90));
  await g.page.locator('.win-close:visible').first().tap(); await g.wait(300);
  await g.page.getByRole('button', { name: 'Resume', exact: true }).tap(); await g.wait(500);
};

stages.panels = async () => {
  await g.button('Deselect').catch(() => {});
  await g.audit('11-hud');
  for (const name of ['Capital', 'Objectives', 'Buildings', 'Guide', 'Commands']) {
    await g.button(name);
    await g.audit('12-' + name.toLowerCase());
    // Closed the way a finger can: the window's ×, else a tap beside it (a tablet has no Escape key).
    const open = () => g.state(() => [...document.querySelectorAll('.win, .cmdp-backdrop, [class*=palette], [class*=modal]')].filter((e) => e.getBoundingClientRect().height > 100 && getComputedStyle(e).visibility !== 'hidden').length);
    const close = g.page.locator('.win-close:visible, button:visible:text-matches("^(✕|×)( Close)?$")').first();
    if (await close.count()) await close.tap({ timeout: 3000 }).catch(() => check(name + ' can be closed by touch', false, 'close button covered'));
    else if (await open()) await g.page.touchscreen.tap(30, 300);
    await g.wait(400);
    check(name + ' is closed again by touch', !await open());
    await g.wait(400);
  }
};

for (const name of ['newGame', 'gather', 'build', 'research', 'tame', 'pen', 'army', 'farm', 'walls', 'attack', 'save', 'panels']) await run(name, stages[name]);
await g.context.close();

// The building list behind "Buildings" at three screen sizes, with real taps and a real touch swipe.
await run('catalogue', async () => {
  for (const [w, h] of [[1180, 820], [820, 1180], [390, 844]]) {
    const p = await open(w, h), label = w + 'x' + h;
    await p.grant(['fire_hearths', 'domestication_and_plow', 'flint_tools', 'tribal_spears', 'stone_axes', 'woven_baskets', 'pottery_kilns', 'bronze_metallurgy', 'writing_and_records', 'world_wonders_monuments'], 9000);
    await p.state(() => { const s = window.__game.state, f = s.civFactions[0]; f.eraIndex = 1; f.eraId = 'bronze_age'; if (s.history10k) s.history10k.historicalYear = -3000; });
    note('fixture: ' + label + ' Bronze Age, technologies and materials granted');
    const isOpen = () => p.state(() => document.body.classList.contains('shud-catalog'));
    const toggle = async () => { await p.deselect(); await p.openMenuAction('Buildings'); await p.wait(300); };
    await toggle();
    check(label + ' Buildings opens the list', await p.page.locator('.civ-campaign-build-tab:visible').count() > 0);
    const tabs = p.page.locator('.civ-campaign-build-tab:visible'), seen = [];
    for (let i = 0; i < await tabs.count(); i++) {
      await tabs.nth(i).tap(); await p.wait(500);
      await p.audit('14-catalogue-' + w + '-tab' + i);
      seen.push(...await p.state(() => [...document.querySelectorAll('.civ-cmd-build button[data-building-id]')].filter((b) => b.getBoundingClientRect().height > 0).map((b) => ({ id: b.dataset.buildingId, picture: b.querySelector('img.shud-cat-pic')?.getAttribute('src') || null, locked: b.dataset.research || null, text: b.innerText.replace(/\s+/g, ' ') }))));
    }
    note(label + ' cards: ' + seen.map((c) => c.id + (c.locked ? '(' + c.text.match(/🔒 .*/)?.[0] + ')' : '')).join(', '));
    check(label + ' every card has a picture', seen.every((c) => c.picture), seen.filter((c) => !c.picture).map((c) => c.id).join());
    check(label + ' locked cards name the technology', seen.filter((c) => c.locked).every((c) => /🔒 \S/.test(c.text)));
    // A finger swipe scrolls a long list.
    let longest = 0;
    for (let i = 0, most = -1; i < await tabs.count(); i++) {
      await tabs.nth(i).tap(); await p.wait(250);
      const more = await p.state(() => { const l = document.querySelector('.civ-cmd-build'); return l.scrollHeight - l.clientHeight; });
      if (more > most) { most = more; longest = i; }
    }
    await tabs.nth(longest).tap(); await p.wait(400);
    const before = await p.state(() => { const l = document.querySelector('.civ-cmd-build'); l.scrollTop = 0; return { more: l.scrollHeight - l.clientHeight, box: l.getBoundingClientRect().toJSON() }; });
    if (before.more > 4) {
      const from = { x: before.box.x + before.box.width / 4, y: before.box.bottom - 30 };
      await p.swipe(from, { x: from.x, y: from.y - 180 });
      check(label + ' a swipe scrolls the list', await p.state(() => document.querySelector('.civ-cmd-build').scrollTop > 0));
    } else note(label + ': every tab fits without scrolling');
    await p.page.locator('.shud-cat-close').tap(); await p.wait(400);
    check(label + ' the list closes', !await isOpen());
    const spots = await p.freeSpots(4, 4, 6);
    for (const [name, id, spot] of [['Animal Pen', 'animal_pen', spots[0]], ['Barracks', 'barracks', spots[1]], ['Great Pyramids', 'wonder_pyramids', spots[2]]]) {
      await p.selectVillager();
      const had = (await p.player()).buildings.length;
      // With the builder still selected: the common tiles, else "All buildings" and the right tab.
      if (await p.isDock()) await p.openPanel('build');
      const tile = p.page.locator('button.shud-build:visible', { hasText: name }).first();
      if (await tile.count()) await tile.tap();
      else {
        await p.page.locator('button.shud-build-all:visible').tap(); await p.wait(600);
        check(label + ' ' + name + ' is in the list', await p.catalogue(name));
        check(label + ' choosing a card closes the list', !await isOpen());
      }
      await p.wait(300);
      await p.tap(spot[0], spot[1]);
      const confirm = p.page.getByRole('button', { name: 'Confirm' });
      const covered = await confirm.count() ? await confirm.first().evaluate((e) => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !(e === t || e.contains(t)); }) : null;
      check(label + ' ' + name + ': Confirm is shown and not covered', covered === false, String(covered));
      if (covered === null) { await p.shot('15-noconfirm-' + w + '-' + id); note('screen says: ' + (await p.text()).slice(-500) + ' | tool ' + await p.state(() => [window.__app.rtsController.pendingBuildTypeId, window.__app.rtsController.selectedUnitIds.length].join())); }
      if (covered === false) await confirm.first().tap();
      await p.wait(700);
      check(label + ' ' + name + ' is placed', (await p.player()).buildings.length > had);
    }
    await p.selectVillager();
    if (await p.isDock()) await p.openPanel('select');
    await p.page.getByRole('button', { name: /^Farm|Cultivate/ }).first().tap(); await p.wait(400);
    await p.tap(spots[3][0] + 1, spots[3][1] + 1); await p.speed(4); await p.wait(5000);
    check(label + ' a farm field is laid', await p.state(([x, y]) => window.__game.state.map.tiles.filter((t) => t.building?.farmland).length > 0, spots[3]));
    await p.context.close();
  }
});

// Safari reloads tabs by itself: play, reload the plain game address, Continue.
await run('resume', async () => {
  const p = await open(1180, 820, GAME); // the plain game address, in an empty browser
  check('without a save the game starts straight away', await p.page.locator('.resume-overlay').count() === 0);
  await p.page.getByText(/Steward/).first().tap();
  await p.speed(4); await p.wait(15000); await p.speed(0);
  const snapshot = () => p.state(() => { const s = window.__game.state, f = s.civFactions[0]; return JSON.stringify({ year: s.history10k.historicalYear, tick: s.tick, stock: Object.values(f.stockpile).map(Math.round), units: s.civUnits.length, buildings: s.civBuildings.length }); });
  // no month may have ended: going to the background has to save by itself
  await p.state(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); const t = performance.now(); document.dispatchEvent(new Event('visibilitychange')); window.__hideMs = performance.now() - t; Object.defineProperty(document, 'hidden', { value: false, configurable: true }); });
  const before = await snapshot();
  note('saving when the page is hidden took ' + (await p.state(() => window.__hideMs)).toFixed(0) + ' ms');
  const reload = async () => {
    await p.page.reload();
    await p.page.locator('.resume-overlay').waitFor({ timeout: 120000 });
  };
  await reload();
  await p.shot('50-resume');
  await p.audit('50-resume');
  const offer = await p.page.locator('.resume-box').innerText();
  check('the choice names year, age and time of save', /Continue[\s\S]*(BCE|CE) · .*Age · saved/.test(offer), offer.replace(/\n/g, ' | '));
  await p.page.locator('.resume-continue').tap();
  await p.page.waitForFunction(() => window.__game?.state.civUnits?.length && window.__app?.rtsController, null, { timeout: 120000 });
  await p.speed(0);
  const after = JSON.parse(await snapshot()), was = JSON.parse(before);
  check('Continue brings back year, stocks and units', after.year === was.year && Math.abs(after.units - was.units) <= 1 && // a birth can fall into the ticks before the pause
     after.buildings === was.buildings && after.stock.every((v, i) => Math.abs(v - was.stock[i]) <= 5), before + ' / ' + JSON.stringify(after));
  await p.page.goto(GAME.replace('rivals=2', 'rivals=1') + '&seed=5');
  await p.page.locator('.resume-overlay').waitFor({ timeout: 120000 });
  const other = await p.page.locator('.resume-box').innerText();
  check('other settings in the address are named', /seed 5/.test(other) && /1 rival /.test(other), other.replace(/\n/g, ' | '));
  // A damaged save: a clear message, and nothing written before the choice.
  await p.state(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('tt.save.') && !k.endsWith(':meta')) localStorage.setItem(k, 'Z1:not a save'); window.__untouched = true; });
  await p.page.addInitScript(() => { window.addEventListener('beforeunload', () => {}); });
  await reload();
  const broken = await p.page.locator('.resume-box').innerText();
  check('a damaged save leads to New game with a message', /cannot be opened/.test(broken) && await p.page.locator('.resume-continue').count() === 0, broken.replace(/\n/g, ' | '));
  check('the damaged save is not overwritten before the choice', await p.state(() => localStorage.getItem('tt.save.autosave') === 'Z1:not a save'));
  await p.page.locator('.resume-new').tap();
  await p.page.waitForFunction(() => window.__game?.state.civUnits?.length, null, { timeout: 120000 });
  check('New game starts, and a copy of the old data is kept', await p.state(() => localStorage.getItem('tt.save.broken') === 'Z1:not a save'));
  await p.context.close();
});

// The small controls around the map: 44 px for a finger, nothing on top of them, at three screen sizes.
await run('touch', async () => {
  for (const [w, h] of [[1180, 820], [820, 1180], [390, 844]]) {
    const p = await open(w, h);
    const probe = (sel) => {
      const targets = [...document.querySelectorAll(sel)].filter((e) => { const b = e.getBoundingClientRect(), cs = getComputedStyle(e); return b.width > 0 && b.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; });
      const name = (e) => (e.getAttribute('aria-label') || e.innerText || e.title).trim().replace(/\s+/g, ' ').slice(0, 18);
      const small = targets.filter((e) => { const b = e.getBoundingClientRect(); return b.width < 43.5 || b.height < 43.5; }).map(name);
      const covered = targets.filter((e) => { const b = e.getBoundingClientRect(); return [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]].some(([fx, fy]) => { const t = document.elementFromPoint(b.x + b.width * fx, b.y + b.height * fy); return !t || !(e === t || e.contains(t)); }); }).map(name);
      const controls = document.querySelector('.shud-controls')?.getBoundingClientRect();
      const under = controls?.width ? [...document.querySelectorAll('.shud-topbar .shud-pill, .shud-clock')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.right > controls.left + 1 && b.left < controls.right - 1; }).map((e) => e.innerText.replace(/\s+/g, ' ')) : [];
      return { count: targets.length, small, covered, under };
    };
    const mobile = await p.isMobile();
    const r = await p.state(probe, mobile ? '.shud-controls button, .shud-cmd-pill, .shud-nav button, .shud-hide' : '.shud-controls button, .shud-lens, .shud-cmd-pill');
    await p.shot('60-touch-' + w);
    check(w + 'x' + h + ' small controls are 44 px and free', r.count > 0 && !r.small.length && !r.covered.length && !r.under.length, JSON.stringify(r));
    await p.context.close();
  }
});

await run('portrait', async () => {
  for (const [w, h] of [[820, 1180], [390, 844]]) {
    const p = await open(w, h);
    await p.audit('20-hud-' + w);
    await p.selectVillager();
    if (await p.isMobile()) check(w + 'x' + h + ' villager selection opens select tray', await p.panel() === 'select', String(await p.panel()));
    await p.audit('21-villager-' + w);
    await p.deselect();
    if (await p.isDock()) await p.openPanel('town'); await p.button('Tech Tree'); await p.audit('22-tech-' + w); await p.button(/Close/);
    await p.page.getByText('☰').tap(); await p.wait(600); await p.audit('23-menu-' + w);
    await p.context.close();
  }
});

// Dockless bottom-up building UI: flush at bottom, sub-tabs locked below compact Leaf tiles.
await run('mobile-building', async () => {
  const p = await open(412, 814, URL_, true);
  try {
    await p.speed(0);
    await p.state(() => {
      const cc = window.__game.state.civBuildings.find((b) => b.factionId === 1 && b.typeId === 'civic_center');
      window.__app.rtsController.selectBuilding(cc.id);
    });
    const villager = p.page.locator('.bp-product[data-unit-id=villager]');
    await villager.waitFor();
    for (const [width, height, limit] of [[412, 814, 185], [320, 615, 185], [844, 390, 140]]) {
      await p.page.setViewportSize({ width, height });
      await p.wait(250);
      const layout = await p.state((vpH) => {
        const tray = document.querySelector('.shud-tray'), tr = tray.getBoundingClientRect();
        const header = tray.querySelector('.bp-header'), branch = header.getBoundingClientRect();
        const leaf = [...tray.querySelectorAll('.bp-page')].find((e) => !e.hidden && e.offsetWidth).getBoundingClientRect();
        const buttons = [...tray.querySelectorAll('.bp-deck button')].filter((b) => b.offsetWidth);
        return { height: tray.offsetHeight, overflow: header.scrollWidth - header.clientWidth,
          bottomUp: Math.abs(tr.bottom - vpH) <= 2 && branch.y >= leaf.bottom - 2,
          tappable: buttons.length > 0 && buttons.every((b) => b.offsetWidth >= 44 && b.offsetHeight >= 44) };
      }, height);
      check(width + ' dockless bottom-up building and reachable commands', layout.height <= limit && layout.overflow <= 1 && layout.bottomUp && layout.tappable, JSON.stringify(layout));
    }
    await p.page.setViewportSize({ width: 412, height: 814 });
    await p.wait(200);
    const tabMetrics = [];
    for (const name of ['Train', 'Craft', 'Stores']) {
      await p.page.locator('.bp-tab[aria-label=' + name + ']').tap();
      await p.wait(150);
      tabMetrics.push(await p.state(() => {
        const tray = document.querySelector('.shud-tray').getBoundingClientRect();
        const h = document.querySelector('.bp-header').getBoundingClientRect();
        const xs = [...document.querySelectorAll('.bp-header button')].filter((b) => b.offsetWidth).map((b) => Math.round(b.getBoundingClientRect().x));
        const leaf = [...document.querySelectorAll('.bp-page')].find((e) => !e.hidden && e.offsetWidth).getBoundingClientRect();
        const v = document.querySelector('.bp-product[data-unit-id=villager]')?.getBoundingClientRect();
        const locked = document.querySelectorAll('.bp-page:not([hidden]) .bp-product.bp-is-locked').length;
        return { trayH: Math.round(tray.height), leafH: Math.round(leaf.height), bottom: Math.round(h.bottom), leafAbove: h.y >= leaf.bottom - 2, xs: xs.join(','), vW: v ? Math.round(v.width) : 0, locked };
      }));
    }
    check('switching Train/Craft/Stores keeps all 3 layers identical height with compact Villager + locked tiles',
      tabMetrics.every((m) => m.leafAbove && Math.abs(m.bottom - tabMetrics[0].bottom) <= 2 && m.trayH === tabMetrics[0].trayH && m.leafH === tabMetrics[0].leafH && m.xs === tabMetrics[0].xs) &&
      tabMetrics[0].vW > 0 && tabMetrics[0].vW <= 96 && tabMetrics[0].locked >= 5 && tabMetrics[1].locked >= 7,
      JSON.stringify(tabMetrics));
    await p.page.locator('.bp-tab[aria-label=Train]').tap();
    await villager.tap();
    const cancel = p.page.locator('.bp-queue-cancel');
    await cancel.waitFor();
    check('training shows progress and a cancel control', await p.page.locator('.bp-work').isVisible() && (await cancel.boundingBox()).height >= 44);
    await cancel.tap();
    await cancel.waitFor({ state: 'hidden' });
    await p.page.locator('.bp-tab[aria-label=Craft]').tap();
    check('switching tabs shows recipes', !await villager.isVisible() && await p.page.locator('.bp-product[data-craft-id]').first().isVisible());
    await p.page.locator('.bp-tab[aria-label=Train]').tap();
    await p.page.locator('.bp-command[data-act=deselect]').tap();
    await p.wait(200);
    check('deselecting building clears bottom tray completely', !await villager.isVisible() && await p.hudHidden());
  } finally { await p.context.close(); }
});

// The browser can restore the same live page rather than loading a new game.
await run('mobile-restore', async () => {
  const p = await open(412, 814, URL_.replace('simworker=0', 'simworker=1'), true);
  try {
    await p.state(() => {
      const nodes = window.__game.state.civResources;
      window.__app.rtsController.selectResource((nodes.find((n) => n.type === 'iron') || nodes[0]).id);
    });
    await p.page.locator('.shud-order-btn[data-act=send]').waitFor();
    const tray = await p.page.locator('.shud-tray').boundingBox();
    check('resource details fit in a compact tray', tray.height <= 115, tray.height);
    await p.openMenuAction('Buildings');
    await p.page.locator('.civ-campaign-build-tab[data-campaign-build-tab=shelters]').tap();
    await p.page.locator('.civ-cmd-build .shud-cat-pic:visible').first().waitFor();
    const catalogue = await p.page.locator('.civ-rts-cmdbar').boundingBox();
    check('Shelters uses one row of short building cards', catalogue.height <= 140, catalogue.height);
    const before = await p.state(() => {
      const tick = window.__game.state.tick;
      window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      return tick;
    });
    await p.page.waitForFunction((tick) => window.__renderer.gpuUsable && window.__renderer._lastTick > tick + 10, before);
    check('the world keeps rendering after returning to the catalogue', await p.page.locator('.shud-cat-close').isVisible());
  } finally { await p.context.close(); }
});

await run('mobile', async () => {
  const p = await open(390, 844, URL_, true);
  const space = () => p.state(() => {
    const vis = (e) => { const r = e?.getBoundingClientRect(), cs = e && getComputedStyle(e); return Boolean(r?.width && r?.height && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0); };
    const top = document.querySelector('.shud-topbar'), t = vis(top) ? Math.max(0, top.getBoundingClientRect().bottom) : 0;
    const bots = [...document.querySelectorAll('.shud-tray')].filter(vis), b = bots.length ? Math.min(innerHeight, ...bots.map((e) => e.getBoundingClientRect().top)) : innerHeight;
    return { t: Math.round(t), b: Math.round(b), freeH: Math.max(0, Math.round(b - t)), ratio: +((Math.max(0, b - t)) / innerHeight).toFixed(2) };
  });
  const sized = async (label, sel) => {
    const r = await p.state((s) => { const es = [...document.querySelectorAll(s)].filter((e) => { const b = e.getBoundingClientRect(), cs = getComputedStyle(e); return b.width && b.height && cs.display !== 'none' && cs.visibility !== 'hidden'; }); return { n: es.length, bad: es.filter((e) => { const b = e.getBoundingClientRect(); return b.width < 43.5 || b.height < 43.5; }).map((e) => (e.innerText || e.className).trim().slice(0, 16) + ':' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height)) }; }, sel);
    check(label, r.n > 0 && !r.bad.length, JSON.stringify(r));
  };
  check('mobile HUD enabled with zero bottom root dock when idle', await p.isMobile() && await p.panel() === '' && await p.hudHidden());
  const idleSpace = await space();
  check('390x844 keeps >90% map space when idle', idleSpace.ratio >= 0.9, JSON.stringify(idleSpace));
  await sized('390x844 top controls >= 44px', '.shud-controls button');
  await p.audit('70-mobile-start');
  check('no minimap cluttering phone', await p.page.locator('#minimap:visible').count() === 0);
  const vid = await p.selectVillager();
  check('selecting villager auto-opens select tray', vid != null && await p.panel() === 'select', JSON.stringify({ vid, panel: await p.panel() }));
  await sized('order buttons >= 44px', '.shud-order-btn');
  await p.audit('73-mobile-select');
  await p.openPanel('build');
  check('Villager Build button expands build strip upward', await p.page.locator('button.shud-build:visible').count() > 0);
  await p.page.keyboard.press('Escape');
  check('first Escape closes build drawer and keeps villager selected', await p.panel() === 'select' && (await p.selected()).includes(vid) && await p.state(() => document.querySelector('.shud-tray').dataset.build === ''));
  await p.openPanel('build');
  await p.page.locator('button.shud-build:not(.shud-build-all):visible:not(:disabled)').first().tap(); await p.wait(400);
  check('arming placement closes selection tray', await p.panel() === '');
  const [spot] = await p.freeSpots(2, 2, 1);
  if (spot) {
    await p.tap(spot[0], spot[1]);
    check('placement Confirm/Cancel visible', await p.page.getByRole('button', { name: 'Confirm' }).first().isVisible() && await p.page.getByRole('button', { name: 'Cancel' }).first().isVisible());
    await p.shot('74-mobile-place');
    await p.page.getByRole('button', { name: 'Cancel' }).first().tap(); await p.wait(350);
    check('Cancel returns to selected villager tray', await p.panel() === 'select');
  }
  await p.page.setViewportSize({ width: 844, height: 390 }); await p.wait(500);
  check('844x390 landscape stays mobile', await p.isMobile() && (await space()).freeH >= 150, JSON.stringify(await space()));
  await p.audit('75-mobile-landscape');
  await p.openPanel('build');
  const box = await p.state(() => document.querySelector('.shud-tray')?.getBoundingClientRect().toJSON());
  check('844x390 tray fits viewport', Boolean(box && box.top >= -1 && box.bottom <= 391), JSON.stringify(box));
  await p.page.locator('.shud-order-btn[data-act=deselect]').tap(); await p.wait(250);
  check('Deselect clears bottom tray completely', await p.hudHidden());
  await p.page.setViewportSize({ width: 1180, height: 820 }); await p.wait(500);
  check('1180x820 desktop clears .is-mobile', !await p.isMobile());
  await p.context.close();
});

/** Every native machine next to a soldier, then the death of all of them: fall and wreck. */
async function machines(p) {
  await p.speed(0);
  const set = await p.state(async () => {
    const [units, art, air] = await Promise.all([import('/js/simulation/civ/units/civUnits.js'), import('/js/renderer/civ/pixelPeople.js'), import('/js/renderer/civ/airAndWater.js')]);
    const s = window.__game.state, r = window.__renderer;
    s.civUnits.length = 0;
    const cc = s.civBuildings.find((b) => b.factionId === 1 && b.typeId === 'civic_center');
    const made = ['rifleman', ...art.MACHINES_READY].map((typeId, i) => {
      const x = cc.x + 1 + (i % 5) * 2 + Math.floor(i / 5) * 2.5, y = cc.y + 11 - (i % 5) * 2 + Math.floor(i / 5) * 2.5;
      const u = units.spawnCivUnit(s, { typeId, factionId: 1, x, y });
      u.x = x; u.y = y; u.hp = u.maxHp * 0.6; u.dir = 3;
      return { id: u.id, typeId, native: Boolean(art.personKindFor(typeId, u.id, 7)), bar: art.personHeadHeight(typeId, u.id, 7) / art.UNIT_PIXEL_UNITS + 8, fly: air.flightLift(typeId) };
    });
    const mid = r.tileCenterScreen(cc.x + 7, cc.y + 8); r.camera.zoom = 2; r.camera.x = mid.x; r.camera.y = mid.y;
    return made;
  });
  check('every ready machine is drawn with native art at age 7', set.every((m) => m.native), set.filter((m) => !m.native).map((m) => m.typeId).join());
  await p.wait(3000); await p.shot('31-machines');
  note('health bar height in art px above the feet (flyers: above the lifted base): ' + set.map((m) => m.typeId + ' ' + m.bar.toFixed(0)).join(', '));
  await p.state((list) => { for (const u of window.__game.state.civUnits) if (list.includes(u.id)) { u.hp = 0; u.action = 'dead'; u.deadTicks = 0; } }, set.map((m) => m.id));
  for (const [i, ms] of [[1, 120], [2, 250], [3, 900]]) { await p.wait(ms); await p.shot('32-machines-fall-' + i); }
}

// Later ages with rivals: fixture as in tools/sim/headless-match.mjs --start-age, then real play at 4x.
await run('ages', async () => {
  for (let age = 0; age <= 7; age++) {
    const p = await open();
    await p.speed(0);
    await p.state(async (age) => {
      const [{ CIV_ERAS }, { campaignTechs }, units, { CIV_UNIT_TYPES }] = await Promise.all([import('/js/config/civ/civRtsEras.js'), import('/js/config/civ/campaignResearch.js'), import('/js/simulation/civ/units/civUnits.js'), import('/js/config/civ/civUnits.js')]);
      const s = window.__game.state, list = campaignTechs;
      const index = (id) => CIV_ERAS.findIndex((e) => e.id === id);
      for (const f of s.civFactions) {
        f.eraIndex = age; f.eraId = CIV_ERAS[age].id;
        f.unlockedTechs = list.filter((t) => index(t.eraId) < age).map((t) => t.id);
        for (const k of ['wood', 'food', 'stone', 'gold', 'iron', 'oil', 'science', 'compute']) f.stockpile[k] = 3000 + age * 500;
        const cc = s.civBuildings.find((b) => b.factionId === f.id && b.typeId === 'civic_center');
        const types = CIV_UNIT_TYPES.filter((d) => d.eraMin <= age && d.domain !== 'naval' && d.role !== 'civilian').slice(-9);
        types.forEach((d, i) => units.spawnCivUnit(s, { typeId: d.id, factionId: f.id, x: cc.x + 4 + (i % 3) * 1.5, y: cc.y + 4 + Math.floor(i / 3) * 1.5 }));
      }
      if (s.history10k) s.history10k.historicalYear = [-8000, -3000, -500, 500, 1500, 1800, 1945, 2030][age];
    }, age);
    await p.speed(4);
    const sample = () => p.state(() => ({ tick: window.__game.state.tick, units: window.__game.state.civUnits.filter((u) => u.action !== 'dead').map((u) => [u.id, u.factionId, u.typeId, u.action, u.x, u.y, u.hp]), fps: window.__loopStats.fps, sim: window.__loopStats.simMsAvg, frame: window.__loopStats.frameMsAvg, heap: Math.round(performance.memory.usedJSHeapSize / 1e6) }));
    await p.wait(15000);
    const a = await sample();
    await p.wait(12000);
    const b = await sample();
    const later = new Map(b.units.map((u) => [u[0], u]));
    const stuck = a.units.filter((u) => { const v = later.get(u[0]); return v && /walk|haul|move/.test(u[3]) && v[3] === u[3] && Math.hypot(v[4] - u[4], v[5] - u[5]) < 0.05; });
    await p.shot('30-age' + age);
    const ticks = b.tick - a.tick;
    note('age ' + age + ': units ' + b.units.length + ', ' + (ticks / 12).toFixed(0) + ' ticks/s at 4x, fps ' + b.fps + ', frame ' + b.frame + ' ms, sim ' + (b.sim * b.fps / Math.max(1, ticks / 12)).toFixed(2) + ' ms/tick, heap ' + b.heap + ' MB, walking but not moving: ' + (stuck.map((u) => u[2] + '#' + u[0] + ' f' + u[1]).join(', ') || 'none'));
    if (age === 7) await machines(p);
    await p.context.close();
  }
});

// Ten minutes of play for memory and frame time.
await run('soak', async () => {
  const p = await open();
  await p.page.getByText(/Steward/).first().tap();
  await p.speed(4);
  for (let minute = 0; minute <= 10; minute++) {
    const s = await p.state(() => ({ tick: window.__game.state.tick, units: window.__game.state.civUnits.length, fps: window.__loopStats.fps, sim: window.__loopStats.simMsAvg, frame: window.__loopStats.frameMsAvg, era: window.__game.state.civFactions.map((f) => f.eraIndex).join(''), heap: Math.round(performance.memory.usedJSHeapSize / 1e6), slots: window.__renderer._worldGpu?.atlas.spriteCount, pages: window.__renderer._worldGpu?.atlas.pageCount }));
    note('minute ' + minute + ': ' + JSON.stringify(s));
    if (minute < 10) await p.wait(60000);
  }
  await p.context.close();
});

await browser.close();
note('--- console errors, warnings and failed requests (' + errors.length + ')');
for (const e of [...new Set(errors)].slice(0, 40)) note(e);
note(failed + ' checks failed');
writeFileSync(join(out, 'report' + (only ? '-' + only.join('-') : '') + '.txt'), report.join('\n') + '\n');
process.exitCode = failed || errors.length ? 1 : 0;
