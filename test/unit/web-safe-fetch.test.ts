import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { safeFetch, type SafeFetchDeps } from '../../src/main/services/web/safe-fetch.service';

/* A local server stands in for the web. The seams let the test reach it: the real guards are covered by web-ip-guard. */
const open: SafeFetchDeps = {
  lookup: async () => ['127.0.0.1'],
  isBlocked: () => false,
  checkUrl: (raw) => ({ ok: true, url: new URL(raw) })
};

async function withServer(handler: http.RequestListener, run: (base: string) => Promise<void>): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    await run(`http://pages.test:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test('[happy] a page is read as text with its final address and content type', async () => {
  await withServer(
    (req, res) => {
      assert.equal(req.headers.host?.startsWith('pages.test'), true, 'the Host header keeps the real name');
      assert.equal(req.headers.cookie, undefined, 'no cookies are sent');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end('<h1>สวัสดี</h1>');
    },
    async (base) => {
      const r = await safeFetch(`${base}/a`, {}, open);
      assert.ok(r.ok);
      assert.equal(r.body, '<h1>สวัสดี</h1>');
      assert.equal(r.status, 200);
      assert.match(r.contentType, /text\/html/);
      assert.deepEqual(r.redirects, []);
    }
  );
});

test('[happy] gzip and brotli bodies are decoded', async () => {
  await withServer(
    (req, res) => {
      res.setHeader('Content-Type', 'text/plain');
      if (req.url === '/gz') {
        res.setHeader('Content-Encoding', 'gzip');
        res.end(zlib.gzipSync('hello gzip'));
      } else {
        res.setHeader('Content-Encoding', 'br');
        res.end(zlib.brotliCompressSync('hello br'));
      }
    },
    async (base) => {
      assert.equal(((await safeFetch(`${base}/gz`, {}, open)) as { body: string }).body, 'hello gzip');
      assert.equal(((await safeFetch(`${base}/br`, {}, open)) as { body: string }).body, 'hello br');
    }
  );
});

test('[happy] redirects are followed by hand and listed', async () => {
  await withServer(
    (req, res) => {
      if (req.url === '/start') {
        res.statusCode = 302;
        res.setHeader('Location', '/middle');
        return res.end();
      }
      if (req.url === '/middle') {
        res.statusCode = 301;
        res.setHeader('Location', '/end');
        return res.end();
      }
      res.setHeader('Content-Type', 'text/plain');
      res.end('arrived');
    },
    async (base) => {
      const r = await safeFetch(`${base}/start`, {}, open);
      assert.ok(r.ok);
      assert.equal(r.body, 'arrived');
      assert.equal(r.redirects.length, 2);
      assert.ok(r.finalUrl.endsWith('/end'));
    }
  );
});

test('[error] a redirect to a forbidden address, a redirect loop and a bad status are all refused', async () => {
  await withServer(
    (req, res) => {
      if (req.url === '/to-private') {
        res.statusCode = 302;
        res.setHeader('Location', 'http://169.254.169.254/latest/meta-data/');
        return res.end();
      }
      if (req.url === '/loop') {
        res.statusCode = 302;
        res.setHeader('Location', '/loop');
        return res.end();
      }
      res.statusCode = 404;
      res.end('nope');
    },
    async (base) => {
      /* With the real URL check, the second hop fails because the address is private. */
      const strict: SafeFetchDeps = {
        ...open,
        checkUrl: (raw) => (raw.includes('169.254') ? { ok: false, error: 'private' } : { ok: true, url: new URL(raw) })
      };
      const priv = await safeFetch(`${base}/to-private`, {}, strict);
      assert.equal(priv.ok, false);
      assert.match((priv as { error: string }).error, /redirect led somewhere that is not allowed/);
      const loop = await safeFetch(`${base}/loop`, {}, open);
      assert.match((loop as { error: string }).error, /Too many redirects/);
      const missing = await safeFetch(`${base}/x`, {}, open);
      assert.deepEqual(missing, { ok: false, status: 404, error: 'The server answered 404.' });
    }
  );
});

test('[error] a host that resolves to a private address is refused, even if another address is public', async () => {
  const deps: SafeFetchDeps = {
    lookup: async () => ['93.184.216.34', '10.0.0.7'],
    checkUrl: (raw) => ({ ok: true, url: new URL(raw) })
  };
  const r = await safeFetch('http://pages.test/', {}, deps);
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /private or reserved/);
  const none = await safeFetch('http://pages.test/', {}, { ...deps, lookup: async () => [] });
  assert.match((none as { error: string }).error, /did not resolve/);
  const gone = await safeFetch(
    'http://pages.test/',
    {},
    { ...deps, lookup: async () => Promise.reject(Object.assign(new Error('x'), { code: 'ENOTFOUND' })) }
  );
  assert.match((gone as { error: string }).error, /ENOTFOUND/);
});

test('[error] the real URL check refuses local addresses before any lookup', async () => {
  let looked = false;
  const spy: SafeFetchDeps = { lookup: async () => ((looked = true), ['127.0.0.1']) };
  for (const bad of [
    'http://localhost/',
    'http://127.0.0.1/',
    'http://169.254.169.254/',
    'file:///etc/passwd',
    'http://intranet/'
  ]) {
    assert.equal((await safeFetch(bad, {}, spy)).ok, false, bad);
  }
  assert.equal(looked, false);
});

test('[edge] binary content, a huge body and a slow server are cut off', async () => {
  await withServer(
    (req, res) => {
      if (req.url === '/pdf') {
        res.setHeader('Content-Type', 'application/pdf');
        return res.end('%PDF-1.4');
      }
      if (req.url === '/big') {
        res.setHeader('Content-Type', 'text/plain');
        return res.end('x'.repeat(100_000));
      }
      /* /slow never answers */
    },
    async (base) => {
      assert.match(((await safeFetch(`${base}/pdf`, {}, open)) as { error: string }).error, /not text/);
      const big = await safeFetch(`${base}/big`, { maxBytes: 5000 }, open);
      assert.ok(big.ok);
      assert.equal(big.truncated, true);
      assert.equal(big.body.length, 5000);
      const slow = await safeFetch(`${base}/slow`, { timeoutMs: 300 }, open);
      assert.match((slow as { error: string }).error, /took longer|ran out of time/);
    }
  );
});

test('[edge] the character set of the page is used for decoding', async () => {
  await withServer(
    (_req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=iso-8859-1');
      res.end(Buffer.from([0x63, 0x61, 0x66, 0xe9]));
    },
    async (base) => {
      assert.equal(((await safeFetch(`${base}/`, {}, open)) as { body: string }).body, 'café');
    }
  );
});
