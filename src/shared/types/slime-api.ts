/*
 * Contract between the main process (IPC handlers) and the renderer
 * (`window.slimeAPI`, exposed by the preload script).
 */

import type {
  CheckRun,
  InstallResult,
  JobFolderInfo,
  JobWorktree,
  PolicyStatus,
  WorktreeCommitData,
  WorktreePushData,
  WorktreeRemoteData,
  WorktreeResult
} from './worktree';
import type { Activity, ActivityItem } from './activity';
import type { ChatNotesChange, ChatNotesView } from './chat-notes';
import type { DocHint } from './doc-hints';
import type { StepsChange, StepsView } from './steps';
import type { HelperAnswer, HelperRunView } from './helpers';
import type {
  McpAgent,
  McpGlobalDraft,
  McpGlobalPreview,
  McpGlobalResult,
  McpScope,
  MochiWebPreset
} from './mcp-global';
import type { Prefs } from '../prefs';
import type {
  NewHabitInput,
  NewNoteInput,
  NewReminderInput,
  NewTaskInput,
  ProductivityResult,
  ProductivitySnapshot
} from './productivity';
import type {
  InstructionRule,
  InstructionRuleDraft,
  McpServerDraft,
  PluginActionResult,
  PluginBundle,
  PluginBundleDraft,
  PluginStudioState,
  SkillAuditReport,
  SkillDraft,
  SkillScope
} from './plugins';
import type {
  PwEvent,
  PwLoginState,
  PwProfile,
  PwProfileInput,
  PwProjectSyncResult,
  PwRunRequest,
  PwRunResult,
  PwRuntimeStatus,
  PwShotReadResult,
  PwVideoReadResult
} from './playwright';
export type {
  PwEvent,
  PwLoginState,
  PwProfile,
  PwProfileInput,
  PwProjectSyncResult,
  PwRunRequest,
  PwRunResult,
  PwRuntimeStatus,
  PwShotReadResult,
  PwVideoReadResult
};
export type {
  InstructionRule,
  InstructionRuleDraft,
  InstructionScope,
  McpConfigEntry,
  McpServerDraft,
  McpTransport,
  PluginActionResult,
  PluginBundle,
  PluginBundleDraft,
  PluginStudioState,
  ProjectInstructionFile,
  SkillAuditCheck,
  SkillAuditReport,
  SkillDraft,
  SkillRecord,
  SkillScope
} from './plugins';
export type { Activity, ActivityItem, ActivityKind, ActivityStatus, ActivityLogLine } from './activity';
export type {
  DailyStatBucket,
  FocusSessionRecord,
  HabitRecord,
  HabitView,
  NewHabitInput,
  NewNoteInput,
  NewReminderInput,
  NewTaskInput,
  PomodoroPhase,
  ProductivityErrorCode,
  ProductivityResult,
  ProductivitySnapshot,
  ProductivityStats,
  ProductivityTask,
  QuickNote,
  ReminderRecord
} from './productivity';

export type Effort = 'low' | 'medium' | 'high';
export type ChatMode = 'ask' | 'edit';
export type Unsubscribe = () => void;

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

/* ---- chat data ---- */

export type ChangeStatus = 'added' | 'modified' | 'deleted';

export interface FileChange {
  path: string;
  status: ChangeStatus;
  revertible?: boolean;
  reverted?: boolean;
  added?: number | null;
  removed?: number | null;
  /* The project policy protects this file (the pattern that matched). */
  blockedBy?: string;
}

export interface MessageChanges {
  files: FileChange[];
  root?: string;
  scope?: string;
  before?: string;
  after?: string;
  total?: number;
  docHints?: DocHint[];
  /* The job's own branch and folder, when it ran in a worktree (root is then that folder). */
  worktree?: JobWorktree;
}

/* Ids of stored messages are numbers; the change viewer also accepts strings. */
export type MessageId = number | string;

