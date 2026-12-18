import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ipcMain, shell } from 'electron';
import {
  getChatSizeInfo,
  getWindowPosition,
  moveWindow,
  resetWindowPosition,
  saveWindowPosition,
  setChatFullscreen,
  setChatSize,
  setIgnoreMouse,
  settleWindow
} from '../services/window.service';
import { asFiniteNumber, asRecord } from '../validation/ipc-input';

/* Window position, chat size, mouse pass-through and opening links. */
export function registerWindowIpc(): void {
  ipcMain.on('window:set-ignore-mouse', (_event, ignore: unknown) => setIgnoreMouse(Boolean(ignore)));

  ipcMain.handle('window:get-position', () => getWindowPosition());

  ipcMain.on('window:set-position', (_event, payload: unknown) => {
    const { x, y } = asRecord(payload);
    const nx = asFiniteNumber(x);
    const ny = asFiniteNumber(y);
    if (nx !== null && ny !== null) moveWindow(nx, ny);
  });

  ipcMain.handle('window:save-position', (_event, payload: unknown) => {
    const { x, y } = asRecord(payload);
    const nx = asFiniteNumber(x);
    const ny = asFiniteNumber(y);
    return nx !== null && ny !== null ? saveWindowPosition(nx, ny) : settleWindow();
  });

  ipcMain.handle('window:reset-position', () => resetWindowPosition());

  ipcMain.handle('window:set-chat-size', (_event, payload: unknown) => {
    const { chatHeight, chatWidth, commit } = asRecord(payload);
    return setChatSize({ chatHeight, chatWidth, commit: Boolean(commit) });
  });

  ipcMain.handle('window:set-chat-fullscreen', (_event, enabled: unknown) => setChatFullscreen(Boolean(enabled)));

  ipcMain.handle('window:get-chat-limits', () => getChatSizeInfo());

  ipcMain.handle('shell:open-external', async (_event, url: unknown) => {
    let parsed: URL;
    try {
      parsed = new URL(String(url));
    } catch {
      return false;
    }
    if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) return false;
    try {
      await shell.openExternal(parsed.toString());
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('shell:open-project-file', async (_event, payload: unknown) => {
    const { href, projectPath } = asRecord(payload);
    const resolved = resolveProjectFileLink(href, projectPath);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    const openErr = await shell.openPath(resolved.filePath);
    if (openErr) return { ok: false, error: openErr };
    return { ok: true };
  });

  ipcMain.handle('project:read-file-preview', (_event, payload: unknown) => {
    const { href, projectPath } = asRecord(payload);
    return readProjectFilePreview(href, projectPath);
  });
}

const MAX_PREVIEW_BYTES = 256 * 1024;
const SECRET_FILE_RE =
  /(?:^|[\\/])(?:\.env(?:\.[^\\/]*)?|id_rsa(?:\.pub)?|id_ed25519(?:\.pub)?|.*\.(?:pem|key|p12|pfx))$/i;

export function parseLineAnchor(rawHref: unknown): { startLine: number | null; endLine: number | null } {
  if (typeof rawHref !== 'string') return { startLine: null, endLine: null };
  const hash = rawHref.split('#')[1] || '';
  const m = /^L(\d+)(?:-L?(\d+))?$/i.exec(hash.trim());
  if (!m) return { startLine: null, endLine: null };
  const startLine = Math.max(1, Number(m[1]));
  const endLine = m[2] ? Math.max(startLine, Number(m[2])) : startLine;
  return { startLine, endLine };
}

export interface FilePreviewSuccess {
  ok: true;
  relativePath: string;
  fileName: string;
  content: string;
  lineCount: number;
  truncated: boolean;
  startLine: number | null;
  endLine: number | null;
}

export type FilePreviewResult = FilePreviewSuccess | { ok: false; error: string };

/*
 * Reads a project file safely for the right-hand IDE previewer:
 * enforces project-root containment, blocks secret files, rejects binaries, and caps size to 256 KB.
 */
export function readProjectFilePreview(rawHref: unknown, rawProjectPath: unknown): FilePreviewResult {
  const resolved = resolveProjectFileLink(rawHref, rawProjectPath);
  if (!resolved.ok) return resolved;

  if (SECRET_FILE_RE.test(resolved.filePath)) {
    return { ok: false, error: 'Blocked: secret or key files cannot be previewed in the pane.' };
  }

  let st: fs.Stats;
  try {
    st = fs.statSync(resolved.filePath);
  } catch {
    return { ok: false, error: 'File could not be accessed.' };
  }
  if (!st.isFile()) {
    return { ok: false, error: 'Link points to a folder, not a file.' };
  }

  let buf: Buffer;
  let truncated = false;
  try {
    const fd = fs.openSync(resolved.filePath, 'r');
    try {
      const len = Math.min(st.size, MAX_PREVIEW_BYTES);
      buf = Buffer.alloc(len);
      if (len > 0) fs.readSync(fd, buf, 0, len, 0);
      truncated = st.size > MAX_PREVIEW_BYTES;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return { ok: false, error: 'Could not read file contents.' };
  }

  if (buf.includes(0)) {
    return { ok: false, error: 'Binary file cannot be previewed as text. Use Open External instead.' };
  }

  const content = buf.toString('utf8');
  const rootReal = fs.realpathSync(path.resolve(String(rawProjectPath)));
  const relativePath = path.relative(rootReal, resolved.filePath).replace(/\\/g, '/');
  const { startLine, endLine } = parseLineAnchor(rawHref);
  const lineCount = content ? content.split(/\r?\n/).length : 0;

  return {
    ok: true,
    relativePath,
    fileName: path.basename(resolved.filePath),
    content,
    lineCount,
    truncated,
    startLine,
    endLine
  };
}

export function isAllowedBrowserUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/*
 * Resolves a file:// URL or relative file link from a chat reply strictly inside the active project folder.
 * Rejects path traversal, symlinks escaping the project root, and missing files (OWASP A01).
 */
export function resolveProjectFileLink(
  rawHref: unknown,
  rawProjectPath: unknown
): { ok: true; filePath: string } | { ok: false; error: string } {
  if (typeof rawProjectPath !== 'string' || !rawProjectPath.trim()) {
    return { ok: false, error: 'Select a project folder first to open file links.' };
  }
  if (typeof rawHref !== 'string' || !rawHref.trim() || rawHref.length > 2000) {
    return { ok: false, error: 'Invalid file link.' };
  }
  let rootReal: string;
  try {
    rootReal = fs.realpathSync(path.resolve(rawProjectPath));
  } catch {
    return { ok: false, error: 'Project folder does not exist.' };
  }

  /* Strip #L10-L20 anchor or ?query suffix before resolving on disk. */
  const trimmed = rawHref.trim().split('#')[0].split('?')[0];
  if (!trimmed) return { ok: false, error: 'Invalid file link.' };

  let candidate: string;
  if (/^file:/i.test(trimmed)) {
    try {
      candidate = fileURLToPath(trimmed);
    } catch {
      return { ok: false, error: 'Invalid file:// URL.' };
    }
  } else {
    let decoded = trimmed;
    try {
      decoded = decodeURIComponent(trimmed);
    } catch {
      /* keep raw */
    }
    candidate = path.isAbsolute(decoded) ? path.resolve(decoded) : path.resolve(rootReal, decoded);
  }

  let targetReal: string;
  try {
    targetReal = fs.realpathSync(candidate);
  } catch {
    /* If the model wrote only a bare filename (e.g. "sass.json") or nested subpath without its leading folder,
       search inside the active project root (bounded, skipping node_modules/.git/dist) so old chat links still open. */
    const found =
      !path.isAbsolute(trimmed) && !/^file:/i.test(trimmed) ? findProjectFileBySuffix(rootReal, trimmed) : null;
    if (!found) {
      return { ok: false, error: `File not found in project: ${path.basename(candidate)}` };
    }
    targetReal = found;
  }

  const rel = path.relative(rootReal, targetReal);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return { ok: false, error: 'Blocked: file link points outside the active project folder.' };
  }
  return { ok: true, filePath: targetReal };
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'dist-electron', 'release', 'temp', 'coverage', '.next']);

function findProjectFileBySuffix(rootReal: string, rawSuffix: string): string | null {
  const normSuffix = rawSuffix
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .toLowerCase();
  if (!normSuffix || normSuffix.includes('..')) return null;

  const queue: string[] = [rootReal];
  let visited = 0;
  const MAX_VISITED = 2000;

  while (queue.length > 0 && visited < MAX_VISITED) {
    const dir = queue.shift() as string;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      visited += 1;
      if (visited > MAX_VISITED) break;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) queue.push(full);
      } else if (entry.isFile()) {
        const rel = path.relative(rootReal, full).replace(/\\/g, '/').toLowerCase();
        if (rel === normSuffix || rel.endsWith(`/${normSuffix}`)) {
          try {
            return fs.realpathSync(full);
          } catch {
            return null;
          }
        }
      }
    }
  }
  return null;
}
