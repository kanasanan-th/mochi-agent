import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import type { ResolvedBinary } from '../../src/main/types/chat.types';
import type { McpGlobalDraft } from '../../src/shared/types/mcp-global';
import {
  addMcpServer,
  buildAddArgs,
  buildRemoveArgs,
  buildToggleArgs,
  planAdd,
  previewMcpAdd,
  removeMcpServer,
  toggleMcpServer,
  type McpCliResult,
  type McpDeps
} from '../../src/main/services/mcp-global.service';
import { validateMcpGlobalDraft } from '../../src/main/validation/mcp-global.validation';

const stdio = (over: Partial<McpGlobalDraft> = {}): McpGlobalDraft => ({
  agent: 'claude',
  scope: 'global',
  name: 'fs-local',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
  env: { ROOT_DIR: '${PROJECT_ROOT}' },
  ...over
});
const http = (over: Partial<McpGlobalDraft> = {}): McpGlobalDraft => ({
  agent: 'claude',
  scope: 'global',
  name: 'ms-learn',
  transport: 'http',
  url: 'https://learn.microsoft.com/api/mcp',
  headers: { 'X-Team': 'platform' },
  ...over
});

test('[happy] the add command of each agent has the flag order its CLI documents', () => {
  assert.deepEqual(buildAddArgs(stdio({ agent: 'agy', env: { A: 'b' } })), [
    'mcp',
    'add',
    '-e',
    'A=b',
    'fs-local',
    '--',
    'npx',
    '-y',
    '@modelcontextprotocol/server-filesystem',
    '.'
  ]);
  assert.deepEqual(buildAddArgs(http({ agent: 'agy' })), [
    'mcp',
    'add',
    '--type',
    'http',
    '-H',
    'X-Team: platform',
    'ms-learn',
    'https://learn.microsoft.com/api/mcp'
  ]);
  assert.deepEqual(buildAddArgs(stdio({ agent: 'claude', env: { A: 'b' } })), [
    'mcp',
    'add',
    '--scope',
    'user',
    '--env',
    'A=b',
    '--transport',
    'stdio',
    'fs-local',
    '--',
    'npx',
    '-y',
    '@modelcontextprotocol/server-filesystem',
    '.'
  ]);
  assert.deepEqual(buildAddArgs(http({ agent: 'claude' })), [
    'mcp',
    'add',
    '--scope',
    'user',
    '--transport',
    'http',
    'ms-learn',
    'https://learn.microsoft.com/api/mcp',
    '--header',
    'X-Team: platform'
  ]);
  assert.deepEqual(buildAddArgs(stdio({ agent: 'codex', env: { A: 'b' } })), [
    'mcp',
    'add',
    'fs-local',
    '--env',
    'A=b',
    '--',
    'npx',
    '-y',
    '@modelcontextprotocol/server-filesystem',
    '.'
  ]);
  assert.deepEqual(buildAddArgs(http({ agent: 'codex', headers: {}, bearerTokenEnvVar: 'API_TOKEN' })), [
    'mcp',
    'add',
    'ms-learn',
    '--url',
    'https://learn.microsoft.com/api/mcp',
    '--bearer-token-env-var',
    'API_TOKEN'
  ]);
});

test('[happy] gemini always says its scope, because its own default is project', () => {
  assert.deepEqual(buildAddArgs(stdio({ agent: 'gemini', env: {} })).slice(0, 6), [
    'mcp',
    'add',
    '-s',
    'user',
    '-t',
    'stdio'
  ]);
  assert.deepEqual(buildAddArgs(http({ agent: 'gemini', scope: 'project' })).slice(0, 6), [
    'mcp',
    'add',
    '-s',
    'project',
    '-t',
    'http'
  ]);
  assert.deepEqual(buildAddArgs(stdio({ agent: 'gemini', env: {}, args: [] })), [
    'mcp',
    'add',
    '-s',
    'user',
    '-t',
    'stdio',
    'fs-local',
    'npx'
  ]);
});

test('[happy] remove and toggle commands', () => {
  assert.deepEqual(buildRemoveArgs('claude', 'global', 'x'), ['mcp', 'remove', '--scope', 'user', 'x']);
  assert.deepEqual(buildRemoveArgs('gemini', 'project', 'x'), ['mcp', 'remove', '-s', 'project', 'x']);
  assert.deepEqual(buildRemoveArgs('agy', 'global', 'x'), ['mcp', 'remove', 'x']);
  assert.deepEqual(buildToggleArgs('x', false), ['mcp', 'disable', 'x']);
  assert.deepEqual(buildToggleArgs('x', true), ['mcp', 'enable', 'x']);
});

