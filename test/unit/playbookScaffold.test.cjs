const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  scaffoldDocs,
  docsStatus,
  detectCommands,
  fill,
  DOC_FILES,
  POINTER_FILES
} = require('../../src/main/services/playbook/scaffold.service.ts');

const TEMPLATES = path.resolve(__dirname, '../../src/main/services/playbook/templates');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'scaffold-'));

test('[happy] every template exists and the set matches the documented list', () => {
  for (const f of DOC_FILES) assert.ok(fs.existsSync(path.join(TEMPLATES, f)), f);
  assert.deepEqual(DOC_FILES.slice().sort(), [
    'AGENTS.md',
    'ARCHITECTURE.md',
    'CHANGELOG.md',
    'CODE_STYLE.md',
    'DESIGN.md',
    'FEATURE.md',
    'ROADMAP.md',
    'SECURITY.md',
    'WORKFLOW.md'
  ]);
});

test('[happy] scaffold creates the docs and the pointer files that reference AGENTS.md', () => {
  const d = tmp();
  fs.writeFileSync(
    path.join(d, 'package.json'),
    JSON.stringify({
      name: 'demo-app',
      scripts: { test: 'node --test', check: 'npm run lint && npm test', dev: 'vite' }
    })
  );
  const r = scaffoldDocs(d, { templatesDir: TEMPLATES, name: 'Demo App' });
  for (const f of DOC_FILES) assert.ok(fs.existsSync(path.join(d, f)), f);
  assert.ok(r.created.includes('AGENTS.md') && r.created.includes('docs/README.md'));
  assert.equal(r.skipped.length, 0);
  for (const f of Object.keys(POINTER_FILES)) {
    const text = fs.readFileSync(path.join(d, f), 'utf8');
    assert.match(text, /AGENTS\.md/, f);
  }
  assert.match(fs.readFileSync(path.join(d, 'CLAUDE.md'), 'utf8'), /^# CLAUDE\.md\n\n@AGENTS\.md/);
  assert.match(fs.readFileSync(path.join(d, '.cursor/rules/project.mdc'), 'utf8'), /alwaysApply: true/);
  const agents = fs.readFileSync(path.join(d, 'AGENTS.md'), 'utf8');
  assert.match(agents, /Demo App/);
  assert.match(agents, /npm run check/);
  assert.match(agents, /## Project Overview/);
  for (const h of ['## Stack', '## Folder Structure', '## Rules']) assert.match(agents, new RegExp(h));
  for (const f of [
    'WORKFLOW.md',
    'SECURITY.md',
    'CODE_STYLE.md',
    'ARCHITECTURE.md',
    'DESIGN.md',
    'FEATURE.md',
    'ROADMAP.md',
    'CHANGELOG.md'
  ])
    assert.match(agents, new RegExp(`\\(${f}\\)`), `AGENTS.md links ${f}`);
});

test('[edge] scaffold never overwrites existing files and can be run twice', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'AGENTS.md'), 'MY OWN RULES');
  const first = scaffoldDocs(d, { templatesDir: TEMPLATES });
  assert.ok(first.skipped.includes('AGENTS.md'));
  assert.equal(fs.readFileSync(path.join(d, 'AGENTS.md'), 'utf8'), 'MY OWN RULES');
  const second = scaffoldDocs(d, { templatesDir: TEMPLATES });
  assert.equal(second.created.length, 0);
  assert.equal(second.skipped.length, first.created.length + first.skipped.length);
});

test('[error][notfound] missing folder or templates give clear errors', () => {
  assert.throws(
    () => scaffoldDocs(path.join(os.tmpdir(), 'nope-' + Date.now()), { templatesDir: TEMPLATES }),
    /project folder not found/
  );
  assert.throws(() => scaffoldDocs('', { templatesDir: TEMPLATES }), /project folder not found/);
  assert.throws(
    () => scaffoldDocs(tmp(), { templatesDir: path.join(os.tmpdir(), 'no-templates-' + Date.now()) }),
    /templates folder not found/
  );
  const file = path.join(tmp(), 'f.txt');
  fs.writeFileSync(file, 'x');
  assert.throws(() => scaffoldDocs(file, { templatesDir: TEMPLATES }), /project folder not found/);
});

test('[sec:A01] a linked folder that leads outside the project is refused', (t) => {
  const outside = tmp();
  const d = tmp();
  try {
    fs.symlinkSync(outside, path.join(d, '.github'), 'junction');
  } catch {
    t.skip('symlinks are not available here');
    return;
  }
  assert.throws(() => scaffoldDocs(d, { templatesDir: TEMPLATES }), /outside the project/);
  assert.equal(fs.readdirSync(outside).length, 0, 'nothing was written outside');
});

test('[sec:A05] placeholders are filled from fixed variables only; project names cannot inject templates', () => {
  assert.equal(
    fill('{{PROJECT_NAME}} / {{UNKNOWN}}', { PROJECT_NAME: '{{CHECK_COMMAND}}' }),
    '{{CHECK_COMMAND}} / {{UNKNOWN}}'
  );
  const d = tmp();
  scaffoldDocs(d, { templatesDir: TEMPLATES, name: '../../evil' });
  assert.ok(fs.existsSync(path.join(d, 'AGENTS.md')));
  assert.equal(fs.existsSync(path.join(d, '..', '..', 'evil')), false);
});

test('[happy] command detection falls back to placeholders for non-Node projects', () => {
  const d = tmp();
  assert.equal(detectCommands(d).CHECK_COMMAND, '{{CHECK_COMMAND}}');
  fs.writeFileSync(path.join(d, 'package.json'), '{"scripts":{"test":"x"}}');
  assert.equal(detectCommands(d).CHECK_COMMAND, 'npm test');
  fs.writeFileSync(path.join(d, 'package.json'), '{broken');
  assert.doesNotThrow(() => detectCommands(d));
});

test('[happy] docsStatus reports what exists', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'AGENTS.md'), 'x');
  const s = docsStatus(d);
  assert.equal(s.docs.find((x) => x.file === 'AGENTS.md').exists, true);
  assert.equal(s.docs.find((x) => x.file === 'WORKFLOW.md').exists, false);
  assert.equal(s.pointers.find((x) => x.file === 'CLAUDE.md').exists, false);
});

test('[perf] scaffolding takes well under a second', () => {
  const d = tmp();
  const t0 = Date.now();
  scaffoldDocs(d, { templatesDir: TEMPLATES });
  assert.ok(Date.now() - t0 < 1000);
});
