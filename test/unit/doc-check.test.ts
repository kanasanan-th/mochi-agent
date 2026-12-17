import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { pathToFileURL } from 'url';

const ROOT = path.resolve(__dirname, '../..');
const SCRIPT = path.join(ROOT, '.agents/skills/doc-check/scripts/doc_check.mjs');

interface Finding {
  level: 'error' | 'warn' | 'info';
  check: string;
  message: string;
  file?: string;
  line?: number;
}
interface Mod {
  extractPaths(md: string, top: Set<string>): { text: string; line: number }[];
  parseFeatureTable(md: string): { name: string; status: string; criteria: string; line: number }[];
  analyse(
    root: string,
    o?: { ignore?: string[]; git?: boolean; featureDoc?: string }
  ): { findings: Finding[]; docs: string[] };
}
const load = (): Promise<Mod> => import(pathToFileURL(SCRIPT).href) as unknown as Promise<Mod>;

/* A throw-away project: files = { relative path: content } */
function project(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-docs-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}
const cleanup = (dir: string): void => fs.rmSync(dir, { recursive: true, force: true });
const PKG = JSON.stringify({ scripts: { test: 'x', 'test:e2e': 'y', build: 'z' } });

test('[happy] paths in code spans and fences are found; text, urls, globs and placeholders are not', async () => {
  const m = await load();
  const md = [
    'See `src/a/b.ts:12` and `docs/x.md#top`, run `node scripts/run.mjs --x`.',
    'Not paths: `foo bar`, `https://example.com/a/b`, `src/**/*.ts`, `<name>/x`, `~/home/x`, `/abs/x`, `v1.2.3`.',
    '```',
    'src/c.ts  # comment',
    '```',
    'Loose names: `foo/bar.ts` and `AGENTS.md` and `random.ts`.'
  ].join('\n');
  const found = m.extractPaths(md, new Set(['src', 'docs', 'scripts', 'AGENTS.md'])).map((p) => p.text);
  assert.deepEqual(found, ['src/a/b.ts', 'docs/x.md', 'scripts/run.mjs', 'src/c.ts', 'AGENTS.md']);
});

test('[happy] a project whose documents match its files has no findings', async () => {
  const m = await load();
  const dir = project({
    'package.json': PKG,
    'AGENTS.md':
      'Code in `src/a.ts`, folder `src/`, docs in [the guide](docs/guide.md#x). Run `npm test` and `npm run build`.',
    'docs/guide.md': 'Back to [agents](../AGENTS.md).',
    'src/a.ts': '',
    'FEATURE.md': '| Feature | Status | Criteria |\n| --- | --- | --- |\n| Chat | done | test `chat` |\n',
    'test/chat.test.ts': ''
  });
  try {
    assert.deepEqual(m.analyse(dir).findings, []);
  } finally {
    cleanup(dir);
  }
});

test('[error] a missing path, a broken link and a missing npm script are errors with file and line', async () => {
  const m = await load();
  const dir = project({
    'package.json': PKG,
    'README.md': 'line one\nSee `src/gone.ts` and [x](nope.md).\nRun `npm run deploy` or `npm run test:e2e`.\n',
    '.github/workflows/ci.yml': 'steps:\n  - run: npm run lint\n  - run: npm run build\n',
    'src/keep.ts': ''
  });
  try {
    const f = m.analyse(dir).findings;
    const by = (c: string) => f.filter((x) => x.check === c);
    assert.deepEqual(
      by('path-missing').map((x) => [x.level, x.file, x.line]),
      [['error', 'README.md', 2]]
    );
    assert.equal(by('link-broken').length, 1);
    assert.deepEqual(
      by('npm-script-missing')
        .map((x) => x.message.match(/run ([\w:-]+)/)?.[1])
        .sort(),
      ['deploy', 'lint']
    );
    assert.ok(by('npm-script-missing').some((x) => x.file === '.github/workflows/ci.yml'));
  } finally {
    cleanup(dir);
  }
});

test('[edge] ignore patterns, CHANGELOG history, generated folders and directory slashes behave', async () => {
  const m = await load();
  const dir = project({
    'package.json': PKG,
    'README.md': 'Ignored `docs/mockups/x.png`, built `dist/app.js`, a dir `src/` and a file as dir `package.json/`.',
    'CHANGELOG.md': 'Moved `src/old/thing.ts` away.',
    'src/a.ts': ''
  });
  try {
    const f = m.analyse(dir, { ignore: ['docs/mockups/'] }).findings.filter((x) => x.check === 'path-missing');
    assert.deepEqual(
      f.map((x) => x.message),
      ['`package.json/` does not exist']
    );
    const regex = m.analyse(dir, { ignore: ['/^package/'] }).findings.filter((x) => x.check === 'path-missing');
    assert.equal(regex.length, 0, 'a /regex/ pattern works too');
  } finally {
    cleanup(dir);
  }
});

