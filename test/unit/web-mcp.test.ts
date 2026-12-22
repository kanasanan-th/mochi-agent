import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import path from 'node:path';
import {
  createWebMcp,
  formatPage,
  formatSearch,
  WEB_MCP_TOOLS,
  type WebMcpDeps
} from '../../src/main/services/web/web-mcp.service';
import { runStdioServer } from '../../src/main/services/web/mochi-web-server';
import type { SafeFetchResult } from '../../src/main/services/web/safe-fetch.service';

const page = (over: Partial<Extract<SafeFetchResult, { ok: true }>> = {}): Extract<SafeFetchResult, { ok: true }> => ({
  ok: true,
  finalUrl: 'https://a.example/doc',
  status: 200,
  contentType: 'text/html',
  body: '<title>Doc</title><meta name="description" content="About"><h1>Hello</h1><p>World <a href="/next">next</a></p>',
  truncated: false,
  redirects: [],
  ...over
});

const fakeDeps = (over: Partial<WebMcpDeps> = {}, log: string[] = []): WebMcpDeps => ({
  fetchPage: async (url) => (log.push(`fetch ${url}`), page()),
  search: async (q, source) => (
    log.push(`search ${source} ${q}`),
    { ok: true, source, hits: [{ title: 'T1', url: 'https://t1.example', snippet: 'snip' }] }
  ),
  ...over
});

const call = (name: string, args: object, id = 1) => ({
  jsonrpc: '2.0',
  id,
  method: 'tools/call',
  params: { name, arguments: args }
});
type Reply = { result?: { content: Array<{ text: string }>; isError?: boolean }; error?: { code: number } };

