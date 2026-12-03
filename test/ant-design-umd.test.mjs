import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { testUmdShards } from '../scripts/test-ant-design-umd.mjs';

test('a failed UMD shard is reported without skipping the other shards', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ant-design-umd-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const summary = path.join(dir, 'summary.md');
  const commands = [];
  t.mock.method(console, 'error', () => {});
  await assert.rejects(testUmdShards(async (command, { env }) => {
    commands.push([env.LIB_DIR, command.join(' ')]);
    if (commands.length === 1) throw new Error('snapshot mismatch');
  }, summary), /Failed Ant Design UMD shards: dist 1\/2$/);
  assert.deepEqual(commands, [
    ['dist', 'ut test -- --maxWorkers=2 --shard=1/2'],
    ['dist', 'ut test -- --maxWorkers=2 --shard=2/2'],
    ['dist-min', 'ut test -- --maxWorkers=2 --shard=1/2'],
    ['dist-min', 'ut test -- --maxWorkers=2 --shard=2/2'],
  ]);
  const report = fs.readFileSync(summary, 'utf8');
  assert.ok(report.includes('| dist | 1/2 | Failed |'));
  assert.ok(report.includes('| dist-min | 2/2 | Passed |'));
});
