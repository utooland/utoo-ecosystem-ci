import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { round2 } from './stats.mjs';

const execFileAsync = promisify(execFile);
const DARWIN_MONITOR_PY = fileURLToPath(
  new URL('./monitors/darwin-rusage.py', import.meta.url),
);
export const MIB = 1024 * 1024;

export function parseLinuxProcStat(text) {
  if (!text) return null;
  const closeIdx = text.lastIndexOf(')');
  if (closeIdx === -1) return null;
  const fields = text.slice(closeIdx + 1).trim().split(/\s+/);
  // After comm): state(0), ppid(1), ..., utime(11), stime(12)
  if (fields.length < 13) return null;
  const ppid = Number(fields[1]);
  const utimeTicks = Number(fields[11]);
  const stimeTicks = Number(fields[12]);
  if (!Number.isFinite(ppid) || !Number.isFinite(utimeTicks) || !Number.isFinite(stimeTicks)) {
    return null;
  }
  return { ppid, utimeTicks, stimeTicks };
}

export function parseLinuxProcStatus(text) {
  if (!text) return { rssBytes: 0, hwmBytes: 0 };
  const rssMatch = text.match(/^VmRSS:\s+(\d+)\s+kB/m);
  const hwmMatch = text.match(/^VmHWM:\s+(\d+)\s+kB/m);
  return {
    rssBytes: rssMatch ? Number(rssMatch[1]) * 1024 : 0,
    hwmBytes: hwmMatch ? Number(hwmMatch[1]) * 1024 : 0,
  };
}

export function parseLinuxProcIo(text) {
  if (!text) return { logicalWritesBytes: 0, diskReadBytes: 0, diskWriteBytes: 0 };
  const readBytes = text.match(/^read_bytes:\s+(\d+)/m);
  const writeBytes = text.match(/^write_bytes:\s+(\d+)/m);
  const logicalWrite = text.match(/^wchar:\s+(\d+)/m);
  return {
    logicalWritesBytes: logicalWrite ? Number(logicalWrite[1]) : 0,
    diskReadBytes: readBytes ? Number(readBytes[1]) : 0,
    diskWriteBytes: writeBytes ? Number(writeBytes[1]) : 0,
  };
}

function tryReadUtf8(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function getLinuxDescendants(rootPid) {
  const children = new Map();
  const alive = new Set();
  const entries = (() => {
    try {
      return fs.readdirSync('/proc');
    } catch {
      return null;
    }
  })();
  if (!entries) return [];
  for (const name of entries) {
    if (!/^\d+$/.test(name)) continue;
    const pid = Number(name);
    const statText = tryReadUtf8(`/proc/${pid}/stat`);
    if (!statText) continue;
    const parsed = parseLinuxProcStat(statText);
    if (!parsed) continue;
    alive.add(pid);
    if (!children.has(parsed.ppid)) children.set(parsed.ppid, []);
    children.get(parsed.ppid).push(pid);
  }
  if (!alive.has(rootPid)) return [];
  const pids = [];
  const seen = new Set();
  const stack = [rootPid];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    pids.push(cur);
    const next = children.get(cur);
    if (next) stack.push(...next);
  }
  return pids;
}