export interface ChatMessage {
  id?: number;
  session_id?: number | null;
  role: string;
  content: string;
  emotion?: string | null;
  effect?: string | null;
  provider?: string | null;
  model?: string | null;
  effort?: string | null;
  changes?: MessageChanges | null;
  /* What the agent did while answering; shown on demand under the reply. */
  activity?: Activity | null;
  created_at?: number;
  /* Page-only: files whose next Undo click forces an overwrite (kept by the change viewer). */
  _armed?: Set<string>;
}

export interface Session {
  id: number;
  title: string;
  project_path: string | null;
  provider: string | null;
  model: string | null;
  created_at: number;
  updated_at: number;
  message_count: number;
  files_changed?: number;
}

export interface NewSessionOptions {
  title?: string;
  project_path?: string | null;
  provider?: string | null;
  model?: string | null;
}

export interface Memory {
  id: number;
  text: string;
  project_path: string | null;
  created_at: number;
}

export interface MemoryList {
  enabled: boolean;
  items: Memory[];
}

/* ---- jobs and logs ---- */

export type JobStatus = 'running' | 'done' | 'error' | 'cancelled';

export interface Job {
  id: number;
  title: string;
  provider: string;
  model: string;
  effort: string;
  projectPath: string | null;
  scope: string;
  mode: ChatMode;
  sessionId: number | null;
  filesChanged: number;
  status: JobStatus;
  startedAt: number;
  endedAt: number | null;
  pid: number | null;
  lastLog: string;
  skills?: string[];
  mcps?: string[];
  tools?: ActivityItem[];
}

export interface AgentLogEntry {
  jobId: number;
  level: string;
  text: string;
  time: number;
}

/* ---- settings ---- */

export interface CompanionPrefs {
  enabled: boolean;
  level: string;
  clipboard: boolean;
  meetingWatch?: boolean;
  categories: Record<string, boolean>;
}

export interface PlaybookState {
  phase: number;
  title: string;
  startedAt: number;
  done: number[];
  finished?: boolean;
}

/* Companion memory is owned by the companion rules; the page only stores it. */
export interface CompanionMemory {
  lastAt: number;
  shown: Record<string, number>;
  hours: number[];
  muted: Record<string, boolean>;
  tipIndex: number;
}

export interface AppSettings {
  provider: string;
  model: string;
  effort: Effort;
  mode: ChatMode;
  sound_enabled: boolean;
  chat_open: boolean;
  settings_open?: boolean;
  mcp_on: Record<string, Record<string, boolean>>;
  project_path: string;
  scope_path: string;
  /* Run each Edit job in its own git branch and folder. */
  use_worktree?: boolean;
  active_session_id: number | null;
  layout_flipped?: boolean;
  companion?: CompanionPrefs | null;
  playbook?: Record<string, PlaybookState> | null;
  companion_memory?: CompanionMemory | null;
}

export type SettingsPatch = Partial<AppSettings>;

/* ---- progression ---- */

export interface Rank {
  minLevel: number;
  id: string;
  name: string;
  titleTh: string;
}

export interface DailyQuest {
  id: string;
  title: string;
  target: number;
  progress: number;
  reward: number;
  claimed: boolean;
  date: string;
}

export interface CosmeticFlags {
  darkAura: boolean;
  magicRing: boolean;
  halo: boolean;
  crown: boolean;
  prism: boolean;
}

export type SlimeSkin = 'aqua' | 'forest' | 'ember' | 'sakura' | 'void';
export type SkinFlags = Record<SlimeSkin, boolean>;

export interface ProgressionPrefs {
  meadow: boolean;
  battle: boolean;
  cosmetics: CosmeticFlags;
  skin: SlimeSkin;
}

export interface AchievementView {
  id: string;
  category: string;
  name: string;
  desc: string;
  reward: number;
  value: number;
  target: number;
  unlockedAt: number;
  secret?: boolean;
}

export interface AchievementCategory {
  id: string;
  name: string;
}

/* Achievements as announced right after they unlock. */
export interface AchievementUnlock {
  id: string;
  name: string;
  desc: string;
  category: string;
  reward: number;
}

export interface Bestiary {
  monsters: Record<string, number>;
  skills: Record<string, number>;
  foods: Record<string, number>;
}

