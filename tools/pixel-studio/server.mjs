// Pixel Studio: a separate dev tool for hand-correcting game pixel art.
// Run: bun tools/pixel-studio/server.mjs   (LAN link printed on start; needs the ?t= token)
// Edits go to js/renderer/civ/pixelOverrides.json (read by pixelRows/paletteFor in the game).
// Every save/revert appends one line to tools/pixel-studio/changes.jsonl (the change history).
import { readFile, writeFile, appendFile, mkdir, cp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { generatedRows, basePaletteFor, sharedColours } from '../../js/renderer/civ/pixelSprites.js';
import { catalogue } from './catalogue.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const HERE = ROOT + 'tools/pixel-studio/';
const OVERRIDES = ROOT + 'js/renderer/civ/pixelOverrides.json';
const CHANGES = HERE + 'changes.jsonl';
const TOKEN_FILE = HERE + '.token';
const PORT = Number(process.env.PIXEL_STUDIO_PORT || 8472);
const PREVIEW_DIR = process.env.PIXEL_STUDIO_PREVIEW || ROOT + 'tasks/2026-12-25-living-world/artifacts/preview-site';
const TOKEN = existsSync(TOKEN_FILE) ? (await readFile(TOKEN_FILE, 'utf8')).trim() : randomBytes(12).toString('hex');
await writeFile(TOKEN_FILE, TOKEN + '\n');

/* ---- asset catalogue: every sprite key the game can draw, grouped for browsing (catalogue.mjs) ---- */
const GROUPS = catalogue();
const ALL_KEYS = new Set([...GROUPS.values()].flat());

/* ---- overrides file and change history ---- */
const load = async () => JSON.parse(await readFile(OVERRIDES, 'utf8'));
async function saveOverrides(data) {
  const sorted = Object.fromEntries(Object.keys(data).sort().map((k) => [k, data[k]]));
  await writeFile(OVERRIDES, JSON.stringify(sorted, null, 1) + '\n');
}
async function history(key) {
  if (!existsSync(CHANGES)) return [];
  const lines = (await readFile(CHANGES, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return key ? lines.filter((e) => e.key === key) : lines;
}
const EMPTY = '.';
function diffRows(a, b) {
  const out = [];
  for (let y = 0; y < Math.max(a.length, b.length); y++) {
    const ra = a[y] || '', rb = b[y] || '';
    for (let x = 0; x < Math.max(ra.length, rb.length); x++) {
      const ca = ra[x] || EMPTY, cb = rb[x] || EMPTY;
      if (ca !== cb) out.push([x, y, ca, cb]);
    }
  }
  return out;
}
function paletteDiff(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => a[k] !== b[k]).map((k) => ({ ch: k, from: a[k] || null, to: b[k] || null }));
}
async function logChange(entry) {
  await appendFile(CHANGES, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
}
function effective(data, key) {
  const ov = data[key];
  const gen = generatedRows(key);
  const basePal = basePaletteFor(key) || {};
  return { rows: ov?.rows || gen, palette: { ...basePal, ...(ov?.palette || {}) }, genRows: gen, basePal };
}

/* ---- build the game preview in the background ---- */
const build = { state: 'idle', log: '', started: null, finished: null };
async function runBuild() {
  if (build.state === 'running') return;
  Object.assign(build, { state: 'running', log: '', started: new Date().toISOString(), finished: null });
  const p = Bun.spawn(['bun', 'tools/build-web.js'], { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  if (code === 0) {
    await rm(PREVIEW_DIR, { recursive: true, force: true });
    await mkdir(PREVIEW_DIR, { recursive: true });
    await cp(ROOT + 'dist', PREVIEW_DIR, { recursive: true });
  }
  Object.assign(build, { state: code === 0 ? 'ok' : 'failed', log: (out + err).slice(-2000), finished: new Date().toISOString() });
}

/* ---- HTTP ---- */
const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
const lanHost = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address || '127.0.0.1';

Bun.serve({
  port: PORT,
  hostname: '0.0.0.0',
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/') {
      if (url.searchParams.get('t') !== TOKEN) return new Response('Add ?t=TOKEN (see tools/pixel-studio/.token)', { status: 403 });
      return new Response(await readFile(HERE + 'index.html'), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    if (url.searchParams.get('t') !== TOKEN) return json({ error: 'forbidden' }, 403);
    if (url.pathname === '/import.js') return new Response(await readFile(HERE + 'import.js'), { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
    const key = url.searchParams.get('key') || '';
    if (url.pathname === '/api/catalogue') {
      const data = await load();
      return json({ groups: [...GROUPS].map(([g, keys]) => ({ group: g, keys: keys.map((k) => ({ key: k, edited: k in data })) })) });
    }
    if (url.pathname === '/api/all') {
      const data = await load();
      return json({ colours: sharedColours(), sprites: [...GROUPS].flatMap(([group, keys]) => keys.map((k) => {
        const e = effective(data, k);
        return { key: k, group, rows: e.rows, palette: e.palette, edited: k in data };
      })) });
    }
    if (url.pathname === '/api/sprite') {
      if (!ALL_KEYS.has(key)) return json({ error: 'unknown key' }, 404);
      const data = await load();
      const e = effective(data, key);
      return json({ key, rows: e.rows, palette: e.palette, baselineRows: e.genRows, baselinePalette: e.basePal, edited: key in data });
    }
    if (url.pathname === '/api/history') return json({ entries: await history(key || null) });
    if (url.pathname === '/api/build' && req.method === 'GET') return json(build);
    if (req.method !== 'POST') return json({ error: 'not found' }, 404);
    const body = await req.json().catch(() => ({}));
    if (url.pathname === '/api/save') {
      if (!ALL_KEYS.has(body.key)) return json({ error: 'unknown key' }, 400);
      const rows = body.rows;
      const w = rows?.[0]?.length || 0;
      if (!Array.isArray(rows) || !rows.length || rows.some((r) => typeof r !== 'string' || r.length !== w)) return json({ error: 'rows must be equal-length strings' }, 400);
      const data = await load();
      const before = effective(data, body.key);
      const pal = {};
      for (const [ch, hex] of Object.entries(body.palette || {})) {
        if (ch.length !== 1 || ch === EMPTY || !/^#[0-9a-fA-F]{6}$/.test(hex)) return json({ error: 'bad colour ' + ch }, 400);
        pal[ch] = hex.toLowerCase();
      }
      const cells = diffRows(before.rows, rows);
      const pdiff = paletteDiff(before.palette, { ...before.basePal, ...pal });
      const extra = Object.fromEntries(Object.entries(pal).filter(([c, hex]) => before.basePal[c] !== hex));
      const sameAsGenerated = JSON.stringify(rows) === JSON.stringify(before.genRows.map((r) => r)) && Object.keys(extra).length === 0;
      if (sameAsGenerated) delete data[body.key];
      else {
        const override = { rows };
        if (Object.keys(extra).length) override.palette = extra;
        data[body.key] = override;
      }
      if (!cells.length && !pdiff.length) return json({ ok: true, changed: 0, paletteChanges: 0, edited: body.key in data, note: 'no change' });
      await saveOverrides(data);
      await logChange({ key: body.key, pixels: cells.length, cells: cells.slice(0, 400), palette: pdiff, note: body.note || '' });
      return json({ ok: true, changed: cells.length, paletteChanges: pdiff.length, edited: body.key in data });
    }
    if (url.pathname === '/api/revert') {
      if (!ALL_KEYS.has(body.key)) return json({ error: 'unknown key' }, 400);
      const data = await load();
      if (!(body.key in data)) return json({ ok: true, note: 'already generated' });
      const before = effective(data, body.key);
      delete data[body.key];
      await saveOverrides(data);
      await logChange({ key: body.key, pixels: diffRows(before.rows, before.genRows).length, cells: [], palette: [], note: 'reverted to generated' });
      return json({ ok: true });
    }
    if (url.pathname === '/api/build') {
      if (build.state === 'running') return json({ error: 'already building' }, 409);
      runBuild();
      return json({ ok: true, state: 'running' });
    }
    return json({ error: 'not found' }, 404);
  },
});
console.log('Pixel Studio: http://' + lanHost + ':' + PORT + '/?t=' + TOKEN);
console.log('local: http://127.0.0.1:' + PORT + '/?t=' + TOKEN);
