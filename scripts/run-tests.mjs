#!/usr/bin/env node
// Runs every unit test file with the built-in test runner. The files are listed
// here instead of passing a folder or a glob to `node --test`, because that
// behaves differently between Node versions and shells (cmd.exe does not expand globs).
// Usage: node scripts/run-tests.mjs [FILE_OR_SUBSTRING ...]   Exit code is the runner's.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function listTestFiles(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.test\.(ts|cjs|mjs|js)$/.test(e.name))
    .map((e) => path.join(dir, e.name))
    .sort();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const filters = process.argv.slice(2);
  const files = listTestFiles(path.join(root, 'test', 'unit')).filter(
    (f) => !filters.length || filters.some((s) => f.includes(s))
  );
  if (!files.length) {
    process.stderr.write('No test files matched.\n');
    process.exit(2);
  }
  const r = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...files], { stdio: 'inherit', cwd: root });
  process.exit(r.status ?? 1);
}
