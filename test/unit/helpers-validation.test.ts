import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanRelPath,
  parseHelperAnswer,
  parseHelperProposal,
  parseHelperResult,
  parseNext
} from '../../src/main/validation/helpers.validation';
import { parseSlimeJson } from '../../src/main/services/chat/reply-parser.service';
import { parseAgyStream } from '../../src/main/services/chat/agy-stream-parser.service';
import { cardKey, secondsLeft, validateHelpers } from '../../src/renderer/logic/helpers';
import type { HelperRunView } from '../../src/shared/types/helpers';

const worker = (o: Record<string, unknown> = {}) => ({
  title: 'Find callers',
  goal: 'List every caller of save()',
  decided: '',
  scope: ['src'],
  deliver: 'file, line, note',
  criteria: 'every file in src was searched',
  ...o
});

test('[happy] a complete proposal becomes briefs', () => {
  const p = parseHelperProposal({ reason: 'two areas', workers: [worker(), worker({ scope: ['./docs/', 'docs'] })] });
  assert.equal(p?.kind, 'run');
  if (p?.kind !== 'run') return;
  assert.equal(p.reason, 'two areas');
  assert.deepEqual(p.briefs[1].scope, ['docs']);
});

test('[happy] a skip reason is kept, and no field means no proposal', () => {
  assert.deepEqual(parseHelperProposal({ skip: 'one small file' }), { kind: 'skip', reason: 'one small file' });
  assert.equal(parseHelperProposal(undefined), null);
  assert.equal(parseHelperProposal({ workers: [] }), null);
});

for (const field of ['title', 'goal', 'deliver', 'criteria', 'scope']) {
  test(`[error] a brief without "${field}" is never run`, () => {
    const p = parseHelperProposal({ workers: [worker({ [field]: undefined })] });
    assert.equal(p?.kind, 'incomplete');
    if (p?.kind === 'incomplete') assert.match(p.problems.join(), new RegExp(field));
  });
}

test('[edge] more than three helpers is refused, not cut silently', () => {
  assert.equal(parseHelperProposal({ workers: [worker(), worker(), worker(), worker()] })?.kind, 'incomplete');
});

test('[edge] only paths inside the project are usable', () => {
  assert.equal(cleanRelPath('src\\api\\'), 'src/api');
  for (const p of ['', '../x', 'a/../../b', '/etc', 'C:/x', 42]) assert.equal(cleanRelPath(p), '');
});

test('[happy] a result keeps findings, lines and what was not checked', () => {
  const r = parseHelperResult({
    summary: 'two',
    findings: [
      { file: './src\\a.ts', line: 3, note: 'x' },
      { file: 'b', line: -1 }
    ],
    notChecked: []
  });
  assert.deepEqual(r?.findings[0], { file: 'src/a.ts', line: 3, note: 'x' });
  assert.equal(r?.findings[1].line, null);
  assert.deepEqual(r?.notChecked, []);
});

test('[error] an answer in another form is not a result', () => {
  assert.equal(parseHelperResult({ reply: 'hi' }), null);
  assert.equal(parseHelperResult('text'), null);
  assert.equal(parseHelperResult({ summary: 'x' })?.notChecked, null);
});

test('[edge] answers from the page are checked', () => {
  const id = 'hr_0123456789ab';
  assert.deepEqual(parseHelperAnswer({ id, action: 'allow', picked: [0, 0, 2, 9, 'x'] })?.picked, [0, 2]);
  assert.equal(parseHelperAnswer({ id, action: 'run' }), null);
  assert.equal(parseHelperAnswer({ id: 'nope', action: 'allow' }), null);
});

test('[edge] next labels are limited to three different ones', () => {
  assert.deepEqual(parseNext(['a', 'a', 'b', 'c', 'd']), ['a', 'b', 'c']);
  assert.deepEqual(parseNext('a'), []);
});

test('[happy] the reply parser passes the proposal on', () => {
  const p = parseSlimeJson(JSON.stringify({ reply: 'ok', helpers: { workers: [worker()] }, next: ['Plan it'] }));
  assert.equal(p.helpers?.kind, 'run');
  assert.deepEqual(p.next, ['Plan it']);
});

test('[happy] a sub-agent that agy starts itself is seen as an agent step', () => {
  const line = JSON.stringify({
    event: 'step_update',
    step_update: { step_index: 1, state: 'ACTIVE', step_type: 'subagent', subagent_info: { role: 'research' } }
  });
  assert.equal(parseAgyStream(line).items[0].kind, 'agent');
});

test('[edge] a stored report is checked before it is drawn', () => {
  const ok = validateHelpers({ helpers: [{ title: 't', status: 'passed', findings: [{ file: 'a', line: 2 }] }] });
  assert.equal(ok.ok, true);
  const odd = validateHelpers({ helpers: [{ title: 't', status: 'great' }] });
  if (odd.ok) assert.equal(odd.value.helpers[0].status, 'failed');
  assert.equal(validateHelpers({}).ok, false);
  assert.equal(validateHelpers(null).ok, false);
});

test('[edge] progress text does not redraw the card, a new question does', () => {
  const v = {
    id: 'x',
    phase: 'running',
    missing: null,
    question: null,
    changed: [],
    helpers: []
  } as unknown as HelperRunView;
  assert.equal(cardKey(v), cardKey({ ...v, startedAt: 5 }));
  assert.notEqual(cardKey(v), cardKey({ ...v, question: { helper: 0, text: 'q', options: [] } }));
  assert.equal(secondsLeft(null), 0);
  assert.equal(secondsLeft(1500, 1000), 1);
});

test('[perf] a large result is parsed quickly', () => {
  const findings = Array.from({ length: 20_000 }, (_, i) => ({ file: `src/${i}.ts`, line: 1, note: 'n' }));
  const began = performance.now();
  assert.equal(parseHelperResult({ summary: 's', findings, notChecked: [] })?.findings.length, 40);
  assert.ok(performance.now() - began < 200);
});