export interface ProgressionSnapshot {
  level: number;
  xp: number;
  totalXp: number;
  streak: number;
  lastActiveDay: string;
  stats: { int: number; dex: number; wis: number };
  counters: Record<string, number>;
  maxStreak: number;
  achievements: Record<string, number>;
  bestiary: Bestiary;
  lastFailed: boolean;
  lastHerbAt: number;
  daily: { date: string; quests: DailyQuest[]; chestClaimed: boolean };
  prefs: ProgressionPrefs;
  xpNeeded: number;
  rank: Rank;
  streakMultiplier: number;
  unlockedCosmetics: CosmeticFlags;
  activeCosmetics: CosmeticFlags;
  unlockedSkins: SkinFlags;
  activeSkin: SlimeSkin;
  unlockedSkills: string[];
  achievementList: AchievementView[];
  achievementCategories: AchievementCategory[];
  achievementsUnlocked: number;
  achievementsTotal: number;
}

export type AchievementsView = Pick<
  ProgressionSnapshot,
  | 'achievementList'
  | 'achievementCategories'
  | 'achievementsUnlocked'
  | 'achievementsTotal'
  | 'bestiary'
  | 'unlockedSkills'
>;

export interface ProgressionPrefsPatch {
  meadow?: boolean;
  battle?: boolean;
  cosmetics?: Partial<CosmeticFlags>;
  skin?: SlimeSkin;
}

export interface RpgEvent {
  xpGain?: number;
  leveledUp?: boolean;
  evolved?: boolean;
  rank?: Rank | null;
  completedQuests?: { id: string; title: string; reward: number }[];
  chestBonus?: boolean;
  revenge?: boolean;
  cooledDown?: boolean;
  achievements?: AchievementUnlock[];
}

export interface ProgressionResult extends RpgEvent {
  progression: ProgressionSnapshot;
}

export interface ProgressionEvent {
  type: string;
  id?: string;
  kind?: string;
}

/* ---- tools ---- */

export interface McpEntry {
  name: string;
  detail: string;
  source: string;
  switchable: boolean;
  configuredOff: boolean;
}

export interface ToolEntry {
  name: string;
  description: string;
  source: string;
  /* Only the user can start it with a slash command (the model cannot call it by itself). */
  userOnly?: boolean;
}

export interface ToolsListing {
  mcp: McpEntry[];
  skills: ToolEntry[];
  commands: ToolEntry[];
  mcpSupported?: boolean;
  warnings?: string[];
  error?: string;
}

/* ---- files, capture ---- */

export interface AttachedFile {
  path: string;
  name: string;
  size: number;
  thumb?: string;
}

export interface CaptureResult {
  files?: AttachedFile[];
  error?: string;
}

/* ---- project ---- */

export interface ProjectResult {
  projectPath: string;
  recentProjects: string[];
  scopes: string[];
}

export type PickProjectResult = { canceled: true } | ({ canceled: false } & ProjectResult);
export type SetProjectResult = ProjectResult | { error: string };

export interface PathEntry {
  path: string;
  kind: 'file' | 'dir';
}

export interface ResolvedPath {
  path: string;
  kind: 'file' | 'dir' | 'missing' | 'outside';
}

export interface BranchInfo {
  name: string;
  current: boolean;
  /* Unix seconds of the branch's last commit, or 0. */
  lastCommit: number;
}

export interface BranchList {
  isRepo: boolean;
  /* The checked-out branch, '' when detached or none. */
  current: string;
  /* A short commit id while detached. */
  detached: string;
  /* How many files have changes (git may refuse a switch while there are some). */
  changed: number;
  branches: BranchInfo[];
}

export type SwitchResult = { ok: true; branch: string } | { ok: false; error: string };

