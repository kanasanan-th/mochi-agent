/*
 * Allow-list boundary validation for Productivity Companion IPC inputs.
 * Rejects malformed types, oversized payloads, and invalid IDs before reaching the service.
 */

import type { NewHabitInput, NewNoteInput, NewReminderInput, NewTaskInput } from '../../shared/types/productivity';

export const MAX_TASKS = 200;
export const MAX_TASK_TITLE = 200;
export const MAX_NOTES = 100;
export const MAX_NOTE_TITLE = 120;
export const MAX_NOTE_BODY = 2000;
export const MAX_SESSIONS = 500;
export const MAX_HABITS = 50;
export const MAX_HABIT_TITLE = 120;
export const MAX_HABIT_DAYS = 90;
export const MAX_REMINDERS = 50;
export const MAX_REMINDER_TEXT = 160;
export const MIN_REMINDER_MINUTES = 1;
export const MAX_REMINDER_MINUTES = 480;
export const MIN_FOCUS_MINUTES = 1;
export const MAX_FOCUS_MINUTES = 120;

const ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;

type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function validateId(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string') return { ok: false, error: 'Invalid item id' };
  const id = raw.trim();
  if (!ID_PATTERN.test(id)) return { ok: false, error: 'Invalid item id' };
  return { ok: true, value: id };
}

export function validateTaskInput(raw: unknown): ValidationResult<NewTaskInput> {
  const obj = asRecord(raw);
  if (typeof obj.title !== 'string') return { ok: false, error: 'Task title is required' };
  const title = obj.title.replace(/[\r\n\t]+/g, ' ').trim();
  if (!title) return { ok: false, error: 'Task title cannot be empty' };
  if (title.length > MAX_TASK_TITLE) {
    return { ok: false, error: `Task title must be at most ${MAX_TASK_TITLE} characters` };
  }
  const isDailyGoal = obj.isDailyGoal === true;
  return { ok: true, value: { title, isDailyGoal } };
}

export function validateNoteInput(raw: unknown): ValidationResult<NewNoteInput> {
  const obj = asRecord(raw);
  const titleRaw = typeof obj.title === 'string' ? obj.title.replace(/[\r\n\t]+/g, ' ').trim() : '';
  const bodyRaw = typeof obj.body === 'string' ? obj.body.trim() : '';
  if (!titleRaw && !bodyRaw) return { ok: false, error: 'Note title or body is required' };
  if (titleRaw.length > MAX_NOTE_TITLE) {
    return { ok: false, error: `Note title must be at most ${MAX_NOTE_TITLE} characters` };
  }
  if (bodyRaw.length > MAX_NOTE_BODY) {
    return { ok: false, error: `Note body must be at most ${MAX_NOTE_BODY} characters` };
  }
  const title = titleRaw || bodyRaw.slice(0, 40);
  return { ok: true, value: { title, body: bodyRaw } };
}

export function validateFocusMinutes(raw: unknown): ValidationResult<number> {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return { ok: false, error: 'Focus duration must be a valid number of minutes' };
  }
  const minutes = Math.round(raw);
  if (minutes < MIN_FOCUS_MINUTES || minutes > MAX_FOCUS_MINUTES) {
    return { ok: false, error: `Focus duration must be between ${MIN_FOCUS_MINUTES} and ${MAX_FOCUS_MINUTES} minutes` };
  }
  return { ok: true, value: minutes };
}

export function validateHabitInput(raw: unknown): ValidationResult<NewHabitInput> {
  const obj = asRecord(raw);
  if (typeof obj.title !== 'string') return { ok: false, error: 'Habit title is required' };
  const title = obj.title.replace(/[\r\n\t]+/g, ' ').trim();
  if (!title) return { ok: false, error: 'Habit title cannot be empty' };
  if (title.length > MAX_HABIT_TITLE) {
    return { ok: false, error: `Habit title must be at most ${MAX_HABIT_TITLE} characters` };
  }
  return { ok: true, value: { title } };
}

export function validateReminderInput(raw: unknown): ValidationResult<NewReminderInput> {
  const obj = asRecord(raw);
  if (typeof obj.text !== 'string') return { ok: false, error: 'Reminder message is required' };
  const text = obj.text.replace(/[\r\n\t]+/g, ' ').trim();
  if (!text) return { ok: false, error: 'Reminder message cannot be empty' };
  if (text.length > MAX_REMINDER_TEXT) {
    return { ok: false, error: `Reminder message must be at most ${MAX_REMINDER_TEXT} characters` };
  }
  if (typeof obj.minutes !== 'number' || !Number.isFinite(obj.minutes)) {
    return { ok: false, error: 'Reminder duration must be a valid number of minutes' };
  }
  const minutes = Math.round(obj.minutes);
  if (minutes < MIN_REMINDER_MINUTES || minutes > MAX_REMINDER_MINUTES) {
    return {
      ok: false,
      error: `Reminder duration must be between ${MIN_REMINDER_MINUTES} and ${MAX_REMINDER_MINUTES} minutes`
    };
  }
  return { ok: true, value: { text, minutes } };
}
