/* Notes of a chat: how they change, and how they and the history are fitted into a prompt. Pure. */
import {
  NOTE_KEYS,
  NOTE_LIMITS,
  type ChatNotes,
  type ChatNotesChange,
  type NoteKey,
  type NoteParts
} from '../../../shared/types/chat-notes';
import type { HistoryMessage } from '../../types/chat.types';
import { redactSecrets } from './stream-parser.service';

export const HISTORY_CHARS = 14_000;
const NOTES_CHARS = 3000;
const QUOTES_CHARS = 2000;

/* How many recent messages a provider gets in full; the user's older ones are quoted. */
export const recentCount = (provider: string): number => (provider === 'ollama' ? 8 : 12);

const empty = (): ChatNotes => ({ parts: { goal: [], decided: [], done: [], open: [] }, mine: [], misses: 0 });

/* What a reply does to the notes: the parts it sent replace the old ones, except those the user wrote. */
export function mergeReplyNotes(before: ChatNotes | null, sent: NoteParts | null | undefined): ChatNotes | null {
  if (!sent) return before && { ...before, misses: before.misses + 1 };
  const next = structuredClone(before ?? empty());
  for (const key of NOTE_KEYS) {
    const lines = sent[key];
    if (lines && !next.mine.includes(key)) next.parts[key] = lines;
  }
  next.misses = 0;
  return next;
}

export function applyNotesChange(before: ChatNotes | null, change: ChatNotesChange): ChatNotes | null {
  if (change.action === 'clear') return null;
  const next = structuredClone(before ?? empty());
  next.mine = next.mine.filter((k) => k !== change.key);
  if (change.action === 'save') {
    next.parts[change.key] = change.lines;
    next.mine.push(change.key);
  }
  return next;
}

/* Shortens a text but keeps its end, where a long request often has its conditions. */
export function clipMiddle(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const head = Math.ceil((max - 3) * 0.65);
  return `${flat.slice(0, head)} … ${flat.slice(flat.length - (max - 3 - head))}`;
}

/* The user's own words that are no longer among the recent messages (oldest first). The first message, which often
   says what the chat is about, always stays; after it the newest ones win. */
export function quoteOlder(older: readonly { role: string; content: string }[]): string[] {
  const texts = older
    .filter((m) => m.role === 'user' && !m.content.startsWith('[Browser result '))
    .map((m) => clipMiddle(redactSecrets(m.content), 300))
    .filter(Boolean);
  if (!texts.length) return [];
  const kept: string[] = [];
  let size = texts[0].length;
  for (const t of texts.slice(1).reverse()) {
    if (kept.length + 1 >= NOTE_LIMITS.quotes || size + t.length > QUOTES_CHARS) break;
    kept.unshift(t);
    size += t.length;
  }
  return [texts[0], ...kept];
}

const LABELS: Record<NoteKey, string> = { goal: 'Goal', decided: 'Decided', done: 'Done', open: 'Still open' };

export function formatChatNotes(notes: ChatNotes | null, quotes: readonly string[]): string {
  const blocks: string[] = [];
  if (notes) {
    const out: string[] = [];
    let size = 0;
    /* What is decided and still open matters more than what is done, so "done" is the first to be cut. */
    for (const key of ['goal', 'decided', 'open', 'done'] as const) {
      const lines = notes.parts[key].filter((t) => (size += t.length + 4) <= NOTES_CHARS);
      const by = notes.mine.includes(key) ? ' (written by the user: keep to it)' : '';
      if (lines.length) out.push(`${LABELS[key]}${by}:\n${lines.map((t) => `- ${t}`).join('\n')}`);
    }
    if (out.length) blocks.push(`NOTES OF THIS CHAT SO FAR:\n${out.join('\n')}`);
  }
  if (quotes.length)
    blocks.push(`OLDER MESSAGES OF THE USER (their own words, shortened):\n${quotes.map((q) => `- ${q}`).join('\n')}`);
  if (!blocks.length) return '';
  return `${blocks.join('\n\n')}\n(Background from this chat. When it differs from a newer message of the user, the newer message wins.)`;
}

const LEAST = 200;
/* Room for the line around a message and its shortened list of changed files. */
const LEAST_FILES = 300;
const LABEL = 'Assistant: \n'.length;

/* The recent messages as prompt lines within `budget` characters: the newest keep the most, every one keeps something. */
export function formatHistory(history: readonly HistoryMessage[], budget: number): string {
  const recent = history.slice(-12);
  const out: string[] = [];
  let left = budget;
  for (let i = recent.length - 1; i >= 0; i--) {
    const m = recent[i];
    const files = m.changes?.files ?? [];
    const named = files.slice(0, 15).map((f) => `${f.path} (${f.reverted ? 'reverted by user' : f.status})`);
    const fresh = recent.length - i <= 4;
    /* What this message may use so that every older one still gets its least. */
    const room = left - LABEL - i * (LEAST + LEAST_FILES);
    const listMax = Math.max(200, Math.min(fresh ? 700 : 200, room - LEAST - 40));
    const note = named.length
      ? `\n  [files changed in this turn: ${clipMiddle(named.join(', '), listMax)}${files.length > 15 ? ', …' : ''}]`
      : '';
    const wanted = fresh ? 3000 : 1500;
    const max = Math.max(LEAST, Math.min(wanted, room - note.length));
    const line = `${m.role === 'user' ? 'User' : 'Assistant'}: ${clipMiddle(m.content, max)}${note}`;
    left -= line.length + 1;
    out.unshift(line);
  }
  return out.join('\n') || '(no earlier messages)';
}
