import { expect, test } from '@playwright/test';
import { editFileByPath, waitForInstall } from './helpers.mjs';

test.beforeEach(async ({ page }) => {
  await waitForInstall(page);
});

test('renders EVJS 0.2 routes with Tailwind and preserves dialog state on HMR', async ({ page }) => {
  await page.getByTitle('Dev with HMR').click();
  const app = page.frameLocator('iframe[title="preview"]');
  const heading = app.getByRole('heading', { name: 'EVJS Web Fixture' });
  await expect(heading).toBeVisible({ timeout: 180_000 });

  // Match text-3xl exactly. Chromium's unstyled h1 is already 32px and bold.
  await expect(heading).toHaveCSS('font-size', '30px');
  await expect(heading).toHaveCSS('font-weight', '700');

  // Exercise @evjs/client hash routing and Radix/shadcn gallery rendering.
  await app.getByRole('link', { name: 'Open Component Gallery' }).click();
  await expect(app.getByRole('heading', { name: 'Component Gallery' })).toBeVisible();
  await app.getByRole('tab', { name: 'Details' }).click();
  await expect(app.getByText('Details panel content')).toBeVisible();
  await app.getByRole('link', { name: 'Back Home' }).click();
  await expect(heading).toBeVisible();

  // Keep both local component state and a Radix Dialog open across HMR.
  const counter = app.getByRole('button', { name: /^Count: / });
  await counter.click();
  await expect(app.getByRole('button', { name: 'Count: 1' })).toBeVisible();
  await app.getByRole('button', { name: 'Open Dialog' }).click();
  await expect(app.getByRole('heading', { name: 'EVJS Dialog Title' })).toBeVisible();

  await editFileByPath(
    page,
    ['src'],
    'HomePage.tsx',
    'EVJS Dialog Title',
    'EVJS Dialog Updated',
  );

  // A full reload would close the dialog and reset the counter to 0.
  await expect(app.getByRole('heading', { name: 'EVJS Dialog Updated' })).toBeVisible();
  await expect(app.getByRole('heading', { name: 'EVJS Dialog Title' })).toHaveCount(0);
  // Close the modal so Radix removes aria-hidden from background controls.
  await app.getByRole('button', { name: 'Close' }).click();
  await expect(app.getByRole('button', { name: 'Count: 1' })).toBeVisible();
  expect(await page.pageErrors()).toEqual([]);
});

test('reports tailwind.config.js in build error stack and recovers after repair', async ({
  page,
}) => {
  const probe = '__utooTailwindConfigErrorProbe__';
  const originalHeader = 'module.exports = {';
  const brokenHeader = `void ${probe};\n${originalHeader}`;

  await editFileByPath(
    page,
    [],
    'tailwind.config.js',
    originalHeader,
    brokenHeader,
  );

  const [buildErrorLog] = await Promise.all([
    page.waitForEvent('console', {
      predicate: (message) =>
        message.type() === 'error' &&
        message.text().includes('Utoopack build failed') &&
        message.text().includes(`${probe} is not defined`),
      timeout: 180_000,
    }),
    page.getByTitle('Build with Production').click(),
  ]);

  const errorText = buildErrorLog.text();
  expect(errorText).toContain(`ReferenceError: ${probe} is not defined`);
  const afterError = errorText.slice(errorText.indexOf(`${probe} is not defined`));
  const firstFrame = afterError.match(/\[?at\s+[^\r\n]+/)?.[0] ?? '';
  expect(firstFrame).toMatch(/tailwind\.config\.js:\d+:\d+/);
  expect(firstFrame).not.toContain('blob:');

  await editFileByPath(
    page,
    [],
    'tailwind.config.js',
    brokenHeader,
    originalHeader,
  );
  await page.getByTitle('Build with Production').click();

  const app = page.frameLocator('iframe[title="preview"]');
  const heading = app.getByRole('heading', { name: 'EVJS Web Fixture' });
  await expect(heading).toBeVisible({ timeout: 180_000 });
  await expect(heading).toHaveCSS('font-size', '30px');
  await expect(heading).toHaveCSS('font-weight', '700');
  expect(await page.pageErrors()).toEqual([]);
});
