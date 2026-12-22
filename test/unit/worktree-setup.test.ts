import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  changedScripts,
  detectPackageManager,
  differsFromBase,
  installDependencies,
  installPlan,
  parseScripts,
  scriptPlan,
  type SetupDeps
} from '../../src/main/services/worktree-setup.service';
import { runBounded } from '../../src/main/libs/run-bounded';
import { beginOp, endOp } from '../../src/main/services/worktree-ops.service';
import type { WorktreeEntry } from '../../src/main/services/git-worktree.service';
import type { ResolvedBinary } from '../../src/main/types/chat.types';

const sh = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' });
const rm = (p: string): void => fs.rmSync(p, { recursive: true, force: true });
const NODE: ResolvedBinary = { name: 'node', path: process.execPath, command: process.execPath, shell: false };

function makeProject(files: Record<string, string> = {}): { dir: string; entry: WorktreeEntry } {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-setup-')));
  sh(dir, 'init', '-q', '-b', 'main');
  sh(dir, 'config', 'user.email', 't@example.com');
  sh(dir, 'config', 'user.name', 'T');
  const all = {
    'package.json': '{"scripts":{"lint":"eslint .","test":"node --test"}}\n',
    'package-lock.json': '{}\n',
    ...files
  };
  for (const [f, text] of Object.entries(all)) fs.writeFileSync(path.join(dir, f), text);
  sh(dir, 'add', '.');
  sh(dir, 'commit', '-q', '-m', 'base');
  const base = sh(dir, 'rev-parse', 'HEAD').trim();
  return { dir, entry: { root: dir, path: dir, branch: 'mochi/job-1-x-1', base, createdAt: Date.now() } };
}

const fakeDeps = (calls: string[], code = 0): SetupDeps => ({
  resolve: async (name) => ({ ...NODE, name }),
  run: async (_bin, args, o) => (
    calls.push(`${args.join(' ')}|${o.cwd}|${JSON.stringify(o.env)}`),
    { code, tail: code ? 'boom' : 'added 1 package', timedOut: false, cancelled: false, ms: 5 }
  )
});

test('[happy] the package manager is found from the one lockfile; yarn 2+ is told apart', () => {
  const { dir } = makeProject();
  const d = detectPackageManager(dir);
  assert.deepEqual(d.ok && [d.pm, d.lockfile, d.berry], ['npm', 'package-lock.json', false]);
  rm(dir);
  const p = makeProject({ 'yarn.lock': '', '.yarnrc.yml': 'nodeLinker: node-modules\n' });
  fs.rmSync(path.join(p.dir, 'package-lock.json'));
  const y = detectPackageManager(p.dir);
  assert.deepEqual(y.ok && [y.pm, y.berry], ['yarn', true]);
  rm(p.dir);
});

test('[edge] no lockfile, several lockfiles or no package.json are refused with a reason', () => {
  const a = makeProject();
  fs.rmSync(path.join(a.dir, 'package-lock.json'));
  const none = detectPackageManager(a.dir);
  assert.equal(!none.ok && /no lockfile/.test(none.error), true);
  fs.writeFileSync(path.join(a.dir, 'package-lock.json'), '{}');
  fs.writeFileSync(path.join(a.dir, 'pnpm-lock.yaml'), '');
  const many = detectPackageManager(a.dir);
  assert.equal(!many.ok && /more than one lockfile/.test(many.error), true);
  fs.rmSync(path.join(a.dir, 'package.json'));
  assert.equal(detectPackageManager(a.dir).ok, false);
  rm(a.dir);
});

test('[happy] the install command is fixed by the package manager, with install scripts off unless allowed', () => {
  const npm = { ok: true as const, pm: 'npm' as const, lockfile: 'package-lock.json', berry: false };
  assert.deepEqual(installPlan(npm, false).args, ['ci', '--ignore-scripts']);
  assert.deepEqual(installPlan(npm, true).args, ['ci']);
  assert.deepEqual(installPlan({ ...npm, pm: 'pnpm' }, false).args, [
    'install',
    '--frozen-lockfile',
    '--ignore-scripts'
  ]);
  assert.deepEqual(installPlan({ ...npm, pm: 'yarn' }, false).args, [
    'install',
    '--frozen-lockfile',
    '--ignore-scripts'
  ]);
  const berry = installPlan({ ...npm, pm: 'yarn', berry: true }, false);
  assert.deepEqual(berry.args, ['install', '--immutable']);
  assert.equal(berry.env.YARN_ENABLE_SCRIPTS, 'false');
  assert.equal(scriptPlan('npm', 'lint')?.display, 'npm run lint');
  assert.equal(scriptPlan('pnpm', 'test:unit')?.args.join(' '), 'run test:unit');
});

test('[error] a script name that could be read as shell syntax is not accepted', () => {
  for (const bad of ['lint; rm -rf x', 'a b', '$(x)', '', '-x', 'a'.repeat(60), 'a&b', 'a"b'])
    assert.equal(scriptPlan('npm', bad), null, bad);
});

test('[happy] a file that is the same as in the base commit is not a change, whatever the line endings', async () => {
  const { dir, entry } = makeProject();
  assert.equal(await differsFromBase(dir, entry.base, 'package-lock.json'), false);
  fs.writeFileSync(path.join(dir, 'package-lock.json'), '{}\r\n');
  assert.equal(await differsFromBase(dir, entry.base, 'package-lock.json'), false, 'CRLF only is not a change');
  fs.writeFileSync(path.join(dir, 'package-lock.json'), '{"a":1}\n');
  assert.equal(await differsFromBase(dir, entry.base, 'package-lock.json'), true);
  fs.rmSync(path.join(dir, 'package-lock.json'));
  assert.equal(await differsFromBase(dir, entry.base, 'package-lock.json'), true, 'deleted counts');
  assert.equal(await differsFromBase(dir, entry.base, 'new-file.json'), false, 'missing on both sides is the same');
  fs.writeFileSync(path.join(dir, 'new-file.json'), '1');
  assert.equal(await differsFromBase(dir, entry.base, 'new-file.json'), true, 'a file the base did not have counts');
  rm(dir);
});

