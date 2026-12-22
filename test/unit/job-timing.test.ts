import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTimings, markTiming, takeTimings } from '../../src/main/libs/job-timing';
import { runProcess } from '../../src/main/libs/process';
import { getJobsSnapshot, jobsList } from '../../src/main/services/chat/jobs.service';
import type { Job } from '../../src/main/types/chat.types';

test('[happy] formatTimings lists each step that was stamped, in order, with a total', () => {
  const line = formatTimings({
    start: 1000,
    snapshotBefore: 1700,
    promptReady: 1712,
    spawn: 1862,
    firstOutput: 6062,
    close: 18162,
    cliDone: 18200,
    changes: 18900,
    end: 18950
  });
  assert.equal(
    line,
    'timing · snapshot before 700ms · prepare prompt 12ms · find and start CLI 150ms · CLI startup (to first output) 4.2s · CLI run 12.1s · snapshot after 700ms · total 17.9s'
  );
});

test('[edge] steps that never happened are left out, and nothing is written when the job has no start', () => {
  assert.equal(formatTimings({}), '');
  assert.equal(formatTimings({ start: 5 }), '');
  assert.equal(formatTimings({ start: 0, end: 450 }), 'timing · total 450ms');
  assert.equal(
    formatTimings({ start: 100, promptReady: 90, end: 200 }),
    'timing · total 100ms',
    'a step that ends before it starts is dropped'
  );
});

test('[happy] a step is stamped only the first time, and taking the stamps forgets them', () => {
  markTiming(9001, 'start', 10);
  markTiming(9001, 'start', 99);
  markTiming(9001, 'end', 30);
  assert.deepEqual(takeTimings(9001), { start: 10, end: 30 });
  assert.deepEqual(takeTimings(9001), {}, 'taken once');
});

test('[perf] stamping many jobs never grows the table without bound', () => {
  for (let i = 0; i < 500; i++) markTiming(100_000 + i, 'start', i);
  assert.deepEqual(takeTimings(100_000), {}, 'the oldest were dropped');
  assert.deepEqual(takeTimings(100_499), { start: 499 });
  for (let i = 100_001; i < 100_499; i++) takeTimings(i);
});

test('[happy] runProcess stamps the start of the process, its first output and its end', async () => {
  const jobId = 9002;
  const bin = { name: 'node', path: process.execPath, command: process.execPath, shell: false };
  await runProcess({
    bin,
    args: ['-e', "setTimeout(() => console.log('hi'), 30)"],
    stdinText: '',
    cwd: process.cwd(),
    jobId,
    onLog: () => {}
  });
  const t = takeTimings(jobId);
  assert.ok(t.spawn !== undefined && t.firstOutput !== undefined && t.close !== undefined, JSON.stringify(t));
  assert.ok(t.spawn <= t.firstOutput && t.firstOutput <= t.close);
});

const makeJob = (id: number, tools: Job['tools']): Job => ({
  id,
  title: `job ${id}`,
  provider: 'claude',
  model: 'm',
  effort: 'medium',
  projectPath: null,
  scope: '',
  mode: 'edit',
  sessionId: null,
  filesChanged: 0,
  status: 'running',
  startedAt: 0,
  endedAt: null,
  pid: null,
  lastLog: '',
  tools
});

test('[edge] job snapshots carry the newest tool calls only for the newest jobs, with short outputs', () => {
  const saved = jobsList.splice(0, jobsList.length);
  try {
    const many = Array.from({ length: 50 }, (_, i) => ({
      id: `t${i}`,
      kind: 'file' as const,
      name: 'Read',
      detail: `f${i}`,
      output: 'x'.repeat(400),
      status: 'ok' as const,
      startedAt: i,
      ms: 5
    }));
    for (let id = 1; id <= 8; id++) jobsList.push(makeJob(id, many));
    const snap = getJobsSnapshot();
    assert.equal(snap[0].tools?.length, 30, 'only the last 30 calls');
    assert.equal(snap[0].tools?.[29].id, 't49');
    assert.equal(snap[0].tools?.[0].output?.length, 200, 'outputs are cut to 200 characters');
    assert.equal(snap[5].tools?.length, 30);
    assert.deepEqual(snap[6].tools, [], 'older jobs do not carry their tools');
  } finally {
    jobsList.splice(0, jobsList.length, ...saved);
  }
});
