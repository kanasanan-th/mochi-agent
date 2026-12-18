import type { BrowserWindow, Tray } from 'electron';
import type { SlimeDatabase } from '../../repositories/database.repository';

export const WINDOW_WIDTH = 680;
export const MIN_WINDOW_WIDTH = 460;
export const PREFERRED_HEIGHT = 740;

// ---------------------------------------------------------------------------
/* Layout orientation. Normally the slime sits at the bottom of the window with
   the chat and speech bubble above it. When the slime is placed too close to
   the top of the screen there is no room above, so the layout flips: slime at
   the top of the window, chat and bubble below. The slime itself never moves. */
// ---------------------------------------------------------------------------
export const SLIME_ZONE = 200; // slime canvas height
export const MIN_CHAT_HEIGHT = 260; // the chat never gets shorter than this
export const CHAT_EXTRA = 224; // window height minus chat height: slime area and margins
export const CHAT_SIDE = 32; // window width minus chat width: the margins either side
export const MAX_WINDOW_WIDTH = 1100;

export const HOTKEY = 'CommandOrControl+Alt+M'; /* the defaults */
export const SHOT_HOTKEY = 'CommandOrControl+Alt+S';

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
  fullscreen: boolean;
}

export interface ChatSizeRequest {
  chatHeight?: unknown;
  chatWidth?: unknown;
  commit?: boolean;
}

export type HotkeyCapture = () => Promise<unknown>;

/* The one copy of the window's mutable state. */
export interface WindowState {
  mainWindow: BrowserWindow | null;
  tray: Tray | null;
  cursorTimer: ReturnType<typeof setInterval> | null;
  petVisible: boolean;
  /* The global shortcuts in force (the user can change them in Settings). */
  hotkeys: { chat: string; shot: string };
  /* Changes a preference the same way Settings does (set once the preferences are loaded). */
  changePrefs: (patch: Record<string, unknown>) => void;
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
  fullscreen: boolean;
  preFullscreenBounds: { x: number; y: number; width: number; height: number; flipped: boolean } | null;
  captureForHotkey: HotkeyCapture;
}

export const state: WindowState = {
  mainWindow: null,
  tray: null,
  cursorTimer: null,
  petVisible: true,
  hotkeys: { chat: HOTKEY, shot: SHOT_HOTKEY },
  changePrefs: () => {},
  layoutFlipped: false,
  curHeight: null,
  curWidth: WINDOW_WIDTH,
  userChatHeight: null,
  userChatWidth: null,
  fullscreen: false,
  preFullscreenBounds: null,
  captureForHotkey: async () => ({ error: 'not ready' })
};

let db: SlimeDatabase;

export function initWindowService(database: SlimeDatabase): void {
  db = database;
}

export const getDb = (): SlimeDatabase => db;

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
