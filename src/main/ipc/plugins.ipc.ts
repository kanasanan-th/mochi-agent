import { ipcMain } from 'electron';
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
