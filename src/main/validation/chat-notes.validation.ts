/* Checks chat notes that come from a model, from the page or from the database. Pure. */
import {
  NOTE_KEYS,
  NOTE_LIMITS,
  type ChatNotes,
  type ChatNotesChange,
  type NoteKey,
  type NoteParts
} from '../../shared/types/chat-notes';
import { redactSecrets } from '../services/chat/stream-parser.service';
import { asId, isRecord } from './ipc-input';

const lines = (raw: unknown, key: NoteKey): string[] => {
  const list: unknown[] = Array.isArray(raw) ? raw : [raw];
  const clean = list
    .slice(0, 50)
    .filter((v): v is string => typeof v === 'string')
    .map((v) => redactSecrets(v.replace(/\s+/g, ' ').trim()).slice(0, NOTE_LIMITS.text))
    .filter(Boolean);
  return [...new Set(clean)].slice(0, key === 'goal' ? 1 : NOTE_LIMITS.items);
};

const isKey = (v: unknown): v is NoteKey => NOTE_KEYS.some((k) => k === v);

/* The parts a reply sent. Null when it sent nothing usable, so the notes so far are kept. */
export function parseNoteParts(raw: unknown): NoteParts | null {
  if (!isRecord(raw)) return null;
  const parts: NoteParts = {};
  for (const key of NOTE_KEYS)
    if (Array.isArray(raw[key]) || typeof raw[key] === 'string') parts[key] = lines(raw[key], key);
  return Object.values(parts).some((p) => p.length) ? parts : null;
}

export function parseStoredNotes(json: string | null): ChatNotes | null {
  if (!json) return null;
  try {
    const raw: unknown = JSON.parse(json);
    if (!isRecord(raw) || !isRecord(raw.parts)) return null;
    const from = raw.parts;
    const misses = raw.misses;
    return {
      parts: {
        goal: lines(from.goal, 'goal'),
        decided: lines(from.decided, 'decided'),
        done: lines(from.done, 'done'),
        open: lines(from.open, 'open')
      },
      mine: Array.isArray(raw.mine) ? NOTE_KEYS.filter((k) => (raw.mine as unknown[]).includes(k)) : [],
      misses: typeof misses === 'number' && Number.isInteger(misses) && misses > 0 ? misses : 0
    };
  } catch {
    return null;
  }
}

export function parseNotesChange(raw: unknown): ChatNotesChange | null {
  if (!isRecord(raw)) return null;
  const sessionId = asId(raw.sessionId);
  if (sessionId === null) return null;
  if (raw.action === 'clear') return { action: 'clear', sessionId };
  if (!isKey(raw.key)) return null;
  if (raw.action === 'release') return { action: 'release', sessionId, key: raw.key };
  if (raw.action !== 'save' || !Array.isArray(raw.lines)) return null;
  return { action: 'save', sessionId, key: raw.key, lines: lines(raw.lines, raw.key) };
}
