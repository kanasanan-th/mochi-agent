import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  PW_MCP_TOOLS,
  PwMcpBridge,
  handleMcpMessage,
  type PwMcpDeps,
  type PwMcpScope
} from '../../src/main/services/playwright/mcp-bridge.service';
import type { PwRunRequest, PwRunResult } from '../../src/shared/types/playwright';

const fakeResult = (over: Partial<PwRunResult> = {}): PwRunResult => ({
  ok: true,
  runId: 'run_1',
  status: 'passed',
  profileId: null,
  targetLabel: 'test/e2e/chat.e2e.ts',
  mode: 'headless',
  videoMode: 'retain-on-failure',
  startedAt: 0,
  endedAt: 10,
  durationMs: 10,
  passed: 2,
  failed: 0,
  skipped: 0,
  cases: [],
  videos: [],
  traceAvailable: false,
  output: '',
  ...over
});

function makeDeps(opts: { allow?: boolean; e2eScript?: string | null } = {}) {
  const runs: PwRunRequest[] = [];
  const asked: string[] = [];
  const deps: PwMcpDeps = {
    sync: () => ({
      ok: true,
      projectPath: '/p',
      hasPlaywrightConfig: false,
      configFile: null,
      e2eScript: opts.e2eScript === undefined ? 'test:e2e' : opts.e2eScript,
      files: [
        { relativePath: 'test/e2e/chat.e2e.ts', name: 'chat.e2e.ts', source: 'e2e' },
        { relativePath: 'test/e2e/boot.e2e.ts', name: 'boot.e2e.ts', source: 'e2e' }
      ],
      syncedAt: 0
    }),
    askPermission: async (title) => {
      asked.push(title);
      return opts.allow === true;
    },
    readShot: () => ({ ok: false, error: 'none' }),
    runTest: async (req) => {
      runs.push(req);
      return fakeResult({ targetLabel: req.testFile || 'npm run test:e2e' });
    }
  };
  return { deps, runs, asked };
}

const scope = (mode: 'ask' | 'edit' = 'edit'): PwMcpScope => ({ projectPath: '/p', mode, last: null });
const call = (name: string, args: object = {}) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name, arguments: args }
});
type Reply = { result?: { content: Array<{ text: string }>; isError?: boolean }; error?: { code: number } };

test('[happy] initialize and tools/list describe the server and its four tools', async () => {
  const { deps } = makeDeps();
  const init = (await handleMcpMessage(
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    scope(),
    deps
  )) as {
    result: { protocolVersion: string; serverInfo: { name: string } };
  };
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal(init.result.serverInfo.name, 'mochi-playwright');
  const list = (await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, scope(), deps)) as {
    result: { tools: Array<{ name: string }> };
  };
  assert.deepEqual(
    list.result.tools.map((t) => t.name),
    PW_MCP_TOOLS.map((t) => t.name)
  );
  assert.equal(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, scope(), deps), null);
});

test('[happy] run_test runs exactly the one file from the list and does not ask the user', async () => {
  const { deps, runs, asked } = makeDeps();
  const s = scope();
  const r = (await handleMcpMessage(call('run_test', { testFile: 'test\\e2e\\chat.e2e.ts' }), s, deps)) as Reply;
  assert.equal(runs.length, 1);
  assert.equal(runs[0].testFile, 'test/e2e/chat.e2e.ts');
  assert.equal(runs[0].useProjectScript, false);
  assert.equal(asked.length, 0);
  assert.match(r.result!.content[0].text, /PASSED · test\/e2e\/chat\.e2e\.ts/);
  const last = (await handleMcpMessage(call('get_last_result'), s, deps)) as Reply;
  assert.match(last.result!.content[0].text, /passed 2/);
});

test('[error] run_test refuses a file that is not in the project test list, and a missing name', async () => {
  const { deps, runs } = makeDeps();
  for (const bad of ['../secret.ts', 'package.json', '', undefined]) {
    const r = (await handleMcpMessage(call('run_test', { testFile: bad }), scope(), deps)) as Reply;
    assert.equal(r.result!.isError, true, String(bad));
  }
  assert.equal(runs.length, 0);
});

