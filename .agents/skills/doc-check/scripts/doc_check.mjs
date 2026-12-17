#!/usr/bin/env node
// Doc check: do the project's documents still match the code? Read-only.
// Usage: node doc_check.mjs [--root DIR] [--docs FILE ...] [--ignore PATTERN ...] [--feature-doc FILE]
//                           [--git] [--since REF] [--format md|json] [--fail-on error|warn|none]
// Exit codes: 0 ok, 1 findings at or above --fail-on, 2 usage error.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HELP = `Doc check: documents vs the code.

Usage: node doc_check.mjs [options]

Options:
  --root DIR          Project root (default: current directory)
  --docs FILE         Document to read (repeatable; default: *.md in the root and docs/, .github/*.md, agent pointer files)
  --ignore PATTERN    Path prefix or /regex/ to skip in path checks (repeatable); also from doc-check.config.json
  --feature-doc FILE  Feature table to check for "done" rows without tests (default: FEATURE.md; "none" skips)
  --git               Also compare source changes in git with the documents
  --since REF         With --git: compare changes since this git ref (default: working tree only)
  --format md|json    Report format (default: md)
  --fail-on LEVEL     Exit 1 when a finding of this level or worse exists: error (default), warn, none
  --help              Show this help

Checks: path-missing, link-broken, npm-script-missing (errors); feature-no-test, doc-not-updated,
stale-name (warnings); placeholder-path (info).
`;

const GENERATED = new Set(['node_modules', 'dist', 'dist-electron', 'release', '.git', 'coverage', 'build', 'out']);
const NO_PATH_DOCS = /^(CHANGELOG|PROJECT_MAP)\.md$/i;
const FILE_EXT = /\.(md|ts|tsx|js|mjs|cjs|json|css|html|yml|yaml|toml|py|glb|svg|png|sqlite)$/i;
const NPM_NOT_SCRIPTS = new Set([
  'install',
  'i',
  'ci',
  'audit',
  'pack',
  'publish',
  'version',
  'init',
  'ls',
  'list',
  'view',
  'update',
  'uninstall',
  'exec',
  'run',
  'config',
  'prefix',
  'root',
  'bin',
  'help',
  'link',
  'login',
  'whoami',
  'outdated',
  'prune',
  'rebuild',
  'cache',
  'fund'
]);

/* ---------------------------------------------------------------- helpers */

const rel = (root, p) => path.relative(root, p).split(path.sep).join('/');
const exists = (p) => fs.existsSync(p);
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const read = (p) => {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
};
const norm = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[-_.\s]/g, '');

export function findDocs(root, explicit = []) {
  if (explicit.length) return explicit.map((d) => path.resolve(root, d)).filter(exists);
  const out = new Set();
  const addMd = (dir) => {
    if (!isDir(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true }))
      if (e.isFile() && /\.md$/i.test(e.name)) out.add(path.join(dir, e.name));
  };
  addMd(root);
  addMd(path.join(root, 'docs'));
  addMd(path.join(root, '.github'));
  const rules = path.join(root, '.cursor', 'rules');
  if (isDir(rules)) for (const e of fs.readdirSync(rules)) if (/\.mdc$/.test(e)) out.add(path.join(rules, e));
  return [...out].sort();
}

function workflowFiles(root) {
  const dir = path.join(root, '.github', 'workflows');
  return isDir(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => /\.ya?ml$/.test(f))
        .map((f) => path.join(dir, f))
    : [];
}

