/* Checks the text of .mochi/policy.json. Anything unknown or malformed is an error: a policy that is half understood
   must not be half applied. */
import type { ProjectPolicy } from '../types/policy.types';

export const POLICY_LIMITS = {
  fileBytes: 20_000,
  patterns: 100,
  patternChars: 200,
  commands: 50,
  commandChars: 100,
  checks: 10
} as const;
export const DEFAULT_POLICY: ProjectPolicy = {
  version: 1,
  protectedPaths: [],
  blockedCommands: [],
  requireWorktree: false,
  requireChecks: []
};

const KNOWN = new Set(['version', 'protectedPaths', 'blockedCommands', 'requireWorktree', 'requireChecks']);
/* A script name: letters, digits and : _ - only (the same rule the runner uses). */
const CHECK_RE = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,40}$/;
/* A pattern is a relative path with * ? ** wildcards; no way to climb out of the project. */
const PATTERN_RE = /^[^:"<>|]+$/;
const hasControl = (s: string): boolean => [...s].some((ch) => ch.charCodeAt(0) < 32);
const COMMAND_RE = /^[A-Za-z0-9][A-Za-z0-9 ._:/=-]*$/;

export function normalizePattern(raw: string): string | null {
  let p = raw.trim().replace(/\\/g, '/');
  if (p.startsWith('./')) p = p.slice(2);
  if (!p || p.length > POLICY_LIMITS.patternChars || p.startsWith('/') || !PATTERN_RE.test(p) || hasControl(p))
    return null;
  if (p.split('/').some((seg) => seg === '..')) return null;
  return p;
}

export type PolicyParse = { ok: true; policy: ProjectPolicy } | { ok: false; error: string };

export function parsePolicy(text: string): PolicyParse {
  if (Buffer.byteLength(text, 'utf8') > POLICY_LIMITS.fileBytes)
    return { ok: false, error: 'policy.json is too large' };
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { ok: false, error: 'policy.json is not valid JSON' };
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data))
    return { ok: false, error: 'policy.json must be an object' };
  const obj = data as Record<string, unknown>;
  for (const key of Object.keys(obj))
    if (!KNOWN.has(key)) return { ok: false, error: `unknown field "${key.slice(0, 40)}"` };
  if (obj.version !== 1) return { ok: false, error: 'version must be 1' };

  const list = (key: string, max: number, each: (s: string) => string | null): string[] | string => {
    const v = obj[key];
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.length > max) return `${key} must be a list of at most ${max} items`;
    const out: string[] = [];
    for (const item of v) {
      const clean = typeof item === 'string' ? each(item) : null;
      if (clean === null) return `${key} has an item that is not allowed: ${JSON.stringify(item).slice(0, 60)}`;
      if (!out.includes(clean)) out.push(clean);
    }
    return out;
  };
  const paths = list('protectedPaths', POLICY_LIMITS.patterns, normalizePattern);
  if (typeof paths === 'string') return { ok: false, error: paths };
  const commands = list('blockedCommands', POLICY_LIMITS.commands, (s) => {
    const c = s.trim().replace(/\s+/g, ' ');
    return c && c.length <= POLICY_LIMITS.commandChars && COMMAND_RE.test(c) ? c : null;
  });
  if (typeof commands === 'string') return { ok: false, error: commands };
  const checks = list('requireChecks', POLICY_LIMITS.checks, (s) => (CHECK_RE.test(s.trim()) ? s.trim() : null));
  if (typeof checks === 'string') return { ok: false, error: checks };
  if (obj.requireWorktree !== undefined && typeof obj.requireWorktree !== 'boolean')
    return { ok: false, error: 'requireWorktree must be true or false' };
  return {
    ok: true,
    policy: {
      version: 1,
      protectedPaths: paths,
      blockedCommands: commands,
      requireWorktree: obj.requireWorktree === true,
      requireChecks: checks
    }
  };
}
