/* After a run that changed code: which project documents may no longer be true. Looks only at names of files in the
   documents, so it can say "look at this", never "this is wrong". Reads, never writes. */
import fs from 'fs';
import path from 'path';
import type { DocHint } from '../../shared/types/doc-hints';
import type { ChangedFile } from '../types/snapshots.types';
import { isStepDoc } from './steps.service';

const MAX_HINTS = 6;
const MAX_FILES = 5;
const MAX_DOCS = 200;
const MAX_BYTES = 400_000;
/* A small edit rarely makes a document wrong. */
const MIN_LINES = 10;
/* Names that many folders share say nothing without their folder. */
const COMMON = /^(?:index|main|app|types?|utils?|styles?|config|package|package-lock|tsconfig|readme)\.[\w.]+$/i;
const NOT_CODE =
  /(?:^|\/)(?:tests?|__tests__|node_modules|dist)\/|\.(?:test|spec|e2e)\.\w+$|(?:^|\/)[\w-]*lock[\w-]*\.\w+$/i;

function listDocs(root: string): string[] {
  const found = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isFile() && isStepDoc(e.name))
    .map((e) => e.name);
  const folders = ['docs'];
  while (folders.length && found.length < MAX_DOCS) {
    const dir = folders.pop() as string;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) folders.push(rel); /* a link is not a directory here, so it is not followed */
      else if (e.isFile() && /\.md$/i.test(e.name)) found.push(rel);
    }
  }
  return found.filter((f) => f.toLowerCase() !== 'changelog.md').slice(0, MAX_DOCS);
}

/* Every file name a document mentions, without leading "./" or "../". */
function mentioned(text: string): Set<string> {
  const names = new Set<string>();
  for (const m of text.matchAll(/[\w@.\-/\\]+\.\w{1,8}/g))
    names.add(m[0].replace(/\\/g, '/').replace(/^(?:\.{1,2}\/)+/, ''));
  return names;
}

export function findDocHints(root: string, changed: ChangedFile[]): DocHint[] {
  const files = changed.filter((f) => !f.reverted);
  const code = files.filter((f) => !/\.md$/i.test(f.path) && !isStepDoc(f.path) && !NOT_CODE.test(f.path));
  if (!code.length) return [];
  const updated = new Set(files.filter((f) => f.status !== 'deleted').map((f) => f.path.toLowerCase()));

  /* "src/a/b.ts" can be written as "src/a/b.ts", "a/b.ts" or "b.ts". */
  const byName = new Map<string, ChangedFile[]>();
  for (const f of code) {
    const lines = (f.added ?? 0) + (f.removed ?? 0);
    if (f.status === 'added' || (f.status === 'modified' && lines < MIN_LINES)) continue;
    const parts = f.path.split('/');
    for (let i = 0; i < parts.length; i++) {
      const name = parts.slice(i).join('/');
      if (i > 0 && i === parts.length - 1 && COMMON.test(name)) continue;
      byName.set(name, [...(byName.get(name) ?? []), f]);
    }
  }

  const hints: DocHint[] = [];
  for (const doc of byName.size ? listDocs(root) : []) {
    if (updated.has(doc.toLowerCase())) continue;
    let text = '';
    try {
      const full = path.join(root, doc);
      if (fs.statSync(full).size > MAX_BYTES) continue;
      text = fs.readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    const hit = new Set([...mentioned(text)].flatMap((n) => byName.get(n) ?? []));
    if (!hit.size) continue;
    const gone = [...hit].filter((f) => f.status === 'deleted');
    hints.push({
      doc,
      reason: gone.length ? 'deleted' : 'changed',
      files: (gone.length ? gone : [...hit]).slice(0, MAX_FILES).map((f) => f.path)
    });
  }
  hints.sort(
    (a, b) => Number(b.reason === 'deleted') - Number(a.reason === 'deleted') || b.files.length - a.files.length
  );

  const log = fs.existsSync(path.join(root, 'CHANGELOG.md')) && !updated.has('changelog.md');
  const top = hints.slice(0, log ? MAX_HINTS - 1 : MAX_HINTS);
  return log ? [...top, { doc: 'CHANGELOG.md', reason: 'log', files: [] }] : top;
}
