import type { Row, SqliteStore } from '../libs/sqlite-store';
import { asNullableString, asNumber, asString } from '../libs/sqlite-store';
import type { Message, MessageChanges, NewMessageInput } from '../types/database.types';
import { sanitizeActivity } from '../validation/activity';
import type { Activity } from '../../shared/types/activity';

const MESSAGE_COLUMNS =
  'id, session_id, role, content, emotion, effect, provider, model, effort, changes, activity, created_at';

function parseChanges(raw: string | null): MessageChanges | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as MessageChanges) : null;
  } catch {
    return null;
  }
}

function parseActivity(raw: string | null): Activity | null {
  if (!raw) return null;
  try {
    return sanitizeActivity(JSON.parse(raw));
  } catch {
    return null;
  }
}

function toMessage(row: Row): Message {
  return {
    id: asNumber(row.id),
    session_id: row.session_id === null ? null : asNumber(row.session_id),
    role: asString(row.role),
    content: asString(row.content),
    emotion: asNullableString(row.emotion),
    effect: asNullableString(row.effect),
    provider: asNullableString(row.provider),
    model: asNullableString(row.model),
    effort: asNullableString(row.effort),
    changes: parseChanges(asNullableString(row.changes)),
    activity: parseActivity(asNullableString(row.activity)),
    created_at: asNumber(row.created_at)
  };
}

export class MessagesRepository {
  constructor(private readonly store: SqliteStore) {}

  add({
    session_id,
    role,
    content,
    emotion = 'idle',
    effect = 'none',
    provider = null,
    model = null,
    effort = null,
    changes = null,
    activity = null
  }: NewMessageInput): Message | null {
    if (!this.store.isOpen) return null;
    const createdAt = Date.now();
    const cleanActivity = sanitizeActivity(activity);
    this.store.run(
      `INSERT INTO messages (session_id, role, content, emotion, effect, provider, model, effort, changes, activity, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        cleanActivity ? JSON.stringify(cleanActivity) : null,
        createdAt
      ]
    );
    const id = this.store.lastInsertId() ?? 0;
    if (session_id) {
      this.store.run('UPDATE sessions SET updated_at = ? WHERE id = ?', [createdAt, session_id]);
    }
    this.store.save();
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
      activity: cleanActivity,
      created_at: createdAt
    };
  }

  get(id: number): Message | null {
    if (!this.store.isOpen || !id) return null;
    const rows = this.store.query(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE id = ?`, [id]);
    return rows.length ? toMessage(rows[0]) : null;
  }

  updateChanges(id: number, changes: MessageChanges | null): void {
    if (!this.store.isOpen || !id) return;
    this.store.run('UPDATE messages SET changes = ? WHERE id = ?', [changes ? JSON.stringify(changes) : null, id]);
    this.store.save();
  }

  list(sessionId: number | null = null, limit = 80): Message[] {
    if (!this.store.isOpen) return [];
    const rows = sessionId
      ? this.store.query(
          `SELECT ${MESSAGE_COLUMNS}
         FROM (
           SELECT * FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT ?
         ) ORDER BY id ASC`,
          [sessionId, limit]
        )
      : this.store.query(
          `SELECT ${MESSAGE_COLUMNS}
         FROM (
           SELECT * FROM messages ORDER BY id DESC LIMIT ?
         ) ORDER BY id ASC`,
          [limit]
        );
    return rows.map(toMessage);
  }

  /* The first message of the user and the latest ones, without the newest `skip` messages of the chat (oldest first). */
  olderFromUser(sessionId: number, skip: number, limit = 40): { role: string; content: string }[] {
    if (!this.store.isOpen) return [];
    return this.store
      .query(
        `WITH older AS (
           SELECT id, content FROM messages WHERE session_id = ?1 AND role = 'user'
             AND id NOT IN (SELECT id FROM messages WHERE session_id = ?1 ORDER BY id DESC LIMIT ?2)
         )
         SELECT content FROM older
         WHERE id = (SELECT MIN(id) FROM older) OR id IN (SELECT id FROM older ORDER BY id DESC LIMIT ?3)
         ORDER BY id ASC`,
        [sessionId, skip, limit]
      )
      .map((r) => ({ role: 'user', content: asString(r.content) }));
  }

  /* The stored Activity JSON of replies since `since` (ms) that carry token counts. */
  usageRowsSince(since: number): string[] {
    if (!this.store.isOpen) return [];
    const rows = this.store.query(
      `SELECT activity FROM messages WHERE role = 'assistant' AND created_at >= ? AND activity LIKE '%"usage"%' LIMIT 5000`,
      [since]
    );
    return rows.map((r) => asNullableString(r.activity)).filter((v): v is string => v !== null);
  }

  clear(sessionId: number | null = null): void {
    if (!this.store.isOpen) return;
    if (sessionId) {
      this.store.run('DELETE FROM messages WHERE session_id = ?', [sessionId]);
      this.store.run('UPDATE sessions SET notes = NULL, steps = NULL WHERE id = ?', [sessionId]);
    } else {
      this.store.run('DELETE FROM messages');
      this.store.run('UPDATE sessions SET notes = NULL, steps = NULL');
    }
    this.store.save();
  }

  countOrphans(): number {
    const v = this.store.scalar('SELECT COUNT(*) FROM messages WHERE session_id IS NULL');
    return typeof v === 'number' ? v : 0;
  }

  adoptOrphans(sessionId: number): void {
    this.store.run('UPDATE messages SET session_id = ? WHERE session_id IS NULL', [sessionId]);
  }
}
