import test from 'node:test';
import assert from 'node:assert/strict';
import { CodexEventParser, parseCodexEvents } from '../../src/main/services/chat/codex-stream-parser.service';
import { ACTIVITY_LIMITS } from '../../src/shared/types/activity';

const ev = (o: unknown): string => JSON.stringify(o);
const item = (phase: 'started' | 'updated' | 'completed', it: Record<string, unknown>) => ({
  type: `item.${phase}`,
  item: it
});

const SAMPLE = [
  ev({ type: 'thread.started', thread_id: 't' }),
  ev({ type: 'turn.started' }),
  ev(item('started', { id: 'i1', type: 'command_execution', command: 'npm test', status: 'in_progress' })),
  ev(
    item('completed', {
      id: 'i1',
      type: 'command_execution',
      command: 'npm test',
      exit_code: 0,
      status: 'completed',
      aggregated_output: 'ok'
    })
  ),
  ev(item('completed', { id: 'i2', type: 'reasoning', text: 'thinking' })),
  ev(
    item('started', {
      id: 'i3',
      type: 'mcp_tool_call',
      server: 'github',
      tool: 'search_code',
      arguments: { query: 'parseDiff' },
      error: null,
      status: 'in_progress'
    })
  ),
  ev(
    item('completed', {
      id: 'i3',
      type: 'mcp_tool_call',
      server: 'github',
      tool: 'search_code',
      arguments: { query: 'parseDiff' },
      error: null,
      status: 'completed'
    })
  ),
  ev(
    item('completed', {
      id: 'i4',
      type: 'file_change',
      changes: [{ path: 'src/a.ts', kind: 'update' }],
      status: 'completed'
    })
  ),
  ev(item('completed', { id: 'i5', type: 'web_search', query: 'electron 45' })),
  ev(item('completed', { id: 'i6', type: 'command_execution', command: 'false', exit_code: 1, status: 'completed' })),
  ev(item('completed', { id: 'i7', type: 'agent_message', text: 'done' })),
  ev({ type: 'turn.completed', usage: {} })
].join('\n');

test('[happy] tool-like items become activity in order with their outcome; reasoning and messages are left out', () => {
  const out = parseCodexEvents(SAMPLE);
  assert.equal(out.sawEvents, true);
  assert.deepEqual(
    out.items.map((i) => [i.kind, i.name, i.detail, i.status]),
    [
      ['command', 'shell', 'npm test', 'ok'],
      ['mcp', 'github.search_code', '{"query":"parseDiff"}', 'ok'],
      ['file', 'apply_patch', 'update src/a.ts', 'ok'],
      ['search', 'web_search', 'electron 45', 'ok'],
      ['command', 'shell', 'false', 'error']
    ]
  );
  assert.ok(out.items.every((i) => i.ms !== null));
});

test('[edge] any chunking works, and an item seen only as completed is still listed', () => {
  const p = new CodexEventParser();
  for (const ch of SAMPLE) p.push(ch);
  assert.equal(p.end().items.length, 5);
});

test('[edge] a null error on an MCP call is not a failure, but a failed status or a real error is', () => {
  const out = parseCodexEvents(
    [
      ev(
        item('completed', { id: 'a', type: 'mcp_tool_call', server: 's', tool: 't', error: null, status: 'completed' })
      ),
      ev(
        item('completed', {
          id: 'b',
          type: 'mcp_tool_call',
          server: 's',
          tool: 't',
          error: { message: 'boom' },
          status: 'completed'
        })
      ),
      ev(item('completed', { id: 'c', type: 'command_execution', command: 'x', status: 'failed' }))
    ].join('\n')
  );
  assert.deepEqual(
    out.items.map((i) => i.status),
    ['ok', 'error', 'error']
  );
});

test('[edge] calls beyond the limit are counted, not kept', () => {
  const lines = Array.from({ length: ACTIVITY_LIMITS.items + 7 }, (_, i) =>
    ev(item('completed', { id: `c${i}`, type: 'command_execution', command: `echo ${i}`, exit_code: 0 }))
  );
  const out = parseCodexEvents(lines.join('\n'));
  assert.equal(out.items.length, ACTIVITY_LIMITS.items);
  assert.equal(out.truncated, 7);
});

