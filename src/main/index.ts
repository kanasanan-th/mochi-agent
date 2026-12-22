import path from 'path';
import { app, globalShortcut } from 'electron';
import { SlimeDatabase } from './repositories/database.repository';
import { snapshots } from './services/cli-runner.service';
import { registerAllIpc } from './ipc';
import { initWorktrees, sweepWorktrees } from './services/git-worktree.service';
import {
  createTray,
  createWindow,
  initWindowService,
  restoreWindowPreferences,
  showRunningInstance,
  watchDisplays
} from './services/window.service';
import { initPrefs } from './services/window/prefs-runtime';

/* End-to-end tests point the app at a throw-away data folder so they never touch the real database. */
const dataDirOverride = process.env.MOCHI_USER_DATA;
if (dataDirOverride) app.setPath('userData', dataDirOverride);

const db = new SlimeDatabase();
initWindowService(db);

async function startApp(): Promise<void> {
  await db.init(path.join(app.getPath('userData'), 'slime-pet.sqlite'));
  restoreWindowPreferences();
  snapshots.init(app.getPath('userData'));
  initWorktrees(app.getPath('userData'));
  void sweepWorktrees();
  registerAllIpc({ db });
  createWindow();
  createTray();
  initPrefs(db);
  watchDisplays();
}

/* Only one Mochi at a time: two copies would overwrite each other's database.
   Starting it again shows the running one instead. */
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showRunningInstance);
  /* the same id as the installer's, so the taskbar groups Mochi's windows under its own icon */
  app.setAppUserModelId('com.mochi.slimepet');
  app.whenReady().then(startApp);
}

app.on('will-quit', () => globalShortcut.unregisterAll());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
