import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PHASES,
  LIMITS,
  validateAsk as rawValidateAsk,
  validatePlan as rawValidatePlan,
  validateCanvas as rawValidateCanvas,
  parseBlock,
  extractBlocks,
  formatAnswers,
  missingRequired,
  formatPlanDecision,
  formatCanvasDecision,
  phasePrompt,
  startPlaybook,
  normalizePlaybook,
  advance,
  goTo,
  normalizePlaybookMap
} from '../../src/renderer/logic/playbook';
import type { AskAnswer, ValidationResult } from '../../src/renderer/types/playbook.types';

/* Tests assert `ok` first, so expose value/error without re-narrowing each access. */
interface Loose<T> {
  ok: boolean;
  value: T;
  error: string;
}
const loose = <T>(r: ValidationResult<T>): Loose<T> => r as unknown as Loose<T>;
const validateAsk = (o: unknown) => loose(rawValidateAsk(o));
const validatePlan = (o: unknown) => loose(rawValidatePlan(o));
const validateCanvas = (o: unknown) => loose(rawValidateCanvas(o));

const ask = (over = {}) => ({
  questions: [
    {
      id: 'goal',
      text: 'เป้าหมาย?',
      type: 'choice',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' }
      ]
    }
  ],
  ...over
});

test('[happy] a valid ask block is accepted and normalised', () => {
  const r = validateAsk(ask({ title: '  ถาม  ' }));
  assert.equal(r.ok, true);
  assert.equal(r.value.title, 'ถาม');
  assert.equal(r.value.questions[0].type, 'choice');
  assert.equal(r.value.questions[0].allowOther, true);
});

test('[edge] ask: limits, duplicate ids, short option lists and text questions', () => {
  const many = { questions: Array.from({ length: 9 }, (_, i) => ({ text: `q${i}`, type: 'text' })) };
  assert.equal(validateAsk(many).value.questions.length, LIMITS.questions);
  const dup = validateAsk({
    questions: [
      { id: 'x', text: 'a', type: 'text' },
      { id: 'x', text: 'b', type: 'text' }
    ]
  });
  assert.deepEqual(
    dup.value.questions.map((q) => q.id),
    ['x', 'x_']
  );
  const oneOption = validateAsk({ questions: [{ text: 'pick', type: 'choice', options: [{ label: 'only' }] }] });
  assert.equal(oneOption.value.questions[0].type, 'text'); // a choice needs at least two options
  const opts = validateAsk({
    questions: [{ text: 'p', type: 'multi', options: Array.from({ length: 20 }, (_, i) => `o${i}`) }]
  });
  assert.equal(opts.value.questions[0].options.length, LIMITS.options);
  assert.equal(
    validateAsk({ questions: [{ text: 'x'.repeat(5000), type: 'text' }] }).value.questions[0].text.length,
    LIMITS.text
  );
});

test('[error] ask: bad shapes are rejected without throwing', () => {
  for (const bad of [null, 5, 'x', {}, { questions: 'no' }, { questions: [] }, { questions: [{ text: '' }] }])
    assert.equal(validateAsk(bad).ok, false);
});

test('[error] parseBlock: invalid JSON, oversize and unknown types', () => {
  assert.equal(parseBlock('mochi-ask', '{bad').ok, false);
  assert.match(loose(parseBlock('mochi-ask', '{bad')).error, /invalid JSON/);
  assert.equal(parseBlock('mochi-ask', 'x'.repeat(LIMITS.json + 1)).ok, false);
  assert.equal(parseBlock('mochi-evil', '{}').ok, false);
  assert.equal(parseBlock('mochi-ask', undefined).ok, false);
});

