import { defineConfig } from '@playwright/test';
import path from 'node:path';

export default defineConfig({
  testMatch: '*.spec.mjs',
  outputDir: path.resolve('test-results'),
  timeout: 90_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: 'list',
  use: { browserName: 'chromium', screenshot: 'only-on-failure' },
});
