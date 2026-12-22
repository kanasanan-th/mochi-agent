/* Fetches a web page for an agent without letting it reach the user's machine or network (OWASP A01 SSRF, A05):
   - only public http(s) addresses; every address the host name resolves to is checked, then the request goes to the
     address that was checked (so a name cannot resolve to something else a moment later: DNS rebinding);
   - redirects are followed by hand and every hop is checked again, at most 5;
   - no cookies and no credentials are sent; only text-like content is read, with a size and a time limit. */
import dns from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';
import zlib from 'zlib';
import type { Readable } from 'stream';
import { isBlockedIp, parsePublicUrl, type UrlCheck } from './ip-guard';

export const USER_AGENT = 'Mozilla/5.0 (compatible; MochiWeb/1.0; +local-agent-tool)';
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;
const TEXT_TYPES =
  /^(text\/|application\/(json|ld\+json|xml|xhtml\+xml|rss\+xml|atom\+xml|javascript)|image\/svg\+xml)/i;

export interface SafeFetchOptions {
  maxBytes?: number;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export interface SafeFetchDeps {
  lookup?: (host: string) => Promise<string[]>;
  isBlocked?: (ip: string) => boolean;
  /* A test seam: production always uses parsePublicUrl. */
  checkUrl?: (raw: string) => UrlCheck;
}

export type SafeFetchResult =
  | {
      ok: true;
      finalUrl: string;
      status: number;
      contentType: string;
      body: string;
      truncated: boolean;
      redirects: string[];
    }
  | { ok: false; error: string; status?: number };

const defaultLookup = async (host: string): Promise<string[]> =>
  (await dns.promises.lookup(host, { all: true, verbatim: true })).map((a) => a.address);

function decode(buf: Buffer, contentType: string): string {
  const fromHeader = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1];
  const fromMeta = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(buf.subarray(0, 2048).toString('latin1'))?.[1];
  for (const label of [fromHeader, fromMeta, 'utf-8']) {
    if (!label) continue;
    try {
      return new TextDecoder(label).decode(buf);
    } catch {
      /* unknown label: try the next */
    }
  }
  return buf.toString('utf8');
}

interface Hop {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  truncated: boolean;
}

function requestOnce(
  url: URL,
  address: string,
  maxBytes: number,
  timeoutMs: number,
  extra: Record<string, string>
): Promise<Hop | { error: string }> {
  return new Promise((resolve) => {
    const isHttps = url.protocol === 'https:';
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const lib = isHttps ? https : http;
    let settled = false;
    const done = (v: Hop | { error: string }): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    };
    const req = lib.request(
      {
        host: address,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        agent: false,
        ...(isHttps && !net.isIP(host) ? { servername: host } : {}),
        headers: {
          Host: url.host,
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5',
          'Accept-Encoding': 'gzip, deflate, br',
          'Accept-Language': 'en,th;q=0.8',
          ...extra
        }
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const type = String(res.headers['content-type'] ?? '');
        const redirect = status >= 300 && status < 400 && res.headers.location;
        if (!redirect && status < 400 && type && !TEXT_TYPES.test(type)) {
          res.destroy();
          return done({ error: `The page is not text (${type.split(';')[0]}), so it was not read.` });
        }
        const enc = String(res.headers['content-encoding'] ?? '').toLowerCase();
        let stream: Readable = res;
        if (enc.includes('gzip')) stream = res.pipe(zlib.createGunzip());
        else if (enc.includes('deflate')) stream = res.pipe(zlib.createInflate());
        else if (enc.includes('br')) stream = res.pipe(zlib.createBrotliDecompress());
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        stream.on('data', (c: Buffer) => {
          if (truncated) return;
          size += c.length;
          if (size > maxBytes) {
            chunks.push(c.subarray(0, c.length - (size - maxBytes)));
            truncated = true;
            res.destroy();
            return;
          }
          chunks.push(c);
        });
        const finish = (): void => done({ status, headers: res.headers, body: Buffer.concat(chunks), truncated });
        stream.on('end', finish);
        stream.on('close', finish);
        stream.on('error', () =>
          truncated || chunks.length ? finish() : done({ error: 'The page could not be decoded.' })
        );
      }
    );
    const timer = setTimeout(() => {
      req.destroy();
      done({ error: `The request took longer than ${Math.round(timeoutMs / 1000)}s and was stopped.` });
    }, timeoutMs);
    req.on('error', (err) =>
      done({ error: `Could not connect: ${(err as NodeJS.ErrnoException).code || err.message}` })
    );
    req.end();
  });
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
  deps: SafeFetchDeps = {}
): Promise<SafeFetchResult> {
  const lookup = deps.lookup ?? defaultLookup;
  const blocked = deps.isBlocked ?? isBlockedIp;
  const check = deps.checkUrl ?? parsePublicUrl;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const deadline = Date.now() + (options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const redirects: string[] = [];
  let current = rawUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const parsed = check(current);
    if (!parsed.ok)
      return { ok: false, error: hop ? `A redirect led somewhere that is not allowed: ${parsed.error}` : parsed.error };
    const url = parsed.url;
    const host = url.hostname.replace(/^\[|\]$/g, '');
    let addresses: string[];
    try {
      addresses = net.isIP(host) ? [host] : await lookup(host);
    } catch (err) {
      return {
        ok: false,
        error: `The host name could not be found (${(err as NodeJS.ErrnoException).code || 'lookup failed'}).`
      };
    }
    if (!addresses.length) return { ok: false, error: 'The host name did not resolve to an address.' };
    if (addresses.some((a) => blocked(a)))
      return { ok: false, error: 'That host resolves to a private or reserved address, so it is not fetched.' };

    const left = deadline - Date.now();
    if (left <= 0) return { ok: false, error: 'The request ran out of time.' };
    const res = await requestOnce(url, addresses[0], maxBytes, left, options.headers ?? {});
    if ('error' in res) return { ok: false, error: res.error };

    const location = res.headers.location;
    if (res.status >= 300 && res.status < 400 && location) {
      if (hop === MAX_REDIRECTS) return { ok: false, error: `Too many redirects (more than ${MAX_REDIRECTS}).` };
      try {
        current = new URL(location, url).toString();
      } catch {
        return { ok: false, error: 'A redirect pointed at an invalid address.' };
      }
      redirects.push(current);
      continue;
    }
    const contentType = String(res.headers['content-type'] ?? '');
    if (res.status >= 400) return { ok: false, status: res.status, error: `The server answered ${res.status}.` };
    return {
      ok: true,
      finalUrl: url.toString(),
      status: res.status,
      contentType,
      body: decode(res.body, contentType),
      truncated: res.truncated,
      redirects
    };
  }
  return { ok: false, error: `Too many redirects (more than ${MAX_REDIRECTS}).` };
}
