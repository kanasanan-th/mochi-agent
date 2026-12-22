/* Texts of the "documents that may be out of date" note. Stored messages are checked again before they are drawn. Pure. */
import type { DocHint } from '../../shared/types/doc-hints';
import type { MessageChanges } from '../../shared/types/slime-api';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/* Empty when the user has already undone every change of the reply. */
export function docHintsOf(changes: MessageChanges | null | undefined): DocHint[] {
  if (!changes?.files?.some((f) => !f.reverted)) return [];
  const raw: unknown = changes.docHints;
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 8)
    .filter(isRecord)
    .map((h): DocHint => ({
      doc: typeof h.doc === 'string' ? h.doc.slice(0, 260) : '',
      reason: h.reason === 'deleted' || h.reason === 'log' ? h.reason : 'changed',
      files: Array.isArray(h.files) ? h.files.filter((f): f is string => typeof f === 'string').slice(0, 5) : []
    }))
    .filter((h) => h.doc);
}

export function hintText(h: DocHint): string {
  if (h.reason === 'log') return 'ยังไม่มีรายการของการแก้ครั้งนี้';
  return h.reason === 'deleted' ? `อ้างถึงไฟล์ที่ถูกลบ: ${h.files.join(', ')}` : `พูดถึงไฟล์ที่เพิ่งแก้: ${h.files.join(', ')}`;
}

export const updateRequest = (hints: DocHint[]): string =>
  [
    'อัปเดตเอกสารให้ตรงกับโค้ดที่เพิ่งแก้',
    ...hints.map((h) => `- ${h.doc}: ${hintText(h)}`),
    'อ่านโค้ดจริงก่อน แก้เฉพาะส่วนที่ไม่ตรง ไฟล์ไหนยังถูกต้องให้คงไว้และบอกด้วย ไม่ต้องแก้โค้ด'
  ].join('\n');
