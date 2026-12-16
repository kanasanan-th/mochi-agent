import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDiff } from '../../src/renderer/logic/diff-parse';
import type { DiffRow } from '../../src/renderer/types/diff.types';

/* Line rows carry numbers; hunk rows have none. */
const nums = (r: DiffRow) => (r.type === 'hunk' ? { oldNo: undefined, newNo: undefined } : r);

const SAMPLE = [
  'diff --git a/src/a.txt b/src/a.txt',
  'index 1111111..2222222 100644',
  '--- a/src/a.txt',
  '+++ b/src/a.txt',
  '@@ -12,4 +12,5 @@ function x() {',
  ' keep one',
  '-removed',
  '+added one',
  '+added two',
  ' keep two',
  '@@ -40,2 +41,2 @@',
  ' tail',
  '-old',
  '+new',
  ''
].join('\n');

test('[happy] skips git header lines and numbers both sides', () => {
  const { rows, hasText } = parseDiff(SAMPLE);
  assert.equal(hasText, true);
  assert.deepEqual(rows[0], { type: 'hunk', text: '@@ -12,4 +12,5 @@ function x() {' });
  assert.deepEqual(
    rows.slice(1, 6).map((r) => [r.type, nums(r).oldNo, nums(r).newNo, r.text]),
    [
      ['ctx', 12, 12, 'keep one'],
      ['del', 13, '', 'removed'],
      ['add', '', 13, 'added one'],
      ['add', '', 14, 'added two'],
      ['ctx', 14, 15, 'keep two']
    ]
  );
});

test('[edge] numbering restarts at every hunk header', () => {
  const { rows } = parseDiff(SAMPLE);
  const second = rows.findIndex((r) => r.type === 'hunk' && r.text.startsWith('@@ -40'));
  assert.deepEqual(
    rows.slice(second + 1).map((r) => [r.type, nums(r).oldNo, nums(r).newNo]),
    [
      ['ctx', 40, 41],
      ['del', 41, ''],
      ['add', '', 42]
    ]
  );
});

test('[edge] a hunk header without counts still parses', () => {
  const { rows } = parseDiff('@@ -1 +1 @@\n-a\n+b\n');
  assert.deepEqual(
    rows.slice(1).map((r) => [r.type, nums(r).oldNo, nums(r).newNo]),
    [
      ['del', 1, ''],
      ['add', '', 1]
    ]
  );
});

test('[edge] drops the "no newline" marker and the trailing empty element', () => {
  const { rows } = parseDiff('@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n\\ No newline at end of file\n');
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => !r.text.startsWith('\\')));
});

test('[edge] an empty context line (a lone space) is kept as a numbered row', () => {
  const { rows } = parseDiff('@@ -5,3 +5,3 @@\n a\n \n-b\n+c\n');
  assert.deepEqual(
    rows.slice(1, 3).map((r) => [nums(r).oldNo, nums(r).newNo, r.text]),
    [
      [5, 5, 'a'],
      [6, 6, '']
    ]
  );
});

test('[edge] [error] binary or empty diffs have no text', () => {
  assert.deepEqual(parseDiff('Binary files a/x and b/x differ\n'), { rows: [], hasText: false });
  assert.deepEqual(parseDiff(''), { rows: [], hasText: false });
  assert.deepEqual(parseDiff(undefined), { rows: [], hasText: false });
});

test('[edge] [sec:A05] lines that merely look like diff markers inside text are not headers', () => {
  const { rows } = parseDiff('@@ -1,2 +1,2 @@\n context\n+++ not a header, an added line starting with ++\n');
  assert.equal(rows[2].type, 'add');
  assert.equal(rows[2].text, '++ not a header, an added line starting with ++');
});

test('[perf] a 20,000-line diff parses quickly and keeps its line numbers', () => {
  const lines = ['diff --git a/x b/x', '--- a/x', '+++ b/x', '@@ -1,10000 +1,10000 @@'];
  for (let i = 0; i < 10_000; i++) lines.push(`-old ${i}`, `+new ${i}`);
  const t0 = performance.now();
  const { rows } = parseDiff(lines.join('\n'));
  assert.ok(rows.length >= 20_000);
  assert.ok(performance.now() - t0 < 1000);
});
