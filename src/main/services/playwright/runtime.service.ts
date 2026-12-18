import fs from 'node:fs';
import path from 'node:path';
import type {
  PwBrowserChannel,
  PwProjectSyncResult,
  PwRuntimeStatus,
  PwSyncedTestFile
} from '../../../shared/types/playwright';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'dist-electron', 'release', 'build', '.next', 'coverage']);
const CONFIG_CANDIDATES = [
  'playwright.config.ts',
  'playwright.config.js',
  'playwright.config.mjs',
  'playwright.config.cjs'
];
const E2E_SCRIPT_KEYS = ['test:e2e', 'test:pw', 'test:playwright', 'e2e'];
const MAX_SCAN_DEPTH = 4;
const MAX_SYNC_FILES = 80;

const EDGE_PATHS_WIN = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];

const CHROME_PATHS_WIN = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
];

const EDGE_PATHS_MAC = ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
const CHROME_PATHS_MAC = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

function anyPathExists(paths: string[]): boolean {
  return paths.some((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
}

function hasPlaywrightChromiumCache(): boolean {
  const localApp = process.env.LOCALAPPDATA || '';
  const home = process.env.HOME || process.env.USERPROFILE || '';
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH || '',
    localApp ? path.join(localApp, 'ms-playwright') : '',
    home ? path.join(home, '.cache', 'ms-playwright') : '',
    home ? path.join(home, 'Library', 'Caches', 'ms-playwright') : ''
  ].filter(Boolean);

  for (const root of roots) {
    try {
      if (!fs.existsSync(root)) continue;
      const entries = fs.readdirSync(root);
      if (entries.some((e) => e.startsWith('chromium-'))) return true;
    } catch {
      /* ignore unreadable cache dirs */
    }
  }
  return false;
}

export function detectPlaywrightRuntime(projectPath?: string): PwRuntimeStatus {
  const availableChannels: PwBrowserChannel[] = [];
  if (process.platform === 'win32') {
    if (anyPathExists(EDGE_PATHS_WIN)) availableChannels.push('msedge');
    if (anyPathExists(CHROME_PATHS_WIN)) availableChannels.push('chrome');
  } else if (process.platform === 'darwin') {
    if (anyPathExists(EDGE_PATHS_MAC)) availableChannels.push('msedge');
    if (anyPathExists(CHROME_PATHS_MAC)) availableChannels.push('chrome');
  } else {
    if (anyPathExists(['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'])) availableChannels.push('msedge');
    if (anyPathExists(['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'])) {
      availableChannels.push('chrome');
    }
  }
  if (hasPlaywrightChromiumCache()) availableChannels.push('chromium');

  let hasPlaywrightPkg = false;
  let hasPlaywrightTestPkg = false;
  const checkRoots = [projectPath, process.cwd()].filter((v): v is string => Boolean(v));
  for (const root of checkRoots) {
    try {
      if (fs.existsSync(path.join(root, 'node_modules', 'playwright'))) hasPlaywrightPkg = true;
      if (fs.existsSync(path.join(root, 'node_modules', '@playwright', 'test'))) hasPlaywrightTestPkg = true;
    } catch {
      /* ignore */
    }
  }

  return {
    availableChannels,
    recommendedChannel: availableChannels[0] ?? null,
    hasPlaywrightPkg,
    hasPlaywrightTestPkg
  };
}

function classifyTestFile(relPath: string): PwSyncedTestFile['source'] | null {
  const lower = relPath.toLowerCase();
  if (/\.e2e\.(ts|js|mjs|cjs)$/.test(lower)) return 'e2e';
  if (/\.spec\.(ts|js|mjs|cjs)$/.test(lower)) return 'spec';
  if (
    (lower.startsWith('e2e/') || lower.startsWith('test/e2e/') || lower.startsWith('tests/e2e/')) &&
    /\.test\.(ts|js|mjs)$/.test(lower)
  ) {
    return 'project';
  }
  return null;
}

function scanTestFiles(root: string, dir: string, depth: number, out: PwSyncedTestFile[]): void {
  if (depth > MAX_SCAN_DEPTH || out.length >= MAX_SYNC_FILES) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (out.length >= MAX_SYNC_FILES) break;
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      scanTestFiles(root, full, depth + 1, out);
    } else if (entry.isFile()) {
      const rel = path.relative(root, full).replace(/\\/g, '/');
      const source = classifyTestFile(rel);
      if (source) {
        out.push({ relativePath: rel, name: entry.name, source });
      }
    }
  }
}

export function syncProjectTests(projectPath: string): PwProjectSyncResult {
  const syncedAt = Date.now();
  if (!projectPath || !fs.existsSync(projectPath)) {
    return {
      ok: false,
      projectPath: projectPath || '',
      hasPlaywrightConfig: false,
      configFile: null,
      e2eScript: null,
      files: [],
      syncedAt,
      error: 'Project folder not found'
    };
  }

  const root = path.resolve(projectPath);
  let configFile: string | null = null;
  for (const candidate of CONFIG_CANDIDATES) {
    if (fs.existsSync(path.join(root, candidate))) {
      configFile = candidate;
      break;
    }
  }

  let e2eScript: string | null = null;
  const pkgPath = path.join(root, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { scripts?: Record<string, unknown> };
      const scripts = parsed.scripts && typeof parsed.scripts === 'object' ? parsed.scripts : {};
      for (const key of E2E_SCRIPT_KEYS) {
        if (typeof scripts[key] === 'string' && scripts[key].trim().length > 0) {
          e2eScript = key;
          break;
        }
      }
    } catch {
      /* ignore malformed package.json */
    }
  }

  const files: PwSyncedTestFile[] = [];
  scanTestFiles(root, root, 0, files);

  return {
    ok: true,
    projectPath: root,
    hasPlaywrightConfig: Boolean(configFile),
    configFile,
    e2eScript,
    files,
    syncedAt
  };
}
