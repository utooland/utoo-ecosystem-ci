import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSummaries, summarizeMetric, summarizeRuns } from '../src/bench/stats.mjs';
import { computePhaseStats } from '../src/bench/telemetry.mjs';

test('computes mean, quantiles, min, max, and stddev accurately', () => {
  const stats = summarizeMetric([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  assert.equal(stats.n, 10);
  assert.equal(stats.mean, 55);
  assert.equal(stats.p50, 50);
  assert.equal(stats.p90, 90);
  assert.equal(stats.p95, 100);
  assert.equal(stats.min, 10);
  assert.equal(stats.max, 100);
  assert.equal(stats.stddev, 28.72);
  assert.equal(summarizeMetric([null, undefined, Number.NaN]), null);
});

test('computes A/B delta, percent change, and speedup', () => {
  const base = summarizeRuns([{ installMs: 1000, opfsFiles: 1000 }, { installMs: 1200, opfsFiles: 1000 }], ['installMs', 'opfsFiles']);
  const cand = summarizeRuns([{ installMs: 100, opfsFiles: 100 }, { installMs: 120, opfsFiles: 100 }], ['installMs', 'opfsFiles']);
  const cmp = compareSummaries(base, cand, ['installMs', 'opfsFiles']);
  assert.equal(cmp.installMs.delta, -990);
  assert.equal(cmp.installMs.pct, -90);
  assert.equal(cmp.installMs.speedup, 10);
  assert.equal(cmp.opfsFiles.pct, -90);
});

test('slices phase stats from process-tree samples', () => {
  const samples = [
    { tEpochMs: 1000, cpuUserMs: 100, cpuSysMs: 50, physFootprintBytes: 200 * 1024 * 1024, logicalWritesBytes: 10 * 1024 * 1024 },
    { tEpochMs: 1250, cpuUserMs: 250, cpuSysMs: 100, physFootprintBytes: 500 * 1024 * 1024, logicalWritesBytes: 60 * 1024 * 1024 },
    { tEpochMs: 1500, cpuUserMs: 400, cpuSysMs: 150, physFootprintBytes: 350 * 1024 * 1024, logicalWritesBytes: 110 * 1024 * 1024 },
  ];
  const phase = computePhaseStats(samples, 1050, 1480);
  assert.equal(phase.cpuMs, 400);
  assert.equal(phase.peakPhysMiB, 500);
  assert.equal(phase.logicalWritesMiB, 100);
});
