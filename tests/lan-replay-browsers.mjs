#!/usr/bin/env bun
/**
 * Cross-engine determinism probe (NOT part of `bun run test` runner).
 * Serves the repository over HTTP on a free local port, runs `tests/fixtures/lan-replay-core.js`
 * inside Chromium (V8), Firefox (SpiderMonkey), and WebKit (JavaScriptCore) via Playwright,
 * and compares every checkpoint + direct Math function bits against Bun (JavaScriptCore).
 *
 * On any checkpoint mismatch, narrows down to the exact first differing tick, collection,
 * entity id, field name, and IEEE-754 float64 bits in both engines.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, firefox, webkit } from 'playwright';
import { Game } from '../js/simulation/core/game.js';
import {
  DEFAULT_TICKS,
  DEFAULT_CHECKPOINT_INTERVAL,
  DEFAULT_RELOAD_TICK,
  AUTHORITATIVE_GROUPS,
  buildLanReplayFixture,
  runLanReplay,
  runMathDeterminismProbe,
  diffCanonicalSnapshots,
} from './fixtures/lan-replay-core.js';

const ROOT = path.resolve(import.meta.dir, '..');
const MIME = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const urlPath = (req.url || '/').split('?')[0];
        if (urlPath === '/__lan_replay__.html') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<!doctype html><html><head><meta charset="utf-8"></head><body>lan-replay</body></html>');
          return;
        }
        const safePath = path.normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, '');
        const filePath = path.join(ROOT, safePath);
        if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: 'http://127.0.0.1:' + addr.port });
    });
  });
}

function compareMathProbes(refName, refProbe, otherName, otherProbe) {
  const rows = [];
  for (const fn of Object.keys(refProbe)) {
    const a = refProbe[fn];
    const b = otherProbe[fn];
    let diffCount = 0;
    let firstDiff = null;
    for (let i = 0; i < a.count; i++) {
      if (a.bits[i] !== b.bits[i]) {
        diffCount++;
        if (!firstDiff) {
          firstDiff = { index: i, input: a.inputs[i], refBits: a.bits[i], otherBits: b.bits[i] };
        }
      }
    }
    rows.push({ fn, count: a.count, hashMatch: a.hash === b.hash, diffCount, firstDiff });
  }
  return { refName, otherName, rows };
}

async function runInBrowser(name, launcher, baseUrl, fx) {
  let browser = null;
  try {
    browser = await launcher.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(120000);
    await page.goto(baseUrl + '/__lan_replay__.html', { waitUntil: 'domcontentloaded' });
    const version = browser.version();

    const result = await page.evaluate(async ({ startSave, orders, ticks, interval, reloadAt }) => {
      const mod = await import('/tests/fixtures/lan-replay-core.js');
      const mathProbe = mod.runMathDeterminismProbe();
      const replay = mod.runLanReplay({
        startSave,
        orders,
        ticks,
        checkpointInterval: interval,
        reloadAtTick: reloadAt,
      });
      return { replay, mathProbe };
    }, {
      startSave: fx.startSave,
      orders: fx.orders,
      ticks: DEFAULT_TICKS,
      interval: DEFAULT_CHECKPOINT_INTERVAL,
      reloadAt: DEFAULT_RELOAD_TICK,
    });

    return { name, version, page, browser, context, ...result };
  } catch (err) {
    if (browser) {
      await browser.close().catch(() => {});
    }
    throw err;
  }
}

async function narrowFirstDiff(browserRun, bunRun, fx, firstDiffCheckpointTick) {
  const prevCheckpoint = Math.max(0, firstDiffCheckpointTick - DEFAULT_CHECKPOINT_INTERVAL);
  const wantTicks = [];
  for (let t = prevCheckpoint; t <= firstDiffCheckpointTick; t++) wantTicks.push(t);

  // Re-run Bun up to firstDiffCheckpointTick capturing every tick's digest
  const bunFine = runLanReplay({
    startSave: fx.startSave,
    orders: fx.orders,
    ticks: firstDiffCheckpointTick,
    checkpointInterval: 1,
    reloadAtTick: DEFAULT_RELOAD_TICK < firstDiffCheckpointTick ? DEFAULT_RELOAD_TICK : null,
  });

  // Re-run browser up to firstDiffCheckpointTick capturing every tick's digest
  const browserFine = await browserRun.page.evaluate(async ({ startSave, orders, ticks, reloadAt }) => {
    const mod = await import('/tests/fixtures/lan-replay-core.js');
    return mod.runLanReplay({
      startSave,
      orders,
      ticks,
      checkpointInterval: 1,
      reloadAtTick: reloadAt,
    });
  }, {
    startSave: fx.startSave,
    orders: fx.orders,
    ticks: firstDiffCheckpointTick,
    reloadAt: DEFAULT_RELOAD_TICK < firstDiffCheckpointTick ? DEFAULT_RELOAD_TICK : null,
  });

  let exactTick = firstDiffCheckpointTick;
  let diffGroups = [];
  for (let i = 0; i < bunFine.checkpoints.length; i++) {
    const a = bunFine.checkpoints[i];
    const b = browserFine.checkpoints[i];
    if (a.combined !== b.combined) {
      exactTick = a.tick;
      diffGroups = AUTHORITATIVE_GROUPS.filter((g) => a.groups[g] !== b.groups[g]);
      break;
    }
  }

  // Capture canonical snapshot at exactTick in both engines and diff down to entity & field!
  const bunSnapRun = runLanReplay({
    startSave: fx.startSave,
    orders: fx.orders,
    ticks: exactTick,
    checkpointInterval: exactTick + 1,
    reloadAtTick: DEFAULT_RELOAD_TICK < exactTick ? DEFAULT_RELOAD_TICK : null,
    captureSnapshotAt: [exactTick],
  });
  const browserSnapRun = await browserRun.page.evaluate(async ({ startSave, orders, ticks, reloadAt }) => {
    const mod = await import('/tests/fixtures/lan-replay-core.js');
    const r = mod.runLanReplay({
      startSave,
      orders,
      ticks,
      checkpointInterval: ticks + 1,
      reloadAtTick: reloadAt,
      captureSnapshotAt: [ticks],
    });
    return r.snapshots[ticks];
  }, {
    startSave: fx.startSave,
    orders: fx.orders,
    ticks: exactTick,
    reloadAt: DEFAULT_RELOAD_TICK < exactTick ? DEFAULT_RELOAD_TICK : null,
  });

  const fieldDiff = diffCanonicalSnapshots(bunSnapRun.snapshots[exactTick], browserSnapRun);
  return { exactTick, diffGroups, fieldDiff };
}

async function main() {
  const { server, baseUrl } = await startStaticServer();
  const browsersToClose = [];
  let hasError = false;

  try {
    console.log('Building shared fixture...');
    const fx = buildLanReplayFixture();
    console.log('Fixture:', JSON.stringify(fx.summary));

    console.log('Running Bun ' + Bun.version + '...');
    const extraConfigs = [
      ['seed_777_campaign', () => {
        const g = Game.create({ scenario: 'human_history_10k', seed: 777 });
        return { startSave: g.serialize(), orders: [], ticks: 400 };
      }],
      ['mass_all_mirror', () => {
        const g = Game.create({ scenario: 'human_history_10k', seed: 999 });
        const r = g.civSpawnBattleLab({ id: 'mass_all_mirror' });
        if (!r.ok) throw new Error(r.reason);
        return { startSave: g.serialize(), orders: [], ticks: 300 };
      }],
      ['four_kingdoms_ffa', () => {
        const g = Game.create({ scenario: 'human_history_10k', seed: 999 });
        const r = g.civLoadSkirmishPreset({ presetId: 'four_kingdoms_ffa' });
        if (!r.ok) throw new Error(r.reason);
        return { startSave: g.serialize(), orders: [], ticks: 400 };
      }],
    ].map(([name, build]) => {
      const cfg = build();
      const bunRes = runLanReplay({ startSave: cfg.startSave, orders: cfg.orders, ticks: cfg.ticks, checkpointInterval: 100 });
      return { name, cfg, bunRes };
    });
    const bunMath = runMathDeterminismProbe();
    const bunReplay = runLanReplay({
      startSave: fx.startSave,
      orders: fx.orders,
      ticks: DEFAULT_TICKS,
      checkpointInterval: DEFAULT_CHECKPOINT_INTERVAL,
      reloadAtTick: DEFAULT_RELOAD_TICK,
    });
    console.log('  Bun: ' + bunReplay.elapsedMs + 'ms, cmdErrors=' + bunReplay.cmdErrors.length + ', end=' + JSON.stringify(bunReplay.endStats));

    const engines = [
      ['chromium', chromium],
      ['firefox', firefox],
      ['webkit', webkit],
    ];
    const results = [];
    const unavailable = [];
    for (const [name, launcher] of engines) {
      console.log('Running ' + name + '...');
      try {
        const r = await runInBrowser(name, launcher, baseUrl, fx);
        browsersToClose.push(r.browser);
        results.push(r);
        console.log('  ' + name + ' ' + r.version + ': ' + r.replay.elapsedMs + 'ms, cmdErrors=' + r.replay.cmdErrors.length + ', end=' + JSON.stringify(r.replay.endStats));
      } catch (err) {
        const firstLine = String(err?.message || err).split('\n').find((l) => l.trim().length > 0) || 'launch failed';
        unavailable.push({ name, error: firstLine });
        console.log('  UNAVAILABLE ' + name + ': ' + firstLine);
      }
    }
    if (unavailable.length > 0) {
      console.log('\nUnavailable engines: ' + unavailable.map((u) => u.name).join(', '));
    }

    console.log('\n=== REPLAY CHECKPOINT COMPARISON vs BUN ===');
    for (const r of results) {
      let firstCpDiff = null;
      let diffGroups = [];
      for (let i = 0; i < bunReplay.checkpoints.length; i++) {
        const a = bunReplay.checkpoints[i];
        const b = r.replay.checkpoints[i];
        if (!b || a.combined !== b.combined) {
          firstCpDiff = a.tick;
          diffGroups = b ? AUTHORITATIVE_GROUPS.filter((g) => a.groups[g] !== b.groups[g]) : ['(missing)'];
          break;
        }
      }
      if (firstCpDiff === null) {
        console.log('MATCH  ' + r.name + ' (' + r.version + '): all ' + bunReplay.checkpoints.length + ' checkpoints identical to Bun');
      } else {
        hasError = true;
        console.log('DIFF   ' + r.name + ' (' + r.version + '): first mismatch at checkpoint tick ' + firstCpDiff + ' groups=[' + diffGroups.join(', ') + ']');
        const detail = await narrowFirstDiff(r, bunReplay, fx, firstCpDiff);
        console.log('  EXACT first differing tick: ' + detail.exactTick + ' groups=[' + detail.diffGroups.join(', ') + ']');
        if (detail.fieldDiff) {
          console.log('  FIRST FIELD: ' + detail.fieldDiff.group + ' id=' + detail.fieldDiff.id + ' field=' + detail.fieldDiff.field);
          console.log('    Bun:    ' + detail.fieldDiff.a);
          console.log('    ' + r.name + ': ' + detail.fieldDiff.b);
        }
      }
    }

    console.log('\n=== EXTRA SCENARIO CHECKS vs BUN ===');
    for (const r of results) {
      for (const ex of extraConfigs) {
        const brRes = await r.page.evaluate(async ({ startSave, orders, ticks }) => {
          const m = await import('/tests/fixtures/lan-replay-core.js');
          return m.runLanReplay({ startSave, orders, ticks, checkpointInterval: 100 });
        }, { startSave: ex.cfg.startSave, orders: ex.cfg.orders, ticks: ex.cfg.ticks });
        let diffTick = null;
        for (let i = 0; i < ex.bunRes.checkpoints.length; i++) {
          if (ex.bunRes.checkpoints[i].combined !== brRes.checkpoints[i].combined) {
            diffTick = ex.bunRes.checkpoints[i].tick;
            break;
          }
        }
        if (diffTick === null) {
          console.log('MATCH  ' + r.name + ' ' + ex.name + ': all ' + ex.bunRes.checkpoints.length + ' checkpoints (' + brRes.elapsedMs + 'ms)');
        } else {
          hasError = true;
          console.log('DIFF   ' + r.name + ' ' + ex.name + ': tick ' + diffTick);
        }
      }
    }
    if (results.length === 0) hasError = true;
    console.log('\n=== MATH DETERMINISM PROBE vs BUN ===');
    for (const r of results) {
      const cmp = compareMathProbes('bun', bunMath, r.name, r.mathProbe);
      console.log('--- ' + r.name + ' (' + r.version + ') vs bun (' + Bun.version + ') ---');
      for (const row of cmp.rows) {
        const status = row.diffCount === 0 ? 'SAME' : ('DIFF ' + row.diffCount + '/' + row.count);
        let extra = '';
        if (row.firstDiff) {
          extra = ' | first: ' + row.firstDiff.input + ' bun=' + row.firstDiff.refBits + ' ' + r.name + '=' + row.firstDiff.otherBits;
        }
        console.log('  ' + row.fn.padEnd(6) + ' ' + status.padEnd(14) + extra);
      }
    }
  } finally {
    for (const b of browsersToClose) {
      await b.close().catch(() => {});
    }
    await new Promise((res) => server.close(() => res()));
  }

  if (hasError) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
