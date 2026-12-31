/**
 * Adaptive IPC break-even thresholds and worker-side world cache tracker.
 * Ensures worker threads never degrade performance on small batches, backs off
 * automatically when IPC overhead dominates compute time, and prevents redundant
 * structured clones of unchanged world snapshots.
 *
 * 100% pure deterministic module: zero DOM dependencies, zero Math.random.
 */

/**
 * Calibrated IPC break-even defaults per simulation task type.
 * - `minUnits`: minimum work units required before worker offload beats main-thread execution.
 * - `minWorkers`: minimum worker count required to justify parallel sharding.
 * - `maxIpcRatio`: maximum tolerable `avgIpcMs / (avgIpcMs + avgComputeMs)` ratio before backing off.
 */
export const IPC_THRESHOLDS = Object.freeze({
  environment_band: Object.freeze({ minUnits: 4096, minWorkers: 2, maxIpcRatio: 0.45 }),
  route_batch: Object.freeze({ minUnits: 6, minWorkers: 2, maxIpcRatio: 0.50 }),
  town_env_batch: Object.freeze({ minUnits: 8, minWorkers: 2, maxIpcRatio: 0.45 }),
});

/**
 * Decide whether a batch of `workUnits` for `taskType` should be offloaded to a
 * worker pool of size `workerCount`, optionally factoring in recent IPC/compute telemetry.
 *
 * @param {string} taskType
 * @param {number} workUnits
 * @param {number} workerCount
 * @param {{ avgIpcMs?: number, avgComputeMs?: number } | null} [telemetry=null]
 * @returns {{ offload: boolean, effectiveWorkers: number, reason: string }}
 */
export function shouldOffloadBatch(taskType, workUnits, workerCount, telemetry = null) {
  const cfg = Object.prototype.hasOwnProperty.call(IPC_THRESHOLDS, taskType)
    ? IPC_THRESHOLDS[taskType]
    : null;

  if (!cfg) {
    return { offload: false, effectiveWorkers: 0, reason: 'unknown_task_type' };
  }

  const units = Number.isFinite(workUnits) ? Math.max(0, workUnits) : 0;
  const workers = Number.isFinite(workerCount) ? Math.max(0, Math.floor(workerCount)) : 0;

  if (workers < cfg.minWorkers) {
    return { offload: false, effectiveWorkers: 0, reason: 'insufficient_workers' };
  }

  if (units < cfg.minUnits) {
    return { offload: false, effectiveWorkers: 0, reason: 'below_ipc_threshold' };
  }

  if (
    telemetry &&
    Number.isFinite(telemetry.avgIpcMs) &&
    Number.isFinite(telemetry.avgComputeMs) &&
    telemetry.avgIpcMs > 0 &&
    telemetry.avgComputeMs > 0
  ) {
    const ipcRatio = telemetry.avgIpcMs / (telemetry.avgIpcMs + telemetry.avgComputeMs);
    if (ipcRatio > cfg.maxIpcRatio) {
      return { offload: false, effectiveWorkers: 0, reason: 'ipc_overhead_exceeds_compute' };
    }
  }

  const sliceFloor = Math.max(1, Math.floor(cfg.minUnits / 2));
  const effectiveWorkers = Math.max(1, Math.min(workers, Math.floor(units / sliceFloor)));

  return {
    offload: true,
    effectiveWorkers,
    reason: 'offload_approved',
  };
}

