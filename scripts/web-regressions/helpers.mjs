import { test as base, expect } from '@playwright/test';
import { serve } from './server.mjs';

export { expect };

export const test = base.extend({
  server: async ({}, use) => {
    const server = await serve();
    try {
      await use(server);
    } finally {
      await server.close();
    }
  },
  host: async ({ page, server }, use) => {
    await openHost(page, server);
    try {
      await use(page);
    } finally {
      await page.evaluate(() => lab.close());
    }
  },
});

export async function openHost(page, server) {
  const errors = new Set();
  page.on('pageerror', error => {
    if (!errors.has(error.message)) console.error(error.message);
    errors.add(error.message);
  });
  await page.goto(server.origin);
  expect(await page.evaluate(() => [crossOriginIsolated, typeof window.lab, typeof globalThis.process]))
    .toEqual([true, 'object', 'undefined']);
  expect(await page.evaluate(async () => (await navigator.storage.getDirectory()).kind)).toBe('directory');
}

export async function build(page, options = {}) {
  const result = await page.evaluate(opts => lab.project.build({ config: lab.config, ...opts }), options);
  expect(result.issues).toEqual([]);
  return result.persistentCacheStats;
}

export async function output(page) {
  return page.evaluate(async () => ({ tags: await lab.tags(), rendered: await lab.render() }));
}

export async function update(page, source, file = 'src/main.js') {
  const count = source === undefined ? 0 : await page.evaluate(async ([file, source]) => {
    const before = lab.updates.length;
    await lab.write(file, source);
    return before;
  }, [file, source]);
  await expect.poll(() => page.evaluate(() => lab.updates.length)).toBeGreaterThan(count);
  expect(await page.evaluate(index => lab.updates[index], count)).toEqual([]);
}
