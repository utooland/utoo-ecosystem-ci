import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export function isTarballUrl(url) {
  return new URL(url).pathname.endsWith('.tgz');
}

export function parseBypassPatterns(bypassCsv = '') {
  return String(bypassCsv || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function shouldBypassProxy(urlString, bypassPatterns) {
  if (!bypassPatterns?.length) return false;
  const hostname = (() => {
    try {
      return new URL(urlString).hostname.toLowerCase();
    } catch {
      return null;
    }
  })();
  if (!hostname) return false;
  for (const pattern of bypassPatterns) {
    if (pattern === '*') return true;
    if (pattern.startsWith('*.')) {
      const suffix = pattern.slice(1);
      if (hostname.endsWith(suffix) || hostname === pattern.slice(2)) return true;
    } else if (hostname === pattern) {
      return true;
    }
  }
  return false;
}

export function buildCurlArgs(url, { proxy, proxyBypass, timeoutSec = 60 } = {}) {
  const bypassList = parseBypassPatterns(proxyBypass);
  const args = [];
  if (proxy && !shouldBypassProxy(url, bypassList)) {
    args.push('-x', proxy);
  } else if (proxy) {
    args.push('--noproxy', '*');
  }
  args.push('-fsSL', '--max-time', String(timeoutSec), url);
  return args;
}

export async function fetchTarballBytes(url, options = {}) {
  const args = buildCurlArgs(url, options);
  const { stdout } = await execFileAsync('curl', args, {
    encoding: 'buffer',
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    status: 200,
    headers: {
      'content-type': 'application/octet-stream',
      'content-length': String(stdout.length),
      'access-control-allow-origin': '*',
    },
    body: stdout,
  };
}

export function createTarballCache({ proxy, proxyBypass } = {}) {
  const cache = new Map();
  const inflight = new Map();

  async function get(url) {
    if (cache.has(url)) {
      return { response: cache.get(url), hit: true };
    }
    let pending = inflight.get(url);
    if (!pending) {
      pending = fetchTarballBytes(url, { proxy, proxyBypass })
        .then((res) => {
          cache.set(url, res);
          inflight.delete(url);
          return res;
        })
        .catch((err) => {
          inflight.delete(url);
          throw err;
        });
      inflight.set(url, pending);
    }
    return { response: await pending, hit: false };
  }

  async function installRoute(context, stats) {
    await context.route(isTarballUrl, async (route) => {
      const url = route.request().url();
      const { response, hit } = await get(url);
      if (stats) {
        if (hit) stats.hits += 1;
        else stats.misses += 1;
      }
      await route.fulfill(response);
    });
  }

  return {
    get,
    installRoute,
    size: () => cache.size,
  };
}
