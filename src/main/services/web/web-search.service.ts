/* web_search without an account or an API key: DuckDuckGo's plain-HTML page for general searches, and the free public
   APIs of Wikipedia, Hacker News, GitHub and arXiv for those sites. Everything goes through safeFetch. The general
   search is best effort: the page can change, or refuse an automated reader, and then the error says what to try. */
import { decodeEntities } from './html-text';

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

export const SEARCH_SOURCES = ['web', 'wikipedia', 'hackernews', 'github', 'arxiv'] as const;
export type SearchSource = (typeof SEARCH_SOURCES)[number];

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const plain = (html: string): string =>
  decodeEntities(html.replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();

/* A link on the DuckDuckGo page is a redirect "//duckduckgo.com/l/?uddg=<real address>": read the real address out. */
export function realUrlOfDuckLink(href: string): string | null {
  try {
    const u = new URL(decodeEntities(href), 'https://duckduckgo.com');
    /* A link back into DuckDuckGo is not a result, unless it is the redirect that carries the real address. */
    const own = u.hostname.endsWith('duckduckgo.com');
    const target = own ? (u.pathname.startsWith('/l/') ? u.searchParams.get('uddg') : null) : u.toString();
    if (!target) return null;
    const t = new URL(target);
    return t.protocol === 'http:' || t.protocol === 'https:' ? t.toString() : null;
  } catch {
    return null;
  }
}

export function parseDuckDuckGo(html: string, limit: number): SearchHit[] {
  const hits: SearchHit[] = [];
  const blocks = html.split(/<div class="result\b/).slice(1);
  for (const block of blocks) {
    if (hits.length >= limit) break;
    if (/result--ad\b/.test(block.slice(0, 200))) continue;
    const a = /<a[^>]*class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/.exec(block);
    if (!a) continue;
    const url = realUrlOfDuckLink(a[1]);
    if (!url || /duckduckgo\.com\/y\.js/.test(a[1])) continue;
    const s = /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(block);
    hits.push({ title: clip(plain(a[2]), 200), url, snippet: s ? clip(plain(s[1]), 400) : '' });
  }
  return hits;
}

const rec = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const jsonOf = (text: string): Record<string, unknown> => {
  try {
    return rec(JSON.parse(text));
  } catch {
    return {};
  }
};

export function parseWikipedia(json: string, lang: string, limit: number): SearchHit[] {
  const list = rec(rec(jsonOf(json).query)).search;
  return (Array.isArray(list) ? list : []).slice(0, limit).flatMap((item) => {
    const r = rec(item);
    const title = str(r.title);
    return title
      ? [
          {
            title,
            url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
            snippet: clip(plain(str(r.snippet)), 400)
          }
        ]
      : [];
  });
}

export function parseHackerNews(json: string, limit: number): SearchHit[] {
  const list = jsonOf(json).hits;
  return (Array.isArray(list) ? list : []).slice(0, limit).flatMap((item) => {
    const r = rec(item);
    const title = str(r.title);
    const id = str(r.objectID);
    if (!title || !id) return [];
    const url = str(r.url) || `https://news.ycombinator.com/item?id=${encodeURIComponent(id)}`;
    return [
      {
        title: clip(title, 200),
        url,
        snippet: `${Number(r.points) || 0} points · ${Number(r.num_comments) || 0} comments · ${str(r.created_at).slice(0, 10)}`
      }
    ];
  });
}

export function parseGithub(json: string, limit: number): SearchHit[] {
  const list = jsonOf(json).items;
  return (Array.isArray(list) ? list : []).slice(0, limit).flatMap((item) => {
    const r = rec(item);
    const name = str(r.full_name);
    const url = str(r.html_url);
    if (!name || !url.startsWith('https://github.com/')) return [];
    return [
      {
        title: name,
        url,
        snippet: clip(`${Number(r.stargazers_count) || 0} stars · ${str(r.description)}`.trim(), 400)
      }
    ];
  });
}

export function parseArxiv(xml: string, limit: number): SearchHit[] {
  const hits: SearchHit[] = [];
  for (const entry of xml.split('<entry>').slice(1)) {
    if (hits.length >= limit) break;
    const title = plain(/<title>([\s\S]*?)<\/title>/.exec(entry)?.[1] ?? '');
    const id = plain(/<id>([\s\S]*?)<\/id>/.exec(entry)?.[1] ?? '');
    const summary = plain(/<summary>([\s\S]*?)<\/summary>/.exec(entry)?.[1] ?? '');
    if (title && id.startsWith('http')) hits.push({ title: clip(title, 200), url: id, snippet: clip(summary, 400) });
  }
  return hits;
}

export type TextFetcher = (
  url: string,
  headers?: Record<string, string>
) => Promise<{ ok: true; body: string } | { ok: false; error: string }>;

export type SearchOutcome = { ok: true; source: SearchSource; hits: SearchHit[] } | { ok: false; error: string };

export function checkQuery(raw: unknown): string | null {
  const q = typeof raw === 'string' ? raw.trim() : '';
  // eslint-disable-next-line no-control-regex
  return q && q.length <= 300 && !/[\u0000-\u001f\u007f]/.test(q) ? q : null;
}

export async function searchWeb(
  query: string,
  source: SearchSource,
  limit: number,
  lang: string,
  fetchText: TextFetcher
): Promise<SearchOutcome> {
  const q = encodeURIComponent(query);
  const n = Math.max(1, Math.min(10, Math.floor(limit) || 5));
  const language = /^[a-z]{2,3}(-[a-z]+)?$/.test(lang) ? lang : 'en';
  let url: string;
  let headers: Record<string, string> | undefined;
  switch (source) {
    case 'wikipedia':
      url = `https://${language}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&format=json&srlimit=${n}&utf8=1`;
      break;
    case 'hackernews':
      url = `https://hn.algolia.com/api/v1/search?query=${q}&hitsPerPage=${n}&tags=story`;
      break;
    case 'github':
      url = `https://api.github.com/search/repositories?q=${q}&per_page=${n}`;
      headers = { Accept: 'application/vnd.github+json' };
      break;
    case 'arxiv':
      url = `https://export.arxiv.org/api/query?search_query=all:${q}&max_results=${n}`;
      break;
    default:
      url = `https://html.duckduckgo.com/html/?q=${q}`;
  }
  const res = await fetchText(url, headers);
  if (!res.ok) {
    return {
      ok: false,
      error: `${source} search failed: ${res.error}${source === 'web' ? ' The general search can be refused or change its page. Try source "wikipedia", "hackernews", "github" or "arxiv", or use web_fetch on a known address.' : ''}`
    };
  }
  const hits =
    source === 'wikipedia'
      ? parseWikipedia(res.body, language, n)
      : source === 'hackernews'
        ? parseHackerNews(res.body, n)
        : source === 'github'
          ? parseGithub(res.body, n)
          : source === 'arxiv'
            ? parseArxiv(res.body, n)
            : parseDuckDuckGo(res.body, n);
  if (!hits.length) {
    return {
      ok: false,
      error: `${source} search returned no results${source === 'web' ? ' (the page may have refused an automated reader)' : ''}.`
    };
  }
  return { ok: true, source, hits };
}
