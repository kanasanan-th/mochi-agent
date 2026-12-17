import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import initSqlJs from 'sql.js';
import { SlimeDatabase } from '../../src/main/repositories/database.repository';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-db-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const newDb = async () => {
  const file = path.join(tmp, `t${++n}.sqlite`);
  const db = new SlimeDatabase();
  await db.init(file);
  return { db, file };
};

test('[edge] settings round-trip any JSON value and overwrite in place', async () => {
  const { db } = await newDb();
  assert.equal(db.getSetting('missing', 'fallback'), 'fallback');
  db.setSetting('n', 42);
  db.setSetting('o', { a: [1, 2], b: 'x' });
  db.setSetting('n', 43);
  assert.equal(db.getSetting('n'), 43);
  assert.deepEqual(db.getSetting('o'), { a: [1, 2], b: 'x' });
  assert.deepEqual(db.getAllSettings(), { n: 43, o: { a: [1, 2], b: 'x' } });
});

test('[edge] data survives closing and reopening the file', async () => {
  const { db, file } = await newDb();
  db.setSetting('k', 'v');
  const s = db.createSession({ title: 'kept', project_path: 'C:/P' });
  db.addMessage({ session_id: s.id, role: 'user', content: 'hello' });
  const again = new SlimeDatabase();
  await again.init(file);
  assert.equal(again.getSetting('k'), 'v');
  assert.equal(again.listSessions()[0].title, 'kept');
  assert.equal(again.getMessages(s.id)[0].content, 'hello');
});

test('[edge] [sec:A08] saving writes a temporary file and swaps it in; none is left behind', async () => {
  const { db, file } = await newDb();
  db.setSetting('a', 1);
  assert.equal(fs.existsSync(`${file}.tmp`), false);
  assert.ok(fs.statSync(file).size > 0);
});

test('[happy] messages come back oldest first and respect the limit', async () => {
  const { db } = await newDb();
  const s = db.createSession();
  for (let i = 1; i <= 5; i++)
    db.addMessage({ session_id: s.id, role: i % 2 ? 'user' : 'assistant', content: `m${i}` });
  assert.deepEqual(
    db.getMessages(s.id, 3).map((m) => m.content),
    ['m3', 'm4', 'm5']
  );
});

test('[happy] changes are stored as JSON and come back as objects', async () => {
  const { db } = await newDb();
  const s = db.createSession();
  const changes = {
    root: 'C:/P',
    before: 'a',
    after: 'b',
    total: 1,
    files: [{ path: 'x.txt', status: 'modified', added: 1, removed: 0 }]
  };
  const saved = db.addMessage({ session_id: s.id, role: 'assistant', content: 'done', changes });
  assert.ok(saved);
  assert.deepEqual(db.getMessage(saved.id)?.changes, changes);
  assert.deepEqual(db.getMessages(s.id)[0].changes, changes);
  assert.equal(db.addMessage({ session_id: s.id, role: 'user', content: 'x' })?.changes, null);
  assert.equal(db.getMessages(s.id)[1].changes, null);
});

test('[happy] [sec:A08] a reply keeps its activity; it is checked when stored and again when read back', async () => {
  const { db, file } = await newDb();
  const s = db.createSession();
  const activity = {
    items: [
      {
        id: 't1',
        kind: 'command' as const,
        name: 'Bash',
        detail: 'npm test',
        status: 'ok' as const,
        startedAt: 5,
        ms: 1200
      }
    ],
    truncated: 0,
    log: [{ level: 'tool', text: 'Bash: npm test', time: 5 }],
    ms: 3000
  };
  const saved = db.addMessage({ session_id: s.id, role: 'assistant', content: 'done', activity });
  assert.ok(saved);
  assert.deepEqual(db.getMessage(saved.id)?.activity, activity);
  assert.deepEqual(db.getMessages(s.id)[0].activity, activity);
  assert.equal(db.addMessage({ session_id: s.id, role: 'user', content: 'x' })?.activity, null);
  /* nothing usable is not stored as an empty shell */
  const empty = db.addMessage({
    session_id: s.id,
    role: 'assistant',
    content: 'y',
    activity: { items: [], truncated: 0, log: [], ms: null }
  });
  assert.equal(empty?.activity, null);
  /* a damaged value in the file reads back as no activity, not an error */
  db.db!.run("UPDATE messages SET activity = '{broken' WHERE id = ?", [saved.id]);
  assert.equal(db.getMessage(saved.id)?.activity, null);
  db.db!.run('UPDATE messages SET activity = ? WHERE id = ?', [
    JSON.stringify({ items: [{ kind: 'nope', name: 9 }], log: 'x' }),
    saved.id
  ]);
  assert.equal(db.getMessage(saved.id)?.activity?.items[0].kind, 'tool');
  assert.ok(file);
});