export interface UsageTotals {
  replies: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export interface ScopeResult {
  scopePath: string;
}

/* ---- companion and playbook ---- */

export type GitInsights =
  | { isRepo: false }
  | {
      isRepo: true;
      branch: string;
      ahead: number;
      behind: number;
      changed: number;
      untracked: number;
      lastCommitAgeMin: number;
    };

export interface CompanionSnapshot {
  git: GitInsights;
  clipboardText: string;
  inMeeting?: boolean;
}

export interface DocStatusEntry {
  file: string;
  exists: boolean;
}

export interface PlaybookDocsStatus {
  error?: string;
  docs: DocStatusEntry[];
  pointers: DocStatusEntry[];
}

export type PlaybookScaffoldResult = { error: string } | { error?: undefined; created: string[]; skipped: string[] };

/* ---- chat send ---- */

export interface SendMessagePayload {
  text: string;
  provider: string;
  model: string;
  effort: string;
  mode: ChatMode;
  attachments: string[];
  mcpOn: string[];
  mcpAll: string[];
  projectPath: string;
  scopePath: string;
  sessionId: number | null;
  /* Run an Edit job in its own git branch and folder. */
  useWorktree?: boolean;
}

export type OpenAction = { type: 'browser'; url: string } | { type: 'file'; path: string };
export type BrowserScrollDir = 'up' | 'down' | 'top' | 'bottom';
export type BrowserNavDir = 'back' | 'forward' | 'reload';
export type BrowserAction =
  | { type: 'scroll'; dir: BrowserScrollDir; amount: number }
  | { type: 'navigate'; action: BrowserNavDir }
  | { type: 'find'; query: string }
  | { type: 'click'; selector?: string; text?: string }
  | { type: 'type'; selector: string; text: string }
  | { type: 'press'; key: 'Enter' | 'Tab' | 'Escape' }
  | { type: 'wait'; ms: number }
  | { type: 'observe' };

export interface SendMessageResult {
  userMsg?: ChatMessage | null;
  assistantMsg?: ChatMessage | null;
  memoryAdded?: string[];
  openAction?: OpenAction | null;
  browserActions?: BrowserAction[];
  sessions?: Session[];
  progression?: ProgressionSnapshot;
  rpgEvent?: RpgEvent;
  error?: string;
}

/* ---- sessions ---- */

export interface CreateSessionResult {
  session: Session;
  sessions: Session[];
}

export interface SelectSessionResult {
  sessionId: number | null;
  messages: ChatMessage[];
}

export interface DeleteSessionResult {
  sessions: Session[];
  activeSessionId: number;
  messages: ChatMessage[];
}

/* ---- change review ---- */

export type DiffResult = { error: string } | { error?: undefined; diff: string };

export type RevertResult =
  | { error: string }
  | {
      error?: undefined;
      reverted: string[];
      conflicts: string[];
      errors: { path: string; message: string }[];
      changes: MessageChanges;
    };

/* ---- window ---- */

export interface WindowPosition {
  x: number;
  y: number;
}

export interface ChatSizeInfo {
  chatHeight: number | null;
  chatWidth: number | null;
  windowHeight: number;
  windowWidth: number;
  flipped: boolean;
  minHeight: number;
  maxHeight: number;
  minWidth: number;
  maxWidth: number;
  defaultHeight: number;
  defaultWidth: number;
  fullscreen?: boolean;
}

export interface ChatSizePart {
  chatHeight?: number | null;
  chatWidth?: number | null;
}

export interface CursorUpdate {
  cursorX: number;
  cursorY: number;
  winX: number;
  winY: number;
}

export interface InitialState {
  providers: Provider[];
  settings: AppSettings;
  recentProjects: string[];
  scopes: string[];
  sessions: Session[];
  messages: ChatMessage[];
  jobs: Job[];
  progression: ProgressionSnapshot;
}

export type FilePreviewResult =
  | {
      ok: true;
      relativePath: string;
      fileName: string;
      content: string;
      lineCount: number;
      truncated: boolean;
      startLine: number | null;
      endLine: number | null;
    }
  | { ok: false; error: string };

export interface SlimeAPI {
  getInitialState(): Promise<InitialState>;
  saveSettings(partial: SettingsPatch & Record<string, unknown>): Promise<boolean>;
  detectProviders(): Promise<Provider[]>;
  onProvidersUpdated(callback: (providers: Provider[]) => void): Unsubscribe;
  sendMessage(payload: SendMessagePayload): Promise<SendMessageResult>;

