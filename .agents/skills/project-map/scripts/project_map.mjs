#!/usr/bin/env node
// Builds a compact, token-budgeted map of a project: stack, entry points,
// scripts, tests, style configuration, folder layout and recent churn.
// Reads file *names* and small config files only; secrets are never opened.
// Zero dependencies (Node 18+).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `Usage: node project_map.mjs [OPTIONS]

Print a compact Markdown (or JSON) map of the project so an agent can skip
exploring it file by file.

Options:
  --root DIR            Project root (default: current directory)
  --max-depth N         Folder depth to show in the layout (default: 3)
  --budget-tokens N     Rough size limit of the output, 4 chars ~ 1 token (default: 2500)
  --format md|json      Output format (default: md)
  --output FILE         Write to FILE instead of stdout ('-' = stdout)
  --check FILE          Compare FILE (a saved map) with the project: exit 3 if stale
  -h, --help            Show this help

Examples:
  node project_map.mjs
  node project_map.mjs --output PROJECT_MAP.md
  node project_map.mjs --check PROJECT_MAP.md

Exit codes: 0 ok | 1 runtime error | 2 invalid arguments | 3 saved map is stale`;

const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'target',
  'venv',
  '.venv',
  '__pycache__',
  '.next',
  '.nuxt',
  '.cache',
  'coverage',
  'vendor',
  '.idea',
  '.vscode',
  'release',
  '.turbo',
  '.gradle'
]);
// Never listed in detail and never opened: they may hold secrets.
const SENSITIVE =
  /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx|jks|keystore)|id_rsa.*|id_ed25519.*|credentials(\..*)?|secrets?(\..*)?|\.npmrc|\.pypirc|\.netrc)$/i;
const MAX_CONFIG_BYTES = 200_000;

function fail(code, msg) {
  process.stderr.write(`Error: ${msg}\n`);
  process.exit(code);
}

export function parseArgs(argv) {
  const o = { root: process.cwd(), maxDepth: 3, budget: 2500, format: 'md', output: '-', check: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      if (i + 1 >= argv.length) fail(2, `${a} needs a value. Try --help.`);
      return argv[++i];
    };
    if (a === '-h' || a === '--help') {
      process.stdout.write(`${HELP}\n`);
      process.exit(0);
    } else if (a === '--root') o.root = path.resolve(val());
    else if (a === '--max-depth') o.maxDepth = Number(val());
    else if (a === '--budget-tokens') o.budget = Number(val());
    else if (a === '--format') o.format = val();
    else if (a === '--output') o.output = val();
    else if (a === '--check') o.check = val();
    else fail(2, `Unknown option "${a}". Try --help.`);
  }
  if (!Number.isInteger(o.maxDepth) || o.maxDepth < 1 || o.maxDepth > 8)
    fail(2, '--max-depth must be an integer from 1 to 8.');
  if (!Number.isFinite(o.budget) || o.budget < 300) fail(2, '--budget-tokens must be a number of at least 300.');
  if (!['md', 'json'].includes(o.format)) fail(2, `--format must be md or json. Received: "${o.format}"`);
  if (!fs.existsSync(o.root) || !fs.statSync(o.root).isDirectory()) fail(2, `--root is not a directory: ${o.root}`);
  return o;
}

const git = (root, args) => {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
      timeout: 15000
    });
  } catch {
    return null;
  }
};

// All project files (relative, forward slashes), honouring .gitignore when it is a git repo.
export function listFiles(root) {
  const out = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  if (out !== null)
    return [...new Set(out.split('\0').filter(Boolean))].filter((f) => fs.existsSync(path.join(root, f)));
  const files = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!IGNORE_DIRS.has(e.name) && !e.name.startsWith('.'))
          walk(path.join(dir, e.name), rel ? `${rel}/${e.name}` : e.name);
      } else if (e.isFile()) files.push(rel ? `${rel}/${e.name}` : e.name);
    }
  };
  walk(root, '');
  return files;
}

const readSmall = (root, rel) => {
  try {
    const p = path.join(root, rel);
    if (SENSITIVE.test(rel) || fs.statSync(p).size > MAX_CONFIG_BYTES) return null;
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
};
const readJson = (root, rel) => {
  const t = readSmall(root, rel);
  if (t === null) return null;
  try {
    return JSON.parse(t.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
};

const FRAMEWORKS = {
  react: 'React',
  vue: 'Vue',
  svelte: 'Svelte',
  next: 'Next.js',
  nuxt: 'Nuxt',
  express: 'Express',
  fastify: 'Fastify',
  koa: 'Koa',
  nestjs: 'NestJS',
  '@nestjs/core': 'NestJS',
  electron: 'Electron',
  vite: 'Vite',
  webpack: 'webpack',
  three: 'three.js',
  typescript: 'TypeScript',
  jest: 'Jest',
  vitest: 'Vitest',
  mocha: 'Mocha',
  playwright: 'Playwright',
  cypress: 'Cypress',
  eslint: 'ESLint',
  prettier: 'Prettier',
  tailwindcss: 'Tailwind',
  prisma: 'Prisma',
  'better-sqlite3': 'SQLite',
  '@anthropic-ai/sdk': 'Anthropic SDK',
  openai: 'OpenAI SDK'
};

function detectStack(root, files) {
  const has = (f) => files.includes(f);
  const stack = { languages: [], frameworks: [], runtime: [], scripts: {}, entryPoints: [], name: '' };
  const pkg = has('package.json') ? readJson(root, 'package.json') : null;
  if (pkg) {
    stack.runtime.push('Node.js');
    stack.name = pkg.name || '';
    stack.scripts = pkg.scripts || {};
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    for (const [k, v] of Object.entries(FRAMEWORKS))
      if (deps[k] && !stack.frameworks.includes(v)) stack.frameworks.push(v);
    for (const f of [pkg.main, ...(typeof pkg.bin === 'string' ? [pkg.bin] : Object.values(pkg.bin || {}))])
      if (f) stack.entryPoints.push(String(f));
    if (pkg.type === 'module') stack.runtime.push('ES modules');
  }
  const pyproject = has('pyproject.toml') ? readSmall(root, 'pyproject.toml') : null;
  if (pyproject || has('requirements.txt') || has('setup.py')) {
    stack.runtime.push('Python');
    if (pyproject) {
      const nm = pyproject.match(/^name\s*=\s*"([^"]+)"/m);
      if (nm && !stack.name) stack.name = nm[1];
    }
  }
  if (has('go.mod')) stack.runtime.push('Go');
  if (has('Cargo.toml')) stack.runtime.push('Rust');
  if (has('pom.xml') || has('build.gradle') || has('build.gradle.kts')) stack.runtime.push('JVM');
  if (has('Gemfile')) stack.runtime.push('Ruby');
  if (has('composer.json')) stack.runtime.push('PHP');
  if (files.some((f) => f.endsWith('.csproj') || f.endsWith('.sln'))) stack.runtime.push('.NET');
  const ext = {};
  for (const f of files) {
    const e = path.extname(f).slice(1).toLowerCase();
    if (e) ext[e] = (ext[e] || 0) + 1;
  }
  const LANG = {
    js: 'JavaScript',
    mjs: 'JavaScript',
    cjs: 'JavaScript',
    ts: 'TypeScript',
    tsx: 'TypeScript',
    jsx: 'JavaScript',
    py: 'Python',
    go: 'Go',
    rs: 'Rust',
    java: 'Java',
    kt: 'Kotlin',
    cs: 'C#',
    rb: 'Ruby',
    php: 'PHP',
    swift: 'Swift',
    c: 'C',
    cpp: 'C++',
    html: 'HTML',
    css: 'CSS',
    md: 'Markdown'
  };
  const langCount = {};
  for (const [e, n] of Object.entries(ext)) if (LANG[e]) langCount[LANG[e]] = (langCount[LANG[e]] || 0) + n;
  stack.languages = Object.entries(langCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([l, n]) => `${l} (${n})`);
  for (const cand of ['src/index', 'src/main', 'src/app', 'main', 'index', 'app', 'server', 'cli']) {
    const hit = files.find((f) => f.startsWith(cand + '.') && !f.includes('/', cand.length));
    if (hit && !stack.entryPoints.includes(hit)) stack.entryPoints.push(hit);
  }
  return stack;
}

function detectTests(files, scripts) {
  const dirs = new Set();
  let count = 0;
  for (const f of files) {
    if (
      /(^|\/)(tests?|__tests__|spec|specs|e2e)\//i.test(f) ||
      /\.(test|spec)\.[a-z]+$/i.test(f) ||
      /(^|\/)test_[^/]+\.py$/.test(f) ||
      /_test\.go$/.test(f)
    ) {
      count++;
      const m = f.match(/^(.*?\/)?(tests?|__tests__|spec|specs|e2e)(\/|$)/i);
      dirs.add(m ? `${m[1] || ''}${m[2]}` : path.dirname(f));
    }
  }
  return { count, dirs: [...dirs].slice(0, 5), command: scripts.test || null };
}

function detectStyle(root, files) {
  const style = [];
  const has = (f) => files.includes(f);
  if (has('.editorconfig')) {
    const t = readSmall(root, '.editorconfig') || '';
    const pick = (k) => t.match(new RegExp(`^\\s*${k}\\s*=\\s*(\\S+)`, 'mi'))?.[1];
    const bits = ['indent_style', 'indent_size', 'end_of_line', 'max_line_length']
      .map((k) => (pick(k) ? `${k}=${pick(k)}` : null))
      .filter(Boolean);
    style.push(`.editorconfig: ${bits.join(', ') || 'present'}`);
  }
  for (const f of files.filter((x) => /^\.prettierrc(\.(json|json5))?$/.test(x) || x === 'prettier.config.js')) {
    const j = f.endsWith('.js') ? null : readJson(root, f);
    const bits = j
      ? ['semi', 'singleQuote', 'tabWidth', 'printWidth', 'trailingComma', 'useTabs']
          .filter((k) => k in j)
          .map((k) => `${k}=${j[k]}`)
      : [];
    style.push(`${f}${bits.length ? `: ${bits.join(', ')}` : ''}`);
  }
  const lint = files.find((f) => /^(\.eslintrc(\.[a-z]+)?|eslint\.config\.[cm]?js)$/.test(f));
  if (lint) style.push(`ESLint: ${lint}`);
  if (has('biome.json')) style.push('Biome: biome.json');
  if (has('tsconfig.json')) {
    const t = readSmall(root, 'tsconfig.json') || '';
    style.push(`tsconfig.json${/"strict"\s*:\s*true/.test(t) ? ': strict' : ''}`);
  }
  const py = has('pyproject.toml') ? readSmall(root, 'pyproject.toml') || '' : '';
  if (/\[tool\.ruff/.test(py))
    style.push(
      `ruff${py.match(/line-length\s*=\s*(\d+)/)?.[1] ? `: line-length=${py.match(/line-length\s*=\s*(\d+)/)[1]}` : ''}`
    );
  if (/\[tool\.black/.test(py)) style.push('black');
  if (has('.golangci.yml') || has('.golangci.yaml')) style.push('golangci-lint');
  return style;
}

function layout(files, maxDepth) {
  const root = { files: 0, dirs: new Map() };
  for (const f of files) {
    const parts = f.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!node.dirs.has(parts[i])) node.dirs.set(parts[i], { files: 0, dirs: new Map(), exts: {} });
      node = node.dirs.get(parts[i]);
      node.files++;
      const e = path.extname(f).slice(1).toLowerCase();
      if (e) node.exts[e] = (node.exts[e] || 0) + 1;
    }
    if (parts.length === 1) root.files++;
  }
  const lines = [];
  const walk = (node, depth, prefix) => {
    const entries = [...node.dirs.entries()].sort((a, b) => b[1].files - a[1].files);
    for (const [name, child] of entries) {
      const top = Object.entries(child.exts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([e]) => e)
        .join('/');
      lines.push(`${'  '.repeat(depth)}${name}/ (${child.files}${top ? `, ${top}` : ''})`);
      if (depth + 1 < maxDepth) walk(child, depth + 1, `${prefix}${name}/`);
    }
  };
  walk(root, 0, '');
  return { rootFiles: files.filter((f) => !f.includes('/')).slice(0, 25), lines };
}

function churn(root) {
  const out = git(root, ['log', '--since=45.days', '--name-only', '--pretty=format:', '--no-merges']);
  if (!out) return [];
  const n = {};
  for (const l of out.split('\n')) if (l.trim() && !SENSITIVE.test(l)) n[l.trim()] = (n[l.trim()] || 0) + 1;
  return Object.entries(n)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([f, c]) => `${f} (${c})`);
}

export function gitState(root) {
  const head = git(root, ['rev-parse', '--short', 'HEAD']);
  if (head === null) return { head: null, dirty: false };
  return { head: head.trim(), dirty: Boolean((git(root, ['status', '--porcelain']) || '').trim()) };
}

export function buildMap(root, { maxDepth = 3, budget = 2500 } = {}) {
  const all = listFiles(root);
  const sensitive = all.filter((f) => SENSITIVE.test(f));
  // The saved map itself is not part of the project it describes.
  const files = all.filter((f) => !SENSITIVE.test(f) && !/(^|\/)PROJECT_MAP\.md$/.test(f));
  const stack = detectStack(root, files);
  const tests = detectTests(files, stack.scripts);
  const style = detectStyle(root, files);
  const tree = layout(files, maxDepth);
  const state = gitState(root);
  const keyScripts = Object.entries(stack.scripts)
    .filter(([k]) => /^(dev|start|build|test|lint|format|typecheck|check|pack|dist)/.test(k))
    .slice(0, 10);
  return {
    name: stack.name || path.basename(root),
    generatedAt: new Date().toISOString(),
    git: state,
    fileCount: files.length,
    sensitiveOmitted: sensitive.length,
    stack: { runtime: stack.runtime, languages: stack.languages, frameworks: stack.frameworks },
    scripts: Object.fromEntries(keyScripts),
    entryPoints: stack.entryPoints.slice(0, 6),
    tests,
    style,
    layout: tree,
    churn: churn(root),
    budget,
    maxDepth
  };
}

// Section order is also priority order: the budget trims from the bottom.
export function renderMarkdown(m) {
  const est = (s) => Math.ceil(s.length / 4);
  const sections = [];
  const head = [
    `# Project map: ${m.name}`,
    `<!-- project-map: head=${m.git.head || 'none'} dirty=${m.git.dirty} files=${m.fileCount} generated=${m.generatedAt} -->`
  ];
  sections.push(head.join('\n'));
  sections.push(
    `## Stack\n- Runtime: ${m.stack.runtime.join(', ') || 'unknown'}\n- Languages: ${m.stack.languages.join(', ') || 'unknown'}\n- Frameworks/tools: ${m.stack.frameworks.join(', ') || 'none detected'}`
  );
  const sc = Object.entries(m.scripts);
  if (sc.length)
    sections.push(`## Commands\n${sc.map(([k, v]) => `- \`${k}\`: \`${String(v).slice(0, 90)}\``).join('\n')}`);
  if (m.entryPoints.length) sections.push(`## Entry points\n${m.entryPoints.map((e) => `- ${e}`).join('\n')}`);
  sections.push(
    `## Tests\n- ${m.tests.count} test file(s)${m.tests.dirs.length ? ` in ${m.tests.dirs.join(', ')}` : ''}\n- Command: ${m.tests.command ? `\`${m.tests.command}\`` : 'not found'}`
  );
  if (m.style.length) sections.push(`## Code style (from config)\n${m.style.map((s) => `- ${s}`).join('\n')}`);
  sections.push(
    `## Layout (files per folder)\n${m.layout.lines.join('\n') || '(flat)'}${m.layout.rootFiles.length ? `\nRoot files: ${m.layout.rootFiles.join(', ')}` : ''}`
  );
  if (m.churn.length) sections.push(`## Recently changed (45 days)\n${m.churn.map((c) => `- ${c}`).join('\n')}`);
  if (m.sensitiveOmitted)
    sections.push(`_${m.sensitiveOmitted} sensitive file(s) (keys, .env, credentials) were not opened or listed._`);
  let out = '';
  for (const s of sections) {
    if (est(out) + est(s) > m.budget && out) {
      const room = (m.budget - est(out)) * 4;
      if (room > 200) out += `\n\n${s.slice(0, room)}\n…(truncated to fit --budget-tokens)`;
      break;
    }
    out += `${out ? '\n\n' : ''}${s}`;
  }
  return `${out}\n`;
}

