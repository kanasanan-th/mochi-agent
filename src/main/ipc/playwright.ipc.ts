import crypto from 'node:crypto';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, nativeImage, shell } from 'electron';
import type { IpcDeps } from './types';
import type { PwEvent } from '../../shared/types/playwright';
import { PlaywrightAuthStore } from '../services/playwright/auth-store.service';
import { PlaywrightLoginSessionService } from '../services/playwright/login-session.service';
import { PlaywrightRunnerService } from '../services/playwright/runner.service';
import { detectPlaywrightRuntime, syncProjectTests } from '../services/playwright/runtime.service';
import { PwMcpBridge, setPwMcpBridge } from '../services/playwright/mcp-bridge.service';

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
    onLog: (runId, text) => broadcastPwEvent({ type: 'log', runId, text }),
    onProgress: (entry) => broadcastPwEvent({ type: 'progress', entry })
  });

  /* Questions to the user from the agent (running the whole suite): answered through pw:answer-permission. */
  const pendingPermissions = new Map<string, (allow: boolean) => void>();
  const askPermission = (title: string, detail: string): Promise<boolean> =>
    new Promise((resolve) => {
      if (pendingPermissions.size >= 5) return resolve(false);
      const id = `perm_${crypto.randomBytes(6).toString('hex')}`;
      const timer = setTimeout(() => {
        pendingPermissions.delete(id);
        resolve(false);
      }, 120_000);
      pendingPermissions.set(id, (allow) => {
        clearTimeout(timer);
        pendingPermissions.delete(id);
        resolve(allow);
      });
      broadcastPwEvent({ type: 'permission', id, title, detail });
    });

  /* Narrower and lighter pictures for the agent: a wide screenshot is cut to 1280 px; a picture that is still big as a
     PNG is sent as a JPEG. */
  const shrinkImage = (bytes: Buffer, maxWidth: number): { bytes: Buffer; mime: 'image/png' | 'image/jpeg' } | null => {
    try {
      let img = nativeImage.createFromBuffer(bytes);
      if (img.isEmpty()) return null;
      if (img.getSize().width > maxWidth) img = img.resize({ width: maxWidth, quality: 'good' });
      const png = img.toPNG();
      if (png.length <= 700_000) return { bytes: png, mime: 'image/png' };
      return { bytes: img.toJPEG(80), mime: 'image/jpeg' };
    } catch {
      return null;
    }
  };

  /* The Mochi Playwright MCP server for agents (see mcp-bridge.service for its safety rules). */
  const mcpBridge = new PwMcpBridge({
    sync: (projectPath) => syncProjectTests(projectPath),
    askPermission,
    readShot: (runId, shotId) => runner.readShotArtifact(runId, shotId),
    shrinkImage,
    runTest: async (req) => {
      const result = await runner.run(req, { source: 'agent' });
      broadcastPwEvent({ type: 'result', result });
      return result;
    }
  });
  void mcpBridge
    .start()
    .then(() => setPwMcpBridge(mcpBridge))
    .catch(() => setPwMcpBridge(null));

  /* A running test and an open login browser must not outlive the app. */
  app.on('before-quit', () => {
    runner.dispose();
    mcpBridge.stop();
    setPwMcpBridge(null);
    void loginService.cancelLogin();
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

  ipcMain.handle('pw:answer-permission', (_event, payload: unknown) => {
    if (!isRecord(payload)) return { ok: false };
    const answer = pendingPermissions.get(String(payload.id ?? ''));
    if (!answer) return { ok: false };
    answer(payload.allow === true);
    return { ok: true };
  });

  ipcMain.handle('pw:read-shot', (_event, payload: unknown) => {
    if (!isRecord(payload)) return { ok: false, error: 'Invalid payload' };
    return runner.readShotArtifact(String(payload.runId ?? ''), String(payload.shotId ?? ''));
  });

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
