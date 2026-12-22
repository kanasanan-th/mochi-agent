export interface PhaseInfo {
  id: number;
  key: string;
  title: string;
  short: string;
  goal: string;
}

export interface BlockOption {
  value: string;
  label: string;
  recommended: boolean;
}

export type AskQuestionType = 'choice' | 'multi' | 'text';

export interface AskQuestion {
  id: string;
  text: string;
  type: AskQuestionType;
  options: BlockOption[];
  allowOther: boolean;
  required: boolean;
}

export interface AskBlock {
  title: string;
  questions: AskQuestion[];
}

export interface PlanDecision {
  id: string;
  text: string;
  type: 'choice' | 'checkbox';
  options: BlockOption[];
}

export interface PlanDoc {
  path: string;
  change: string;
}

export interface PlanBlock {
  title: string;
  summary: string;
  steps: string[];
  decisions: PlanDecision[];
  docs: PlanDoc[];
  risks: string[];
}

export interface CanvasPage {
  name: string;
  state: string;
  html: string;
}

export interface CanvasBlock {
  title: string;
  pages: CanvasPage[];
  suggestions: BlockOption[];
}

export type BlockType = 'mochi-ask' | 'mochi-plan' | 'mochi-canvas';

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

export type ParsedBlock = ValidationResult<AskBlock | PlanBlock | CanvasBlock>;

export type ExtractedBlock = { type: BlockType } & ParsedBlock;

export interface AskAnswer {
  values: string[];
  other: string;
}

export type AskAnswers = Record<string, AskAnswer | undefined>;

export interface PlanDecisionInput {
  approved: boolean;
  choices?: Record<string, string[]>;
  note?: string;
}

export interface CanvasDecisionInput {
  approved: boolean;
  picked?: string[];
  note?: string;
}

export interface PlaybookState {
  phase: number;
  title: string;
  startedAt: number;
  done: number[];
}

export interface AdvancedPlaybookState extends PlaybookState {
  finished: boolean;
}

/** What the widgets need from the chat: `false` from a send means "not sent, keep the widget open". */
export interface WidgetContext {
  send: (text: string) => boolean | void;
  sendApproved?: (kind: 'plan' | 'canvas', text: string) => boolean | void;
  openFile?: (href: string) => void;
}
