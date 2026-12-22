import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkQuery,
  parseArxiv,
  parseDuckDuckGo,
  parseGithub,
  parseHackerNews,
  parseWikipedia,
  realUrlOfDuckLink,
  searchWeb,
  type TextFetcher
} from '../../src/main/services/web/web-search.service';

/* The shape of the real DuckDuckGo HTML page: an ad, two results and a result with a missing snippet. */
const DDG = `
<div class="result results_links result--ad"><a rel="nofollow" class="result__a" href="//duckduckgo.com/y.js?ad=1">Ad title</a></div>
<div class="result results_links results_links_deep web-result ">
  <h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fmodelcontextprotocol.io%2Fspecification%2F2025%2D03%2D26&amp;rut=abc">Specification - Model Context Protocol</a></h2>
  <a class="result__snippet" href="//duckduckgo.com/l/?uddg=x">The <b>Model Context Protocol</b> &amp; its spec.</a>
</div>
<div class="result results_links results_links_deep web-result ">
  <h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fgithub.com%2Fmodelcontextprotocol&amp;rut=def">modelcontextprotocol · GitHub</a></h2>
</div>
<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=javascript%3Aalert(1)">Bad scheme</a></div>`;

test('[happy] DuckDuckGo results: ads and non-http links are skipped, the real address is read from the redirect', () => {
  const hits = parseDuckDuckGo(DDG, 10);
  assert.deepEqual(hits, [
    {
      title: 'Specification - Model Context Protocol',
      url: 'https://modelcontextprotocol.io/specification/2025-03-26',
      snippet: 'The Model Context Protocol & its spec.'
    },
    { title: 'modelcontextprotocol · GitHub', url: 'https://github.com/modelcontextprotocol', snippet: '' }
  ]);
  assert.equal(parseDuckDuckGo(DDG, 1).length, 1);
  assert.equal(
    realUrlOfDuckLink('//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.example%2Fx%3Fy%3D1&amp;rut=1'),
    'https://a.example/x?y=1'
  );
  assert.equal(realUrlOfDuckLink('https://direct.example/p'), 'https://direct.example/p');
  assert.equal(realUrlOfDuckLink('//duckduckgo.com/l/?uddg=ftp%3A%2F%2Fa.example'), null);
  assert.equal(realUrlOfDuckLink('::::'), null);
});

test('[happy] Wikipedia, Hacker News, GitHub and arXiv answers become hits', () => {
  assert.deepEqual(
    parseWikipedia(
      JSON.stringify({
        query: {
          search: [
            { title: 'Model Context Protocol', snippet: 'The <span class="searchmatch">Model</span> &amp; more' }
          ]
        }
      }),
      'en',
      5
    ),
    [
      {
        title: 'Model Context Protocol',
        url: 'https://en.wikipedia.org/wiki/Model_Context_Protocol',
        snippet: 'The Model & more'
      }
    ]
  );
  assert.deepEqual(
    parseHackerNews(
      JSON.stringify({
        hits: [
          {
            title: 'Show HN',
            url: 'https://x.example',
            points: 12,
            num_comments: 3,
            created_at: '2025-01-02T00:00:00Z',
            objectID: '9'
          },
          { title: 'No url', objectID: '10' }
        ]
      }),
      5
    ),
    [
      { title: 'Show HN', url: 'https://x.example', snippet: '12 points · 3 comments · 2025-01-02' },
      { title: 'No url', url: 'https://news.ycombinator.com/item?id=10', snippet: '0 points · 0 comments · ' }
    ]
  );
  assert.deepEqual(
    parseGithub(
      JSON.stringify({
        items: [
          { full_name: 'a/b', html_url: 'https://github.com/a/b', stargazers_count: 5, description: 'desc' },
          { full_name: 'evil', html_url: 'https://evil.example/x' }
        ]
      }),
      5
    ),
    [{ title: 'a/b', url: 'https://github.com/a/b', snippet: '5 stars · desc' }]
  );
  const atom =
    '<feed><entry><id>http://arxiv.org/abs/1</id><title>A  Paper\n on X</title><summary> Summary &amp; text </summary></entry><entry><id>nope</id><title>Bad</title></entry></feed>';
  assert.deepEqual(parseArxiv(atom, 5), [
    { title: 'A Paper on X', url: 'http://arxiv.org/abs/1', snippet: 'Summary & text' }
  ]);
});

