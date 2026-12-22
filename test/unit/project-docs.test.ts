import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const DOCS = [
  'AGENTS.md',
  'WORKFLOW.md',
  'SECURITY.md',
  'CODE_STYLE.md',
  'ARCHITECTURE.md',
  'DESIGN.md',
  'FEATURE.md',
  'ROADMAP.md',
  'CHANGELOG.md'
];
const POINTERS = ['CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md', '.cursor/rules/project.mdc'];

// Relative Markdown links in a file, without anchors and external URLs.
const linksOf = (text: string) =>
  [...text.matchAll(/\]\(((?!https?:|mailto:|#)[^)\s]+)\)/g)].map((m) => m[1].split('#')[0]).filter(Boolean);

test('[happy] every project document and agent pointer file exists', () => {
  for (const f of [...DOCS, ...POINTERS, 'docs/README.md', '.github/workflows/ci.yml'])
    assert.ok(fs.existsSync(path.join(ROOT, f)), f);
});

test('[happy] AGENTS.md has the required sections and references every document', () => {
  const t = read('AGENTS.md');
  for (const h of ['## Project Overview', '## Stack', '## Folder Structure', '## Rules']) assert.ok(t.includes(h), h);
  for (const f of DOCS.filter((d) => d !== 'AGENTS.md')) assert.ok(t.includes(`(${f})`), `AGENTS.md links ${f}`);
  assert.match(t, /WORKFLOW\.md[\s\S]{0,120}SECURITY\.md/, 'tells agents to read WORKFLOW.md and SECURITY.md first');
});

test('[happy] files other agents load only point at AGENTS.md', () => {
  for (const f of POINTERS) {
    const t = read(f);
    assert.match(t, /AGENTS\.md/, f);
    assert.ok(t.length < 900, `${f} stays a pointer, not a second copy of the rules`);
  }
  assert.match(read('CLAUDE.md'), /^# CLAUDE\.md\n\n@AGENTS\.md/);
  assert.match(read('GEMINI.md'), /^# GEMINI\.md\n\n@AGENTS\.md/);
});

test('[notfound] every relative link in the project documents resolves', () => {
  const files = [
    ...DOCS,
    ...POINTERS.filter((p) => p.endsWith('.md')),
    'docs/README.md',
    'docs/data-flow-chat.md',
    'docs/data-flow-progression.md',
    'docs/data-flow-playbook.md'
  ];
  for (const f of files) {
    for (const link of linksOf(read(f))) {
      const target = path.resolve(ROOT, path.dirname(f), link);
      assert.ok(fs.existsSync(target), `${f} -> ${link}`);
    }
  }
});

test('[happy] WORKFLOW.md describes all six steps and the four test groups', () => {
  const t = read('WORKFLOW.md');
  for (const step of ['ขั้นที่ 1', 'ขั้นที่ 2', 'ขั้นที่ 3', 'ขั้นที่ 4', 'ขั้นที่ 5', 'ขั้นที่ 6']) assert.ok(t.includes(step), step);
  for (const phrase of [
    'mochi-ask',
    'mochi-plan',
    'mochi-canvas',
    'ปุ่ม, ตัวเลือก',
    'ห้ามแก้ไฟล์ใดๆ จนกว่าผู้ใช้อนุมัติ',
    'server ก่อน',
    'ARCHITECTURE.md',
    'docs/',
    'SECURITY.md'
  ])
    assert.ok(t.includes(phrase), phrase);
  for (const group of ['เคสปกติ', 'เคสผิดพลาด', 'เคส not found', 'speed & performance'])
    assert.ok(t.includes(group), group);
  // backend before frontend, in order
  assert.ok(t.indexOf('types/') < t.indexOf('repositories/') && t.indexOf('repositories/') < t.indexOf('services/'));
  assert.ok(t.indexOf('components/') < t.indexOf('pages/'));
});

test('[happy] CODE_STYLE.md explains every standard folder, the comment rule and the no-any rule', () => {
  const t = read('CODE_STYLE.md');
  for (const dir of [
    'types/',
    'repositories/',
    'services/',
    'libs/',
    'components/',
    'pages/',
    'context/',
    'store/',
    'store/slices/',
    'validation/',
    'utils/'
  ])
    assert.ok(t.includes(`\`${dir}\``), dir);
  assert.ok(t.includes('.repository') && t.includes('.service'));
  assert.ok(t.includes('/* ... */'), 'block comments for complex business logic');
  assert.match(t, /ห้ามใช้ `any`/);
  assert.match(t, /Prettier/);
});

/* What this repository's copy has and a new project cannot use: its banner images, links to files that only exist
   here, and diagrams of Mochi itself. Everything else must be the same as the template. */
const BANNER = /^<p align="center">\n.*?\n<\/p>\n\n/ms;
const WORKFLOW_ONLY_HERE = [
  BANNER,
  /^- [^\n]*\.agents\/skills\/requirements-clarify[^\n]*\n/m,
  / ใช้ผังและภาพตาม \[docs\/visual-guide\.md\][^\n]*?เท่านั้น\)/
];
const SECURITY_ONLY_HERE = [BANNER, /^> \*\*TL;DR\*\*[^\n]*\n\n/m, /^## ภาพรวม: ขอบเขตความเชื่อถือ\n.*?(?=^## กฎพื้นฐาน)/ms];
const without = (text: string, parts: RegExp[]) =>
  parts.reduce((t, re) => {
    assert.match(t, re, 'a part listed as only-here is gone: update the list');
    return t.replace(re, '');
  }, text);

test('[happy] the shared documents stay in sync with the templates new projects receive', () => {
  const tpl = (f: string) =>
    fs.readFileSync(path.join(ROOT, 'src/main/services/playbook/templates', f), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(without(read('WORKFLOW.md'), WORKFLOW_ONLY_HERE), tpl('WORKFLOW.md'));
  assert.equal(read('CODE_STYLE.md'), tpl('CODE_STYLE.md'));
  assert.ok(
    without(read('SECURITY.md'), SECURITY_ONLY_HERE).startsWith(tpl('SECURITY.md')),
    'SECURITY.md = template + Mochi-specific sections'
  );
});

test('[happy] every npm script CI calls exists in package.json', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  for (const name of ['lint', 'format:check', 'test', 'test:matrix', 'build', 'skills:validate', 'check'])
    assert.ok(scripts[name], name);
  assert.match(scripts.check, /lint/);
  assert.match(scripts.check, /format:check/);
});

test('[perf] reading and checking all documents is fast', () => {
  const t0 = Date.now();
  for (const f of DOCS) linksOf(read(f));
  assert.ok(Date.now() - t0 < 500);
});
