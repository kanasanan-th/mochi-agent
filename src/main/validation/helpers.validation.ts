/* Checks everything about helpers that comes from a model or from the page. Pure, so the rules can be tested. */
import {
  HELPER_LIMITS as L,
  type HelperAction,
  type HelperAnswer,
  type HelperBrief,
  type HelperFinding
} from '../../shared/types/helpers';
import { isRecord } from './ipc-input';

const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const list = (v: unknown, count: number, max: number): string[] =>
  Array.isArray(v)
    ? v
        .slice(0, count)
        .map((x) => str(x, max))
        .filter(Boolean)
    : [];

export type HelperProposal =
  | { kind: 'skip'; reason: string }
  | { kind: 'incomplete'; problems: string[] }
  | { kind: 'run'; reason: string; briefs: HelperBrief[] };

const REQUIRED = ['title', 'goal', 'deliver', 'criteria'] as const;

/* Forward slashes, relative, and no way out of the project; an empty string means "not usable". */
export function cleanRelPath(v: unknown): string {
  const p = str(v, L.path).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (!p || p.startsWith('/') || /^[a-z]:/i.test(p) || p.split('/').includes('..')) return '';
  return p;
}

/* The "helpers" field of a reply. Null when there is none; an incomplete brief is never run. */
export function parseHelperProposal(raw: unknown): HelperProposal | null {
  if (!isRecord(raw)) return null;
  const skip = str(raw.skip, L.note);
  if (skip) return { kind: 'skip', reason: skip };
  if (!Array.isArray(raw.workers) || !raw.workers.length) return null;
  const problems: string[] = [];
  const briefs: HelperBrief[] = [];
  if (raw.workers.length > L.workers) problems.push(`at most ${L.workers} helpers`);
  for (const [i, w] of (raw.workers.slice(0, L.workers) as unknown[]).entries()) {
    const o = isRecord(w) ? w : {};
    const scope = Array.isArray(o.scope) ? o.scope.slice(0, L.scopes).map(cleanRelPath) : [];
    const brief: HelperBrief = {
      title: str(o.title, L.title),
      goal: str(o.goal, L.text),
      decided: str(o.decided, L.text),
      scope: [...new Set(scope.filter(Boolean))],
      deliver: str(o.deliver, L.text),
      criteria: str(o.criteria, L.text)
    };
    for (const k of REQUIRED) if (!brief[k]) problems.push(`helper ${i + 1}: "${k}" is missing`);
    if (!scope.length || scope.some((p) => !p)) problems.push(`helper ${i + 1}: "scope" is missing or not allowed`);
    briefs.push(brief);
  }
  return problems.length ? { kind: 'incomplete', problems } : { kind: 'run', reason: str(raw.reason, L.note), briefs };
}

export interface HelperResult {
  summary: string;
  findings: HelperFinding[];
  /* Null when the helper did not say what it left out. */
  notChecked: string[] | null;
  question: { text: string; options: string[] } | null;
}

/* The JSON value a helper answered with, or null when it is not in the agreed form. */
export function parseHelperResult(raw: unknown): HelperResult | null {
  if (!isRecord(raw)) return null;
  const q = isRecord(raw.question) ? raw.question : null;
  const qText = q ? str(q.text, L.text) : '';
  const findings = (Array.isArray(raw.findings) ? raw.findings : [])
    .slice(0, L.findings)
    .filter(isRecord)
    .map((f) => ({
      file: str(f.file, L.path).replace(/\\/g, '/').replace(/^\.\//, ''),
      line: typeof f.line === 'number' && Number.isInteger(f.line) && f.line > 0 ? f.line : null,
      note: str(f.note, L.note)
    }));
  const summary = str(raw.summary, L.text);
  if (!qText && !summary && !findings.length) return null;
  return {
    summary,
    findings,
    notChecked: Array.isArray(raw.notChecked) ? list(raw.notChecked, L.list, L.note) : null,
    question: q && qText ? { text: qText, options: list(q.options, L.options, 160) } : null
  };
}

export function parseNext(raw: unknown): string[] {
  /* A click sends the label as the user's message, so it is never cut (that could change its meaning) and never starts
     a slash command. */
  const usable = list(raw, 10, L.nextLabel + 1).filter((t) => t.length <= L.nextLabel && !t.startsWith('/'));
  return [...new Set(usable)].slice(0, L.next);
}

const ACTIONS: HelperAction[] = ['allow', 'deny', 'path', 'reply', 'continue', 'stop', 'stopOne'];

export function parseHelperAnswer(raw: unknown): HelperAnswer | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !/^hr_[a-f0-9]{12}$/.test(raw.id)) return null;
  const action = ACTIONS.find((a) => a === raw.action);
  if (!action) return null;
  const index = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < L.workers;
  return {
    id: raw.id,
    action,
    picked: Array.isArray(raw.picked) ? [...new Set(raw.picked.filter(index))] : [],
    value: str(raw.value, L.text),
    ...(index(raw.helper) ? { helper: raw.helper } : {})
  };
}
