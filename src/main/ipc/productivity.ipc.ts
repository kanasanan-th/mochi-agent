import { ipcMain } from 'electron';
import type { IpcDeps } from './types';
import * as productivity from '../services/productivity.service';
import * as progression from '../services/progression.service';
import type { ProductivitySnapshot, ProductivityResult } from '../../shared/types/productivity';
import type { ProgressUI } from '../types/progression.types';

const STORAGE_KEY = 'productivity';

function awardProductivityXp(db: IpcDeps['db'], xpGain: number): { progression?: ProgressUI; xpGain: number } {
  if (xpGain <= 0) return { xpGain: 0 };
  const res = progression.recordProductivityXp(db.getSetting('progression', null), xpGain);
  db.setSetting('progression', res.state);
  return { progression: res.ui, xpGain: res.xpGain };
}

/* Productivity Companion: Pomodoro sessions, Focus Mode, Tasks & Daily Goals, Quick Notes, and Stats. */
export function registerProductivityIpc({ db }: IpcDeps): void {
  ipcMain.handle('productivity:get', (): ProductivitySnapshot => {
    const state = productivity.normalizeState(db.getSetting(STORAGE_KEY, null));
    return productivity.snapshotForUI(state);
  });

  ipcMain.handle('productivity:add-task', (_event, input: unknown): ProductivityResult => {
    const res = productivity.addTask(db.getSetting(STORAGE_KEY, null), input);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    return { ok: true, snapshot: res.snapshot };
  });

  ipcMain.handle('productivity:toggle-task', (_event, id: unknown) => {
    const res = productivity.toggleTask(db.getSetting(STORAGE_KEY, null), id);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    const xp = awardProductivityXp(db, res.xpGain);
    return { ok: true as const, snapshot: res.snapshot, ...xp };
  });

  ipcMain.handle('productivity:toggle-goal', (_event, id: unknown): ProductivityResult => {
    const res = productivity.toggleDailyGoal(db.getSetting(STORAGE_KEY, null), id);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    return { ok: true, snapshot: res.snapshot };
  });

  ipcMain.handle('productivity:delete-task', (_event, id: unknown): ProductivityResult => {
    const res = productivity.deleteTask(db.getSetting(STORAGE_KEY, null), id);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    return { ok: true, snapshot: res.snapshot };
  });

  ipcMain.handle('productivity:add-note', (_event, input: unknown): ProductivityResult => {
    const res = productivity.addNote(db.getSetting(STORAGE_KEY, null), input);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    return { ok: true, snapshot: res.snapshot };
  });

  ipcMain.handle('productivity:delete-note', (_event, id: unknown): ProductivityResult => {
    const res = productivity.deleteNote(db.getSetting(STORAGE_KEY, null), id);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    return { ok: true, snapshot: res.snapshot };
  });

  ipcMain.handle('productivity:complete-focus', (_event, minutes: unknown) => {
    const res = productivity.recordFocusSession(db.getSetting(STORAGE_KEY, null), minutes);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    const xp = awardProductivityXp(db, res.xpGain);
    return { ok: true as const, snapshot: res.snapshot, ...xp };
  });

  ipcMain.handle('productivity:set-focus-mode', (_event, enabled: unknown): ProductivityResult => {
    const res = productivity.setFocusMode(db.getSetting(STORAGE_KEY, null), enabled);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    return { ok: true, snapshot: res.snapshot };
  });

  ipcMain.handle('productivity:add-habit', (_event, input: unknown): ProductivityResult => {
    const res = productivity.addHabit(db.getSetting(STORAGE_KEY, null), input);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    return { ok: true, snapshot: res.snapshot };
  });

  ipcMain.handle('productivity:toggle-habit', (_event, id: unknown) => {
    const res = productivity.toggleHabitToday(db.getSetting(STORAGE_KEY, null), id);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    const xp = awardProductivityXp(db, res.xpGain);
    return { ok: true as const, snapshot: res.snapshot, ...xp };
  });

  ipcMain.handle('productivity:delete-habit', (_event, id: unknown): ProductivityResult => {
    const res = productivity.deleteHabit(db.getSetting(STORAGE_KEY, null), id);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    return { ok: true, snapshot: res.snapshot };
  });

  ipcMain.handle('productivity:add-reminder', (_event, input: unknown): ProductivityResult => {
    const res = productivity.addReminder(db.getSetting(STORAGE_KEY, null), input);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    return { ok: true, snapshot: res.snapshot };
  });

  ipcMain.handle('productivity:fire-reminder', (_event, id: unknown): ProductivityResult => {
    const res = productivity.fireReminder(db.getSetting(STORAGE_KEY, null), id);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    return { ok: true, snapshot: res.snapshot };
  });

  ipcMain.handle('productivity:delete-reminder', (_event, id: unknown): ProductivityResult => {
    const res = productivity.deleteReminder(db.getSetting(STORAGE_KEY, null), id);
    if (!res.ok) return res;
    db.setSetting(STORAGE_KEY, res.state);
    return { ok: true, snapshot: res.snapshot };
  });
}
