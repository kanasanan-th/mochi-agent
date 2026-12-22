/* Checks the report block of read-only helpers before it is drawn (stored messages are untrusted too), and the small
   texts of the live card. Pure. */
import {
  HELPER_LIMITS as L,
  type HelperReport,
  type HelperReportItem,
  type HelperRunView,
  type HelperStatus
} from '../../shared/types/helpers';
import type { ValidationResult } from '../types/playbook.types';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const list = (v: unknown, count: number, max: number): string[] =>
  Array.isArray(v)
    ? v
        .slice(0, count)
        .map((x) => str(x, max))
        .filter(Boolean)
    : [];

export function validateHelpers(obj: unknown): ValidationResult<HelperReport> {
  if (!isRecord(obj)) return { ok: false, error: 'mochi-helpers is not an object' };
  const raw: unknown[] = Array.isArray(obj.helpers) ? obj.helpers.slice(0, L.workers) : [];
  const helpers: HelperReportItem[] = raw.filter(isRecord).map((h) => ({
    title: str(h.title, L.title),
    status: h.status === 'passed' || h.status === 'stopped' ? h.status : 'failed',
    attempts: num(h.attempts),
    summary: str(h.summary, L.text),
    findings: (Array.isArray(h.findings) ? (h.findings as unknown[]) : [])
      .slice(0, L.findings)
      .filter(isRecord)
      .map((f) => ({ file: str(f.file, L.path), line: num(f.line) || null, note: str(f.note, L.note) }))
      .filter((f) => f.file),
    notChecked: list(h.notChecked, L.list, L.note),
    problems: list(h.problems, L.list, L.note),
    tokens: num(h.tokens)
  }));
  const skipped = str(obj.skipped, L.note);
  if (!helpers.length && !skipped) return { ok: false, error: 'mochi-helpers has nothing to show' };
  return { ok: true, value: { skipped, ms: num(obj.ms), helpers, next: list(obj.next, L.next, L.nextLabel) } };
}

/* Labels of a mochi-next block, empty when it cannot be used. */
export function parseNextBlock(text: string): string[] {
  try {
    const obj: unknown = JSON.parse(text);
    return isRecord(obj) ? list(obj.next, L.next, L.nextLabel) : [];
  } catch {
    return [];
  }
}

export const STATUS_TEXT: Record<HelperStatus, string> = {
  waiting: 'รอเริ่ม',
  running: 'กำลังทำงาน',
  question: 'รอคำตอบของคุณ',
  passed: '✓ ผ่านเกณฑ์',
  failed: '✕ ไม่ผ่าน',
  stopped: 'หยุดแล้ว'
};

export const secondsLeft = (deadline: number | null, now = Date.now()): number =>
  deadline === null ? 0 : Math.max(0, Math.ceil((deadline - now) / 1000));

export const formatTokens = (n: number): string => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));

/* Redrawing the card would drop what the user is choosing, so it is only redrawn when one of these changes. */
export const cardKey = (v: HelperRunView): string =>
  JSON.stringify([v.id, v.phase, v.missing, v.question, v.changed, v.helpers.map((h) => h.status)]);
