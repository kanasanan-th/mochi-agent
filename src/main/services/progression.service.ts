/* Pure RPG & Progression engine for Mochi (Tensura-inspired).
   Persisted inside the existing SQLite settings table under key "progression". */

import * as achievements from './achievements.service';
import {
  RANKS,
  COSMETIC_UNLOCKS,
  COSMETIC_KEYS,
  SKIN_UNLOCKS,
  SKIN_KEYS,
  SKILL_UNLOCKS,
  HERB_COOLDOWN_MS,
  DAILY_CHEST_BONUS
} from './progression/progression.data';
import type {
  CosmeticFlags,
  CountMap,
  CompletedQuest,
  DailyState,
  EventsResult,
  HerbResult,
  Prefs,
  PrefsPatch,
  ProgressState,
  ProgressUI,
  Quest,
  Rank,
  SettleResult,
  SkinFlags,
  SkinKey,
  TaskResult,
  TaskResultInput,
  XpResult
} from '../types/progression.types';

type UnknownRecord = Record<string, unknown>;

const asRecord = (v: unknown): UnknownRecord => (v && typeof v === 'object' ? (v as UnknownRecord) : {});

function xpForLevel(level: unknown): number {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  return Math.round(60 * Math.pow(lv, 1.35));
}

function rankForLevel(level: number): Rank {
  let out = RANKS[0];
  for (const r of RANKS) {
    if (level >= r.minLevel) out = r;
  }
  return out;
}

function unlockedCosmetics(level: number): CosmeticFlags {
  return {
    darkAura: level >= COSMETIC_UNLOCKS.darkAura,
    magicRing: level >= COSMETIC_UNLOCKS.magicRing,
    halo: level >= COSMETIC_UNLOCKS.halo,
    crown: level >= COSMETIC_UNLOCKS.crown,
    prism: level >= COSMETIC_UNLOCKS.prism
  };
}

function unlockedSkins(level: number): SkinFlags {
  return {
    aqua: level >= SKIN_UNLOCKS.aqua,
    forest: level >= SKIN_UNLOCKS.forest,
    ember: level >= SKIN_UNLOCKS.ember,
    sakura: level >= SKIN_UNLOCKS.sakura,
    void: level >= SKIN_UNLOCKS.void
  };
}

function isSkinKey(v: unknown): v is SkinKey {
  return typeof v === 'string' && (SKIN_KEYS as readonly string[]).includes(v);
}

function unlockedSkills(level: number): string[] {
  return SKILL_UNLOCKS.filter((s) => level >= s.minLevel).map((s) => s.id);
}

