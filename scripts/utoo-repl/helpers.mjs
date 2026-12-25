import { expect } from '@playwright/test';

export async function waitForInstall(page) {
  // REPL enables the build controls before installing the demo into OPFS.
  const [installation] = await Promise.all([
    page.waitForEvent('console', {
      predicate: (message) =>
        /Finished to install dependencies|Dependency installation failed:/.test(
          message.text(),
        ),
      timeout: 5 * 60_000,
    }),
    page.goto('/', { waitUntil: 'domcontentloaded' }),
  ]);
  expect(installation.text()).toContain('Finished to install dependencies');
}

export async function editFileByPath(page, directoryParts, fileName, before, after) {
  for (const part of directoryParts) {
    // Directory treeitems include a refresh button in their accessible name.
    const item = page.getByText(part, { exact: true });
    await expect(item).toBeVisible({ timeout: 30_000 });
    await item.click();
  }

  const targetItem = page.getByRole('treeitem', { name: fileName, exact: true });
  await expect(targetItem).toBeVisible({ timeout: 30_000 });
  await targetItem.click();

  const relativePath = [...directoryParts, fileName].join('/');
  // Monaco preloads models for type checking. Edit only the active file so
  // the change goes through the REPL's own save handler and file watcher.
  const model = await page.waitForFunction(
    (expectedSuffix) => {
      const active = window.monaco?.editor.getEditors()[0]?.getModel();
      return active?.uri.path.endsWith(`/${expectedSuffix}`) && active;
    },
    relativePath,
    { timeout: 60_000 },
  );
  const source = await model.evaluate((editor) => editor.getValue());
  expect(source).toContain(before);
  await model.evaluate(
    (editor, text) => editor.setValue(text),
    source.replace(before, after),
  );
  await expect(page.getByTitle('Unsaved changes')).toBeVisible();
  // The modal may still have keyboard focus inside the preview iframe.
  await page.getByRole('tab', { selected: true }).press('Control+s');
  await expect(page.getByTitle('Unsaved changes')).toHaveCount(0);
}
