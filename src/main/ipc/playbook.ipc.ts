import path from 'path';
import { ipcMain } from 'electron';
import * as playbookScaffold from '../services/playbook/scaffold.service';
import { errorMessage, isUsableDir } from '../validation/ipc-input';

/* Playbook: which project documents exist, and creating the missing ones from templates. */
export function registerPlaybookIpc(): void {
  ipcMain.handle('playbook:docs-status', (_event, projectPath: unknown) => {
    if (!isUsableDir(projectPath)) return { error: 'Choose a project folder first', docs: [], pointers: [] };
    return playbookScaffold.docsStatus(path.resolve(projectPath));
  });

  ipcMain.handle('playbook:scaffold-docs', (_event, projectPath: unknown) => {
    if (!isUsableDir(projectPath)) return { error: 'Choose a project folder first' };
    try {
      return playbookScaffold.scaffoldDocs(path.resolve(projectPath), {
        templatesDir: path.join(__dirname, 'templates'),
        name: path.basename(path.resolve(projectPath))
      });
    } catch (err) {
      return { error: errorMessage(err) };
    }
  });
}
