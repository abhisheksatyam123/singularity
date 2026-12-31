#!/usr/bin/env bun
/**
 * Checks code header comments, Markdown links/paths and `bun run <script>` names.
 * Run as part of `bun run check`, standalone via `bun run check:docs`, or list module headers with `bun run map [folder]`.
 * Prints `file:line: <reason>` for each finding with no allow list; exits non-zero if any are found.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { root } from './files.js';

const CODE_TOP_PREFIXES = ['js/', 'server/', 'tools/', 'tests/'];
const CODE_EXT_RE = /\.(js|mjs|ts|py|sh)$/;
const IGNORED_PREFIXES = [
  'dist/', 'dist-vite/', 'dist-singularity/', 'tasks/', 'scratchpad/',
  '.host/', 'node_modules/', 'certs/', 'lan-cert/', '__pycache__/',
];
const REPO_ROOT_DIRS = new Set(['js', 'css', 'server', 'tools', 'tests', 'docs', 'assets']);
const GENERATED_FILE_RE = /(?:^js\/renderer\/pack\/tables\/|\.data\.js$|\.d\.ts$)/;
const HEADER_MIN_LEN = 25;

/** List tracked files via git when inside a git repo, else walk the workspace (for temp test fixtures). */
function listFiles() {
  if (existsSync(join(root, '.git'))) {
    const out = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
    return out.split('\0').filter(Boolean).sort();
  }
  const out = [];
  const skip = new Set(['.git', 'node_modules', 'dist', 'dist-vite', 'dist-singularity', 'tasks', 'scratchpad', '.host', 'certs', 'lan-cert', '__pycache__']);
  const walk = (rel) => {
    const full = rel ? join(root, rel) : root;
    let st;
    try { st = statSync(full); } catch { return; }
    if (st.isDirectory()) {
      for (const name of readdirSync(full)) {
        if (skip.has(name)) continue;
        walk(rel ? rel + '/' + name : name);
      }
    } else if (st.isFile()) {
      out.push(rel);
    }
  };
  walk('');
  return out.sort();
}

/** Batch-query git for ignored paths among missing candidates (single subprocess). */
function filterGitIgnored(candidates) {
  if (!candidates.length || !existsSync(join(root, '.git'))) return new Set();
  const res = spawnSync('git', ['check-ignore', '--stdin'], {
    cwd: root,
    input: candidates.join('\n') + '\n',
    encoding: 'utf8',
    maxBuffer: 1 << 22,
  });
  if (!res.stdout) return new Set();
  return new Set(res.stdout.split(/\r?\n/).filter(Boolean));
}

