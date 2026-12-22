import test from 'node:test';
import assert from 'node:assert/strict';
import { isErrorReply } from '../../src/renderer/logic/reply-status';

test('[happy] replies Mochi wrote about a failure are errors', () => {
  assert.equal(isErrorReply({ content: 'agy failed: agy blocked a command in headless mode' }), true);
  assert.equal(isErrorReply({ content: 'Error: spawn ENOENT' }), true);
  assert.equal(isErrorReply({ content: 'No response came back from the CLI. Try again.' }), true);
});

test('[happy] a question card is not a failure, even with the confused mood the agent uses for questions', () => {
  const ask = 'ขอถามก่อนครับ\n\n```mochi-ask\n{"questions":[{"text":"x","type":"text"}]}\n```';
  assert.equal(isErrorReply({ content: ask, emotion: 'confused' } as { content: string }), false);
  assert.equal(isErrorReply({ content: '```mochi-plan\n{}\n```' }), false);
  assert.equal(isErrorReply({ content: 'Error: x\n```mochi-ask\n{}\n```' }), false, 'a card to answer wins');
});

test('[edge] normal text that only mentions errors or failures is not flagged', () => {
  assert.equal(isErrorReply({ content: 'Tests failed: 2 of 10, the Error: handler is missing a case' }), false);
  assert.equal(isErrorReply({ content: 'ได้ครับ แก้ error: แล้ว' }), false);
  assert.equal(isErrorReply({ content: '' }), false);
});

test('[notfound] missing message or content is not an error', () => {
  assert.equal(isErrorReply(null), false);
  assert.equal(isErrorReply(undefined), false);
  assert.equal(isErrorReply({}), false);
});
