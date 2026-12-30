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

export function normalizeWebCandidateSpec(input, cwd = process.cwd()) {
  if (!input || !String(input).trim()) {
    throw new Error('The @utoo/web spec must not be empty');
  }
  const raw = String(input).trim().replace(/^@utoo\/web@/, '');
  if (raw.startsWith('file:')) {
    const filePath = path.resolve(cwd, raw.slice('file:'.length));
    if (!fs.existsSync(filePath)) {
      throw new Error(`Local @utoo/web tarball does not exist: ${filePath}`);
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
      throw new Error(`Local @utoo/web tarball does not exist: ${filePath}`);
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

export async function prepareCheckout({
  checkoutDir,
  candidate,
  repository = DEFAULT_REPOSITORY,
  ref = DEFAULT_REF,
  gitReference,
  keep = false,
}) {
  fs.mkdirSync(path.dirname(checkoutDir), { recursive: true });
  if (!keep && fs.existsSync(checkoutDir)) {
    fs.rmSync(checkoutDir, { recursive: true, force: true });
  }
  if (!fs.existsSync(checkoutDir)) {
    const repoUrl = normalizeRepositoryUrl(repository);
    const args = ['clone'];
    if (gitReference) {
      args.push('--reference', path.resolve(gitReference));
    }
    args.push('--branch', ref, repoUrl, checkoutDir);
    await runCommand(['git', ...args], { cwd: path.dirname(checkoutDir) });
  }

  const manifestPath = path.join(checkoutDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!pkg.dependencies?.['@utoo/web']) {
    throw new Error(`Expected @utoo/web dependency in ${manifestPath}`);
  }
  pkg.dependencies['@utoo/web'] = candidate.spec;
  fs.writeFileSync(manifestPath, `${JSON.stringify(pkg, null, 2)}\n`);

  const installedWebDir = path.join(checkoutDir, 'node_modules/@utoo/web');
  if (candidate.kind === 'tarball') {
    fs.rmSync(installedWebDir, { recursive: true, force: true });
  }

  const installArgs = [...REPL_PNPM, 'install', '--no-frozen-lockfile'];
  if (candidate.kind === 'tarball') {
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

  return {
    checkoutDir,
    label: candidate.label,
    kind: candidate.kind,
    spec: candidate.spec,
    version: installedPkg.version,
    wasmBytes: wasmDigest?.bytes ?? null,
    wasmSha256: wasmDigest?.sha256 ?? null,
    tarballBytes: tarballDigest?.bytes ?? null,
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
