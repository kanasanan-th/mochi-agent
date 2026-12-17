import { ipcMain } from 'electron';
import type { Prefs } from '../../shared/prefs';
import { changePrefs, getPrefs } from '../services/window/prefs-runtime';

/* Settings: read the preferences, or change some. Every value is checked in the shared rules before it is used. */
export function registerPrefsIpc(): void {
  ipcMain.handle('prefs:get', (): Prefs => getPrefs());
  ipcMain.handle('prefs:set', (_event, patch: unknown): { prefs: Prefs; error: string | null } => changePrefs(patch));
}
