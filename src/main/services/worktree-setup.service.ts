/* Getting a job folder ready to run the project's own commands: which package manager the project uses, whether the
   job changed the files that decide what gets installed or which checks mean "passed", and the fixed arguments to run.
   The person never types a command: the arguments come from this table. */
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { resolveBinary } from '../libs/process';
import { runBounded, type BoundedResult } from '../libs/run-bounded';
import type { ResolvedBinary } from '../types/chat.types';
import { attach, beginOp, endOp } from './worktree-ops.service';
import type { WorktreeEntry } from './git-worktree.service';

export type PackageManager = 'npm' | 'pnpm' | 'yarn';

export type PmDetect =
  { ok: true; pm: PackageManager; lockfile: string; berry: boolean } | { ok: false; error: string };

const LOCKFILES: Array<{ file: string; pm: PackageManager }> = [
  { file: 'package-lock.json', pm: 'npm' },
  { file: 'pnpm-lock.yaml', pm: 'pnpm' },
  { file: 'yarn.lock', pm: 'yarn' }
];

export function detectPackageManager(dir: string): PmDetect {
  if (!fs.existsSync(path.join(dir, 'package.json')))
    return { ok: false, error: 'the project has no package.json (only JavaScript projects are supported)' };
  const found = LOCKFILES.filter((l) => fs.existsSync(path.join(dir, l.file)));
  if (!found.length)
    return {
      ok: false,
      error: 'no lockfile (package-lock.json, pnpm-lock.yaml or yarn.lock): the install would not be reproducible'
    };
  if (found.length > 1)
    return {
      ok: false,
      error: `more than one lockfile (${found.map((f) => f.file).join(', ')}): remove the one you do not use`
    };
  return {
    ok: true,
    pm: found[0].pm,
    lockfile: found[0].file,
    berry: found[0].pm === 'yarn' && fs.existsSync(path.join(dir, '.yarnrc.yml'))
  };
}

export interface InstallPlan {
  command: PackageManager;
  args: string[];
  env: Record<string, string>;
  display: string;
}

/* Install scripts of packages run code on this computer, so they are off unless the person allows them. */
export function installPlan(d: Extract<PmDetect, { ok: true }>, allowScripts: boolean): InstallPlan {
  let args: string[];
  const env: Record<string, string> = {};
  if (d.pm === 'npm') args = ['ci'];
  else if (d.pm === 'pnpm') args = ['install', '--frozen-lockfile'];
  else args = d.berry ? ['install', '--immutable'] : ['install', '--frozen-lockfile'];
  if (!allowScripts) {
    if (d.pm === 'yarn' && d.berry) env.YARN_ENABLE_SCRIPTS = 'false';
    else args.push('--ignore-scripts');
  }
  return { command: d.pm, args, env, display: `${d.pm} ${args.join(' ')}` };
}

/* A script name the project policy may run: letters, digits and : _ - only, so nothing reads it as shell syntax. */
export const SCRIPT_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,40}$/;

export function scriptPlan(pm: PackageManager, name: string): InstallPlan | null {
  if (!SCRIPT_NAME_RE.test(name)) return null;
  return { command: pm, args: ['run', name], env: {}, display: `${pm} run ${name}` };
}

/* ---- what the job changed compared with the commit it started from ---- */
function gitShow(cwd: string, spec: string): Promise<Buffer | null> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['show', spec],
      {
        cwd,
        encoding: 'buffer',
        maxBuffer: 20 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }
      },
      (err, stdout) => resolve(err ? null : stdout)
    );
  });
}

const normalize = (b: Buffer): string => b.toString('utf8').replace(/\r\n/g, '\n');

/* The file differs from the one in the base commit (or exists on only one side). Line endings do not count. */
export async function differsFromBase(dir: string, base: string, rel: string): Promise<boolean> {
  const atBase = await gitShow(dir, `${base}:${rel}`);
  let now: Buffer | null = null;
  try {
    now = fs.readFileSync(path.join(dir, rel));
  } catch {}
  if (!atBase || !now) return Boolean(atBase) !== Boolean(now);
  return normalize(atBase) !== normalize(now);
}

