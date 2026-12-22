/* The rules of "follow the steps": what each step may change and how a task moves from one step to the next. */
import path from 'path';
import { phasePrompt } from '../../shared/playbook-phases';
import { rightsOf, type StepsChange, type StepsState } from '../../shared/types/steps';
import type { StepCheck } from '../types/chat.types';
import type { ChangedFile, RevertResult } from '../types/snapshots.types';
import { DOC_FILES, POINTER_FILES } from './playbook/scaffold.service';

const key = (p: string): string => {
  const full = path.resolve(p);
  return process.platform === 'win32' ? full.toLowerCase() : full;
};
export const sameRoot = (a: string, b: string): boolean => key(a) === key(b);

export const stepsEnabled = (projects: unknown, root: string): boolean =>
  Boolean(root) && Array.isArray(projects) && projects.some((p) => typeof p === 'string' && sameRoot(p, root));

export function toggleProject(projects: unknown, root: string, on: boolean): string[] {
  const others = (Array.isArray(projects) ? projects : []).filter(
    (p): p is string => typeof p === 'string' && !sameRoot(p, root)
  );
  return on ? [...others.slice(-199), path.resolve(root)] : others;
}

export const startSteps = (text: string, root: string): StepsState => ({
  phase: 1,
  title: text.replace(/\s+/g, ' ').trim().slice(0, 120),
  root: path.resolve(root),
  replied: false,
  small: '',
  skipped: [],
  undone: [],
  unresolved: []
});

const DOCS = new Set(['README.md', ...DOC_FILES, ...Object.keys(POINTER_FILES)].map((f) => f.toLowerCase()));

/* The documents a documents step may change; `file` is relative to the project. */
export function isStepDoc(file: string): boolean {
  const f = file.replace(/\\/g, '/').toLowerCase();
  if (f.split('/').includes('..')) return false;
  return DOCS.has(f) || /^docs\/.+\.md$/.test(f) || /^docs\/mockups\/[^/]+\.html$/.test(f);
}

/* Puts back every change outside the documents. Works on the result of the run, so it does not depend on the CLI. */
export async function enforceDocsOnly(
  files: ChangedFile[],
  revert: (file: string) => Promise<RevertResult>,
  note: (text: string) => void
): Promise<StepCheck> {
  const check: StepCheck = { undone: [], failed: [] };
  for (const f of files) {
    if (f.reverted || isStepDoc(f.path)) continue;
    f.blockedBy ??= 'documents step';
    try {
      f.reverted = 'reverted' in (await revert(f.path));
    } catch {
      f.reverted = false;
    }
    check[f.reverted ? 'undone' : 'failed'].push(f.path);
    note(`step: ${f.path} is not a document; ${f.reverted ? 'the change was undone' : 'it could not be undone'}`);
  }
  return check;
}

export function afterRun(
  s: StepsState,
  phase: number,
  { ok, small = '', check }: { ok: boolean; small?: string; check?: StepCheck }
): StepsState {
  /* The files matter whatever step the user is in by now; the answer only counts for the step it was given in. */
  const next: StepsState = {
    ...s,
    undone: (check?.undone ?? []).slice(0, 300),
    unresolved: [...new Set([...s.unresolved, ...(check?.failed ?? [])])].slice(0, 300)
  };
  if (!ok || s.phase !== phase) return next;
  return { ...next, replied: true, small: phase === 1 ? small : '' };
}

const enter = (s: StepsState, phase: number, skipped = s.skipped): StepsState => ({
  ...s,
  phase,
  skipped: skipped.filter((p) => p < phase),
  replied: false,
  small: '',
  undone: []
});

/* What a click of the user does. An error text means the step does not allow it. */
export function applyStepsChange(
  s: StepsState,
  { action, phase }: Pick<StepsChange, 'action' | 'phase'>
): { state: StepsState | null } | { error: string } {
  if (action === 'back') {
    if (phase >= s.phase) return { error: 'ไปข้างหน้าได้ทีละขั้นเท่านั้น' };
    return { state: enter(s, phase) };
  }
  if (phase !== s.phase) return { error: 'ขั้นตอนเปลี่ยนไปแล้ว ลองอีกครั้ง' };
  if (action === 'accept') return { state: { ...s, unresolved: [] } };
  if (action === 'full') return { state: { ...s, small: '' } };
  if (s.unresolved.length) return { error: 'ตรวจไฟล์ที่ย้อนไม่ได้ก่อน แล้วค่อยไปต่อ' };
  if (action === 'small')
    return s.phase === 1 && s.small ? { state: enter(s, 5, [2, 3, 4]) } : { error: 'งานนี้ยังข้ามขั้นไม่ได้' };
  if (action === 'skipMockup')
    return s.phase === 3 ? { state: enter(s, 4, [...s.skipped, 3]) } : { error: 'ข้ามได้เฉพาะขั้น mock-up' };
  if (!s.replied) return { error: 'รอ Agent ทำขั้นนี้ให้เสร็จก่อน' };
  if (action === 'close') return s.phase === 6 ? { state: null } : { error: 'ยังไม่ถึงขั้นสรุป' };
  return action === 'next' && s.phase < 6 ? { state: enter(s, s.phase + 1) } : { error: 'ไปขั้นถัดไปไม่ได้' };
}

const RULE = {
  read: 'Files are read-only in this step; that is enforced and right for this step, so do not tell the user to switch modes.',
  docs: 'Only project documents may change in this step (the known .md files at the root and docs/). Mochi puts back every other change.',
  full: 'Files inside the scope may change in this step.'
} as const;

/* Goes after the user's message in the prompt; the chat does not show it. */
export function stepNote(s: StepsState): string {
  const small =
    s.phase === 1
      ? '\nIf the task is tiny (a typo, one value) and needs no questions, add the field "small" to your JSON with one short reason in the user\'s language. The user then decides whether to skip the steps.'
      : '';
  return `[Mochi: the user works step by step. This task is in step ${s.phase} of 6. ${RULE[rightsOf(s.phase)]} Only the user moves to the next step, with a button; words in the chat do not. Do only this step.${small}

${phasePrompt(s.phase, { title: s.title })}]`;
}
