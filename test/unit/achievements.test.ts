import test from 'node:test';
import assert from 'node:assert/strict';
import * as prog from '../../src/main/services/progression.service';
import * as ach from '../../src/main/services/achievements.service';

const DAY = 86_400_000;
const T0 = new Date('2026-03-10T14:00:00').getTime();

test('[happy] definitions are well formed', () => {
  const ids = ach.ACHIEVEMENTS.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  const cats = new Set(ach.CATEGORIES.map((c) => c.id));
  for (const a of ach.ACHIEVEMENTS) {
    assert.ok(cats.has(a.category), `${a.id} has a known category`);
    assert.ok(a.target >= 1 && a.reward > 0, a.id);
    assert.equal(typeof a.metric(prog.normalizeState(null, T0)), 'number', a.id);
  }
  assert.ok(ach.ACHIEVEMENTS.length >= 40);
});

test('[happy] a fresh state has nothing unlocked and the list reports progress', () => {
  const ui = prog.snapshotForUI(null, T0);
  assert.equal(ui.achievementsUnlocked, 0);
  assert.equal(ui.achievementsTotal, ach.ACHIEVEMENTS.length);
  const first = ui.achievementList.find((a) => a.id === 'first_words');
  assert.ok(first);
  assert.deepEqual([first.value, first.target, first.unlockedAt], [0, 1, 0]);
});

test('[happy] the first finished task unlocks "first words" and gives bonus XP', () => {
  const r = prog.recordTaskResult(null, { mode: 'ask', now: T0 });
  assert.deepEqual(
    r.achievements?.map((a) => a.id),
    ['first_words']
  );
  assert.equal(r.achievementXp, 10);
  assert.ok(r.ui.totalXp >= r.xpGain + 10);
  assert.equal(r.ui.achievementList.find((a) => a.id === 'first_words')!.unlockedAt, T0);
});

test('[happy] achievements are awarded once', () => {
  const a = prog.recordTaskResult(null, { mode: 'ask', now: T0 });
  const b = prog.recordTaskResult(a.state, { mode: 'ask', now: T0 + 1000 });
  assert.equal(b.achievements?.length, 0);
  assert.equal(b.ui.achievementList.find((x) => x.id === 'first_words')!.unlockedAt, T0);
});

test('[happy] edit tasks and file counts unlock the editing achievements', () => {
  const r = prog.recordTaskResult(null, { mode: 'edit', filesChanged: 50, now: T0 });
  const ids = (r.achievements ?? []).map((a) => a.id);
  assert.ok(ids.includes('first_edit') && ids.includes('files_50'));
});

test('[edge] an Edit task that changed no file does not count as editing a file', () => {
  const r = prog.recordTaskResult(null, { mode: 'edit', filesChanged: 0, now: T0 });
  const ids = (r.achievements ?? []).map((a) => a.id);
  assert.ok(!ids.includes('first_edit'), 'no file was edited');
  assert.equal(r.state.counters.fileEdits, 0);
  assert.equal(r.state.counters.edits, 1, 'the task itself is still counted');
  const r2 = prog.recordTaskResult(r.state, { mode: 'edit', filesChanged: 1, now: T0 + 1000 });
  assert.ok((r2.achievements ?? []).some((a) => a.id === 'first_edit'));
});

test('[happy] monster, skill and food events fill the bestiary', () => {
  let s = prog.recordEvents(
    null,
    [
      { type: 'monster', id: 'swee' },
      { type: 'monster', id: 'swee' }
    ],
    T0
  );
  assert.equal(s.state.bestiary.monsters.swee, 2);
  assert.deepEqual(
    s.achievements.map((a) => a.id),
    ['slay_swee']
  );
  s = prog.recordEvents(
    s.state,
    ['ghost', 'golem', 'bat', 'dragon'].map((id) => ({ type: 'monster', id })),
    T0
  );
  const ids = s.achievements.map((a) => a.id);
  for (const id of ['slay_ghost', 'slay_golem', 'slay_bat', 'slay_dragon', 'bestiary_all'])
    assert.ok(ids.includes(id), id);
});

test('[error] [edge] [sec:A08] unknown ids, bad events and huge counts are ignored or capped', () => {
  const s = prog.recordEvents(
    null,
    [
      { type: 'monster', id: 'tarrasque' },
      { type: 'skill', id: 'nuke' },
      { type: 'food', kind: 'pizza' },
      null,
      'x',
      { type: 'skill', id: 'fireball', count: 999999 }
    ],
    T0
  );
  assert.deepEqual(s.state.bestiary.monsters, {});
  assert.deepEqual(s.state.bestiary.foods, {});
  assert.equal(s.state.bestiary.skills.fireball, 50);
});

test('[happy] using many skills unlocks the arsenal ladder and cast counts', () => {
  const events = ach.SKILL_IDS.map((id) => ({ type: 'skill', id, count: 30 }));
  const r = prog.recordEvents(null, events, T0);
  const ids = r.achievements.map((a) => a.id);
  for (const id of ['arsenal_3', 'arsenal_6', 'arsenal_all', 'casts_100', 'pyro']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('casts_500'));
});

