/* The window, tray, hotkeys and layout of the pet. The code lives in ./window/*; this file keeps the one import path
   the rest of the main process uses. */
export { initWindowService, getLiveWindow, isPetVisible, setCaptureForHotkey, isLayoutFlipped } from './window/state';
export type { ChatSizeInfo, ChatSizeRequest, HotkeyCapture } from './window/state';
export {
  settleWindow,
  resetWindowPosition,
  getWindowPosition,
  setIgnoreMouse,
  moveWindow,
  saveWindowPosition,
  getChatSizeInfo,
  setChatSize,
  setChatFullscreen,
  restoreWindowPreferences,
  watchDisplays
} from './window/geometry';
export { createWindow, emitLogToRenderer, emitJobsToRenderer, emitProvidersToRenderer } from './window/create-window';
export { setPetVisible, createTray, registerHotkeys, showRunningInstance, notifyIfHidden } from './window/tray';
