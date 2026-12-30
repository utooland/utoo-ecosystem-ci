import { expect, openHost, test } from './helpers.mjs';

const html = id => `<!doctype html><body><b id="marker">${id}</b><script src="./id.js"></script>`;
const script = id => `document.body.dataset.result = "${id}"`;

async function startPreview(page, id) {
  await page.evaluate(async ({ id, html, script }) => {
    await lab.mount({ cwd: '/test' + id });
    await lab.mkdir('dist');
    await lab.write('dist/index.html', html);
    await lab.write('dist/id.js', script);
    await lab.preview();
  }, { id, html: html(id), script: script(id) });
}

async function request(page, file) {
  return page.evaluate(async file => {
    const res = await fetch('/preview/' + file, {
      cache: 'no-store', signal: AbortSignal.timeout(20_000),
    });
    return { status: res.status, body: await res.text(), mime: res.headers.get('content-type') };
  }, file);
}

async function checkPreview(page, id) {
  const response = await request(page, 'index.html');
  expect.soft(response).toMatchObject({ status: 200, body: html(id) });
  const result = await page.evaluate(async () => {
    const executed = await lab.openFrame();
    return { executed, marker: lab.frame.contentDocument.querySelector('#marker')?.textContent };
  });
  expect.soft(result).toEqual({ executed: id, marker: id });
}

test('#3559 serves the initiating tab’s HTML and script across A → B → A', async ({ host, server }) => {
  await startPreview(host, 'A');
  await checkPreview(host, 'A');
  const other = await host.context().newPage();
  try {
    await openHost(other, server);
    await startPreview(other, 'B');
    await checkPreview(other, 'B');
    await host.bringToFront();
    await checkPreview(host, 'A');
  } finally {
    await other.evaluate(() => lab.close());
    await other.close();
  }
  await checkPreview(host, 'A');
});

test('#3564 the first request after a Service Worker restart restores the preview', async ({ host }) => {
  await startPreview(host, 'A');
  await checkPreview(host, 'A');

  const cdp = await host.context().newCDPSession(host);
  try {
    const url = await host.evaluate(() => navigator.serviceWorker.controller.scriptURL);
    let worker;
    cdp.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
      worker = versions.find(version => version.scriptURL === url) ?? worker;
    });
    await cdp.send('ServiceWorker.enable');
    await expect.poll(() => worker?.runningStatus).toBe('running');
    await cdp.send('ServiceWorker.stopWorker', { versionId: worker.versionId });
    await expect.poll(() => worker.runningStatus).toBe('stopped');
  } finally {
    await cdp.detach();
  }

  // Never poll or re-register before capturing the first responses.
  const first = await request(host, 'index.html');
  const resource = await request(host, 'id.js');
  expect.soft(first).toMatchObject({ status: 200, body: html('A') });
  expect.soft(resource).toMatchObject({ status: 200, body: script('A') });
  if (first.status === 200) await checkPreview(host, 'A');
  await host.evaluate(() => lab.project.installServiceWorker());
  await checkPreview(host, 'A');
});

test('#3565 serves and executes identical .js and .mjs modules', async ({ host }) => {
  await startPreview(host, 'A');
  for (const suffix of ['js', 'mjs']) {
    const file = 'view.' + suffix;
    await host.evaluate(async ({ file, source }) => {
      await lab.write('dist/' + file, source);
      await lab.write('dist/index.html', `<!doctype html><body><script type="module" src="./${file}"></script>`);
    }, { file, source: script('module') });
    const res = await request(host, file);
    expect(res).toMatchObject({ status: 200, body: script('module') });
    expect.soft(res.mime, file).toMatch(/^(application|text)\/javascript(?:;|$)/i);
    expect.soft(await host.evaluate(() => lab.openFrame()), file).toBe('module');
  }
});

test('#3567 only a mounted preview sends heartbeats', async ({ host }) => {
  // Advance the page's actual interval callbacks while keeping the real SW and ports.
  await host.clock.install();
  await host.evaluate(async () => {
    // Keep activation/updatefound races out of the timer counts.
    const url = new URL('/sw.js', location.origin);
    url.searchParams.set('scope', '/preview');
    url.searchParams.set('targetDirToCwd', './dist');
    await navigator.serviceWorker.register(url, { scope: '/' });
    await navigator.serviceWorker.ready;
    lab.pings = 0;
    lab.handshakes = 0;
    const post = ServiceWorker.prototype.postMessage;
    ServiceWorker.prototype.postMessage = function (message, ...args) {
      if (message?.[lab.SWMessageType.HandShake]) lab.handshakes++;
      if (message?.[lab.SWMessageType.HeartbeatPing]) lab.pings++;
      return post.call(this, message, ...args);
    };
  });
  async function pingsDuringInterval() {
    const before = await host.evaluate(() => lab.pings);
    await host.clock.fastForward(10_000);
    return await host.evaluate(() => lab.pings) - before;
  }

  const counts = [];
  for (const id of ['A', 'B', 'C', 'D']) {
    await startPreview(host, id);
    await checkPreview(host, id);
    const active = await pingsDuringInterval();
    await host.evaluate(() => lab.close());
    counts.push({ active, disposed: await pingsDuringInterval() });
  }
  expect.soft(await host.evaluate(() => lab.handshakes)).toBe(4);
  expect(counts).toEqual(Array(4).fill({ active: 1, disposed: 0 }));
});
