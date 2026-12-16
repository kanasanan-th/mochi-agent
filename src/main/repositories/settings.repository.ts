import type { SqliteStore } from '../libs/sqlite-store';
import { asString } from '../libs/sqlite-store';

export class SettingsRepository {
  constructor(private readonly store: SqliteStore) {}

  get<T = unknown>(key: string, defaultValue: T | null = null): T | null {
    if (!this.store.isOpen) return defaultValue;
    const rows = this.store.query('SELECT value FROM settings WHERE key = ?', [key]);
    if (!rows.length) return defaultValue;
    const value = asString(rows[0].value);
    try {
      return JSON.parse(value) as T;
    } catch {
      return value as T;
    }
  }

  set(key: string, value: unknown): void {
    if (!this.store.isOpen) return;
    const serialized = JSON.stringify(value);
    this.store.run(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, serialized]
    );
    this.store.save();
  }

  getAll(): Record<string, unknown> {
    if (!this.store.isOpen) return {};
    const out: Record<string, unknown> = {};
    for (const row of this.store.query('SELECT key, value FROM settings')) {
      const value = asString(row.value);
      try {
        out[asString(row.key)] = JSON.parse(value);
      } catch {
        out[asString(row.key)] = value;
      }
    }
    return out;
  }
}
