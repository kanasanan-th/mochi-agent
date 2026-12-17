import {
  app,
  BrowserWindow,
  screen,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  Notification,
  type NativeImage,
  type Rectangle
} from 'electron';
import path from 'path';
import type { SlimeDatabase } from '../repositories/database.repository';
import type { LayoutResult } from '../types/layout.types';
import type { JobLog, JobSnapshot } from '../types/chat.types';
import * as layout from './layout.service';

const WINDOW_WIDTH = 560;
const MIN_WINDOW_WIDTH = 460;
const PREFERRED_HEIGHT = 740;

// ---------------------------------------------------------------------------
/* Layout orientation. Normally the slime sits at the bottom of the window with
   the chat and speech bubble above it. When the slime is placed too close to
   the top of the screen there is no room above, so the layout flips: slime at
   the top of the window, chat and bubble below. The slime itself never moves. */
// ---------------------------------------------------------------------------
const SLIME_ZONE = 200; // slime canvas height
const MIN_CHAT_HEIGHT = 260; // the chat never gets shorter than this
const CHAT_EXTRA = 224; // window height minus chat height: slime area and margins
const CHAT_SIDE = 32; // window width minus chat width: the margins either side
const MAX_WINDOW_WIDTH = 1100;

const HOTKEY = 'CommandOrControl+Alt+M';
const SHOT_HOTKEY = 'CommandOrControl+Alt+S';

export interface ChatSizeInfo {
  chatHeight: number | null;
  chatWidth: number | null;
  windowHeight: number;
  windowWidth: number;
  flipped: boolean;
  minHeight: number;
  maxHeight: number;
  minWidth: number;
  maxWidth: number;
  defaultHeight: number;
  defaultWidth: number;
}

export interface ChatSizeRequest {
  chatHeight?: unknown;
  chatWidth?: unknown;
  commit?: boolean;
}

export type HotkeyCapture = () => Promise<unknown>;

/* The one copy of the window's mutable state. */
interface WindowState {
  mainWindow: BrowserWindow | null;
  tray: Tray | null;
  cursorTimer: ReturnType<typeof setInterval> | null;
  petVisible: boolean;
  layoutFlipped: boolean;
  /* The size the window is supposed to have. Windows can change a window's size
     by a few pixels when it crosses between displays with different scaling, so
     the real size is never trusted and is always set back to this. */
  curHeight: number | null;
  curWidth: number;
  /* What the user chose for the chat panel (null = the default size). The height
     may be more than fits above the slime: the chat then covers the slime area. */
  userChatHeight: number | null;
  userChatWidth: number | null;
  captureForHotkey: HotkeyCapture;
}

const state: WindowState = {
  mainWindow: null,
  tray: null,
  cursorTimer: null,
  petVisible: true,
  layoutFlipped: false,
  curHeight: null,
  curWidth: WINDOW_WIDTH,
  userChatHeight: null,
  userChatWidth: null,
  captureForHotkey: async () => ({ error: 'not ready' })
};

let db: SlimeDatabase;

export function initWindowService(database: SlimeDatabase): void {
  db = database;
}

/** The window if it still exists, otherwise null. */
export function getLiveWindow(): BrowserWindow | null {
  const win = state.mainWindow;
  return win && !win.isDestroyed() ? win : null;
}

export const isPetVisible = (): boolean => state.petVisible;

export function setCaptureForHotkey(fn: HotkeyCapture): void {
  state.captureForHotkey = fn;
}

export const isLayoutFlipped = (): boolean => state.layoutFlipped;

function currentWorkArea(): Rectangle {
  const win = state.mainWindow;
  if (win && !win.isDestroyed()) {
    const b = win.getBounds();
    return screen.getDisplayNearestPoint({
      x: Math.round(b.x + b.width / 2),
      y: Math.round(b.y + b.height / 2)
    }).workArea;
  }
  return screen.getPrimaryDisplay().workArea;
}

function windowHeight(area: Rectangle = screen.getPrimaryDisplay().workArea): number {
  return Math.min(PREFERRED_HEIGHT, area.height - 16);
}

function repaintTransparentWindow(): void {
  const win = state.mainWindow;
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  win.webContents.invalidate();
}

