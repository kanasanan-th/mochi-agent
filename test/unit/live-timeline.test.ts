import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_LIVE_STEPS,
  appendLiveStep,
  formatElapsed,
  formatErrorLog,
  isHeartbeatLog,
  logEntryToLiveStep,
  type LiveStep
} from '../../src/renderer/logic/live-timeline';
import type { ChatMessage } from '../../src/shared/types/slime-api';

test('[happy] formatElapsed renders M:SS and clamps negative values to 0:00', () => {
  assert.equal(formatElapsed(0), '0:00');
  assert.equal(formatElapsed(14_900), '0:14');
  assert.equal(formatElapsed(65_000), '1:05');
  assert.equal(formatElapsed(-500), '0:00');
});

test('[happy] logEntryToLiveStep classifies tools, commands, warnings, and errors', () => {
  const skillStep = logEntryToLiveStep({
    jobId: 1,
    level: 'tool',
    text: '[skill] mochi-capabilities: SKILL.md',
    time: 98
  });
  assert.equal(skillStep?.kind, 'skill');
  assert.equal(skillStep?.badge, 'skill');
  assert.equal(skillStep?.text, 'mochi-capabilities: SKILL.md');

  const mcpStep = logEntryToLiveStep({ jobId: 1, level: 'tool', text: '[mcp] supabase_mcp.list_tables', time: 99 });
  assert.equal(mcpStep?.kind, 'mcp');
  assert.equal(mcpStep?.badge, 'mcp');
  assert.equal(mcpStep?.text, 'supabase_mcp.list_tables');

  const fileStep = logEntryToLiveStep({ jobId: 1, level: 'tool', text: 'view_file: src/a.ts', time: 100 });
  assert.equal(fileStep?.kind, 'file');
  assert.equal(fileStep?.status, 'run');

  const cmdStep = logEntryToLiveStep({ jobId: 1, level: 'tool', text: 'run_command: npm test', time: 101 });
  assert.equal(cmdStep?.kind, 'cmd');

  const errStep = logEntryToLiveStep({ jobId: 1, level: 'err', text: 'permission denied', time: 102 });
  assert.equal(errStep?.kind, 'err');
  assert.equal(errStep?.status, 'fail');

  const warnStep = logEntryToLiveStep({ jobId: 1, level: 'warn', text: 'snapshot skipped', time: 103 });
  assert.equal(warnStep?.status, 'warn');
});

test('[edge] [notfound] heartbeats, scope/diag noise, and empty entries return null', () => {
  assert.equal(isHeartbeatLog({ jobId: 1, level: 'info', text: 'waiting for agy (16s)', time: 1 }), true);
  assert.equal(logEntryToLiveStep({ jobId: 1, level: 'info', text: 'waiting for agy (16s)', time: 1 }), null);
  assert.equal(logEntryToLiveStep({ jobId: 1, level: 'scope', text: 'cwd C:/p', time: 1 }), null);
  assert.equal(logEntryToLiveStep({ jobId: 1, level: 'diag', text: 'debug noise', time: 1 }), null);
  assert.equal(logEntryToLiveStep({ jobId: 1, level: 'info', text: '   ', time: 1 }), null);
});

test('[edge] appendLiveStep marks prior active steps ok and caps visible steps', () => {
  let steps: LiveStep[] = [];
  let hidden = 0;
  for (let i = 0; i < MAX_LIVE_STEPS + 4; i++) {
    const res = appendLiveStep(steps, { kind: 'tool', badge: 'tool', text: `step ${i}`, status: 'run', time: i });
    steps = res.steps;
    hidden += res.hiddenCount;
  }
  assert.equal(steps.length, MAX_LIVE_STEPS);
  assert.equal(hidden, 4);
  assert.equal(steps[steps.length - 1].status, 'run');
  assert.ok(steps.slice(0, -1).every((s) => s.status === 'ok'));
});

test('[error] formatErrorLog includes error message, activity steps, and job logs', () => {
  const msg: ChatMessage = {
    role: 'assistant',
    content: 'agy failed: permission denied',
    provider: 'agy',
    model: 'gemini-4-hydrogen-low',
    effort: 'low',
    activity: {
      items: [
        { id: 's1', kind: 'command', name: 'run_command', detail: 'npm test', status: 'error', startedAt: 0, ms: 120 }
      ],
      truncated: 0,
      log: [{ level: 'err', text: 'denied run_command', time: 100 }],
      ms: 120,
      usage: null
    }
  };
  const out = formatErrorLog(msg);
  assert.match(out, /agy \/ gemini-4-hydrogen-low \/ low/);
  assert.match(out, /agy failed: permission denied/);
  assert.match(out, /\[error\] command run_command: npm test \(120ms\)/);
  assert.match(out, /\[err\] denied run_command/);
});

test('[perf] processing 5,000 log entries stays fast', () => {
  const t0 = performance.now();
  let steps: LiveStep[] = [];
  for (let i = 0; i < 5000; i++) {
    const s = logEntryToLiveStep({ jobId: 1, level: 'tool', text: `view_file: f${i}.ts`, time: i });
    if (s) steps = appendLiveStep(steps, s).steps;
  }
  assert.equal(steps.length, MAX_LIVE_STEPS);
  assert.ok(performance.now() - t0 < 500);
});
