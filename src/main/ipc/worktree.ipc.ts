import fs from 'fs';
import path from 'path';
import { ipcMain } from 'electron';
import { commitFiles, findEntry, pushBranch, remoteInfo, removeJobWorktree } from '../services/git-worktree.service';
import { evaluateGate, lastRunOf, runChecks } from '../services/job-checks.service';
import { detectPackageManager, installDependencies, installPlan } from '../services/worktree-setup.service';
import { cancelOp, isBusy } from '../services/worktree-ops.service';
import { POLICY_EXAMPLE, POLICY_FILE, loadPolicy } from '../services/policy.service';
import { asRecord, asString, errorMessage, isUsableDir } from '../validation/ipc-input';
import type {
  CheckRun,
  InstallResult,
  JobFolderInfo,
  PolicyStatus,
  WorktreeCommitData,
  WorktreePushData,
  WorktreeRemoteData,
  WorktreeResult
} from '../../shared/types/worktree';

/* The part of a check run the page needs (the fingerprint stays in the main process). */
const toShared = (r: {
  results: CheckRun['results'];
  changedScripts: string[];
  reviewed: boolean;
  at: number;
}): CheckRun => ({
  results: r.results,
  changedScripts: r.changedScripts,
  reviewed: r.reviewed,
  at: r.at
});

const MAX_FILES = 300;
const MAX_PATH = 500;
const TRAILER = '\n\nCreated with Mochi';

/* A job's own branch: commit the files the person chose, push it, find the pull request page, or throw the job away.
   The page only names a folder; the main side accepts only folders Mochi made itself (checked against its registry),
   and nothing is ever forced, amended or pushed to another branch. */
