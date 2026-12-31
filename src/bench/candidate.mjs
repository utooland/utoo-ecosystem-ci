import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { runCommand } from '../process.mjs';

const execFileAsync = promisify(execFile);
const PREPARE_FIXTURE_SCRIPT = fileURLToPath(
  new URL('../../scripts/prepare-utoo-repl-fixture.mjs', import.meta.url),
);
const DEFAULT_REPOSITORY = 'https://github.com/utooland/utoo-repl.git';
const DEFAULT_REF = 'main';
const REPL_PNPM = ['corepack', 'pnpm@10.34.5'];

export function normalizePackageSpec(input, packageName, cwd = process.cwd()) {
  if (!input || !String(input).trim()) {
    throw new Error(`The ${packageName} spec must not be empty`);
  }
  const escapedName = packageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const raw = String(input).trim().replace(new RegExp(`^${escapedName}@`), '');
  if (raw.startsWith('file:')) {
    const filePath = path.resolve(cwd, raw.slice('file:'.length));
    if (!fs.existsSync(filePath)) {
      throw new Error(`Local ${packageName} tarball does not exist: ${filePath}`);
    }
    return {
      raw: input,
      kind: 'tarball',
      spec: `file:${filePath}`,
      tarballPath: filePath,
      label: path.basename(filePath),
    };
  }
  const looksLikePath =
    path.isAbsolute(raw) ||
    raw.startsWith('./') ||
    raw.startsWith('../') ||
    raw.endsWith('.tgz');
  if (looksLikePath) {
    const filePath = path.resolve(cwd, raw);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Local ${packageName} tarball does not exist: ${filePath}`);
    }
    return {
      raw: input,
      kind: 'tarball',
      spec: `file:${filePath}`,
      tarballPath: filePath,
      label: path.basename(filePath),
    };
  }
  if (!/^\w[\w.-]*$/.test(raw)) {
    throw new Error(`Expected an npm version, dist-tag, or local .tgz path: ${input}`);
  }
  return {
    raw: input,
    kind: 'registry',
    spec: raw,
    tarballPath: null,
    label: raw,
  };
}

export function normalizeWebCandidateSpec(input, cwd = process.cwd()) {
  return normalizePackageSpec(input, '@utoo/web', cwd);
}

export function applyCandidateManifest(pkg, candidate, packShared = null) {
  if (!pkg.dependencies?.['@utoo/web']) {
    throw new Error('Expected @utoo/web dependency in package.json');
  }
  const next = {
    ...pkg,
    dependencies: {
      ...pkg.dependencies,
      '@utoo/web': candidate.spec,
    },
  };
  if (packShared) {
    next.pnpm = {
      ...pkg.pnpm,
      overrides: {
        ...pkg.pnpm?.overrides,
        '@utoo/pack-shared': packShared.spec,
      },
    };
  }
  return next;
}

export function cleanBuildEnv(baseEnv = process.env, { production = false } = {}) {
  const env = {
    ...baseEnv,
    CI: 'true',
    ECOSYSTEM_CI: 'true',
    HUSKY: '0',
    COREPACK_ENABLE_PROJECT_SPEC: '0',
    NEXT_TELEMETRY_DISABLED: '1',
  };
  // `src/process.mjs` merges `env` over `process.env`, so override NODE_ENV explicitly
  // during Next.js production builds instead of deleting it.
  if (production) {
    env.NODE_ENV = 'production';
  } else {
    delete env.NODE_ENV;
  }
  return env;
}

export function normalizeRepositoryUrl(repository = DEFAULT_REPOSITORY) {
  if (/^(https?:|git@|file:)/.test(repository) || path.isAbsolute(repository)) {
    return repository;
  }
  return `https://github.com/${repository}.git`;
}

export function inspectFileDigest(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const bytes = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  return { bytes: bytes.length, sha256 };
}

export async function resolveReplCommit(repository, ref = DEFAULT_REF) {
  if (/^[0-9a-f]{40}$/i.test(ref)) return ref.toLowerCase();
  const refs = ref === 'HEAD' || ref.startsWith('refs/')
    ? [ref]
    : [`refs/heads/${ref}`, `refs/tags/${ref}`];
  // Annotated tags advertise both the tag object and its peeled commit.
  const names = refs.flatMap(name => name.startsWith('refs/tags/') ? [`${name}^{}`, name] : [name]);
  const { stdout } = await execFileAsync('git', [
    'ls-remote', '--', normalizeRepositoryUrl(repository), ...names,
  ]);
  const revisions = new Map(stdout.trim().split('\n').map(line => {
    const [sha, name] = line.split('\t');
    return [name, sha];
  }));
  const commit = names.map(name => revisions.get(name)).find(Boolean);
  if (!commit) throw new Error(`Could not resolve REPL ref: ${ref}`);
  return commit;
}

export async function checkoutRepl({
  checkoutDir,
  repository,
  commit,
  gitReference,
  keep = false,
}) {
  fs.mkdirSync(path.dirname(checkoutDir), { recursive: true });
  if (!keep && fs.existsSync(checkoutDir)) {
    fs.rmSync(checkoutDir, { recursive: true, force: true });
  }
  if (!fs.existsSync(checkoutDir)) {
    const repoUrl = normalizeRepositoryUrl(repository);
    const args = ['clone', '--no-checkout'];
    if (gitReference) {
      args.push('--reference', path.resolve(gitReference));
    }
    args.push('--', repoUrl, checkoutDir);
    await runCommand(['git', ...args], { cwd: path.dirname(checkoutDir) });
    await runCommand(['git', 'checkout', '--detach', commit], { cwd: checkoutDir });
  }

  // Never pick up the parent harness's HEAD from a non-checkout directory.
  if (!fs.existsSync(path.join(checkoutDir, '.git'))) {
    throw new Error(`Expected a REPL checkout at ${checkoutDir}. Retry without --keep.`);
  }
  const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: checkoutDir });
  if (stdout.trim() !== commit) {
    throw new Error(`Expected REPL commit ${commit} at ${checkoutDir}, found ${stdout.trim()}. Retry without --keep.`);
  }
}

