import type { Row, SqliteStore } from '../libs/sqlite-store';
import { asNullableString, asNumber, asString } from '../libs/sqlite-store';
import type { AddMemoriesOptions, Memory } from '../types/database.types';

function toMemory(row: Row): Memory {
  return {
    id: asNumber(row.id),
    text: asString(row.text),
    project_path: asNullableString(row.project_path),
    created_at: asNumber(row.created_at)
  };
}

/* Long-term memory: short facts Mochi keeps across chats. */
export class MemoriesRepository {
  constructor(private readonly store: SqliteStore) {}

  // project_path NULL means "about the user" (every project); otherwise it
  // belongs to that project.
  list(projectPath: string | null = null): Memory[] {
    if (!this.store.isOpen) return [];
    return this.store
      .query(
        'SELECT id, text, project_path, created_at FROM memories WHERE project_path IS NULL OR project_path = ? ORDER BY id ASC',
        [projectPath || '']
      )
      .map(toMemory);
  }

  listAll(): Memory[] {
    if (!this.store.isOpen) return [];
    return this.store.query('SELECT id, text, project_path, created_at FROM memories ORDER BY id DESC').map(toMemory);
  }

  // Returns the memories that were actually new. Duplicates are ignored and the
  // store is capped so it can never grow without bound.
  add(
    texts: readonly unknown[] | null | undefined,
    projectPath: string | null = null,
    { max = 200 }: AddMemoriesOptions = {}
  ): string[] {
    if (!this.store.isOpen) return [];
    const have = new Set(this.listAll().map((m) => `${m.project_path || ''}\n${m.text.toLowerCase()}`));
    const added: string[] = [];
    for (const raw of texts || []) {
      const text = String(raw || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 240);
      if (text.length < 3) continue;
      const key = `${projectPath || ''}\n${text.toLowerCase()}`;
      if (have.has(key)) continue;
      have.add(key);
      this.store.run('INSERT INTO memories (text, project_path, created_at) VALUES (?, ?, ?)', [
        text,
        projectPath || null,
        Date.now()
      ]);
      added.push(text);
    }
    this.store.run(
      `DELETE FROM memories WHERE id NOT IN (SELECT id FROM memories ORDER BY id DESC LIMIT ${Math.max(1, max | 0)})`
    );
    if (added.length) this.store.save();
    return added;
  }

  delete(id: number): void {
    if (!this.store.isOpen || !id) return;
    this.store.run('DELETE FROM memories WHERE id = ?', [id]);
    this.store.save();
  }

  clear(): void {
    if (!this.store.isOpen) return;
    this.store.run('DELETE FROM memories');
    this.store.save();
  }
}
