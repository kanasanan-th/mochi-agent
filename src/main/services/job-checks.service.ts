/* The checks a project requires before a job's files can be committed (package.json scripts such as lint and test).
   A result belongs to the exact files it ran on: when a file changes afterwards, the result no longer counts.
   Scripts the job itself changed are not trusted: a check that was edited to always pass proves nothing. */
import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { pathKey, type WorktreeEntry } from './git-worktree.service';
import {
  changedScripts,
  detectPackageManager,
  parseScripts,
  runPlanInDir,
  scriptPlan,
  type SetupDeps
} from './worktree-setup.service';
import { beginOp, endOp } from './worktree-ops.service';

export type CheckStatus = 'pass' | 'fail' | 'timeout' | 'cancelled' | 'missing' | 'tampered' | 'notrun';

export interface CheckResult {
  name: string;
  status: CheckStatus;
  ms: number;
  /* The end of the output, for the person to read. */
  tail: string;
}

export interface CheckRun {
  results: CheckResult[];
  /* Scripts the job changed (so they were not trusted unless the person reviewed them). */
  changedScripts: string[];
  reviewed: boolean;
  fingerprint: string;
  at: number;
}

export type ChecksOutcome = { ok: true; run: CheckRun } | { ok: false; error: string };

const lastRuns = new Map<string, CheckRun>();
export const CHECK_TIMEOUT_MS = 10 * 60_000;
const MAX_FINGERPRINT_FILES = 20_000;

function gitList(cwd: string, args: string[]): Promise<string[]> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['-c', 'core.quotepath=false', ...args],
      { cwd, maxBuffer: 32 * 1024 * 1024, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } },
      (err, stdout) => resolve(err ? [] : String(stdout).split('\0').filter(Boolean))
    );
  });
}

function gitText(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }, (err, stdout) =>
      resolve(err ? '' : String(stdout).trim())
    );
  });
}

/* Identifies the state of the job folder: the commit it is on plus every changed, staged or new file (by content). */
export async function treeFingerprint(dir: string): Promise<string> {
  const head = await gitText(dir, ['rev-parse', 'HEAD']);
  const names = new Set([
    ...(await gitList(dir, ['ls-files', '-z', '--modified', '--others', '--exclude-standard'])),
    ...(await gitList(dir, ['diff', '-z', '--cached', '--name-only']))
  ]);
  const hash = crypto.createHash('sha1').update(head);
  for (const rel of [...names].sort().slice(0, MAX_FINGERPRINT_FILES)) {
    hash.update(`\0${rel}\0`);
    try {
      const stat = fs.statSync(path.join(dir, rel));
      if (!stat.isFile()) continue;
      if (stat.size <= 1_000_000) hash.update(fs.readFileSync(path.join(dir, rel)));
      else hash.update(`${stat.size}:${stat.mtimeMs}`);
    } catch {
      hash.update('deleted');
    }
  }
  if (names.size > MAX_FINGERPRINT_FILES) hash.update(`+${names.size}`);
  return hash.digest('hex');
}

/* Runs the required scripts one after another and stops at the first one that does not pass. */
export async function runChecks(
  entry: WorktreeEntry,
  names: string[],
  options: { acceptChanged?: boolean } = {},
  deps: SetupDeps = {}
): Promise<ChecksOutcome> {
  if (!names.length) return { ok: false, error: 'the project policy does not require any check' };
  if (!beginOp(entry.path)) return { ok: false, error: 'another operation is already running in this job folder' };
  try {
    const d = detectPackageManager(entry.path);
    if (!d.ok) return { ok: false, error: d.error };
    let text = '';
    try {
      text = fs.readFileSync(path.join(entry.path, 'package.json'), 'utf8');
    } catch {}
    const scripts = parseScripts(text) ?? {};
    const changed = await changedScripts(entry.path, entry.base);
    const reviewed = changed.length > 0 && options.acceptChanged === true;
    const results: CheckResult[] = [];
    let stop = false;
    for (const name of names) {
      const blank = (status: CheckStatus, tail = ''): CheckResult => ({ name, status, ms: 0, tail });
      if (stop) {
        results.push(blank('notrun'));
        continue;
      }
      const plan = scriptPlan(d.pm, name);
      if (!plan) {
        results.push(blank('missing', 'not a valid script name'));
        stop = true;
      } else if (!(name in scripts)) {
        results.push(blank('missing', `package.json has no script "${name}"`));
        stop = true;
      } else if (changed.length && !reviewed) {
        results.push(blank('tampered', `this job changed the scripts: ${changed.join(', ')}`));
        stop = true;
      } else {
        const ran = await runPlanInDir(entry, plan, { ...deps, timeoutMs: deps.timeoutMs ?? CHECK_TIMEOUT_MS });
        if ('error' in ran) return { ok: false, error: ran.error };
        const r = ran.result;
        const status: CheckStatus = r.cancelled ? 'cancelled' : r.timedOut ? 'timeout' : r.code === 0 ? 'pass' : 'fail';
        results.push({ name, status, ms: r.ms, tail: r.tail });
        if (status !== 'pass') stop = true;
      }
    }
    const run: CheckRun = {
      results,
      changedScripts: changed,
      reviewed,
      fingerprint: await treeFingerprint(entry.path),
      at: Date.now()
    };
    lastRuns.set(pathKey(entry.path), run);
    return { ok: true, run };
  } finally {
    endOp(entry.path);
  }
}

export const lastRunOf = (dir: string): CheckRun | undefined => lastRuns.get(pathKey(dir));
export const forgetRuns = (dir: string): void => void lastRuns.delete(pathKey(dir));

export type GateResult = { ok: true } | { ok: false; reason: string };

/* May the files of this job folder be committed under the policy? Required scripts must all have passed on the files as
   they are now. */
export async function evaluateGate(dir: string, required: string[]): Promise<GateResult> {
  if (!required.length) return { ok: true };
  const run = lastRuns.get(pathKey(dir));
  if (!run)
    return {
      ok: false,
      reason: `The project requires checks before a commit (${required.join(', ')}). Run them first.`
    };
  for (const name of required) {
    const r = run.results.find((x) => x.name === name);
    if (!r || r.status !== 'pass') {
      return { ok: false, reason: `The check "${name}" has not passed (${r ? r.status : 'not run'}).` };
    }
  }
  if ((await treeFingerprint(dir)) !== run.fingerprint) {
    return { ok: false, reason: 'Files changed after the checks ran. Run the checks again.' };
  }
  return { ok: true };
}
