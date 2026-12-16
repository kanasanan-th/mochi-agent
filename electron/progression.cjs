// Pure RPG & Progression engine for Mochi (Tensura-inspired).
// Persisted inside the existing SQLite settings table under key "progression".

const achievements = require('./achievements.cjs');

const RANKS = [
  { minLevel: 1, id: 'slime', name: 'Slime', titleTh: 'สไลม์เริ่มต้น' },
  { minLevel: 5, id: 'named', name: 'Named Slime', titleTh: 'สไลม์ผู้ได้รับนาม' },
  { minLevel: 10, id: 'tempest', name: 'Tempest Slime', titleTh: 'สไลม์แห่งเทมเพสต์' },
  { minLevel: 20, id: 'demon', name: 'Demon Slime', titleTh: 'สไลม์จอมมาร' },
  { minLevel: 35, id: 'sovereign', name: 'True Slime Sovereign', titleTh: 'ราชันย์สไลม์' }
];

const COSMETIC_UNLOCKS = {
  darkAura: 2,
  magicRing: 3,
  halo: 5,
  crown: 10,
  prism: 15
};

const SKILL_UNLOCKS = [
  { id: 'water_blade', name: 'Water Blade', minLevel: 1 },
  { id: 'slime_bullet', name: 'Slime Bullet', minLevel: 2 },
  { id: 'fireball', name: 'Fireball', minLevel: 3 },
  { id: 'steel_thread', name: 'Sticky Steel Thread', minLevel: 5 },
  { id: 'ice_shards', name: 'Ice Shards', minLevel: 7 },
  { id: 'megiddo', name: 'Megiddo', minLevel: 10 },
  { id: 'lightning', name: 'Lightning Strike', minLevel: 13 },
  { id: 'black_hole', name: 'Black Hole', minLevel: 16 },
  { id: 'black_flame', name: 'Black Flame', minLevel: 20 }
];

const HERB_COOLDOWN_MS = 30_000;
const DAILY_CHEST_BONUS = 80;

function xpForLevel(level) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  return Math.round(60 * Math.pow(lv, 1.35));
}

function rankForLevel(level) {
  let out = RANKS[0];
  for (const r of RANKS) {
    if (level >= r.minLevel) out = r;
  }
  return out;
}

function unlockedCosmetics(level) {
  return {
    darkAura: level >= COSMETIC_UNLOCKS.darkAura,
    magicRing: level >= COSMETIC_UNLOCKS.magicRing,
    halo: level >= COSMETIC_UNLOCKS.halo,
    crown: level >= COSMETIC_UNLOCKS.crown,
    prism: level >= COSMETIC_UNLOCKS.prism
  };
}

function unlockedSkills(level) {
  return SKILL_UNLOCKS.filter((s) => level >= s.minLevel).map((s) => s.id);
}

