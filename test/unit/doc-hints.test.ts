import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findDocHints } from '../../src/main/services/doc-hints.service';
import { docHintsOf, hintText, updateRequest } from '../../src/renderer/logic/doc-hints';
import type { ChangedFile } from '../../src/main/types/snapshots.types';

const made: string[] = [];
test.after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const project = (files: Record<string, string>): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-hints-'));
  made.push(root);
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), text);
  }
  return root;
};
const change = (p: string, o: Partial<ChangedFile> = {}): ChangedFile => ({
  path: p,
  status: 'modified',
  revertible: true,
  added: 20,
  removed: 5,
  ...o
});

test('[happy] documents that name a deleted or changed file are listed, deleted first', () => {
  const root = project({
    'ARCHITECTURE.md': 'The store is in `src/store/cart.ts`.',
    'docs/flow.md': 'See [pay](../src/pay/checkout.ts) for the flow.',
    'README.md': 'Nothing about files.'
  });
  assert.deepEqual(
    findDocHints(root, [change('src/store/cart.ts'), change('src/pay/checkout.ts', { status: 'deleted' })]),
    [
      { doc: 'docs/flow.md', reason: 'deleted', files: ['src/pay/checkout.ts'] },
      { doc: 'ARCHITECTURE.md', reason: 'changed', files: ['src/store/cart.ts'] }
    ]
  );
});

test('[edge] a document changed in the same run is not listed', () => {
  const root = project({ 'ARCHITECTURE.md': 'src/a.ts', 'CHANGELOG.md': '' });
  assert.deepEqual(findDocHints(root, [change('src/a.ts'), change('ARCHITECTURE.md'), change('CHANGELOG.md')]), []);
});

test('[edge] small edits, tests, documents and undone files ask for nothing', () => {
  const root = project({ 'ARCHITECTURE.md': 'src/a.ts test/a.test.ts' });
  assert.deepEqual(findDocHints(root, [change('src/a.ts', { added: 2, removed: 1 })]), []);
  assert.deepEqual(findDocHints(root, [change('test/a.test.ts', { status: 'deleted' })]), []);
  assert.deepEqual(findDocHints(root, [change('src/a.ts', { reverted: true })]), []);
  assert.deepEqual(findDocHints(root, [change('docs/x.md')]), []);
});

test('[edge] a name many folders share only counts together with its folder', () => {
  const root = project({ 'ARCHITECTURE.md': 'Start at `index.ts`.', 'DESIGN.md': 'See `ui/index.ts`.' });
  assert.deepEqual(
    findDocHints(root, [change('src/ui/index.ts')]).map((h) => h.doc),
    ['DESIGN.md']
  );
});

test('[happy] a changelog that was not touched is mentioned last, and the list stays short', () => {
  const docs = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`docs/d${i}.md`, 'src/a.ts']));
  const hints = findDocHints(project({ ...docs, 'CHANGELOG.md': '' }), [change('src/a.ts')]);
  assert.equal(hints.length, 6);
  assert.equal(hints.at(-1)?.reason, 'log');
});

test('[notfound] a project without documents gives nothing', () => {
  assert.deepEqual(findDocHints(project({}), [change('src/a.ts')]), []);
});

test('[error] stored hints in another form are not drawn, nor those of undone changes', () => {
  const files = [{ path: 'a.ts', status: 'modified' }];
  const of = (docHints: unknown, f: unknown = files) => docHintsOf({ files: f, docHints } as never);
  assert.deepEqual(of('x'), []);
  assert.deepEqual(of([null, 5, {}, { doc: 7 }]), []);
  assert.equal(of([{ doc: 'A.md', files: 'x' }])[0].files.length, 0);
  assert.deepEqual(of([{ doc: 'A.md' }], [{ ...files[0], reverted: true }]), []);
  assert.deepEqual(docHintsOf(null), []);
});

test('[happy] the request names every document and why', () => {
  const text = updateRequest([
    { doc: 'A.md', reason: 'deleted', files: ['x.ts'] },
    { doc: 'CHANGELOG.md', reason: 'log', files: [] }
  ]);
  assert.match(text, /- A\.md: .*x\.ts/);
  assert.match(text, /- CHANGELOG\.md: /);
  assert.notEqual(
    hintText({ doc: 'A', reason: 'changed', files: ['x'] }),
    hintText({ doc: 'A', reason: 'deleted', files: ['x'] })
  );
});

test('[perf] many documents and files are checked quickly', () => {
  const big = Array.from({ length: 4000 }, (_, i) => `see \`src/m${i}/file${i}.ts\` `).join('\n');
  const root = project(Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`docs/d${i}.md`, big])));
  const files = Array.from({ length: 300 }, (_, i) => change(`src/m${i}/file${i}.ts`));
  const began = performance.now();
  assert.equal(findDocHints(root, files).length, 6);
  assert.ok(performance.now() - began < 3000);
});
