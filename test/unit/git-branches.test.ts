import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listBranches, parseBranches, switchBranch } from '../../src/main/services/git-branches.service';

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  });

function makeRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-git-'));
  git(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'first');
  git(dir, 'branch', 'feature/x');
  return dir;
}

test('[happy] parses branch lines: current first, then newest', () => {
  const list = parseBranches(' |100|old\n*|200|main\n |300|new\nHEAD junk\n |5|HEAD\n');
  assert.deepEqual(
    list.map((b) => b.name),
    ['main', 'new', 'old']
  );
  assert.equal(list[0].current, true);
});

test('[happy] lists branches and switches to an existing one', async () => {
  const dir = makeRepo();
  try {
    const before = await listBranches(dir);
    assert.equal(before.isRepo, true);
    assert.equal(before.current, 'main');
    assert.deepEqual(before.branches.map((b) => b.name).sort(), ['feature/x', 'main']);
    assert.deepEqual(await switchBranch(dir, 'feature/x'), { ok: true, branch: 'feature/x' });
    assert.equal((await listBranches(dir)).current, 'feature/x');
    assert.deepEqual(await switchBranch(dir, 'feature/x'), { ok: true, branch: 'feature/x' }, 'already there is fine');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('[notfound] a folder that is not a repository, and a branch that does not exist', async () => {
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-nogit-'));
  const dir = makeRepo();
  try {
    assert.equal((await listBranches(plain)).isRepo, false);
    assert.deepEqual(await switchBranch(plain, 'main'), { ok: false, error: 'not a git repository' });
    assert.deepEqual(await switchBranch(dir, 'nope'), { ok: false, error: 'no such local branch' });
  } finally {
    fs.rmSync(plain, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('[error] git refuses a switch that would overwrite changes, and nothing is forced', async () => {
  const dir = makeRepo();
  try {
    git(dir, 'switch', '-q', 'feature/x');
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    git(dir, 'commit', '-q', '-am', 'on feature');
    git(dir, 'switch', '-q', 'main');
    fs.writeFileSync(path.join(dir, 'a.txt'), 'local edit\n');
    const res = await switchBranch(dir, 'feature/x');
    assert.equal(res.ok, false);
    assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'local edit\n', 'the edit is untouched');
    const now = await listBranches(dir);
    assert.equal(now.current, 'main');
    assert.equal(now.changed, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('[sec:A03] [sec:A05] names that look like options or are not text never reach git', async () => {
  const dir = makeRepo();
  try {
    for (const bad of ['--orphan=x', '-c', '--detach', 'main; calc', '../x', '', 'a'.repeat(500), 5, null, { a: 1 }]) {
      const res = await switchBranch(dir, bad);
      assert.equal(res.ok, false, String(bad));
    }
    assert.equal((await listBranches(dir)).current, 'main');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('[perf] listing a repository with many branches is quick', async () => {
  const dir = makeRepo();
  try {
    for (let i = 0; i < 60; i++) git(dir, 'branch', `b${i}`);
    const t0 = performance.now();
    const list = await listBranches(dir);
    assert.equal(list.branches.length, 62);
    assert.ok(performance.now() - t0 < 5000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
