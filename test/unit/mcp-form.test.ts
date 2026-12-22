import test from 'node:test';
import assert from 'node:assert/strict';
import {
  agentMcpNote,
  agentOfProvider,
  buildAgentMcpDraft,
  emptyAgentMcpForm,
  joinArgs,
  parsePairLines,
  splitArgs
} from '../../src/renderer/logic/mcp-form';

test('[happy] env and header lines become objects, and blank or malformed lines are skipped', () => {
  assert.deepEqual(parsePairLines('A=1\n\n  B = two words \nnoseparator\n=nokey', '='), { A: '1', B: 'two words' });
  assert.deepEqual(parsePairLines('X-Team: platform\nAuthorization: Bearer ${T}', ':'), {
    'X-Team': 'platform',
    Authorization: 'Bearer ${T}'
  });
  assert.deepEqual(parsePairLines('', '='), {});
});

test('[happy] the form turns into a stdio or an http request', () => {
  const stdio = {
    ...emptyAgentMcpForm('claude'),
    name: ' fs ',
    command: ' npx ',
    argsText: '-y   pkg  .',
    envText: 'A=1'
  };
  assert.deepEqual(buildAgentMcpDraft(stdio), {
    agent: 'claude',
    scope: 'global',
    name: 'fs',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'pkg', '.'],
    env: { A: '1' }
  });
  const http = {
    ...emptyAgentMcpForm('codex'),
    transport: 'http' as const,
    name: 'api',
    url: ' https://x.example/mcp ',
    bearerTokenEnvVar: ' API_TOKEN '
  };
  assert.deepEqual(buildAgentMcpDraft(http), {
    agent: 'codex',
    scope: 'global',
    name: 'api',
    transport: 'http',
    url: 'https://x.example/mcp',
    headers: {},
    bearerTokenEnvVar: 'API_TOKEN'
  });
});

test('[edge] a scope the agent cannot use falls back to global, and gemini keeps project', () => {
  assert.equal(buildAgentMcpDraft({ ...emptyAgentMcpForm('claude'), scope: 'project', name: 'a' }).scope, 'global');
  assert.equal(buildAgentMcpDraft({ ...emptyAgentMcpForm('gemini'), scope: 'project', name: 'a' }).scope, 'project');
});

test('[notfound] only the four agents are known, and each has a note', () => {
  for (const p of ['agy', 'claude', 'codex', 'gemini']) {
    assert.equal(agentOfProvider(p), p);
    assert.ok(agentMcpNote(p as 'agy').length > 20);
  }
  for (const p of ['ollama', 'opencode', 'demo', '', null, undefined]) assert.equal(agentOfProvider(p), null);
});

test('[happy] arguments with a quoted path that has spaces stay in one piece, and join gives the same text back', () => {
  assert.deepEqual(splitArgs('-y pkg .'), ['-y', 'pkg', '.']);
  assert.deepEqual(splitArgs('"C:\\Users\\A B\\mochi web.cjs" --x'), ['C:\\Users\\A B\\mochi web.cjs', '--x']);
  assert.deepEqual(splitArgs('  '), []);
  assert.deepEqual(splitArgs('""'), []);
  assert.equal(joinArgs(['C:\\A B\\x.cjs', '--x']), '"C:\\A B\\x.cjs" --x');
  assert.deepEqual(splitArgs(joinArgs(['a b', 'c', 'd e f'])), ['a b', 'c', 'd e f']);
});
