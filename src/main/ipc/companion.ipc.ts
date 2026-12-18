import path from 'path';
import { clipboard, ipcMain } from 'electron';
import type { IpcDeps } from './types';
import * as gitInsights from '../services/git-insights.service';
import * as activeApp from '../services/active-app.service';
import { asRecord, isUsableDir } from '../validation/ipc-input';
import type { GitInsights } from '../types/git.types';

/* What the idle companion looks at: git state of the project and, only if the
   user opted in, the text currently on the clipboard (never stored here). */
export function registerCompanionIpc({ db }: IpcDeps): void {
  ipcMain.handle('companion:snapshot', async () => {
    const prefs = asRecord(db.getSetting<unknown>('companion', null));
    const projectPath = db.getSetting<unknown>('project_path', '');
    const out: { git: GitInsights; clipboardText: string; inMeeting: boolean } = {
      git: { isRepo: false },
      clipboardText: '',
      inMeeting: false
    };
    try {
      if (isUsableDir(projectPath)) out.git = await gitInsights.gatherGitInsights(path.resolve(projectPath));
    } catch {
      /* leave as not-a-repo */
    }
    if (prefs.clipboard === true) {
      try {
        out.clipboardText = (await clipboard.readText()).slice(0, 4000);
      } catch {
        /* clipboard busy */
      }
    }
    if (prefs.meetingWatch === true) {
      try {
        const res = await activeApp.detectActiveMeeting();
        out.inMeeting = res.inMeeting;
      } catch {
        out.inMeeting = false;
      }
    }
    return out;
  });
}
