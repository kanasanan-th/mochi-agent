const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

function withChanges(row) {
  if (!row) return row;
  try {
    row.changes = row.changes ? JSON.parse(row.changes) : null;
  } catch {
    row.changes = null;
  }
  return row;
}

class SlimeDatabase {
  constructor() {
    this.db = null;
    this.dbPath = null;
  }

  async init(dbPath) {
    this.dbPath = dbPath;
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const SQL = await initSqlJs();
    if (fs.existsSync(dbPath)) {
      const fileBuffer = fs.readFileSync(dbPath);
      this.db = new SQL.Database(fileBuffer);
    } else {
      this.db = new SQL.Database();
    }

    this.db.run(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL DEFAULT 'การผจญภัยใหม่',
        project_path TEXT,
        provider TEXT,
        model TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        emotion TEXT DEFAULT 'idle',
        effect TEXT DEFAULT 'none',
        provider TEXT,
        model TEXT,
        effort TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        text TEXT NOT NULL,
        project_path TEXT,
        created_at INTEGER NOT NULL
      );
    `);

    // Safe migration for existing databases created before session_id existed
    const cols = this.db.exec('PRAGMA table_info(messages)');
    const colNames = (cols[0]?.values || []).map((row) => row[1]);
    if (!colNames.includes('session_id')) {
      this.db.run('ALTER TABLE messages ADD COLUMN session_id INTEGER');
    }
    // Files an agent changed during the turn (JSON), for review and undo.
    if (!colNames.includes('changes')) {
      this.db.run('ALTER TABLE messages ADD COLUMN changes TEXT');
    }

    // Ensure any orphaned messages belong to a default session
    const orphanCountRes = this.db.exec('SELECT COUNT(*) FROM messages WHERE session_id IS NULL');
    const orphanCount = orphanCountRes[0]?.values?.[0]?.[0] || 0;
    if (orphanCount > 0) {
      const existingSessions = this.listSessions(1);
      let targetId;
      if (existingSessions.length > 0) {
        targetId = existingSessions[0].id;
      } else {
        const s = this.createSession({ title: 'บันทึกการผจญภัยเดิม' });
        targetId = s.id;
      }
      this.db.run('UPDATE messages SET session_id = ? WHERE session_id IS NULL', [targetId]);
    }

    this.save();
  }

  save() {
    if (!this.db || !this.dbPath) return;
    // Write a temporary file and swap it in, so a crash mid-write never leaves
    // a half-written database behind.
    const data = this.db.export();
    const tmp = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmp, Buffer.from(data));
    fs.renameSync(tmp, this.dbPath);
  }

  getSetting(key, defaultValue = null) {
    if (!this.db) return defaultValue;
    const stmt = this.db.prepare('SELECT value FROM settings WHERE key = ?');
    stmt.bind([key]);
    let result = defaultValue;
    if (stmt.step()) {
      const row = stmt.getAsObject();
      try {
        result = JSON.parse(row.value);
      } catch {
        result = row.value;
      }
    }
    stmt.free();
    return result;
  }

  setSetting(key, value) {
    if (!this.db) return;
    const serialized = JSON.stringify(value);
    this.db.run(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, serialized]
    );
    this.save();
  }

  getAllSettings() {
    if (!this.db) return {};
    const stmt = this.db.prepare('SELECT key, value FROM settings');
    const out = {};
    while (stmt.step()) {
      const row = stmt.getAsObject();
      try {
        out[row.key] = JSON.parse(row.value);
      } catch {
        out[row.key] = row.value;
      }
    }
    stmt.free();
    return out;
  }

  // Recent projects list
  getRecentProjects() {
    const list = this.getSetting('recent_projects', []);
    return Array.isArray(list) ? list.filter((p) => typeof p === 'string' && p.trim()) : [];
  }

  addRecentProject(projectPath) {
    if (!projectPath || typeof projectPath !== 'string') return this.getRecentProjects();
    const norm = path.resolve(projectPath);
    const current = this.getRecentProjects().filter((p) => p.toLowerCase() !== norm.toLowerCase());
    const updated = [norm, ...current].slice(0, 12);
    this.setSetting('recent_projects', updated);
    this.setSetting('project_path', norm);
    return updated;
  }

  // Sessions
  createSession({ title = 'การผจญภัยใหม่', project_path = null, provider = null, model = null } = {}) {
    const now = Date.now();
    this.db.run(
      `INSERT INTO sessions (title, project_path, provider, model, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [title, project_path, provider, model, now, now]
    );
    const idRes = this.db.exec('SELECT last_insert_rowid() as id');
    const id = idRes[0]?.values?.[0]?.[0];
    this.save();
    return {
      id,
      title,
      project_path,
      provider,
      model,
      created_at: now,
      updated_at: now,
      message_count: 0
    };
  }

  listSessions(limit = 40) {
    if (!this.db) return [];
    const stmt = this.db.prepare(`
      SELECT
        s.id,
        s.title,
        s.project_path,
        s.provider,
        s.model,
        s.created_at,
        s.updated_at,
        (SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id) as message_count
      FROM sessions s
      ORDER BY s.updated_at DESC, s.id DESC
      LIMIT ?
    `);
    stmt.bind([limit]);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();

    // Files an agent changed in each chat (files already undone do not count).
    const changed = this.db.prepare('SELECT changes FROM messages WHERE session_id = ? AND changes IS NOT NULL');
    for (const row of rows) {
      let files = 0;
      changed.bind([row.id]);
      while (changed.step()) {
        try {
          const c = JSON.parse(changed.getAsObject().changes);
          files += (c?.files || []).filter((f) => !f.reverted).length;
        } catch {}
      }
      changed.reset();
      row.files_changed = files;
    }
    changed.free();
    return rows;
  }