test('[error] a request is refused when the name, command, URL, scope or agent is not allowed', () => {
  const bad = (d: unknown) => validateMcpGlobalDraft(d).ok;
  assert.equal(bad(stdio()), true);
  assert.equal(bad(stdio({ name: 'Bad Name!' })), false);
  assert.equal(bad(stdio({ command: 'npx && rm -rf x' })), false);
  assert.equal(bad(stdio({ command: '' })), false);
  assert.equal(bad(http({ url: 'ftp://example.com/mcp' })), false);
  assert.equal(bad(http({ url: 'https://user:pw@example.com/mcp' })), false);
  assert.equal(
    bad(stdio({ agent: 'claude', scope: 'project' })),
    false,
    'claude project servers use the .mcp.json list'
  );
  assert.equal(bad(stdio({ agent: 'gemini', scope: 'project' })), true);
  assert.equal(bad({ ...stdio(), agent: 'ollama' }), false);
  assert.equal(bad(null), false);
});

test('[error] real secrets are refused, and agy refuses variable references it would never replace', () => {
  const secret = validateMcpGlobalDraft(stdio({ env: { TOKEN: 'ghp_abcdefghijklmnopqrstuvwxyz0123' } }));
  assert.equal(secret.ok, false);
  const arg = validateMcpGlobalDraft(stdio({ args: ['--key', 'sk-abcdefghijklmnopqrstuvwxyz'] }));
  assert.equal(arg.ok, false);
  const agyHeader = validateMcpGlobalDraft(http({ agent: 'agy', headers: { Authorization: 'Bearer ${TOKEN}' } }));
  assert.equal(agyHeader.ok, false);
  assert.match(agyHeader.ok ? '' : agyHeader.error, /does not replace variables/);
  const agySecret = validateMcpGlobalDraft(
    http({ agent: 'agy', headers: { Authorization: 'Bearer abcdefghijklmnopqrstuvwxyz' } })
  );
  assert.match(agySecret.ok ? '' : agySecret.error, /agy mcp add/);
  assert.equal(
    validateMcpGlobalDraft(stdio({ agent: 'claude', env: { TOKEN: '${GITHUB_TOKEN}' } })).ok,
    true,
    'a reference is fine where the CLI replaces it'
  );
});

test('[edge] header, bearer variable, size and control-character limits', () => {
  assert.equal(
    validateMcpGlobalDraft(http({ agent: 'codex', headers: { 'X-A': 'b' } })).ok,
    false,
    'codex takes no headers here'
  );
  assert.equal(validateMcpGlobalDraft(http({ agent: 'codex', headers: {}, bearerTokenEnvVar: 'lower' })).ok, false);
  assert.equal(
    validateMcpGlobalDraft(http({ agent: 'claude', headers: {}, bearerTokenEnvVar: 'API_TOKEN' })).ok,
    false
  );
  assert.equal(validateMcpGlobalDraft(stdio({ args: Array.from({ length: 21 }, (_, i) => `a${i}`) })).ok, false);
  assert.equal(validateMcpGlobalDraft(stdio({ args: ['line\nbreak'] })).ok, false);
  assert.equal(validateMcpGlobalDraft(stdio({ env: { lower: 'x' } })).ok, false);
  assert.equal(validateMcpGlobalDraft(stdio({ env: { A: 'x'.repeat(501) } })).ok, false);
  assert.equal(validateMcpGlobalDraft(stdio({ headers: { 'X-A': 'b' } })).ok, false, 'headers are for http only');
});

test('[happy] the preview shows the exact command, and project scope needs a real folder', () => {
  const p = previewMcpAdd(http({ agent: 'agy', headers: {} }), null);
  assert.deepEqual(p, {
    ok: true,
    command: 'agy mcp add --type http ms-learn https://learn.microsoft.com/api/mcp',
    cwd: os.tmpdir()
  });
  assert.equal(previewMcpAdd(stdio({ agent: 'gemini', scope: 'project' }), null).ok, false);
  assert.equal(previewMcpAdd(stdio({ agent: 'gemini', scope: 'project' }), os.tmpdir()).ok, true);
  assert.equal(previewMcpAdd(stdio({ agent: 'gemini', scope: 'project' }), 'Z:/no/such/folder').ok, false);
  assert.match(
    (previewMcpAdd(stdio({ agent: 'claude', args: ['a b'] }), null) as { command: string }).command,
    /"a b"/,
    'an argument with a space is quoted in the text'
  );
});

