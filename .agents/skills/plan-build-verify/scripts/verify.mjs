#!/usr/bin/env node
// Runs the project's own quality gates (format check, lint, type check, tests,
// build) in a fixed order and prints a short report: only failures keep their
// output, so an agent sees what to fix without reading thousands of lines.
//
// Only commands the project itself declares are run (package.json scripts,
// or well-known tools when their config exists). Nothing is taken from
// arguments except gate *names*, which are checked against a closed list.
// Zero dependencies (Node 18+).
import { spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `Usage: node verify.mjs [OPTIONS]

Run the project's quality gates and summarise the result.

Options:
  --root DIR          Project root (default: current directory)
  --only a,b          Run only these gates (format, lint, typecheck, test, build)
  --skip a,b          Skip these gates
  --dry-run           Print the commands that would run, run nothing
  --fail-fast         Stop at the first failing gate
  --timeout-sec N     Per-gate time limit (default: 300)
  --tail N            Lines of output kept for a failing gate (default: 40)
  --json              Print the result as JSON on stdout
  -h, --help          Show this help

Examples:
  node verify.mjs --dry-run
  node verify.mjs --only lint,test --tail 60
  node verify.mjs --json --fail-fast

Exit codes: 0 all gates passed | 1 a gate failed | 2 invalid arguments | 3 no gates found`;

export const GATES = ['format', 'lint', 'typecheck', 'test', 'build'];
const NAME_OK = /^[a-z0-9:_-]+$/i;

function fail(code, msg) {
  process.stderr.write(`Error: ${msg}\n`);
  process.exit(code);
}

export function parseArgs(argv) {
  const o = {
    root: process.cwd(),
    only: null,
    skip: [],
    dryRun: false,
    failFast: false,
    timeout: 300,
    tail: 40,
    json: false
  };
  const list = (v, flag) => {
    const items = v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const bad = items.find((i) => !GATES.includes(i));
    if (bad) fail(2, `${flag} must use: ${GATES.join(', ')}. Received: "${bad}"`);
    return items;
  };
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
    else if (a === '--only') o.only = list(val(), '--only');
    else if (a === '--skip') o.skip = list(val(), '--skip');
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--fail-fast') o.failFast = true;
    else if (a === '--json') o.json = true;
    else if (a === '--timeout-sec') o.timeout = Number(val());
    else if (a === '--tail') o.tail = Number(val());
    else fail(2, `Unknown option "${a}". Try --help.`);
  }
  if (!Number.isFinite(o.timeout) || o.timeout < 1) fail(2, '--timeout-sec must be a positive number.');
  if (!Number.isInteger(o.tail) || o.tail < 1 || o.tail > 500) fail(2, '--tail must be an integer from 1 to 500.');
  if (!fs.existsSync(o.root) || !fs.statSync(o.root).isDirectory()) fail(2, `--root is not a directory: ${o.root}`);
  return o;
}

const onPath = (cmd) => {
  try {
    execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', [cmd], { stdio: 'ignore', timeout: 5000 });
    return true;
  } catch {
    return false;
  }
};

const readJson = (p) => {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
};

