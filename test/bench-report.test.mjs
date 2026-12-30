import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseBenchArgs, runBenchCli } from '../src/bench/cli.mjs';
import { renderHtml, renderMarkdown } from '../src/bench/report.mjs';
import { compareSummaries, summarizeRuns } from '../src/bench/stats.mjs';

function makeSampleReport(mode = 'ab', multiMode = true) {
  const coldBase = [
    { installMs: 10000, devBuildMs: 2000, hmrMs: 500, totalMs: 13000, tgzRequests: 177, cpuTotalMs: 50000, peakPhysFootprintMiB: 1500, logicalWritesMiB: 400, profileDiskMiB: 200, opfsFiles: 10000, opfsDirs: 1000, opfsBytesMiB: 110, storageEstimateMiB: 112 },
  ];
  const coldCand = [
    { installMs: 1000, devBuildMs: 1800, hmrMs: 300, totalMs: 3500, tgzRequests: 177, cpuTotalMs: 25000, peakPhysFootprintMiB: 1100, logicalWritesMiB: 150, profileDiskMiB: 140, opfsFiles: 300, opfsDirs: 400, opfsBytesMiB: 98, storageEstimateMiB: 99 },
  ];
  const warmBase = [
    { installMs: 1200, devBuildMs: 1500, hmrMs: 400, totalMs: 3400, tgzRequests: 0, cpuTotalMs: 12000, peakPhysFootprintMiB: 900, logicalWritesMiB: 40, profileDiskMiB: 200, opfsFiles: 10000, opfsDirs: 1000, opfsBytesMiB: 110, storageEstimateMiB: 112 },
  ];
  const warmCand = [
    { installMs: 200, devBuildMs: 1300, hmrMs: 250, totalMs: 2000, tgzRequests: 0, cpuTotalMs: 7000, peakPhysFootprintMiB: 800, logicalWritesMiB: 20, profileDiskMiB: 140, opfsFiles: 300, opfsDirs: 400, opfsBytesMiB: 98, storageEstimateMiB: 99 },
  ];
  const makeMode = (baseRuns, candRuns) => {
    const baseSummary = mode === 'ab' ? summarizeRuns(baseRuns) : null;
    const candSummary = summarizeRuns(candRuns);
    return {
      baseline: mode === 'ab' ? baseRuns : [],
      candidate: candRuns,
      baselineSummary: baseSummary,
      candidateSummary: candSummary,
      comparison: mode === 'ab' ? compareSummaries(baseSummary, candSummary) : null,
    };
  };
  const cold = makeMode(coldBase, coldCand);
  const warm = makeMode(warmBase, warmCand);

  return {
    schemaVersion: multiMode ? 2 : 1,
    createdAt: '2026-12-28T00:00:00.000Z',
    environment: { platform: 'darwin', arch: 'arm64', node: 'v22.22.2', cpus: 10, totalMemGiB: 32, osRelease: '24.0.0' },
    config: {
      suites: ['utoo-repl'],
      installModes: multiMode ? ['cold', 'warm'] : ['cold'],
      rounds: 1,
      storage: 'persistent',
      network: 'cache',
      sampleMs: 250,
      mode,
    },
    targets: {
      baseline: mode === 'ab' ? { label: '1.5.18-beta.3', version: '1.5.18-beta.3', wasmBytes: 34000000, tarballBytes: null } : null,
      candidate: { label: 'cand<script>.tgz', version: '0.0.1', wasmBytes: 34100000, tarballBytes: 11300000 },
    },
    suites: {
      'utoo-repl': multiMode
        ? { suite: 'utoo-repl', tarballsCached: 177, modes: { cold, warm } }
        : { suite: 'utoo-repl', tarballsCached: 177, ...cold },
    },
  };
}

test('renders multi-mode Markdown and HTML reports with Overview and escaping', () => {
  const abReport = makeSampleReport('ab', true);
  abReport.config.replCommit = '0123456789abcdef0123456789abcdef01234567';
  const md = renderMarkdown(abReport);
  assert.match(md, /## Overview/);
  assert.match(md, /\[cold\]/);
  assert.match(md, /\[warm\]/);
  assert.match(md, /-90\.0% \(10\.00×\)/);

  const html = renderHtml(abReport);
  for (const output of [md, html]) {
    assert.ok(output.includes(abReport.config.replCommit));
    assert.match(output, /Complete · 4\/4 samples recorded/);
    assert.match(output, /Rounds 1\/1/);
    assert.match(output, /Baseline n=1.*Candidate n=1/);
    assert.doesNotMatch(output, /INCOMPLETE/);
  }
  assert.match(html, /<!doctype html>/);
  assert.match(html, /Overview/);
  assert.match(html, /\.tgz Reqs/);
  assert.ok(!html.includes('<script>.tgz'));
  assert.ok(html.includes('&lt;script&gt;.tgz'));

  const legacyMd = renderMarkdown(makeSampleReport('ab', false));
  assert.match(legacyMd, /\[cold\]/);
  assert.match(legacyMd, /10\.00×/);

  const singleMd = renderMarkdown(makeSampleReport('single', true));
  assert.match(singleMd, /\| Group \| Metric \| Mean \| P50 \| P90 \| Min \| Max \|/);
  const singleHtml = renderHtml(makeSampleReport('single', true));
  assert.match(singleHtml, /Min–Max/);
});

test('withholds comparisons for partial reports, including unstarted modes and suites', () => {
  const report = makeSampleReport();
  report.config.rounds = 10;
  report.config.suites.push('utoo-repl-evjs');
  const { modes } = report.suites['utoo-repl'];
  modes.cold.baseline.push(modes.cold.baseline[0]);
  delete modes.warm;
  for (const output of [renderMarkdown(report), renderHtml(report)]) {
    assert.match(output, /INCOMPLETE · 3\/80 samples recorded/);
    assert.match(output, /Rounds 1\/10/);
    assert.match(output, /Baseline n=2.*Candidate n=1/);
    assert.match(output, /utoo-repl-evjs/);
    assert.match(output, /Rounds 0\/10/);
    assert.doesNotMatch(output, /×|-90(?:\.0)?%/);
  }
  // Rendering a partial checkpoint must not mutate stored results.
  assert.equal(modes.cold.comparison.installMs.speedup, 10);
});

test('--report-only preserves diagnostics but fails for a run interrupted before its first sample', async context => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'utoo-bench-evidence-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const report = makeSampleReport('single');
  report.suites = {};
  const input = path.join(dir, 'results.json');
  fs.writeFileSync(input, JSON.stringify(report));
  await assert.rejects(runBenchCli(parseBenchArgs(['--report-only', input, '--out', dir])), /incomplete/i);
  for (const name of ['summary.md', 'report.html']) {
    const output = fs.readFileSync(path.join(dir, name), 'utf8');
    assert.match(output, /INCOMPLETE · 0\/2 samples recorded/);
    assert.match(output, /Candidate n=0/);
    assert.doesNotMatch(output, /Baseline n=/);
  }
});

test('supports --report-only roundtrip', async (context) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'utoo-bench-report-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const inputJson = path.join(dir, 'results.json');
  const outDir = path.join(dir, 'out');
  fs.writeFileSync(inputJson, JSON.stringify(makeSampleReport('ab'), null, 2));

  context.mock.method(console, 'log', () => {});
  await runBenchCli(parseBenchArgs(['--report-only', inputJson, '--out', outDir]));
  assert.ok(fs.existsSync(path.join(outDir, 'summary.md')));
  assert.ok(fs.existsSync(path.join(outDir, 'report.html')));
});
