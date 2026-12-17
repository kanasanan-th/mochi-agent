import test from 'node:test';
import assert from 'node:assert/strict';
import { parseClaudeStream } from '../../src/main/services/chat/stream-parser.service';
import { sanitizeActivity, sanitizeUsage } from '../../src/main/validation/activity';
import { startOfDay, sumActivityRows } from '../../src/main/services/usage.service';
import {
  contextLevel,
  contextShare,
  formatCost,
  formatTokens,
  summarizeReplies
} from '../../src/renderer/logic/usage-format';

const line = (o: unknown): string => `${JSON.stringify(o)}\n`;
const stream = [
  line({ type: 'system', subtype: 'init' }),
  line({
    type: 'assistant',
    message: {
      content: [],
      usage: { input_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 90 }
    }
  }),
  line({
    type: 'assistant',
    message: {
      content: [],
      usage: { input_tokens: 20, cache_read_input_tokens: 5000, cache_creation_input_tokens: 80 }
    }
  }),
  line({
    type: 'result',
    subtype: 'success',
    result: 'done',
    duration_ms: 1200,
    total_cost_usd: 0.0421,
    usage: { input_tokens: 30, output_tokens: 250, cache_read_input_tokens: 6000, cache_creation_input_tokens: 170 },
    modelUsage: {
      'claude-sonnet': { inputTokens: 30, outputTokens: 250, contextWindow: 1_000_000 },
      'claude-haiku': { inputTokens: 5, outputTokens: 5, contextWindow: 200_000 }
    }
  })
].join('');

test('[happy] the result event gives tokens, cost and the window of the model that did the most', () => {
  const u = parseClaudeStream(stream).usage;
  assert.ok(u);
  assert.equal(u.outputTokens, 250);
  assert.equal(u.cacheReadTokens, 6000);
  assert.equal(u.contextWindow, 1_000_000);
  assert.equal(u.costUsd, 0.0421);
});

test('[happy] the context is the LAST call (what the window held now), not the sum of every call in the job', () => {
  const u = parseClaudeStream(stream).usage;
  assert.equal(u?.contextTokens, 20 + 5000 + 80);
});

test('[notfound] a stream without usage gives none, and the reply still comes through', () => {
  const out = parseClaudeStream(line({ type: 'result', subtype: 'success', result: 'hi' }));
  assert.equal(out.usage, null);
  assert.equal(out.text, 'hi');
});

test('[error] odd values are dropped: negative, huge, text, missing window', () => {
  const u = sanitizeUsage({
    inputTokens: -5,
    outputTokens: 'lots',
    cacheReadTokens: 1e12,
    cacheWriteTokens: 7,
    contextTokens: 500,
    contextWindow: -1,
    costUsd: -3
  });
  assert.deepEqual(u, {
    contextTokens: 500,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 7,
    contextWindow: null,
    costUsd: null
  });
  assert.equal(sanitizeUsage(null), null);
  assert.equal(sanitizeUsage({ inputTokens: 0 }), null);
  assert.equal(sanitizeUsage('x'), null);
});

test('[edge] usage alone keeps an activity alive, and survives a round trip', () => {
  const a = sanitizeActivity({ items: [], log: [], usage: { contextTokens: 10, outputTokens: 2, costUsd: 0.5 } });
  assert.equal(a?.usage?.costUsd, 0.5, 'a fractional cost is not rounded to whole dollars');
  assert.equal(sanitizeActivity({ items: [], log: [] }), null);
});

test('[happy] day totals add up replies, skip broken rows and rows without usage', () => {
  const good = (o: number) =>
    JSON.stringify({
      items: [],
      log: [],
      usage: { contextTokens: 100, inputTokens: 100, outputTokens: o, costUsd: 0.1 }
    });
  const t = sumActivityRows([good(10), good(20), '{not json', JSON.stringify({ items: [], log: [] }), 'null', '"x"']);
  assert.equal(t.replies, 2);
  assert.equal(t.outputTokens, 30);
  assert.equal(t.inputTokens, 200);
  assert.ok(Math.abs(t.costUsd - 0.2) < 1e-9);
});

test('[edge] a day starts at local midnight', () => {
  const noon = new Date(2026, 4, 3, 12, 30).getTime();
  const start = new Date(startOfDay(noon));
  assert.deepEqual([start.getDate(), start.getHours(), start.getMinutes()], [3, 0, 0]);
});

test('[happy] token and cost labels', () => {
  assert.deepEqual([0, 950, 1000, 12_340, 123_900, 1_000_000, 1_250_000].map(formatTokens), [
    '0',
    '950',
    '1K',
    '12.3K',
    '123.9K',
    '1M',
    '1.3M'
  ]);
  assert.equal(formatTokens(Number.NaN), '0');
  assert.deepEqual([0, 0.004, 0.042, 12.34].map(formatCost), ['', '<$0.01', '$0.04', '$12.3']);
});

test('[happy] context share: percentage with a window, tokens only without, nothing without usage', () => {
  const base = {
    contextTokens: 123_900,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: null
  };
  assert.deepEqual(contextShare({ ...base, contextWindow: 1_000_000 }), {
    used: 123_900,
    window: 1_000_000,
    pct: 12.4
  });
  assert.equal(contextShare({ ...base, contextWindow: null })?.pct, null);
  assert.equal(contextShare({ ...base, contextWindow: 100_000 })?.pct, 100, 'never above 100');
  assert.equal(contextShare(null), null);
  assert.deepEqual([null, 10, 60, 84.9, 85].map(contextLevel), ['ok', 'ok', 'warn', 'warn', 'high']);
});

test('[happy] a chat sums its replies and takes the latest one as the context now', () => {
  const u = (ctx: number, out: number) => ({
    contextTokens: ctx,
    inputTokens: ctx,
    outputTokens: out,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    contextWindow: 1000,
    costUsd: 0.5
  });
  const s = summarizeReplies([
    { activity: { usage: u(100, 5) } },
    { activity: null },
    {},
    { activity: { usage: u(300, 7) } }
  ]);
  assert.equal(s.last?.contextTokens, 300);
  assert.equal(s.totals.replies, 2);
  assert.equal(s.totals.outputTokens, 12);
  assert.equal(s.totals.costUsd, 1);
  assert.equal(summarizeReplies([]).last, null);
});

test('[perf] reading a long stream with usage stays fast', () => {
  const big = line({ type: 'system' }) + stream.repeat(1) + line({ type: 'x', pad: 'y'.repeat(100_000) });
  const t0 = performance.now();
  for (let i = 0; i < 50; i++) parseClaudeStream(big);
  assert.ok(performance.now() - t0 < 1500);
});
