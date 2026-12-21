/* "Mochi Playwright" MCP server: lets an agent list the project's tests and run the test of the feature it just built.
   It is a small HTTP endpoint on 127.0.0.1 inside Mochi (so runs share the panel's runner and show up live there).

   Safety rules:
   - every agent run gets its own random token that is dropped when the run ends; no token, no access;
   - only the Host header of this server is accepted (blocks DNS rebinding);
   - run_test accepts only a file from the project's synced test list; running the whole suite always asks the user;
   - Ask mode is read-only, so it may only list tests and read the last result. */
import crypto from 'node:crypto';
import http from 'node:http';
import type { PwProjectSyncResult, PwRunRequest, PwRunResult } from '../../../shared/types/playwright';

export const PW_MCP_SERVER_NAME = 'mochi-playwright';
const MAX_BODY_BYTES = 256 * 1024;
const MAX_REPLY_CHARS = 6000;

export interface PwMcpDeps {
  /* Runs a test as the agent and also tells the panel (progress and result). */
  runTest(req: PwRunRequest): Promise<PwRunResult>;
  sync(projectPath: string): PwProjectSyncResult;
  /* Asks the user in the chat. Resolves false when denied or when nobody answers. */
  askPermission(title: string, detail: string): Promise<boolean>;
}

export interface PwMcpScope {
  projectPath: string;
  mode: 'ask' | 'edit';
  last: PwRunResult | null;
}

export interface PwMcpRegistration {
  url: string;
  token: string;
  dispose(): void;
}

interface RpcMessage {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}

interface ToolReply {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const text = (t: string, isError = false): ToolReply => ({
  content: [{ type: 'text', text: t.length > MAX_REPLY_CHARS ? `${t.slice(0, MAX_REPLY_CHARS)}\n…(cut)` : t }],
  ...(isError ? { isError: true } : {})
});

export const PW_MCP_TOOLS = [
  {
    name: 'list_tests',
    description:
      'List the project test files Mochi found. Call this first, then run only the test that covers the feature you changed.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'run_test',
    description:
      'Run ONE test file (a path from list_tests) and get pass/fail per case. Use it for the feature you are building, ' +
      'right after you change it. Do not run other tests unless the user asks.',
    inputSchema: {
      type: 'object',
      properties: {
        testFile: { type: 'string', description: 'Relative path exactly as list_tests shows it' },
        mode: { type: 'string', enum: ['headless', 'headed'] },
        video: { type: 'string', enum: ['on', 'retain-on-failure', 'off'] }
      },
      required: ['testFile'],
      additionalProperties: false
    }
  },
  {
    name: 'run_all_tests',
    description:
      'Run the WHOLE test suite. Mochi asks the user for permission first and the user may say no. ' +
      'Use only when the user asked for the full suite; for a feature, use run_test.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'get_last_result',
    description: 'Result of the last run made in this chat turn (pass/fail per case).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  }
];

export function formatRunResult(r: PwRunResult): string {
  const head = `${r.status.toUpperCase()} · ${r.targetLabel || 'run'} · passed ${r.passed}, failed ${r.failed}, skipped ${r.skipped} · ${r.durationMs}ms`;
  const lines = [head];
  if (r.error) lines.push(`error: ${r.error}`);
  for (const c of r.cases.slice(0, 40)) {
    lines.push(`- [${c.status}] ${c.title} (${c.durationMs}ms)${c.error ? `: ${c.error.slice(0, 300)}` : ''}`);
  }
  if (r.cases.length > 40) lines.push(`…and ${r.cases.length - 40} more cases`);
  if (!r.ok && r.output) lines.push('--- output (end) ---', r.output.slice(-1500));
  return lines.join('\n');
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
  scope: PwMcpScope,
  deps: PwMcpDeps
): Promise<ToolReply> {
  const synced = deps.sync(scope.projectPath);

  if (name === 'list_tests') {
    if (!synced.ok) return text(synced.error || 'Project not found', true);
    const files = synced.files.map((f) => `- ${f.relativePath}`).join('\n') || '(no test files found)';
    return text(
      `Test files:\n${files}\nProject script for the whole suite: ${synced.e2eScript ? `npm run ${synced.e2eScript}` : '(none)'}\n` +
        'Run only the file that covers your feature (run_test).'
    );
  }

  if (name === 'get_last_result') {
    return scope.last ? text(formatRunResult(scope.last)) : text('No test has been run in this turn yet.');
  }

  if (name !== 'run_test' && name !== 'run_all_tests') return text(`Unknown tool: ${name}`, true);
  if (scope.mode === 'ask') {
    return text('Ask mode is read-only: running tests is not allowed. You can still list_tests.', true);
  }
  if (!synced.ok) return text(synced.error || 'Project not found', true);

  if (name === 'run_test') {
    const wanted = typeof args.testFile === 'string' ? args.testFile.trim().replace(/\\/g, '/') : '';
    if (!wanted) return text('testFile is required. Use a path from list_tests.', true);
    const hit = synced.files.find((f) => f.relativePath.replace(/\\/g, '/') === wanted);
    if (!hit) {
      return text(
        `"${wanted.slice(0, 120)}" is not in the project's test list. Call list_tests and use one of its paths.`,
        true
      );
    }
    const mode = args.mode === 'headed' ? 'headed' : 'headless';
    const video = args.video === 'on' || args.video === 'off' ? args.video : 'retain-on-failure';
    const result = await deps.runTest({
      projectPath: scope.projectPath,
      testFile: hit.relativePath,
      useProjectScript: false,
      mode,
      videoMode: video,
      timeoutSec: 300
    });
    scope.last = result;
    return text(formatRunResult(result), !result.ok);
  }

  /* run_all_tests */
  if (!synced.e2eScript)
    return text('This project has no e2e script in package.json, so there is no whole suite to run.', true);
  const allowed = await deps.askPermission(
    'Agent ขออนุญาตรันเทสทั้งชุด',
    `npm run ${synced.e2eScript} (ทั้งโปรเจกต์ ใช้เวลานานกว่าการเทสเฉพาะฟีเจอร์)`
  );
  if (!allowed) {
    return text(
      'The user did not allow running the whole suite. Run only the test for the feature you changed (run_test) and tell the user what you ran.',
      true
    );
  }
  const result = await deps.runTest({
    projectPath: scope.projectPath,
    useProjectScript: true,
    mode: 'headless',
    videoMode: 'retain-on-failure',
    timeoutSec: 900
  });
  scope.last = result;
  return text(formatRunResult(result), !result.ok);
}

/* One JSON-RPC message in, one reply out (null for notifications). Pure apart from the deps, so it can be tested. */
export async function handleMcpMessage(msg: unknown, scope: PwMcpScope, deps: PwMcpDeps): Promise<object | null> {
  if (!isRecord(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
  }
  const m = msg as RpcMessage;
  const method = msg.method;
  const id = typeof m.id === 'string' || typeof m.id === 'number' ? m.id : null;
  const isNotification = m.id === undefined;
  const ok = (result: object): object => ({ jsonrpc: '2.0', id, result });
  const fail = (code: number, message: string): object => ({ jsonrpc: '2.0', id, error: { code, message } });
  const params = isRecord(m.params) ? m.params : {};

  switch (method) {
    case 'initialize':
      return ok({
        protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: PW_MCP_SERVER_NAME, version: '1.0.0' },
        instructions:
          'Test only the feature you changed: list_tests, then run_test with that file. run_all_tests asks the user first.'
      });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: PW_MCP_TOOLS });
    case 'tools/call': {
      const name = typeof params.name === 'string' ? params.name : '';
      if (!PW_MCP_TOOLS.some((t) => t.name === name)) return fail(-32602, `Unknown tool: ${name.slice(0, 60)}`);
      try {
        return ok(await callTool(name, isRecord(params.arguments) ? params.arguments : {}, scope, deps));
      } catch (err) {
        return ok(text(`Tool failed: ${err instanceof Error ? err.message : String(err)}`, true));
      }
    }
    default:
      if (isNotification || method.startsWith('notifications/')) return null;
      return fail(-32601, 'Method not found');
  }
}

