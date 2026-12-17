import fs from 'fs';
import path from 'path';
import { IGNORED_DIRS } from './chat/workspace.service';
import { findMentions, MENTION_LIMIT } from '../../shared/mentions';

/* The files and folders under a working folder, for the "@" menu and for telling the agent what each "@name" is.
   Everything stays inside the folder: symbolic links and junctions are never followed or listed, ".." and absolute
   paths are refused, and what is returned is always a path relative to the folder. */

export type PathKind = 'file' | 'dir';
export type ResolvedKind = PathKind | 'missing' | 'outside';

export interface PathEntry {
  path: string;
  kind: PathKind;
}
export interface ResolvedPath {
  path: string;
  kind: ResolvedKind;
}

export const PATH_LIMITS = {
  scan: 5000,
  results: 40,
  query: 120,
  depth: 10,
  resolve: MENTION_LIMIT,
  pathLength: 300,
  cacheMs: 30_000
} as const;

const SKIP_DIRS = new Set([...IGNORED_DIRS, '.git', '.hg', '.svn']);

interface Scan {
  at: number;
  entries: PathEntry[];
  truncated: boolean;
}
const cache = new Map<string, Scan>();

export function clearPathCache(): void {
  cache.clear();
}

/* Breadth-first, so shallow paths come first when the folder is bigger than the scan limit. */
export function scanFolder(root: string, now = Date.now()): Scan {
  const hit = cache.get(root);
  if (hit && now - hit.at < PATH_LIMITS.cacheMs) return hit;
  const entries: PathEntry[] = [];
  let truncated = false;
  let level: string[] = [''];
  for (let depth = 0; depth < PATH_LIMITS.depth && level.length && !truncated; depth++) {
    const next: string[] = [];
    for (const rel of level) {
      let list: fs.Dirent[];
      try {
        list = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
      } catch {
        continue;
      }
      list.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
      for (const e of list) {
        if (e.isSymbolicLink()) continue;
        const relPath = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (SKIP_DIRS.has(e.name)) continue;
          entries.push({ path: `${relPath}/`, kind: 'dir' });
          next.push(relPath);
        } else if (e.isFile()) {
          entries.push({ path: relPath, kind: 'file' });
        }
        if (entries.length >= PATH_LIMITS.scan) {
          truncated = true;
          break;
        }
      }
      if (truncated) break;
    }
    level = next;
  }
  const scan = { at: now, entries, truncated };
  cache.set(root, scan);
  return scan;
}

/* How well `q` matches `p`: a file name beats a folder in the middle of the path, a run of letters beats scattered
   ones. 0 means no match. */
function score(p: string, q: string): number {
  const lower = p.toLowerCase();
  const base = lower.replace(/\/$/, '').split('/').pop() ?? lower;
  if (base === q) return 100;
  if (base.startsWith(q)) return 80;
  if (base.includes(q)) return 60;
  if (lower.includes(q)) return 40;
  let at = 0;
  let run = 0;
  let best = 0;
  for (const ch of q) {
    const i = lower.indexOf(ch, at);
    if (i < 0) return 0;
    run = i === at ? run + 1 : 1;
    best = Math.max(best, run);
    at = i + 1;
  }
  return 10 + Math.min(best, 9);
}

export function searchPaths(root: string, query: string, limit: number = PATH_LIMITS.results): PathEntry[] {
  const q = String(query ?? '')
    .slice(0, PATH_LIMITS.query)
    .replace(/\\/g, '/')
    .replace(/^@/, '')
    .replace(/^\.\//, '')
    .trim()
    .toLowerCase();
  const max = Math.max(1, Math.min(limit, PATH_LIMITS.results));
  const { entries } = scanFolder(root);
  if (!q) return entries.filter((e) => !e.path.replace(/\/$/, '').includes('/')).slice(0, max);
  return entries
    .map((e) => ({ e, s: score(e.path, q) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.e.path.length - b.e.path.length || a.e.path.localeCompare(b.e.path))
    .slice(0, max)
    .map((x) => x.e);
}

/* What each typed path is: a file, a folder, missing, or outside the folder (".." , an absolute path, a link that
   leads out). "outside" is also returned for anything odd, so nothing is revealed about the rest of the disk. */
export function resolvePaths(root: string, paths: unknown): ResolvedPath[] {
  const list = Array.isArray(paths)
    ? paths.filter((p): p is string => typeof p === 'string').slice(0, PATH_LIMITS.resolve)
    : [];
  let realRoot: string;
  try {
    realRoot = fs.realpathSync.native(root);
  } catch {
    return list.map((p) => ({ path: p.slice(0, PATH_LIMITS.pathLength), kind: 'outside' as const }));
  }
  return list.map((raw) => {
    const clean = raw.slice(0, PATH_LIMITS.pathLength);
    const normal = clean.replace(/\\/g, '/').replace(/^\.\//, '');
    if (
      !normal ||
      normal.includes('\0') ||
      path.isAbsolute(normal) ||
      /^[A-Za-z]:/.test(normal) ||
      normal.split('/').includes('..')
    ) {
      return { path: clean, kind: 'outside' as const };
    }
    const full = path.resolve(realRoot, normal);
    try {
      const real = fs.realpathSync.native(full);
      const rel = path.relative(realRoot, real);
      if (rel.startsWith('..') || path.isAbsolute(rel)) return { path: clean, kind: 'outside' as const };
      const st = fs.statSync(real);
      if (normal.endsWith('/') && !st.isDirectory()) return { path: clean, kind: 'missing' as const };
      return {
        path: clean,
        kind: st.isDirectory() ? ('dir' as const) : st.isFile() ? ('file' as const) : ('missing' as const)
      };
    } catch {
      return { path: clean, kind: 'missing' as const };
    }
  });
}

/* The line added after the user's message when it contains @paths, so the agent knows what they mean. Empty when
   there is none. Only names that exist are described as files or folders; the rest are listed as not found. */
export function describeMentions(root: string, text: string): string {
  const mentions = findMentions(text);
  if (!mentions.length) return '';
  const unique = [...new Set(mentions.map((m) => m.path))];
  const resolved = resolvePaths(root, unique);
  const found = resolved.filter((r) => r.kind === 'file' || r.kind === 'dir');
  const missing = resolved.filter((r) => r.kind === 'missing' || r.kind === 'outside');
  const parts: string[] = [];
  if (found.length) parts.push(found.map((r) => `${r.path} (${r.kind === 'dir' ? 'folder' : 'file'})`).join(', '));
  const note = found.length
    ? `in the message above, @names are paths relative to the working folder: ${parts[0]}`
    : 'the message above has @names, but none exists in the working folder';
  const tail = missing.length ? `. Not found: ${missing.map((r) => r.path).join(', ')}` : '';
  return `[Mochi: ${note}${tail}]`;
}