test("[happy] updating a message's changes persists (undo marks files as reverted)", async () => {
  const { db } = await newDb();
  const s = db.createSession();
  const m = db.addMessage({ session_id: s.id, role: 'assistant', content: 'x', changes: { files: [{ path: 'a' }] } });
  assert.ok(m);
  db.updateMessageChanges(m.id, { files: [{ path: 'a', reverted: true }] });
  assert.equal(db.getMessage(m.id)?.changes?.files?.[0]?.reverted, true);
});

test('[error] [sec:A10] corrupt changes JSON reads as null instead of throwing', async () => {
  const { db } = await newDb();
  const s = db.createSession();
  const m = db.addMessage({ session_id: s.id, role: 'assistant', content: 'x' });
  assert.ok(m && db.db);
  db.db!.run('UPDATE messages SET changes = ? WHERE id = ?', ['{not json', m.id]);
  assert.equal(db.getMessage(m.id)?.changes, null);
  assert.equal(db.getMessages(s.id)[0].changes, null);
});

test('[happy] sessions list their message count and files changed, ignoring undone files', async () => {
  const { db } = await newDb();
  const s = db.createSession({ title: 'a' });
  db.addMessage({ session_id: s.id, role: 'user', content: 'go' });
  db.addMessage({
    session_id: s.id,
    role: 'assistant',
    content: 'one',
    changes: { files: [{ path: 'a' }, { path: 'b', reverted: true }, { path: 'c' }] }
  });
  db.addMessage({ session_id: s.id, role: 'assistant', content: 'two', changes: { files: [{ path: 'd' }] } });
  const other = db.createSession({ title: 'b' });
  const rows = Object.fromEntries(db.listSessions().map((r) => [r.id, r]));
  assert.equal(rows[s.id].message_count, 3);
  assert.equal(rows[s.id].files_changed, 3);
  assert.equal(rows[other.id].files_changed, 0);
});

test('[happy] sessions are listed most recently updated first, and adding a message bumps one', async () => {
  const { db } = await newDb();
  const a = db.createSession({ title: 'a' });
  await new Promise((r) => setTimeout(r, 5));
  db.createSession({ title: 'b' });
  assert.deepEqual(
    db.listSessions().map((s) => s.title),
    ['b', 'a']
  );
  await new Promise((r) => setTimeout(r, 5));
  db.addMessage({ session_id: a.id, role: 'user', content: 'x' });
  assert.deepEqual(
    db.listSessions().map((s) => s.title),
    ['a', 'b']
  );
});

test('[happy] deleting a session removes its messages and nothing else', async () => {
  const { db } = await newDb();
  const a = db.createSession();
  const b = db.createSession();
  db.addMessage({ session_id: a.id, role: 'user', content: 'a' });
  db.addMessage({ session_id: b.id, role: 'user', content: 'b' });
  db.deleteSession(a.id);
  assert.deepEqual(
    db.listSessions().map((s) => s.id),
    [b.id]
  );
  assert.equal(db.getMessages(a.id).length, 0);
  assert.equal(db.getMessages(b.id).length, 1);
});

test('[happy] clearMessages empties one chat and keeps the session', async () => {
  const { db } = await newDb();
  const s = db.createSession();
  db.addMessage({ session_id: s.id, role: 'user', content: 'x' });
  db.clearMessages(s.id);
  assert.equal(db.getMessages(s.id).length, 0);
  assert.equal(db.listSessions().length, 1);
});

