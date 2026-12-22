import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  evaluateGate,
  forgetRuns,
  lastRunOf,
  runChecks,
  treeFingerprint
} from '../../src/main/services/job-checks.service';
import { beginOp, endOp } from '../../src/main/services/worktree-ops.service';
import type { SetupDeps } from '../../src/main/services/worktree-setup.service';
import type { WorktreeEntry } from '../../src/main/services/git-worktree.service';
import type { BoundedResult } from '../../src/main/libs/run-bounded';
import { resolveBinary } from '../../src/main/libs/process';

const sh = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' });
const rm = (p: string): void => fs.rmSync(p, { recursive: true, force: true });
const done = (over: Partial<BoundedResult> = {}): BoundedResult => ({
  code: 0,
  tail: 'ok',
  timedOut: false,
  cancelled: false,
  ms: 3,
  ...over
});

function makeProject(scripts: Record<string, string> = { lint: 'eslint .', test: 'node --test' }): {
  dir: string;
  entry: WorktreeEntry;
} {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-checks-')));
  sh(dir, 'init', '-q', '-b', 'main');
  sh(dir, 'config', 'user.email', 't@example.com');
  sh(dir, 'config', 'user.name', 'T');
  fs.writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify({ scripts })}\n`);
  fs.writeFileSync(path.join(dir, 'package-lock.json'), '{}\n');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  sh(dir, 'add', '.');
  sh(dir, 'commit', '-q', '-m', 'base');
  return {
    dir,
    entry: {
      root: dir,
      path: dir,
      branch: 'mochi/job-1-x-1',
      base: sh(dir, 'rev-parse', 'HEAD').trim(),
      createdAt: Date.now()
    }
  };
}

const deps = (calls: string[], pick: (args: string[]) => BoundedResult = () => done()): SetupDeps => ({
  resolve: async (name) => ({ name, path: name, command: name, shell: false }),
  run: async (_b, args) => (calls.push(args.join(' ')), pick(args))
});

test('[happy] required scripts pass, the result is kept, and the gate opens for exactly those files', async () => {
  const { dir, entry } = makeProject();
  const calls: string[] = [];
  const out = await runChecks(entry, ['lint', 'test'], {}, deps(calls));
  assert.equal(out.ok, true);
  assert.deepEqual(calls, ['run lint', 'run test']);
  assert.deepEqual(out.ok && out.run.results.map((r) => r.status), ['pass', 'pass']);
  assert.equal(lastRunOf(dir)?.reviewed, false);
  assert.deepEqual(await evaluateGate(dir, ['lint', 'test']), { ok: true });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
  const stale = await evaluateGate(dir, ['lint', 'test']);
  assert.equal(!stale.ok && /Run the checks again/.test(stale.reason), true, 'a file changed after the checks');
  assert.equal((await runChecks(entry, ['lint', 'test'], {}, deps([]))).ok, true);
  assert.deepEqual(await evaluateGate(dir, ['lint', 'test']), { ok: true });
  forgetRuns(dir);
  rm(dir);
});

test('[error] the first check that fails stops the run, and the gate stays closed with a reason', async () => {
  const { dir, entry } = makeProject();
  const calls: string[] = [];
  const out = await runChecks(
    entry,
    ['lint', 'test'],
    {},
    deps(calls, (a) => (a[1] === 'lint' ? done({ code: 1, tail: '3 problems' }) : done()))
  );
  assert.deepEqual(calls, ['run lint'], 'test did not run');
  assert.deepEqual(out.ok && out.run.results.map((r) => [r.status, r.tail]), [
    ['fail', '3 problems'],
    ['notrun', '']
  ]);
  const g = await evaluateGate(dir, ['lint', 'test']);
  assert.equal(!g.ok && /"lint" has not passed \(fail\)/.test(g.reason), true);
  const t = await runChecks(
    entry,
    ['lint'],
    {},
    deps([], () => done({ timedOut: true, code: null }))
  );
  assert.equal(t.ok && t.run.results[0].status, 'timeout');
  const c = await runChecks(
    entry,
    ['lint'],
    {},
    deps([], () => done({ cancelled: true, code: null }))
  );
  assert.equal(c.ok && c.run.results[0].status, 'cancelled');
  rm(dir);
});

test('[notfound] a required script that package.json does not have is "missing", never "passed"', async () => {
  const { dir, entry } = makeProject({ lint: 'eslint .' });
  const calls: string[] = [];
  const out = await runChecks(entry, ['lint', 'typecheck'], {}, deps(calls));
  assert.deepEqual(out.ok && out.run.results.map((r) => r.status), ['pass', 'missing']);
  const g = await evaluateGate(dir, ['lint', 'typecheck']);
  assert.equal(!g.ok && /typecheck/.test(g.reason), true);
  assert.equal(
    ((await evaluateGate(dir, ['unknown'])) as { ok: boolean }).ok,
    false,
    'a script never run is not passed'
  );
  rm(dir);
});

test('[error] a script the job edited is not trusted: nothing runs until the person has reviewed it', async () => {
  const { dir, entry } = makeProject();
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    `${JSON.stringify({ scripts: { lint: 'true', test: 'node --test' } })}\n`
  );
  const calls: string[] = [];
  const out = await runChecks(entry, ['lint', 'test'], {}, deps(calls));
  assert.equal(calls.length, 0, 'the edited script was not run');
  assert.deepEqual(out.ok && out.run.results.map((r) => r.status), ['tampered', 'notrun']);
  assert.deepEqual(out.ok && out.run.changedScripts, ['lint']);
  assert.equal((await evaluateGate(dir, ['lint'])).ok, false);
  const reviewed = await runChecks(entry, ['lint', 'test'], { acceptChanged: true }, deps(calls));
  assert.equal(reviewed.ok && reviewed.run.reviewed, true);
  assert.equal((await evaluateGate(dir, ['lint', 'test'])).ok, true);
  rm(dir);
});

test('[edge] no required checks means the gate is open; no run yet means closed; a busy folder and a missing manager are refused', async () => {
  const { dir, entry } = makeProject();
  assert.deepEqual(await evaluateGate(dir, []), { ok: true });
  forgetRuns(dir);
  const none = await evaluateGate(dir, ['lint']);
  assert.equal(!none.ok && /Run them first/.test(none.reason), true);
  assert.equal((await runChecks(entry, [], {}, deps([]))).ok, false);
  assert.equal(beginOp(dir), true);
  const busy = await runChecks(entry, ['lint'], {}, deps([]));
  assert.equal(!busy.ok && /already running/.test(busy.error), true);
  endOp(dir);
  const missing = await runChecks(entry, ['lint'], {}, { resolve: async () => null });
  assert.equal(!missing.ok && /not found/.test(missing.error), true);
  fs.rmSync(path.join(dir, 'package-lock.json'));
  assert.equal((await runChecks(entry, ['lint'], {}, deps([]))).ok, false);
  rm(dir);
});

test('[happy] the fingerprint changes for an edit, a new file, a staged file and a new commit, and not for nothing', async () => {
  const { dir } = makeProject();
  const f0 = await treeFingerprint(dir);
  assert.equal(await treeFingerprint(dir), f0);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'edited\n');
  const f1 = await treeFingerprint(dir);
  assert.notEqual(f1, f0);
  fs.writeFileSync(path.join(dir, 'new.txt'), 'x');
  const f2 = await treeFingerprint(dir);
  assert.notEqual(f2, f1);
  sh(dir, 'add', 'new.txt');
  assert.equal(await treeFingerprint(dir), f2, 'staging an unchanged file does not change its content');
  /* What is in the index does not matter: a commit stages the files again from the folder. */
  fs.writeFileSync(path.join(dir, 'new.txt'), 'y');
  sh(dir, 'add', 'new.txt');
  fs.writeFileSync(path.join(dir, 'new.txt'), 'x');
  assert.equal(await treeFingerprint(dir), f2);
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', 'more');
  assert.notEqual(await treeFingerprint(dir), f2);
  rm(dir);
});

test('[happy] a real npm run of a project script is run in the job folder', async (t) => {
  if (!(await resolveBinary('npm'))) return t.skip('npm is not installed');
  const { dir, entry } = makeProject({
    ok: 'node -e "process.exit(0)"',
    bad: 'node -e "console.log(\'nope\');process.exit(2)"'
  });
  const good = await runChecks(entry, ['ok'], {}, { timeoutMs: 120_000 });
  assert.equal(good.ok && good.run.results[0].status, 'pass');
  const bad = await runChecks(entry, ['bad'], {}, { timeoutMs: 120_000 });
  assert.equal(bad.ok && bad.run.results[0].status, 'fail');
  assert.match(bad.ok ? bad.run.results[0].tail : '', /nope/);
  rm(dir);
});

test('[perf] the fingerprint of a folder with 500 new files is fast', async () => {
  const { dir } = makeProject();
  for (let i = 0; i < 500; i++) fs.writeFileSync(path.join(dir, `f${i}.txt`), `file ${i}`);
  const t = performance.now();
  await treeFingerprint(dir);
  assert.ok(performance.now() - t < 5000);
  rm(dir);
});