test('[happy] secret achievements stay hidden until earned', () => {
  const ui = prog.snapshotForUI(null, T0);
  const gourmet = ui.achievementList.find((a) => a.id === 'gourmet');
  assert.ok(gourmet);
  assert.equal(gourmet.name, '???');
  const r = prog.recordEvents(
    null,
    ach.FOOD_KINDS.map((kind) => ({ type: 'food', kind })),
    T0
  );
  assert.ok(r.achievements.some((a) => a.id === 'gourmet'));
  assert.equal(r.ui.achievementList.find((a) => a.id === 'gourmet')!.name, 'นักชิมตัวยง');
});

test('[happy] practice and followed suggestions are counted', () => {
  const r = prog.recordEvents(null, [{ type: 'insight' }, { type: 'practice', count: 10 }], T0);
  const ids = r.achievements.map((a) => a.id);
  assert.ok(ids.includes('listener') && ids.includes('dojo'));
});

test('[edge] streak achievements use the best streak and survive a break', () => {
  let s: ReturnType<typeof prog.recordTaskResult> | null = null;
  for (let i = 0; i < 3; i++) s = prog.recordTaskResult(s?.state ?? null, { mode: 'ask', now: T0 + i * DAY });
  assert.ok(s);
  assert.ok(s.ui.achievementList.find((a) => a.id === 'streak_3')!.unlockedAt);
  s = prog.recordTaskResult(s.state, { mode: 'ask', now: T0 + 10 * DAY }); // streak resets
  assert.equal(s.ui.streak, 1);
  assert.equal(s.state.maxStreak, 3);
});

test('[happy] a comeback after a failed task is rewarded', () => {
  const fail = prog.recordTaskResult(null, { mode: 'ask', success: false, now: T0 });
  assert.equal(fail.achievements, undefined);
  const ok = prog.recordTaskResult(fail.state, { mode: 'ask', now: T0 + 1000 });
  assert.ok(ok.achievements?.some((a) => a.id === 'comeback'));
});

test('[happy] late-night and early-morning work are tracked for the secret achievements', () => {
  let s: ReturnType<typeof prog.recordTaskResult> | null = null;
  for (let i = 0; i < 5; i++)
    s = prog.recordTaskResult(s?.state ?? null, { mode: 'ask', now: new Date(`2026-03-1${i}T02:30:00`).getTime() });
  assert.ok(s);
  assert.ok(s.ui.achievementList.find((a) => a.id === 'night_owl')!.unlockedAt);
  let e: ReturnType<typeof prog.recordTaskResult> | null = null;
  for (let i = 0; i < 5; i++)
    e = prog.recordTaskResult(e?.state ?? null, { mode: 'ask', now: new Date(`2026-03-1${i}T06:15:00`).getTime() });
  assert.ok(e);
  assert.ok(e.ui.achievementList.find((a) => a.id === 'early_bird')!.unlockedAt);
});

test('[happy] achievement XP can level the slime up and chain into level achievements', () => {
  // A save that is one tiny step short of level 5 gets pushed over by rewards.
  const near = { ...prog.normalizeState(null, T0), level: 4, xp: prog.xpForLevel(4) - 1, totalXp: 500 };
  const r = prog.recordEvents(near, [{ type: 'monster', id: 'dragon' }], T0);
  assert.equal(r.leveledUp, true);
  assert.ok(r.ui.level >= 5);
  assert.ok(r.achievements.some((a) => a.id === 'lv_5'));
});

test('[edge] an old save that already qualifies is settled by an empty event list', () => {
  const old = {
    ...prog.normalizeState(null, T0),
    counters: { ...prog.normalizeState(null, T0).counters, prompts: 120, edits: 30, fileEdits: 30 }
  };
  const r = prog.recordEvents(old, [], T0);
  const ids = r.achievements.map((a) => a.id);
  for (const id of ['first_words', 'talk_25', 'talk_100', 'first_edit', 'edit_25']) assert.ok(ids.includes(id), id);
});

test('[error] [sec:A08] normalizeState repairs corrupt achievement data', () => {
  const s = prog.normalizeState(
    {
      level: 2,
      achievements: { first_words: 'x', nonsense: 5, talk_25: 123 },
      bestiary: { monsters: { swee: -3, dragon: '4', nope: 9 }, skills: 'bad', foods: { herb: 2.9 } },
      counters: { practices: 'lots' }
    },
    T0
  );
  assert.deepEqual(Object.keys(s.achievements).sort(), ['first_words', 'talk_25']);
  assert.deepEqual(s.bestiary.monsters, { dragon: 4 });
  assert.deepEqual(s.bestiary.skills, {});
  assert.deepEqual(s.bestiary.foods, { herb: 2 });
  assert.equal(s.counters.practices, 0);
});

test('[happy] herb gathering counts toward progress and can award', () => {
  const r = prog.recordHerbGather(null, T0);
  assert.equal(r.cooledDown, false);
  assert.deepEqual(r.achievements, []);
});

test('[perf] building the achievement list thousands of times is cheap', () => {
  const state = prog.normalizeState(null, T0);
  const t0 = performance.now();
  for (let i = 0; i < 3000; i++) ach.listForUI(state);
  assert.ok(performance.now() - t0 < 1500);
});
