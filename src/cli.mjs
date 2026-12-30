#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { normalizeDependencySpec, patchConsumerManifest } from './manifest.mjs';
import { formatCommand, runCommand } from './process.mjs';
import { getSuite, SUITE_NAMES, SUITES } from './suites.mjs';

export function parseArgs(argv) {
  const options = {
    dryRun: false,
    keep: false,
    list: false,
    workspace: path.resolve('workspace'),
  };

  const valueOptions = new Map([
    ['--suite', 'suite'],
    ['--pack', 'pack'],
    ['--web', 'web'],
    ['--pack-shared', 'packShared'],
    ['--pack-cli', 'packCli'],
    ['--ref', 'ref'],
    ['--repo', 'repo'],
    ['--workspace', 'workspace'],
  ]);

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--keep') {
      options.keep = true;
    } else if (arg === '--list') {
      options.list = true;
    } else if (valueOptions.has(arg)) {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) {
        throw new Error(`${arg} requires a value`);
      }
      options[valueOptions.get(arg)] = value;
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  options.workspace = path.resolve(options.workspace);
  return options;
}

function repositoryUrl(repository) {
  return repository.includes('://') || repository.includes(':')
    ? repository
    : `https://github.com/${repository}.git`;
}

async function cloneAtRef(repository, ref, destination) {
  await runCommand([
    'git',
    'clone',
    '--filter=blob:none',
    '--no-checkout',
    repositoryUrl(repository),
    destination,
  ]);
  await runCommand(
    ['git', 'fetch', '--depth=1', '--no-tags', 'origin', ref],
    { cwd: destination },
  );
  await runCommand(['git', 'checkout', '--detach', 'FETCH_HEAD'], {
    cwd: destination,
  });
}

function commandShape(item) {
  return Array.isArray(item) ? { command: item, env: {} } : item;
}

function containsPath(root, target) {
  const relative = path.relative(root, target);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

function assertOutsideFixtures(repoDir) {
  const fixtures = fs.realpathSync.native(new URL('../fixtures', import.meta.url));
  // Resolve aliases even when the disposable checkout hasn't been created yet.
  let existing = path.dirname(path.resolve(repoDir));
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) {
    existing = path.dirname(existing);
  }
  // Cleanup can remove a link itself, while --keep can write through it.
  const checkout = path.resolve(fs.realpathSync.native(existing), path.relative(existing, repoDir));
  const targets = [checkout];
  if (fs.existsSync(checkout)) targets.push(fs.realpathSync.native(checkout));
  if (targets.some(target => containsPath(fixtures, target) || containsPath(target, fixtures))) {
    throw new Error(`Choose a different --workspace. Checkout overlaps tracked fixtures: ${repoDir}`);
  }
}

function assertNonEmptyDirectories(repoDir, directories) {
  for (const relative of directories) {
    const directory = path.join(repoDir, relative);
    if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) {
      throw new Error(`Expected output directory was not created: ${relative}`);
    }
    if (fs.readdirSync(directory).length === 0) {
      throw new Error(`Expected output directory is empty: ${relative}`);
    }
    console.log(`Verified output: ${relative}`);
  }
}

function removeStaleCandidateDirectories(repoDir, directories = []) {
  const root = path.resolve(repoDir);
  for (const relative of directories) {
    const directory = path.resolve(root, relative);
    if (!directory.startsWith(`${root}${path.sep}`)) {
      throw new Error(`Candidate cleanup path escapes the consumer: ${relative}`);
    }
    fs.rmSync(directory, { recursive: true, force: true });
    console.log(`Removed stale candidate install: ${relative}`);
  }
}

function getInstalledPackage(repoDir, name, resolveFrom = 'package.json') {
  const requireFromConsumer = createRequire(path.join(repoDir, resolveFrom));
  const manifest = requireFromConsumer.resolve(`${name}/package.json`);
  const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  if (pkg.name !== name) throw new Error(`Expected ${name} at ${manifest}, found ${pkg.name}`);
  return { name, manifest, version: pkg.version };
}

export function selectNpmViewVersion(stdout) {
  const value = JSON.parse(stdout);
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value.at(-1) === 'string') {
    return value.at(-1);
  }
  throw new Error(`Unexpected npm view output: ${stdout}`);
}

async function resolveRegistrySpec(name, spec) {
  if (spec.startsWith('file:')) return spec;
  const { stdout } = await runCommand(
    ['npm', 'view', `${name}@${spec}`, 'version', '--json'],
    { capture: true },
  );
  const version = selectNpmViewVersion(stdout);
  console.log(`Resolved ${name}@${spec} to ${version}`);
  return version;
}

async function getCommit(repoDir) {
  const { stdout } = await runCommand(['git', 'rev-parse', 'HEAD'], {
    cwd: repoDir,
    capture: true,
  });
  return stdout.trim();
}

function appendSummary({ name, suite, repository, ref, commit, candidate }) {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  const body = [
    `## ${suite.title} ecosystem CI`,
    '',
    `- Suite: \`${name}\``,
    `- Consumer: \`${repository}@${ref}\``,
    `- Consumer commit: \`${commit}\``,
    `- ${candidate.name}: \`${candidate.version}\``,
    `- Resolved from: \`${candidate.manifest}\``,
    '',
  ].join('\n');
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, body);
}

