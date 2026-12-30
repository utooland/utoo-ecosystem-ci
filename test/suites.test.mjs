import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { getSuite, SUITE_NAMES, SUITES } from '../src/suites.mjs';

const commandOf = (step) => (Array.isArray(step) ? step : step.command);

test('Umi runs its native utoopack, contenthash HMR and qiankun E2E coverage', () => {
  const commands = SUITES.umi.test.map((command) => command.join(' '));
  assert.equal(
    commands[0],
    'corepack pnpm umi-scripts turbo build --filter ./packages/umi/... --filter ./packages/plugins/... --filter ./packages/bundler-utoopack/...',
  );
  assert.equal(commands[1], 'corepack pnpm exec playwright install chromium');
  assert.equal(path.basename(SUITES.umi.test[2][1]), 'umi-utoopack-e2e.mjs');
  assert.equal(SUITES.umi.requiresPackCli, true);
  assert.equal(path.basename(SUITES.umi.test[3][1]), 'umi-contenthash-hmr.mjs');
  assert.equal(path.basename(SUITES.umi.test[4][1]), 'cli-history-fallback.mjs');
  assert.deepEqual(commands.slice(5), [
    'corepack pnpm umi-scripts turbo build --filter ./examples/max...',
    'corepack pnpm --dir examples/qiankun-slave e2e:ci',
    'corepack pnpm --dir examples/with-utoopack-qiankun-master e2e:ci',
  ]);
});

test('Windows Umi includes contenthash HMR and both routing regressions', () => {
  const suite = getSuite('umi', 'win32');
  assert.equal(suite.requiresPackCli, true);
  assert.equal(suite.test.length, 5);
  assert.equal(path.basename(suite.test[2][1]), 'umi-utoopack-e2e.mjs');
  assert.equal(path.basename(suite.test[3][1]), 'umi-contenthash-hmr.mjs');
  assert.equal(path.basename(suite.test[4][1]), 'cli-history-fallback.mjs');
  assert.deepEqual(suite.test, SUITES.umi.test.slice(0, 5));
});

test('defines the requested ecosystem suites', () => {
  assert.deepEqual(SUITE_NAMES, [
    'umi',
    'ant-design-pro',
    'ant-design',
    'ant-design-umd',
    'father',
    'dumi',
    'evjs',
    'evjs-shared-runtime',
    'evjs-h5',
    'utoo-repl',
    'utoo-repl-evjs',
    'utoo-repl-react-app',
    'web-regressions',
  ]);
});

test('Web regressions build an isolated fixture with the harness Playwright runner', () => {
  const suite = getSuite('web-regressions');
  assert.equal(suite.candidate, '@utoo/web');
  assert.equal(suite.fixture, path.resolve('fixtures/web-regressions'));
  assert.deepEqual(suite.install, [['ut', 'install']]);
  assert.deepEqual(suite.test, [
    ['ut', 'run', 'build'],
    ['node', SUITES['utoo-repl'].test[1][1], 'test', '--config',
      path.resolve('scripts/web-regressions/playwright.config.mjs')],
  ]);
  assert.deepEqual(suite.nonEmptyDirectories, ['dist']);
});

test('REPL consumes Web and runs its Next.js production build before Chromium', () => {
  const suite = getSuite('utoo-repl');
  assert.equal(suite.repository, 'utooland/utoo-repl');
  assert.equal(suite.candidate, '@utoo/web');
  assert.equal(suite.packageManager, 'pnpm');
  assert.ok(suite.install[0].includes('--no-frozen-lockfile'));
  assert.equal(suite.test[0].at(-1), 'build');
  assert.equal(path.basename(suite.test[1].at(-1)), 'playwright.config.mjs');
  assert.deepEqual(suite.nonEmptyDirectories, ['.next/static']);
});

