import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync('.github/workflows/ecosystem-ci.yml', 'utf8');
const webWorkflow = fs.readFileSync('.github/workflows/web-ecosystem-ci.yml', 'utf8');
const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const pinnedUtooVersion = manifest.packageManager?.match(/^utoo@(.+)$/)?.[1];
assert.ok(pinnedUtooVersion, 'packageManager must pin an exact Utoo version');
for (const file of [workflow, webWorkflow]) {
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

assert.match(webWorkflow, /--suite utoo-repl/);
assert.match(webWorkflow, /--web "\$WEB_SPEC"/);
assert.doesNotMatch(webWorkflow, /schedule:|pull_request:|--pack\s|--pack-cli\s|prepare-candidate\.mjs/);
assert.match(workflow, /schedule:/);
assert.match(workflow, /repository_dispatch:/);
assert.doesNotMatch(
  workflow,
  /candidate\/utoo\/package-lock\.json/,
  'The utoo source checkout does not contain a root package-lock.json',
);
assert.match(workflow, /- name: Enable Corepack\n\s+if: matrix\.suite != 'ant-design-umd'\n\s+run: corepack enable/);
console.log('Workflow policy checks passed');
