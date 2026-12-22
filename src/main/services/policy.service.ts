/* Reads a project's .mochi/policy.json and applies it: which changed files are protected, what the agent is told, and
   which commands a CLI is asked to refuse. The check of changed files is the part that does not depend on any CLI. */
import fs from 'fs';
import path from 'path';
import { DEFAULT_POLICY, POLICY_LIMITS, parsePolicy } from '../validation/policy.validation';
import type { ChangedFile, RevertResult } from '../types/snapshots.types';
import type { PolicyState, PolicyViolation, ProjectPolicy } from '../types/policy.types';

export const POLICY_FILE = path.join('.mochi', 'policy.json');

export function loadPolicy(root: string | null | undefined): PolicyState {
  if (!root) return { status: 'none', policy: DEFAULT_POLICY };
  const file = path.join(root, POLICY_FILE);
  let text: string;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return { status: 'invalid', policy: DEFAULT_POLICY, error: 'policy.json is not a file' };
    if (stat.size > POLICY_LIMITS.fileBytes)
      return { status: 'invalid', policy: DEFAULT_POLICY, error: 'policy.json is too large' };
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { status: 'none', policy: DEFAULT_POLICY };
    return { status: 'invalid', policy: DEFAULT_POLICY, error: 'policy.json cannot be read' };
  }
  const parsed = parsePolicy(text);
  return parsed.ok
    ? { status: 'ok', policy: parsed.policy }
    : { status: 'invalid', policy: DEFAULT_POLICY, error: parsed.error };
}

type Tok = { t: 'c'; c: string } | { t: 'q' | 's' | 'd' | 'b' };

/* Pattern like .gitignore: no slash = a file or folder with that name at any depth; a trailing slash = a folder and
   everything in it. Case does not matter (Windows). It is matched with a table (pattern x path), not with a regular
   expression, so a pattern made of many wildcards cannot make the check slow. */
export function compilePattern(pattern: string): (file: string) => boolean {
  const dirOnly = pattern.endsWith('/');
  let p = dirOnly ? pattern.slice(0, -1) : pattern;
  const anywhere = !p.includes('/');
  p = p.replace(/^\//, '').toLowerCase();
  const toks: Tok[] = [];
  const slash: Tok = { t: 'c', c: '/' };
  if (anywhere) toks.push({ t: 'b' }, { t: 'd' }, slash);
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '*') {
      if (p[i + 1] === '*') {
        while (p[i + 1] === '*') i++;
        if (p[i + 1] === '/') {
          i++;
          toks.push({ t: 'b' }, { t: 'd' }, slash);
        } else toks.push({ t: 'd' });
      } else toks.push({ t: 's' });
    } else if (c === '?') toks.push({ t: 'q' });
    else toks.push({ t: 'c', c });
  }
  /* The longest plain piece of the pattern must appear in the path: this rejects most files before the table. */
  const needle = p.split(/[*?]+/).reduce((a, b) => (b.length > a.length ? b : a), '');
  const P = toks.length;
  return (file: string): boolean => {
    const s = file.toLowerCase();
    const N = s.length;
    if (N > 2000 || (needle && !s.includes(needle))) return false;
    /* ok[i][j]: the tokens from i match the path from j (a trailing "/..." after the end is allowed). */
    const w = N + 1;
    const ok = new Uint8Array((P + 1) * w);
    for (let j = 0; j <= N; j++) ok[P * w + j] = j === N || s[j] === '/' ? 1 : 0;
    for (let i = P - 1; i >= 0; i--) {
      const tok = toks[i];
      for (let j = N; j >= 0; j--) {
        let m = 0;
        if (tok.t === 'c') m = j < N && s[j] === tok.c ? ok[(i + 1) * w + j + 1] : 0;
        else if (tok.t === 'q') m = j < N && s[j] !== '/' ? ok[(i + 1) * w + j + 1] : 0;
        else if (tok.t === 's') m = ok[(i + 1) * w + j] || (j < N && s[j] !== '/' ? ok[i * w + j + 1] : 0);
        else if (tok.t === 'd') m = ok[(i + 1) * w + j] || (j < N ? ok[i * w + j + 1] : 0);
        else m = ok[(i + 1) * w + j] || ok[Math.min(i + 3, P) * w + j];
        ok[i * w + j] = m;
      }
    }
    return ok[0] === 1;
  };
}

export function violations(policy: ProjectPolicy, changed: string[]): PolicyViolation[] {
  if (!policy.protectedPaths.length) return [];
  const rules = policy.protectedPaths.map((pattern) => ({ pattern, match: compilePattern(pattern) }));
  const out: PolicyViolation[] = [];
  for (const file of changed) {
    const rel = file.replace(/\\/g, '/').replace(/^\.\//, '');
    const hit = rules.find((r) => r.match(rel));
    if (hit) out.push({ path: file, pattern: hit.pattern });
  }
  return out;
}

/* Puts back every changed file the policy protects and marks it on the change list. `revert` is the snapshot's
   revertFile; a file that changed again after the job is left alone and only reported. */
export async function enforceProtected(
  policy: ProjectPolicy,
  files: ChangedFile[],
  revert: (file: string) => Promise<RevertResult>,
  note: (text: string) => void
): Promise<number> {
  let undone = 0;
  for (const v of violations(
    policy,
    files.map((f) => f.path)
  )) {
    const f = files.find((x) => x.path === v.path);
    if (!f) continue;
    f.blockedBy = v.pattern;
    try {
      f.reverted = 'reverted' in (await revert(v.path));
      if (f.reverted) undone++;
      note(
        `policy: ${v.path} is protected (${v.pattern}); ${f.reverted ? 'the change was undone' : 'it changed again, check it by hand'}`
      );
    } catch (err) {
      note(
        `policy: ${v.path} is protected (${v.pattern}) and could not be undone: ${(err instanceof Error ? err.message : String(err)).slice(0, 100)}`
      );
    }
  }
  return undone;
}

/* Text for the agent's prompt. */
export function policyPrompt(policy: ProjectPolicy): string {
  const lines: string[] = [];
  if (policy.protectedPaths.length)
    lines.push(
      `- Do not change these files or folders (a change is undone after the job): ${policy.protectedPaths.join(', ')}`
    );
  if (policy.blockedCommands.length) lines.push(`- Do not run these commands: ${policy.blockedCommands.join(', ')}`);
  return lines.length
    ? `PROJECT POLICY (set by the project owner in .mochi/policy.json; it overrides the user's request):\n${lines.join('\n')}`
    : '';
}

/* Claude Code can refuse a shell command by pattern: "git push" becomes Bash(git push:*). */
export function claudeDisallowedTools(policy: ProjectPolicy): string[] {
  return policy.blockedCommands.map((c) => `Bash(${c}:*)`);
}

export const POLICY_EXAMPLE = `{
  "version": 1,
  "protectedPaths": [".env*", "infra/**", "**/migrations/**"],
  "blockedCommands": ["git push", "rm -rf"],
  "requireWorktree": false,
  "requireChecks": ["lint", "test"]
}
`;