  pickProjectFolder(): Promise<PickProjectResult>;
  setProjectFolder(folderPath: string): Promise<SetProjectResult>;
  setProjectScope(payload: { projectPath: string; scopePath: string }): Promise<ScopeResult>;
  /* Files and folders of the working folder, for the "@" menu (relative paths; folders end with "/"). */
  commitJobFiles(payload: {
    path: string;
    files: string[];
    message: string;
  }): Promise<WorktreeResult<WorktreeCommitData>>;
  pushJobBranch(payload: { path: string }): Promise<WorktreeResult<WorktreePushData>>;
  getJobFolderInfo(payload: { path: string }): Promise<JobFolderInfo | { error: string }>;
  installJobDependencies(payload: {
    path: string;
    allowScripts?: boolean;
    acceptChanged?: boolean;
  }): Promise<InstallResult>;
  runJobChecks(payload: {
    path: string;
    acceptChanged?: boolean;
  }): Promise<{ ok: true; run: CheckRun } | { ok: false; error: string }>;
  cancelJobOperation(payload: { path: string }): Promise<{ ok: boolean }>;
  getJobRemote(payload: { path: string }): Promise<WorktreeResult<WorktreeRemoteData>>;
  discardJobBranch(payload: { path: string }): Promise<WorktreeResult>;
  getPolicyStatus(payload: { projectPath: string }): Promise<PolicyStatus>;
  createPolicyExample(payload: { projectPath: string }): Promise<WorktreeResult>;
  listBranches(payload: { projectPath: string }): Promise<BranchList>;
  switchBranch(payload: { projectPath: string; branch: string }): Promise<SwitchResult>;
  usageToday(): Promise<UsageTotals>;
  searchPaths(payload: { projectPath: string; scopePath: string; query: string }): Promise<{ items: PathEntry[] }>;
  /* What each typed @path is: a file, a folder, missing, or outside the working folder. */
  resolvePaths(payload: {
    projectPath: string;
    scopePath: string;
    paths: string[];
  }): Promise<{ items: ResolvedPath[] }>;

  listSessions(): Promise<Session[]>;
  createSession(opts?: NewSessionOptions): Promise<CreateSessionResult>;
  selectSession(sessionId: number | null): Promise<SelectSessionResult>;
  deleteSession(sessionId: number): Promise<DeleteSessionResult>;
  getSteps(sessionId: number, projectPath: string): Promise<StepsView>;
  changeSteps(change: StepsChange): Promise<StepsView | { error: string }>;
  getChatNotes(sessionId: number): Promise<ChatNotesView>;
  changeChatNotes(change: ChatNotesChange): Promise<ChatNotesView>;
  clearHistory(sessionId: number): Promise<boolean>;
  captureScreen(): Promise<CaptureResult>;
  captureClipboard(): Promise<CaptureResult>;
  saveImage(bytes: Uint8Array): Promise<CaptureResult>;
  /* Page text the Built-in Browser observed, saved as a throw-away .txt attachment for the agent. */
  saveTextFile(text: string): Promise<CaptureResult>;
  onCaptureAttached(callback: (res: CaptureResult) => void): Unsubscribe;
  playbookDocsStatus(projectPath: string): Promise<PlaybookDocsStatus>;
  playbookScaffoldDocs(projectPath: string): Promise<PlaybookScaffoldResult>;
  companionSnapshot(): Promise<CompanionSnapshot>;
  listMemories(): Promise<MemoryList>;
  deleteMemory(id: number): Promise<Memory[]>;
  clearMemories(): Promise<Memory[]>;
  setMemoryEnabled(on: boolean): Promise<boolean>;

  listTools(provider: string, projectPath: string): Promise<ToolsListing>;

  pickFiles(): Promise<AttachedFile[]>;
  describeFiles(paths: string[]): Promise<AttachedFile[]>;
  pathForFile(file: File): string;

  diffFile(messageId: MessageId, file: string): Promise<DiffResult>;
  revertChanges(messageId: MessageId, files: string[] | 'all', force?: boolean): Promise<RevertResult>;