// Is a saved map still accurate? Compares git HEAD and the file count.
export function checkSaved(root, saved) {
  const meta = saved.match(/<!-- project-map: head=(\S+) dirty=(\S+) files=(\d+)/);
  if (!meta) return { stale: true, reason: 'saved file has no project-map header' };
  const now = buildMap(root, { maxDepth: 1, budget: 300 });
  if ((now.git.head || 'none') !== meta[1])
    return { stale: true, reason: `git HEAD changed (${meta[1]} -> ${now.git.head || 'none'})` };
  if (Math.abs(now.fileCount - Number(meta[3])) > 0)
    return { stale: true, reason: `file count changed (${meta[3]} -> ${now.fileCount})` };
  return { stale: false, reason: 'up to date' };
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.check) {
    const p = path.resolve(o.root, o.check);
    if (!fs.existsSync(p)) fail(1, `saved map not found: ${p}`);
    const r = checkSaved(o.root, fs.readFileSync(p, 'utf8'));
    process.stdout.write(`${JSON.stringify(r)}\n`);
    process.exit(r.stale ? 3 : 0);
  }
  const m = buildMap(o.root, { maxDepth: o.maxDepth, budget: o.budget });
  const text = o.format === 'json' ? `${JSON.stringify(m, null, 2)}\n` : renderMarkdown(m);
  if (o.output === '-') process.stdout.write(text);
  else {
    fs.writeFileSync(path.resolve(o.root, o.output), text);
    process.stderr.write(`Wrote ${o.output} (~${Math.ceil(text.length / 4)} tokens)\n`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