function createTrayIcon(): NativeImage {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" shape-rendering="crispEdges">
    <path d="M6 24h20v-4h2v-6h-2V10h-4V6h-4V4H14v2h-4v4H6v4H4v6h2z" fill="#8fd0f4"/>
    <path d="M10 10h4v2h-4z" fill="#ffffff"/>
    <path d="M10 18h4v2h-4zM18 18h4v2h-4z" fill="#27527f"/>
  </svg>`;
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  return nativeImage.createFromDataURL(dataUrl).resize({ width: 16, height: 16 });
}

function getDefaultPosition(): { x: number; y: number } {
  const display = screen.getPrimaryDisplay();
  const { width, height, x, y } = display.workArea;
  const h = windowHeight();
  return {
    x: Math.round(x + width - WINDOW_WIDTH - 20),
    y: Math.round(y + height - h - 4)
  };
}

function clampToDisplays(x: number, y: number): { x: number; y: number } | null {
  const h = windowHeight();
  const visible = screen.getAllDisplays().some((d) => {
    const b = d.workArea;
    return x + WINDOW_WIDTH > b.x + 60 && x < b.x + b.width - 60 && y + h > b.y + 60 && y < b.y + b.height - 60;
  });
  return visible ? { x: Math.round(x), y: Math.round(y) } : null;
}

const exactBounds = (x: number, y: number, height: number, width: number = state.curWidth): Rectangle => ({
  x: Math.round(x),
  y: Math.round(y),
  width: Math.round(width),
  height: Math.round(height)
});

const maxChatHeight = (): number => Math.max(MIN_CHAT_HEIGHT, currentWorkArea().height - 2 * 16);
const maxChatWidth = (): number =>
  Math.max(MIN_WINDOW_WIDTH - CHAT_SIDE, Math.min(MAX_WINDOW_WIDTH, currentWorkArea().width) - CHAT_SIDE);
const clampNum = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);
const preferredHeight = (): number =>
  typeof state.userChatHeight === 'number'
    ? CHAT_EXTRA + clampNum(state.userChatHeight, MIN_CHAT_HEIGHT, maxChatHeight())
    : windowHeight(currentWorkArea());
const preferredWidth = (): number =>
  typeof state.userChatWidth === 'number'
    ? CHAT_SIDE + clampNum(state.userChatWidth, MIN_WINDOW_WIDTH - CHAT_SIDE, maxChatWidth())
    : WINDOW_WIDTH;

/* Picks the display the slime is on and lets layout.service decide where the
   window goes, how big it is and which way round it is. */
function resolveLayout(
  x: number,
  y: number,
  flipped: boolean,
  height: number = windowHeight(),
  lockFlip = false,
  width: number = state.curWidth
): LayoutResult {
  const slimeTop = layout.slimeTopFor(y, flipped, height, SLIME_ZONE);
  const area = screen.getDisplayNearestPoint({
    x: Math.round(x + width / 2),
    y: Math.round(slimeTop + SLIME_ZONE / 2)
  }).workArea;
  return layout.resolveLayout({
    x,
    y,
    flipped,
    height,
    preferred: preferredHeight(),
    lockFlip,
    minHeight: SLIME_ZONE + MIN_CHAT_HEIGHT,
    width,
    preferredWidth: preferredWidth(),
    minWidth: MIN_WINDOW_WIDTH,
    maxWidth: MAX_WINDOW_WIDTH,
    zone: SLIME_ZONE,
    area
  });
}

function setLayoutFlipped(flipped: boolean): void {
  if (state.layoutFlipped === flipped) return;
  state.layoutFlipped = flipped;
  db.setSetting('layout_flipped', flipped);
  const win = state.mainWindow;
  if (win && !win.isDestroyed()) win.webContents.send('layout:flip', flipped);
}

// Re-checks the current window position, flips the layout if needed and saves it.
export function settleWindow(): LayoutResult | null {
  const win = state.mainWindow;
  if (!win || win.isDestroyed()) return null;
  const b = win.getBounds();
  const next = resolveLayout(b.x, b.y, state.layoutFlipped, state.curHeight || b.height, false, state.curWidth);
  setLayoutFlipped(next.flipped);
  state.curHeight = next.height;
  state.curWidth = next.width;
  win.setBounds(exactBounds(next.x, next.y, next.height, next.width), false);
  // Repaint: a window that changed display can keep a stale, unpainted strip.
  repaintTransparentWindow();
  db.setSetting('window_x', next.x);
  db.setSetting('window_y', next.y);
  db.setSetting('window_h', next.height);
  db.setSetting('window_w', next.width);
  return next;
}

export function resetWindowPosition(): { x: number; y: number } | null {
  const win = state.mainWindow;
  if (!win || win.isDestroyed()) return null;
  const pos = getDefaultPosition();
  setLayoutFlipped(false);
  const height = windowHeight();
  state.curHeight = height;
  state.curWidth = WINDOW_WIDTH;
  state.userChatHeight = null;
  state.userChatWidth = null;
  db.setSetting('chat_height', null);
  db.setSetting('chat_width', null);
  win.setBounds(exactBounds(pos.x, pos.y, height, state.curWidth));
  repaintTransparentWindow();
  db.setSetting('window_x', pos.x);
  db.setSetting('window_y', pos.y);
  db.setSetting('window_h', height);
  db.setSetting('window_w', state.curWidth);
  return pos;
}

export function getWindowPosition(): { x: number; y: number } {
  const win = getLiveWindow();
  if (!win) return { x: 0, y: 0 };
  const [x, y] = win.getPosition();
  return { x, y };
}

export function setIgnoreMouse(ignore: boolean): void {
  const win = getLiveWindow();
  if (!win) return;
  if (ignore) win.setIgnoreMouseEvents(true, { forward: true });
  else win.setIgnoreMouseEvents(false);
}

/* Moving with setBounds and the intended size, not setPosition: on Windows
   setPosition lets the size drift when the window crosses displays with
   different scaling. */
export function moveWindow(x: number, y: number): void {
  const win = getLiveWindow();
  if (!win) return;
  win.setBounds(exactBounds(x, y, state.curHeight || win.getBounds().height), false);
}

/* Called when a drag ends: keep the window on screen and flip the layout if
   the slime was dropped too close to the top edge. */
export function saveWindowPosition(x: number, y: number): LayoutResult | null {
  moveWindow(x, y);
  return settleWindow();
}

/* Resizing the chat: the window grows or shrinks around the slime, which
   stays where it is. A value left out is unchanged, null goes back to the
   default size. */
export function getChatSizeInfo(next: LayoutResult | null = null): ChatSizeInfo {
  return {
    chatHeight: state.userChatHeight,
    chatWidth: state.userChatWidth,
    windowHeight: next ? next.height : (state.curHeight ?? 0),
    windowWidth: next ? next.width : state.curWidth,
    flipped: next ? next.flipped : state.layoutFlipped,
    minHeight: MIN_CHAT_HEIGHT,
    maxHeight: maxChatHeight(),
    minWidth: MIN_WINDOW_WIDTH - CHAT_SIDE,
    maxWidth: maxChatWidth(),
    defaultHeight: windowHeight(currentWorkArea()) - CHAT_EXTRA,
    defaultWidth: WINDOW_WIDTH - CHAT_SIDE
  };
}

export function setChatSize({ chatHeight, chatWidth, commit = false }: ChatSizeRequest): ChatSizeInfo | null {
  const win = getLiveWindow();
  if (!win) return null;
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
  if (chatHeight !== undefined) state.userChatHeight = num(chatHeight);
  if (chatWidth !== undefined) state.userChatWidth = num(chatWidth);
  const b = win.getBounds();
  const next = resolveLayout(b.x, b.y, state.layoutFlipped, state.curHeight || b.height, !commit, state.curWidth);
  state.curHeight = next.height;
  state.curWidth = next.width;
  win.setBounds(exactBounds(next.x, next.y, next.height, next.width), false);
  repaintTransparentWindow();
  if (commit) {
    setLayoutFlipped(next.flipped);
    db.setSetting('chat_height', state.userChatHeight);
    db.setSetting('chat_width', state.userChatWidth);
    db.setSetting('window_x', next.x);
    db.setSetting('window_y', next.y);
    db.setSetting('window_h', next.height);
    db.setSetting('window_w', next.width);
  }
  return getChatSizeInfo(next);
}

/** Loads the chat size the user chose last time and whether Mochi was left hidden. */
export function restoreWindowPreferences(): void {
  const savedChatH = db.getSetting('chat_height', null);
  const savedChatW = db.getSetting('chat_width', null);
  if (typeof savedChatH === 'number') state.userChatHeight = savedChatH;
  if (typeof savedChatW === 'number') state.userChatWidth = savedChatW;
  state.petVisible = db.getSetting<boolean>('pet_visible', true) !== false;
}

export function createWindow(): void {
  const savedX = db.getSetting<unknown>('window_x', null);
  const savedY = db.getSetting<unknown>('window_y', null);
  const saved = typeof savedX === 'number' && typeof savedY === 'number' ? clampToDisplays(savedX, savedY) : null;
  let pos: { x: number; y: number };
  let height = windowHeight();
  let width = WINDOW_WIDTH;
  if (saved) {
    const savedH = db.getSetting<unknown>('window_h', null);
    const savedW = db.getSetting<unknown>('window_w', null);
    const next = resolveLayout(
      saved.x,
      saved.y,
      db.getSetting<boolean>('layout_flipped', false) === true,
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
  db.setSetting('layout_flipped', state.layoutFlipped);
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
    skipTaskbar: db.getSetting<boolean>('skip_taskbar', true) !== false,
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

// ---------------------------------------------------------------------------
/* Background mode: Mochi can be hidden completely (jobs keep running) and
   brought back from the tray, a hotkey, or a notification. */
// ---------------------------------------------------------------------------
const loginOptions = (): Electron.Settings =>
  app.isPackaged ? {} : { path: process.execPath, args: [app.getAppPath()] };
const startsWithWindows = (): boolean => {
  try {
    return app.getLoginItemSettings(loginOptions()).openAtLogin;
  } catch {
    return false;
  }
};

export function setPetVisible(visible: boolean, { openChat = false }: { openChat?: boolean } = {}): void {
  state.petVisible = visible;
  db.setSetting('pet_visible', visible);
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

function rebuildTrayMenu(): void {
  const tray = state.tray;
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    {
      label: 'Show Mochi',
      type: 'checkbox',
      checked: state.petVisible,
      accelerator: HOTKEY,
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
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked, ...loginOptions() });
        rebuildTrayMenu();
      }
    },
    {
      label: 'Show in taskbar',
      type: 'checkbox',
      checked: db.getSetting<boolean>('skip_taskbar', true) === false,
      click: (item) => {
        db.setSetting('skip_taskbar', !item.checked);
        state.mainWindow?.setSkipTaskbar(!item.checked);
      }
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
  tray.setToolTip(`Mochi (${HOTKEY.replace('CommandOrControl', 'Ctrl')} to show or hide)`);
  rebuildTrayMenu();
  // A click brings Mochi back, or opens / closes the chat when it is showing.
  tray.on('click', () => {
    if (!state.petVisible) setPetVisible(true, { openChat: true });
    else state.mainWindow?.webContents.send('tray:toggle-chat');
  });
}

/** Show or hide Mochi from anywhere. If another app owns a shortcut, the tray still works. */
export function registerHotkeys(): void {
  try {
    globalShortcut.register(HOTKEY, () => setPetVisible(!state.petVisible, { openChat: !state.petVisible }));
  } catch {}
  // Ctrl+Alt+S: attach a screenshot of this screen to the next message.
  try {
    globalShortcut.register(SHOT_HOTKEY, async () => {
      const win = state.mainWindow;
      if (!win || win.isDestroyed()) return;
      const res = await state.captureForHotkey();
      if (!state.petVisible) setPetVisible(true);
      win.webContents.send('capture:attached', res);
    });
  } catch {}
}

/** Monitors added, removed or rescaled: pull the pet back on screen. */
export function watchDisplays(): void {
  let resettleTimer: ReturnType<typeof setTimeout> | null = null;
  const resettle = (): void => {
    if (resettleTimer) clearTimeout(resettleTimer);
    resettleTimer = setTimeout(settleWindow, 300);
  };
  screen.on('display-added', resettle);
  screen.on('display-removed', resettle);
  screen.on('display-metrics-changed', resettle);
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

export function emitLogToRenderer(entry: JobLog): void {
  const win = state.mainWindow;
  if (win && !win.isDestroyed()) win.webContents.send('agent:log', entry);
}

export function emitJobsToRenderer(jobs: JobSnapshot[]): void {
  const win = state.mainWindow;
  if (win && !win.isDestroyed()) win.webContents.send('agent:jobs', jobs);
}
