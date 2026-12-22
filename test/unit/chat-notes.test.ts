import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import initSqlJs from 'sql.js';
import {
  HISTORY_CHARS,
  applyNotesChange,
  clipMiddle,
  formatChatNotes,
  formatHistory,
  mergeReplyNotes,
  quoteOlder
} from '../../src/main/services/chat/notes.service';
import { parseNoteParts, parseNotesChange, parseStoredNotes } from '../../src/main/validation/chat-notes.validation';
import { parseSlimeJson } from '../../src/main/services/chat/reply-parser.service';
import { buildConversationPrompt } from '../../src/main/services/chat/prompt.service';
import { SlimeDatabase } from '../../src/main/repositories/database.repository';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-notes-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const user = (content: string) => ({ role: 'user', content });
const bot = (content: string) => ({ role: 'assistant', content });

test('[happy] notes in a reply replace the parts it sent and keep the others', () => {
  const first = mergeReplyNotes(null, { goal: ['login'], decided: ['email'] });
  const next = mergeReplyNotes(first, { decided: ['email', '7 days'] });
  assert.deepEqual(next?.parts, { goal: ['login'], decided: ['email', '7 days'], done: [], open: [] });
});

test('[edge] a reply without notes keeps the old ones and counts the miss, the next notes reset it', () => {
  const first = mergeReplyNotes(null, { goal: ['login'] });
  const missed = mergeReplyNotes(mergeReplyNotes(first, null), undefined);
  assert.equal(missed?.misses, 2);
  assert.deepEqual(missed?.parts.goal, ['login']);
  assert.equal(mergeReplyNotes(missed, { open: ['x'] })?.misses, 0);
  assert.equal(mergeReplyNotes(null, null), null);
});

test('[happy] a part the user wrote stays until it is released', () => {
  const edited = applyNotesChange(null, { action: 'save', sessionId: 1, key: 'decided', lines: ['mine'] });
  assert.deepEqual(mergeReplyNotes(edited, { decided: ['other'] })?.parts.decided, ['mine']);
  const released = applyNotesChange(edited, { action: 'release', sessionId: 1, key: 'decided' });
  assert.deepEqual(mergeReplyNotes(released, { decided: ['other'] })?.parts.decided, ['other']);
  assert.equal(applyNotesChange(edited, { action: 'clear', sessionId: 1 }), null);
});

test('[edge] notes are limited in number and length, and doubles are dropped', () => {
  const p = parseNoteParts({ goal: ['a', 'b'], open: Array.from({ length: 30 }, (_, i) => `t${i}`), done: ['x', 'x'] });
  assert.deepEqual([p?.goal?.length, p?.open?.length, p?.done?.length], [1, 8, 1]);
  assert.equal(parseNoteParts({ goal: 'g'.repeat(999) })?.goal?.[0].length, 200);
});

test('[error] notes in another form are ignored', () => {
  for (const raw of [undefined, null, 'x', [], {}, { goal: 5 }, { goal: [] }]) assert.equal(parseNoteParts(raw), null);
  for (const json of [null, '', '{', '[]', '{"parts":1}']) assert.equal(parseStoredNotes(json), null);
  assert.equal(parseNotesChange({ action: 'save', sessionId: 1, key: 'other', lines: [] }), null);
  assert.equal(parseNotesChange({ action: 'save', sessionId: 'x', key: 'goal', lines: [] }), null);
  assert.equal(parseNotesChange({ action: 'save', sessionId: 1, key: 'goal' }), null);
});

test('[happy] the reply parser passes notes on', () => {
  assert.deepEqual(parseSlimeJson(JSON.stringify({ reply: 'ok', notes: { open: ['tests'] } })).notes, {
    open: ['tests']
  });
  assert.equal(parseSlimeJson('{"reply":"ok"}').notes, undefined);
});

test('[happy] older words of the user: the first and the newest stay, browser results do not', () => {
  const many = [user('FIRST'), user('[Browser result 1/6] x'), ...Array.from({ length: 60 }, (_, i) => user(`m${i}`))];
  const q = quoteOlder(many);
  assert.equal(q[0], 'FIRST');
  assert.equal(q.at(-1), 'm59');
  assert.equal(q.length, 20);
  assert.ok(!q.some((t) => t.includes('Browser')));
  assert.deepEqual(quoteOlder([bot('hi')]), []);
});

