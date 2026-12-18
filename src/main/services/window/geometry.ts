import { screen, type Rectangle } from 'electron';
import * as layout from '../layout.service';
import type { LayoutResult } from '../../types/layout.types';
import {
  getDb,
  WINDOW_WIDTH,
  MIN_WINDOW_WIDTH,
  PREFERRED_HEIGHT,
  SLIME_ZONE,
  MIN_CHAT_HEIGHT,
  CHAT_EXTRA,
  CHAT_SIDE,
  MAX_WINDOW_WIDTH,
  state,
  getLiveWindow,
  type ChatSizeInfo,
  type ChatSizeRequest
} from './state';

export function currentWorkArea(): Rectangle {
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

export function windowHeight(area: Rectangle = screen.getPrimaryDisplay().workArea): number {
  return Math.min(PREFERRED_HEIGHT, area.height - 16);
}

export function repaintTransparentWindow(): void {
  const win = state.mainWindow;
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  win.webContents.invalidate();
}

export function getDefaultPosition(): { x: number; y: number } {
  const display = screen.getPrimaryDisplay();
  const { width, height, x, y } = display.workArea;
  const h = windowHeight();
  return {
    x: Math.round(x + width - WINDOW_WIDTH - 20),
    y: Math.round(y + height - h - 4)
  };
}

export function clampToDisplays(x: number, y: number): { x: number; y: number } | null {
  const h = windowHeight();
  const visible = screen.getAllDisplays().some((d) => {
    const b = d.workArea;
    return x + WINDOW_WIDTH > b.x + 60 && x < b.x + b.width - 60 && y + h > b.y + 60 && y < b.y + b.height - 60;
  });
  return visible ? { x: Math.round(x), y: Math.round(y) } : null;
}

export const exactBounds = (x: number, y: number, height: number, width: number = state.curWidth): Rectangle => ({
  x: Math.round(x),
  y: Math.round(y),
  width: Math.round(width),
  height: Math.round(height)
});

export const maxChatHeight = (): number => Math.max(MIN_CHAT_HEIGHT, currentWorkArea().height - 2 * 16);
export const maxChatWidth = (): number =>
  Math.max(MIN_WINDOW_WIDTH - CHAT_SIDE, Math.min(MAX_WINDOW_WIDTH, currentWorkArea().width) - CHAT_SIDE);
export const clampNum = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);
export const preferredHeight = (): number =>
  typeof state.userChatHeight === 'number'
    ? CHAT_EXTRA + clampNum(state.userChatHeight, MIN_CHAT_HEIGHT, maxChatHeight())
    : windowHeight(currentWorkArea());
export const preferredWidth = (): number =>
  typeof state.userChatWidth === 'number'
    ? CHAT_SIDE + clampNum(state.userChatWidth, MIN_WINDOW_WIDTH - CHAT_SIDE, maxChatWidth())
    : WINDOW_WIDTH;

/* Picks the display the slime is on and lets layout.service decide where the
   window goes, how big it is and which way round it is. */