test('[happy] changed scripts are named, and a dependency-only edit of package.json is not a script change', async () => {
  const { dir, entry } = makeProject();
  assert.deepEqual(await changedScripts(dir, entry.base), []);
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    '{"scripts":{"lint":"eslint .","test":"node --test"},"dependencies":{"x":"1"}}\n'
  );
  assert.deepEqual(await changedScripts(dir, entry.base), []);
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    '{"scripts":{"lint":"true","test":"node --test","pretest":"curl x"}}\n'
  );
  assert.deepEqual(await changedScripts(dir, entry.base), ['lint', 'pretest']);
  fs.writeFileSync(path.join(dir, 'package.json'), '{not json');
  assert.deepEqual(await changedScripts(dir, entry.base), ['package.json']);
  assert.deepEqual(parseScripts('{"name":"x"}'), {});
  assert.equal(parseScripts('{"scripts":[1]}'), null);
  rm(dir);
});

test('[happy] install runs the fixed command in the job folder from the lockfile', async () => {
  const { entry, dir } = makeProject();
  const calls: string[] = [];
  const r = await installDependencies(entry, {}, fakeDeps(calls));
  assert.equal(r.ok, true);
  assert.equal(r.ok && r.display, 'npm ci --ignore-scripts');
  assert.equal(calls.length, 1);
  assert.match(calls[0], new RegExp(`^ci --ignore-scripts\\|${dir.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}\\|\\{\\}$`));
  rm(dir);
});

test('[error] install is refused when the job changed package.json or the lockfile, until it is reviewed', async () => {
  const { entry, dir } = makeProject();
  fs.writeFileSync(path.join(dir, 'package.json'), '{"scripts":{},"dependencies":{"evil":"1"}}\n');
  const calls: string[] = [];
  const refused = await installDependencies(entry, {}, fakeDeps(calls));
  assert.equal(refused.ok, false);
  assert.deepEqual(!refused.ok && refused.changed, ['package.json']);
  assert.equal(calls.length, 0, 'nothing ran');
  const accepted = await installDependencies(entry, { acceptChanged: true, allowScripts: true }, fakeDeps(calls));
  assert.equal(accepted.ok, true);
  assert.equal(calls[0].startsWith('ci|'), true, 'scripts allowed only when asked');
  rm(dir);
});

test('[error] a failing install, a missing package manager and a busy folder are reported, not hidden', async () => {
  const { entry, dir } = makeProject();
  const failed = await installDependencies(entry, {}, fakeDeps([], 1));
  assert.equal(!failed.ok && /failed \(exit 1\)/.test(failed.error) && failed.tail === 'boom', true);
  const missing = await installDependencies(entry, {}, { resolve: async () => null });
  assert.equal(!missing.ok && /npm was not found/.test(missing.error), true);
  assert.equal(beginOp(entry.path), true);
  const busy = await installDependencies(entry, {}, fakeDeps([]));
  assert.equal(!busy.ok && /already running/.test(busy.error), true);
  endOp(entry.path);
  fs.rmSync(path.join(dir, 'package-lock.json'));
  const none = await installDependencies(entry, {}, fakeDeps([]));
  assert.equal(!none.ok && /no lockfile/.test(none.error), true);
  rm(dir);
});

test('[happy] a program is run without a shell and only the end of its output is kept', async () => {
  const big = runBounded(
    NODE,
    ['-e', 'for(let i=0;i<20000;i++)console.log("line "+i+" xxxxxxxxxxxxxxxxxxxx");console.error("the end")'],
    { cwd: os.tmpdir(), timeoutMs: 20000, tailChars: 500 }
  );
  const r = await big.result;
  assert.equal(r.code, 0);
  assert.ok(r.tail.length <= 520);
  assert.match(r.tail, /the end/);
  const failed = await runBounded(NODE, ['-e', 'process.exit(3)'], { cwd: os.tmpdir(), timeoutMs: 20000 }).result;
  assert.equal(failed.code, 3);
});

test('[error] a program that runs too long is stopped with everything it started, and a cancel stops it too', async () => {
  const hang = [
    '-e',
    'require("child_process").spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"inherit"});setInterval(()=>{},1000)'
  ];
  const t = Date.now();
  const r = await runBounded(NODE, hang, { cwd: os.tmpdir(), timeoutMs: 600 }).result;
  assert.equal(r.timedOut, true);
  assert.ok(Date.now() - t < 8000);
  const h = runBounded(NODE, hang, { cwd: os.tmpdir(), timeoutMs: 60000 });
  setTimeout(() => h.cancel(), 300);
  const c = await h.result;
  assert.equal(c.cancelled, true);
  const missing = await runBounded({ ...NODE, command: path.join(os.tmpdir(), 'no-such-program-xyz') }, [], {
    cwd: os.tmpdir(),
    timeoutMs: 5000
  }).result;
  assert.equal(missing.code, null);
});

test('[perf] comparing with the base commit takes well under a second', async () => {
  const { dir, entry } = makeProject();
  const t = performance.now();
  for (let i = 0; i < 10; i++) await differsFromBase(dir, entry.base, 'package.json');
  assert.ok(performance.now() - t < 5000);
  rm(dir);
});