test('[edge] a long text keeps its beginning and its end', () => {
  const t = clipMiddle(`START ${'x'.repeat(5000)} END`, 300);
  assert.ok(t.length <= 300 && t.startsWith('START') && t.endsWith('END'));
  assert.equal(clipMiddle('short', 300), 'short');
});

test('[edge] twelve long messages fit the budget and every one is still there', () => {
  const history = Array.from({ length: 12 }, (_, i) => ({
    ...(i % 2 ? bot : user)(`M${i} ${'y'.repeat(6000)}`),
    changes: {
      files: Array.from({ length: 20 }, (_, n) => ({ path: `src/${'d'.repeat(60)}${n}.ts`, status: 'modified' }))
    }
  }));
  const text = formatHistory(history as never, HISTORY_CHARS);
  assert.ok(text.length <= HISTORY_CHARS, String(text.length));
  for (let i = 0; i < 12; i++) assert.ok(text.includes(`M${i} `), `M${i}`);
  assert.equal(formatHistory([], HISTORY_CHARS), '(no earlier messages)');
});

test('[happy] notes and quotes reach the prompt as background', () => {
  const notes = applyNotesChange(null, { action: 'save', sessionId: 1, key: 'decided', lines: ['7 days'] });
  const block = formatChatNotes(notes, ['use email']);
  const prompt = buildConversationPrompt(
    'hello',
    [],
    'low',
    { root: null } as never,
    'ask',
    [],
    [],
    false,
    'calm',
    false,
    [],
    '',
    block
  );
  assert.match(prompt, /Decided \(written by the user[^\n]*\n- 7 days/);
  assert.match(prompt, /- use email/);
  assert.ok(prompt.indexOf('7 days') < prompt.indexOf('Earlier messages:'));
  assert.equal(formatChatNotes(null, []), '');
});

test('[happy] notes are stored per chat and go away with the history', async () => {
  const db = new SlimeDatabase();
  await db.init(path.join(tmp, 'a.sqlite'));
  const [a, b] = [db.createSession({ title: 'a' }).id, db.createSession({ title: 'b' }).id];
  const notes = mergeReplyNotes(null, { goal: ['login'] });
  db.setChatNotes(a, notes);
  assert.deepEqual(db.getChatNotes(a), notes);
  assert.equal(db.getChatNotes(b), null);
  db.clearMessages(a);
  assert.equal(db.getChatNotes(a), null);
});

test('[notfound] a chat that does not exist has no notes', async () => {
  const db = new SlimeDatabase();
  await db.init(path.join(tmp, 'b.sqlite'));
  assert.equal(db.getChatNotes(999), null);
  assert.equal(db.hasSession(999), false);
  assert.deepEqual(db.olderUserMessages(999, 12), []);
});

test('[edge] only messages of the user before the recent ones are quoted, the first one included', async () => {
  const db = new SlimeDatabase();
  await db.init(path.join(tmp, 'c.sqlite'));
  const id = db.createSession().id;
  for (let i = 0; i < 100; i++) db.addMessage({ session_id: id, role: i % 2 ? 'assistant' : 'user', content: `c${i}` });
  const older = db.olderUserMessages(id, 12).map((m) => m.content);
  assert.equal(older[0], 'c0');
  assert.equal(older.at(-1), 'c86');
  assert.equal(older.length, 41);
});

test('[edge] a database from before this feature opens and keeps its chats', async () => {
  const file = path.join(tmp, 'old.sqlite');
  const SQL = await initSqlJs();
  const old = new SQL.Database();
  old.run(`CREATE TABLE sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, project_path TEXT,
    provider TEXT, model TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    INSERT INTO sessions (title, created_at, updated_at) VALUES ('old chat', 1, 1);`);
  fs.writeFileSync(file, Buffer.from(old.export()));
  const db = new SlimeDatabase();
  await db.init(file);
  assert.equal(db.listSessions()[0].title, 'old chat');
  assert.equal(db.getChatNotes(1), null);
});

test('[perf] fitting a long chat into a prompt is quick', () => {
  const long = Array.from({ length: 40 }, () => user('z'.repeat(50_000)));
  const began = performance.now();
  quoteOlder(long);
  formatHistory(long as never, HISTORY_CHARS);
  assert.ok(performance.now() - began < 1500);
});
