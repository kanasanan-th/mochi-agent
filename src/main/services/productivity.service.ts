/*
 * Pure business logic for Mochi's Productivity Companion.
 * Persisted inside the existing SQLite settings table under key "productivity"
 * so existing user databases require no destructive schema migration.
 */

import crypto from 'crypto';
import type {
  DailyStatBucket,
  FocusSessionRecord,
  HabitRecord,
  HabitView,
  ProductivityErrorCode,
  ProductivitySnapshot,
  ProductivityState,
  ProductivityStats,
  ProductivityTask,
  QuickNote,
  ReminderRecord
} from '../../shared/types/productivity';
import {
  MAX_FOCUS_MINUTES,
  MAX_HABITS,
  MAX_HABIT_DAYS,
  MAX_HABIT_TITLE,
  MAX_NOTES,
  MAX_NOTE_BODY,
  MAX_NOTE_TITLE,
  MAX_REMINDERS,
  MAX_REMINDER_TEXT,
  MAX_SESSIONS,
  MAX_TASKS,
  MAX_TASK_TITLE,
  MIN_FOCUS_MINUTES,
  validateFocusMinutes,
  validateHabitInput,
  validateId,
  validateNoteInput,
  validateReminderInput,
  validateTaskInput
} from '../validation/productivity.validation';

const DAY_MS = 86_400_000;
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const TASK_COMPLETION_XP = 10;
const HABIT_CHECKIN_XP = 10;
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function dayKey(now = Date.now()): string {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function createDefaultState(): ProductivityState {
  return {
    tasks: [],
    notes: [],
    sessions: [],
    habits: [],
    reminders: [],
    focusMode: false
  };
}

function normalizeTask(raw: unknown): ProductivityTask | null {
  const obj = asRecord(raw);
  const id = validateId(obj.id);
  if (!id.ok) return null;
  if (typeof obj.title !== 'string') return null;
  const title = obj.title.trim().slice(0, MAX_TASK_TITLE);
  if (!title) return null;
  const createdAt = typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : 0;
  const completedAt = typeof obj.completedAt === 'number' && Number.isFinite(obj.completedAt) ? obj.completedAt : null;
  return {
    id: id.value,
    title,
    done: obj.done === true,
    isDailyGoal: obj.isDailyGoal === true,
    createdAt,
    completedAt: obj.done === true ? completedAt : null,
    xpAwarded: obj.xpAwarded === true
  };
}

function normalizeNote(raw: unknown): QuickNote | null {
  const obj = asRecord(raw);
  const id = validateId(obj.id);
  if (!id.ok) return null;
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, MAX_NOTE_TITLE) : '';
  const body = typeof obj.body === 'string' ? obj.body.trim().slice(0, MAX_NOTE_BODY) : '';
  if (!title && !body) return null;
  const createdAt = typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : 0;
  const updatedAt = typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : createdAt;
  return {
    id: id.value,
    title: title || body.slice(0, 40),
    body,
    createdAt,
    updatedAt
  };
}

function normalizeSession(raw: unknown): FocusSessionRecord | null {
  const obj = asRecord(raw);
  const id = validateId(obj.id);
  if (!id.ok) return null;
  const minutes =
    typeof obj.minutes === 'number' && Number.isFinite(obj.minutes)
      ? Math.min(MAX_FOCUS_MINUTES, Math.max(MIN_FOCUS_MINUTES, Math.round(obj.minutes)))
      : 0;
  if (minutes < MIN_FOCUS_MINUTES) return null;
  const completedAt = typeof obj.completedAt === 'number' && Number.isFinite(obj.completedAt) ? obj.completedAt : 0;
  const day = typeof obj.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.day) ? obj.day : dayKey(completedAt);
  return { id: id.value, minutes, completedAt, day };
}

function normalizeDayList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && DAY_KEY_RE.test(item)) unique.add(item);
  }
  return [...unique].sort().slice(-MAX_HABIT_DAYS);
}

function normalizeHabit(raw: unknown): HabitRecord | null {
  const obj = asRecord(raw);
  const id = validateId(obj.id);
  if (!id.ok) return null;
  if (typeof obj.title !== 'string') return null;
  const title = obj.title.trim().slice(0, MAX_HABIT_TITLE);
  if (!title) return null;
  const createdAt = typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : 0;
  return {
    id: id.value,
    title,
    completedDays: normalizeDayList(obj.completedDays),
    xpDays: normalizeDayList(obj.xpDays),
    createdAt
  };
}

