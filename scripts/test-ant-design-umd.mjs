import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { runCommand } from '../src/process.mjs';

export async function testUmdShards(run = runCommand, summary = process.env.GITHUB_STEP_SUMMARY) {
  const failures = [];
  const rows = ['| Bundle | Jest shard | Result |', '| --- | --- | --- |'];
  for (const libDir of ['dist', 'dist-min']) {
    for (const shard of ['1/2', '2/2']) {
      const label = `${libDir} ${shard}`;
      console.log(`Running Ant Design UMD tests: ${label}`);
      try {
        await run(['ut', 'test', '--', '--maxWorkers=2', `--shard=${shard}`], {
          env: { LIB_DIR: libDir },
        });
        rows.push(`| ${libDir} | ${shard} | Passed |`);
      } catch (error) {
        console.error(error);
        failures.push(label);
        rows.push(`| ${libDir} | ${shard} | Failed |`);
      }
    }
  }
  if (summary) {
    appendFileSync(summary, ['### Ant Design UMD tests', '', ...rows, '', ''].join('\n'));
  }
  if (failures.length) {
    throw new Error(`Failed Ant Design UMD shards: ${failures.join(', ')}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await testUmdShards();
}
