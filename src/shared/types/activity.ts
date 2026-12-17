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

export interface Activity {
  items: ActivityItem[];
  /* How many calls were dropped because there were more than the limit. */
  truncated: number;
  log: ActivityLogLine[];
  /* Whole job time in ms, when known. */
  ms: number | null;
}

export const ACTIVITY_LIMITS = {
  items: 120,
  detail: 160,
  log: 80,
  logText: 200
} as const;