export class PwMcpBridge {
  private server: http.Server | null = null;
  private port = 0;
  private readonly scopes = new Map<string, PwMcpScope>();

  constructor(private readonly deps: PwMcpDeps) {}

  start(): Promise<void> {
    if (this.server) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => void this.onRequest(req, res));
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        this.port = typeof addr === 'object' && addr ? addr.port : 0;
        this.server = server;
        resolve();
      });
    });
  }

  stop(): void {
    this.scopes.clear();
    this.server?.close();
    this.server = null;
  }

  /* A fresh token for one agent run in one project. Null when the server is not running. */
  register(projectPath: string, mode: 'ask' | 'edit'): PwMcpRegistration | null {
    if (!this.server || !projectPath) return null;
    const token = crypto.randomBytes(32).toString('hex');
    this.scopes.set(token, { projectPath, mode, last: null });
    return { url: `http://127.0.0.1:${this.port}/mcp`, token, dispose: () => void this.scopes.delete(token) };
  }

  private reply(res: http.ServerResponse, status: number, body?: object): void {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(body ? JSON.stringify(body) : undefined);
  }

  private async onRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      if (req.headers.host !== `127.0.0.1:${this.port}`) return this.reply(res, 403, { error: 'forbidden host' });
      if (req.url !== '/mcp') return this.reply(res, 404, { error: 'not found' });
      if (req.method !== 'POST') return this.reply(res, 405, { error: 'POST only' });
      const auth = String(req.headers.authorization || '');
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      const scope = token ? this.scopes.get(token) : undefined;
      if (!scope) return this.reply(res, 401, { error: 'unauthorized' });

      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > MAX_BODY_BYTES) return this.reply(res, 413, { error: 'too large' });
        chunks.push(chunk as Buffer);
      }
      let body: unknown;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return this.reply(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      }

      if (Array.isArray(body)) {
        const out: object[] = [];
        for (const item of body.slice(0, 20)) {
          const r = await handleMcpMessage(item, scope, this.deps);
          if (r) out.push(r);
        }
        return out.length ? this.reply(res, 200, out as unknown as object) : this.reply(res, 202);
      }
      const r = await handleMcpMessage(body, scope, this.deps);
      return r ? this.reply(res, 200, r) : this.reply(res, 202);
    } catch {
      if (!res.headersSent) this.reply(res, 500, { error: 'server error' });
    }
  }
}

/* The running bridge, so the agent runners can get a registration without importing Electron code. */
let current: PwMcpBridge | null = null;
export const setPwMcpBridge = (b: PwMcpBridge | null): void => {
  current = b;
};
export const getPwMcpBridge = (): PwMcpBridge | null => current;
