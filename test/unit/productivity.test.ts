import test from 'node:test';
import assert from 'node:assert/strict';
import * as productivity from '../../src/main/services/productivity.service';
import * as progression from '../../src/main/services/progression.service';
import {
  MAX_HABITS,
  MAX_NOTES,
  MAX_REMINDERS,
  MAX_TASKS,
  MAX_TASK_TITLE
} from '../../src/main/validation/productivity.validation';

const DAY_MS = 86_400_000;
const BASE_NOW = new Date('2026-12-17T10:00:00').getTime();

test('[happy] tasks: add, toggle complete (awards XP once), toggle daily goal, and delete', () => {
  const added = productivity.addTask(null, { title: 'Write unit tests', isDailyGoal: true }, BASE_NOW);
  assert.equal(added.ok, true);
  assert.equal(added.task.title, 'Write unit tests');
  assert.equal(added.task.isDailyGoal, true);
  assert.equal(added.snapshot.stats.dailyGoalsTotal, 1);
  assert.equal(added.snapshot.stats.dailyGoalsDone, 0);

  const toggled1 = productivity.toggleTask(added.state, added.task.id, BASE_NOW + 1000);
  assert.equal(toggled1.ok, true);
  assert.equal(toggled1.task.done, true);
  assert.equal(toggled1.xpGain, 10);
  assert.equal(toggled1.snapshot.stats.todayTasksDone, 1);
  assert.equal(toggled1.snapshot.stats.dailyGoalsDone, 1);

  /* Toggling undone then done again must NOT award XP a second time (anti-farming). */
  const toggled2 = productivity.toggleTask(toggled1.state, added.task.id, BASE_NOW + 2000);
  assert.equal(toggled2.ok, true);
  assert.equal(toggled2.xpGain, 0);
  const toggled3 = productivity.toggleTask(toggled2.state, added.task.id, BASE_NOW + 3000);
  assert.equal(toggled3.ok, true);
  assert.equal(toggled3.xpGain, 0);

  const unstarred = productivity.toggleDailyGoal(toggled3.state, added.task.id, BASE_NOW + 4000);
  assert.equal(unstarred.ok, true);
  assert.equal(unstarred.task.isDailyGoal, false);
  assert.equal(unstarred.snapshot.stats.dailyGoalsTotal, 0);

  const removed = productivity.deleteTask(unstarred.state, added.task.id, BASE_NOW + 5000);
  assert.equal(removed.ok, true);
  assert.equal(removed.snapshot.tasks.length, 0);
});

test('[happy] notes: add and delete notes with fallback title from body', () => {
  const added = productivity.addNote(null, { title: '', body: 'Remember to run npm run check' }, BASE_NOW);
  assert.equal(added.ok, true);
  assert.equal(added.note.title, 'Remember to run npm run check');
  assert.equal(added.snapshot.notes.length, 1);

  const removed = productivity.deleteNote(added.state, added.note.id, BASE_NOW + 1000);
  assert.equal(removed.ok, true);
  assert.equal(removed.snapshot.notes.length, 0);
});

test('[happy] focus sessions: records minutes, computes 7-day stats, streak, and scales XP', () => {
  const s1 = productivity.recordFocusSession(null, 25, BASE_NOW - 2 * DAY_MS);
  assert.equal(s1.ok, true);
  const s2 = productivity.recordFocusSession(s1.state, 25, BASE_NOW - DAY_MS);
  assert.equal(s2.ok, true);
  const s3 = productivity.recordFocusSession(s2.state, 25, BASE_NOW);
  assert.equal(s3.ok, true);
  assert.equal(s3.xpGain, 25);
  assert.equal(s3.snapshot.stats.todayFocusMinutes, 25);
  assert.equal(s3.snapshot.stats.todayPomodoros, 1);
  assert.equal(s3.snapshot.stats.focusStreak, 3);
  assert.equal(s3.snapshot.stats.last7Days.length, 7);

  const fm = productivity.setFocusMode(s3.state, true, BASE_NOW);
  assert.equal(fm.ok, true);
  assert.equal(fm.snapshot.focusMode, true);
});

test('[happy] progression.recordProductivityXp applies clamped XP and levels up cleanly', () => {
  const res = progression.recordProductivityXp(null, 25, BASE_NOW);
  assert.equal(res.xpGain >= 25, true);
  assert.equal(res.state.totalXp >= 25, true);

  const capped = progression.recordProductivityXp(res.state, 9999, BASE_NOW);
  assert.equal(capped.xpGain <= 50 + capped.achievementXp, true);
});