function listFiles(dir, accept, depth = 0, out = []) {
  if (depth > 6 || !isDir(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (GENERATED.has(e.name) || e.name.startsWith('.git')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(full, accept, depth + 1, out);
    else if (accept(e.name)) out.push(full);
  }
  return out;
}

function ignored(p, patterns) {
  const path1 = p.replace(/\/+$/, '');
  return patterns.some((pat) => {
    const m = /^\/(.+)\/$/.exec(pat);
    if (m) return new RegExp(m[1]).test(path1);
    const base = pat.replace(/\/+$/, '');
    return path1 === base || path1.startsWith(`${base}/`);
  });
}

/* ------------------------------------------------------------------ paths */

/* Candidate repo paths in a document: [{ text, line }]. Only inline code and code-fence tokens are read. */
export function extractPaths(markdown, topLevel) {
  const out = [];
  const lines = markdown.split(/\r?\n/);
  let fence = false;
  const consider = (token, line) => {
    let t = token.trim().replace(/^[("'`]+|[)"'`,;:.]+$/g, '');
    t = t.replace(/:\d+(?::\d+)?$/, '').replace(/#.*$/, '');
    if (!t || /[*{}<>=|]|\.\.\.|:\/\/|^[~/$@%\\]/.test(t) || /^[A-Za-z]:[\\/]/.test(t)) return;
    if (t.includes('/')) {
      const dots = /^(\.\.?\/)+/.exec(t);
      const first = t.replace(/^(\.\.?\/)+/, '').split('/')[0];
      if (dots || topLevel.has(first)) out.push({ text: t, line });
    } else if (
      /^[A-Z][\w.-]*\.md$/.test(t) ||
      /^(package\.json|tsconfig[\w.]*\.json|eslint\.config\.mjs|vite\.config\.\w+|\.prettierrc\.json)$/.test(t)
    ) {
      out.push({ text: t, line });
    }
  };
  lines.forEach((raw, i) => {
    if (/^\s*```/.test(raw)) {
      fence = !fence;
      return;
    }
    if (fence) {
      for (const tok of raw.split(/\s+/)) consider(tok, i + 1);
      return;
    }
    for (const m of raw.matchAll(/`([^`\n]+)`/g)) {
      const body = m[1];
      if (/\s/.test(body.trim())) for (const tok of body.split(/\s+/)) consider(tok, i + 1);
      else consider(body, i + 1);
    }
  });
  return out;
}

function checkPaths(ctx) {
  const findings = [];
  const topLevel = new Set(fs.readdirSync(ctx.root));
  for (const doc of ctx.docs) {
    const name = path.basename(doc);
    if (NO_PATH_DOCS.test(name)) continue;
    const text = read(doc);
    if (text === null) continue;
    for (const { text: t, line } of extractPaths(text, topLevel)) {
      const clean = t.replace(/^(\.\/)+/, '');
      const base = /^\.\.?\//.test(t) ? path.resolve(path.dirname(doc), t) : path.join(ctx.root, clean);
      const relPath = rel(ctx.root, base);
      if (relPath.startsWith('..') || GENERATED.has(relPath.split('/')[0]) || ignored(relPath, ctx.ignore)) continue;
      const wantsDir = t.endsWith('/');
      const target = base.replace(/[\\/]+$/, '');
      if (!exists(target) || (wantsDir && !isDir(target))) {
        findings.push({
          level: 'error',
          check: 'path-missing',
          file: rel(ctx.root, doc),
          line,
          message: `\`${t}\` does not exist`
        });
      }
    }
  }
  return findings;
}

/* ------------------------------------------------------------------ links */

function checkLinks(ctx) {
  const findings = [];
  for (const doc of ctx.docs) {
    if (!/\.md$/i.test(doc)) continue;
    const text = read(doc);
    if (text === null) continue;
    let fence = false;
    text.split(/\r?\n/).forEach((raw, i) => {
      if (/^\s*```/.test(raw)) {
        fence = !fence;
        return;
      }
      if (fence) return;
      for (const m of raw.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
        let target = m[1];
        if (/^(https?:|mailto:|#|tel:)/i.test(target)) continue;
        target = decodeURIComponent(target.replace(/[?#].*$/, ''));
        if (!target) continue;
        const full = path.resolve(path.dirname(doc), target);
        if (!exists(full))
          findings.push({
            level: 'error',
            check: 'link-broken',
            file: rel(ctx.root, doc),
            line: i + 1,
            message: `link target \`${m[1]}\` does not exist`
          });
      }
    });
  }
  return findings;
}

/* -------------------------------------------------------------- npm scripts */

function checkScripts(ctx) {
  const pkg = read(path.join(ctx.root, 'package.json'));
  if (pkg === null) return [];
  let scripts = {};
  try {
    scripts = JSON.parse(pkg).scripts || {};
  } catch {
    return [
      { level: 'error', check: 'npm-script-missing', file: 'package.json', message: 'package.json is not valid JSON' }
    ];
  }
  const findings = [];
  const seen = new Set();
  for (const file of [...ctx.docs, ...workflowFiles(ctx.root)]) {
    const text = read(file);
    if (text === null) continue;
    if (NO_PATH_DOCS.test(path.basename(file))) continue;
    text.split(/\r?\n/).forEach((raw, i) => {
      const used = [];
      for (const m of raw.matchAll(/\bnpm run(?:-script)?\s+([\w:.-]+)/g)) used.push(m[1]);
      for (const m of raw.matchAll(/\bnpm (test|start|stop|restart)\b/g)) used.push(m[1]);
      for (const name of used) {
        if (NPM_NOT_SCRIPTS.has(name) || name === '--') continue;
        if (scripts[name] !== undefined) continue;
        const k = `${rel(ctx.root, file)}:${name}`;
        if (seen.has(k)) continue;
        seen.add(k);
        findings.push({
          level: 'error',
          check: 'npm-script-missing',
          file: rel(ctx.root, file),
          line: i + 1,
          message: `\`npm run ${name}\` is not defined in package.json`
        });
      }
    });
  }
  return { findings, scripts };
}

/* ----------------------------------------------------------- feature table */

export function parseFeatureTable(markdown) {
  const rows = [];
  const lines = markdown.split(/\r?\n/);
  let header = null;
  lines.forEach((raw, i) => {
    if (!/^\s*\|/.test(raw)) {
      header = null;
      return;
    }
    const cells = raw
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim());
    if (/^[-: ]+$/.test(cells.join(''))) return;
    if (!header) {
      if (cells.some((c) => /^(status|สถานะ)$/i.test(c))) header = cells;
      return;
    }
    const status = header.findIndex((c) => /^(status|สถานะ)$/i.test(c));
    rows.push({
      name: cells[0],
      status: (cells[status] || '').toLowerCase(),
      criteria: cells[cells.length - 1] || '',
      line: i + 1
    });
  });
  return rows;
}

function checkFeatures(ctx, scripts) {
  if (!ctx.featureDoc) return [];
  const file = path.resolve(ctx.root, ctx.featureDoc);
  const text = read(file);
  if (text === null) return [];
  const tests = listFiles(ctx.root, (n) => /\.(test|spec|e2e)\.[cm]?[jt]sx?$/.test(n)).map((p) =>
    norm(path.basename(p))
  );
  const findings = [];
  for (const row of parseFeatureTable(text)) {
    if (row.status !== 'done') continue;
    const names = new Set();
    for (const m of row.criteria.matchAll(/`([^`]+)`/g)) {
      const t = m[1].trim();
      if (/^npm run\s+/.test(t)) {
        const s = t.replace(/^npm run\s+/, '');
        if (scripts && scripts[s] !== undefined) names.add(`#script:${s}`);
        continue;
      }
      if (/\s/.test(t) || t.startsWith('-') || t.startsWith('/')) continue;
      names.add(t);
    }
    const at = { file: rel(ctx.root, file), line: row.line };
    if (!names.size) {
      findings.push({
        level: 'warn',
        check: 'feature-no-test',
        ...at,
        message: `"${row.name}" is marked done but its success criteria name no test or script`
      });
      continue;
    }
    const ok = [...names].some((n) => n.startsWith('#script:') || tests.some((t) => t.includes(norm(n))));
    if (!ok)
      findings.push({
        level: 'warn',
        check: 'feature-no-test',
        ...at,
        message: `"${row.name}" is marked done but no test file matches ${[...names].map((n) => `\`${n}\``).join(', ')}`
      });
  }
  return findings;
}

/* --------------------------------------------------------------------- git */

function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 15000 });
  return r.status === 0 ? r.stdout : null;
}

function checkGit(ctx) {
  const findings = [];
  const status = git(ctx.root, ['status', '--porcelain']);
  if (status === null)
    return [
      {
        level: 'info',
        check: 'doc-not-updated',
        file: '',
        message: 'not a git repository or git is unavailable: --git checks skipped'
      }
    ];
  const changed = status
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => l.slice(3).replace(/^"|"$/g, '').split(' -> ').pop());
  let diffNames = [];
  if (ctx.since) {
    const out = git(ctx.root, ['diff', '--name-status', '-M', `${ctx.since}..HEAD`]);
    if (out) diffNames = out.split(/\r?\n/).filter(Boolean);
  }
  const all = [...changed, ...diffNames.map((l) => l.split('\t').pop() || '')];
  const src = all.filter((p) => /^(src|electron|lib|app|server)\//.test(p));
  const docs = all.filter((p) => /\.mdc?$/i.test(p));
  if (src.length && !docs.length) {
    findings.push({
      level: 'warn',
      check: 'doc-not-updated',
      file: '',
      message: `${src.length} source file(s) changed (e.g. ${src.slice(0, 3).join(', ')}) but no document changed`
    });
  }
  /* names that were renamed or deleted must not live on in the documents */
  const gone = new Set();
  const nameStatus = [
    git(ctx.root, ['diff', '--name-status', '-M', 'HEAD']),
    ctx.since ? git(ctx.root, ['diff', '--name-status', '-M', `${ctx.since}..HEAD`]) : null
  ]
    .filter(Boolean)
    .join('\n');
  for (const l of nameStatus.split(/\r?\n/).filter(Boolean)) {
    const parts = l.split('\t');
    if (parts[0].startsWith('R') || parts[0] === 'D') {
      const base = path
        .basename(parts[1])
        .replace(/\.[^.]+$/, '')
        .replace(/\.(service|repository|test|ipc)$/, '');
      const nb = parts[0].startsWith('R')
        ? path
            .basename(parts[2])
            .replace(/\.[^.]+$/, '')
            .replace(/\.(service|repository|test|ipc)$/, '')
        : '';
      if (base.length > 4 && base !== nb) gone.add(base);
    }
  }
  for (const doc of ctx.docs) {
    if (NO_PATH_DOCS.test(path.basename(doc))) continue;
    const text = read(doc);
    if (text === null) continue;
    text.split(/\r?\n/).forEach((raw, i) => {
      for (const m of raw.matchAll(/`([^`\n]+)`/g)) {
        for (const name of gone) {
          if (new RegExp(`(^|[/\\s])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\.|$|\\s|/)`).test(m[1])) {
            findings.push({
              level: 'warn',
              check: 'stale-name',
              file: rel(ctx.root, doc),
              line: i + 1,
              message: `\`${m[1]}\` mentions "${name}", which was renamed or removed`
            });
          }
        }
      }
    });
  }
  return findings;
}

