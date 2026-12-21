import { ipcMain } from 'electron';
import * as tools from '../services/tools.service';
import { asRecord, asString, errorMessage, isUsableDir } from '../validation/ipc-input';

/* MCP servers, skills and custom commands the CLI can use. */
export function registerToolsIpc(): void {
  ipcMain.handle('tools:list', (_event, payload: unknown) => {
    const { provider, projectPath } = asRecord(payload);
    try {
      return tools.listTools(asString(provider), isUsableDir(projectPath) ? projectPath : null);
    } catch (err) {
      return { mcp: [], mcpSupported: false, skills: [], commands: [], warnings: [], error: errorMessage(err) };
    }
  });
}