function startLinuxMonitor(rootPid, sampleMs) {
  // Linux USER_HZ is typically 100 ticks/sec (10 ms per tick).
  const tickMs = 10;
  const seen = new Map();
  const samples = [];
  let prevWallMs = null;
  let prevCpuMs = null;
  let stopped = false;

  function sample() {
    const pids = getLinuxDescendants(rootPid);
    const nowMs = Date.now();
    let livePhys = 0;
    let liveRss = 0;
    let liveCount = 0;

    for (const pid of pids) {
      let statText = null;
      let statusText = null;
      let ioText = null;
      try {
        statText = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      } catch {
        continue;
      }
      try {
        statusText = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
      } catch {}
      try {
        ioText = fs.readFileSync(`/proc/${pid}/io`, 'utf8');
      } catch {}

      const stat = parseLinuxProcStat(statText);
      if (!stat) continue;
      const status = parseLinuxProcStatus(statusText);
      const io = parseLinuxProcIo(ioText);
      const row = {
        userMs: stat.utimeTicks * tickMs,
        sysMs: stat.stimeTicks * tickMs,
        physBytes: status.rssBytes,
        rssBytes: status.rssBytes,
        maxPhysBytes: status.hwmBytes,
        logicalWritesBytes: io.logicalWritesBytes,
        diskReadBytes: io.diskReadBytes,
        diskWriteBytes: io.diskWriteBytes,
        pageins: 0,
      };
      liveCount += 1;
      livePhys += row.physBytes;
      liveRss += row.rssBytes;
      const prev = seen.get(pid);
      if (!prev) {
        seen.set(pid, row);
      } else {
        seen.set(pid, {
          userMs: Math.max(prev.userMs, row.userMs),
          sysMs: Math.max(prev.sysMs, row.sysMs),
          physBytes: row.physBytes,
          rssBytes: row.rssBytes,
          maxPhysBytes: Math.max(prev.maxPhysBytes, row.maxPhysBytes),
          logicalWritesBytes: Math.max(prev.logicalWritesBytes, row.logicalWritesBytes),
          diskReadBytes: Math.max(prev.diskReadBytes, row.diskReadBytes),
          diskWriteBytes: Math.max(prev.diskWriteBytes, row.diskWriteBytes),
          pageins: 0,
        });
      }
    }

    let cumUser = 0;
    let cumSys = 0;
    let cumLogicalW = 0;
    let cumDiskR = 0;
    let cumDiskW = 0;
    for (const v of seen.values()) {
      cumUser += v.userMs;
      cumSys += v.sysMs;
      cumLogicalW += v.logicalWritesBytes;
      cumDiskR += v.diskReadBytes;
      cumDiskW += v.diskWriteBytes;
    }
    const cumCpu = cumUser + cumSys;
    const cpuPct =
      prevWallMs !== null && nowMs > prevWallMs
        ? round2(((cumCpu - prevCpuMs) / (nowMs - prevWallMs)) * 100)
        : null;
    prevWallMs = nowMs;
    prevCpuMs = cumCpu;

    samples.push({
      tEpochMs: nowMs,
      livePids: liveCount,
      physFootprintBytes: livePhys,
      rssBytes: liveRss,
      cpuUserMs: round2(cumUser),
      cpuSysMs: round2(cumSys),
      logicalWritesBytes: cumLogicalW,
      diskReadBytes: cumDiskR,
      diskWriteBytes: cumDiskW,
      pageins: 0,
      cpuPct,
    });
  }

  sample();
  const timer = setInterval(() => {
    if (!stopped) sample();
  }, sampleMs);

  return {
    platform: 'linux',
    async stop() {
      if (!stopped) {
        stopped = true;
        clearInterval(timer);
        sample();
      }
      const rows = [...seen.values()];
      return {
        totals: {
          seenPidCount: rows.length,
          sampleCount: samples.length,
          cpuUserMs: round2(rows.reduce((s, v) => s + v.userMs, 0)),
          cpuSysMs: round2(rows.reduce((s, v) => s + v.sysMs, 0)),
          cpuTotalMs: round2(rows.reduce((s, v) => s + v.userMs + v.sysMs, 0)),
          peakPhysFootprintBytes: Math.max(0, ...samples.map((s) => s.physFootprintBytes)),
          peakRssBytes: Math.max(0, ...samples.map((s) => s.rssBytes)),
          sumLifetimeMaxPhysBytes: rows.reduce((s, v) => s + v.maxPhysBytes, 0),
          logicalWritesBytes: rows.reduce((s, v) => s + v.logicalWritesBytes, 0),
          diskReadBytes: rows.reduce((s, v) => s + v.diskReadBytes, 0),
          diskWriteBytes: rows.reduce((s, v) => s + v.diskWriteBytes, 0),
          pageins: 0,
        },
        samples,
      };
    },
    kill() {
      stopped = true;
      clearInterval(timer);
    },
  };
}

