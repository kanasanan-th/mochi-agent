import fs from 'fs';
import path from 'path';
import { app, ipcMain } from 'electron';
import { resolveBinary } from '../libs/process';
import type { MochiWebPreset } from '../../shared/types/mcp-global';
import { addMcpServer, previewMcpAdd, removeMcpServer, toggleMcpServer } from '../services/mcp-global.service';
import type { SlimeDatabase } from '../repositories/database.repository';
import {
  auditSkill,
  deleteInstructionRule,
  deleteMcpServer,
  deletePluginBundle,
  deleteSkill,
  getPluginStudioState,
  saveAgentsMd,
  saveInstructionRule,
  saveMcpServer,
  savePluginBundle,
  saveSkill,
  syncCliInstructionPointers,
  toggleInstructionRule,
  togglePluginBundle
} from '../services/plugins.service';
import { asRecord, asString } from '../validation/ipc-input';

export function registerPluginsIpc(db: SlimeDatabase): void {
  ipcMain.handle('plugins:get-state', (_event, payload: unknown) => {
    const { projectPath } = asRecord(payload);
    return getPluginStudioState(db, asString(projectPath));
  });

  ipcMain.handle('plugins:save-skill', (_event, payload: unknown) => {
    const { draft, projectPath } = asRecord(payload);
    return saveSkill(draft, asString(projectPath));
  });

  ipcMain.handle('plugins:audit-skill', (_event, payload: unknown) => {
    const { draft, projectPath } = asRecord(payload);
    const d = asRecord(draft);
    return auditSkill(
      {
        name: asString(d.name) ?? '',
        description: asString(d.description) ?? '',
        body: asString(d.body) ?? '',
        scope: d.scope === 'user' ? 'user' : 'project',
        license: asString(d.license) ?? undefined,
        compatibility: asString(d.compatibility) ?? undefined,
        allowedTools: asString(d.allowedTools) ?? undefined
      },
      asString(projectPath)
    );
  });

  ipcMain.handle('plugins:delete-skill', (_event, payload: unknown) => {
    const { name, scope, projectPath } = asRecord(payload);
    return deleteSkill(name, scope, asString(projectPath));
  });

  ipcMain.handle('plugins:save-mcp', (_event, payload: unknown) => {
    const { draft, projectPath } = asRecord(payload);
    return saveMcpServer(draft, asString(projectPath));
  });

  /* Servers in a CLI's own configuration. Only the Plugin Studio form calls these: the agent's output never does. */
  ipcMain.handle('plugins:mcp-preview', (_event, payload: unknown) => {
    const { draft, projectPath } = asRecord(payload);
    return previewMcpAdd(draft, asString(projectPath));
  });

  ipcMain.handle('plugins:mcp-add', (_event, payload: unknown) => {
    const { draft, projectPath, command } = asRecord(payload);
    return addMcpServer(draft, asString(projectPath), command);
  });

  ipcMain.handle('plugins:mcp-remove', (_event, payload: unknown) => {
    const { agent, scope, name, projectPath } = asRecord(payload);
    return removeMcpServer(agent, scope, name, asString(projectPath));
  });

  /* The bundled mochi-web server (see services/web): a file that plain node runs. A packaged app keeps it unpacked,
     because node cannot read inside app.asar. */
  ipcMain.handle('plugins:mochi-web-preset', async (): Promise<MochiWebPreset> => {
    const inApp = path.join(app.getAppPath(), 'dist-electron', 'mochi-web-mcp.cjs');
    const script = inApp.includes('app.asar') ? inApp.replace('app.asar', 'app.asar.unpacked') : inApp;
    if (!fs.existsSync(script))
      return { ok: false, error: 'mochi-web-mcp.cjs was not found. Build the app first (npm run build:main).' };
    return {
      ok: true,
      name: 'mochi-web',
      command: 'node',
      args: [script],
      nodeFound: Boolean(await resolveBinary('node'))
    };
  });

  ipcMain.handle('plugins:mcp-toggle', (_event, payload: unknown) => {
    const { agent, name, enabled } = asRecord(payload);
    return toggleMcpServer(agent, name, enabled);
  });

  ipcMain.handle('plugins:delete-mcp', (_event, payload: unknown) => {
    const { name, projectPath } = asRecord(payload);
    return deleteMcpServer(name, asString(projectPath));
  });

  ipcMain.handle('plugins:save-instruction', (_event, payload: unknown) => {
    const { draft, projectPath } = asRecord(payload);
    return saveInstructionRule(db, draft, asString(projectPath));
  });

  ipcMain.handle('plugins:toggle-instruction', (_event, payload: unknown) => {
    const { id, enabled } = asRecord(payload);
    return toggleInstructionRule(db, id, Boolean(enabled));
  });

  ipcMain.handle('plugins:delete-instruction', (_event, payload: unknown) => {
    const { id } = asRecord(payload);
    return deleteInstructionRule(db, id);
  });

  ipcMain.handle('plugins:save-agents-md', (_event, payload: unknown) => {
    const { content, projectPath } = asRecord(payload);
    return saveAgentsMd(content, asString(projectPath));
  });

  ipcMain.handle('plugins:sync-cli-pointers', (_event, payload: unknown) => {
    const { projectPath } = asRecord(payload);
    return syncCliInstructionPointers(asString(projectPath));
  });

  ipcMain.handle('plugins:save-bundle', (_event, payload: unknown) => {
    const { draft, projectPath } = asRecord(payload);
    return savePluginBundle(draft, asString(projectPath));
  });

  ipcMain.handle('plugins:toggle-bundle', (_event, payload: unknown) => {
    const { id, enabled, projectPath } = asRecord(payload);
    return togglePluginBundle(db, id, Boolean(enabled), asString(projectPath));
  });

  ipcMain.handle('plugins:delete-bundle', (_event, payload: unknown) => {
    const { id, projectPath } = asRecord(payload);
    return deletePluginBundle(id, asString(projectPath));
  });
}
