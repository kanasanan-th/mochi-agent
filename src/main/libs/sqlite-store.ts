import fs from 'fs';
import path from 'path';
import initSqlJs from 'sql.js';
import type { BindParams, Database, SqlValue } from 'sql.js';

export type Row = Record<string, SqlValue>;

export function asString(v: SqlValue | undefined): string {
  return typeof v === 'string' ? v : String(v ?? '');
}

export function asNullableString(v: SqlValue | undefined): string | null {
  return v === null || v === undefined ? null : asString(v);
}

export function asNumber(v: SqlValue | undefined): number {
  return typeof v === 'number' ? v : Number(v ?? 0);
}

/** Thin wrapper over a sql.js database: open/migrate, query helpers and atomic save. */
export class SqliteStore {
  private db: Database | null = null;
  private dbPath: string | null = null;

  /** The underlying sql.js handle (null until opened). */
  get raw(): Database | null {
    return this.db;
  }

  get isOpen(): boolean {
    return this.db !== null;
  }

  /** Opens (or creates) the file and applies the schema and column migrations. */
  async open(dbPath: string): Promise<void> {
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

    this.run(`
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
    const cols = this.requireDb().exec('PRAGMA table_info(messages)');
    const colNames = (cols[0]?.values || []).map((row) => row[1]);
    if (!colNames.includes('session_id')) {
      this.run('ALTER TABLE messages ADD COLUMN session_id INTEGER');
    }
    // Files an agent changed during the turn (JSON), for review and undo.
    if (!colNames.includes('changes')) {
      this.run('ALTER TABLE messages ADD COLUMN changes TEXT');
    }
    // What the agent did while answering (tool calls, job log), shown on demand as "Activity".
    if (!colNames.includes('activity')) {
      this.run('ALTER TABLE messages ADD COLUMN activity TEXT');
    }
    // Notes of the chat (JSON), see shared/types/chat-notes.ts.
    const sessionCols = (this.requireDb().exec('PRAGMA table_info(sessions)')[0]?.values || []).map((row) => row[1]);
    if (!sessionCols.includes('notes')) {
      this.run('ALTER TABLE sessions ADD COLUMN notes TEXT');
    }
    // The step the chat's task is in (JSON), see shared/types/steps.ts.
    if (!sessionCols.includes('steps')) {
      this.run('ALTER TABLE sessions ADD COLUMN steps TEXT');
    }
  }

  private requireDb(): Database {
    if (!this.db) throw new TypeError('Database is not open');
    return this.db;
  }

  run(sql: string, params?: BindParams): void {
    this.requireDb().run(sql, params);
  }

  /** Runs a SELECT and returns every row as an object. */
  query(sql: string, params?: BindParams): Row[] {
    const stmt = this.requireDb().prepare(sql);
    try {
      if (params) stmt.bind(params);
      const rows: Row[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }

  /** First column of the first row, or undefined. */
  scalar(sql: string): SqlValue | undefined {
    return this.requireDb().exec(sql)[0]?.values?.[0]?.[0];
  }

  lastInsertId(): number | undefined {
    const id = this.scalar('SELECT last_insert_rowid() as id');
    return typeof id === 'number' ? id : undefined;
  }

  save(): void {
    if (!this.db || !this.dbPath) return;
    /* Write a temporary file and swap it in, so a crash mid-write never leaves
       a half-written database behind. */
    const data = this.db.export();
    const tmp = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmp, Buffer.from(data));
    fs.renameSync(tmp, this.dbPath);
  }
}
