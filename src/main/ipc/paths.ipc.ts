import { ipcMain } from 'electron';
import { resolveWorkspace } from '../services/cli-runner.service';
import { resolvePaths, searchPaths, type PathEntry, type ResolvedPath } from '../services/workspace-files.service';
import { asRecord, asString, isUsableDir } from '../validation/ipc-input';

/* Files and folders of the working folder for the "@" menu. The page sends the project and scope it shows; both are
   checked here, and nothing outside the working folder is ever listed. */
export function registerPathsIpc(): void {
  const workingFolder = (payload: unknown): { root: string | null; rest: Record<string, unknown> } => {
    const rest = asRecord(payload);
    const projectPath = rest.projectPath;
    if (!isUsableDir(projectPath)) return { root: null, rest };
    const ws = resolveWorkspace(projectPath, asString(rest.scopePath));
    return { root: ws.root ? ws.cwd : null, rest };
  };

  ipcMain.handle('project:search-paths', (_event, payload: unknown): { items: PathEntry[] } => {
    const { root, rest } = workingFolder(payload);
    if (!root) return { items: [] };
    return { items: searchPaths(root, asString(rest.query)) };
  });

  ipcMain.handle('project:resolve-paths', (_event, payload: unknown): { items: ResolvedPath[] } => {
    const { root, rest } = workingFolder(payload);
    if (!root) return { items: [] };
    return { items: resolvePaths(root, rest.paths) };
  });
}
