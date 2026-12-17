/* Finding "@path" mentions and a leading "/command" in what the user typed. Pure text rules shared by the page
   (colours, the @ menu) and the main process (the note that tells the agent what each @ means), so both read the
   same things. A mention is "@" at the start or after whitespace or an opening bracket/quote, then a path with no
   spaces. An e-mail address (name@host) is not a mention. */

export interface Mention {
  /* Index of the "@" and one past the last character of the path. */
  start: number;
  end: number;
  /* The path as typed, without the "@" and without trailing punctuation. */
  path: string;
}

export const MENTION_LIMIT = 20;
const TRAILING = /[.,;:!?)\]}"'`>]+$/;

export function findMentions(text: string): Mention[] {
  const out: Mention[] = [];
  const re = /(^|[\s([{"'`])@([^\s@]+)/g;
  for (let m = re.exec(text); m && out.length < MENTION_LIMIT; m = re.exec(text)) {
    const start = m.index + m[1].length;
    let p = m[2];
    /* "see @docs/." keeps the folder; "see @a.ts." drops the sentence full stop */
    const trimmed = p.replace(TRAILING, '');
    if (trimmed.length > 0) p = trimmed;
    if (!p || p === '/' || p === '.') continue;
    out.push({ start, end: start + 1 + p.length, path: p });
  }
  return out;
}

/* The "@query" being typed at the caret, for the menu: "@" then characters up to the caret, no space between. */
export function mentionAtCaret(text: string, caret: number): { start: number; query: string } | null {
  const upto = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const m = /(^|[\s([{"'`])@([^\s@]*)$/.exec(upto);
  if (!m) return null;
  return { start: m.index + m[1].length, query: m[2] };
}

export interface SlashToken {
  start: number;
  end: number;
  name: string;
}

/* A "/name" at the very start of the message (the only place the CLIs and Mochi read a command). */
export function leadingSlash(text: string): SlashToken | null {
  const m = /^(\s*)\/([\w.:-]+)(?=\s|$)/.exec(text);
  if (!m) return null;
  return { start: m[1].length, end: m[1].length + 1 + m[2].length, name: m[2] };
}
