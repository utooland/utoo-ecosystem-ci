import { defineConfig } from '@playwright/test';
import path from 'node:path';

const baseURL = 'http://127.0.0.1:3218';
const testMatch = process.env.UTOO_REPL_SPEC || 'utoo-repl.spec.mjs';

export default defineConfig({
  testMatch,
  outputDir: path.resolve('test-results'),
  timeout: 15 * 60_000,
  expect: { timeout: 60_000 },
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    viewport: { width: 1600, height: 1000 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3218',
    cwd: process.cwd(),
    url: baseURL,
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
