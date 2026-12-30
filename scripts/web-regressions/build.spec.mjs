import { chromium } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { build, expect, openHost, output, test } from './helpers.mjs';

const entry = 'import tag from "demo-dep"; document.body.dataset.result = tag';
const expected = rendered => ({ tags: [rendered], rendered });

async function installDependency(page, server, major) {
  const version = `${major}.0.0`;
  const pathname = `/demo-dep/${version}.tgz`;
  const lock = await page.evaluate(v => lab.install('demo-dep', v), version);
  expect(lock).toMatchObject({ version, resolved: server.origin + pathname });
  expect(server.requests).toContainEqual({ pathname, status: 200 });
  return page.evaluate(async () => {
    let dir = await navigator.storage.getDirectory();
    for (const part of ['lab', 'node_modules', 'demo-dep']) dir = await dir.getDirectoryHandle(part);
    const link = await dir.getFileHandle('fuse.link');
    return {
      link: await (await link.getFile()).text(),
      file: await lab.read('node_modules/demo-dep/index.js'),
    };
  });
}

test('#3555 upgrades the installed file, bundle and fresh iframe on one Project', async ({ host, server }) => {
  await host.evaluate(async source => {
    await lab.mount();
    await lab.seed(source);
    await lab.preview();
  }, entry);
  const first = await installDependency(host, server, 1);
  expect(first.file).toContain('TAG_registry_1');
  await build(host, { persistentCaching: false });
  expect(await output(host)).toEqual(expected('TAG_registry_1'));

  const second = await installDependency(host, server, 2);
  expect(second.link).not.toEqual(first.link);
  await build(host, { persistentCaching: false });
  expect({ file: second.file, ...await output(host) }).toEqual({
    file: expect.stringContaining('TAG_registry_2'), ...expected('TAG_registry_2'),
  });
});

test('#3555 resolves a previously missing import after install', async ({ host, server }) => {
  const issues = await host.evaluate(async source => {
    await lab.mount({ shim: true });
    await lab.seed(source);
    await lab.preview();
    return (await lab.project.build({ config: lab.config })).issues;
  }, entry);
  expect(issues).toContainEqual(expect.objectContaining({
    severity: 'error', filePath: expect.stringContaining('src/main.js'),
  }));
  expect(JSON.stringify(issues)).toMatch(/resolve.*demo-dep/i);
  const installed = await installDependency(host, server, 1);
  expect(installed.file).toContain('TAG_registry_1');
  await build(host);
  expect(await output(host)).toEqual(expected('TAG_registry_1'));
});

