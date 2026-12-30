import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCurlArgs, shouldBypassProxy } from '../src/bench/tarball-cache.mjs';
import {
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

test('collects live process CPU and memory telemetry on current OS', async () => {
  if (process.platform !== 'darwin' && process.platform !== 'linux') return;
  const monitor = startProcessMonitor(process.pid, 50);
  await new Promise((resolve) => setTimeout(resolve, 120));
  const result = await monitor.stop();
  assert.ok(result && result.totals);
  assert.ok(result.totals.seenPidCount >= 1);
  assert.ok(result.totals.sampleCount >= 2);
  assert.ok(result.totals.cpuTotalMs > 0);
  assert.ok(result.totals.peakPhysFootprintBytes > 0);
});
