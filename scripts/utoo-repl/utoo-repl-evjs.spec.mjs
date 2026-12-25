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

  // Confirm Tailwind CSS utilities were compiled and applied.
  const headingStyle = await heading.evaluate((element) => {
    const computed = window.getComputedStyle(element);
    return { fontSize: computed.fontSize, fontWeight: computed.fontWeight };
  });
  expect(Number.parseFloat(headingStyle.fontSize)).toBeGreaterThanOrEqual(28);
  expect(Number.parseInt(headingStyle.fontWeight, 10)).toBeGreaterThanOrEqual(600);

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
