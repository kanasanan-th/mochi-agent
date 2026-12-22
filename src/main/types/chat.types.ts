import type { ChildProcess } from 'child_process';
import type { ChangedFile } from './snapshots.types';
import type { Activity, ActivityItem, ActivityUsage } from '../../shared/types/activity';
import type { Personality } from '../../shared/prefs';
import type { HelperProposal } from '../validation/helpers.validation';
import type { DocHint } from '../../shared/types/doc-hints';
import type { NoteParts } from '../../shared/types/chat-notes';

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | (string & {});
export type ChatMode = 'ask' | 'edit';
export type Emotion = 'idle' | 'happy' | 'excited' | 'confused';
export type SlimeEffect = 'sparkles' | 'stars' | 'bubbles' | 'lightning' | 'question' | 'exclaim' | 'runes' | 'none';
export type JobStatus = 'running' | 'done' | 'error' | 'cancelled';

/** One selectable model. `variants` maps an effort level to a concrete model id (agy only). */
export interface ModelOption {
  id: string;
  label: string;
  variants?: Record<string, string> | null;
}

export interface Provider {
  id: string;
  name: string;
  cmd: string;
  available: boolean;
  path: string | null;
  models: ModelOption[];
}

export interface Workspace {
  root: string | null;
  cwd: string;
  scope: string;
}

/** A CLI located on PATH, plus how to start it without a shell where possible. */
export interface ResolvedBinary {
  name: string;
  path: string;
  command: string;
  shell: boolean;
  prefixArgs?: string[];
  env?: Record<string, string> | null;
}

export interface NodeRuntime {
  command: string;
  env: Record<string, string> | null;
}

export interface JobLog {
  jobId: number;
  level: string;
  text: string;
  time: number;
}

export type LogHandler = (entry: JobLog) => void;

export interface Job {
  id: number;
  title: string;
  provider: string;
  model: string;
  effort: Effort;
  projectPath: string | null;
  scope: string;
  mode: ChatMode;
  sessionId: string | number | null;
  filesChanged: number;
  /* The branch of the job's own worktree, when it has one. */
  worktree?: string | null;
  status: JobStatus;
  startedAt: number;
  endedAt: number | null;
  pid: number | null;
  lastLog: string;
  skills?: string[];
  mcps?: string[];
  /* Every tool call of this job as it happens (skill, MCP, file, command...), with status, time and a short output. */
  tools?: ActivityItem[];
}

export type JobSnapshot = Job;
export type JobsChangeHandler = (jobs: JobSnapshot[]) => void;

export interface ChangedFileRef {
  path: string;
  status?: string;
  reverted?: boolean;
  [key: string]: unknown;
}

export interface ChangeSet {
  /* The job's own branch and folder, when the job ran in a worktree (root is then that folder). */
  worktree?: { branch: string; path: string };
  root: string;
  scope: string;
  before: string;
  after: string;
  files: ChangedFile[];
  total: number;
  /* Documents that may no longer be true after these changes. */
  docHints?: DocHint[];
}

export interface HistoryMessage {
  role: string;
  content: string;
  changes?: { files?: ChangedFileRef[] } | null;
}

export type Attachment = string;
export type Memory = string | { text?: unknown };

export type OpenAction = { type: 'browser'; url: string } | { type: 'file'; path: string };
export type BrowserAction =
  | { type: 'scroll'; dir: 'up' | 'down' | 'top' | 'bottom'; amount: number }
  | { type: 'navigate'; action: 'back' | 'forward' | 'reload' }
  | { type: 'find'; query: string }
  | { type: 'click'; selector?: string; text?: string }
  | { type: 'type'; selector: string; text: string }
  | { type: 'press'; key: 'Enter' | 'Tab' | 'Escape' }
  | { type: 'wait'; ms: number }
  | { type: 'observe' };

/* Result of comparing the changed files with what the step allows. */
export interface StepCheck {
  undone: string[];
  failed: string[];
}

