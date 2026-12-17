import { ipcMain } from 'electron';
import type { IpcDeps } from './types';
import { snapshots } from '../services/cli-runner.service';
import { emitLogToRenderer } from '../services/window.service';
import { asId, asRecord, asString, errorMessage } from '../validation/ipc-input';
import type { FileChange, Message } from '../types/database.types';

/* What a snapshot needs to diff or revert, read from the untrusted stored JSON. */
interface RecordedChanges {
  root: string;
  before: string;
  after: string;
  files: FileChange[];
}

const NO_CHANGES = 'No recorded changes for this reply';

/* Changed files of an agent reply: diff and undo. */
export function registerChangesIpc({ db }: IpcDeps): void {
  const changesOf = (messageId: unknown): { msg: Message; changes: RecordedChanges } => {
    const id = asId(messageId);
    const msg = id === null ? null : db.getMessage(id);
    const stored = msg?.changes;
    if (!msg || !stored?.files?.length) throw new Error(NO_CHANGES);
    const { root, before, after } = stored;
    if (typeof root !== 'string' || typeof before !== 'string' || typeof after !== 'string') {
      throw new Error(NO_CHANGES);
    }
    return { msg, changes: { root, before, after, files: stored.files } };
  };

  ipcMain.handle('changes:diff', async (_event, payload: unknown) => {
    try {
      const { messageId, file } = asRecord(payload);
      const { changes } = changesOf(messageId);
      if (typeof file !== 'string' || !changes.files.some((f) => f.path === file)) return { error: 'Unknown file' };
      const diff = await snapshots.fileDiff(changes.root, changes.before, changes.after, file);
      return { diff };
    } catch (err) {
      return { error: errorMessage(err) };
    }
  });

  /* Reverts one file or all of them. A file edited again since the job is
     reported as a conflict and left alone unless `force` is set. */
  ipcMain.handle('changes:revert', async (_event, payload: unknown) => {
    try {
      const { messageId, files, force = false } = asRecord(payload);
      const { msg, changes } = changesOf(messageId);
      const picked = Array.isArray(files) ? files.filter((p): p is string => typeof p === 'string') : [];
      const wanted =
        files === 'all'
          ? changes.files.filter((f) => !f.reverted && f.revertible !== false)
          : changes.files.filter((f) => typeof f.path === 'string' && picked.includes(f.path));
      const result: { reverted: string[]; conflicts: string[]; errors: { path: string; message: string }[] } = {
        reverted: [],
        conflicts: [],
        errors: []
      };
      for (const f of wanted) {
        const filePath = asString(f.path);
        try {
          const r = await snapshots.revertFile(changes.root, changes.before, changes.after, filePath, {
            force: Boolean(force)
          });
          if ('conflict' in r) result.conflicts.push(filePath);
          else {
            f.reverted = true;
            result.reverted.push(filePath);
          }
        } catch (err) {
          result.errors.push({ path: filePath, message: errorMessage(err) });
        }
      }
      db.updateMessageChanges(msg.id, msg.changes);
      emitLogToRenderer({
        jobId: 0,
        level: 'warn',
        text: `reverted ${result.reverted.length} file(s)`,
        time: Date.now()
      });
      return { ...result, changes: msg.changes };
    } catch (err) {
      return { error: errorMessage(err) };
    }
  });
}