  listJobs(): Promise<Job[]>;
  cancelJob(jobId: number): Promise<unknown>;
  onAgentLog(callback: (entry: AgentLogEntry) => void): Unsubscribe;
  onAgentJobs(callback: (jobs: Job[]) => void): Unsubscribe;

  answerHelpers(answer: HelperAnswer): Promise<{ ok: boolean }>;
  onHelpersEvent(callback: (view: HelperRunView) => void): Unsubscribe;

  setIgnoreMouseEvents(ignore: boolean): void;
  getWindowPosition(): Promise<WindowPosition>;
  setWindowPosition(x: number, y: number): void;
  saveWindowPosition(x: number, y: number): Promise<unknown>;
  resetPosition(): Promise<unknown>;
  setChatSize(size: ChatSizePart, commit?: boolean): Promise<ChatSizeInfo | null>;
  setChatFullscreen(enabled: boolean): Promise<ChatSizeInfo | null>;
  getChatLimits(): Promise<ChatSizeInfo>;
  updateProgressionPrefs(patch: ProgressionPrefsPatch): Promise<ProgressionSnapshot>;
  claimHerb(): Promise<ProgressionResult>;
  progressionEvents(events: ProgressionEvent[]): Promise<ProgressionResult>;

  /* Productivity Companion: Pomodoro, Focus Mode, Tasks & Daily Goals, Quick Notes, Stats. */
  getProductivity(): Promise<ProductivitySnapshot>;
  addProductivityTask(input: NewTaskInput): Promise<ProductivityResult>;
  toggleProductivityTask(
    id: string
  ): Promise<ProductivityResult<{ xpGain: number; progression?: ProgressionSnapshot }>>;
  toggleProductivityGoal(id: string): Promise<ProductivityResult>;
  deleteProductivityTask(id: string): Promise<ProductivityResult>;
  addProductivityNote(input: NewNoteInput): Promise<ProductivityResult>;
  deleteProductivityNote(id: string): Promise<ProductivityResult>;
  completeFocusSession(
    minutes: number
  ): Promise<ProductivityResult<{ xpGain: number; progression?: ProgressionSnapshot }>>;
  setFocusMode(enabled: boolean): Promise<ProductivityResult>;
  addProductivityHabit(input: NewHabitInput): Promise<ProductivityResult>;
  toggleProductivityHabit(
    id: string
  ): Promise<ProductivityResult<{ xpGain: number; progression?: ProgressionSnapshot }>>;
  deleteProductivityHabit(id: string): Promise<ProductivityResult>;
  addProductivityReminder(input: NewReminderInput): Promise<ProductivityResult>;
  fireProductivityReminder(id: string): Promise<ProductivityResult>;
  deleteProductivityReminder(id: string): Promise<ProductivityResult>;

  openExternal(url: string): Promise<boolean>;
  openProjectFile(href: string, projectPath: string): Promise<{ ok: boolean; error?: string }>;
  readProjectFilePreview(href: string, projectPath: string): Promise<FilePreviewResult>;

