import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium, expect } from '@playwright/test';
import { buildScenario, prepareCheckout } from './candidate.mjs';
import { runScenarioFlow } from './scenarios.mjs';
import { compareSummaries, round2, summarizeRuns } from './stats.mjs';
import { createTarballCache } from './tarball-cache.mjs';
import {
  MIB,
  collectBrowserMetrics,
  computePhaseStats,
  findBrowserRootPid,
  measureDirMiB,
  startProcessMonitor,
} from './telemetry.mjs';

export function allocateFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : null;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

async function waitForServer(url, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Server did not become ready at ${url}`);
}

function startNextServer(cwd, port) {
  const child = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)],
    {
      cwd,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        CI: 'true',
        ECOSYSTEM_CI: 'true',
        NEXT_TELEMETRY_DISABLED: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  child.stderr.on('data', (chunk) => {
    const text = chunk.toString();
    if (text.trim()) process.stderr.write(`[next:${port}] ${text}`);
  });
  return child;
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    new Promise((resolve) => {
      setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 5000);
    }),
  ]);
}

function buildProxyOption(proxy, proxyBypass) {
  if (!proxy) return undefined;
  return proxyBypass ? { server: proxy, bypass: proxyBypass } : { server: proxy };
}

/**
 * Remove `/utooweb-demo/node_modules` inside a persistent OPFS profile without
 * booting Next.js or WASM, keeping `/stores` intact for `warm-store` runs and
 * leaving the preceding pass's `profileDiskMiB` measurement uncontaminated.
 */
async function clearOpfsNodeModules(profileDir, baseUrl, proxyOpt) {
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: true,
    ...(proxyOpt ? { proxy: proxyOpt } : {}),
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page.route('**/*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><body>stub</body></html>',
      });
    });
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      try {
        const projectDir = await root.getDirectoryHandle('utooweb-demo');
        await projectDir.removeEntry('node_modules', { recursive: true });
      } catch (err) {
        if (!err || err.name !== 'NotFoundError') throw err;
      }
    });
  } finally {
    await context.close();
  }
}

async function runBrowserPass({
  baseUrl,
  scenarioName,
  installMode,
  storage,
  network,
  tarballCache,
  proxy,
  proxyBypass,
  sampleMs,
  collectTelemetry,
  sharedProfileDir = null,
  installTimeoutMs = 5 * 60_000,
}) {
  const runTag = crypto.randomUUID();
  const proxyOpt = buildProxyOption(proxy, proxyBypass);
  const args = [`--bench-run-id=${runTag}`, '--enable-precise-memory-info'];
  const ownsProfileDir = storage === 'persistent' && !sharedProfileDir;
  let profileDir = sharedProfileDir;
  let browser = null;
  let context = null;
  let monitor = null;

  try {
    if (storage === 'persistent') {
      if (!profileDir) {
        profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'utoo-web-bench-'));
      }
      context = await chromium.launchPersistentContext(profileDir, {
        headless: true,
        viewport: { width: 1600, height: 1000 },
        ...(proxyOpt ? { proxy: proxyOpt } : {}),
        args,
      });
    } else {
      browser = await chromium.launch({
        headless: true,
        ...(proxyOpt ? { proxy: proxyOpt } : {}),
        args,
      });
      context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    }

    if (collectTelemetry && process.platform !== 'win32') {
      const rootPid = await findBrowserRootPid(runTag);
      monitor = startProcessMonitor(rootPid, sampleMs);
    }

    const cacheStats = { hits: 0, misses: 0 };
    const tgzUrls = [];
    if (network === 'cache' && tarballCache) {
      await context.route('**/*.tgz', async (route) => {
        const url = route.request().url();
        tgzUrls.push(url);
        const { response, hit } = await tarballCache.get(url);
        if (hit) cacheStats.hits += 1;
        else cacheStats.misses += 1;
        await route.fulfill(response);
      });
    }

    const page = context.pages()[0] ?? (await context.newPage());
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');

    if (installMode !== 'cold') {
      // Clear per-origin localStorage (e.g., Kanban tasks in utoo-repl-react-app)
      // while keeping OPFS (/stores & node_modules) intact.
      await cdp.send('Storage.clearDataForOrigin', {
        origin: new URL(baseUrl).origin,
        storageTypes: 'local_storage',
      });
    }

    const pageErrors = [];
    let tInstallStart = null;
    let tInstallDone = null;
    let monacoSyncMs = null;

    if (network !== 'cache') {
      page.on('request', (req) => {
        if (req.url().endsWith('.tgz')) tgzUrls.push(req.url());
      });
    }
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      const text = msg.text();
      if (tInstallStart === null && text.includes('Start to install dependencies.')) {
        tInstallStart = Date.now();
      }
      if (tInstallDone === null && text.includes('Finished to install dependencies')) {
        tInstallDone = Date.now();
      }
      const syncMatch = text.match(/\[Editor\] Synchronization finished in (\d+)ms/);
      if (syncMatch && monacoSyncMs === null) {
        monacoSyncMs = Number(syncMatch[1]);
      }
    });

    const tStart = Date.now();
    const [installation] = await Promise.all([
      page.waitForEvent('console', {
        predicate: (message) =>
          /Finished to install dependencies|Dependency installation failed:/.test(
            message.text(),
          ),
        timeout: installTimeoutMs,
      }),
      page.goto(baseUrl, { waitUntil: 'domcontentloaded' }),
    ]);
    expect(installation.text()).toContain('Finished to install dependencies');
    const tInstEnd = tInstallDone ?? Date.now();
    const tInstBeg = tInstallStart ?? tStart;

    const tDevClick = Date.now();
    const { devDoneMs, hmrStartMs, hmrDoneMs } = await runScenarioFlow(page, scenarioName);
    const totalMs = hmrDoneMs - tStart;

    // Stop process telemetry before walking OPFS so `getFile()` reads don't bias CPU/memory/I/O totals.
    let telemetry = {};
    if (monitor) {
      const captured = await monitor.stop();
      monitor = null;
      if (captured?.totals) {
        const { totals, samples } = captured;
        const installPhase = computePhaseStats(samples, tInstBeg, tInstEnd);
        const devPhase = computePhaseStats(samples, tDevClick, devDoneMs);
        const cpuPcts = samples.map((s) => s.cpuPct).filter((v) => typeof v === 'number');
        telemetry = {
          seenPidCount: totals.seenPidCount,
          sampleCount: totals.sampleCount,
          cpuUserMs: round2(totals.cpuUserMs),
          cpuSysMs: round2(totals.cpuSysMs),
          cpuTotalMs: round2(totals.cpuTotalMs),
          avgCpuPct: totalMs > 0 ? round2((totals.cpuTotalMs / totalMs) * 100) : null,
          peakCpuPct: cpuPcts.length ? round2(Math.max(...cpuPcts)) : null,
          installCpuMs: installPhase.cpuMs,
          devBuildCpuMs: devPhase.cpuMs,
          peakPhysFootprintMiB: round2(totals.peakPhysFootprintBytes / MIB),
          installPeakPhysMiB: installPhase.peakPhysMiB,
          devBuildPeakPhysMiB: devPhase.peakPhysMiB,
          peakRssMiB: round2(totals.peakRssBytes / MIB),
          logicalWritesMiB: round2(totals.logicalWritesBytes / MIB),
          installLogicalWritesMiB: installPhase.logicalWritesMiB,
          devBuildLogicalWritesMiB: devPhase.logicalWritesMiB,
          diskWriteMiB: round2(totals.diskWriteBytes / MIB),
          diskReadMiB: round2(totals.diskReadBytes / MIB),
          pageins: totals.pageins,
        };
      }
    }

    const { opfs, jsHeapUsedBytes, jsHeapTotalBytes } = await collectBrowserMetrics(page, cdp);
    expect(pageErrors).toEqual([]);

    if (installMode === 'warm' || installMode === 'warm-store') {
      if (tgzUrls.length > 0) {
        throw new Error(
          `Expected 0 .tgz requests during "${installMode}" pass, got ${tgzUrls.length}: ${tgzUrls.slice(0, 5).join(', ')}`,
        );
      }
    }

    await context.close();
    context = null;
    if (browser) {
      await browser.close();
      browser = null;
    }

    const profileDiskMiB = profileDir ? await measureDirMiB(profileDir) : null;

    return {
      installMode,
      tgzRequests: tgzUrls.length,
      wasmInitMs: tInstBeg - tStart,
      installMs: tInstEnd - tInstBeg,
      devBuildMs: devDoneMs - tDevClick,
      monacoSyncMs,
      hmrMs: hmrDoneMs - hmrStartMs,
      totalMs,
      jsHeapUsedMiB: round2(jsHeapUsedBytes / MIB),
      jsHeapTotalMiB: round2(jsHeapTotalBytes / MIB),
      opfsFiles: opfs.files,
      opfsDirs: opfs.dirs,
      opfsBytesMiB: round2(opfs.totalBytes / MIB),
      opfsPackFiles: opfs.packFiles,
      opfsTgzFiles: opfs.tgzFiles,
      storageEstimateMiB: round2(opfs.estimate.usage / MIB),
      profileDiskMiB,
      cacheStats,
      pageErrors,
      ...telemetry,
    };
  } finally {
    if (monitor) monitor.kill();
    if (context) {
      try {
        await context.close();
      } catch {}
    }
    if (browser) {
      try {
        await browser.close();
      } catch {}
    }
    if (ownsProfileDir && profileDir) {
      fs.rmSync(profileDir, { recursive: true, force: true });
    }
  }
}

export function planModeExecution(installModes) {
  const needsWarm = installModes.some((mode) => mode !== 'cold');
  const seedWarmProfile = needsWarm && installModes[0] !== 'cold';
  const steps = installModes.map((mode) => ({
    mode,
    useSharedProfile: needsWarm && !(mode === 'cold' && seedWarmProfile),
  }));
  return { needsWarm, seedWarmProfile, steps };
}

async function runTargetModes({
  baseUrl,
  scenarioName,
  installModes,
  storage,
  network,
  tarballCache,
  proxy,
  proxyBypass,
  sampleMs,
  installTimeoutMs = 5 * 60_000,
}) {
  const plan = planModeExecution(installModes);
  const sharedProfileDir =
    storage === 'persistent' && plan.needsWarm
      ? fs.mkdtempSync(path.join(os.tmpdir(), 'utoo-web-bench-'))
      : null;
  const proxyOpt = buildProxyOption(proxy, proxyBypass);
  const results = {};

  try {
    // Seed the profile with an unmeasured cold pass when warm modes run before cold (or without cold).
    if (plan.seedWarmProfile && sharedProfileDir) {
      await runBrowserPass({
        baseUrl,
        scenarioName,
        installMode: 'cold',
        storage,
        network,
        tarballCache,
        proxy,
        proxyBypass,
        sampleMs,
        collectTelemetry: false,
        sharedProfileDir,
        installTimeoutMs,
      });
    }

    for (const step of plan.steps) {
      const { mode, useSharedProfile } = step;
      if (mode === 'warm-store' && sharedProfileDir) {
        await clearOpfsNodeModules(sharedProfileDir, baseUrl, proxyOpt);
      }

      const run = await runBrowserPass({
        baseUrl,
        scenarioName,
        installMode: mode,
        storage,
        network,
        tarballCache,
        proxy,
        proxyBypass,
        sampleMs,
        collectTelemetry: true,
        sharedProfileDir: useSharedProfile ? sharedProfileDir : null,
        installTimeoutMs,
      });

      if (mode === 'cold' && tarballCache) {
        expect(run.cacheStats.misses).toBe(0);
      }
      results[mode] = run;
    }

    return results;
  } finally {
    if (sharedProfileDir) {
      fs.rmSync(sharedProfileDir, { recursive: true, force: true });
    }
  }
}

function flushJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function formatRunLine(suite, mode, round, totalRounds, label, run) {
  const cpu = run.cpuTotalMs !== undefined ? `${run.cpuTotalMs}ms` : 'n/a';
  const phys = run.peakPhysFootprintMiB !== undefined ? `${run.peakPhysFootprintMiB}MiB` : 'n/a';
  const logW = run.logicalWritesMiB !== undefined ? `${run.logicalWritesMiB}MiB` : 'n/a';
  const disk = run.profileDiskMiB !== null ? `${run.profileDiskMiB}MiB` : 'n/a';
  return (
    `[${suite}][${mode}] R${round}/${totalRounds} ${label}: inst=${run.installMs}ms dev=${run.devBuildMs}ms ` +
    `hmr=${run.hmrMs}ms tot=${run.totalMs}ms tgz=${run.tgzRequests} cpu=${cpu} physPeak=${phys} ` +
    `logW=${logW} disk=${disk} opfs=${run.opfsFiles}f/${run.opfsBytesMiB}MiB`
  );
}

export async function runBenchmark(options) {
  const installModes = options.installModes ?? ['cold', 'warm'];
  const installTimeoutMs = options.installTimeoutMs ?? 5 * 60_000;
  const resultsPath = path.join(options.outDir, 'results.json');
  const workspace = options.workspace;

  const candidateMeta = await prepareCheckout({
    checkoutDir: path.join(workspace, 'candidate'),
    candidate: options.candidate,
    repository: options.repository,
    ref: options.ref,
    gitReference: options.gitReference,
    keep: options.keep,
  });

  const baselineMeta = options.baseline
    ? await prepareCheckout({
        checkoutDir: path.join(workspace, 'baseline'),
        candidate: options.baseline,
        repository: options.repository,
        ref: options.ref,
        gitReference: options.gitReference,
        keep: options.keep,
      })
    : null;

  const report = {
    schemaVersion: 2,
    createdAt: new Date().toISOString(),
    environment: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      cpus: os.cpus().length,
      totalMemGiB: round2(os.totalmem() / (1024 * 1024 * 1024)),
      osRelease: os.release(),
    },
    config: {
      suites: options.suites,
      installModes,
      rounds: options.rounds,
      storage: options.storage,
      network: options.network,
      sampleMs: options.sampleMs,
      installTimeoutMs,
      mode: baselineMeta ? 'ab' : 'single',
    },
    targets: {
      baseline: baselineMeta,
      candidate: candidateMeta,
    },
    suites: {},
  };

  flushJson(resultsPath, report);

  for (const suiteName of options.suites) {
    console.log(`\n=== Preparing scenario: ${suiteName} (${installModes.join(', ')}) ===`);
    await buildScenario(candidateMeta.checkoutDir, suiteName);
    if (baselineMeta) {
      await buildScenario(baselineMeta.checkoutDir, suiteName);
    }

    const candPort = await allocateFreePort();
    const basePort = baselineMeta ? await allocateFreePort() : null;
    const candProc = startNextServer(candidateMeta.checkoutDir, candPort);
    const baseProc = baselineMeta ? startNextServer(baselineMeta.checkoutDir, basePort) : null;
    const candUrl = `http://127.0.0.1:${candPort}`;
    const baseUrl = baselineMeta ? `http://127.0.0.1:${basePort}` : null;

    try {
      const waitList = [waitForServer(candUrl)];
      if (baseUrl) waitList.push(waitForServer(baseUrl));
      await Promise.all(waitList);

      const tarballCache =
        options.network === 'cache'
          ? createTarballCache({ proxy: options.proxy, proxyBypass: options.proxyBypass })
          : null;

      if (tarballCache) {
        console.log(`[${suiteName}] Warming tarball cache...`);
        await runBrowserPass({
          baseUrl: candUrl,
          scenarioName: suiteName,
          installMode: 'cold',
          storage: options.storage,
          network: options.network,
          tarballCache,
          proxy: options.proxy,
          proxyBypass: options.proxyBypass,
          sampleMs: options.sampleMs,
          collectTelemetry: false,
          installTimeoutMs,
        });
        console.log(`[${suiteName}] Tarball cache ready (${tarballCache.size()} tarballs).`);
      }

      const modes = {};
      for (const mode of installModes) {
        modes[mode] = {
          baseline: [],
          candidate: [],
          baselineSummary: null,
          candidateSummary: null,
          comparison: null,
        };
      }
      const suiteResult = {
        suite: suiteName,
        tarballsCached: tarballCache ? tarballCache.size() : null,
        modes,
      };
      report.suites[suiteName] = suiteResult;

      for (let round = 1; round <= options.rounds; round += 1) {
        if (baseUrl) {
          const baseRuns = await runTargetModes({
            baseUrl,
            scenarioName: suiteName,
            installModes,
            storage: options.storage,
            network: options.network,
            tarballCache,
            proxy: options.proxy,
            proxyBypass: options.proxyBypass,
            sampleMs: options.sampleMs,
            installTimeoutMs,
          });
          for (const mode of installModes) {
            modes[mode].baseline.push(baseRuns[mode]);
            console.log(formatRunLine(suiteName, mode, round, options.rounds, 'BASE', baseRuns[mode]));
          }
        }

        const candRuns = await runTargetModes({
          baseUrl: candUrl,
          scenarioName: suiteName,
          installModes,
          storage: options.storage,
          network: options.network,
          tarballCache,
          proxy: options.proxy,
          proxyBypass: options.proxyBypass,
          sampleMs: options.sampleMs,
          installTimeoutMs,
        });
        for (const mode of installModes) {
          modes[mode].candidate.push(candRuns[mode]);
          console.log(formatRunLine(suiteName, mode, round, options.rounds, 'CAND', candRuns[mode]));
          modes[mode].baselineSummary = modes[mode].baseline.length
            ? summarizeRuns(modes[mode].baseline)
            : null;
          modes[mode].candidateSummary = summarizeRuns(modes[mode].candidate);
          modes[mode].comparison = compareSummaries(
            modes[mode].baselineSummary,
            modes[mode].candidateSummary,
          );
        }

        flushJson(resultsPath, report);
      }
    } finally {
      await Promise.all([stopServer(candProc), stopServer(baseProc)]);
    }
  }

  return report;
}
