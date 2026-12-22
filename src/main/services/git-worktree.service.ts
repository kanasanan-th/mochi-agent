/* One git worktree and branch per Edit job, so an agent never changes the folder the user is working in.
   Mochi only ever removes what it created itself: every worktree is written to a registry file when it is made, and
   a removal that is not in the registry is refused. */
import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface WorktreeEntry {
  root: string;
  path: string;
  branch: string;
  base: string;
  createdAt: number;
}

export type WorktreeResult = { ok: true; entry: WorktreeEntry; dirty: number } | { ok: false; error: string };

export const WORKTREE_LIMITS = { timeoutMs: 120_000, registry: 200, errorChars: 240 } as const;

let baseDir: string | null = null;

export function initWorktrees(dataDir: string): void {
  baseDir = path.join(dataDir, 'worktrees');
  fs.mkdirSync(baseDir, { recursive: true });
}

interface GitOut {
  ok: boolean;
  out: string;
  err: string;
}

function git(args: string[], cwd: string, timeout: number = WORKTREE_LIMITS.timeoutMs): Promise<GitOut> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['-c', 'core.quotepath=false', ...args],
      {
        cwd,
        timeout,
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }
      },
      (error, stdout, stderr) =>
        resolve({ ok: !error, out: String(stdout), err: String(stderr || error?.message || '') })
    );
  });
}

const clipErr = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, WORKTREE_LIMITS.errorChars);
const samePath = (a: string, b: string): boolean =>
  path
    .resolve(a)
    .toLowerCase()
    .replace(/[\\/]+$/, '') ===
  path
    .resolve(b)
    .toLowerCase()
    .replace(/[\\/]+$/, '');

/* The registered job folder for a path (the only kind of folder Mochi runs things in or deletes). */
export const findEntry = (worktreePath: string): WorktreeEntry | undefined =>
  readRegistry().find((e) => samePath(e.path, worktreePath));

export const pathKey = (p: string): string =>
  path
    .resolve(p)
    .toLowerCase()
    .replace(/[\\/]+$/, '');

/* ---- registry ---- */
const registryFile = (): string | null => (baseDir ? path.join(baseDir, 'registry.json') : null);

export function readRegistry(): WorktreeEntry[] {
  const file = registryFile();
  if (!file) return [];
  try {
    const data: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(data)) return [];
    return data.filter(
      (e): e is WorktreeEntry =>
        typeof e === 'object' &&
        e !== null &&
        ['root', 'path', 'branch', 'base'].every((k) => typeof (e as Record<string, unknown>)[k] === 'string') &&
        typeof (e as Record<string, unknown>).createdAt === 'number'
    );
  } catch {
    return [];
  }
}

function writeRegistry(entries: WorktreeEntry[]): void {
  const file = registryFile();
  if (!file) return;
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(entries.slice(-WORKTREE_LIMITS.registry), null, 1));
  fs.renameSync(tmp, file);
}

/* "mochi/job-7-fix-login-1a2b3c": readable, and unique across runs of the app (job numbers start again). */
export function branchNameFor(jobId: number, label: string, stamp: number): string {
  const slug =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 30)
      .replace(/-+$/, '') || 'task';
  return `mochi/job-${Math.max(0, Math.floor(jobId))}-${slug}-${stamp.toString(36)}`;
}

export async function createJobWorktree(root: string, jobId: number, label: string): Promise<WorktreeResult> {
  if (!baseDir) return { ok: false, error: 'worktrees are not initialised' };
  const top = await git(['rev-parse', '--show-toplevel'], root, 10_000);
  if (!top.ok) return { ok: false, error: 'the project is not a git repository' };
  if (!samePath(top.out.trim(), root)) {
    return { ok: false, error: 'the project folder is inside a larger git repository; open the repository root' };
  }
  const head = await git(['rev-parse', '--verify', 'HEAD'], root, 10_000);
  if (!head.ok) return { ok: false, error: 'the repository has no commit yet' };
  const status = await git(['status', '--porcelain'], root, 20_000);
  const dirty = status.ok ? status.out.split(/\r?\n/).filter(Boolean).length : 0;

  const now = Date.now();
  const branch = branchNameFor(jobId, label, now);
  const hash = crypto.createHash('sha1').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 10);
  const dir = path.join(baseDir, hash, `job-${jobId}-${now.toString(36)}`);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const added = await git(['worktree', 'add', '-b', branch, dir, 'HEAD'], root);
  if (!added.ok) return { ok: false, error: clipErr(added.err) || 'git worktree add failed' };
  const entry: WorktreeEntry = { root, path: dir, branch, base: head.out.trim().slice(0, 40), createdAt: now };
  writeRegistry([...readRegistry(), entry]);
  return { ok: true, entry, dirty };
}

/* Removes a worktree and its branch, only when Mochi made it. The user asked to discard the job, so changes in it go. */
export async function removeJobWorktree(worktreePath: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const entries = readRegistry();
  const entry = entries.find((e) => samePath(e.path, worktreePath));
  if (!entry) return { ok: false, error: 'this folder was not created by Mochi' };
  if (fs.existsSync(entry.path)) {
    const removed = await git(['worktree', 'remove', '--force', entry.path], entry.root);
    if (!removed.ok) return { ok: false, error: clipErr(removed.err) || 'git worktree remove failed' };
  }
  await git(['worktree', 'prune'], entry.root, 20_000);
  const branch = await git(['branch', '-D', '--', entry.branch], entry.root, 20_000);
  writeRegistry(entries.filter((e) => e !== entry));
  return branch.ok
    ? { ok: true }
    : { ok: false, error: `the folder was removed but the branch was not: ${clipErr(branch.err)}` };
}

