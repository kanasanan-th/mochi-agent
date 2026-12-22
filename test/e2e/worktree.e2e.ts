import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { launchMochi, type Launched } from './helpers/app';
import { send } from './helpers/api';

let mochi: Launched;
const projects: string[] = [];
const sh = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' });

function makeProject(policy?: string, withPackage = false): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-e2e-wt-')));
  projects.push(dir);
  sh(dir, 'init', '-q', '-b', 'main');
  sh(dir, 'config', 'user.email', 'e2e@example.com');
  sh(dir, 'config', 'user.name', 'E2E');
  fs.writeFileSync(path.join(dir, 'readme.txt'), 'start\n');
  if (withPackage) {
    const pkg = {
      name: 'e2e-app',
      version: '1.0.0',
      scripts: { lint: 'node -e "process.exit(0)"', test: 'node -e "process.exit(1)"' }
    };
    fs.writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify(pkg)}\n`);
    const lock = {
      name: 'e2e-app',
      version: '1.0.0',
      lockfileVersion: 3,
      requires: true,
      packages: { '': { name: 'e2e-app', version: '1.0.0' } }
    };
    fs.writeFileSync(path.join(dir, 'package-lock.json'), `${JSON.stringify(lock)}\n`);
  }
  if (policy !== undefined) {
    fs.mkdirSync(path.join(dir, '.mochi'));
    fs.writeFileSync(path.join(dir, '.mochi', 'policy.json'), policy);
  }
  sh(dir, 'add', '.');
  sh(dir, 'commit', '-q', '-m', 'first');
  return dir;
}

test.before(async () => {
  mochi = await launchMochi();
});
test.after(async () => {
  await mochi?.close();
  for (const p of projects) fs.rmSync(p, { recursive: true, force: true });
});

test('[happy] an Edit job in its own branch leaves the project folder alone, and the change can be committed', async () => {
  const { page } = mochi;
  const project = makeProject();
  const res = await send(page, 'edit-test please', { projectPath: project, useWorktree: true });
  assert.equal(res.error, undefined);
  const tree = res.assistantMsg?.changes?.worktree;
  assert.ok(tree, 'the change set names the job branch');
  assert.match(tree.branch, /^mochi\/job-/);
  assert.equal(fs.existsSync(path.join(project, 'e2e-note.txt')), false, 'the project folder is untouched');
  assert.equal(fs.existsSync(path.join(tree.path, 'e2e-note.txt')), true, 'the file is in the job folder');
  assert.deepEqual(
    res.assistantMsg?.changes?.files.map((f) => f.path),
    ['e2e-note.txt']
  );

  const commit = await page.evaluate(
    (p) => window.slimeAPI.commitJobFiles({ path: p, files: ['e2e-note.txt'], message: 'Add the note' }),
    tree.path
  );
  assert.equal(commit.ok, true);
  assert.match(sh(project, 'log', '-1', '--format=%B', tree.branch), /Add the note[\s\S]*Created with Mochi/);
  assert.equal(sh(project, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main');

  const gone = await page.evaluate((p) => window.slimeAPI.discardJobBranch({ path: p }), tree.path);
  assert.equal(gone.ok, true);
  assert.equal(fs.existsSync(tree.path), false);
});

test('[happy] a protected file is put back after the job and marked on the change list', async () => {
  const { page } = mochi;
  const project = makeProject('{"version":1,"protectedPaths":["e2e-note.txt"]}');
  const status = await page.evaluate((p) => window.slimeAPI.getPolicyStatus({ projectPath: p }), project);
  assert.equal(status.status, 'ok');
  const res = await send(page, 'edit-test please', { projectPath: project });
  assert.equal(res.error, undefined);
  assert.equal(fs.existsSync(path.join(project, 'e2e-note.txt')), false, 'the protected change was undone');
  const file = res.assistantMsg?.changes?.files[0];
  assert.equal(file?.blockedBy, 'e2e-note.txt');
  assert.equal(file?.reverted, true);
});

test('[error] a policy file that cannot be understood stops an Edit job, but Ask mode still works', async () => {
  const { page } = mochi;
  const project = makeProject('{"version":1,"protectedPath":["x"]}');
  const edit = await send(page, 'edit-test please', { projectPath: project });
  assert.match(edit.error ?? '', /policy.*cannot be used.*unknown field/i);
  assert.equal(fs.existsSync(path.join(project, 'e2e-note.txt')), false, 'nothing was changed');
  const ask = await send(page, 'mode-test', { projectPath: project, mode: 'ask' });
  assert.equal(ask.error, undefined);
});

test('[error] a policy that requires a separate branch refuses a project that is not a git repository', async () => {
  const { page } = mochi;
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-e2e-nogit-'));
  projects.push(project);
  fs.mkdirSync(path.join(project, '.mochi'));
  fs.writeFileSync(path.join(project, '.mochi', 'policy.json'), '{"version":1,"requireWorktree":true}');
  const res = await send(page, 'edit-test please', { projectPath: project });
  assert.match(res.error ?? '', /requires a separate branch/i);
  assert.equal(fs.existsSync(path.join(project, 'e2e-note.txt')), false);
});

test('[notfound] committing or discarding a folder Mochi did not create is refused', async () => {
  const { page } = mochi;
  const project = makeProject();
  const c = await page.evaluate(
    (p) => window.slimeAPI.commitJobFiles({ path: p, files: ['readme.txt'], message: 'x' }),
    project
  );
  assert.equal(c.ok, false);
  const d = await page.evaluate((p) => window.slimeAPI.discardJobBranch({ path: p }), project);
  assert.equal(d.ok, false);
  assert.equal(fs.existsSync(path.join(project, 'readme.txt')), true);
});

test('[happy] required checks gate the commit: no run, a stale run refuse it; a passing run on the same files allows it', async () => {
  const { page } = mochi;
  const project = makeProject('{"version":1,"requireChecks":["lint"]}', true);
  const res = await send(page, 'edit-test please', { projectPath: project, useWorktree: true });
  const tree = res.assistantMsg?.changes?.worktree;
  assert.ok(tree);
  const commit = (message: string) =>
    page.evaluate(
      ([p, m]) => window.slimeAPI.commitJobFiles({ path: p, files: ['e2e-note.txt'], message: m }),
      [tree.path, message]
    );

  const early = await commit('too early');
  assert.equal(early.ok, false);
  assert.match(!early.ok ? early.error : '', /Run them first/);

  const info = await page.evaluate((p) => window.slimeAPI.getJobFolderInfo({ path: p }), tree.path);
  assert.ok(!('error' in info));
  if (!('error' in info)) {
    assert.deepEqual(info.required, ['lint']);
    assert.equal(info.install.ok, true);
    assert.equal(info.gate.ok, false);
  }

  const ran = await page.evaluate((p) => window.slimeAPI.runJobChecks({ path: p }), tree.path);
  assert.equal(ran.ok && ran.run.results[0].status, 'pass');

  fs.appendFileSync(path.join(tree.path, 'e2e-note.txt'), 'edited after the checks\n');
  const stale = await commit('stale');
  assert.match(!stale.ok ? stale.error : '', /Run the checks again/);

  const again = await page.evaluate((p) => window.slimeAPI.runJobChecks({ path: p }), tree.path);
  assert.equal(again.ok && again.run.results[0].status, 'pass');
  const ok = await commit('checked');
  assert.equal(ok.ok, true);
  await page.evaluate((p) => window.slimeAPI.discardJobBranch({ path: p }), tree.path);
});

test('[error] a failing check keeps the gate closed; a job that edits the check script is not trusted until reviewed', async () => {
  const { page } = mochi;
  const project = makeProject('{"version":1,"requireChecks":["test"]}', true);
  const res = await send(page, 'edit-test please', { projectPath: project, useWorktree: true });
  const tree = res.assistantMsg?.changes?.worktree;
  assert.ok(tree);
  const failing = await page.evaluate((p) => window.slimeAPI.runJobChecks({ path: p }), tree.path);
  assert.equal(failing.ok && failing.run.results[0].status, 'fail');

  const pkgFile = path.join(tree.path, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  pkg.scripts.test = 'node -e "process.exit(0)"';
  fs.writeFileSync(pkgFile, JSON.stringify(pkg));
  const tampered = await page.evaluate((p) => window.slimeAPI.runJobChecks({ path: p }), tree.path);
  assert.equal(tampered.ok && tampered.run.results[0].status, 'tampered');
  const gate = await page.evaluate(
    (p) => window.slimeAPI.commitJobFiles({ path: p, files: ['e2e-note.txt'], message: 'x' }),
    tree.path
  );
  assert.equal(gate.ok, false);

  const install = await page.evaluate((p) => window.slimeAPI.installJobDependencies({ path: p }), tree.path);
  assert.equal(install.ok, false, 'the install is refused too: package.json was changed by the job');
  assert.deepEqual(!install.ok && install.changed, ['package.json']);
  await page.evaluate((p) => window.slimeAPI.discardJobBranch({ path: p }), tree.path);
});

test('[happy] dependencies are installed from the lockfile in the job folder with install scripts off', async () => {
  const { page } = mochi;
  const project = makeProject(undefined, true);
  const res = await send(page, 'edit-test please', { projectPath: project, useWorktree: true });
  const tree = res.assistantMsg?.changes?.worktree;
  assert.ok(tree);
  const r = await page.evaluate((p) => window.slimeAPI.installJobDependencies({ path: p }), tree.path);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.ok && r.display, 'npm ci --ignore-scripts');
  assert.equal(fs.existsSync(path.join(project, 'node_modules')), false, 'the project folder was not touched');
  await page.evaluate((p) => window.slimeAPI.discardJobBranch({ path: p }), tree.path);
});

test('[notfound] install, checks and info for a folder Mochi did not create are refused', async () => {
  const { page } = mochi;
  const project = makeProject(undefined, true);
  const inst = await page.evaluate((p) => window.slimeAPI.installJobDependencies({ path: p }), project);
  assert.equal(inst.ok, false);
  const checks = await page.evaluate((p) => window.slimeAPI.runJobChecks({ path: p }), project);
  assert.equal(checks.ok, false);
  const info = await page.evaluate((p) => window.slimeAPI.getJobFolderInfo({ path: p }), project);
  assert.ok('error' in info);
  assert.equal(fs.existsSync(path.join(project, 'node_modules')), false);
});

test('[error] no page errors happened', () => {
  assert.deepEqual(mochi.errors, []);
});