test('[happy] run_all_tests asks the user first and runs the whole suite only when allowed', async () => {
  const denied = makeDeps({ allow: false });
  const r1 = (await handleMcpMessage(call('run_all_tests'), scope(), denied.deps)) as Reply;
  assert.equal(denied.asked.length, 1);
  assert.equal(denied.runs.length, 0);
  assert.equal(r1.result!.isError, true);
  assert.match(r1.result!.content[0].text, /run_test/);

  const allowed = makeDeps({ allow: true });
  const r2 = (await handleMcpMessage(call('run_all_tests'), scope(), allowed.deps)) as Reply;
  assert.equal(allowed.runs.length, 1);
  assert.equal(allowed.runs[0].useProjectScript, true);
  assert.equal(r2.result!.isError, undefined);
});

test('[error] Ask mode is read-only: tests can be listed but never run', async () => {
  const { deps, runs, asked } = makeDeps({ allow: true });
  const listed = (await handleMcpMessage(call('list_tests'), scope('ask'), deps)) as Reply;
  assert.match(listed.result!.content[0].text, /test\/e2e\/chat\.e2e\.ts/);
  for (const name of ['run_test', 'run_all_tests']) {
    const r = (await handleMcpMessage(call(name, { testFile: 'test/e2e/chat.e2e.ts' }), scope('ask'), deps)) as Reply;
    assert.equal(r.result!.isError, true);
  }
  assert.equal(runs.length, 0);
  assert.equal(asked.length, 0);
});

test('[edge] bad messages get JSON-RPC errors and a project without an e2e script cannot run the whole suite', async () => {
  const { deps } = makeDeps({ allow: true, e2eScript: null });
  assert.equal(((await handleMcpMessage('nope', scope(), deps)) as Reply).error?.code, -32600);
  assert.equal(
    ((await handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'bogus' }, scope(), deps)) as Reply).error?.code,
    -32601
  );
  assert.equal(((await handleMcpMessage(call('nothing'), scope(), deps)) as Reply).error?.code, -32602);
  const r = (await handleMcpMessage(call('run_all_tests'), scope(), deps)) as Reply;
  assert.equal(r.result!.isError, true);
});

function post(
  port: number,
  opts: { token?: string; host?: string; body?: string; path?: string; method?: string }
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: opts.path ?? '/mcp',
        method: opts.method ?? 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
          ...(opts.host ? { Host: opts.host } : {})
        }
      },
      (res) => {
        let body = '';
        res.on('data', (c: Buffer) => (body += c.toString()));
        res.on('end', () => resolve({ status: res.statusCode || 0, body }));
      }
    );
    req.on('error', reject);
    req.end(opts.body ?? '');
  });
}

test('[happy] the HTTP server answers a registered token and stops answering once it is disposed', async () => {
  const bridge = new PwMcpBridge(makeDeps().deps);
  assert.equal(bridge.register('/p', 'edit'), null, 'not started yet');
  await bridge.start();
  const reg = bridge.register('/p', 'edit');
  assert.ok(reg);
  const port = Number(new URL(reg.url).port);
  try {
    const ok = await post(port, {
      token: reg.token,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    });
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.body).result.tools.length, PW_MCP_TOOLS.length);
    const note = await post(port, {
      token: reg.token,
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
    });
    assert.equal(note.status, 202);
    reg.dispose();
    const gone = await post(port, { token: reg.token, body: '{}' });
    assert.equal(gone.status, 401);
  } finally {
    bridge.stop();
  }
});

test('[error] the HTTP server refuses no token, a wrong token, a foreign Host, other paths and big bodies', async () => {
  const bridge = new PwMcpBridge(makeDeps().deps);
  await bridge.start();
  const reg = bridge.register('/p', 'edit');
  assert.ok(reg);
  const port = Number(new URL(reg.url).port);
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });
  try {
    assert.equal((await post(port, { body })).status, 401);
    assert.equal((await post(port, { token: 'f'.repeat(64), body })).status, 401);
    assert.equal((await post(port, { token: reg.token, host: 'evil.example', body })).status, 403);
    assert.equal((await post(port, { token: reg.token, path: '/other', body })).status, 404);
    assert.equal((await post(port, { token: reg.token, method: 'GET' })).status, 405);
    assert.equal((await post(port, { token: reg.token, body: 'not json' })).status, 400);
    assert.equal((await post(port, { token: reg.token, body: 'x'.repeat(300 * 1024) })).status, 413);
  } finally {
    bridge.stop();
  }
});
