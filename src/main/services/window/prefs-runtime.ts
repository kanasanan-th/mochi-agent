import { app } from 'electron';
import type { SlimeDatabase } from '../../repositories/database.repository';
import type { Prefs } from '../../../shared/prefs';
import { applyAll, loadPrefs, updatePrefs, type PrefsEffects, type UpdateResult } from '../prefs.service';
import { state } from './state';
import { loginOptions, rebuildTrayMenu, registerHotkeys, startsWithWindows } from './tray';

/* Connects the preferences to the real window, tray, login item and global shortcuts. */
let db: SlimeDatabase | null = null;
let current: Prefs | null = null;

const effects: PrefsEffects = {
  setAlwaysOnTop: (on) => {
    const win = state.mainWindow;
    if (!win || win.isDestroyed()) return;
    if (on) win.setAlwaysOnTop(true, 'screen-saver');
    else win.setAlwaysOnTop(false);
  },
  setSkipTaskbar: (skip) => state.mainWindow?.setSkipTaskbar(skip),
  setOpenAtLogin: (on) => {
    try {
      app.setLoginItemSettings({ openAtLogin: on, ...loginOptions() });
    } catch {
      /* the system refused; the next read shows what is really set */
    }
  },
  registerHotkeys: (chat, shot) => registerHotkeys(chat, shot),
  refreshTray: () => rebuildTrayMenu()
};

const store = () => {
  if (!db) throw new Error('preferences are not ready');
  const d = db;
  return {
    get: <T>(key: string, fallback: T) => d.getSetting<T>(key, fallback),
    set: (key: string, value: unknown) => d.setSetting(key, value)
  };
};

/* Loads the stored preferences and applies them; call once the window exists. */
export function initPrefs(database: SlimeDatabase): Prefs {
  db = database;
  current = loadPrefs(store(), startsWithWindows());
  applyAll(current, effects);
  state.changePrefs = (patch) => {
    const res = changePrefs(patch);
    state.mainWindow?.webContents.send('prefs:changed', res.prefs);
  };
  return current;
}

/* The preferences as they are now (read the login item again: Windows may have changed it). */
export function getPrefs(): Prefs {
  if (!db) throw new Error('preferences are not ready');
  current = loadPrefs(store(), startsWithWindows());
  return current;
}

export function changePrefs(patch: unknown): UpdateResult {
  const res = updatePrefs(store(), getPrefs(), patch, effects);
  current = res.prefs;
  return res;
}

/* Read before the window exists: whether to start hidden. */
export function startsHidden(database: SlimeDatabase): boolean {
  const stored = database.getSetting<unknown>('prefs', null);
  return typeof stored === 'object' && stored !== null && (stored as { startHidden?: unknown }).startHidden === true;
}
