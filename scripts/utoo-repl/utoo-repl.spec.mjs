import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // REPL enables the build controls before installing the demo into OPFS.
  const [installation] = await Promise.all([
    page.waitForEvent('console', {
      predicate: (message) => /Finished to install dependencies|Dependency installation failed:/.test(message.text()),
      timeout: 5 * 60_000,
    }),
    page.goto('/', { waitUntil: 'domcontentloaded' }),
  ]);
  expect(installation.text()).toContain('Finished to install dependencies');
});

async function editFile(page, file, before, after) {
  await page.getByRole('treeitem', { name: file, exact: true }).click();
  // Monaco preloads models for type checking. Edit only the active file so
  // the change goes through the REPL's own save handler and file watcher.
  const model = await page.waitForFunction((name) => {
    const active = window.monaco?.editor.getEditors()[0]?.getModel();
    return active?.uri.path.endsWith(`/src/${name}`) && active;
  }, file, { timeout: 60_000 });
  const source = await model.evaluate((editor) => editor.getValue());
  expect(source).toContain(before);
  await model.evaluate((editor, text) => editor.setValue(text), source.replace(before, after));
  await expect(page.getByTitle('Unsaved changes')).toBeVisible();
  // The modal may still have keyboard focus inside the preview iframe.
  await page.getByRole('tab', { selected: true }).press('Control+s');
  await expect(page.getByTitle('Unsaved changes')).toHaveCount(0);
}

test('updates the live preview without losing React state', async ({ page }) => {
  await page.getByTitle('Dev with HMR').click();
  const app = page.frameLocator('iframe[title="preview"]');
  const launch = app.getByRole('button', { name: 'Launch Instance' });
  await expect(launch).toBeVisible({ timeout: 180_000 });
  await launch.click();
  await expect(app.getByText('System Initialization')).toBeVisible();

  await page.getByText('src', { exact: true }).click();
  await editFile(page, 'App.tsx', 'System Initialization', 'Updated via HMR');

  // A full reload would close the modal.
  await expect(app.getByText('Updated via HMR')).toBeVisible();
  await expect(app.getByText('System Initialization')).toHaveCount(0);
  expect(await page.pageErrors()).toEqual([]);
});
