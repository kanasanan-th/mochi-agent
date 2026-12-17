import test from 'node:test';
import assert from 'node:assert/strict';
import { activitySummary, formatDuration, hasActivity } from '../../src/renderer/components/activity';
import type { Activity, ChatMessage } from '../../src/shared/types/slime-api';

const act = (over: Partial<Activity> = {}): Activity => ({ items: [], truncated: 0, log: [], ms: null, ...over });
const item = {
  id: 'a',
  kind: 'command' as const,
  name: 'Bash',
  detail: 'ls',
  status: 'ok' as const,
  startedAt: 1,
  ms: 5
};

test('[happy] durations read naturally from milliseconds to minutes', () => {
  assert.equal(formatDuration(0), '1ms');
  assert.equal(formatDuration(420), '420ms');
  assert.equal(formatDuration(1500), '1.5s');
  assert.equal(formatDuration(38000), '38s');
  assert.equal(formatDuration(125000), '2m 5s');
});

test('[happy] the closed button says how many steps and how long', () => {
  assert.equal(activitySummary(act({ items: [item, item], ms: 38000 })), 'Activity · 2 ขั้น · 38s');
  assert.equal(activitySummary(act({ items: [item], truncated: 4 })), 'Activity · 5 ขั้น');
  assert.equal(
    activitySummary(act({ log: [{ level: 'info', text: 'x', time: 1 }], ms: 900 })),
    'Activity · log · 900ms'
  );
});

test('[edge] bad durations give nothing instead of NaN', () => {
  for (const v of [null, -5, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(formatDuration(v), '');
});

test('[edge] only a reply with tool calls or a log gets an Activity button', () => {
  const base: ChatMessage = { role: 'assistant', content: 'hi' };
  assert.equal(hasActivity(base), false);
  assert.equal(hasActivity({ ...base, activity: null }), false);
  assert.equal(hasActivity({ ...base, activity: act() }), false);
  assert.equal(hasActivity({ ...base, activity: act({ items: [item] }) }), true);
  assert.equal(hasActivity({ ...base, activity: act({ log: [{ level: 'info', text: 'x', time: 1 }] }) }), true);
});

test('[perf] formatting thousands of durations is instant', () => {
  const t0 = performance.now();
  for (let i = 0; i < 20_000; i++) formatDuration(i * 37);
  assert.ok(performance.now() - t0 < 500);
});
