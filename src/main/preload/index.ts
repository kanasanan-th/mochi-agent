import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { SlimeAPI, Unsubscribe } from '../../shared/types/slime-api';

/* The renderer only gets this object; every call maps to one IPC channel handled in main. */
const invoke = <T>(channel: string, ...args: unknown[]): Promise<T> => ipcRenderer.invoke(channel, ...args);

/* Subscribes to a channel pushed from main and returns the function that unsubscribes. */
const subscribe = <T>(channel: string, callback: (data: T) => void): Unsubscribe => {
  const handler = (_event: IpcRendererEvent, data: T): void => callback(data);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
};

/* Same, for channels that carry no data. */
const subscribeSignal = (channel: string, callback: () => void): Unsubscribe => {
  const handler = (): void => callback();
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
};

const slimeAPI = {
  getInitialState: () => invoke('app:get-initial-state'),
  saveSettings: (partial) => invoke('app:save-settings', partial),
  detectProviders: () => invoke('ai:detect-providers'),
  sendMessage: (payload) => invoke('ai:send-message', payload),

  // Project workspace scoping
  pickProjectFolder: () => invoke('project:pick-folder'),
  setProjectFolder: (folderPath) => invoke('project:set-folder', folderPath),
  setProjectScope: (payload) => invoke('project:set-scope', payload),
  listBranches: (payload) => invoke('git:branches', payload),
  switchBranch: (payload) => invoke('git:switch-branch', payload),
  usageToday: () => invoke('usage:today'),
  searchPaths: (payload) => invoke('project:search-paths', payload),
  resolvePaths: (payload) => invoke('project:resolve-paths', payload),

  // Chat sessions & history
  listSessions: () => invoke('sessions:list'),
  createSession: (opts) => invoke('sessions:create', opts),
  selectSession: (sessionId) => invoke('sessions:select', sessionId),
  deleteSession: (sessionId) => invoke('sessions:delete', sessionId),
  clearHistory: (sessionId) => invoke('chat:clear-history', sessionId),
  captureScreen: () => invoke('capture:screen'),
  captureClipboard: () => invoke('capture:clipboard'),
  saveImage: (bytes) => invoke('capture:save-image', bytes),
  onCaptureAttached: (callback) => subscribe('capture:attached', callback),
  playbookDocsStatus: (projectPath) => invoke('playbook:docs-status', projectPath),
  playbookScaffoldDocs: (projectPath) => invoke('playbook:scaffold-docs', projectPath),
  companionSnapshot: () => invoke('companion:snapshot'),
  listMemories: () => invoke('memory:list'),
  deleteMemory: (id) => invoke('memory:delete', id),
  clearMemories: () => invoke('memory:clear'),
  setMemoryEnabled: (on) => invoke('memory:set-enabled', on),

  // MCP servers, skills and custom commands
  listTools: (provider, projectPath) => invoke('tools:list', { provider, projectPath }),

  // Files given to the agent as context
  pickFiles: () => invoke('files:pick'),
  describeFiles: (paths) => invoke('files:describe', paths),
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },

  // Files changed by an agent: diff and undo
  diffFile: (messageId, file) => invoke('changes:diff', { messageId, file }),
  revertChanges: (messageId, files, force = false) => invoke('changes:revert', { messageId, files, force }),

  // Background jobs & live logs
  listJobs: () => invoke('jobs:list'),
  cancelJob: (jobId) => invoke('jobs:cancel', jobId),
  onAgentLog: (callback) => subscribe('agent:log', callback),
  onAgentJobs: (callback) => subscribe('agent:jobs', callback),

  // Window control & global cursor
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('window:set-ignore-mouse', ignore),
  getWindowPosition: () => invoke('window:get-position'),
  setWindowPosition: (x, y) => ipcRenderer.send('window:set-position', { x, y }),
  saveWindowPosition: (x, y) => invoke('window:save-position', { x, y }),
  resetPosition: () => invoke('window:reset-position'),
  setChatSize: (size, commit = false) => invoke('window:set-chat-size', { ...size, commit }),
  getChatLimits: () => invoke('window:get-chat-limits'),
  updateProgressionPrefs: (patch) => invoke('progression:update-prefs', patch),
  claimHerb: () => invoke('progression:herb'),
  progressionEvents: (events) => invoke('progression:events', events),
  openExternal: (url) => invoke('shell:open-external', url),

  onCursorUpdate: (callback) => subscribe('cursor:update', callback),
  onLayoutFlip: (callback) => subscribe('layout:flip', callback),
  onPetVisibility: (callback) => subscribe<unknown>('pet:visibility', (visible) => callback(Boolean(visible))),
  getPrefs: () => invoke('prefs:get'),
  setPrefs: (patch) => invoke('prefs:set', patch),
  onPrefsChanged: (callback) => subscribe('prefs:changed', callback),
  onTrayOpenChat: (callback) => subscribeSignal('tray:open-chat', callback),
  onTrayToggleChat: (callback) => subscribeSignal('tray:toggle-chat', callback),
  onTrayClearHistory: (callback) => subscribeSignal('tray:clear-history', callback)
} satisfies SlimeAPI;

contextBridge.exposeInMainWorld('slimeAPI', slimeAPI);
