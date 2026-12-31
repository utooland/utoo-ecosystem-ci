import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync('.github/workflows/ecosystem-ci.yml', 'utf8');
const webWorkflow = fs.readFileSync('.github/workflows/web-ecosystem-ci.yml', 'utf8');
const webBenchWorkflow = fs.readFileSync('.github/workflows/web-bench.yml', 'utf8');
const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const pinnedUtooVersion = manifest.packageManager?.match(/^utoo@(.+)$/)?.[1];
assert.ok(pinnedUtooVersion, 'packageManager must pin an exact Utoo version');
for (const file of [workflow, webWorkflow, webBenchWorkflow]) {
  const setupUtooVersions = [...file.matchAll(/utoo-version:\s*([^\s#]+)/g)];
  assert.ok(setupUtooVersions.length > 0, 'workflow must set up Utoo');
  for (const [, version] of setupUtooVersions) {
    assert.equal(version, pinnedUtooVersion, 'setup-utoo must match the packageManager pin');
  }
  for (const line of file.split('\n')) {
    const match = line.match(/uses:\s+([^\s@]+)@([^\s#]+)/);
    if (!match || match[1].startsWith('./')) continue;
    assert.match(
      match[2],
      /^[a-f0-9]{40}$/,
      `External action must be pinned to a full commit SHA: ${line.trim()}`,
    );
  }
  assert.match(file, /workflow_dispatch:/);
  assert.match(file, /workflow_call:/);
}

const allSuites = [
  'umi',
  'ant-design-pro',
  'ant-design',
  'ant-design-umd',
  'father',
  'dumi',
  'evjs',
  'evjs-shared-runtime',
  'evjs-h5',
];
for (const suite of allSuites) {
  assert.match(workflow, new RegExp(`- ${suite.replace('-', '\\-')}(?:\\n|$)`));
}

assert.ok(
  workflow.includes(`all) matrix='${JSON.stringify(allSuites)}' ;;`),
  `all must select exactly ${allSuites.join(', ')}`,
);
assert.doesNotMatch(workflow, /^\s+- release$/m, 'manual runs must not offer a separate release selector');

const allWebSuites = ['utoo-repl', 'utoo-repl-evjs', 'utoo-repl-react-app'];
const selectableWebSuites = [...allWebSuites, 'web-regressions'];
for (const suite of selectableWebSuites) {
  assert.match(webWorkflow, new RegExp(`- ${suite.replaceAll('-', '\\-')}(?:\\n|$)`));
}
assert.ok(
  webWorkflow.includes(`${selectableWebSuites.join('|')}) matrix="[\\"$SUITE\\"]"`),
  'each Web suite must be independently selectable',
);
assert.ok(
  webWorkflow.includes(`all) matrix='${JSON.stringify(allWebSuites)}' ;;`),
  `web all must select exactly ${allWebSuites.join(', ')}`,
);
assert.match(webWorkflow, /--suite "\$\{\{ matrix\.suite \}\}"/);
assert.match(webWorkflow, /--web "\$WEB_SPEC"/);
assert.doesNotMatch(webWorkflow, /schedule:|pull_request:|--pack\s|--pack-cli\s|prepare-candidate\.mjs/);
assert.match(webBenchWorkflow, /ut bench:web --/);
assert.match(webBenchWorkflow, /node --test test\/bench-install\.mjs/);
assert.match(webBenchWorkflow, /scripts\/render-bench-comment\.mjs/);
assert.match(webBenchWorkflow, /--pack-shared/);
assert.doesNotMatch(webBenchWorkflow, /schedule:|pull_request:|pull-requests:\s*write/);
assert.match(workflow, /schedule:/);
assert.match(workflow, /repository_dispatch:/);
assert.doesNotMatch(
  workflow,
  /candidate\/utoo\/package-lock\.json/,
  'The utoo source checkout does not contain a root package-lock.json',
);
assert.match(workflow, /- name: Enable Corepack\n\s+if: matrix\.suite != 'ant-design-umd'\n\s+run: corepack enable/);
console.log('Workflow policy checks passed');
