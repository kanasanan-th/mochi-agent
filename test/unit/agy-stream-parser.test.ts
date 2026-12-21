import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgyStreamParser,
  classifyAgyTool,
  parseAgyStream
} from '../../src/main/services/chat/agy-stream-parser.service';
import { ACTIVITY_LIMITS } from '../../src/shared/types/activity';

const ev = (o: unknown): string => JSON.stringify(o);
const init = (expanded: { name: string; type: string }[] = []) => ({
  event: 'init',
  init: {
    model: 'gemini-4-hydrogen',
    cwd: 'C:\\p',
    tools: ['run_command'],
    permission_mode: 'request-review',
    expanded_commands: expanded
  }
});
const step = (o: Record<string, unknown>) => ({ event: 'step_update', step_update: { conversation_id: 'c', ...o } });
const tool = (i: number, state: string, name: string, parameters: unknown, extra: Record<string, unknown> = {}) =>
  step({ step_index: i, state, step_type: 'tool', tool_name: name, tool_info: { name, parameters }, ...extra });
const result = (response: string, status = 'SUCCESS', extra: Record<string, unknown> = {}) => ({
  event: 'result',
  result: { status, response, ...extra }
});

/* Shaped like what `agy --output-format stream-json` printed in a real run. */
const SAMPLE = [
  ev(
    init([
      { name: 'plan', type: 'system' },
      { name: 'swarm', type: 'skill' }
    ])
  ),
  ev(step({ step_index: 0, state: 'DONE', step_type: 'user_input' })),
  ev(step({ step_index: 1, state: 'DONE', step_type: 'agent_response', duration_seconds: 3.6 })),
  ev(tool(2, 'ACTIVE', 'run_command', { CommandLine: 'npm test' })),
  ev(tool(2, 'DONE', 'run_command', { CommandLine: 'npm test' }, { duration_seconds: 21.5 })),
  ev(tool(3, 'ACTIVE', 'view_file', { AbsolutePath: 'C:\\p\\a.ts' })),
  ev(tool(3, 'DONE', 'view_file', { AbsolutePath: 'C:\\p\\a.ts' }, { duration_seconds: 0.2 })),
  ev(step({ step_index: 4, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'All ' })),
  ev(step({ step_index: 4, state: 'DONE', step_type: 'agent_response', text_delta: 'done' })),
  ev(result('All done'))
].join('\n');

test('[happy] a stream gives the reply, the tool calls with their time, and the commands agy expanded', () => {
  const out = parseAgyStream(SAMPLE);
  assert.equal(out.text, 'All done');
  assert.equal(out.isError, false);
  assert.deepEqual(out.expanded, [{ name: 'swarm', type: 'skill' }], 'system commands such as plan are not listed');
  assert.deepEqual(
    out.items.map((i) => [i.kind, i.name, i.detail, i.status, i.ms]),
    [
      ['skill', 'swarm', 'skill', 'ok', 0],
      ['command', 'run_command', 'npm test', 'ok', 21500],
      ['file', 'view_file', 'C:\\p\\a.ts', 'ok', 200]
    ]
  );
});

