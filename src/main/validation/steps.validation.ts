/* Checks what the page sends about the steps, and the stored state. Pure. */
import type { StepsAction, StepsChange, StepsState } from '../../shared/types/steps';
import { asId, isRecord } from './ipc-input';

const ACTIONS: StepsAction[] = ['enable', 'disable', 'next', 'skipMockup', 'small', 'full', 'back', 'accept', 'close'];
const isPhase = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 6;
const texts = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 300) : [];

export function parseStepsChange(raw: unknown): StepsChange | null {
  if (!isRecord(raw)) return null;
  const sessionId = asId(raw.sessionId);
  const action = ACTIONS.find((a) => a === raw.action);
  if (sessionId === null || !action || !isPhase(raw.phase)) return null;
  if (typeof raw.projectPath !== 'string' || !raw.projectPath || raw.projectPath.length > 1000) return null;
  return { sessionId, action, phase: raw.phase, projectPath: raw.projectPath };
}

export function parseStoredSteps(json: string | null): StepsState | null {
  if (!json) return null;
  try {
    const raw: unknown = JSON.parse(json);
    if (!isRecord(raw) || !isPhase(raw.phase) || typeof raw.root !== 'string') return null;
    return {
      phase: raw.phase,
      root: raw.root,
      title: typeof raw.title === 'string' ? raw.title : '',
      replied: raw.replied === true,
      small: typeof raw.small === 'string' ? raw.small : '',
      skipped: Array.isArray(raw.skipped) ? raw.skipped.filter(isPhase) : [],
      undone: texts(raw.undone),
      unresolved: texts(raw.unresolved)
    };
  } catch {
    return null;
  }
}
