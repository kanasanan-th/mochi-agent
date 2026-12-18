import type { IpcDeps } from './types';
import { registerChangesIpc } from './changes.ipc';
import { registerCaptureIpc } from './capture.ipc';
import { registerChatIpc } from './chat.ipc';
import { registerCompanionIpc } from './companion.ipc';
import { registerMemoryIpc } from './memory.ipc';
import { registerPathsIpc } from './paths.ipc';
import { registerGitIpc } from './git.ipc';
import { registerPrefsIpc } from './prefs.ipc';
import { registerPlaybookIpc } from './playbook.ipc';
import { registerPlaywrightIpc } from './playwright.ipc';
import { registerPluginsIpc } from './plugins.ipc';
import { registerProductivityIpc } from './productivity.ipc';
import { registerProgressionIpc } from './progression.ipc';
import { registerProjectIpc } from './project.ipc';
import { registerSessionsIpc } from './sessions.ipc';
import { registerToolsIpc } from './tools.ipc';
import { registerWindowIpc } from './window.ipc';

export function registerAllIpc(deps: IpcDeps): void {
  registerSessionsIpc(deps);
  registerPlaybookIpc();
  registerCompanionIpc(deps);
  registerProjectIpc(deps);
  registerPathsIpc();
  registerGitIpc(deps);
  registerPrefsIpc();
  registerChatIpc(deps);
  registerMemoryIpc(deps);
  registerToolsIpc();
  registerCaptureIpc();
  registerChangesIpc(deps);
  registerWindowIpc();
  registerProgressionIpc(deps);
  registerProductivityIpc(deps);
  registerPluginsIpc(deps.db);
  registerPlaywrightIpc(deps);
}
