export type InsightCategory = 'work' | 'health' | 'quest' | 'mood' | 'tip' | 'clipboard';
export type CompanionLevel = 'quiet' | 'normal' | 'chatty';
export type InsightActionType = 'command' | 'tab' | 'prompt';
export type InsightMood = 'idle' | 'confused' | 'excited' | 'happy';

export interface LevelConfig {
  gapMin: number;
  perHour: number;
  minPriority: number;
}

export type CompanionPrefs = {
  enabled: boolean;
  level: CompanionLevel;
  clipboard: boolean;
  meetingWatch: boolean;
  categories: Record<InsightCategory, boolean>;
};

export type CompanionMemory = {
  lastAt: number;
  shown: Record<string, number>;
  hours: number[];
  muted: Record<string, boolean>;
  tipIndex: number;
};

export interface InsightAction {
  label: string;
  type: InsightActionType;
  value: string;
}

export interface Insight {
  id: string;
  key: string;
  category: InsightCategory;
  priority: number;
  cooldownMin: number;
  mood: InsightMood;
  text: string;
  actions: InsightAction[];
}

/** What a rule provides; defaults fill the rest. */
export interface InsightDraft {
  id: string;
  key?: string;
  category: InsightCategory;
  priority: number;
  cooldownMin?: number;
  mood?: InsightMood;
  text: string;
  actions?: InsightAction[];
}

export interface ClipboardInfo {
  kind: 'error' | 'code' | null;
  snippet?: string;
  hash?: string;
}

export interface GitFacts {
  isRepo: boolean;
  branch?: string;
  behind?: number;
  ahead?: number;
  changed?: number;
  lastCommitAgeMin?: number;
}

export interface JobFact {
  id: string | number;
  title: string;
  failed: boolean;
  finishedAgoMin: number;
}

export interface QuestFact {
  id: string;
  title: string;
  claimed?: boolean;
  progress: number;
  target: number;
  reward: number;
}

export interface ProgressionFacts {
  daily?: { quests?: QuestFact[] };
  streak: number;
  lastActiveDay?: string;
  xp: number;
  xpNeeded: number;
}

export interface CompanionContext {
  now?: number;
  hour?: number;
  today?: string;
  busy?: boolean;
  activeMin?: number;
  awayMin?: number;
  finishedWhileAway?: number;
  lastJob?: JobFact | null;
  git?: GitFacts;
  progression?: ProgressionFacts;
  clipboard?: ClipboardInfo | null;
  tipIndex?: number;
  random?: () => number;
}

/** A finished or running job as the app reports it. */
export interface CompanionJob {
  id: string | number;
  title: string;
  status: string;
  endedAt?: number;
}

export interface CompanionState {
  jobs?: CompanionJob[];
  busy?: boolean;
  cursorStillSec?: number;
  progression?: ProgressionFacts;
}

export interface CompanionSnapshot {
  git?: GitFacts;
  clipboardText?: string;
  inMeeting?: boolean;
}

export interface CompanionDeps {
  getState: () => CompanionState;
  snapshot?: () => Promise<CompanionSnapshot | undefined> | CompanionSnapshot | undefined;
  show: (insight: Insight) => void;
  save?: (data: { prefs: CompanionPrefs; memory: CompanionMemory }) => void;
  now?: () => number;
  prefs?: unknown;
  memory?: Partial<CompanionMemory>;
}

export interface CompanionPrefsPatch extends Partial<Omit<CompanionPrefs, 'categories'>> {
  categories?: Partial<Record<InsightCategory, boolean>>;
}

export interface Companion {
  readonly prefs: CompanionPrefs;
  readonly memory: CompanionMemory;
  tick: (opts?: { force?: boolean }) => Promise<Insight | null>;
  start: (everyMs?: number, firstMs?: number) => void;
  stop: () => void;
  setPrefs: (patch?: CompanionPrefsPatch) => CompanionPrefs;
  mute: (id: string) => void;
  unmuteAll: () => void;
  preview: () => Promise<Insight | null>;
}
