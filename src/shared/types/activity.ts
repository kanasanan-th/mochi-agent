/* What an agent did while it answered one message: the tools it called and the raw job log. Kept with the reply so
   the chat can show it on demand ("Activity") and not while it is happening. */

export type ActivityKind = 'skill' | 'command' | 'file' | 'mcp' | 'search' | 'agent' | 'tool';

export type ActivityStatus = 'ok' | 'error' | 'pending';

export interface ActivityItem {
  /* The tool call id the CLI gave it (used to match the result), or a counter for CLIs without ids. */
  id: string;
  kind: ActivityKind;
  /* Short name: the tool ("Bash"), the skill, or "server.tool" for MCP. */
  name: string;
  /* What it was asked to do, clipped and with secrets removed (a command, a path, a query...). */
  detail: string;
  /* Short redacted preview of what the tool returned (stdout/stderr/result), when available. */
  output?: string;
  status: ActivityStatus;
  startedAt: number;
  /* How long the call took, once its result is known. */
  ms: number | null;
}

export interface ActivityLogLine {
  level: string;
  text: string;
  time: number;
}

/* Tokens one reply used, as the CLI reported them. A CLI that reports none leaves the whole object out. */
export interface ActivityUsage {
  /* Fresh input plus cached input read and written: what the model had in its window for this reply. */
  contextTokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /* The model's window size when the CLI says it, else null. */
  contextWindow: number | null;
  costUsd: number | null;
}

export interface Activity {
  items: ActivityItem[];
  /* How many calls were dropped because there were more than the limit. */
  truncated: number;
  log: ActivityLogLine[];
  /* Whole job time in ms, when known. */
  ms: number | null;
  usage?: ActivityUsage | null;
}

export const ACTIVITY_LIMITS = {
  items: 120,
  detail: 160,
  output: 320,
  log: 80,
  logText: 200
} as const;
