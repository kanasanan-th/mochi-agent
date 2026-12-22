import { BrowserWindow, ipcMain } from 'electron';
import { answerHelperRun, setHelperPublisher } from '../services/helpers';
import { notifyIfHidden } from '../services/window.service';
import { parseHelperAnswer } from '../validation/helpers.validation';

/* Read-only helpers: the state of a group goes to the chat, the user's decisions come back. */
export function registerHelpersIpc(): void {
  let lastAsked: number | null = null;
  setHelperPublisher((view) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('helpers:event', view);
    }
    if (view.deadline !== null && view.deadline !== lastAsked)
      notifyIfHidden('Mochi รอคำตอบเรื่องผู้ช่วย', view.question?.text ?? view.reason);
    lastAsked = view.deadline;
  });
  ipcMain.handle('helpers:answer', (_event, payload: unknown) => {
    const answer = parseHelperAnswer(payload);
    return { ok: answer !== null && answerHelperRun(answer) };
  });
}
