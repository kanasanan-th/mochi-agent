import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContextBreakdown } from '../../src/renderer/logic/context-breakdown';
import type { ChatMessage } from '../../src/shared/types/slime-api';

function makeMsg(role: 'user' | 'assistant', content: string, activity?: ChatMessage['activity']): ChatMessage {
  return { role, content, activity };
}

test('[happy] breaks down reported context window across messages, tools, mcp, skills, files and system', () => {
  const messages: ChatMessage[] = [
    makeMsg('user', 'Check geometry.ts and run tests'),
    makeMsg('assistant', 'Checked all files and ran tests successfully.', {
      items: [
        { id: '1', kind: 'file', name: 'Read', detail: 'geometry.ts', status: 'ok', startedAt: 1, ms: 12 },
        { id: '2', kind: 'tool', name: 'Bash', detail: 'npm test', status: 'ok', startedAt: 2, ms: 900 },
        { id: '3', kind: 'mcp', name: 'docs.search', detail: 'electron bounds', status: 'ok', startedAt: 3, ms: 200 },
        { id: '4', kind: 'skill', name: 'test-matrix', detail: 'verify', status: 'ok', startedAt: 4, ms: 50 }
      ],
      truncated: 0,
      log: [],
      ms: 1200,
      usage: {
        contextTokens: 20_000,
        inputTokens: 18_000,
        outputTokens: 2_000,
        cacheReadTokens: 8_000,
        cacheWriteTokens: 0,
        contextWindow: 200_000,
        costUsd: 0.04
      }
    })
  ];

  const out = buildContextBreakdown({
    messages,
    enabledMcpCount: 2,
    skillsCount: 3,
    memoriesCount: 2
  });

  assert.equal(out.reported, true);
  assert.equal(out.used, 20_000);
  assert.equal(out.window, 200_000);
  assert.equal(out.pct, 10);
  assert.equal(out.free, 180_000);
  assert.equal(out.costUsd, 0.04);

  const byKey = Object.fromEntries(out.buckets.map((b) => [b.key, b]));
  assert.ok(byKey.messages.tokens > 0);
  assert.ok(byKey.tools.tokens > 0);
  assert.ok(byKey.mcp.tokens > 0);
  assert.ok(byKey.skills.tokens > 0);
  assert.ok(byKey.files.tokens > 0);
  assert.ok(byKey.system.tokens > 0);
  const sum = out.buckets.reduce((acc, b) => acc + b.tokens, 0);
  assert.equal(sum, 20_000);
});

test('[edge] falls back to estimated totals when CLI reports no token counts, and scales down if estimates exceed reported', () => {
  const estOnly = buildContextBreakdown({
    messages: [makeMsg('user', 'hello world')],
    attached: [{ path: 'C:/tmp/pic.png', name: 'pic.png', size: 5000, thumb: 'data:image/png;base64,AA' }]
  });
  assert.equal(estOnly.reported, false);
  assert.equal(estOnly.window, null);
  assert.ok(estOnly.used > 1200);

  const tinyWindow = buildContextBreakdown({
    messages: [
      makeMsg('assistant', 'x'.repeat(2000), {
        items: [],
        truncated: 0,
        log: [],
        ms: 100,
        usage: {
          contextTokens: 100,
          inputTokens: 80,
          outputTokens: 20,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          contextWindow: 1000,
          costUsd: null
        }
      })
    ]
  });
  const sum = tinyWindow.buckets.reduce((acc, b) => acc + b.tokens, 0);
  assert.equal(sum, 100);
  assert.ok(tinyWindow.buckets.every((b) => b.tokens >= 0));
});

test('[error] handles nullish input and malformed arrays safely', () => {
  const out = buildContextBreakdown(null);
  assert.equal(out.used, 0);
  assert.equal(out.reported, false);
  assert.equal(out.buckets.length, 6);

  const bad = buildContextBreakdown({
    messages: [null, undefined] as unknown as ChatMessage[],
    enabledMcpCount: -4,
    skillsCount: Number.NaN
  });
  assert.equal(bad.used, 0);
});

test('[notfound] returns zero tokens for unused categories in an empty chat', () => {
  const out = buildContextBreakdown({ messages: [] });
  assert.equal(out.used, 0);
  assert.ok(out.buckets.every((b) => b.tokens === 0 && b.pct === 0));
});

test('[perf] calculates breakdown for 500 messages with activity items within budget', () => {
  const messages: ChatMessage[] = [];
  for (let i = 0; i < 500; i++) {
    messages.push(
      makeMsg(i % 2 === 0 ? 'user' : 'assistant', `Message body ${i} with some code context`, {
        items: [
          { id: String(i), kind: 'tool', name: 'Read', detail: `file-${i}.ts`, status: 'ok', startedAt: i, ms: 5 }
        ],
        truncated: 0,
        log: [],
        ms: 10
      })
    );
  }
  const t0 = performance.now();
  const out = buildContextBreakdown({ messages, enabledMcpCount: 3, skillsCount: 5 });
  const elapsed = performance.now() - t0;
  assert.ok(out.used > 0);
  assert.ok(elapsed < 50, `expected < 50ms, got ${elapsed.toFixed(1)}ms`);
});
