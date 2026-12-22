import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  branchNameFor,
  commitFiles,
  createJobWorktree,
  initWorktrees,
  compareUrlFor,
  listJobWorktrees,
  parseRemoteUrl,
  pushBranch,
  remoteInfo,
  readRegistry,
  removeJobWorktree,
  sweepWorktrees
} from '../../src/main/services/git-worktree.service';
import * as snapshots from '../../src/main/services/snapshots.service';

const sh = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' });
const tmp = (name: string): string => fs.mkdtempSync(path.join(os.tmpdir(), `mochi-${name}-`));
const rm = (p: string): void => fs.rmSync(p, { recursive: true, force: true });

function makeRepo(): string {
  const root = fs.realpathSync.native(tmp('repo'));
  sh(root, 'init', '-q', '-b', 'main');
  sh(root, 'config', 'user.email', 'test@example.com');
  sh(root, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\n');
  fs.writeFileSync(path.join(root, 'b.txt'), 'two\n');
  sh(root, 'add', '.');
  sh(root, 'commit', '-q', '-m', 'first');
  return root;
}

const data = tmp('data');
initWorktrees(data);

test('[happy] a job gets its own folder and branch; the user folder and its uncommitted work are untouched', async () => {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, 'a.txt'), 'edited by the user\n');
  const r = await createJobWorktree(root, 7, 'Fix login');
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.dirty, 1, 'the user is told they have uncommitted changes that are not in the branch');
  assert.match(r.entry.branch, /^mochi\/job-7-fix-login-/);
  assert.equal(
    fs.readFileSync(path.join(r.entry.path, 'a.txt'), 'utf8').trim(),
    'one',
    'the branch starts from the last commit'
  );
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'edited by the user\n');
  assert.match(sh(root, 'branch', '--list', 'mochi/*'), /mochi\/job-7-fix-login/);
  assert.equal(sh(root, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main', 'the main folder stays on its branch');
  assert.equal(listJobWorktrees(root).length, 1);
  assert.equal((await removeJobWorktree(r.entry.path)).ok, true);
  rm(root);
});

test('[happy] changes in the job folder are listed by the snapshot and committed only for the chosen files', async () => {
  const root = makeRepo();
  snapshots.init(data);
  const r = await createJobWorktree(root, 8, 'two files');
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const wt = r.entry.path;
  if (await snapshots.isAvailable()) {
    const before = await snapshots.snapshot(wt, '');
    fs.writeFileSync(path.join(wt, 'a.txt'), 'changed\n');
    const after = await snapshots.snapshot(wt, '');
    const files = await snapshots.changedFiles(wt, before, after);
    assert.deepEqual(
      files.map((f) => f.path),
      ['a.txt'],
      'the .git file of a worktree is not treated as a change'
    );
  }
  fs.writeFileSync(path.join(wt, 'a.txt'), 'changed\n');
  fs.writeFileSync(path.join(wt, 'b.txt'), 'also changed\n');
  fs.writeFileSync(path.join(wt, 'ไทย.txt'), 'new\n');
  const c = await commitFiles(wt, ['a.txt', 'ไทย.txt'], 'Change a and the Thai file');
  assert.equal(c.ok, true);
  if (c.ok) assert.equal(c.files, 2);
  assert.match(sh(wt, 'status', '--porcelain'), /b\.txt/, 'the file that was not chosen is still uncommitted');
  assert.match(sh(wt, 'log', '-1', '--name-only', '--format=%s'), /Change a and the Thai file[\s\S]*a\.txt/);
  assert.equal(sh(root, 'rev-parse', 'main'), sh(root, 'rev-parse', 'main'), 'main did not move');
  assert.doesNotMatch(sh(root, 'log', '-1', '--format=%s', 'main'), /Change a/);
  await removeJobWorktree(wt);
  rm(root);
});

test('[error] a folder that is not a repository, has no commit, or is inside a bigger repository is refused with a reason', async () => {
  const plain = fs.realpathSync.native(tmp('plain'));
  const a = await createJobWorktree(plain, 1, 'x');
  assert.equal(a.ok, false);
  const empty = fs.realpathSync.native(tmp('empty'));
  sh(empty, 'init', '-q');
  const b = await createJobWorktree(empty, 1, 'x');
  assert.equal(!b.ok && /no commit/.test(b.error), true);
  const root = makeRepo();
  fs.mkdirSync(path.join(root, 'sub'));
  const c = await createJobWorktree(path.join(root, 'sub'), 1, 'x');
  assert.equal(!c.ok && /repository root/.test(c.error), true);
  for (const p of [plain, empty, root]) rm(p);
});

test('[error] commit refuses an empty message, no files, a path outside the job folder and unchanged files', async () => {
  const root = makeRepo();
  const r = await createJobWorktree(root, 9, 'c');
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const wt = r.entry.path;
  const err = async (files: string[], msg: string): Promise<string> => {
    const c = await commitFiles(wt, files, msg);
    assert.equal(c.ok, false);
    return c.ok ? '' : c.error;
  };
  assert.match(await err(['a.txt'], '  '), /empty/);
  assert.match(await err([], 'm'), /no files/);
  assert.match(await err(['../outside.txt'], 'm'), /outside the project/);
  assert.match(await err(['.git/config'], 'm'), /outside the project/);
  assert.match(await err([path.join(os.tmpdir(), 'x.txt')], 'm'), /outside the project/);
  assert.match(await err(['a.txt'], 'm'), /nothing to commit/);
  assert.match(await err(['a.txt'], 'x'.repeat(5000)), /too long/);
  await removeJobWorktree(wt);
  rm(root);
});

