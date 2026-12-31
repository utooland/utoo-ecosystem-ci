import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  checkoutRepl, normalizePackageSpec, normalizeWebCandidateSpec, prepareCheckout,
} from '../src/bench/candidate.mjs';

// Run in the Web benchmark workflow, which already requires Corepack and pnpm.
test('a kept checkout restores the original transitive dependency after a tarball override', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-install-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const checkoutDir = path.join(tmp, 'checkout');
  const repository = path.join(tmp, 'repl');
  function pack(file, manifest) {
    const tarball = path.join(tmp, file);
    fs.writeFileSync(path.join(tmp, 'package/package.json'), JSON.stringify(manifest));
    execFileSync('tar', ['-czf', tarball, 'package'], { cwd: tmp });
    return tarball;
  }
  fs.mkdirSync(path.join(tmp, 'package'));
  const original = pack('original.tgz', { name: '@utoo/pack-shared', version: '1.0.0' });
  const override = pack('override.tgz', { name: '@utoo/pack-shared', version: '2.0.0' });
  const web = pack('web.tgz', {
    name: '@utoo/web', version: '1.0.0', dependencies: { '@utoo/pack-shared': '*' },
  });
  fs.mkdirSync(repository);
  const git = (...args) => execFileSync('git', [
    '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgSign=false', ...args,
  ], { cwd: repository, encoding: 'utf8' }).trim();
  git('init', '-b', 'main');
  const manifest = {
    name: 'repl', private: true, dependencies: { '@utoo/web': '1.0.0' },
    pnpm: { overrides: { '@utoo/pack-shared': `file:${original}` } },
  };
  fs.writeFileSync(path.join(repository, 'package.json'), JSON.stringify(manifest));
  git('add', 'package.json');
  git('commit', '-m', 'fixture');
  const commit = git('rev-parse', 'HEAD');
  const candidate = normalizeWebCandidateSpec(web);
  const packShared = normalizePackageSpec(override, '@utoo/pack-shared');
  // Resolve like the next build process, without retaining Node's symlink cache.
  const version = () => execFileSync(process.execPath, [
    '-p', 'require("@utoo/pack-shared/package.json").version',
  ], { cwd: fs.realpathSync(path.join(checkoutDir, 'node_modules/@utoo/web')), encoding: 'utf8' }).trim();

  await checkoutRepl({ repository, checkoutDir, commit });
  const first = await prepareCheckout({ checkoutDir, candidate, packShared });
  assert.equal(version(), '2.0.0');

  await checkoutRepl({ repository, checkoutDir, commit, keep: true });
  const second = await prepareCheckout({ checkoutDir, candidate });
  assert.equal(version(), '1.0.0');
  assert.equal(first.packShared.version, '2.0.0');
  assert.equal(second.packShared, undefined);
});