test('REPL fixture suites prepare demo_raw before building and run their own Playwright specs', () => {
  const cases = [
    ['utoo-repl-evjs', 'utoo-repl-evjs.spec.mjs'],
    ['utoo-repl-react-app', 'utoo-repl-react-app.spec.mjs'],
  ];
  for (const [name, spec] of cases) {
    const suite = getSuite(name);
    assert.equal(suite.repository, SUITES['utoo-repl'].repository);
    assert.equal(suite.candidate, '@utoo/web');
    assert.equal(suite.packageManager, 'pnpm');
    assert.deepEqual(suite.install, SUITES['utoo-repl'].install);
    assert.equal(path.basename(suite.test[0][1]), 'prepare-utoo-repl-fixture.mjs');
    assert.deepEqual(suite.test[0].slice(2), ['--fixture', name]);
    assert.equal(suite.test[1].at(-1), 'build');
    assert.equal(path.basename(suite.test[2].command.at(-1)), 'playwright.config.mjs');
    assert.deepEqual(suite.test[2].env, { UTOO_REPL_SPEC: spec });
    assert.deepEqual(suite.nonEmptyDirectories, ['.next/static']);
  }
});

test('Ant Design covers the issue 3332 production and dev reproduction', () => {
  const suite = SUITES['ant-design'];
  assert.equal(suite.repository, 'ant-design/ant-design');
  assert.equal(suite.ref, '7793cab03924d29db45d64dadc1c81d0a8cf59e0');
  assert.deepEqual(suite.install, [['ut', 'install']]);
  assert.equal(suite.test[0].join(' '), 'npm run site');

  const dev = suite.test[1];
  assert.equal(path.basename(dev.command[1]), 'utoopack-dev-server-smoke.mjs');
  assert.deepEqual(dev.command.slice(2), [
    '--url',
    'http://127.0.0.1:8001/',
    '--timeout',
    '600000',
    '--',
    'npm',
    'start',
  ]);
  assert.deepEqual(suite.nonEmptyDirectories, ['_site']);
});

test('Ant Design UMD tests both distribution bundles on every upstream Jest shard', () => {
  const suite = SUITES['ant-design-umd'];
  assert.equal(suite.repository, 'ant-design/ant-design');
  assert.equal(suite.ref, 'master');
  assert.equal(suite.candidateResolveFrom, 'node_modules/father/package.json');
  assert.deepEqual(suite.install, [['ut', 'install']]);
  const [compile, build, check, install, shards] = suite.test;
  assert.deepEqual(compile, ['ut', 'compile']);
  assert.equal(path.basename(build[1]), 'build-ant-design-umd.mjs');
  assert.deepEqual(check, ['ut', 'test:dekko']);
  assert.deepEqual(install, ['ut', 'install']);
  assert.equal(path.basename(shards[1]), 'test-ant-design-umd.mjs');
});

test('Ant Design Pro covers both production build and utoopack dev', () => {
  assert.deepEqual(SUITES['ant-design-pro'].install, [['ut', 'install']]);
  assert.equal(SUITES['ant-design-pro'].test[0].join(' '), 'npm run build');
  const dev = SUITES['ant-design-pro'].test[1];
  assert.equal(path.basename(dev.command[1]), 'utoopack-dev-server-smoke.mjs');
  assert.deepEqual(dev.command.slice(2), [
    '--url',
    'http://127.0.0.1:9528/',
    '--',
    'npm',
    'run',
    'dev',
  ]);
  assert.deepEqual(dev.env, {
    NODE_ENV: 'development',
    PORT: '9528',
  });
});

test('all suites use explicit repositories, refs, commands, and output checks', () => {
  for (const suite of Object.values(SUITES)) {
    assert.match(suite.repository, /^[\w.-]+\/[\w.-]+$/);
    assert.match(suite.ref, /^[\w./-]+$/);
    assert.ok(suite.install.length > 0);
    assert.ok(suite.test.length > 0);
    assert.ok(suite.nonEmptyDirectories.length > 0);
  }
});

test('EVJS runs its utoopack dev smoke and Playwright project', () => {
  const commands = SUITES.evjs.test.map((command) => command.join(' '));
  assert.equal(commands[0], 'npx turbo build --filter=./packages/*');
  assert.equal(
    path.basename(SUITES.evjs.test[1][1]),
    'evjs-utoopack-dev-smoke.mjs',
  );
  assert.equal(commands[2], 'npm run test:e2e -- --project=utoopack');
  assert.equal(
    SUITES.evjs.directManifest,
    'packages/bundler-utoopack/package.json',
  );
  assert.equal(
    SUITES.evjs.candidateResolveFrom,
    'packages/bundler-utoopack/package.json',
  );
  assert.deepEqual(SUITES.evjs.staleCandidateDirectories, [
    'packages/bundler-utoopack/node_modules/@utoo/pack',
    'packages/bundler-utoopack/node_modules/@utoo/pack-shared',
  ]);
});

