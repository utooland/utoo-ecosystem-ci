import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseArgs, run, selectNpmViewVersion } from '../src/cli.mjs';

test('parses a suite invocation', () => {
  const options = parseArgs([
    '--suite',
    'father',
    '--pack',
    'latest',
    '--ref',
    'feature/test',
    '--dry-run',
  ]);
  assert.equal(options.suite, 'father');
  assert.equal(options.pack, 'latest');
  assert.equal(options.ref, 'feature/test');
  assert.equal(options.dryRun, true);
  assert.equal(options.workspace, path.resolve('workspace'));
});

test('selects the CLI candidate independently of the bundler candidate', () => {
  const options = parseArgs(['--suite', 'umi', '--pack', 'next', '--pack-cli', '1.5.30']);
  assert.equal(options.packCli, '1.5.30');
});

test('REPL accepts a published Web version without resolving Pack candidates', async (context) => {
  const log = context.mock.method(console, 'log', () => {});
  for (const suite of ['utoo-repl', 'utoo-repl-evjs', 'utoo-repl-react-app']) {
    const options = parseArgs(['--suite', suite, '--web', '1.5.3-rc.3', '--dry-run']);
    await run(options);
  }
  assert.equal(log.mock.calls.length, 3);
  for (const call of log.mock.calls) {
    const plan = JSON.parse(call.arguments[0]);
    assert.equal(plan.webSpec, '1.5.3-rc.3');
    assert.equal(plan.packSpec, undefined);
    assert.equal(plan.packSharedSpec, undefined);
    assert.equal(plan.packCliSpec, undefined);
  }
});

test('Web regressions select published candidates and keep the fixture local', async context => {
  const log = context.mock.method(console, 'log', () => {});
  const options = parseArgs(['--suite', 'web-regressions', '--web', '@utoo/web@1.5.19-beta.1', '--dry-run']);
  await run(options);
  const plan = JSON.parse(log.mock.calls[0].arguments[0]);
  assert.equal(plan.webSpec, '1.5.19-beta.1');
  assert.equal(plan.packSpec, undefined);
  assert.equal(plan.repoDir, path.resolve('workspace/web-regressions'));
  await assert.rejects(run({ ...options, ref: 'another' }), /does not accept --repo or --ref/);
  await assert.rejects(run({ ...options, repo: 'other/repo' }), /does not accept --repo or --ref/);
  await assert.rejects(run({ ...options, web: 'candidate.tgz' }), /npm version or dist-tag/);
});

test('rejects disposable checkouts overlapping tracked fixtures before cleanup or copying', async context => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'utoo-workspace-'));
  context.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const alias = path.join(tmp, 'alias');
  fs.symlinkSync(path.resolve('fixtures'), alias, 'junction');
  const plan = (workspace, ...flags) => run(parseArgs([
    '--suite', 'web-regressions', '--web', 'latest', '--workspace', workspace, '--dry-run', ...flags,
  ]));

  await assert.rejects(plan('fixtures'), /--workspace.*fixtures/);
  await assert.rejects(run(parseArgs([
    '--suite', 'utoo-repl-evjs', '--web', 'latest', '--workspace', 'fixtures', '--dry-run',
  ])), /--workspace.*fixtures/);
  await assert.rejects(plan(alias, '--keep'), /--workspace.*fixtures/);
  await assert.rejects(plan(path.join(alias, 'web-regressions', 'new')), /--workspace.*fixtures/);
  const parent = path.join(tmp, 'parent');
  fs.mkdirSync(parent);
  fs.symlinkSync(path.resolve('.'), path.join(parent, 'web-regressions'), 'junction');
  await assert.rejects(plan(parent, '--keep'), /--workspace.*fixtures/);

  context.mock.method(console, 'log', () => {});
  await plan('fixtures-copy');
});

test('rejects missing, mixed and local Web candidates before cloning', async () => {
  const web = { suite: 'utoo-repl', dryRun: true };
  await assert.rejects(run(web), /Missing required --web/);
  await assert.rejects(run({ ...web, web: 'latest', pack: 'latest' }), /without Pack overrides/);
  await assert.rejects(run({ ...web, web: 'file:utoo-web.tgz' }), /npm version or dist-tag/);
  await assert.rejects(run({ suite: 'umi', web: 'latest', dryRun: true }), /requires a Web suite/);
});

test('requires a CLI tarball when the Umi suite uses a local pack candidate', async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'utoo-cli-spec-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const candidate = path.join(directory, 'utoo-pack.tgz');
  fs.writeFileSync(candidate, 'candidate');
  await assert.rejects(run({
    suite: 'umi', pack: candidate, packShared: candidate, dryRun: true,
  }), /requires --pack-cli/);
});

test('rejects missing option values and unknown flags', () => {
  assert.throws(() => parseArgs(['--suite']), /requires a value/);
  assert.throws(() => parseArgs(['--unknown']), /Unknown argument/);
});

test('selects an exact version from npm view output', () => {
  assert.equal(selectNpmViewVersion('"1.5.3"'), '1.5.3');
  assert.equal(
    selectNpmViewVersion('["1.5.2", "1.5.3"]'),
    '1.5.3',
  );
  assert.throws(() => selectNpmViewVersion('{}'), /Unexpected npm view output/);
});
