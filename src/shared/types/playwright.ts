export type PwTargetType = 'web' | 'electron';
export type PwBrowserChannel = 'msedge' | 'chrome' | 'chromium';
export type PwVideoMode = 'on' | 'retain-on-failure' | 'off';
export type PwRunMode = 'headless' | 'headed';
export type PwAuthMode = 'session' | 'env' | 'none';

export interface PwProfileInput {
  id?: string;
  name: string;
  targetType: PwTargetType;
  targetUrl: string;
  loginUrl?: string;
  allowedDomains?: string[];
  authMode?: PwAuthMode;
  envFile?: string;
  browserChannel?: PwBrowserChannel;
}

export interface PwProfile {
  id: string;
  name: string;
  targetType: PwTargetType;
  targetUrl: string;
  loginUrl: string;
  allowedDomains: string[];
  authMode: PwAuthMode;
  envFile: string;
  browserChannel: PwBrowserChannel;
  hasSession: boolean;
  sessionUpdatedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface PwSyncedTestFile {
  relativePath: string;
  name: string;
  source: 'e2e' | 'spec' | 'project';
}

export interface PwProjectSyncResult {
  ok: boolean;
  projectPath: string;
  hasPlaywrightConfig: boolean;
  configFile: string | null;
  e2eScript: string | null;
  files: PwSyncedTestFile[];
  syncedAt: number;
  error?: string;
}

export interface PwRuntimeStatus {
  availableChannels: PwBrowserChannel[];
  recommendedChannel: PwBrowserChannel | null;
  hasPlaywrightPkg: boolean;
  hasPlaywrightTestPkg: boolean;
}

export interface PwLoginState {
  active: boolean;
  profileId: string | null;
  profileName: string | null;
  loginUrl: string | null;
  channel: PwBrowserChannel | null;
  startedAt: number | null;
}

export interface PwVideoArtifact {
  id: string;
  fileName: string;
  testTitle: string;
  status: 'passed' | 'failed' | 'skipped';
  sizeBytes: number;
  durationMs: number;
}

/* A screenshot of a failed case (taken by the test run). */
export interface PwShotArtifact {
  id: string;
  fileName: string;
  testTitle: string;
  sizeBytes: number;
}

export interface PwStepBookmark {
  title: string;
  offsetMs: number;
  failed: boolean;
}

export interface PwTestCaseResult {
  title: string;
  file: string;
  status: 'passed' | 'failed' | 'skipped' | 'timedOut';
  durationMs: number;
  error: string | null;
  videoId: string | null;
  /* Screenshot of the failure, when the run had one. */
  screenshotId?: string | null;
  steps: PwStepBookmark[];
}

export interface PwRunRequest {
  projectPath: string;
  profileId?: string | null;
  testFile?: string | null;
  useProjectScript?: boolean;
  mode?: PwRunMode;
  videoMode?: PwVideoMode;
  timeoutSec?: number;
}

export interface PwRunResult {
  ok: boolean;
  runId: string;
  status: 'passed' | 'failed' | 'cancelled' | 'error';
  profileId: string | null;
  targetLabel: string;
  mode: PwRunMode;
  videoMode: PwVideoMode;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  passed: number;
  failed: number;
  skipped: number;
  cases: PwTestCaseResult[];
  videos: PwVideoArtifact[];
  /* Screenshots of failed cases (at most 10 per run). */
  screenshots?: PwShotArtifact[];
  traceAvailable: boolean;
  output: string;
  error?: string;
}

export interface PwShotReadResult {
  ok: boolean;
  mime?: string;
  base64?: string;
  fileName?: string;
  sizeBytes?: number;
  error?: string;
}

export interface PwVideoReadResult {
  ok: boolean;
  mime?: string;
  base64?: string;
  fileName?: string;
  sizeBytes?: number;
  error?: string;
}

/* What a run is doing and when each part finished, so the panel can show a timeline instead of one log line. */
export type PwProgressPhase = 'prepare' | 'build' | 'launch' | 'test' | 'artifacts' | 'done';

export interface PwProgressEntry {
  runId: string;
  /* Epoch ms when this happened. */
  at: number;
  phase: PwProgressPhase;
  label: string;
  state: 'start' | 'done' | 'fail';
  durationMs?: number;
  /* Who started the run: the user in the panel, or the agent through the Mochi Playwright MCP. */
  source: 'user' | 'agent';
}

export type PwEvent =
  | { type: 'log'; runId: string; text: string }
  | { type: 'login'; state: PwLoginState }
  | { type: 'progress'; entry: PwProgressEntry }
  /* The agent asks the user before running the whole suite. Answer with pwAnswerPermission(id, allow). */
  | { type: 'permission'; id: string; title: string; detail: string }
  | { type: 'result'; result: PwRunResult };
