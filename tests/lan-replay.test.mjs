#!/usr/bin/env bun
/**
 * Cross-engine lockstep replay sanity test (Bun only; part of `bun run test`).
 * Runs the shared browser-safe core (`tests/fixtures/lan-replay-core.js`) to verify:
 *  1. Two games started from the same packed save with the same orders stay
 *     bit-for-bit identical at every checkpoint.
 *  2. A mid-battle save and reload (tick 800) stays bit-for-bit identical to
 *     the continuous run at every subsequent checkpoint.
 *  3. One altered order is detected at the first checkpoint after execution.
 */
import {
  DEFAULT_TICKS,
  DEFAULT_CHECKPOINT_INTERVAL,
  DEFAULT_RELOAD_TICK,
  buildLanReplayFixture,
  runLanReplay,
  diffCanonicalSnapshots,
} from './fixtures/lan-replay-core.js';

let passed = 0;
let failed = 0;
function check(ok, label, detail = '') {
  if (ok) {
    passed++;
    console.log('ok   ' + label + (detail ? ' :: ' + detail : ''));
  } else {
    failed++;
    console.error('FAIL ' + label + (detail ? ' :: ' + detail : ''));
  }
}

const t0 = performance.now();
const fx = buildLanReplayFixture();
check(fx.summary.factions === 8, 'fixture has 8 factions', JSON.stringify(fx.summary));
check(fx.summary.aiRivals === 2, 'fixture has 2 AI rivals');
check(fx.summary.animals > 0, 'fixture has wildlife', 'animals=' + fx.summary.animals);

const runA = runLanReplay({
  startSave: fx.startSave,
  orders: fx.orders,
  ticks: DEFAULT_TICKS,
  checkpointInterval: DEFAULT_CHECKPOINT_INTERVAL,
  reloadAtTick: null,
});
check(runA.cmdErrors.length === 0, 'all scripted commands accepted', JSON.stringify(runA.cmdErrors));
check(runA.endStats.tick === DEFAULT_TICKS, 'ran full ' + DEFAULT_TICKS + ' ticks');
check(runA.endStats.aliveUnits < fx.summary.units, 'combat occurred', fx.summary.units + ' -> ' + runA.endStats.aliveUnits + ' alive');
check(runA.endStats.buildings > fx.summary.buildings, 'buildings placed', fx.summary.buildings + ' -> ' + runA.endStats.buildings);
check(runA.endStats.treeRecords > 0, 'trees gathered', 'treeRecords=' + runA.endStats.treeRecords);

// 1. Determinism: identical second run
const runB = runLanReplay({
  startSave: fx.startSave,
  orders: fx.orders,
  ticks: DEFAULT_TICKS,
  checkpointInterval: DEFAULT_CHECKPOINT_INTERVAL,
  reloadAtTick: null,
});
let detMismatch = null;
for (let i = 0; i < runA.checkpoints.length; i++) {
  if (runA.checkpoints[i].combined !== runB.checkpoints[i].combined) {
    detMismatch = runA.checkpoints[i].tick;
    break;
  }
}
check(detMismatch === null, 'two runs from identical start save match at all ' + runA.checkpoints.length + ' checkpoints', detMismatch === null ? '' : 'first diff at tick ' + detMismatch);

// 2. Mid-battle save & reload at tick 800
const runReload = runLanReplay({
  startSave: fx.startSave,
  orders: fx.orders,
  ticks: DEFAULT_TICKS,
  checkpointInterval: DEFAULT_CHECKPOINT_INTERVAL,
  reloadAtTick: DEFAULT_RELOAD_TICK,
  captureSnapshotAt: [DEFAULT_TICKS],
});
let reloadMismatch = null;
for (let i = 0; i < runA.checkpoints.length; i++) {
  if (runA.checkpoints[i].combined !== runReload.checkpoints[i].combined) {
    reloadMismatch = runA.checkpoints[i].tick;
    break;
  }
}
check(reloadMismatch === null, 'mid-battle save/reload at tick ' + DEFAULT_RELOAD_TICK + ' matches continuous run at all checkpoints', reloadMismatch === null ? '' : 'first diff at tick ' + reloadMismatch);

// 3. Altered order detection: shift one formation move by 2 tiles at tick 450
const alteredOrders = fx.orders.map((o) => {
  if (o.tick === 450 && o.cmd === 'civOrder') {
    return { tick: o.tick, cmd: o.cmd, args: [o.args[0], { ...o.args[1], x: o.args[1].x + 2 }] };
  }
  return o;
});
const runAlt = runLanReplay({
  startSave: fx.startSave,
  orders: alteredOrders,
  ticks: 600,
  checkpointInterval: DEFAULT_CHECKPOINT_INTERVAL,
  captureSnapshotAt: [400, 500],
});
const runRefShort = runLanReplay({
  startSave: fx.startSave,
  orders: fx.orders,
  ticks: 600,
  checkpointInterval: DEFAULT_CHECKPOINT_INTERVAL,
  captureSnapshotAt: [400, 500],
});
let altFirstDiff = null;
for (let i = 0; i < runAlt.checkpoints.length; i++) {
  if (runAlt.checkpoints[i].combined !== runRefShort.checkpoints[i].combined) {
    altFirstDiff = runAlt.checkpoints[i].tick;
    break;
  }
}
check(altFirstDiff === 500, 'altered order at tick 450 detected at checkpoint 500', 'first diff=' + altFirstDiff);
const snapDiff = diffCanonicalSnapshots(runRefShort.snapshots[500], runAlt.snapshots[500]);
check(snapDiff !== null, 'canonical diff identifies exact changed field', snapDiff ? (snapDiff.group + ':' + snapDiff.id + '.' + snapDiff.field) : 'none');

const totalSec = ((performance.now() - t0) / 1000).toFixed(2);
console.log('lan-replay: ' + passed + ' passed, ' + failed + ' failed (' + totalSec + 's)');
if (failed > 0) process.exit(1);