/* ------------------------------------------------------------------ driver */

export function analyse(root, options = {}) {
  const config = (() => {
    try {
      return JSON.parse(read(path.join(root, 'doc-check.config.json')) || '{}');
    } catch {
      return {};
    }
  })();
  const ctx = {
    root,
    docs: findDocs(root, options.docs?.length ? options.docs : config.docs || []),
    ignore: [...(config.ignore || []), ...(options.ignore || [])],
    featureDoc: options.featureDoc === 'none' ? null : options.featureDoc || config.featureDoc || 'FEATURE.md',
    since: options.since || null
  };
  const findings = [...checkPaths(ctx), ...checkLinks(ctx)];
  const sc = checkScripts(ctx);
  findings.push(...(Array.isArray(sc) ? sc : sc.findings));
  findings.push(...checkFeatures(ctx, Array.isArray(sc) ? {} : sc.scripts));
  if (options.git) findings.push(...checkGit(ctx));
  return { findings, docs: ctx.docs.map((d) => rel(root, d)) };
}

const ORDER = { error: 0, warn: 1, info: 2 };

export function renderMarkdown(result) {
  const by = (l) => result.findings.filter((f) => f.level === l);
  const lines = [
    '# Doc check',
    '',
    `Read ${result.docs.length} document(s).`,
    '',
    `Findings: ${by('error').length} error, ${by('warn').length} warn, ${by('info').length} info.`,
    ''
  ];
  for (const lvl of ['error', 'warn', 'info']) {
    const list = by(lvl);
    if (!list.length) continue;
    lines.push(`## ${lvl} (${list.length})`, '');
    for (const f of list)
      lines.push(`- [${f.check}] ${f.message}${f.file ? ` (${f.file}${f.line ? `:${f.line}` : ''})` : ''}`);
    lines.push('');
  }
  if (!result.findings.length)
    lines.push(
      'Nothing to report. Now read the sentences around the paths: names can exist and still be described wrongly.',
      ''
    );
  return lines.join('\n');
}

