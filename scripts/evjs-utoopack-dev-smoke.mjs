#!/usr/bin/env node

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const API_READY_PATTERN = /API server listening at:/;
const APP_READY_PATTERN =
  /App listening at:\s*\r?\n\s*Local:\s*(https?:\/\/[^\s]+)/;
const ANSI_PATTERN = /\u001b\[[0-?]*[ -/]*[@-~]/g;
const MAX_LOG_LENGTH = 200_000;
const HMR_TIMEOUT = 30_000;

const sleep = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

function fetchableUrl(log) {
  const match = log.replace(ANSI_PATTERN, '').match(APP_READY_PATTERN);
  if (!match) return null;

  const url = new URL(match[1]);
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  return url.href;
}

function exitReason(server) {
  if (server.signalCode !== null) return `signal ${server.signalCode}`;
  return `exit code ${server.exitCode}`;
}

export function startServer(repoDir, exampleName = 'basic') {
  const exampleDir = path.join(repoDir, 'examples', exampleName);
  const cliPath = path.join(repoDir, 'packages/cli/bin/ev.js');
  const server = spawn(process.execPath, [cliPath, 'dev', '--no-shortcuts'], {
    cwd: exampleDir,
    detached: process.platform !== 'win32',
    env: {
      ...process.env,
      FORCE_COLOR: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let log = '';
  const state = { spawnError: null };
  const capture = (chunk, destination) => {
    destination.write(chunk);
    log = `${log}${chunk}`.slice(-MAX_LOG_LENGTH);
  };
  server.stdout.on('data', (chunk) => capture(chunk, process.stdout));
  server.stderr.on('data', (chunk) => capture(chunk, process.stderr));
  server.on('error', (error) => {
    state.spawnError = error;
  });

  return {
    server,
    getLog: () => log,
    getSpawnError: () => state.spawnError,
  };
}

export async function waitForServer(
  { server, getLog, getSpawnError },
  {
    timeout = 120_000,
    pollInterval = 250,
    fetchImpl = globalThis.fetch,
    failurePattern,
    isReady,
  } = {},
) {
  const started = Date.now();

  while (Date.now() - started < timeout) {
    const spawnError = getSpawnError();
    if (spawnError) throw spawnError;
    if (server.exitCode !== null || server.signalCode !== null) {
      throw new Error(
        `EVJS dev server exited before it was ready (${exitReason(server)}).\n${getLog()}`,
      );
    }

    const log = getLog();
    if (failurePattern?.test(log)) {
      throw new Error(`EVJS dev server reported a build failure.\n${log}`);
    }
    const url = fetchableUrl(log);
    if (url && API_READY_PATTERN.test(log.replace(ANSI_PATTERN, ''))) {
      try {
        const response = await fetchImpl(url);
        if (response.ok && (!isReady || await isReady(url))) return url;
      } catch {
        // The readiness banner can precede the first accepted connection.
      }
    }

    await sleep(pollInterval);
  }

  throw new Error(`Timed out waiting for the EVJS dev server.\n${getLog()}`);
}

function waitForExit(server, timeout) {
  if (server.exitCode !== null || server.signalCode !== null) {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (exited) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      server.off('exit', onExit);
      resolve(exited);
    };
    const onExit = () => finish(true);
    const timer = setTimeout(() => finish(false), timeout);
    timer.unref();
    server.once('exit', onExit);
    if (server.exitCode !== null || server.signalCode !== null) finish(true);
  });
}

function killServer(server, signal) {
  if (process.platform === 'win32' || server.pid === undefined) {
    server.kill(signal);
    return;
  }

  try {
    process.kill(-server.pid, signal);
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error;
  }
}

export async function stopServer(server) {
  if (server.exitCode !== null || server.signalCode !== null) return;

  killServer(server, 'SIGTERM');
  if (await waitForExit(server, 5_000)) return;

  killServer(server, 'SIGKILL');
  if (!(await waitForExit(server, 5_000))) {
    throw new Error('EVJS dev server did not exit after SIGKILL.');
  }
}

async function verifyHmrRecovery(repoDir, url) {
  const consumerRequire = createRequire(path.join(repoDir, 'package.json'));
  const { chromium, expect } = consumerRequire('@playwright/test');
  const sourcePath = path.join(repoDir, 'examples/basic/src/pages/page.tsx');
  const original = await fs.readFile(sourcePath, 'utf8');
  const initialHeading = 'Routing Patterns';
  const updatedHeading = 'Routing Patterns after HMR recovery';
  const initialMarkup = `<h2>${initialHeading}</h2>`;
  assert.ok(original.includes(initialMarkup), `Missing HMR fixture heading in ${sourcePath}`);
  const corrected = original.replace(initialMarkup, `<h2>${updatedHeading}</h2>`);

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    let subscribed = false;
    const errors = [];

    page.on('websocket', (socket) => {
      if (new URL(socket.url()).pathname !== '/turbopack-hmr') return;
      socket.on('framesent', ({ payload }) => {
        if (typeof payload === 'string' && JSON.parse(payload).type === 'turbopack-subscribe') {
          subscribed = true;
        }
      });
      socket.on('framereceived', ({ payload }) => {
        if (typeof payload !== 'string') return;
        const message = JSON.parse(payload);
        if (message.action === 'built') {
          errors.push(...message.errors.map((error) => error.message));
        }
      });
    });

    await page.goto(url);
    const initial = page.getByRole('heading', { name: initialHeading, exact: true });
    const updated = page.getByRole('heading', { name: updatedHeading, exact: true });
    await expect(initial).toBeVisible({ timeout: HMR_TIMEOUT });
    await expect.poll(() => subscribed, {
      message: 'The browser must subscribe to the Pack HMR socket',
      timeout: HMR_TIMEOUT,
    }).toBe(true);

    const navigations = [];
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) navigations.push(frame.url());
    });

    try {
      await fs.writeFile(sourcePath, `${corrected}\nconst ecosystemHmrInvalid = ;\n`);
      await expect.poll(() => errors, {
        message: 'The subscribed browser must receive the intentional compile error',
        timeout: HMR_TIMEOUT,
      }).toContainEqual(expect.stringContaining('ecosystemHmrInvalid'));
      await expect(initial).toBeVisible();
      await expect(updated).toHaveCount(0);

      await fs.writeFile(sourcePath, corrected);
      await expect(updated).toBeVisible({ timeout: HMR_TIMEOUT });
      assert.deepEqual(navigations, [], 'HMR recovery must not reload the page');
      console.log('Verified EVJS browser HMR recovery after an incremental compile error');
    } finally {
      await fs.writeFile(sourcePath, original);
    }
  } finally {
    await browser.close();
  }
}

export async function main(repoDir = process.cwd()) {
  const runningServer = startServer(repoDir);

  try {
    const url = await waitForServer(runningServer);
    await verifyHmrRecovery(repoDir, url);
  } finally {
    await stopServer(runningServer.server);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
