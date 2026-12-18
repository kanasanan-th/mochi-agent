import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgentFailurePrompt,
  formatPwDuration,
  formatTimecode,
  summarizeRunCounts
} from '../../src/renderer/logic/playwright';
import type { PwRunResult } from '../../src/shared/types/playwright';

function makeResult(overrides: Partial<PwRunResult> = {}): PwRunResult {
  return {
    ok: false,
    runId: 'run_1',
    status: 'failed',
    profileId: 'staging-admin',
    targetLabel: 'test/e2e/checkout.spec.ts',
    mode: 'headless',
    videoMode: 'on',
    startedAt: 1000,
    endedAt: 5800,
    durationMs: 4800,
    passed: 2,
    failed: 1,
    skipped: 0,
    cases: [
      {
        title: 'loads dashboard',
        file: 'test/e2e/checkout.spec.ts',
        status: 'passed',
        durationMs: 1100,
        error: null,
        videoId: null,
        steps: []
      },
      {
        title: 'shows receipt',
        file: 'test/e2e/checkout.spec.ts',
        status: 'failed',
        durationMs: 2300,
        error: 'Expected receipt-id visible',
        videoId: 'vid_1',
        steps: []
      }
    ],
    videos: [],
    traceAvailable: false,
    output: '',
    ...overrides
  };
}

test('[happy] formatPwDuration, formatTimecode, and summarizeRunCounts format values cleanly', () => {
  assert.equal(formatPwDuration(450), '450ms');
  assert.equal(formatPwDuration(4800), '4.8s');
  assert.equal(formatTimecode(64_200), '01:04.2');
  assert.equal(summarizeRunCounts(makeResult()), '2 passed · 1 failed (4.8s)');
});

test('[edge] formatPwDuration and summarizeRunCounts handle zero, negative, and null inputs', () => {
  assert.equal(formatPwDuration(0), '0.0s');
  assert.equal(formatPwDuration(-50), '0.0s');
  assert.equal(formatTimecode(-1000), '00:00.0');
  assert.equal(summarizeRunCounts(null), 'No runs yet');
});

test('[happy] buildAgentFailurePrompt includes failed test cases and falls back to run error', () => {
  const prompt = buildAgentFailurePrompt(makeResult());
  assert.ok(prompt.includes('shows receipt'));
  assert.ok(prompt.includes('Expected receipt-id visible'));

  const fallback = buildAgentFailurePrompt(makeResult({ cases: [], error: 'Browser not found' }));
  assert.ok(fallback.includes('Browser not found'));
});
