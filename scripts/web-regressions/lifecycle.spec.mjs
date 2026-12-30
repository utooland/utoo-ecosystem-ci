import { build, expect, test, update } from './helpers.mjs';

async function healthy(page, tag = 'TAG_reopened') {
  await page.evaluate(async tag => {
    await lab.mount();
    await lab.seed(`document.body.dataset.result = "${tag}"`);
  }, tag);
  await build(page);
  expect(await page.evaluate(() => lab.tags())).toEqual([tag]);
  await page.evaluate(async () => {
    await lab.project.dispose();
    await lab.close();
  });
}

for (const option of ['workerUrl', 'threadWorkerUrl']) {
  test(`#3560 a 404 for ${option} rejects before disposal and allows retry`, async ({ host, server }) => {
    await healthy(host, 'TAG_before');
    const pathname = '/' + option + '.missing.js';
    const result = await host.evaluate(async ({ option, pathname }) => {
      lab.project = lab.create({ [option]: location.origin + pathname });
      let phase = 'mount';
      const task = (async () => {
        await lab.project.mount();
        phase = 'seed';
        await lab.seed();
        phase = 'build';
        await lab.project.build({ config: lab.config });
      })();
      const deadline = Promise.withResolvers();
      const timer = setTimeout(() => deadline.resolve({ status: 'pending after 12s', phase }), 12_000);
      try {
        return await Promise.race([
          task.then(
            () => ({ status: 'resolved', phase }),
            error => ({ status: 'rejected', phase, name: error.name, message: error.message }),
          ),
          deadline.promise,
        ]);
      } finally {
        clearTimeout(timer);
      }
    }, { option, pathname });

    // Capture the API outcome first. An AbortError caused by cleanup must never count.
    await host.evaluate(() => lab.close());
    await healthy(host);
    expect(server.requests).toContainEqual({ pathname, status: 404 });
    expect(result, option + ' failed during ' + result.phase).toMatchObject({
      status: 'rejected',
      phase: expect.stringMatching(/^(mount|build)$/),
      message: expect.stringMatching(/worker|importScripts|404/i),
    });
    expect(result.name).not.toBe('AbortError');
  });
}

for (const mode of ['cancel', 'missing WASM']) {
  test(`#3562 repeated disposal preserves the mount error after ${mode}`, async ({ host, server }) => {
    const outcome = await host.evaluate(async mode => {
      async function settle(action) {
        try {
          await action();
          return { status: 'resolved' };
        } catch (error) {
          return { status: 'rejected', name: error.name, message: error.message };
        }
      }
      const project = lab.create(mode === 'cancel' ? {} : { wasmUrl: location.origin + '/missing.wasm' });
      const mounting = settle(() => project.mount());
      if (mode === 'missing WASM') await mounting;
      const first = await settle(() => project.dispose());
      const second = await settle(() => project.dispose());
      return { mount: await mounting, first, second };
    }, mode);
    await healthy(host);
    if (mode === 'cancel') {
      expect(outcome.mount).toMatchObject({ status: 'rejected', name: 'AbortError' });
    } else {
      expect(server.requests).toContainEqual({ pathname: '/missing.wasm', status: 404 });
      expect(outcome.mount).toMatchObject({
        status: 'rejected', message: expect.stringMatching(/wasm|webassembly|404|http status/i),
      });
    }
    expect([outcome.first, outcome.second], 'both disposals must resolve').toEqual([
      { status: 'resolved' }, { status: 'resolved' },
    ]);
  });
}

test('#3568 revokes inline Worker URLs after dev teardown and remount', async ({ host }) => {
  await host.evaluate(() => {
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    lab.blobs = new Set();
    lab.workers = [];
    lab.revoked = new Set();
    URL.createObjectURL = blob => {
      const url = create(blob);
      lab.blobs.add(url);
      return url;
    };
    URL.revokeObjectURL = url => {
      lab.revoked.add(url);
      revoke(url);
    };
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options);
        if (lab.blobs.has(url)) lab.workers.push(url);
      }
    };
  });

  for (let cycle = 0; cycle < 4; cycle++) {
    await host.evaluate(async () => {
      await lab.mount();
      await lab.seed();
      await lab.dev();
    });
    await update(host);
    expect(host.workers().length).toBeGreaterThan(0);
    const tag = 'TAG_cycle' + cycle;
    await update(host, `document.body.dataset.result = "${tag}"`);
    expect(await host.evaluate(() => lab.tags())).toEqual([tag]);
    await host.evaluate(() => lab.close());
    await expect.poll(() => host.workers().length).toBe(0);
  }

  const urls = await host.evaluate(() => [...new Set(lab.workers)]);
  expect(urls.length).toBeGreaterThan(0);
  await expect.configure({ soft: true }).poll(() => host.evaluate(() =>
    lab.workers.filter(url => !lab.revoked.has(url)),
  ), { timeout: 5000 }).toEqual([]);
  const readable = await host.evaluate(async urls => {
    const results = await Promise.allSettled(urls.map(url => fetch(url)));
    return urls.filter((_, index) => results[index].status === 'fulfilled');
  }, urls);
  expect.soft(readable).toEqual([]);
  await healthy(host);
});
