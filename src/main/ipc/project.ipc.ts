import path from 'path';
import { dialog, ipcMain } from 'electron';
import type { IpcDeps } from './types';
import { resolveWorkspace, listScopes } from '../services/cli-runner.service';
import { emitLogToRenderer, getLiveWindow } from '../services/window.service';
import { asRecord, asString, isUsableDir } from '../validation/ipc-input';

/* The project folder the agent may work in, and the scope inside it. */
export function registerProjectIpc({ db }: IpcDeps): void {
  const applyProject = (chosen: string) => {
    const recentProjects = db.addRecentProject(chosen);
    db.setSetting('scope_path', '');
    const scopes = listScopes(chosen);
    emitLogToRenderer({ jobId: 0, level: 'scope', text: `project ${chosen}`, time: Date.now() });
    return { projectPath: chosen, recentProjects, scopes };
  };

  ipcMain.handle('project:pick-folder', async () => {
    const options = { title: 'Choose project folder', properties: ['openDirectory' as const] };
    const win = getLiveWindow();
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (res.canceled || !res.filePaths?.[0]) return { canceled: true };
    return { canceled: false, ...applyProject(path.resolve(res.filePaths[0])) };
  });

  ipcMain.handle('project:set-folder', (_event, folderPath: unknown) => {
    if (!isUsableDir(folderPath)) return { error: 'Folder not found' };
    return applyProject(path.resolve(folderPath));
  });

  ipcMain.handle('project:set-scope', (_event, payload: unknown) => {
    const { projectPath, scopePath } = asRecord(payload);
    const ws = resolveWorkspace(asString(projectPath), asString(scopePath));
    db.setSetting('scope_path', ws.scope);
    emitLogToRenderer({
      jobId: 0,
      level: 'scope',
      text: `scope ${ws.scope || '(whole project)'}`,
      time: Date.now()
    });
    return { scopePath: ws.scope };
  });
}