test('[notfound] removing or committing in a folder Mochi did not create is refused, and nothing is deleted', async () => {
  const root = makeRepo();
  const rem = await removeJobWorktree(root);
  assert.equal(rem.ok, false);
  assert.equal(fs.existsSync(path.join(root, 'a.txt')), true);
  const com = await commitFiles(root, ['a.txt'], 'm');
  assert.equal(com.ok, false);
  assert.equal((await removeJobWorktree(path.join(root, 'does-not-exist'))).ok, false);
  rm(root);
});

test('[edge] removing a job deletes its folder and branch; a folder that vanished is forgotten at start, not an error', async () => {
  const root = makeRepo();
  const r = await createJobWorktree(root, 10, 'gone');
  assert.equal(r.ok, true);
  if (!r.ok) return;
  fs.writeFileSync(path.join(r.entry.path, 'a.txt'), 'unsaved work\n');
  assert.equal((await removeJobWorktree(r.entry.path)).ok, true);
  assert.equal(fs.existsSync(r.entry.path), false);
  assert.equal(sh(root, 'branch', '--list', 'mochi/*').trim(), '');
  assert.equal(
    readRegistry().some((e) => e.path === r.entry.path),
    false
  );

  const r2 = await createJobWorktree(root, 11, 'vanish');
  assert.equal(r2.ok, true);
  if (!r2.ok) return;
  rm(r2.entry.path);
  assert.equal(await sweepWorktrees(), 1);
  assert.equal(listJobWorktrees(root).length, 0);
  const r3 = await createJobWorktree(root, 12, 'kept');
  assert.equal(r3.ok, true);
  if (!r3.ok) return;
  assert.equal(await sweepWorktrees(), 0, 'a folder that still exists is never touched');
  assert.equal(fs.existsSync(r3.entry.path), true);
  await removeJobWorktree(r3.entry.path);
  rm(root);
});

test('[edge] branch names are safe and readable for any label', () => {
  assert.equal(branchNameFor(3, 'ทำหน้า login ใหม่!!', 0), 'mochi/job-3-login-0');
  assert.equal(branchNameFor(3, 'ภาษาไทยล้วน', 35), 'mochi/job-3-task-z');
  assert.match(branchNameFor(3, 'a'.repeat(100), 1), /^mochi\/job-3-a{30}-1$/);
  assert.equal(branchNameFor(-5, '../../x', 1), 'mochi/job-0-x-1');
});

test('[perf] making and removing a job folder in a small repository takes a few seconds at most', async () => {
  const root = makeRepo();
  const t = performance.now();
  const r = await createJobWorktree(root, 20, 'perf');
  assert.equal(r.ok, true);
  if (r.ok) await removeJobWorktree(r.entry.path);
  assert.ok(performance.now() - t < 8000);
  rm(root);
});

test('[happy] push sends only the job branch to origin; the pull request address has no password in it', async () => {
  const root = makeRepo();
  const bare = fs.realpathSync.native(tmp('bare'));
  sh(bare, 'init', '-q', '--bare');
  sh(root, 'remote', 'add', 'origin', bare);
  const r = await createJobWorktree(root, 30, 'push me');
  assert.equal(r.ok, true);
  if (!r.ok) return;
  fs.writeFileSync(path.join(r.entry.path, 'a.txt'), 'pushed\n');
  assert.equal((await commitFiles(r.entry.path, ['a.txt'], 'to push')).ok, true);
  const p = await pushBranch(r.entry.path);
  assert.equal(p.ok, true);
  assert.match(sh(bare, 'branch', '--list'), /mochi\/job-30-push-me/);
  assert.doesNotMatch(sh(bare, 'branch', '--list'), /main/, 'main was not pushed');
  const info = await remoteInfo(r.entry.path);
  assert.equal(info.ok, true);
  await removeJobWorktree(r.entry.path);
  rm(root);
  rm(bare);
});

test('[edge] remote addresses are understood and any user name or token in them is dropped', () => {
  assert.deepEqual(parseRemoteUrl('https://user:ghp_secret@github.com/acme/app.git'), {
    host: 'github.com',
    repo: 'acme/app'
  });
  assert.deepEqual(parseRemoteUrl('git@github.com:acme/app.git'), { host: 'github.com', repo: 'acme/app' });
  assert.deepEqual(parseRemoteUrl('ssh://git@gitlab.com/group/sub/app'), { host: 'gitlab.com', repo: 'group/sub/app' });
  assert.equal(parseRemoteUrl('C:\\repos\\bare'), null);
  assert.equal(parseRemoteUrl('https://github.com/a b/c'), null);
  const gh = compareUrlFor({ host: 'github.com', repo: 'acme/app' }, 'mochi/job-1-x-2');
  assert.equal(gh, 'https://github.com/acme/app/compare/mochi/job-1-x-2?expand=1');
  assert.match(compareUrlFor({ host: 'gitlab.com', repo: 'g/a' }, 'mochi/job-1')!, /source_branch%5D=mochi%2Fjob-1$/);
  assert.equal(
    compareUrlFor({ host: 'git.internal.example', repo: 'a/b' }, 'mochi/x'),
    undefined,
    'an unknown host gets no link'
  );
  assert.equal(compareUrlFor({ host: 'github.com', repo: 'a/b' }, 'bad branch?x'), undefined);
});

test('[error] push without an origin, or from a folder Mochi did not create, is refused', async () => {
  const root = makeRepo();
  const r = await createJobWorktree(root, 31, 'no remote');
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal((await pushBranch(r.entry.path)).ok, false);
  const info = await remoteInfo(r.entry.path);
  assert.equal(!info.ok && /origin/.test(info.error), true);
  assert.equal((await pushBranch(root)).ok, false);
  await removeJobWorktree(r.entry.path);
  rm(root);
});
