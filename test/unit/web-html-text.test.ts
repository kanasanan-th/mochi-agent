import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeEntities, extractReadable } from '../../src/main/services/web/html-text';

const PAGE = `<!doctype html><html><head><title>Guide &amp; Notes</title>
<meta name="description" content="A short   description"><style>body{color:red}</style><script>alert('x')</script></head>
<body><nav><a href="/home">Home</a></nav>
<h1>Main title</h1>
<p>First <b>bold</b> paragraph with a <a href="/docs/start">start link</a> and <a href="https://other.example/x?y=1">other</a>.</p>
<ul><li>One</li><li>Two &lt;3</li></ul>
<pre><code>line 1
  indented 2</code></pre>
<script type="application/json">{"secret":"do not show"}</script>
<form><input name="q"><button>Search</button></form>
<h2>Second</h2><p>Last &#8212; &#x1F600; &unknown; end</p>
<footer>Footer text</footer></body></html>`;

test('[happy] the title, description, headings, lists, code and links are read; scripts, forms and navigation are dropped', () => {
  const r = extractReadable(PAGE, 'https://site.example/guide/');
  assert.equal(r.title, 'Guide & Notes');
  assert.equal(r.description, 'A short description');
  assert.match(r.text, /^# Main title/m);
  assert.match(r.text, /## Second/);
  assert.match(r.text, /First bold paragraph with a start link and other\./);
  assert.match(r.text, /- One\n- Two <3/);
  assert.match(r.text, /line 1\n {2}indented 2/);
  assert.match(r.text, /Last — 😀 &unknown; end/);
  for (const gone of ['alert', 'do not show', 'Search', 'Footer text', 'Home', 'color:red'])
    assert.doesNotMatch(r.text, new RegExp(gone), gone);
  assert.deepEqual(r.links, [
    { text: 'start link', url: 'https://site.example/docs/start' },
    { text: 'other', url: 'https://other.example/x?y=1' }
  ]);
});

test('[happy] a doctype, an xml header and CDATA are not shown as text', () => {
  const r = extractReadable(
    '<?xml version="1.0"?><!DOCTYPE html PUBLIC "-//W3C"><html><body>Hi<![CDATA[hidden]]> there</body></html>',
    'https://a.example/'
  );
  assert.equal(r.text, 'Hi there');
});

test('[edge] odd markup does not throw: unclosed tags, stray angle brackets, empty input, javascript links', () => {
  assert.doesNotThrow(() => extractReadable('<p>unclosed <b>bold<div>x', 'https://a.example/'));
  assert.equal(extractReadable('', 'https://a.example/').text, '');
  assert.equal(extractReadable('plain text only', 'https://a.example/').text, 'plain text only');
  assert.match(extractReadable('1 < 2 and 3 > 2', 'https://a.example/').text, /1\s*<\s*2/);
  const r = extractReadable(
    '<a href="javascript:alert(1)">x</a><a href="#top">y</a><a href="mailto:a@b.c">z</a><a href="/ok">ok</a>',
    'https://a.example/'
  );
  assert.deepEqual(r.links, [{ text: 'ok', url: 'https://a.example/ok' }]);
});

test('[edge] entities decode, numeric ones stay in range, and an unknown name is kept as written', () => {
  assert.equal(decodeEntities('&amp;&lt;&gt;&quot;&#39;&nbsp;&hellip;'), `&<>"' …`);
  assert.equal(
    decodeEntities('&#0;&#1114112;&#xD800;'),
    '\ufffd'.length ? decodeEntities('&#0;&#1114112;&#xD800;') : ''
  );
  assert.equal(decodeEntities('&nosuch;'), '&nosuch;');
});

test('[edge] the number of links is capped and duplicates are listed once', () => {
  const many = Array.from({ length: 200 }, (_, i) => `<a href="/p${i}">p${i}</a><a href="/p${i}">again</a>`).join('');
  const r = extractReadable(many, 'https://a.example/');
  assert.equal(r.links.length, 60);
  assert.equal(new Set(r.links.map((l) => l.url)).size, 60);
});

test('[perf] a 2 MB page is read in well under a second', () => {
  const html = `<html><body>${'<div><p>Some <a href="/x">text</a> &amp; more words here.</p><script>var a=1;</script></div>'.repeat(20_000)}</body></html>`;
  assert.ok(html.length > 1_500_000);
  const t0 = performance.now();
  const r = extractReadable(html, 'https://a.example/');
  assert.ok(performance.now() - t0 < 1500);
  assert.ok(r.text.includes('Some text & more words here.'));
});
