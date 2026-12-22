import test from 'node:test';
import assert from 'node:assert/strict';
import { currentStep, shortBranch, stepList, type StepInput } from '../../src/renderer/logic/job-steps';

const base: StepInput = {
  openFiles: 2,
  requiredChecks: 0,
  gateOk: true,
  committed: false,
  pushed: false,
  hasRemote: true,
  hasPullRequestPage: false,
  prOpened: false
};
const at = (over: Partial<StepInput>): StepInput => ({ ...base, ...over });

test('[happy] the next step follows the work: checks, then commit, then push, then the pull request page', () => {
  assert.equal(currentStep(at({ requiredChecks: 2, gateOk: false })), 'checks');
  assert.equal(currentStep(at({ requiredChecks: 2, gateOk: true })), 'commit');
  assert.equal(currentStep(at({ committed: true })), 'push');
  assert.equal(currentStep(at({ committed: true, pushed: true, hasPullRequestPage: true })), 'pr');
  assert.equal(currentStep(at({ committed: true, pushed: true, hasPullRequestPage: true, prOpened: true })), 'done');
});

test('[edge] without required checks the checks step does not exist; without a remote there is no push or PR', () => {
  assert.deepEqual(
    stepList(base).map((s) => s.id),
    ['review', 'commit', 'push']
  );
  assert.deepEqual(
    stepList(at({ requiredChecks: 1, gateOk: false })).map((s) => s.id),
    ['review', 'checks', 'commit', 'push']
  );
  assert.deepEqual(
    stepList(at({ hasRemote: false })).map((s) => s.id),
    ['review', 'commit']
  );
  assert.equal(currentStep(at({ committed: true, hasRemote: false })), 'done');
  assert.equal(currentStep(at({ committed: true, hasRemote: null })), 'push', 'unknown remote: still offer the push');
  assert.deepEqual(
    stepList(at({ hasPullRequestPage: true })).map((s) => s.id),
    ['review', 'commit', 'push', 'pr']
  );
});

test('[happy] steps before the current one are done, the current one is marked, the rest are still to do', () => {
  const s = stepList(at({ requiredChecks: 1, gateOk: true }));
  assert.deepEqual(
    s.map((x) => [x.id, x.state]),
    [
      ['review', 'done'],
      ['checks', 'done'],
      ['commit', 'current'],
      ['push', 'todo']
    ]
  );
  const finished = stepList(at({ committed: true, hasRemote: false }));
  assert.equal(
    finished.every((x) => x.state === 'done'),
    true
  );
});

test('[edge] nothing left to commit means the review step, even when checks are required', () => {
  assert.equal(currentStep(at({ openFiles: 0, requiredChecks: 2, gateOk: false })), 'review');
  assert.equal(stepList(at({ openFiles: 0 }))[0].state, 'current');
});

test('[error] a failed or stale check keeps the job on the checks step', () => {
  assert.equal(currentStep(at({ requiredChecks: 1, gateOk: false, committed: false })), 'checks');
});

test('[happy] a long branch name keeps its start and its unique end; a short one is left alone', () => {
  assert.equal(shortBranch('mochi/job-1-x-2'), 'mochi/job-1-x-2');
  const short = shortBranch('mochi/job-12-fix-the-login-page-for-thai-users-mxxi17e9');
  assert.ok(short.length <= 34);
  assert.ok(short.startsWith('mochi/job-12-'));
  assert.ok(short.endsWith('mxxi17e9'));
  assert.ok(short.includes('…'));
  assert.equal(shortBranch(''), '');
});

test('[perf] working out the steps is fast enough to run on every render', () => {
  const t = performance.now();
  for (let i = 0; i < 20000; i++) stepList(at({ requiredChecks: i % 3, gateOk: i % 2 === 0 }));
  assert.ok(performance.now() - t < 500);
});
