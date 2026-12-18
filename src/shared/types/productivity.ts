/*
 * Shared types for Mochi's Productivity Companion (Pomodoro, Focus Mode, Tasks & Daily Goals, Quick Notes, Stats).
 * Used by both main process services/IPC and the renderer UI.
 */

export type PomodoroPhase = 'focus' | 'short_break' | 'long_break';

export interface ProductivityTask {
  id: string;
  title: string;
  done: boolean;
  isDailyGoal: boolean;
  createdAt: number;
  completedAt: number | null;
  /* Prevents XP farming by toggling the same task repeatedly. */
  xpAwarded?: boolean;
}

export interface QuickNote {
  id: string;
  title: string;
  body: string;
  createdAt: number;
  updatedAt: number;
}

export interface HabitRecord {
  id: string;
  title: string;
  completedDays: string[];
  /* Days that already awarded XP so toggling repeatedly cannot farm XP. */
  xpDays?: string[];
  createdAt: number;
}

export interface HabitView {
  id: string;
  title: string;
  doneToday: boolean;
  streak: number;
  last7Days: boolean[];
  createdAt: number;
}

export interface ReminderRecord {
  id: string;
  text: string;
  dueAt: number;
  fired: boolean;
  createdAt: number;
}

export interface FocusSessionRecord {
  id: string;
  minutes: number;
  completedAt: number;
  day: string;
}

export interface DailyStatBucket {
  day: string;
  label: string;
  focusMinutes: number;
  pomodoros: number;
  tasksDone: number;
}

export interface ProductivityStats {
  todayFocusMinutes: number;
  todayPomodoros: number;
  todayTasksDone: number;
  dailyGoalsDone: number;
  dailyGoalsTotal: number;
  focusStreak: number;
  last7Days: DailyStatBucket[];
}

export interface ProductivityState {
  tasks: ProductivityTask[];
  notes: QuickNote[];
  sessions: FocusSessionRecord[];
  habits: HabitRecord[];
  reminders: ReminderRecord[];
  focusMode: boolean;
}

export interface ProductivitySnapshot {
  tasks: ProductivityTask[];
  notes: QuickNote[];
  habits: HabitView[];
  reminders: ReminderRecord[];
  focusMode: boolean;
  stats: ProductivityStats;
}

export interface NewTaskInput {
  title: string;
  isDailyGoal?: boolean;
}

export interface NewNoteInput {
  title: string;
  body: string;
}

export interface NewHabitInput {
  title: string;
}

export interface NewReminderInput {
  text: string;
  minutes: number;
}

export type ProductivityErrorCode = 'validation' | 'not_found' | 'limit';

export type ProductivityResult<T extends object = object> =
  ({ ok: true; snapshot: ProductivitySnapshot } & T) | { ok: false; code: ProductivityErrorCode; error: string };
