/* Notes of one chat: what was agreed, so an agent still knows it after the messages themselves are out of its sight. */

export const NOTE_KEYS = ['goal', 'decided', 'done', 'open'] as const;
export type NoteKey = (typeof NOTE_KEYS)[number];

export const NOTE_LIMITS = { items: 8, text: 200, quotes: 20 } as const;

/* Every part is a list of short lines; the goal has one. */
export type NoteParts = Partial<Record<NoteKey, string[]>>;

export interface ChatNotes {
  parts: Record<NoteKey, string[]>;
  /* Parts the user wrote: a reply never changes them. */
  mine: NoteKey[];
  /* Replies in a row that came without notes. */
  misses: number;
}

export interface ChatNotesView {
  notes: ChatNotes | null;
  /* The user's older messages that go along with the next message, shortened. */
  quotes: string[];
}

export type ChatNotesChange =
  | { action: 'save'; sessionId: number; key: NoteKey; lines: string[] }
  | { action: 'release'; sessionId: number; key: NoteKey }
  | { action: 'clear'; sessionId: number };