test('[edge] normalizeState recovers cleanly from malformed or corrupt persisted data', () => {
  const state = productivity.normalizeState({
    tasks: [
      null,
      { id: 'bad', title: '' },
      { id: 'tsk_123456', title: '  Valid  ', done: true, completedAt: BASE_NOW }
    ],
    notes: [
      { id: 'nte_abcdef', title: '', body: '' },
      { id: 'nte_123456', title: 'Hi', body: 'World' }
    ],
    sessions: [{ id: 'foc_123456', minutes: 999, completedAt: BASE_NOW }],
    focusMode: 'yes'
  });
  assert.equal(state.tasks.length, 1);
  assert.equal(state.tasks[0].title, 'Valid');
  assert.equal(state.notes.length, 1);
  assert.equal(state.sessions.length, 1);
  assert.equal(state.sessions[0].minutes, 120);
  assert.equal(state.focusMode, false);
});

test('[error] rejects empty, oversized, and out-of-range inputs and enforces list caps', () => {
  const emptyTask = productivity.addTask(null, { title: '   ' }, BASE_NOW);
  assert.equal(emptyTask.ok, false);
  assert.equal(emptyTask.code, 'validation');

  const longTask = productivity.addTask(null, { title: 'x'.repeat(MAX_TASK_TITLE + 1) }, BASE_NOW);
  assert.equal(longTask.ok, false);
  assert.equal(longTask.code, 'validation');

  const emptyNote = productivity.addNote(null, { title: ' ', body: ' ' }, BASE_NOW);
  assert.equal(emptyNote.ok, false);
  assert.equal(emptyNote.code, 'validation');

  const badFocusLow = productivity.recordFocusSession(null, 0, BASE_NOW);
  assert.equal(badFocusLow.ok, false);
  assert.equal(badFocusLow.code, 'validation');

  const badFocusHigh = productivity.recordFocusSession(null, 500, BASE_NOW);
  assert.equal(badFocusHigh.ok, false);
  assert.equal(badFocusHigh.code, 'validation');

  const fullTasks = {
    tasks: Array.from({ length: MAX_TASKS }, (_, i) => ({
      id: `tsk_${String(i).padStart(6, '0')}`,
      title: `Task ${i}`,
      done: false,
      isDailyGoal: false,
      createdAt: BASE_NOW,
      completedAt: null
    }))
  };
  const cappedTask = productivity.addTask(fullTasks, { title: 'Overflow' }, BASE_NOW);
  assert.equal(cappedTask.ok, false);
  assert.equal(cappedTask.code, 'limit');

  const fullNotes = {
    notes: Array.from({ length: MAX_NOTES }, (_, i) => ({
      id: `nte_${String(i).padStart(6, '0')}`,
      title: `Note ${i}`,
      body: 'body',
      createdAt: BASE_NOW,
      updatedAt: BASE_NOW
    }))
  };
  const cappedNote = productivity.addNote(fullNotes, { title: 'Overflow', body: 'x' }, BASE_NOW);
  assert.equal(cappedNote.ok, false);
  assert.equal(cappedNote.code, 'limit');
});

test('[notfound] toggling or deleting unknown task/note IDs returns not_found instead of crashing', () => {
  const tToggle = productivity.toggleTask(null, 'tsk_missing01', BASE_NOW);
  assert.equal(tToggle.ok, false);
  assert.equal(tToggle.code, 'not_found');

  const tGoal = productivity.toggleDailyGoal(null, 'tsk_missing01', BASE_NOW);
  assert.equal(tGoal.ok, false);
  assert.equal(tGoal.code, 'not_found');

  const tDel = productivity.deleteTask(null, 'tsk_missing01', BASE_NOW);
  assert.equal(tDel.ok, false);
  assert.equal(tDel.code, 'not_found');

  const nDel = productivity.deleteNote(null, 'nte_missing01', BASE_NOW);
  assert.equal(nDel.ok, false);
  assert.equal(nDel.code, 'not_found');
});

test('[perf] computeStats stays fast across maximum tasks and focus sessions', () => {
  const state = productivity.createDefaultState();
  for (let i = 0; i < 500; i += 1) {
    const ts = BASE_NOW - (i % 30) * DAY_MS;
    state.sessions.push({
      id: `foc_${String(i).padStart(6, '0')}`,
      minutes: 25,
      completedAt: ts,
      day: productivity.dayKey(ts)
    });
  }
  for (let i = 0; i < MAX_TASKS; i += 1) {
    state.tasks.push({
      id: `tsk_${String(i).padStart(6, '0')}`,
      title: `Task ${i}`,
      done: i % 2 === 0,
      isDailyGoal: i < 5,
      createdAt: BASE_NOW,
      completedAt: i % 2 === 0 ? BASE_NOW : null
    });
  }
  const t0 = performance.now();
  for (let i = 0; i < 500; i += 1) {
    productivity.computeStats(state, BASE_NOW);
  }
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 500, `500 stats computations took ${elapsed.toFixed(1)}ms`);
});

