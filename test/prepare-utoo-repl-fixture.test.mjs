import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { prepareUtooReplFixture } from '../scripts/prepare-utoo-repl-fixture.mjs';

function makeReplCheckout(root) {
  fs.mkdirSync(path.join(root, 'app', 'demo_raw'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'repl-test', dependencies: { '@utoo/web': '1.5.17' } }),
  );
  fs.writeFileSync(path.join(root, 'app', 'demo_raw', 'stale.txt'), 'old');
  fs.writeFileSync(
    path.join(root, 'app', 'demoFiles.ts'),
    `const configFiles = [\n  "package.json",\n  "package-lock.json",\n  "utoopack.json",\n];\n`,
  );
}

test('replaces demo_raw and preserves tsconfig.json at the OPFS root', (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'utoo-repl-fixture-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const consumerRoot = path.join(root, 'consumer');
  const fixturesRoot = path.join(root, 'fixtures');
  const fixtureDir = path.join(fixturesRoot, 'sample');
  makeReplCheckout(consumerRoot);
  fs.mkdirSync(path.join(fixtureDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(fixtureDir, 'package.json'), '{}');
  fs.writeFileSync(path.join(fixtureDir, 'package-lock.json'), '{}');
  fs.writeFileSync(path.join(fixtureDir, 'utoopack.json'), '{}');
  fs.writeFileSync(path.join(fixtureDir, 'tsconfig.json'), '{}');
  fs.writeFileSync(path.join(fixtureDir, 'src', 'main.tsx'), 'export {};\n');

  prepareUtooReplFixture({ consumerRoot, fixtureName: 'sample', fixturesRoot });

  assert.equal(fs.existsSync(path.join(consumerRoot, 'app', 'demo_raw', 'stale.txt')), false);
  assert.equal(fs.existsSync(path.join(consumerRoot, 'app', 'demo_raw', 'src', 'main.tsx')), true);
  const demoFiles = fs.readFileSync(path.join(consumerRoot, 'app', 'demoFiles.ts'), 'utf8');
  assert.match(demoFiles, /"tsconfig\.json"/);
  assert.match(demoFiles, /"package\.json"/);
});

test('rejects a non-REPL checkout and missing fixtures before changing files', (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'utoo-repl-fixture-err-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const consumerRoot = path.join(root, 'consumer');
  fs.mkdirSync(consumerRoot, { recursive: true });
  fs.writeFileSync(
    path.join(consumerRoot, 'package.json'),
    JSON.stringify({ name: 'not-repl', dependencies: {} }),
  );
  assert.throws(
    () => prepareUtooReplFixture({ consumerRoot, fixtureName: 'utoo-repl-evjs' }),
    /depending directly on @utoo\/web/,
  );

  makeReplCheckout(consumerRoot);
  assert.throws(
    () =>
      prepareUtooReplFixture({
        consumerRoot,
        fixtureName: 'missing-fixture',
        fixturesRoot: path.join(root, 'fixtures'),
      }),
    /does not exist/,
  );
});