export function registerWorktreeIpc(): void {
  ipcMain.handle('worktree:commit', async (_event, payload: unknown): Promise<WorktreeResult<WorktreeCommitData>> => {
    try {
      const { path: dir, files, message } = asRecord(payload);
      const list = Array.isArray(files) ? files : [];
      if (
        list.length > MAX_FILES ||
        !list.every((f) => typeof f === 'string' && f.length > 0 && f.length <= MAX_PATH)
      ) {
        return { ok: false, error: 'invalid file list' };
      }
      const text = asString(message).trim();
      /* The policy of the project (read from the person's own folder, which the job cannot change) may require checks
         to have passed on exactly these files. */
      const entry = findEntry(asString(dir));
      if (entry) {
        const policy = loadPolicy(entry.root);
        if (policy.status === 'invalid')
          return { ok: false, error: `The project policy cannot be used: ${policy.error}` };
        const gate = await evaluateGate(entry.path, policy.policy.requireChecks);
        if (!gate.ok) return { ok: false, error: gate.reason };
      }
      const r = await commitFiles(asString(dir), list as string[], text ? `${text}${TRAILER}` : '');
      return r.ok ? { ok: true, commit: r.commit, files: r.files } : r;
    } catch (err) {
      return { ok: false, error: errorMessage(err) };
    }
  });

  /* What can be done in a job folder right now: the install command, the required checks and whether a commit is allowed. */
  ipcMain.handle('worktree:info', async (_event, payload: unknown): Promise<JobFolderInfo | { error: string }> => {
    try {
      const entry = findEntry(asString(asRecord(payload).path));
      if (!entry) return { error: 'this folder was not created by Mochi' };
      const d = detectPackageManager(entry.path);
      const policy = loadPolicy(entry.root);
      const required = policy.status === 'ok' ? policy.policy.requireChecks : [];
      const run = lastRunOf(entry.path);
      const gate =
        policy.status === 'invalid'
          ? { ok: false as const, reason: `The project policy cannot be used: ${policy.error}` }
          : await evaluateGate(entry.path, required);
      return {
        install: d.ok
          ? { ok: true, display: installPlan(d, false).display, displayWithScripts: installPlan(d, true).display }
          : { ok: false, error: d.error },
        required,
        lastRun: run ? toShared(run) : null,
        busy: isBusy(entry.path),
        gate
      };
    } catch (err) {
      return { error: errorMessage(err) };
    }
  });

  ipcMain.handle('worktree:install', async (_event, payload: unknown): Promise<InstallResult> => {
    try {
      const { path: dir, allowScripts, acceptChanged } = asRecord(payload);
      const entry = findEntry(asString(dir));
      if (!entry) return { ok: false, error: 'this folder was not created by Mochi' };
      return await installDependencies(entry, {
        allowScripts: allowScripts === true,
        acceptChanged: acceptChanged === true
      });
    } catch (err) {
      return { ok: false, error: errorMessage(err) };
    }
  });

  ipcMain.handle(
    'worktree:run-checks',
    async (_event, payload: unknown): Promise<{ ok: true; run: CheckRun } | { ok: false; error: string }> => {
      try {
        const { path: dir, acceptChanged } = asRecord(payload);
        const entry = findEntry(asString(dir));
        if (!entry) return { ok: false, error: 'this folder was not created by Mochi' };
        const policy = loadPolicy(entry.root);
        if (policy.status === 'invalid')
          return { ok: false, error: `The project policy cannot be used: ${policy.error}` };
        const r = await runChecks(entry, policy.policy.requireChecks, { acceptChanged: acceptChanged === true });
        return r.ok ? { ok: true, run: toShared(r.run) } : r;
      } catch (err) {
        return { ok: false, error: errorMessage(err) };
      }
    }
  );

  ipcMain.handle('worktree:cancel', (_event, payload: unknown): { ok: boolean } => {
    const entry = findEntry(asString(asRecord(payload).path));
    return { ok: entry ? cancelOp(entry.path) : false };
  });

  ipcMain.handle('worktree:push', async (_event, payload: unknown): Promise<WorktreeResult<WorktreePushData>> => {
    try {
      const r = await pushBranch(asString(asRecord(payload).path));
      return r.ok ? { ok: true, branch: r.branch } : r;
    } catch (err) {
      return { ok: false, error: errorMessage(err) };
    }
  });

  ipcMain.handle('worktree:remote', async (_event, payload: unknown): Promise<WorktreeResult<WorktreeRemoteData>> => {
    try {
      const r = await remoteInfo(asString(asRecord(payload).path));
      return r.ok ? { ok: true, ...r.info } : r;
    } catch (err) {
      return { ok: false, error: errorMessage(err) };
    }
  });

  ipcMain.handle('worktree:discard', async (_event, payload: unknown): Promise<WorktreeResult> => {
    try {
      return await removeJobWorktree(asString(asRecord(payload).path));
    } catch (err) {
      return { ok: false, error: errorMessage(err) };
    }
  });

  ipcMain.handle('policy:status', (_event, payload: unknown): PolicyStatus => {
    const { projectPath } = asRecord(payload);
    const empty: PolicyStatus = {
      status: 'none',
      protectedPaths: [],
      blockedCommands: [],
      requireWorktree: false,
      requireChecks: [],
      file: POLICY_FILE
    };
    if (!isUsableDir(projectPath)) return empty;
    const s = loadPolicy(projectPath);
    return {
      status: s.status,
      ...(s.status === 'invalid' ? { error: s.error } : {}),
      protectedPaths: s.policy.protectedPaths,
      blockedCommands: s.policy.blockedCommands,
      requireWorktree: s.policy.requireWorktree,
      requireChecks: s.policy.requireChecks,
      file: POLICY_FILE
    };
  });

  /* Writes an example only when there is no policy file yet; an existing file is never overwritten. */
  ipcMain.handle('policy:create-example', (_event, payload: unknown): WorktreeResult => {
    try {
      const { projectPath } = asRecord(payload);
      if (!isUsableDir(projectPath)) return { ok: false, error: 'choose a project folder first' };
      const file = path.join(projectPath, POLICY_FILE);
      if (fs.existsSync(file)) return { ok: false, error: 'a policy file already exists' };
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, POLICY_EXAMPLE, { flag: 'wx' });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: errorMessage(err) };
    }
  });
}