test('[error] error and turn.failed events surface the real error message', () => {
  const errOut = parseCodexEvents(
    [ev({ type: 'thread.started' }), ev({ type: 'error', message: 'quota exceeded' })].join('\n')
  );
  assert.equal(errOut.sawEvents, true);
  assert.equal(errOut.error, 'quota exceeded');

  const turnFail = parseCodexEvents(
    [ev({ type: 'turn.started' }), ev({ type: 'turn.failed', error: { message: 'model not found' } })].join('\n')
  );
  assert.equal(turnFail.error, 'model not found');
});

test('[error] broken lines, unknown events, an unknown format and an empty stream never throw', () => {
  const out = parseCodexEvents(
    [
      'junk',
      '{"type":',
      '[1]',
      ev({ type: 'future.thing' }),
      ev({ msg: { type: 'old_format' } }),
      ev(item('completed', 'oops' as never))
    ].join('\n')
  );
  assert.deepEqual([out.items.length, out.sawEvents], [0, true]);
  assert.deepEqual(parseCodexEvents(''), { items: [], truncated: 0, sawEvents: false, error: null });
  assert.equal(parseCodexEvents('plain text output').sawEvents, false);
});

test('[happy] the listener hears when a call starts and ends', () => {
  const seen: string[] = [];
  parseCodexEvents(SAMPLE, { onItem: (i, phase) => seen.push(`${phase}:${i.name}`) });
  assert.deepEqual(seen.slice(0, 2), ['start:shell', 'end:shell']);
});

test('[perf] 5,000 events parse in well under a second', () => {
  const lines = Array.from({ length: 5000 }, (_, i) =>
    ev(item('completed', { id: `c${i}`, type: 'command_execution', command: `echo ${i}`, exit_code: 0 }))
  );
  const t0 = performance.now();
  const out = parseCodexEvents(lines.join('\n'));
  assert.equal(out.items.length, ACTIVITY_LIMITS.items);
  assert.ok(performance.now() - t0 < 1000);
});

test('[happy] the output of a finished command, an MCP call and a failed call is kept (redacted and clipped)', () => {
  const lines = [
    item('started', { id: 'c1', type: 'command_execution', command: 'npm test' }),
    item('completed', {
      id: 'c1',
      type: 'command_execution',
      command: 'npm test',
      exit_code: 0,
      aggregated_output: 'all 12 passed'
    }),
    item('started', { id: 'm1', type: 'mcp_tool_call', server: 'mochi-playwright', tool: 'run_test', arguments: {} }),
    item('completed', {
      id: 'm1',
      type: 'mcp_tool_call',
      server: 'mochi-playwright',
      tool: 'run_test',
      status: 'completed',
      result: { content: [{ type: 'text', text: 'PASSED · boot.e2e.ts' }] }
    }),
    item('started', { id: 'c2', type: 'command_execution', command: 'bad' }),
    item('completed', {
      id: 'c2',
      type: 'command_execution',
      command: 'bad',
      exit_code: 1,
      aggregated_output: 'token=sk-abcdefghijklmnopqrstuvwxyz0123 failed'
    })
  ].map((i) => JSON.stringify(i));
  const out = parseCodexEvents(lines.join('\n'));
  const byId = Object.fromEntries(out.items.map((i) => [i.id, i]));
  assert.equal(byId.c1.output, 'all 12 passed');
  assert.equal(byId.m1.output, 'PASSED · boot.e2e.ts');
  assert.equal(byId.c2.status, 'error');
  assert.doesNotMatch(byId.c2.output ?? '', /sk-abcdefghijklmnopqrstuvwxyz0123/);
});

test('[edge] a finished call with no output leaves the field out', () => {
  const lines = [
    item('started', { id: 'f1', type: 'file_change', changes: [{ kind: 'update', path: 'a.ts' }] }),
    item('completed', {
      id: 'f1',
      type: 'file_change',
      status: 'completed',
      changes: [{ kind: 'update', path: 'a.ts' }]
    })
  ].map((i) => JSON.stringify(i));
  assert.equal(parseCodexEvents(lines.join('\n')).items[0].output, undefined);
});
