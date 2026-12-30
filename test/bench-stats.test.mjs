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
  assert.equal(phase.cpuMs, 344);
  assert.equal(phase.peakPhysMiB, 500);
  assert.equal(phase.logicalWritesMiB, 86);
});

test('adjacent short phases split cumulative counters without counting startup twice', () => {
  const samples = [0, 250, 500].map(t => ({
    tEpochMs: t,
    cpuUserMs: 2000 + t * 0.8,
    cpuSysMs: 400 + t * 0.2,
    logicalWritesBytes: (500 + t) * 1024 * 1024,
    diskReadBytes: (50 + t * 2) * 1024 * 1024,
    diskWriteBytes: (70 + t * 3) * 1024 * 1024,
    physFootprintBytes: (t === 250 ? 100 : 500) * 1024 * 1024,
    rssBytes: (t === 250 ? 200 : 800) * 1024 * 1024,
    pageins: 100 + t,
  }));
  const install = computePhaseStats(samples, 100, 110);
  const dev = computePhaseStats(samples, 110, 300);
  const total = computePhaseStats(samples, 100, 300);
  assert.equal(install.cpuMs, 10);
  assert.equal(install.logicalWritesMiB, 10);
  assert.equal(install.peakPhysMiB, null);
  assert.equal(dev.cpuMs, 190);
  assert.equal(dev.logicalWritesMiB, 190);
  assert.equal(total.cpuMs, install.cpuMs + dev.cpuMs);
  assert.equal(total.cpuUserMs, 160);
  assert.equal(total.cpuSysMs, 40);
  assert.equal(total.diskReadMiB, 400);
  assert.equal(total.diskWriteMiB, 600);
  assert.equal(total.peakPhysMiB, 100);
  assert.equal(total.peakRssMiB, 200);
  assert.equal(total.pageins, 200);
  assert.equal(computePhaseStats(samples, 250, 250).cpuMs, 0);
  assert.equal(computePhaseStats(samples, null, 250).cpuMs, null);
  assert.equal(computePhaseStats([], 100, 110).cpuMs, null);
});

test('peak CPU excludes intervals crossing navigation or HMR completion', () => {
  const samples = [null, 900, 120, 180, 1100].map((cpuPct, i) => ({
    tEpochMs: i * 250, cpuPct,
  }));
  // The two highest rates include setup or teardown work outside [100, 900].
  assert.equal(computePhaseStats(samples, 100, 900).peakCpuPct, 180);
  assert.equal(computePhaseStats(samples, 250, 500).peakCpuPct, 120);
  assert.equal(computePhaseStats(samples, 300, 650).peakCpuPct, null);
  assert.equal(computePhaseStats(samples, 0, 1000).peakCpuPct, 1100);
});
