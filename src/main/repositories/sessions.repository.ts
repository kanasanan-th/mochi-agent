import type { SqliteStore, Row } from '../libs/sqlite-store';
import { asNullableString, asNumber, asString } from '../libs/sqlite-store';
import type { NewSessionInput, Session, SessionListItem, SessionPatch } from '../types/database.types';

/* Counts files not yet undone across the JSON "changes" blobs of one chat. */
function countLiveFiles(changesJson: string): number {
  try {
    const parsed: unknown = JSON.parse(changesJson);
    const files = parsed && typeof parsed === 'object' ? (parsed as { files?: unknown }).files : undefined;
    const list: unknown[] = Array.isArray(files) ? files : [];
    return list.filter((f) => !(f as { reverted?: unknown } | null)?.reverted).length;
  } catch {
    return 0;
  }
}

function toSession(row: Row): Session {
  return {
    id: asNumber(row.id),
    title: asString(row.title),
    project_path: asNullableString(row.project_path),
    provider: asNullableString(row.provider),
    model: asNullableString(row.model),
    created_at: asNumber(row.created_at),
    updated_at: asNumber(row.updated_at),
    message_count: asNumber(row.message_count)
  };
}

export class SessionsRepository {
  constructor(private readonly store: SqliteStore) {}

  create({ title = 'การผจญภัยใหม่', project_path = null, provider = null, model = null }: NewSessionInput = {}): Session {
    const now = Date.now();
    this.store.run(
      `INSERT INTO sessions (title, project_path, provider, model, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [title, project_path, provider, model, now, now]
    );
    const id = this.store.lastInsertId() ?? 0;
    this.store.save();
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

  list(limit = 40): SessionListItem[] {
    if (!this.store.isOpen) return [];
    const rows = this.store.query(
      `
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
    `,
      [limit]
    );

    // Files an agent changed in each chat (files already undone do not count).
    return rows.map((row) => {
      const session = toSession(row);
      let files = 0;
      for (const r of this.store.query('SELECT changes FROM messages WHERE session_id = ? AND changes IS NOT NULL', [
        session.id
      ])) {
        files += countLiveFiles(asString(r.changes));
      }
      return { ...session, files_changed: files };
    });
  }

  update(id: number, { title, project_path, provider, model }: SessionPatch = {}): void {
    if (!this.store.isOpen || !id) return;
    const fields = ['updated_at = ?'];
    const params: (string | number | null)[] = [Date.now()];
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
    this.store.run(`UPDATE sessions SET ${fields.join(', ')} WHERE id = ?`, params);
    this.store.save();
  }

  exists(id: number): boolean {
    return this.store.isOpen && this.store.query('SELECT id FROM sessions WHERE id = ?', [id]).length > 0;
  }

  getNotes(id: number): string | null {
    if (!this.store.isOpen) return null;
    return asNullableString(this.store.query('SELECT notes FROM sessions WHERE id = ?', [id])[0]?.notes ?? null);
  }

  /* Does not count as activity in the chat, so the chat list keeps its order. */
  setNotes(id: number, notes: string | null): void {
    if (!this.store.isOpen) return;
    this.store.run('UPDATE sessions SET notes = ? WHERE id = ?', [notes, id]);
    this.store.save();
  }

  getSteps(id: number): string | null {
    if (!this.store.isOpen) return null;
    return asNullableString(this.store.query('SELECT steps FROM sessions WHERE id = ?', [id])[0]?.steps ?? null);
  }

  setSteps(id: number, steps: string | null): void {
    if (!this.store.isOpen) return;
    this.store.run('UPDATE sessions SET steps = ? WHERE id = ?', [steps, id]);
    this.store.save();
  }

  delete(id: number): void {
    if (!this.store.isOpen || !id) return;
    this.store.run('DELETE FROM messages WHERE session_id = ?', [id]);
    this.store.run('DELETE FROM sessions WHERE id = ?', [id]);
    this.store.save();
  }
}
