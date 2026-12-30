import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkoutRepl, resolveReplCommit } from '../src/bench/candidate.mjs';

test('pins fresh and kept checkouts to one REPL commit even when main advances', async context => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-repl-'));
  context.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const repository = path.join(tmp, 'repl');
  const candidate = path.join(tmp, 'candidate');
  const baseline = path.join(tmp, 'baseline');
  const git = (cwd, ...args) => execFileSync('git', [
    '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgSign=false',
    '-c', 'tag.gpgSign=false', ...args,
  ], { cwd, encoding: 'utf8' }).trim();
  git(tmp, 'init', '-b', 'main', repository);
  git(repository, 'commit', '--allow-empty', '-m', 'first');
  git(repository, 'tag', '-a', 'v1', '-m', 'first');
  const commit = await resolveReplCommit(repository, 'main');
  assert.equal(commit, git(repository, 'rev-parse', 'HEAD'));
  assert.equal(await resolveReplCommit(repository, 'v1'), commit);
  assert.equal(await resolveReplCommit(repository, commit), commit);
  await assert.rejects(resolveReplCommit(repository, 'missing'), /missing/);

  await checkoutRepl({ repository, commit, checkoutDir: candidate });
  git(repository, 'commit', '--allow-empty', '-m', 'second');
  const next = await resolveReplCommit(repository, 'main');
  assert.notEqual(next, commit);
  await checkoutRepl({ repository, commit, checkoutDir: baseline });
  assert.equal(git(baseline, 'rev-parse', 'HEAD'), commit);
  await checkoutRepl({ repository, commit, checkoutDir: candidate, keep: true });
  await assert.rejects(
    checkoutRepl({ repository, commit: next, checkoutDir: candidate, keep: true }),
    /REPL commit.*--keep/,
  );
  assert.equal(git(candidate, 'rev-parse', 'HEAD'), commit);
});