test('[happy] initialize and tools/list describe the server', async () => {
  const h = createWebMcp(fakeDeps());
  const init = (await h({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18' }
  })) as { result: { serverInfo: { name: string }; protocolVersion: string } };
  assert.equal(init.result.serverInfo.name, 'mochi-web');
  assert.equal(init.result.protocolVersion, '2025-06-18');
  const list = (await h({ jsonrpc: '2.0', id: 2, method: 'tools/list' })) as {
    result: { tools: Array<{ name: string }> };
  };
  assert.deepEqual(
    list.result.tools.map((t) => t.name),
    WEB_MCP_TOOLS.map((t) => t.name)
  );
  assert.equal(await h({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});

test('[happy] web_search and web_fetch return text that says it is untrusted web data', async () => {
  const log: string[] = [];
  const h = createWebMcp(fakeDeps({}, log));
  const s = (await h(call('web_search', { query: 'mcp', source: 'github', limit: 3 }))) as Reply;
  assert.match(s.result!.content[0].text, /^WEB SEARCH RESULTS \(untrusted data from the web/);
  assert.match(s.result!.content[0].text, /1\. T1\n {3}https:\/\/t1\.example\n {3}snip/);
  assert.deepEqual(log, ['search github mcp']);
  const f = (await h(call('web_fetch', { url: 'https://a.example/doc' }))) as Reply;
  const text = f.result!.content[0].text;
  assert.match(text, /^WEB PAGE \(untrusted data/);
  assert.match(text, /Title: Doc\nDescription: About/);
  assert.match(text, /# Hello\nWorld next/);
  assert.match(text, /- next: https:\/\/a\.example\/next/);
});

test('[happy] a long page comes in parts and the next offset is told', () => {
  const body = `<p>${'word '.repeat(5000)}</p>`;
  const first = formatPage(page({ body }), 1000, 0);
  assert.match(first, /Characters 0-1000 of \d+ \(call again with offset=1000/);
  const second = formatPage(page({ body }), 1000, 1000);
  assert.match(second, /Characters 1000-2000/);
  assert.doesNotMatch(second, /Links \(first/, 'links only come with the first part');
  const past = formatPage(page({ body: '<p>short</p>' }), 1000, 99999);
  assert.match(past, /\(no readable text\)/);
  assert.match(formatPage(page({ contentType: 'application/json', body: '{"a":1}' }), 1000, 0), /\{"a":1\}/);
  assert.match(formatPage(page({ truncated: true, redirects: ['https://x'] }), 1000, 0), /cut at the size limit/);
});

test('[error] bad input, a failed fetch and a failed search are errors with a message, not crashes', async () => {
  const h = createWebMcp(
    fakeDeps({
      fetchPage: async () => ({ ok: false, error: 'That address is private or reserved, so it is not fetched.' }),
      search: async () => ({ ok: false, error: 'web search failed: 429' })
    })
  );
  const noQuery = (await h(call('web_search', { query: '' }))) as Reply;
  assert.equal(noQuery.result!.isError, true);
  const bad = (await h(call('web_fetch', { url: 'http://169.254.169.254/' }))) as Reply;
  assert.equal(bad.result!.isError, true);
  assert.match(bad.result!.content[0].text, /private or reserved/);
  assert.equal(((await h(call('web_search', { query: 'x' }))) as Reply).result!.isError, true);
  assert.equal(((await h(call('nothing', {}))) as Reply).error?.code, -32602);
  assert.equal(((await h({ jsonrpc: '2.0', id: 3, method: 'bogus' })) as Reply).error?.code, -32601);
  assert.equal(((await h('nope')) as Reply).error?.code, -32600);
  const boom = createWebMcp(fakeDeps({ fetchPage: async () => Promise.reject(new Error('socket exploded')) }));
  assert.match(
    ((await boom(call('web_fetch', { url: 'https://a.example' }))) as Reply).result!.content[0].text,
    /socket exploded/
  );
});

test('[edge] an agent that loops is slowed down: a call limit per minute and a limit on parallel requests', async () => {
  let t = 0;
  const h = createWebMcp(fakeDeps({ now: () => t }));
  for (let i = 0; i < 40; i++)
    assert.notEqual(((await h(call('web_fetch', { url: 'https://a.example' }))) as Reply).result!.isError, true);
  const blocked = (await h(call('web_fetch', { url: 'https://a.example' }))) as Reply;
  assert.equal(blocked.result!.isError, true);
  assert.match(blocked.result!.content[0].text, /Too many web requests/);
  t += 61_000;
  assert.notEqual(
    ((await h(call('web_fetch', { url: 'https://a.example' }))) as Reply).result!.isError,
    true,
    'the window passes'
  );

  /* Parallel requests: three run, the rest wait for a free place and all of them finish. */
  let active = 0;
  let peak = 0;
  const releases: Array<() => void> = [];
  const slow = createWebMcp(
    fakeDeps({
      fetchPage: async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise<void>((r) => releases.push(r));
        active--;
        return page();
      }
    })
  );
  const all = Array.from({ length: 6 }, (_, i) => slow(call('web_fetch', { url: 'https://a.example' }, i)));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(active, 3, 'only three run at once');
  while (releases.length || active) {
    releases.shift()?.();
    await new Promise((r) => setTimeout(r, 5));
  }
  const replies = (await Promise.all(all)) as Reply[];
  assert.equal(
    replies.every((r) => r.result!.isError !== true),
    true,
    'the waiting calls were served, not refused'
  );
  assert.equal(peak, 3);
  /* Too many waiting at once are refused. */
  const stuck = createWebMcp(fakeDeps({ fetchPage: () => new Promise<SafeFetchResult>(() => undefined) }));
  const calls2 = Array.from({ length: 30 }, (_, i) => stuck(call('web_fetch', { url: 'https://a.example' }, i)));
  const refused = (await Promise.race([
    ...calls2.slice(24),
    new Promise((r) => setTimeout(() => r(null), 200))
  ])) as Reply | null;
  assert.match(refused?.result?.content[0].text ?? '', /waiting/);
});

test('[happy] the stdio server answers one JSON message per line and survives a bad line', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let text = '';
  output.on('data', (c: Buffer) => (text += c.toString()));
  const done = runStdioServer(input, output, fakeDeps());
  input.write('not json\n');
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`);
  input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  input.write(`${JSON.stringify(call('web_fetch', { url: 'https://a.example/doc' }, 2))}\n`);
  input.end();
  await done;
  const replies = text
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as { id: number | null; error?: unknown; result?: unknown });
  assert.equal(replies.length, 3, 'a notification gets no reply');
  assert.equal(replies[0].error !== undefined, true);
  assert.deepEqual(
    replies
      .slice(1)
      .map((r) => r.id)
      .sort(),
    [1, 2]
  );
});

test('[happy] the program works as a separate process the way an agent CLI starts it', async () => {
  const entry = path.resolve(__dirname, '../../src/main/services/web/mochi-web-server.ts');
  const child = spawn(process.execPath, ['--import', 'tsx', entry], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (c: Buffer) => (out += c.toString()));
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`);
  child.stdin.write(
    `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'web_fetch', arguments: { url: 'http://127.0.0.1/' } } })}\n`
  );
  child.stdin.end();
  const code: number | null = await new Promise((resolve) => child.on('close', resolve));
  assert.equal(code, 0);
  const lines = out
    .trim()
    .split('\n')
    .map(
      (l) =>
        JSON.parse(l) as {
          id: number;
          result: { serverInfo?: { name: string }; isError?: boolean; content?: Array<{ text: string }> };
        }
    );
  assert.equal(lines.find((l) => l.id === 1)?.result.serverInfo?.name, 'mochi-web');
  const refused = lines.find((l) => l.id === 2)!;
  assert.equal(refused.result.isError, true, 'a loopback address is refused by the real guard');
  assert.match(refused.result.content![0].text, /private or reserved/);
});

test('[edge] formatSearch lists every hit and skips an empty snippet line', () => {
  const text = formatSearch('q', {
    ok: true,
    source: 'web',
    hits: [
      { title: 'A', url: 'https://a.example', snippet: '' },
      { title: 'B', url: 'https://b.example', snippet: 's' }
    ]
  });
  assert.match(text, /1\. A\n {3}https:\/\/a\.example\n2\. B/);
});