test('[happy] a plan with decisions validates; doc paths cannot escape the project', () => {
  const r = validatePlan({
    steps: ['server ก่อน', { text: 'หน้าบ้าน' }],
    decisions: [
      { id: 'lib', text: 'ไลบรารี', options: [{ value: 'x', label: 'X', recommended: true }, 'Y'] },
      { text: 'one option only', options: ['a'] }
    ],
    docs: [
      { path: 'FEATURE.md', change: 'add' },
      { path: '../secret', change: 'x' },
      { path: '/etc/passwd', change: 'x' },
      { path: 'C:\\Windows\\x', change: 'x' }
    ],
    risks: ['r1']
  });
  assert.equal(r.ok, true);
  assert.equal(r.value.steps.length, 2);
  assert.equal(r.value.decisions.length, 1);
  assert.equal(r.value.decisions[0].options[0].recommended, true);
  assert.deepEqual(
    r.value.docs.map((d) => d.path),
    ['FEATURE.md']
  );
  assert.equal(validatePlan({ steps: [] }).ok, false);
  assert.equal(validatePlan({}).ok, false);
});

test('[edge] canvas: page and total size limits, empty pages dropped', () => {
  const big = '<p>x</p>'.repeat(10_000);
  const r = validateCanvas({
    pages: [
      { name: 'a', html: big },
      { name: 'b', html: '' },
      { name: 'c', html: '<b>ok</b>' }
    ]
  });
  assert.equal(r.ok, true);
  assert.ok(r.value.pages[0].html.length <= LIMITS.pageHtml);
  assert.equal(r.value.pages.at(-1)?.html, '<b>ok</b>');
  const total = validateCanvas({ pages: Array.from({ length: 8 }, () => ({ html: 'x'.repeat(LIMITS.pageHtml) })) });
  assert.ok(total.value.pages.length * LIMITS.pageHtml <= LIMITS.canvasHtml + LIMITS.pageHtml);
  assert.equal(validateCanvas({ pages: [] }).ok, false);
});

test('[sec:A05][llm:LLM05] canvas html is kept as text here; sanitising happens at render (script is not executed by this module)', () => {
  const r = validateCanvas({ pages: [{ html: '<img src=x onerror=alert(1)><script>evil()</script>' }] });
  assert.equal(r.ok, true); // validation limits size; the renderer sanitises and sandboxes
});

test('[happy] extractBlocks finds blocks in a reply and reports bad ones', () => {
  const md =
    'intro\n```mochi-ask\n{"questions":[{"text":"x","type":"text"}]}\n```\ntext\n```mochi-plan\n{bad}\n```\n```js\nnot a block\n```';
  const blocks = extractBlocks(md);
  assert.deepEqual(
    blocks.map((b) => [b.type, b.ok]),
    [
      ['mochi-ask', true],
      ['mochi-plan', false]
    ]
  );
});

test('[happy] answers are written back as readable text', () => {
  const a = validateAsk(
    ask({
      questions: [
        {
          id: 'goal',
          text: 'เป้าหมาย?',
          type: 'choice',
          options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' }
          ]
        },
        { id: 'more', text: 'อื่นๆ', type: 'text', required: false }
      ]
    })
  ).value;
  const text = formatAnswers(a, { goal: { values: ['b'], other: 'และอย่างอื่น' }, more: { other: 'ไม่มี' } as AskAnswer });
  assert.match(text, /เป้าหมาย\? → B, และอย่างอื่น/);
  assert.match(text, /อื่นๆ → ไม่มี/);
  assert.match(formatAnswers(a, {}), /\(ไม่ตอบ\)/);
});

test('[error] required questions are reported when unanswered', () => {
  const a = validateAsk(ask()).value;
  assert.equal(missingRequired(a, {}).length, 1);
  assert.equal(missingRequired(a, { goal: { values: ['a'] } as AskAnswer }).length, 0);
  assert.equal(missingRequired(a, { goal: { other: 'custom' } as AskAnswer }).length, 0);
});