test('[happy] tools are classified and the most telling parameter is shown', () => {
  assert.equal(classifyAgyTool('search_web', { query: 'electron 45' }).kind, 'search');
  assert.equal(classifyAgyTool('call_mcp_tool', { name: 'github.search' }).kind, 'mcp');
  assert.deepEqual(
    classifyAgyTool('call_mcp_tool', {
      ServerName: 'supabase_mcp',
      ToolName: 'execute_sql',
      Arguments: { query: 'select 1' }
    }),
    { kind: 'mcp', name: 'supabase_mcp.execute_sql', detail: '{"query":"select 1"}' }
  );
  assert.equal(
    classifyAgyTool('read_file', { Path: 'c:/Project/ai-pet/.agents/skills/mochi-capabilities/SKILL.md' }).kind,
    'skill'
  );
  assert.equal(
    classifyAgyTool('read_file', { Path: 'c:/Project/ai-pet/.agents/skills/mochi-capabilities/SKILL.md' }).name,
    'mochi-capabilities'
  );
  assert.equal(
    classifyAgyTool('view_file', { AbsolutePath: 'C:\\Users\\a\\.gemini\\config\\skills\\vercel-cli\\SKILL.md' }).name,
    'vercel-cli'
  );
  assert.equal(classifyAgyTool('read_file', { Path: 'src/index.ts' }).kind, 'file');
  assert.equal(classifyAgyTool('invoke_subagent', { Prompt: 'review' }).kind, 'agent');
  assert.equal(classifyAgyTool('browser_click_element', { x: 1 }).kind, 'tool');
  assert.equal(classifyAgyTool('write_to_file', { TargetFile: 'a.txt', Content: 'x' }).detail, 'a.txt');
  assert.equal(classifyAgyTool('mystery', { a: 1 }).detail, '{"a":1}');
  assert.equal(classifyAgyTool('', null).name, 'tool');
});

test('[edge] any chunking works, and the streamed pieces are the reply when the final result never came', () => {
  const p = new AgyStreamParser();
  for (const ch of SAMPLE) p.push(ch);
  assert.equal(p.end().text, 'All done');
  const cut = SAMPLE.split('\n').slice(0, 9).join('\n');
  const out = parseAgyStream(cut);
  assert.equal(out.text, 'All done', 'built from the text_delta pieces');
  assert.equal(parseAgyStream(ev(result('only a result'))).text, 'only a result');
});

test('[edge] calls beyond the limit are counted, and a call seen only as DONE is still listed', () => {
  const lines: string[] = [];
  for (let i = 0; i < ACTIVITY_LIMITS.items + 10; i++)
    lines.push(ev(tool(i, 'ACTIVE', 'run_command', { CommandLine: `echo ${i}` })));
  lines.push(ev(result('ok')));
  const out = parseAgyStream(lines.join('\n'));
  assert.equal(out.items.length, ACTIVITY_LIMITS.items);
  assert.equal(out.truncated, 10);
  const late = parseAgyStream(
    [ev(tool(7, 'DONE', 'view_file', { Path: 'x' }, { duration_seconds: 1 })), ev(result('r'))].join('\n')
  );
  assert.equal(late.items.length, 1);
  assert.equal(late.items[0].status, 'ok');
});

test('[error] a failed result is an error; broken lines, unknown events and an empty stream never throw', () => {
  const bad = parseAgyStream(ev(result('quota exceeded', 'ERROR')));
  assert.equal(bad.isError, true);
  assert.equal(bad.text, 'quota exceeded');
  const noisy = parseAgyStream(
    ['junk', '{"event":', '[1]', ev({ event: 'future' }), ev(init()), ev(result('fine'))].join('\n')
  );
  assert.equal(noisy.text, 'fine');
  const empty = parseAgyStream('');
  assert.deepEqual([empty.text, empty.sawEvents, empty.items.length], [null, false, 0]);
  const plain = parseAgyStream('just text from an older agy\n');
  assert.equal(plain.sawEvents, false);
});

test('[notfound] when nothing was expanded the list is empty, so the app can warn that /name was plain text', () => {
  assert.deepEqual(
    parseAgyStream([ev(init([{ name: 'plan', type: 'system' }])), ev(result('x'))].join('\n')).expanded,
    []
  );
});

test('[happy] the listener hears when a call starts and ends', () => {
  const seen: string[] = [];
  parseAgyStream(SAMPLE, { onItem: (i, phase) => seen.push(`${phase}:${i.name}:${i.status}`) });
  assert.deepEqual(seen, [
    'start:swarm:ok',
    'start:run_command:pending',
    'end:run_command:ok',
    'start:view_file:pending',
    'end:view_file:ok'
  ]);
});

