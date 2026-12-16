import { ipcMain } from 'electron';
import type { IpcDeps } from './types';
import * as progression from '../services/progression.service';
import { asRecord } from '../validation/ipc-input';
import type { PrefsPatch } from '../types/progression.types';

/* RPG progression and preferences. */
export function registerProgressionIpc({ db }: IpcDeps): void {
  ipcMain.handle('progression:update-prefs', (_event, patch: unknown) => {
    const res = progression.updatePrefs(db.getSetting('progression', null), asRecord(patch) as PrefsPatch);
    db.setSetting('progression', res.state);
    return res.ui;
  });

  ipcMain.handle('progression:herb', () => {
    const res = progression.recordHerbGather(db.getSetting('progression', null));
    if (!res.cooledDown) db.setSetting('progression', res.state);
    return {
      progression: res.ui,
      xpGain: res.xpGain,
      leveledUp: res.leveledUp,
      evolved: res.evolved,
      rank: res.rank || res.ui.rank,
      cooledDown: res.cooledDown,
      achievements: res.achievements || []
    };
  });

  // Monsters beaten, skills cast, treats eaten...: the renderer batches them.
  ipcMain.handle('progression:events', (_event, events: unknown) => {
    const res = progression.recordEvents(db.getSetting('progression', null), events);
    db.setSetting('progression', res.state);
    return {
      progression: res.ui,
      xpGain: res.xpGain,
      leveledUp: res.leveledUp,
      evolved: res.evolved,
      rank: res.rank,
      achievements: res.achievements
    };
  });
}
