import { BrowserWindow, screen } from 'electron';
import path from 'path';
import type { JobLog } from '../../types/chat.types';
import type { JobSnapshot } from '../../types/chat.types';
import { appIcon } from './app-icon';
import { getDb, WINDOW_WIDTH, state } from './state';
import { windowHeight, repaintTransparentWindow, getDefaultPosition, clampToDisplays, resolveLayout } from './geometry';

export function createWindow(): void {
  const savedX = getDb().getSetting<unknown>('window_x', null);
  const savedY = getDb().getSetting<unknown>('window_y', null);
  const saved = typeof savedX === 'number' && typeof savedY === 'number' ? clampToDisplays(savedX, savedY) : null;
  let pos: { x: number; y: number };
  let height = windowHeight();
  let width = WINDOW_WIDTH;
  if (saved) {
    const savedH = getDb().getSetting<unknown>('window_h', null);
    const savedW = getDb().getSetting<unknown>('window_w', null);
    const next = resolveLayout(
      saved.x,
      saved.y,
      getDb().getSetting<boolean>('layout_flipped', false) === true,
      typeof savedH === 'number' ? savedH : height,
      false,
      typeof savedW === 'number' ? savedW : width
    );
    pos = { x: next.x, y: next.y };
    height = next.height;
    width = next.width;
    state.layoutFlipped = next.flipped;
  } else {
    pos = getDefaultPosition();
    state.layoutFlipped = false;
  }
  getDb().setSetting('layout_flipped', state.layoutFlipped);
  state.curHeight = height;
  state.curWidth = width;

  const win = new BrowserWindow({
    width,
    height,
    x: pos.x,
    y: pos.y,
    title: '',
    transparent: true,
    frame: false,
    thickFrame: false,
    roundedCorners: false,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    focusable: true,
    alwaysOnTop: true,
    icon: appIcon(),
    skipTaskbar: getDb().getSetting<boolean>('skip_taskbar', true) !== false,
    show: false,
    backgroundColor: '#00000000',
    backgroundMaterial: 'none',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });
  state.mainWindow = win;

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });

  /* Rendered Markdown can contain links: they must never replace the pet UI
     or open new Electron windows. */
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    const current = state.mainWindow?.webContents.getURL();
    if (url !== current) event.preventDefault();
  });

  /* Only show once the first frame is painted, so no empty frame flashes up.
     Start hidden when it was left hidden: Mochi keeps working in the background. */
  win.once('ready-to-show', () => {
    if (state.petVisible) win.showInactive();
  });

  /* On Windows 11, focus transitions on a transparent frameless window can
     leave a stale DWM non-client strip at the top; repaint cleanly. */
  win.on('blur', repaintTransparentWindow);
  win.on('focus', repaintTransparentWindow);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  win.on('closed', () => {
    state.mainWindow = null;
    if (state.cursorTimer) {
      clearInterval(state.cursorTimer);
      state.cursorTimer = null;
    }
  });

  state.cursorTimer = setInterval(() => {
    const w = state.mainWindow;
    if (!w || w.isDestroyed() || w.webContents.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const bounds = w.getBounds();
    try {
      w.webContents.send('cursor:update', {
        cursorX: cursor.x,
        cursorY: cursor.y,
        winX: bounds.x,
        winY: bounds.y,
        winW: bounds.width,
        winH: bounds.height
      });
    } catch {
      // The page is reloading or closing; the next tick will try again.
    }
  }, 33);
}

export function emitLogToRenderer(entry: JobLog): void {
  const win = state.mainWindow;
  if (win && !win.isDestroyed()) win.webContents.send('agent:log', entry);
}

export function emitJobsToRenderer(jobs: JobSnapshot[]): void {
  const win = state.mainWindow;
  if (win && !win.isDestroyed()) win.webContents.send('agent:jobs', jobs);
}
