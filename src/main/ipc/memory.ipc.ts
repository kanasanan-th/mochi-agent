import { ipcMain } from 'electron';
import type { IpcDeps } from './types';

/* Long-term memory. */
export function registerMemoryIpc({ db }: IpcDeps): void {
  ipcMain.handle('memory:list', () => ({
    enabled: db.getSetting<boolean>('memory_enabled', true) !== false,
    items: db.listAllMemories()
  }));
  ipcMain.handle('memory:delete', (_e, id: unknown) => {
    db.deleteMemory(Number(id));
    return db.listAllMemories();
  });
  ipcMain.handle('memory:clear', () => {
    db.clearMemories();
    return [];
  });
  ipcMain.handle('memory:set-enabled', (_e, on: unknown) => {
    db.setSetting('memory_enabled', Boolean(on));
    return Boolean(on);
  });
}
