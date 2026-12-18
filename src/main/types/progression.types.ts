export interface Rank {
  minLevel: number;
  id: string;
  name: string;
  titleTh: string;
}

export interface SkillUnlock {
  id: string;
  name: string;
  minLevel: number;
}

export type CosmeticKey = 'darkAura' | 'magicRing' | 'halo' | 'crown' | 'prism';
export type CosmeticFlags = Record<CosmeticKey, boolean>;
export type SkinKey = 'aqua' | 'forest' | 'ember' | 'sakura' | 'void';
export type SkinFlags = Record<SkinKey, boolean>;

export interface Stats {
  int: number;
  dex: number;
  wis: number;
}

export interface Counters {
  prompts: number;
  edits: number;
  /* Edit-mode tasks that really changed at least one file (what the editing achievements count). */
  fileEdits: number;
  filesChanged: number;
  herbs: number;
  battlesWon: number;
  comebacks: number;
  dailyChests: number;
  practices: number;
  insights: number;
  lateNight: number;
  earlyBird: number;
}

export type CountMap = Record<string, number>;

export interface Bestiary {
  monsters: CountMap;
  skills: CountMap;
  foods: CountMap;
}

export interface Quest {
  id: string;
  title: string;
  target: number;
  progress: number;
  reward: number;
  claimed: boolean;
  date: string;
}

export interface DailyState {
  date: string;
  quests: Quest[];
  chestClaimed: boolean;
}

export interface Prefs {
  meadow: boolean;
  battle: boolean;
  cosmetics: CosmeticFlags;
  skin: SkinKey;
}

export interface ProgressState {
  level: number;
  xp: number;
  totalXp: number;
  streak: number;
  lastActiveDay: string;
  stats: Stats;
  maxStreak: number;
  counters: Counters;
  /** achievement id -> unlock timestamp */
  achievements: Record<string, number>;
  bestiary: Bestiary;
  lastFailed: boolean;
  lastHerbAt: number;
  daily: DailyState;
  prefs: Prefs;
}

export interface XpResult {
  prevLevel: number;
  newLevel: number;
  leveledUp: boolean;
  evolved: boolean;
  rank: Rank;
}

export type AchievementCategoryId = 'journey' | 'battle' | 'skill' | 'growth' | 'daily' | 'life';

export interface AchievementCategory {
  id: AchievementCategoryId;
  name: string;
}

export interface AchievementDef {
  id: string;
  category: AchievementCategoryId;
  name: string;
  desc: string;
  metric: (state: ProgressState) => number;
  target: number;
  reward: number;
  secret: boolean;
}

export interface AchievementProgress {
  value: number;
  target: number;
  done: boolean;
}

export interface AchievementUI {
  id: string;
  category: AchievementCategoryId;
  name: string;
  desc: string;
  reward: number;
  value: number;
  target: number;
  unlockedAt: number;
  secret: boolean;
}

export interface UnlockedAchievement {
  id: string;
  name: string;
  desc: string;
  category: AchievementCategoryId;
  reward: number;
}

export interface MonsterDef {
  id: string;
  name: string;
}

export interface EventIds {
  monster: Set<string>;
  skill: Set<string>;
  food: Set<string>;
}

/** Things the app saw happen that are not a finished task. */
export interface AchievementEvent {
  type?: string;
  id?: string;
  kind?: string;
  count?: number;
}

export interface SettleResult {
  unlocked: UnlockedAchievement[];
  xpGain: number;
  leveledUp: boolean;
  evolved: boolean;
  rank: Rank | null;
}

export interface ProgressUI extends ProgressState {
  xpNeeded: number;
  rank: Rank;
  streakMultiplier: number;
  unlockedCosmetics: CosmeticFlags;
  activeCosmetics: CosmeticFlags;
  unlockedSkins: SkinFlags;
  activeSkin: SkinKey;
  unlockedSkills: string[];
  achievementList: AchievementUI[];
  achievementCategories: AchievementCategory[];
  achievementsUnlocked: number;
  achievementsTotal: number;
}

export interface CompletedQuest {
  id: string;
  title: string;
  reward: number;
}

export interface TaskResultInput {
  mode?: string;
  effort?: string;
  filesChanged?: number;
  attachmentsCount?: number;
  usedTools?: boolean;
  success?: boolean;
  now?: number;
}

export interface TaskResult extends Partial<XpResult> {
  state: ProgressState;
  ui: ProgressUI;
  xpGain: number;
  leveledUp: boolean;
  evolved: boolean;
  completedQuests: CompletedQuest[];
  chestBonus: boolean;
  revenge: boolean;
  achievements?: UnlockedAchievement[];
  achievementXp?: number;
  rank?: Rank;
}

export interface HerbResult extends Partial<XpResult> {
  state: ProgressState;
  ui: ProgressUI;
  xpGain: number;
  leveledUp: boolean;
  evolved: boolean;
  cooledDown: boolean;
  achievements?: UnlockedAchievement[];
  achievementXp?: number;
  rank?: Rank;
}

export interface EventsResult {
  state: ProgressState;
  ui: ProgressUI;
  xpGain: number;
  leveledUp: boolean;
  evolved: boolean;
  rank: Rank;
  achievements: UnlockedAchievement[];
  achievementXp: number;
}

export interface PrefsPatch {
  meadow?: boolean;
  battle?: boolean;
  cosmetics?: Partial<CosmeticFlags>;
  skin?: SkinKey;
}