for (const kind of ['inline', 'installed']) {
  test(`#3556 invalidates a changed ${kind} loader across browser restarts`, async ({ server }, info) => {
    const profile = info.outputPath('profile');
    async function round(tag, { seed, change, ignorePersistentCache = false } = {}) {
      const context = await chromium.launchPersistentContext(profile, { headless: true });
      try {
        const page = await context.newPage();
        await openHost(page, server);
        try {
          const loader = kind === 'inline' ? tag : 'installed';
          await page.evaluate(options => lab.mount(options), { loader });
          if (seed) await page.evaluate(() => lab.seed());
          if (kind === 'installed') {
            const version = tag === 'A' ? '1.0.0' : '2.0.0';
            if (seed || change) {
              const pkg = await page.evaluate(v => lab.install('demo-loader', v, true), version);
              expect(pkg.version).toBe(version);
            }
            const file = await page.evaluate(() => lab.read('node_modules/demo-loader/index.js'));
            expect(file).toContain(`TAG_${tag}_`);
          }
          const config = await page.evaluate(() => ({
            ...lab.config, module: { rules: { '*.js': { loaders: [{ loader: 'demo-loader' }] } } },
          }));
          const cache = await build(page, { config, persistentCaching: true, ignorePersistentCache });
          return { cache, tags: await page.evaluate(() => lab.tags()) };
        } finally {
          await page.evaluate(() => lab.close());
        }
      } finally {
        await context.close();
      }
    }

    try {
      const seed = await round('A', { seed: true });
      expect(seed.cache.hit).toBe(false);
      expect(seed.tags).toEqual(['TAG_A_first']);
      const same = await round('A');
      expect(same.cache.hit).toBe(true);
      expect(same.tags).toEqual(seed.tags);
      const changed = await round('B', { change: true });
      const cold = await round('B', { ignorePersistentCache: true });
      expect(cold.cache).toMatchObject({ hit: false, state: 'ignored' });
      expect(cold.tags).toEqual(['TAG_B_first']);
      expect(changed.tags).toEqual(cold.tags);
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  });
}

test('#3557 control distinguishes direct local and registry imports without workspaces', async ({ host }) => {
  await host.evaluate(async () => {
    await lab.mount();
    await lab.seed(`
      import local from "../packages/demo-dep/index.js";
      import registry from "demo-dep";
      document.body.dataset.result = local + "|" + registry;
    `);
    await lab.mkdir('packages/demo-dep');
    await lab.write('packages/demo-dep/index.js', 'module.exports = "TAG_local"');
    await lab.install('demo-dep', '2.0.0');
    await lab.preview();
  });
  await build(host);
  expect(await output(host)).toEqual({
    tags: ['TAG_local', 'TAG_registry_2'], rendered: 'TAG_local|TAG_registry_2',
  });
});

for (const [cwd, spec] of [['/lab', '2.0.0'], ['/lab', 'workspace:*'], ['/', '2.0.0']]) {
  test(`#3557 discovers demo-dep@${spec} in the workspace at ${cwd}`, async ({ host, server }) => {
    const lock = await host.evaluate(async ({ cwd, spec, entry }) => {
      await lab.mount({ cwd });
      await lab.seed(entry);
      await lab.mkdir('packages/demo-dep');
      await lab.write('packages/demo-dep/package.json', JSON.stringify({
        name: 'demo-dep', version: '2.0.0', main: 'index.js',
      }));
      await lab.write('packages/demo-dep/index.js', 'module.exports = "TAG_local"');
      return lab.resolve({ 'demo-dep': spec }, { private: true, workspaces: ['packages/*'] });
    }, { cwd, spec, entry });
    expect.soft(JSON.parse(lock).packages).toMatchObject({
      'node_modules/demo-dep': { link: true, resolved: 'packages/demo-dep' },
      'packages/demo-dep': { version: '2.0.0' },
    });
    await host.evaluate(lock => lab.project.install(lock), lock);
    await host.evaluate(() => lab.preview());
    await build(host);
    const file = await host.evaluate(() => lab.read('node_modules/demo-dep/index.js'));
    expect.soft(server.requests.map(r => r.pathname)).not.toContain('/demo-dep/2.0.0.tgz');
    expect({ file, ...await output(host) }).toEqual({
      file: expect.stringContaining('TAG_local'), ...expected('TAG_local'),
    });
  });
}

for (const action of ['delete entry', 'overwrite entry', 'delete dist', 'clean control']) {
  test(`#3558 rebuilds unchanged sources after external changes: ${action}`, async ({ host }) => {
    const config = await host.evaluate(async action => {
      await lab.mount();
      await lab.seed();
      await lab.preview();
      const config = structuredClone(lab.config);
      if (action === 'delete dist') config.output.clean = false;
      else if (action !== 'clean control') delete config.output.clean;
      return config;
    }, action);
    const file = 'dist/static/main.js';
    await build(host, { config });
    const first = await host.evaluate(path => lab.read(path), file);
    expect(first.length).toBeGreaterThan(0);
    expect(await output(host)).toEqual(expected('TAG_first'));

    if (action === 'overwrite entry') {
      await host.evaluate(path => lab.write(path, 'window.overwritten = true'), file);
      expect(await host.evaluate(path => lab.read(path), file)).toBe('window.overwritten = true');
    } else if (action === 'delete dist') {
      await host.evaluate(() => lab.project.rm('dist', { recursive: true }));
      expect(await host.evaluate(() => lab.list('.'))).not.toContain('dist');
    } else {
      await host.evaluate(path => lab.project.rm(path), file);
      expect(await host.evaluate(() => lab.list('dist/static'))).not.toContain('main.js');
    }

    await build(host, { config });
    expect(await host.evaluate(() => lab.list('.'))).toContain('dist');
    expect(await host.evaluate(() => lab.list('dist/static'))).toContain('main.js');
    const restored = await host.evaluate(path => lab.read(path), file);
    expect.soft(restored === first, 'rebuild must restore the original entry bytes').toBe(true);
    expect(await output(host)).toEqual(expected('TAG_first'));
  });
}

test('#3566 recursive readdir agrees with a manual walk, including duplicate names', async ({ host }) => {
  const result = await host.evaluate(async () => {
    await lab.mount();
    await lab.mkdir('src/nested/deeper');
    await lab.mkdir('src/empty');
    await lab.write('src/nested/view.js', 'export default 1');
    await lab.write('src/nested/deeper/view.js', 'export default 2');
    async function walk(path) {
      const result = [];
      for (const entry of await lab.project.readdir(path)) {
        const child = path + '/' + entry.name;
        result.push(child.slice('src/'.length));
        if (entry.isDirectory()) result.push(...await walk(child));
      }
      return result.sort();
    }
    const recursive = await lab.project.readdir('src', { recursive: true });
    return {
      direct: await lab.list('src'),
      manual: await walk('src'),
      recursive: recursive.map(({ name, parentPath }) => {
        const path = parentPath ? parentPath + '/' + name : name;
        return path.replace(/^(?:\.\/|\/lab\/)?(?:src\/)?/, '');
      }).sort(),
    };
  });
  expect(result.direct).toEqual(['empty', 'nested']);
  expect(result.manual).toEqual([
    'empty', 'nested', 'nested/deeper', 'nested/deeper/view.js', 'nested/view.js',
  ]);
  expect(result.recursive).toEqual(result.manual);
});
