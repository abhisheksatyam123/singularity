#!/usr/bin/env bun
/**
 * Keeps the HUD styling inside one architecture (see tasks/2027-01-01-ui-architecture/notes/architecture.md).
 * - css/ui/ is where new HUD rules go: no !important, no #id#id chains, and only the breakpoints named in js/ui/layout/uiMode.js.
 * - Everywhere else, the counts of legacy breakpoints, chains, !important and direct matchMedia calls may only shrink
 *   (tools/checks/ui-allow.txt, see ratchet.js).
 * - Layout decisions (phone, tablet, desktop) are made only in js/ui/layout/.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { add, ratchet } from './ratchet.js';

const root = resolve(import.meta.dir, '../..');
const walk = (dir, ext, out = []) => {
  for (const name of readdirSync(join(root, dir))) {
    const path = dir + '/' + name;
    if (statSync(join(root, path)).isDirectory()) walk(path, ext, out);
    else if (name.endsWith(ext)) out.push(path);
  }
  return out;
};
const read = (file) => readFileSync(join(root, file), 'utf8');

const named = new Set([...read('js/ui/layout/uiMode.js').matchAll(/\(max-width: (\d+)px\)/g)].map((m) => m[1] + 'px'));
const errors = [];
const found = new Map();

for (const file of walk('css', '.css')) {
  const text = read(file);
  const breakpoints = [...text.matchAll(/\((?:max|min)-width\s*:\s*(\d+)px\s*\)/g)].map((m) => m[1] + 'px');
  const chains = (text.match(/#[a-z][\w-]*#[a-z][\w-]*/gi) || []).length;
  const important = (text.match(/!important/g) || []).length;
  if (file.startsWith('css/ui/')) {
    if (chains) errors.push(file + ': #id#id chains are not allowed in css/ui (use a component class)');
    if (important) errors.push(file + ': !important is not allowed in css/ui');
    for (const bp of breakpoints) if (!named.has(bp)) errors.push(file + ': breakpoint ' + bp + ' is not named in js/ui/layout/uiMode.js');
    continue;
  }
  for (const bp of breakpoints) add(found, 'breakpoint ' + bp + ' ' + file, file);
  for (let i = 0; i < chains; i++) add(found, 'id-chain ' + file, file);
  for (let i = 0; i < important; i++) add(found, 'important ' + file, file);
}

for (const file of walk('js', '.js')) {
  if (file.startsWith('js/ui/layout/')) continue;
  read(file).split('\n').forEach((line, i) => {
    if (!/matchMedia\(/.test(line) || /reduced-motion|REDUCE_MOTION/.test(line)) return;
    add(found, 'matchMedia ' + file, file + ':' + (i + 1));
  });
}

const result = ratchet(join(root, 'tools/checks/ui-allow.txt'), 'Known UI architecture debt', found);
errors.push(...result.errors);
if (errors.length) {
  console.error('check-ui FAILED:\n  ' + errors.join('\n  '));
  process.exit(1);
}
console.log('ui OK: ' + result.allowed + ' legacy entries allowed, css/ui clean');
