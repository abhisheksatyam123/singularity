/** Feeds each repository check a bad sample in a throwaway copy of tools/ and expects it to fail. */
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const REPO = resolve(import.meta.dir, '..');
let failures = 0;
const ok = (cond, name, info = '') => { if (!cond) failures++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (!cond && info ? `\n${info}` : '')); };

/** Run one tool on a miniature repository made of `files`, with empty baselines. */
function run(tool, files, args = []) {
  const dir = mkdtempSync(join(tmpdir(), 'tt-checks-'));
  try {
    // Exclude standalone repo checker check-civ-config.js (its relative imports target real js/config/civ/).
    cpSync(join(REPO, 'tools/checks'), join(dir, 'tools/checks'), {
      recursive: true,
      filter: (src) => !src.endsWith('check-civ-config.js'),
    });
    for (const f of ['check-boundaries.js', 'check-imports.js', 'check-size.js', 'lint.js']) cpSync(join(REPO, 'tools', f), join(dir, 'tools', f));
    for (const f of ['lint-baseline.txt', 'boundaries-allow.txt', 'cycles-allow.txt']) writeFileSync(join(dir, 'tools/checks', f), '');
    cpSync(join(REPO, '.oxlintrc.json'), join(dir, '.oxlintrc.json'));
    symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'));
    for (const d of ['js', 'tests', 'server', 'css']) mkdirSync(join(dir, d), { recursive: true });
    writeFileSync(join(dir, 'server.js'), '');
    writeFileSync(join(dir, 'vite.config.ts'), '');
    writeFileSync(join(dir, 'index.html'), '<script type="module" src="js/main.js"></script>');
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    const r = Bun.spawnSync([process.execPath, join(dir, 'tools', tool), ...args], { cwd: dir });
    return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// `main.js` imports the sample so it is not also reported as unreached.
const sim = (code) => ({ 'js/simulation/x.js': code, 'js/main.js': "import './simulation/x.js';\n" });
const boundaries = (files) => run('check-boundaries.js', files);

// ---------- determinism ----------
for (const [name, code] of [
  ['Math.random()', 'export const a = () => Math.random();'],
  ["Math['random']()", "export const a = () => Math['random']();"],
  ['const {random} = Math', 'const { random } = Math; export const a = () => random();'],
  ['const M = Math', 'const M = Math; export const a = () => M.random();'],
  ['globalThis.Math.random()', 'export const a = () => globalThis.Math.random();'],
  ['new Date()', 'export const a = () => new Date().getTime();'],
  ['Date()', 'export const a = () => Date();'],
  ['Date.now as a value', 'export const a = (clock = Date.now) => clock();'],
  ['performance?.now()', 'export const a = () => performance?.now();'],
  ['crypto.getRandomValues', 'export const a = () => crypto.getRandomValues(new Uint32Array(1));'],
  ['globalThis.crypto.randomUUID', 'export const a = () => globalThis.crypto.randomUUID();'],
  ['setTimeout', 'export const a = () => setTimeout(() => 1, 1);'],
  ['globalThis.setInterval', 'export const a = () => globalThis.setInterval(() => 1, 1);'],
  ['Math.hypot()', 'export const a = (x, y) => Math.hypot(x, y);'],
  ['Math.sin()', 'export const a = (x) => Math.sin(x);'],
  ['Math.pow()', 'export const a = (x, y) => Math.pow(x, y);'],
  ['const {cos} = Math', 'const { cos } = Math; export const a = (x) => cos(x);'],
  ['variable **', 'export const a = (x, y) => x ** y;'],
]) {
  const r = boundaries(sim(code));
  ok(r.code !== 0 && /NEW global js\/simulation\/x\.js/.test(r.out), `determinism rejects ${name}`, r.out);
  if (/Math\.(hypot|sin|pow)|\{cos\}|variable \*\*/.test(name)) {
    ok(/detMath\.js/.test(r.out), 'determinism names detMath.js for ' + name, r.out);
  }
}
{
  const r = boundaries(sim('export const a = (rng, t) => [Math.floor(rng.next()), Math.sqrt(4), (t ** 2), Math.max(1, 2), new Date(t).getTime(), Date.UTC(1900, 0, 1)];\n'
    + 'export const b = (Math) => Math.random();\nexport const c = (o) => [o.setTimeout, o.crypto, { setInterval: 1 }];\n'));
  ok(r.code === 0, 'determinism accepts seeded and local look-alikes', r.out);
}

// ---------- tests/ is scanned ----------
{
  const r = boundaries({ 'tests/a.test.mjs': "import './nope_missing.js';\n" });
  ok(r.code !== 0 && /MISSING FILE tests\/a\.test\.mjs/.test(r.out), 'boundaries: missing import in a .mjs test', r.out);
  const i = run('check-imports.js', { 'tests/a.test.mjs': "import './nope_missing.js';\n" });
  ok(i.code !== 0 && /MISSING FILE tests\/a\.test\.mjs/.test(i.out), 'imports: missing import in a .mjs test', i.out);
  const s = run('check-size.js', { 'tests/big.test.mjs': '\n'.repeat(1100) });
  ok(/tests\/big\.test\.mjs/.test(s.out), 'size report includes tests', s.out);
  const l = run('lint.js', { 'tests/a.test.mjs': 'nope_undefined();\n' });
  ok(l.code !== 0 && /no-undef nope_undefined/.test(l.out), 'lint: undefined name in a test', l.out);
  const n = run('lint.js', { 'tests/a.test.mjs': 'process.exit(Bun.argv.length);\n' });
  ok(n.code === 0, 'lint: tests have the node env and Bun', n.out);
}

// ---------- imports and exports ----------
const LIB = { 'js/lib.js': 'export const yes = 1;\nexport function f() {}\nexport const { p, q: r } = {};\n', 'js/star.js': "export * from './lib.js';\nexport * as group from './lib.js';\n" };
const imports = (code) => run('check-imports.js', { ...LIB, 'js/use.js': code });
for (const [name, code] of [
  ['named import', "import { nope } from './lib.js'; export const a = nope;"],
  ['default + named', "import d, { nope } from './lib.js'; export const a = [d, nope];"],
  ['missing default', "import d from './lib.js'; export const a = d;"],
  ['export {nope} from', "export { nope } from './lib.js';"],
  ['through export *', "import { nope } from './star.js'; export const a = nope;"],
  ['dynamic destructure', "export const a = async () => { const { nope } = await import('./lib.js'); return nope; };"],
  ['dynamic member', "export const a = async () => (await import('./lib.js')).nope;"],
  ['then destructure', "export const a = () => import('./lib.js').then(({ nope }) => nope);"],
  ['ns.nope()', "import * as ns from './lib.js'; export const a = () => ns.nope();"],
  ["ns['nope']", "import * as ns from './lib.js'; export const a = () => ns['nope'];"],
  ['const {nope} = ns', "import * as ns from './lib.js'; export const a = () => { const { nope } = ns; return nope; };"],
]) {
  const r = imports(code);
  ok(r.code !== 0 && /MISSING EXPORT/.test(r.out), `imports rejects ${name}`, r.out);
}
{
  const r = imports([
    "import * as ns from './lib.js';", "import { yes, p, r, f, group } from './star.js';",
    "export * as all from './lib.js';", "export { yes as other } from './lib.js';",
    'export const a = [yes, p, r, f, group, ns.yes, ns.f(), ns[yes]];',
    'export const b = (ns) => ns.local;',
    "export const c = async (k) => { const { yes: y, ...rest } = await import('./lib.js'); return [y, rest, (await import('./lib.js'))[k]]; };",
    "export const d = 'import { nope } from \"./lib.js\"';",
  ].join('\n'));
  ok(r.code === 0, 'imports accepts valid forms', r.out);
}
{
  const r = run('check-imports.js', { 'js/a.js': 'export const = ;' });
  ok(r.code !== 0 && /SYNTAX js\/a\.js/.test(r.out), 'imports: syntax error', r.out);
}

// ---------- docs, headers and links ----------
{
  const pkg = JSON.stringify({ scripts: { lint: 'bun tools/lint.js', test: 'bun tests/run.mjs' } });
  const good = {
    'package.json': pkg,
    'server.js': '// Minimal server entry point used by docs check test.\n',
    'js/good.js': '// Good header explaining what this module does and who calls it.\nexport const x = 1;\n',
    'tools/good.py': '"""Python helper that explains its purpose clearly."""\nx = 1\n',
    'tests/good.test.js': '// Covers good.js behaviour for the docs check test.\nexport const ok = true;\n',
    'docs/guide.md': 'See [good](../js/good.js) and `js/good.js` and `bun run lint`.\n',
  };
  const okRes = run('checks/check-docs.js', good);
  ok(okRes.code === 0, 'check-docs passes on valid headers, links, paths and scripts', okRes.out);

  const listRes = run('checks/check-docs.js', good, ['--list', 'js']);
  ok(listRes.code === 0 && /js\/good\.js — Good header explaining/.test(listRes.out), 'check-docs --list prints folder summary', listRes.out);

  const badHeader = run('checks/check-docs.js', { ...good, 'js/nohead.js': 'export const y = 2;\n' });
  ok(badHeader.code !== 0 && /js\/nohead\.js:1: missing header comment/.test(badHeader.out), 'check-docs rejects missing header', badHeader.out);

  const badLink = run('checks/check-docs.js', { ...good, 'docs/guide.md': 'See [nope](../js/missing.js).\n' });
  ok(badLink.code !== 0 && /docs\/guide\.md:1: broken link/.test(badLink.out), 'check-docs rejects broken markdown link', badLink.out);

  const badPath = run('checks/check-docs.js', { ...good, 'docs/guide.md': 'Edit `js/missing.js`.\n' });
  ok(badPath.code !== 0 && /docs\/guide\.md:1: missing path/.test(badPath.out), 'check-docs rejects missing backtick path', badPath.out);

  const badScript = run('checks/check-docs.js', { ...good, 'docs/guide.md': 'Run `bun run nonexistent`.\n' });
  ok(badScript.code !== 0 && /docs\/guide\.md:1: unknown script/.test(badScript.out), 'check-docs rejects unknown bun run script', badScript.out);

  const ignoredOut = run('checks/check-docs.js', { ...good, 'docs/guide.md': 'Outputs go to `dist/app.js`, `tasks/a/b.png` and `scratchpad/tmp.png`.\n' });
  ok(ignoredOut.code === 0, 'check-docs skips ignored output folders', ignoredOut.out);
}

console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