/** Extract leading header comment text (after shebang / @ts- lines / encoding pragma). */
function readHeaderText(text, ext) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) { i++; continue; }
    if (i === 0 && trimmed.startsWith('#!')) { i++; continue; }
    if (ext !== '.py' && ext !== '.sh' && /^\/\/\s*@ts-/.test(trimmed)) { i++; continue; }
    if (ext === '.py' && i <= 1 && /^#.*coding[:=]/.test(trimmed)) { i++; continue; }
    break;
  }
  if (i >= lines.length) return '';
  const first = lines[i].trim();

  if (ext === '.py' || ext === '.sh') {
    if (ext === '.py' && (first.startsWith('"""') || first.startsWith("'''"))) {
      const q = first.slice(0, 3);
      const rest = first.slice(3);
      const endSame = rest.indexOf(q);
      if (endSame !== -1) return rest.slice(0, endSame).trim();
      const parts = [rest];
      for (let j = i + 1; j < lines.length; j++) {
        const idx = lines[j].indexOf(q);
        if (idx !== -1) { parts.push(lines[j].slice(0, idx)); break; }
        parts.push(lines[j]);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    }
    const parts = [];
    while (i < lines.length && lines[i].trim().startsWith('#')) {
      parts.push(lines[i].trim().replace(/^#+\s?/, ''));
      i++;
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  // JS / MJS / TS
  if (first.startsWith('//')) {
    const parts = [];
    while (i < lines.length && lines[i].trim().startsWith('//')) {
      parts.push(lines[i].trim().replace(/^\/\/\s?/, ''));
      i++;
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }
  if (first.startsWith('/*')) {
    const parts = [];
    for (let j = i; j < lines.length; j++) {
      let line = lines[j].trim();
      if (j === i) line = line.replace(/^\/\*+\s?/, '');
      const end = line.indexOf('*/');
      if (end !== -1) {
        parts.push(line.slice(0, end).replace(/^\*\s?/, ''));
        break;
      }
      parts.push(line.replace(/^\*\s?/, ''));
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

function firstSentence(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '(no header)';
  const m = clean.match(/^(.+?[.!?])(?:\s|$)/);
  const s = m ? m[1] : clean;
  return s.length > 140 ? s.slice(0, 137) + '...' : s;
}

function isInCodeScope(rel) {
  return (rel === 'server.js' || CODE_TOP_PREFIXES.some((p) => rel.startsWith(p))) && CODE_EXT_RE.test(rel);
}

function isIgnoredOutput(p) {
  const clean = p.replace(/^\.\//, '');
  return IGNORED_PREFIXES.some((pre) => clean === pre.slice(0, -1) || clean.startsWith(pre));
}

function hasPlaceholder(p) {
  return /[<>*?{}$~[\]|'"(),;=!+]/.test(p) || p.includes('...');
}

function isExternalOrAnchor(p) {
  return !p || /^(https?:|mailto:|data:|tel:|ws:|wss:|file:)/i.test(p) || p.startsWith('#');
}

function stripSuffix(p) {
  return p.split('#')[0].split('?')[0].replace(/:\d+(?:[-:]\d+)?$/, '');
}

function safeDecode(p) {
  try { return decodeURIComponent(p); } catch { return p; }
}

/** Check whether a path from a Markdown file resolves relative to that file or the repo root. */
function pathExists(mdFile, rawTarget) {
  const target = safeDecode(stripSuffix(rawTarget));
  if (!target) return true;
  if (target.startsWith('/')) return true;
  const fromMd = resolve(root, dirname(mdFile), target);
  if (existsSync(fromMd)) return true;
  const fromRoot = resolve(root, target);
  return existsSync(fromRoot);
}

/** Decide whether a backticked span is a repo/relative file path worth checking. */
function isCandidatePath(span) {
  const s = span.trim();
  if (!s || /\s/.test(s)) return false;
  if (isExternalOrAnchor(s) || s.startsWith('/')) return false;
  const clean = stripSuffix(s);
  if (!clean || clean === '.' || clean === '..') return false;
  if (hasPlaceholder(clean) || isIgnoredOutput(clean)) return false;
  if (clean.startsWith('./') || clean.startsWith('../')) return true;
  if (!clean.includes('/')) return false;
  const first = clean.split('/')[0];
  if (REPO_ROOT_DIRS.has(first)) return true;
  return /\.(js|mjs|ts|py|sh|css|html|json|md|png|jpg|jpeg|webp|gif|svg|gz|csv|service|txt|wgsl)$/.test(clean);
}

/** Print code files grouped by folder with the first sentence of each header comment. */
function listMode(folderArg) {
  const prefix = folderArg ? folderArg.replace(/^\.\//, '').replace(/\/+$/, '') : '';
  const files = listFiles().filter((rel) => {
    if (!isInCodeScope(rel) || GENERATED_FILE_RE.test(rel)) return false;
    if (!prefix) return true;
    return rel === prefix || rel.startsWith(prefix + '/');
  });
  const groups = new Map();
  for (const rel of files) {
    const full = join(root, rel);
    if (!existsSync(full)) continue;
    const ext = rel.slice(rel.lastIndexOf('.'));
    const summary = firstSentence(readHeaderText(readFileSync(full, 'utf8'), ext));
    const dir = dirname(rel);
    if (!groups.has(dir)) groups.set(dir, []);
    groups.get(dir).push(rel + ' — ' + summary);
  }
  const sortedDirs = [...groups.keys()].sort();
  for (let i = 0; i < sortedDirs.length; i++) {
    const dir = sortedDirs[i];
    if (i > 0) console.log('');
    console.log(dir === '.' ? '(root)' : dir + '/');
    for (const line of groups.get(dir)) console.log('  ' + line);
  }
}

function check() {
  const findings = [];
  const files = listFiles();
  let scripts = {};
  const pkgPath = join(root, 'package.json');
  if (existsSync(pkgPath)) {
    try { scripts = JSON.parse(readFileSync(pkgPath, 'utf8')).scripts || {}; } catch { scripts = {}; }
  }

  // 1. Code header comments
  for (const rel of files) {
    if (!isInCodeScope(rel) || GENERATED_FILE_RE.test(rel)) continue;
    const full = join(root, rel);
    if (!existsSync(full)) continue;
    const ext = rel.slice(rel.lastIndexOf('.'));
    const header = readHeaderText(readFileSync(full, 'utf8'), ext);
    if (header.length < HEADER_MIN_LEN) {
      findings.push(rel + ':1: missing header comment (need >= ' + HEADER_MIN_LEN + ' chars)');
    }
  }

  // 2 & 3. Markdown links, backticked paths and `bun run <script>` commands
  const pendingPaths = [];
  for (const rel of files) {
    if (!rel.endsWith('.md')) continue;
    const full = join(root, rel);
    if (!existsSync(full)) continue;
    const lines = readFileSync(full, 'utf8').split(/\r?\n/);
    let fence = null;
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      const ln = idx + 1;
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (!fence) fence = marker[0];
        else if (marker[0] === fence) fence = null;
        continue;
      }

      // Always verify `bun run <script>` inside and outside fences
      const runRe = /\bbun\s+run\s+([A-Za-z0-9_.:-]+)/g;
      let rm;
      while ((rm = runRe.exec(line)) !== null) {
        const name = rm[1];
        if (name.startsWith('-')) continue;
        if (!Object.prototype.hasOwnProperty.call(scripts, name)) {
          findings.push(rel + ':' + ln + ': unknown script `bun run ' + name + '`');
        }
      }

      if (fence) continue;

      // Markdown links [text](target)
      const linkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g;
      let lm;
      while ((lm = linkRe.exec(line)) !== null) {
        const raw = lm[1].replace(/^<|>$/g, '');
        if (isExternalOrAnchor(raw) || raw.startsWith('/')) continue;
        const clean = stripSuffix(raw);
        if (!clean || hasPlaceholder(clean) || isIgnoredOutput(clean)) continue;
        if (!pathExists(rel, raw)) {
          pendingPaths.push({ rel, ln, kind: 'broken link', raw, clean });
        }
      }

      // Backticked paths (skip commands containing spaces)
      const btRe = /`([^`]+)`/g;
      let bm;
      while ((bm = btRe.exec(line)) !== null) {
        const span = bm[1].trim();
        if (!isCandidatePath(span)) continue;
        if (!pathExists(rel, span)) {
          pendingPaths.push({ rel, ln, kind: 'missing path', raw: span, clean: stripSuffix(span) });
        }
      }
    }
  }

  const ignored = filterGitIgnored([...new Set(pendingPaths.map((p) => p.clean))]);
  for (const p of pendingPaths) {
    if (ignored.has(p.clean)) continue;
    findings.push(p.rel + ':' + p.ln + ': ' + p.kind + ' `' + p.raw + '`');
  }

  return findings;
}

const args = process.argv.slice(2);
if (args[0] === '--list') {
  listMode(args[1] || '');
  process.exit(0);
}

const t0 = performance.now();
const findings = check();
const ms = Math.round(performance.now() - t0);
if (findings.length) {
  for (const f of findings) console.log(f);
  console.log('check-docs: ' + findings.length + ' finding(s) (' + ms + 'ms)');
  process.exit(1);
}
console.log('check-docs OK (' + ms + 'ms)');
