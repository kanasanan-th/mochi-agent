import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Workspace } from '../../types/chat.types';

// ---------------------------------------------------------------------------
// Project scope. The agent may only work inside <project>/<scope>.
// ---------------------------------------------------------------------------
export const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'target',
  'coverage',
  'venv',
  '__pycache__',
  'vendor'
]);

function isDirectory(p: string): boolean {
  try {
    return fs.existsSync(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function isInside(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// Returns { root, cwd, scope } with cwd guaranteed to be inside root.
export function resolveWorkspace(projectPath?: string | null, scopePath: string = ''): Workspace {
  if (!projectPath || !isDirectory(projectPath)) {
    const fallback = path.join(os.tmpdir(), 'mochi-no-project');
    try {
      fs.mkdirSync(fallback, { recursive: true });
    } catch {}
    return { root: null, cwd: fallback, scope: '' };
  }

  let root: string;
  try {
    root = fs.realpathSync.native(path.resolve(projectPath));
  } catch {
    root = path.resolve(projectPath);
  }

  let cwd = root;
  let scope = '';
  if (scopePath && typeof scopePath === 'string') {
    try {
      const candidate = fs.realpathSync.native(path.resolve(root, scopePath));
      if (isDirectory(candidate) && isInside(root, candidate)) {
        cwd = candidate;
        scope = path.relative(root, candidate).replace(/\\/g, '/');
      }
    } catch {}
  }
  return { root, cwd, scope };
}

export function listScopes(projectPath?: string | null): string[] {
  const scopes = [''];
  if (!projectPath || !isDirectory(projectPath)) return scopes;

  const readDirs = (dir: string): string[] => {
    try {
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !IGNORED_DIRS.has(d.name))
        .map((d) => d.name)
        .sort((a, b) => a.localeCompare(b));
    } catch {
      return [];
    }
  };

  for (const name of readDirs(projectPath)) {
    scopes.push(name);
    if (['src', 'packages', 'apps', 'services', 'libs'].includes(name)) {
      for (const child of readDirs(path.join(projectPath, name)).slice(0, 20)) {
        scopes.push(`${name}/${child}`);
      }
    }
    if (scopes.length >= 60) break;
  }
  return scopes;
}
