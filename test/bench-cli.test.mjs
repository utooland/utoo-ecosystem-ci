import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { applyCandidateManifest } from '../src/bench/candidate.mjs';
import { parseBenchArgs, runBenchCli, validateBenchOptions } from '../src/bench/cli.mjs';
import { planModeExecution } from '../src/bench/runner.mjs';
import { resolveInstallModes, resolveScenarios } from '../src/bench/scenarios.mjs';

test('lists benchmark scenarios', async (context) => {
  const log = context.mock.method(console, 'log', () => {});
  await runBenchCli(parseBenchArgs(['--list']));
  assert.equal(log.mock.calls.length, 3);
  const lines = log.mock.calls.map((c) => c.arguments[0]);
  assert.ok(lines.some((l) => l.startsWith('utoo-repl\t')));
  assert.ok(lines.some((l) => l.startsWith('utoo-repl-evjs\t')));
  assert.ok(lines.some((l) => l.startsWith('utoo-repl-react-app\t')));
});

test('resolves all and comma-separated suites', () => {
  assert.deepEqual(resolveScenarios('all'), [
    'utoo-repl',
    'utoo-repl-evjs',
    'utoo-repl-react-app',
  ]);
  assert.deepEqual(resolveScenarios('utoo-repl-evjs, utoo-repl, utoo-repl-evjs'), [
    'utoo-repl-evjs',
    'utoo-repl',
  ]);
  assert.throws(() => resolveScenarios('unknown'), /Unknown benchmark scenario/);
});

test('resolves install modes', () => {
  assert.deepEqual(resolveInstallModes('all'), ['cold', 'warm', 'warm-store']);
  assert.deepEqual(resolveInstallModes('warm, cold, warm'), ['warm', 'cold']);
  assert.deepEqual(resolveInstallModes('warm-store'), ['warm-store']);
  assert.throws(() => resolveInstallModes('invalid'), /Unknown --install-mode/);
});

test('supports dry-run with registry baseline and local tarball candidate', async (context) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'utoo-bench-cli-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const tarball = path.join(dir, 'utoo-web-candidate.tgz');
  fs.writeFileSync(tarball, 'fake-tarball');

  const log = context.mock.method(console, 'log', () => {});
  const opts = parseBenchArgs([
    '--suite',
    'utoo-repl,utoo-repl-evjs',
    '--baseline',
    '@utoo/web@1.5.18-beta.3',
    '--candidate',
    tarball,
    '--rounds',
    '10',
    '--install-timeout-ms',
    '1800000',
    '--storage',
    'persistent',
    '--network',
    'cache',
    '--dry-run',
  ]);
  await runBenchCli(opts);
  assert.equal(log.mock.calls.length, 1);
  const plan = JSON.parse(log.mock.calls[0].arguments[0]);
  assert.equal(plan.mode, 'ab');
  assert.deepEqual(plan.installModes, ['cold', 'warm']);
  assert.equal(plan.rounds, 10);
  assert.equal(plan.installTimeoutMs, 1_800_000);
  assert.equal(plan.baseline.kind, 'registry');
  assert.equal(plan.baseline.spec, '1.5.18-beta.3');
  assert.equal(plan.candidate.kind, 'tarball');
  assert.equal(plan.candidate.spec, `file:${tarball}`);
  assert.equal(plan.candidatePackShared, null);
});

test('supports --pack-shared tarball override in dry-run and manifest patching', async (context) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'utoo-bench-shared-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const webTarball = path.join(dir, 'utoo-web.tgz');
  const sharedTarball = path.join(dir, 'pack-shared.tgz');
  fs.writeFileSync(webTarball, 'fake-web');
  fs.writeFileSync(sharedTarball, 'fake-shared');

  const log = context.mock.method(console, 'log', () => {});
  await runBenchCli(
    parseBenchArgs([
      '--candidate',
      webTarball,
      '--pack-shared',
      sharedTarball,
      '--dry-run',
    ]),
  );
  const plan = JSON.parse(log.mock.calls[0].arguments[0]);
  assert.equal(plan.candidatePackShared.kind, 'tarball');
  assert.equal(plan.candidatePackShared.spec, `file:${sharedTarball}`);

  const baseManifest = {
    name: 'nextjs',
    dependencies: { '@utoo/web': '1.5.8' },
    pnpm: { overrides: { foo: '1.0.0' } },
  };
  const patched = applyCandidateManifest(
    baseManifest,
    plan.candidate,
    plan.candidatePackShared,
  );
  assert.equal(patched.dependencies['@utoo/web'], `file:${webTarball}`);
  assert.deepEqual(patched.pnpm.overrides, {
    foo: '1.0.0',
    '@utoo/pack-shared': `file:${sharedTarball}`,
  });
  assert.equal(baseManifest.dependencies['@utoo/web'], '1.5.8');
});

test('validates required and invalid arguments', () => {
  assert.throws(() => validateBenchOptions(parseBenchArgs([])), /Missing required --candidate/);
  assert.throws(
    () => validateBenchOptions(parseBenchArgs(['--candidate', 'latest', '--rounds', '0'])),
    /Invalid --rounds/,
  );
  assert.throws(
    () => validateBenchOptions(parseBenchArgs(['--candidate', 'latest', '--storage', 'disk'])),
    /Invalid --storage/,
  );
  assert.throws(
    () => validateBenchOptions(parseBenchArgs(['--candidate', 'latest', '--network', 'offline'])),
    /Invalid --network/,
  );
  assert.throws(
    () => validateBenchOptions(parseBenchArgs(['--candidate', 'latest', '--storage', 'memory', '--install-mode', 'warm'])),
    /Warm install modes require --storage persistent/,
  );
  assert.doesNotThrow(() =>
    validateBenchOptions(parseBenchArgs(['--candidate', 'latest', '--storage', 'memory', '--install-mode', 'cold'])),
  );
  assert.throws(
    () => validateBenchOptions(parseBenchArgs(['--candidate', 'latest', '--install-timeout-ms', '500'])),
    /Invalid --install-timeout-ms/,
  );
  assert.throws(() => parseBenchArgs(['--candidate']), /requires a value/);
  assert.throws(() => parseBenchArgs(['--bogus', '1']), /Unknown argument/);
});

test('plans warm-first mode execution with seeding and isolated cold runs', () => {
  assert.deepEqual(planModeExecution(['cold']), {
    needsWarm: false,
    seedWarmProfile: false,
    steps: [{ mode: 'cold', useSharedProfile: false }],
  });
  assert.deepEqual(planModeExecution(['cold', 'warm', 'warm-store']), {
    needsWarm: true,
    seedWarmProfile: false,
    steps: [
      { mode: 'cold', useSharedProfile: true },
      { mode: 'warm', useSharedProfile: true },
      { mode: 'warm-store', useSharedProfile: true },
    ],
  });
  assert.deepEqual(planModeExecution(['warm', 'cold']), {
    needsWarm: true,
    seedWarmProfile: true,
    steps: [
      { mode: 'warm', useSharedProfile: true },
      { mode: 'cold', useSharedProfile: false },
    ],
  });
  assert.deepEqual(planModeExecution(['warm-store']), {
    needsWarm: true,
    seedWarmProfile: true,
    steps: [{ mode: 'warm-store', useSharedProfile: true }],
  });
});
