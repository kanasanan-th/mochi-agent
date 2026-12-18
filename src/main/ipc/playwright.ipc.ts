import path from 'node:path';
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import type { IpcDeps } from './types';
import type { PwEvent } from '../../shared/types/playwright';
import { PlaywrightAuthStore } from '../services/playwright/auth-store.service';
import { PlaywrightLoginSessionService } from '../services/playwright/login-session.service';
import { PlaywrightRunnerService } from '../services/playwright/runner.service';
import { detectPlaywrightRuntime, syncProjectTests } from '../services/playwright/runtime.service';

function broadcastPwEvent(event: PwEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('pw:event', event);
    }
  }
}

function asProjectPath(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/* Playwright Testing IPC: runtime detection, project test sync, encrypted auth profiles, login & video replay. */
export function registerPlaywrightIpc(_deps: IpcDeps): void {
  const userData = app.getPath('userData');
  const authStore = new PlaywrightAuthStore({ baseDir: path.join(userData, 'pw-profiles') });
  const loginService = new PlaywrightLoginSessionService(authStore, (state) => {
    broadcastPwEvent({ type: 'login', state });
  });
  const runner = new PlaywrightRunnerService({
    artifactsDir: path.join(userData, 'pw-artifacts'),
    authStore,
    onLog: (runId, text) => broadcastPwEvent({ type: 'log', runId, text })
  });

  ipcMain.handle('pw:detect-runtime', (_event, projectPath: unknown) => {
    return detectPlaywrightRuntime(asProjectPath(projectPath) || undefined);
  });

  ipcMain.handle('pw:sync-project', (_event, projectPath: unknown) => {
    return syncProjectTests(asProjectPath(projectPath));
  });

  ipcMain.handle('pw:list-profiles', (_event, projectPath: unknown) => {
    const p = asProjectPath(projectPath);
    return p ? authStore.listProfiles(p) : [];
  });

  ipcMain.handle('pw:save-profile', (_event, payload: unknown) => {
    if (!isRecord(payload)) return { ok: false, error: 'Invalid payload' };
    const p = asProjectPath(payload.projectPath);
    if (!p) return { ok: false, error: 'Project path is required' };
    return authStore.saveProfile(p, payload.profile);
  });

  ipcMain.handle('pw:delete-profile', (_event, payload: unknown) => {
    if (!isRecord(payload)) return { ok: false, error: 'Invalid payload' };
    const p = asProjectPath(payload.projectPath);
    if (!p) return { ok: false, error: 'Project path is required' };
    return authStore.deleteProfile(p, String(payload.profileId ?? ''));
  });

  ipcMain.handle('pw:get-login-state', () => loginService.getState());

  ipcMain.handle('pw:start-login', (_event, payload: unknown) => {
    if (!isRecord(payload)) return { ok: false, error: 'Invalid payload' };
    const p = asProjectPath(payload.projectPath);
    if (!p) return { ok: false, error: 'Project path is required' };
    return loginService.startLogin(p, String(payload.profileId ?? ''));
  });

  ipcMain.handle('pw:finish-login', () => loginService.finishLogin());

  ipcMain.handle('pw:cancel-login', () => loginService.cancelLogin());

  ipcMain.handle('pw:clear-session', (_event, payload: unknown) => {
    if (!isRecord(payload)) return { ok: false, error: 'Invalid payload' };
    const p = asProjectPath(payload.projectPath);
    if (!p) return { ok: false, error: 'Project path is required' };
    return authStore.clearSession(p, String(payload.profileId ?? ''));
  });

  ipcMain.handle('pw:run', async (_event, payload: unknown) => {
    const result = await runner.run(payload);
    broadcastPwEvent({ type: 'result', result });
    return result;
  });

  ipcMain.handle('pw:stop', () => runner.stop());

  ipcMain.handle('pw:read-video', (_event, payload: unknown) => {
    if (!isRecord(payload)) return { ok: false, error: 'Invalid payload' };
    return runner.readVideoArtifact(String(payload.runId ?? ''), String(payload.videoId ?? ''));
  });

  ipcMain.handle('pw:open-video-external', async (_event, payload: unknown) => {
    if (!isRecord(payload)) return { ok: false, error: 'Invalid payload' };
    const filePath = runner.getVideoFilePath(String(payload.runId ?? ''), String(payload.videoId ?? ''));
    if (!filePath) return { ok: false, error: 'Video file not found' };
    const err = await shell.openPath(filePath);
    return err ? { ok: false, error: err } : { ok: true };
  });
}
