import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasColour,
  tokenize,
  type CommandKind,
  type PathKind,
  type TokenContext
} from '../../src/renderer/logic/input-tokens';

const ctx = (commands: Record<string, CommandKind> = {}, resolved: Record<string, PathKind> = {}): TokenContext => ({
  commands: new Map(Object.entries(commands)),
  resolved: new Map(Object.entries(resolved))
});
const KNOWN = { plan: 'built-in', review: 'command', swarm: 'skill' } as const;

const types = (text: string, c: TokenContext) =>
  tokenize(text, c)
    .filter((s) => s.type)
    .map((s) => `${s.type}:${s.text}`);

test('[happy] a leading /command is coloured by what it is: built-in, Agent command or skill', () => {
  const c = ctx(KNOWN);
  assert.deepEqual(types('/plan the work', c), ['slash-builtin:/plan']);
  assert.deepEqual(types('/review this', c), ['slash-command:/review']);
  assert.deepEqual(types('/swarm go', c), ['slash-skill:/swarm']);
});

test('[happy] @paths are coloured by what they point at: file, folder, missing; unchecked ones are neutral', () => {
  const c = ctx({}, { 'a.ts': 'file', 'docs/': 'dir', 'ghost.ts': 'missing', '../x': 'outside' });
  assert.deepEqual(types('@a.ts @docs/ @ghost.ts @../x @new.ts', c), [
    'file:@a.ts',
    'folder:@docs/',
    'missing:@ghost.ts',
    'missing:@../x',
    'mention:@new.ts'
  ]);
});

test('[edge] the pieces always add up to the original text, with plain text between them', () => {
  const text = '  /swarm fix @src/a.ts, then (@docs/) ok \n new line @x';
  const segs = tokenize(text, ctx(KNOWN, { 'src/a.ts': 'file', 'docs/': 'dir' }));
  assert.equal(segs.map((s) => s.text).join(''), text);
  assert.deepEqual(
    segs.filter((s) => s.type).map((s) => s.type),
    ['slash-skill', 'file', 'folder', 'mention']
  );
  assert.equal(tokenize('', ctx()).length, 0);
});

test('[edge] a word still being typed is neither right nor wrong; a finished unknown one is flagged', () => {
  const c = ctx(KNOWN);
  assert.deepEqual(types('/sw', c), ['slash-typing:/sw']);
  assert.deepEqual(types('/swa ', c), ['slash-unknown:/swa']);
  assert.deepEqual(types('/unknown rest', c), ['slash-unknown:/unknown']);
  assert.deepEqual(types('/swarm', c), ['slash-skill:/swarm'], 'a known name is right even with nothing after it');
});

test('[edge] only a slash at the very start is a command; a path, a mid-sentence slash and an e-mail are plain text', () => {
  const c = ctx(KNOWN);
  assert.deepEqual(types('do /swarm now', c), []);
  assert.deepEqual(types('/usr/bin/env', c), []);
  assert.deepEqual(types('write to me@host.com', c), []);
  assert.equal(hasColour(tokenize('just words', c)), false);
  assert.equal(hasColour(tokenize('just @words', c)), true);
});

test('[edge] Thai text around the tokens is kept exactly and positions stay right', () => {
  const text = 'ช่วยดู @src/ไฟล์.ts หน่อย';
  const segs = tokenize(text, ctx({}, { 'src/ไฟล์.ts': 'file' }));
  assert.deepEqual(
    segs.map((s) => s.text),
    ['ช่วยดู ', '@src/ไฟล์.ts', ' หน่อย']
  );
  assert.equal(segs[1].type, 'file');
});

test('[error] a name that is both a skill and a built-in follows the context given; unknown path kinds fall back to neutral', () => {
  const c = ctx({ plan: 'skill' });
  assert.deepEqual(types('/plan x', c), ['slash-skill:/plan']);
  assert.deepEqual(types('@a', ctx({}, { a: 'weird' as unknown as PathKind })), ['mention:@a']);
});

test('[sec:A05] markup typed in the box is plain text: segments carry text only, never HTML', () => {
  const segs = tokenize('/<img src=x onerror=alert(1)> @"><script>x</script>', ctx());
  assert.ok(segs.every((s) => typeof s.text === 'string'));
  assert.equal(segs.map((s) => s.text).join(''), '/<img src=x onerror=alert(1)> @"><script>x</script>');
});

test('[perf] colouring a long message on every keystroke is cheap', () => {
  const text = `/swarm ${'word @src/a.ts '.repeat(2000)}`;
  const c = ctx(KNOWN, { 'src/a.ts': 'file' });
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) tokenize(text, c);
  assert.ok(performance.now() - t0 < 1500);
});