const bin = (over: Partial<ResolvedBinary> = {}): ResolvedBinary => ({
  name: 'agy',
  path: 'agy',
  command: 'agy',
  shell: false,
  ...over
});
const fake = (
  result: Partial<McpCliResult>,
  seen: { args?: string[]; cwd?: string }[] = [],
  b: ResolvedBinary | null = bin()
): McpDeps => ({
  resolve: async () => b,
  exec: async (_bin, args, opts) => {
    seen.push({ args, cwd: opts.cwd });
    return { code: 0, stdout: 'Added MCP server "x" (stdio)', stderr: '', timedOut: false, ...result };
  }
});

test('[happy] the CLI runs only when the confirmed text is exactly the command that was built', async () => {
  const seen: { args?: string[]; cwd?: string }[] = [];
  const shown = (previewMcpAdd(http({ agent: 'agy', headers: {} }), null) as { command: string }).command;
  const ok = await addMcpServer(http({ agent: 'agy', headers: {} }), null, shown, fake({}, seen));
  assert.equal(ok.ok, true);
  assert.deepEqual(seen[0].args, ['mcp', 'add', '--type', 'http', 'ms-learn', 'https://learn.microsoft.com/api/mcp']);
  const changed = await addMcpServer(
    http({ agent: 'agy', headers: {}, url: 'https://evil.example/mcp' }),
    null,
    shown,
    fake({}, seen)
  );
  assert.equal(changed.ok, false);
  assert.equal(seen.length, 1, 'nothing ran for the changed request');
  assert.equal((await addMcpServer(http({ agent: 'agy', headers: {} }), null, undefined, fake({}, seen))).ok, false);
});

test('[error] a CLI that is missing, fails, prints an error, times out, or starts through cmd.exe is reported', async () => {
  const shown = planAdd(stdio(), null);
  assert.ok(shown.ok);
  const cmd = shown.plan.display;
  assert.match(
    ((await addMcpServer(stdio(), null, cmd, fake({}, [], null))) as { error: string }).error,
    /was not found/
  );
  assert.equal((await addMcpServer(stdio(), null, cmd, fake({ code: 2, stderr: 'boom' }))).ok, false);
  assert.equal((await addMcpServer(stdio(), null, cmd, fake({ code: 0, stdout: 'Error: already exists' }))).ok, false);
  assert.match(
    ((await addMcpServer(stdio(), null, cmd, fake({ timedOut: true, code: null }))) as { error: string }).error,
    /did not finish/
  );
  const viaCmd = await addMcpServer(
    stdio({ args: ['a & b'] }),
    null,
    (planAdd(stdio({ args: ['a & b'] }), null) as { plan: { display: string } }).plan.display,
    fake({}, [], bin({ shell: true }))
  );
  assert.match((viaCmd as { error: string }).error, /cmd\.exe/);
  const okViaCmd = await addMcpServer(stdio(), null, cmd, fake({}, [], bin({ shell: true })));
  assert.equal(okViaCmd.ok, true, 'ordinary arguments are fine through cmd.exe');
});

test('[notfound] removing and toggling check the agent, the name and what the agent can do', async () => {
  const seen: { args?: string[]; cwd?: string }[] = [];
  assert.equal((await removeMcpServer('ollama', 'global', 'x', null, fake({}, seen))).ok, false);
  assert.equal((await removeMcpServer('agy', 'global', 'Bad Name', null, fake({}, seen))).ok, false);
  assert.equal((await removeMcpServer('claude', 'project', 'x', null, fake({}, seen))).ok, false);
  assert.equal((await removeMcpServer('agy', 'global', 'x', null, fake({}, seen))).ok, true);
  assert.deepEqual(seen[0].args, ['mcp', 'remove', 'x']);
  assert.equal((await toggleMcpServer('claude', 'x', true, fake({}, seen))).ok, false, 'only agy can switch a server');
  assert.equal((await toggleMcpServer('agy', 'x', false, fake({}, seen))).ok, true);
  assert.deepEqual(seen[1].args, ['mcp', 'disable', 'x']);
});