export async function prepareCheckout({ checkoutDir, candidate, packShared = null }) {
  const manifestPath = path.join(checkoutDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const updated = applyCandidateManifest(pkg, candidate, packShared);
  fs.writeFileSync(manifestPath, `${JSON.stringify(updated, null, 2)}\n`);

  const installedWebDir = path.join(checkoutDir, 'node_modules/@utoo/web');
  if (candidate.kind === 'tarball') {
    fs.rmSync(installedWebDir, { recursive: true, force: true });
  }
  const installedPackSharedDir = path.join(checkoutDir, 'node_modules/@utoo/pack-shared');
  if (packShared?.kind === 'tarball') {
    fs.rmSync(installedPackSharedDir, { recursive: true, force: true });
  }

  const installArgs = [...REPL_PNPM, 'install', '--no-frozen-lockfile'];
  if (candidate.kind === 'tarball' || packShared?.kind === 'tarball') {
    installArgs.push('--force');
  }
  await runCommand(installArgs, { cwd: checkoutDir, env: cleanBuildEnv() });

  const installedPkg = JSON.parse(
    fs.readFileSync(path.join(installedWebDir, 'package.json'), 'utf8'),
  );
  const wasmDigest = inspectFileDigest(
    path.join(installedWebDir, 'esm/utoo/index_bg.wasm'),
  );
  const tarballDigest = candidate.tarballPath
    ? inspectFileDigest(candidate.tarballPath)
    : null;
  const packSharedVersion =
    packShared && fs.existsSync(path.join(installedPackSharedDir, 'package.json'))
      ? JSON.parse(fs.readFileSync(path.join(installedPackSharedDir, 'package.json'), 'utf8')).version
      : null;

  return {
    checkoutDir,
    label: candidate.label,
    kind: candidate.kind,
    spec: candidate.spec,
    version: installedPkg.version,
    wasmBytes: wasmDigest?.bytes ?? null,
    wasmSha256: wasmDigest?.sha256 ?? null,
    tarballBytes: tarballDigest?.bytes ?? null,
    ...(packShared
      ? {
          packShared: {
            label: packShared.label,
            kind: packShared.kind,
            spec: packShared.spec,
            version: packSharedVersion,
          },
        }
      : {}),
  };
}

export async function buildScenario(checkoutDir, scenarioName) {
  await execFileAsync('git', ['checkout', '--', 'app/demo_raw', 'app/demoFiles.ts'], {
    cwd: checkoutDir,
  });
  await execFileAsync('git', ['clean', '-fd', 'app/demo_raw'], {
    cwd: checkoutDir,
  });

  if (scenarioName !== 'utoo-repl') {
    await runCommand(['node', PREPARE_FIXTURE_SCRIPT, '--fixture', scenarioName], {
      cwd: checkoutDir,
      env: cleanBuildEnv(),
    });
  }

  await runCommand([...REPL_PNPM, 'build'], {
    cwd: checkoutDir,
    env: cleanBuildEnv(process.env, { production: true }),
  });
}
