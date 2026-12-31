#!/usr/bin/env bun
/**
 * CLI tool to inspect and verify deterministic replay JSON files.
 *
 * Usage:
 *   bun tools/sim/replay.mjs <file.json> [--verify] [--expected <checksums.json>]
 */
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { parseReplay, verifyReplayChecksums } from '../../js/simulation/core/save/replayRecorder.js';

function printUsage() {
  console.error('Usage: bun tools/sim/replay.mjs <file.json> [--verify] [--expected <checksums.json>]');
}

function parseArgs(argv) {
  let filePath = null;
  let verify = false;
  let expectedPath = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--verify') {
      verify = true;
    } else if (arg === '--expected' && i + 1 < argv.length) {
      expectedPath = argv[++i];
    } else if (arg.startsWith('--expected=')) {
      expectedPath = arg.slice('--expected='.length);
    } else if (!arg.startsWith('-') && !filePath) {
      filePath = arg;
    } else {
      console.error('Unknown argument: ' + arg);
      return null;
    }
  }
  return filePath ? { filePath, verify, expectedPath } : null;
}

function tickSpan(replay) {
  let minTick = Infinity;
  let maxTick = -Infinity;
  for (const cmd of replay.commands) {
    if (cmd.t < minTick) minTick = cmd.t;
    if (cmd.t > maxTick) maxTick = cmd.t;
  }
  for (const cp of replay.checksums) {
    if (cp.t < minTick) minTick = cp.t;
    if (cp.t > maxTick) maxTick = cp.t;
  }
  if (!Number.isFinite(minTick)) return null;
  return { first: minTick, last: maxTick };
}

function formatChecksum(h) {
  if (typeof h === 'number' && Number.isFinite(h)) {
    return '0x' + (h >>> 0).toString(16).padStart(8, '0');
  }
  return String(h);
}

const args = parseArgs(process.argv.slice(2));
if (!args) {
  printUsage();
  process.exit(1);
}

let raw;
try {
  raw = readFileSync(args.filePath, 'utf8');
} catch (err) {
  console.error('Failed to read replay file "' + args.filePath + '": ' + (err?.message || err));
  process.exit(1);
}

let replay;
try {
  replay = parseReplay(raw);
} catch (err) {
  console.error('Invalid replay format: ' + (err?.message || err));
  process.exit(1);
}

const span = tickSpan(replay);
const map = replay.header.map;
const mapLabel = map
  ? (map.width + 'x' + map.height + (map.presetId ? ' (' + map.presetId + ')' : ''))
  : 'unspecified';

console.log('Replay: ' + args.filePath);
console.log('  version:   ' + replay.header.version);
console.log('  seed:      ' + replay.header.seed);
console.log('  map:       ' + mapLabel);
console.log('  commands:  ' + replay.commands.length + (replay.truncated ? ' (truncated)' : ''));
console.log('  tick span: ' + (span ? (span.first + ' -> ' + span.last) : 'none'));
console.log('  checksums: ' + replay.checksums.length);

if (replay.checksums.length > 0) {
  const preview = replay.checksums.slice(0, 8).map((cp) => 't' + cp.t + '=' + formatChecksum(cp.h)).join(', ');
  const suffix = replay.checksums.length > 8 ? (', ... (+' + (replay.checksums.length - 8) + ' more)') : '';
  console.log('  samples:   ' + preview + suffix);
}

if (args.verify) {
  let failed = false;

  // 1. Command tick monotonicity check.
  let prevTick = -1;
  for (let i = 0; i < replay.commands.length; i++) {
    const t = replay.commands[i].t;
    if (t < prevTick) {
      console.error('Verify FAIL: command[' + i + '] tick ' + t + ' precedes previous tick ' + prevTick);
      failed = true;
      break;
    }
    prevTick = t;
  }

  // 2. Checksum checkpoint validity check.
  for (let i = 0; i < replay.checksums.length; i++) {
    const cp = replay.checksums[i];
    const validHash = (typeof cp.h === 'number' && Number.isFinite(cp.h))
      || (typeof cp.h === 'string' && cp.h.length > 0);
    if (!Number.isInteger(cp.t) || cp.t < 0 || !validHash) {
      console.error('Verify FAIL: invalid checksum checkpoint at index ' + i);
      failed = true;
      break;
    }
  }

  // 3. Optional external expected checksum comparison.
  if (args.expectedPath) {
    let expected;
    try {
      expected = JSON.parse(readFileSync(args.expectedPath, 'utf8'));
    } catch (err) {
      console.error('Verify FAIL: could not load expected checksums "' + args.expectedPath + '": ' + (err?.message || err));
      process.exit(1);
    }
    const res = verifyReplayChecksums(replay, expected);
    if (!res.ok) {
      console.error('Verify FAIL: ' + res.mismatches.length + ' checksum mismatch(es) (' + res.matched + '/' + res.checked + ' matched, ' + res.missing + ' missing)');
      for (const m of res.mismatches.slice(0, 5)) {
        console.error('  tick ' + m.tick + ': recorded=' + formatChecksum(m.recorded) + ' expected=' + formatChecksum(m.expected));
      }
      failed = true;
    } else {
      console.log('  verify:    OK (' + res.matched + '/' + res.checked + ' checksums matched, ' + res.missing + ' missing)');
    }
  } else if (!failed) {
    console.log('  verify:    OK (monotonic commands, ' + replay.checksums.length + ' valid checkpoint(s))');
  }

  if (failed) process.exit(1);
}
