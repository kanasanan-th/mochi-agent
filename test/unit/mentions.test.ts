import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findMentions,
  findSlashTokens,
  leadingSlash,
  mentionAtCaret,
  MENTION_LIMIT,
  slashAtCaret
} from '../../src/shared/mentions';

test('[happy] @paths are found with their position, at the start or after a space, bracket or quote', () => {
  const text = 'look at @src/a.ts and (@docs/guide.md) or "@README.md"';
  const m = findMentions(text);
  assert.deepEqual(
    m.map((x) => x.path),
    ['src/a.ts', 'docs/guide.md', 'README.md']
  );
  assert.equal(text.slice(m[0].start, m[0].end), '@src/a.ts');
  assert.equal(findMentions('@first at the start')[0].path, 'first');
});

test('[edge] a sentence full stop, comma or bracket after the path is not part of it; a folder slash is', () => {
  assert.equal(findMentions('see @a/b.ts.')[0].path, 'a/b.ts');
  assert.equal(findMentions('see @a/b.ts, then')[0].path, 'a/b.ts');
  assert.equal(findMentions('open @docs/ now')[0].path, 'docs/');
  assert.equal(findMentions('open (@docs/).')[0].path, 'docs/');
  assert.equal(findMentions('@src/my.file.test.ts?')[0].path, 'src/my.file.test.ts');
});

test('[edge] e-mail addresses, lone @, @/ and @. are not mentions, and Thai text around a mention works', () => {
  assert.deepEqual(findMentions('mail me at name@host.com'), []);
  assert.deepEqual(findMentions('a @ b'), []);
  assert.deepEqual(findMentions('@/ and @. and @@x'), []);
  const m = findMentions('ช่วยดู @src/ไฟล์.ts หน่อย');
  assert.equal(m[0].path, 'src/ไฟล์.ts');
  const thaiTight = findMentions('ช่วยดู@sass.json');
  assert.equal(thaiTight[0].path, 'sass.json');
});

test('[edge] at most MENTION_LIMIT mentions are read from one message', () => {
  const text = Array.from({ length: MENTION_LIMIT + 15 }, (_, i) => `@f${i}.ts`).join(' ');
  assert.equal(findMentions(text).length, MENTION_LIMIT);
});

test('[happy] the @ being typed at the caret is found for the menu, and only there', () => {
  assert.deepEqual(mentionAtCaret('look at @src/a', 14), { start: 8, query: 'src/a' });
  assert.deepEqual(mentionAtCaret('@', 1), { start: 0, query: '' });
  assert.equal(mentionAtCaret('look at @src/a and more', 21), null, 'the caret is after a space');
  assert.equal(mentionAtCaret('name@host', 9), null, 'an e-mail is not a mention');
  assert.deepEqual(mentionAtCaret('a @b c @d', 9), { start: 7, query: 'd' });
  assert.equal(mentionAtCaret('text', 99), null);
  assert.equal(mentionAtCaret('@x', -5), null);
});

test('[happy] a /command is read only at the very start of the message', () => {
  assert.deepEqual(leadingSlash('/swarm build it'), { start: 0, end: 6, name: 'swarm' });
  assert.deepEqual(leadingSlash('  /plan'), { start: 2, end: 7, name: 'plan' });
  assert.equal(leadingSlash('do /swarm'), null);
  assert.equal(leadingSlash('/'), null);
  assert.equal(leadingSlash('/path/to/file'), null, 'a path is not a command');
  assert.equal(leadingSlash('/a.b:c-d_e ok')?.name, 'a.b:c-d_e');
});

test('[happy] [edge] findSlashTokens and slashAtCaret match inline /commands while skipping URLs and paths', () => {
  assert.deepEqual(
    findSlashTokens('awdawd /ace และใช้/plan-build-verify ด้วย').map((s) => s.name),
    ['ace', 'plan-build-verify']
  );
  assert.deepEqual(findSlashTokens('see https://example.com/ace and /usr/bin/env'), []);
  assert.deepEqual(slashAtCaret('awdawd /ac', 10), { start: 7, query: 'ac' });
  assert.deepEqual(slashAtCaret('ช่วยใช้/ac', 10), { start: 7, query: 'ac' });
  assert.equal(slashAtCaret('https://example.com/ac', 22), null);
});

test('[perf] scanning a very long message for mentions is fast', () => {
  const text = 'word '.repeat(50_000) + '@src/a.ts';
  const t0 = performance.now();
  assert.equal(findMentions(text).length, 1);
  assert.ok(performance.now() - t0 < 500);
});
