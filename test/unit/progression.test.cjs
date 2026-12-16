const test = require('node:test');
const assert = require('node:assert/strict');
const prog = require('../../src/main/services/progression.service.ts');

test('[happy] xpForLevel scales smoothly and ranks evolve at thresholds', () => {
  assert.equal(prog.xpForLevel(1), 60);
  assert.ok(prog.xpForLevel(5) > prog.xpForLevel(1));
  assert.equal(prog.rankForLevel(1).id, 'slime');
  assert.equal(prog.rankForLevel(5).id, 'named');
  assert.equal(prog.rankForLevel(10).id, 'tempest');
  assert.equal(prog.rankForLevel(20).id, 'demon');
  assert.equal(prog.rankForLevel(35).id, 'sovereign');
});

test('[happy] Ask and Edit tasks award XP, grow RPG stats, and complete daily quests', () => {
  const t0 = new Date('2026-12-16T10:00:00').getTime();
  let state = prog.normalizeState(null, t0);

  const r1 = prog.recordTaskResult(state, { mode: 'ask', effort: 'low', now: t0 });
  assert.equal(r1.xpGain, 10);
  assert.equal(r1.state.stats.int, 2);
  assert.equal(r1.state.streak, 1);
  state = r1.state;

  // Edit with 2 changed files + high effort completes edit1 & attach1 quests!
  const r2 = prog.recordTaskResult(state, { mode: 'edit', effort: 'high', filesChanged: 2, now: t0 + 1000 });
  // Base: 25 + 10 (files) + 10 (high) = 45 + quest edit1 (40) + quest attach1 (30) = 115 XP -> levels up!
  assert.equal(r2.xpGain, 115);
  assert.equal(r2.leveledUp, true);
  assert.equal(r2.completedQuests.length, 2);
  assert.ok(r2.state.stats.dex >= 4);
  assert.ok(r2.state.stats.wis >= 3);
});

test('[error] Failed task sets lastFailed and next success grants Revenge Clear bonus', () => {
  const t0 = new Date('2026-12-16T10:00:00').getTime();
  const state = prog.normalizeState(null, t0);
  const fail = prog.recordTaskResult(state, { mode: 'ask', effort: 'low', success: false, now: t0 });
  assert.equal(fail.xpGain, 0);
  assert.equal(fail.state.lastFailed, true);

  const win = prog.recordTaskResult(fail.state, { mode: 'ask', effort: 'low', success: true, now: t0 + 1000 });
  assert.equal(win.revenge, true);
  assert.equal(win.xpGain, 25); // 10 base + 15 revenge
  assert.equal(win.state.lastFailed, false);
});

test('[happy] Daily streak increments on consecutive days and resets after a gap', () => {
  const d1 = new Date('2026-12-16T10:00:00').getTime();
  const d2 = new Date('2026-12-17T10:00:00').getTime();
  const d4 = new Date('2026-12-19T10:00:00').getTime();

  let state = prog.normalizeState(null, d1);
  state = prog.recordTaskResult(state, { mode: 'ask', effort: 'low', now: d1 }).state;
  assert.equal(state.streak, 1);

  state = prog.recordTaskResult(state, { mode: 'ask', effort: 'low', now: d2 }).state;
  assert.equal(state.streak, 2);

  state = prog.recordTaskResult(state, { mode: 'ask', effort: 'low', now: d4 }).state;
  assert.equal(state.streak, 1);
});

test('[happy] Herb gathering respects cooldown and increments herb counter', () => {
  const t0 = new Date('2026-12-16T10:00:00').getTime();
  const state = prog.normalizeState(null, t0);

  const h1 = prog.recordHerbGather(state, t0);
  assert.equal(h1.xpGain, 2);
  assert.equal(h1.cooledDown, false);
  assert.equal(h1.state.counters.herbs, 1);

  const h2 = prog.recordHerbGather(h1.state, t0 + 5000);
  assert.equal(h2.xpGain, 0);
  assert.equal(h2.cooledDown, true);

  const h3 = prog.recordHerbGather(h2.state, t0 + prog.HERB_COOLDOWN_MS + 100);
  assert.equal(h3.xpGain, 2);
  assert.equal(h3.state.counters.herbs, 2);
});

test('[error] [sec:A08] Cosmetic toggles only allow unlocked cosmetics and normalizeState recovers corrupt data', () => {
  const bad = prog.normalizeState({ level: -5, xp: 'NaN', daily: 'broken' });
  assert.equal(bad.level, 1);
  assert.equal(bad.xp, 0);
  assert.equal(bad.daily.quests.length, 3);

  // Level 1 cannot enable crown (requires Lv.10)
  const locked = prog.updatePrefs(bad, { meadow: false, cosmetics: { crown: true } });
  assert.equal(locked.ui.prefs.meadow, false);
  assert.equal(locked.ui.activeCosmetics.crown, false);

  // Level 10 can enable crown
  const lv10 = { ...bad, level: 10 };
  const unlocked = prog.updatePrefs(lv10, { cosmetics: { crown: true } });
  assert.equal(unlocked.ui.activeCosmetics.crown, true);
});

test('[happy] skills unlock in level order and include the VFX skills', () => {
  const { SKILL_UNLOCKS, unlockedSkills } = require('../../src/main/services/progression.service.ts');
  const levels = SKILL_UNLOCKS.map((s) => s.minLevel);
  assert.deepEqual(
    levels,
    [...levels].sort((a, b) => a - b)
  );
  assert.deepEqual(unlockedSkills(1), ['water_blade']);
  assert.ok(unlockedSkills(3).includes('fireball'));
  assert.ok(unlockedSkills(2).includes('slime_bullet'));
  for (const id of ['ice_shards', 'lightning', 'black_hole']) assert.ok(unlockedSkills(20).includes(id), id);
  assert.ok(!unlockedSkills(15).includes('black_hole'));
});

test('[perf] 200 events and many UI snapshots stay well under a second', () => {
  const events = Array.from({ length: 200 }, (_, i) => ({
    type: 'skill',
    id: ['fireball', 'water_blade', 'lightning'][i % 3],
    count: 5
  }));
  const t0 = performance.now();
  const r = prog.recordEvents(null, events);
  for (let i = 0; i < 500; i++) prog.snapshotForUI(r.state);
  assert.ok(performance.now() - t0 < 1500);
});
