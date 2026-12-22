/* A job's own git branch and folder, and the project policy, as the page sees them. */
export interface JobWorktree {
  branch: string;
  path: string;
}

export type WorktreeResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface WorktreeCommitData {
  commit: string;
  files: number;
}
export interface WorktreeRemoteData {
  remote: string;
  display: string;
  compareUrl?: string;
}
export interface WorktreePushData {
  branch: string;
}

export interface PolicyStatus {
  status: 'none' | 'ok' | 'invalid';
  error?: string;
  protectedPaths: string[];
  blockedCommands: string[];
  requireWorktree: boolean;
  requireChecks: string[];
  /* Path of the file relative to the project, for display. */
  file: string;
}

/* ---- install and checks in a job folder ---- */
export type CheckStatus = 'pass' | 'fail' | 'timeout' | 'cancelled' | 'missing' | 'tampered' | 'notrun';

export interface CheckResult {
  name: string;
  status: CheckStatus;
  ms: number;
  tail: string;
}

export interface CheckRun {
  results: CheckResult[];
  changedScripts: string[];
  reviewed: boolean;
  at: number;
}

export type InstallResult =
  | { ok: true; display: string; ms: number; tail: string }
  | { ok: false; error: string; changed?: string[]; tail?: string };

export interface JobFolderInfo {
  /* The command an install would run, or why none can run. */
  install: { ok: true; display: string; displayWithScripts: string } | { ok: false; error: string };
  /* Checks the project policy requires before a commit, the last run, and whether a commit is allowed now. */
  required: string[];
  lastRun: CheckRun | null;
  busy: boolean;
  gate: { ok: true } | { ok: false; reason: string };
}
