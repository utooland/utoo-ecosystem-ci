import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { normalizePackageSpec, normalizeWebCandidateSpec } from './candidate.mjs';
import { renderHtml, renderMarkdown, reportProgress } from './report.mjs';
import { runBenchmark } from './runner.mjs';
import {
  SCENARIO_NAMES,
  SCENARIOS,
  resolveInstallModes,
  resolveScenarios,
} from './scenarios.mjs';

function defaultOutDir() {
  const stamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d+Z$/, 'Z');
  return path.resolve('bench-reports', stamp);
}

export function parseBenchArgs(argv) {
  const options = {
    suite: 'all',
    installMode: 'cold,warm',
    rounds: 3,
    storage: 'persistent',
    network: 'cache',
    sampleMs: 250,
    installTimeoutMs: 5 * 60_000,
    workspace: path.resolve('workspace/bench-web'),
    outDir: defaultOutDir(),
    repository: 'utooland/utoo-repl',
    ref: 'main',
    keep: false,
    dryRun: false,
    list: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--keep') { options.keep = true; continue; }
    if (arg === '--dry-run') { options.dryRun = true; continue; }
    if (arg === '--list') { options.list = true; continue; }

    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`Option ${arg} requires a value`);
    }
    i += 1;

    switch (arg) {
      case '--suite': options.suite = value; break;
      case '--install-mode': options.installMode = value; break;
      case '--baseline': options.baseline = value; break;
      case '--candidate': options.candidate = value; break;
      case '--pack-shared': options.packShared = value; break;
      case '--rounds': options.rounds = Number(value); break;
      case '--storage': options.storage = value; break;
      case '--network': options.network = value; break;
      case '--proxy': options.proxy = value; break;
      case '--proxy-bypass': options.proxyBypass = value; break;
      case '--sample-ms': options.sampleMs = Number(value); break;
      case '--install-timeout-ms': options.installTimeoutMs = Number(value); break;
      case '--workspace': options.workspace = path.resolve(value); break;
      case '--out': options.outDir = path.resolve(value); break;
      case '--repo': options.repository = value; break;
      case '--ref': options.ref = value; break;
      case '--git-reference': options.gitReference = path.resolve(value); break;
      case '--report-only': options.reportOnly = path.resolve(value); break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

export function validateBenchOptions(rawOptions, cwd = process.cwd()) {
  if (rawOptions.list) return rawOptions;
  if (rawOptions.reportOnly) {
    if (!fs.existsSync(rawOptions.reportOnly)) {
      throw new Error(`Results JSON does not exist: ${rawOptions.reportOnly}`);
    }
    return rawOptions;
  }

  const suites = resolveScenarios(rawOptions.suite);
  const installModes = resolveInstallModes(rawOptions.installMode);
  if (!rawOptions.candidate) {
    throw new Error('Missing required --candidate <version|dist-tag|path-to-tgz>');
  }
  if (!Number.isInteger(rawOptions.rounds) || rawOptions.rounds < 1) {
    throw new Error(`Invalid --rounds value: ${rawOptions.rounds}`);
  }
  if (!['persistent', 'memory'].includes(rawOptions.storage)) {
    throw new Error(`Invalid --storage value: ${rawOptions.storage} (expected persistent or memory)`);
  }
  if (
    rawOptions.storage === 'memory' &&
    installModes.some((mode) => mode !== 'cold')
  ) {
    throw new Error('Warm install modes require --storage persistent');
  }
  if (!['cache', 'live'].includes(rawOptions.network)) {
    throw new Error(`Invalid --network value: ${rawOptions.network} (expected cache or live)`);
  }
  if (!Number.isInteger(rawOptions.sampleMs) || rawOptions.sampleMs < 20) {
    throw new Error(`Invalid --sample-ms value: ${rawOptions.sampleMs}`);
  }
  if (!Number.isInteger(rawOptions.installTimeoutMs) || rawOptions.installTimeoutMs < 1000) {
    throw new Error(`Invalid --install-timeout-ms value: ${rawOptions.installTimeoutMs}`);
  }

  return {
    ...rawOptions,
    suites,
    installModes,
    candidate: normalizeWebCandidateSpec(rawOptions.candidate, cwd),
    candidatePackShared: rawOptions.packShared
      ? normalizePackageSpec(rawOptions.packShared, '@utoo/pack-shared', cwd)
      : null,
    baseline: rawOptions.baseline
      ? normalizeWebCandidateSpec(rawOptions.baseline, cwd)
      : null,
  };
}

function writeReports(outDir, report) {
  fs.mkdirSync(outDir, { recursive: true });
  const mdPath = path.join(outDir, 'summary.md');
  const htmlPath = path.join(outDir, 'report.html');
  fs.writeFileSync(mdPath, renderMarkdown(report));
  fs.writeFileSync(htmlPath, renderHtml(report));
  return { mdPath, htmlPath };
}

export async function runBenchCli(rawOptions, cwd = process.cwd()) {
  const options = validateBenchOptions(rawOptions, cwd);

  if (options.list) {
    for (const name of SCENARIO_NAMES) {
      console.log(`${name}\t${SCENARIOS[name].description}`);
    }
    return;
  }

  if (options.reportOnly) {
    const report = JSON.parse(fs.readFileSync(options.reportOnly, 'utf8'));
    const { mdPath, htmlPath } = writeReports(options.outDir, report);
    console.log(`Generated reports:\n- ${mdPath}\n- ${htmlPath}`);
    const { complete, status } = reportProgress(report);
    if (!complete) throw new Error(`${status}. Reports contain partial measurements only.`);
    return;
  }

  if (options.dryRun) {
    console.log(
      JSON.stringify(
        {
          mode: options.baseline ? 'ab' : 'single',
          suites: options.suites,
          installModes: options.installModes,
          rounds: options.rounds,
          storage: options.storage,
          network: options.network,
          sampleMs: options.sampleMs,
          installTimeoutMs: options.installTimeoutMs,
          proxy: options.proxy ?? null,
          proxyBypass: options.proxyBypass ?? null,
          repository: options.repository,
          ref: options.ref,
          workspace: options.workspace,
          outDir: options.outDir,
          baseline: options.baseline,
          candidate: options.candidate,
          candidatePackShared: options.candidatePackShared,
        },
        null,
        2,
      ),
    );
    return;
  }

  const report = await runBenchmark(options);
  const { mdPath, htmlPath } = writeReports(options.outDir, report);
  console.log(`\nReports written:\n- ${path.join(options.outDir, 'results.json')}\n- ${mdPath}\n- ${htmlPath}`);
}

export async function main(argv = process.argv.slice(2)) {
  try {
    await runBenchCli(parseBenchArgs(argv));
  } catch (err) {
    console.error(err instanceof Error ? err.stack : err);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