export function resolveLayout(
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

export function setLayoutFlipped(flipped: boolean): void {
  if (state.layoutFlipped === flipped) return;
  state.layoutFlipped = flipped;
  getDb().setSetting('layout_flipped', flipped);
  const win = state.mainWindow;
  if (win && !win.isDestroyed()) win.webContents.send('layout:flip', flipped);
}

// Re-checks the current window position, flips the layout if needed and saves it.
export function settleWindow(): LayoutResult | null {
  const win = state.mainWindow;
  if (!win || win.isDestroyed()) return null;
  if (state.fullscreen) {
    const area = currentWorkArea();
    win.setBounds(exactBounds(area.x, area.y, area.height, area.width), false);
    repaintTransparentWindow();
    return { x: area.x, y: area.y, width: area.width, height: area.height, flipped: state.layoutFlipped };
  }
  const b = win.getBounds();
  const next = resolveLayout(b.x, b.y, state.layoutFlipped, state.curHeight || b.height, false, state.curWidth);
  setLayoutFlipped(next.flipped);
  state.curHeight = next.height;
  state.curWidth = next.width;
  win.setBounds(exactBounds(next.x, next.y, next.height, next.width), false);
  // Repaint: a window that changed display can keep a stale, unpainted strip.
  repaintTransparentWindow();
  getDb().setSetting('window_x', next.x);
  getDb().setSetting('window_y', next.y);
  getDb().setSetting('window_h', next.height);
  getDb().setSetting('window_w', next.width);
  return next;
}

export function resetWindowPosition(): { x: number; y: number } | null {
  const win = state.mainWindow;
  if (!win || win.isDestroyed()) return null;
  state.fullscreen = false;
  state.preFullscreenBounds = null;
  const pos = getDefaultPosition();
  setLayoutFlipped(false);
  const height = windowHeight();
  state.curHeight = height;
  state.curWidth = WINDOW_WIDTH;
  state.userChatHeight = null;
  state.userChatWidth = null;
  getDb().setSetting('chat_height', null);
  getDb().setSetting('chat_width', null);
  win.setBounds(exactBounds(pos.x, pos.y, height, state.curWidth));
  repaintTransparentWindow();
  getDb().setSetting('window_x', pos.x);
  getDb().setSetting('window_y', pos.y);
  getDb().setSetting('window_h', height);
  getDb().setSetting('window_w', state.curWidth);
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
    defaultWidth: WINDOW_WIDTH - CHAT_SIDE,
    fullscreen: state.fullscreen
  };
}

/* Maximizes the chat window to the current display's workArea (keeping the taskbar
   visible) and restores the previous floating position and size when turned off. */
export function setChatFullscreen(enabled: boolean): ChatSizeInfo | null {
  const win = getLiveWindow();
  if (!win) return null;

  if (enabled) {
    if (!state.fullscreen) {
      const b = win.getBounds();
      state.preFullscreenBounds = {
        x: b.x,
        y: b.y,
        width: state.curWidth || b.width,
        height: state.curHeight || b.height,
        flipped: state.layoutFlipped
      };
      state.fullscreen = true;
    }
    const area = currentWorkArea();
    win.setBounds(exactBounds(area.x, area.y, area.height, area.width), false);
    repaintTransparentWindow();
    return getChatSizeInfo({
      x: area.x,
      y: area.y,
      width: area.width,
      height: area.height,
      flipped: state.layoutFlipped
    });
  }

  if (!state.fullscreen) return getChatSizeInfo();
  state.fullscreen = false;
  const prev = state.preFullscreenBounds;
  state.preFullscreenBounds = null;
  const b = prev ?? {
    ...win.getBounds(),
    width: state.curWidth,
    height: state.curHeight || windowHeight(),
    flipped: state.layoutFlipped
  };
  const next = resolveLayout(b.x, b.y, b.flipped, b.height, false, b.width);
  setLayoutFlipped(next.flipped);
  state.curHeight = next.height;
  state.curWidth = next.width;
  win.setBounds(exactBounds(next.x, next.y, next.height, next.width), false);
  repaintTransparentWindow();
  return getChatSizeInfo(next);
}

export function setChatSize({ chatHeight, chatWidth, commit = false }: ChatSizeRequest): ChatSizeInfo | null {
  const win = getLiveWindow();
  if (!win) return null;
  if (state.fullscreen) setChatFullscreen(false);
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
    getDb().setSetting('chat_height', state.userChatHeight);
    getDb().setSetting('chat_width', state.userChatWidth);
    getDb().setSetting('window_x', next.x);
    getDb().setSetting('window_y', next.y);
    getDb().setSetting('window_h', next.height);
    getDb().setSetting('window_w', next.width);
  }
  return getChatSizeInfo(next);
}

/** Loads the chat size the user chose last time and whether Mochi was left hidden. */
export function restoreWindowPreferences(): void {
  const savedChatH = getDb().getSetting('chat_height', null);
  const savedChatW = getDb().getSetting('chat_width', null);
  if (typeof savedChatH === 'number') state.userChatHeight = savedChatH;
  if (typeof savedChatW === 'number') state.userChatWidth = savedChatW;
  const stored = getDb().getSetting<unknown>('prefs', null);
  const startHidden =
    typeof stored === 'object' && stored !== null && (stored as { startHidden?: unknown }).startHidden === true;
  state.petVisible = !startHidden && getDb().getSetting<boolean>('pet_visible', true) !== false;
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