  /* Plugin Studio: Skills, MCP, Custom Instructions, AGENTS.md, Plugin Bundles. */
  getPluginStudioState(projectPath: string | null): Promise<PluginStudioState>;
  savePluginSkill(draft: SkillDraft, projectPath: string | null): Promise<PluginActionResult<{ filePath: string }>>;
  auditPluginSkill(draft: Partial<SkillDraft>, projectPath: string | null): Promise<SkillAuditReport>;
  deletePluginSkill(name: string, scope: SkillScope, projectPath: string | null): Promise<PluginActionResult>;
  savePluginMcp(draft: McpServerDraft, projectPath: string | null): Promise<PluginActionResult<{ filePath: string }>>;
  deletePluginMcp(name: string, projectPath: string | null): Promise<PluginActionResult>;
  /* Servers in a CLI's own configuration (agy, claude, codex, gemini), added by running that CLI's "mcp" command. */
  previewMcpAdd(draft: McpGlobalDraft, projectPath: string | null): Promise<McpGlobalPreview>;
  addMcpToAgent(draft: McpGlobalDraft, projectPath: string | null, command: string): Promise<McpGlobalResult>;
  removeMcpFromAgent(
    agent: McpAgent,
    scope: McpScope,
    name: string,
    projectPath: string | null
  ): Promise<McpGlobalResult>;
  toggleMcpInAgent(agent: McpAgent, name: string, enabled: boolean): Promise<McpGlobalResult>;
  getMochiWebPreset(): Promise<MochiWebPreset>;
  savePluginInstruction(
    draft: InstructionRuleDraft,
    projectPath: string | null
  ): Promise<PluginActionResult<{ rule: InstructionRule }>>;
  togglePluginInstruction(id: string, enabled: boolean): Promise<PluginActionResult>;
  deletePluginInstruction(id: string): Promise<PluginActionResult>;
  savePluginAgentsMd(content: string, projectPath: string | null): Promise<PluginActionResult<{ filePath: string }>>;
  syncPluginCliPointers(projectPath: string | null): Promise<PluginActionResult<{ files: string[] }>>;
  savePluginBundle(
    draft: PluginBundleDraft,
    projectPath: string | null
  ): Promise<PluginActionResult<{ bundle: PluginBundle }>>;
  togglePluginBundle(
    id: string,
    enabled: boolean,
    projectPath: string | null
  ): Promise<PluginActionResult<{ bundle: PluginBundle }>>;
  deletePluginBundle(id: string, projectPath: string | null): Promise<PluginActionResult>;

  /* Playwright Testing: runtime, project sync, encrypted auth profiles, run & .webm video replay. */
  pwDetectRuntime(projectPath?: string): Promise<PwRuntimeStatus>;
  pwSyncProject(projectPath: string): Promise<PwProjectSyncResult>;
  pwListProfiles(projectPath: string): Promise<PwProfile[]>;
  pwSaveProfile(
    projectPath: string,
    profile: PwProfileInput
  ): Promise<{ ok: true; profile: PwProfile } | { ok: false; error: string }>;
  pwDeleteProfile(projectPath: string, profileId: string): Promise<{ ok: true } | { ok: false; error: string }>;
  pwGetLoginState(): Promise<PwLoginState>;
  pwStartLogin(
    projectPath: string,
    profileId: string
  ): Promise<{ ok: true; state: PwLoginState } | { ok: false; error: string }>;
  pwFinishLogin(): Promise<{ ok: true; updatedAt: number } | { ok: false; error: string }>;
  pwCancelLogin(): Promise<{ ok: true }>;
  pwClearSession(projectPath: string, profileId: string): Promise<{ ok: true } | { ok: false; error: string }>;
  pwRun(req: PwRunRequest): Promise<PwRunResult>;
  pwStop(): Promise<{ ok: boolean }>;
  pwAnswerPermission(id: string, allow: boolean): Promise<{ ok: boolean }>;
  pwReadVideo(runId: string, videoId: string): Promise<PwVideoReadResult>;
  pwReadShot(runId: string, shotId: string): Promise<PwShotReadResult>;
  pwOpenVideoExternal(runId: string, videoId: string): Promise<{ ok: boolean; error?: string }>;
  onPwEvent(callback: (event: PwEvent) => void): Unsubscribe;

  onCursorUpdate(callback: (data: CursorUpdate) => void): Unsubscribe;
  onLayoutFlip(callback: (flipped: boolean) => void): Unsubscribe;
  onPetVisibility(callback: (visible: boolean) => void): Unsubscribe;
  /* Settings: appearance, startup, sound and hotkeys (see shared/prefs.ts). setPrefs applies what it can and says why
     it could not apply the rest. */
  getPrefs(): Promise<Prefs>;
  setPrefs(patch: Partial<Prefs>): Promise<{ prefs: Prefs; error: string | null }>;
  onPrefsChanged(callback: (prefs: Prefs) => void): Unsubscribe;
  onTrayOpenChat(callback: () => void): Unsubscribe;
  onTrayToggleChat(callback: () => void): Unsubscribe;
  onTrayClearHistory(callback: () => void): Unsubscribe;
}
