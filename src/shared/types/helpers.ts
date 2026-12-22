/* Read-only helpers (sub-agents): the main agent proposes them, the user allows them, Mochi runs and checks them. */

export const HELPER_LIMITS = {
  workers: 3,
  scopes: 6,
  findings: 40,
  list: 8,
  title: 80,
  text: 600,
  note: 300,
  path: 260,
  options: 4,
  next: 3,
  nextLabel: 60
} as const;

export interface HelperBrief {
  title: string;
  goal: string;
  /* Decisions that are already made and must not be reopened. */
  decided: string;
  /* Files or folders to read, relative to the project root. */
  scope: string[];
  deliver: string;
  criteria: string;
}

export interface HelperFinding {
  file: string;
  line: number | null;
  note: string;
}

export type HelperStatus = 'waiting' | 'running' | 'question' | 'passed' | 'failed' | 'stopped';

export interface HelperView {
  brief: HelperBrief;
  status: HelperStatus;
  /* The latest tool call, while it runs. */
  last: string;
  attempts: number;
  summary: string;
  findings: HelperFinding[];
  notChecked: string[];
  /* Why the result was not accepted. */
  problems: string[];
  tokens: number;
}

export type HelperPhase = 'missing' | 'permission' | 'running' | 'changed' | 'closed';

/* Everything the live card shows; main sends the whole view on every change. */
export interface HelperRunView {
  id: string;
  sessionId: number | string | null;
  phase: HelperPhase;
  reason: string;
  provider: string;
  model: string;
  minutes: number;
  startedAt: number;
  /* When an unanswered question counts as "no". */
  deadline: number | null;
  helpers: HelperView[];
  missing: { helper: number; path: string; options: string[] } | null;
  question: { helper: number; text: string; options: string[] } | null;
  changed: string[];
}

export type HelperAction = 'allow' | 'deny' | 'path' | 'reply' | 'continue' | 'stop' | 'stopOne';

export interface HelperAnswer {
  id: string;
  action: HelperAction;
  /* allow: which helpers. */
  picked?: number[];
  /* path or reply. */
  value?: string;
  /* stopOne. */
  helper?: number;
}

export interface HelperReportItem {
  title: string;
  status: HelperStatus;
  attempts: number;
  summary: string;
  findings: HelperFinding[];
  notChecked: string[];
  problems: string[];
  tokens: number;
}

/* What stays in the chat: written by Mochi into a mochi-helpers block, never by the model. */
export interface HelperReport {
  /* Set when no helper ran: one line saying why. */
  skipped: string;
  ms: number;
  helpers: HelperReportItem[];
  next: string[];
}