function todayKey(now = Date.now()) {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dayDiff(aKey, bKey) {
  if (!aKey || !bKey) return Infinity;
  const a = new Date(`${aKey}T00:00:00`);
  const b = new Date(`${bKey}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return Infinity;
  return Math.round((b - a) / 86_400_000);
}

function makeDailyQuests(dateStr) {
  // Deterministic 3 quests per day so reload never rerolls progress.
  return [
    { id: 'ask3', title: 'Ask 3 questions', target: 3, progress: 0, reward: 30, claimed: false },
    { id: 'edit1', title: 'Complete 1 Edit task', target: 1, progress: 0, reward: 40, claimed: false },
    { id: 'attach1', title: 'Feed files or use High Effort', target: 1, progress: 0, reward: 30, claimed: false }
  ].map((q) => ({ ...q, date: dateStr }));
}

function createDefaultState(now = Date.now()) {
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
      cosmetics: { darkAura: false, magicRing: true, halo: false, crown: false, prism: false }
    }
  };
}

const count = (v) => Math.max(0, Math.floor(Number(v) || 0));

// Keeps only known ids with sane counts, so a corrupt save cannot break the UI.
function cleanCounts(obj, allowed) {
  const out = {};
  for (const [k, v] of Object.entries(obj && typeof obj === 'object' ? obj : {})) {
    if (allowed.has(k) && count(v) > 0) out[k] = count(v);
  }
  return out;
}

function cleanAchievements(obj) {
  const known = new Set(achievements.ACHIEVEMENTS.map((a) => a.id));
  const out = {};
  for (const [k, v] of Object.entries(obj && typeof obj === 'object' ? obj : {})) {
    if (known.has(k)) out[k] = Math.max(1, Math.floor(Number(v) || 1));
  }
  return out;
}

function normalizeState(raw, now = Date.now()) {
  const def = createDefaultState(now);
  if (!raw || typeof raw !== 'object') return def;

  const level = Math.max(1, Math.floor(Number(raw.level) || 1));
  const xp = Math.max(0, Math.floor(Number(raw.xp) || 0));
  const totalXp = Math.max(xp, Math.floor(Number(raw.totalXp) || 0));
  const day = todayKey(now);

  let daily = def.daily;
  if (raw.daily && raw.daily.date === day && Array.isArray(raw.daily.quests) && raw.daily.quests.length === 3) {
    daily = {
      date: day,
      quests: raw.daily.quests.map((q, i) => ({
        ...def.daily.quests[i],
        progress: Math.max(0, Math.floor(Number(q.progress) || 0)),
        claimed: Boolean(q.claimed)
      })),
      chestClaimed: Boolean(raw.daily.chestClaimed)
    };
  }

  const prefs = {
    meadow: raw.prefs?.meadow !== false,
    battle: raw.prefs?.battle !== false,
    cosmetics: {
      darkAura: Boolean(raw.prefs?.cosmetics?.darkAura),
      magicRing: raw.prefs?.cosmetics?.magicRing !== false,
      halo: Boolean(raw.prefs?.cosmetics?.halo),
      crown: Boolean(raw.prefs?.cosmetics?.crown),
      prism: Boolean(raw.prefs?.cosmetics?.prism)
    }
  };

  return {
    level,
    xp,
    totalXp,
    streak: Math.max(0, Math.floor(Number(raw.streak) || 0)),
    lastActiveDay: typeof raw.lastActiveDay === 'string' ? raw.lastActiveDay : '',
    stats: {
      int: Math.max(1, Math.floor(Number(raw.stats?.int) || 1)),
      dex: Math.max(1, Math.floor(Number(raw.stats?.dex) || 1)),
      wis: Math.max(1, Math.floor(Number(raw.stats?.wis) || 1))
    },
    counters: {
      prompts: Math.max(0, Math.floor(Number(raw.counters?.prompts) || 0)),
      edits: Math.max(0, Math.floor(Number(raw.counters?.edits) || 0)),
      filesChanged: Math.max(0, Math.floor(Number(raw.counters?.filesChanged) || 0)),
      herbs: Math.max(0, Math.floor(Number(raw.counters?.herbs) || 0)),
      battlesWon: Math.max(0, Math.floor(Number(raw.counters?.battlesWon) || 0)),
      comebacks: count(raw.counters?.comebacks),
      dailyChests: count(raw.counters?.dailyChests),
      practices: count(raw.counters?.practices),
      insights: count(raw.counters?.insights),
      lateNight: count(raw.counters?.lateNight),
      earlyBird: count(raw.counters?.earlyBird)
    },
    maxStreak: Math.max(count(raw.maxStreak), Math.max(0, Math.floor(Number(raw.streak) || 0))),
    achievements: cleanAchievements(raw.achievements),
    bestiary: {
      monsters: cleanCounts(raw.bestiary?.monsters, achievements.EVENT_IDS.monster),
      skills: cleanCounts(raw.bestiary?.skills, achievements.EVENT_IDS.skill),
      foods: cleanCounts(raw.bestiary?.foods, achievements.EVENT_IDS.food)
    },
    lastFailed: Boolean(raw.lastFailed),
    lastHerbAt: Math.max(0, Math.floor(Number(raw.lastHerbAt) || 0)),
    daily,
    prefs
  };
}

function streakMultiplier(streak) {
  if (streak >= 7) return 1.5;
  if (streak >= 5) return 1.3;
  if (streak >= 3) return 1.2;
  if (streak >= 2) return 1.1;
  return 1.0;
}

function applyXp(state, amount) {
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

function touchStreak(state, now = Date.now()) {
  const day = todayKey(now);
  if (state.lastActiveDay === day) return;
  const diff = dayDiff(state.lastActiveDay, day);
  state.streak = diff === 1 ? state.streak + 1 : 1;
  state.maxStreak = Math.max(state.maxStreak || 0, state.streak);
  state.lastActiveDay = day;
}

function snapshotForUI(raw, now = Date.now()) {
  const state = normalizeState(raw, now);
  const rank = rankForLevel(state.level);
  const unlocked = unlockedCosmetics(state.level);
  const activeCosmetics = {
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
    unlockedSkills: unlockedSkills(state.level),
    achievementList: achievements.listForUI(state),
    achievementCategories: achievements.CATEGORIES,
    achievementsUnlocked: Object.keys(state.achievements).length,
    achievementsTotal: achievements.ACHIEVEMENTS.length
  };
}

// Awards every achievement the state has earned (and the XP that goes with them,
// which can itself reach new levels and so new achievements).
function settleAchievements(state, now = Date.now()) {
  const out = { unlocked: [], xpGain: 0, leveledUp: false, evolved: false, rank: null };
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
  raw,
  {
    mode = 'ask',
    effort = 'medium',
    filesChanged = 0,
    attachmentsCount = 0,
    usedTools = false,
    success = true,
    now = Date.now()
  } = {}
) {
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
    state.counters.filesChanged += changed;
    state.stats.dex += 1 + Math.min(3, changed);
  } else {
    state.stats.int += 1;
  }
  if (effort === 'high' || usedTools || attached > 0) {
    state.stats.wis += effort === 'high' ? 2 : 1;
  }

  // Daily Quests
  const completedQuests = [];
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

function recordHerbGather(raw, now = Date.now()) {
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

// Things the app saw happen that are not a finished task: a monster beaten, a
// skill cast, a treat eaten, a practice session, a suggestion followed.
// Settles achievements once at the end. An empty list just settles (used at start-up).
function recordEvents(raw, events = [], now = Date.now()) {
  const state = normalizeState(raw, now);
  const bump = (obj, key, n = 1) => {
    obj[key] = (obj[key] || 0) + n;
  };
  for (const e of (Array.isArray(events) ? events : []).slice(0, 200)) {
    if (!e || typeof e !== 'object') continue;
    const n = Math.min(50, Math.max(1, Math.floor(Number(e.count) || 1)));
    if (e.type === 'monster' && achievements.EVENT_IDS.monster.has(e.id)) bump(state.bestiary.monsters, e.id, n);
    else if (e.type === 'skill' && achievements.EVENT_IDS.skill.has(e.id)) bump(state.bestiary.skills, e.id, n);
    else if (e.type === 'food' && achievements.EVENT_IDS.food.has(e.kind)) bump(state.bestiary.foods, e.kind, n);
    else if (e.type === 'practice') bump(state.counters, 'practices', n);
    else if (e.type === 'insight') bump(state.counters, 'insights', n);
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

function updatePrefs(raw, patch = {}, now = Date.now()) {
  const state = normalizeState(raw, now);
  if (typeof patch.meadow === 'boolean') state.prefs.meadow = patch.meadow;
  if (typeof patch.battle === 'boolean') state.prefs.battle = patch.battle;
  if (patch.cosmetics && typeof patch.cosmetics === 'object') {
    const unlocked = unlockedCosmetics(state.level);
    for (const key of Object.keys(COSMETIC_UNLOCKS)) {
      if (typeof patch.cosmetics[key] === 'boolean' && unlocked[key]) {
        state.prefs.cosmetics[key] = patch.cosmetics[key];
      }
    }
  }
  return { state, ui: snapshotForUI(state, now) };
}

module.exports = {
  RANKS,
  COSMETIC_UNLOCKS,
  SKILL_UNLOCKS,
  HERB_COOLDOWN_MS,
  DAILY_CHEST_BONUS,
  xpForLevel,
  rankForLevel,
  unlockedCosmetics,
  unlockedSkills,
  normalizeState,
  snapshotForUI,
  recordTaskResult,
  recordEvents,
  settleAchievements,
  recordHerbGather,
  updatePrefs
};
