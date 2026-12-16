import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { ChangedFile } from '../../src/main/types/snapshots.types';
import * as snapshots from '../../src/main/services/snapshots.service';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-snap-'));
snapshots.init(path.join(tmp, 'data'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

let counter = 0;
function project(files: Record<string, string> = {}) {
  const root = path.join(tmp, `proj${++counter}`);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  fs.mkdirSync(root, { recursive: true });
  return root;
}
const read = (root: string, rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const write = (root: string, rel: string, content: string) => {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
};
const byPath = (files: ChangedFile[]) => Object.fromEntries(files.map((f) => [f.path, f]));

test('[happy] git is available (the rest of this file needs it)', async () => {
  assert.equal(await snapshots.isAvailable(), true);
});

test('[happy] lists added, modified and deleted files with line counts', async () => {
  const root = project({ 'src/a.txt': 'one\ntwo\n', 'src/b.txt': 'keep\n', 'c.txt': 'same\n' });
  const before = await snapshots.snapshot(root, '');
  write(root, 'src/a.txt', 'one\nTWO\nthree\n');
  fs.unlinkSync(path.join(root, 'src/b.txt'));
  write(root, 'src/new.txt', 'hello\n');
  const after = await snapshots.snapshot(root, '');

  const files = byPath(await snapshots.changedFiles(root, before, after));
  assert.deepEqual(Object.keys(files).sort(), ['src/a.txt', 'src/b.txt', 'src/new.txt']);
  assert.equal(files['src/a.txt'].status, 'modified');
  assert.equal(files['src/b.txt'].status, 'deleted');
  assert.equal(files['src/new.txt'].status, 'added');
  assert.deepEqual([files['src/a.txt'].added, files['src/a.txt'].removed], [2, 1]);
  assert.deepEqual([files['src/b.txt'].added, files['src/b.txt'].removed], [0, 1]);
});

test('[edge] identical snapshots report nothing', async () => {
  const root = project({ 'a.txt': 'x\n' });
  const a = await snapshots.snapshot(root, '');
  const b = await snapshots.snapshot(root, '');
  assert.deepEqual(await snapshots.changedFiles(root, a, b), []);
});

test('[happy] [llm:LLM06] [sec:A01] the project is never touched: no .git folder is created in it', async () => {
  const root = project({ 'a.txt': 'x\n' });
  await snapshots.snapshot(root, '');
  assert.equal(fs.existsSync(path.join(root, '.git')), false);
  assert.deepEqual(fs.readdirSync(root), ['a.txt']);
});

test('[happy] works inside a project that is itself a git repository, and leaves it alone', async () => {
  const root = project({ 'a.txt': 'x\n' });
  execFileSync('git', ['init', '-q'], { cwd: root });
  const gitBefore = fs.readdirSync(path.join(root, '.git')).sort();
  const before = await snapshots.snapshot(root, '');
  write(root, 'a.txt', 'y\n');
  const after = await snapshots.snapshot(root, '');
  assert.equal((await snapshots.changedFiles(root, before, after)).length, 1);
  assert.deepEqual(fs.readdirSync(path.join(root, '.git')).sort(), gitBefore);
});

test('[edge] dependency folders and logs are not tracked', async () => {
  const root = project({
    'src/a.txt': 'x\n',
    'node_modules/x/i.js': '1',
    'dist/o.js': '1',
    'run.log': '1',
    'data.sqlite': '1'
  });
  const before = await snapshots.snapshot(root, '');
  write(root, 'node_modules/x/i.js', '2');
  write(root, 'dist/o.js', '2');
  write(root, 'run.log', '2');
  write(root, 'data.sqlite', '2');
  write(root, 'src/a.txt', 'y\n');
  const after = await snapshots.snapshot(root, '');
  assert.deepEqual(
    (await snapshots.changedFiles(root, before, after)).map((f) => f.path),
    ['src/a.txt']
  );
});

test('[edge] a scoped snapshot only sees its sub-folder', async () => {
  const root = project({ 'src/a.txt': 'x\n', 'docs/d.txt': 'x\n' });
  const before = await snapshots.snapshot(root, 'src');
  write(root, 'docs/d.txt', 'changed outside the scope\n');
  write(root, 'src/a.txt', 'changed inside\n');
  const after = await snapshots.snapshot(root, 'src');
  assert.deepEqual(
    (await snapshots.changedFiles(root, before, after)).map((f) => f.path),
    ['src/a.txt']
  );
});

test('[happy] diff shows the change', async () => {
  const root = project({ 'a.txt': 'one\ntwo\n' });
  const before = await snapshots.snapshot(root, '');
  write(root, 'a.txt', 'one\n2\n');
  const after = await snapshots.snapshot(root, '');
  const diff = await snapshots.fileDiff(root, before, after, 'a.txt');
  assert.match(diff, /^@@/m);
  assert.match(diff, /^-two$/m);
  assert.match(diff, /^\+2$/m);
});

test('[happy] [llm:LLM06] undo restores a modified file byte for byte, CRLF included', async () => {
  const root = project({ 'a.txt': 'line1\r\nline2\r\n' });
  const before = await snapshots.snapshot(root, '');
  write(root, 'a.txt', 'line1\r\nCHANGED\r\n');
  const after = await snapshots.snapshot(root, '');
  assert.deepEqual(await snapshots.revertFile(root, before, after, 'a.txt'), { reverted: true });
  assert.equal(read(root, 'a.txt'), 'line1\r\nline2\r\n');
});

test('[happy] undo brings back a deleted file and removes an added one', async () => {
  const root = project({ 'gone.txt': 'precious\n' });
  const before = await snapshots.snapshot(root, '');
  fs.unlinkSync(path.join(root, 'gone.txt'));
  write(root, 'extra/new.txt', 'x\n');
  const after = await snapshots.snapshot(root, '');
  await snapshots.revertFile(root, before, after, 'gone.txt');
  await snapshots.revertFile(root, before, after, 'extra/new.txt');
  assert.equal(read(root, 'gone.txt'), 'precious\n');
  assert.equal(fs.existsSync(path.join(root, 'extra/new.txt')), false);
});

test('[edge] binary files survive an undo unchanged', async () => {
  const root = project({});
  const bytes = Buffer.from([0, 1, 2, 3, 255, 254, 0, 10, 13]);
  fs.writeFileSync(path.join(root, 'b.bin'), bytes);
  const before = await snapshots.snapshot(root, '');
  fs.writeFileSync(path.join(root, 'b.bin'), Buffer.from([9, 9, 9]));
  const after = await snapshots.snapshot(root, '');
  await snapshots.revertFile(root, before, after, 'b.bin');
  assert.deepEqual(fs.readFileSync(path.join(root, 'b.bin')), bytes);
});

test('[edge] [llm:LLM06] a file edited again after the job is not overwritten unless forced', async () => {
  const root = project({ 'a.txt': 'original\n' });
  const before = await snapshots.snapshot(root, '');
  write(root, 'a.txt', 'by the agent\n');
  const after = await snapshots.snapshot(root, '');
  write(root, 'a.txt', 'by the user, later\n');

  assert.deepEqual(await snapshots.revertFile(root, before, after, 'a.txt'), { conflict: true });
  assert.equal(read(root, 'a.txt'), 'by the user, later\n');

  assert.deepEqual(await snapshots.revertFile(root, before, after, 'a.txt', { force: true }), { reverted: true });
  assert.equal(read(root, 'a.txt'), 'original\n');
});

test('[edge] undoing something that is already back to how it was is a no-op, not a conflict', async () => {
  const root = project({ 'kept.txt': 'orig\n' });
  const before = await snapshots.snapshot(root, '');
  write(root, 'n.txt', 'agent\n');
  write(root, 'kept.txt', 'agent edit\n');
  const after = await snapshots.snapshot(root, '');
  fs.unlinkSync(path.join(root, 'n.txt')); // the user removed the added file already
  write(root, 'kept.txt', 'orig\n'); // and put the edit back by hand
  assert.deepEqual(await snapshots.revertFile(root, before, after, 'n.txt'), { reverted: true });
  assert.deepEqual(await snapshots.revertFile(root, before, after, 'kept.txt'), { reverted: true });
  assert.equal(read(root, 'kept.txt'), 'orig\n');
});

test('[error] [sec:A01] refuses paths outside the project', async () => {
  const root = project({ 'a.txt': 'x\n' });
  const before = await snapshots.snapshot(root, '');
  const after = await snapshots.snapshot(root, '');
  await assert.rejects(snapshots.revertFile(root, before, after, '../escape.txt'), /outside the project/);
  await assert.rejects(snapshots.revertFile(root, before, after, '..\\escape.txt'), /outside the project/);
});

test('[edge] [llm:LLM10] large files are left out, never undone and never deleted', async () => {
  const root = project({ 'small.txt': 'x\n' });
  fs.writeFileSync(path.join(root, 'big.bin'), Buffer.alloc(3 * 1024 * 1024, 1));
  const before = await snapshots.snapshot(root, '');
  fs.writeFileSync(path.join(root, 'big.bin'), Buffer.alloc(3 * 1024 * 1024, 2));
  write(root, 'small.txt', 'y\n');
  const after = await snapshots.snapshot(root, '');

  const files = byPath(await snapshots.changedFiles(root, before, after));
  assert.equal(files['small.txt'].revertible, true);
  if (files['big.bin']) assert.equal(files['big.bin'].revertible, false);
  await assert.rejects(snapshots.revertFile(root, before, after, 'big.bin'), /too large/);
  assert.equal(fs.statSync(path.join(root, 'big.bin')).size, 3 * 1024 * 1024);
});

test('[edge] file names with spaces and non-ASCII characters work', async () => {
  const root = project({ 'my docs/ไฟล์ ทดสอบ.txt': 'a\n' });
  const before = await snapshots.snapshot(root, '');
  write(root, 'my docs/ไฟล์ ทดสอบ.txt', 'b\n');
  const after = await snapshots.snapshot(root, '');
  const files = await snapshots.changedFiles(root, before, after);
  assert.deepEqual(
    files.map((f) => f.path),
    ['my docs/ไฟล์ ทดสอบ.txt']
  );
  await snapshots.revertFile(root, before, after, 'my docs/ไฟล์ ทดสอบ.txt');
  assert.equal(read(root, 'my docs/ไฟล์ ทดสอบ.txt'), 'a\n');
});

test('[edge] two projects keep separate snapshot stores', async () => {
  const a = project({ 'x.txt': '1\n' });
  const b = project({ 'x.txt': '1\n' });
  const sa = await snapshots.snapshot(a, '');
  write(b, 'x.txt', '2\n');
  const sb = await snapshots.snapshot(b, '');
  assert.notEqual(sa, sb);
  assert.deepEqual(await snapshots.changedFiles(a, sa, await snapshots.snapshot(a, '')), []);
});