function candidateSpecs(suite, options) {
  if (suite.candidate === '@utoo/web') {
    if (options.pack || options.packShared || options.packCli) {
      throw new Error('Web suites accept --web only, without Pack overrides');
    }
    if (!options.web) throw new Error('Missing required --web');
    const webSpec = options.web.replace(/^@utoo\/web@/, '');
    if (!/^\w[\w.-]*$/.test(webSpec) || webSpec.endsWith('.tgz')) {
      throw new Error('Expected an npm version or dist-tag for --web');
    }
    return { webSpec };
  }

  if (options.web) throw new Error('--web requires a Web suite');
  if (!options.pack) throw new Error('Missing required --pack');
  const packSpec = normalizeDependencySpec(options.pack);
  const packSharedSpec = normalizeDependencySpec(
    options.packShared ?? options.pack,
  );
  if (!suite.requiresPackCli) return { packSpec, packSharedSpec };
  if (packSpec.startsWith('file:') && !options.packCli) {
    throw new Error('The Umi routing regression requires --pack-cli for a local candidate');
  }
  const packCliSpec = normalizeDependencySpec(options.packCli ?? options.pack);
  return { packSpec, packSharedSpec, packCliSpec };
}

export async function run(options) {
  if (options.list) {
    for (const name of SUITE_NAMES) {
      const suite = SUITES[name];
      console.log(`${name}\t${suite.repository}@${suite.ref}`);
    }
    return;
  }

  if (!options.suite) throw new Error('Missing required --suite');

  const suite = getSuite(options.suite);
  if (suite.fixture && (options.ref || options.repo)) {
    throw new Error('The in-repo Web fixture does not accept --repo or --ref');
  }
  const repository = options.repo ?? suite.repository;
  const ref = options.ref ?? suite.ref;
  const specs = candidateSpecs(suite, options);
  const repoDir = path.join(options.workspace, options.suite);
  assertOutsideFixtures(repoDir);

  if (options.dryRun) {
    console.log(
      JSON.stringify(
        {
          suite: options.suite,
          repository,
          ref,
          repoDir,
          ...specs,
          commands: [...suite.install, ...suite.test].map(
            (item) => formatCommand(commandShape(item).command),
          ),
        },
        null,
        2,
      ),
    );
    return;
  }

  const name = suite.candidate ?? '@utoo/pack';
  const primary = specs.webSpec ? 'webSpec' : 'packSpec';
  specs[primary] = await resolveRegistrySpec(name, specs[primary]);
  if (specs.packSharedSpec) {
    specs.packSharedSpec = await resolveRegistrySpec('@utoo/pack-shared', specs.packSharedSpec);
  }
  if (specs.packCliSpec) {
    specs.packCliSpec = await resolveRegistrySpec('@utoo/pack-cli', specs.packCliSpec);
  }

  fs.mkdirSync(options.workspace, { recursive: true });
  if (!options.keep) {
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
  if (suite.fixture) {
    fs.cpSync(suite.fixture, repoDir, { recursive: true });
  } else if (!fs.existsSync(repoDir)) {
    await cloneAtRef(repository, ref, repoDir);
  }

  patchConsumerManifest({ repoDir, suite, ...specs });

  const commonEnv = {
    CI: 'true',
    ECOSYSTEM_CI: 'true',
    HUSKY: '0',
    NODE_OPTIONS: '--max-old-space-size=6144',
    ...suite.env,
  };

  for (const item of suite.install) {
    const step = commandShape(item);
    await runCommand(step.command, {
      cwd: repoDir,
      env: { ...commonEnv, ...step.env },
    });
  }

  removeStaleCandidateDirectories(
    repoDir,
    suite.staleCandidateDirectories,
  );
  const candidate = getInstalledPackage(repoDir, name, suite.candidateResolveFrom);
  const spec = specs[primary];
  console.log(`Using ${name}@${candidate.version} from ${candidate.manifest}`);
  if (!spec.startsWith('file:') && candidate.version !== spec) {
    throw new Error(
      `Candidate mismatch: requested ${name}@${spec}, but installed ${candidate.version}`,
    );
  }
  const { packCliSpec } = specs;
  if (packCliSpec) {
    const cli = getInstalledPackage(repoDir, '@utoo/pack-cli');
    console.log(`Using @utoo/pack-cli@${cli.version} from ${cli.manifest}`);
    if (!packCliSpec.startsWith('file:') && cli.version !== packCliSpec) {
      throw new Error(`CLI candidate mismatch: requested ${packCliSpec}, but installed ${cli.version}`);
    }
  }

  for (const item of suite.test) {
    const step = commandShape(item);
    await runCommand(step.command, {
      cwd: repoDir,
      env: { ...commonEnv, ...step.env },
    });
  }

  assertNonEmptyDirectories(repoDir, suite.nonEmptyDirectories);
  const commit = await getCommit(suite.fixture ?? repoDir);
  appendSummary({
    name: options.suite,
    suite,
    repository,
    ref,
    commit,
    candidate,
  });
  console.log(
    `\nPASS ${options.suite}: ${repository}@${commit.slice(0, 12)} with ${name}@${candidate.version}`,
  );
}

export async function main(argv = process.argv.slice(2)) {
  try {
    await run(parseArgs(argv));
  } catch (error) {
    console.error(error instanceof Error ? error.stack : error);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