test('EVJS shared runtime runs the MPA browser test and checks emitted assets', () => {
  const suite = SUITES['evjs-shared-runtime'];
  assert.equal(suite.repository, SUITES.evjs.repository);
  assert.deepEqual(suite.install, SUITES.evjs.install);
  assert.equal(suite.test[0].join(' '), 'npx turbo build --filter=./packages/*');
  assert.equal(path.basename(suite.test[1][1]), 'evjs-shared-runtime.mjs');
  assert.equal(suite.test[1][2], 'prepare');
  assert.equal(
    suite.test[2].join(' '),
    'npm run test:e2e -- --project=utoopack e2e/cases/mpa.ts',
  );
  assert.equal(path.basename(suite.test[3][1]), 'evjs-shared-runtime.mjs');
  assert.equal(suite.test[3][2], 'verify');
  assert.deepEqual(suite.nonEmptyDirectories, ['examples/mpa/dist/client']);
});

test('EVJS H5 prepares its workspace before installation and tests the candidate', () => {
  const suite = SUITES['evjs-h5'];
  assert.equal(suite.repository, SUITES.evjs.repository);
  assert.equal(suite.ref, SUITES.evjs.ref);
  assert.equal(suite.install[0][0], 'node');
  assert.equal(path.basename(suite.install[0][1]), 'prepare-evjs-h5.mjs');
  assert.deepEqual(suite.install.slice(1), SUITES.evjs.install);
  assert.deepEqual(suite.test, [
    SUITES.evjs.test[0],
    ['node', suite.test[1][1]],
    [
      'npm',
      'run',
      'test:e2e',
      '--',
      '--project=utoopack',
      'e2e/cases/ecosystem-h5.ts',
    ],
  ]);
  assert.equal(path.basename(suite.test[1][1]), 'evjs-h5-server-effects.mjs');
  assert.equal(suite.directManifest, SUITES.evjs.directManifest);
  assert.equal(suite.candidateResolveFrom, SUITES.evjs.candidateResolveFrom);
  assert.deepEqual(
    suite.staleCandidateDirectories,
    SUITES.evjs.staleCandidateDirectories,
  );
  assert.deepEqual(suite.nonEmptyDirectories, [
    'examples/ecosystem-h5/dist/client',
  ]);
});

test('Father validates its UMD example and minified inline CSS regression', () => {
  const commands = SUITES.father.test.map((command) => command.join(' '));
  assert.deepEqual(commands.slice(0, 2), [
    'corepack pnpm tsc',
    'corepack pnpm --dir examples/utoo-pack build',
  ]);
  assert.equal(path.basename(SUITES.father.test[2][1]), 'father-inline-css.mjs');
  assert.ok(
    SUITES.father.nonEmptyDirectories.includes('examples/ecosystem-inline-css/dist/umd'),
  );
});

test('Dumi builds its local source with a minimal utoopack site example', () => {
  const install = SUITES.dumi.install.map((command) => command.join(' '));
  const testCommands = SUITES.dumi.test.map((step) =>
    commandOf(step).join(' '),
  );
  assert.deepEqual(install, [
    'corepack pnpm install --no-frozen-lockfile --ignore-scripts',
  ]);
  assert.equal(testCommands[0], 'corepack pnpm exec father build');
  assert.equal(path.basename(SUITES.dumi.test[1][1]), 'prepare-dumi-example.mjs');
  assert.equal(
    testCommands[2],
    'corepack pnpm --dir examples/utoopack-ecosystem-ci build',
  );
  const dev = SUITES.dumi.test[3];
  assert.equal(path.basename(dev.command[1]), 'utoopack-dev-server-smoke.mjs');
  assert.deepEqual(dev.command.slice(2), [
    '--cwd',
    'examples/utoopack-ecosystem-ci',
    '--url',
    'http://127.0.0.1:9529/',
    '--',
    'corepack',
    'pnpm',
    'dev',
  ]);
  assert.deepEqual(dev.env, {
    NODE_ENV: 'development',
    PORT: '9529',
  });
  assert.deepEqual(SUITES.dumi.nonEmptyDirectories, [
    'examples/utoopack-ecosystem-ci/dist',
  ]);
});
