import { findMentions, findSlashTokens, leadingSlash } from '../../shared/mentions';

/* Splits what the user typed into plain text and coloured pieces: a "/command" at the start (coloured by what it
   is) and "@path" mentions (coloured by what they point at). Pure: the page gives it what it knows. */

export type CommandKind = 'built-in' | 'command' | 'skill';
export type PathKind = 'file' | 'dir' | 'missing' | 'outside';

export type TokenType =
  | 'slash-builtin'
  | 'slash-command'
  | 'slash-skill'
  | 'slash-typing'
  | 'slash-unknown'
  | 'file'
  | 'folder'
  | 'missing'
  | 'mention';

export interface Segment {
  text: string;
  type: TokenType | null;
}

export interface TokenContext {
  /* Every command and skill name the user can use, by kind. */
  commands: ReadonlyMap<string, CommandKind>;
  /* What each @path was found to be. A path not in here is "not checked yet". */
  resolved: ReadonlyMap<string, PathKind>;
}

const SLASH_TYPE: Record<CommandKind, TokenType> = {
  'built-in': 'slash-builtin',
  command: 'slash-command',
  skill: 'slash-skill'
};

export function tokenize(text: string, ctx: TokenContext): Segment[] {
  const marks: { start: number; end: number; type: TokenType }[] = [];

  const lead = leadingSlash(text);
  for (const slash of findSlashTokens(text)) {
    const kind = ctx.commands.get(slash.name);
    if (kind) {
      marks.push({ start: slash.start, end: slash.end, type: SLASH_TYPE[kind] });
    } else if (lead && slash.start === lead.start && slash.end === lead.end) {
      /* While a leading command is still being typed it is neutral; once finished and unknown it is flagged. */
      const type: TokenType = slash.end >= text.length ? 'slash-typing' : 'slash-unknown';
      marks.push({ start: slash.start, end: slash.end, type });
    }
  }
  for (const m of findMentions(text)) {
    const kind = ctx.resolved.get(m.path);
    const type: TokenType =
      kind === 'file'
        ? 'file'
        : kind === 'dir'
          ? 'folder'
          : kind === 'missing' || kind === 'outside'
            ? 'missing'
            : 'mention';
    marks.push({ start: m.start, end: m.end, type });
  }
  marks.sort((a, b) => a.start - b.start);

  const out: Segment[] = [];
  let at = 0;
  for (const mk of marks) {
    if (mk.start < at) continue;
    if (mk.start > at) out.push({ text: text.slice(at, mk.start), type: null });
    out.push({ text: text.slice(mk.start, mk.end), type: mk.type });
    at = mk.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), type: null });
  return out;
}

/* Only text that contains something to colour goes through the overlay; plain text stays in the box itself. */
export const hasColour = (segments: readonly Segment[]): boolean => segments.some((s) => s.type !== null);