export function parseScripts(text: string): Record<string, string> | null {
  try {
    const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    const scripts = typeof data === 'object' && data !== null ? (data as Record<string, unknown>).scripts : undefined;
    if (scripts === undefined) return {};
    if (typeof scripts !== 'object' || scripts === null || Array.isArray(scripts)) return null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(scripts)) if (typeof v === 'string') out[k] = v;
    return out;
  } catch {
    return null;
  }
}

/* Names of scripts that were added, removed or edited by the job. Any change counts, not only the checks: a check can
   call another script. A package.json that cannot be read counts as changed. */
export async function changedScripts(dir: string, base: string): Promise<string[]> {
  const atBase = await gitShow(dir, `${base}:package.json`);
  let now = '';
  try {
    now = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
  } catch {}
  const before = atBase ? parseScripts(atBase.toString('utf8')) : {};
  const after = parseScripts(now);
  if (before === null || after === null) return ['package.json'];
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...names].filter((n) => before[n] !== after[n]).sort();
}

/* ---- install ---- */

export interface SetupDeps {
  resolve?: (name: string) => Promise<ResolvedBinary | null>;
  run?: (
    bin: ResolvedBinary,
    args: string[],
    o: { cwd: string; timeoutMs: number; env: Record<string, string> }
  ) => Promise<BoundedResult>;
  timeoutMs?: number;
}

export type SetupResult =
  | { ok: true; display: string; ms: number; tail: string }
  | { ok: false; error: string; changed?: string[]; tail?: string };

export const INSTALL_TIMEOUT_MS = 10 * 60_000;

export async function runPlanInDir(
  entry: WorktreeEntry,
  plan: InstallPlan,
  deps: SetupDeps
): Promise<{ result: BoundedResult } | { error: string }> {
  const bin = await (deps.resolve ?? resolveBinary)(plan.command);
  if (!bin) return { error: `${plan.command} was not found on this computer` };
  const opts = { cwd: entry.path, timeoutMs: deps.timeoutMs ?? INSTALL_TIMEOUT_MS, env: plan.env };
  if (deps.run) return { result: await deps.run(bin, plan.args, opts) };
  const handle = runBounded(bin, plan.args, opts);
  attach(entry.path, handle);
  return { result: await handle.result };
}

/* Installs the dependencies of the project inside the job folder, from the lockfile. It refuses when the job changed the
   files that decide what is installed, unless the person has reviewed them (acceptChanged). */
export async function installDependencies(
  entry: WorktreeEntry,
  options: { allowScripts?: boolean; acceptChanged?: boolean } = {},
  deps: SetupDeps = {}
): Promise<SetupResult> {
  if (!beginOp(entry.path)) return { ok: false, error: 'another operation is already running in this job folder' };
  try {
    const d = detectPackageManager(entry.path);
    if (!d.ok) return { ok: false, error: d.error };
    const changed: string[] = [];
    for (const rel of ['package.json', d.lockfile])
      if (await differsFromBase(entry.path, entry.base, rel)) changed.push(rel);
    if (changed.length && !options.acceptChanged) {
      return {
        ok: false,
        changed,
        error: `this job changed ${changed.join(' and ')}; installing would run what the job chose. Review the change first.`
      };
    }
    const plan = installPlan(d, options.allowScripts === true);
    const ran = await runPlanInDir(entry, plan, deps);
    if ('error' in ran) return { ok: false, error: ran.error };
    const r = ran.result;
    if (r.cancelled) return { ok: false, error: 'the install was cancelled', tail: r.tail };
    if (r.timedOut)
      return {
        ok: false,
        error: `the install did not finish in ${Math.round((deps.timeoutMs ?? INSTALL_TIMEOUT_MS) / 1000)}s and was stopped`,
        tail: r.tail
      };
    if (r.code !== 0) return { ok: false, error: `${plan.display} failed (exit ${r.code ?? 'none'})`, tail: r.tail };
    return { ok: true, display: plan.display, ms: r.ms, tail: r.tail };
  } finally {
    endOp(entry.path);
  }
}
