import { build, expect, output, test, update } from './helpers.mjs';

const soft = expect.configure({ soft: true });
const syntaxError = expect.objectContaining({
  severity: 'error',
  filePath: expect.stringMatching(/src\/main\.js$/),
  title: expect.objectContaining({ value: expect.stringMatching(/unexpected|syntax|expected/i) }),
  source: expect.objectContaining({
    range: expect.objectContaining({ start: { line: 0, column: 6 } }),
  }),
});

async function ready(page) {
  await update(page);
  await page.evaluate(() => lab.render());
  await expect.poll(() => page.evaluate(() => lab.hmr.length)).toBeGreaterThan(0);
}

async function remember(page) {
  await page.evaluate(() => {
    lab.before = lab.frame.contentDocument;
    lab.before.querySelector('input').value = 'unsaved';
  });
}

async function checkState(page, result) {
  await expect.poll(() => page.evaluate(() => {
    const doc = lab.frame.contentDocument;
    return {
      result: doc.body.dataset.result,
      sameDocument: doc === lab.before,
      input: doc.querySelector('input').value,
    };
  })).toEqual({ result, sameDocument: true, input: 'unsaved' });
}

for (const mode of ['production', 'dev', 'lazy dev']) {
  test(`#3561 first dynamic import and edited module in ${mode}`, async ({ host }) => {
    const view = tag => `
      window.loaded = "${tag}";
      export default "${tag}";
      if (module.hot) module.hot.accept();
    `;
    const production = mode === 'production';
    const lazy = mode === 'lazy dev';
    const manifests = [];
    host.on('response', response => {
      if (response.url().includes('lazy-compilation-')) {
        manifests.push({ status: response.status(), preview: response.fromServiceWorker() });
      }
    });
    await host.evaluate(async source => {
      await lab.mount();
      lab.config.stats = true;
      await lab.seed(`
        document.body.dataset.result = "ready";
        window.loadChunk = async () => {
          const view = await import("./view.js");
          document.body.dataset.result = view.default;
          return view.default;
        };
      `);
      await lab.write('src/view.js', source);
      await lab.preview();
    }, view('TAG_one'));

    if (production) {
      await build(host);
      await host.evaluate(() => lab.render());
    } else {
      await host.evaluate(lazy => lab.dev({ hot: true, lazyDynamicImports: lazy }), lazy);
      await ready(host);
    }
    await remember(host);
    await checkState(host, 'ready');
    expect(await host.evaluate(() => lab.frame.contentWindow.loaded)).toBeUndefined();
    const load = () => host.evaluate(() => lab.frame.contentWindow.loadChunk());
    try {
      expect(await load()).toBe('TAG_one');
    } finally {
      if (lazy) expect.soft(manifests).toContainEqual({ status: 200, preview: true });
    }
    await checkState(host, 'TAG_one');
    expect(await host.evaluate(() => lab.tags())).toContain('TAG_one');

    if (production) {
      await host.evaluate(source => lab.write('src/view.js', source), view('TAG_two'));
      await build(host);
      await host.evaluate(() => lab.render());
      await remember(host);
    } else {
      await update(host, view('TAG_two'), 'src/view.js');
      await expect.poll(() => host.evaluate(() => lab.hmr)).toContain('partial');
      await expect.poll(() => host.evaluate(() => lab.frame.contentWindow.loaded)).toBe('TAG_two');
    }
    expect(await load()).toBe('TAG_two');
    await checkState(host, 'TAG_two');
  });
}

test('#3563 a standalone ESM build reports the syntax error without process and recovers', async ({ host }) => {
  const result = await host.evaluate(async () => {
    await lab.mount();
    await lab.seed('const =');
    try {
      return (await lab.project.build({ config: lab.config })).issues;
    } catch (error) {
      return { name: error.name, message: error.message };
    }
  });
  expect.soft(result).toEqual(expect.arrayContaining([syntaxError]));
  await host.evaluate(() => lab.write('src/main.js', 'document.body.dataset.result = "TAG_fixed"'));
  await build(host);
  expect(await host.evaluate(() => lab.tags())).toEqual(['TAG_fixed']);
});

const liveSource = tag => `
  document.body.dataset.result = "${tag}";
  if (module.hot) module.hot.accept(error => document.body.dataset.error = error.message);
`;

for (const mode of ['initial', 'edited', 'shim control']) {
  test(`#3563 dev delivers diagnostics and recovers after a syntax error (${mode})`, async ({ host }) => {
    const initial = mode === 'initial';
    await host.evaluate(async ({ source, shim }) => {
      await lab.mount({ shim });
      await lab.seed(source);
      await lab.preview();
      await lab.dev();
    }, { source: initial ? 'const =' : liveSource('TAG_initial'), shim: mode === 'shim control' });
    if (!initial) {
      await ready(host);
      await remember(host);
      await checkState(host, 'TAG_initial');
      await host.evaluate(() => lab.write('src/main.js', 'const ='));
    }
    await soft.poll(() => host.evaluate(() => lab.updates), {
      message: 'onUpdate must include a source diagnostic before repair',
    }).toContainEqual(expect.arrayContaining([syntaxError]));

    await update(host, liveSource('TAG_fixed'));
    if (initial) await host.evaluate(() => lab.render());
    await expect.poll(() => host.evaluate(() => lab.frame.contentDocument.body?.dataset.result))
      .toBe('TAG_fixed');
    await expect.poll(() => host.evaluate(() => lab.hmr.length)).toBeGreaterThan(0);
    // Error recovery can trigger a runtime reload. Require actual HMR on both subsequent edits.
    await remember(host);
    for (const tag of ['TAG_second', 'TAG_third']) {
      await update(host, liveSource(tag));
      await checkState(host, tag);
    }
  });
}

test('install, preview, HMR, diagnose, repair, build and reopen the same cached project', async ({ host }) => {
  const source = version => `
    import tag from "demo-dep";
    document.body.dataset.result = tag + "-${version}";
    if (module.hot) module.hot.accept();
  `;
  await host.evaluate(async entry => {
    await lab.mount({ shim: true });
    await lab.seed(entry);
    await lab.install('demo-dep', '1.0.0', true);
    await lab.preview();
    await lab.dev();
  }, source('first'));
  await ready(host);
  await remember(host);
  await checkState(host, 'TAG_registry_1-first');
  await update(host, source('second'));
  await checkState(host, 'TAG_registry_1-second');

  const issues = await host.evaluate(async () => {
    await lab.stop();
    await lab.write('src/main.js', 'const =');
    return (await lab.project.build({ config: lab.config })).issues;
  });
  expect(issues).toContainEqual(syntaxError);
  await host.evaluate(entry => lab.write('src/main.js', entry), source('fixed'));

  const cold = await build(host, { persistentCaching: true });
  expect(cold.hit).toBe(false);
  const production = { tags: ['TAG_registry_1'], rendered: 'TAG_registry_1-fixed' };
  expect(await output(host)).toEqual(production);
  await host.evaluate(async () => {
    await lab.close();
    await lab.mount({ shim: true });
    await lab.preview();
  });
  const warm = await build(host, { persistentCaching: true });
  expect(warm.hit).toBe(true);
  expect(await output(host)).toEqual(production);
});
