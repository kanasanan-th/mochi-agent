/* Read-only look at the project's git state, for Mochi's idle suggestions.
   Only status and the last commit time are read; nothing is ever changed. */
import { execFile } from 'child_process';
import type { GitInsights, GitStatusSummary } from '../types/git.types';

// Parses `git status --porcelain=v1 -b` output.
function parseStatus(text: unknown): GitStatusSummary {
  const lines = String(text || '')
    .split(/\r?\n/)
    .filter(Boolean);
  const out: GitStatusSummary = { branch: '', ahead: 0, behind: 0, changed: 0, untracked: 0 };
  for (const line of lines) {
    if (line.startsWith('## ')) {
      let head = line.slice(3);
      const bracket = head.match(/\s+\[(.*)\]$/);
      const track = bracket?.[1] || '';
      if (bracket) head = head.slice(0, bracket.index);
      head = head.replace(/^(?:No commits yet on|Initial commit on)\s+/, '');
      out.branch = head.split('...')[0].trim();
      out.ahead = Number(track.match(/ahead (\d+)/)?.[1] || 0);
      out.behind = Number(track.match(/behind (\d+)/)?.[1] || 0);
    } else if (line.startsWith('??')) {
      out.untracked += 1;
      out.changed += 1;
    } else {
      out.changed += 1;
    }
  }
  return out;
}

function git(args: string[], cwd: string, timeout = 6000): Promise<string> {
  return new Promise<string>((resolve, reject) => {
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
      (err, stdout) => (err ? reject(err) : resolve(stdout))
    );
  });
}

async function gatherGitInsights(cwd: string | null | undefined, now = Date.now()): Promise<GitInsights> {
  if (!cwd) return { isRepo: false };
  try {
    const inside = (await git(['rev-parse', '--is-inside-work-tree'], cwd)).trim();
    if (inside !== 'true') return { isRepo: false };
  } catch {
    return { isRepo: false };
  }
  const status = parseStatus(await git(['status', '--porcelain=v1', '-b'], cwd).catch(() => ''));
  let lastCommitAgeMin: number | null = null;
  try {
    const ts = Number((await git(['log', '-1', '--format=%ct'], cwd)).trim());
    if (ts > 0) lastCommitAgeMin = Math.max(0, Math.round((now / 1000 - ts) / 60));
  } catch {
    /* no commits yet */
  }
  return { isRepo: true, ...status, lastCommitAgeMin: lastCommitAgeMin ?? 0 };
}

export { parseStatus, gatherGitInsights };