function normalizeReminder(raw: unknown): ReminderRecord | null {
  const obj = asRecord(raw);
  const id = validateId(obj.id);
  if (!id.ok) return null;
  if (typeof obj.text !== 'string') return null;
  const text = obj.text.trim().slice(0, MAX_REMINDER_TEXT);
  if (!text) return null;
  const dueAt = typeof obj.dueAt === 'number' && Number.isFinite(obj.dueAt) ? obj.dueAt : 0;
  if (dueAt <= 0) return null;
  const createdAt = typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : 0;
  return {
    id: id.value,
    text,
    dueAt,
    fired: obj.fired === true,
    createdAt
  };
}

export function normalizeState(raw: unknown): ProductivityState {
  const src = asRecord(raw);
  const tasks = Array.isArray(src.tasks)
    ? src.tasks
        .slice(0, MAX_TASKS)
        .map(normalizeTask)
        .filter((t): t is ProductivityTask => t !== null)
    : [];
  const notes = Array.isArray(src.notes)
    ? src.notes
        .slice(0, MAX_NOTES)
        .map(normalizeNote)
        .filter((n): n is QuickNote => n !== null)
    : [];
  const sessions = Array.isArray(src.sessions)
    ? src.sessions
        .slice(-MAX_SESSIONS)
        .map(normalizeSession)
        .filter((s): s is FocusSessionRecord => s !== null)
    : [];
  const habits = Array.isArray(src.habits)
    ? src.habits
        .slice(0, MAX_HABITS)
        .map(normalizeHabit)
        .filter((h): h is HabitRecord => h !== null)
    : [];
  const reminders = Array.isArray(src.reminders)
    ? src.reminders
        .slice(0, MAX_REMINDERS)
        .map(normalizeReminder)
        .filter((r): r is ReminderRecord => r !== null)
    : [];
  return {
    tasks,
    notes,
    sessions,
    habits,
    reminders,
    focusMode: src.focusMode === true
  };
}

/*
 * Computes today's totals, the 7-day rolling focus breakdown, and the current focus streak
 * in a single linear pass over sessions and tasks so stats stay O(n) regardless of history size.
 */
export function computeStats(state: ProductivityState, now = Date.now()): ProductivityStats {
  const today = dayKey(now);
  const buckets: DailyStatBucket[] = [];
  const byDay = new Map<string, DailyStatBucket>();

  for (let offset = 6; offset >= 0; offset -= 1) {
    const ts = now - offset * DAY_MS;
    const key = dayKey(ts);
    const label = offset === 0 ? 'Today' : DAY_LABELS[new Date(ts).getDay()];
    const bucket: DailyStatBucket = { day: key, label, focusMinutes: 0, pomodoros: 0, tasksDone: 0 };
    buckets.push(bucket);
    byDay.set(key, bucket);
  }

  const activeFocusDays = new Set<string>();
  for (const s of state.sessions) {
    activeFocusDays.add(s.day);
    const bucket = byDay.get(s.day);
    if (bucket) {
      bucket.focusMinutes += s.minutes;
      bucket.pomodoros += 1;
    }
  }

  let dailyGoalsTotal = 0;
  let dailyGoalsDone = 0;
  for (const t of state.tasks) {
    if (t.isDailyGoal) {
      dailyGoalsTotal += 1;
      if (t.done) dailyGoalsDone += 1;
    }
    if (t.done && t.completedAt !== null) {
      const b = byDay.get(dayKey(t.completedAt));
      if (b) b.tasksDone += 1;
    }
  }

  /* Streak counts consecutive calendar days with >= 1 focus session ending today (or yesterday if none yet today). */
  let focusStreak = 0;
  let cursor = activeFocusDays.has(today) ? now : now - DAY_MS;
  while (activeFocusDays.has(dayKey(cursor))) {
    focusStreak += 1;
    cursor -= DAY_MS;
  }

  const todayBucket = byDay.get(today);
  return {
    todayFocusMinutes: todayBucket?.focusMinutes ?? 0,
    todayPomodoros: todayBucket?.pomodoros ?? 0,
    todayTasksDone: todayBucket?.tasksDone ?? 0,
    dailyGoalsDone,
    dailyGoalsTotal,
    focusStreak,
    last7Days: buckets
  };
}

function toHabitView(habit: HabitRecord, now: number): HabitView {
  const daySet = new Set(habit.completedDays);
  const today = dayKey(now);
  const last7Days: boolean[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    last7Days.push(daySet.has(dayKey(now - offset * DAY_MS)));
  }
  let streak = 0;
  let cursor = daySet.has(today) ? now : now - DAY_MS;
  while (daySet.has(dayKey(cursor))) {
    streak += 1;
    cursor -= DAY_MS;
  }
  return {
    id: habit.id,
    title: habit.title,
    doneToday: daySet.has(today),
    streak,
    last7Days,
    createdAt: habit.createdAt
  };
}

