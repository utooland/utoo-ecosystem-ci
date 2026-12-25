import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_FIXTURES_ROOT = fileURLToPath(new URL('../fixtures', import.meta.url));
const REQUIRED_FIXTURE_FILES = ['package.json', 'package-lock.json', 'utoopack.json'];
const EXTRA_CONFIG_FILES = ['tsconfig.json', 'ev.config.ts', 'components.json', 'index.html'];

function parseArgs(argv) {
  const options = { fixtureName: undefined };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--fixture') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) {
        throw new Error('--fixture requires a value');
      }
      options.fixtureName = value;
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!options.fixtureName) {
    throw new Error('Missing required --fixture <name>');
  }
  return options;
}

function patchDemoFilesConfig(demoFilesPath) {
  const source = fs.readFileSync(demoFilesPath, 'utf8');
  const pattern = /const configFiles = \[([\s\S]*?)\];/;
  const match = source.match(pattern);
  if (!match) {
    throw new Error(`Could not locate configFiles array in ${demoFilesPath}`);
  }

  const existing = [...match[1].matchAll(/["']([^"']+)["']/g)].map((entry) => entry[1]);
  const merged = [...existing];
  for (const file of EXTRA_CONFIG_FILES) {
    if (!merged.includes(file)) {
      merged.push(file);
    }
  }

  const formatted = [
    'const configFiles = [',
    ...merged.map((file) => `    "${file}",`),
    '  ];',
  ].join('\n');

  fs.writeFileSync(demoFilesPath, source.replace(pattern, formatted));
}

export function prepareUtooReplFixture({
  consumerRoot = process.cwd(),
  fixtureName,
  fixturesRoot = DEFAULT_FIXTURES_ROOT,
}) {
  const manifestPath = path.join(consumerRoot, 'package.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing consumer package.json at ${manifestPath}`);
  }
  const consumerPackage = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!consumerPackage.dependencies?.['@utoo/web']) {
    throw new Error('Expected a utoo-repl checkout depending directly on @utoo/web');
  }

  const demoRawDir = path.join(consumerRoot, 'app', 'demo_raw');
  const demoFilesPath = path.join(consumerRoot, 'app', 'demoFiles.ts');
  if (!fs.existsSync(demoRawDir) || !fs.existsSync(demoFilesPath)) {
    throw new Error('Expected app/demo_raw and app/demoFiles.ts in the utoo-repl checkout');
  }

  if (!/^[\w.-]+$/.test(fixtureName)) {
    throw new Error(`Invalid fixture name: ${fixtureName}`);
  }
  const fixtureDir = path.join(fixturesRoot, fixtureName);
  if (!fs.existsSync(fixtureDir) || !fs.statSync(fixtureDir).isDirectory()) {
    throw new Error(`Fixture directory does not exist: ${fixtureDir}`);
  }
  for (const file of REQUIRED_FIXTURE_FILES) {
    const filePath = path.join(fixtureDir, file);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Fixture "${fixtureName}" is missing required file: ${file}`);
    }
  }

  fs.rmSync(demoRawDir, { recursive: true, force: true });
  fs.cpSync(fixtureDir, demoRawDir, { recursive: true });
  patchDemoFilesConfig(demoFilesPath);

  return { demoRawDir, demoFilesPath, fixtureDir };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { fixtureName } = parseArgs(process.argv.slice(2));
  const { demoRawDir } = prepareUtooReplFixture({ fixtureName });
  console.log(`Prepared utoo-repl fixture "${fixtureName}" at ${demoRawDir}`);
}