function parseArgs(argv) {
  const o = {
    root: process.cwd(),
    docs: [],
    ignore: [],
    featureDoc: undefined,
    git: false,
    since: null,
    format: 'md',
    failOn: 'error',
    help: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--root') o.root = path.resolve(val());
    else if (a === '--docs') o.docs.push(val());
    else if (a === '--ignore') o.ignore.push(val());
    else if (a === '--feature-doc') o.featureDoc = val();
    else if (a === '--git') o.git = true;
    else if (a === '--since') o.since = val();
    else if (a === '--format') o.format = val();
    else if (a === '--fail-on') o.failOn = val();
    else throw new Error(`Unknown option: ${a}`);
  }
  if (!['md', 'json'].includes(o.format)) throw new Error('--format must be md or json');
  if (!['error', 'warn', 'none'].includes(o.failOn)) throw new Error('--fail-on must be error, warn or none');
  return o;
}

function main() {
  let o;
  try {
    o = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err.message}\n\n${HELP}`);
    return 2;
  }
  if (o.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (!isDir(o.root)) {
    process.stderr.write(`Root folder not found: ${o.root}\n`);
    return 2;
  }
  const result = analyse(o.root, o);
  result.findings.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  process.stdout.write(o.format === 'json' ? JSON.stringify(result, null, 2) + '\n' : renderMarkdown(result) + '\n');
  const worst = result.findings.length ? ORDER[result.findings[0].level] : 9;
  const limit = o.failOn === 'error' ? 0 : o.failOn === 'warn' ? 1 : -1;
  return worst <= limit ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.exitCode = main();
