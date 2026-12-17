/* Loads, checks, stores and applies the user's preferences. What each preference does to the window, the tray, the
   login item and the global shortcuts is handed in as `PrefsEffects`, so this file holds the rules and nothing here
   needs Electron. */
import { DEFAULT_PREFS, sameAccelerator, sanitizePrefs, type Prefs } from '../../shared/prefs';

export const PREFS_KEY = 'prefs';

export interface PrefsStore {
  get<T>(key: string, fallback: T): T | null;
  set(key: string, value: unknown): void;
}

export interface HotkeyResult {
  chat: boolean;
  shot: boolean;
}

export interface PrefsEffects {
  setAlwaysOnTop(on: boolean): void;
  setSkipTaskbar(skip: boolean): void;
  setOpenAtLogin(on: boolean): void;
  /* Drops the current global shortcuts and registers these; says which ones the system accepted. */
  registerHotkeys(chat: string, shot: string): HotkeyResult;
  refreshTray(): void;
}

export interface UpdateResult {
  prefs: Prefs;
  /* Why part of the change was not applied, or null. Other parts of the same change still were. */
  error: string | null;
}

/* The stored prefs. Before this existed, the taskbar choice lived under "skip_taskbar": it is still honoured. */
export function loadPrefs(store: PrefsStore, osOpenAtLogin: boolean): Prefs {
  const stored = store.get<unknown>(PREFS_KEY, null);
  const legacySkip = store.get<unknown>('skip_taskbar', null);
  const base: Prefs = {
    ...DEFAULT_PREFS,
    showInTaskbar: typeof legacySkip === 'boolean' ? !legacySkip : DEFAULT_PREFS.showInTaskbar
  };
  const prefs = sanitizePrefs(stored, base);
  /* The system is the truth for "start with Windows": the tray menu or Windows settings may have changed it. */
  return { ...prefs, openAtLogin: osOpenAtLogin };
}

/* Applies everything once, at startup (taskbar and always-on-top are also set when the window is created). */
export function applyAll(prefs: Prefs, fx: PrefsEffects): void {
  fx.setAlwaysOnTop(prefs.alwaysOnTop);
  fx.setSkipTaskbar(!prefs.showInTaskbar);
  fx.registerHotkeys(prefs.hotkeyChat, prefs.hotkeyShot);
}

export function updatePrefs(store: PrefsStore, current: Prefs, patch: unknown, fx: PrefsEffects): UpdateResult {
  let next = sanitizePrefs(patch, current);
  let error: string | null = null;

  const hotkeysChanged = next.hotkeyChat !== current.hotkeyChat || next.hotkeyShot !== current.hotkeyShot;
  if (hotkeysChanged) {
    if (sameAccelerator(next.hotkeyChat, next.hotkeyShot)) {
      error = 'The two shortcuts use the same keys';
      next = { ...next, hotkeyChat: current.hotkeyChat, hotkeyShot: current.hotkeyShot };
    } else {
      const got = fx.registerHotkeys(next.hotkeyChat, next.hotkeyShot);
      if (!got.chat || !got.shot) {
        /* The system refused (another app owns the keys): put the old ones back so Mochi is never left without. */
        fx.registerHotkeys(current.hotkeyChat, current.hotkeyShot);
        error = `${!got.chat ? next.hotkeyChat : next.hotkeyShot} is already used by another app`;
        next = { ...next, hotkeyChat: current.hotkeyChat, hotkeyShot: current.hotkeyShot };
      }
    }
  }

  if (next.alwaysOnTop !== current.alwaysOnTop) fx.setAlwaysOnTop(next.alwaysOnTop);
  if (next.showInTaskbar !== current.showInTaskbar) fx.setSkipTaskbar(!next.showInTaskbar);
  if (next.openAtLogin !== current.openAtLogin) fx.setOpenAtLogin(next.openAtLogin);
  if (JSON.stringify(next) !== JSON.stringify(current)) fx.refreshTray();

  store.set(PREFS_KEY, next);
  /* Keep the older key in step, for anything that still reads it. */
  store.set('skip_taskbar', !next.showInTaskbar);
  return { prefs: next, error };
}