async function startDarwinMonitor(rootPid, sampleMs) {
  const child = spawn('python3', [DARWIN_MONITOR_PY, String(rootPid), String(sampleMs)], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const ready = Promise.withResolvers();
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString();
    if (stdout.startsWith('READY\n')) {
      stdout = stdout.slice('READY\n'.length);
      ready.resolve();
    }
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code !== 0) {
        reject(new Error(`darwin-rusage.py exited ${signal ?? code}: ${stderr}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout.trim()));
      } catch (err) {
        reject(new Error(`Failed to parse darwin-rusage output: ${err.message}`));
      }
    });
  });

  // The first sample must precede navigation. Observe failures immediately,
  // even when a failed browser pass later cancels the sampler instead of stopping it.
  await Promise.race([
    ready.promise,
    done.then(() => { throw new Error('Darwin sampler exited before its first sample'); }),
  ]);
  return {
    platform: 'darwin',
    stop() {
      child.stdin.end();
      return done;
    },
    async kill() {
      if (child.exitCode === null) child.kill('SIGKILL');
      await done.catch(() => {});
    },
  };
}

export async function startProcessMonitor(rootPid, sampleMs = 250, platform = process.platform) {
  if (platform === 'darwin') return startDarwinMonitor(rootPid, sampleMs);
  if (platform === 'linux') return startLinuxMonitor(rootPid, sampleMs);
  return {
    platform,
    async stop() {
      return null;
    },
    kill() {},
  };
}

export async function findBrowserRootPid(runTag) {
  const pattern = `--bench-run-id=${runTag}`;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    try {
      const { stdout } = await execFileAsync('pgrep', ['-f', '--', pattern]);
      const pids = stdout
        .trim()
        .split(/\s+/)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0);
      if (pids.length > 0) {
        if (pids.length === 1) return pids[0];
        const { stdout: psOut } = await execFileAsync('ps', [
          '-o',
          'pid=,ppid=',
          '-p',
          pids.join(','),
        ]);
        const set = new Set(pids);
        for (const line of psOut.trim().split('\n')) {
          const [pid, ppid] = line.trim().split(/\s+/).map(Number);
          if (!set.has(ppid)) return pid;
        }
        return Math.min(...pids);
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Could not locate Chromium root PID for ${pattern}`);
}

export async function measureDirMiB(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return null;
  try {
    const { stdout } = await execFileAsync('du', ['-sk', path.resolve(dirPath)]);
    const kb = Number(stdout.trim().split(/\s+/)[0]);
    return Number.isFinite(kb) ? round2(kb / 1024) : null;
  } catch {
    return null;
  }
}

// Linear interpolation gives adjacent phases one shared boundary, even when
// both endpoints fall inside the same sampling interval.
function countersAt(samples, time) {
  const index = samples.findIndex(sample => sample.tEpochMs >= time);
  if (index < 0 || time < samples[0].tEpochMs) return null;
  const after = samples[index];
  if (after.tEpochMs === time) return key => after[key];
  const before = samples[index - 1];
  const fraction = (time - before.tEpochMs) / (after.tEpochMs - before.tEpochMs);
  return key => before[key] + fraction * (after[key] - before[key]);
}

export function computePhaseStats(samples, startMs, endMs) {
  const unavailable = { cpuMs: null, peakCpuPct: null, peakPhysMiB: null, logicalWritesMiB: null };
  if (!samples?.length || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return unavailable;
  }
  const start = countersAt(samples, startMs);
  const end = countersAt(samples, endMs);
  if (!start || !end) return unavailable;
  const delta = key => Math.max(0, end(key) - start(key));
  const user = delta('cpuUserMs');
  const sys = delta('cpuSysMs');
  const pageins = delta('pageins');
  // Memory is a gauge. A short phase can have no observed peak.
  const inside = samples.filter(s => s.tEpochMs >= startMs && s.tEpochMs <= endMs);
  const peakMiB = key => round2(inside.reduce((max, s) => Math.max(max, s[key]), -Infinity) / MIB);
  // cpuPct covers the interval ending at this sample. Its start must also be inside.
  let peakCpuPct = null;
  for (let i = 1; i < inside.length; i += 1) {
    const rate = inside[i].cpuPct;
    if (Number.isFinite(rate)) peakCpuPct = Math.max(peakCpuPct ?? 0, rate);
  }
  return {
    cpuMs: round2(user + sys),
    cpuUserMs: round2(user),
    cpuSysMs: round2(sys),
    peakCpuPct,
    peakPhysMiB: peakMiB('physFootprintBytes'),
    peakRssMiB: peakMiB('rssBytes'),
    logicalWritesMiB: round2(delta('logicalWritesBytes') / MIB),
    diskReadMiB: round2(delta('diskReadBytes') / MIB),
    diskWriteMiB: round2(delta('diskWriteBytes') / MIB),
    pageins: Number.isFinite(pageins) ? Math.round(pageins) : null,
  };
}

export async function collectBrowserMetrics(page, cdp) {
  // Walking OPFS allocates browser objects, especially on loose-file installs.
  let jsHeapUsedBytes = null;
  let jsHeapTotalBytes = null;
  try {
    const { metrics } = await cdp.send('Performance.getMetrics');
    for (const metric of metrics) {
      if (metric.name === 'JSHeapUsedSize') jsHeapUsedBytes = metric.value;
      if (metric.name === 'JSHeapTotalSize') jsHeapTotalBytes = metric.value;
    }
  } catch {}

  const opfs = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    let files = 0;
    let dirs = 0;
    let totalBytes = 0;
    let packFiles = 0;
    let tgzFiles = 0;
    async function walk(dir) {
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === 'directory') {
          dirs += 1;
          await walk(handle);
        } else {
          files += 1;
          if (name.endsWith('.pack')) packFiles += 1;
          if (name.endsWith('.tgz')) tgzFiles += 1;
          const file = await handle.getFile();
          totalBytes += file.size;
        }
      }
    }
    await walk(root);
    let estimate = { usage: 0, quota: 0 };
    try {
      const est = await navigator.storage.estimate();
      estimate = { usage: est.usage || 0, quota: est.quota || 0 };
    } catch {}
    return { files, dirs, totalBytes, packFiles, tgzFiles, estimate };
  });

  return { opfs, jsHeapUsedBytes, jsHeapTotalBytes };
}
