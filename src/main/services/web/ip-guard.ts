/* Which web addresses an agent may fetch. A tool that fetches any URL can be pointed at the user's own machine or
   network (localhost, a router, cloud metadata), so only public http(s) addresses pass (OWASP A01 SSRF). The checks
   are on the address a name resolves to, not only on the text of the URL, and every address must pass. */
import net from 'net';

const ALLOWED_PORTS = new Set(['', '80', '443', '8080', '8443']);
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.localdomain'];

type V4 = [number, number, number, number];

const v4Range = (a: V4, base: V4, bits: number): boolean => {
  const n = (x: V4): number => ((x[0] << 24) | (x[1] << 16) | (x[2] << 8) | x[3]) >>> 0;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (n(a) & mask) === (n(base) & mask);
};

const BLOCKED_V4: Array<[V4, number]> = [
  [[0, 0, 0, 0], 8], // "this" network
  [[10, 0, 0, 0], 8], // private
  [[100, 64, 0, 0], 10], // carrier-grade NAT
  [[127, 0, 0, 0], 8], // loopback
  [[169, 254, 0, 0], 16], // link-local, including cloud metadata 169.254.169.254
  [[172, 16, 0, 0], 12], // private
  [[192, 0, 0, 0], 24], // protocol assignments
  [[192, 0, 2, 0], 24], // documentation
  [[192, 88, 99, 0], 24], // 6to4 relay
  [[192, 168, 0, 0], 16], // private
  [[198, 18, 0, 0], 15], // benchmarking
  [[198, 51, 100, 0], 24], // documentation
  [[203, 0, 113, 0], 24], // documentation
  [[224, 0, 0, 0], 4], // multicast
  [[240, 0, 0, 0], 4] // reserved and broadcast
];

function parseV4(text: string): V4 | null {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return nums.every((n) => n >= 0 && n <= 255) ? (nums as V4) : null;
}

/* Eight 16-bit groups of an IPv6 address, or null. An embedded IPv4 tail (::ffff:1.2.3.4) is converted. */
function parseV6(text: string): number[] | null {
  let s = text.toLowerCase();
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  const tail = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const v4 = parseV4(tail[1]);
    if (!v4) return null;
    s = s.slice(0, -tail[1].length) + ((v4[0] << 8) | v4[1]).toString(16) + ':' + ((v4[2] << 8) | v4[3]).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const toGroups = (h: string): number[] | null => {
    if (h === '') return [];
    const out: number[] = [];
    for (const g of h.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const head = toGroups(halves[0]);
  const rest = halves.length === 2 ? toGroups(halves[1]) : [];
  if (!head || !rest) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const fill = 8 - head.length - rest.length;
  return fill >= 1 ? [...head, ...new Array<number>(fill).fill(0), ...rest] : null;
}

const embeddedV4 = (hi: number, lo: number): V4 => [hi >> 8, hi & 255, lo >> 8, lo & 255];

/* True when the address is not a public internet address. Anything that cannot be read as an address is blocked. */
export function isBlockedIp(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) {
    const v4 = parseV4(ip);
    return !v4 || BLOCKED_V4.some(([base, bits]) => v4Range(v4, base, bits));
  }
  if (kind === 6) {
    const g = parseV6(ip);
    if (!g) return true;
    const allZeroTo = (n: number): boolean => g.slice(0, n).every((x) => x === 0);
    if (allZeroTo(7) && g[7] <= 1) return true; // :: and ::1
    if (allZeroTo(5) && g[5] === 0xffff) return isBlockedIp(embeddedV4(g[6], g[7]).join('.')); // ::ffff:a.b.c.d
    if (allZeroTo(6)) return isBlockedIp(embeddedV4(g[6], g[7]).join('.')); // ::a.b.c.d (deprecated)
    if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0))
      return isBlockedIp(embeddedV4(g[6], g[7]).join('.')); // NAT64
    if (g[0] === 0x2002) return isBlockedIp(embeddedV4(g[1], g[2]).join('.')); // 6to4
    if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local
    if ((g[0] & 0xffc0) === 0xfe80) return true; // link-local
    if ((g[0] & 0xff00) === 0xff00) return true; // multicast
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
    return false;
  }
  return true;
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; error: string };

/* The first check of a URL, before any lookup: scheme, no credentials, a normal port, and a host that is not obviously
   local. The resolved addresses are checked again by the fetcher. */
export function parsePublicUrl(raw: unknown): UrlCheck {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text || text.length > 2000) return { ok: false, error: 'A URL of at most 2000 characters is required.' };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\s]/.test(text))
    return { ok: false, error: 'The URL must not contain spaces or control characters.' };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, error: 'Not a valid URL.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    return { ok: false, error: 'Only http:// and https:// URLs are allowed.' };
  if (url.username || url.password) return { ok: false, error: 'URLs with a user name or password are not allowed.' };
  if (!ALLOWED_PORTS.has(url.port))
    return { ok: false, error: `Port ${url.port} is not allowed (use 80, 443, 8080 or 8443).` };
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return { ok: false, error: 'The URL has no host.' };
  if (net.isIP(host)) {
    return isBlockedIp(host)
      ? { ok: false, error: 'That address is private or reserved, so it is not fetched.' }
      : { ok: true, url };
  }
  if (!host.includes('.') || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, error: 'Local and internal host names are not fetched.' };
  }
  return { ok: true, url };
}