export interface SlimePayload {
  reply: string;
  emotion: string;
  effect: string;
  remember?: string[];
  /* A skill the model asks Mochi to load and run in a second turn (validated name only). */
  useSkill?: string;
  /* Optional UI action the model asks Mochi to perform (strictly validated allow-list). */
  open?: OpenAction | null;
  /* Optional safe Built-in Browser actions (scroll, navigate, find). */
  browserActions?: BrowserAction[];
  /* Read-only helpers the model proposes (checked, not yet allowed by the user). */
  helpers?: HelperProposal;
  /* Notes of the chat as the model sees them after this reply. */
  notes?: NoteParts;
  /* The task is small enough to skip the steps, and why. Only a proposal: the user decides. */
  small?: string;
  /* What Mochi put back because the step did not allow it. */
  stepCheck?: StepCheck;
  /* Button labels for what the user may want next. */
  next?: string[];
  changes?: ChangeSet | null;
  /* What the agent did while answering (tool calls and the job log). */
  activity?: Activity | null;
}

export interface AskParams {
  /* Run an Edit job in its own git branch and folder (the project policy can require it). */
  useWorktree?: boolean;
  provider: string;
  model?: string;
  effort?: Effort;
  projectPath?: string | null;
  scopePath?: string;
  text: string;
  history?: HistoryMessage[];
  /* The step this run belongs to: its rights are checked after the run. */
  step?: { phase: number } | null;
  /* Notes and older user messages of this chat, ready for the prompt. */
  chatNotes?: string;
  personality?: Personality;
  aceMode?: boolean;
  customInstructions?: Array<{ title: string; content: string }>;
  providerInfo?: Provider | null;
  mode?: ChatMode;
  attachments?: Attachment[];
  memories?: Memory[];
  mcpOn?: string[];
  mcpAll?: string[];
  sessionId?: string | number | null;
  title?: string | null;
  /* The text starts with a slash command or skill the CLI expands itself: it goes first in the prompt, unchanged. */
  slashFirst?: boolean;
  onLog?: LogHandler;
  onJobsChange?: JobsChangeHandler;
}

/** Everything a provider adapter needs to run one request. */
export interface RunContext {
  prompt: string;
  text: string;
  history: HistoryMessage[];
  chatNotes?: string;
  memories: Memory[];
  attachments: Attachment[];
  model: string | undefined;
  effort: Effort;
  workspace: Workspace;
  mode: ChatMode;
  mcpOn: string[];
  mcpAll: string[];
  /* Tool patterns the project policy refuses (for a CLI that can refuse them). */
  blockedTools?: string[];
  /* The CLI itself must refuse every change in this run (helpers); a runner that cannot do that must not be used. */
  readOnly?: boolean;
  timeoutMs?: number;
  cwd: string;
  providerInfo: Provider | null;
  jobId: number;
  onLog: LogHandler;
  /* The slash command or skill name the user started the message with, when the CLI should have expanded it. */
  expectSlash?: string | null;
  /* A CLI that reports its tool calls hands them over here when it finishes. */
  recordActivity?: (outcome: ToolActivity) => void;
  /* Records a skill or MCP server.tool used live so the running job card can display it. */
  recordJobTool?: (kind: 'skill' | 'mcp', name: string) => void;
  /* A tool call started or finished: the Jobs tab shows the list while the job runs. */
  recordJobItem?: (item: ActivityItem, phase: 'start' | 'end') => void;
}

export interface RunProcessOptions {
  bin: ResolvedBinary;
  args: string[];
  stdinText?: string;
  cwd: string;
  jobId: number;
  onLog?: LogHandler;
  label?: string;
  timeoutMs?: number;
  /* Called with each piece of stdout as it arrives (the whole output is still returned at the end). */
  onStdout?: (chunk: string) => void;
}

export interface RunResult {
  stdout: string;
  stderr: string;
  code: number | null;
}

export type ActiveProcess = ChildProcess;

/* The tool calls a CLI reported during one job. */
export interface ToolActivity {
  items: ActivityItem[];
  truncated: number;
  ms: number | null;
  /* Tokens and cost, for a CLI that reports them. */
  usage?: ActivityUsage | null;
}