test('[happy] result usage and duration_seconds are parsed into ActivityUsage and ms', () => {
  const out = parseAgyStream(
    ev(
      result('ok', 'SUCCESS', {
        duration_seconds: 4.084,
        usage: {
          input_tokens: 16165,
          output_tokens: 333,
          cache_read_tokens: 200,
          cache_write_tokens: 50
        }
      })
    )
  );
  assert.equal(out.ms, 4084);
  assert.deepEqual(out.usage, {
    contextTokens: 16415,
    inputTokens: 16165,
    outputTokens: 333,
    cacheReadTokens: 200,
    cacheWriteTokens: 50,
    contextWindow: null,
    costUsd: null
  });
});

test('[error] tool steps ending with state ERROR are marked error, and denied_actions are recorded', () => {
  const seen: string[] = [];
  const stream = [
    ev(tool(2, 'ACTIVE', 'run_command', { CommandLine: 'rg foo .' })),
    ev(
      tool(
        2,
        'ERROR',
        'run_command',
        { CommandLine: 'rg foo .' },
        {
          duration_seconds: 0.37,
          tool_info: {
            name: 'run_command',
            parameters: { CommandLine: 'rg foo .' },
            error: { type: 'TOOL_ERROR', message: 'permission denied' }
          }
        }
      )
    ),
    ev(
      result('', 'SUCCESS', {
        duration_seconds: 4.1,
        denied_actions: [
          { action: 'command', display_name: 'Bash' },
          { action: 'command', display_name: 'Bash' },
          { action: 'write', display_name: 'write' }
        ]
      })
    )
  ].join('\n');
  const out = parseAgyStream(stream, { onItem: (i, phase) => seen.push(`${phase}:${i.name}:${i.status}`) });
  assert.deepEqual(seen, ['start:run_command:pending', 'end:run_command:error']);
  assert.equal(out.items[0].status, 'error');
  assert.equal(out.items[0].ms, 370);
  assert.deepEqual(out.deniedActions, ['Bash (command)', 'write']);
});

test('[edge] invalid or negative usage and duration values are safely ignored', () => {
  const out = parseAgyStream(
    ev(
      result('ok', 'SUCCESS', {
        duration_seconds: -5,
        usage: { input_tokens: -10, output_tokens: 'bad', cache_read_tokens: null }
      })
    )
  );
  assert.equal(out.ms, null);
  assert.equal(out.usage, null);
});

test('[notfound] missing usage and denied_actions return null and empty list', () => {
  const out = parseAgyStream(ev(result('plain')));
  assert.equal(out.usage, null);
  assert.equal(out.ms, null);
  assert.deepEqual(out.deniedActions, []);
  assert.equal(out.askQuestionBlock, null);
});

test('[happy] [edge] native ask_question tool call is converted to a mochi-ask block', () => {
  const stream = [
    ev(
      tool(1, 'ACTIVE', 'ask_question', {
        questions: [
          { question: 'เลือกสีธีม?', options: ['สว่าง', 'มืด'], is_multi_select: false },
          { question: 'หมายเหตุเพิ่มเติม' }
        ]
      })
    ),
    ev(result(''))
  ].join('\n');
  const out = parseAgyStream(stream);
  assert.ok(out.askQuestionBlock);
  assert.match(out.askQuestionBlock, /^```mochi-ask\n/);
  assert.match(out.askQuestionBlock, /เลือกสีธีม/);
  assert.match(out.askQuestionBlock, /"type":"choice"/);
  assert.match(out.askQuestionBlock, /"type":"text"/);
});

test('[perf] 5,000 events parse in well under a second', () => {
  const lines: string[] = [];
  for (let i = 0; i < 2500; i++)
    lines.push(
      ev(tool(i, 'ACTIVE', 'run_command', { CommandLine: `echo ${i}` })),
      ev(tool(i, 'DONE', 'run_command', { CommandLine: `echo ${i}` }, { duration_seconds: 1 }))
    );
  lines.push(ev(result('done')));
  const text = lines.join('\n');
  const t0 = performance.now();
  const p = new AgyStreamParser();
  for (let i = 0; i < text.length; i += 1013) p.push(text.slice(i, i + 1013));
  assert.equal(p.end().text, 'done');
  assert.ok(performance.now() - t0 < 1000);
});
