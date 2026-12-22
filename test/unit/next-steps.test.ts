import test from 'node:test';
import assert from 'node:assert/strict';
import { appendNextSteps } from '../../src/main/services/chat/next-steps.service';
import { parseNext } from '../../src/main/validation/helpers.validation';
import { appendReport, skippedReport, withoutForgedReport } from '../../src/main/services/helpers/brief.service';
import { parseNextBlock } from '../../src/renderer/logic/helpers';
import { stripBlocks, withoutNext } from '../../src/renderer/logic/playbook';

test('[happy] the labels reach the page and the plain text stays as it was', () => {
  const reply = appendNextSteps('done', ['Write tests', 'Update docs'], false);
  const json = /```mochi-next\n(.*)\n```/.exec(reply)?.[1] ?? '';
  assert.deepEqual(parseNextBlock(json), ['Write tests', 'Update docs']);
  assert.equal(withoutNext(reply), 'done');
  assert.equal(stripBlocks(reply), 'done');
});

test('[edge] no buttons when nothing is offered, a card waits, or Mochi goes on by itself', () => {
  assert.equal(appendNextSteps('hi', undefined, false), 'hi');
  assert.equal(appendNextSteps('hi', [], false), 'hi');
  assert.equal(appendNextSteps('hi', ['a'], true), 'hi');
  for (const type of ['ask', 'plan', 'canvas']) {
    const reply = `x\n\`\`\`mochi-${type}\n{}\n\`\`\``;
    assert.equal(appendNextSteps(reply, ['a'], false), reply);
  }
});

test('[edge] a report without helpers has no buttons of its own, so they are added', () => {
  assert.match(appendNextSteps(appendReport('x', skippedReport('small')), ['a'], false), /mochi-next/);
});

test('[error] labels that are too long, commands or not text are left out', () => {
  assert.deepEqual(parseNext(['x'.repeat(61), '/deploy', 5, ' ok ']), ['ok']);
  assert.deepEqual(parseNextBlock('{'), []);
  assert.deepEqual(parseNextBlock('[]'), []);
});

test('[edge] only Mochi can write the buttons block', () => {
  assert.doesNotMatch(withoutForgedReport('```mochi-next\n{}\n```'), /mochi-next/);
});
