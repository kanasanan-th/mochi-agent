import { ipcMain, shell } from 'electron';
import {
  getChatSizeInfo,
  getWindowPosition,
  moveWindow,
  resetWindowPosition,
  saveWindowPosition,
  setChatSize,
  setIgnoreMouse,
  settleWindow
} from '../services/window.service';
import { asFiniteNumber, asRecord } from '../validation/ipc-input';

/* Window position, chat size, mouse pass-through and opening links. */
export function registerWindowIpc(): void {
  ipcMain.on('window:set-ignore-mouse', (_event, ignore: unknown) => setIgnoreMouse(Boolean(ignore)));

  ipcMain.handle('window:get-position', () => getWindowPosition());

  ipcMain.on('window:set-position', (_event, payload: unknown) => {
    const { x, y } = asRecord(payload);
    const nx = asFiniteNumber(x);
    const ny = asFiniteNumber(y);
    if (nx !== null && ny !== null) moveWindow(nx, ny);
  });

  ipcMain.handle('window:save-position', (_event, payload: unknown) => {
    const { x, y } = asRecord(payload);
    const nx = asFiniteNumber(x);
    const ny = asFiniteNumber(y);
    return nx !== null && ny !== null ? saveWindowPosition(nx, ny) : settleWindow();
  });

  ipcMain.handle('window:reset-position', () => resetWindowPosition());

  ipcMain.handle('window:set-chat-size', (_event, payload: unknown) => {
    const { chatHeight, chatWidth, commit } = asRecord(payload);
    return setChatSize({ chatHeight, chatWidth, commit: Boolean(commit) });
  });

  ipcMain.handle('window:get-chat-limits', () => getChatSizeInfo());

  ipcMain.handle('shell:open-external', async (_event, url: unknown) => {
    let parsed: URL;
    try {
      parsed = new URL(String(url));
    } catch {
      return false;
    }
    if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) return false;
    await shell.openExternal(parsed.toString());
    return true;
  });
}