test('[happy] plan and canvas decisions become messages', () => {
  const plan = validatePlan({
    steps: ['s'],
    decisions: [
      {
        id: 'd',
        text: 'เลือก',
        type: 'checkbox',
        options: [
          { value: 'x', label: 'X' },
          { value: 'y', label: 'Y' }
        ]
      }
    ]
  }).value;
  const yes = formatPlanDecision(plan, { approved: true, choices: { d: ['x', 'y'] } });
  assert.match(yes, /^อนุมัติแผน ✓/);
  assert.match(yes, /เลือก → X, Y/);
  assert.match(yes, /ไปขั้นถัดไปได้/);
  const no = formatPlanDecision(plan, { approved: false, note: 'ขอแยกโมดูล' });
  assert.match(no, /^ขอแก้แผน/);
  assert.match(no, /หมายเหตุ: ขอแยกโมดูล/);
  assert.doesNotMatch(no, /ไปขั้นถัดไปได้/);
  const canvas = validateCanvas({ pages: [{ html: '<p>a</p>' }], suggestions: [{ value: 's1', label: 'ค้นหา' }] }).value;
  assert.match(formatCanvasDecision(canvas, { approved: true, picked: ['s1'] }), /ฟีเจอร์ที่ขอเพิ่ม: ค้นหา/);
});

test('[happy] every phase has a prompt that points at WORKFLOW.md and shows the right block', () => {
  assert.equal(PHASES.length, 6);
  for (const p of PHASES) {
    const text = phasePrompt(p.id, { title: 'ระบบ X' });
    assert.match(text, new RegExp(`ขั้นที่ ${p.id}/6`));
    assert.match(text, /WORKFLOW\.md/);
    assert.match(text, /ระบบ X/);
  }
  assert.match(phasePrompt(1), /mochi-ask/);
  assert.match(phasePrompt(2), /mochi-plan/);
  assert.match(phasePrompt(3), /mochi-canvas/);
  assert.match(phasePrompt(5), /server ก่อน/);
  assert.match(phasePrompt(5), /security/);
  assert.match(phasePrompt(2), /ห้ามแก้ไฟล์จนกว่า/);
});

test('[edge] phase prompts carry the user note but cap its length', () => {
  assert.match(phasePrompt(1, { note: 'อยากได้แบบเรียบง่าย' }), /อยากได้แบบเรียบง่าย/);
  assert.ok(phasePrompt(1, { note: 'x'.repeat(5000) }).length < 3000);
  assert.match(phasePrompt(99), /ขั้นที่ 1\/6/); // unknown phase falls back to the first
});

test('[happy] playbook state advances, finishes and can jump', () => {
  let pb = startPlaybook('  ฟีเจอร์ A ');
  assert.deepEqual([pb.phase, pb.title], [1, 'ฟีเจอร์ A']);
  pb = advance(pb);
  assert.deepEqual([pb.phase, pb.done], [2, [1]]);
  pb = goTo(pb, 5);
  assert.equal(pb.phase, 5);
  assert.equal(goTo(pb, 9).phase, 5);
  const last = advance({ ...pb, phase: 6 });
  assert.equal(last.finished, true);
  assert.equal(last.phase, 6);
});

test('[error] saved playbook data is repaired or dropped', () => {
  assert.equal(normalizePlaybook(null), null);
  assert.equal(normalizePlaybook({ phase: 9 }), null);
  assert.deepEqual(normalizePlaybook({ phase: 3, title: 7, done: [1, 'x', 9, 2] }), {
    phase: 3,
    title: '',
    startedAt: 0,
    done: [1, 2]
  });
  const map = normalizePlaybookMap({ 'sess-1': { phase: 2 }, 'bad id!': { phase: 2 }, s2: { phase: 0 } });
  assert.deepEqual(Object.keys(map), ['sess-1']);
  assert.deepEqual(normalizePlaybookMap('x'), {});
});

test('[perf] validating the largest allowed blocks is fast', () => {
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) {
    validateAsk({
      questions: Array.from({ length: 4 }, (_, j) => ({
        text: 'q'.repeat(400),
        type: 'multi',
        options: Array.from({ length: 8 }, (_, k) => `opt ${j}-${k}`)
      }))
    });
    validateCanvas({ pages: Array.from({ length: 8 }, () => ({ html: '<div>x</div>'.repeat(3000) })) });
  }
  assert.ok(performance.now() - t0 < 1500);
});