test('[error] broken or empty answers give no hits and no exception', () => {
  for (const bad of ['', 'not json', '[]', '{"query":5}', '{"hits":"x"}', '{"items":null}']) {
    assert.deepEqual(parseWikipedia(bad, 'en', 5), []);
    assert.deepEqual(parseHackerNews(bad, 5), []);
    assert.deepEqual(parseGithub(bad, 5), []);
  }
  assert.deepEqual(parseDuckDuckGo('<html>captcha</html>', 5), []);
  assert.deepEqual(parseArxiv('<feed></feed>', 5), []);
});

test('[happy] searchWeb builds the right address for each source and clamps the limit', async () => {
  const seen: Array<{ url: string; headers?: Record<string, string> }> = [];
  const fetchText: TextFetcher = async (url, headers) => {
    seen.push({ url, headers });
    return {
      ok: true,
      body: url.includes('duckduckgo')
        ? DDG
        : url.includes('wikipedia')
          ? JSON.stringify({ query: { search: [{ title: 'T', snippet: 's' }] } })
          : '{"hits":[{"title":"h","objectID":"1","url":"https://h.example"}],"items":[{"full_name":"a/b","html_url":"https://github.com/a/b"}]}'
    };
  };
  const web = await searchWeb('mcp spec & more', 'web', 99, 'en', fetchText);
  assert.ok(web.ok);
  assert.equal(seen[0].url, 'https://html.duckduckgo.com/html/?q=mcp%20spec%20%26%20more');
  assert.equal(web.hits.length, 2);
  await searchWeb('x', 'wikipedia', 3, 'th', fetchText);
  assert.equal(
    seen[1].url,
    'https://th.wikipedia.org/w/api.php?action=query&list=search&srsearch=x&format=json&srlimit=3&utf8=1'
  );
  await searchWeb('x', 'wikipedia', 3, 'not a lang!', fetchText);
  assert.ok(seen[2].url.startsWith('https://en.wikipedia.org/'));
  await searchWeb('x', 'github', 0, 'en', fetchText);
  assert.equal(seen[3].headers?.Accept, 'application/vnd.github+json');
  assert.ok(seen[3].url.endsWith('per_page=5'), 'a zero limit falls back to 5');
  await searchWeb('x', 'hackernews', 1000, 'en', fetchText);
  assert.ok(seen[4].url.includes('hitsPerPage=10'));
});

test('[error] a refused page and an empty result are reported with what to try', async () => {
  const refused = await searchWeb('x', 'web', 5, 'en', async () => ({ ok: false, error: 'The server answered 429.' }));
  assert.equal(refused.ok, false);
  assert.match((refused as { error: string }).error, /429.*wikipedia/s);
  const empty = await searchWeb('x', 'web', 5, 'en', async () => ({ ok: true, body: '<html>captcha</html>' }));
  assert.match((empty as { error: string }).error, /no results/);
  const wikiFail = await searchWeb('x', 'wikipedia', 5, 'en', async () => ({ ok: false, error: 'boom' }));
  assert.doesNotMatch((wikiFail as { error: string }).error, /Try source/);
});

test('[edge] the query is checked: empty, too long and control characters are refused', () => {
  assert.equal(checkQuery('model context protocol'), 'model context protocol');
  assert.equal(checkQuery('  trimmed  '), 'trimmed');
  for (const bad of ['', '   ', null, undefined, 5, 'x'.repeat(301), 'line\nbreak', 'nul\u0000'])
    assert.equal(checkQuery(bad), null, String(bad));
});
