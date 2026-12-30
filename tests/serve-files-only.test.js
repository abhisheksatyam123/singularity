/** The release server gives files and nothing else, unless the relay for short duel links is switched on. */
import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

async function served(flags, fn) {
  const root = mkdtempSync(join(tmpdir(), 'serve-'));
  writeFileSync(join(root, 'index.html'), '<title>game</title>');
  const probe = Bun.serve({ port: 0, fetch: () => new Response('') }), { port } = probe;
  await probe.stop(true);
  const server = Bun.spawn([process.execPath, resolve(import.meta.dir, '../tools/deploy/serve.js'), '--root', root, '--host', '127.0.0.1', '--http', String(port), '--telemetry', 'off', ...flags], { stdout: 'pipe', stderr: 'inherit' });
  try {
    await server.stdout.getReader().read(); // "serving ..."
    await fn('127.0.0.1:' + port);
  } finally {
    server.kill();
    await server.exited;
    rmSync(root, { recursive: true });
  }
}

const connects = (host) => new Promise((done) => {
  const ws = new WebSocket('ws://' + host + '/signal-ws', { headers: { origin: 'http://' + host } });
  ws.onopen = () => { ws.close(); done(true); };
  ws.onerror = () => done(false);
});

for (const [flags, relay] of [[[], false], [['--signaling', 'on'], true]]) test('relay ' + (relay ? 'when switched on' : 'off by default'), () => served(flags, async (host) => {
  expect(await (await fetch('http://' + host + '/')).text()).toContain('game');
  expect((await (await fetch('http://' + host + '/healthz')).json()).signaling).toBe(relay);
  expect(await connects(host)).toBe(relay);
}));
