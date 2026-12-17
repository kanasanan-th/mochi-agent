import { app, Tray, Menu, nativeImage, globalShortcut, Notification, type NativeImage } from 'electron';
import { getDb, state, getLiveWindow } from './state';
import { resetWindowPosition } from './geometry';
import { appIcon } from './app-icon';
import type { HotkeyResult } from '../prefs.service';

export function createTrayIcon(): NativeImage {
  const icon = appIcon(32);
  if (icon) return icon;
  /* no icon file: draw a small pixel slime */
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" shape-rendering="crispEdges">
    <path d="M6 24h20v-4h2v-6h-2V10h-4V6h-4V4H14v2h-4v4H6v4H4v6h2z" fill="#8fd0f4"/>
    <path d="M10 10h4v2h-4z" fill="#ffffff"/>
    <path d="M10 18h4v2h-4zM18 18h4v2h-4z" fill="#27527f"/>
  </svg>`;
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  return nativeImage.createFromDataURL(dataUrl).resize({ width: 16, height: 16 });
}

// ---------------------------------------------------------------------------
/* Background mode: Mochi can be hidden completely (jobs keep running) and
   brought back from the tray, a hotkey, or a notification. */
// ---------------------------------------------------------------------------
export const loginOptions = (): Electron.Settings =>
  app.isPackaged ? {} : { path: process.execPath, args: [app.getAppPath()] };
export const startsWithWindows = (): boolean => {
  try {
    return app.getLoginItemSettings(loginOptions()).openAtLogin;
  } catch {
    return false;
  }
};

export function setPetVisible(visible: boolean, { openChat = false }: { openChat?: boolean } = {}): void {
  state.petVisible = visible;
  getDb().setSetting('pet_visible', visible);
  const win = state.mainWindow;
  if (win && !win.isDestroyed()) {
    if (visible) {
      win.showInactive();
      win.webContents.send('pet:visibility', true);
      if (openChat) win.webContents.send('tray:open-chat');
    } else {
      // Tell the renderer first so it stops its render loop while hidden.
      win.webContents.send('pet:visibility', false);
      win.hide();
    }
  }
  rebuildTrayMenu();
}

export function rebuildTrayMenu(): void {
  const tray = state.tray;
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    {
      label: 'Show Mochi',
      type: 'checkbox',
      checked: state.petVisible,
      accelerator: state.hotkeys.chat,
      registerAccelerator: false,
      click: () => setPetVisible(!state.petVisible, { openChat: !state.petVisible })
    },
    {
      label: 'Open chat',
      click: () => {
        if (!state.petVisible) setPetVisible(true, { openChat: true });
        else state.mainWindow?.webContents.send('tray:open-chat');
      }
    },
    { type: 'separator' },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: startsWithWindows(),
      click: (item) => state.changePrefs({ openAtLogin: item.checked })
    },
    {
      label: 'Show in taskbar',
      type: 'checkbox',
      checked: getDb().getSetting<boolean>('skip_taskbar', true) === false,
      click: (item) => state.changePrefs({ showInTaskbar: item.checked })
    },
    { label: 'Reset position', click: () => resetWindowPosition() },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]);
  tray.setContextMenu(menu);
}

export function createTray(): void {
  const tray = new Tray(createTrayIcon());
  state.tray = tray;
  tray.setToolTip(`Mochi (${state.hotkeys.chat.replace('CommandOrControl', 'Ctrl')} to show or hide)`);
  rebuildTrayMenu();
  // A click brings Mochi back, or opens / closes the chat when it is showing.
  tray.on('click', () => {
    if (!state.petVisible) setPetVisible(true, { openChat: true });
    else state.mainWindow?.webContents.send('tray:toggle-chat');
  });
}

/** Show or hide Mochi from anywhere. If another app owns a shortcut, the tray still works. */
export function registerHotkeys(chat: string = state.hotkeys.chat, shot: string = state.hotkeys.shot): HotkeyResult {
  globalShortcut.unregisterAll();
  const result: HotkeyResult = { chat: false, shot: false };
  try {
    result.chat = globalShortcut.register(chat, () =>
      setPetVisible(!state.petVisible, { openChat: !state.petVisible })
    );
  } catch {}
  // Default Ctrl+Alt+S: attach a screenshot of this screen to the next message.
  try {
    result.shot = globalShortcut.register(shot, async () => {
      const win = state.mainWindow;
      if (!win || win.isDestroyed()) return;
      const res = await state.captureForHotkey();
      if (!state.petVisible) setPetVisible(true);
      win.webContents.send('capture:attached', res);
    });
  } catch {}
  if (result.chat) state.hotkeys.chat = chat;
  if (result.shot) state.hotkeys.shot = shot;
  rebuildTrayMenu();
  return result;
}

/** Brings the running window back (a second launch of the app). */
export function showRunningInstance(): void {
  if (!getLiveWindow()) return;
  setPetVisible(true, { openChat: true });
}

// A finished job while Mochi is hidden: say so, and show Mochi on click.
export function notifyIfHidden(title: string, body: unknown): void {
  if (state.petVisible || !Notification.isSupported()) return;
  const n = new Notification({ title, body: String(body || '').slice(0, 160), silent: false });
  n.on('click', () => setPetVisible(true, { openChat: true }));
  n.show();
}