test('[happy] the feature table: done rows need a matching test; other statuses are not checked', async () => {
  const m = await load();
  const rows = m.parseFeatureTable(
    '| Feature | สถานะ | Why | Criteria |\n| - | - | - | - |\n| A | done | x | test `alpha` |\n| B | planned | x | - |\n'
  );
  assert.deepEqual(
    rows.map((r) => [r.name, r.status]),
    [
      ['A', 'done'],
      ['B', 'planned']
    ]
  );
  const dir = project({
    'package.json': PKG,
    'FEATURE.md': [
      '| Feature | Status | Why | Criteria |',
      '| --- | --- | --- | --- |',
      '| Has test | done | x | เทส `cli-runner` |',
      '| Named but missing | done | x | เทส `ghost` |',
      '| Nothing named | done | x | ตรวจในแอป |',
      '| Script | done | x | `npm run build` |',
      '| Planned | planned | x | - |',
      ''
    ].join('\n'),
    'test/cliRunner.test.ts': ''
  });
  try {
    const f = m.analyse(dir).findings.filter((x) => x.check === 'feature-no-test');
    assert.deepEqual(f.map((x) => x.message.split('"')[1]).sort(), ['Named but missing', 'Nothing named']);
    assert.ok(f.every((x) => x.level === 'warn' && x.line));
  } finally {
    cleanup(dir);
  }
});

test('[notfound] no documents, no package.json and no feature table are fine', async () => {
  const m = await load();
  const dir = project({ 'src/a.ts': '' });
  try {
    assert.deepEqual(m.analyse(dir).findings, []);
    assert.deepEqual(m.analyse(dir, { featureDoc: 'none' }).docs, []);
  } finally {
    cleanup(dir);
  }
});

test('[error] a broken package.json is reported, not thrown', async () => {
  const m = await load();
  const dir = project({ 'package.json': '{ nope', 'README.md': 'Run `npm run x`.' });
  try {
    assert.ok(
      m.analyse(dir).findings.some((x) => x.check === 'npm-script-missing' && /not valid JSON/.test(x.message))
    );
  } finally {
    cleanup(dir);
  }
});

test('[happy] with --git, a changed source file without any document change is a warning', async () => {
  const m = await load();
  const dir = project({ 'package.json': PKG, 'README.md': 'hi', 'src/a.ts': 'x' });
  const git = (...args: string[]) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q');
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
    assert.ok(!m.analyse(dir, { git: true }).findings.some((x) => x.check === 'doc-not-updated'));
    fs.writeFileSync(path.join(dir, 'src/a.ts'), 'changed');
    assert.ok(m.analyse(dir, { git: true }).findings.some((x) => x.check === 'doc-not-updated' && x.level === 'warn'));
    fs.writeFileSync(path.join(dir, 'README.md'), 'hi again');
    assert.ok(!m.analyse(dir, { git: true }).findings.some((x) => x.check === 'doc-not-updated'));
  } finally {
    cleanup(dir);
  }
});

test('[happy] with --git, a renamed file whose old name is still in a document is a warning', async () => {
  const m = await load();
  const dir = project({ 'package.json': PKG, 'README.md': 'See `src/oldmodule.ts`.', 'src/oldmodule.ts': 'x' });
  const git = (...args: string[]) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q');
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
    fs.renameSync(path.join(dir, 'src/oldmodule.ts'), path.join(dir, 'src/newmodule.ts'));
    git('add', '-A');
    const f = m.analyse(dir, { git: true }).findings;
    assert.ok(
      f.some((x) => x.check === 'stale-name' && /oldmodule/.test(x.message)),
      JSON.stringify(f)
    );
  } finally {
    cleanup(dir);
  }
});

test('[notfound] --git outside a repository is skipped with a note', async () => {
  const m = await load();
  const dir = project({ 'package.json': PKG, 'README.md': 'x' });
  try {
    assert.ok(
      m.analyse(dir, { git: true }).findings.some((x) => x.level === 'info' && /not a git repository/.test(x.message))
    );
  } finally {
    cleanup(dir);
  }
});

test('[error] the CLI: help, bad options, exit codes and JSON', () => {
  const run = (args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run(['--help']).status, 0);
  assert.equal(run(['--bogus']).status, 2);
  assert.equal(run(['--fail-on', 'maybe']).status, 2);
  assert.equal(run(['--root', path.join(ROOT, 'no-such-folder')]).status, 2);
  const dir = project({ 'package.json': PKG, 'README.md': 'Missing `src/gone.ts`.', 'src/a.ts': '' });
  try {
    const args = ['--root', dir];
    assert.equal(run(args).status, 1);
    assert.equal(run([...args, '--fail-on', 'none']).status, 0);
    const json = JSON.parse(run([...args, '--format', 'json', '--fail-on', 'none']).stdout) as { findings: Finding[] };
    assert.equal(json.findings[0].check, 'path-missing');
  } finally {
    cleanup(dir);
  }
});

test('[happy] this project passes its own doc check with no errors', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--fail-on', 'error'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout.slice(0, 800));
});

test('[perf] reading every document takes well under two seconds', () => {
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [SCRIPT, '--fail-on', 'none'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.ok(performance.now() - t0 < 2000);
});
