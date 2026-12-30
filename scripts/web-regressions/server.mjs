import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { buffer } from 'node:stream/consumers';
import { gzipSync } from 'node:zlib';

// Playwright runs from the harness. Read everything else from the selected consumer.
const requireFixture = createRequire(path.resolve('package.json'));
const tar = requireFixture('tar-stream');
const esm = path.dirname(requireFixture.resolve('@utoo/web/package.json')) + '/esm';

async function registry(routes, origin, name) {
  const versions = {};
  for (const [major, tag] of [[1, 'A'], [2, 'B']]) {
    const version = `${major}.0.0`;
    const manifest = { name, version, main: 'index.js' };
    const source = name === 'demo-loader'
      ? `module.exports = s => s.replace("TAG_", "TAG_${tag}_")`
      : `module.exports = "TAG_registry_${major}"`;
    const pack = tar.pack();
    pack.entry({ name: 'package/package.json', mtime: new Date(0) }, JSON.stringify(manifest));
    pack.entry({ name: 'package/index.js', mtime: new Date(0) }, source);
    pack.finalize();
    const data = gzipSync(await buffer(pack));
    const pathname = `/${name}/${version}`;
    const tarball = origin + pathname + '.tgz';
    const integrity = 'sha512-' + createHash('sha512').update(data).digest('base64');
    versions[version] = { ...manifest, dist: { tarball, integrity } };
    routes.set(pathname, ['application/json', JSON.stringify(versions[version])]);
    routes.set(pathname + '.tgz', ['application/gzip', data]);
  }
  routes.set('/' + name, ['application/json', JSON.stringify({
    name, versions, 'dist-tags': { latest: '2.0.0' },
  })]);
}

export async function serve() {
  const routes = new Map([
    ['/', ['text/html', '<!doctype html><body><script type="module" src="/host.js"></script>']],
    ['/host.js', ['text/javascript', readFileSync('dist/host.js')]],
    ['/sw.js', ['text/javascript', readFileSync(esm + '/serviceWorkerBundle.js')]],
    ['/index_bg.wasm', ['application/wasm', readFileSync(esm + '/utoo/index_bg.wasm')]],
  ]);
  const requests = [];
  const server = createServer((req, res) => {
    const pathname = req.url.split('?')[0];
    const route = routes.get(pathname);
    const status = route ? 200 : 404;
    requests.push({ pathname, status });
    const [mime, body] = route ?? ['text/plain', 'Missing asset ' + pathname];
    res.writeHead(status, {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cache-Control': 'no-store',
      'Content-Type': mime,
      'Content-Length': Buffer.byteLength(body),
    });
    res.end(body);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    await registry(routes, origin, 'demo-dep');
    await registry(routes, origin, 'demo-loader');
    return { origin, requests, close: () => server[Symbol.asyncDispose]() };
  } catch (error) {
    await server[Symbol.asyncDispose]();
    throw error;
  }
}