export function snapshotForUI(state: ProductivityState, now = Date.now()): ProductivitySnapshot {
  return {
    tasks: state.tasks.map((t) => ({ ...t })),
    notes: state.notes.map((n) => ({ ...n })),
    habits: state.habits.map((h) => toHabitView(h, now)),
    reminders: state.reminders.map((r) => ({ ...r })),
    focusMode: state.focusMode,
    stats: computeStats(state, now)
  };
}

type ServiceFailure = { ok: false; code: ProductivityErrorCode; error: string };
type ServiceSuccess<T extends object = object> = {
  ok: true;
  state: ProductivityState;
  snapshot: ProductivitySnapshot;
} & T;

export function addTask(
  raw: unknown,
  input: unknown,
  now = Date.now()
): ServiceSuccess<{ task: ProductivityTask }> | ServiceFailure {
  const valid = validateTaskInput(input);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  if (state.tasks.length >= MAX_TASKS) {
    return { ok: false, code: 'limit', error: `Task limit reached (${MAX_TASKS}). Delete old tasks first.` };
  }
  const task: ProductivityTask = {
    id: newId('tsk'),
    title: valid.value.title,
    done: false,
    isDailyGoal: valid.value.isDailyGoal === true,
    createdAt: now,
    completedAt: null,
    xpAwarded: false
  };
  const next: ProductivityState = { ...state, tasks: [task, ...state.tasks] };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now), task };
}

export function toggleTask(
  raw: unknown,
  rawId: unknown,
  now = Date.now()
): ServiceSuccess<{ task: ProductivityTask; xpGain: number }> | ServiceFailure {
  const valid = validateId(rawId);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  const idx = state.tasks.findIndex((t) => t.id === valid.value);
  if (idx === -1) return { ok: false, code: 'not_found', error: 'Task not found' };
  const prev = state.tasks[idx];
  const nextDone = !prev.done;
  const xpGain = nextDone && !prev.xpAwarded ? TASK_COMPLETION_XP : 0;
  const updated: ProductivityTask = {
    ...prev,
    done: nextDone,
    completedAt: nextDone ? now : null,
    xpAwarded: prev.xpAwarded || xpGain > 0
  };
  const tasks = state.tasks.map((t, i) => (i === idx ? updated : t));
  const next: ProductivityState = { ...state, tasks };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now), task: updated, xpGain };
}

export function toggleDailyGoal(
  raw: unknown,
  rawId: unknown,
  now = Date.now()
): ServiceSuccess<{ task: ProductivityTask }> | ServiceFailure {
  const valid = validateId(rawId);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  const idx = state.tasks.findIndex((t) => t.id === valid.value);
  if (idx === -1) return { ok: false, code: 'not_found', error: 'Task not found' };
  const updated: ProductivityTask = { ...state.tasks[idx], isDailyGoal: !state.tasks[idx].isDailyGoal };
  const tasks = state.tasks.map((t, i) => (i === idx ? updated : t));
  const next: ProductivityState = { ...state, tasks };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now), task: updated };
}

export function deleteTask(raw: unknown, rawId: unknown, now = Date.now()): ServiceSuccess | ServiceFailure {
  const valid = validateId(rawId);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  const tasks = state.tasks.filter((t) => t.id !== valid.value);
  if (tasks.length === state.tasks.length) {
    return { ok: false, code: 'not_found', error: 'Task not found' };
  }
  const next: ProductivityState = { ...state, tasks };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now) };
}

export function addNote(
  raw: unknown,
  input: unknown,
  now = Date.now()
): ServiceSuccess<{ note: QuickNote }> | ServiceFailure {
  const valid = validateNoteInput(input);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  if (state.notes.length >= MAX_NOTES) {
    return { ok: false, code: 'limit', error: `Note limit reached (${MAX_NOTES}). Delete old notes first.` };
  }
  const note: QuickNote = {
    id: newId('nte'),
    title: valid.value.title,
    body: valid.value.body,
    createdAt: now,
    updatedAt: now
  };
  const next: ProductivityState = { ...state, notes: [note, ...state.notes] };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now), note };
}

export function deleteNote(raw: unknown, rawId: unknown, now = Date.now()): ServiceSuccess | ServiceFailure {
  const valid = validateId(rawId);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  const notes = state.notes.filter((n) => n.id !== valid.value);
  if (notes.length === state.notes.length) {
    return { ok: false, code: 'not_found', error: 'Note not found' };
  }
  const next: ProductivityState = { ...state, notes };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now) };
}

export function recordFocusSession(
  raw: unknown,
  rawMinutes: unknown,
  now = Date.now()
): ServiceSuccess<{ session: FocusSessionRecord; xpGain: number }> | ServiceFailure {
  const valid = validateFocusMinutes(rawMinutes);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  const session: FocusSessionRecord = {
    id: newId('foc'),
    minutes: valid.value,
    completedAt: now,
    day: dayKey(now)
  };
  const sessions = [...state.sessions, session].slice(-MAX_SESSIONS);
  const next: ProductivityState = { ...state, sessions };
  /* Reward scales with focus duration (25m = 25 XP, capped at 40 XP per session). */
  const xpGain = Math.min(40, Math.max(5, valid.value));
  return { ok: true, state: next, snapshot: snapshotForUI(next, now), session, xpGain };
}