/* At start: forget worktrees whose folder is gone. Folders that still exist are never touched (they may hold work). */
export async function sweepWorktrees(): Promise<number> {
  const entries = readRegistry();
  const keep = entries.filter((e) => fs.existsSync(e.path));
  if (keep.length === entries.length) return 0;
  for (const root of new Set(entries.filter((e) => !fs.existsSync(e.path)).map((e) => e.root))) {
    if (fs.existsSync(root)) await git(['worktree', 'prune'], root, 20_000);
  }
  writeRegistry(keep);
  return entries.length - keep.length;
}

export const listJobWorktrees = (root?: string): WorktreeEntry[] =>
  readRegistry().filter((e) => !root || samePath(e.root, root));

/* ---- commit ---- */
export type CommitResult = { ok: true; commit: string; files: number } | { ok: false; error: string };

const MESSAGE_MAX = 4000;

/* Commits only the files given (paths relative to the worktree, checked against the registry and the folder). Nothing
   is pushed and nothing is amended or forced. */
export async function commitFiles(
  worktreePath: string,
  files: string[],
  message: string,
  author?: { name: string; email: string }
): Promise<CommitResult> {
  const entry = readRegistry().find((e) => samePath(e.path, worktreePath));
  if (!entry) return { ok: false, error: 'this folder was not created by Mochi' };
  const text = message.replace(/\r\n/g, '\n').split(String.fromCharCode(0)).join('').trim();
  if (!text) return { ok: false, error: 'the commit message is empty' };
  if (text.length > MESSAGE_MAX) return { ok: false, error: 'the commit message is too long' };
  if (!files.length) return { ok: false, error: 'no files were chosen' };
  const clean: string[] = [];
  for (const f of files) {
    const full = path.resolve(entry.path, f);
    const rel = path.relative(entry.path, full);
    if (!f || rel === '' || rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep)[0] === '.git') {
      return { ok: false, error: `a file is outside the project: ${f.slice(0, 80)}` };
    }
    clean.push(rel.split(path.sep).join('/'));
  }
  const add = await git(['add', '-A', '--', ...clean], entry.path);
  if (!add.ok) return { ok: false, error: clipErr(add.err) || 'git add failed' };
  const staged = await git(['diff', '--cached', '--name-only'], entry.path, 20_000);
  const count = staged.out.split(/\r?\n/).filter(Boolean).length;
  if (!count) return { ok: false, error: 'nothing to commit in the chosen files' };
  /* Only the chosen files: anything else that was already staged stays out of this commit. */
  const identity = author ? ['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`] : [];
  const commit = await git([...identity, 'commit', '--only', '-m', text, '--', ...clean], entry.path);
  if (!commit.ok) return { ok: false, error: clipErr(commit.err || commit.out) || 'git commit failed' };
  const sha = await git(['rev-parse', '--short', 'HEAD'], entry.path, 10_000);
  return { ok: true, commit: sha.out.trim(), files: count };
}

/* ---- push and pull request ---- */
export interface RemoteInfo {
  remote: string;
  /* The address without any user name or password in it. */
  display: string;
  /* A page that opens a pull request for the branch: only for github.com and gitlab.com. */
  compareUrl?: string;
}

/* "https://user:token@github.com/o/r.git" and "git@github.com:o/r.git" both become host + path; credentials are dropped. */
export function parseRemoteUrl(raw: string): { host: string; repo: string } | null {
  const text = raw.trim();
  const ssh = /^(?:ssh:\/\/)?git@([A-Za-z0-9.-]+)[:/](.+?)(?:\.git)?\/?$/.exec(text);
  const web = /^https?:\/\/(?:[^@/]*@)?([A-Za-z0-9.-]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(text);
  const m = ssh ?? web;
  if (!m || !/^[A-Za-z0-9._~/-]+$/.test(m[2])) return null;
  return { host: m[1].toLowerCase(), repo: m[2] };
}

export function compareUrlFor(remote: { host: string; repo: string }, branch: string): string | undefined {
  if (!/^[A-Za-z0-9._/-]+$/.test(branch)) return undefined;
  if (remote.host === 'github.com') return `https://github.com/${remote.repo}/compare/${branch}?expand=1`;
  if (remote.host === 'gitlab.com') {
    return `https://gitlab.com/${remote.repo}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encodeURIComponent(branch)}`;
  }
  return undefined;
}

export async function remoteInfo(
  worktreePath: string
): Promise<{ ok: true; info: RemoteInfo } | { ok: false; error: string }> {
  const entry = readRegistry().find((e) => samePath(e.path, worktreePath));
  if (!entry) return { ok: false, error: 'this folder was not created by Mochi' };
  const url = await git(['remote', 'get-url', 'origin'], entry.root, 10_000);
  if (!url.ok) return { ok: false, error: 'the project has no remote named "origin"' };
  const parsed = parseRemoteUrl(url.out);
  const display = parsed ? `${parsed.host}/${parsed.repo}` : 'origin';
  return {
    ok: true,
    info: { remote: 'origin', display, compareUrl: parsed ? compareUrlFor(parsed, entry.branch) : undefined }
  };
}

/* Pushes the job's branch to origin as a new branch. Never forced, never to another branch name. */
export async function pushBranch(
  worktreePath: string
): Promise<{ ok: true; branch: string } | { ok: false; error: string }> {
  const entry = readRegistry().find((e) => samePath(e.path, worktreePath));
  if (!entry) return { ok: false, error: 'this folder was not created by Mochi' };
  const pushed = await git(
    ['push', '--set-upstream', 'origin', `${entry.branch}:refs/heads/${entry.branch}`],
    entry.path
  );
  return pushed.ok
    ? { ok: true, branch: entry.branch }
    : { ok: false, error: clipErr(pushed.err) || 'git push failed' };
}