// Which commands exist for this project, per gate. Each command is [program, ...args].
export function detectGates(root) {
  const gates = [];
  const add = (gate, label, cmd) => gates.push({ gate, label, cmd });
  const exists = (f) => fs.existsSync(path.join(root, f));
  const pkg = exists('package.json') ? readJson(path.join(root, 'package.json')) : null;
  if (pkg?.scripts) {
    const s = pkg.scripts;
    const pick = (names) => names.find((n) => s[n] && NAME_OK.test(n));
    const run = (name) => ['npm', 'run', name, '--silent'];
    const fmt = pick(['format:check', 'fmt:check', 'prettier:check', 'check:format']);
    if (fmt) add('format', `npm run ${fmt}`, run(fmt));
    const lint = pick(['lint', 'eslint', 'check:lint']);
    if (lint) add('lint', `npm run ${lint}`, run(lint));
    const tc = pick(['typecheck', 'type-check', 'tsc', 'check:types']);
    if (tc) add('typecheck', `npm run ${tc}`, run(tc));
    const test = pick(['test', 'test:unit']);
    if (test) add('test', `npm run ${test}`, run(test));
    const build = pick(['build']);
    if (build) add('build', `npm run ${build}`, run(build));
  }
  const py = exists('pyproject.toml') ? fs.readFileSync(path.join(root, 'pyproject.toml'), 'utf8') : '';
  if (/\[tool\.ruff/.test(py) && onPath('ruff')) {
    add('format', 'ruff format --check .', ['ruff', 'format', '--check', '.']);
    add('lint', 'ruff check .', ['ruff', 'check', '.']);
  }
  if (/\[tool\.mypy/.test(py) && onPath('mypy')) add('typecheck', 'mypy .', ['mypy', '.']);
  if (
    (exists('pytest.ini') || /\[tool\.pytest/.test(py) || exists('tests')) &&
    (exists('pyproject.toml') || exists('requirements.txt')) &&
    onPath('pytest')
  )
    add('test', 'pytest -q', ['pytest', '-q']);
  if (exists('go.mod') && onPath('go')) {
    add('lint', 'go vet ./...', ['go', 'vet', './...']);
    add('test', 'go test ./...', ['go', 'test', './...']);
  }
  if (exists('Cargo.toml') && onPath('cargo')) {
    add('lint', 'cargo clippy', ['cargo', 'clippy', '--quiet']);
    add('test', 'cargo test', ['cargo', 'test', '--quiet']);
  }
  gates.sort((a, b) => GATES.indexOf(a.gate) - GATES.indexOf(b.gate));
  return gates;
}

export function runGate(root, g, { timeout, tail }) {
  const started = Date.now();
  // A fixed program and fixed arguments: on Windows npm is a .cmd shim, which needs a shell.
  const r = spawnSync(g.cmd[0], g.cmd.slice(1), {
    cwd: root,
    encoding: 'utf8',
    timeout: timeout * 1000,
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32' && g.cmd[0] === 'npm',
    windowsHide: true,
    env: { ...process.env, CI: '1', FORCE_COLOR: '0', NO_COLOR: '1' }
  });
  const ms = Date.now() - started;
  // Strip ANSI colour codes (a deliberate control character in the pattern).
  // eslint-disable-next-line no-control-regex
  const out = `${r.stdout || ''}${r.stderr ? `\n${r.stderr}` : ''}`.replace(/\u001b\[[0-9;]*m/g, '');
  const timedOut = r.error?.code === 'ETIMEDOUT';
  const missing = r.error?.code === 'ENOENT';
  const ok = r.status === 0 && !r.error;
  const lines = out.split(/\r?\n/);
  return {
    gate: g.gate,
    command: g.label,
    ok,
    exitCode: r.status,
    durationMs: ms,
    note: timedOut ? `timed out after ${timeout}s` : missing ? 'command not found' : '',
    output: ok ? '' : lines.slice(-tail).join('\n').trim()
  };
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  let gates = detectGates(o.root);
  if (o.only) gates = gates.filter((g) => o.only.includes(g.gate));
  gates = gates.filter((g) => !o.skip.includes(g.gate));
  if (!gates.length) {
    process.stderr.write(
      'No quality gates found. Add scripts such as "lint" and "test" to package.json (or a ruff/pytest/go/cargo setup), or relax --only/--skip.\n'
    );
    process.exit(3);
  }
  if (o.dryRun) {
    const plan = gates.map((g) => ({ gate: g.gate, command: g.label }));
    process.stdout.write(
      o.json
        ? `${JSON.stringify(plan, null, 2)}\n`
        : `${plan.map((p) => `${p.gate.padEnd(10)} ${p.command}`).join('\n')}\n`
    );
    return;
  }
  const results = [];
  for (const g of gates) {
    process.stderr.write(`> ${g.gate}: ${g.label}\n`);
    const r = runGate(o.root, g, o);
    results.push(r);
    if (!r.ok && o.failFast) break;
  }
  const failed = results.filter((r) => !r.ok);
  if (o.json) {
    process.stdout.write(`${JSON.stringify({ ok: failed.length === 0, results }, null, 2)}\n`);
  } else {
    for (const r of results)
      process.stdout.write(
        `${r.ok ? 'PASS' : 'FAIL'}  ${r.gate.padEnd(10)} ${(r.durationMs / 1000).toFixed(1)}s  ${r.command}${r.note ? `  (${r.note})` : ''}\n`
      );
    for (const r of failed) process.stdout.write(`\n--- ${r.gate} output (last ${o.tail} lines) ---\n${r.output}\n`);
    process.stdout.write(
      `\n${failed.length ? `${failed.length} of ${results.length} gate(s) failed.` : `All ${results.length} gate(s) passed.`}\n`
    );
  }
  process.exit(failed.length ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
