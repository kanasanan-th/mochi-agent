import test from 'node:test';
import assert from 'node:assert/strict';
import { formatToolMs, reportsTools, summarizeToolKinds, toolStatusMark } from '../../src/renderer/logic/job-tools';
import type { ActivityItem } from '../../src/shared/types/activity';

const call = (kind: ActivityItem['kind']): ActivityItem => ({
  id: kind,
  kind,
  name: kind,
  detail: '',
  status: 'ok',
  startedAt: 0,
  ms: 1
});

test('[happy] durations, status marks and kind counts read well', () => {
  assert.equal(formatToolMs(42), '42ms');
  assert.equal(formatToolMs(1234), '1.2s');
  assert.equal(toolStatusMark('ok'), '✓');
  assert.equal(toolStatusMark('error'), '✕');
  assert.equal(toolStatusMark('pending'), '…');
  assert.equal(
    summarizeToolKinds([call('file'), call('mcp'), call('file'), call('command')]),
    '2 file · 1 command · 1 mcp'
  );
});

test('[edge] missing or odd values give empty text instead of throwing', () => {
  assert.equal(formatToolMs(null), '');
  assert.equal(formatToolMs(undefined), '');
  assert.equal(formatToolMs(Number.NaN), '');
  assert.equal(summarizeToolKinds(null), '');
  assert.equal(summarizeToolKinds([]), '');
});

test('[notfound] only claude, codex and agy report tool calls', () => {
  for (const p of ['claude', 'codex', 'agy']) assert.equal(reportsTools(p), true);
  for (const p of ['gemini', 'opencode', 'ollama', 'demo', 'nope']) assert.equal(reportsTools(p), false);
});
