import { expect } from '@playwright/test';

export const SCENARIOS = Object.freeze({
  'utoo-repl': Object.freeze({
    name: 'utoo-repl',
    title: 'Utoo REPL (Default)',
    fixture: null,
    description: 'Default demo (antd + @ant-design/icons), Dev build, React modal HMR state preservation',
  }),
  'utoo-repl-evjs': Object.freeze({
    name: 'utoo-repl-evjs',
    title: 'Utoo REPL (EVJS 0.2)',
    fixture: 'utoo-repl-evjs',
    description: 'EVJS 0.2 hash routing, Tailwind CSS, Radix Dialog HMR state preservation',
  }),
  'utoo-repl-react-app': Object.freeze({
    name: 'utoo-repl-react-app',
    title: 'Utoo REPL (React App)',
    fixture: 'utoo-repl-react-app',
    description: 'React Kanban, react-hook-form + zod + Radix Sheet nested TSX HMR preservation',
  }),
});

export const SCENARIO_NAMES = Object.freeze(Object.keys(SCENARIOS));

export const INSTALL_MODES = Object.freeze(['cold', 'warm', 'warm-store']);

export function resolveInstallModes(spec = 'cold,warm') {
  const raw = String(spec || 'cold,warm').trim();
  if (raw === 'all') return [...INSTALL_MODES];
  const names = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (!names.length) {
    throw new Error('Empty --install-mode selector');
  }
  const unique = [];
  for (const name of names) {
    if (!INSTALL_MODES.includes(name)) {
      throw new Error(
        `Unknown --install-mode "${name}". Available: ${INSTALL_MODES.join(', ')}, all`,
      );
    }
    if (!unique.includes(name)) unique.push(name);
  }
  return unique;
}

export function resolveScenarios(spec = 'all') {
  const raw = String(spec || 'all').trim();
  if (raw === 'all') return [...SCENARIO_NAMES];
  const names = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (!names.length) {
    throw new Error('Empty --suite selector');
  }
  const unique = [];
  for (const name of names) {
    if (!SCENARIOS[name]) {
      throw new Error(
        `Unknown benchmark scenario "${name}". Available: ${SCENARIO_NAMES.join(', ')}, all`,
      );
    }
    if (!unique.includes(name)) unique.push(name);
  }
  return unique;
}

async function editFileByPath(page, directoryParts, fileName, before, after) {
  for (const part of directoryParts) {
    const item = page.getByText(part, { exact: true });
    await expect(item).toBeVisible({ timeout: 30_000 });
    await item.click();
  }

  const targetItem = page.getByRole('treeitem', { name: fileName, exact: true });
  await expect(targetItem).toBeVisible({ timeout: 30_000 });
  await targetItem.click();

  const relativePath = [...directoryParts, fileName].join('/');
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
  const hmrStartMs = Date.now();
  await page.getByRole('tab', { selected: true }).press('Control+s');
  await expect(page.getByTitle('Unsaved changes')).toHaveCount(0);
  return hmrStartMs;
}

export async function runScenarioFlow(page, scenarioName) {
  await page.getByTitle('Dev with HMR').click();
  const app = page.frameLocator('iframe[title="preview"]');

  if (scenarioName === 'utoo-repl') {
    const launch = app.getByRole('button', { name: 'Launch Instance' });
    await expect(launch).toBeVisible({ timeout: 180_000 });
    const devDoneMs = Date.now();
    await launch.click();
    await expect(app.getByText('System Initialization')).toBeVisible({ timeout: 60_000 });
    const hmrStartMs = await editFileByPath(
      page,
      ['src'],
      'App.tsx',
      'System Initialization',
      'Updated via HMR',
    );
    await expect(app.getByText('Updated via HMR')).toBeVisible({ timeout: 60_000 });
    await expect(app.getByText('System Initialization')).toHaveCount(0);
    return { devDoneMs, hmrStartMs, hmrDoneMs: Date.now() };
  }

  if (scenarioName === 'utoo-repl-evjs') {
    const heading = app.getByRole('heading', { name: 'EVJS Web Fixture' });
    await expect(heading).toBeVisible({ timeout: 180_000 });
    const devDoneMs = Date.now();
    await app.getByRole('link', { name: 'Open Component Gallery' }).click();
    await expect(app.getByRole('heading', { name: 'Component Gallery' })).toBeVisible({ timeout: 60_000 });
    await app.getByRole('tab', { name: 'Details' }).click();
    await expect(app.getByText('Details panel content')).toBeVisible({ timeout: 60_000 });
    await app.getByRole('link', { name: 'Back Home' }).click();
    await expect(heading).toBeVisible({ timeout: 60_000 });
    await app.getByRole('button', { name: /^Count: / }).click();
    await expect(app.getByRole('button', { name: 'Count: 1' })).toBeVisible({ timeout: 60_000 });
    await app.getByRole('button', { name: 'Open Dialog' }).click();
    await expect(app.getByRole('heading', { name: 'EVJS Dialog Title' })).toBeVisible({ timeout: 60_000 });
    const hmrStartMs = await editFileByPath(
      page,
      ['src'],
      'HomePage.tsx',
      'EVJS Dialog Title',
      'EVJS Dialog Updated',
    );
    await expect(app.getByRole('heading', { name: 'EVJS Dialog Updated' })).toBeVisible({ timeout: 60_000 });
    await expect(app.getByRole('heading', { name: 'EVJS Dialog Title' })).toHaveCount(0);
    const hmrDoneMs = Date.now();
    await app.getByRole('button', { name: 'Close' }).click();
    await expect(app.getByRole('button', { name: 'Count: 1' })).toBeVisible({ timeout: 60_000 });
    return { devDoneMs, hmrStartMs, hmrDoneMs };
  }

  if (scenarioName === 'utoo-repl-react-app') {
    const heading = app.getByRole('heading', { name: 'Task Board' });
    await expect(heading).toBeVisible({ timeout: 180_000 });
    const devDoneMs = Date.now();
    await app.getByRole('button', { name: 'Add Task (To Do)' }).click();
    await expect(app.getByRole('heading', { name: 'New Task' })).toBeVisible({ timeout: 60_000 });
    await app.getByLabel('Title').fill('Check Fast Refresh');
    await app.getByRole('button', { name: 'Create Task' }).click();
    await expect(app.getByText('Check Fast Refresh')).toBeVisible({ timeout: 60_000 });
    await expect(app.getByText('Total tasks: 2')).toBeVisible({ timeout: 60_000 });
    await app.getByLabel('Search tasks').fill('Check');
    await app.getByRole('button', { name: 'Add Task (To Do)' }).click();
    await expect(app.getByRole('heading', { name: 'New Task' })).toBeVisible({ timeout: 60_000 });
    const hmrStartMs = await editFileByPath(
      page,
      ['src', 'pages', 'Todo'],
      'index.tsx',
      'Task Board',
      'Task Board Updated',
    );
    await expect(app.getByText('Task Board Updated', { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(app.getByRole('heading', { name: 'New Task' })).toBeVisible({ timeout: 60_000 });
    const hmrDoneMs = Date.now();
    await app.getByRole('button', { name: 'Close' }).click();
    await expect(app.getByRole('heading', { name: 'Task Board Updated' })).toBeVisible({ timeout: 60_000 });
    await expect(app.getByLabel('Search tasks')).toHaveValue('Check');
    await expect(app.getByText('Total tasks: 2')).toBeVisible({ timeout: 60_000 });
    return { devDoneMs, hmrStartMs, hmrDoneMs };
  }

  throw new Error(`Unsupported benchmark scenario: ${scenarioName}`);
}
