import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { buildCurlArgs, createTarballCache, isTarballUrl, shouldBypassProxy } from '../src/bench/tarball-cache.mjs';
import {
  collectBrowserMetrics,
  parseLinuxProcIo,
  parseLinuxProcStat,
  parseLinuxProcStatus,
  startProcessMonitor,
} from '../src/bench/telemetry.mjs';

test('parses Linux /proc/<pid> stat, status, and io payloads', () => {
  const stat = '42 (chrome (worker)) S 1 42 42 0 -1 4194304 100 0 0 0 123 45 0 0 20 0 1 0';
  assert.deepEqual(parseLinuxProcStat(stat), { ppid: 1, utimeTicks: 123, stimeTicks: 45 });

  const status = 'Name:\tchrome\nVmHWM:\t   20480 kB\nVmRSS:\t   10240 kB\n';
  assert.deepEqual(parseLinuxProcStatus(status), {
    rssBytes: 10240 * 1024,
    hwmBytes: 20480 * 1024,
  });

  const io = 'rchar: 500\nwchar: 4096\nread_bytes: 2048\nwrite_bytes: 8192\n';
  assert.deepEqual(parseLinuxProcIo(io), {
    logicalWritesBytes: 4096,
    diskReadBytes: 2048,
    diskWriteBytes: 8192,
  });
});

test('matches proxy bypass rules and builds argument-based curl flags', () => {
  assert.equal(shouldBypassProxy('https://cdn.npmmirror.com/pkg.tgz', ['*.npmmirror.com']), true);
  assert.equal(shouldBypassProxy('https://registry.npmjs.org/pkg.tgz', ['*.npmmirror.com']), false);
  assert.deepEqual(
    buildCurlArgs('https://cdn.npmmirror.com/pkg.tgz', {
      proxy: 'http://127.0.0.1:7890',
      proxyBypass: '*.npmmirror.com',
      timeoutSec: 30,
    }),
    ['--noproxy', '*', '-fsSL', '--max-time', '30', 'https://cdn.npmmirror.com/pkg.tgz'],
  );
  assert.deepEqual(
    buildCurlArgs('https://registry.npmjs.org/pkg.tgz', {
      proxy: 'http://127.0.0.1:7890',
      proxyBypass: '*.npmmirror.com',
      timeoutSec: 30,
    }),
    ['-x', 'http://127.0.0.1:7890', '-fsSL', '--max-time', '30', 'https://registry.npmjs.org/pkg.tgz'],
  );
});

test('live requests and cache routing both recognize tarballs by pathname', async context => {
  const route = context.mock.fn();
  await createTarballCache().installRoute({ route });
  const [matches] = route.mock.calls[0].arguments;
  for (const [path, expected] of [['pkg.tgz', true], ['pkg.tgz?x=warm', true], ['meta?file=pkg.tgz', false]]) {
    const url = `https://example.com/${path}`;
    assert.equal(isTarballUrl(url), expected);
    assert.equal(matches(new URL(url)), expected);
  }
});

test('reads JS heap before traversing OPFS', async () => {
  let walked = false;
  const page = { evaluate: async () => { walked = true; return { files: 100 }; } };
  const cdp = { send: async () => ({
    metrics: [{ name: 'JSHeapUsedSize', value: walked ? 9000 : 1000 }],
  }) };
  const result = await collectBrowserMetrics(page, cdp);
  assert.equal(result.jsHeapUsedBytes, 1000);
  assert.equal(result.jsHeapTotalBytes, null);
  assert.equal(result.opfs.files, 100);
});

const missingPython = process.platform === 'darwin' && spawnSync('python3', ['--version']).status !== 0;

test('collects live process CPU and memory telemetry on current OS', async context => {
  if (process.platform !== 'darwin' && process.platform !== 'linux') return;
  if (missingPython) return context.skip('macOS sampling requires python3');
  const monitor = await startProcessMonitor(process.pid, 50);
  const started = Date.now();
  await new Promise((resolve) => setTimeout(resolve, 120));
  const result = await monitor.stop();
  assert.ok(result && result.totals);
  assert.ok(result.samples[0].tEpochMs <= started);
  assert.ok(result.totals.seenPidCount >= 1);
  assert.ok(result.totals.sampleCount >= 2);
  assert.ok(result.totals.cpuTotalMs > 0);
  assert.ok(result.totals.peakPhysFootprintBytes > 0);
});

test('cancelling telemetry does not replace the original benchmark failure', async context => {
  if (missingPython) return context.skip('macOS sampling requires python3');
  const monitor = await startProcessMonitor(process.pid, 50);
  const timeout = new Error('install timed out');
  await assert.rejects(async () => {
    try {
      throw timeout;
    } finally {
      await monitor.kill();
    }
  }, error => error === timeout);
});
