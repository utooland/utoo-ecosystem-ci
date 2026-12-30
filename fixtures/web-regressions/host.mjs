import { Project } from '@utoo/web';
import workerUrl from '@utoo/web/esm/workerInline.js';
import threadWorkerUrl from '@utoo/web/esm/threadWorkerInline.js';
import loaderWorkerUrl from '@utoo/web/esm/loaderWorkerInline.js';
import { SWMessageType } from '@utoo/web/esm/message.js';

const asset = path => new URL(path, location.origin).href;
const config = {
  entry: [{ import: './src/main.js', name: 'main' }],
  output: {
    path: 'dist', publicPath: '/preview/', clean: true,
    filename: 'static/[name].js', chunkFilename: 'static/[name].js',
  },
  sourceMaps: false,
  stats: false,
};

function create(options = {}) {
  return new Project({
    cwd: '/lab',
    workerUrl,
    threadWorkerUrl,
    wasmUrl: asset('/index_bg.wasm'),
    serviceWorker: { url: asset('/sw.js'), scope: '/preview', targetDirToCwd: './dist' },
    ...options,
  });
}

async function mount({ cwd, loader, shim = false } = {}) {
  if (shim) globalThis.process = { env: {}, platform: 'browser', argv: [] };
  lab.project = create({
    ...(cwd && { cwd }),
    ...(loader && { loaderWorkerUrl }),
    ...(loader && loader !== 'installed' && {
      loadersImportMap: {
        'demo-loader': `module.exports = s => s.replace("TAG_", "TAG_${loader}_")`,
      },
    }),
  });
  await lab.project.mount();
}

const write = (file, source) => lab.project.writeFile(file, source, 'utf8');
const read = file => lab.project.readFile(file, 'utf8');
const mkdir = path => lab.project.mkdir(path, { recursive: true });
const list = async path => (await lab.project.readdir(path)).map(entry => entry.name).sort();

async function seed(source = 'document.body.dataset.result = "TAG_first"') {
  await mkdir('src');
  await write('package.json', JSON.stringify({ name: 'demo', version: '1.0.0' }));
  await write('src/main.js', source);
}

async function resolve(dependencies, extra = {}) {
  await write('package.json', JSON.stringify({ name: 'demo', version: '1.0.0', dependencies, ...extra }));
  return lab.project.deps({ registry: location.origin });
}

async function install(name, version, persist = false) {
  const lock = await resolve({ [name]: version });
  if (persist) await write('package-lock.json', lock);
  await lab.project.install(lock);
  return JSON.parse(lock).packages['node_modules/' + name];
}

async function tags() {
  const result = [];
  for (const file of await list('dist/static')) {
    if (!file.endsWith('.js')) continue;
    const source = await read('dist/static/' + file);
    result.push(...(source.match(/TAG_\w+/g) ?? []));
  }
  return [...new Set(result)].sort();
}

async function preview() {
  await mkdir('dist');
  await lab.project.installServiceWorker();
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  }
}

function removeFrame() {
  lab.client?.close();
  lab.client = null;
  lab.frame?.remove();
  lab.frame = null;
}

async function openFrame() {
  removeFrame();
  const frame = document.createElement('iframe');
  lab.frame = frame;
  lab.hmr = [];
  const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
  frame.src = '/preview/index.html';
  document.body.append(frame);
  await loaded;
  return frame.contentDocument.body.dataset.result;
}

async function render() {
  // Only the dynamic import fixture has async chunks. Use its emitted entry list
  // so the host cannot accidentally preload a lazy implementation.
  const files = config.stats
    ? JSON.parse(await read('dist/stats.json')).entrypoints.main.chunks
    : (await list('dist/static')).map(file => 'static/' + file);
  const scripts = files.filter(file => file.endsWith('.js'))
    .map(file => `<script src="./${file}"></script>`).join('');
  await write('dist/index.html', '<!doctype html><body><input>' + scripts);
  return openFrame();
}

window.addEventListener('message', event => {
  if (event.origin !== location.origin || event.source !== lab.frame?.contentWindow ||
      event.data?.type !== 'hmr-ready' || !lab.session) return;
  lab.client?.close();
  const client = lab.session.connectHmrIframe(lab.frame, location.origin);
  lab.client = client;
  const send = client.port.postMessage.bind(client.port);
  client.port.postMessage = (message, ...args) => {
    const { data } = JSON.parse(message);
    if (data?.type) lab.hmr.push(data.type);
    send(message, ...args);
  };
});

async function dev(devServer = { hot: true }) {
  lab.updates = [];
  lab.session = await lab.project.dev({
    config: { ...config, devServer },
    onUpdate: result => lab.updates.push(result.issues),
  });
}

async function stop() {
  removeFrame();
  await lab.session?.close();
  lab.session = null;
}

async function close() {
  try {
    await stop();
  } finally {
    await lab.project?.dispose();
    lab.project = null;
  }
}

const lab = {
  config, create, mount, read, write, mkdir, list, seed, resolve, install, tags,
  preview, openFrame, render, dev, stop, close, SWMessageType,
};
window.lab = lab;
