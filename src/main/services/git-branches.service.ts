/* Lists the local branches of a project and switches between them. Switching is a plain `git switch <existing local
   branch>`: git itself refuses when changed files would be overwritten, and nothing is ever forced, created or deleted. */
import { execFile } from 'child_process';
import type { BranchInfo, BranchList, SwitchResult } from '../../shared/types/slime-api';

export type { BranchInfo, BranchList, SwitchResult };

export const BRANCH_LIMITS = { branches: 200, name: 200, timeoutMs: 8000, errorChars: 240 } as const;

const EMPTY: BranchList = { isRepo: false, current: '', detached: '', changed: 0, branches: [] };

function run(args: string[], cwd: string): Promise<{ out: string; err: string; ok: boolean }> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['-c', 'core.quotepath=false', ...args],
      {
        cwd,
        timeout: BRANCH_LIMITS.timeoutMs,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }
      },
      (error, stdout, stderr) =>
        resolve({ out: String(stdout), err: String(stderr || error?.message || ''), ok: !error })
    );
  });
}

/* Parses `for-each-ref --format=%(HEAD)|%(committerdate:unix)|%(refname:short)`. */
export function parseBranches(text: string): BranchInfo[] {
  const out: BranchInfo[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^([* ])\|(\d*)\|(.+)$/.exec(line);
    if (!m) continue;
    const name = m[3].trim();
    if (!name || name.length > BRANCH_LIMITS.name || name === 'HEAD') continue;
    out.push({ name, current: m[1] === '*', lastCommit: Number(m[2]) || 0 });
  }
  /* Most recently used first, the checked-out one on top. */
  out.sort(
    (a, b) => Number(b.current) - Number(a.current) || b.lastCommit - a.lastCommit || a.name.localeCompare(b.name)
  );
  return out.slice(0, BRANCH_LIMITS.branches);
}

export async function listBranches(cwd: string): Promise<BranchList> {
  const inside = await run(['rev-parse', '--is-inside-work-tree'], cwd);
  if (!inside.ok || inside.out.trim() !== 'true') return EMPTY;
  const refs = await run(
    ['for-each-ref', '--format=%(HEAD)|%(committerdate:unix)|%(refname:short)', 'refs/heads'],
    cwd
  );
  const branches = parseBranches(refs.ok ? refs.out : '');
  const current = branches.find((b) => b.current)?.name ?? '';
  let detached = '';
  if (!current) {
    const head = await run(['rev-parse', '--short', 'HEAD'], cwd);
    if (head.ok) detached = head.out.trim().slice(0, 12);
  }
  const status = await run(['status', '--porcelain=v1'], cwd);
  const changed = status.ok ? status.out.split(/\r?\n/).filter(Boolean).length : 0;
  return { isRepo: true, current, detached, changed, branches };
}

export async function switchBranch(cwd: string, branch: unknown): Promise<SwitchResult> {
  if (typeof branch !== 'string' || !branch || branch.length > BRANCH_LIMITS.name) {
    return { ok: false, error: 'invalid branch name' };
  }
  /* Only a branch that exists locally: this also keeps anything that looks like an option out of the command. */
  const list = await listBranches(cwd);
  if (!list.isRepo) return { ok: false, error: 'not a git repository' };
  if (!list.branches.some((b) => b.name === branch)) return { ok: false, error: 'no such local branch' };
  if (branch === list.current) return { ok: true, branch };
  const res = await run(['switch', branch], cwd);
  if (!res.ok) {
    const reason =
      res.err
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)[0] || 'git refused to switch';
    return { ok: false, error: reason.slice(0, BRANCH_LIMITS.errorChars) };
  }
  return { ok: true, branch };
}