  updateSession(id, { title, project_path, provider, model } = {}) {
    if (!this.db || !id) return;
    const fields = ['updated_at = ?'];
    const params = [Date.now()];
    if (title !== undefined) {
      fields.push('title = ?');
      params.push(title);
    }
    if (project_path !== undefined) {
      fields.push('project_path = ?');
      params.push(project_path);
    }
    if (provider !== undefined) {
      fields.push('provider = ?');
      params.push(provider);
    }
    if (model !== undefined) {
      fields.push('model = ?');
      params.push(model);
    }
    params.push(id);
    this.db.run(`UPDATE sessions SET ${fields.join(', ')} WHERE id = ?`, params);
    this.save();
  }

  deleteSession(id) {
    if (!this.db || !id) return;
    this.db.run('DELETE FROM messages WHERE session_id = ?', [id]);
    this.db.run('DELETE FROM sessions WHERE id = ?', [id]);
    this.save();
  }

  // Messages
  addMessage({
    session_id,
    role,
    content,
    emotion = 'idle',
    effect = 'none',
    provider = null,
    model = null,
    effort = null,
    changes = null
  }) {
    if (!this.db) return null;
    const createdAt = Date.now();
    this.db.run(
      `INSERT INTO messages (session_id, role, content, emotion, effect, provider, model, effort, changes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        session_id,
        role,
        content,
        emotion,
        effect,
        provider,
        model,
        effort,
        changes ? JSON.stringify(changes) : null,
        createdAt
      ]
    );
    const idRes = this.db.exec('SELECT last_insert_rowid() as id');
    const id = idRes[0]?.values?.[0]?.[0] ?? null;
    if (session_id) {
      this.db.run('UPDATE sessions SET updated_at = ? WHERE id = ?', [createdAt, session_id]);
    }
    this.save();
    return {
      id,
      session_id,
      role,
      content,
      emotion,
      effect,
      provider,
      model,
      effort,
      changes,
      created_at: createdAt
    };
  }

  getMessage(id) {
    if (!this.db || !id) return null;
    const stmt = this.db.prepare(
      'SELECT id, session_id, role, content, emotion, effect, provider, model, effort, changes, created_at FROM messages WHERE id = ?'
    );
    stmt.bind([id]);
    const row = stmt.step() ? withChanges(stmt.getAsObject()) : null;
    stmt.free();
    return row;
  }

  updateMessageChanges(id, changes) {
    if (!this.db || !id) return;
    this.db.run('UPDATE messages SET changes = ? WHERE id = ?', [changes ? JSON.stringify(changes) : null, id]);
    this.save();
  }

  getMessages(sessionId = null, limit = 80) {
    if (!this.db) return [];
    let stmt;
    if (sessionId) {
      stmt = this.db.prepare(
        `SELECT id, session_id, role, content, emotion, effect, provider, model, effort, changes, created_at
         FROM (
           SELECT * FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT ?
         ) ORDER BY id ASC`
      );
      stmt.bind([sessionId, limit]);
    } else {
      stmt = this.db.prepare(
        `SELECT id, session_id, role, content, emotion, effect, provider, model, effort, changes, created_at
         FROM (
           SELECT * FROM messages ORDER BY id DESC LIMIT ?
         ) ORDER BY id ASC`
      );
      stmt.bind([limit]);
    }
    const rows = [];
    while (stmt.step()) {
      rows.push(withChanges(stmt.getAsObject()));
    }
    stmt.free();
    return rows;
  }

  // Long-term memory: short facts Mochi keeps across chats. project_path NULL
  // means "about the user" (every project); otherwise it belongs to that project.
  listMemories(projectPath = null) {
    if (!this.db) return [];
    const stmt = this.db.prepare(
      'SELECT id, text, project_path, created_at FROM memories WHERE project_path IS NULL OR project_path = ? ORDER BY id ASC'
    );
    stmt.bind([projectPath || '']);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows;
  }

  listAllMemories() {
    if (!this.db) return [];
    const stmt = this.db.prepare('SELECT id, text, project_path, created_at FROM memories ORDER BY id DESC');
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows;
  }

  // Returns the memories that were actually new. Duplicates are ignored and the
  // store is capped so it can never grow without bound.
  addMemories(texts, projectPath = null, { max = 200 } = {}) {
    if (!this.db) return [];
    const have = new Set(this.listAllMemories().map((m) => `${m.project_path || ''}\n${m.text.toLowerCase()}`));
    const added = [];
    for (const raw of texts || []) {
      const text = String(raw || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 240);
      if (text.length < 3) continue;
      const key = `${projectPath || ''}\n${text.toLowerCase()}`;
      if (have.has(key)) continue;
      have.add(key);
      this.db.run('INSERT INTO memories (text, project_path, created_at) VALUES (?, ?, ?)', [
        text,
        projectPath || null,
        Date.now()
      ]);
      added.push(text);
    }
    this.db.run(
      `DELETE FROM memories WHERE id NOT IN (SELECT id FROM memories ORDER BY id DESC LIMIT ${Math.max(1, max | 0)})`
    );
    if (added.length) this.save();
    return added;
  }

  deleteMemory(id) {
    if (!this.db || !id) return;
    this.db.run('DELETE FROM memories WHERE id = ?', [id]);
    this.save();
  }

  clearMemories() {
    if (!this.db) return;
    this.db.run('DELETE FROM memories');
    this.save();
  }

  clearMessages(sessionId = null) {
    if (!this.db) return;
    if (sessionId) {
      this.db.run('DELETE FROM messages WHERE session_id = ?', [sessionId]);
    } else {
      this.db.run('DELETE FROM messages');
    }
    this.save();
  }
}

module.exports = { SlimeDatabase };
