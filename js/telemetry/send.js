/**
 * The one way diagnostics reach the web server (`POST /telemetry`). Off during a local match: there the server only gives
 * files. Reports made meanwhile are dropped; the console and window.__ttPerf still show them.
 */
const ENDPOINT = '/telemetry';
const MAX_BACKOFF_MS = 300000;
let off = false;
let backoffMs = 0;
let backoffUntil = 0;

export function setTelemetryOff(value) { off = Boolean(value); }

function noteResult(ok) {
  backoffMs = ok ? 0 : backoffMs ? Math.min(MAX_BACKOFF_MS, backoffMs * 2) : 10000;
  backoffUntil = ok ? 0 : Date.now() + backoffMs;
}

/** Send one record. sendBeacon survives page hide and works in Firefox; fetch is the fallback. */
export function sendTelemetry(rec) {
  if (off || Date.now() < backoffUntil) return;
  try {
    const body = JSON.stringify(rec);
    if (globalThis.navigator?.sendBeacon?.(ENDPOINT, new Blob([body], { type: 'application/json' }))) { noteResult(true); return; }
    if (typeof fetch !== 'function') { noteResult(false); return; }
    fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true })
      .then((res) => noteResult(res?.ok !== false), () => noteResult(false));
  } catch {
    noteResult(false);
  }
}