test('[edge] recent projects: newest first, no duplicates (case-insensitive), capped at 12', async () => {
  const { db } = await newDb();
  for (let i = 0; i < 15; i++) db.addRecentProject(path.join(tmp, `p${i}`));
  db.addRecentProject(path.join(tmp, 'P3').toUpperCase());
  const list = db.getRecentProjects();
  assert.equal(list.length, 12);
  assert.equal(list.filter((p) => p.toLowerCase().endsWith('p3')).length, 1);
  assert.ok(list[0].toLowerCase().endsWith('p3'));
});

test('[edge] an old database (no session_id, no changes column) is migrated and loses nothing', async () => {
  const file = path.join(tmp, 'old.sqlite');
  const SQL = await initSqlJs();
  const old = new SQL.Database();
  old.run(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
           CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL, content TEXT NOT NULL,
             emotion TEXT DEFAULT 'idle', effect TEXT DEFAULT 'none', provider TEXT, model TEXT, effort TEXT, created_at INTEGER NOT NULL);`);
  old.run("INSERT INTO settings VALUES ('provider', '\"claude\"')");
  old.run("INSERT INTO messages (role, content, created_at) VALUES ('user', 'before the upgrade', 1)");
  fs.writeFileSync(file, Buffer.from(old.export()));

  const db = new SlimeDatabase();
  await db.init(file);
  assert.equal(db.getSetting('provider'), 'claude');
  const sessions = db.listSessions();
  assert.equal(sessions.length, 1, 'orphaned messages get a session');
  const msgs = db.getMessages(sessions[0].id);
  assert.equal(msgs[0].content, 'before the upgrade');
  assert.equal(msgs[0].changes, null);
  assert.equal(msgs[0].activity, null, 'the new activity column is added to an old database');
  db.addMessage({ session_id: sessions[0].id, role: 'assistant', content: 'new', changes: { files: [] } });
  assert.equal(db.getMessages(sessions[0].id).length, 2);
});

test('[edge] [llm:LLM04] [llm:LLM10] memories: scoped by project, de-duplicated, capped and deletable', async () => {
  const { db, file } = await newDb();
  const added = db.addMemories(['Prefers Thai replies', 'prefers thai replies', '  ', 'ab'], null);
  assert.deepEqual(added, ['Prefers Thai replies']);
  db.addMemories(['Uses pnpm'], 'C:\\proj\\a');
  db.addMemories(['Uses yarn'], 'C:\\proj\\b');
  assert.deepEqual(
    db.listMemories('C:\\proj\\a').map((m) => m.text),
    ['Prefers Thai replies', 'Uses pnpm']
  );
  assert.deepEqual(
    db.listMemories(null).map((m) => m.text),
    ['Prefers Thai replies']
  );
  // survives reopening
  const db2 = new SlimeDatabase();
  await db2.init(file);
  assert.equal(db2.listAllMemories().length, 3);
  const id = db2.listAllMemories()[0].id;
  db2.deleteMemory(id);
  assert.equal(db2.listAllMemories().length, 2);
  // cap keeps the newest
  for (let i = 0; i < 12; i++) db2.addMemories([`fact number ${i}`], null, { max: 5 });
  assert.equal(db2.listAllMemories().length, 5);
  assert.equal(db2.listAllMemories()[0].text, 'fact number 11');
  db2.clearMemories();
  assert.equal(db2.listAllMemories().length, 0);
});

test('[perf] a chat with 500 messages lists quickly', async () => {
  const { db } = await newDb();
  const s = db.createSession({ title: 'big' });
  for (let i = 0; i < 500; i++)
    db.addMessage({ session_id: s.id, role: i % 2 ? 'assistant' : 'user', content: `message ${i}` });
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) db.getMessages(s.id, 80);
  assert.ok(db.getMessages(s.id, 80).length === 80);
  assert.ok(performance.now() - t0 < 1500);
});