test('[happy] habits: add, daily check-in awards XP once per day, computes streak and 7-day history, and deletes', () => {
  const added = productivity.addHabit(null, { title: 'Drink water' }, BASE_NOW - DAY_MS);
  assert.equal(added.ok, true);
  const day1 = productivity.toggleHabitToday(added.state, added.habit.id, BASE_NOW - DAY_MS);
  assert.equal(day1.ok, true);
  assert.equal(day1.xpGain, 10);

  const day2 = productivity.toggleHabitToday(day1.state, added.habit.id, BASE_NOW);
  assert.equal(day2.ok, true);
  assert.equal(day2.xpGain, 10);
  assert.equal(day2.snapshot.habits[0].doneToday, true);
  assert.equal(day2.snapshot.habits[0].streak, 2);
  assert.equal(day2.snapshot.habits[0].last7Days.length, 7);

  /* Toggling off and back on today must NOT award XP a second time. */
  const undo = productivity.toggleHabitToday(day2.state, added.habit.id, BASE_NOW + 1000);
  assert.equal(undo.ok, true);
  assert.equal(undo.xpGain, 0);
  const redo = productivity.toggleHabitToday(undo.state, added.habit.id, BASE_NOW + 2000);
  assert.equal(redo.ok, true);
  assert.equal(redo.xpGain, 0);

  const del = productivity.deleteHabit(redo.state, added.habit.id, BASE_NOW + 3000);
  assert.equal(del.ok, true);
  assert.equal(del.snapshot.habits.length, 0);
});

test('[happy] reminders: add sorted by dueAt, fire, and delete', () => {
  const r1 = productivity.addReminder(null, { text: 'Stretch', minutes: 30 }, BASE_NOW);
  assert.equal(r1.ok, true);
  const r2 = productivity.addReminder(r1.state, { text: 'Water', minutes: 15 }, BASE_NOW);
  assert.equal(r2.ok, true);
  assert.equal(r2.snapshot.reminders[0].text, 'Water');

  const fired = productivity.fireReminder(r2.state, r2.reminder.id, BASE_NOW + 15 * 60_000);
  assert.equal(fired.ok, true);
  assert.equal(fired.snapshot.reminders[0].fired, true);

  const del = productivity.deleteReminder(fired.state, r2.reminder.id, BASE_NOW + 16 * 60_000);
  assert.equal(del.ok, true);
  assert.equal(del.snapshot.reminders.length, 1);
});

test('[error] [notfound] habits and reminders reject invalid inputs, enforce caps, and return not_found for missing IDs', () => {
  const emptyHabit = productivity.addHabit(null, { title: '   ' }, BASE_NOW);
  assert.equal(emptyHabit.ok, false);
  assert.equal(emptyHabit.code, 'validation');

  const badRem = productivity.addReminder(null, { text: 'Ping', minutes: 999 }, BASE_NOW);
  assert.equal(badRem.ok, false);
  assert.equal(badRem.code, 'validation');

  const missingHabit = productivity.toggleHabitToday(null, 'hab_missing1', BASE_NOW);
  assert.equal(missingHabit.ok, false);
  assert.equal(missingHabit.code, 'not_found');

  const missingRem = productivity.fireReminder(null, 'rem_missing1', BASE_NOW);
  assert.equal(missingRem.ok, false);
  assert.equal(missingRem.code, 'not_found');

  const fullHabits = {
    habits: Array.from({ length: MAX_HABITS }, (_, i) => ({
      id: `hab_${String(i).padStart(6, '0')}`,
      title: `H${i}`,
      completedDays: [],
      createdAt: BASE_NOW
    }))
  };
  const capH = productivity.addHabit(fullHabits, { title: 'Extra' }, BASE_NOW);
  assert.equal(capH.ok, false);
  assert.equal(capH.code, 'limit');

  const fullReminders = {
    reminders: Array.from({ length: MAX_REMINDERS }, (_, i) => ({
      id: `rem_${String(i).padStart(6, '0')}`,
      text: `R${i}`,
      dueAt: BASE_NOW + 60_000,
      fired: false,
      createdAt: BASE_NOW
    }))
  };
  const capR = productivity.addReminder(fullReminders, { text: 'Extra', minutes: 10 }, BASE_NOW);
  assert.equal(capR.ok, false);
  assert.equal(capR.code, 'limit');
});
