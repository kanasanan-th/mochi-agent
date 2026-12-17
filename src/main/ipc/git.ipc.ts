import { ipcMain } from 'electron';
import type { IpcDeps } from './types';
import { listBranches, switchBranch, type BranchList, type SwitchResult } from '../services/git-branches.service';
import { startOfDay, sumActivityRows, type UsageTotals } from '../services/usage.service';
import { asRecord, isUsableDir } from '../validation/ipc-input';

/* The project's branches (to show and switch) and the day's token totals. Paths are checked here; the page never
   chooses what git runs: a switch only takes the name of an existing local branch. */
export function registerGitIpc({ db }: IpcDeps): void {
  ipcMain.handle('git:branches', async (_event, payload: unknown): Promise<BranchList> => {
    const { projectPath } = asRecord(payload);
    if (!isUsableDir(projectPath)) return { isRepo: false, current: '', detached: '', changed: 0, branches: [] };
    return listBranches(projectPath);
  });

  ipcMain.handle('git:switch-branch', async (_event, payload: unknown): Promise<SwitchResult> => {
    const { projectPath, branch } = asRecord(payload);
    if (!isUsableDir(projectPath)) return { ok: false, error: 'choose a project folder first' };
    return switchBranch(projectPath, branch);
  });

  ipcMain.handle('usage:today', (): UsageTotals => sumActivityRows(db.usageRowsSince(startOfDay(Date.now()))));
}
