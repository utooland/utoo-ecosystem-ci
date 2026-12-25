import { expect, test } from '@playwright/test';
import { editFileByPath, waitForInstall } from './helpers.mjs';

test.beforeEach(async ({ page }) => {
  await waitForInstall(page);
});

test('renders React Kanban app with Tailwind and preserves state on HMR', async ({ page }) => {
  await page.getByTitle('Dev with HMR').click();
  const app = page.frameLocator('iframe[title="preview"]');
  const heading = app.getByRole('heading', { name: 'Task Board' });
  await expect(heading).toBeVisible({ timeout: 180_000 });

  // Confirm Tailwind CSS utilities were compiled and applied.
  const headingStyle = await heading.evaluate((element) => {
    const computed = window.getComputedStyle(element);
    return { fontSize: computed.fontSize, fontWeight: computed.fontWeight };
  });
  expect(Number.parseFloat(headingStyle.fontSize)).toBeGreaterThanOrEqual(22);
  expect(Number.parseInt(headingStyle.fontWeight, 10)).toBeGreaterThanOrEqual(600);

  // Exercise react-hook-form + zod + Radix Sheet task creation.
  await app.getByRole('button', { name: 'Add Task (To Do)' }).click();
  await expect(app.getByRole('heading', { name: 'New Task' })).toBeVisible();
  await app.getByLabel('Title').fill('Check Fast Refresh');
  await app.getByRole('button', { name: 'Create Task' }).click();
  await expect(app.getByText('Check Fast Refresh')).toBeVisible();
  await expect(app.getByText('Total tasks: 2')).toBeVisible();

  // Keep filter state and an open Sheet while editing a nested TSX file.
  await app.getByLabel('Search tasks').fill('Check');
  await app.getByRole('button', { name: 'Add Task (To Do)' }).click();
  await expect(app.getByRole('heading', { name: 'New Task' })).toBeVisible();

  await editFileByPath(
    page,
    ['src', 'pages', 'Todo'],
    'index.tsx',
    'Task Board',
    'Task Board Updated',
  );

  // A full reload would close the sheet and clear the search filter.
  await expect(app.getByText('Task Board Updated', { exact: true })).toBeVisible();
  await expect(app.getByRole('heading', { name: 'New Task' })).toBeVisible();
  // Close the sheet so Radix removes aria-hidden from background controls.
  await app.getByRole('button', { name: 'Close' }).click();
  await expect(app.getByRole('heading', { name: 'Task Board Updated' })).toBeVisible();
  await expect(app.getByLabel('Search tasks')).toHaveValue('Check');
  await expect(app.getByText('Total tasks: 2')).toBeVisible();
  expect(await page.pageErrors()).toEqual([]);
});