export function setFocusMode(raw: unknown, enabled: unknown, now = Date.now()): ServiceSuccess {
  const state = normalizeState(raw);
  const next: ProductivityState = { ...state, focusMode: enabled === true };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now) };
}

export function addHabit(
  raw: unknown,
  input: unknown,
  now = Date.now()
): ServiceSuccess<{ habit: HabitRecord }> | ServiceFailure {
  const valid = validateHabitInput(input);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  if (state.habits.length >= MAX_HABITS) {
    return { ok: false, code: 'limit', error: `Habit limit reached (${MAX_HABITS}). Delete old habits first.` };
  }
  const habit: HabitRecord = {
    id: newId('hab'),
    title: valid.value.title,
    completedDays: [],
    xpDays: [],
    createdAt: now
  };
  const next: ProductivityState = { ...state, habits: [habit, ...state.habits] };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now), habit };
}

export function toggleHabitToday(
  raw: unknown,
  rawId: unknown,
  now = Date.now()
): ServiceSuccess<{ habit: HabitRecord; xpGain: number }> | ServiceFailure {
  const valid = validateId(rawId);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  const idx = state.habits.findIndex((h) => h.id === valid.value);
  if (idx === -1) return { ok: false, code: 'not_found', error: 'Habit not found' };

  const today = dayKey(now);
  const prev = state.habits[idx];
  const days = new Set(prev.completedDays);
  const xpDays = new Set(prev.xpDays || []);
  let xpGain = 0;

  if (days.has(today)) {
    days.delete(today);
  } else {
    days.add(today);
    if (!xpDays.has(today)) {
      xpDays.add(today);
      xpGain = HABIT_CHECKIN_XP;
    }
  }

  const updated: HabitRecord = {
    ...prev,
    completedDays: [...days].sort().slice(-MAX_HABIT_DAYS),
    xpDays: [...xpDays].sort().slice(-MAX_HABIT_DAYS)
  };
  const habits = state.habits.map((h, i) => (i === idx ? updated : h));
  const next: ProductivityState = { ...state, habits };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now), habit: updated, xpGain };
}

export function deleteHabit(raw: unknown, rawId: unknown, now = Date.now()): ServiceSuccess | ServiceFailure {
  const valid = validateId(rawId);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  const habits = state.habits.filter((h) => h.id !== valid.value);
  if (habits.length === state.habits.length) {
    return { ok: false, code: 'not_found', error: 'Habit not found' };
  }
  const next: ProductivityState = { ...state, habits };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now) };
}

export function addReminder(
  raw: unknown,
  input: unknown,
  now = Date.now()
): ServiceSuccess<{ reminder: ReminderRecord }> | ServiceFailure {
  const valid = validateReminderInput(input);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  if (state.reminders.length >= MAX_REMINDERS) {
    return { ok: false, code: 'limit', error: `Reminder limit reached (${MAX_REMINDERS}). Dismiss old ones first.` };
  }
  const reminder: ReminderRecord = {
    id: newId('rem'),
    text: valid.value.text,
    dueAt: now + valid.value.minutes * 60_000,
    fired: false,
    createdAt: now
  };
  const reminders = [...state.reminders, reminder].sort((a, b) => a.dueAt - b.dueAt);
  const next: ProductivityState = { ...state, reminders };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now), reminder };
}

export function fireReminder(raw: unknown, rawId: unknown, now = Date.now()): ServiceSuccess | ServiceFailure {
  const valid = validateId(rawId);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  const idx = state.reminders.findIndex((r) => r.id === valid.value);
  if (idx === -1) return { ok: false, code: 'not_found', error: 'Reminder not found' };
  const reminders = state.reminders.map((r, i) => (i === idx ? { ...r, fired: true } : r));
  const next: ProductivityState = { ...state, reminders };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now) };
}

export function deleteReminder(raw: unknown, rawId: unknown, now = Date.now()): ServiceSuccess | ServiceFailure {
  const valid = validateId(rawId);
  if (!valid.ok) return { ok: false, code: 'validation', error: valid.error };
  const state = normalizeState(raw);
  const reminders = state.reminders.filter((r) => r.id !== valid.value);
  if (reminders.length === state.reminders.length) {
    return { ok: false, code: 'not_found', error: 'Reminder not found' };
  }
  const next: ProductivityState = { ...state, reminders };
  return { ok: true, state: next, snapshot: snapshotForUI(next, now) };
}