function todayKey(now = Date.now()): string {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dayDiff(aKey: string, bKey: string): number {
  if (!aKey || !bKey) return Infinity;
  const a = new Date(`${aKey}T00:00:00`);
  const b = new Date(`${bKey}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return Infinity;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

function makeDailyQuests(dateStr: string): Quest[] {
  // Deterministic 3 quests per day so reload never rerolls progress.
  const quests: Omit<Quest, 'date'>[] = [
    { id: 'ask3', title: 'Ask 3 questions', target: 3, progress: 0, reward: 30, claimed: false },
    { id: 'edit1', title: 'Complete 1 Edit task', target: 1, progress: 0, reward: 40, claimed: false },
    { id: 'attach1', title: 'Feed files or use High Effort', target: 1, progress: 0, reward: 30, claimed: false }
  ];
  return quests.map((q) => ({ ...q, date: dateStr }));
}

function createDefaultState(now = Date.now()): ProgressState {
  const day = todayKey(now);
  return {
    level: 1,
    xp: 0,
    totalXp: 0,
    streak: 0,
    lastActiveDay: '',
    stats: { int: 1, dex: 1, wis: 1 },
    maxStreak: 0,
    counters: {
      prompts: 0,
      edits: 0,
      fileEdits: 0,
      filesChanged: 0,
      herbs: 0,
      battlesWon: 0,
      comebacks: 0,
      dailyChests: 0,
      practices: 0,
      insights: 0,
      lateNight: 0,
      earlyBird: 0
    },
    achievements: {},
    bestiary: achievements.emptyBestiary(),
    lastFailed: false,
    lastHerbAt: 0,
    daily: {
      date: day,
      quests: makeDailyQuests(day),
      chestClaimed: false
    },
    prefs: {
      meadow: true,
      battle: true,
      cosmetics: { darkAura: false, magicRing: true, halo: false, crown: false, prism: false },
      skin: 'aqua'
    }
  };
}

const count = (v: unknown): number => Math.max(0, Math.floor(Number(v) || 0));

// Keeps only known ids with sane counts, so a corrupt save cannot break the UI.
function cleanCounts(obj: unknown, allowed: ReadonlySet<string>): CountMap {
  const out: CountMap = {};
  for (const [k, v] of Object.entries(asRecord(obj))) {
    if (allowed.has(k) && count(v) > 0) out[k] = count(v);
  }
  return out;
}

function cleanAchievements(obj: unknown): Record<string, number> {
  const known = new Set(achievements.ACHIEVEMENTS.map((a) => a.id));
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(asRecord(obj))) {
    if (known.has(k)) out[k] = Math.max(1, Math.floor(Number(v) || 1));
  }
  return out;
}

function normalizeState(raw: unknown, now = Date.now()): ProgressState {
  const def = createDefaultState(now);
  if (!raw || typeof raw !== 'object') return def;
  const src = asRecord(raw);
  const srcDaily = asRecord(src.daily);
  const srcPrefs = asRecord(src.prefs);
  const srcCosmetics = asRecord(srcPrefs.cosmetics);
  const srcStats = asRecord(src.stats);
  const srcCounters = asRecord(src.counters);
  const srcBestiary = asRecord(src.bestiary);

  const level = Math.max(1, Math.floor(Number(src.level) || 1));
  const xp = Math.max(0, Math.floor(Number(src.xp) || 0));
  const totalXp = Math.max(xp, Math.floor(Number(src.totalXp) || 0));
  const day = todayKey(now);

  let daily: DailyState = def.daily;
  if (srcDaily.date === day && Array.isArray(srcDaily.quests) && srcDaily.quests.length === 3) {
    daily = {
      date: day,
      quests: srcDaily.quests.map((q: unknown, i: number) => ({
        ...def.daily.quests[i],
        progress: count(asRecord(q).progress),
        claimed: Boolean(asRecord(q).claimed)
      })),
      chestClaimed: Boolean(srcDaily.chestClaimed)
    };
  }

  const prefs: Prefs = {
    meadow: srcPrefs.meadow !== false,
    battle: srcPrefs.battle !== false,
    cosmetics: {
      darkAura: Boolean(srcCosmetics.darkAura),
      magicRing: srcCosmetics.magicRing !== false,
      halo: Boolean(srcCosmetics.halo),
      crown: Boolean(srcCosmetics.crown),
      prism: Boolean(srcCosmetics.prism)
    },
    skin: isSkinKey(srcPrefs.skin) ? srcPrefs.skin : 'aqua'
  };

  return {
    level,
    xp,
    totalXp,
    streak: Math.max(0, Math.floor(Number(src.streak) || 0)),
    lastActiveDay: typeof src.lastActiveDay === 'string' ? src.lastActiveDay : '',
    stats: {
      int: Math.max(1, Math.floor(Number(srcStats.int) || 1)),
      dex: Math.max(1, Math.floor(Number(srcStats.dex) || 1)),
      wis: Math.max(1, Math.floor(Number(srcStats.wis) || 1))
    },
    counters: {
      prompts: Math.max(0, Math.floor(Number(srcCounters.prompts) || 0)),
      edits: Math.max(0, Math.floor(Number(srcCounters.edits) || 0)),
      fileEdits: Math.max(0, Math.floor(Number(srcCounters.fileEdits) || 0)),
      filesChanged: Math.max(0, Math.floor(Number(srcCounters.filesChanged) || 0)),
      herbs: Math.max(0, Math.floor(Number(srcCounters.herbs) || 0)),
      battlesWon: Math.max(0, Math.floor(Number(srcCounters.battlesWon) || 0)),
      comebacks: count(srcCounters.comebacks),
      dailyChests: count(srcCounters.dailyChests),
      practices: count(srcCounters.practices),
      insights: count(srcCounters.insights),
      lateNight: count(srcCounters.lateNight),
      earlyBird: count(srcCounters.earlyBird)
    },
    maxStreak: Math.max(count(src.maxStreak), Math.max(0, Math.floor(Number(src.streak) || 0))),
    achievements: cleanAchievements(src.achievements),
    bestiary: {
      monsters: cleanCounts(srcBestiary.monsters, achievements.EVENT_IDS.monster),
      skills: cleanCounts(srcBestiary.skills, achievements.EVENT_IDS.skill),
      foods: cleanCounts(srcBestiary.foods, achievements.EVENT_IDS.food)
    },
    lastFailed: Boolean(src.lastFailed),
    lastHerbAt: Math.max(0, Math.floor(Number(src.lastHerbAt) || 0)),
    daily,
    prefs
  };
}

function streakMultiplier(streak: number): number {
  if (streak >= 7) return 1.5;
  if (streak >= 5) return 1.3;
  if (streak >= 3) return 1.2;
  if (streak >= 2) return 1.1;
  return 1.0;
}

function applyXp(state: ProgressState, amount: number): XpResult {
  const prevLevel = state.level;
  const prevRank = rankForLevel(prevLevel);
  const gain = Math.max(0, Math.round(amount));
  state.xp += gain;
  state.totalXp += gain;

  while (state.xp >= xpForLevel(state.level)) {
    state.xp -= xpForLevel(state.level);
    state.level += 1;
  }

  const nextRank = rankForLevel(state.level);
  const leveledUp = state.level > prevLevel;
  const evolved = nextRank.id !== prevRank.id;
  return { prevLevel, newLevel: state.level, leveledUp, evolved, rank: nextRank };
}

function touchStreak(state: ProgressState, now = Date.now()): void {
  const day = todayKey(now);
  if (state.lastActiveDay === day) return;
  const diff = dayDiff(state.lastActiveDay, day);
  state.streak = diff === 1 ? state.streak + 1 : 1;
  state.maxStreak = Math.max(state.maxStreak || 0, state.streak);
  state.lastActiveDay = day;
}

function snapshotForUI(raw: unknown, now = Date.now()): ProgressUI {
  const state = normalizeState(raw, now);
  const rank = rankForLevel(state.level);
  const unlocked = unlockedCosmetics(state.level);
  const skinsUnlocked = unlockedSkins(state.level);
  const activeSkin: SkinKey = skinsUnlocked[state.prefs.skin] ? state.prefs.skin : 'aqua';
  const activeCosmetics: CosmeticFlags = {
    darkAura: unlocked.darkAura && state.prefs.cosmetics.darkAura,
    magicRing: unlocked.magicRing && state.prefs.cosmetics.magicRing,
    halo: unlocked.halo && state.prefs.cosmetics.halo,
    crown: unlocked.crown && state.prefs.cosmetics.crown,
    prism: unlocked.prism && state.prefs.cosmetics.prism
  };
  return {
    ...state,
    xpNeeded: xpForLevel(state.level),
    rank,
    streakMultiplier: streakMultiplier(state.streak),
    unlockedCosmetics: unlocked,
    activeCosmetics,
    unlockedSkins: skinsUnlocked,
    activeSkin,
    unlockedSkills: unlockedSkills(state.level),
    achievementList: achievements.listForUI(state),
    achievementCategories: achievements.CATEGORIES,
    achievementsUnlocked: Object.keys(state.achievements).length,
    achievementsTotal: achievements.ACHIEVEMENTS.length
  };
}

/* Awards every achievement the state has earned (and the XP that goes with them,
   which can itself reach new levels and so new achievements). */
function settleAchievements(state: ProgressState, now = Date.now()): SettleResult {
  const out: SettleResult = { unlocked: [], xpGain: 0, leveledUp: false, evolved: false, rank: null };
  for (let pass = 0; pass < 6; pass++) {
    const fresh = achievements.newlyEarned(state);
    if (!fresh.length) break;
    let reward = 0;
    for (const d of fresh) {
      state.achievements[d.id] = now;
      out.unlocked.push({ id: d.id, name: d.name, desc: d.desc, category: d.category, reward: d.reward });
      reward += d.reward;
    }
    const res = applyXp(state, reward);
    out.xpGain += reward;
    out.leveledUp = out.leveledUp || res.leveledUp;
    out.evolved = out.evolved || res.evolved;
    out.rank = res.rank;
  }
  return out;
}

function recordTaskResult(
  raw: unknown,
  {
    mode = 'ask',
    effort = 'medium',
    filesChanged = 0,
    attachmentsCount = 0,
    usedTools = false,
    success = true,
    now = Date.now()
  }: TaskResultInput = {}
): TaskResult {
  const state = normalizeState(raw, now);
  if (!success) {
    state.lastFailed = true;
    return {
      state,
      ui: snapshotForUI(state, now),
      xpGain: 0,
      leveledUp: false,
      evolved: false,
      completedQuests: [],
      chestBonus: false,
      revenge: false
    };
  }

  touchStreak(state, now);
  const isEdit = mode === 'edit';
  const changed = Math.max(0, Math.floor(Number(filesChanged) || 0));
  const attached = Math.max(0, Math.floor(Number(attachmentsCount) || 0));

  let baseXp = isEdit && changed > 0 ? 25 + Math.min(25, changed * 5) : 10;
  if (effort === 'medium') baseXp += 5;
  else if (effort === 'high') baseXp += 10;
  if (attached > 0) baseXp += 5;

  const revenge = state.lastFailed;
  if (revenge) {
    baseXp += 15;
    state.counters.comebacks += 1;
  }
  state.lastFailed = false;
  const hour = new Date(now).getHours();
  if (hour >= 1 && hour < 5) state.counters.lateNight += 1;
  else if (hour >= 5 && hour < 8) state.counters.earlyBird += 1;

  const mult = streakMultiplier(state.streak);
  let totalGain = Math.round(baseXp * mult);

  // RPG stats
  state.counters.prompts += 1;
  state.counters.battlesWon += 1;
  if (isEdit) {
    state.counters.edits += 1;
    if (changed > 0) state.counters.fileEdits += 1;
    state.counters.filesChanged += changed;
    state.stats.dex += 1 + Math.min(3, changed);
  } else {
    state.stats.int += 1;
  }
  if (effort === 'high' || usedTools || attached > 0) {
    state.stats.wis += effort === 'high' ? 2 : 1;
  }

  // Daily Quests
  const completedQuests: CompletedQuest[] = [];
  for (const q of state.daily.quests) {
    if (q.claimed) continue;
    if (q.id === 'ask3' && !isEdit) q.progress = Math.min(q.target, q.progress + 1);
    if (q.id === 'edit1' && isEdit) q.progress = Math.min(q.target, q.progress + 1);
    if (q.id === 'attach1' && (attached > 0 || effort === 'high')) q.progress = Math.min(q.target, q.progress + 1);
    if (q.progress >= q.target) {
      q.claimed = true;
      totalGain += q.reward;
      completedQuests.push({ id: q.id, title: q.title, reward: q.reward });
    }
  }

  let chestBonus = false;
  if (!state.daily.chestClaimed && state.daily.quests.every((q) => q.claimed)) {
    state.daily.chestClaimed = true;
    totalGain += DAILY_CHEST_BONUS;
    chestBonus = true;
    state.counters.dailyChests += 1;
  }

  const lvRes = applyXp(state, totalGain);
  const ach = settleAchievements(state, now);
  return {
    state,
    ui: snapshotForUI(state, now),
    xpGain: totalGain,
    ...lvRes,
    leveledUp: lvRes.leveledUp || ach.leveledUp,
    evolved: lvRes.evolved || ach.evolved,
    rank: ach.rank || lvRes.rank,
    completedQuests,
    chestBonus,
    revenge,
    achievements: ach.unlocked,
    achievementXp: ach.xpGain
  };
}

function recordHerbGather(raw: unknown, now = Date.now()): HerbResult {
  const state = normalizeState(raw, now);
  if (now - state.lastHerbAt < HERB_COOLDOWN_MS) {
    return { state, ui: snapshotForUI(state, now), xpGain: 0, leveledUp: false, evolved: false, cooledDown: true };
  }
  state.lastHerbAt = now;
  state.counters.herbs += 1;
  const lvRes = applyXp(state, 2);
  const ach = settleAchievements(state, now);
  return {
    state,
    ui: snapshotForUI(state, now),
    xpGain: 2,
    ...lvRes,
    leveledUp: lvRes.leveledUp || ach.leveledUp,
    evolved: lvRes.evolved || ach.evolved,
    rank: ach.rank || lvRes.rank,
    achievements: ach.unlocked,
    achievementXp: ach.xpGain,
    cooledDown: false
  };
}

/* Things the app saw happen that are not a finished task: a monster beaten, a
   skill cast, a treat eaten, a practice session, a suggestion followed.
   Settles achievements once at the end. An empty list just settles (used at start-up). */
function recordEvents(raw: unknown, events: unknown = [], now = Date.now()): EventsResult {
  const state = normalizeState(raw, now);
  const bump = (obj: CountMap, key: string, n: number): void => {
    obj[key] = (obj[key] || 0) + n;
  };
  const list: unknown[] = Array.isArray(events) ? events : [];
  for (const item of list.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const e = asRecord(item);
    const n = Math.min(50, Math.max(1, Math.floor(Number(e.count) || 1)));
    if (e.type === 'monster' && typeof e.id === 'string' && achievements.EVENT_IDS.monster.has(e.id)) {
      bump(state.bestiary.monsters, e.id, n);
    } else if (e.type === 'skill' && typeof e.id === 'string' && achievements.EVENT_IDS.skill.has(e.id)) {
      bump(state.bestiary.skills, e.id, n);
    } else if (e.type === 'food' && typeof e.kind === 'string' && achievements.EVENT_IDS.food.has(e.kind)) {
      bump(state.bestiary.foods, e.kind, n);
    } else if (e.type === 'practice') state.counters.practices += n;
    else if (e.type === 'insight') state.counters.insights += n;
  }
  const ach = settleAchievements(state, now);
  return {
    state,
    ui: snapshotForUI(state, now),
    xpGain: ach.xpGain,
    leveledUp: ach.leveledUp,
    evolved: ach.evolved,
    rank: ach.rank || rankForLevel(state.level),
    achievements: ach.unlocked,
    achievementXp: ach.xpGain
  };
}

function recordProductivityXp(raw: unknown, amount: unknown, now = Date.now()): EventsResult {
  const state = normalizeState(raw, now);
  const gain =
    typeof amount === 'number' && Number.isFinite(amount) ? Math.min(50, Math.max(0, Math.round(amount))) : 0;
  const lvRes = gain > 0 ? applyXp(state, gain) : { leveledUp: false, evolved: false, rank: rankForLevel(state.level) };
  const ach = settleAchievements(state, now);
  return {
    state,
    ui: snapshotForUI(state, now),
    xpGain: gain + ach.xpGain,
    leveledUp: lvRes.leveledUp || ach.leveledUp,
    evolved: lvRes.evolved || ach.evolved,
    rank: ach.rank || lvRes.rank || rankForLevel(state.level),
    achievements: ach.unlocked,
    achievementXp: ach.xpGain
  };
}

function updatePrefs(raw: unknown, patch: PrefsPatch = {}, now = Date.now()): { state: ProgressState; ui: ProgressUI } {
  const state = normalizeState(raw, now);
  if (typeof patch.meadow === 'boolean') state.prefs.meadow = patch.meadow;
  if (typeof patch.battle === 'boolean') state.prefs.battle = patch.battle;
  if (patch.cosmetics && typeof patch.cosmetics === 'object') {
    const unlocked = unlockedCosmetics(state.level);
    for (const key of COSMETIC_KEYS) {
      const value = patch.cosmetics[key];
      if (typeof value === 'boolean' && unlocked[key]) {
        state.prefs.cosmetics[key] = value;
      }
    }
  }
  if (isSkinKey(patch.skin) && unlockedSkins(state.level)[patch.skin]) {
    state.prefs.skin = patch.skin;
  }
  return { state, ui: snapshotForUI(state, now) };
}

export {
  RANKS,
  COSMETIC_UNLOCKS,
  SKIN_UNLOCKS,
  SKILL_UNLOCKS,
  HERB_COOLDOWN_MS,
  DAILY_CHEST_BONUS,
  xpForLevel,
  rankForLevel,
  unlockedCosmetics,
  unlockedSkins,
  unlockedSkills,
  normalizeState,
  snapshotForUI,
  recordTaskResult,
  recordEvents,
  recordProductivityXp,
  settleAchievements,
  recordHerbGather,
  updatePrefs
};
