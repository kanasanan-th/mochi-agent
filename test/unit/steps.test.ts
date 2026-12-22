import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterRun,
  applyStepsChange,
  enforceDocsOnly,
  isStepDoc,
  startSteps,
  stepNote,
  stepsEnabled,
  toggleProject
} from '../../src/main/services/steps.service';
import { parseStepsChange, parseStoredSteps } from '../../src/main/validation/steps.validation';
import { parseSlimeJson } from '../../src/main/services/chat/reply-parser.service';
import { missingDocs } from '../../src/main/services/playbook/scaffold.service';
import { SlimeDatabase } from '../../src/main/repositories/database.repository';
import { rightsOf, stepsApply, type StepsAction, type StepsState } from '../../src/shared/types/steps';
import type { ChangedFile } from '../../src/main/types/snapshots.types';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-steps-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const at = (phase: number, o: Partial<StepsState> = {}): StepsState => ({
  ...startSteps('login', tmp),
  phase,
  replied: true,
  ...o
});
const click = (s: StepsState, action: StepsAction, phase = s.phase): StepsState | null => {
  const r = applyStepsChange(s, { action, phase });
  assert.ok('state' in r, 'error' in r ? r.error : '');
  return r.state;
};
const refused = (s: StepsState, action: StepsAction, phase = s.phase): void =>
  assert.ok('error' in applyStepsChange(s, { action, phase }), action);
const file = (p: string): ChangedFile => ({ path: p, status: 'modified', revertible: true });

test('[happy] a task goes through all six steps and ends', () => {
  let s: StepsState | null = at(1);
  for (let phase = 1; phase < 6; phase++) {
    s = click({ ...s!, replied: true }, 'next');
    assert.equal(s?.phase, phase + 1);
    assert.equal(s?.replied, false);
  }
  assert.equal(click({ ...s!, replied: true }, 'close'), null);
});

test('[happy] only the implement step has full rights', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(rightsOf), ['read', 'read', 'read', 'docs', 'full', 'docs']);
  assert.ok(stepsApply('agy', 'edit') && !stepsApply('agy', 'ask') && !stepsApply('ollama', 'edit'));
});

test('[error] a step cannot be left before the agent answered, or forwards by more than one', () => {
  refused(at(2, { replied: false }), 'next');
  refused(at(1), 'next', 4);
  refused(at(2), 'back', 5);
  refused(at(3), 'close');
  refused(at(6), 'next');
});

test('[edge] a small task skips the steps only when the agent offered it', () => {
  refused(at(1), 'small');
  refused(at(2, { small: 'typo' }), 'small');
  const s = click(at(1, { small: 'typo' }), 'small');
  assert.equal(s?.phase, 5);
  assert.deepEqual(s?.skipped, [2, 3, 4]);
  assert.equal(click(at(1, { small: 'typo' }), 'full')?.small, '');
});

test('[edge] the mock-up can be left out, and going back asks for the later steps again', () => {
  const s = click(at(3, { replied: false }), 'skipMockup');
  assert.deepEqual([s?.phase, s?.skipped], [4, [3]]);
  refused(at(2), 'skipMockup');
  const back = click(at(5, { skipped: [3] }), 'back', 2);
  assert.deepEqual([back?.phase, back?.skipped, back?.replied], [2, [], false]);
});

test('[error] files that could not be put back block the next step until the user accepts', () => {
  const s = afterRun(at(4), 4, { ok: true, check: { undone: [], failed: ['src/a.ts'] } });
  refused(s, 'next');
  assert.equal(click(click(s, 'accept')!, 'next')?.phase, 5);
});

test('[edge] an answer to an earlier step or a failed run does not open the next step', () => {
  assert.equal(afterRun(at(2, { replied: false }), 1, { ok: true, small: 'x' }).replied, false);
  assert.equal(afterRun(at(1, { replied: false }), 1, { ok: false }).replied, false);
  assert.equal(afterRun(at(1, { replied: false }), 1, { ok: true, small: 'typo' }).small, 'typo');
});

test('[happy] documents are kept and other files put back', async () => {
  const files = ['FEATURE.md', 'docs/a/flow.md', 'docs/mockups/x.html', 'src/a.ts', 'src/NOTES.md', 'package.json'].map(
    file
  );
  const reverted: string[] = [];
  const check = await enforceDocsOnly(
    files,
    async (f) => {
      reverted.push(f);
      return { reverted: true };
    },
    () => {}
  );
  assert.deepEqual(reverted, ['src/a.ts', 'src/NOTES.md', 'package.json']);
  assert.deepEqual(check, { undone: reverted, failed: [] });
  assert.ok(isStepDoc('CLAUDE.md') && isStepDoc('.github/copilot-instructions.md') && !isStepDoc('docs/run.js'));
});

test('[error] a conflict or an error while putting back is reported', async () => {
  const check = await enforceDocsOnly(
    [file('a.ts'), file('b.ts')],
    async (f) => {
      if (f === 'b.ts') throw new Error('locked');
      return { conflict: true };
    },
    () => {}
  );
  assert.deepEqual(check, { undone: [], failed: ['a.ts', 'b.ts'] });
});

test('[happy] the switch is kept per project', () => {
  const on = toggleProject(null, tmp, true);
  assert.ok(stepsEnabled(on, tmp) && !stepsEnabled(on, os.tmpdir()) && !stepsEnabled(on, ''));
  assert.deepEqual(toggleProject(on, tmp, false), []);
  assert.equal(toggleProject(on, tmp, true).length, 1);
});

test('[happy] the note names the step, and only step 1 may offer to skip', () => {
  assert.match(stepNote(at(1)), /step 1 of 6[\s\S]*"small"[\s\S]*mochi-ask/);
  assert.doesNotMatch(stepNote(at(2)), /"small"/);
  assert.equal(parseSlimeJson('{"reply":"ok","small":" one  word "}').small, 'one word');
});

test('[error] unusable input and stored state are refused', () => {
  const good = { sessionId: 1, projectPath: tmp, action: 'next', phase: 1 };
  assert.ok(parseStepsChange(good));
  for (const bad of [null, {}, { ...good, action: 'jump' }, { ...good, phase: 7 }, { ...good, projectPath: '' }])
    assert.equal(parseStepsChange(bad), null);
  for (const json of [null, '', '{', '{"phase":9,"root":"x"}', '{"phase":1}'])
    assert.equal(parseStoredSteps(json), null);
});

test('[happy] the step is stored with the chat and cleared with its history', async () => {
  const db = new SlimeDatabase();
  await db.init(path.join(tmp, 'a.sqlite'));
  const id = db.createSession().id;
  db.setSteps(id, at(4));
  assert.deepEqual(db.getSteps(id), at(4));
  db.clearMessages(id);
  assert.equal(db.getSteps(id), null);
});

test('[notfound] the missing start-up documents are listed', () => {
  assert.equal(missingDocs(tmp).length, 14);
  fs.writeFileSync(path.join(tmp, 'AGENTS.md'), '');
  assert.ok(!missingDocs(tmp).includes('AGENTS.md'));
});

test('[perf] checking many changed files is quick', async () => {
  const many = Array.from({ length: 20_000 }, (_, i) => file(`docs/d${i % 50}/f${i}.md`));
  const began = performance.now();
  await enforceDocsOnly(
    many,
    async () => ({ reverted: true }),
    () => {}
  );
  assert.ok(performance.now() - began < 1000);
});
